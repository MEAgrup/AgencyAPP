#!/usr/bin/env node
/**
 * jarvis_align.mjs — one-off cutover tool (run at deploy, NOT in CI).
 *
 * Aligns staff accounts to HRIS identity so Jarvis login can take over:
 *   ALIGN     (default): for every connected staff member, set their app +
 *             auth email to the HRIS personal email and stamp jarvis_id +
 *             office_email. The "same email" majority is matched automatically;
 *             the "different email" cases come from the per-app overrides file.
 *             Email change does NOT revoke sessions (decision 2026-12-15): people
 *             stay logged in and move to Jarvis on their next fresh login.
 *   --deactivate: additionally set active=false AND revoke sessions for the
 *             leavers listed in the overrides file (they are out of HRIS).
 *
 * Safe by default: prints a plan and changes NOTHING unless --apply is passed.
 * Idempotent: re-running only fixes what is not already aligned.
 *
 * Env: APP=mcn|msdps|cdps, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 *      JARVIS_API_KEY, JARVIS_BASE_URL (optional).
 * Data: ./jarvis_align.<APP>.json  ({ align:[{appEmail,hrisEmail}], deactivate:[email] })
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const APP = (process.env.APP || "").toLowerCase();
const APPS = {
  mcn: { table: "team_members", authIdCol: "id", emailCol: "email" },
  msdps: { table: "employees", authIdCol: "id", emailCol: "email" },
  cdps: { table: "employees", authIdCol: "auth_user_id", emailCol: "email" },
};
const cfg = APPS[APP];
if (!cfg) { console.error("Set APP=mcn|msdps|cdps"); process.exit(1); }

const APPLY = process.argv.includes("--apply");
const DO_DEACTIVATE = process.argv.includes("--deactivate");
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const JARVIS_BASE = (process.env.JARVIS_BASE_URL || "https://jarvis.smarketing.id/api/v1").replace(/\/$/, "");
const JARVIS_KEY = process.env.JARVIS_API_KEY;
if (!SUPABASE_URL || !SERVICE_KEY || !JARVIS_KEY) {
  console.error("Need SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JARVIS_API_KEY"); process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, `jarvis_align.${APP}.json`), "utf8"));
const overrides = new Map((data.align || []).map((r) => [r.appEmail.toLowerCase(), r.hrisEmail.toLowerCase()]));
const deactivateList = new Set((data.deactivate || []).map((e) => e.toLowerCase()));

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const lc = (s) => (s || "").trim().toLowerCase();

async function jarvisActive() {
  const byPersonal = new Map(), byOffice = new Map();
  for (let page = 1, pages = 1; page <= pages; page++) {
    const res = await fetch(`${JARVIS_BASE}/integrations/users?status=active&page=${page}&per_page=100`, {
      headers: { "X-API-Key": JARVIS_KEY, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`jarvis users ${res.status}`);
    const j = await res.json();
    pages = j.meta.total_pages;
    for (const p of j.data) {
      const person = { id: String(p.id), personal: lc(p.personal_email), office: lc(p.office_email), name: p.name };
      if (person.personal) byPersonal.set(person.personal, person);
      if (person.office) byOffice.set(person.office, person);
    }
  }
  return { byPersonal, byOffice };
}

async function revokeSessions(authUid) {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${authUid}/logout`, {
    method: "POST", headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
}

async function main() {
  console.log(`== jarvis_align APP=${APP} ${APPLY ? "APPLY" : "DRY-RUN"}${DO_DEACTIVATE ? " +deactivate" : ""} ==`);
  const { byPersonal, byOffice } = await jarvisActive();

  const { data: rows, error } = await admin.from(cfg.table).select(`${cfg.authIdCol}, ${cfg.emailCol}, jarvis_id, office_email`);
  if (error) throw new Error(error.message);

  const plan = { aligned: [], emailChanged: [], skipped: 0, deactivated: [] };
  for (const row of rows) {
    const authUid = row[cfg.authIdCol];
    const appEmail = lc(row[cfg.emailCol]);
    if (!authUid || !appEmail) { plan.skipped++; continue; }
    const target = overrides.has(appEmail)
      ? byPersonal.get(overrides.get(appEmail)) || byOffice.get(overrides.get(appEmail))
      : byPersonal.get(appEmail) || byOffice.get(appEmail);
    if (!target) { plan.skipped++; continue; } // sharing / local / not in active HRIS

    const newEmail = target.personal || appEmail;
    const needEmail = newEmail !== appEmail;
    const needStamp = row.jarvis_id !== target.id || lc(row.office_email) !== target.office;
    if (!needEmail && !needStamp) continue; // already aligned

    plan.aligned.push({ appEmail, newEmail, id: target.id, name: target.name });
    if (needEmail) plan.emailChanged.push(`${appEmail} -> ${newEmail}`);
    if (APPLY) {
      if (needEmail) {
        const { error: e1 } = await admin.auth.admin.updateUserById(authUid, { email: newEmail, email_confirm: true });
        if (e1) { console.error(`  AUTH FAIL ${appEmail}: ${e1.message}`); continue; }
      }
      const upd = { jarvis_id: target.id, office_email: target.office || null };
      if (needEmail) upd[cfg.emailCol] = newEmail;
      const { error: e2 } = await admin.from(cfg.table).update(upd).eq(cfg.authIdCol, authUid);
      if (e2) console.error(`  TABLE FAIL ${appEmail}: ${e2.message}`);
    }
  }

  if (DO_DEACTIVATE) {
    for (const email of deactivateList) {
      const { data: found } = await admin.from(cfg.table).select(`${cfg.authIdCol}, active`).eq(cfg.emailCol, email).maybeSingle();
      if (!found || found.active === false) continue;
      plan.deactivated.push(email);
      if (APPLY) {
        await admin.from(cfg.table).update({ active: false }).eq(cfg.authIdCol, found[cfg.authIdCol]);
        await revokeSessions(found[cfg.authIdCol]);
      }
    }
  }

  console.log(`align: ${plan.aligned.length} (email changed: ${plan.emailChanged.length}), skipped: ${plan.skipped}, deactivate: ${plan.deactivated.length}`);
  for (const e of plan.emailChanged) console.log("  email:", e);
  for (const e of plan.deactivated) console.log("  deactivate:", e);
  if (!APPLY) console.log("(dry-run — pass --apply to write)");
}

main().catch((e) => { console.error(e); process.exit(1); });
