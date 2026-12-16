/**
 * Template pertanyaan Interview per jenis jasa (permintaan Tim Account, disetujui
 * pemilik 2026-11-19 — `docs/decisions/2026-11-19-template-pertanyaan-interview-per-jasa.md`).
 *
 * Satu jenis jasa (`master_services.id`) memegang daftar pertanyaan yang bisa
 * ditambah, diubah (label/hint), diurutkan, dan dinonaktifkan oleh Head of
 * Account (lead divisi Account) atau Director. Form Interview membaca template
 * untuk SETIAP layanan klien (`services`, kecuali yang di-void) dan
 * mengelompokkannya per layanan.
 *
 * ## Apa yang TIDAK berubah
 *
 *  - `interview_answer` tetap kunci (section, field_key). Template hanya memilih
 *    pertanyaan mana yang DITANYAKAN; jawaban yang sudah ada tidak disentuh, dan
 *    jawaban untuk pertanyaan yang kemudian dinonaktifkan tetap terbaca.
 *  - Scorer Blok C. Ke-15 field skor lahir `terkunci` — boleh diganti label/hint/
 *    urutannya, tidak boleh dinonaktifkan (CHECK `ck_itv_tpl_terkunci_aktif`;
 *    TS menolak lebih dulu dengan pesan BI).
 *
 * ## Penegakan
 *
 * Tabel RLS default-deny (pola `kualifikasi_config`): semua baca/tulis lewat
 * service-role sesudah gerbang di modul ini. Setiap tulis menambah baris
 * `audit_log` (entity_type `interview_pertanyaan_template`). DELETE diblok
 * trigger — nonaktifkan saja.
 */

import { interview as iv, permission } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import { ACCOUNT_DIVISION, ForbiddenError, NotFoundError, ValidationError, type Actor } from './account';
import { canReadInterview } from './interview';

export { ForbiddenError, NotFoundError, ValidationError };

const ENTITY = 'interview_pertanyaan_template';
const VOIDED_SERVICE = '[Cancelled — Service Voided]';
/** Refund (2026-12-11) — terminal, diperlakukan sama dengan Voided. */
const REFUNDED_SERVICE = '[Cancelled — Service Refunded]';

// ---------------------------------------------------------------------------
// Pesan BI (CLAUDE.md §5)
// ---------------------------------------------------------------------------
export const MSG_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
export const MSG_FORBIDDEN = '[anda tidak memiliki akses untuk mengubah template pertanyaan interview]';
export const MSG_FORBIDDEN_READ = '[anda tidak memiliki akses ke template pertanyaan interview]';
export const MSG_NOT_FOUND = '[pertanyaan template tidak ditemukan]';
export const MSG_SERVICE_NOT_FOUND = '[jenis jasa tidak ditemukan]';
export const MSG_TERKUNCI = '[pertanyaan skor tidak dapat dinonaktifkan]';
export const MSG_URUTAN_TIDAK_SAH = '[urutan pertanyaan tidak valid, muat ulang halaman lalu coba lagi]';
export const MSG_ITV_FORBIDDEN = '[Anda tidak memiliki akses ke interview ini.]';
export const MSG_ITV_NOT_FOUND = '[interview tidak ditemukan]';

/** Bagian Blok B yang boleh dipakai pertanyaan (cermin `ck_itv_tpl_section`). */
export const SECTIONS = ['B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11'] as const;
/** Tipe isian yang boleh dipakai pertanyaan TAMBAHAN (enum hanya untuk katalog bawaan). */
export const TIPE_KUSTOM = ['teks', 'angka', 'persen', 'money'] as const;
export type TipeKustom = (typeof TIPE_KUSTOM)[number];

const LABEL_MAX = 500;

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

/** canManageTemplate: Head of Account (lead divisi Account) atau Director. OD tidak (read-only). */
export function canManageTemplate(actor: Actor): boolean {
  return permission.isSpv(actor, ACCOUNT_DIVISION);
}

/** canReadTemplate: siapa pun yang mengelola, OD/Director, dan staf divisi Account (AM pengisi form). */
export function canReadTemplate(actor: Actor): boolean {
  return canManageTemplate(actor) || permission.canReadAll(actor) || permission.inDivision(actor, ACCOUNT_DIVISION);
}

