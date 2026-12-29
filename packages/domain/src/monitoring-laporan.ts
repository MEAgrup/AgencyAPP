/**
 * Monitoring Laporan Klien (keputusan pemilik 2026-12-29 —
 * docs/decisions/2026-12-29-monitoring-laporan-klien.md).
 *
 * Satu baris per toko (`client_platforms`), berisi Laporan PDT dan Master Deck
 * AM yang SUDAH selesai. "Selesai" = aksi terakhir alur kerjanya sudah terjadi:
 *
 * - Laporan PDT (mingguan maupun bulanan): `pdt_laporan_publikasi.status =
 *   '[Terbit]'`. "Kirim ke Klien" hanya membekukan kiriman `[Draf]`; `[Dicabut]`
 *   menariknya kembali. Aturan yang sama dengan PDT-WAJIB-STRG: satu periode
 *   selesai bila ada satu kiriman `[Terbit]`.
 * - Master Deck AM: deck-nya ada. `master_deck` sengaja tanpa mesin status
 *   (PRD M23 §4.2), jadi tidak ada aksi penutup sesudah deck dibuat. Tanggal
 *   yang ditampilkan adalah perubahan terakhir.
 *
 * Cakupan baris = `canBacaMasterDeck` (pembaca Laporan PDT ∪ OD/Director), jadi
 * Lead Account hanya melihat klien miliknya dan klien AM anggota timnya. Satu
 * pengecualian, khusus menu ini: staf Ads biasa hanya melihat toko yang punya
 * layanan dengan dia sebagai Advertiser (`services.assigned_advertiser_id`).
 * Nol tabel atau kolom baru; predikat PDT dan Master Deck tidak diubah.
 */
import { type masterdeck as md, permission } from '@cdps/core';
import type { Queryable } from '@cdps/db';
import { ADS_DIVISION } from './ads';
import { withLeadTeam } from './leadteam';
import { canBacaMasterDeck } from './masterdeck';
import { canBacaLaporanPdt, type PdtLingkupKlien } from './pdt';
import { platformDibeliKlien, platformSeharusnya } from './pdt-wajib';

type Actor = permission.Actor;
type ModeDeck = md.ModeDeck;

/** Satu laporan/deck yang selesai untuk satu periode. */
export interface DokumenMonitoring {
  /** Id kiriman PDT atau id Master Deck. */
  id: string;
  periodeMulai: string;
  periodeSelesai: string;
  /** ISO 8601 — PDT: saat terbit; deck: perubahan terakhir. */
  selesaiPada: string;
  /** Deck Lite (deck pertemuan pertama klien kecil), ditampilkan di kolom Onboarding. */
  lite: boolean;
}

export interface BarisMonitoring {
  clientId: string;
  clientPlatformId: number;
  klienNama: string;
  platform: string;
  /** Pembeda toko bila klien punya lebih dari satu toko aktif di platform yang sama. */
  tokoPenanda: string | null;
  layanan: string[];
  amNama: string | null;
  salesNama: string | null;
  advertiserNama: string[];
  /** `false` untuk OD murni: boleh memantau, tetapi halaman Laporan PDT tertutup baginya. */
  bolehBukaLaporan: boolean;
  weeklyReport: DokumenMonitoring[];
  monthlyReport: DokumenMonitoring[];
  onboardingDeck: DokumenMonitoring[];
  weeklyDeck: DokumenMonitoring[];
  monthlyDeck: DokumenMonitoring[];
}

/** Staf Ads tanpa peran baca-semua lain (OD, Director, Sales Admin). */
function stafAdsBiasa(actor: Actor): boolean {
  return permission.inDivision(actor, ADS_DIVISION)
    && !permission.isTeamLead(actor) && !permission.isSpv(actor, ADS_DIVISION)
    && !permission.canReadAll(actor) && !permission.isSalesAdmin(actor);
}

/**
 * Cakupan satu baris. `advertiserIds` = Advertiser layanan yang terpetakan ke
 * toko itu; hanya dinilai untuk staf Ads biasa (arahan pemilik 2026-12-29:
 * staf melihat kliennya sendiri). Akses Ads di Laporan PDT tidak berubah.
 */
export function bolehPantau(actor: Actor, l: PdtLingkupKlien, advertiserIds: readonly (string | null)[] = []): boolean {
  if (!canBacaMasterDeck(actor, l)) return false;
  if (!stafAdsBiasa(actor)) return true;
  if (l.ownerAm !== null && l.ownerAm === actor.employeeId) return true;
  return actor.employeeId !== '' && advertiserIds.includes(actor.employeeId);
}

export interface KirimanMasuk {
  id: number;
  clientPlatformId: number;
  jenis: 'bulanan' | 'mingguan';
  periodeMulai: string;
  periodeSelesai: string;
  /** Status publikasi; `null` = belum ada baris publikasi (= draf). */
  status: string | null;
  dikirimPada: Date;
  diterbitkanPada: Date | null;
}

export interface DeckMasuk {
  id: string;
  clientPlatformId: number;
  mode: ModeDeck;
  periodeMulai: string;
  periodeSelesai: string;
  diubahPada: Date;
}

