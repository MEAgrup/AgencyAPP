/**
 * brief-inherit — RAB-16 "satu klik, warisi semua" (keputusan pemilik 3,
 * HANDOFF_M6ABC_SESI31 §1). When a Plan period is active, every Section P-C work
 * row (`plan_row`) descends into ONE Brief for its divisi PIC. The AM fills only
 * jatuh tempo (due date) + prioritas; everything else is inherited from the row.
 *
 * WHY A SEPARATE MODULE, and how it relates to the two Brief origins
 * ---------------------------------------------------------------------------
 * The projection `plan_row → Brief` lives in ONE place — `planRowToBriefInput`
 * below — so the map cannot drift across pages/routes (the O43 class). The row
 * INSERT itself is delegated to `account.insertBrief`, the single Brief-birth
 * primitive, so an inherited Brief and a manual Brief are born identically.
 *
 * A Brief has two mutually-exclusive origins (see migration 20260818000000):
 *   - manual (jalur STR-, RAB-17 tetap dilayani): carries `strategy_id`, no link;
 *   - inherited (M6B): carries `plan_row_id`, `strategy_id` NULL.
 * This module writes only the second kind. It deliberately does NOT reuse
 * `account.createBrief` (whose gate resolves an STR- `strategy_plans` row): the
 * Plan world is `strategi` (STRG-) + `plan`, which never writes `strategy_plans`.
 * The gate here is simpler and native to M6B — the period being `Aktif` is itself
 * the proof that its Strategi was approved and its rows were planned.
 *
 * SERVICE RESOLUTION (which Service each Brief lands on)
 * ---------------------------------------------------------------------------
 * PC-3 gives a row exactly one origin, and a Brief needs a Service (FK NOT NULL):
 *   - `service_id` (Plan Satuan / an explicitly-tied row) → that Service. Always
 *     unambiguous — the row names it.
 *   - `strategi_pillar_id` OR `di_luar_strategi` on a Full-Management (`kontrak`)
 *     Plan → the contract's Service. Corrected 2026-09-02 (docs/DECISIONS.md,
 *     owner report — a repeat, escalating complaint that "Di Luar Strategi" rows
 *     could never reach a division): CDPS_Module6B_Plan.md §1 Rule 6 is explicit
 *     that "a row with no strategy parent is possible" — `Di Luar Strategi` is a
 *     GOVERNANCE flag (PG-1 deviation metric, target <15%), not a delivery block;
 *     the row still carries "a division owner ... a quota, and a target" like any
 *     other. The original 2026-08-18 exclusion reasoned "auto-briefing off-
 *     strategy work would invent a target the row explicitly says it does not
 *     have" — but the target in question is only WHICH Service the Brief lands
 *     on, the identical ambiguity a pillar-origin row already resolves the same
 *     way (the contract's Service, when it has exactly one — `service_ambigu`,
 *     skipped not guessed, when it has several). A contract is Full-Management
 *     regardless of how a row's work maps onto Strategi pillars, so the same
 *     resolution is correct for both origins.
 *   - `di_luar_service` (Plan Satuan/`klien` only, Rule 9) → genuinely names NO
 *     purchased service — Module 6C Rule 9 calls this literal scope creep, not a
 *     governance flag — SKIPPED (`di_luar`), unchanged. `di_luar_strategi` on a
 *     `klien` Plan (no contract to fall back on) also stays skipped — Satuan's
 *     PRD-defined "Di Luar" analogue is `di_luar_service` (Rule 9), not this one.
 */
