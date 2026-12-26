/**
 * Draft Kontrak (SPK) Otomatis — Data Kontrak → draft SPK dari template standar
 * Project Legal Council (`docs/legal/templates/`, dibaca saat RUNTIME).
 *
 * Permintaan Yohan (Direksi) 2026-12-15. Keputusan:
 * `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`.
 *
 * ## Alur
 *
 *   simpanData        Sales mengisi Lembar Data (`kontrak_data`, satu per attempt).
 *   pemicu            Dipanggil SETELAH commit dari: simpan Data Kontrak, transisi
 *                     negosiasi ke Approved/Auto Approved (submitNegotiation noNego,
 *                     decideNegotiation, acceptCounter, reviseServices). Membuat
 *                     draft SEKALI per (attempt, varian) bila attempt siap closing
 *                     DAN `isKontrakDataLengkap` — mana pun yang terjadi terakhir.
 *   pemicuCadangan    Dipanggil setelah `sales.close()` commit: varian yang belum
 *                     punya draft dibuat dengan field kosong tetap kurung siku.
 *                     Closing TIDAK PERNAH gagal karena generator.
 *   buatUlang         Aksi eksplisit → versi baru (append-only). Data berubah TIDAK
 *                     menimpa draft lama diam-diam (banner "Data berubah").
 *   ubahStatus        Mesin #42 `kontrak_draft`: [Draft]→[Direview]→[Final];
 *                     [Direview]→[Draft]; [Draft]/[Direview]→[Dibatalkan]. Final:
 *                     nomor SPK dialokasikan + versi final, ditolak bila ada
 *                     KUNING belum disetujui Director.
 *
 * ## Data sensitif
 *
 * NIK/NPWP/NIB: tidak pernah di notifikasi, tidak di audit mentah (disamarkan),
 * tidak ke portal klien. Bacaan berjalan di koneksi privileged dengan gerbang
 * TS sebagai dinding utama; RLS (20270101110000) mencerminkan gerbang yang sama.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { kontrak as k, money, notification, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import { directorIds } from './finance';
import { teamMemberIdsOf } from './leadteam';
import {
  SALES_DIVISION, STATUS_CLOSED_SUCCESS, STATUS_NEG_APPROVED, STATUS_NEG_AUTO_APPROVE,
} from './sales';

export type Actor = permission.Actor;

const MACHINE = 'kontrak_draft';
const ENTITY = 'kontrak_draft';
const ENTITY_DATA = 'kontrak_data';
const TABLE = 'kontrak_draft';
const FINANCE_DIVISION = 'Finance';

export const STATUS_DRAFT = '[Draft]';
export const STATUS_DIREVIEW = '[Direview]';
export const STATUS_FINAL = '[Final]';
export const STATUS_DIBATALKAN = '[Dibatalkan]';
export const STATUS_KONTRAK = [STATUS_DRAFT, STATUS_DIREVIEW, STATUS_FINAL, STATUS_DIBATALKAN] as const;

/** Status attempt yang "siap closing / akan masuk pembayaran" (+ sesudah closing). */
const STATUS_ATTEMPT_SIAP = new Set([STATUS_NEG_APPROVED, STATUS_NEG_AUTO_APPROVE, STATUS_CLOSED_SUCCESS]);

export const DEFAULT_PENANDA_TANGAN_NAMA = 'Yohan Agustian';
export const DEFAULT_PENANDA_TANGAN_JABATAN = 'Direktur Utama';

export const MSG_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
export const MSG_NOT_FOUND = '[draft kontrak tidak ditemukan]';
export const MSG_ATTEMPT_NOT_FOUND = '[prospek tidak ditemukan]';
export const MSG_FORBIDDEN_BACA = '[anda tidak memiliki akses ke kontrak ini]';
export const MSG_FORBIDDEN_TULIS = '[anda tidak memiliki akses untuk mengubah data kontrak ini]';
export const MSG_FORBIDDEN_FINAL = '[hanya Sales Head atau Director yang dapat memfinalkan draft kontrak]';
export const MSG_SALES_HEAD_BELUM_DIATUR =
  '[Sales Head untuk kontrak belum diatur — hubungi Director]';
export const MSG_KUNING_BELUM_DISETUJUI =
  '[masih ada penyimpangan KUNING yang menunggu paraf Direksi — minta persetujuan Director sebelum Final]';
export const MSG_FORBIDDEN_SETUJUI = '[hanya Director yang dapat menyetujui penyimpangan KUNING]';
export const MSG_MERAH_DITOLAK =
  '[penyimpangan kategori MERAH tidak boleh dimasukkan ke draft — gunakan ketentuan standar]';
export const MSG_STATUS_TIDAK_BISA = '[draft kontrak dengan status ini tidak dapat diubah]';
export const MSG_TRANSISI_TIDAK_SAH = '[perubahan status draft kontrak tidak diizinkan]';
export const MSG_BELUM_ADA_VERSI = '[draft kontrak belum punya dokumen — klik Coba Lagi]';
export const MSG_VARIAN_TIDAK_SAH = '[varian kontrak tidak dikenal]';
export const MSG_ANGKA_TIDAK_SAH = '[angka tidak valid]';
export const MSG_TANGGAL_TIDAK_SAH = '[tanggal tidak valid]';
export const MSG_TANPA_PETA =
  'Nama layanan ini belum cocok dengan peta paket kontrak — pilih paket manual, atau pakai MSA + SOW (KUNING, perlu paraf Direksi)';
export const MSG_MEAGO = 'Paket MEAGO bukan kontrak Agency — pakai kontrak Merchant MEAGO';
export const MSG_MSA_SOW = 'Dibuat manual dengan MSA + SOW — KUNING, perlu paraf Direksi';
export const MSG_PAKET_BELUM_DIPILIH = '[pilih paket kontrak lebih dulu]';
export const MSG_PAKET_TIDAK_SAH = '[paket kontrak tidak dikenal untuk layanan/template ini]';
export const MSG_ISIAN_WAJIB_KOSONG = '[isian paket wajib belum lengkap — lengkapi sebelum Final]';
export const MSG_LAYANAN_TIDAK_ADA = '[layanan tidak ada di proposal attempt ini]';

export class ValidationError extends Error {
  constructor(message: string = MSG_INCOMPLETE) {
    super(message);
    this.name = 'KontrakValidationError';
  }
}
export class ForbiddenError extends Error {
  constructor(message: string = MSG_FORBIDDEN_BACA) {
    super(message);
    this.name = 'KontrakForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(message: string = MSG_NOT_FOUND) {
    super(message);
    this.name = 'KontrakNotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message: string = MSG_STATUS_TIDAK_BISA) {
    super(message);
    this.name = 'KontrakConflictError';
  }
}

/** Aksi otomatis (pemicu/cadangan) berjalan sebagai SYSTEM (preseden finance.SYSTEM_ACTOR). */
const SYSTEM_ID = 'SYSTEM';

// ---------------------------------------------------------------------------
// Dependensi luar (disuntik route): template, penyimpanan berkas, konfigurasi.
// ---------------------------------------------------------------------------

