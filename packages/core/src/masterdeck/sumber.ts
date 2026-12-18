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
}
