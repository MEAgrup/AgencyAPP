/**
 * Kewajiban Laporan PDT per layanan (PDT-WAJIB-STRG, keputusan pemilik
 * 2026-12-23 — docs/decisions/2026-12-23-laporan-pdt-wajib-jasa-strg.md).
 *
 * Aturannya satu kalimat: layanan yang DIBUAT sejak `PDT_WAJIB_SEJAK` dan
 * memakai Strategi (STRG-) wajib punya Laporan PDT bulanan yang TERBIT ke klien
 * untuk setiap bulan ia dikerjakan; layanan tanpa STRG tidak wajib.
 *
 * - "Memakai STRG" = `effectiveGate` (override > keputusan AM > tier katalog),
 *   predikat yang SAMA dengan `guardBriefCreation`. Layanan yang dibebaskan dari
 *   Strategi oleh SPV/Director otomatis bebas laporan.
 * - Bulan dikerjakan diturunkan dari transisi status di audit log (aturan rumah
 *   #3/#4): bulan yang seluruhnya `[On Hold]` tidak ditagih.
 * - Laporan melekat ke TOKO, bukan layanan: dua layanan di toko dan bulan yang
 *   sama dipenuhi oleh satu laporan.
 *
 * Nol tabel dan nol kolom baru — semuanya dihitung ulang setiap dibaca, jadi
 * mencabut laporan (`[Dicabut]`) langsung memunculkan kembali kewajibannya.
 */
import { permission, tz } from '@cdps/core';
import type { Queryable } from '@cdps/db';
import { ForbiddenError, NotFoundError } from './account';
import { withLeadTeam } from './leadteam';
import { canBacaLaporanPdt } from './pdt';
import { effectiveGate, type GateDecision, type PlanTier } from './plangate_rules';

type Actor = permission.Actor;

/** Hari pertama (WIB) aturan berlaku; layanan yang dibuat sebelumnya tidak ditagih. */
export const PDT_WAJIB_SEJAK = '2026-12-23';
/** Laporan bulan N paling lambat terbit tanggal ini di bulan N+1. */
export const PDT_WAJIB_TENGGAT_TANGGAL = 5;

export const MSG_LAYANAN_TIDAK_ADA = '[layanan tidak ditemukan]';
export const MSG_WAJIB_FORBIDDEN = '[anda tidak memiliki akses ke laporan PDT layanan ini]';

const ACCOUNT_DIVISION = 'Account';
/** Platform toko yang punya modul PDT (PDT-22) — cermin `platformKeVokabPdt`. */
const PLATFORM_PDT: readonly string[] = ['Shopee', 'TikTok Shop'];

/**
 * Status saat layanan sungguh dikerjakan. `[Closure Requested]` sengaja di luar:
 * lama menunggu keputusan Director tidak boleh melahirkan tagihan bulan baru.
 */
const STATUS_DIKERJAKAN: ReadonlySet<string> = new Set([
  '[In Execution]', '[Hold Requested]', '[Void Requested]',
]);

export type AlasanKebutuhan =
  | 'pakai_strg' | 'tanpa_strg' | 'belum_ditentukan' | 'sebelum_aturan' | 'tagihan_komisi' | 'dibatalkan';

/** Status laporan satu toko pada satu bulan, dari sudut pandang KLIEN. */
export type StatusLaporanWajib = 'belum_dibuat' | 'draf' | 'dicabut' | 'terbit';

export interface LaporanWajib {
  clientPlatformId: number;
  platform: string;
  /** Awal bulan, `YYYY-MM-01`. */
  periode: string;
  tenggat: string;
  /** Bulannya belum selesai (WIB) — belum ditagih. */
  berjalan: boolean;
  status: StatusLaporanWajib;
  terlambat: boolean;
}

export interface KewajibanLayanan {
  serviceId: string;
  serviceName: string;
  clientId: string;
  toko: string;
  ownerAm: string | null;
  ownerAmNama: string;
  wajib: boolean;
  alasan: AlasanKebutuhan;
  /** Wajib, tetapi klien belum punya toko Shopee/TikTok Shop aktif untuk layanan ini. */
  tanpaToko: boolean;
  laporan: LaporanWajib[];
}

