/**
 * M22 — Brand Deck (Brand Analysis & Roadmap 90 Hari). PRD
 * `docs/prd/CDPS_Module22_Brand_Deck.md` §2, §6.3–§6.7; keputusan
 * `docs/decisions/2026-11-26-m22-*.md`.
 *
 * Lapisan domain di atas mesin murni `@cdps/core` `branddeck`:
 *
 *   - **Pemuat input** (`muatInputDeck`): Strategi versi terpaku (`getStrategi`),
 *     Plan siklus, isian terbaru, konfig berlaku, dan angka PDT (§2.4). Angka PDT
 *     dibaca dari **payload Laporan PDT** — kiriman bulanan `[Terbit]` bila ada,
 *     selain itu perakit Laporan PDT dengan `tulisKuadran: false` (K13) — supaya
 *     angka deck = angka Laporan PDT, termasuk CVR toko (keputusan 2026-11-26
 *     m22-cvr-ikuti-laporan-pdt). Turunan yang tidak ada di payload (pembeli,
 *     klik, tayangan, GMV per creator, iklan per SKU) dibaca lewat `pdt-prefill`
 *     dengan filter basis/kanal/periode yang sama (§2.4.8).
 *   - **Tanggal potong seragam** (keputusan 2026-11-26 m22-tanggal-potong-seragam):
 *     data toko bulan berjalan dipotong ke tanggal paling awal antar sumber; iklan
 *     dan affiliate (slot per periode) tidak dipotong — mesin mengecualikannya.
 *   - **Verba** `buatDeck`, `pratinjauDeck`, `rakitKiriman`, `tulisIsian`,
 *     `suntingNarasi`, `ajukan`, `terbitkan`, `kembalikan`, `cabut`,
 *     `bukaKembali`, `bacaDeck`, `daftarDeck`, `bacaKiriman`. Status publikasi
 *     hanya lewat `sm_transition` mesin `brand_deck`; kolom pendamping ditulis
 *     SEBELUM transisi dalam transaksi yang sama (pola M20).
 *
 * Izin ditegakkan dua kali: predikat TS di sini (`canTulisDeck`,
 * `canTerbitkanDeck`, `canBacaDeck`) dan RLS `brand_deck*_sel` (migrasi
 * `20261231010000_m22_brand_deck.sql`). Tulis hanya lewat service role.
 */
import { branddeck as bd, notification, pdt as pdtCore, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { getPlanDetail } from './plan';
import { rakitLaporanShopee, rakitLaporanTiktok } from './pdt';
import { bacaFaktaCreatorPeriode, bacaFaktaShopDaily } from './pdt-prefill';
import { getStrategi, type StrategiDetail } from './strategi';
import { ForbiddenError as AksesStrategiDitolak } from './account';

type Actor = permission.Actor;

// ---------------------------------------------------------------------------
// Galat (nama unik — terdaftar di apps/api/src/lib/http.ts)
// ---------------------------------------------------------------------------

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrandDeckValidationError';
  }
}
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrandDeckForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrandDeckNotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrandDeckConflictError';
  }
}

/** Pesan izin — string baku yang sama dengan modul lain (aturan rumah #5). */
export const MSG_FORBIDDEN = '[anda tidak memiliki akses ke data ini]';

export const MACHINE = 'brand_deck';
export const STATUS = { draf: '[Draf]', diajukan: '[Diajukan]', terbit: '[Terbit]', dicabut: '[Dicabut]' } as const;
export type StatusPublikasi = (typeof STATUS)[keyof typeof STATUS];

const ACCOUNT = 'Account';
const SALES = 'Sales';

// ---------------------------------------------------------------------------
// Predikat izin (§2.10.3) — dicerminkan RLS `brand_deck*_sel`.
// ---------------------------------------------------------------------------

export interface LingkupDeck {
  /** `clients.assigned_am_id`. */
  ownerAm: string | null;
  /** `clients.sales_pic_id`. */
  salesPic: string | null;
}

/** Buat deck, rakit kiriman, tulis isian, sunting narasi, ajukan, cabut, buka kembali. */
export function canTulisDeck(actor: Actor, l: LingkupDeck): boolean {
  if (permission.isSpv(actor, ACCOUNT)) return true; // Lead Account atau Director
  return l.ownerAm !== null && l.ownerAm === actor.employeeId;
}

/** Terbitkan, kembalikan — AM tidak menyetujui deck sendiri. */
export function canTerbitkanDeck(actor: Actor): boolean {
  return permission.isSpv(actor, ACCOUNT);
}

/** Baca: penulis ∪ OD (read-only) ∪ Sales PIC klien itu (read-only). */
export function canBacaDeck(actor: Actor, l: LingkupDeck): boolean {
  if (canTulisDeck(actor, l) || permission.canReadAll(actor)) return true;
  return permission.inDivision(actor, SALES) && l.salesPic !== null && l.salesPic === actor.employeeId;
}

// ---------------------------------------------------------------------------
// Bentuk domain
// ---------------------------------------------------------------------------

export interface BrandDeck {
  id: string;
  clientId: string;
  contractId: string;
  toko: string;
  periodeMulai: string;
  periodeAkhir: string;
  createdBy: string;
  createdAt: string;
}

export interface PublikasiDeck {
  kirimanId: number;
  status: StatusPublikasi;
  narasiRevisi: number | null;
  diajukanOleh: string | null;
  diajukanPada: string | null;
  diterbitkanOleh: string | null;
  diterbitkanPada: string | null;
  alasanKembali: string | null;
  alasanCabut: string | null;
}

export interface KirimanRingkas {
  id: number;
  deckId: string;
  jenis: bd.JenisKiriman;
  strategiId: string;
  strategiVersiNo: number;
  mesinVersi: string;
  konfigVersi: number;
  tanggalPotong: Record<string, unknown>;
  qcGagal: number;
  dirakitOleh: string;
  dirakitPada: string;
  menggantikanKirimanId: number | null;
  publikasi: PublikasiDeck;
}

export interface IsianDeck {
  id: number;
  kunci: bd.KunciIsian;
  channel: bd.Channel | null;
  nilai: unknown;
  diisiOleh: string;
  diisiPada: string;
}

export interface NarasiRevisi {
  revisi: number;
  sumber: 'mesin' | 'am';
  slot: bd.NarasiSlot;
  ditulisOleh: string;
  ditulisPada: string;
}

export interface DeckDetail {
  deck: BrandDeck;
  kiriman: KirimanRingkas[];
  isian: IsianDeck[];
  bolehTulis: boolean;
  bolehTerbitkan: boolean;
  /** Kewajiban klien (A-14 + E-12 tanpa tanggal) yang tanggalnya diisi lewat isian `tanggal_kewajiban`. */
  kewajibanTanggal: KewajibanTanggalDeck[];
  /** Kata kunci Strategi B-5.4 per channel deck — baris formulir volume kata kunci. */
  kataKunciStrategi: KataKunciDeck[];
  /** Produk PDT bulan terakhir per channel — pilihan formulir lini produk / pengelompokan listing. */
  skuPilihan: SkuPilihanDeck[];
}

export interface KewajibanTanggalDeck {
  /** Kunci stabil (`a14:<kode>` / `e12:<id>`) — dikirim balik apa adanya, tidak ditampilkan. */
  kunci: string;
  label: string;
  sumber: 'A-14' | 'E-12';
}

export interface KataKunciDeck {
  channel: bd.Channel;
  keyword: string;
}

export interface SkuPilihanDeck {
  channel: bd.Channel;
  /** Nilai yang disimpan isian: `platform_product_id`, atau nama produk bila ID tidak ada. */
  id: string;
  nama: string;
  gmv: number | null;
  /** `false` = produk tanpa ID platform; tidak bisa dipakai pengelompokan listing. */
  punyaIdPlatform: boolean;
}

export interface DeckDaftarBaris {
  deck: BrandDeck;
  kirimanTerbaru: KirimanRingkas | null;
}

export interface KirimanDetail {
  kiriman: KirimanRingkas;
  payload: bd.BrandDeckPayload;
  narasiTerbaru: NarasiRevisi;
  /** Revisi yang dipaku publikasi (null saat `[Draf]` belum pernah diajukan). */
  narasiTerpaku: NarasiRevisi | null;
  /** QC dijalankan ulang atas payload beku + narasi terbaru (§2.9). */
  qcUlang: bd.QcHasil[];
  bolehTulis: boolean;
  bolehTerbitkan: boolean;
  /** Kapan klien membuka kiriman ini di portal (log akses `view:brand_deck`); null = belum pernah. */
  dibukaKlien: DibukaKlien | null;
}

export interface DibukaKlien {
  pertama: string;
  terakhir: string;
  jumlah: number;
  jumlahKontak: number;
}

// ---------------------------------------------------------------------------
// Baris DB
// ---------------------------------------------------------------------------

interface DeckRow {
  id: string;
  client_id: string;
  contract_id: string;
  toko: string;
  periode_mulai: string;
  periode_akhir: string;
  created_by: string;
  created_at: string;
  assigned_am_id: string | null;
  sales_pic_id: string | null;
}

function deckDari(r: DeckRow): BrandDeck {
  return {
    id: r.id, clientId: r.client_id, contractId: r.contract_id, toko: r.toko,
    periodeMulai: r.periode_mulai, periodeAkhir: r.periode_akhir, createdBy: r.created_by, createdAt: r.created_at,
  };
}

const lingkupDari = (r: { assigned_am_id: string | null; sales_pic_id: string | null }): LingkupDeck => ({
  ownerAm: r.assigned_am_id, salesPic: r.sales_pic_id,
});

