/**
 * M23 Master Deck AM — pengisi isi dari SUMBER (PRD M23 §4).
 *
 * `isiDariSumber(dok, sumber)` menimpa daun templat dengan:
 * - `d` data sistem — angka Laporan PDT, isi Strategi, data klien;
 * - `u` usulan mesin — turunan beraturan tertulis: target = acuan ±20%
 *   ("aturan target MEA" deck acuan), status capaian (≥95% / 85–94% / <85%),
 *   kalimat temuan yang hanya merangkai angka;
 * - `p` perlu data — bidang angka yang sumbernya TIDAK ADA di sistem. Nilainya
 *   `[perlu data]`; tidak pernah diisi nol, perkiraan, atau angka ilustrasi.
 *
 * Daun yang tidak disentuh tetap berstatus templat (contoh / teks baku).
 * Murni: tanpa DB, tanpa jam — hasil sama untuk sumber yang sama.
 */
import { salin, tulis, tulisLarik } from './dok';
import { JAM_PER_SLOT, jamWib } from './live';
import type { LaporanPdt, SumberDeck, TitikTren } from './sumber';
import {
  angkaRingkas,
  bilangan,
  deltaTeks,
  jutaPolos,
  kaliTeks,
  persenTeks,
  rentangTeks,
  rpRingkas,
  statusCapaian,
} from './teks';
import { TEKS_PERLU_DATA, type MasterDeckDok, type StatusIsi } from './types';

/** Aturan target MEA (deck acuan, catatan slide 11): perbaikan minimal 20% dari periode acuan. */
export const KENAIKAN_TARGET = 0.2;

const PD = TEKS_PERLU_DATA;
/** Ambang "margin tinggi" slide 09 bila margin kotor brand belum diisi di Strategi (usulan mesin, bisa disunting AM). */
export const AMBANG_MARGIN_BAWAAN = 0.3;
const PERKIRAAN_MARGIN = '[tulis perkiraan: SKU margin tinggi, penjualan masih rendah]';
const PERKIRAAN_TRAFFIC = '[tulis perkiraan: SKU laris, margin tipis]';

interface Angka {
  gmv: number | null;
  pesanan: number | null;
  pengunjung: number | null;
  cvr: number | null;
  aov: number | null;
  biayaIklan: number | null;
  gmvIklan: number | null;
  roi: number | null;
  rasioIklan: number | null;
  gmvLive: number | null;
  jamLive: number | null;
  gmvLivePerJam: number | null;
  kreatorMenjual: number | null;
  kreatorTotal: number | null;
  gmvAfiliasi: number | null;
  kontribusiAfiliasi: number | null;
  kontenTayang: number | null;
  gmvVideo: number | null;
}

const bagi = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : a / b);

function angkaLaporan(l: LaporanPdt | null): Angka {
  const gmv = l?.kpi.gmv ?? null;
  const pesanan = l?.kpi.pesanan ?? null;
  const biayaIklan = l?.iklan?.biaya ?? null;
  return {
    gmv,
    pesanan,
    pengunjung: l?.kpi.pengunjung ?? null,
    cvr: l?.kpi.cvr ?? null,
    aov: bagi(gmv, pesanan),
    biayaIklan,
    gmvIklan: l?.iklan?.gmv ?? null,
    roi: l?.iklan?.roas ?? null,
    rasioIklan: bagi(biayaIklan, gmv),
    gmvLive: l?.live?.gmv ?? null,
    jamLive: l?.live?.jam ?? null,
    gmvLivePerJam: l?.live?.gmvPerJam ?? null,
    kreatorMenjual: l?.afiliasi ? l.afiliasi.produktif : null,
    kreatorTotal: l?.afiliasi ? l.afiliasi.totalKreator : null,
    gmvAfiliasi: l?.afiliasi?.gmv ?? null,
    kontribusiAfiliasi: l?.afiliasi?.kontribusi ?? null,
    kontenTayang: l?.video ? l.video.total : null,
    gmvVideo: l?.video?.gmv ?? null,
  };
}

/** Satu titik tren dari satu Laporan PDT (bulanan atau mingguan). `null` = periode tanpa laporan. */
export function titikTrenDari(label: string, l: LaporanPdt | null): TitikTren {
  const a = angkaLaporan(l);
  return { label, gmv: a.gmv, biayaIklan: a.biayaIklan, roi: a.roi, gmvLivePerJam: a.gmvLivePerJam };
}

type Fmt = (n: number) => string;
const fRp: Fmt = (n) => rpRingkas(n);
const fBil: Fmt = (n) => bilangan(n);
const fCvr: Fmt = (n) => persenTeks(n, 2);
const fPersen: Fmt = (n) => persenTeks(n, 1);
const fKali: Fmt = (n) => kaliTeks(n, 2);

/** Status tren terhadap periode lalu: membaik → On track; memburuk ≤10% → Perhatian; lebih → Di bawah target. */
function statusTren(kini: number | null, lalu: number | null, kecilLebihBaik = false): string | null {
  if (kini === null || lalu === null || lalu === 0) return null;
  const ubah = ((kini - lalu) / Math.abs(lalu)) * (kecilLebihBaik ? -1 : 1);
  if (ubah >= 0) return 'On track';
  return ubah >= -0.1 ? 'Perhatian' : 'Di bawah target';
}

