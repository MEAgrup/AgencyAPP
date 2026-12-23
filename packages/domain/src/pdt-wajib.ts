/**
 * Kewajiban Laporan PDT per layanan (PDT-WAJIB-STRG, keputusan pemilik
 * 2026-12-23 — docs/decisions/2026-12-23-laporan-pdt-wajib-jasa-strg.md dan
 * 2026-12-23-laporan-pdt-wajib-jasa-lama-pengingat.md).
 *
 * Aturannya: layanan yang memakai Strategi (STRG-) wajib punya Laporan PDT
 * bulanan yang TERBIT ke klien untuk setiap bulan ia dikerjakan, mulai laporan
 * Desember 2026; layanan tanpa STRG tidak wajib.
 *
 * - "Memakai STRG" = `effectiveGate` (override > keputusan AM > tier katalog),
 *   predikat yang SAMA dengan `guardBriefCreation`. Layanan yang dibebaskan dari
 *   Strategi oleh SPV/Director otomatis bebas laporan.
 * - Layanan LAMA (dibuat sebelum `PDT_WAJIB_SEJAK`) juga wajib bila JENIS-nya
 *   sekarang ber-tier Plan Wajib di katalog, walau dulu dijual tanpa STRG.
 * - Bulan dikerjakan diturunkan dari transisi status di audit log (aturan rumah
 *   #3/#4): bulan yang seluruhnya `[On Hold]` tidak ditagih.
 * - Laporan melekat ke TOKO, bukan layanan: dua layanan di toko dan bulan yang
 *   sama dipenuhi oleh satu laporan. Toko Shopee/TikTok Shop yang seharusnya ada
 *   tetapi belum terdaftar tetap ditagih (`toko_belum_ada`).
 *
 * Nol tabel dan nol kolom baru — semuanya dihitung ulang setiap dibaca, jadi
 * mencabut laporan (`[Dicabut]`) langsung memunculkan kembali kewajibannya.
 */
import { notification, permission, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import { ForbiddenError, NotFoundError } from './account';
import { withLeadTeam } from './leadteam';
import { canBacaLaporanPdt } from './pdt';
import { effectiveGate, type GateDecision, type PlanTier } from './plangate_rules';

type Actor = permission.Actor;

/** Hari pertama (WIB) aturan berlaku; layanan yang dibuat sebelumnya = layanan lama. */
export const PDT_WAJIB_SEJAK = '2026-12-23';
/** Laporan bulan pertama yang ditagih, untuk layanan lama maupun baru. */
export const PDT_WAJIB_BULAN_AWAL = '2026-12-01';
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
  | 'pakai_strg' | 'jenis_strg' | 'tanpa_strg' | 'belum_ditentukan' | 'platform_lain' | 'tagihan_komisi' | 'dibatalkan';

/** Status laporan satu toko pada satu bulan, dari sudut pandang KLIEN. */
export type StatusLaporanWajib = 'toko_belum_ada' | 'belum_dibuat' | 'draf' | 'dicabut' | 'terbit';

export interface LaporanWajib {
  /** `null` = tokonya seharusnya ada tetapi belum terdaftar aktif di Detail Klien. */
  clientPlatformId: number | null;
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
  /** Platform yang seharusnya punya toko aktif di Detail Klien, tetapi belum. */
  tokoKurang: string[];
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
  /** Jenis jasanya SEKARANG ber-tier Plan Wajib di katalog. Hanya dibaca untuk layanan lama. */
  jenisWajibStrg: boolean;
}): { wajib: boolean; alasan: AlasanKebutuhan } {
  if (input.status.startsWith('[Cancelled')) return { wajib: false, alasan: 'dibatalkan' };
  if (input.tagihanKomisi) return { wajib: false, alasan: 'tagihan_komisi' };
  const gate = effectiveGate(input);
  if (gate.requiresPlan) return { wajib: true, alasan: 'pakai_strg' };
  // Layanan lama yang dijual sebelum jenisnya diwajibkan STRG. Pembebasan yang
  // diputuskan orang (override / keputusan AM) tetap dihormati.
  const dibebaskan = input.override !== null || input.keputusanAm !== null;
  if (input.jenisWajibStrg && !dibebaskan && tz.dateString(input.dibuatPada) < PDT_WAJIB_SEJAK) {
    return { wajib: true, alasan: 'jenis_strg' };
  }
  return { wajib: false, alasan: gate.perluPenentuan ? 'belum_ditentukan' : 'tanpa_strg' };
}

