/**
 * M23 — Master Deck AM. PRD `docs/prd/CDPS_Module23_Master_Deck_AM.md`;
 * keputusan `docs/decisions/2026-12-18-m23-master-deck-am.md`.
 *
 * Lapisan domain di atas mesin murni `@cdps/core` `masterdeck`:
 *
 *   - **Pemuat sumber** (`muatSumber`): Laporan PDT periode deck + periode
 *     sebelumnya + tren empat periode, dirakit perakit Laporan PDT yang sama
 *     (`tulisKuadran: false` — deck hanya membaca), jadi angka deck = angka
 *     Laporan PDT. Strategi versi Aktif/terbaru klien itu ikut bila penyusun
 *     berhak membacanya (`getStrategi`); bila tidak, bagian Strategi dibiarkan
 *     templat.
 *   - **Verba** `buatDeck`, `daftarDeck`, `bacaDeck`, `suntingDeck`,
 *     `segarkanData`, `renderDeck`, `isiDenganLlm` (M23 §4.4 — narasi usulan
 *     AI; pemanggil model disuntikkan lapisan API), `unggahGambar` /
 *     `bacaGambar` (slot gambar deck Lite) dan `saranDeck`.
 *
 * Mode `lite` (PRD §2A) memakai tabel, riwayat, izin, dan operasi yang sama;
 * yang berbeda hanya bentuk dokumennya (24 slide, catatan internal, slot
 * gambar) dan tambahan sumbernya (`masterdeck-lite.ts`).
 *
 * Deck TIDAK punya status (nol mesin): ia alat kerja AM. Setiap perubahan
 * menambah satu baris `master_deck_revisi` (append-only) + satu baris
 * `audit_log`, dan menaikkan `master_deck.revisi` — kunci optimistik supaya
 * dua penyunting tidak saling menimpa.
 *
 * Izin menumpang predikat Laporan PDT: tulis = `pdt.canKirimLaporan` (yang
 * boleh menyunting Laporan PDT toko itu), baca = `pdt.canBacaLaporanPdt` ∪
 * peran baca-semua (OD). RLS
 * `master_deck_sel` mencerminkan predikat baca (migrasi
 * `20270101170000_m23_master_deck.sql`). Tulis hanya lewat service role.
 */
import { createHash, randomUUID } from 'node:crypto';
import { masterdeck as md, permission, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { ForbiddenError as AksesStrategiDitolak } from './account';
import { withLeadTeam } from './leadteam';
import {
  canBacaLaporanPdt, canKirimLaporan, platformKeVokabPdt, rakitLaporanShopee, rakitLaporanShopeeMingguan,
  rakitLaporanTiktok, rakitLaporanTiktokMingguan, rentangMinggu, type PdtLingkupKlien,
} from './pdt';
import { durasiKontrakBulan, muatLayanan, muatSumberLite, saranDariLayanan, type SaranDeck } from './masterdeck-lite';
import { getStrategi } from './strategi';
import { inputStrategiDari } from './strategi-deck';

export { saranDariLayanan, type LayananKlien, type SaranDeck } from './masterdeck-lite';

type Actor = permission.Actor;

// ---------------------------------------------------------------------------
// Galat (nama unik — terdaftar di apps/api/src/lib/http.ts)
// ---------------------------------------------------------------------------

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MasterDeckValidationError';
  }
}
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MasterDeckForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MasterDeckNotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MasterDeckConflictError';
  }
}

/** Pesan izin — string baku yang sama dengan modul lain (aturan rumah #5). */
export const MSG_FORBIDDEN = '[anda tidak memiliki akses ke data ini]';

/** Jumlah titik tren (termasuk periode deck) — deck acuan menampilkan empat. */
export const JUMLAH_TITIK_TREN = 4;

// ---------------------------------------------------------------------------
// Predikat izin (PRD §5) — menumpang predikat Laporan PDT, tidak ada yang baru.
// ---------------------------------------------------------------------------

/** Buat, sunting, segarkan data: sama dengan yang boleh menyunting Laporan PDT toko itu. */
export function canTulisMasterDeck(actor: Actor, l: PdtLingkupKlien): boolean {
  return canKirimLaporan(actor, l);
}

/**
 * Baca & cetak: pembaca Laporan PDT toko itu, ditambah peran baca-semua (OD —
 * aturan rumah #6 "OD read-only everywhere"; arm `jwt_can_read_all()` di RLS).
 */
export function canBacaMasterDeck(actor: Actor, l: PdtLingkupKlien): boolean {
  return canBacaLaporanPdt(actor, l) || permission.canReadAll(actor);
}

// ---------------------------------------------------------------------------
// Bentuk domain
// ---------------------------------------------------------------------------

export interface MasterDeckRingkas {
  id: string;
  clientId: string;
  clientPlatformId: number;
  klienNama: string;
  /** `client_platforms.platform` — `TikTok Shop` / `Shopee`. */
  platform: string;
  mode: md.ModeDeck;
  periodeMulai: string;
  periodeSelesai: string;
  revisi: number;
  dataDisegarkanPada: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** Aktor ini boleh menyunting deck ini. */
  bolehSunting: boolean;
}

export interface SlideStatus extends md.HitungStatus {
  kunci: md.KunciSlide;
  nomor: string;
  judul: string;
  /** Tampil di mode deck ini dan tidak disembunyikan. */
  tampil: boolean;
  /** Termasuk mode deck ini (terlepas dari disembunyikan). */
  dalamMode: boolean;
  panduan: string;
  perluData: string[];
  contoh: string[];
}

export interface MasterDeckDetail extends MasterDeckRingkas {
  slide: SlideStatus[];
  /** Jumlah seluruh deck (hanya slide yang tampil). */
  total: md.HitungStatus;
}

export interface HasilSunting {
  deck: MasterDeckDetail;
  /** HTML mode sunting slide yang terkena. Kosong bila `muatUlang`. */
  slideHtml: Partial<Record<md.KunciSlide, string>>;
  /** Perubahan menyentuh seluruh deck (konfirmasi semua, sembunyi, segarkan) — muat ulang bingkai. */
  muatUlang: boolean;
}

export interface RenderDeck {
  html: string;
  namaBerkas: string;
}

// ---------------------------------------------------------------------------
// Baris
// ---------------------------------------------------------------------------

interface DeckRow {
  id: string;
  client_id: string;
  client_platform_id: number;
  mode: md.ModeDeck;
  periode_mulai: string;
  periode_selesai: string;
  isi: unknown;
  revisi: number;
  data_disegarkan_pada: string;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  toko: string;
  platform: string;
  assigned_am_id: string | null;
  sales_pic_id: string | null;
}