/** Satu laporan yang harus dibuat — sudah digabung lintas layanan di toko + bulan yang sama. */
export interface TagihanLaporan extends LaporanWajib {
  clientId: string;
  toko: string;
  ownerAm: string | null;
  ownerAmNama: string;
  layanan: string[];
}

// ---------------------------------------------------------------------------
// Aturan murni
// ---------------------------------------------------------------------------

export function kebutuhanLaporanPdt(input: {
  dibuatPada: Date;
  status: string;
  tier: PlanTier;
  override: boolean | null;
  keputusanAm: GateDecision | null;
  tagihanKomisi: boolean;
}): { wajib: boolean; alasan: AlasanKebutuhan } {
  if (input.status.startsWith('[Cancelled')) return { wajib: false, alasan: 'dibatalkan' };
  if (input.tagihanKomisi) return { wajib: false, alasan: 'tagihan_komisi' };
  const gate = effectiveGate(input);
  if (gate.perluPenentuan) return { wajib: false, alasan: 'belum_ditentukan' };
  if (!gate.requiresPlan) return { wajib: false, alasan: 'tanpa_strg' };
  if (tz.dateString(input.dibuatPada) < PDT_WAJIB_SEJAK) return { wajib: false, alasan: 'sebelum_aturan' };
  return { wajib: true, alasan: 'pakai_strg' };
}

const awalBulan = (t: Date): string => `${tz.dateString(t).slice(0, 7)}-01`;

/** Bulan (WIB, `YYYY-MM-01`) yang bersinggungan dengan masa layanan dikerjakan. `transisi` urut waktu. */
export function bulanDikerjakan(transisi: readonly { status: string; pada: Date }[], now: Date): string[] {
  const bulan = new Set<string>();
  transisi.forEach((t, i) => {
    if (!STATUS_DIKERJAKAN.has(t.status)) return;
    const akhir = awalBulan(transisi[i + 1]?.pada ?? now);
    for (let b = awalBulan(t.pada); b <= akhir; b = tz.addMonthsToDate(b, 1)) bulan.add(b);
  });
  return [...bulan].sort();
}

/** Tenggat terbit laporan bulan `periode`: tanggal 5 bulan berikutnya. */
export function tenggatLaporan(periode: string): string {
  return tz.addDaysToDate(tz.addMonthsToDate(periode, 1), PDT_WAJIB_TENGGAT_TANGGAL - 1);
}

/**
 * Laporan yang masih menahan penutupan layanan: setiap bulan SELESAI yang belum
 * terbit. Layanan yang belum melewati satu bulan penuh tetap wajib punya minimal
 * satu laporan, jadi bulan berjalannya yang ditagih.
 */