export interface BerkasTemplate {
  isi: string;
  sha256: string;
}
export interface TemplateLoader {
  baca(namaFile: string): BerkasTemplate;
}
export interface BerkasStore {
  simpan(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
}
export interface Deps {
  templates: TemplateLoader;
  storage: BerkasStore;
  /** WhatsApp resmi MEA (Lembar Data D) — konfigurasi sistem; null ⇒ kurung siku. */
  whatsappMea?: string | null;
}

const sha256 = (b: string | Uint8Array): string => createHash('sha256').update(b).digest('hex');

/**
 * Template dari `docs/legal/templates/` di disk. Direktori: `KONTRAK_TEMPLATE_DIR`
 * bila di-set, selain itu dicari naik dari cwd (repo root / apps/api). Dibaca
 * ULANG setiap panggilan: mengganti template cukup lewat PR dokumen.
 */
export function templateDariDisk(dir?: string): TemplateLoader {
  const akar = dir ?? cariDirTemplate();
  return {
    baca(namaFile: string): BerkasTemplate {
      if (!/^[0-9a-z.-]+\.md$/.test(namaFile)) throw new Error(`nama template tidak sah: ${namaFile}`);
      const isi = readFileSync(join(akar, namaFile), 'utf8');
      return { isi, sha256: sha256(isi) };
    },
  };
}

function cariDirTemplate(): string {
  const env = process.env.KONTRAK_TEMPLATE_DIR;
  if (env !== undefined && env !== '') return env;
  let d = resolve(process.cwd());
  for (let i = 0; i < 6; i++) {
    const c = join(d, 'docs', 'legal', 'templates');
    if (existsSync(join(c, k.FILE_SYARAT_UMUM))) return c;
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  throw new Error('direktori template kontrak (docs/legal/templates) tidak ditemukan');
}

// ---------------------------------------------------------------------------
// Data Kontrak — bentuk domain
// ---------------------------------------------------------------------------

export interface TerminData {
  /** Decimal string ("10800000.00") atau null. */
  nominal: string | null;
  /** Persen "60" atau null. */
  persen: string | null;
  /** YYYY-MM-DD atau null. */
  jatuhTempo: string | null;
}

export interface KontrakData {
  attemptId: string;
  clientId: string | null;
  namaKlienLegal: string | null;
  bentukUsaha: k.BentukUsaha | null;
  namaUsaha: string | null;
  alamat: string | null;
  nib: string | null;
  npwp: string | null;
  nik: string | null;
  wakilNama: string | null;
  wakilJabatan: string | null;
  kanalEmail: string | null;
  kanalWhatsapp: string | null;
  narahubungNama: string | null;
  narahubungJabatan: string | null;
  skemaBayar: k.SkemaBayar | null;
  termin: TerminData[];
  skemaKomisi: k.SkemaKomisi | null;
  komisiPersen: string | null;
  baselineNominal: string | null;
  baselinePeriode: string | null;
  tanpaBinding: boolean;
  durasiPaketHari: number | null;
  talanganPersen: string | null;
  penandaTanganDireksi: boolean;
  penandaTanganNama: string;
  penandaTanganJabatan: string;
  suratKuasaNomor: string | null;
  suratKuasaTanggal: string | null;
  tanggalTtd: string | null;
  updatedBy: string | null;
  updatedAt: Date | null;
}

/** Input simpan (semua opsional; string kosong = hapus nilai). */
export type KontrakDataInput = Partial<Omit<KontrakData, 'attemptId' | 'clientId' | 'updatedBy' | 'updatedAt'>>;

const KOSONG_DATA = (attemptId: string): KontrakData => ({
  attemptId, clientId: null, namaKlienLegal: null, bentukUsaha: null, namaUsaha: null, alamat: null, nib: null,
  npwp: null, nik: null, wakilNama: null, wakilJabatan: null, kanalEmail: null, kanalWhatsapp: null,
  narahubungNama: null, narahubungJabatan: null, skemaBayar: null, termin: [], skemaKomisi: null, komisiPersen: null,
  baselineNominal: null, baselinePeriode: null, tanpaBinding: false, durasiPaketHari: null, talanganPersen: null,
  penandaTanganDireksi: true, penandaTanganNama: DEFAULT_PENANDA_TANGAN_NAMA,
  penandaTanganJabatan: DEFAULT_PENANDA_TANGAN_JABATAN, suratKuasaNomor: null, suratKuasaTanggal: null,
  tanggalTtd: null, updatedBy: null, updatedAt: null,
});

const kosong = (s: string | null | undefined): boolean => s === null || s === undefined || s.trim() === '';

/**
 * isKontrakDataLengkap — SATU fungsi murni yang menentukan kapan draft otomatis
 * boleh dibuat (brief §3). Wajib: nama klien legal, bentuk usaha, alamat,
 * NIB + NPWP (PT/CV) atau NIK + nama usaha (perorangan), wakil + jabatan, kanal
 * resmi (surel + WhatsApp), skema bayar (+ termin bila bertermin), skema komisi
 * untuk varian berkomisi (+ persen; + Baseline untuk Skema 2).
 */
export function isKontrakDataLengkap(syaratKomisi: k.Varian | boolean, d: KontrakData): { lengkap: boolean; kurang: string[] } {
  // boolean = paket (komisi wajib bila modul_a "ya"); string = varian jalur lama.
  const komisiWajib = typeof syaratKomisi === 'boolean' ? syaratKomisi : k.VARIAN_BERKOMISI.has(syaratKomisi);
  const kurang: string[] = [];
  if (kosong(d.namaKlienLegal)) kurang.push('Nama Klien (badan usaha / perorangan)');
  if (d.bentukUsaha === null) kurang.push('Bentuk usaha');
  if (kosong(d.alamat)) kurang.push('Alamat Klien');
  if (d.bentukUsaha === 'PT' || d.bentukUsaha === 'CV') {
    if (kosong(d.nib)) kurang.push('NIB');
    if (kosong(d.npwp)) kurang.push('NPWP');
  }
  if (d.bentukUsaha === 'perorangan') {
    if (kosong(d.nik)) kurang.push('NIK');
    if (kosong(d.namaUsaha)) kurang.push('Nama usaha');
  }
  if (kosong(d.wakilNama)) kurang.push('Wakil Klien (nama)');
  if (kosong(d.wakilJabatan)) kurang.push('Wakil Klien (jabatan)');
  if (kosong(d.kanalEmail)) kurang.push('Surel resmi Klien');
  if (kosong(d.kanalWhatsapp)) kurang.push('WhatsApp resmi Klien');
  if (d.skemaBayar === null) kurang.push('Skema bayar');
  if (d.skemaBayar === 'termin' && (d.termin.length === 0 || d.termin.some((t) => kosong(t.nominal) && kosong(t.persen)))) {
    kurang.push('Termin (nominal atau persen)');
  }
  if (komisiWajib) {
    if (d.skemaKomisi === null) kurang.push('Skema komisi');
    else if (d.skemaKomisi !== 'tanpa_komisi') {
      if (kosong(d.komisiPersen)) kurang.push('Persen komisi');
      if (d.skemaKomisi === 'skema2' && kosong(d.baselineNominal)) kurang.push('Baseline (dari dasbor)');
    }
  }
  return { lengkap: kurang.length === 0, kurang };
}

// ---------------------------------------------------------------------------
// Permission (cermin RLS 20270101110000)
// ---------------------------------------------------------------------------

/** Pihak sales sebuah attempt/klien — bahan gerbang. */
export interface PihakKontrak {
  attemptOwner: string;
  attemptCreatedBy: string;
  clientId: string | null;
  salesPicId: string | null;
  anggotaAlokasi: boolean;
  amKlien: string | null;
  /** Actor = Sales Head yang dikonfigurasi (`kontrak_pengaturan`) dan aktif. */
  salesHead: boolean;
  /** Actor = Lead (#615) yang timnya memuat salah satu pihak Sales kontrak ini. */
  timLead: boolean;
}

/**
 * canWriteKontrak — isi/ubah Data Kontrak, Buat Ulang, [Draft]↔[Direview],
 * batalkan: Director; sales_admin; Sales Head yang dikonfigurasi; orang divisi
 * Sales yang memang pihak deal ini (pemilik attempt; pasca-closing Sales PIC /
 * anggota alokasi). Lead Sales LAIN tidak mendapat akses se-divisi di modul ini
 * (keputusan pemilik 15 Des 2026 20:01 WIB) — tidak bergantung pada
 * `permission.isLead`, jadi tetap benar sebelum dan sesudah PR #615.
 * Finance & OD: TIDAK.
 */
export function canWriteKontrak(actor: Actor, p: PihakKontrak): boolean {
  if (actor.role.director || permission.isSalesAdmin(actor) || p.salesHead) return true;
  if (!permission.inDivision(actor, SALES_DIVISION)) return false;
  if (actor.employeeId === p.attemptOwner) return true;
  return p.clientId !== null && (actor.employeeId === p.salesPicId || p.anggotaAlokasi);
}

/**
 * canFinalkan — [Direview]→[Final]: Sales Head yang dikonfigurasi ("Sales head
 * memang Cena", keputusan pemilik 15 Des 2026 20:01 WIB) ATAU Director
 * (keputusan pemilik 16 Des 2026: "Direktur juga boleh memfinalisasi").
 * Penyimpangan KUNING tetap harus disetujui Director lebih dulu
 * (`canSetujuiKuning`); KUNING yang belum disetujui ditolak terpisah di `ubahStatus`.
 */
export function canFinalkan(actor: Pick<Actor, 'role'>, p: Pick<PihakKontrak, 'salesHead'>): boolean {
  return actor.role.director || p.salesHead;
}

/** canSetujuiKuning — Director saja. */
export function canSetujuiKuning(actor: Actor): boolean {
  return actor.role.director;
}

/** canBacaKatalog — katalog paket & peta jasa: Sales, Finance, read-all, sales_admin (nol data klien). */
export function canBacaKatalog(actor: Actor): boolean {
  if (permission.isClientContactActor(actor) || permission.isVendorActor(actor)) return false;
  return permission.canReadAll(actor) || permission.isSalesAdmin(actor) ||
    permission.inDivision(actor, SALES_DIVISION) || permission.inDivision(actor, FINANCE_DIVISION);
}

/**
 * canReadKontrak — penulis + Finance (baca) + OD/read-all + SPV divisi Sales
 * (semua kontrak Sales) + Lead yang timnya memuat pihak Sales kontrak (#615) +
 * AM klien (hanya draft [Final]). Portal klien: tidak pernah. Membaca TIDAK
 * memberi hak tulis: SPV/Lead tim tidak ikut menulis (follow-up 3 tidak
 * memperluas akses tulis).
 */
export function canReadKontrak(actor: Actor, p: PihakKontrak, status: string | null): boolean {
  if (permission.isClientContactActor(actor) || permission.isVendorActor(actor)) return false;
  if (canWriteKontrak(actor, p) || permission.canReadAll(actor)) return true;
  if (permission.inDivision(actor, FINANCE_DIVISION)) return true;
  if (permission.isSpv(actor, SALES_DIVISION) || p.timLead) return true;
  if (actor.employeeId === p.attemptCreatedBy && permission.inDivision(actor, SALES_DIVISION)) return true;
  return status === STATUS_FINAL && p.amKlien !== null && p.amKlien === actor.employeeId;
}

/** Lembar Data (berisi NIK/NPWP/NIB): pembaca draft MINUS AM klien. */
export function canReadKontrakData(actor: Actor, p: PihakKontrak): boolean {
  return canReadKontrak(actor, p, null);
}

// ---------------------------------------------------------------------------
// Baca baris
// ---------------------------------------------------------------------------

interface DataRow {
  attempt_id: string; client_id: string | null; nama_klien_legal: string | null; bentuk_usaha: string | null;
  nama_usaha: string | null; alamat: string | null; nib: string | null; npwp: string | null; nik: string | null;
  wakil_nama: string | null; wakil_jabatan: string | null; kanal_email: string | null; kanal_whatsapp: string | null;
  narahubung_nama: string | null; narahubung_jabatan: string | null; skema_bayar: string | null; termin: unknown;
  skema_komisi: string | null; komisi_persen: string | null; baseline_nominal: string | null;
  baseline_periode: string | null; tanpa_binding: boolean; durasi_paket_hari: number | null;
  talangan_persen: string | null; penanda_tangan_direksi: boolean; penanda_tangan_mea_nama: string;
  penanda_tangan_mea_jabatan: string; surat_kuasa_nomor: string | null; surat_kuasa_tanggal: Date | string | null;
  tanggal_ttd: Date | string | null; updated_by: string; updated_at: Date;
}

const tglStr = (v: Date | string | null): string | null =>
  v === null ? null : typeof v === 'string' ? v.slice(0, 10) : tz.dateString(v);

/** numeric(5,2) "2.50" → "2,5" (kanonik kontrak) — null bila kosong. */
function persenDariDb(v: string | null): string | null {
  return v === null ? null : k.normalisasiPersen(v.replace('.', ','));
}

function terminDariJson(v: unknown): TerminData[] {
  if (!Array.isArray(v)) return [];
  return v.map((t) => {
    const o = (t ?? {}) as Record<string, unknown>;
    const s = (x: unknown) => (typeof x === 'string' && x.trim() !== '' ? x.trim() : null);
    return { nominal: s(o.nominal), persen: s(o.persen), jatuhTempo: s(o.jatuh_tempo) };
  });
}

function toData(r: DataRow): KontrakData {
  return {
    attemptId: r.attempt_id, clientId: r.client_id, namaKlienLegal: r.nama_klien_legal,
    bentukUsaha: (r.bentuk_usaha as k.BentukUsaha | null), namaUsaha: r.nama_usaha, alamat: r.alamat, nib: r.nib,
    npwp: r.npwp, nik: r.nik, wakilNama: r.wakil_nama, wakilJabatan: r.wakil_jabatan, kanalEmail: r.kanal_email,
    kanalWhatsapp: r.kanal_whatsapp, narahubungNama: r.narahubung_nama, narahubungJabatan: r.narahubung_jabatan,
    skemaBayar: (r.skema_bayar as k.SkemaBayar | null), termin: terminDariJson(r.termin),
    skemaKomisi: (r.skema_komisi as k.SkemaKomisi | null), komisiPersen: persenDariDb(r.komisi_persen),
    baselineNominal: r.baseline_nominal === null ? null : money.decimal(money.parse(r.baseline_nominal)),
    baselinePeriode: r.baseline_periode, tanpaBinding: r.tanpa_binding, durasiPaketHari: r.durasi_paket_hari,
    talanganPersen: persenDariDb(r.talangan_persen), penandaTanganDireksi: r.penanda_tangan_direksi,
    penandaTanganNama: r.penanda_tangan_mea_nama, penandaTanganJabatan: r.penanda_tangan_mea_jabatan,
    suratKuasaNomor: r.surat_kuasa_nomor, suratKuasaTanggal: tglStr(r.surat_kuasa_tanggal),
    tanggalTtd: tglStr(r.tanggal_ttd), updatedBy: r.updated_by, updatedAt: r.updated_at,
  };
}

async function bacaData(q: Queryable, attemptId: string): Promise<KontrakData | null> {
  const rows = await q<DataRow[]>`
    select attempt_id, client_id, nama_klien_legal, bentuk_usaha, nama_usaha, alamat, nib, npwp, nik, wakil_nama,
           wakil_jabatan, kanal_email, kanal_whatsapp, narahubung_nama, narahubung_jabatan, skema_bayar, termin,
           skema_komisi, komisi_persen::text as komisi_persen, baseline_nominal::text as baseline_nominal,
           baseline_periode, tanpa_binding, durasi_paket_hari, talangan_persen::text as talangan_persen,
           penanda_tangan_direksi, penanda_tangan_mea_nama, penanda_tangan_mea_jabatan, surat_kuasa_nomor,
           surat_kuasa_tanggal, tanggal_ttd, updated_by, updated_at
      from kontrak_data where attempt_id = ${attemptId}`;
  return rows.length === 0 ? null : toData(rows[0]);
}

interface AttemptRow {
  id: string; status: string; owner_employee_id: string; created_by: string; lead_id: string;
  client_id: string | null; sales_pic_id: string | null; assigned_am_id: string | null;
}

async function bacaAttempt(q: Queryable, attemptId: string, lock = false): Promise<AttemptRow> {
  const rows = lock
    ? await q<AttemptRow[]>`
        select pa.id, pa.status, pa.owner_employee_id, pa.created_by, pa.lead_id,
               c.id as client_id, c.sales_pic_id, c.assigned_am_id
          from prospect_attempts pa left join clients c on c.winning_attempt_id = pa.id
         where pa.id = ${attemptId} for update of pa`
    : await q<AttemptRow[]>`
        select pa.id, pa.status, pa.owner_employee_id, pa.created_by, pa.lead_id,
               c.id as client_id, c.sales_pic_id, c.assigned_am_id
          from prospect_attempts pa left join clients c on c.winning_attempt_id = pa.id
         where pa.id = ${attemptId}`;
  if (rows.length === 0) throw new NotFoundError(MSG_ATTEMPT_NOT_FOUND);
  return rows[0];
}

async function pihakDari(q: Queryable, actor: Actor, a: AttemptRow): Promise<PihakKontrak> {
  let alokasi: string[] = [];
  if (a.client_id !== null) {
    const r = await q<{ salesperson_id: string }[]>`
      select salesperson_id from client_sales_allocations where client_id = ${a.client_id}`;
    alokasi = r.map((x) => x.salesperson_id);
  }
  const head = await salesHeadId(q);
  // Lengan tim (#615): dari TABEL lead_team_members, fail-closed bila bukan lead.
  let timLead = false;
  if (permission.isTeamLead(actor)) {
    const tim = new Set(actor.teamMemberIds ?? await teamMemberIdsOf(q, actor.employeeId));
    timLead = [a.owner_employee_id, a.created_by, a.sales_pic_id, ...alokasi]
      .some((id) => id !== null && id !== actor.employeeId && tim.has(id));
  }
  return {
    attemptOwner: a.owner_employee_id, attemptCreatedBy: a.created_by, clientId: a.client_id,
    salesPicId: a.sales_pic_id, anggotaAlokasi: alokasi.includes(actor.employeeId), amKlien: a.assigned_am_id,
    salesHead: head !== null && head === actor.employeeId, timLead,
  };
}

/**
 * Sales Head yang dikonfigurasi (`kontrak_pengaturan.sales_head_employee_id`)
 * dan masih aktif; null bila belum diatur atau karyawannya nonaktif. Cermin
 * SQL: `private.jwt_is_sales_head_kontrak()`.
 */
export async function salesHeadId(q: Queryable): Promise<string | null> {
  const r = await q<{ employee_id: string }[]>`
    select e.employee_id
      from kontrak_pengaturan k
      join employees e on e.employee_id = k.nilai
     where k.kunci = 'sales_head_employee_id' and e.status_aktif = true`;
  return r.length === 0 ? null : r[0].employee_id;
}

// ---------------------------------------------------------------------------
// Katalog paket (follow-up 3, peta 05 v2.2) — data master, nol data klien.
// ---------------------------------------------------------------------------

export interface PaketKatalog {
  def: k.DefPaket;
  isian: k.DefIsian[];
}

/** Seluruh katalog paket + definisi isiannya (urut sesuai seed). */
export async function bacaKatalog(q: Queryable): Promise<Map<string, PaketKatalog>> {
  const pk = await q<{ kode_paket: string; kode_template: string; nama_paket: string; modul_a: string; modul_b: string;
    modul_c: string; durasi_default_hari: number | null; status: string; aktif: boolean }[]>`
    select kode_paket, kode_template, nama_paket, modul_a, modul_b, modul_c, durasi_default_hari, status, aktif
      from kontrak_paket order by urutan, kode_paket`;
  const is = await q<{ kode_paket: string; key: string; urutan: number; label: string; tipe: string; nilai_default: string | null;
    opsi: string[] | null; arah_pelindung: string; satuan: string | null; petunjuk: string | null; wajib_jika: string | null;
    lembar_data: string | null }[]>`
    select kode_paket, key, urutan, label, tipe, nilai_default, opsi, arah_pelindung, satuan, petunjuk, wajib_jika, lembar_data
      from kontrak_paket_isian order by kode_paket, urutan`;
  const out = new Map<string, PaketKatalog>();
  for (const r of pk) {
    out.set(r.kode_paket, {
      def: {
        kodePaket: r.kode_paket, kodeTemplate: r.kode_template, namaPaket: r.nama_paket,
        modulA: r.modul_a as k.StatusModul, modulB: r.modul_b as k.StatusModul, modulC: r.modul_c as k.StatusModul,
        durasiDefaultHari: r.durasi_default_hari, status: r.status as k.StatusPaket, aktif: r.aktif,
      },
      isian: [],
    });
  }
  for (const r of is) {
    out.get(r.kode_paket)?.isian.push({
      key: r.key, urutan: r.urutan, label: r.label, tipe: r.tipe as k.TipeIsian, nilaiDefault: r.nilai_default,
      opsi: r.opsi, arahPelindung: r.arah_pelindung as k.ArahPelindung, satuan: r.satuan, petunjuk: r.petunjuk,
      wajibJika: r.wajib_jika, lembarData: r.lembar_data as k.DefIsian['lembarData'],
    });
  }
  return out;
}

/** Paket yang boleh dipilih untuk kontrak BARU: aktif, kontrak Agency, template tidak dibekukan. */
export function paketBolehDipilih(p: PaketKatalog | undefined): p is PaketKatalog {
  return p !== undefined && p.def.aktif && p.def.status !== 'bukan_kontrak_agency' &&
    k.isVarian(p.def.kodeTemplate) && k.TEMPLATE_BEKU[p.def.kodeTemplate] === undefined;
}

/** Baris layanan disetujui (proposal versi terakhir) + kandidat paket dari peta nama jasa. */
export interface BarisLayanan {
  masterServiceId: string;
  nama: string;
  platform: string;
  /** Decimal string non-PPN. */
  harga: string;
  /** kode_paket dari `kontrak_paket_peta_jasa` (nama persis, spasi dirapikan). */
  kandidat: string[];
  /** Pilihan manual tim (`kontrak_paket_pilihan`), menimpa peta. */
  pilihan: { kodePaket: string | null; msaSow: boolean } | null;
}

async function bacaBarisLayanan(q: Queryable, attemptId: string): Promise<BarisLayanan[]> {
  const rows = await q<{ master_service_id: string; nama: string | null; platform: string | null; harga: string;
    kandidat: string[] | null; pilihan_kode: string | null; pilihan_msa: boolean | null }[]>`
    select npl.master_service_id, x.nama, npl.platform, npl.proposed_price::text as harga,
           (select array_agg(pj.kode_paket order by pj.kode_paket) from kontrak_paket_peta_jasa pj
             where pj.nama_jasa_norm = btrim(regexp_replace(x.nama, '\\s+', ' ', 'g'))) as kandidat,
           pp.kode_paket as pilihan_kode, pp.msa_sow as pilihan_msa
      from negotiation_proposal_lines npl
      join negotiation_proposals np on np.id = npl.proposal_id
      left join lateral (select msv.name as nama from master_service_versions msv
                          where msv.service_id = npl.master_service_id order by msv.version_no desc limit 1) x on true
      left join kontrak_paket_pilihan pp on pp.attempt_id = np.attempt_id and pp.master_service_id = npl.master_service_id
     where np.attempt_id = ${attemptId}
       and np.version_no = (select max(version_no) from negotiation_proposals where attempt_id = ${attemptId})
     order by npl.id`;
  return rows.map((r) => ({
    masterServiceId: r.master_service_id, nama: r.nama ?? r.master_service_id, platform: r.platform ?? '',
    harga: money.decimal(money.parse(r.harga)),
    kandidat: r.kandidat ?? [],
    pilihan: r.pilihan_msa === null ? null : { kodePaket: r.pilihan_kode, msaSow: r.pilihan_msa },
  }));
}

export interface KelompokPaket {
  varian: k.Varian;
  baris: BarisLayanan[];
  /** Paket draft bila SATU paket jelas; null = tim memilih dari `kandidat`. */
  kodePaket: string | null;
  kandidat: string[];
}

export interface HasilKelompok {
  perTemplate: Map<k.Varian, KelompokPaket>;
  /** Nama tidak cocok peta / ambigu lintas template ⇒ pilih paket manual atau MSA+SOW. */
  tanpaPeta: BarisLayanan[];
  /** Hanya cocok paket "bukan kontrak Agency" (MEAGO) ⇒ tidak ada SPK Agency. */
  meago: BarisLayanan[];
  /** Tim memilih jalur MSA + SOW (KUNING, manual). */
  msaSow: BarisLayanan[];
}

/**
 * kelompokkanPaket — SATU SPK per keluarga jasa (kode template). Murni.
 * Pilihan manual menimpa peta; peta lebih dari satu paket = dropdown.
 */
export function kelompokkanPaket(baris: BarisLayanan[], katalog: Map<string, PaketKatalog>): HasilKelompok {
  const per = new Map<k.Varian, KelompokPaket & { tunggal: Set<string>; adaBerpilihan: boolean }>();
  const tanpaPeta: BarisLayanan[] = [];
  const meago: BarisLayanan[] = [];
  const msaSow: BarisLayanan[] = [];
  for (const b of baris) {
    if (b.pilihan?.msaSow) { msaSow.push(b); continue; }
    const kodes = b.pilihan?.kodePaket ? [b.pilihan.kodePaket] : b.kandidat;
    const dikenal = kodes.map((x) => katalog.get(x)).filter((x): x is PaketKatalog => x !== undefined && x.def.aktif);
    if (dikenal.length === 0) { tanpaPeta.push(b); continue; }
    const agency = dikenal.filter(paketBolehDipilih);
    if (agency.length === 0) {
      if (dikenal.every((x) => x.def.status === 'bukan_kontrak_agency')) meago.push(b);
      else tanpaPeta.push(b);
      continue;
    }
    const templates = [...new Set(agency.map((x) => x.def.kodeTemplate))];
    if (templates.length !== 1) { tanpaPeta.push(b); continue; }
    const v = templates[0] as k.Varian;
    const g = per.get(v) ?? { varian: v, baris: [], kodePaket: null, kandidat: [], tunggal: new Set<string>(), adaBerpilihan: false };
    g.baris.push(b);
    for (const x of agency) if (!g.kandidat.includes(x.def.kodePaket)) g.kandidat.push(x.def.kodePaket);
    if (agency.length === 1) g.tunggal.add(agency[0].def.kodePaket);
    else g.adaBerpilihan = true;
    per.set(v, g);
  }
  const perTemplate = new Map<k.Varian, KelompokPaket>();
  for (const v of [...per.keys()].sort()) {
    const g = per.get(v) as KelompokPaket & { tunggal: Set<string>; adaBerpilihan: boolean };
    const kodePaket = !g.adaBerpilihan && g.tunggal.size === 1 ? [...g.tunggal][0] : null;
    perTemplate.set(v, { varian: v, baris: g.baris, kodePaket, kandidat: g.kandidat });
  }
  return { perTemplate, tanpaPeta, meago, msaSow };
}

// ---------------------------------------------------------------------------
// Saran prefill (bukan nilai — harus dikonfirmasi tim)
// ---------------------------------------------------------------------------

export interface SaranData {
  namaToko: string | null;
  kota: string | null;
  namaPic: string | null;
  email: string | null;
  whatsapp: string | null;
  /** gmv_baseline Qualified Form — PETUNJUK saja, tidak pernah dipakai sebagai Baseline (03 §4). */
  gmvBaselineQualified: string | null;
  /** Termin dari jadwal pembayaran Closing (hanya bila transaksi tanpa PPN). */
  terminDariClosing: TerminData[] | null;
  skemaBayarClosing: k.SkemaBayar | null;
}

async function bacaSaran(q: Queryable, a: AttemptRow): Promise<SaranData> {
  const qf = await q<{ toko: string | null; kota: string | null; nama_pic: string | null; gmv_baseline: string | null }[]>`
    select toko, kota, nama_pic, gmv_baseline::text as gmv_baseline from qualified_forms where attempt_id = ${a.id}`;
  const ld = await q<{ email: string | null; phone_number: string | null }[]>`
    select email, phone_number from leads where id = ${a.lead_id}`;
  let terminDariClosing: TerminData[] | null = null;
  let skemaBayarClosing: k.SkemaBayar | null = null;
  if (a.client_id !== null) {
    const trx = await q<{ id: string; payment_intent_scheme: string; include_ppn: boolean }[]>`
      select id, payment_intent_scheme, include_ppn from transactions
       where client_id = ${a.client_id} order by created_at asc, id asc limit 1`;
    if (trx.length > 0) {
      skemaBayarClosing = skemaBayarDariClosing(trx[0].payment_intent_scheme);
      if (!trx[0].include_ppn) {
        const inst = await q<{ amount: string; due_date: Date | string }[]>`
          select amount::text as amount, due_date from installments
           where transaction_id = ${trx[0].id} order by installment_no`;
        if (inst.length > 0) {
          terminDariClosing = inst.map((i) => ({
            nominal: money.decimal(money.parse(i.amount)), persen: null, jatuhTempo: tglStr(i.due_date),
          }));
        }
      }
    }
  }
  const qr = qf[0];
  return {
    namaToko: qr?.toko ?? null, kota: qr?.kota ?? null, namaPic: qr?.nama_pic ?? null,
    email: ld[0]?.email ?? null, whatsapp: ld[0]?.phone_number ?? null,
    gmvBaselineQualified: qr?.gmv_baseline ?? null, terminDariClosing, skemaBayarClosing,
  };
}

/** Skema bayar Closing Form → skema kontrak ('[Bayar Penuh (Lunas)]' ⇒ lunas; lainnya ⇒ termin). */
export function skemaBayarDariClosing(scheme: string): k.SkemaBayar {
  return scheme === '[Bayar Penuh (Lunas)]' ? 'lunas' : 'termin';
}

// ---------------------------------------------------------------------------
// Isian generator dari DB
// ---------------------------------------------------------------------------

interface DraftRow {
  id: string; attempt_id: string; client_id: string | null; varian: string; kode_paket: string | null;
  isian_paket: unknown; cakupan: unknown; status: string;
  nomor_spk: string | null; versi_aktif: number; flag_kuning: boolean; nilai_biaya_jasa: string | null;
  sumber: string; gagal_pesan: string | null; gagal_pada: Date | null; final_oleh: string | null;
  final_pada: Date | null; created_by: string; created_at: Date; updated_at: Date;
}

const DRAFT_COLS = (q: Queryable) => q`
  select id, attempt_id, client_id, varian, kode_paket, isian_paket, cakupan, status, nomor_spk, versi_aktif, flag_kuning,
         nilai_biaya_jasa::text as nilai_biaya_jasa, sumber, gagal_pesan, gagal_pada, final_oleh, final_pada,
         created_by, created_at, updated_at
    from kontrak_draft`;

interface PenyimpanganRow {
  id: string; kontrak_id: string; jenis: string; kategori: string; teks: string; dibuat_oleh: string;
  dibuat_pada: Date; disetujui_oleh: string | null; disetujui_pada: Date | null;
  disetujui_nama: string | null; dibuat_nama: string | null;
}

async function bacaPenyimpangan(q: Queryable, kontrakId: string): Promise<PenyimpanganRow[]> {
  return q<PenyimpanganRow[]>`
    select id::text as id, kontrak_id, jenis, kategori, teks, dibuat_oleh, dibuat_pada, disetujui_oleh, disetujui_pada,
           private.employee_display_name(disetujui_oleh) as disetujui_nama,
           private.employee_display_name(dibuat_oleh) as dibuat_nama
      from kontrak_penyimpangan
     where kontrak_id = ${kontrakId} and dicabut_oleh is null
     order by id`;
}

async function bacaToko(q: Queryable, attemptId: string, platforms: string[]): Promise<k.TokoDikelola[]> {
  const qf = await q<{ toko: string | null; store_link: string | null }[]>`
    select toko, store_link from qualified_forms where attempt_id = ${attemptId}`;
  const links = await q<{ platform: string; store_link: string | null }[]>`
    select platform, store_link from qualified_form_services
     where attempt_id = ${attemptId} and store_link is not null order by id`;
  const per = new Map<string, string>();
  for (const l of links) if (!per.has(l.platform) && l.store_link !== null) per.set(l.platform, l.store_link);
  const unik = [...new Set(platforms.filter((p) => p !== ''))];
  return unik.map((p) => ({ nama: qf[0]?.toko ?? null, platform: p, tautan: per.get(p) ?? qf[0]?.store_link ?? null }));
}

const keSen = (s: string | null): bigint | null => {
  if (kosong(s)) return null;
  try {
    return money.parse(s as string);
  } catch {
    return null;
  }
};

/** Susun isian generator untuk satu draft. Murni dari baris DB yang sudah dibaca. */
export function susunIsian(args: {
  varian: k.Varian;
  data: KontrakData;
  baris: BarisLayanan[];
  toko: k.TokoDikelola[];
  nomorSpk: string | null;
  penyimpangan: { jenis: string; kategori: string; teks: string; disetujuiNama: string | null }[];
  whatsappMea: string | null;
  now: Date;
  paket?: k.PaketKontrak | null;
}): k.IsianKontrak {
  const { data: d } = args;
  const ymd = tz.dateString(args.now);
  const total = args.baris.reduce((n, b) => n + money.parse(b.harga), 0n);
  const tb = args.penyimpangan.find((p) => p.jenis === 'tanpa_binding');
  return {
    varian: args.varian,
    nomorSpk: args.nomorSpk,
    bulanBerjalan: Number(ymd.slice(5, 7)),
    tahunBerjalan: Number(ymd.slice(0, 4)),
    tanggalTtd: d.tanggalTtd,
    penandaTanganMea: {
      nama: d.penandaTanganNama, jabatan: d.penandaTanganJabatan, direksi: d.penandaTanganDireksi,
      suratKuasaNomor: d.suratKuasaNomor, suratKuasaTanggal: d.suratKuasaTanggal,
    },
    klien: {
      namaLegal: d.namaKlienLegal, bentukUsaha: d.bentukUsaha, namaUsaha: d.namaUsaha, alamat: d.alamat,
      nib: d.nib, npwp: d.npwp, nik: d.nik, wakilNama: d.wakilNama, wakilJabatan: d.wakilJabatan, toko: args.toko,
    },
    kanal: {
      whatsappMea: args.whatsappMea, emailKlien: d.kanalEmail, whatsappKlien: d.kanalWhatsapp,
      narahubungNama: d.narahubungNama, narahubungJabatan: d.narahubungJabatan,
    },
    biayaJasa: total > 0n ? total : null,
    pembayaran: {
      skema: d.skemaBayar,
      termin: d.termin.map((t) => ({ nominal: keSen(t.nominal), persen: t.persen, jatuhTempo: t.jatuhTempo })),
    },
    komisi: {
      skema: d.skemaKomisi, persen: d.komisiPersen, baselineNominal: keSen(d.baselineNominal),
      baselinePeriode: d.baselinePeriode,
    },
    tanpaBinding: d.tanpaBinding,
    tanpaBindingDisetujuiOleh: tb?.disetujuiNama ?? null,
    durasiPaketHari: d.durasiPaketHari,
    talanganPersen: d.talanganPersen,
    paket: args.paket ?? null,
    penyimpangan: args.penyimpangan
      .filter((p) => p.jenis === 'manual')
      .map((p) => ({ kategori: p.kategori as k.KategoriPenyimpangan, teks: p.teks, disetujuiOleh: p.disetujuiNama })),
  };
}

/** Sidik isian (tanpa bulan/tahun berjalan) — pembanding banner "Data berubah". */
export function sidikIsian(isian: k.IsianKontrak): string {
  const { bulanBerjalan: _b, tahunBerjalan: _t, ...sisa } = isian;
  void _b;
  void _t;
  return sha256(JSON.stringify(sisa, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

function templateSet(deps: Deps, varian: k.Varian, denganPaket: boolean): { set: k.TemplateSet; jejak: { file: string; sha256: string }[] } {
  const fSpk = k.fileKerangka(varian);
  const spk = deps.templates.baca(fSpk);
  const su = deps.templates.baca(k.FILE_SYARAT_UMUM);
  const tk = deps.templates.baca(k.FILE_TEMPLATE['2A']);
  const jejak = [
    { file: fSpk, sha256: spk.sha256 },
    { file: k.FILE_SYARAT_UMUM, sha256: su.sha256 },
    { file: k.FILE_TEMPLATE['2A'], sha256: tk.sha256 },
  ];
  let lampiran2: string | null = null;
  if (denganPaket) {
    const f = k.fileLampiran2(varian);
    const l2 = deps.templates.baca(f);
    lampiran2 = l2.isi;
    jejak.push({ file: f, sha256: l2.sha256 });
  }
  return { set: { spk: spk.isi, syaratUmum: su.isi, spkTanpaKomisi: tk.isi, lampiran2 }, jejak };
}

/** Nilai isian tersimpan di draft (jsonb objek {key: string|null}). */
function isianTersimpan(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
}

/** Paket draft (definisi + nilai tervalidasi + KUNING) — null bila draft belum punya paket. */
function paketDraft(
  katalog: Map<string, PaketKatalog>, d: Pick<DraftRow, 'kode_paket' | 'isian_paket'>,
  pny: { jenis: string; teks: string; disetujuiNama: string | null }[],
): { paket: k.PaketKontrak; validasi: k.HasilValidasiIsian } | null {
  if (d.kode_paket === null) return null;
  const pk = katalog.get(d.kode_paket);
  if (pk === undefined) throw new ValidationError(MSG_PAKET_TIDAK_SAH);
  const validasi = k.validasiIsianPaket(pk.isian, isianTersimpan(d.isian_paket));
  const kuning = pny.filter((p) => p.jenis === 'isian_paket').map((p) => ({ teks: p.teks, disetujuiOleh: p.disetujuiNama }));
  return { paket: { def: pk.def, isian: pk.isian, nilai: validasi.nilai, kuning }, validasi };
}

interface Rakitan {
  isian: k.IsianKontrak;
  hasil: k.HasilDraft;
  jejak: { file: string; sha256: string }[];
  baris: BarisLayanan[];
}

/** Rakit isian + dokumen untuk draft `d` dari keadaan DB SEKARANG. */
async function rakit(
  q: Queryable, deps: Deps, d: Pick<DraftRow, 'id' | 'attempt_id' | 'varian' | 'nomor_spk' | 'kode_paket' | 'isian_paket' | 'cakupan'>,
  now: Date, nomorOverride: string | null = null,
): Promise<Rakitan> {
  if (!k.isVarian(d.varian)) throw new ValidationError(MSG_VARIAN_TIDAK_SAH);
  const varian = d.varian;
  const data = (await bacaData(q, d.attempt_id)) ?? KOSONG_DATA(d.attempt_id);
  const katalog = await bacaKatalog(q);
  const pny = (await bacaPenyimpangan(q, d.id)).map((p) => ({
    jenis: p.jenis, kategori: p.kategori, teks: p.teks, disetujuiNama: p.disetujui_oleh === null ? null : (p.disetujui_nama ?? p.disetujui_oleh),
  }));
  const pd = paketDraft(katalog, d, pny);
  // Jalur lama (tanpa paket) hanya untuk draft template beku (2C/2E) yang sudah ada.
  if (pd === null && k.TEMPLATE_BEKU[varian] === undefined) throw new ValidationError(MSG_PAKET_BELUM_DIPILIH);
  let baris: BarisLayanan[];
  if (pd === null) {
    const cak = Array.isArray(d.cakupan) ? d.cakupan as Record<string, unknown>[] : [];
    baris = cak.map((c) => ({
      masterServiceId: String(c.master_service_id ?? ''), nama: String(c.nama ?? ''), platform: String(c.platform ?? ''),
      harga: String(c.harga ?? '0.00'), kandidat: [], pilihan: null,
    }));
  } else {
    baris = kelompokkanPaket(await bacaBarisLayanan(q, d.attempt_id), katalog).perTemplate.get(varian)?.baris ?? [];
  }
  const toko = await bacaToko(q, d.attempt_id, baris.map((b) => b.platform));
  const isian = susunIsian({
    varian, data, baris, toko, nomorSpk: nomorOverride ?? d.nomor_spk, penyimpangan: pny,
    whatsappMea: deps.whatsappMea ?? null, now, paket: pd?.paket ?? null,
  });
  const { set, jejak } = templateSet(deps, varian, pd !== null);
  const hasil = k.buatDraft(isian, set);
  return { isian, hasil, jejak, baris };
}

/** Path objek storage: `{client_or_attempt}/{kontrak_id}/v{n}/{nama}.docx`. */
export function pathBerkas(pemilik: string, kontrakId: string, noVersi: number, judul: string, final: boolean): string {
  const nama = final ? judul.replace(/ - DRAFT$/, ' - FINAL') : judul;
  return `${pemilik}/${kontrakId}/v${noVersi}/${k.namaBerkasAman(nama)}.docx`;
}

/** Serialisasi isian untuk snapshot jsonb (bigint → string). */
function keJson(isian: k.IsianKontrak): unknown {
  return JSON.parse(JSON.stringify(isian, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

/**
 * Tulis satu versi: render docx, unggah, lalu catat baris versi (append-only)
 * + versi_aktif. `tx` harus memegang lock baris draft.
 */
async function tulisVersi(
  tx: Queryable, deps: Deps, d: DraftRow, r: Rakitan, alasan: 'otomatis' | 'buat_ulang' | 'final', oleh: string,
): Promise<number> {
  const no = d.versi_aktif + 1;
  const bytes = k.tulisDocx(r.hasil.blok, r.hasil.judulBerkas);
  const path = pathBerkas(d.client_id ?? d.attempt_id, d.id, no, r.hasil.judulBerkas, alasan === 'final');
  await deps.storage.simpan(path, bytes, k.MIME_DOCX);
  await tx`
    insert into kontrak_draft_versi
      (kontrak_id, no_versi, path_docx, ukuran_bytes, sha256_docx, snapshot, field_kosong, ringkasan, template,
       final, alasan, dibuat_oleh)
    values
      (${d.id}, ${no}, ${path}, ${bytes.length}, ${sha256(bytes)},
       ${tx.json({ isian: keJson(r.isian), sidik: sidikIsian(r.isian) } as never)},
       ${tx.json(r.hasil.ringkasan.masihKosong as never)}, ${tx.json(r.hasil.ringkasan as never)},
       ${tx.json(r.jejak as never)}, ${alasan === 'final'}, ${alasan}, ${oleh})`;
  const biaya = r.isian.biayaJasa === null ? null : money.decimal(r.isian.biayaJasa);
  await tx`
    update kontrak_draft
       set versi_aktif = ${no}, flag_kuning = ${r.hasil.ringkasan.adaKuning}, nilai_biaya_jasa = ${biaya},
           cakupan = ${tx.json(r.baris.map((b) => ({ master_service_id: b.masterServiceId, nama: b.nama, platform: b.platform, harga: b.harga })) as never)},
           gagal_pesan = null, gagal_pada = null, updated_at = now()
     where id = ${d.id}`;
  return no;
}

async function lockDraft(tx: Queryable, id: string): Promise<DraftRow> {
  const rows = await tx<DraftRow[]>`${DRAFT_COLS(tx)} where id = ${id} for update`;
  if (rows.length === 0) throw new NotFoundError();
  return rows[0];
}

async function catatGagal(sql: Sql, kontrakId: string | null, attemptId: string, pesan: string, now: Date): Promise<void> {
  const p = pesan.slice(0, 500);
  try {
    if (kontrakId !== null) {
      await sql`update kontrak_draft set gagal_pesan = ${p}, gagal_pada = ${now} where id = ${kontrakId}`;
    }
    await executors(sql).audit.insertAudit({
      entityType: kontrakId === null ? ENTITY_DATA : ENTITY, entityId: kontrakId ?? attemptId, actorEmployeeId: SYSTEM_ID,
      action: 'generate_gagal', beforeJson: null, afterJson: { attempt_id: attemptId, pesan: p }, createdBy: SYSTEM_ID,
    });
  } catch {
    // Pencatatan kegagalan tidak boleh menjadi kegagalan kedua.
  }
}

// ---------------------------------------------------------------------------
// Penerima notifikasi
// ---------------------------------------------------------------------------

async function pihakSalesIds(q: Queryable, attemptId: string): Promise<string[]> {
  const a = await bacaAttempt(q, attemptId);
  const ids = new Set<string>([a.owner_employee_id]);
  if (a.sales_pic_id !== null) ids.add(a.sales_pic_id);
  if (a.client_id !== null) {
    const al = await q<{ salesperson_id: string }[]>`
      select salesperson_id from client_sales_allocations where client_id = ${a.client_id}`;
    for (const r of al) ids.add(r.salesperson_id);
  }
  ids.delete(SYSTEM_ID);
  return [...ids].sort();
}

/**
 * Penerima `m0.kontrak.perlu_review`: semua yang boleh memfinalkan — Sales
 * Head yang dikonfigurasi (bukan semua Lead Sales, keputusan pemilik 15 Des
 * 2026 20:01 WIB) DAN Director aktif (keputusan pemilik 16 Des 2026: Director
 * juga boleh Final). Bila Sales Head belum diatur / nonaktif, hanya Director.
 * Penyimpangan KUNING tetap memberi tahu Director lewat
 * `m0.kontrak.perlu_paraf_direksi`.
 */
export async function penyetujuFinalIds(q: Queryable): Promise<string[]> {
  const head = await salesHeadId(q);
  const ids = new Set<string>(await directorIds(q));
  if (head !== null) ids.add(head);
  return [...ids].sort();
}

// ---------------------------------------------------------------------------
// Pemicu
// ---------------------------------------------------------------------------

export interface HasilPemicu {
  dibuat: string[];
  versiDibuat: string[];
  gagal: { kontrakId: string | null; pesan: string }[];
  tanpaPeta: string[];
  alasanTidakDibuat: string | null;
}

/**
 * pemicu — buat draft SEKALI per (attempt, varian) bila attempt siap closing
 * (Approved / Auto Approved / Closed-Success) dan Data Kontrak lengkap untuk
 * varian itu. Idempoten: lock baris attempt + cek draft aktif + `ON CONFLICT DO
 * NOTHING` pada `uq_ktr_aktif_per_varian`. Pembuatan dokumen di luar transaksi
 * pembuatan draft; kegagalannya dicatat (tombol Coba Lagi), tidak dilempar.
 */
export async function pemicu(
  sql: Sql, deps: Deps, attemptId: string, opsi: { cadangan?: boolean } = {}, now: Date = new Date(),
): Promise<HasilPemicu> {
  const hasil: HasilPemicu = { dibuat: [], versiDibuat: [], gagal: [], tanpaPeta: [], alasanTidakDibuat: null };
  const cadangan = opsi.cadangan === true;
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const a = await bacaAttempt(tx, attemptId, true);
    if (!STATUS_ATTEMPT_SIAP.has(a.status)) {
      hasil.alasanTidakDibuat = 'attempt belum Approved / Auto Approved';
      return;
    }
    // Sinkronkan client_id (pasca-closing) ke Data Kontrak & draft attempt ini.
    if (a.client_id !== null) {
      await tx`update kontrak_data set client_id = ${a.client_id} where attempt_id = ${attemptId} and client_id is null`;
      await tx`update kontrak_draft set client_id = ${a.client_id} where attempt_id = ${attemptId} and client_id is null`;
    }
    const data = (await bacaData(tx, attemptId)) ?? KOSONG_DATA(attemptId);
    const katalog = await bacaKatalog(tx);
    const kel = kelompokkanPaket(await bacaBarisLayanan(tx, attemptId), katalog);
    hasil.tanpaPeta = kel.tanpaPeta.map((b) => b.nama);
    for (const [varian, g] of kel.perTemplate) {
      const pk = g.kodePaket === null ? null : (katalog.get(g.kodePaket) ?? null);
      const cakupan = tx.json(g.baris.map((b) => ({ master_service_id: b.masterServiceId, nama: b.nama, platform: b.platform, harga: b.harga })) as never);
      const ada = await tx<{ id: string; kode_paket: string | null; status: string }[]>`
        select id, kode_paket, status from kontrak_draft
         where attempt_id = ${attemptId} and varian = ${varian} and status <> ${STATUS_DIBATALKAN}`;
      if (ada.length > 0) {
        // Draft menunggu pilihan paket & kini paketnya jelas (pilihan manual) ⇒ isi default.
        const e = ada[0];
        if (e.kode_paket === null && pk !== null && (e.status === STATUS_DRAFT || e.status === STATUS_DIREVIEW)) {
          await tx`update kontrak_draft set kode_paket = ${pk.def.kodePaket},
                     isian_paket = ${tx.json(k.nilaiDefaultIsian(pk.isian) as never)}, cakupan = ${cakupan}, updated_at = now()
                    where id = ${e.id}`;
          await ex.audit.insertAudit({
            entityType: ENTITY, entityId: e.id, actorEmployeeId: SYSTEM_ID, action: 'paket_diatur',
            beforeJson: { kode_paket: null }, afterJson: { kode_paket: pk.def.kodePaket, sumber: 'pilihan_layanan' },
            createdBy: SYSTEM_ID,
          });
          if (pk.def.modulB === 'ya' && data.tanpaBinding) await pastikanBarisTanpaBinding(tx, e.id, SYSTEM_ID);
        }
        continue;
      }
      // Komisi wajib bila paket (atau SEMUA kandidatnya) ber-Modul A "ya".
      const komisiWajib = pk !== null
        ? pk.def.modulA === 'ya'
        : g.kandidat.length > 0 && g.kandidat.every((x) => katalog.get(x)?.def.modulA === 'ya');
      if (!cadangan && !isKontrakDataLengkap(komisiWajib, data).lengkap) continue;
      const id = await ex.ident.identNext('KTR', now);
      const ins = await tx<{ id: string }[]>`
        insert into kontrak_draft (id, attempt_id, client_id, varian, kode_paket, isian_paket, cakupan, status, sumber, created_by)
        values (${id}, ${attemptId}, ${a.client_id}, ${varian}, ${pk?.def.kodePaket ?? null},
                ${tx.json((pk === null ? {} : k.nilaiDefaultIsian(pk.isian)) as never)}, ${cakupan},
                ${STATUS_DRAFT}, ${cadangan ? 'cadangan_closing' : 'pra_closing'}, ${SYSTEM_ID})
        on conflict (attempt_id, varian) where status <> '[Dibatalkan]' do nothing
        returning id`;
      if (ins.length === 0) continue;
      await ex.audit.insertAudit({
        entityType: ENTITY, entityId: id, actorEmployeeId: SYSTEM_ID, action: 'generate',
        beforeJson: null,
        afterJson: {
          attempt_id: attemptId, varian, kode_paket: pk?.def.kodePaket ?? null, status: STATUS_DRAFT,
          sumber: cadangan ? 'cadangan_closing' : 'pra_closing',
        },
        createdBy: SYSTEM_ID,
      });
      if (pk !== null && pk.def.modulB === 'ya' && data.tanpaBinding) await pastikanBarisTanpaBinding(tx, id, SYSTEM_ID);
      await notification.emit(ex.notify, {
        event: notification.EVENTS.KontrakDraftDibuat, entityType: ENTITY, entityId: id, actor: SYSTEM_ID,
        explicitRecipients: await pihakSalesIds(tx, attemptId), notifyActor: false, deepLink: `/kontrak/${id}`,
      });
      hasil.dibuat.push(id);
    }
  });
  // Dokumen: di luar transaksi pembuatan draft. Draft baru + draft lama yang
  // belum pernah berhasil punya versi (Coba Lagi otomatis berikutnya).
  const tanpaVersi = await sql<{ id: string }[]>`
    select id from kontrak_draft
     where attempt_id = ${attemptId} and versi_aktif = 0 and status in (${STATUS_DRAFT}, ${STATUS_DIREVIEW})
       and (kode_paket is not null or varian in ('2C', '2E'))
     order by id`;
  for (const { id } of tanpaVersi) {
    try {
      await withTransaction(sql, async (tx) => {
        const d = await lockDraft(tx, id);
        if (d.versi_aktif > 0) return;
        const r = await rakit(tx, deps, d, now);
        await tulisVersi(tx, deps, d, r, 'otomatis', SYSTEM_ID);
      });
      hasil.versiDibuat.push(id);
    } catch (e) {
      const pesan = e instanceof Error ? e.message : String(e);
      hasil.gagal.push({ kontrakId: id, pesan });
      await catatGagal(sql, id, attemptId, pesan, now);
    }
  }
  return hasil;
}

/**
 * pemicuAman — pembungkus yang TIDAK PERNAH melempar: dipanggil setelah
 * negosiasi/closing commit. Kegagalan dicatat ke audit (`generate_gagal`).
 */
export async function pemicuAman(
  sql: Sql, deps: Deps | null, attemptId: string, opsi: { cadangan?: boolean } = {}, now: Date = new Date(),
): Promise<HasilPemicu | null> {
  if (deps === null) return null;
  try {
    return await pemicu(sql, deps, attemptId, opsi, now);
  } catch (e) {
    await catatGagal(sql, null, attemptId, e instanceof Error ? e.message : String(e), now);
    return null;
  }
}

async function sinkronTanpaBinding(tx: Queryable, kontrakId: string, tanpaBinding: boolean, oleh: string, now: Date): Promise<void> {
  if (tanpaBinding) {
    await pastikanBarisTanpaBinding(tx, kontrakId, oleh);
    return;
  }
  await tx`update kontrak_penyimpangan set dicabut_oleh = ${oleh}, dicabut_pada = ${now}
            where kontrak_id = ${kontrakId} and jenis = 'tanpa_binding' and dicabut_oleh is null`;
}

/**
 * Sinkronkan baris KUNING `isian_paket` dengan hasil validasi: teks yang sama
 * DIPERTAHANKAN (persetujuan Director tidak hilang), teks yang tidak lagi
 * berlaku dicabut, teks baru ditambah. Kembalikan jumlah baris baru.
 */
async function sinkronKuningPaket(tx: Queryable, kontrakId: string, kuning: k.IsianKuning[], oleh: string, now: Date): Promise<number> {
  const ada = await tx<{ id: string; teks: string }[]>`
    select id::text as id, teks from kontrak_penyimpangan
     where kontrak_id = ${kontrakId} and jenis = 'isian_paket' and dicabut_oleh is null`;
  const baru = new Set(kuning.map((x) => x.teks));
  for (const r of ada) {
    if (!baru.has(r.teks)) {
      await tx`update kontrak_penyimpangan set dicabut_oleh = ${oleh}, dicabut_pada = ${now} where id = ${r.id}::bigint`;
    }
  }
  const lama = new Set(ada.map((r) => r.teks));
  let n = 0;
  for (const t of baru) {
    if (lama.has(t)) continue;
    await tx`insert into kontrak_penyimpangan (kontrak_id, jenis, kategori, teks, dibuat_oleh, dibuat_pada)
             values (${kontrakId}, 'isian_paket', 'KUNING', ${t}, ${oleh}, ${now})`;
    n += 1;
  }
  return n;
}

async function pastikanBarisTanpaBinding(tx: Queryable, kontrakId: string, oleh: string): Promise<void> {
  const ada = await tx<{ id: string }[]>`
    select id::text as id from kontrak_penyimpangan
     where kontrak_id = ${kontrakId} and jenis = 'tanpa_binding' and dicabut_oleh is null`;
  if (ada.length > 0) return;
  await tx`
    insert into kontrak_penyimpangan (kontrak_id, jenis, kategori, teks, dibuat_oleh)
    values (${kontrakId}, 'tanpa_binding', 'KUNING', ${k.TEKS_F_TANPA_BINDING}, ${oleh})`;
}

// ---------------------------------------------------------------------------
// Data Kontrak — simpan
// ---------------------------------------------------------------------------

const SENSITIF = new Set(['nib', 'npwp', 'nik']);
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

function teks(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '') return null;
  return s.slice(0, max);
}

function persenInput(v: unknown): string | null {
  const s = teks(v, 10);
  if (s === null) return null;
  const p = k.normalisasiPersen(s);
  if (p === null || p === '0') throw new ValidationError(MSG_ANGKA_TIDAK_SAH);
  return p;
}

function uangInput(v: unknown): string | null {
  const s = teks(v, 32);
  if (s === null) return null;
  let m: money.Money;
  try {
    m = money.parse(s.replace(/\./g, '').replace(',', '.'));
  } catch {
    throw new ValidationError(MSG_ANGKA_TIDAK_SAH);
  }
  if (m <= 0n || !money.muatKolomUang(m)) throw new ValidationError(MSG_ANGKA_TIDAK_SAH);
  return money.decimal(m);
}

function tanggalInput(v: unknown): string | null {
  const s = teks(v, 10);
  if (s === null) return null;
  if (!RE_DATE.test(s) || k.uraiTanggal(s) === null) throw new ValidationError(MSG_TANGGAL_TIDAK_SAH);
  return s;
}

/** Normalisasi input → KontrakData baru (gabung dengan yang lama). */
export function normalisasiInput(lama: KontrakData, input: KontrakDataInput): KontrakData {
  const d: KontrakData = { ...lama };
  const has = (key: keyof KontrakDataInput) => Object.prototype.hasOwnProperty.call(input, key);
  if (has('namaKlienLegal')) d.namaKlienLegal = teks(input.namaKlienLegal, 255);
  if (has('bentukUsaha')) {
    const b = teks(input.bentukUsaha, 16);
    if (b !== null && !(k.BENTUK_USAHA as readonly string[]).includes(b)) throw new ValidationError();
    d.bentukUsaha = b as k.BentukUsaha | null;
  }
  if (has('namaUsaha')) d.namaUsaha = teks(input.namaUsaha, 255);
  if (has('alamat')) d.alamat = teks(input.alamat, 500);
  if (has('nib')) d.nib = teks(input.nib, 32);
  if (has('npwp')) d.npwp = teks(input.npwp, 32);
  if (has('nik')) d.nik = teks(input.nik, 32);
  if (has('wakilNama')) d.wakilNama = teks(input.wakilNama, 255);
  if (has('wakilJabatan')) d.wakilJabatan = teks(input.wakilJabatan, 255);
  if (has('kanalEmail')) d.kanalEmail = teks(input.kanalEmail, 255);
  if (has('kanalWhatsapp')) d.kanalWhatsapp = teks(input.kanalWhatsapp, 32);
  if (has('narahubungNama')) d.narahubungNama = teks(input.narahubungNama, 255);
  if (has('narahubungJabatan')) d.narahubungJabatan = teks(input.narahubungJabatan, 255);
  if (has('skemaBayar')) {
    const s = teks(input.skemaBayar, 8);
    if (s !== null && s !== 'lunas' && s !== 'termin') throw new ValidationError();
    d.skemaBayar = s as k.SkemaBayar | null;
  }
  if (has('termin')) {
    const arr = Array.isArray(input.termin) ? input.termin : [];
    if (arr.length > 10) throw new ValidationError();
    d.termin = arr.map((t) => ({
      nominal: uangInput(t?.nominal), persen: persenInput(t?.persen), jatuhTempo: tanggalInput(t?.jatuhTempo),
    }));
  }
  if (has('skemaKomisi')) {
    const s = teks(input.skemaKomisi, 16);
    if (s !== null && !['skema1', 'skema2', 'tanpa_komisi'].includes(s)) throw new ValidationError();
    d.skemaKomisi = s as k.SkemaKomisi | null;
  }
  if (has('komisiPersen')) d.komisiPersen = persenInput(input.komisiPersen);
  if (has('baselineNominal')) d.baselineNominal = uangInput(input.baselineNominal);
  if (has('baselinePeriode')) d.baselinePeriode = teks(input.baselinePeriode, 64);
  if (has('tanpaBinding')) d.tanpaBinding = input.tanpaBinding === true;
  if (has('durasiPaketHari')) {
    const n = input.durasiPaketHari === null || input.durasiPaketHari === undefined ? null : Number(input.durasiPaketHari);
    if (n !== null && ![30, 45, 60].includes(n)) throw new ValidationError();
    d.durasiPaketHari = n;
  }
  if (has('talanganPersen')) d.talanganPersen = persenInput(input.talanganPersen);
  if (has('penandaTanganDireksi')) d.penandaTanganDireksi = input.penandaTanganDireksi !== false;
  if (has('penandaTanganNama')) d.penandaTanganNama = teks(input.penandaTanganNama, 255) ?? DEFAULT_PENANDA_TANGAN_NAMA;
  if (has('penandaTanganJabatan')) d.penandaTanganJabatan = teks(input.penandaTanganJabatan, 255) ?? DEFAULT_PENANDA_TANGAN_JABATAN;
  if (has('suratKuasaNomor')) d.suratKuasaNomor = teks(input.suratKuasaNomor, 64);
  if (has('suratKuasaTanggal')) d.suratKuasaTanggal = tanggalInput(input.suratKuasaTanggal);
  if (has('tanggalTtd')) d.tanggalTtd = tanggalInput(input.tanggalTtd);
  // Turunan yang konsisten (bukan tebakan):
  if (d.bentukUsaha !== 'perorangan') d.nik = null; // PT/CV ⇒ NIK "tidak berlaku" (CHECK ck_kd_nik)
  if (d.skemaKomisi !== 'skema2') {
    d.baselineNominal = null;
    d.baselinePeriode = null;
  }
  if (d.skemaKomisi === 'tanpa_komisi') d.komisiPersen = null;
  if (d.skemaBayar !== 'termin') d.termin = [];
  if (d.penandaTanganDireksi) {
    d.suratKuasaNomor = null;
    d.suratKuasaTanggal = null;
  }
  return d;
}

/** Selisih untuk audit — nilai NIK/NPWP/NIB disamarkan. */
export function selisihAudit(lama: KontrakData, baru: KontrakData): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const peta: Record<string, keyof KontrakData> = {
    nama_klien_legal: 'namaKlienLegal', bentuk_usaha: 'bentukUsaha', nama_usaha: 'namaUsaha', alamat: 'alamat',
    nib: 'nib', npwp: 'npwp', nik: 'nik', wakil_nama: 'wakilNama', wakil_jabatan: 'wakilJabatan',
    kanal_email: 'kanalEmail', kanal_whatsapp: 'kanalWhatsapp', narahubung_nama: 'narahubungNama',
    narahubung_jabatan: 'narahubungJabatan', skema_bayar: 'skemaBayar', termin: 'termin',
    skema_komisi: 'skemaKomisi', komisi_persen: 'komisiPersen', baseline_nominal: 'baselineNominal',
    baseline_periode: 'baselinePeriode', tanpa_binding: 'tanpaBinding', durasi_paket_hari: 'durasiPaketHari',
    talangan_persen: 'talanganPersen', penanda_tangan_direksi: 'penandaTanganDireksi',
    penanda_tangan_mea_nama: 'penandaTanganNama', penanda_tangan_mea_jabatan: 'penandaTanganJabatan',
    surat_kuasa_nomor: 'suratKuasaNomor', surat_kuasa_tanggal: 'suratKuasaTanggal', tanggal_ttd: 'tanggalTtd',
  };
  for (const [kol, f] of Object.entries(peta)) {
    const a = JSON.stringify(lama[f]);
    const b = JSON.stringify(baru[f]);
    if (a === b) continue;
    if (SENSITIF.has(kol)) {
      before[kol] = lama[f] === null ? null : '[disamarkan]';
      after[kol] = baru[f] === null ? null : '[disamarkan]';
    } else {
      before[kol] = lama[f];
      after[kol] = baru[f];
    }
  }
  return { before, after };
}

/** simpanData — upsert Lembar Data (audit tersamar), lalu pemicu (setelah commit). */
export async function simpanData(
  sql: Sql, deps: Deps | null, actor: Actor, attemptId: string, input: KontrakDataInput, now: Date = new Date(),
): Promise<KontrakData> {
  const baru = await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const a = await bacaAttempt(tx, attemptId, true);
    const pihak = await pihakDari(tx, actor, a);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    const lamaRow = await bacaData(tx, attemptId);
    const lama = lamaRow ?? KOSONG_DATA(attemptId);
    const d = normalisasiInput(lama, input);
    const terminJson = d.termin.map((t) => ({ nominal: t.nominal, persen: t.persen, jatuh_tempo: t.jatuhTempo }));
    const persenDb = (p: string | null) => (p === null ? null : p.replace(',', '.'));
    await tx`
      insert into kontrak_data
        (attempt_id, client_id, nama_klien_legal, bentuk_usaha, nama_usaha, alamat, nib, npwp, nik, wakil_nama,
         wakil_jabatan, kanal_email, kanal_whatsapp, narahubung_nama, narahubung_jabatan, skema_bayar, termin,
         skema_komisi, komisi_persen, baseline_nominal, baseline_periode, tanpa_binding, durasi_paket_hari,
         talangan_persen, penanda_tangan_direksi, penanda_tangan_mea_nama, penanda_tangan_mea_jabatan,
         surat_kuasa_nomor, surat_kuasa_tanggal, tanggal_ttd, created_by, updated_by, updated_at)
      values
        (${attemptId}, ${a.client_id}, ${d.namaKlienLegal}, ${d.bentukUsaha}, ${d.namaUsaha}, ${d.alamat}, ${d.nib},
         ${d.npwp}, ${d.nik}, ${d.wakilNama}, ${d.wakilJabatan}, ${d.kanalEmail}, ${d.kanalWhatsapp},
         ${d.narahubungNama}, ${d.narahubungJabatan}, ${d.skemaBayar}, ${tx.json(terminJson as never)},
         ${d.skemaKomisi}, ${persenDb(d.komisiPersen)}, ${d.baselineNominal}, ${d.baselinePeriode}, ${d.tanpaBinding},
         ${d.durasiPaketHari}, ${persenDb(d.talanganPersen)}, ${d.penandaTanganDireksi}, ${d.penandaTanganNama},
         ${d.penandaTanganJabatan}, ${d.suratKuasaNomor}, ${d.suratKuasaTanggal}, ${d.tanggalTtd},
         ${actor.employeeId}, ${actor.employeeId}, ${now})
      on conflict (attempt_id) do update set
        client_id = coalesce(kontrak_data.client_id, excluded.client_id),
        nama_klien_legal = excluded.nama_klien_legal, bentuk_usaha = excluded.bentuk_usaha,
        nama_usaha = excluded.nama_usaha, alamat = excluded.alamat, nib = excluded.nib, npwp = excluded.npwp,
        nik = excluded.nik, wakil_nama = excluded.wakil_nama, wakil_jabatan = excluded.wakil_jabatan,
        kanal_email = excluded.kanal_email, kanal_whatsapp = excluded.kanal_whatsapp,
        narahubung_nama = excluded.narahubung_nama, narahubung_jabatan = excluded.narahubung_jabatan,
        skema_bayar = excluded.skema_bayar, termin = excluded.termin, skema_komisi = excluded.skema_komisi,
        komisi_persen = excluded.komisi_persen, baseline_nominal = excluded.baseline_nominal,
        baseline_periode = excluded.baseline_periode, tanpa_binding = excluded.tanpa_binding,
        durasi_paket_hari = excluded.durasi_paket_hari, talangan_persen = excluded.talangan_persen,
        penanda_tangan_direksi = excluded.penanda_tangan_direksi,
        penanda_tangan_mea_nama = excluded.penanda_tangan_mea_nama,
        penanda_tangan_mea_jabatan = excluded.penanda_tangan_mea_jabatan,
        surat_kuasa_nomor = excluded.surat_kuasa_nomor, surat_kuasa_tanggal = excluded.surat_kuasa_tanggal,
        tanggal_ttd = excluded.tanggal_ttd, updated_by = excluded.updated_by, updated_at = excluded.updated_at`;
    const { before, after } = selisihAudit(lama, d);
    await ex.audit.insertAudit({
      entityType: ENTITY_DATA, entityId: attemptId, actorEmployeeId: actor.employeeId,
      action: lamaRow === null ? 'create' : 'update', beforeJson: lamaRow === null ? null : before, afterJson: after,
      createdBy: actor.employeeId,
    });
    // Paket ber-Modul B (binding) tanpa binding → pastikan baris KUNING ada / dicabut di draft aktif.
    const aktif = await tx<{ id: string }[]>`
      select d.id from kontrak_draft d join kontrak_paket p on p.kode_paket = d.kode_paket
       where d.attempt_id = ${attemptId} and p.modul_b = 'ya' and d.status in (${STATUS_DRAFT}, ${STATUS_DIREVIEW})`;
    for (const r of aktif) await sinkronTanpaBinding(tx, r.id, d.tanpaBinding, actor.employeeId, now);
    return d;
  });
  await pemicuAman(sql, deps, attemptId, {}, now);
  return { ...baru, updatedBy: actor.employeeId, updatedAt: now };
}

// ---------------------------------------------------------------------------
// Baca: panel Kontrak (attempt / client) + detail draft
// ---------------------------------------------------------------------------

export interface PenyimpanganView {
  id: string;
  jenis: string;
  kategori: string;
  teks: string;
  dibuatOleh: string;
  dibuatNama: string | null;
  dibuatPada: Date;
  disetujuiOleh: string | null;
  disetujuiNama: string | null;
  disetujuiPada: Date | null;
}

export interface VersiView {
  noVersi: number;
  alasan: string;
  final: boolean;
  dibuatOleh: string;
  dibuatPada: Date;
  ukuranBytes: number;
  jumlahKurungSiku: number;
}

export interface DraftView {
  id: string;
  attemptId: string;
  clientId: string | null;
  varian: string;
  /** Paket kontrak (follow-up 3); null = belum dipilih / draft lama template beku. */
  kodePaket: string | null;
  status: string;
  nomorSpk: string | null;
  versiAktif: number;
  flagKuning: boolean;
  nilaiBiayaJasa: string | null;
  sumber: string;
  gagalPesan: string | null;
  cakupan: { masterServiceId: string; nama: string; platform: string; harga: string }[];
  finalOleh: string | null;
  finalPada: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DraftDetail extends DraftView {
  versi: VersiView[];
  penyimpangan: PenyimpanganView[];
  /** Ringkasan versi aktif (null bila belum ada versi). */
  ringkasan: k.Ringkasan | null;
  /** Pratinjau HTML versi aktif — dirender ulang dari snapshot? Tidak: dari keadaan sekarang bila belum ada versi. */
  pratinjauHtml: string | null;
  dataBerubah: boolean;
  templateBerubah: boolean;
  bolehTulis: boolean;
  bolehFinal: boolean;
  bolehSetujuiKuning: boolean;
  /** Sales Head (satu-satunya pemfinal) sudah dikonfigurasi dan aktif. */
  salesHeadDiatur: boolean;
  aksi: string[];
  /** Ringkasan paket terpilih (null = belum dipilih / draft lama). */
  paket: PaketRingkas | null;
  /** Definisi isian paket terpilih (urut) — form isian per tipe. */
  isianDef: k.DefIsian[];
  /** Nilai isian tervalidasi (default + simpanan). */
  isianPaket: k.NilaiIsian;
  /** Label isian wajib yang masih kosong (memblokir [Final]). */
  isianWajibKosong: string[];
  /** Paket yang boleh dipilih untuk template draft ini. */
  pilihanPaket: PaketRingkas[];
  /** Kandidat dari peta nama jasa (disarankan, urut kode). */
  paketDisarankan: string[];
  /** Catatan bila template dibekukan untuk kontrak baru (2E/2C) — draft lama tetap jalan. */
  templateBeku: string | null;
}

export interface PaketRingkas {
  kodePaket: string;
  kodeTemplate: string;
  namaPaket: string;
  status: k.StatusPaket;
  modulA: k.StatusModul;
  modulB: k.StatusModul;
  modulC: k.StatusModul;
  durasiDefaultHari: number | null;
}

function ringkasPaket(p: PaketKatalog): PaketRingkas {
  const d = p.def;
  return {
    kodePaket: d.kodePaket, kodeTemplate: d.kodeTemplate, namaPaket: d.namaPaket, status: d.status,
    modulA: d.modulA, modulB: d.modulB, modulC: d.modulC, durasiDefaultHari: d.durasiDefaultHari,
  };
}

/** Status satu baris layanan terhadap peta paket. */
export type StatusLayanan = 'paket' | 'perlu_pilih_paket' | 'tanpa_peta' | 'meago' | 'msa_sow';

export interface LayananView {
  masterServiceId: string;
  nama: string;
  platform: string;
  harga: string;
  kandidat: string[];
  pilihan: { kodePaket: string | null; msaSow: boolean } | null;
  status: StatusLayanan;
  /** Kode template SPK yang memuat layanan ini (null bila tanpa peta / MEAGO / MSA+SOW). */
  varian: string | null;
}

function layananView(kel: HasilKelompok): LayananView[] {
  const out: LayananView[] = [];
  const v = (b: BarisLayanan, status: StatusLayanan, varian: string | null): LayananView => ({
    masterServiceId: b.masterServiceId, nama: b.nama, platform: b.platform, harga: b.harga, kandidat: b.kandidat,
    pilihan: b.pilihan, status, varian,
  });
  for (const [varian, g] of kel.perTemplate) {
    for (const b of g.baris) out.push(v(b, g.kodePaket === null ? 'perlu_pilih_paket' : 'paket', varian));
  }
  for (const b of kel.tanpaPeta) out.push(v(b, 'tanpa_peta', null));
  for (const b of kel.meago) out.push(v(b, 'meago', null));
  for (const b of kel.msaSow) out.push(v(b, 'msa_sow', null));
  return out;
}

function toDraftView(r: DraftRow): DraftView {
  const cak = Array.isArray(r.cakupan) ? r.cakupan as Record<string, unknown>[] : [];
  return {
    id: r.id, attemptId: r.attempt_id, clientId: r.client_id, varian: r.varian, kodePaket: r.kode_paket, status: r.status,
    nomorSpk: r.nomor_spk, versiAktif: r.versi_aktif, flagKuning: r.flag_kuning,
    nilaiBiayaJasa: r.nilai_biaya_jasa === null ? null : money.decimal(money.parse(r.nilai_biaya_jasa)),
    sumber: r.sumber, gagalPesan: r.gagal_pesan,
    cakupan: cak.map((c) => ({
      masterServiceId: String(c.master_service_id ?? ''), nama: String(c.nama ?? ''), platform: String(c.platform ?? ''),
      harga: String(c.harga ?? '0.00'),
    })),
    finalOleh: r.final_oleh, finalPada: r.final_pada, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

export interface PanelKontrak {
  attemptId: string;
  attemptStatus: string;
  clientId: string | null;
  data: KontrakData | null;
  /** Saran prefill — hanya untuk penulis. */
  saran: SaranData | null;
  kelengkapan: { varian: string; kodePaket: string | null; kandidat: string[]; lengkap: boolean; kurang: string[] }[];
  draft: DraftView[];
  layananTanpaPeta: string[];
  pesanTanpaPeta: string | null;
  /** Semua baris layanan proposal + statusnya terhadap peta paket. */
  layanan: LayananView[];
  /** Ada paket MEAGO "bukan kontrak Agency" ⇒ pakai kontrak Merchant MEAGO. */
  pesanMeago: string | null;
  /** Ada layanan jalur MSA + SOW (KUNING, manual). */
  pesanMsaSow: string | null;
  /** Paket yang boleh dipilih manual (dropdown "pilih paket"), hanya untuk penulis. */
  paketTersedia: PaketRingkas[];
  bolehTulis: boolean;
  bolehBacaData: boolean;
  /** Sales Head (satu-satunya pemfinal) sudah dikonfigurasi dan aktif. */
  salesHeadDiatur: boolean;
  /** Draft Final terbaru (untuk isi otomatis Link Kontrak di Closing Form). */
  finalTerbaru: { id: string; nomorSpk: string; skemaBayar: k.SkemaBayar | null } | null;
}

export async function panelAttempt(sql: Queryable, actor: Actor, attemptId: string): Promise<PanelKontrak> {
  const a = await bacaAttempt(sql, attemptId);
  const pihak = await pihakDari(sql, actor, a);
  const drafts = (await sql<DraftRow[]>`${DRAFT_COLS(sql)} where attempt_id = ${attemptId} order by varian, created_at`);
  const bolehBacaData = canReadKontrakData(actor, pihak);
  const terlihat = drafts.filter((d) => canReadKontrak(actor, pihak, d.status));
  if (!bolehBacaData && terlihat.length === 0) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  const bolehTulis = canWriteKontrak(actor, pihak);
  const data = bolehBacaData ? await bacaData(sql, attemptId) : null;
  const baris = await bacaBarisLayanan(sql, attemptId);
  const katalog = await bacaKatalog(sql);
  const kel = kelompokkanPaket(baris, katalog);
  const tanpaPeta = kel.tanpaPeta;
  const dataUji = data ?? KOSONG_DATA(attemptId);
  const kelengkapan = bolehBacaData
    ? [...kel.perTemplate.values()].map((g) => {
      const pk = g.kodePaket === null ? undefined : katalog.get(g.kodePaket);
      const komisiWajib = pk !== undefined
        ? pk.def.modulA === 'ya'
        : g.kandidat.length > 0 && g.kandidat.every((x) => katalog.get(x)?.def.modulA === 'ya');
      return { varian: g.varian, kodePaket: g.kodePaket, kandidat: g.kandidat, ...isKontrakDataLengkap(komisiWajib, dataUji) };
    })
    : [];
  const final = terlihat.filter((d) => d.status === STATUS_FINAL && d.nomor_spk !== null)
    .sort((x, y) => (y.final_pada?.getTime() ?? 0) - (x.final_pada?.getTime() ?? 0))[0];
  return {
    attemptId, attemptStatus: a.status, clientId: a.client_id, data,
    saran: bolehTulis ? await bacaSaran(sql, a) : null,
    salesHeadDiatur: (await salesHeadId(sql)) !== null,
    kelengkapan, draft: terlihat.map(toDraftView),
    layananTanpaPeta: tanpaPeta.map((b) => b.nama),
    pesanTanpaPeta: tanpaPeta.length > 0 ? MSG_TANPA_PETA : null,
    layanan: layananView(kel),
    pesanMeago: kel.meago.length > 0 ? MSG_MEAGO : null,
    pesanMsaSow: kel.msaSow.length > 0 ? MSG_MSA_SOW : null,
    paketTersedia: bolehTulis ? [...katalog.values()].filter(paketBolehDipilih).map(ringkasPaket) : [],
    bolehTulis, bolehBacaData,
    finalTerbaru: final === undefined ? null : { id: final.id, nomorSpk: final.nomor_spk as string, skemaBayar: data?.skemaBayar ?? null },
  };
}

/** panelClient — Client Record `/clients/{id}`: panel attempt pemenangnya. */
export async function panelClient(sql: Queryable, actor: Actor, clientId: string): Promise<PanelKontrak | null> {
  const c = await sql<{ winning_attempt_id: string | null }[]>`select winning_attempt_id from clients where id = ${clientId}`;
  if (c.length === 0) throw new NotFoundError('[klien tidak ditemukan]');
  if (c[0].winning_attempt_id === null) return null;
  return panelAttempt(sql, actor, c[0].winning_attempt_id);
}

async function konteksDraft(sql: Queryable, actor: Actor, id: string): Promise<{ d: DraftRow; a: AttemptRow; pihak: PihakKontrak }> {
  const rows = await sql<DraftRow[]>`${DRAFT_COLS(sql)} where id = ${id}`;
  if (rows.length === 0) throw new NotFoundError();
  const d = rows[0];
  const a = await bacaAttempt(sql, d.attempt_id);
  const pihak = await pihakDari(sql, actor, a);
  if (!canReadKontrak(actor, pihak, d.status)) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  return { d, a, pihak };
}

export async function getDraft(sql: Queryable, deps: Deps | null, actor: Actor, id: string, now: Date = new Date()): Promise<DraftDetail> {
  const { d, pihak } = await konteksDraft(sql, actor, id);
  const versi = await sql<{ no_versi: number; alasan: string; final: boolean; dibuat_oleh: string; dibuat_pada: Date;
    ukuran_bytes: number; field_kosong: unknown; ringkasan: unknown; snapshot: unknown; template: unknown }[]>`
    select no_versi, alasan, final, dibuat_oleh, dibuat_pada, ukuran_bytes, field_kosong, ringkasan, snapshot, template
      from kontrak_draft_versi where kontrak_id = ${id} order by no_versi`;
  const aktif = versi.find((v) => v.no_versi === d.versi_aktif) ?? null;
  const pny = await bacaPenyimpangan(sql, id);
  const bolehTulis = canWriteKontrak(actor, pihak);
  const adaKuning = pny.some((p) => p.kategori === 'KUNING');
  let dataBerubah = false;
  let templateBerubah = false;
  let pratinjauHtml: string | null = null;
  if (deps !== null && d.status !== STATUS_DIBATALKAN) {
    try {
      const r = await rakit(sql, deps, d, now);
      pratinjauHtml = k.keHtml(r.hasil.blok);
      if (aktif !== null && d.status !== STATUS_FINAL) {
        const snap = (aktif.snapshot ?? {}) as { sidik?: string };
        dataBerubah = snap.sidik !== sidikIsian(r.isian);
        const jejakLama = JSON.stringify(aktif.template);
        templateBerubah = jejakLama !== JSON.stringify(r.jejak);
      }
    } catch {
      pratinjauHtml = null;
    }
  }
  const aksi: string[] = [];
  if (bolehTulis && (d.status === STATUS_DRAFT || d.status === STATUS_DIREVIEW)) aksi.push('buat_ulang', 'batalkan', 'tambah_penyimpangan');
  if (bolehTulis && d.status === STATUS_DRAFT) aksi.push('ajukan_review');
  if (bolehTulis && d.status === STATUS_DIREVIEW) aksi.push('kembalikan_draft');
  if (d.status === STATUS_DIREVIEW && canFinalkan(actor, pihak)) aksi.push('finalkan');
  const salesHeadDiatur = (await salesHeadId(sql)) !== null;
  const katalog = await bacaKatalog(sql);
  const pk = d.kode_paket === null ? undefined : katalog.get(d.kode_paket);
  const validasi = pk === undefined ? null : k.validasiIsianPaket(pk.isian, isianTersimpan(d.isian_paket));
  const kel = kelompokkanPaket(await bacaBarisLayanan(sql, d.attempt_id), katalog);
  if (bolehTulis && (d.status === STATUS_DRAFT || d.status === STATUS_DIREVIEW) && k.TEMPLATE_BEKU[d.varian] === undefined) {
    aksi.push('atur_paket');
  }
  return {
    ...toDraftView(d),
    salesHeadDiatur,
    paket: pk === undefined ? null : ringkasPaket(pk),
    isianDef: pk?.isian ?? [],
    isianPaket: validasi?.nilai ?? {},
    isianWajibKosong: validasi?.wajibKosong ?? [],
    pilihanPaket: [...katalog.values()].filter((x) => paketBolehDipilih(x) && x.def.kodeTemplate === d.varian).map(ringkasPaket),
    paketDisarankan: kel.perTemplate.get(d.varian as k.Varian)?.kandidat ?? [],
    templateBeku: k.TEMPLATE_BEKU[d.varian] ?? null,
    versi: versi.map((v) => ({
      noVersi: v.no_versi, alasan: v.alasan, final: v.final, dibuatOleh: v.dibuat_oleh, dibuatPada: v.dibuat_pada,
      ukuranBytes: v.ukuran_bytes, jumlahKurungSiku: Array.isArray(v.field_kosong) ? v.field_kosong.length : 0,
    })),
    penyimpangan: pny.map((p) => ({
      id: p.id, jenis: p.jenis, kategori: p.kategori, teks: p.teks, dibuatOleh: p.dibuat_oleh,
      dibuatNama: p.dibuat_nama, dibuatPada: p.dibuat_pada, disetujuiOleh: p.disetujui_oleh,
      disetujuiNama: p.disetujui_nama, disetujuiPada: p.disetujui_pada,
    })),
    ringkasan: aktif === null ? null : (aktif.ringkasan as k.Ringkasan),
    pratinjauHtml,
    dataBerubah,
    templateBerubah,
    bolehTulis,
    bolehFinal: d.status === STATUS_DIREVIEW && canFinalkan(actor, pihak),
    bolehSetujuiKuning: canSetujuiKuning(actor),
    aksi,
  };
}

// ---------------------------------------------------------------------------
// Mutasi draft
// ---------------------------------------------------------------------------

async function konteksTulis(tx: Queryable, actor: Actor, id: string): Promise<{ d: DraftRow; pihak: PihakKontrak }> {
  const d = await lockDraft(tx, id);
  const a = await bacaAttempt(tx, d.attempt_id);
  const pihak = await pihakDari(tx, actor, a);
  return { d, pihak };
}

async function transisi(ex: ReturnType<typeof executors>, id: string, to: string, actor: Actor): Promise<void> {
  const res = await statemachine.transition(ex.sm, { machine: MACHINE, entityType: ENTITY, table: TABLE, entityId: id, to, actor });
  if (!res.ok) {
    if (res.code === 'role_denied') throw new ForbiddenError(MSG_FORBIDDEN_FINAL);
    throw new ConflictError(MSG_TRANSISI_TIDAK_SAH);
  }
}

/** buatUlang — aksi eksplisit "Buat Ulang Draft" / "Coba Lagi": versi baru. */
export async function buatUlang(sql: Sql, deps: Deps, actor: Actor, id: string, now: Date = new Date()): Promise<DraftDetail> {
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { d, pihak } = await konteksTulis(tx, actor, id);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const r = await rakit(tx, deps, d, now);
    const no = await tulisVersi(tx, deps, d, r, d.versi_aktif === 0 ? 'otomatis' : 'buat_ulang', actor.employeeId);
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'regenerate',
      beforeJson: { versi_aktif: d.versi_aktif }, afterJson: { versi_aktif: no }, createdBy: actor.employeeId,
    });
  });
  return getDraft(sql, deps, actor, id, now);
}

/** Aksi status yang dikenali UI. */
export type AksiStatus = 'ajukan_review' | 'kembalikan_draft' | 'batalkan' | 'finalkan';

/**
 * ubahStatus — semua transisi lewat `sm_transition`. Final: KUNING belum
 * disetujui ⇒ ditolak; nomor SPK dialokasikan + docx final diunggah dalam SATU
 * transaksi (gagal unggah ⇒ rollback, nomor kembali — tanpa nomor bolong).
 */
export async function ubahStatus(sql: Sql, deps: Deps, actor: Actor, id: string, aksi: AksiStatus, now: Date = new Date()): Promise<DraftDetail> {
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { d, pihak } = await konteksTulis(tx, actor, id);
    if (aksi === 'finalkan') {
      const pny = await bacaPenyimpangan(tx, id);
      const kuning = pny.filter((p) => p.kategori === 'KUNING');
      if (!canFinalkan(actor, pihak)) {
        throw new ForbiddenError((await salesHeadId(tx)) === null ? MSG_SALES_HEAD_BELUM_DIATUR : MSG_FORBIDDEN_FINAL);
      }
      if (d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_TRANSISI_TIDAK_SAH);
      if (d.kode_paket === null && k.TEMPLATE_BEKU[d.varian] === undefined) throw new ConflictError(MSG_PAKET_BELUM_DIPILIH);
      if (d.kode_paket !== null) {
        const pk = (await bacaKatalog(tx)).get(d.kode_paket);
        if (pk === undefined) throw new ConflictError(MSG_PAKET_TIDAK_SAH);
        if (k.validasiIsianPaket(pk.isian, isianTersimpan(d.isian_paket)).wajibKosong.length > 0) {
          throw new ConflictError(MSG_ISIAN_WAJIB_KOSONG);
        }
      }
      if (kuning.some((p) => p.disetujui_oleh === null)) throw new ConflictError(MSG_KUNING_BELUM_DISETUJUI);
      const ymd = tz.dateString(now);
      const tahun = Number(ymd.slice(0, 4));
      const bulan = Number(ymd.slice(5, 7));
      const periode = k.kunciPeriodeNomorSpk(bulan, tahun);
      const nr = await tx<{ n: number }[]>`select kontrak_nomor_spk_berikut(${periode}) as n`;
      const urut = Number(nr[0].n);
      const nomor = k.formatNomorSpk(urut, bulan, tahun);
      const r = await rakit(tx, deps, d, now, nomor);
      await tx`
        update kontrak_draft
           set nomor_spk = ${nomor}, nomor_urut = ${urut}, nomor_periode = ${periode},
               final_oleh = ${actor.employeeId}, final_pada = ${now}
         where id = ${id}`;
      const no = await tulisVersi(tx, deps, d, r, 'final', actor.employeeId);
      await transisi(ex, id, STATUS_FINAL, actor);
      await ex.audit.insertAudit({
        entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'nomor_spk_dialokasikan',
        beforeJson: { nomor_spk: null }, afterJson: { nomor_spk: nomor, nomor_urut: urut, periode, versi_final: no },
        createdBy: actor.employeeId,
      });
      await notification.emit(ex.notify, {
        event: notification.EVENTS.KontrakFinal, entityType: ENTITY, entityId: id, actor: actor.employeeId,
        explicitRecipients: await pihakSalesIds(tx, d.attempt_id), notifyActor: false, deepLink: `/kontrak/${id}`,
      });
      return;
    }
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    const ke = aksi === 'ajukan_review' ? STATUS_DIREVIEW : aksi === 'kembalikan_draft' ? STATUS_DRAFT : STATUS_DIBATALKAN;
    if (aksi === 'ajukan_review' && d.versi_aktif === 0) throw new ConflictError(MSG_BELUM_ADA_VERSI);
    await transisi(ex, id, ke, actor);
    if (aksi === 'ajukan_review') {
      await notification.emit(ex.notify, {
        event: notification.EVENTS.KontrakPerluReview, entityType: ENTITY, entityId: id, actor: actor.employeeId,
        explicitRecipients: await penyetujuFinalIds(tx), notifyActor: false, deepLink: `/kontrak/${id}`,
      });
    }
  });
  return getDraft(sql, deps, actor, id, now);
}