interface TokoRow {
  id: number;
  client_id: string;
  platform: string;
  toko: string;
  assigned_am_id: string | null;
  sales_pic_id: string | null;
}

const lingkupDari = (r: { assigned_am_id: string | null; sales_pic_id: string | null }): PdtLingkupKlien => ({
  ownerAm: r.assigned_am_id, salesPic: r.sales_pic_id,
});

type JsonParam = Parameters<TransactionSql['json']>[0];

async function muatDeckRow(sql: Queryable, id: string, kunci = false): Promise<DeckRow> {
  // `for update of d` — hanya baris deck yang dikunci, bukan klien/toko.
  const rows = await sql<DeckRow[]>`
    select d.id, d.client_id, d.client_platform_id::int as client_platform_id, d.mode,
           d.periode_mulai::text as periode_mulai, d.periode_selesai::text as periode_selesai,
           d.isi, d.revisi, d.data_disegarkan_pada::text as data_disegarkan_pada,
           d.created_by, d.created_at::text as created_at, d.updated_by, d.updated_at::text as updated_at,
           c.toko, cp.platform, c.assigned_am_id, c.sales_pic_id
      from master_deck d
      join clients c on c.id = d.client_id
      join client_platforms cp on cp.id = d.client_platform_id
     where d.id = ${id}
     ${kunci ? sql`for update of d` : sql``}`;
  const r = rows[0];
  if (!r) throw new NotFoundError(md.MSG_MD.tidakDitemukan);
  return r;
}

function dokDari(r: DeckRow): md.DokDeck {
  if (!md.dokSah(r.isi)) throw new Error(`master_deck ${r.id}: isi bukan dokumen Master Deck yang dikenal`);
  return r.isi;
}

function ringkasDari(r: DeckRow, actor: Actor): MasterDeckRingkas {
  return {
    id: r.id, clientId: r.client_id, clientPlatformId: r.client_platform_id, klienNama: r.toko, platform: r.platform,
    mode: r.mode, periodeMulai: r.periode_mulai, periodeSelesai: r.periode_selesai, revisi: r.revisi,
    dataDisegarkanPada: r.data_disegarkan_pada, createdBy: r.created_by, createdAt: r.created_at,
    updatedBy: r.updated_by, updatedAt: r.updated_at, bolehSunting: canTulisMasterDeck(actor, lingkupDari(r)),
  };
}

function detailDari(r: DeckRow, actor: Actor, dok: md.DokDeck = dokDari(r)): MasterDeckDetail {
  const tampil = new Set(md.slideTampil(dok).map((s) => s.kunci));
  const total: md.HitungStatus = { d: 0, u: 0, c: 0, p: 0, i: 0, a: 0 };
  const slide = md.ringkasStatus(dok).map((s): SlideStatus => {
    const def = md.defSlide(s.kunci);
    const t = tampil.has(s.kunci);
    if (t) for (const k of ['d', 'u', 'c', 'p', 'i', 'a'] as const) total[k] += s[k];
    return { ...s, tampil: t, dalamMode: def.mode.includes(dok.mode), panduan: def.panduan };
  });
  return { ...ringkasDari(r, actor), slide, total };
}

// ---------------------------------------------------------------------------
// Validasi masukan
// ---------------------------------------------------------------------------

const RE_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

function tanggalSah(s: string): boolean {
  if (!RE_TANGGAL.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** Mode + awal periode. Weekly = hari Senin; onboarding, monthly, dan lite = tanggal 1. */
export function validasiPeriode(modeMasuk: unknown, mulaiMasuk: unknown): { mode: md.ModeDeck; mulai: string; selesai: string } {
  if (modeMasuk === undefined || modeMasuk === null || modeMasuk === '' || mulaiMasuk === undefined || mulaiMasuk === null || mulaiMasuk === '') {
    throw new ValidationError(md.MSG_MD.tidakLengkap);
  }
  if (typeof modeMasuk !== 'string' || !(md.MODE_DECK as readonly string[]).includes(modeMasuk)) throw new ValidationError(md.MSG_MD.modeTidakSah);
  const mode = modeMasuk as md.ModeDeck;
  const mingguan = mode === 'weekly';
  const pesan = mingguan ? md.MSG_MD.periodeMingguan : md.MSG_MD.periodeBulanan;
  if (typeof mulaiMasuk !== 'string' || !tanggalSah(mulaiMasuk)) throw new ValidationError(pesan);
  if (mingguan) {
    if (new Date(`${mulaiMasuk}T00:00:00Z`).getUTCDay() !== 1) throw new ValidationError(pesan);
    return { mode, mulai: mulaiMasuk, selesai: rentangMinggu(mulaiMasuk).selesai };
  }
  if (!mulaiMasuk.endsWith('-01')) throw new ValidationError(pesan);
  return { mode, mulai: mulaiMasuk, selesai: tz.addDaysToDate(tz.addMonthsToDate(mulaiMasuk, 1), -1) };
}

function idToko(x: unknown): number {
  if (x === undefined || x === null || x === '') throw new ValidationError(md.MSG_MD.tidakLengkap);
  const n = typeof x === 'number' ? x : typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) throw new ValidationError(md.MSG_MD.tidakLengkap);
  return n;
}

function revisiMasuk(x: unknown): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) throw new ValidationError(md.MSG_MD.tidakLengkap);
  return x;
}

// ---------------------------------------------------------------------------
// Pemuat sumber
// ---------------------------------------------------------------------------

async function muatToko(sql: Queryable, clientPlatformId: number): Promise<TokoRow> {
  const [r] = await sql<TokoRow[]>`
    select cp.id::int as id, cp.client_id, cp.platform, c.toko, c.assigned_am_id, c.sales_pic_id
      from client_platforms cp join clients c on c.id = cp.client_id
     where cp.id = ${clientPlatformId}`;
  if (!r) throw new NotFoundError(md.MSG_MD.tidakDitemukan);
  return r;
}

/** Toko yang punya Laporan PDT: TikTok Shop dan Shopee saja (PDT-22). */
function platformToko(platform: string): 'tiktok' | 'shopee' {
  const p = platformKeVokabPdt(platform);
  if (p !== 'tiktok' && p !== 'shopee') throw new ValidationError(md.MSG_MD.platformTidakDidukung);
  return p;
}

/** Awal tiap periode tren, lama → baru; yang terakhir = periode deck. */
export function awalPeriodeTren(mode: md.ModeDeck, mulai: string, jumlah = JUMLAH_TITIK_TREN): string[] {
  const out: string[] = [];
  for (let i = jumlah - 1; i >= 0; i -= 1) out.push(mode === 'weekly' ? tz.addDaysToDate(mulai, -7 * i) : tz.addMonthsToDate(mulai, -i));
  return out;
}