// ---------------------------------------------------------------------------
// Bentuk
// ---------------------------------------------------------------------------

export interface Pertanyaan {
  id: number;
  masterServiceId: string;
  section: string;
  fieldKey: string;
  label: string;
  tipe: string;
  hint: string | null;
  urutan: number;
  aktif: boolean;
  terkunci: boolean;
  /** Field skor Blok C (turunan `SCORED_FIELD_KEYS`, bukan kolom). */
  scored: boolean;
  updatedAt: string;
  updatedBy: string;
}

interface Row {
  id: string | number;
  master_service_id: string;
  section: string;
  field_key: string;
  label: string;
  tipe: string;
  hint: string | null;
  urutan: number;
  aktif: boolean;
  terkunci: boolean;
  updated_at: Date | string;
  updated_by: string;
}

function rowToPertanyaan(r: Row): Pertanyaan {
  return {
    id: Number(r.id),
    masterServiceId: r.master_service_id,
    section: r.section,
    fieldKey: r.field_key,
    label: r.label,
    tipe: r.tipe,
    hint: r.hint ?? null,
    urutan: r.urutan,
    aktif: r.aktif,
    terkunci: r.terkunci,
    scored: iv.isScoredField(r.field_key),
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
    updatedBy: r.updated_by,
  };
}

function snapshot(p: Pertanyaan): Record<string, unknown> {
  return { label: p.label, hint: p.hint, urutan: p.urutan, aktif: p.aktif };
}

// ---------------------------------------------------------------------------
// Admin reads
// ---------------------------------------------------------------------------

/** listTemplate: semua pertanyaan satu jenis jasa (termasuk nonaktif), urut tampil. */
export async function listTemplate(sql: Queryable, actor: Actor, masterServiceId: string): Promise<Pertanyaan[]> {
  if (!canReadTemplate(actor)) throw new ForbiddenError(MSG_FORBIDDEN_READ);
  const id = (masterServiceId ?? '').trim();
  if (id === '') throw new ValidationError(MSG_INCOMPLETE);
  const rows = await sql<Row[]>`
    select * from interview_pertanyaan_template
     where master_service_id = ${id}
     order by urutan, id`;
  return rows.map(rowToPertanyaan);
}

// ---------------------------------------------------------------------------
// Admin writes
// ---------------------------------------------------------------------------

export interface CreatePertanyaanInput {
  masterServiceId: string;
  section: string;
  label: string;
  tipe: string;
  hint?: string | null;
}

function normLabel(label: unknown): string {
  return typeof label === 'string' ? label.trim() : '';
}

function normHint(hint: unknown): string | null {
  if (typeof hint !== 'string') return null;
  const t = hint.trim();
  return t === '' ? null : t;
}

/**
 * createPertanyaan menambah pertanyaan kustom (`Q-<n>`) di akhir urutan jenis
 * jasa itu. Validasi wajib-isi berjalan SEBELUM kunci di-mint (konvensi #1).
 */
