/**
 * M22 Brand Deck — tipe payload `cdps.branddeck.v1` dan input mesin murni.
 *
 * PRD: `docs/prd/CDPS_Module22_Brand_Deck.md` §3 (payload) dan §2.5 (isi slide).
 *
 * Mesin ini MURNI: tidak membaca DB, tidak menulis apa pun. Input dimuat lapisan
 * domain (Fase 3) lalu diserahkan utuh ke `rakitBrandDeck`. Konsekuensi yang
 * disengaja: field Strategi hard-internal (A-10, D-7, F-5, F-7, H-4, J-2, J-3,
 * I-4) dan margin Interview **tidak punya tempat** di `InputStrategi` — mereka
 * tidak bisa "tidak sengaja" masuk payload karena tipenya tidak memuatnya
 * (§2.6.2).
 */
import type { PdtKuadranSku } from '../pdt/kuadran';

export const SCHEMA = 'cdps.branddeck.v1' as const;
export const MESIN_VERSI = 'branddeck-1.0.0';

/** Channel deck (K16). `tiktok` = TikTok Shop + Tokopedia, dihitung satu. */
export type Channel = 'shopee' | 'tiktok';
export const CHANNELS: readonly Channel[] = ['shopee', 'tiktok'];
export const LABEL_CHANNEL: Readonly<Record<Channel, string>> = {
  shopee: 'Shopee',
  tiktok: 'TikTok Shop dan Tokopedia',
};

export type KodeSlide =
  | 'S0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A4b' | 'A5' | 'A6' | 'T'
  | 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6' | 'C1' | 'C2';

/** Slide wajib (§3.1, QC-8). */
export const SLIDE_WAJIB: readonly KodeSlide[] = ['A1', 'B1', 'B2', 'B3', 'B5', 'C1'];

export type Satuan = 'rupiah' | 'persen' | 'rasio' | 'hitungan' | 'hari' | 'tanggal' | 'teks';
export type StatusNilai = 'terisi' | 'turunan' | 'usulan' | 'perlu_data';
export type JenisSumber = 'pdt_kiriman' | 'pdt_fakta' | 'strategi' | 'plan' | 'isian' | 'konfig' | 'rumus';
export interface Sumber { jenis: JenisSumber; ref: string }
export interface PeriodeNilai { mulai: string; selesai: string; parsial: boolean }
/**
 * `strategi:<fieldId>` mengikuti overlay Strategi yang dibekukan. Beberapa field
 * digabung dengan `+` (mis. `strategi:D-2+F-1`): nilai tampil ke klien hanya bila
 * SEMUA field itu dibagikan. Bentuk ini tetap `strategi:${string}` (§3.2).
 */
export type Vis = 'klien' | 'internal' | `strategi:${string}`;

/** §3.2 — daun data slide. Invariant: status `perlu_data` ⇔ `nilai === null` ⇔ `perluData` terisi. */
export interface Nilai {
  nilai: number | string | null;
  satuan: Satuan;
  status: StatusNilai;
  sumber: Sumber[];
  periode: PeriodeNilai | null;
  vis: Vis;
  komponen?: Record<string, number>;
  perluData?: { apa: string; dariMana: string };
}

export interface Tanda { path: string; status: 'usulan' | 'perlu_data'; pesan: string }
export type HasilQc = 'lolos' | 'peringatan' | 'gagal';
export interface QcHasil { id: string; hasil: HasilQc; field: string[]; pesan: string }

export interface BrandDeckSlide {
  kode: KodeSlide;
  channel: Channel | null;
  wajib: boolean;
  data: Record<string, unknown>;
  narasiSlot: string[];
  tanda: Tanda[];
}

export type JenisKiriman = 'penuh' | 'evaluasi';
export type ModeDeck = 'lengkap' | 'brand_baru' | 'campuran';
export interface TanggalPotongChannel { toko: string | null; iklan: string | null; affiliate: string | null }