/** tambahPenyimpangan — baris F manual (HIJAU/KUNING); MERAH ditolak. */
export async function tambahPenyimpangan(
  sql: Sql, deps: Deps | null, actor: Actor, id: string, input: { kategori: string; teks: string }, now: Date = new Date(),
): Promise<DraftDetail> {
  const kategori = (input.kategori ?? '').trim().toUpperCase();
  const teksF = (input.teks ?? '').trim();
  if (kategori === 'MERAH') throw new ValidationError(MSG_MERAH_DITOLAK);
  if ((kategori !== 'HIJAU' && kategori !== 'KUNING') || teksF === '' || teksF.length > 2000) throw new ValidationError();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { d, pihak } = await konteksTulis(tx, actor, id);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const ins = await tx<{ id: string }[]>`
      insert into kontrak_penyimpangan (kontrak_id, jenis, kategori, teks, dibuat_oleh, dibuat_pada)
      values (${id}, 'manual', ${kategori}, ${teksF}, ${actor.employeeId}, ${now}) returning id::text as id`;
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'penyimpangan_ditambah',
      beforeJson: null, afterJson: { penyimpangan_id: ins[0].id, kategori, teks: teksF }, createdBy: actor.employeeId,
    });
    if (kategori === 'KUNING') {
      await tx`update kontrak_draft set flag_kuning = true, updated_at = now() where id = ${id}`;
      await notification.emit(ex.notify, {
        event: notification.EVENTS.KontrakPerluParafDireksi, entityType: ENTITY, entityId: id, actor: actor.employeeId,
        explicitRecipients: await directorIds(tx), notifyActor: false, deepLink: `/kontrak/${id}`,
      });
    }
  });
  return getDraft(sql, deps, actor, id, now);
}