import { bi } from '@cdps/core';
import { withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import {
  ALLOWED_PRIORITIES,
  BRIEF_ASSIGNABLE_DIVISIONS,
  ConflictError,
  ForbiddenError,
  MSG_INVALID_PRIORITY,
  NotFoundError,
  ValidationError,
  advanceServiceToBriefed,
  insertBrief,
  isServiceBriefable,
  type Actor,
  type Brief,
  type BriefInput,
} from './account';
import {
  PLAN_AKTIF,
  canWritePlan,
  listPlanRows,
  loadPlanForUpdate,
  ownerAmOfClient,
  type PlanRow,
  MSG_PLAN_FORBIDDEN,
} from './plan';

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A Plan period must be `Aktif` before its rows can be inherited into Briefs. */
export const MSG_INHERIT_PLAN_NOT_ACTIVE =
  '[brief hanya dapat diwarisi dari periode Plan yang sudah aktif]';

/** The AM supplies these two operational fields per row; the rest is inherited. */
export interface BriefInheritFill {
  planRowId: number;
  dueDate: string; // YYYY-MM-DD
  priority: string; // Low | Medium | High
}

/**
 * Why a `plan_row` was NOT turned into a Brief. Machine codes (snake_case), for
 * the UI to render its own friendly text — a skip is an annotation, not a
 * validation error, so it is not a BI `[...]` string.
 */
export type BriefInheritSkipReason =
  | 'di_luar' // di_luar_strategi / di_luar_service — no Service anchor
  | 'service_ambigu' // pillar-origin, but the contract carries several services
  | 'tanpa_jadwal' // AM supplied no due date + priority for this row
  | 'sudah_diwarisi' // this row already produced a Brief (idempotent)
  | 'service_tidak_ditemukan' // resolved Service id does not exist
  | 'service_tidak_briefable' // Service terminal ([Done]/[Voided])
  | 'divisi_pic_tidak_valid' // divisi_pic not one of the six PC-8 divisions (BRIEF_ASSIGNABLE_DIVISIONS)
  | 'kuota_nol'; // PC-6 quota is 0 — nothing to brief

export interface BriefInheritSkip {
  planRowId: number;
  reason: BriefInheritSkipReason;
}

export interface BriefInheritResult {
  created: Brief[];
  skipped: BriefInheritSkip[];
}

/**
 * PC-5 `sku_sasaran` is a free-form JSON array (a plain SKU string, or a struct
 * with a `sku` key) — this renders it as a short human-readable list for the
 * instructions trace. Never throws on odd shapes; unrecognisable entries are
 * dropped rather than surfacing `[object Object]`.
 */
function formatSkuSasaran(items: unknown[]): string {
  return items
    .map((it) => {
      if (typeof it === 'string') return it.trim();
      if (it !== null && typeof it === 'object' && 'sku' in it) {
        const sku = (it as { sku?: unknown }).sku;
        return typeof sku === 'string' ? sku.trim() : '';
      }
      return '';
    })
    .filter((s) => s !== '')
    .join(', ');
}

/**
 * True when `instruksiBrief` (owner-added 2026-09-02, free text OR a link —
 * e.g. Google Drive) looks like a web link rather than plain instructions.
 */
function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

/**
 * planRowToBriefInput is THE single projection of a `plan_row` onto a Brief. Only
 * `dueDate` + `priority` come from the AM (`fill`); everything else is inherited.
 *
 * Field map (backlog §4 RAB-16 — klien, service, divisi PIC, kanal, pilar, kuota,
 * satuan, hasil diharapkan, baseline, lampiran sumber):
 *   assignedDivision ← divisiPic                       (PC-8 → Brief target divisi)
 *   quantityTarget   ← kuota                           (PC-6; rounded to a count)
 *   deliverableType  ← satuan | aksi | pilar           (PC-6 unit; non-empty)
 *   title            ← hasilDiharapkan | "<pilar> — <channel>"   (PC-11)
 *   instructions     ← kanal / pilar / aksi / SKU sasaran / budget / prasyarat trace
 * klien + service are the Brief's parent Service (resolved by the caller); the
 * baseline / lampiran sumber four-level trace lives durably in `briefs.plan_row_id`
 * (§8), so the wire projection stays lossy-by-design while the row is the truth.
 *
 * QA (2026-08-26): SKU Sasaran (PC-5, e.g. hero SKU the row targets) and Budget
 * (PC-7, e.g. ad spend that implies the ROAS/ACOS target) are AM-entered figures
 * that live on the row already — dropping them here forced the division to go
 * back to the AM (or the Plan page) for numbers the AM had already committed,
 * exactly the "isi dari nol" complaint. Both now ride in the instructions trace.
 *
 * Owner request (2026-09-02): `instruksiBrief` (free text OR a link, e.g. Google
 * Drive — not a PC-numbered field) is ALWAYS appended to the instructions trace
 * as text, and ADDITIONALLY lands on `referenceAttachments` when it looks like a
 * URL, so the Brief detail page's "Referensi / Lampiran" renders it as a
 * clickable link instead of the division having to copy it out of the trace.
 */
export function planRowToBriefInput(row: PlanRow, fill: BriefInheritFill): BriefInput {
  const satuan = (row.satuan ?? '').trim();
  const aksi = (row.aksi ?? '').trim();
  const hasil = (row.hasilDiharapkan ?? '').trim();
  const deliverableType = satuan || aksi || row.pilar;
  const title = hasil || `${row.pilar} — ${row.channel}`;
  const skuSasaran = formatSkuSasaran(row.skuSasaran);
  const instruksiBrief = (row.instruksiBrief ?? '').trim();
  const instructions = [
    `Kanal: ${row.channel}`,
    `Pilar: ${row.pilar}`,
    aksi ? `Aksi: ${aksi}` : '',
    skuSasaran ? `SKU Sasaran: ${skuSasaran}` : '',
    row.budget !== null ? `Budget: Rp ${row.budget.toLocaleString('id-ID')}` : '',
    row.prasyarat ? `Prasyarat: ${(row.prasyarat ?? '').trim()}` : '',
    instruksiBrief ? `Instruksi Brief: ${instruksiBrief}` : '',
  ]
    .filter((s) => s !== '')
    .join('\n');
  return {
    title,
    assignedDivision: row.divisiPic,
    deliverableType,
    quantityTarget: Math.round(row.kuota),
    dueDate: fill.dueDate,
    priority: fill.priority,
    instructions,
    referenceAttachments: looksLikeUrl(instruksiBrief) ? instruksiBrief : undefined,
  };
}

/**
 * Resolve the Service a Full-Management (pillar-origin) row briefs onto. The
 * Strategi is per-contract, so the anchor is the contract's Service — but only
 * when the contract carries exactly one. Returns { ambiguous: true } when it
 * carries several (the caller then skips the row rather than pick).
 */
async function contractSoleService(
  tx: Queryable,
  contractId: string,
  clientId: string,
): Promise<{ serviceId: string | null; ambiguous: boolean }> {
  const rows = await tx<{ id: string }[]>`
    select id from services where payung_contract_of(contract_id) = ${contractId} and client_id = ${clientId} order by id asc`;
  if (rows.length === 1) return { serviceId: rows[0].id, ambiguous: false };
  return { serviceId: null, ambiguous: rows.length > 1 };
}

/**
 * inheritBriefsFromPlan is the one-click write path (RAB-16). It creates a Brief
 * for every eligible `plan_row` of an `Aktif` period, in a single transaction, and
 * reports every row it skipped and why. AM/lead/Director write scope (`canWritePlan`);
 * the AM-supplied `fills` (due date + priority) are validated BEFORE any id is
 * minted (house rule 1). Idempotent: a row that already produced a Brief is
 * skipped (`sudah_diwarisi`), and the DB `uq_briefs_plan_row` index is the backstop
 * if two callers race. The first Brief on a Service advances it to [Briefed].
 */
export async function inheritBriefsFromPlan(
  sql: Sql,
  actor: Actor,
  planId: string,
  fills: BriefInheritFill[],
): Promise<BriefInheritResult> {
  const now = new Date();

  // Validate the AM's fills up-front (before any insert). One bad due date or
  // priority aborts the whole click — the AM fixes their one form and retries.
  const fillMap = new Map<number, BriefInheritFill>();
  for (const f of fills) {
    const dueDate = (f.dueDate ?? '').trim();
    const priority = (f.priority ?? '').trim();
    if (!RE_DATE.test(dueDate) || Number.isNaN(Date.parse(`${dueDate}T00:00:00Z`))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (!ALLOWED_PRIORITIES.has(priority)) {
      throw new ValidationError(MSG_INVALID_PRIORITY);
    }
    fillMap.set(f.planRowId, { planRowId: f.planRowId, dueDate, priority });
  }

  return withTransaction(sql, async (tx: TransactionSql) => {
    const plan = await loadPlanForUpdate(tx, planId);
    const ownerAm = await ownerAmOfClient(tx, plan.clientId);
    if (!canWritePlan(actor, ownerAm)) {
      throw new ForbiddenError(MSG_PLAN_FORBIDDEN);
    }
    if (plan.status !== PLAN_AKTIF) {
      throw new ConflictError(MSG_INHERIT_PLAN_NOT_ACTIVE);
    }

    const rows = await listPlanRows(tx, planId);
    const rowIds = rows.map((r) => r.id);
    const linked = rowIds.length
      ? await tx<{ plan_row_id: number }[]>`
          select plan_row_id from briefs where plan_row_id = any(${rowIds})`
      : [];
    const already = new Set(linked.map((l) => Number(l.plan_row_id)));

    // Full-Management (pillar-origin) rows share one anchor: the contract's Service.
    const contractSvc = plan.contractId
      ? await contractSoleService(tx, plan.contractId, plan.clientId)
      : { serviceId: null, ambiguous: false };

    const created: Brief[] = [];
    const skipped: BriefInheritSkip[] = [];
    const briefedServices = new Set<string>();

    for (const row of rows) {
      const skip = (reason: BriefInheritSkipReason): void => {
        skipped.push({ planRowId: row.id, reason });
      };

      const fill = fillMap.get(row.id);
      if (!fill) {
        skip('tanpa_jadwal');
        continue;
      }
      if (already.has(row.id)) {
        skip('sudah_diwarisi');
        continue;
      }
      // PC-3 origin → Service. A pillar row, and a `di_luar_strategi` row on a
      // Full-Management (kontrak) Plan alike, lean on the contract's sole
      // Service (or are skipped if ambiguous) — "Di Luar Strategi" is a
      // governance flag (PG-1), not a delivery block (see file header,
      // 2026-09-02 correction). `di_luar_service` (Plan Satuan only) and
      // `di_luar_strategi` on a Plan with no contract (Satuan again) genuinely
      // name no Service — those stay skipped.
      let serviceId: string;
      if (row.serviceId) {
        serviceId = row.serviceId;
      } else if (row.strategiPillarId !== null || (row.diLuarStrategi && plan.contractId !== null)) {
        if (contractSvc.ambiguous) {
          skip('service_ambigu');
          continue;
        }
        if (contractSvc.serviceId === null) {
          skip('service_tidak_ditemukan');
          continue;
        }
        serviceId = contractSvc.serviceId;
      } else {
        skip('di_luar');
        continue;
      }
      if (!BRIEF_ASSIGNABLE_DIVISIONS.includes(row.divisiPic as (typeof BRIEF_ASSIGNABLE_DIVISIONS)[number])) {
        skip('divisi_pic_tidak_valid');
        continue;
      }
      if (!(row.kuota > 0)) {
        skip('kuota_nol');
        continue;
      }
      const svc = await tx<{ status: string }[]>`
        select status from services where id = ${serviceId} for update`;
      if (svc.length === 0) {
        skip('service_tidak_ditemukan');
        continue;
      }
      if (!isServiceBriefable(svc[0].status)) {
        skip('service_tidak_briefable');
        continue;
      }

      const input = planRowToBriefInput(row, fill);
      const brief = await insertBrief(tx, actor, {
        serviceId,
        strategyId: null,
        planRowId: row.id,
        input,
        now,
      });
      created.push(brief);
      // First Brief on a Service advances it to [Briefed] (§5 Flow 2). Once per
      // Service per click — the helper is idempotent, but skipping repeats a lock.
      if (!briefedServices.has(serviceId)) {
        await advanceServiceToBriefed(tx, actor, serviceId);
        briefedServices.add(serviceId);
      }
    }

    return { created, skipped };
  });
}