const awalBulan = (t: Date): string => `${tz.dateString(t).slice(0, 7)}-01`;

/**
 * Bulan (WIB, `YYYY-MM-01`) yang bersinggungan dengan masa layanan dikerjakan,
 * paling awal `PDT_WAJIB_BULAN_AWAL`. `transisi` urut waktu.
 */
export function bulanDikerjakan(transisi: readonly { status: string; pada: Date }[], now: Date): string[] {
  const bulan = new Set<string>();
  transisi.forEach((t, i) => {
    if (!STATUS_DIKERJAKAN.has(t.status)) return;
    const akhir = awalBulan(transisi[i + 1]?.pada ?? now);
    for (let b = awalBulan(t.pada); b <= akhir; b = tz.addMonthsToDate(b, 1)) bulan.add(b);
  });
  return [...bulan].filter((b) => b >= PDT_WAJIB_BULAN_AWAL).sort();
}

export interface TokoKlien { id: number; platform: string; aktif: boolean; dibuatPada: Date }
/** Satu toko yang laporannya ditagih; `id` null = toko itu seharusnya ada tetapi belum terdaftar. */
export interface TokoDitagih { id: number | null; platform: string }

/** Label bila platform yang dibeli tidak tercatat dan klien belum punya satu toko pun. */
export const PLATFORM_BELUM_DIKETAHUI = PLATFORM_PDT.join(' / ');

/**
 * Platform yang SEHARUSNYA punya toko aktif untuk layanan ini. Kosong = layanan
 * dijual untuk platform di luar Shopee/TikTok Shop, yang memang tidak punya PDT.
 *
 * Platform di deal adalah jawabannya bila tercatat. Bila tidak (perpanjangan,
 * bridge): toko aktif klien; lalu toko yang pernah terdaftar tetapi nonaktif;
 * lalu, bila klien belum punya baris toko sama sekali, "Shopee / TikTok Shop".
 */
export function platformSeharusnya(platformDibeli: readonly string[], toko: readonly TokoKlien[]): string[] {
  if (platformDibeli.length > 0) return PLATFORM_PDT.filter((p) => platformDibeli.includes(p));
  if (toko.length === 0) return [PLATFORM_BELUM_DIKETAHUI];
  const punya = (hanyaAktif: boolean) =>
    PLATFORM_PDT.filter((p) => toko.some((t) => t.platform === p && (t.aktif || !hanyaAktif)));
  const aktif = punya(true);
  return aktif.length > 0 ? aktif : punya(false);
}

/**
 * Toko yang ditagih pada satu bulan. Toko tambahan yang baru didaftarkan sesudah
 * bulan itu tidak ditagih mundur, KECUALI ia toko pertama platformnya — kalau
 * tidak, mendaftarkan toko terlambat akan menghapus tagihan bulan sebelumnya.
 */
export function tokoDitagih(platform: readonly string[], toko: readonly TokoKlien[], periode: string): TokoDitagih[] {
  return platform.flatMap((p): TokoDitagih[] => {
    const aktif = toko.filter((t) => t.aktif && t.platform === p)
      .sort((a, b) => a.dibuatPada.getTime() - b.dibuatPada.getTime() || a.id - b.id);
    if (aktif.length === 0) return [{ id: null, platform: p }];
    const saatItu = aktif.filter((t) => awalBulan(t.dibuatPada) <= periode);
    return (saatItu.length > 0 ? saatItu : aktif.slice(0, 1)).map((t) => ({ id: t.id, platform: p }));
  });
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
  const daftar = l.map((x) => `${x.platform} ${BULAN[Number(x.periode.slice(5, 7)) - 1]} ${x.periode.slice(0, 4)}`
    + (x.status === 'toko_belum_ada' ? ' (toko belum terdaftar)' : ''));
  return `[layanan belum bisa ditutup — Laporan PDT wajib belum terbit: ${daftar.join(', ')}]`;
}

