/**
 * Process-wide Postgres client for the API (Supabase transaction-mode pooler).
 *
 * One postgres.js client is shared across route invocations (postgres.js manages
 * its own pool). The request path MUST use the pooler URL (DATABASE_URL, port
 * 6543) — createClient forces prepare:false for pooler safety (see @cdps/db).
 *
 * TWO access modes (DECISIONS O37, opsi (c) — RLS fondasi + gate app-layer):
 *
 *   db()                  — privileged/service role, RLS BYPASSED. Writes only:
 *                           they go through SECURITY DEFINER RPCs (ident_next /
 *                           sm_transition / notify_emit / set_employee_banned)
 *                           which authorize explicitly inside the function.
 *   readAsActor(actor, …) — the READ path. Runs inside a transaction that
 *                           switches to the non-privileged `authenticated` role
 *                           and publishes the caller's CDPS claims, so every RLS
 *                           policy in 20260723064438_rls_baseline.sql actually
 *                           applies. Before O37 the read path used db() and RLS
 *                           never engaged — any authenticated user could read
 *                           across scopes.
 *
 * Why a transaction: `SET LOCAL` is scoped to it and is reset on COMMIT, which
 * is mandatory on the transaction-mode pooler where the underlying server
 * connection is handed to another session afterwards. A plain SET would leak
 * one caller's identity into the next request.
 */
import { createClient, withClaims, type Sql, type TransactionSql } from '@cdps/db';
import { permission } from '@cdps/core';

let client: Sql | undefined;

/** db returns the shared client, creating it on first use. */
export function db(): Sql {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set');
    }
    client = createClient(url);
  }
  return client;
}

/**
 * actorClaims rebuilds the JWT claim envelope the RLS policies read, i.e.
 * `auth.jwt() -> 'app_metadata' ->> '<key>'`.
 *
 * The five keys mirror `public.employee_claims()` (migration 20260723071013)
 * and `permission.actorFromClaims` exactly — the Actor was itself parsed from a
 * verified token's app_metadata, so this is a faithful round-trip, not a new
 * source of truth. Booleans are emitted as real JSON booleans because
 * `jwt_is_od()`/`jwt_is_director()` cast the value with `::boolean`.
 *
 * LT-61: a vendor Actor (`permission.isVendorActor`) emits ONLY `vendor_id` —
 * never `employee_id`/division/level/od/director — so `jwt_vendor_id()`
 * resolves and every employee-keyed RLS predicate evaluates false/null for it,
 * the same round-trip guarantee on the vendor realm's one claim. M15-C2: a
 * client-contact Actor (`permission.isClientContactActor`) emits ONLY
 * `client_contact_id`/`client_id`, the same shape of guarantee for
 * `jwt_client_contact_id()`/`jwt_client_id()`.
 *
 * Exported for unit testing (no DB required).
 */
export function actorClaims(actor: permission.Actor): string {
  if (permission.isVendorActor(actor)) {
    return JSON.stringify({ app_metadata: { vendor_id: actor.vendorId } });
  }
  if (permission.isClientContactActor(actor)) {
    return JSON.stringify({
      app_metadata: { client_contact_id: actor.clientContactId, client_id: actor.clientId },
    });
  }
  return JSON.stringify({
    app_metadata: {
      employee_id: actor.employeeId,
      division: actor.role.division,
      level: actor.role.level,
      od: actor.role.od,
      director: actor.role.director,
      // Layered `sales_admin` (DECISIONS 2026-11-24) — dibaca
      // `jwt_is_sales_admin()`. Hanya dikirim bila true, sama seperti
      // `employee_claims` yang tidak memberi siapa pun arti lain dari absen.
      ...(permission.isSalesAdmin(actor) ? { sales_admin: true } : {}),
      // SPV multi-divisi (2026-12-16) — dibaca `jwt_spv_divisi_tambahan()`.
      // Hanya dikirim bila ada, sama seperti `employee_claims`.
      ...(actor.role.spvDivisiTambahan && actor.role.spvDivisiTambahan.length > 0
        ? { spv_divisi_tambahan: [...actor.role.spvDivisiTambahan] }
        : {}),
    },
  });
}

/**
 * readAsActor runs `fn` with RLS ENFORCED for `actor` — the read path.
 *
 * The role switch and claim injection live in `@cdps/db` (`withClaims`) so the
 * domain package can exercise reads under the very same mechanism in its
 * integration tests. Writes keep using db() + SECURITY DEFINER RPCs.
 */
export async function readAsActor<T>(
  actor: permission.Actor,
  fn: (sql: TransactionSql) => Promise<T>,
): Promise<T> {
  return withClaims(db(), actorClaims(actor), fn);
}