const adaAngka = (l: md.LaporanPdt): boolean => l.kpi.gmv !== null || l.kpi.pesanan !== null || l.kpi.pengunjung !== null;

/** Strategi versi Aktif (atau terbaru) klien; `null` bila belum ada atau penyusun tidak berhak membaca Strategi. */
async function muatStrategi(sql: Queryable, actor: Actor, clientId: string, platform: 'tiktok' | 'shopee'): Promise<{ ringkas: md.StrategiRingkas; kontrakBulan: number | null } | null> {
  const [st] = await sql<{ id: string }[]>`
    select id from strategi where client_id = ${clientId}
     order by (status = 'Aktif') desc, created_at desc, versi_no desc limit 1`;
  if (!st) return null;
  try {
    const d = await getStrategi(sql, actor, st.id);
    return { ringkas: md.strategiRingkasDari(inputStrategiDari(d), platform), kontrakBulan: d.durasiKontrakBulan ?? null };
  } catch (e) {
    if (e instanceof AksesStrategiDitolak) return null;
    throw e;
  }
}

/**
 * Muat seluruh sumber deck. Dipanggil DI DALAM transaksi supaya puluhan query
 * perakit Laporan PDT antre di satu koneksi (PDT-LAPORAN-HANG, lihat
 * `bacaLaporanPdt`).
 */
export async function muatSumber(
  tx: Queryable, actor: Actor, toko: TokoRow, mode: md.ModeDeck, mulai: string, selesai: string, now: Date,
): Promise<md.SumberDeck> {
  const platform = platformToko(toko.platform);
  const mingguan = mode === 'weekly';
  const rakit = (awal: string): Promise<md.LaporanPdt> => {
    if (mingguan) return platform === 'tiktok' ? rakitLaporanTiktokMingguan(tx, toko.id, awal, now) : rakitLaporanShopeeMingguan(tx, toko.id, awal, now);
    return platform === 'tiktok'
      ? rakitLaporanTiktok(tx, toko.id, awal, now, { tulisKuadran: false })
      : rakitLaporanShopee(tx, toko.id, awal, now, { tulisKuadran: false });
  };
  const awal = awalPeriodeTren(mode, mulai);
  const laporan: md.LaporanPdt[] = [];
  // Berurutan, bukan Promise.all: tiap perakit sudah memaralelkan belasan query di koneksi yang sama.
  for (const a of awal) laporan.push(await rakit(a));

  const titik = awal.map((a, i) => md.titikTrenDari(mingguan ? md.tanggalPendek(a) : md.bulanPendek(a), adaAngka(laporan[i]) ? laporan[i] : null));
  // Buang periode kosong di DEPAN (klien baru belum punya data); periode deck selalu ikut.
  const pertama = titik.findIndex((t) => t.gmv !== null);
  const tren = pertama === -1 ? [] : titik.slice(pertama);

  const kini = laporan[laporan.length - 1];
  const lalu = laporan[laporan.length - 2];
  const [am] = toko.assigned_am_id
    ? await tx<{ nama: string }[]>`select nama from employees where employee_id = ${toko.assigned_am_id}`
    : [];
  const kanal = await tx<{ platform: string }[]>`
    select platform from client_platforms where client_id = ${toko.client_id} and active order by id`;
  const st = await muatStrategi(tx, actor, toko.client_id, platform);
  const lite = mode === 'lite' ? await muatSumberLite(tx, toko, platform, awal, laporan.map((l) => (adaAngka(l) ? l : null))) : null;
  const tambahan = await muatFaktaTambahan(tx, toko.id, platform, mingguan, mulai, selesai, awal[awal.length - 2] ?? null);

  return {
    mode,
    platform,
    klien: { nama: toko.toko, am: am?.nama ?? null, platformLabel: toko.platform, kanalAktif: kanal.map((k) => k.platform) },
    periode: { mulai, selesai },
    laporan: adaAngka(kini) ? kini : null,
    pembanding: lalu && adaAngka(lalu) ? lalu : null,
    tren,
    strategi: st?.ringkas ?? null,
    kontrakBulan: st?.kontrakBulan ?? (mode === 'lite' ? await durasiKontrakBulan(tx, toko.client_id) : null),
    tambahan,
    lite,
  };
}

/**
 * Fakta yang tidak dibawa payload Laporan PDT, dibaca langsung dari tabel PDT
 * dengan saringan batch yang SAMA dengan perakit laporan (batch `ditolak` tidak
 * ikut):
 *  - video terlaris (toko + afiliasi) berikut judulnya, video toko yang perlu
 *    dievaluasi, median tayangan video toko, CTOR dan slot terbaik LIVE,
 *    afiliator baru — `pdt_fact_content` / `pdt_fact_creator_period` disimpan
 *    per BULAN, jadi mode Weekly tidak mendapatkannya;
 *  - Shopee: Σ "Pesanan Dibuat" tingkat toko (`pdt_fact_shop_daily` basis
 *    `dibuat`) = langkah Checkout, dan Σ per produk impresi unik / klik unik /
 *    pengunjung keranjang (`pdt_fact_sku_period`, bulanan) = langkah Impresi
 *    produk dan Tambah ke keranjang di funnel slide 07;
 *  - Σ pengembalian dana periode deck dan periode sebelumnya.
 *
 * Kolom yang lahir di parser PDT versi 11 (`judul`, `waktu_posting` LIVE TikTok,
 * `pesanan`, tiga kolom funnel Shopee) kosong untuk batch yang belum diproses
 * ulang — bidangnya jatuh ke `[perlu data]`, bukan nol.
 */
