/**
 * M23 §2A.3 Master Deck Lite — pengisi isi dari SUMBER.
 *
 * Aturan sama dengan `../isi-data.ts`: `d` data sistem, `u` usulan mesin
 * (turunan beraturan tertulis yang hanya merangkai angka), `p` perlu data —
 * tidak pernah nol atau perkiraan. Murni: tanpa DB, tanpa jam.
 *
 * Ambang yang dipakai mesin:
 * - acuan indikator toko = kolom "Acuan MEA" berkas contoh tim (chat ≥70%, rating ≥4,5);
 * - pola produk tiga bulan: naik/turun konsisten; `Lonjakan` bila bulan
 *   terakhir ≥ 3× bulan sebelumnya; selain itu fluktuatif;
 * - produk potensial = konversi tertinggi di luar produk dominan, dengan
 *   pengunjung minimal `MIN_PENGUNJUNG_POTENSIAL` (konversi dari segelintir
 *   pengunjung tidak bisa dibandingkan).
 */
import { salin, tulis, tulisLarik } from '../dok';
import type { BulanLite, ProdukLite, SumberDeck } from '../sumber';
import { angkaRingkas, bilangan, bulanPanjang, bulanPendek, deltaTeks, jutaPolos, kaliTeks, persenTeks, rpRingkas } from '../teks';
import { TEKS_PERLU_DATA, type MasterDeckLiteDok, type Simpul, type StatusIsi } from '../types';
import { ISTILAH } from './templat';

const PD = TEKS_PERLU_DATA;
export const MIN_PENGUNJUNG_POTENSIAL = 100;

const bagi = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : a / b);
const rpPenuh = (n: number): string => `Rp${bilangan(n)}`;
const desimal = (n: number, digit = 2): string => kaliTeks(n, digit).slice(0, -1);
const labelBulan = (awal: string): string => `${bulanPendek(awal)} '${awal.slice(2, 4)}`;

function potong(nama: string, maks: number): string {
  const t = nama.replace(/\s+/g, ' ').trim();
  return t.length > maks ? `${t.slice(0, maks - 1).trimEnd()}…` : t;
}

/** Satu baris tabel: kunci → [nilai | null, status bila ada]. `null` → `[perlu data]`. */
function baris(isi: Record<string, readonly [string | null, StatusIsi]>): Simpul {
  const keluar: Simpul = {};
  const s: Record<string, StatusIsi> = {};
  for (const [k, [v, st]] of Object.entries(isi)) {
    keluar[k] = v ?? PD;
    s[k] = v === null ? 'p' : st;
  }
  keluar._s = s;
  return keluar;
}

interface AngkaBulan {
  label: string;
  awal: string;
  gmv: number | null;
  bersih: number | null;
  pesanan: number | null;
  pengunjung: number | null;
  cvr: number | null;
  biaya: number | null;
  gmvIklan: number | null;
  roas: number | null;
  klik: number | null;
  tayangan: number | null;
  produkIklan: number | null;
  batal: number | null;
  rasioBatal: number | null;
  aov: number | null;
  bpp: number | null;
  rasioIklan: number | null;
}

function angkaBulan(b: BulanLite): AngkaBulan {
  const k = b.laporan?.kpi;
  const gmv = k?.gmv ?? null;
  const pesanan = k?.pesanan ?? null;
  const biaya = b.laporan?.iklan?.biaya ?? null;
  const aov = bagi(gmv, pesanan);
  const bpp = bagi(biaya, pesanan);
  return {
    label: labelBulan(b.awal), awal: b.awal, gmv, pesanan, pengunjung: k?.pengunjung ?? null, cvr: k?.cvr ?? null,
    bersih: gmv === null || b.refund === null ? null : gmv - b.refund,
    biaya, gmvIklan: b.laporan?.iklan?.gmv ?? null, roas: b.laporan?.iklan?.roas ?? null,
    klik: b.klikIklan, tayangan: b.tayanganIklan, produkIklan: b.produkIklan,
    batal: b.batal, rasioBatal: bagi(b.batal, b.penyebutBatal), aov, bpp, rasioIklan: bagi(biaya, gmv),
  };
}