export interface BrandDeckMeta {
  deckId: string;
  kirimanJenis: JenisKiriman;
  mode: ModeDeck;
  strukturVarian: string[];
  klien: { clientId: string; namaBrand: string; toko: string };
  kontrakId: string;
  strategi: { id: string; versiNo: number; status: string; disetujuiPada: string | null };
  planIds: (string | null)[];
  channel: Channel[];
  periode: { mulai: string; akhir: string };
  bulan: { baseline: string; tigaBulan: string[]; berjalan: string | null };
  tanggalPotong: Partial<Record<Channel, TanggalPotongChannel>>;
  sumberPdt: Partial<Record<Channel, Record<string, string>>>;
  visibilitasStrategi: Record<string, 'Bagikan ke Klien' | 'Internal Saja'>;
  konfigVersi: number;
  mesinVersi: string;
  dirakitPada: string;
}

export interface BrandDeckPayload {
  schema: typeof SCHEMA;
  meta: BrandDeckMeta;
  slides: BrandDeckSlide[];
  qc: QcHasil[];
}

/** Revisi narasi: objek lengkap `{namaSlot: teks}` (§2.8). */
export type NarasiSlot = Record<string, string>;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** Kunci sumber penjualan (§2.5 A2). Shopee: ads/affiliate/meta_cpas/shopee_video; TikTok: live/video/kartu_produk. */
export type KanalPenjualan = 'shopee_ads' | 'affiliate' | 'meta_cpas' | 'shopee_video' | 'live' | 'video' | 'kartu_produk';

export interface InputSkuBulan {
  skuId: string;
  platformProductId: string | null;
  nama: string;
  gmv: number | null;
  pengunjung: number | null;
  pesanan: number | null;
  /**
   * CVR SKU PERSIS seperti tabel produk Laporan PDT (`produk.top[].cvr`): Shopee =
   * pesanan dibuat ÷ pengunjung produk; TikTok = `ctor` export bila ada, selain itu
   * pesanan SKU ÷ klik.
   */
  cvr: number | null;
  /** Kuadran TERSIMPAN (`pdt_fact_sku_period.kuadran`) — K13, mesin tidak menghitung ulang. */
  kuadran: PdtKuadranSku | null;
  /** Iklan `tujuan='lower'` dikelompokkan per produk. */
  biayaIklan: number | null;
  penjualanIklan: number | null;
}

/** Iklan dashboard (`tujuan='lower'`) satu bulan. TikTok: `penjualan` = pendapatan kotor. */
export interface InputIklanBulan {
  biaya: number | null;
  penjualan: number | null;
  klik: number | null;
  tayangan: number | null;
  pesanan: number | null;
}

/** Angka PDT satu channel satu bulan (§2.4). Bulan berjalan = parsial. */
export interface InputBulan {
  bulan: string; // YYYY-MM
  sumber: Sumber; // pdt_kiriman:<id> atau pdt_fakta:<batch>
  /** `harian.hariTerisi` — pembagi rata-rata harian toko (§2.3.3). */
  hariData: number;
  /** Shopee `siap_dikirim`; TikTok = `net` kotor `kanal='tiktok'` (TikTok Shop saja). */
  gmv: number | null;
  /** Channel `tiktok` saja: GMV `kanal='tokopedia'`. */
  gmvTokopedia: number | null;
  /** Channel `tiktok` saja: pengunjung/pesanan Tokopedia (Analitik Toko); null bila tidak dipanen. */
  pengunjungTokopedia: number | null;
  pesananTokopedia: number | null;
  pengunjung: number | null;
  pesanan: number | null;
  pembeli: number | null;
  pembeliBaru: number | null;
  /**
   * CVR toko PERSIS seperti Laporan PDT (`kpi.cvr` = pembeli ÷ pengunjung, decision
   * 2026-11-11, dibulatkan `persen5`). Kolom platform `cr` ("Tingkat Konversi
   * Pesanan") tidak dipakai Laporan PDT, jadi juga tidak dipakai deck.
   */
  cvr: number | null;
  /** Shopee: omzet AMS blok `afiliasi`; TikTok: GMV affiliate PDT. */
  gmvAffiliate: number | null;
  /** GMV per creator (`pdt_fact_creator_period`) — rumus 13. */
  creatorGmv: number[] | null;
  iklan: InputIklanBulan | null;
  kanal: Partial<Record<KanalPenjualan, number | null>>;
  metaCpas: { biaya: number | null; penjualan: number | null } | null;
  sku: InputSkuBulan[];
}