function ringkasNama(nama: string | null | undefined, maks = 38): string | null {
  if (!nama) return null;
  const t = nama.replace(/\s+/g, ' ').trim();
  return t.length > maks ? `${t.slice(0, maks - 1).trimEnd()}…` : t;
}

const persenBulat = (pecahan: number): string => `${Math.round(pecahan * 100)}%`;

const dua = (n: number): string => String(n).padStart(2, '0');

/** Jam mulai (WIB) sesi LIVE ber-GMV terbesar → `19.00`. `waktuPosting` adalah instant UTC, jadi digeser ke WIB dulu. */
function jamSesi(waktu: string | null): string | null {
  const w = jamWib(waktu);
  return w ? `${dua(w.jam)}.${dua(w.menit)}` : null;
}

/** Potongan judul video untuk kartu deck: `"Judul yang dipotong…"`. */
function kutipJudul(judul: string | null | undefined, maks: number): string | null {
  const t = ringkasNama(judul, maks);
  return t ? `"${t}"` : null;
}

export function isiDariSumber(dokMasuk: MasterDeckDok, s: SumberDeck): MasterDeckDok {
  const dok = salin(dokMasuk);
  const isi = dok.isi;
  const set = (path: string, nilai: string | null, st: StatusIsi = 'd') => tulis(isi, path, nilai ?? PD, nilai === null ? 'p' : st);

  const L = s.laporan;
  const kini = angkaLaporan(L);
  const lalu = angkaLaporan(s.pembanding);
  const mingguan = s.mode === 'weekly';
  const onboarding = s.mode === 'onboarding';
  const tiktok = s.platform === 'tiktok';
  const labelRoi = tiktok ? 'ROI GMV Max' : 'ROAS iklan';
  const labelIklan = tiktok ? 'Iklan GMV Max' : 'Iklan Shopee';
  const satuanPeriode = mingguan ? 'minggu' : 'bulan';
  const vsLalu = `vs ${satuanPeriode} lalu`;
  const targetNaik = (v: number | null): number | null => (v === null ? null : v * (1 + KENAIKAN_TARGET));
  const targetTurun = (v: number | null): number | null => (v === null ? null : v * (1 - KENAIKAN_TARGET));
  const st = s.strategi;

  // ---- 01 sampul ------------------------------------------------------------
  set('s01.klien', s.klien.nama);
  set('s01.platform', s.klien.platformLabel);
  set('s01.periode', rentangTeks(s.periode.mulai, s.periode.selesai));
  set('s01.am', s.klien.am);

  // ---- 02 executive summary -------------------------------------------------
  const kpiBaris = (label: string, k: number | null, l: number | null, f: Fmt, kecilLebihBaik = false): { b: Record<string, string>; s: Record<string, StatusIsi> } => {
    const delta = deltaTeks(k, l);
    const status = statusTren(k, l, kecilLebihBaik);
    return {
      b: { label, nilai: k === null ? PD : f(k), ket: delta === null ? `${PD} ${vsLalu}` : `${delta} ${vsLalu}`, status: status ?? 'Perlu data' },
      s: { label: 'd', nilai: k === null ? 'p' : 'd', ket: delta === null ? 'p' : 'u', status: status === null ? 'p' : 'u' },
    };
  };
  const kpi = [
    kpiBaris('GMV', kini.gmv, lalu.gmv, fRp),
    kpiBaris('Pesanan', kini.pesanan, lalu.pesanan, fBil),
    kpiBaris('Konversi toko', kini.cvr, lalu.cvr, fCvr),
    kpiBaris('AOV', kini.aov, lalu.aov, fRp),
    kpiBaris(labelRoi, kini.roi, lalu.roi, fKali),
    kpiBaris('Rasio biaya iklan', kini.rasioIklan, lalu.rasioIklan, fPersen, true),
  ];
  isi.s02.kpi = kpi.map((x) => ({ ...x.b, _s: x.s })) as typeof isi.s02.kpi;

  const tantangan: string[] = [];
  if (kini.roi !== null && lalu.roi !== null && kini.roi < lalu.roi) {
    const naikBiaya = kini.biayaIklan !== null && lalu.biayaIklan !== null && lalu.biayaIklan > 0 && kini.biayaIklan > lalu.biayaIklan;
    tantangan.push(
      naikBiaya
        ? `Biaya iklan naik ${deltaTeks(kini.biayaIklan, lalu.biayaIklan)}, namun ${labelRoi} turun dari ${fKali(lalu.roi)} ke ${fKali(kini.roi)}`
        : `${labelRoi} turun dari ${fKali(lalu.roi)} ke ${fKali(kini.roi)}`,
    );
  }
  const puncakLive = Math.max(0, ...s.tren.map((t) => t.gmvLivePerJam ?? 0));
  if (kini.gmvLivePerJam !== null && puncakLive > 0 && kini.gmvLivePerJam < puncakLive * 0.95) {
    tantangan.push(`Produktivitas LIVE melemah: GMV per jam turun ${persenBulat(1 - kini.gmvLivePerJam / puncakLive)} dari puncaknya`);
  }
  const porsiMenjual = bagi(kini.kreatorMenjual, kini.kreatorTotal);
  if (porsiMenjual !== null && porsiMenjual < 0.2) {
    tantangan.push(`Baru ${persenTeks(porsiMenjual, 1)} kreator afiliasi yang sudah menghasilkan penjualan`);
  }
  if (kini.cvr !== null && lalu.cvr !== null && kini.cvr < lalu.cvr) {
    tantangan.push(`Konversi toko turun dari ${fCvr(lalu.cvr)} ke ${fCvr(kini.cvr)}`);
  }
  if (kini.gmv !== null && lalu.gmv !== null && kini.gmv < lalu.gmv) {
    tantangan.push(`GMV turun ${deltaTeks(kini.gmv, lalu.gmv)?.replace('−', '')} dibanding ${satuanPeriode} lalu`);
  }
  if (tantangan.length > 0) tulisLarik(isi, 's02.tantangan', tantangan.slice(0, 3).map((t) => ({ t })), 'u');

  const fokus: string[] = [];
  if (kini.roi !== null) fokus.push(`Naikkan ${labelRoi} dari ${fKali(kini.roi)} ke ≥${fKali(targetNaik(kini.roi) as number)}`);
  if (kini.gmvLivePerJam !== null) fokus.push(`Tingkatkan produktivitas LIVE, target ≥${fRp(targetNaik(kini.gmvLivePerJam) as number)}/jam`);
  if (kini.kreatorMenjual !== null) fokus.push(`Tambah kreator yang aktif menjual, dari ${fBil(kini.kreatorMenjual)} ke ${fBil(Math.ceil(targetNaik(kini.kreatorMenjual) as number))}`);
  if (fokus.length < 3 && kini.cvr !== null) fokus.push(`Naikkan konversi toko dari ${fCvr(kini.cvr)} ke ≥${fCvr(targetNaik(kini.cvr) as number)}`);
  if (fokus.length > 0) tulisLarik(isi, 's02.fokus', fokus.slice(0, 3).map((t) => ({ t })), 'u');
  set('s02.target', kini.gmv === null ? null : `Target bersama ${satuanPeriode} depan: GMV ${fRp(targetNaik(kini.gmv) as number)} (+${Math.round(KENAIKAN_TARGET * 100)}%)`, 'u');

  // ---- 03 business understanding --------------------------------------------
  if (st?.kategori) set('s03.profil.0.nilai', st.kategori);
  set('s03.profil.2.nilai', kini.aov === null ? null : `AOV ${fRp(kini.aov)}`);
  if (s.klien.kanalAktif.length > 0) set('s03.profil.3.nilai', s.klien.kanalAktif.join(' · '));
  if (st && st.usp.length > 0) set('s03.profil.5.nilai', st.usp.slice(0, 2).join(' · '));

  // ---- 04 scope of work -----------------------------------------------------
  if (s.kontrakBulan !== null) set('s04.angka.0.nilai', `${s.kontrakBulan} bln`);
  if (st?.kontenPerBulan != null && st.kolPerBulan != null) set('s04.angka.1.nilai', `${fBil(st.kontenPerBulan)} + ${fBil(st.kolPerBulan)}`);
  if (st?.budgetIklanPerBulan != null) set('s04.angka.3.nilai', fRp(st.budgetIklanPerBulan));
  if (st?.reviewFrekuensi) set('s04.angka.4.nilai', st.reviewFrekuensi);
  set('s04.scope.3.area', labelIklan);

  // ---- 05 store & channel audit ---------------------------------------------
  const indikator = (i: number, nilai: string | null, status: string | null) => {
    set(`s05.indikator.${i}.kini`, nilai);
    tulis(isi, `s05.indikator.${i}.status`, nilai === null ? 'Perlu data' : status ?? 'Perlu data', nilai === null ? 'p' : 'u');
  };
  const rating = st?.ratingToko ?? null;
  indikator(0, rating === null ? null : `${rating.toFixed(1).replace('.', ',')}★`, rating === null ? null : rating >= 4.5 ? 'Baik' : rating >= 4.2 ? 'Perhatian' : 'Kurang');
  // Skor pengalaman toko = Rating toko (keputusan pemilik 2026-12-22) — hanya Rating toko yang dipakai.
  const chat = L && 'layanan' in L ? L.layanan?.chat?.responseRate ?? null : null;
  indikator(1, chat === null ? null : persenBulat(chat), chat === null ? null : chat >= 0.9 ? 'Baik' : chat >= 0.8 ? 'Perhatian' : 'Kurang');
  indikator(2, null, null);
  const refund = s.tambahan?.refund ?? null;
  const refundKini = refund?.kini ?? null;
  const deltaRefund = deltaTeks(refundKini, refund?.lalu ?? null);
  indikator(
    3,
    refundKini === null ? null : `${fRp(refundKini)}${deltaRefund === null ? '' : ` (${deltaRefund})`}`,
    refundKini === null || refund?.lalu == null ? null : refundKini <= refund.lalu ? 'Baik' : 'Perhatian',
  );
  const penalti = L && 'layanan' in L ? L.layanan?.poinPenaltiTotal ?? null : null;
  indikator(4, penalti === null ? null : `${fBil(penalti)} poin penalti`, penalti === null ? null : penalti === 0 ? 'Baik' : 'Perhatian');
  indikator(5, null, null);
  set('s05.total', kini.gmv === null ? null : fRp(kini.gmv));
  const kanal = (L?.kanal.items ?? []).filter((k) => k.persen !== null && (k.gmv ?? 0) > 0);
  if (kanal.length > 0) {
    tulisLarik(isi, 's05.kanal', kanal.slice(0, 6).map((k) => ({ persen: persenTeks(k.persen as number, 1), nama: k.label })), 'd');
  } else {
    tulisLarik(isi, 's05.kanal', [{ persen: PD, nama: 'Rincian kanal' }], 'p', { nama: 'u' });
  }

  // ---- 06 performance trend -------------------------------------------------
  set('s06.kepalaGmv', `GMV per ${satuanPeriode} (Rp jt) · % vs ${satuanPeriode} sebelumnya`);
  if (s.tren.length > 0) {
    isi.s06.gmv = s.tren.map((t, i) => {
      const delta = i === 0 ? '' : deltaTeks(t.gmv, s.tren[i - 1].gmv) ?? '';
      return { label: t.label, nilai: t.gmv === null ? PD : jutaPolos(t.gmv), delta, _s: { label: 'd', nilai: t.gmv === null ? 'p' : 'd', delta: 'u' } };
    }) as typeof isi.s06.gmv;
    const adaIklan = s.tren.filter((t) => t.biayaIklan !== null || t.roi !== null);
    const titikIklan = adaIklan.length > 0 ? adaIklan : s.tren.slice(-1);
    isi.s06.biaya = titikIklan.map((t) => ({ label: t.label, nilai: t.biayaIklan === null ? PD : jutaPolos(t.biayaIklan), _s: { label: 'd', nilai: t.biayaIklan === null ? 'p' : 'd' } })) as typeof isi.s06.biaya;
    isi.s06.roi = titikIklan.map((t) => ({ label: t.label, nilai: t.roi === null ? PD : fKali(t.roi), _s: { label: 'd', nilai: t.roi === null ? 'p' : 'd' } })) as typeof isi.s06.roi;
  }
  set('s06.kepalaRoi', kini.roi === null ? `${labelRoi}` : `${labelRoi} · target ≥${fKali(targetNaik(kini.roi) as number)}`, kini.roi === null ? 'd' : 'u');
  const trenGmv = s.tren.filter((t) => t.gmv !== null && t.gmv > 0);
  const trenRoi = s.tren.filter((t) => t.roi !== null);
  if (trenGmv.length >= 2) {
    const a = trenGmv[0];
    const z = trenGmv[trenGmv.length - 1];
    const rasio = (z.gmv as number) / (a.gmv as number);
    const gerakGmv = rasio >= 1.5 ? `naik ${rasio.toFixed(1).replace('.', ',')}×` : rasio >= 1 ? `naik ${Math.round((rasio - 1) * 100)}%` : `turun ${Math.round((1 - rasio) * 100)}%`;
    let gerakRoi = '';
    let kalimatRoi = '';
    if (trenRoi.length >= 2) {
      const ra = trenRoi[0].roi as number;
      const rz = trenRoi[trenRoi.length - 1].roi as number;
      const arah = rz < ra * 0.97 ? 'turun' : rz > ra * 1.03 ? 'naik' : 'stabil';
      gerakRoi = `, efisiensi iklan ${arah}`;
      kalimatRoi = ` ${labelRoi} bergerak dari ${fKali(ra)} ke ${fKali(rz)}${z.biayaIklan !== null ? ` dengan biaya iklan ${fRp(z.biayaIklan)}` : ''}.`;
    }
    set('s06.judul', `Tren performa: GMV ${gerakGmv}${gerakRoi}`, 'u');
    set('s06.insight', `GMV ${gerakGmv} sejak ${a.label} (${fRp(a.gmv as number)} → ${fRp(z.gmv as number)}).${kalimatRoi} [Tambahkan sebab dan fokus periode berikutnya.]`, 'u');
  } else {
    set('s06.judul', 'Tren performa', 'u');
    set('s06.insight', null);
  }

  // ---- 07 funnel ------------------------------------------------------------
  // Shopee (arahan pemilik 2026-12-19): Impresi produk = Σ "Produk Unik Dilihat", Tambah ke
  // keranjang = Σ "Pengunjung Produk (Menambahkan Produk ke Keranjang)", Checkout = "Pesanan
  // Dibuat". TikTok: keranjang dari Ads Manager (Laporan PDT); impresi dan checkout tidak ada.
  const fp = s.tambahan?.funnelProduk ?? null;
  const impresi = fp?.impresi ?? null;
  const atc = fp?.atc ?? (L && L.tahap ? L.tahap.funnel.find((f) => f.kode === 'atc')?.nilai ?? null : null);
  const checkout = s.tambahan?.checkout ?? null;
  const langkah: (number | null)[] = [impresi, kini.pengunjung, atc, checkout, kini.pesanan];
  langkah.forEach((v, i) => set(`s07.funnel.${i}.nilai`, v === null ? null : angkaRingkas(v)));
  const turun = (atas: number | null, bawah: number | null, ket: string): string | null => {
    const r = bagi(bawah, atas);
    return r === null ? null : `↓ ${persenTeks(r, 1)} ${ket}`;
  };
  const lolos = [
    // Rasio klik memakai pasangan kolom yang SAMA butirnya (unik dilihat → unik diklik, per produk).
    turun(impresi, fp?.klik ?? null, 'klik produk'),
    turun(kini.pengunjung, atc, 'masuk keranjang'),
    turun(atc, checkout, 'checkout'),
    turun(checkout, kini.pesanan, 'jadi pesanan'),
  ];
  lolos.forEach((t, i) => tulis(isi, `s07.funnel.${i}.lolos`, t ?? `↓ ${PD}`, t === null ? 'p' : 'u'));

  // ---- 08 market & competitor ----------------------------------------------
  if (st && st.kompetitor.length > 0) {
    st.kompetitor.slice(0, 4).forEach((k, i) => set(`s08.titik.${i}.nama`, ringkasNama(k.nama, 24)));
  }

  // ---- 09 product & SKU -----------------------------------------------------
  const top = L?.produk?.top ?? [];
  const hero = top.slice(0, 2).map((p) => ringkasNama(p.namaProduk)).filter((x): x is string => x !== null);
  if (hero.length > 0) set('s09.kuadran.1.sku', hero.join(' · '), 'u');
  const lambat = top.filter((p) => p.kuadran === 'tidur' || p.kuadran === 'evaluasi').slice(-2).map((p) => ringkasNama(p.namaProduk)).filter((x): x is string => x !== null);
  if (lambat.length > 0) set('s09.kuadran.2.sku', lambat.join(' · '), 'u');
  // Sumbu margin: Interview & Riset Awal (Strategi B-3.3 — margin per SKU unggulan). SKU di
  // daftar itu adalah SKU TERLARIS, jadi margin ≥ ambang → Hero, di bawahnya → Traffic Puller.
  // Ambang = margin kotor brand (Strategi A-3) bila diisi, kalau tidak AMBANG_MARGIN_BAWAAN.
  // Yang tidak diisi AM tampil sebagai ajakan menulis PERKIRAAN (arahan pemilik 2026-12-19).
  const bermargin = (st?.skuMargin ?? []).filter((k): k is { nama: string; margin: number } => k.margin !== null);
  if (bermargin.length > 0) {
    const ambang = st?.marginKotor ?? AMBANG_MARGIN_BAWAAN;
    const tulisan = (k: { nama: string; margin: number }): string => `${ringkasNama(k.nama, 30)} (margin ${persenBulat(k.margin)})`;
    const tinggi = bermargin.filter((k) => k.margin >= ambang).map(tulisan);
    const rendah = bermargin.filter((k) => k.margin < ambang).map(tulisan);
    if (tinggi.length > 0) set('s09.kuadran.1.sku', tinggi.slice(0, 3).join(' · '));
    tulis(isi, 's09.kuadran.3.sku', rendah.length > 0 ? rendah.slice(0, 3).join(' · ') : PERKIRAAN_TRAFFIC, rendah.length > 0 ? 'd' : 'p');
    tulis(isi, 's09.kuadran.0.sku', PERKIRAAN_MARGIN, 'p');
  } else if (L || st) {
    tulis(isi, 's09.kuadran.0.sku', PERKIRAAN_MARGIN, 'p');
    tulis(isi, 's09.kuadran.3.sku', PERKIRAAN_TRAFFIC, 'p');
  }

  // ---- 10 diagnosis ---------------------------------------------------------
  const temuan: string[] = [];
  if (kini.roi !== null && lalu.roi !== null) temuan.push(`${labelRoi} ${fKali(lalu.roi)} → ${fKali(kini.roi)}`);
  if (kini.gmvLivePerJam !== null && lalu.gmvLivePerJam !== null) temuan.push(`GMV LIVE/jam ${deltaTeks(kini.gmvLivePerJam, lalu.gmvLivePerJam)}`);
  if (porsiMenjual !== null) temuan.push(`${persenTeks(porsiMenjual, 1)} kreator menjual`);
  if (kini.cvr !== null) temuan.push(`Konversi toko ${fCvr(kini.cvr)}`);
  if (temuan.length > 0) {
    tulisLarik(isi, 's10.akar', temuan.slice(0, 4).map((t) => ({ temuan: t, akar: '[hipotesis akar masalah]', aksi: '[aksi]' })), 'c', { temuan: 'u' });
  }

  // ---- 11 gap & priority ----------------------------------------------------
  const gap: Record<string, string>[] = [];
  const tambahGap = (nama: string, v: number | null, f: Fmt, turun = false, bulat = false) => {
    if (v === null) return;
    const t = turun ? (targetTurun(v) as number) : bulat ? Math.ceil(targetNaik(v) as number) : (targetNaik(v) as number);
    gap.push({ nama, kini: f(v), target: `${turun ? '≤' : bulat ? '' : '≥'}${f(t)}`, gap: `gap ${turun ? '−' : '+'}${Math.round(KENAIKAN_TARGET * 100)}%` });
  };
  tambahGap(labelRoi, kini.roi, fKali);
  tambahGap('Konversi toko', kini.cvr, fCvr);
  tambahGap('GMV LIVE per jam', kini.gmvLivePerJam, fRp);
  tambahGap('Kreator menjual', kini.kreatorMenjual, fBil, false, true);
  tambahGap('Rasio biaya iklan', kini.rasioIklan, fPersen, true);
  if (gap.length > 0) tulisLarik(isi, 's11.gap', gap, 'u', { nama: 'd', kini: 'd' });
  if (st && st.quickWin.length > 0) tulisLarik(isi, 's11.quick', st.quickWin.slice(0, 3).map((t) => ({ t: ringkasNama(t, 60) as string })), 'd');
  if (st && st.pilar.length > 0) tulisLarik(isi, 's11.major', st.pilar.slice(0, 3).map((t) => ({ t: ringkasNama(t, 60) as string })), 'd');

  // ---- 12 brand & content ---------------------------------------------------
  if (st?.kontenPerBulan != null) set('s12.kepalaPilar', `Pilar konten · min. ${fBil(st.kontenPerBulan)} konten / bulan`);
  if (st && st.usp.length > 0) set('s12.pesan', st.usp[0], 'u');
  if (st && st.pantangan.length > 0) set('s12.klaim', `Hindari: ${st.pantangan.slice(0, 4).join('; ')}.`);

  // ---- 13 operational execution ---------------------------------------------
  if (kini.gmvLivePerJam !== null) set('s13.kanal.1.kpi', `GMV/jam ≥${fRp(targetNaik(kini.gmvLivePerJam) as number)}`, 'u');
  if (kini.kreatorMenjual !== null) set('s13.kanal.2.kpi', `Kreator menjual ≥${fBil(Math.ceil(targetNaik(kini.kreatorMenjual) as number))}`, 'u');
  set('s13.kanal.4.kanal', labelIklan);
  if (kini.roi !== null) set('s13.kanal.4.kpi', `${tiktok ? 'ROI' : 'ROAS'} ≥${fKali(targetNaik(kini.roi) as number)}`, 'u');

  // ---- 14 budget & advertising ----------------------------------------------
  if (kini.roi !== null) {
    const targetRoi = targetNaik(kini.roi) as number;
    set('s14.pita.2.syarat', `${tiktok ? 'ROI' : 'ROAS'} ≥ ${fKali(targetRoi)} (target) & GMV naik`, 'u');
    if (kini.biayaIklan !== null && !mingguan) {
      const sk = [
        { nama: 'Konservatif', iklan: kini.biayaIklan * 0.8, roi: kini.roi },
        { nama: 'Realistis', iklan: kini.biayaIklan, roi: targetRoi },
        { nama: 'Optimistis', iklan: kini.biayaIklan * 1.2, roi: targetRoi * 1.1 },
      ];
      tulisLarik(isi, 's14.skenario', sk.map((x) => ({ roi: `${tiktok ? 'ROI' : 'ROAS'} ${fKali(x.roi)}`, gmv: fRp(x.iklan * x.roi), nama: x.nama, iklan: `iklan ${fRp(x.iklan)}` })), 'u', { nama: 'd' });
    }
  }

  // ---- 15 roadmap -----------------------------------------------------------
  if (st && st.fase.length >= 3) st.fase.slice(0, 3).forEach((f, i) => set(`s15.bulan.${i}.t`, `Bulan ${i + 1} · ${ringkasNama(f, 22)}`));
  set('s15.baris.4.nama', labelIklan);

  // ---- 16 KPI scorecard -----------------------------------------------------
  const skor = (nama: string, k: number | null, l: number | null, f: Fmt, bulat = false): { b: Record<string, string>; s: Record<string, StatusIsi> } => {
    const acuan = onboarding ? k : l;
    const tRaw = targetNaik(acuan);
    const t = tRaw === null ? null : bulat ? Math.ceil(tRaw) : tRaw;
    const cap = onboarding ? null : bagi(k, t);
    const status = statusCapaian(cap);
    return {
      b: {
        nama,
        baseline: acuan === null ? PD : f(acuan),
        target: t === null ? PD : `${bulat ? '' : '≥'}${f(t)}`,
        aktual: onboarding ? '—' : k === null ? PD : f(k),
        capaian: onboarding ? '—' : cap === null ? PD : persenBulat(cap),
        status: onboarding ? '—' : status ?? 'Perlu data',
      },
      s: {
        nama: 'd',
        baseline: acuan === null ? 'p' : 'd',
        target: t === null ? 'p' : 'u',
        aktual: onboarding ? 'u' : k === null ? 'p' : 'd',
        capaian: onboarding ? 'u' : cap === null ? 'p' : 'u',
        status: onboarding ? 'u' : status === null ? 'p' : 'u',
      },
    };
  };
  const skorBaris = [
    skor('GMV', kini.gmv, lalu.gmv, fRp),
    skor('Pesanan', kini.pesanan, lalu.pesanan, fBil, true),
    skor(labelRoi, kini.roi, lalu.roi, fKali),
    skor('Konversi toko', kini.cvr, lalu.cvr, fCvr),
    skor('GMV LIVE / jam', kini.gmvLivePerJam, lalu.gmvLivePerJam, fRp),
    skor('Kreator menjual', kini.kreatorMenjual, lalu.kreatorMenjual, fBil, true),
    skor('Konten tayang', kini.kontenTayang, lalu.kontenTayang, fBil, true),
  ];
  isi.s16.kpi = skorBaris.map((x) => ({ ...x.b, _s: x.s })) as typeof isi.s16.kpi;

  const sesiTop = L?.sesiLive?.top[0] ?? null;
  const jamTop = jamSesi(sesiTop?.waktuPosting ?? null);
  // Slot terbaik = blok 3 jam ber-GMV/jam tertinggi (`slotLiveTerbaik`); bila belum ada blok
  // yang memenuhi syarat, jatuh ke jam mulai sesi ber-GMV tertinggi.
  const slot = s.tambahan?.live?.slot ?? null;
  const slotTeks = slot === null ? null : `${dua(slot.mulaiJam)}.00–${dua(slot.mulaiJam + JAM_PER_SLOT)}.00`;
  const jamTerbaik = slot !== null
    ? `${slotTeks} (${fRp(slot.gmvPerJam)}/jam · ${fBil(slot.sesi)} sesi)`
    : jamTop === null ? null : `Mulai ${jamTop} (sesi GMV tertinggi${sesiTop?.gmv != null ? `, ${fRp(sesiTop.gmv)}` : ''})`;
  const kreatorTop = (L?.kreator?.top ?? []).slice(0, 3).map((k) => `@${k.handle.replace(/^@/, '')}`);
  const skuTop = top.slice(0, 3).map((p) => ringkasNama(p.namaProduk, 30)).filter((x): x is string => x !== null);
  // Konten winning = 5 video dengan penjualan tertinggi, toko + afiliasi (arahan pemilik 2026-12-19).
  const videoTop = (s.tambahan?.videoTop ?? []).slice(0, 5);
  const namaVideo = (v: { handle: string | null; akunToko: boolean }): string => (v.handle ? `@${v.handle.replace(/^@/, '')}` : v.akunToko ? 'Video toko' : 'Video kreator');
  set('s16.menang.0.nilai', videoTop.length > 0 ? videoTop.map((v) => `${namaVideo(v)} ${fRp(v.gmv)}`).join(' · ') : null);
  set('s16.menang.1.nilai', jamTerbaik, 'u');
  const promoTop = L && 'promo' in L && L.promo ? [...L.promo.diskonPerTipe].sort((a, b) => (b.penjualanSiapDikirim ?? 0) - (a.penjualanSiapDikirim ?? 0))[0] ?? null : null;
  set('s16.menang.2.nilai', promoTop && promoTop.penjualanSiapDikirim !== null ? `${promoTop.tipe} (${fRp(promoTop.penjualanSiapDikirim)})` : null);
  set('s16.menang.3.nilai', kreatorTop.length > 0 ? kreatorTop.join(' · ') : null);
  set('s16.menang.4.nilai', skuTop.length > 0 ? skuTop.join(' · ') : null);

  // ---- 17 risk & next steps -------------------------------------------------
  if (st && st.risiko.length > 0) {
    tulisLarik(
      isi,
      's17.risiko',
      st.risiko.slice(0, 5).map((r) => ({
        judul: ringkasNama(r.risiko, 70) as string,
        akibat: r.mitigasi ? `Mitigasi: ${ringkasNama(r.mitigasi, 150)}` : '[akibat bila tidak ditangani]',
        p: String(Math.min(3, Math.max(1, Math.round(r.kemungkinan)))),
        d: '2',
      })),
      'd',
      { d: 'c' },
    );
  }

  // ---- L1 market overview ---------------------------------------------------
  if (st && st.kataKunci.length > 0) tulisLarik(isi, 'l1.utama', st.kataKunci.slice(0, 4).map((t) => ({ t: ringkasNama(t, 28) as string })), 'u');
  if (st && st.tanggalBesar.length > 0) set('l1.kartu.2.nilai', st.tanggalBesar.slice(0, 3).map((t) => t.nama).join(' · '));

  // ---- L2 competitor benchmark ----------------------------------------------
  if (st && st.kompetitor.length > 0) {
    const kolom = ['a', 'b', 'c'] as const;
    st.kompetitor.slice(0, 3).forEach((k, i) => {
      set(`l2.kolom.${i}.t`, ringkasNama(k.nama, 24));
      if (k.harga !== null) set(`l2.baris.2.${kolom[i]}`, fRp(k.harga));
      if (k.terjualPerBulan !== null || k.rating !== null) {
        set(`l2.baris.3.${kolom[i]}`, [k.terjualPerBulan !== null ? `${angkaRingkas(k.terjualPerBulan)}/bln` : null, k.rating !== null ? `${k.rating.toFixed(1).replace('.', ',')}★` : null].filter(Boolean).join(' · '));
      }
      if (k.aktivitas.length > 0) set(`l2.baris.5.${kolom[i]}`, ringkasNama(k.aktivitas.join(', '), 44));
    });
  }
  set('l2.kolom.3.t', s.klien.nama);
  if (hero.length > 0) set('l2.baris.1.klien', hero[0]);
  if (rating !== null) set('l2.baris.3.klien', `${rating.toFixed(1).replace('.', ',')}★`);

  // ---- L4 channel deep-dive -------------------------------------------------
  const video = L?.video ?? null;
  // Shopee tidak punya rincian per video; ringkasan Video Shopee (satu baris per periode,
  // basis siap dikirim — sama dengan KPI) mengisi GMV dan CTR-nya.
  const videoShopee = L && 'videoShopee' in L ? L.videoShopee ?? null : null;
  const gmvVideo = kini.gmvVideo ?? videoShopee?.gmvSiapDikirim ?? null;
  set('l4.kanal.0.m.0.nilai', gmvVideo === null ? null : fRp(gmvVideo));
  const medianVv = s.tambahan?.medianVvToko ?? null;
  set('l4.kanal.0.m.1.nilai', medianVv === null ? null : fBil(Math.round(medianVv)));
  const ctrVideo = bagi(video?.klikProduk ?? null, video?.vv ?? null) ?? bagi(videoShopee?.klikProduk ?? null, videoShopee?.ditonton ?? null);
  set('l4.kanal.0.m.2.nilai', ctrVideo === null ? null : persenTeks(ctrVideo, 2), 'u');
  set('l4.kanal.0.m.3.nilai', kini.kontenTayang === null ? null : fBil(kini.kontenTayang));
  // Kartu L4 hanya muat dua baris per catatan, jadi masing-masing SATU video dengan judulnya
  // (judul terisi sejak parser PDT versi 11). Lima video terlaris lengkapnya ada di slide 16.
  const baik = videoTop[0] ?? null;
  set('l4.kanal.0.c.0.t', baik === null ? null : [kutipJudul(baik.judul, 22), namaVideo(baik), fRp(baik.gmv)].filter(Boolean).join(' '));
  // Perlu dievaluasi: video akun toko bertayangan terbanyak yang belum menghasilkan penjualan.
  const evaluasi = (s.tambahan?.videoEvaluasi ?? [])[0] ?? null;
  set('l4.kanal.0.c.1.t', evaluasi === null ? null : `${kutipJudul(evaluasi.judul, 22) ?? 'Video toko'} · ${angkaRingkas(evaluasi.vv)} tayangan · Rp0`, 'u');

  set('l4.kanal.1.m.0.nilai', kini.gmvLive === null ? null : fRp(kini.gmvLive));
  set('l4.kanal.1.m.1.nilai', kini.jamLive === null ? null : kini.jamLive.toFixed(1).replace('.', ','));
  set('l4.kanal.1.m.2.nilai', kini.gmvLivePerJam === null ? null : fRp(kini.gmvLivePerJam));
  const ctorLive = s.tambahan?.live?.ctor ?? null;
  set('l4.kanal.1.m.3.nilai', ctorLive === null ? null : persenTeks(ctorLive, 2));
  set('l4.kanal.1.c.0.t', slotTeks ?? (jamTop === null ? null : `mulai ${jamTop}`), 'u');
  set('l4.kanal.1.c.1.t', sesiTop?.creatorHandle ? `@${sesiTop.creatorHandle.replace(/^@/, '')}` : sesiTop?.akunToko ? 'akun toko' : null, 'u');

  set('l4.kanal.2.m.0.nilai', kini.gmvAfiliasi === null ? null : fRp(kini.gmvAfiliasi));
  set('l4.kanal.2.m.1.label', 'Kontribusi ke GMV');
  set('l4.kanal.2.m.1.nilai', kini.kontribusiAfiliasi === null ? null : persenTeks(kini.kontribusiAfiliasi, 1));
  set('l4.kanal.2.m.2.nilai', kini.kreatorMenjual === null ? null : fBil(kini.kreatorMenjual));
  const afiliatorBaru = s.tambahan?.afiliatorBaru ?? null;
  set('l4.kanal.2.m.3.nilai', afiliatorBaru === null ? null : fBil(afiliatorBaru), 'u');
  set('l4.kanal.2.c.0.t', kreatorTop.length > 0 ? kreatorTop.join(' · ') : null);
  set('l4.kanal.2.c.1.label', 'Belum menjual:');
  set('l4.kanal.2.c.1.t', kini.kreatorTotal !== null && kini.kreatorMenjual !== null ? `${fBil(kini.kreatorTotal - kini.kreatorMenjual)} kreator` : null, 'u');

  set('l4.kanal.3.nama', labelIklan);
  set('l4.kanal.3.m.0.nilai', kini.biayaIklan === null ? null : fRp(kini.biayaIklan));
  set('l4.kanal.3.m.1.label', tiktok ? 'ROI' : 'ROAS');
  set('l4.kanal.3.m.1.nilai', kini.roi === null ? null : fKali(kini.roi));
  set('l4.kanal.3.m.2.nilai', kini.gmvIklan === null ? null : fRp(kini.gmvIklan));
  const kamp = L?.kampanye ?? null;
  const kampLengkap = kamp !== null && kamp.top.length >= kamp.totalKampanye;
  const pesananIklan = kampLengkap ? kamp.top.reduce<number | null>((a, k) => (k.pesanan === null ? a : (a ?? 0) + k.pesanan), null) : null;
  // Biaya per pesanan: angka Laporan PDT (TikTok, metrik `cpa` tahap Conversion) bila ada;
  // kalau tidak, biaya ÷ Σ pesanan kampanye — hanya bila SEMUA kampanye terbawa di payload.
  const cpaLaporan = L && L.tahap ? L.tahap.blok.flatMap((b) => b.metrik).find((x) => x.kode === 'cpa')?.nilai ?? null : null;
  const cpa = cpaLaporan ?? bagi(kini.biayaIklan, pesananIklan);
  set('l4.kanal.3.m.3.nilai', cpa === null ? null : fRp(cpa), cpaLaporan !== null ? 'd' : 'u');
  set('l4.kanal.3.c.0.t', null);
  const boros = kamp ? [...kamp.top].filter((k) => k.biaya > 0).sort((a, b) => (a.roas ?? 0) - (b.roas ?? 0))[0] ?? null : null;
  set('l4.kanal.3.c.1.t', boros ? `${ringkasNama(boros.label, 34)} (${boros.roas === null ? 'tanpa penjualan' : fKali(boros.roas)})` : null, 'u');

  const heroItem = top[0] ?? null;
  set('l4.kanal.4.m.0.nilai', bagi(heroItem?.gmv ?? null, kini.gmv) === null ? null : persenTeks(bagi(heroItem?.gmv ?? null, kini.gmv) as number, 1), 'u');
  set('l4.kanal.4.m.1.nilai', heroItem?.cvr == null ? null : persenTeks(heroItem.cvr, 2));
  set('l4.kanal.4.m.2.nilai', kini.aov === null ? null : fRp(kini.aov));
  set('l4.kanal.4.m.3.nilai', null);
  set('l4.kanal.4.c.0.t', skuTop.length > 0 ? skuTop.join(' · ') : null);
  set('l4.kanal.4.c.1.t', lambat.length > 0 ? lambat.join(' · ') : null, 'u');

  return dok;
}