export interface TokoMasuk {
  id: number;
  clientId: string;
  klienNama: string;
  platform: string;
  shopId: string | null;
  amNama: string | null;
  salesNama: string | null;
  bolehBukaLaporan: boolean;
  /** Diisi bila cakupan baru bisa diputuskan sesudah layanan toko diketahui (staf Ads). */
  cakupan?: { actor: Actor; lingkup: PdtLingkupKlien };
}

export interface LayananMasuk {
  clientId: string;
  nama: string;
  advertiserId?: string | null;
  advertiserNama: string | null;
  platformDibeli: string[];
}

const terbaruDulu = (a: DokumenMonitoring, b: DokumenMonitoring): number =>
  b.periodeMulai.localeCompare(a.periodeMulai) || b.id.localeCompare(a.id);

const unik = (xs: (string | null)[]): string[] => [...new Set(xs.filter((x): x is string => !!x))];

/** Kiriman yang selesai, satu per (toko, jenis, periode): kiriman `[Terbit]` yang terakhir diterbitkan. */
export function laporanSelesai(kiriman: readonly KirimanMasuk[]): KirimanMasuk[] {
  const pada = (k: KirimanMasuk) => (k.diterbitkanPada ?? k.dikirimPada).getTime();
  const pilih = new Map<string, KirimanMasuk>();
  for (const k of kiriman) {
    if (k.status !== '[Terbit]') continue;
    const kunci = `${k.clientPlatformId}|${k.jenis}|${k.periodeMulai}`;
    const ada = pilih.get(kunci);
    if (!ada || pada(k) > pada(ada) || (pada(k) === pada(ada) && k.id > ada.id)) pilih.set(kunci, k);
  }
  return [...pilih.values()];
}

const KOLOM_DECK: Record<ModeDeck, 'onboardingDeck' | 'weeklyDeck' | 'monthlyDeck'> = {
  onboarding: 'onboardingDeck', lite: 'onboardingDeck', weekly: 'weeklyDeck', monthly: 'monthlyDeck',
};

function kelompokkan<T, K>(xs: readonly T[], kunci: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of xs) {
    const k = kunci(x);
    const ada = m.get(k);
    if (ada) ada.push(x); else m.set(k, [x]);
  }
  return m;
}

/**
 * Merakit baris dari toko aktif Shopee/TikTok Shop. Toko tanpa layanan berjalan
 * dan tanpa dokumen selesai tidak ditampilkan; riwayat dokumen tetap tampil
 * walau semua layanannya sudah batal.
 */
export function rakitMonitoring(
  toko: readonly TokoMasuk[], layanan: readonly LayananMasuk[], kiriman: readonly KirimanMasuk[], deck: readonly DeckMasuk[],
): BarisMonitoring[] {
  const layananPer = kelompokkan(layanan, (l) => l.clientId);
  const laporanPer = kelompokkan(laporanSelesai(kiriman), (k) => k.clientPlatformId);
  const deckPer = kelompokkan(deck, (d) => d.clientPlatformId);
  const kembar = kelompokkan(toko, (t) => `${t.clientId}|${t.platform}`);

  const baris: BarisMonitoring[] = [];
  for (const t of toko) {
    const tokoIni = [{ id: t.id, platform: t.platform, aktif: true, dibuatPada: new Date(0) }];
    const ly = (layananPer.get(t.clientId) ?? []).filter((l) => platformSeharusnya(l.platformDibeli, tokoIni).includes(t.platform));
    if (t.cakupan && !bolehPantau(t.cakupan.actor, t.cakupan.lingkup, ly.map((l) => l.advertiserId ?? null))) continue;
    const lap = laporanPer.get(t.id) ?? [];
    const dk = deckPer.get(t.id) ?? [];
    if (ly.length === 0 && lap.length === 0 && dk.length === 0) continue;
    const dokLaporan = (jenis: KirimanMasuk['jenis']) => lap.filter((k) => k.jenis === jenis).map((k): DokumenMonitoring => ({
      id: String(k.id), periodeMulai: k.periodeMulai, periodeSelesai: k.periodeSelesai,
      selesaiPada: (k.diterbitkanPada ?? k.dikirimPada).toISOString(), lite: false,
    })).sort(terbaruDulu);
    const b: BarisMonitoring = {
      clientId: t.clientId, clientPlatformId: t.id, klienNama: t.klienNama, platform: t.platform,
      tokoPenanda: (kembar.get(`${t.clientId}|${t.platform}`)?.length ?? 0) > 1 ? t.shopId || `#${t.id}` : null,
      layanan: unik(ly.map((l) => l.nama)), amNama: t.amNama, salesNama: t.salesNama,
      advertiserNama: unik(ly.map((l) => l.advertiserNama)), bolehBukaLaporan: t.bolehBukaLaporan,
      weeklyReport: dokLaporan('mingguan'), monthlyReport: dokLaporan('bulanan'),
      onboardingDeck: [], weeklyDeck: [], monthlyDeck: [],
    };
    for (const d of dk) {
      b[KOLOM_DECK[d.mode]].push({
        id: d.id, periodeMulai: d.periodeMulai, periodeSelesai: d.periodeSelesai,
        selesaiPada: d.diubahPada.toISOString(), lite: d.mode === 'lite',
      });
    }
    for (const kolom of [b.onboardingDeck, b.weeklyDeck, b.monthlyDeck]) kolom.sort(terbaruDulu);
    baris.push(b);
  }
  return baris.sort((a, b) => a.klienNama.localeCompare(b.klienNama, 'id', { sensitivity: 'base' })
    || a.clientId.localeCompare(b.clientId) || a.platform.localeCompare(b.platform) || a.clientPlatformId - b.clientPlatformId);
}

