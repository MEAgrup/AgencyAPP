/**
 * M23 Master Deck AM — bentuk SUMBER data yang dimuat lapisan domain lalu
 * dipetakan `isiDariSumber` ke isi deck. Murni tipe.
 *
 * Angka toko datang dari payload Laporan PDT apa adanya (basis GMV dan definisi
 * CVR mengikuti Laporan PDT — deck tidak menghitung agregasi tandingan).
 * Laporan `weekly` adalah laporan PDT MINGGUAN: hanya KPI, tren harian, dan
 * total kanal; iklan / LIVE / afiliasi / produk selalu `null` di sana karena
 * faktanya disimpan per bulan (PDT-MINGGUAN) — bagian itu tampil `[perlu data]`.
 */
import type { PdtLaporanShopee, PdtLaporanTiktok } from '../pdt/laporan';
import type { ModeDeck } from './types';

export type LaporanPdt = PdtLaporanTiktok | PdtLaporanShopee;

/** Satu titik tren (satu bulan atau satu minggu), urut lama → baru. */
export interface TitikTren {
  /** Label sumbu: `Nov` (bulanan) atau `17/11` (mingguan, tanggal Senin). */
  label: string;
  gmv: number | null;
  biayaIklan: number | null;
  roi: number | null;
  gmvLivePerJam: number | null;
}

export interface StrategiRingkas {
  kategori: string | null;
  usp: string[];
  pantangan: string[];
  reviewFrekuensi: string | null;
  ratingToko: number | null;
  kompetitor: { nama: string; harga: number | null; rating: number | null; terjualPerBulan: number | null; aktivitas: string[] }[];
  kataKunci: string[];
  quickWin: string[];
  pilar: string[];
  fase: string[];
  /** `kemungkinan` 1 (rendah) – 3 (tinggi). */
  risiko: { risiko: string; mitigasi: string | null; kemungkinan: number }[];
  kontenPerBulan: number | null;
  kolPerBulan: number | null;
  budgetIklanPerBulan: number | null;
  tanggalBesar: { tanggal: string; nama: string }[];
  /**
   * Margin per SKU unggulan dari Interview & Riset Awal (Strategi B-3.3, pecahan
   * 0–1; `null` = AM belum mengisi). SKU di daftar ini adalah SKU TERLARIS toko.
   */
  skuMargin: { nama: string; margin: number | null }[];
  /** Margin kotor brand (Strategi A-3, pecahan) — ambang "margin tinggi" di slide 09. */
  marginKotor: number | null;
}

/**
 * Fakta yang dibaca domain LANGSUNG dari tabel PDT (bukan dari payload Laporan
 * PDT) karena Laporan tidak membawanya. `null` per bidang = tidak ada datanya.
 */
export interface FaktaTambahan {
  /**
   * Video periode deck dengan penjualan tertinggi — toko DAN afiliasi digabung,
   * GMV terbesar dulu, maksimum 5 (arahan pemilik 2026-12-19). Hanya bulanan:
   * `pdt_fact_content` disimpan per bulan. `judul` terisi sejak parser PDT versi 11.
   */
  videoTop: { handle: string | null; gmv: number; vv: number | null; akunToko: boolean; judul?: string | null }[];
  /** Median tayangan video akun toko pada periode deck. */
  medianVvToko: number | null;
  /** Shopee: Σ "Pesanan Dibuat" tingkat toko pada periode deck = langkah Checkout. */
  checkout: number | null;
  /**
   * Shopee, bulanan — Σ lintas produk dari ekspor produk (parser PDT versi 11,
   * arahan pemilik 2026-12-19): `impresi` = "Produk Unik Dilihat", `klik` =
   * "Produk Unik Diklik", `atc` = "Pengunjung Produk (Menambahkan Produk ke
   * Keranjang)". Dijumlah PER PRODUK: orang yang melihat dua produk terhitung
   * dua kali — ini angka funnel produk, bukan pengunjung unik toko.
   */
  funnelProduk?: { impresi: number | null; klik: number | null; atc: number | null } | null;
  /**
   * Video AKUN TOKO periode deck yang tayangannya terbanyak tetapi tanpa
   * penjualan, terbanyak dulu — bahan "Perlu dievaluasi" di L4 (kartunya hanya
   * muat satu, jadi domain memuat satu).
   */
  videoEvaluasi?: { judul: string | null; vv: number }[];
  /**
   * LIVE periode deck, toko + afiliasi (cakupan yang sama dengan GMV LIVE Laporan
   * PDT). `ctor` = Σ pesanan dibayar ÷ Σ klik produk; `slot` = `slotLiveTerbaik`.
   */
  live?: { ctor: number | null; slot: SlotLive | null } | null;
  /** Σ pengembalian dana periode deck dan periode sebelumnya (`pdt_fact_shop_daily.refund`). */
  refund?: { kini: number | null; lalu: number | null } | null;
  /**
   * Kreator afiliasi yang baru pertama kali muncul di data afiliasi toko pada
   * periode deck. `null` bila toko belum punya data afiliasi periode sebelumnya
   * (tidak bisa dibedakan baru vs lama).
   */
  afiliatorBaru?: number | null;
}

