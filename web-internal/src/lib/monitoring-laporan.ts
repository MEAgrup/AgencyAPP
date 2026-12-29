/**
 * Monitoring Laporan Klien (2026-12-29) — tipe respons
 * `GET /api/v1/account/monitoring-laporan` dan aturan tampilannya.
 * Tanpa import `lib/api` supaya bisa diuji vitest.
 */
import { pdtLaporanHref } from './pdt-deeplink';

export interface DokumenMonitoring {
  id: string;
  periode_mulai: string;
  periode_selesai: string;
  selesai_pada: string;
  lite: boolean;
}

export interface BarisMonitoring {
  client_id: string;
  client_platform_id: number;
  klien_nama: string;
  platform: string;
  toko_penanda: string | null;
  layanan: string[];
  am_nama: string | null;
  sales_nama: string | null;
  advertiser_nama: string[];
  boleh_buka_laporan: boolean;
  weekly_report: DokumenMonitoring[];
  monthly_report: DokumenMonitoring[];
  onboarding_deck: DokumenMonitoring[];
  weekly_deck: DokumenMonitoring[];
  monthly_deck: DokumenMonitoring[];
}

export type KolomMonitoring = 'weekly_report' | 'monthly_report' | 'onboarding_deck' | 'weekly_deck' | 'monthly_deck';

export const KOLOM: Record<KolomMonitoring, { kolom: string; judul: string; periode: string; mingguan: boolean; pdt: boolean }> = {
  weekly_report: { kolom: 'Updated Weekly Report', judul: 'Weekly Report', periode: 'Periode minggu', mingguan: true, pdt: true },
  monthly_report: { kolom: 'Updated Monthly Report', judul: 'Monthly Report', periode: 'Periode bulan', mingguan: false, pdt: true },
  onboarding_deck: { kolom: 'Onboarding Deck', judul: 'Onboarding Deck', periode: 'Periode onboarding', mingguan: false, pdt: false },
  weekly_deck: { kolom: 'Weekly Deck', judul: 'Weekly Deck', periode: 'Periode weekly', mingguan: true, pdt: false },
  monthly_deck: { kolom: 'Monthly Deck', judul: 'Monthly Deck', periode: 'Periode bulan', mingguan: false, pdt: false },
};

export function saringKlien(rows: readonly BarisMonitoring[], cari: string): BarisMonitoring[] {
  const q = cari.trim().toLowerCase();
  return q === '' ? [...rows] : rows.filter((r) => r.klien_nama.toLowerCase().includes(q));
}

export function labelToko(r: Pick<BarisMonitoring, 'platform' | 'toko_penanda'>): string {
  return r.toko_penanda ? `${r.platform} (${r.toko_penanda})` : r.platform;
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const pecah = (ymd: string) => ymd.split('-').map(Number);

/** "21–27 Des 2026" untuk minggu, "November 2026" untuk bulan. */
export function labelPeriode(d: Pick<DokumenMonitoring, 'periode_mulai' | 'periode_selesai'>, mingguan: boolean): string {
  const [y1, m1, d1] = pecah(d.periode_mulai);
  if (!mingguan) return `${BULAN_PANJANG[m1 - 1]} ${y1}`;
  const [y2, m2, d2] = pecah(d.periode_selesai);
  const awal = y1 !== y2 ? `${d1} ${BULAN[m1 - 1]} ${y1}` : m1 !== m2 ? `${d1} ${BULAN[m1 - 1]}` : String(d1);
  return `${awal}–${d2} ${BULAN[m2 - 1]} ${y2}`;
}

/** Tanggal + jam dalam WIB (UTC+7). */
export function labelWaktuWib(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  const w = new Date(ms + 7 * 3_600_000);
  const dua = (n: number) => String(n).padStart(2, '0');
  return `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]} ${w.getUTCFullYear()}, ${dua(w.getUTCHours())}.${dua(w.getUTCMinutes())} WIB`;
}

/** Tujuan "Lihat detail"; `null` bila aktor tidak boleh membuka Laporan PDT. */
export function hrefDetail(r: BarisMonitoring, k: KolomMonitoring, d: DokumenMonitoring): string | null {
  if (!KOLOM[k].pdt) return `/account/master-deck/${encodeURIComponent(d.id)}`;
  if (!r.boleh_buka_laporan) return null;
  return pdtLaporanHref(r.client_id, r.client_platform_id, d.periode_mulai, KOLOM[k].mingguan ? 'mingguan' : 'bulanan');
}
