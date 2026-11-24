/**
 * Antrean & peran rantai QC Creative (PR-A — keputusan
 * `docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md`).
 *
 * Mesin keputusan QC (gerbang, batch, langkah) ada di `creative.ts`
 * (`qcAksiBatch`, `canQcAksi`). Berkas ini memegang sisi BACA lintas-Brief dan
 * pengaturan peran:
 *
 *   - `listSmoQcQueue`      antrean QC SMO (aset [Submitted] Brief Creative)
 *   - `listStoreOpsQcQueue` antrean QC Store Operation (aset diteruskan AM)
 *   - `listRevisiQueue`     antrean Leader "Revisi — tentukan PIC"
 *   - `listBriefQcStatus`   posisi QC + riwayat langkah per aset satu Brief
 *   - `getPeranSaya` / `listPeranPic` / `setPeranPic`  peran Tim Creative
 *
 * Ketiga antrean lintas-Brief WAJIB diberi klien service-role (pola
 * `creative.listMyAssets`): join `services`→`clients` di bawah RLS menghapus
 * baris untuk divisi pelaksana (jebakan O52), jadi gerbangnya dievaluasi
 * EKSPLISIT di sini sebelum satu baris pun dibaca, dan filter WHERE yang keras
 * adalah scope-nya.
 */
import { bi, permission } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import {
  canSeeAsset,
  CREATIVE_DIVISION,
  ForbiddenError,
  MSG_ASSET_FORBIDDEN,
  MSG_BRIEF_NOT_FOUND,
  NotFoundError,
  STORE_OPS_DIVISION,
  ValidationError,
  type Actor,
  type QcPosisi,
} from './creative';

export const PERAN_CREATIVE = ['smo', 'content_strategist', 'content_creator'] as const;
export type PeranCreative = (typeof PERAN_CREATIVE)[number];

export const MSG_QC_QUEUE_FORBIDDEN = '[anda tidak memiliki akses ke antrean QC ini]';
export const MSG_PERAN_FORBIDDEN = '[hanya Leader divisi Creative yang dapat mengatur peran tim Creative]';
export const MSG_PERAN_TIDAK_VALID = '[peran tidak valid: pilih smo, content_strategist, atau content_creator]';
export const MSG_PERAN_KARYAWAN_TIDAK_VALID = '[karyawan harus anggota divisi Creative yang aktif]';

/** Audit action perubahan peran (entity `employee`). */
export const AUDIT_PERAN_SET = 'creative_peran.set';

/** Peran efektif seorang karyawan (`private.creative_peran_efektif`). */
export async function peranOf(sql: Queryable, employeeId: string): Promise<PeranCreative[]> {
  if (employeeId === '') return [];
  const r = await sql<{ p: string[] | null }[]>`select private.creative_peran_efektif(${employeeId}) as p`;
  return (r[0]?.p ?? []).filter((x): x is PeranCreative => (PERAN_CREATIVE as readonly string[]).includes(x));
}

/** GET /creative/peran-saya — peran efektif caller (FE menyalakan tombol QC). */
export async function getPeranSaya(sql: Queryable, actor: Actor): Promise<PeranCreative[]> {
  return peranOf(sql, actor.employeeId);
}

const isCreativeLead = (a: Actor): boolean => permission.isLead(a, CREATIVE_DIVISION);
const isStoreOps = (a: Actor): boolean =>
  a.role.division === STORE_OPS_DIVISION
  && (a.role.level === permission.LevelStaff || a.role.level === permission.LevelLead);

// ---------------------------------------------------------------------------
// Antrean QC SMO
// ---------------------------------------------------------------------------

export interface SmoQcItem {
  assetId: string;
  briefId: string;
  briefTitle: string;
  clientId: string;
  clientNama: string;
  assetType: string;
  sequenceNo: number;
  assignedPic: string;
  picNama: string;
  outputLink: string;
  submittedAt: Date | null;
  /** Jumlah pengembalian sebelumnya (semua pintu) — konteks, bukan Revision Count. */
  pernahDikembalikan: number;
}

export interface SmoQcQueue {
  items: SmoQcItem[];
  menunggu: number;
  lolosHariIni: number;
  revisiHariIni: number;
}