async function muatDeckRow(sql: Queryable, id: string): Promise<DeckRow> {
  const [r] = await sql<DeckRow[]>`
    select d.id, d.client_id, d.contract_id, c.toko, d.periode_mulai::text as periode_mulai,
           d.periode_akhir::text as periode_akhir, d.created_by, d.created_at::text as created_at,
           c.assigned_am_id, c.sales_pic_id
      from brand_deck d join clients c on c.id = d.client_id
     where d.id = ${id}`;
  if (!r) throw new NotFoundError(bd.MSG_DECK_NOT_FOUND);
  return r;
}

interface KirimanRow {
  id: number;
  deck_id: string;
  jenis: bd.JenisKiriman;
  strategi_id: string;
  strategi_versi_no: number;
  mesin_versi: string;
  konfig_versi: number;
  tanggal_potong: Record<string, unknown>;
  qc_gagal: number;
  dirakit_oleh: string;
  dirakit_pada: string;
  menggantikan_kiriman_id: number | null;
  status: StatusPublikasi;
  narasi_revisi: number | null;
  diajukan_oleh: string | null;
  diajukan_pada: string | null;
  diterbitkan_oleh: string | null;
  diterbitkan_pada: string | null;
  alasan_kembali: string | null;
  alasan_cabut: string | null;
}

const KOLOM_KIRIMAN = (sql: Queryable) => sql`
  k.id::int as id, k.deck_id, k.jenis, k.strategi_id, k.strategi_versi_no, k.mesin_versi, k.konfig_versi,
  k.tanggal_potong, k.qc_gagal, k.dirakit_oleh, k.dirakit_pada::text as dirakit_pada,
  k.menggantikan_kiriman_id::int as menggantikan_kiriman_id,
  p.status, p.narasi_revisi, p.diajukan_oleh, p.diajukan_pada::text as diajukan_pada,
  p.diterbitkan_oleh, p.diterbitkan_pada::text as diterbitkan_pada, p.alasan_kembali, p.alasan_cabut`;

function kirimanDari(r: KirimanRow): KirimanRingkas {
  return {
    id: r.id, deckId: r.deck_id, jenis: r.jenis, strategiId: r.strategi_id, strategiVersiNo: r.strategi_versi_no,
    mesinVersi: r.mesin_versi, konfigVersi: r.konfig_versi, tanggalPotong: r.tanggal_potong, qcGagal: r.qc_gagal,
    dirakitOleh: r.dirakit_oleh, dirakitPada: r.dirakit_pada, menggantikanKirimanId: r.menggantikan_kiriman_id,
    publikasi: {
      kirimanId: r.id, status: r.status, narasiRevisi: r.narasi_revisi,
      diajukanOleh: r.diajukan_oleh, diajukanPada: r.diajukan_pada,
      diterbitkanOleh: r.diterbitkan_oleh, diterbitkanPada: r.diterbitkan_pada,
      alasanKembali: r.alasan_kembali, alasanCabut: r.alasan_cabut,
    },
  };
}

// ---------------------------------------------------------------------------
// Konfig berlaku
// ---------------------------------------------------------------------------

async function muatKonfig(sql: Queryable, versi?: number): Promise<{ versi: number; nilai: bd.KonfigDeck }> {
  const [r] = versi === undefined
    ? await sql<{ versi: number; nilai: unknown }[]>`select versi, nilai from brand_deck_konfig order by versi desc limit 1`
    : await sql<{ versi: number; nilai: unknown }[]>`select versi, nilai from brand_deck_konfig where versi = ${versi}`;
  if (!r) return { versi: 1, nilai: { ...bd.KONFIG_V1, kategori_wajib_klaim: [...bd.KONFIG_V1.kategori_wajib_klaim] } };
  return { versi: r.versi, nilai: bd.parseKonfig(r.nilai) };
}

// ---------------------------------------------------------------------------
// Pemuat: Strategi
// ---------------------------------------------------------------------------

const CHANNEL_STRATEGI: readonly bd.ChannelStrategi[] = ['Shopee', 'TikTok Shop', 'Tokopedia'];
const keChannelStrategi = (c: string | null | undefined): bd.ChannelStrategi | null =>
  c != null && (CHANNEL_STRATEGI as readonly string[]).includes(c) ? (c as bd.ChannelStrategi) : null;