// ---------------------------------------------------------------------------
// Pembaca
// ---------------------------------------------------------------------------

interface LayananDbRow {
  id: string; name: string; status: string; created_at: Date; client_id: string; toko: string;
  master_service_id: string; plan_tier: string; requires_strategy_plan_override: boolean | null;
  keputusan_am: string | null; tagihan_komisi: boolean; jenis_wajib: boolean;
  assigned_am_id: string | null; am_nama: string | null; sales_pic_id: string | null;
}
type LayananTermuat = KewajibanLayanan & { salesPic: string | null };

/**
 * Memuat kewajiban satu layanan (`serviceId`) atau semua layanan yang tidak batal. Butuh koneksi service-role: RLS akan menyembunyikan baris publikasi
 * dan membuat laporan yang sudah terbit terbaca "belum dibuat".
 */
async function muatKewajiban(sql: Queryable, serviceId: string | null, now: Date): Promise<LayananTermuat[]> {
  const layanan = await sql<LayananDbRow[]>`
    select sv.id, sv.name, sv.status, sv.created_at, sv.client_id, c.toko, sv.master_service_id,
           sv.plan_tier, sv.requires_strategy_plan_override, g.keputusan_am, sv.tagihan_komisi,
           coalesce((select v.plan_tier = 'plan_wajib' from master_service_versions v
                      where v.service_id = sv.master_service_id
                        and v.effective_from <= (now() at time zone 'Asia/Jakarta')::date
                      order by v.effective_from desc, v.version_no desc limit 1), false) as jenis_wajib,
           c.assigned_am_id, private.employee_display_name(c.assigned_am_id) as am_nama, c.sales_pic_id
      from services sv
      join clients c on c.id = sv.client_id
      left join service_plan_gate g on g.service_id = sv.id
     where ${serviceId === null
    ? sql`sv.status not like '[Cancelled%'`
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
      jenisWajibStrg: r.jenis_wajib,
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
  const toko = clientIds.length === 0 ? [] : await sql<{ id: string; client_id: string; platform: string; active: boolean; created_at: Date }[]>`
    select id, client_id, platform, active, created_at
      from client_platforms
     where client_id = any(${clientIds})
     order by id`;
  // Platform yang dibeli, dari versi proposal terakhir deal yang menang.
  const dibeli = clientIds.length === 0 ? [] : await sql<{ client_id: string; master_service_id: string; platform: string }[]>`
    select distinct c.id as client_id, l.master_service_id, l.platform
      from clients c
      join negotiation_proposals np on np.attempt_id = c.winning_attempt_id
       and np.version_no = (select max(x.version_no) from negotiation_proposals x where x.attempt_id = c.winning_attempt_id)
      join negotiation_proposal_lines l on l.proposal_id = np.id
     where c.id = any(${clientIds}) and coalesce(l.platform, '') <> ''`;
  const tokoIds = toko.filter((t) => t.active && PLATFORM_PDT.includes(t.platform)).map((t) => Number(t.id));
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
    const tokoKlien = toko.filter((t) => t.client_id === r.client_id)
      .map((t): TokoKlien => ({ id: Number(t.id), platform: t.platform, aktif: t.active, dibuatPada: t.created_at }));
    const platform = perlu ? platformSeharusnya(platformDibeli, tokoKlien) : [];
    const ditagih = perlu && platform.length > 0;
    const bulan = !ditagih ? [] : bulanDikerjakan(
      transisi.filter((t) => t.entity_id === r.id).map((t) => ({ status: t.status, pada: t.created_at })), now);
    const laporan = bulan.flatMap((periode) => tokoDitagih(platform, tokoKlien, periode).map((t): LaporanWajib => {
      const status = t.id === null ? 'toko_belum_ada' : statusLaporan.get(`${t.id}|${periode}`) ?? 'belum_dibuat';
      const tenggat = tenggatLaporan(periode);
      return {
        clientPlatformId: t.id, platform: t.platform, periode, tenggat,
        berjalan: periode >= bulanIni, status, terlambat: status !== 'terbit' && hariIni > tenggat,
      };
    }));
    return {
      serviceId: r.id, serviceName: r.name, clientId: r.client_id, toko: r.toko,
      ownerAm: r.assigned_am_id, ownerAmNama: r.am_nama ?? '', salesPic: r.sales_pic_id,
      wajib: ditagih, alasan: perlu && !ditagih ? 'platform_lain' : alasan,
      tokoKurang: platform.filter((p) => !tokoKlien.some((t) => t.aktif && t.platform === p)), laporan,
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

/** Laporan bulan selesai yang belum terbit, digabung per toko + bulan. Tenggat terdekat dulu. */
function gabungkanTagihan(semua: readonly KewajibanLayanan[]): TagihanLaporan[] {
  const gabungan = new Map<string, TagihanLaporan>();
  for (const k of semua) {
    for (const l of k.laporan) {
      if (l.berjalan || l.status === 'terbit') continue;
      const kunci = `${k.clientId}|${l.platform}|${l.clientPlatformId ?? ''}|${l.periode}`;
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
  return [...gabungan.values()].sort((a, b) => a.tenggat.localeCompare(b.tenggat)
    || a.toko.localeCompare(b.toko) || a.platform.localeCompare(b.platform)
    || (a.clientPlatformId ?? 0) - (b.clientPlatformId ?? 0));
}

/** Laporan wajib yang belum terbit dalam lingkup baca aktor. */
export async function daftarTagihan(sql: Queryable, actor0: Actor, now: Date = new Date()): Promise<TagihanLaporan[]> {
  const actor = await withLeadTeam(sql, actor0);
  return gabungkanTagihan((await muatKewajiban(sql, null, now)).filter((k) => k.wajib && bolehBaca(actor, k)));
}

/** Laporan yang menahan penutupan layanan — dipakai gerbang O75 di `client.ts`, di transaksi yang sama. */
export async function laporanPenahanTutup(sql: Queryable, serviceId: string, now: Date = new Date()): Promise<LaporanWajib[]> {
  const [k] = await muatKewajiban(sql, serviceId, now);
  return k ? penahanTutup(k) : [];
}

// ---------------------------------------------------------------------------
// Pengingat harian (katalog v34)
// ---------------------------------------------------------------------------

const ENTITY_PENGINGAT = 'pdt_laporan_wajib';

/** Tahap pengingat satu bulan laporan. Masing-masing dikirim paling banyak sekali per AM per bulan. */
export type TahapPengingat = 'awal' | 'h1' | 'lewat';

/** `awal` sejak tanggal 1, `h1` sejak sehari sebelum tenggat, `lewat` sesudah tenggat. */
export function tahapPengingat(tenggat: string, hariIni: string): TahapPengingat {
  if (hariIni > tenggat) return 'lewat';
  return hariIni >= tz.addDaysToDate(tenggat, -1) ? 'h1' : 'awal';
}

/**
 * Atasan yang diberi tahu: SPV Account (termasuk SPV divisi lain yang merangkap
 * Account) dan Lead yang timnya memuat AM itu. Dibaca dari peran berlapis, sebab
 * `notify_emit` mencari lead lewat JABATAN (`role_mappings.level = 'lead'`) dan
 * sejak keputusan 2026-12-15 jabatan Account tidak lagi ber-level lead di
 * produksi, jadi resolver divisi saja tidak menemukan siapa pun.
 */
async function atasanAm(sql: Queryable, am: string | null): Promise<string[]> {
  const rows = await sql<{ employee_id: string }[]>`
    select distinct l.employee_id
      from employee_layered_roles l
      join employees e on e.employee_id = l.employee_id and e.status_aktif
      left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where l.enabled
       and ((l.role = 'spv' and (rm.division = ${ACCOUNT_DIVISION}
              or exists (select 1 from spv_divisi_tambahan t
                          where t.employee_id = l.employee_id and t.aktif and t.divisi = ${ACCOUNT_DIVISION})))
         or (l.role = 'lead' and exists (select 1 from lead_team_members m
                          where m.lead_employee_id = l.employee_id and m.aktif and m.member_employee_id = ${am})))
     order by l.employee_id`;
  return rows.map((r) => r.employee_id);
}

/**
 * tickPengingat — job harian. Mengirim SATU notifikasi per AM per bulan laporan
 * (bukan per toko, supaya AM dengan banyak klien tidak kebanjiran): dua
 * pengingat ke AM sebelum tenggat, lalu satu "terlambat" ke AM + atasannya
 * (`atasanAm`). Klien tanpa AM langsung ke SPV Account.
 *
 * Idempoten: `entity_id` memuat AM + bulan + tahap, dan baris `notifications`
 * tidak pernah dihapus, jadi baris yang ada = sudah terkirim. Jalan yang
 * terlewat menyusul di jalan berikutnya selama tahapnya masih berlaku.
 */
export async function tickPengingat(sql: Sql, now: Date = new Date()): Promise<{ dikirim: number; dilewati: number }> {
  return withTransaction(sql, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('pdt_laporan_wajib_tick'))`;
    const hariIni = tz.dateString(now);
    const grup = new Map<string, { am: string | null; amNama: string; periode: string; tahap: TahapPengingat; jumlah: number }>();
    for (const t of gabungkanTagihan(await muatKewajiban(tx, null, now))) {
      const tahap = tahapPengingat(t.tenggat, hariIni);
      const id = `${t.ownerAm ?? 'TANPA-AM'}:${t.periode.slice(0, 7)}:${tahap}`;
      const g = grup.get(id);
      if (g) g.jumlah += 1;
      else grup.set(id, { am: t.ownerAm, amNama: t.ownerAmNama, periode: t.periode, tahap, jumlah: 1 });
    }
    const ids = [...grup.keys()];
    const terkirim = new Set(ids.length === 0 ? [] : (await tx<{ entity_id: string }[]>`
      select distinct entity_id from notifications
       where entity_type = ${ENTITY_PENGINGAT} and entity_id = any(${ids})`).map((r) => r.entity_id));
    const ex = executors(tx);
    let dikirim = 0;
    for (const [id, g] of grup) {
      if (terkirim.has(id)) continue;
      const lewat = g.tahap === 'lewat';
      const keAtasan = lewat || g.am === null;
      const q = new URLSearchParams({ wajib: String(g.jumlah), periode: g.periode, tenggat: tenggatLaporan(g.periode) });
      if (lewat && g.amNama !== '') q.set('am', g.amNama.slice(0, 60));
      const penerima = await notification.emit(ex.notify, {
        event: lewat ? notification.EVENTS.PdtLaporanWajibTerlambat : notification.EVENTS.PdtLaporanWajibPengingat,
        entityType: ENTITY_PENGINGAT,
        entityId: id,
        actor: 'SYSTEM',
        deepLink: `/account/pdt/laporan?${q.toString()}`,
        explicitRecipients: [...(g.am === null ? [] : [g.am]), ...(keAtasan ? await atasanAm(tx, g.am) : [])],
        division: keAtasan ? ACCOUNT_DIVISION : '',
      });
      if (penerima.length > 0) dikirim += 1;
    }
    return { dikirim, dilewati: terkirim.size };
  });
}