/** Baris monitoring dalam lingkup baca aktor. Butuh koneksi service-role; penyaringan ada di sini. */
export async function daftarMonitoring(sql: Queryable, actor0: Actor): Promise<BarisMonitoring[]> {
  const actor = await withLeadTeam(sql, actor0);
  const semua = await sql<{
    id: number; client_id: string; toko: string; platform: string; shop_id: string | null;
    assigned_am_id: string | null; sales_pic_id: string | null; am_nama: string | null; sales_nama: string | null;
  }[]>`
    select cp.id::int as id, cp.client_id, c.toko, cp.platform, coalesce(nullif(cp.shop_username, ''), nullif(cp.shop_id, '')) as shop_id,
           c.assigned_am_id, c.sales_pic_id,
           private.employee_display_name(nullif(c.assigned_am_id, '')) as am_nama,
           private.employee_display_name(nullif(c.sales_pic_id, '')) as sales_nama
      from client_platforms cp
      join clients c on c.id = cp.client_id
     where cp.active and cp.platform in ('Shopee', 'TikTok Shop')`;

  const toko = semua.flatMap((r): TokoMasuk[] => {
    const l: PdtLingkupKlien = { ownerAm: r.assigned_am_id, salesPic: r.sales_pic_id };
    const lolos = bolehPantau(actor, l);
    // Staf Ads baru dinilai per toko di `rakitMonitoring`.
    if (!lolos && !stafAdsBiasa(actor)) return [];
    return [{
      id: r.id, clientId: r.client_id, klienNama: r.toko, platform: r.platform, shopId: r.shop_id,
      amNama: r.am_nama, salesNama: r.sales_nama, bolehBukaLaporan: canBacaLaporanPdt(actor, l),
      ...(lolos ? {} : { cakupan: { actor, lingkup: l } }),
    }];
  });
  if (toko.length === 0) return [];
  const tokoIds = toko.map((t) => t.id);
  const clientIds = [...new Set(toko.map((t) => t.clientId))];

  const [layanan, dibeli, kiriman, deck] = await Promise.all([
    sql<{ client_id: string; master_service_id: string; name: string; assigned_advertiser_id: string | null; adv_nama: string | null }[]>`
      select client_id, master_service_id, name, assigned_advertiser_id, private.employee_display_name(assigned_advertiser_id) as adv_nama
        from services
       where client_id = any(${clientIds}) and status not like '[Cancelled%' and not coalesce(tagihan_komisi, false)
       order by id`,
    platformDibeliKlien(sql, clientIds),
    sql<{ id: number; cp: number; jenis_periode: 'bulanan' | 'mingguan'; mulai: string; selesai: string; status: string | null; dikirim_pada: Date; diterbitkan_pada: Date | null }[]>`
      select k.id::int as id, k.client_platform_id::int as cp, k.jenis_periode,
             k.periode_mulai::text as mulai, k.periode_selesai::text as selesai,
             p.status, k.dikirim_pada, p.diterbitkan_pada
        from pdt_laporan_kiriman k
        join pdt_laporan_publikasi p on p.kiriman_id = k.id
       where k.client_platform_id = any(${tokoIds}) and p.status = '[Terbit]'`,
    sql<{ id: string; cp: number; mode: ModeDeck; mulai: string; selesai: string; updated_at: Date }[]>`
      select id, client_platform_id::int as cp, mode,
             periode_mulai::text as mulai, periode_selesai::text as selesai, updated_at
        from master_deck
       where client_platform_id = any(${tokoIds})`,
  ]);

  const dibeliPer = kelompokkan(dibeli, (d) => `${d.client_id}|${d.master_service_id}`);
  return rakitMonitoring(
    toko,
    layanan.map((s) => ({
      clientId: s.client_id, nama: s.name, advertiserId: s.assigned_advertiser_id, advertiserNama: s.adv_nama,
      platformDibeli: (dibeliPer.get(`${s.client_id}|${s.master_service_id}`) ?? []).map((d) => d.platform),
    })),
    kiriman.map((k) => ({
      id: k.id, clientPlatformId: k.cp, jenis: k.jenis_periode, periodeMulai: k.mulai, periodeSelesai: k.selesai,
      status: k.status, dikirimPada: k.dikirim_pada, diterbitkanPada: k.diterbitkan_pada,
    })),
    deck.map((d) => ({ id: d.id, clientPlatformId: d.cp, mode: d.mode, periodeMulai: d.mulai, periodeSelesai: d.selesai, diubahPada: d.updated_at })),
  );
}