/** setujuiPenyimpangan — Director menyetujui satu baris KUNING (audit). */
export async function setujuiPenyimpangan(
  sql: Sql, deps: Deps | null, actor: Actor, id: string, penyimpanganId: string, now: Date = new Date(),
): Promise<DraftDetail> {
  if (!canSetujuiKuning(actor)) throw new ForbiddenError(MSG_FORBIDDEN_SETUJUI);
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const d = await lockDraft(tx, id);
    if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const rows = await tx<{ kategori: string; disetujui_oleh: string | null }[]>`
      select kategori, disetujui_oleh from kontrak_penyimpangan
       where id = ${penyimpanganId}::bigint and kontrak_id = ${id} and dicabut_oleh is null for update`;
    if (rows.length === 0) throw new NotFoundError('[penyimpangan tidak ditemukan]');
    if (rows[0].kategori !== 'KUNING') throw new ValidationError('[hanya penyimpangan KUNING yang perlu persetujuan Direksi]');
    if (rows[0].disetujui_oleh !== null) return;
    await tx`update kontrak_penyimpangan set disetujui_oleh = ${actor.employeeId}, disetujui_pada = ${now}
              where id = ${penyimpanganId}::bigint`;
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'penyimpangan_disetujui',
      beforeJson: { penyimpangan_id: penyimpanganId, disetujui_oleh: null },
      afterJson: { penyimpangan_id: penyimpanganId, disetujui_oleh: actor.employeeId }, createdBy: actor.employeeId,
    });
    await tx`select mark_notification_read(n.id, n.recipient_employee_id)
               from notifications n
              where n.entity_type = ${ENTITY} and n.entity_id = ${id}
                and n.event_type = ${notification.EVENTS.KontrakPerluParafDireksi} and n.read_at is null
                and not exists (select 1 from kontrak_penyimpangan p
                                 where p.kontrak_id = ${id} and p.kategori = 'KUNING'
                                   and p.disetujui_oleh is null and p.dicabut_oleh is null)`;
  });
  return getDraft(sql, deps, actor, id, now);
}