/** Pola tiga bulan dari unit terjual. `null` bila salah satu bulan tidak ada datanya. */
export function polaProduk(unit: readonly (number | null)[]): string | null {
  const [a, b, c] = unit;
  if (a == null || b == null || c == null) return null;
  if (b > 0 && c >= 3 * b) return 'Lonjakan di bulan terakhir';
  if (b > a && c > b) return 'Naik konsisten';
  if (b < a && c < b) return 'Turun konsisten';
  if (b > a && c >= b * 0.95) return 'Naik lalu stabil';
  return 'Fluktuatif';
}

/** Dua produk berkonversi tertinggi di luar produk dominan. */
export function produkPotensial(produk: readonly ProdukLite[]): ProdukLite[] {
  return produk.slice(1)
    .filter((p) => p.pengunjung !== null && p.pengunjung >= MIN_PENGUNJUNG_POTENSIAL && p.pesanan !== null && p.pesanan > 0)
    .sort((a, b) => (b.pesanan as number) / (b.pengunjung as number) - (a.pesanan as number) / (a.pengunjung as number))
    .slice(0, 2);
}

export function isiLiteDariSumber(dokMasuk: MasterDeckLiteDok, s: SumberDeck): MasterDeckLiteDok {
  const dok = salin(dokMasuk);
  const isi = dok.isi;
  const L = s.lite ?? { bulan: [], produk: [], spk: { layanan: [], nomorSpk: null } };
  const ist = ISTILAH[s.platform];
  const set = (path: string, nilai: string | null, st: StatusIsi = 'd') => tulis(isi, path, nilai ?? PD, nilai === null ? 'p' : st);
  const pasang = (slide: Simpul, kunci: string, rows: Simpul[]) => { slide[kunci] = rows; };

  // Buang bulan kosong di DEPAN (toko baru); bulan data acuan selalu ikut.
  const semua = L.bulan.map(angkaBulan);
  const pertama = semua.findIndex((x) => x.gmv !== null || x.biaya !== null);
  const bulan = pertama === -1 ? [] : semua.slice(pertama);
  const kini = bulan[bulan.length - 1] ?? null;
  const berisi = bulan.filter((x) => x.gmv !== null);
  const awal = berisi.length > 1 ? berisi[0] : null;
  const rentang = bulan.length === 0 ? null : bulan.length === 1 ? bulan[0].label : `${bulan[0].label}–${bulan[bulan.length - 1].label}`;
  const nBulan = berisi.length;

  // ---- 01 sampul ------------------------------------------------------------
  set('t01.klien', s.klien.nama);
  set('t01.judul', `${s.klien.nama} di ${s.klien.platformLabel}`);
  set('t01.platform', s.klien.platformLabel);
  if (L.spk.layanan.length > 0) set('t01.paket', potong(L.spk.layanan.join(' · '), 110));
  if (rentang) set('t01.data', `Laporan PDT (dasbor toko ${rentang})`);

  // ---- 04 SPK ----------------------------------------------------------------
  if (s.strategi?.kategori) set('t04.spk.0.tentu', s.strategi.kategori);
  if (L.spk.layanan.length > 0) set('t04.spk.1.tentu', `${potong(L.spk.layanan.join(' · '), 90)}, ${s.klien.platformLabel}`);
  if (s.kontrakBulan !== null) set('t04.spk.4.tentu', `${s.kontrakBulan} bulan; hari ke-1 = iklan pertama aktif, bergeser bila data, akses, atau persetujuan tertunda`, 'u');
  if (L.spk.nomorSpk) {
    set('t04.sumber', `Sumber: SPK No. ${L.spk.nomorSpk}; Laporan PDT (biaya iklan ${kini?.label ?? 'bulan data'}). Grafik: hasil hitung per 30 hari, bukan anggaran final.`);
  }
  if (kini) set('t04.budget.0.label', `${kini.label} aktual`);
  set('t04.budget.0.nilai', kini?.biaya == null ? null : jutaPolos(kini.biaya));
  if (kini) set('t04.budget.1.label', `+20% dari ${bulanPendek(kini.awal)}`, 'u');
  set('t04.budget.1.nilai', kini?.biaya == null ? null : jutaPolos(kini.biaya * 1.2), 'u');

  // ---- 05 audit --------------------------------------------------------------
  const lap = s.laporan;
  const chat = lap && 'layanan' in lap ? lap.layanan?.chat?.responseRate ?? null : null;
  const rating = s.strategi?.ratingToko ?? null;
  const indikator = (i: number, nilai: string | null, baik: boolean) => {
    set(`t05.indikator.${i}.nilai`, nilai);
    set(`t05.indikator.${i}.status`, nilai === null ? null : baik ? 'Baik' : 'Kurang', 'u');
  };
  indikator(0, chat === null ? null : persenTeks(chat, 0), chat !== null && chat >= 0.7);
  indikator(1, rating === null ? null : desimal(rating, 1), rating !== null && rating >= 4.5);

  // ---- 06 performa toko --------------------------------------------------------
  const rb = (n: number | null, f: (x: number) => string): string | null => (n === null ? null : f(n));
  if (bulan.length > 0) {
    pasang(isi.t06, 'omzet', bulan.map((b) => baris({ label: [b.label, 'd'], kotor: [rb(b.gmv, jutaPolos), 'd'], bersih: [rb(b.bersih, jutaPolos), 'd'] })));
    pasang(isi.t06, 'bulan', bulan.map((b) => baris({
      bulan: [b.label, 'd'], kunjungan: [rb(b.pengunjung, bilangan), 'd'], pesanan: [rb(b.pesanan, bilangan), 'd'],
      konversi: [rb(b.cvr, (x) => persenTeks(x, 1)), 'd'], batal: [rb(b.batal, bilangan), 'd'], rasio: [rb(b.rasioBatal, (x) => persenTeks(x, 1)), 'd'],
    })));
  }
  if (kini?.gmv != null && awal?.gmv != null && awal.gmv > 0) {
    const kali = kini.gmv / awal.gmv;
    const total = berisi.reduce((a, b) => a + (b.gmv as number), 0);
    const gerak = kali >= 2 ? `naik ${kaliTeks(kali, 1)}` : kali >= 1 ? `naik ${deltaTeks(kini.gmv, awal.gmv)?.slice(1)}` : `turun ${deltaTeks(kini.gmv, awal.gmv)?.slice(1)}`;
    set('t06.judul', `Omzet ${gerak} dalam ${nBulan} bulan; ${bulanPanjang(kini.awal)} menyumbang ${persenTeks(kini.gmv / total, 0)} omzet periode`, 'u');
  }
  const catatanToko: string[] = [];
  if (kini?.cvr != null && awal?.cvr != null) {
    const traffic = bagi(kini.pengunjung, awal.pengunjung);
    const [dari, ke] = [persenTeks(awal.cvr, 1), persenTeks(kini.cvr, 1)];
    const gerak = dari === ke ? `tetap ${ke}` : `${kini.cvr < awal.cvr ? 'turun' : 'naik'} dari ${dari} ke ${ke}`;
    catatanToko.push(`Konversi ${gerak}${traffic !== null ? ` saat kunjungan menjadi ${kaliTeks(traffic, 1)}` : ''}`);
  }
  if (kini?.rasioBatal != null) catatanToko.push(`Pesanan dibatalkan ${persenTeks(kini.rasioBatal, 1)} di ${kini.label}`);
  if (catatanToko.length > 0) tulisLarik(isi, 't06.catatanCro', catatanToko.map((t) => ({ t })), 'u');

  // ---- 07 performa iklan ---------------------------------------------------------
  const adaIklan = bulan.filter((b) => b.biaya !== null);
  if (bulan.length > 0) {
    pasang(isi.t07, 'iklan', bulan.map((b) => baris({ label: [b.label, 'd'], biaya: [rb(b.biaya, jutaPolos), 'd'], omzet: [rb(b.gmvIklan, jutaPolos), 'd'] })));
    pasang(isi.t07, 'bulan', bulan.map((b) => baris({
      bulan: [b.label, 'd'], roas: [rb(b.roas, (x) => desimal(x)), 'd'], klik: [rb(b.klik, angkaRingkas), 'd'],
      bpk: [rb(bagi(b.biaya, b.klik), rpPenuh), 'd'], rasio: [rb(b.rasioIklan, (x) => persenTeks(x, 1)), 'd'], produk: [rb(b.produkIklan, bilangan), 'd'],
    })));
  }
  const roas = adaIklan.map((b) => b.roas).filter((x): x is number => x !== null);
  if (roas.length > 0 && kini?.rasioIklan != null) {
    const min = Math.min(...roas);
    const maks = Math.max(...roas);
    set('t07.judul', `${ist.rasio} ${min === maks ? desimal(min, 1) : `${desimal(min, 1)}–${desimal(maks, 1)}`}; biaya iklan setara ${persenTeks(kini.rasioIklan, 0)} omzet di ${bulanPanjang(kini.awal)}`, 'u');
  }
  if (kini?.roas != null && kini.roas > 0) {
    tulisLarik(isi, 't07.dti.dampak', [{ t: `${ist.rasio} ${desimal(kini.roas)} berarti tiap Rp1 iklan menghasilkan Rp${desimal(kini.roas)} omzet iklan; bila margin kotor di bawah ${persenTeks(1 / kini.roas, 0)}, iklan berpotensi rugi per pesanan` }], 'u');
  }
  const ctr = kini ? bagi(kini.klik, kini.tayangan) : null;
  if (kini && ctr !== null) {
    tulisLarik(isi, 't07.belum', [{ t: `CTR iklan ${kini.label}: ${persenTeks(ctr, 2)} (${angkaRingkas(kini.klik as number)} klik dari ${angkaRingkas(kini.tayangan as number)} tayangan) — bisa dipakai sebagai angka awal` }], 'u');
  }

  // ---- 08 AOV & pesanan ------------------------------------------------------------
  if (bulan.length > 0) {
    pasang(isi.t08, 'pesanan', bulan.map((b) => baris({ label: [b.label, 'd'], nilai: [rb(b.pesanan, bilangan), 'd'] })));
    pasang(isi.t08, 'bulan', bulan.map((b) => baris({
      bulan: [b.label, 'd'], aov: [rb(b.aov, rpPenuh), 'd'], bpp: [rb(b.bpp, rpPenuh), 'd'], rasio: [rb(bagi(b.bpp, b.aov), (x) => persenTeks(x, 0)), 'd'],
    })));
  }
  if (kini?.pesanan != null && awal?.pesanan != null && awal.pesanan > 0 && kini.aov !== null) {
    const kali = kini.pesanan / awal.pesanan;
    const gerak = kali >= 2 ? `naik ${kaliTeks(kali, 1)}` : `${kali >= 1 ? 'naik' : 'turun'} ${deltaTeks(kini.pesanan, awal.pesanan)?.slice(1)}`;
    set('t08.judul', `Pesanan ${gerak} dengan nilai per pesanan ${rpRingkas(kini.aov)}${kini.bpp === null ? '' : `; biaya iklan memakan ${persenTeks(kini.bpp / kini.aov, 0)} tiap pesanan`}`, 'u');
  }
  if (kini?.aov != null && kini.bpp !== null) {
    tulisLarik(isi, 't08.dti.dampak', [{ t: `Dengan AOV ${rpRingkas(kini.aov)}, biaya iklan ${rpRingkas(kini.bpp)} per pesanan harus tertutup margin kotor` }], 'u');
  }

  // ---- 09 sumber traffic --------------------------------------------------------------
  if (lap) {
    const live = lap.live;
    const video = lap.video;
    const af = lap.afiliasi;
    const kanal: [string, string | null, string | null][] = [
      ['Iklan', kini?.biaya == null ? null : kini.biaya > 0 ? 'Berjalan' : 'Tidak berjalan', kini?.tayangan != null ? `${angkaRingkas(kini.tayangan)} iklan dilihat` : kini?.biaya != null ? `Biaya ${rpRingkas(kini.biaya)}` : null],
      ['Affiliate', af === null ? null : af.produktif > 0 ? 'Berjalan' : 'Belum menjual', af === null ? null : `${bilangan(af.produktif)} kreator menjual${af.gmv === null ? '' : ` · ${rpRingkas(af.gmv)}`}`],
      ['Live', live === null ? null : live.sesi > 0 ? 'Berjalan' : 'Tidak berjalan', live === null ? null : `${bilangan(live.sesi)} sesi${live.gmv === null ? '' : ` · ${rpRingkas(live.gmv)}`}`],
      ['Video', video === null ? null : video.total > 0 ? 'Berjalan' : 'Tidak berjalan', video === null ? null : `${bilangan(video.total)} video${video.gmv === null ? '' : ` · ${rpRingkas(video.gmv)}`}`],
    ];
    pasang(isi.t09, 'kanal', kanal.map(([nama, status, ket]) => baris({ nama: [nama, 'd'], status: [status, 'u'], ket: [ket, 'd'] })));
  }

  // ---- 10–12 produk ----------------------------------------------------------------------
  const produk = L.produk;
  const tigaBulan = L.bulan.slice(-3);
  if (produk.length > 0) {
    tigaBulan.forEach((b, i) => set(`t10.b${i + 1 + (3 - tigaBulan.length)}`, labelBulan(b.awal)));
    pasang(isi.t10, 'produk', produk.slice(0, 5).map((p) => {
      const ada = p.unit.filter((u): u is number => u !== null);
      const rerata = ada.length === 0 ? null : ada.reduce((a, b) => a + b, 0) / ada.length;
      return baris({
        nama: [potong(p.nama, 34), 'd'], u1: [rb(p.unit[0] ?? null, bilangan), 'd'], u2: [rb(p.unit[1] ?? null, bilangan), 'd'], u3: [rb(p.unit[2] ?? null, bilangan), 'd'],
        rerata: [rb(rerata, (x) => desimal(x, 1)), 'd'], pola: [polaProduk(p.unit), 'u'],
      });
    }));
    const naik = produk.slice(0, 5).filter((p) => ['Naik konsisten', 'Lonjakan di bulan terakhir', 'Naik lalu stabil'].includes(polaProduk(p.unit) ?? ''));
    if (naik.length > 0) set('t10.judul', `${naik.length} dari ${Math.min(5, produk.length)} produk teratas naik dalam tiga bulan; ${potong(naik[0].nama, 40)} terbesar`, 'u');

    const dominan = produk[0];
    const porsi = bagi(dominan.gmv, kini?.gmv ?? null);
    const unitAkhir = dominan.unit[2] ?? null;
    const harga = bagi(dominan.gmv, unitAkhir);
    if (porsi !== null) set('t11.judul', `${potong(dominan.nama, 48)} menyumbang ${persenTeks(porsi, 1)} penjualan; jaga stok dan batasi perubahan`, 'u');
    set('t11.metrik.0.nilai', rb(porsi, (x) => persenTeks(x, 1)));
    set('t11.metrik.1.nilai', deltaTeks(dominan.gmv, dominan.gmvLalu));
    set('t11.metrik.3.nilai', rb(harga, rpRingkas));

    const potensial = produkPotensial(produk);
    potensial.forEach((p, i) => {
      set(`t12.produk.${i}.nama`, potong(p.nama, 60));
      set(`t12.produk.${i}.m1`, rb(p.pengunjung, bilangan));
      set(`t12.produk.${i}.m2`, rb(p.pesanan, bilangan));
      set(`t12.produk.${i}.m3`, rb(bagi(p.pesanan, p.pengunjung), (x) => persenTeks(x, 2)));
    });
    if (potensial.length === 2) {
      set('t12.judul', `${potong(potensial[0].nama, 32)} dan ${potong(potensial[1].nama, 32)} berkonversi tertinggi; layak didorong setelah klaim dan stok siap`, 'u');
    }

    pasang(isi.t15, 'harga', produk.slice(0, 5).map((p) => ({
      ...baris({ produk: [potong(p.nama, 40), 'd'], harga: [rb(bagi(p.gmv, p.unit[2] ?? null), rpPenuh), 'd'] }),
      banding: '[Produk setara: merek, ukuran, isi paket]',
      _s: { produk: 'd', harga: bagi(p.gmv, p.unit[2] ?? null) === null ? 'p' : 'd', banding: 'c' },
    })));

    // Peran SKU: dominan dijaga, dua potensial didorong, sisanya diuji — usulan, final di klien.
    const urut = [dominan, ...potensial, ...produk.slice(1).filter((p) => !potensial.includes(p))].slice(0, 5);
    urut.forEach((p, i) => {
      const cvr = bagi(p.pesanan, p.pengunjung);
      const porsiP = bagi(p.gmv, kini?.gmv ?? null);
      const bukti = [porsiP === null ? null : `${persenTeks(porsiP, 1)} penjualan`, cvr === null ? null : `konversi ${persenTeks(cvr, 2)}`, p.pengunjung === null ? null : `${bilangan(p.pengunjung)} pengunjung`].filter((x) => x !== null).join('; ');
      const peran = i === 0 ? 'Jaga (hero)' : i <= potensial.length ? 'Dorong' : 'Uji';
      set(`t18.sku.${i}.nama`, potong(p.nama, 48));
      set(`t18.sku.${i}.peran`, peran, 'u');
      set(`t18.sku.${i}.perlakuan`, i === 0 ? 'Budget stabil; tanpa perubahan besar' : peran === 'Dorong' ? 'Naik bertahap setelah PDP' : 'Uji tambah traffic 14 hari', 'u');
      if (bukti !== '') set(`t18.sku.${i}.bukti`, bukti);
      set(`t19.sku.${i}.nama`, potong(p.nama, 40));
    });
  }

  // ---- 13 & 16 riset pasar dari Strategi --------------------------------------------------
  const kata = s.strategi?.kataKunci ?? [];
  kata.slice(0, 6).forEach((k, i) => set(`t13.usulan.${i}.kueri`, k));
  kata.slice(0, 5).forEach((k, i) => set(`t16.kueri.${i}.kueri`, k));
  const pesaing = s.strategi?.kompetitor ?? [];
  if (pesaing.length > 0) {
    const grup = (isi.t16.kueri as Simpul[])[0];
    grup.pesaing = pesaing.slice(0, 4).map((k, i) => baris({
      nama: [`Pesaing ${i + 1}`, 'd'], toko: [k.nama, 'd'], harga: [rb(k.harga, rpPenuh), 'd'],
      rating: [k.rating === null && k.terjualPerBulan === null ? null : [k.rating === null ? null : desimal(k.rating, 1), k.terjualPerBulan === null ? null : `${angkaRingkas(k.terjualPerBulan)} terjual/bln`].filter((x) => x !== null).join(' · '), 'd'],
      kartu: [k.aktivitas.length > 0 ? k.aktivitas.join(' · ') : null, 'd'],
    }));
  }

  // ---- 03 ringkasan & 17 & 23 --------------------------------------------------------------
  const fakta: string[] = [];
  if (kini?.pesanan != null && awal?.pesanan != null) fakta.push(`Pesanan ${bilangan(awal.pesanan)} → ${bilangan(kini.pesanan)}`);
  if (kini?.gmv != null && awal?.gmv != null) fakta.push(`omzet ${rpRingkas(awal.gmv)} → ${rpRingkas(kini.gmv)} (${awal.label}–${kini.label})`);
  const porsiIklan = kini ? bagi(kini.gmvIklan, kini.gmv) : null;
  const kalimat: string[] = [];
  if (fakta.length > 0) kalimat.push(`${fakta.join(' dan ')}.`);
  if (kini && porsiIklan !== null && kini.rasioIklan !== null) {
    kalimat.push(`Omzet iklan ${bulanPanjang(kini.awal)} setara ${persenTeks(porsiIklan, 0)} omzet; biaya iklan ${persenTeks(kini.rasioIklan, 0)} omzet${kini.bpp === null ? '' : `, sekitar ${rpPenuh(kini.bpp)} per pesanan`}.`);
  }
  if (kalimat.length > 0) {
    set('t03.kartu.0.temuan', kalimat.join(' '), 'u');
    set('t23.kartu.1.isi', kalimat.join(' '), 'u');
  }
  if (kini?.bpp != null && kini.aov !== null) set('t17.baris.0.bukti', `${rpRingkas(kini.bpp)} per pesanan, ${persenTeks(kini.bpp / kini.aov, 0)} AOV`, 'u');

  // ---- catatan internal: sumber angka --------------------------------------------------------
  if (rentang) {
    const teks = `Laporan PDT ${s.klien.nama} (${s.klien.platformLabel}), ${rentang}, dari ekspor ${ist.pusat}`;
    for (const k of ['t03', 't06', 't07', 't08', 't09', 't10', 't11', 't12', 't18'] as const) {
      ((isi[k].catatan as Simpul).sumber as Simpul[]).unshift({ t: teks, _s: { t: 'd' } });
    }
  }
  if (L.spk.nomorSpk) ((isi.t04.catatan as Simpul).sumber as Simpul[]).unshift({ t: `SPK No. ${L.spk.nomorSpk}`, _s: { t: 'd' } });
  return dok;
}