async function muatFaktaTambahan(
  tx: Queryable, cpId: number, platform: 'tiktok' | 'shopee', mingguan: boolean, mulai: string, selesai: string,
  mulaiLalu: string | null,
): Promise<md.FaktaTambahan> {
  let videoTop: md.FaktaTambahan['videoTop'] = [];
  let medianVvToko: number | null = null;
  let videoEvaluasi: NonNullable<md.FaktaTambahan['videoEvaluasi']> = [];
  let live: md.FaktaTambahan['live'] = null;
  let afiliatorBaru: number | null = null;
  let funnelProduk: md.FaktaTambahan['funnelProduk'] = null;
  if (!mingguan) {
    const rows = await tx<{ creator_handle: string | null; gmv: string; vv: number | null; is_akun_toko: boolean; judul: string | null }[]>`
      select creator_handle, gmv, vv, is_akun_toko, judul
        from pdt_fact_content
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${mulai}::date and jenis = 'video' and gmv > 0
       order by gmv desc, platform_content_id
       limit 5`;
    videoTop = rows.map((r) => ({ handle: r.creator_handle, gmv: Number(r.gmv), vv: r.vv, akunToko: r.is_akun_toko, judul: r.judul }));
    const [med] = await tx<{ median: string | null }[]>`
      select percentile_cont(0.5) within group (order by vv) as median
        from pdt_fact_content
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${mulai}::date and jenis = 'video' and is_akun_toko and vv is not null`;
    medianVvToko = med?.median == null ? null : Number(med.median);

    const evaluasi = await tx<{ judul: string | null; vv: number }[]>`
      select judul, vv
        from pdt_fact_content
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${mulai}::date and jenis = 'video' and is_akun_toko
         and vv > 0 and coalesce(gmv, 0) = 0
       order by vv desc, platform_content_id
       limit 1`;
    videoEvaluasi = evaluasi.map((r) => ({ judul: r.judul, vv: r.vv }));

    const sesi = await tx<{ waktu_posting: Date | string | null; durasi_detik: number | null; gmv: string | null; klik_produk: number | null; pesanan: number | null }[]>`
      select waktu_posting, durasi_detik, gmv, klik_produk, pesanan
        from pdt_fact_content
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${mulai}::date and jenis = 'live'`;
    if (sesi.length > 0) {
      const berCtor = sesi.filter((r) => r.klik_produk !== null && r.pesanan !== null);
      const klik = berCtor.reduce((a, r) => a + (r.klik_produk as number), 0);
      const pesanan = berCtor.reduce((a, r) => a + (r.pesanan as number), 0);
      live = {
        ctor: klik > 0 ? pesanan / klik : null,
        slot: md.slotLiveTerbaik(
          sesi.filter((r) => r.waktu_posting !== null).map((r) => ({
            mulai: new Date(r.waktu_posting as Date | string).toISOString(),
            durasiDetik: r.durasi_detik,
            gmv: r.gmv === null ? null : Number(r.gmv),
          })),
        ),
      };
    }

    const [af] = await tx<{ lama: number; baru: number }[]>`
      select (select count(*)::int from pdt_fact_creator_period l
               where l.client_platform_id = ${cpId} and l.periode < ${mulai}::date
                 and l.batch_id not in (select id from pdt_upload_batch where status = 'ditolak')) as lama,
             (select count(*)::int from pdt_fact_creator_period k
               where k.client_platform_id = ${cpId} and k.periode = ${mulai}::date
                 and k.batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
                 and not exists (
                   select 1 from pdt_fact_creator_period l
                    where l.client_platform_id = k.client_platform_id and l.creator_handle = k.creator_handle
                      and l.periode < k.periode
                      and l.batch_id not in (select id from pdt_upload_batch where status = 'ditolak'))) as baru`;
    afiliatorBaru = af.lama === 0 ? null : af.baru;

    if (platform === 'shopee') {
      // Dua basis membawa angka trafik yang sama (pandangan alternatif atas periode yang
      // sama) — dibaca dari SATU basis supaya tidak terhitung dua kali.
      const [f] = await tx<{ n_impresi: number; impresi: string; n_klik: number; klik: string; n_atc: number; atc: string }[]>`
        select count(impresi_unik)::int as n_impresi, coalesce(sum(impresi_unik), 0) as impresi,
               count(klik_unik)::int as n_klik, coalesce(sum(klik_unik), 0) as klik,
               count(pengunjung_atc)::int as n_atc, coalesce(sum(pengunjung_atc), 0) as atc
          from pdt_fact_sku_period
         where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
           and periode = ${mulai}::date and basis = 'siap_dikirim' and sku_id is null`;
      if (f.n_impresi > 0 || f.n_klik > 0 || f.n_atc > 0) {
        funnelProduk = {
          impresi: f.n_impresi === 0 ? null : Number(f.impresi),
          klik: f.n_klik === 0 ? null : Number(f.klik),
          atc: f.n_atc === 0 ? null : Number(f.atc),
        };
      }
    }
  }
  let checkout: number | null = null;
  if (platform === 'shopee') {
    const [d] = await tx<{ n: number; pesanan: string }[]>`
      select count(*)::int as n, coalesce(sum(pesanan), 0) as pesanan
        from pdt_fact_shop_daily
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and basis = 'dibuat' and tanggal >= ${mulai}::date and tanggal <= ${selesai}::date`;
    checkout = d.n === 0 ? null : Number(d.pesanan);
  }
  // Pengembalian dana: basis DAN kanal yang sama dengan KPI Laporan PDT (TikTok `net` kanal
  // `tiktok` — baris kanal `tokopedia` tidak ikut; Shopee `siap_dikirim`).
  const basisKpi = platform === 'tiktok' ? 'net' : 'siap_dikirim';
  const jumlahRefund = async (dari: string, sampai: string): Promise<number | null> => {
    const [r] = await tx<{ n: number; refund: string }[]>`
      select count(refund)::int as n, coalesce(sum(refund), 0) as refund
        from pdt_fact_shop_daily
       where client_platform_id = ${cpId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and basis = ${basisKpi} and kanal = ${platform}
         and tanggal >= ${dari}::date and tanggal <= ${sampai}::date`;
    return r.n === 0 ? null : Number(r.refund);
  };
  const refund = {
    kini: await jumlahRefund(mulai, selesai),
    lalu: mulaiLalu === null ? null : await jumlahRefund(mulaiLalu, tz.addDaysToDate(mulai, -1)),
  };
  return { videoTop, medianVvToko, checkout, funnelProduk, videoEvaluasi, live, refund, afiliatorBaru };
}

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

/** Deck yang boleh dibaca aktor, terbaru dulu. `clientId`/`clientPlatformId` menyaring. */
export async function daftarDeck(
  sql: Queryable, actor0: Actor, saring: { clientId?: string | null; clientPlatformId?: number | null } = {},
): Promise<MasterDeckRingkas[]> {
  const actor = await withLeadTeam(sql, actor0); // Lead Account: tim dimuat untuk predikat baca
  const rows = await sql<DeckRow[]>`
    select d.id, d.client_id, d.client_platform_id::int as client_platform_id, d.mode,
           d.periode_mulai::text as periode_mulai, d.periode_selesai::text as periode_selesai,
           null::jsonb as isi, d.revisi, d.data_disegarkan_pada::text as data_disegarkan_pada,
           d.created_by, d.created_at::text as created_at, d.updated_by, d.updated_at::text as updated_at,
           c.toko, cp.platform, c.assigned_am_id, c.sales_pic_id
      from master_deck d
      join clients c on c.id = d.client_id
      join client_platforms cp on cp.id = d.client_platform_id
     where (${saring.clientId ?? null}::text is null or d.client_id = ${saring.clientId ?? null})
       and (${saring.clientPlatformId ?? null}::bigint is null or d.client_platform_id = ${saring.clientPlatformId ?? null})
     order by d.updated_at desc, d.id desc
     limit 500`;
  return rows.filter((r) => canBacaMasterDeck(actor, lingkupDari(r))).map((r) => ringkasDari(r, actor));
}