export interface InputUsulanPdt {
  aksi: string;
  divisiTujuan: string;
  satuan: string;
  targetNilai: number | null;
  nilaiSekarang: number | null;
}

export interface InputChannel {
  channel: Channel;
  /** OA-7: ada batch PDT `verified` dalam 120 hari terakhir. */
  adaBatchVerified120: boolean;
  /** QC-10: batch acuan terbaru berstatus `verified`. */
  batchTerbaruVerified: boolean;
  /**
   * Tanggal terakhir yang DICAKUP angka bulan berjalan per sumber. Pemuat domain
   * memotong semua sumber satu channel ke tanggal terakhir yang sama sebelum
   * menyerahkan input (keputusan 2026-11-26 `m22-tanggal-potong-seragam`);
   * tanggal yang masih berbeda ditolak QC-2.
   */
  tanggalPotong: TanggalPotongChannel;
  /** Tiga bulan penuh + bulan berjalan (bila ada), urutan bebas. */
  bulan: InputBulan[];
  usulanPdt: InputUsulanPdt[];
}

/** Label channel Strategi (`ck_strch_channel`) yang dipakai deck. */
export type ChannelStrategi = 'Shopee' | 'TikTok Shop' | 'Tokopedia';

export interface InputStrategiChannel {
  channel: ChannelStrategi;
  status: 'Eksisting' | 'Belum Aktif';
  /** B-3.3 — margin per SKU; dicocokkan nama (OA-9). Selalu `vis='internal'` (K2). */
  topSku: { nama: string; marginPersen: number | null }[];
  /** B-9.1 diperluas K6. */
  kompetitor: {
    nama: string;
    hargaSebanding: number | null;
    isiKemasan: number | null;
    satuan: string | null;
    rating: number | null;
    terjualPerBulan: number | null;
    aktivitas: string[];
    tanggalPengamatan: string | null;
  }[];
  ratingToko: number | null;
  /** B-5.4 */
  topKeyword: string[];
  /** B-9.3 */
  celahKompetitor: string | null;
}

export type MetrikTarget =
  | 'gmv' | 'pengunjung' | 'cr' | 'aov' | 'roas_min' | 'acos_maks'
  | 'sku_winner' | 'affiliate_aktif' | 'jam_live' | 'jumlah_video';

export interface InputStrategi {
  id: string;
  versiNo: number;
  status: string;
  disetujuiPada: string | null;
  namaBrand: string | null; // A-1
  kategoriUtama: string | null; // A-1
  marginKotorPersen: number | null; // A-3 (pecahan)
  usp: string[]; // A-5
  pantanganKlien: string[]; // A-11
  slaKlienJam: number | null; // A-13
  asetDariKlien: string[]; // A-14
  definisiBerhasil: { d30: string | null; d60: string | null; d90: string | null }; // D-5
  growthThesis: string | null; // E-1
  urutanEksekusiAlasan: string | null; // E-13
  reviewKlienFrekuensi: string | null; // G-3
  reviewKlienFormat: string | null; // G-3
  /** Overlay `STRG_FIELD_VISIBILITY` saat merakit — dibekukan ke `meta.visibilitasStrategi`. */
  visibilitas: Record<string, 'Bagikan ke Klien' | 'Internal Saja'>;
  channel: InputStrategiChannel[];
  diagnosa: { channel: ChannelStrategi; bottleneck: string; alasan: string | null }[]; // C-1
  quickWin: { aksi: string; picDivisi: string | null; dampak: string | null }[]; // C-5
  prasyarat: { item: string; deadline: string | null; picKlien: string | null }[]; // C-7
  /** D-2; `nilaiFloor` (D-1) ikut dimuat tapi selalu internal (K3). */
  target: { channel: ChannelStrategi; monthIndex: number; metrik: MetrikTarget; nilaiStretch: number; nilaiFloor: number | null }[];
  assumption: { teks: string }[]; // D-8
  pillar: { channel: ChannelStrategi | null; jenis: string; aksi: string; target: string | null; urutan: number }[]; // E-3 / E-11
  ketergantungan: { id: string; item: string; kapan: string | null }[]; // E-12
  resource: { channel: ChannelStrategi | null; jenis: 'budget_iklan' | 'konten' | 'kol' | 'live_vendor'; jumlah: number | null; satuan: string | null; nilai: number | null }[]; // F-1..F-4
  fase: { urutan: number; nama: string; kriteriaLulus: string | null }[]; // G-1
  tanggalBesar: { tanggal: string; nama: string }[]; // G-2
  risk: { channel: ChannelStrategi | null; risiko: string; pic: string | null; mitigasi: string | null; kemungkinan: number; urutan: number }[]; // H-1
}

