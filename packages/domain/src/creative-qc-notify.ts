/**
 * Notifikasi rantai QC Creative (PR-A, katalog v25 — keputusan
 * `docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md`).
 *
 * Modul kecil tanpa ketergantungan ke `creative.ts`/`task.ts` supaya KEDUANYA
 * bisa memakainya (task.ts memancarkan "masuk QC SMO" saat aset disubmit,
 * creative.ts memancarkan sisanya) tanpa import melingkar.
 *
 * Satu emisi PER BATCH per Brief, bukan per aset: dua belas aset yang
 * diloloskan sekaligus adalah SATU kabar bagi AM, bukan dua belas (pola yang
 * sama dengan `notifyAmOnRollupEdge`).
 *
 * Entity type:
 *   - `creative_brief`     → FE `/creative/briefs/{id}` (pihak Creative & AM)
 *   - `store_ops_qc_brief` → FE `/store-ops/qc-creative?brief={id}` (Store Ops
 *     tidak bisa membuka halaman Brief Creative; antreannya yang dituju).
 */
import { notification } from '@cdps/core';
import { executors, type Queryable } from '@cdps/db';
import type { permission } from '@cdps/core';

export const ENTITY_CREATIVE_BRIEF = 'creative_brief';
export const ENTITY_STORE_OPS_QC = 'store_ops_qc_brief';
export const STORE_OPS_DIVISION = 'Store Operation';

/** Karyawan aktif ber-peran efektif SMO (divisi Creative). */
export async function smoAktif(tx: Queryable): Promise<string[]> {
  const rows = await tx<{ employee_id: string }[]>`
    select e.employee_id
      from employees e
     where e.status_aktif
       and 'smo' = any(private.creative_peran_efektif(e.employee_id))
     order by e.employee_id`;
  return rows.map((r) => r.employee_id);
}

/** Karyawan aktif divisi CDPS Store Operation (staff maupun lead). */
export async function storeOpsAktif(tx: Queryable): Promise<string[]> {
  const rows = await tx<{ employee_id: string }[]>`
    select e.employee_id
      from employees e
      join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where e.status_aktif and rm.division = ${STORE_OPS_DIVISION}
     order by e.employee_id`;
  return rows.map((r) => r.employee_id);
}

async function ownerAm(tx: Queryable, briefId: string): Promise<string> {
  const r = await tx<{ am: string | null }[]>`select private.brief_owner_am(${briefId}) as am`;
  return r[0]?.am ?? '';
}

type Actor = permission.Actor;

/** Aset Brief ini disubmit → antrean QC SMO. */
export async function notifyMasukQcSmo(tx: Queryable, actor: Actor, briefId: string): Promise<void> {
  const smo = await smoAktif(tx);
  if (smo.length === 0) return;
  await notification.emit(executors(tx).notify, {
    event: notification.EVENTS.AsetMasukQcSmo, entityType: ENTITY_CREATIVE_BRIEF, entityId: briefId,
    actor: actor.employeeId, explicitRecipients: smo,
  });
}

/** Lolos QC SMO → AM pemilik klien. */
export async function notifyLolosQcSmo(tx: Queryable, actor: Actor, briefId: string): Promise<void> {
  const am = await ownerAm(tx, briefId);
  if (am === '') return;
  await notification.emit(executors(tx).notify, {
    event: notification.EVENTS.AsetLolosQcSmo, entityType: ENTITY_CREATIVE_BRIEF, entityId: briefId,
    actor: actor.employeeId, explicitRecipients: [am],
  });
}

/**
 * Revisi dari mana pun → PIC aset + Leader Creative (resolver explicitOrLeads,
 * divisi Creative). Revisi dari Store Ops juga ke AM pemilik (OD 22 Nov).
 */
export async function notifyRevisiQc(
  tx: Queryable, actor: Actor, briefId: string, pics: readonly string[], sertakanAm: boolean,
): Promise<void> {
  const to = new Set(pics.filter((p) => p !== ''));
  if (sertakanAm) {
    const am = await ownerAm(tx, briefId);
    if (am !== '') to.add(am);
  }
  await notification.emit(executors(tx).notify, {
    event: notification.EVENTS.AsetRevisiQc, entityType: ENTITY_CREATIVE_BRIEF, entityId: briefId,
    actor: actor.employeeId, division: 'Creative', explicitRecipients: [...to],
  });
}

/** Diteruskan AM → Store Ops (PIC pilihan AM bila ada, kalau tidak semua Store Ops aktif). */
export async function notifyDiteruskanStoreOps(
  tx: Queryable, actor: Actor, briefId: string, ditugaskanKe: readonly string[],
): Promise<void> {
  const target = ditugaskanKe.length > 0 ? [...new Set(ditugaskanKe)] : await storeOpsAktif(tx);
  if (target.length === 0) return;
  await notification.emit(executors(tx).notify, {
    event: notification.EVENTS.AsetDiteruskanStoreOps, entityType: ENTITY_STORE_OPS_QC, entityId: briefId,
    actor: actor.employeeId, explicitRecipients: target,
  });
}

/** Store Ops meloloskan → AM pemilik (siap Approve final). */
export async function notifyLolosQcStoreOps(tx: Queryable, actor: Actor, briefId: string): Promise<void> {
  const am = await ownerAm(tx, briefId);
  if (am === '') return;
  await notification.emit(executors(tx).notify, {
    event: notification.EVENTS.AsetLolosQcStoreOps, entityType: ENTITY_CREATIVE_BRIEF, entityId: briefId,
    actor: actor.employeeId, explicitRecipients: [am],
  });
}