export async function bacaDeck(sql: Queryable, actor0: Actor, id: string): Promise<MasterDeckDetail> {
  const actor = await withLeadTeam(sql, actor0);
  const r = await muatDeckRow(sql, id);
  if (!canBacaMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
  return detailDari(r, actor);
}

/**
 * HTML deck. `sunting` (teks bisa diklik, semua slide) hanya untuk yang boleh
 * menulis; pembaca mendapat tampilan baca/cetak. `catatan` (deck Lite) =
 * dokumen catatan internal yang terpisah; tampilan cetak biasa tidak pernah
 * memuat catatan itu.
 */
export async function renderDeck(sql: Queryable, actor0: Actor, id: string, opsi: { sunting?: boolean; catatan?: boolean } = {}): Promise<RenderDeck> {
  const actor = await withLeadTeam(sql, actor0);
  const r = await muatDeckRow(sql, id);
  const l = lingkupDari(r);
  if (!canBacaMasterDeck(actor, l)) throw new ForbiddenError(MSG_FORBIDDEN);
  if (opsi.sunting && !canTulisMasterDeck(actor, l)) throw new ForbiddenError(MSG_FORBIDDEN);
  const dok = dokDari(r);
  const namaBerkas = md.namaBerkasMasterDeck(dok, r.periode_mulai);
  const urlGambar = urlGambarDeck(r.id);
  if (opsi.catatan) {
    if (!md.dokLite(dok)) throw new ValidationError(md.MSG_MD.catatanHanyaLite);
    return { html: md.renderCatatanDeckHtml(dok, { namaBerkas, urlGambar }), namaBerkas: `INTERNAL-${namaBerkas}` };
  }
  return { html: md.renderMasterDeckHtml(dok, { sunting: opsi.sunting === true, semua: opsi.sunting === true, namaBerkas, urlGambar }), namaBerkas };
}

/** Rute gambar deck — asal yang sama dengan dokumen, izin diperiksa ulang di sana. */
const urlGambarDeck = (deckId: string) => (gid: string): string => `/api/v1/account/master-deck/${encodeURIComponent(deckId)}/gambar/${encodeURIComponent(gid)}`;

/**
 * Bentuk deck yang disarankan untuk satu toko, dibaca dari paket layanan klien.
 * Hanya saran: `buatDeck` menerima mode mana pun.
 */
export async function saranDeck(sql: Queryable, actor0: Actor, clientPlatformId: unknown): Promise<SaranDeck> {
  const actor = await withLeadTeam(sql, actor0);
  const toko = await muatToko(sql, idToko(clientPlatformId));
  if (!canBacaMasterDeck(actor, lingkupDari(toko))) throw new ForbiddenError(MSG_FORBIDDEN);
  return saranDariLayanan(await muatLayanan(sql, toko.client_id));
}

// ---------------------------------------------------------------------------
// Tulis
// ---------------------------------------------------------------------------

/** Buat deck: isi awal dari Laporan PDT + Strategi (PRD §3.1). Satu deck per (toko, mode, periode). */
export async function buatDeck(
  sql: Sql, actor: Actor, body: { clientPlatformId?: unknown; mode?: unknown; periodeMulai?: unknown }, now: Date = new Date(),
): Promise<MasterDeckDetail> {
  const cpId = idToko(body.clientPlatformId);
  const { mode, mulai, selesai } = validasiPeriode(body.mode, body.periodeMulai);
  const toko = await muatToko(sql, cpId);
  if (!canTulisMasterDeck(actor, lingkupDari(toko))) throw new ForbiddenError(MSG_FORBIDDEN);
  platformToko(toko.platform);

  const id = await withTransaction(sql, async (tx) => {
    const [dupe] = await tx<{ id: string }[]>`
      select id from master_deck where client_platform_id = ${cpId} and mode = ${mode} and periode_mulai = ${mulai}::date`;
    if (dupe) throw new ConflictError(md.MSG_MD.sudahAda);
    const sumber = await muatSumber(tx, actor, toko, mode, mulai, selesai, now);
    const dok = md.rakitDok(mode, sumber);

    const ex = executors(tx);
    const newId = await ex.ident.identNext('MDK', now);
    await tx`
      insert into master_deck (id, client_id, client_platform_id, mode, periode_mulai, periode_selesai, isi, revisi, created_by, updated_by)
      values (${newId}, ${toko.client_id}, ${cpId}, ${mode}, ${mulai}::date, ${selesai}::date,
              ${tx.json(dok as unknown as JsonParam)}, 0, ${actor.employeeId}, ${actor.employeeId})`;
    await tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, isi, ditulis_oleh)
      values (${newId}, 0, 'buat', ${tx.json(dok as unknown as JsonParam)}, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: 'master_deck', entityId: newId, actorEmployeeId: actor.employeeId, action: 'master_deck.dibuat',
      beforeJson: null,
      afterJson: { client_platform_id: cpId, mode, periode_mulai: mulai, periode_selesai: selesai, revisi: 0 },
      createdBy: actor.employeeId,
    });
    return newId;
  });
  return bacaDeck(sql, actor, id);
}

function validasiOps(mentah: unknown): md.OpDeck[] {
  if (!Array.isArray(mentah) || mentah.length === 0) throw new ValidationError(md.MSG_MD.tidakLengkap);
  if (mentah.length > md.BATAS_OP_PER_SIMPAN) throw new ValidationError(md.MSG_MD.opTerlaluBanyak);
  try {
    const ops = mentah.map((o) => md.validasiOp(o));
    // `usul` (status usulan AI) hanya ditulis `isiDenganLlm`: klien yang mengirimnya sendiri
    // akan memalsukan asal-usul teks. Slot gambar hanya boleh DIKOSONGKAN lewat sini; mengisinya
    // hanya lewat `unggahGambar`, supaya id gambar deck lain tidak bisa ditempelkan.
    if (ops.some((o) => o.op === 'usul' || (o.op === 'gambar' && o.gid !== null))) throw new md.GalatSunting(md.MSG_MD.opTidakSah);
    return ops;
  } catch (e) {
    if (e instanceof md.GalatSunting) throw new ValidationError(e.message);
    throw e;
  }
}

/**
 * Sunting deck: daftar operasi (ubah teks, ubah label, tambah/hapus baris,
 * tandai contoh sudah benar, sembunyikan slide) diterapkan sekaligus sebagai
 * SATU revisi. `revisi` = revisi yang dilihat penyunting; beda dengan yang
 * tersimpan ⇒ 409 (tidak ada perubahan yang ditimpa diam-diam).
 */