/** cabutPenyimpangan — penulis mencabut baris manual (audit). */
export async function cabutPenyimpangan(
  sql: Sql, deps: Deps | null, actor: Actor, id: string, penyimpanganId: string, now: Date = new Date(),
): Promise<DraftDetail> {
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { d, pihak } = await konteksTulis(tx, actor, id);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const r = await tx<{ id: string }[]>`
      update kontrak_penyimpangan set dicabut_oleh = ${actor.employeeId}, dicabut_pada = ${now}
       where id = ${penyimpanganId}::bigint and kontrak_id = ${id} and jenis = 'manual' and dicabut_oleh is null
      returning id::text as id`;
    if (r.length === 0) throw new NotFoundError('[penyimpangan tidak ditemukan]');
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'penyimpangan_dicabut',
      beforeJson: { penyimpangan_id: penyimpanganId }, afterJson: { dicabut: true }, createdBy: actor.employeeId,
    });
  });
  return getDraft(sql, deps, actor, id, now);
}

/** unduhVersi — cek izin + audit `unduh`; kembalikan path & nama berkas. */
export async function unduhVersi(
  sql: Sql, actor: Actor, id: string, noVersi: number | null,
): Promise<{ path: string; namaBerkas: string }> {
  const { d } = await konteksDraft(sql, actor, id);
  const no = noVersi ?? d.versi_aktif;
  if (no < 1) throw new ConflictError(MSG_BELUM_ADA_VERSI);
  // AM klien (pembaca Final saja) hanya boleh versi final.
  const rows = await sql<{ path_docx: string; final: boolean }[]>`
    select path_docx, final from kontrak_draft_versi where kontrak_id = ${id} and no_versi = ${no}`;
  if (rows.length === 0) throw new NotFoundError('[versi dokumen tidak ditemukan]');
  const a = await bacaAttempt(sql, d.attempt_id);
  const pihak = await pihakDari(sql, actor, a);
  if (!canReadKontrakData(actor, pihak) && !rows[0].final) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  await executors(sql).audit.insertAudit({
    entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'unduh',
    beforeJson: null, afterJson: { no_versi: no }, createdBy: actor.employeeId,
  });
  return { path: rows[0].path_docx, namaBerkas: rows[0].path_docx.split('/').pop() ?? `${id}.docx` };
}