export async function createPertanyaan(sql: Sql, actor: Actor, input: CreatePertanyaanInput): Promise<Pertanyaan> {
  if (!canManageTemplate(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  const masterServiceId = (input.masterServiceId ?? '').trim();
  const section = (input.section ?? '').trim();
  const label = normLabel(input.label);
  const tipe = (input.tipe ?? '').trim();
  if (
    masterServiceId === '' ||
    label === '' ||
    label.length > LABEL_MAX ||
    !(SECTIONS as readonly string[]).includes(section) ||
    !(TIPE_KUSTOM as readonly string[]).includes(tipe)
  ) {
    throw new ValidationError(MSG_INCOMPLETE);
  }
  return withTransaction(sql, async (tx) => {
    const svc = await tx<{ id: string }[]>`select id from master_services where id = ${masterServiceId}`;
    if (svc.length === 0) throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    const [{ n }] = await tx<{ n: string }[]>`select nextval('interview_pertanyaan_kustom_seq')::text as n`;
    const rows = await tx<Row[]>`
      insert into interview_pertanyaan_template
        (master_service_id, section, field_key, label, tipe, hint, urutan, created_by, updated_by)
      values (
        ${masterServiceId}, ${section}, ${'Q-' + n}, ${label}, ${tipe}, ${normHint(input.hint)},
        (select coalesce(max(urutan), 0) + 10 from interview_pertanyaan_template
          where master_service_id = ${masterServiceId}),
        ${actor.employeeId}, ${actor.employeeId})
      returning *`;
    const p = rowToPertanyaan(rows[0]);
    await executors(tx).audit.insertAudit({
      entityType: ENTITY,
      entityId: String(p.id),
      actorEmployeeId: actor.employeeId,
      action: 'create',
      beforeJson: null,
      afterJson: { master_service_id: p.masterServiceId, section: p.section, field_key: p.fieldKey, tipe: p.tipe, ...snapshot(p) },
      createdBy: actor.employeeId,
    });
    return p;
  });
}

export interface UpdatePertanyaanInput {
  label?: string;
  hint?: string | null;
  aktif?: boolean;
}

/**
 * updatePertanyaan mengubah label/hint dan/atau status aktif. Field skor
 * (`terkunci`) tidak bisa dinonaktifkan. Kunci, bagian, dan tipe immutable
 * (trigger `itv_tpl_guard`) — sengaja tidak ditawarkan di input ini.
 */
export async function updatePertanyaan(sql: Sql, actor: Actor, id: number, input: UpdatePertanyaanInput): Promise<Pertanyaan> {
  if (!canManageTemplate(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  if (!Number.isInteger(id) || id <= 0) throw new NotFoundError(MSG_NOT_FOUND);
  return withTransaction(sql, async (tx) => {
    const cur = await tx<Row[]>`select * from interview_pertanyaan_template where id = ${id} for update`;
    if (cur.length === 0) throw new NotFoundError(MSG_NOT_FOUND);
    const before = rowToPertanyaan(cur[0]);

    const label = input.label === undefined ? before.label : normLabel(input.label);
    if (label === '' || label.length > LABEL_MAX) throw new ValidationError(MSG_INCOMPLETE);
    const hint = input.hint === undefined ? before.hint : normHint(input.hint);
    const aktif = input.aktif === undefined ? before.aktif : input.aktif === true;
    if (before.terkunci && !aktif) throw new ValidationError(MSG_TERKUNCI);

    if (label === before.label && hint === before.hint && aktif === before.aktif) return before;

    const rows = await tx<Row[]>`
      update interview_pertanyaan_template
         set label = ${label}, hint = ${hint}, aktif = ${aktif},
             updated_at = now(), updated_by = ${actor.employeeId}
       where id = ${id}
      returning *`;
    const after = rowToPertanyaan(rows[0]);
    await executors(tx).audit.insertAudit({
      entityType: ENTITY,
      entityId: String(id),
      actorEmployeeId: actor.employeeId,
      action: before.aktif !== after.aktif ? (after.aktif ? 'activate' : 'deactivate') : 'update',
      beforeJson: snapshot(before),
      afterJson: snapshot(after),
      createdBy: actor.employeeId,
    });
    return after;
  });
}

/**
 * reorderTemplate menyetel urutan seluruh pertanyaan satu jenis jasa sesuai
 * daftar `ids`. Daftar wajib memuat TEPAT semua baris jasa itu (aktif maupun
 * tidak) — daftar basi dari tab lain ditolak, bukan ditebak.
 */
export async function reorderTemplate(sql: Sql, actor: Actor, masterServiceId: string, ids: number[]): Promise<Pertanyaan[]> {
  if (!canManageTemplate(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  const svcId = (masterServiceId ?? '').trim();
  if (svcId === '' || !Array.isArray(ids) || ids.length === 0) throw new ValidationError(MSG_INCOMPLETE);
  return withTransaction(sql, async (tx) => {
    const cur = await tx<Row[]>`
      select * from interview_pertanyaan_template
       where master_service_id = ${svcId}
       order by urutan, id
       for update`;
    const have = new Set(cur.map((r) => Number(r.id)));
    const uniq = new Set(ids);
    if (uniq.size !== ids.length || uniq.size !== have.size || ids.some((i) => !have.has(i))) {
      throw new ValidationError(MSG_URUTAN_TIDAK_SAH);
    }
    const beforeOrder = cur.map((r) => Number(r.id));
    for (let i = 0; i < ids.length; i++) {
      const urutan = (i + 1) * 10;
      const row = cur.find((r) => Number(r.id) === ids[i])!;
      if (row.urutan === urutan) continue;
      await tx`
        update interview_pertanyaan_template
           set urutan = ${urutan}, updated_at = now(), updated_by = ${actor.employeeId}
         where id = ${ids[i]}`;
    }
    await executors(tx).audit.insertAudit({
      entityType: ENTITY,
      entityId: svcId,
      actorEmployeeId: actor.employeeId,
      action: 'reorder',
      beforeJson: { urutan: beforeOrder },
      afterJson: { urutan: ids },
      createdBy: actor.employeeId,
    });
    const rows = await tx<Row[]>`
      select * from interview_pertanyaan_template where master_service_id = ${svcId} order by urutan, id`;
    return rows.map(rowToPertanyaan);
  });
}

// ---------------------------------------------------------------------------
// Form Interview — pertanyaan aktif per layanan klien
// ---------------------------------------------------------------------------

export interface FormGroup {
  /** `services.id` (SVC-) layanan klien. */
  serviceId: string;
  masterServiceId: string;
  /** Nama layanan (snapshot saat closing, `services.name`). */
  namaLayanan: string;
  /** True bila ini layanan yang menjadi konteks interview (`interview.service_id`). */
  utama: boolean;
  /**
   * SEMUA pertanyaan jenis jasa itu, termasuk yang nonaktif (`aktif=false`).
   * Form hanya MENANYAKAN yang aktif; yang nonaktif dikirim supaya jawaban lama
   * untuk pertanyaan yang sudah dipensiunkan tetap tampil dengan labelnya.
   */
  pertanyaan: Pertanyaan[];
}

/**
 * getInterviewForm mengembalikan template (aktif + nonaktif) untuk setiap layanan klien
 * interview ini (kecuali yang di-void), satu grup per layanan. Layanan konteks
 * interview didahulukan, sisanya urut waktu closing. Dua layanan dengan jenis
 * jasa sama tetap dua grup — penggandaan kunci diselesaikan di FE (satu kunci =
 * satu kotak isian, karena jawaban berkunci per interview, bukan per layanan).
 *
 * Gerbang baca = gerbang baca interview penuh (`canReadInterview`).
 */
export async function getInterviewForm(sql: Queryable, actor: Actor, interviewId: string): Promise<FormGroup[]> {
  const scope = await sql<{ client_id: string; service_id: string | null; assigned_am_id: string | null }[]>`
    select i.client_id, i.service_id, c.assigned_am_id
      from interview i join clients c on c.id = i.client_id
     where i.id = ${interviewId}`;
  if (scope.length === 0) throw new NotFoundError(MSG_ITV_NOT_FOUND);
  const { client_id: clientId, service_id: serviceId, assigned_am_id: ownerAm } = scope[0];
  if (!canReadInterview(actor, ownerAm)) throw new ForbiddenError(MSG_ITV_FORBIDDEN);

  const services = await sql<{ id: string; master_service_id: string; name: string }[]>`
    select id, master_service_id, name
      from services
     where client_id = ${clientId}
       and (status not in (${VOIDED_SERVICE}, ${REFUNDED_SERVICE}) or id = ${serviceId})
     order by (id = ${serviceId}) desc nulls last, created_at, id`;
  if (services.length === 0) return [];

  const masterIds = [...new Set(services.map((s) => s.master_service_id))];
  const rows = await sql<Row[]>`
    select * from interview_pertanyaan_template
     where master_service_id = any(${masterIds})
     order by urutan, id`;
  const byMaster = new Map<string, Pertanyaan[]>();
  for (const r of rows) {
    const p = rowToPertanyaan(r);
    const list = byMaster.get(p.masterServiceId) ?? [];
    list.push(p);
    byMaster.set(p.masterServiceId, list);
  }
  return services.map((s) => ({
    serviceId: s.id,
    masterServiceId: s.master_service_id,
    namaLayanan: s.name,
    utama: s.id === serviceId,
    pertanyaan: byMaster.get(s.master_service_id) ?? [],
  }));
}