export async function suntingDeck(sql: Sql, actor: Actor, id: string, body: { revisi?: unknown; ops?: unknown }): Promise<HasilSunting> {
  const revisi = revisiMasuk(body.revisi);
  const ops = validasiOps(body.ops);
  const hasil = await withTransaction(sql, async (tx) => {
    const r = await muatDeckRow(tx, id, true);
    if (!canTulisMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
    if (r.revisi !== revisi) throw new ConflictError(md.MSG_MD.bentrok);
    let dok = dokDari(r);
    try {
      for (const op of ops) dok = md.terapkanOp(dok, op);
    } catch (e) {
      if (e instanceof md.GalatSunting) throw new ValidationError(e.message);
      throw e;
    }
    const baru = revisi + 1;
    const [u] = await tx<{ updated_at: string }[]>`
      update master_deck set isi = ${tx.json(dok as unknown as JsonParam)}, revisi = ${baru},
             updated_by = ${actor.employeeId}, updated_at = now()
       where id = ${id} returning updated_at::text as updated_at`;
    await tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, ops, ditulis_oleh)
      values (${id}, ${baru}, 'sunting', ${tx.json(ops as unknown as JsonParam)}, ${actor.employeeId})`;
    const terkena = ops.map(md.slideTerkena);
    const slide = [...new Set(terkena.filter((k): k is md.KunciSlide => k !== null))];
    await executors(tx).audit.insertAudit({
      entityType: 'master_deck', entityId: id, actorEmployeeId: actor.employeeId, action: 'master_deck.disunting',
      beforeJson: { revisi }, afterJson: { revisi: baru, jumlah_op: ops.length, slide },
      createdBy: actor.employeeId,
    });
    return { r: { ...r, revisi: baru, updated_by: actor.employeeId, updated_at: u.updated_at }, dok, slide, muatUlang: terkena.includes(null) };
  });
  const slideHtml: Partial<Record<md.KunciSlide, string>> = {};
  if (!hasil.muatUlang) {
    const ringkas = md.ringkasStatus(hasil.dok);
    for (const k of hasil.slide) slideHtml[k] = md.renderSlideHtml(hasil.dok, k, { sunting: true, semua: true, urlGambar: urlGambarDeck(id) }, ringkas);
  }
  return { deck: detailDari(hasil.r, actor, hasil.dok), slideHtml, muatUlang: hasil.muatUlang };
}

/**
 * Tarik ulang data dari Laporan PDT + Strategi. Bidang yang sudah diisi AM
 * (`i`) dipertahankan; sisanya mengikuti data terbaru (`segarkanDok`).
 */
export async function segarkanData(sql: Sql, actor: Actor, id: string, body: { revisi?: unknown }, now: Date = new Date()): Promise<HasilSunting> {
  const revisi = revisiMasuk(body.revisi);
  const hasil = await withTransaction(sql, async (tx) => {
    const r = await muatDeckRow(tx, id, true);
    if (!canTulisMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
    if (r.revisi !== revisi) throw new ConflictError(md.MSG_MD.bentrok);
    const lama = dokDari(r);
    const toko = await muatToko(tx, r.client_platform_id);
    const sumber = await muatSumber(tx, actor, toko, r.mode, r.periode_mulai, r.periode_selesai, now);
    const dok = md.segarkanDok(lama, md.rakitDok(r.mode, sumber));
    const baru = revisi + 1;
    const [u] = await tx<{ updated_at: string; data_disegarkan_pada: string }[]>`
      update master_deck set isi = ${tx.json(dok as unknown as JsonParam)}, revisi = ${baru},
             updated_by = ${actor.employeeId}, updated_at = now(), data_disegarkan_pada = now()
       where id = ${id}
       returning updated_at::text as updated_at, data_disegarkan_pada::text as data_disegarkan_pada`;
    await tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, isi, ditulis_oleh)
      values (${id}, ${baru}, 'segarkan', ${tx.json(dok as unknown as JsonParam)}, ${actor.employeeId})`;
    await executors(tx).audit.insertAudit({
      entityType: 'master_deck', entityId: id, actorEmployeeId: actor.employeeId, action: 'master_deck.data_disegarkan',
      beforeJson: { revisi }, afterJson: { revisi: baru },
      createdBy: actor.employeeId,
    });
    return { r: { ...r, revisi: baru, updated_by: actor.employeeId, updated_at: u.updated_at, data_disegarkan_pada: u.data_disegarkan_pada }, dok };
  });
  return { deck: detailDari(hasil.r, actor, hasil.dok), slideHtml: {}, muatUlang: true };
}

// ---------------------------------------------------------------------------
// Gambar (deck Lite, PRD §2A.4)
// ---------------------------------------------------------------------------