// ---------------------------------------------------------------------------
// Paket draft + pilihan paket layanan (follow-up 3)
// ---------------------------------------------------------------------------

/** Versi baru sesudah perubahan paket/isian; kegagalan dicatat (Coba Lagi), tidak dilempar. */
async function regenerasi(sql: Sql, deps: Deps | null, id: string, oleh: string, now: Date): Promise<void> {
  if (deps === null) return;
  let attemptId = '';
  try {
    await withTransaction(sql, async (tx) => {
      const d = await lockDraft(tx, id);
      attemptId = d.attempt_id;
      if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) return;
      const r = await rakit(tx, deps, d, now);
      await tulisVersi(tx, deps, d, r, d.versi_aktif === 0 ? 'otomatis' : 'buat_ulang', oleh);
    });
  } catch (e) {
    await catatGagal(sql, id, attemptId, e instanceof Error ? e.message : String(e), now);
  }
}

export interface PaketDraftInput {
  /** Kode paket baru; undefined = tetap. Mengganti paket mereset isian ke default paket baru. */
  kodePaket?: string | null;
  /** Nilai isian (qty manual dsb.); kunci yang tidak dikirim tetap / default. */
  isian?: Record<string, unknown>;
}

/**
 * setPaketDraft — pilih paket + isi isian paket per draft (qty manual; angka
 * peta = prefill). Validasi `validasiIsianPaket`: naik bebas; melonggarkan
 * pelindung / memendekkan jangka waktu ⇒ baris KUNING `isian_paket` (alur paraf
 * Direksi yang sudah ada). Lalu versi dokumen baru.
 */