/** Angka dari teks Strategi (`"125000"`, `"125.000"`) — gagal parse = null, tidak pernah mengarang. */
function angka(s: string | number | null | undefined): number | null {
  if (s == null) return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const t = s.trim();
  if (t === '') return null;
  const n = Number(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
const pecahan = (p: number | null | undefined): number | null => (p == null ? null : p / 100);
const TINGKAT_RISIKO: Record<string, number> = { rendah: 1, sedang: 2, tinggi: 3 };

/** Strategi versi yang dipaku deck: `Aktif` lebih dulu, lalu versi tertinggi (pola account.ts serviceQueueCols). */
async function strategiKontrak(sql: Queryable, contractId: string): Promise<{ id: string; versiNo: number; tanggalMulaiSiklus: string | null } | null> {
  const [r] = await sql<{ id: string; versi_no: number; tanggal_mulai_siklus: string | null }[]>`
    select id, versi_no, tanggal_mulai_siklus::text as tanggal_mulai_siklus from strategi
     where contract_id = ${contractId}
     order by (status = 'Aktif') desc, versi_no desc limit 1`;
  return r ? { id: r.id, versiNo: r.versi_no, tanggalMulaiSiklus: r.tanggal_mulai_siklus } : null;
}

export function inputStrategiDari(d: StrategiDetail): bd.InputStrategi {
  const overlay: Record<string, 'Bagikan ke Klien' | 'Internal Saja'> = {};
  for (const v of d.visibilitas) {
    if (v.visibilitas === 'Bagikan ke Klien' || v.visibilitas === 'Internal Saja') overlay[v.fieldId] = v.visibilitas;
  }
  const channel: bd.InputStrategiChannel[] = [];
  for (const c of d.channels) {
    const ch = keChannelStrategi(c.channel);
    if (!ch) continue;
    channel.push({
      channel: ch,
      status: c.statusChannel,
      topSku: c.topSku.map((s) => ({ nama: s.nama, marginPersen: pecahan(s.marginPersen) })),
      kompetitor: c.kompetitor.map((k) => ({
        nama: k.nama,
        hargaSebanding: angka(k.hargaSebanding),
        isiKemasan: angka(k.isiKemasan ?? null),
        satuan: k.satuan ?? null,
        rating: angka(k.rating ?? null),
        terjualPerBulan: angka(k.estimasiPenjualanBulan),
        aktivitas: [...(k.aktivitas ?? [])],
        tanggalPengamatan: k.tanggalPengamatan ?? null,
      })),
      ratingToko: c.ratingToko,
      topKeyword: c.topKeyword.map((k) => k.keyword),
      celahKompetitor: c.celahKompetitor,
    });
  }
  const target: bd.InputStrategi['target'] = [];
  for (const t of d.targets) {
    const ch = keChannelStrategi(t.channel);
    const nilai = angka(t.nilaiStretch);
    if (!ch || nilai === null) continue;
    target.push({ channel: ch, monthIndex: t.monthIndex, metrik: t.metric as bd.MetrikTarget, nilaiStretch: nilai, nilaiFloor: angka(t.nilaiFloor) });
  }
  return {
    id: d.id,
    versiNo: d.versiNo,
    status: d.status,
    disetujuiPada: d.disetujuiPada,
    namaBrand: d.namaBrand,
    kategoriUtama: d.kategoriUtama,
    marginKotorPersen: pecahan(d.marginKotorPersen),
    usp: [...d.usp],
    pantanganKlien: [...d.pantanganKlien],
    slaKlienJam: d.slaKlienJam,
    asetDariKlien: d.asetDariKlien.map(String),
    definisiBerhasil: { d30: d.definisiBerhasil30, d60: d.definisiBerhasil60, d90: d.definisiBerhasil90 },
    growthThesis: d.growthThesis,
    urutanEksekusiAlasan: d.urutanEksekusiAlasan,
    reviewKlienFrekuensi: d.reviewKlienFrekuensi,
    reviewKlienFormat: d.reviewKlienFormat,
    visibilitas: overlay,
    channel,
    diagnosa: d.diagnosa.flatMap((x) => {
      const ch = keChannelStrategi(x.channel);
      return ch ? [{ channel: ch, bottleneck: x.bottleneck, alasan: x.alasan }] : [];
    }),
    quickWin: d.quickWins.map((q) => ({ aksi: q.aksi, picDivisi: q.picDivisi, dampak: q.dampakDiharapkan })),
    prasyarat: d.prasyaratKlien.map((p) => ({ item: p.item, deadline: p.deadline, picKlien: p.picKlien })),
    target,
    assumption: d.assumptions.map((a) => ({ teks: a.asumsi })),
    pillar: d.pillars.map((p) => ({ channel: keChannelStrategi(p.channel), jenis: p.jenis, aksi: p.aksi, target: p.target, urutan: p.urutan })),
    ketergantungan: d.ketergantungan.map((k) => ({ id: String(k.id), item: k.item, kapan: k.kapan })),
    resource: d.resources.flatMap((r) => (
      r.jenis === 'budget_iklan' || r.jenis === 'konten' || r.jenis === 'kol' || r.jenis === 'live_vendor'
        ? [{ channel: keChannelStrategi(r.channel), jenis: r.jenis, jumlah: r.jumlah, satuan: r.satuan, nilai: angka(r.nilai) }]
        : [])),
    fase: d.fase.map((f) => ({ urutan: f.urutan, nama: f.nama, kriteriaLulus: f.kriteriaLulus })),
    tanggalBesar: d.tanggalBesar.map((t) => ({ tanggal: t.tanggal, nama: t.nama })),
    risk: d.risks.map((r) => ({
      channel: null, risiko: r.risiko, pic: r.pic, mitigasi: r.mitigasi,
      kemungkinan: TINGKAT_RISIKO[r.kemungkinan] ?? 0, urutan: r.urutan,
    })),
  };
}

// ---------------------------------------------------------------------------
// Pemuat: Plan siklus
// ---------------------------------------------------------------------------

async function muatPlan(sql: Queryable, actor: Actor, contractId: string, mulai: string, akhir: string): Promise<(bd.InputPlan | null)[]> {
  const ids = await sql<{ id: string }[]>`
    select id from plan
     where contract_id = ${contractId}
       and tanggal_mulai >= ${mulai}::date and tanggal_mulai <= ${akhir}::date
     order by tanggal_mulai, periode_no
     limit 3`;
  const out: (bd.InputPlan | null)[] = [null, null, null];
  for (let i = 0; i < ids.length; i++) {
    const d = await getPlanDetail(sql, actor, ids[i].id);
    const targetGmv: Partial<Record<bd.Channel, number>> = {};
    if (d.plan.status === 'Aktif') {
      for (const t of d.targets) {
        if (t.metric !== 'gmv') continue;
        const ch = keChannelDeck(t.channel);
        if (ch) targetGmv[ch] = (targetGmv[ch] ?? 0) + Number(t.nilaiDipakai);
      }
    }
    out[i] = {
      periode: (i + 1) as 1 | 2 | 3,
      id: d.plan.id,
      status: d.plan.status,
      mulai: d.plan.tanggalMulai,
      selesai: d.plan.tanggalAkhir,
      baris: d.rows.map((r) => ({
        id: r.id, channel: keChannelStrategi(r.channel), aksi: r.aksi, prioritas: r.prioritas,
        visibilitas: r.visibilitas, divisiPic: r.divisiPic, mingguSasaran: [...r.mingguSasaran],
      })),
      targetGmv,
    };
  }
  return out;
}

/** K16 — label Strategi/Plan → channel deck. */
function keChannelDeck(c: string | null | undefined): bd.Channel | null {
  if (c === 'Shopee') return 'shopee';
  if (c === 'TikTok Shop' || c === 'Tokopedia') return 'tiktok';
  return null;
}

// ---------------------------------------------------------------------------
// Pemuat: PDT (§2.3, §2.4)
// ---------------------------------------------------------------------------

type LaporanPdt = pdtCore.PdtLaporanShopee | pdtCore.PdtLaporanTiktok;

const PLATFORM_DECK: Readonly<Record<string, bd.Channel>> = { Shopee: 'shopee', 'TikTok Shop': 'tiktok' };
const SUMBER_IKLAN_TIKTOK = ['tt_ads_product', 'tt_ads_live'] as const;
const SUMBER_IKLAN_SHOPEE = ['shopee_ads_cpc', 'shopee_ads_search', 'shopee_ads_live'] as const;

/** Filter fakta toko yang sama dengan KPI Laporan PDT: Shopee `siap_dikirim`; TikTok `net` + `kanal='tiktok'`. */
function filterToko(sql: Queryable, ch: bd.Channel) {
  return ch === 'shopee'
    ? sql`basis = 'siap_dikirim'`
    : sql`basis = 'net' and kanal = 'tiktok'`;
}

const awalBulan = (bulan: string): string => `${bulan}-01`;

/**
 * 2026-12-11 — fakta PDT hanya dibaca dari batch `verified` (bukan `ditolak`/`parsing`/
 * `digantikan`). Baris `pdt_fact_*` di-upsert per (toko, periode) dan membawa `batch_id`
 * penulis TERAKHIRNYA; tanpa saringan ini Brand Deck ikut membaca data batch yang ditolak.
 */
function dariBatchVerified(sql: Queryable, kolom: 'batch_id' | 'a.batch_id' = 'batch_id') {
  return kolom === 'a.batch_id'
    ? sql`a.batch_id in (select id from pdt_upload_batch where status = 'verified')`
    : sql`batch_id in (select id from pdt_upload_batch where status = 'verified')`;
}

/** Laporan satu bulan: kiriman bulanan `[Terbit]` terbaru bila ada (bulan penuh), selain itu dirakit tanpa menulis kuadran (K13). */
async function laporanBulan(
  sql: Queryable, cpId: number, ch: bd.Channel, bulan: string, bolehKiriman: boolean, now: Date,
): Promise<{ laporan: LaporanPdt; sumber: bd.Sumber }> {
  if (bolehKiriman) {
    const [k] = await sql<{ id: number; payload: LaporanPdt }[]>`
      select k.id::int as id, k.payload
        from pdt_laporan_kiriman k
        join pdt_laporan_publikasi p on p.kiriman_id = k.id
       where k.client_platform_id = ${cpId}
         and k.periode_mulai = ${awalBulan(bulan)}::date
         and k.jenis_periode = 'bulanan'
         and p.status = '[Terbit]'
       order by k.id desc limit 1`;
    if (k) return { laporan: k.payload, sumber: { jenis: 'pdt_kiriman', ref: `pdt_kiriman:${k.id}` } };
  }
  const laporan = ch === 'shopee'
    ? await rakitLaporanShopee(sql, cpId, awalBulan(bulan), now, { tulisKuadran: false })
    : await rakitLaporanTiktok(sql, cpId, awalBulan(bulan), now, { tulisKuadran: false });
  const [b] = await sql<{ id: number }[]>`
    select id::int as id from pdt_upload_batch
     where client_platform_id = ${cpId} and status = 'verified'
       and periode_mulai <= ${awalBulan(bulan)}::date and periode_selesai >= ${awalBulan(bulan)}::date
     order by id desc limit 1`;
  return { laporan, sumber: { jenis: 'pdt_fakta', ref: b ? `pdt_fakta:${b.id}` : `pdt_fakta:cp${cpId}:${bulan}` } };
}

/** Tanggal akhir periode batch `verified` terbaru yang memuat baris tabel fakta periode itu. */
async function tanggalPotongSumber(sql: Queryable, cpId: number, tabel: 'pdt_fact_ads' | 'pdt_fact_creator_period'): Promise<string | null> {
  const [r] = tabel === 'pdt_fact_ads'
    ? await sql<{ t: string | null }[]>`
        select max(b.periode_selesai)::text as t from pdt_upload_batch b
         where b.client_platform_id = ${cpId} and b.status = 'verified'
           and exists (select 1 from pdt_fact_ads f where f.batch_id = b.id and f.sumber <> 'meta_ads')`
    : await sql<{ t: string | null }[]>`
        select max(b.periode_selesai)::text as t from pdt_upload_batch b
         where b.client_platform_id = ${cpId} and b.status = 'verified'
           and exists (select 1 from pdt_fact_creator_period f where f.batch_id = b.id)`;
  return r?.t ?? null;
}

/** KPI toko bulan berjalan dipotong s.d. `sampai` — query dan rumus sama dengan Laporan PDT (`bangunKpiRingkas`). */
async function kpiTerpotong(sql: Queryable, cpId: number, ch: bd.Channel, bulan: string, sampai: string): Promise<{ kpi: pdtCore.PdtLaporanKpiRingkas; hari: number }> {
  const [r] = await sql<{ n: number; gmv: string; pesanan: string; pengunjung: string; pembeli_n: number; pembeli: string; diklik_n: number; diklik: string }[]>`
    select count(*)::int as n,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung,
           count(pembeli)::int as pembeli_n, coalesce(sum(pembeli), 0) as pembeli,
           count(produk_diklik)::int as diklik_n, coalesce(sum(produk_diklik), 0) as diklik
      from pdt_fact_shop_daily
     where client_platform_id = ${cpId} and ${filterToko(sql, ch)} and ${dariBatchVerified(sql)}
       and tanggal >= ${awalBulan(bulan)}::date and tanggal <= ${sampai}::date`;
  const [h] = await sql<{ hari: number }[]>`
    select count(distinct tanggal)::int as hari from pdt_fact_shop_daily
     where client_platform_id = ${cpId} and ${filterToko(sql, ch)} and ${dariBatchVerified(sql)}
       and tanggal >= ${awalBulan(bulan)}::date and tanggal <= ${sampai}::date`;
  const kpi = pdtCore.bangunKpiRingkas(r.n === 0 ? null : {
    gmv: Number(r.gmv), pesanan: Number(r.pesanan), pengunjung: Number(r.pengunjung),
    pembeli: r.pembeli_n === 0 ? null : Number(r.pembeli),
    produkDiklik: r.diklik_n === 0 ? null : Number(r.diklik),
  });
  return { kpi, hari: h.hari };
}

/** Pembeli + pembeli baru (prefill, basis yang sama dengan KPI), dipotong bila perlu. */
async function pembeliBulan(sql: Queryable, cpId: number, ch: bd.Channel, bulan: string, sampai: string | null): Promise<{ pembeli: number | null; pembeliBaru: number | null }> {
  if (sampai === null) {
    const a = await bacaFaktaShopDaily(sql, cpId, awalBulan(bulan), ch === 'shopee' ? 'siap_dikirim' : 'net');
    return { pembeli: a?.pembeli ?? null, pembeliBaru: a?.pembeliBaru ?? null };
  }
  const [r] = await sql<{ pn: number; p: string; bn: number; b: string }[]>`
    select count(pembeli)::int as pn, coalesce(sum(pembeli), 0) as p,
           count(pembeli_baru)::int as bn, coalesce(sum(pembeli_baru), 0) as b
      from pdt_fact_shop_daily
     where client_platform_id = ${cpId} and ${filterToko(sql, ch)} and ${dariBatchVerified(sql)}
       and tanggal >= ${awalBulan(bulan)}::date and tanggal <= ${sampai}::date`;
  return { pembeli: r.pn === 0 ? null : Number(r.p), pembeliBaru: r.bn === 0 ? null : Number(r.b) };
}

/** Klik, tayangan, pesanan iklan + iklan per produk — sumber dan pemilahan sama dengan blok `iklan` Laporan PDT. */
async function iklanRinci(sql: Queryable, cpId: number, ch: bd.Channel, bulan: string): Promise<{
  klik: number | null; tayangan: number | null; pesanan: number | null;
  perProduk: Map<string, { biaya: number; penjualan: number | null }>;
}> {
  const sumber = ch === 'shopee' ? SUMBER_IKLAN_SHOPEE : SUMBER_IKLAN_TIKTOK;
  const rows = await sql<{
    sumber: string; kampanye_id: string; tipe: string | null; biaya: string; gmv: string | null;
    klik: number | null; tayangan: number | null; pesanan_sku: number | null; ppid: string | null;
  }[]>`
    select a.sumber, a.kampanye_id, a.tipe_kampanye_sumber as tipe, a.biaya, a.gmv, a.klik, a.tayangan,
           a.pesanan_sku, m.platform_product_id as ppid
      from pdt_fact_ads a left join pdt_sku_master m on m.id = a.sku_id
     where a.client_platform_id = ${cpId} and ${dariBatchVerified(sql, 'a.batch_id')}
       and a.periode = ${awalBulan(bulan)}::date
       and a.sumber = any(${sumber as unknown as string[]})`;
  const dasar = rows.map((r) => ({ ...r, kampanyeId: r.kampanye_id, tipeKampanyeSumber: r.tipe }));
  const dipakai = ch === 'shopee' ? pdtCore.pilahIklanShopee(dasar) : dasar;
  const jumlah = (f: (r: (typeof dasar)[number]) => number | null): number | null => {
    const v = dipakai.map(f).filter((x): x is number => x !== null);
    return v.length === 0 ? null : v.reduce((a, b) => a + b, 0);
  };
  const perProduk = new Map<string, { biaya: number; penjualan: number | null }>();
  for (const r of dipakai) {
    if (!r.ppid) continue;
    const cur = perProduk.get(r.ppid) ?? { biaya: 0, penjualan: null };
    cur.biaya += Number(r.biaya);
    if (r.gmv !== null) cur.penjualan = (cur.penjualan ?? 0) + Number(r.gmv);
    perProduk.set(r.ppid, cur);
  }
  return {
    klik: jumlah((r) => r.klik),
    tayangan: jumlah((r) => r.tayangan),
    pesanan: jumlah((r) => r.pesanan_sku),
    perProduk,
  };
}

/**
 * Pesanan per SKU bulan itu dari fakta PDT (`pdt_fact_sku_period`, basis dan saringan
 * sama dengan bagian "produk" Laporan PDT). Kunci = `platform_product_id`, atau nama
 * produk bila ID tidak ada — sama dengan `skuId` deck. TikTok memakai `pesanan_sku`
 * (kolom yang dipanen export Analitik Produk), Shopee `pesanan`; masing-masing jatuh
 * ke kolom lain bila kosong. Murni — diuji tanpa DB.
 */
export function petaPesananSku(
  ch: bd.Channel,
  rows: readonly { platform_product_id: string | null; nama_produk: string | null; pesanan: number | string | null; pesanan_sku: number | string | null }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const kunci = r.platform_product_id ?? r.nama_produk;
    if (!kunci) continue;
    const utama = ch === 'shopee' ? r.pesanan : r.pesanan_sku;
    const cadangan = ch === 'shopee' ? r.pesanan_sku : r.pesanan;
    const v = utama ?? cadangan;
    if (v === null || v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    // Satu baris per produk per periode (fakta di-upsert per batch); tidak dijumlah.
    out.set(kunci, n);
  }
  return out;
}

async function pesananSkuBulan(sql: Queryable, cpId: number, ch: bd.Channel, bulan: string): Promise<Map<string, number>> {
  const rows = await sql<{ platform_product_id: string | null; nama_produk: string | null; pesanan: number | null; pesanan_sku: number | null }[]>`
    select platform_product_id, nama_produk, pesanan, pesanan_sku
      from pdt_fact_sku_period
     where client_platform_id = ${cpId}
       and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and sku_id is null and basis = ${ch === 'shopee' ? 'siap_dikirim' : 'net'}
       and periode = ${awalBulan(bulan)}::date`;
  return petaPesananSku(ch, rows);
}

function kanalPenjualan(ch: bd.Channel, l: LaporanPdt): Partial<Record<bd.KanalPenjualan, number | null>> {
  const out: Partial<Record<bd.KanalPenjualan, number | null>> = {};
  const kode: Record<string, bd.KanalPenjualan> = ch === 'shopee'
    ? { shopee_ads: 'shopee_ads', affiliate: 'affiliate', meta_cpas: 'meta_cpas', shopee_video: 'shopee_video' }
    : { live: 'live', video: 'video', kartu: 'kartu_produk' };
  for (const it of l.kanal?.items ?? []) {
    const k = kode[it.kode];
    if (k) out[k] = it.gmv;
  }
  return out;
}

async function inputBulan(
  sql: Queryable, cpId: number, ch: bd.Channel, bulan: string, berjalan: boolean,
  potongToko: string | null, now: Date,
): Promise<bd.InputBulan> {
  const { laporan, sumber } = await laporanBulan(sql, cpId, ch, bulan, !berjalan, now);
  let kpi = laporan.kpi;
  let hariData = laporan.harian?.hariTerisi ?? 0;
  if (potongToko !== null) {
    const t = await kpiTerpotong(sql, cpId, ch, bulan, potongToko);
    kpi = t.kpi;
    hariData = t.hari;
  }
  const [pemb, kreator, ik, pesananSku] = await Promise.all([
    pembeliBulan(sql, cpId, ch, bulan, potongToko),
    bacaFaktaCreatorPeriode(sql, cpId, awalBulan(bulan)),
    iklanRinci(sql, cpId, ch, bulan),
    pesananSkuBulan(sql, cpId, ch, bulan),
  ]);
  const tokped = ch === 'tiktok' ? (laporan as pdtCore.PdtLaporanTiktok).tokopedia : null;
  const meta = ch === 'shopee' ? (laporan as pdtCore.PdtLaporanShopee).metaCpas ?? null : null;
  const top = laporan.produk?.top ?? [];
  return {
    bulan,
    sumber,
    hariData,
    gmv: kpi.gmv,
    gmvTokopedia: tokped ? tokped.gmv : null,
    pengunjungTokopedia: tokped ? tokped.pengunjung : null,
    pesananTokopedia: tokped ? tokped.pesanan : null,
    pengunjung: kpi.pengunjung,
    pesanan: kpi.pesanan,
    pembeli: pemb.pembeli,
    pembeliBaru: pemb.pembeliBaru,
    cvr: kpi.cvr,
    gmvAffiliate: laporan.afiliasi?.gmv ?? null,
    creatorGmv: kreator.length === 0 ? null : kreator.map((k) => k.gmv ?? 0),
    iklan: laporan.iklan
      ? { biaya: laporan.iklan.biaya, penjualan: laporan.iklan.gmv, klik: ik.klik, tayangan: ik.tayangan, pesanan: ik.pesanan }
      : null,
    kanal: kanalPenjualan(ch, laporan),
    metaCpas: meta ? { biaya: meta.biaya, penjualan: meta.gmv } : null,
    sku: top.map((p) => {
      const iklan = p.platformProductId ? ik.perProduk.get(p.platformProductId) : undefined;
      return {
        skuId: p.platformProductId ?? p.namaProduk ?? '',
        platformProductId: p.platformProductId,
        nama: p.namaProduk ?? p.platformProductId ?? '',
        gmv: p.gmv,
        pengunjung: p.traffic,
        // Pesanan per SKU dari fakta PDT — dipakai harga per satuan "Toko Anda" (A4).
        pesanan: pesananSku.get(p.platformProductId ?? p.namaProduk ?? '') ?? null,
        cvr: p.cvr,
        kuadran: p.kuadran,
        biayaIklan: iklan ? iklan.biaya : null,
        penjualanIklan: iklan ? iklan.penjualan : null,
      };
    }),
  };
}

/** Tanggal paling awal di antara tanggal potong yang jatuh di bulan berjalan (keputusan tanggal potong seragam). */
export function tanggalEfektif(toko: string, lain: (string | null)[], bulanBerjalan: string): string {
  let ef = toko;
  for (const t of lain) if (t !== null && t.startsWith(bulanBerjalan) && t < ef) ef = t;
  return ef;
}

async function muatChannelPdt(sql: Queryable, cpId: number, ch: bd.Channel, now: Date): Promise<bd.InputChannel | null> {
  const [maks] = await sql<{ t: string | null }[]>`
    select max(tanggal)::text as t from pdt_fact_shop_daily
     where client_platform_id = ${cpId} and ${filterToko(sql, ch)} and ${dariBatchVerified(sql)}`;
  if (!maks?.t) return null;
  const tokoAsli = maks.t;
  const { tigaBulan, berjalan } = bd.bulanDeck(tokoAsli);
  const [iklan, affiliate] = await Promise.all([
    tanggalPotongSumber(sql, cpId, 'pdt_fact_ads'),
    tanggalPotongSumber(sql, cpId, 'pdt_fact_creator_period'),
  ]);
  // Data toko dipotong ke tanggal efektif; iklan/affiliate yang lebih panjang
  // dikecualikan mesin (tidak bisa dipotong per tanggal).
  const efektif = berjalan ? tanggalEfektif(tokoAsli, [iklan, affiliate], berjalan) : tokoAsli;
  const bulan: bd.InputBulan[] = [];
  for (const b of tigaBulan) bulan.push(await inputBulan(sql, cpId, ch, b, false, null, now));
  if (berjalan) bulan.push(await inputBulan(sql, cpId, ch, berjalan, true, efektif < tokoAsli ? efektif : null, now));

  const batch = await sql<{ status: string; baru: boolean }[]>`
    select status, (dibuat_pada >= ${now}::timestamptz - interval '120 days') as baru
      from pdt_upload_batch where client_platform_id = ${cpId}
     order by dibuat_pada desc`;
  const usulan = await sql<{ kode_aksi: string; divisi_tujuan: string; satuan_target: string; target_nilai: string | null; nilai_sekarang: string | null }[]>`
    select u.kode_aksi, k.divisi_tujuan, u.satuan_target::text as satuan_target, u.target_nilai, u.nilai_sekarang
      from pdt_usulan u
      join pdt_usulan_katalog k on k.kode = u.kode_aksi
      join pdt_upload_batch b on b.id = u.batch_id
     where b.client_platform_id = ${cpId} and b.status = 'verified' and u.dievaluasi_pada is null and k.aktif
     order by u.id`;
  return {
    channel: ch,
    adaBatchVerified120: batch.some((b) => b.status === 'verified' && b.baru),
    batchTerbaruVerified: batch.length > 0 && batch[0].status === 'verified',
    tanggalPotong: { toko: efektif, iklan, affiliate },
    bulan,
    usulanPdt: usulan.map((u) => ({
      aksi: u.kode_aksi, divisiTujuan: u.divisi_tujuan, satuan: u.satuan_target,
      targetNilai: u.target_nilai === null ? null : Number(u.target_nilai),
      nilaiSekarang: u.nilai_sekarang === null ? null : Number(u.nilai_sekarang),
    })),
  };
}

// ---------------------------------------------------------------------------
// Pemuat lengkap
// ---------------------------------------------------------------------------

async function isianTerbaru(sql: Queryable, deckId: string): Promise<IsianDeck[]> {
  const rows = await sql<{ id: number; kunci: bd.KunciIsian; channel: bd.Channel | null; nilai: unknown; diisi_oleh: string; diisi_pada: string }[]>`
    select distinct on (kunci, coalesce(channel, '')) id::int as id, kunci, channel, nilai, diisi_oleh, diisi_pada::text as diisi_pada
      from brand_deck_isian where deck_id = ${deckId}
     order by kunci, coalesce(channel, ''), id desc`;
  return rows.map((r) => ({ id: r.id, kunci: r.kunci, channel: r.channel, nilai: r.nilai, diisiOleh: r.diisi_oleh, diisiPada: r.diisi_pada }));
}

/** ISO WIB untuk `meta.dirakitPada` (`2026-11-26T10:00:00+07:00`). */
export function isoWib(now: Date): string {
  return `${tz.dateTimeString(now).replace(' ', 'T')}+07:00`;
}

export async function muatInputDeck(sql: Queryable, actor: Actor, deck: DeckRow, jenis: bd.JenisKiriman, now: Date): Promise<bd.BrandDeckInput> {
  const st = await strategiKontrak(sql, deck.contract_id);
  if (!st) throw new ValidationError(bd.MSG_TANPA_STRATEGI);
  const detail = await getStrategi(sql, actor, st.id);

  const cps = await sql<{ id: number; platform: string }[]>`
    select id::int as id, platform from client_platforms
     where client_id = ${deck.client_id} and active and platform in ('Shopee', 'TikTok Shop')
     order by case platform when 'Shopee' then 1 else 2 end, id`;
  const channel: bd.Channel[] = [];
  const pdt: Partial<Record<bd.Channel, bd.InputChannel>> = {};
  for (const cp of cps) {
    const ch = PLATFORM_DECK[cp.platform];
    if (!ch || channel.includes(ch)) continue;
    channel.push(ch);
    const ic = await muatChannelPdt(sql, cp.id, ch, now);
    if (ic) pdt[ch] = ic;
  }
  if (channel.length === 0) throw new ValidationError(bd.MSG_TANPA_CHANNEL);

  const [plan, isian, konfig] = await Promise.all([
    muatPlan(sql, actor, deck.contract_id, deck.periode_mulai, deck.periode_akhir),
    isianTerbaru(sql, deck.id),
    muatKonfig(sql),
  ]);
  return {
    deckId: deck.id,
    jenis,
    klien: { clientId: deck.client_id, toko: deck.toko },
    kontrakId: deck.contract_id,
    periode: { mulai: deck.periode_mulai, akhir: deck.periode_akhir },
    dirakitPada: isoWib(now),
    channel,
    pdt,
    strategi: inputStrategiDari(detail),
    plan,
    isian: isian.map((i) => ({ id: i.id, kunci: i.kunci, channel: i.channel, nilai: i.nilai })),
    konfig,
  };
}

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

async function kirimanDeck(sql: Queryable, deckId: string): Promise<KirimanRingkas[]> {
  const rows = await sql<KirimanRow[]>`
    select ${KOLOM_KIRIMAN(sql)}
      from brand_deck_kiriman k join brand_deck_publikasi p on p.kiriman_id = k.id
     where k.deck_id = ${deckId}
     order by k.id desc`;
  return rows.map(kirimanDari);
}

export async function daftarDeck(sql: Queryable, actor: Actor, clientId: string): Promise<DeckDaftarBaris[]> {
  const [c] = await sql<{ assigned_am_id: string | null; sales_pic_id: string | null }[]>`
    select assigned_am_id, sales_pic_id from clients where id = ${clientId}`;
  if (!c) throw new NotFoundError(bd.MSG_DECK_NOT_FOUND);
  if (!canBacaDeck(actor, lingkupDari(c))) throw new ForbiddenError(MSG_FORBIDDEN);
  const decks = await sql<DeckRow[]>`
    select d.id, d.client_id, d.contract_id, c.toko, d.periode_mulai::text as periode_mulai,
           d.periode_akhir::text as periode_akhir, d.created_by, d.created_at::text as created_at,
           c.assigned_am_id, c.sales_pic_id
      from brand_deck d join clients c on c.id = d.client_id
     where d.client_id = ${clientId}
     order by d.periode_mulai desc`;
  const out: DeckDaftarBaris[] = [];
  for (const d of decks) {
    const k = await kirimanDeck(sql, d.id);
    out.push({ deck: deckDari(d), kirimanTerbaru: k[0] ?? null });
  }
  return out;
}

/** Strategi yang dipaku deck sebagai input mesin; `null` bila belum ada atau pembaca tidak berhak membaca Strategi. */
async function strategiUntukDeck(sql: Queryable, actor: Actor, d: DeckRow): Promise<bd.InputStrategi | null> {
  const st = await strategiKontrak(sql, d.contract_id);
  if (!st) return null;
  try {
    return inputStrategiDari(await getStrategi(sql, actor, st.id));
  } catch (e) {
    if (e instanceof AksesStrategiDitolak) return null;
    throw e;
  }
}

const CHANNEL_DARI_STRATEGI: Record<bd.ChannelStrategi, bd.Channel> = { Shopee: 'shopee', 'TikTok Shop': 'tiktok', Tokopedia: 'tiktok' };

/** Kata kunci B-5.4 per channel deck, tanpa duplikat (pencocokan perakit: huruf kecil, spasi dirapatkan). */
export function kataKunciDariStrategi(s: bd.InputStrategi | null): KataKunciDeck[] {
  if (!s) return [];
  const out: KataKunciDeck[] = [];
  const dilihat = new Set<string>();
  for (const c of s.channel) {
    const ch = CHANNEL_DARI_STRATEGI[c.channel];
    for (const k of c.topKeyword) {
      const kunci = `${ch}|${k.trim().replace(/\s+/g, ' ').toLowerCase()}`;
      if (k.trim() === '' || dilihat.has(kunci)) continue;
      dilihat.add(kunci);
      out.push({ channel: ch, keyword: k.trim() });
    }
  }
  return out;
}

const SKU_PILIHAN_MAKS = 50;

/** Produk bulan PDT terakhir per channel aktif klien, urut GMV — maksimal `SKU_PILIHAN_MAKS` per channel. */
async function skuPilihanDeck(sql: Queryable, clientId: string): Promise<SkuPilihanDeck[]> {
  const rows = await sql<{ platform: string; platform_product_id: string | null; nama_produk: string | null; gmv: string | null }[]>`
    with cp as (
      select id, platform from client_platforms
       where client_id = ${clientId} and active and platform in ('Shopee', 'TikTok Shop')
    ), f as (
      select cp.platform, s.platform_product_id, s.nama_produk, s.gmv,
             dense_rank() over (partition by s.client_platform_id order by s.periode desc) as rk
        from pdt_fact_sku_period s join cp on cp.id = s.client_platform_id
       where s.sku_id is null
         and s.basis = case cp.platform when 'Shopee' then 'siap_dikirim' else 'net' end
         and s.batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
    )
    select platform, platform_product_id, nama_produk, gmv::text as gmv
      from f where rk = 1
     order by gmv desc nulls last`;
  return pilihSku(rows);
}

/** Murni: baris fakta → pilihan formulir (dibatasi per channel, tanpa duplikat). */
export function pilihSku(rows: readonly { platform: string; platform_product_id: string | null; nama_produk: string | null; gmv: string | number | null }[]): SkuPilihanDeck[] {
  const out: SkuPilihanDeck[] = [];
  const hitung: Partial<Record<bd.Channel, number>> = {};
  const dilihat = new Set<string>();
  for (const r of rows) {
    const ch = PLATFORM_DECK[r.platform];
    const id = r.platform_product_id ?? r.nama_produk;
    if (!ch || !id || dilihat.has(`${ch}|${id}`)) continue;
    if ((hitung[ch] ?? 0) >= SKU_PILIHAN_MAKS) continue;
    dilihat.add(`${ch}|${id}`);
    hitung[ch] = (hitung[ch] ?? 0) + 1;
    out.push({
      channel: ch, id, nama: r.nama_produk ?? r.platform_product_id ?? id,
      gmv: r.gmv === null ? null : Number(r.gmv), punyaIdPlatform: r.platform_product_id !== null,
    });
  }
  return out;
}

export async function bacaDeck(sql: Queryable, actor: Actor, id: string): Promise<DeckDetail> {
  const d = await muatDeckRow(sql, id);
  const l = lingkupDari(d);
  if (!canBacaDeck(actor, l)) throw new ForbiddenError(MSG_FORBIDDEN);
  const [kiriman, isian, strategi, skuPilihan] = await Promise.all([
    kirimanDeck(sql, id), isianTerbaru(sql, id), strategiUntukDeck(sql, actor, d), skuPilihanDeck(sql, d.client_id),
  ]);
  return {
    deck: deckDari(d), kiriman, isian, bolehTulis: canTulisDeck(actor, l), bolehTerbitkan: canTerbitkanDeck(actor),
    kewajibanTanggal: strategi ? bd.kewajibanPerluTanggal(strategi) : [],
    kataKunciStrategi: kataKunciDariStrategi(strategi),
    skuPilihan,
  };
}

interface NarasiRow { revisi: number; sumber: 'mesin' | 'am'; slot: bd.NarasiSlot; ditulis_oleh: string; ditulis_pada: string }
const narasiDari = (r: NarasiRow): NarasiRevisi => ({
  revisi: r.revisi, sumber: r.sumber, slot: r.slot, ditulisOleh: r.ditulis_oleh, ditulisPada: r.ditulis_pada,
});

async function muatKirimanRow(sql: Queryable, kid: number, kunci = false): Promise<KirimanRow & { payload: bd.BrandDeckPayload }> {
  const [r] = kunci
    ? await sql<(KirimanRow & { payload: bd.BrandDeckPayload })[]>`
        select ${KOLOM_KIRIMAN(sql)}, k.payload
          from brand_deck_kiriman k join brand_deck_publikasi p on p.kiriman_id = k.id
         where k.id = ${kid}
           for update of p`
    : await sql<(KirimanRow & { payload: bd.BrandDeckPayload })[]>`
        select ${KOLOM_KIRIMAN(sql)}, k.payload
          from brand_deck_kiriman k join brand_deck_publikasi p on p.kiriman_id = k.id
         where k.id = ${kid}`;
  if (!r) throw new NotFoundError(bd.MSG_KIRIMAN_NOT_FOUND);
  return r;
}

async function narasiKiriman(sql: Queryable, kid: number, revisi?: number): Promise<NarasiRevisi | null> {
  const [r] = revisi === undefined
    ? await sql<NarasiRow[]>`
        select revisi, sumber, slot, ditulis_oleh, ditulis_pada::text as ditulis_pada
          from brand_deck_narasi where kiriman_id = ${kid} order by revisi desc limit 1`
    : await sql<NarasiRow[]>`
        select revisi, sumber, slot, ditulis_oleh, ditulis_pada::text as ditulis_pada
          from brand_deck_narasi where kiriman_id = ${kid} and revisi = ${revisi}`;
  return r ? narasiDari(r) : null;
}

export async function bacaKiriman(sql: Queryable, actor: Actor, kid: number): Promise<KirimanDetail> {
  const k = await muatKirimanRow(sql, kid);
  const d = await muatDeckRow(sql, k.deck_id);
  const l = lingkupDari(d);
  if (!canBacaDeck(actor, l)) throw new ForbiddenError(MSG_FORBIDDEN);
  const terbaru = await narasiKiriman(sql, kid);
  if (!terbaru) throw new NotFoundError(bd.MSG_KIRIMAN_NOT_FOUND);
  const terpaku = k.narasi_revisi === null ? null : await narasiKiriman(sql, kid, k.narasi_revisi);
  const konfig = await muatKonfig(sql, k.konfig_versi);
  return {
    kiriman: kirimanDari(k),
    payload: k.payload,
    narasiTerbaru: terbaru,
    narasiTerpaku: terpaku,
    qcUlang: bd.jalankanUlangQc(k.payload, terbaru.slot, konfig.nilai.qc_toleransi_pendorong),
    bolehTulis: canTulisDeck(actor, l),
    bolehTerbitkan: canTerbitkanDeck(actor),
    dibukaKlien: await dibukaKlien(sql, kid),
  };
}

/**
 * Keputusan 2026-11-26 m22-portal-penuh-dan-catat-buka — agregat log akses
 * portal (`clientPortal.logAccess(..., 'view:brand_deck', kid)`). Pemanggil sudah
 * lolos `canBacaDeck`; padanan RLS-nya `public.brand_deck_dibuka_klien`.
 */
async function dibukaKlien(sql: Queryable, kid: number): Promise<DibukaKlien | null> {
  const [r] = await sql<{ pertama: Date | null; terakhir: Date | null; jumlah: string; jumlah_kontak: string }[]>`
    select min(created_at) as pertama, max(created_at) as terakhir, count(*) as jumlah,
           count(distinct entity_id) as jumlah_kontak
      from audit_log
     where entity_type = 'client_contact' and action = 'view:brand_deck'
       and after_json ->> 'objek' = ${String(kid)}`;
  if (!r || r.pertama === null || r.terakhir === null) return null;
  return {
    pertama: new Date(r.pertama).toISOString(),
    terakhir: new Date(r.terakhir).toISOString(),
    jumlah: Number(r.jumlah),
    jumlahKontak: Number(r.jumlah_kontak),
  };
}

// ---------------------------------------------------------------------------
// Kepatuhan Brand Analysis (keputusan 2026-11-26 m22-kepatuhan-brand-analysis)
// ---------------------------------------------------------------------------

export type StatusKepatuhan = 'tepat_waktu' | 'terlambat' | 'lewat_tenggat' | 'berjalan';
export const STATUS_KEPATUHAN: readonly StatusKepatuhan[] = ['tepat_waktu', 'terlambat', 'lewat_tenggat', 'berjalan'];

export interface KewajibanDeck {
  contractId: string;
  clientId: string;
  toko: string;
  amId: string | null;
  amNama: string | null;
  siklusKe: number;
  siklusMulai: string;
  siklusAkhir: string;
  strategiAktifPada: string;
  tenggat: string;
  deckId: string | null;
  terbitPertama: string | null;
  status: StatusKepatuhan;
}

/**
 * Siapa boleh melihat daftar kepatuhan: Director/OD dan Lead Account melihat
 * semua; AM (Account staff) melihat klien yang ia pegang. Divisi lain tidak.
 * Tidak ada jalur RLS paralel: sumbernya `private.brand_deck_kewajiban_semua`,
 * yang tidak di-GRANT ke authenticated — predikat ini satu-satunya gerbang.
 */
export function canLihatKepatuhan(actor: Actor): boolean {
  return permission.canReadAll(actor) || permission.inDivision(actor, ACCOUNT);
}

function lihatSemuaKepatuhan(actor: Actor): boolean {
  return permission.canReadAll(actor) || permission.isSpv(actor, ACCOUNT);
}

export async function daftarKepatuhan(sql: Queryable, actor: Actor, now: Date = new Date()): Promise<KewajibanDeck[]> {
  if (!canLihatKepatuhan(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  const semua = lihatSemuaKepatuhan(actor);
  const rows = await sql<Record<string, unknown>[]>`
    select w.contract_id, w.client_id, w.toko, w.am_id, e.nama as am_nama, w.siklus_ke,
           w.siklus_mulai::text as siklus_mulai, w.siklus_akhir::text as siklus_akhir,
           w.strategi_aktif_pada::text as strategi_aktif_pada, w.tenggat::text as tenggat,
           w.deck_id, w.terbit_pertama, w.status
      from private.brand_deck_kewajiban_semua(${tz.dateString(now)}::date) w
      left join employees e on e.employee_id = w.am_id
     where ${semua} or w.am_id = ${actor.employeeId}
     order by (w.status = 'lewat_tenggat') desc, w.tenggat, w.toko, w.siklus_ke`;
  return rows.map((r) => ({
    contractId: r.contract_id as string,
    clientId: r.client_id as string,
    toko: r.toko as string,
    amId: (r.am_id as string | null) ?? null,
    amNama: (r.am_nama as string | null) ?? null,
    siklusKe: Number(r.siklus_ke),
    siklusMulai: r.siklus_mulai as string,
    siklusAkhir: r.siklus_akhir as string,
    strategiAktifPada: r.strategi_aktif_pada as string,
    tenggat: r.tenggat as string,
    deckId: (r.deck_id as string | null) ?? null,
    terbitPertama: r.terbit_pertama == null ? null : new Date(r.terbit_pertama as string).toISOString(),
    status: r.status as StatusKepatuhan,
  }));
}

/** Apa yang dipancarkan satu lintasan `brand_deck_tenggat_tick` (Fase 6). */
export interface TenggatTickResult {
  /** Pengingat ke AM: kewajiban berjalan dengan tenggat dalam 0..3 hari. */
  tenggatMendekat: number;
  /** Pemberitahuan ke AM + Lead Account: kewajiban lewat tenggat tanpa deck penuh terbit. */
  lewatTenggat: number;
}

/**
 * runTenggatTick menjalankan sapuan tenggat Brand Analysis harian (Fase 6,
 * katalog v28). Pekerjaannya di fungsi SQL `brand_deck_tenggat_tick` (migrasi
 * `20261231030000`) karena pg_cron memanggil SQL-nya langsung — pola
 * `kol.runKolReminderTick`. Ini jalan masuk manual / cron-eksternal atas fungsi
 * yang identik. Idempoten: sekali per (event, kontrak:siklus); `now` parameter
 * supaya tes bisa memancang hari WIB.
 */
export async function runTenggatTick(sql: Sql, now?: Date): Promise<TenggatTickResult> {
  type R = { r: { tenggat_mendekat: number; lewat_tenggat: number } };
  const rows = now === undefined
    ? await sql<R[]>`select brand_deck_tenggat_tick() as r`
    : await sql<R[]>`select brand_deck_tenggat_tick(${now}) as r`;
  return { tenggatMendekat: rows[0].r.tenggat_mendekat, lewatTenggat: rows[0].r.lewat_tenggat };
}

export interface RenderKiriman {
  html: string;
  namaBerkas: string;
  pratinjau: boolean;
}

/**
 * §2.11 — render HTML satu kiriman (`canBacaDeck`). Narasi: revisi terpaku bila
 * kiriman sudah diajukan/terbit/dicabut, revisi terbaru bila masih `[Draf]`.
 * Mode `klien` untuk kiriman yang belum `[Terbit]` selalu berpita pratinjau
 * (§2.10.2); mode `klien` tetap dirender dari `proyeksiKlien` di dalam mesin.
 */
export async function renderKiriman(sql: Queryable, actor: Actor, kid: number, mode: unknown): Promise<RenderKiriman> {
  if (mode !== 'klien' && mode !== 'internal') throw new ValidationError(bd.MSG_INCOMPLETE);
  const k = await muatKirimanRow(sql, kid);
  const d = await muatDeckRow(sql, k.deck_id);
  if (!canBacaDeck(actor, lingkupDari(d))) throw new ForbiddenError(MSG_FORBIDDEN);
  const pakaiTerpaku = k.status !== STATUS.draf && k.narasi_revisi !== null;
  const narasi = await narasiKiriman(sql, kid, pakaiTerpaku ? k.narasi_revisi! : undefined);
  if (!narasi) throw new NotFoundError(bd.MSG_KIRIMAN_NOT_FOUND);
  const pratinjau = mode === 'klien' && k.status !== STATUS.terbit;
  return {
    html: bd.renderBrandDeckHtml(k.payload, narasi.slot, mode, { pratinjau }),
    namaBerkas: bd.namaBerkasDeck(k.payload, mode, { pratinjau }).replace(/\.pdf$/, '.html'),
    pratinjau,
  };
}

// ---------------------------------------------------------------------------
// Tulis
// ---------------------------------------------------------------------------

/** §2.1.1 — siklus 90 hari = mulai + 3 bulan kalender − 1 hari. */
export function akhirSiklus(mulai: string): string {
  return tz.addDaysToDate(tz.addMonthsToDate(mulai, 3), -1);
}

/** Buat deck siklus berikutnya untuk kontrak (§2.1.1, §2.1.4). */
export async function buatDeck(sql: Sql, actor: Actor, contractIdMasuk: unknown, now: Date = new Date()): Promise<DeckDetail> {
  if (typeof contractIdMasuk !== 'string' || contractIdMasuk.trim() === '') throw new ValidationError(bd.MSG_INCOMPLETE);
  // Amandemen O57 (2026-12-11): satu Brand Deck per siklus per KLIEN — deck
  // selalu menggantung di kontrak payung, apa pun kontrak deal yang dikirim.
  const [pc] = await sql<{ p: string | null }[]>`select payung_contract_of(${contractIdMasuk}) as p`;
  const contractId: string = pc?.p ?? contractIdMasuk;
  const [ctr] = await sql<{ client_id: string; assigned_am_id: string | null; sales_pic_id: string | null }[]>`
    select ct.client_id, c.assigned_am_id, c.sales_pic_id
      from contracts ct join clients c on c.id = ct.client_id where ct.id = ${contractId}`;
  if (!ctr) throw new NotFoundError(bd.MSG_DECK_NOT_FOUND);
  if (!canTulisDeck(actor, lingkupDari(ctr))) throw new ForbiddenError(MSG_FORBIDDEN);
  const st = await strategiKontrak(sql, contractId);
  if (!st) throw new ValidationError(bd.MSG_TANPA_STRATEGI);

  const id = await withTransaction(sql, async (tx) => {
    const [akhir] = await tx<{ t: string | null }[]>`
      select max(periode_akhir)::text as t from brand_deck where contract_id = ${contractId}`;
    let mulai: string | null = null;
    if (akhir?.t) {
      mulai = tz.addDaysToDate(akhir.t, 1);
    } else {
      const [p1] = await tx<{ t: string }[]>`
        select tanggal_mulai::text as t from plan where contract_id = ${contractId} order by periode_no limit 1`;
      mulai = p1?.t ?? st.tanggalMulaiSiklus;
    }
    if (!mulai) throw new ValidationError(bd.MSG_INCOMPLETE);
    const [dupe] = await tx<{ id: string }[]>`
      select id from brand_deck where contract_id = ${contractId} and periode_mulai = ${mulai}::date`;
    if (dupe) throw new ConflictError(bd.MSG_DECK_SUDAH_ADA);

    const ex = executors(tx);
    const newId = await ex.ident.identNext('BDK', now);
    const periodeAkhir = akhirSiklus(mulai);
    await tx`
      insert into brand_deck (id, client_id, contract_id, periode_mulai, periode_akhir, created_by)
      values (${newId}, ${ctr.client_id}, ${contractId}, ${mulai}::date, ${periodeAkhir}::date, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: 'brand_deck', entityId: newId, actorEmployeeId: actor.employeeId, action: 'brand_deck.dibuat',
      beforeJson: null, afterJson: { contract_id: contractId, periode_mulai: mulai, periode_akhir: periodeAkhir },
      createdBy: actor.employeeId,
    });
    return newId;
  });
  return bacaDeck(sql, actor, id);
}

function jenisValid(j: unknown): bd.JenisKiriman {
  if (j !== 'penuh' && j !== 'evaluasi') throw new ValidationError(bd.MSG_INCOMPLETE);
  return j;
}

async function requireTulis(sql: Queryable, actor: Actor, deckId: string): Promise<DeckRow> {
  const d = await muatDeckRow(sql, deckId);
  if (!canTulisDeck(actor, lingkupDari(d))) throw new ForbiddenError(MSG_FORBIDDEN);
  return d;
}

/** Rakit tanpa simpan (§6.6 pratinjau). Tetap memakai transaksi baca supaya perakit PDT antre di satu koneksi. */
export async function pratinjauDeck(sql: Sql, actor: Actor, deckId: string, jenis: unknown, now: Date = new Date()): Promise<bd.HasilRakit> {
  const j = jenisValid(jenis);
  const d = await requireTulis(sql, actor, deckId);
  return withTransaction(sql, async (tx) => bd.rakitBrandDeck(await muatInputDeck(tx, actor, d, j, now)));
}

/** Rakit + bekukan: kiriman baru, narasi revisi 0 (mesin), publikasi `[Draf]`. */
export async function rakitKiriman(sql: Sql, actor: Actor, deckId: string, jenis: unknown, now: Date = new Date()): Promise<KirimanDetail> {
  const j = jenisValid(jenis);
  const d = await requireTulis(sql, actor, deckId);
  const kid = await withTransaction(sql, async (tx) => {
    const input = await muatInputDeck(tx, actor, d, j, now);
    const { payload, narasi } = bd.rakitBrandDeck(input);
    const [sebelum] = await tx<{ id: number }[]>`
      select id::int as id from brand_deck_kiriman where deck_id = ${deckId} and jenis = ${j} order by id desc limit 1`;
    const [k] = await tx<{ id: number }[]>`
      insert into brand_deck_kiriman
        (deck_id, jenis, strategi_id, strategi_versi_no, payload, payload_schema, mesin_versi, konfig_versi,
         tanggal_potong, qc, qc_gagal, dirakit_oleh, menggantikan_kiriman_id)
      values (${deckId}, ${j}, ${input.strategi.id}, ${input.strategi.versiNo},
              ${tx.json(payload as unknown as Parameters<TransactionSql['json']>[0])}, ${payload.schema},
              ${payload.meta.mesinVersi}, ${input.konfig.versi},
              ${tx.json(payload.meta.tanggalPotong as unknown as Parameters<TransactionSql['json']>[0])},
              ${tx.json(payload.qc as unknown as Parameters<TransactionSql['json']>[0])},
              ${bd.jumlahGagal(payload.qc)}, ${actor.employeeId}, ${sebelum?.id ?? null})
      returning id::int as id`;
    await tx`
      insert into brand_deck_narasi (kiriman_id, revisi, sumber, slot, ditulis_oleh)
      values (${k.id}, 0, 'mesin', ${tx.json(narasi)}, ${actor.employeeId})`;
    await tx`
      insert into brand_deck_publikasi (kiriman_id, status, created_by)
      values (${k.id}, ${STATUS.draf}, ${actor.employeeId})`;
    await executors(tx).audit.insertAudit({
      entityType: 'brand_deck_kiriman', entityId: String(k.id), actorEmployeeId: actor.employeeId,
      action: 'brand_deck.kiriman_dirakit', beforeJson: null,
      afterJson: { deck_id: deckId, jenis: j, strategi_id: input.strategi.id, qc_gagal: bd.jumlahGagal(payload.qc), menggantikan_kiriman_id: sebelum?.id ?? null },
      createdBy: actor.employeeId,
    });
    return k.id;
  });
  return bacaKiriman(sql, actor, kid);
}

/** §2.7 — isian append-only; nilai terbaru per (kunci, channel) yang dipakai. */
export async function tulisIsian(
  sql: Sql, actor: Actor, deckId: string, body: { kunci?: unknown; channel?: unknown; nilai?: unknown },
): Promise<IsianDeck> {
  if (typeof body.kunci !== 'string' || !(bd.KUNCI_ISIAN as readonly string[]).includes(body.kunci)) {
    throw new ValidationError(bd.MSG_ISIAN_KUNCI);
  }
  const channel = body.channel ?? null;
  if (channel !== null && channel !== 'shopee' && channel !== 'tiktok') throw new ValidationError(bd.MSG_INCOMPLETE);
  if (body.nilai === undefined || body.nilai === null) throw new ValidationError(bd.MSG_INCOMPLETE);
  const kunci = body.kunci as bd.KunciIsian;
  const perChannel = bd.ISIAN_PER_CHANNEL.includes(kunci);
  if (perChannel && channel === null) throw new ValidationError(bd.MSG_ISIAN_CHANNEL_WAJIB);
  if (!perChannel && channel !== null) throw new ValidationError(bd.MSG_ISIAN_TANPA_CHANNEL);
  const deck = await requireTulis(sql, actor, deckId);
  // Bentuk isian divalidasi SEBELUM disimpan: isian yang tidak bisa dibaca perakit
  // ditolak dengan pesan jelas, bukan disimpan lalu diabaikan (keputusan 2026-12-17).
  let kunciKewajiban: string[] | undefined;
  if (kunci === 'tanggal_kewajiban') {
    const s = await strategiUntukDeck(sql, actor, deck);
    kunciKewajiban = s ? bd.kewajibanPerluTanggal(s).map((k) => k.kunci) : [];
  }
  const hasil = bd.validasiIsian(kunci, body.nilai, { kunciKewajiban });
  if (!hasil.ok) throw new ValidationError(hasil.pesan);
  const nilai = hasil.nilai;
  return withTransaction(sql, async (tx) => {
    const [r] = await tx<{ id: number; diisi_pada: string }[]>`
      insert into brand_deck_isian (deck_id, kunci, channel, nilai, diisi_oleh)
      values (${deckId}, ${body.kunci as string}, ${channel as string | null},
              ${tx.json(nilai as Parameters<TransactionSql['json']>[0])}, ${actor.employeeId})
      returning id::int as id, diisi_pada::text as diisi_pada`;
    await executors(tx).audit.insertAudit({
      entityType: 'brand_deck', entityId: deckId, actorEmployeeId: actor.employeeId, action: 'brand_deck.isian_ditulis',
      beforeJson: null, afterJson: { isian_id: r.id, kunci: body.kunci, channel },
      createdBy: actor.employeeId,
    });
    return { id: r.id, kunci: body.kunci as bd.KunciIsian, channel: channel as bd.Channel | null, nilai, diisiOleh: actor.employeeId, diisiPada: r.diisi_pada };
  });
}

async function requireTulisKiriman(sql: Queryable, actor: Actor, kid: number, kunci: boolean): Promise<{ k: KirimanRow & { payload: bd.BrandDeckPayload }; d: DeckRow }> {
  const k = await muatKirimanRow(sql, kid, kunci);
  const d = await muatDeckRow(sql, k.deck_id);
  if (!canTulisDeck(actor, lingkupDari(d))) throw new ForbiddenError(MSG_FORBIDDEN);
  return { k, d };
}

/** Revisi narasi baru (§2.8) — hanya saat `[Draf]`; slot lengkap, dikenal, dan dalam batas panjang. */
export async function suntingNarasi(sql: Sql, actor: Actor, kid: number, slot: unknown): Promise<NarasiRevisi> {
  if (slot === null || typeof slot !== 'object' || Array.isArray(slot)) throw new ValidationError(bd.MSG_INCOMPLETE);
  const isi = slot as Record<string, unknown>;
  if (Object.values(isi).some((v) => typeof v !== 'string')) throw new ValidationError(bd.MSG_INCOMPLETE);
  return withTransaction(sql, async (tx) => {
    const { k } = await requireTulisKiriman(tx, actor, kid, true);
    if (k.status !== STATUS.draf) throw new ConflictError(bd.MSG_NARASI_BUKAN_DRAF);
    const terbaru = await narasiKiriman(tx, kid);
    const lengkap: bd.NarasiSlot = { ...(terbaru?.slot ?? {}), ...(isi as bd.NarasiSlot) };
    const salah = bd.validasiNarasi(k.payload, lengkap);
    if (salah) throw new ValidationError(salah);
    const revisi = (terbaru?.revisi ?? 0) + 1;
    const [r] = await tx<NarasiRow[]>`
      insert into brand_deck_narasi (kiriman_id, revisi, sumber, slot, ditulis_oleh)
      values (${kid}, ${revisi}, 'am', ${tx.json(lengkap)}, ${actor.employeeId})
      returning revisi, sumber, slot, ditulis_oleh, ditulis_pada::text as ditulis_pada`;
    await executors(tx).audit.insertAudit({
      entityType: 'brand_deck_narasi', entityId: `${kid}:${revisi}`, actorEmployeeId: actor.employeeId,
      action: 'brand_deck.narasi_disunting', beforeJson: { revisi: terbaru?.revisi ?? null },
      afterJson: { revisi, slot_diubah: Object.keys(isi) }, createdBy: actor.employeeId,
    });
    return narasiDari(r);
  });
}

async function transisi(tx: TransactionSql, actor: Actor, kid: number, to: StatusPublikasi): Promise<void> {
  const res = await statemachine.transition(executors(tx).sm, {
    machine: MACHINE, entityType: 'brand_deck_publikasi', table: 'brand_deck_publikasi', idColumn: 'kiriman_id',
    entityId: String(kid), to, actor,
  });
  if (!res.ok) throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
}

function alasanWajib(a: unknown): string {
  if (typeof a !== 'string' || a.trim() === '') throw new ValidationError(bd.MSG_ALASAN_WAJIB);
  return a.trim();
}

/** `[Draf]` → `[Diajukan]`: QC ulang tanpa gagal, paku narasi terbaru. */
export async function ajukan(sql: Sql, actor: Actor, kid: number): Promise<KirimanDetail> {
  await withTransaction(sql, async (tx) => {
    const { k, d } = await requireTulisKiriman(tx, actor, kid, true);
    if (k.status !== STATUS.draf) throw new ConflictError(bd.MSG_NARASI_BUKAN_DRAF);
    const terbaru = await narasiKiriman(tx, kid);
    if (!terbaru) throw new NotFoundError(bd.MSG_KIRIMAN_NOT_FOUND);
    const konfig = await muatKonfig(tx, k.konfig_versi);
    const qc = bd.jalankanUlangQc(k.payload, terbaru.slot, konfig.nilai.qc_toleransi_pendorong);
    if (bd.jumlahGagal(qc) > 0) throw new ValidationError(bd.MSG_QC_GAGAL);
    await tx`
      update brand_deck_publikasi
         set narasi_revisi = ${terbaru.revisi}, diajukan_oleh = ${actor.employeeId}, diajukan_pada = now(),
             alasan_kembali = null
       where kiriman_id = ${kid}`;
    await transisi(tx, actor, kid, STATUS.diajukan);
    await notification.emit(executors(tx).notify, {
      event: notification.EVENTS.BrandDeckDiajukan, entityType: 'brand_deck_kiriman', entityId: String(kid),
      actor: actor.employeeId, division: ACCOUNT, explicitRecipients: [],
    });
    void d;
  });
  return bacaKiriman(sql, actor, kid);
}

/** `[Diajukan]` → `[Terbit]` (Lead Account / Director). */
export async function terbitkan(sql: Sql, actor: Actor, kid: number): Promise<KirimanDetail> {
  if (!canTerbitkanDeck(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  await withTransaction(sql, async (tx) => {
    const { k, d } = await requireTulisKiriman(tx, actor, kid, true);
    await tx`
      update brand_deck_publikasi set diterbitkan_oleh = ${actor.employeeId}, diterbitkan_pada = now()
       where kiriman_id = ${kid}`;
    await transisi(tx, actor, kid, STATUS.terbit);
    const penerima = [k.diajukan_oleh, d.assigned_am_id].filter((x): x is string => typeof x === 'string' && x !== '');
    await notification.emit(executors(tx).notify, {
      event: notification.EVENTS.BrandDeckTerbit, entityType: 'brand_deck_kiriman', entityId: String(kid),
      actor: actor.employeeId, explicitRecipients: [...new Set(penerima)],
    });
  });
  return bacaKiriman(sql, actor, kid);
}

/** `[Diajukan]` → `[Draf]` dengan alasan (Lead Account / Director). */
export async function kembalikan(sql: Sql, actor: Actor, kid: number, alasan: unknown): Promise<KirimanDetail> {
  const a = alasanWajib(alasan);
  if (!canTerbitkanDeck(actor)) throw new ForbiddenError(MSG_FORBIDDEN);
  await withTransaction(sql, async (tx) => {
    const { k } = await requireTulisKiriman(tx, actor, kid, true);
    await tx`update brand_deck_publikasi set alasan_kembali = ${a} where kiriman_id = ${kid}`;
    await transisi(tx, actor, kid, STATUS.draf);
    if (k.diajukan_oleh) {
      await notification.emit(executors(tx).notify, {
        event: notification.EVENTS.BrandDeckDikembalikan, entityType: 'brand_deck_kiriman', entityId: String(kid),
        actor: actor.employeeId, explicitRecipients: [k.diajukan_oleh],
      });
    }
  });
  return bacaKiriman(sql, actor, kid);
}

/** `[Terbit]` → `[Dicabut]` dengan alasan. */
export async function cabut(sql: Sql, actor: Actor, kid: number, alasan: unknown): Promise<KirimanDetail> {
  const a = alasanWajib(alasan);
  await withTransaction(sql, async (tx) => {
    await requireTulisKiriman(tx, actor, kid, true);
    await tx`update brand_deck_publikasi set alasan_cabut = ${a} where kiriman_id = ${kid}`;
    await transisi(tx, actor, kid, STATUS.dicabut);
  });
  return bacaKiriman(sql, actor, kid);
}

/** `[Dicabut]` → `[Draf]`. */
export async function bukaKembali(sql: Sql, actor: Actor, kid: number): Promise<KirimanDetail> {
  await withTransaction(sql, async (tx) => {
    await requireTulisKiriman(tx, actor, kid, true);
    await transisi(tx, actor, kid, STATUS.draf);
  });
  return bacaKiriman(sql, actor, kid);
}