export interface InputPlan {
  periode: 1 | 2 | 3;
  id: string;
  status: string;
  mulai: string;
  selesai: string;
  baris: {
    id: number;
    channel: ChannelStrategi | null;
    aksi: string;
    prioritas: string; // 'Wajib' | 'Penting' | 'Kalau Sempat'
    visibilitas: 'Bagikan ke Klien' | 'Internal Saja';
    divisiPic: string;
    mingguSasaran: number[];
  }[];
  /** `plan_target.nilai_dipakai` metrik gmv (Plan Aktif saja). */
  targetGmv: Partial<Record<Channel, number>>;
}

/** Isian deck (§2.7). Hanya nilai TERBARU per (kunci, channel) yang diserahkan. */
export type KunciIsian =
  | 'persona' | 'lini_produk' | 'kutipan_ulasan' | 'pesan_utama' | 'klaim_boleh' | 'klaim_tidak_boleh'
  | 'listing_grup' | 'posisi_gmv_kategori' | 'volume_kata_kunci' | 'tindakan_b6' | 'langkah_berikutnya'
  | 'tanggal_kewajiban' | 'wawasan_penjualan_iklan' | 'wawasan_affiliate';
export const KUNCI_ISIAN: readonly KunciIsian[] = [
  'persona', 'lini_produk', 'kutipan_ulasan', 'pesan_utama', 'klaim_boleh', 'klaim_tidak_boleh',
  'listing_grup', 'posisi_gmv_kategori', 'volume_kata_kunci', 'tindakan_b6', 'langkah_berikutnya',
  'tanggal_kewajiban', 'wawasan_penjualan_iklan', 'wawasan_affiliate',
];
export interface InputIsian { id: number; kunci: KunciIsian; channel: Channel | null; nilai: unknown }

export interface KonfigDeck {
  status_aman: number;
  status_berisiko: number;
  pertumbuhan_dasar: number;
  pertumbuhan_target_usulan: number;
  qc_toleransi_pendorong: number;
  qc_umur_data_maks_hari: number;
  qc_stok_kontribusi_min: number;
  peran_pahlawan_min: number;
  peran_pahlawan_maks: number;
  a3_sku_maks: number;
  kategori_wajib_klaim: string[];
}

export interface BrandDeckInput {
  deckId: string;
  jenis: JenisKiriman;
  klien: { clientId: string; toko: string };
  kontrakId: string;
  periode: { mulai: string; akhir: string };
  /** ISO timestamp WIB. Satu-satunya bagian payload yang boleh berbeda antar rakit ulang (§6.8.4). */
  dirakitPada: string;
  /** Channel aktif dari `client_platforms` (K16), urut tampil. */
  channel: Channel[];
  pdt: Partial<Record<Channel, InputChannel>>;
  strategi: InputStrategi;
  /** Plan periode 1..3; `null` bila belum ada. */
  plan: (InputPlan | null)[];
  isian: InputIsian[];
  konfig: { versi: number; nilai: KonfigDeck };
}

export interface HasilRakit {
  payload: BrandDeckPayload;
  /** Narasi revisi 0 (`sumber='mesin'`). */
  narasi: NarasiSlot;
}