export async function setPaketDraft(
  sql: Sql, deps: Deps | null, actor: Actor, id: string, input: PaketDraftInput, now: Date = new Date(),
): Promise<DraftDetail> {
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { d, pihak } = await konteksTulis(tx, actor, id);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    if (d.status !== STATUS_DRAFT && d.status !== STATUS_DIREVIEW) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const katalog = await bacaKatalog(tx);
    const minta = input.kodePaket === undefined ? d.kode_paket : (input.kodePaket ?? '').trim().toUpperCase() || null;
    if (minta === null) throw new ValidationError(MSG_PAKET_BELUM_DIPILIH);
    const pk = katalog.get(minta);
    if (!paketBolehDipilih(pk) || pk.def.kodeTemplate !== d.varian) throw new ValidationError(MSG_PAKET_TIDAK_SAH);
    const ganti = minta !== d.kode_paket;
    const masuk: Record<string, unknown> = { ...(ganti ? {} : isianTersimpan(d.isian_paket)), ...(input.isian ?? {}) };
    if (input.isian !== undefined && (typeof input.isian !== 'object' || input.isian === null || Array.isArray(input.isian))) {
      throw new ValidationError();
    }
    const v = k.validasiIsianPaket(pk.isian, masuk);
    if (v.galat.length > 0) throw new ValidationError(v.galat[0]);
    await tx`update kontrak_draft set kode_paket = ${minta}, isian_paket = ${tx.json(v.nilai as never)}, updated_at = now()
              where id = ${id}`;
    const nBaru = await sinkronKuningPaket(tx, id, v.kuning, actor.employeeId, now);
    const data = (await bacaData(tx, d.attempt_id)) ?? KOSONG_DATA(d.attempt_id);
    await sinkronTanpaBinding(tx, id, pk.def.modulB === 'ya' && data.tanpaBinding, actor.employeeId, now);
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'paket_diatur',
      beforeJson: { kode_paket: d.kode_paket, isian_paket: isianTersimpan(d.isian_paket) },
      afterJson: { kode_paket: minta, isian_paket: v.nilai, kuning: v.kuning.map((x) => x.teks) },
      createdBy: actor.employeeId,
    });
    if (nBaru > 0) {
      await tx`update kontrak_draft set flag_kuning = true, updated_at = now() where id = ${id}`;
      await notification.emit(ex.notify, {
        event: notification.EVENTS.KontrakPerluParafDireksi, entityType: ENTITY, entityId: id, actor: actor.employeeId,
        explicitRecipients: await directorIds(tx), notifyActor: false, deepLink: `/kontrak/${id}`,
      });
    }
  });
  await regenerasi(sql, deps, id, actor.employeeId, now);
  return getDraft(sql, deps, actor, id, now);
}