export function penahanTutup(k: Pick<KewajibanLayanan, 'wajib' | 'laporan'>): LaporanWajib[] {
  if (!k.wajib) return [];
  const selesai = k.laporan.filter((l) => !l.berjalan);
  return (selesai.length > 0 ? selesai : k.laporan).filter((l) => l.status !== 'terbit');
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function msgTutupTertahan(l: readonly LaporanWajib[]): string {
  const daftar = l.map((x) => `${x.platform} ${BULAN[Number(x.periode.slice(5, 7)) - 1]} ${x.periode.slice(0, 4)}`);
  return `[layanan belum bisa ditutup — Laporan PDT wajib belum terbit: ${daftar.join(', ')}]`;
}

// ---------------------------------------------------------------------------
// Pembaca
// ---------------------------------------------------------------------------

interface LayananDbRow {
  id: string; name: string; status: string; created_at: Date; client_id: string; toko: string;
  master_service_id: string; plan_tier: string; requires_strategy_plan_override: boolean | null;
  keputusan_am: string | null; tagihan_komisi: boolean;
  assigned_am_id: string | null; am_nama: string | null; sales_pic_id: string | null;
}
type LayananTermuat = KewajibanLayanan & { salesPic: string | null };

/**
 * Memuat kewajiban satu layanan (`serviceId`) atau semua layanan sejak aturan
 * berlaku. Butuh koneksi service-role: RLS akan menyembunyikan baris publikasi
 * dan membuat laporan yang sudah terbit terbaca "belum dibuat".
 */
async function muatKewajiban(sql: Queryable, serviceId: string | null, now: Date): Promise<LayananTermuat[]> {
  const layanan = await sql<LayananDbRow[]>`
    select sv.id, sv.name, sv.status, sv.created_at, sv.client_id, c.toko, sv.master_service_id,
           sv.plan_tier, sv.requires_strategy_plan_override, g.keputusan_am, sv.tagihan_komisi,
           c.assigned_am_id, private.employee_display_name(c.assigned_am_id) as am_nama, c.sales_pic_id
      from services sv
      join clients c on c.id = sv.client_id
      left join service_plan_gate g on g.service_id = sv.id
     where ${serviceId === null
    ? sql`(sv.created_at at time zone 'Asia/Jakarta')::date >= ${PDT_WAJIB_SEJAK}::date`
    : sql`sv.id = ${serviceId}`}
     order by sv.id`;

  const dasar = layanan.map((r) => ({
    r,
    ...kebutuhanLaporanPdt({
      dibuatPada: r.created_at,
      status: r.status,
      tier: r.plan_tier as PlanTier,
      override: r.requires_strategy_plan_override,
      keputusanAm: r.keputusan_am as GateDecision | null,
      tagihanKomisi: r.tagihan_komisi,
    }),
  }));
  const wajib = dasar.filter((d) => d.wajib);
  const ids = wajib.map((d) => d.r.id);
  const clientIds = [...new Set(wajib.map((d) => d.r.client_id))];

  const transisi = ids.length === 0 ? [] : await sql<{ entity_id: string; status: string; created_at: Date }[]>`
    select entity_id, after_json->>'status' as status, created_at
      from audit_log
     where entity_type = 'service' and entity_id = any(${ids}) and action like 'transition:%'
     order by created_at, id`;
  const toko = clientIds.length === 0 ? [] : await sql<{ id: string; client_id: string; platform: string; created_at: Date }[]>`
    select id, client_id, platform, created_at
      from client_platforms
     where client_id = any(${clientIds}) and active and platform = any(${[...PLATFORM_PDT]})
     order by id`;
  // Platform yang dibeli, dari versi proposal terakhir deal yang menang. Layanan
  // tanpa jejak di sana (perpanjangan, bridge) memakai semua toko aktif klien.
  const dibeli = clientIds.length === 0 ? [] : await sql<{ client_id: string; master_service_id: string; platform: string }[]>`
    select distinct c.id as client_id, l.master_service_id, l.platform
      from clients c
      join negotiation_proposals np on np.attempt_id = c.winning_attempt_id
       and np.version_no = (select max(x.version_no) from negotiation_proposals x where x.attempt_id = c.winning_attempt_id)
      join negotiation_proposal_lines l on l.proposal_id = np.id
     where c.id = any(${clientIds}) and coalesce(l.platform, '') <> ''`;
  const tokoIds = toko.map((t) => Number(t.id));
  const publikasi = tokoIds.length === 0 ? [] : await sql<{ client_platform_id: string; periode: string; status: string }[]>`
    select k.client_platform_id, to_char(k.periode_mulai, 'YYYY-MM-DD') as periode, coalesce(p.status, '[Draf]') as status
      from pdt_laporan_kiriman k
      left join pdt_laporan_publikasi p on p.kiriman_id = k.id
     where k.client_platform_id = any(${tokoIds}) and k.jenis_periode = 'bulanan'
     order by k.id`;

  const statusLaporan = new Map<string, StatusLaporanWajib>();
  for (const p of publikasi) {
    const kunci = `${p.client_platform_id}|${p.periode}`;
    // Satu saja yang [Terbit] berarti klien sudah melihat laporan bulan itu —
    // draf revisi yang lebih baru tidak membatalkannya.
    if (statusLaporan.get(kunci) === 'terbit') continue;
    statusLaporan.set(kunci, p.status === '[Terbit]' ? 'terbit' : p.status === '[Dicabut]' ? 'dicabut' : 'draf');
  }

  const hariIni = tz.dateString(now);
  const bulanIni = awalBulan(now);
  return dasar.map(({ r, wajib: perlu, alasan }) => {
    const platformDibeli = dibeli
      .filter((d) => d.client_id === r.client_id && d.master_service_id === r.master_service_id)
      .map((d) => d.platform);
    const tokoLayanan = !perlu ? [] : toko.filter((t) => t.client_id === r.client_id
      && (platformDibeli.length === 0 || platformDibeli.includes(t.platform)));
    const bulan = !perlu ? [] : bulanDikerjakan(
      transisi.filter((t) => t.entity_id === r.id).map((t) => ({ status: t.status, pada: t.created_at })), now);
    const laporan = bulan.flatMap((periode) => tokoLayanan
      // Toko yang baru didaftarkan sesudah bulan itu selesai tidak ditagih mundur.
      .filter((t) => awalBulan(t.created_at) <= periode)
      .map((t): LaporanWajib => {
        const status = statusLaporan.get(`${t.id}|${periode}`) ?? 'belum_dibuat';
        const tenggat = tenggatLaporan(periode);
        return {
          clientPlatformId: Number(t.id), platform: t.platform, periode, tenggat,
          berjalan: periode >= bulanIni, status, terlambat: status !== 'terbit' && hariIni > tenggat,
        };
      }));
    return {
      serviceId: r.id, serviceName: r.name, clientId: r.client_id, toko: r.toko,
      ownerAm: r.assigned_am_id, ownerAmNama: r.am_nama ?? '', salesPic: r.sales_pic_id,
      wajib: perlu, alasan, tanpaToko: perlu && tokoLayanan.length === 0, laporan,
    };
  });
}

function bolehBaca(actor: Actor, k: LayananTermuat): boolean {
  return permission.canReadDivision(actor, ACCOUNT_DIVISION)
    || canBacaLaporanPdt(actor, { ownerAm: k.ownerAm, salesPic: k.salesPic });
}

/** Kewajiban Laporan PDT satu layanan (kartu di halaman layanan). */
export async function kewajibanLayanan(
  sql: Queryable, actor0: Actor, serviceId: string, now: Date = new Date(),
): Promise<KewajibanLayanan> {
  const actor = await withLeadTeam(sql, actor0);
  const [k] = await muatKewajiban(sql, serviceId, now);
  if (!k) throw new NotFoundError(MSG_LAYANAN_TIDAK_ADA);
  if (!bolehBaca(actor, k)) throw new ForbiddenError(MSG_WAJIB_FORBIDDEN);
  const { salesPic: _salesPic, ...hasil } = k;
  return hasil;
}

/** Laporan bulan yang sudah selesai tetapi belum terbit, dalam lingkup baca aktor. Tenggat terdekat dulu. */
export async function daftarTagihan(sql: Queryable, actor0: Actor, now: Date = new Date()): Promise<TagihanLaporan[]> {
  const actor = await withLeadTeam(sql, actor0);
  const semua = (await muatKewajiban(sql, null, now)).filter((k) => k.wajib && bolehBaca(actor, k));
  const gabungan = new Map<string, TagihanLaporan>();
  for (const k of semua) {
    for (const l of k.laporan) {
      if (l.berjalan || l.status === 'terbit') continue;
      const kunci = `${l.clientPlatformId}|${l.periode}`;
      const ada = gabungan.get(kunci);
      if (ada) {
        ada.layanan.push(k.serviceName);
        continue;
      }
      gabungan.set(kunci, {
        ...l, clientId: k.clientId, toko: k.toko, ownerAm: k.ownerAm, ownerAmNama: k.ownerAmNama,
        layanan: [k.serviceName],
      });
    }
  }
  return [...gabungan.values()].sort((a, b) =>
    a.tenggat.localeCompare(b.tenggat) || a.toko.localeCompare(b.toko) || a.clientPlatformId - b.clientPlatformId);
}

/** Laporan yang menahan penutupan layanan — dipakai gerbang O75 di `client.ts`, di transaksi yang sama. */
export async function laporanPenahanTutup(sql: Queryable, serviceId: string, now: Date = new Date()): Promise<LaporanWajib[]> {
  const [k] = await muatKewajiban(sql, serviceId, now);
  return k ? penahanTutup(k) : [];
}