/** Penyimpanan gambar (bucket privat). Disuntikkan lapisan API. */
export interface GambarStore {
  simpan(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  baca(path: string): Promise<Uint8Array>;
}

type MimeGambar = 'image/png' | 'image/jpeg' | 'image/webp';
const EKSTENSI: Record<MimeGambar, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Jenis gambar dari byte awalnya — nama berkas dan content-type kiriman tidak dipercaya. SVG tidak diterima. */
export function mimeGambar(b: Uint8Array): MimeGambar | null {
  const teks = (dari: number, sampai: number): string => String.fromCharCode(...b.subarray(dari, sampai));
  if (b.length > 24 && b[0] === 0x89 && teks(1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 24 && teks(0, 4) === 'RIFF' && teks(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Isi satu slot gambar. Berkas disimpan dulu (di luar transaksi — jaringan
 * tidak boleh menahan kunci baris), lalu satu transaksi: baris
 * `master_deck_gambar`, operasi `gambar` di dokumen, revisi, dan audit. Revisi
 * basi sesudah unggah ⇒ 409; berkasnya tertinggal tanpa baris (tidak terlihat
 * siapa pun). Gambar lama tetap tersimpan sebagai riwayat.
 */
export async function unggahGambar(
  sql: Sql, actor: Actor, id: string, body: { revisi?: unknown; slot?: unknown; bytes?: Uint8Array | null }, store: GambarStore,
): Promise<HasilSunting> {
  const revisi = revisiMasuk(body.revisi);
  const { slot, bytes } = body;
  if (typeof slot !== 'string' || slot === '' || !bytes || bytes.length === 0) throw new ValidationError(md.MSG_MD.tidakLengkap);
  if (bytes.length > md.BATAS_GAMBAR_BYTE) throw new ValidationError(md.MSG_MD.gambarTerlaluBesar);
  const mime = mimeGambar(bytes);
  if (mime === null) throw new ValidationError(md.MSG_MD.gambarTidakSah);

  const periksa = (r: DeckRow): md.DokDeck => {
    if (!canTulisMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
    if (r.revisi !== revisi) throw new ConflictError(md.MSG_MD.bentrok);
    const dok = dokDari(r);
    if (!md.slotGambarSah(dok, slot)) throw new ValidationError(md.MSG_MD.slotTidakAda);
    return dok;
  };
  periksa(await muatDeckRow(sql, id));
  const path = `${id}/${randomUUID()}.${EKSTENSI[mime]}`;
  await store.simpan(path, bytes, mime);

  const hasil = await withTransaction(sql, async (tx) => {
    const r = await muatDeckRow(tx, id, true);
    const awal = periksa(r);
    const baru = revisi + 1;
    const [g] = await tx<{ id: string }[]>`
      insert into master_deck_gambar (deck_id, slot, storage_path, mime, ukuran_byte, sha256, diunggah_oleh)
      values (${id}, ${slot}, ${path}, ${mime}, ${bytes.length}, ${createHash('sha256').update(bytes).digest('hex')}, ${actor.employeeId})
      returning id::text as id`;
    const op: md.OpDeck = { op: 'gambar', path: slot, gid: g.id };
    const dok = md.terapkanOp(awal, op);
    const [u] = await tx<{ updated_at: string }[]>`
      update master_deck set isi = ${tx.json(dok as unknown as JsonParam)}, revisi = ${baru},
             updated_by = ${actor.employeeId}, updated_at = now()
       where id = ${id} returning updated_at::text as updated_at`;
    await tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, ops, ditulis_oleh)
      values (${id}, ${baru}, 'sunting', ${tx.json([op] as unknown as JsonParam)}, ${actor.employeeId})`;
    await executors(tx).audit.insertAudit({
      entityType: 'master_deck', entityId: id, actorEmployeeId: actor.employeeId, action: 'master_deck.gambar_diunggah',
      beforeJson: { revisi }, afterJson: { revisi: baru, slot, gambar_id: g.id, mime, ukuran_byte: bytes.length },
      createdBy: actor.employeeId,
    });
    return { r: { ...r, revisi: baru, updated_by: actor.employeeId, updated_at: u.updated_at }, dok };
  });
  const kunci = slot.split('.')[0] as md.KunciSlide;
  return {
    deck: detailDari(hasil.r, actor, hasil.dok),
    slideHtml: { [kunci]: md.renderSlideHtml(hasil.dok, kunci, { sunting: true, semua: true, urlGambar: urlGambarDeck(id) }) },
    muatUlang: false,
  };
}

/** Byte satu gambar. Izin = izin baca deck pemiliknya; id gambar deck lain ⇒ 404. */
export async function bacaGambar(sql: Queryable, actor0: Actor, id: string, gid: string, store: GambarStore): Promise<{ bytes: Uint8Array; mime: string }> {
  const actor = await withLeadTeam(sql, actor0);
  const r = await muatDeckRow(sql, id);
  if (!canBacaMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
  if (!/^[1-9]\d{0,17}$/.test(gid)) throw new NotFoundError(md.MSG_MD.gambarTidakAda);
  const [g] = await sql<{ storage_path: string; mime: string }[]>`
    select storage_path, mime from master_deck_gambar where id = ${gid}::bigint and deck_id = ${id}`;
  if (!g) throw new NotFoundError(md.MSG_MD.gambarTidakAda);
  return { bytes: await store.baca(g.storage_path), mime: g.mime };
}

// ---------------------------------------------------------------------------
// Isian narasi oleh model bahasa (M23 §4.4)
// ---------------------------------------------------------------------------

/** Pemakaian token satu panggilan model — dicatat di audit supaya biaya bisa dihitung ulang. */
export interface PemakaianLlm {
  model: string;
  tokenMasuk: number;
  tokenKeluar: number;
  tokenCacheBaca: number;
  tokenCacheTulis: number;
}

/**
 * Pemanggil model yang disuntikkan lapisan API. Mengembalikan teks JSON keluaran
 * (belum dipercaya) + pemakaian token. Melempar `GalatLlm` bila model tidak
 * menghasilkan keluaran yang bisa dipakai (ditolak, terpotong, galat penyedia).
 */
/**
 * Pemuat basis pengetahuan untuk platform toko deck (umum + platform itu saja).
 * Disuntikkan `apps/api` — domain tidak membaca disk. Daftar kosong = tanpa KB.
 */
export type PemuatKb = (platform: md.PlatformDeck) => readonly md.PotonganKb[];

export type PemanggilLlm = (masuk: { system: string; user: string; skema: unknown }) => Promise<{ teks: string; pemakaian: PemakaianLlm }>;

/** Model tidak menghasilkan keluaran yang bisa dipakai. Rute menjawab 502 dengan pesan BI. */
export class GalatLlm extends Error {
  constructor(message: string = md.MSG_MD.aiGagal, readonly sebab: string = 'tidak_diketahui') {
    super(message);
    this.name = 'MasterDeckGalatLlm';
  }
}

export interface HasilIsiLlm extends HasilSunting {
  ai: {
    /** Bidang yang ditawarkan ke model. */
    ditawarkan: number;
    /** Bidang yang lolos saringan dan ditulis sebagai usulan AI. */
    diisi: number;
    /** Bidang yang dikembalikan model tapi ditolak saringan, per alasan. */
    ditolak: Partial<Record<md.AlasanTolak, number>>;
    /** Usulan yang ditulis, lengkap dengan dasarnya — supaya AM bisa meninjau satu per satu. */
    usulan: { path: string; nilai: string; dasar: string }[];
    pemakaian: PemakaianLlm;
  };
}

/**
 * Minta model mengusulkan narasi untuk bidang daftar putih (`md.bidangLlm`) yang
 * masih berstatus contoh. Tiga tahap, supaya TIDAK ada transaksi DB yang terbuka
 * selama panggilan model (puluhan detik):
 *
 *   1. baca (transaksi singkat): izin tulis, revisi cocok, muat sumber, rakit prompt;
 *   2. panggil model — di luar transaksi;
 *   3. tulis (transaksi + kunci baris): revisi masih sama ⇒ saring keluaran,
 *      terapkan operasi `usul`, satu baris `master_deck_revisi` (`sunting`) +
 *      satu `audit_log` (`master_deck.diisi_ai`, memuat model dan token).
 *
 * Deck yang disunting orang lain selama model bekerja ⇒ 409, usulan dibuang
 * (tidak ada yang ditimpa). Nol bidang lolos ⇒ tidak ada revisi yang ditulis.
 */
export async function isiDenganLlm(
  sql: Sql, actor: Actor, id: string, body: { revisi?: unknown },
  deps: { panggil: PemanggilLlm; kb: PemuatKb }, now: Date = new Date(),
): Promise<HasilIsiLlm> {
  const revisi = revisiMasuk(body.revisi);
  const { prompt, kb } = await withTransaction(sql, async (tx) => {
    const r = await muatDeckRow(tx, id);
    if (!canTulisMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
    if (r.revisi !== revisi) throw new ConflictError(md.MSG_MD.bentrok);
    const dok = dokDari(r);
    if (md.dokLite(dok)) throw new ValidationError(md.MSG_MD.aiTidakUntukLite);
    if (md.bidangLlm(dok).length === 0) throw new ValidationError(md.MSG_MD.aiTanpaBidang);
    const toko = await muatToko(tx, r.client_platform_id);
    const sumber = await muatSumber(tx, actor, toko, r.mode, r.periode_mulai, r.periode_selesai, now);
    // Tanpa data toko, model hanya bisa mengarang — pengisian ditolak di sini, bukan diserahkan ke prompt.
    if (!sumber.laporan) throw new ValidationError(md.MSG_MD.aiTanpaData);
    // KB dimuat SEKALI per pengisian: prompt dan pagar angka harus melihat potongan yang sama.
    const kb = deps.kb(platformToko(toko.platform));
    return { prompt: md.rakitPromptLlm({ dok, sumber, kb }), kb };
  });

  const jawab = await deps.panggil({ system: prompt.system, user: prompt.user, skema: md.SKEMA_KELUARAN_LLM });
  let mentah: unknown;
  try {
    mentah = JSON.parse(jawab.teks);
  } catch {
    throw new GalatLlm(md.MSG_MD.aiGagal, 'json_rusak');
  }

  const hasil = await withTransaction(sql, async (tx) => {
    const r = await muatDeckRow(tx, id, true);
    if (!canTulisMasterDeck(actor, lingkupDari(r))) throw new ForbiddenError(MSG_FORBIDDEN);
    if (r.revisi !== revisi) throw new ConflictError(md.MSG_MD.bentrok);
    const awal = dokDari(r);
    if (md.dokLite(awal)) throw new ValidationError(md.MSG_MD.aiTidakUntukLite);
    const saring = md.saringIsianLlm(awal, mentah, kb);
    const ditolak: Partial<Record<md.AlasanTolak, number>> = {};
    for (const t of saring.ditolak) ditolak[t.alasan] = (ditolak[t.alasan] ?? 0) + 1;
    const ai: HasilIsiLlm['ai'] = {
      ditawarkan: prompt.bidang.length, diisi: saring.ops.length, ditolak,
      usulan: saring.ops.map((o) => ({ path: o.path, nilai: o.nilai, dasar: o.dasar })), pemakaian: jawab.pemakaian,
    };
    const jejak = {
      model: jawab.pemakaian.model, token_masuk: jawab.pemakaian.tokenMasuk, token_keluar: jawab.pemakaian.tokenKeluar,
      token_cache_baca: jawab.pemakaian.tokenCacheBaca, token_cache_tulis: jawab.pemakaian.tokenCacheTulis,
      ditawarkan: ai.ditawarkan, diisi: ai.diisi, ditolak, jumlah_kb: kb.length,
    };
    if (saring.ops.length === 0) {
      // Token tetap terpakai: dicatat walau tidak ada revisi baru.
      await executors(tx).audit.insertAudit({
        entityType: 'master_deck', entityId: id, actorEmployeeId: actor.employeeId, action: 'master_deck.diisi_ai',
        beforeJson: { revisi }, afterJson: { revisi, ...jejak },
        createdBy: actor.employeeId,
      });
      return { r, dok: awal, slide: [] as md.KunciSlide[], ai };
    }
    let dok = awal;
    for (const op of saring.ops) dok = md.terapkanOp(dok, op);
    const baru = revisi + 1;
    const [u] = await tx<{ updated_at: string }[]>`
      update master_deck set isi = ${tx.json(dok as unknown as JsonParam)}, revisi = ${baru},
             updated_by = ${actor.employeeId}, updated_at = now()
       where id = ${id} returning updated_at::text as updated_at`;
    await tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, ops, ditulis_oleh)
      values (${id}, ${baru}, 'sunting', ${tx.json(saring.ops as unknown as JsonParam)}, ${actor.employeeId})`;
    const slide = [...new Set(saring.ops.map((o) => o.path.split('.')[0] as md.KunciSlide))];
    await executors(tx).audit.insertAudit({
      entityType: 'master_deck', entityId: id, actorEmployeeId: actor.employeeId, action: 'master_deck.diisi_ai',
      beforeJson: { revisi }, afterJson: { revisi: baru, slide, ...jejak },
      createdBy: actor.employeeId,
    });
    return { r: { ...r, revisi: baru, updated_by: actor.employeeId, updated_at: u.updated_at }, dok, slide, ai };
  });

  const slideHtml: Partial<Record<md.KunciSlide, string>> = {};
  const ringkas = md.ringkasStatus(hasil.dok);
  for (const k of hasil.slide) slideHtml[k] = md.renderSlideHtml(hasil.dok, k, { sunting: true, semua: true, urlGambar: urlGambarDeck(id) }, ringkas);
  return { deck: detailDari(hasil.r, actor, hasil.dok), slideHtml, muatUlang: false, ai: hasil.ai };
}

/**
 * Hitung ulang dokumen dari riwayat (aturan rumah #4): dokumen revisi
 * `buat`/`segarkan` terakhir + seluruh operasi `sunting` sesudahnya. Dipakai tes
 * untuk membuktikan `master_deck.isi` tidak pernah menyimpang dari riwayatnya.
 */
export async function hitungUlangDariRiwayat(sql: Queryable, id: string): Promise<md.DokDeck> {
  const rows = await sql<{ revisi: number; jenis: string; ops: unknown; isi: unknown }[]>`
    select revisi, jenis, ops, isi from master_deck_revisi where deck_id = ${id} order by revisi`;
  let dok: md.DokDeck | null = null;
  for (const r of rows) {
    if (r.jenis === 'sunting') {
      if (!dok) throw new Error(`master_deck ${id}: riwayat diawali sunting`);
      for (const op of r.ops as unknown[]) dok = md.terapkanOp(dok, md.validasiOp(op));
    } else {
      if (!md.dokSah(r.isi)) throw new Error(`master_deck ${id}: revisi ${r.revisi} bukan dokumen sah`);
      dok = r.isi;
    }
  }
  if (!dok) throw new NotFoundError(md.MSG_MD.tidakDitemukan);
  return dok;
}