/** Gerbang antrean QC SMO: SMO, Leader Creative, Director, OD (baca). */
export async function canSeeSmoQueue(sql: Queryable, actor: Actor): Promise<boolean> {
  if (permission.canReadAll(actor) || isCreativeLead(actor)) return true;
  return (await peranOf(sql, actor.employeeId)).includes('smo');
}

/** listSmoQcQueue — aset [Submitted] seluruh Brief Creative. SERVICE-ROLE. */
export async function listSmoQcQueue(sql: Queryable, actor: Actor): Promise<SmoQcQueue> {
  if (!(await canSeeSmoQueue(sql, actor))) {
    throw new ForbiddenError(MSG_QC_QUEUE_FORBIDDEN);
  }
  const rows = await sql<{
    id: string; brief_id: string; brief_title: string; client_id: string; client_nama: string;
    asset_type: string; sequence_no: number; assigned_pic: string | null; pic_nama: string | null;
    output_link: string | null; submitted_at: Date | null; pernah: string;
  }[]>`
    select a.id, a.brief_id, b.title as brief_title, sv.client_id, c.toko as client_nama,
           a.asset_type, a.sequence_no, a.assigned_pic,
           private.employee_display_name(a.assigned_pic) as pic_nama, a.output_link,
           (select max(l.created_at) from audit_log l
             where l.entity_type = 'asset' and l.entity_id = a.id
               and l.action = 'transition:[In Progress]->[Submitted]') as submitted_at,
           (select count(*) from asset_qc_langkah q where q.asset_id = a.id and q.keputusan = 'revisi') as pernah
      from assets a
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
     where a.status = '[Submitted]' and b.assigned_division = ${CREATIVE_DIVISION}
     order by submitted_at asc nulls last, a.brief_id, a.sequence_no`;
  const hari = await sql<{ lolos: string; revisi: string }[]>`
    select count(*) filter (where keputusan = 'lolos') as lolos,
           count(*) filter (where keputusan = 'revisi') as revisi
      from asset_qc_langkah
     where langkah = 'smo_qc'
       and (created_at at time zone 'Asia/Jakarta')::date = (now() at time zone 'Asia/Jakarta')::date`;
  return {
    items: rows.map((r) => ({
      assetId: r.id, briefId: r.brief_id, briefTitle: r.brief_title, clientId: r.client_id, clientNama: r.client_nama,
      assetType: r.asset_type, sequenceNo: Number(r.sequence_no), assignedPic: r.assigned_pic ?? '',
      picNama: r.pic_nama ?? '', outputLink: r.output_link ?? '', submittedAt: r.submitted_at,
      pernahDikembalikan: Number(r.pernah),
    })),
    menunggu: rows.length,
    lolosHariIni: Number(hari[0]?.lolos ?? 0),
    revisiHariIni: Number(hari[0]?.revisi ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Antrean QC Store Operation
// ---------------------------------------------------------------------------

export interface StoreOpsQcItem {
  assetId: string;
  sequenceNo: number;
  assetType: string;
  outputLink: string;
  status: string;
  briefId: string;
  briefTitle: string;
  deliverableType: string;
  quantityTarget: number;
  briefInstruksi: string;
  briefReferensi: string;
  briefDueDate: string | null;
  clientId: string;
  clientNama: string;
  diteruskanAt: Date;
  amId: string;
  amNama: string;
  catatanAm: string | null;
  ditugaskanKe: string | null;
  ditugaskanNama: string | null;
}

/** Gerbang antrean Store Ops: divisi Store Operation (staff/lead), Director, OD (baca). */
export function canSeeStoreOpsQueue(actor: Actor): boolean {
  return permission.canReadAll(actor) || isStoreOps(actor);
}

/** listStoreOpsQcQueue — aset yang sedang menunggu QC Store Ops (lintas Brief). SERVICE-ROLE. */
export async function listStoreOpsQcQueue(sql: Queryable, actor: Actor): Promise<StoreOpsQcItem[]> {
  if (!canSeeStoreOpsQueue(actor)) {
    throw new ForbiddenError(MSG_QC_QUEUE_FORBIDDEN);
  }
  const rows = await sql<{
    id: string; sequence_no: number; asset_type: string; output_link: string | null; status: string;
    brief_id: string; brief_title: string; deliverable_type: string; quantity_target: number;
    instructions: string | null; reference_attachments: string | null; due_date: string | null;
    client_id: string; client_nama: string; diteruskan_at: Date; am_id: string; am_nama: string | null;
    catatan: string | null; ditugaskan_ke: string | null; ditugaskan_nama: string | null;
  }[]>`
    select a.id, a.sequence_no, a.asset_type, a.output_link, a.status,
           b.id as brief_id, b.title as brief_title, b.deliverable_type, b.quantity_target,
           b.instructions, b.reference_attachments, to_char(b.due_date, 'YYYY-MM-DD') as due_date,
           sv.client_id, c.toko as client_nama,
           q.created_at as diteruskan_at, q.actor_id as am_id,
           private.employee_display_name(q.actor_id) as am_nama, q.catatan,
           q.ditugaskan_ke, private.employee_display_name(q.ditugaskan_ke) as ditugaskan_nama
      from v_asset_qc_posisi p
      join assets a on a.id = p.asset_id
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
      join asset_qc_langkah q on q.id = p.langkah_terakhir_id
     where p.posisi = 'store_ops_qc'
     order by q.created_at asc, a.brief_id, a.sequence_no`;
  return rows.map((r) => ({
    assetId: r.id, sequenceNo: Number(r.sequence_no), assetType: r.asset_type, outputLink: r.output_link ?? '',
    status: r.status, briefId: r.brief_id, briefTitle: r.brief_title, deliverableType: r.deliverable_type,
    quantityTarget: Number(r.quantity_target), briefInstruksi: r.instructions ?? '', briefReferensi: r.reference_attachments ?? '',
    briefDueDate: r.due_date, clientId: r.client_id, clientNama: r.client_nama, diteruskanAt: r.diteruskan_at,
    amId: r.am_id, amNama: r.am_nama ?? '', catatanAm: r.catatan, ditugaskanKe: r.ditugaskan_ke,
    ditugaskanNama: r.ditugaskan_nama,
  }));
}

// ---------------------------------------------------------------------------
// Antrean Leader "Revisi — tentukan PIC"
// ---------------------------------------------------------------------------

export type AsalRevisi = 'smo' | 'am' | 'store_ops';

export interface RevisiItem {
  assetId: string;
  sequenceNo: number;
  assetType: string;
  briefId: string;
  briefTitle: string;
  clientId: string;
  clientNama: string;
  assignedPic: string;
  picNama: string;
  asal: AsalRevisi;
  catatan: string | null;
  outputLinkSebelumnya: string | null;
  dikembalikanOleh: string;
  dikembalikanOlehNama: string;
  dikembalikanAt: Date | null;
}

/** Gerbang antrean revisi Leader: Leader Creative, Director, OD (baca). */
export function canSeeRevisiQueue(actor: Actor): boolean {
  return permission.canReadAll(actor) || isCreativeLead(actor);
}

const ASAL: Record<string, AsalRevisi> = { smo_qc: 'smo', am_review: 'am', store_ops_qc: 'store_ops' };

/** listRevisiQueue — aset Creative [Revision Requested] + asal & catatannya. SERVICE-ROLE. */
export async function listRevisiQueue(sql: Queryable, actor: Actor): Promise<RevisiItem[]> {
  if (!canSeeRevisiQueue(actor)) {
    throw new ForbiddenError(MSG_QC_QUEUE_FORBIDDEN);
  }
  const rows = await sql<{
    id: string; sequence_no: number; asset_type: string; brief_id: string; brief_title: string;
    client_id: string; client_nama: string; assigned_pic: string | null; pic_nama: string | null;
    langkah: string | null; catatan: string | null; snapshot: string | null; oleh: string | null;
    oleh_nama: string | null; at: Date | null;
  }[]>`
    select a.id, a.sequence_no, a.asset_type, a.brief_id, b.title as brief_title, sv.client_id,
           c.toko as client_nama, a.assigned_pic, private.employee_display_name(a.assigned_pic) as pic_nama,
           q.langkah, q.catatan, q.output_link_snapshot as snapshot, q.actor_id as oleh,
           private.employee_display_name(q.actor_id) as oleh_nama, q.created_at as at
      from assets a
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
      left join lateral (
            select x.langkah, x.catatan, x.output_link_snapshot, x.actor_id, x.created_at
              from asset_qc_langkah x
             where x.asset_id = a.id and x.keputusan = 'revisi'
             order by x.created_at desc, x.id desc limit 1) q on true
     where a.status = '[Revision Requested]' and b.assigned_division = ${CREATIVE_DIVISION}
     order by q.created_at asc nulls first, a.brief_id, a.sequence_no`;
  return rows.map((r) => ({
    assetId: r.id, sequenceNo: Number(r.sequence_no), assetType: r.asset_type, briefId: r.brief_id,
    briefTitle: r.brief_title, clientId: r.client_id, clientNama: r.client_nama,
    assignedPic: r.assigned_pic ?? '', picNama: r.pic_nama ?? '',
    asal: ASAL[r.langkah ?? 'am_review'] ?? 'am', catatan: r.catatan, outputLinkSebelumnya: r.snapshot,
    dikembalikanOleh: r.oleh ?? '', dikembalikanOlehNama: r.oleh_nama ?? '', dikembalikanAt: r.at,
  }));
}

// ---------------------------------------------------------------------------
// Posisi + riwayat QC per aset satu Brief
// ---------------------------------------------------------------------------

export interface QcLangkahItem {
  id: number;
  langkah: string;
  keputusan: string;
  catatan: string | null;
  outputLinkSnapshot: string | null;
  ditugaskanKe: string | null;
  actorId: string;
  actorNama: string;
  createdAt: Date;
}

export interface AssetQcStatus {
  assetId: string;
  status: string;
  posisi: QcPosisi | null;
  riwayat: QcLangkahItem[];
}

/**
 * listBriefQcStatus — posisi QC dan riwayat langkah setiap aset sebuah Brief.
 * Gerbang baca = `listBriefAssets` (canSeeAsset di level Brief); baris disaring
 * RLS (`readAsActor`) sehingga staff hanya melihat asetnya sendiri.
 */
export async function listBriefQcStatus(sql: Queryable, actor: Actor, briefId: string): Promise<AssetQcStatus[]> {
  const owner = await sql<{ assigned_division: string; assigned_am_id: string | null }[]>`
    select b.assigned_division, private.brief_owner_am(b.id) as assigned_am_id from briefs b where b.id = ${briefId}`;
  if (owner.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  if (!canSeeAsset(actor, owner[0].assigned_am_id ?? '', owner[0].assigned_division)
      && !isStoreOps(actor)) {
    throw new ForbiddenError(MSG_ASSET_FORBIDDEN);
  }
  const assets = await sql<{ id: string; status: string; posisi: QcPosisi | null }[]>`
    select a.id, a.status, p.posisi
      from assets a
      join v_asset_qc_posisi p on p.asset_id = a.id
     where a.brief_id = ${briefId}
     order by a.sequence_no asc`;
  if (assets.length === 0) return [];
  const langkah = await sql<{
    id: string; asset_id: string; langkah: string; keputusan: string; catatan: string | null;
    output_link_snapshot: string | null; ditugaskan_ke: string | null; actor_id: string; actor_nama: string | null;
    created_at: Date;
  }[]>`
    select q.id, q.asset_id, q.langkah, q.keputusan, q.catatan, q.output_link_snapshot, q.ditugaskan_ke,
           q.actor_id, private.employee_display_name(q.actor_id) as actor_nama, q.created_at
      from asset_qc_langkah q
     where q.asset_id = any(${assets.map((a) => a.id)})
     order by q.created_at desc, q.id desc`;
  const per = new Map<string, QcLangkahItem[]>();
  for (const l of langkah) {
    const list = per.get(l.asset_id) ?? [];
    list.push({
      id: Number(l.id), langkah: l.langkah, keputusan: l.keputusan, catatan: l.catatan,
      outputLinkSnapshot: l.output_link_snapshot, ditugaskanKe: l.ditugaskan_ke, actorId: l.actor_id,
      actorNama: l.actor_nama ?? '', createdAt: l.created_at,
    });
    per.set(l.asset_id, list);
  }
  return assets.map((a) => ({ assetId: a.id, status: a.status, posisi: a.posisi, riwayat: per.get(a.id) ?? [] }));
}

// ---------------------------------------------------------------------------
// Peran Tim Creative
// ---------------------------------------------------------------------------

export interface PeranPicRow {
  employeeId: string;
  nama: string;
  jabatan: string;
  level: string;
  peran: PeranCreative[];
  /** `diatur` = ada baris creative_peran_pic; `bawaan` = turunan jabatan. */
  sumber: 'diatur' | 'bawaan';
}

/** Siapa boleh melihat daftar peran: Creative (semua level), Account, OD/Director. */
export function canSeePeranPic(actor: Actor): boolean {
  return permission.canReadAll(actor)
    || actor.role.division === CREATIVE_DIVISION
    || actor.role.division === 'Account';
}

/** Siapa boleh mengatur peran: Leader Creative / Director. */
export function canSetPeranPic(actor: Actor): boolean {
  return actor.role.director || isCreativeLead(actor);
}

export async function listPeranPic(sql: Queryable, actor: Actor): Promise<PeranPicRow[]> {
  if (!canSeePeranPic(actor)) {
    throw new ForbiddenError(MSG_QC_QUEUE_FORBIDDEN);
  }
  const rows = await sql<{ employee_id: string; nama: string; jabatan: string; level: string; peran: string[]; diatur: boolean }[]>`
    select e.employee_id, e.nama, e.jabatan, rm.level,
           private.creative_peran_efektif(e.employee_id) as peran,
           exists (select 1 from creative_peran_pic p where p.employee_id = e.employee_id) as diatur
      from employees e
      join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where e.status_aktif and rm.division = ${CREATIVE_DIVISION}
     order by e.nama asc, e.employee_id asc`;
  return rows.map((r) => ({
    employeeId: r.employee_id, nama: r.nama, jabatan: r.jabatan, level: r.level,
    peran: (r.peran ?? []).filter((x): x is PeranCreative => (PERAN_CREATIVE as readonly string[]).includes(x)),
    sumber: r.diatur ? 'diatur' : 'bawaan',
  }));
}

/**
 * setPeranPic — Leader Creative / Director menetapkan peran seorang anggota
 * Creative aktif. Ketiga peran ditulis eksplisit (aktif true/false) sehingga
 * pilihan Leader menang atas peran bawaan jabatan. Riwayat: audit_log.
 */
export async function setPeranPic(sql: Sql, actor: Actor, employeeId: string, peran: readonly string[]): Promise<PeranPicRow> {
  const id = (employeeId ?? '').trim();
  if (id === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  for (const p of peran) {
    if (!(PERAN_CREATIVE as readonly string[]).includes(p)) {
      throw new ValidationError(MSG_PERAN_TIDAK_VALID);
    }
  }
  if (!canSetPeranPic(actor)) {
    throw new ForbiddenError(MSG_PERAN_FORBIDDEN);
  }
  await withTransaction(sql, async (tx) => {
    const emp = await tx<{ status_aktif: boolean; division: string | null }[]>`
      select e.status_aktif, rm.division
        from employees e
        left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
       where e.employee_id = ${id}
       for update of e`;
    if (emp.length === 0 || !emp[0].status_aktif || emp[0].division !== CREATIVE_DIVISION) {
      throw new ValidationError(MSG_PERAN_KARYAWAN_TIDAK_VALID);
    }
    const before = await peranOf(tx, id);
    const want = new Set(peran);
    for (const p of PERAN_CREATIVE) {
      await tx`
        insert into creative_peran_pic (employee_id, peran, aktif, created_by, updated_by)
        values (${id}, ${p}, ${want.has(p)}, ${actor.employeeId}, ${actor.employeeId})
        on conflict (employee_id, peran) do update set aktif = excluded.aktif, updated_by = excluded.updated_by`;
    }
    const after = [...PERAN_CREATIVE].filter((p) => want.has(p));
    if (before.join(',') !== after.join(',')) {
      await executors(tx).audit.insertAudit({
        entityType: 'employee', entityId: id, actorEmployeeId: actor.employeeId, action: AUDIT_PERAN_SET,
        beforeJson: { peran: before }, afterJson: { peran: after }, createdBy: actor.employeeId,
      });
    }
  });
  const rows = await listPeranPic(sql, actor);
  const row = rows.find((r) => r.employeeId === id);
  if (!row) {
    throw new NotFoundError(MSG_PERAN_KARYAWAN_TIDAK_VALID);
  }
  return row;
}