export interface PilihanPaketInput {
  masterServiceId: string;
  /** Paket manual; null + msaSow false = kembali ke peta nama jasa. */
  kodePaket: string | null;
  /** Jalur MSA + SOW (KUNING, dibuat manual di luar generator). */
  msaSow: boolean;
}

/**
 * pilihPaketLayanan — jalur "pilih paket manual" untuk layanan yang namanya
 * tidak cocok peta / berpilihan, atau fallback MSA + SOW. Tidak menebak:
 * yang tidak dipilih tetap tanpa draft. Sesudah commit: pemicu.
 */
export async function pilihPaketLayanan(
  sql: Sql, deps: Deps | null, actor: Actor, attemptId: string, input: PilihanPaketInput, now: Date = new Date(),
): Promise<PanelKontrak> {
  const msId = typeof input.masterServiceId === 'string' ? input.masterServiceId.trim() : '';
  const kode = typeof input.kodePaket === 'string' && input.kodePaket.trim() !== '' ? input.kodePaket.trim().toUpperCase() : null;
  const msaSow = input.msaSow === true;
  if (msId === '' || (kode !== null && msaSow)) throw new ValidationError();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const a = await bacaAttempt(tx, attemptId, true);
    const pihak = await pihakDari(tx, actor, a);
    if (!canWriteKontrak(actor, pihak)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
    const baris = await bacaBarisLayanan(tx, attemptId);
    const b = baris.find((x) => x.masterServiceId === msId);
    if (b === undefined) throw new ValidationError(MSG_LAYANAN_TIDAK_ADA);
    if (kode !== null && !paketBolehDipilih((await bacaKatalog(tx)).get(kode))) throw new ValidationError(MSG_PAKET_TIDAK_SAH);
    const sebelum = b.pilihan;
    if (kode === null && !msaSow) {
      await tx`delete from kontrak_paket_pilihan where attempt_id = ${attemptId} and master_service_id = ${msId}`;
    } else {
      await tx`
        insert into kontrak_paket_pilihan (attempt_id, master_service_id, kode_paket, msa_sow, dipilih_oleh, dipilih_pada)
        values (${attemptId}, ${msId}, ${kode}, ${msaSow}, ${actor.employeeId}, ${now})
        on conflict (attempt_id, master_service_id) do update
          set kode_paket = excluded.kode_paket, msa_sow = excluded.msa_sow,
              dipilih_oleh = excluded.dipilih_oleh, dipilih_pada = excluded.dipilih_pada`;
    }
    await ex.audit.insertAudit({
      entityType: ENTITY_DATA, entityId: attemptId, actorEmployeeId: actor.employeeId, action: 'pilihan_paket_diubah',
      beforeJson: { master_service_id: msId, kode_paket: sebelum?.kodePaket ?? null, msa_sow: sebelum?.msaSow ?? false },
      afterJson: { master_service_id: msId, nama: b.nama, kode_paket: kode, msa_sow: msaSow },
      createdBy: actor.employeeId,
    });
  });
  await pemicuAman(sql, deps, attemptId, {}, now);
  return panelAttempt(sql, actor, attemptId);
}

export interface PaketKatalogView extends PaketRingkas {
  aktif: boolean;
  bolehDipilih: boolean;
  isian: k.DefIsian[];
  /** Nama jasa CDPS (peta 05 v2.2) yang menunjuk paket ini. */
  namaJasa: string[];
}

/** listPaketKatalog — katalog paket + isian + nama jasa peta (tanpa data klien). */
export async function listPaketKatalog(sql: Queryable, actor: Actor): Promise<PaketKatalogView[]> {
  if (!canBacaKatalog(actor)) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  const katalog = await bacaKatalog(sql);
  const peta = await sql<{ kode_paket: string; nama_jasa: string }[]>`
    select kode_paket, nama_jasa from kontrak_paket_peta_jasa order by nama_jasa`;
  return [...katalog.values()].map((p) => ({
    ...ringkasPaket(p), aktif: p.def.aktif, bolehDipilih: paketBolehDipilih(p), isian: p.isian,
    namaJasa: peta.filter((r) => r.kode_paket === p.def.kodePaket).map((r) => r.nama_jasa),
  }));
}

// ---------------------------------------------------------------------------
// Laporan peta nama jasa → paket (read-only; peta diubah lewat migrasi seed)
// ---------------------------------------------------------------------------

export interface PetaLayananBaris {
  masterServiceId: string;
  nama: string;
  aktif: boolean;
  /** Kode paket dari peta (nama persis setelah spasi dirapikan). */
  kandidat: string[];
  status: 'cocok' | 'berpilihan' | 'meago' | 'tidak_cocok';
  /** Nama peta yang hanya beda huruf besar/kecil — petunjuk, TIDAK dicocokkan otomatis. */
  miripNama: string | null;
}

export interface LaporanPeta {
  layanan: PetaLayananBaris[];
  /** Nama di peta 05 v2.2 yang tidak ditemukan di master service. */
  petaTanpaLayanan: { namaJasa: string; kodePaket: string[] }[];
}

export async function listPeta(sql: Queryable, actor: Actor): Promise<LaporanPeta> {
  if (!canBacaKatalog(actor)) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  const katalog = await bacaKatalog(sql);
  const rows = await sql<{ id: string; nama: string | null; aktif: boolean | null }[]>`
    select ms.id, x.name as nama, x.active as aktif
      from master_services ms
      left join lateral (select v.name, v.active from master_service_versions v
                          where v.service_id = ms.id order by v.version_no desc limit 1) x on true
     order by x.name nulls last, ms.id`;
  const peta = await sql<{ nama_jasa_norm: string; kode_paket: string }[]>`
    select nama_jasa_norm, kode_paket from kontrak_paket_peta_jasa order by nama_jasa_norm, kode_paket`;
  const perNama = new Map<string, string[]>();
  for (const r of peta) perNama.set(r.nama_jasa_norm, [...(perNama.get(r.nama_jasa_norm) ?? []), r.kode_paket]);
  const perLower = new Map<string, string>();
  for (const n of perNama.keys()) perLower.set(n.toLowerCase(), n);
  const terpakai = new Set<string>();
  const layanan: PetaLayananBaris[] = rows.map((r) => {
    const nama = r.nama ?? r.id;
    const norm = k.normalNamaJasa(nama);
    const kandidat = perNama.get(norm) ?? [];
    if (kandidat.length > 0) terpakai.add(norm);
    const semuaMeago = kandidat.length > 0 && kandidat.every((x) => katalog.get(x)?.def.status === 'bukan_kontrak_agency');
    const status = kandidat.length === 0 ? 'tidak_cocok' : semuaMeago ? 'meago' : kandidat.length > 1 ? 'berpilihan' : 'cocok';
    const mirip = kandidat.length === 0 ? (perLower.get(norm.toLowerCase()) ?? null) : null;
    return { masterServiceId: r.id, nama, aktif: r.aktif ?? false, kandidat, status, miripNama: mirip };
  });
  const petaTanpaLayanan = [...perNama.entries()].filter(([n]) => !terpakai.has(n))
    .map(([namaJasa, kodePaket]) => ({ namaJasa, kodePaket }));
  return { layanan, petaTanpaLayanan };
}