/** Blok jam mulai LIVE dengan GMV per jam tertinggi — lihat `slotLiveTerbaik`. */
export interface SlotLive {
  /** Jam mulai blok, WIB (0, 3, 6, … 21). Blok berakhir 3 jam kemudian. */
  mulaiJam: number;
  gmvPerJam: number;
  sesi: number;
}

/** Satu bulan untuk tabel Lite, urut lama → baru. Angka toko/iklan dari Laporan PDT bulan itu. */
export interface BulanLite {
  /** `YYYY-MM-01`. */
  awal: string;
  /** `null` = tidak ada data terverifikasi bulan itu. */
  laporan: LaporanPdt | null;
  refund: number | null;
  /** Σ pesanan dibatalkan dan penyebutnya (`pdt_fact_shop_daily`). */
  batal: number | null;
  penyebutBatal: number | null;
  /** Σ seluruh kampanye (tanpa Meta CPAS), dan jumlah produk berbeda yang diiklankan. */
  klikIklan: number | null;
  tayanganIklan: number | null;
  produkIklan: number | null;
}

/** Satu produk toko, GMV tiga bulan terbesar dulu. */
export interface ProdukLite {
  nama: string;
  /** Unit terjual tiga bulan terakhir, lama → baru; `null` = tidak ada baris bulan itu. */
  unit: (number | null)[];
  gmv: number | null;
  gmvLalu: number | null;
  /** Bulan data acuan: pengunjung halaman produk (Shopee) / klik produk (TikTok). */
  pengunjung: number | null;
  pesanan: number | null;
}

/** Fakta SPK/layanan yang boleh dilihat tim Account: tanpa harga, tanpa identitas penanda tangan. */
export interface SpkLite {
  layanan: string[];
  /** Nomor SPK draft kontrak berstatus `[Final]`. */
  nomorSpk: string | null;
}

export interface SumberLite {
  bulan: BulanLite[];
  produk: ProdukLite[];
  spk: SpkLite;
}

export interface SumberDeck {
  mode: ModeDeck;
  platform: 'tiktok' | 'shopee';
  klien: {
    nama: string;
    am: string | null;
    /** `TikTok Shop` / `Shopee` — toko yang datanya dipakai deck ini. */
    platformLabel: string;
    /** Semua platform aktif klien (untuk profil "Kanal aktif"). */
    kanalAktif: string[];
  };
  periode: { mulai: string; selesai: string };
  /** Laporan PDT periode deck. `null` = tidak ada batch terverifikasi untuk periode ini. */
  laporan: LaporanPdt | null;
  /** Laporan PDT periode SEBELUMNYA (bulan lalu / minggu lalu) — acuan perbandingan. */
  pembanding: LaporanPdt | null;
  /** Tren, termasuk periode deck sebagai titik terakhir. */
  tren: TitikTren[];
  strategi: StrategiRingkas | null;
  /** Lama kontrak dalam bulan (dibulatkan), bila tanggal mulai & selesai kontrak ada. */
  kontrakBulan: number | null;
  /** Fakta di luar payload Laporan PDT. Tidak diisi = diperlakukan kosong. */
  tambahan?: FaktaTambahan | null;
  /** Hanya mode `lite`. */
  lite?: SumberLite | null;
}
