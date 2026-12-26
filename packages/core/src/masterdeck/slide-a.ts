/**
 * M23 Master Deck AM — builder slide 01–09. Tiap fungsi mengembalikan HTML isi
 * area konten (asal koordinat = kiri-atas area isi, 85×156 px pada kanvas 1280×720).
 * Ukuran & warna mengikuti deck acuan tim (lihat `css.ts`).
 */
import { angka, atribut, batasi, butir, donut, hapus, larik, lb, lencana, nilai, tambah, tinggiBatang, tx, WARNA_DONUT, type Ctx } from './saji';
import { LABEL_MODE, type ModeDeck } from './types';

// ---- 01 · Sampul -------------------------------------------------------------

const MODE_SAMPUL: readonly { mode: ModeDeck; sub: string; ket: string; slide: string }[] = [
  { mode: 'onboarding', sub: 'Awal kerja sama', ket: 'Kenali bisnis klien, temukan akar masalahnya, lalu sepakati strategi & target bersama. Pakai slide', slide: '2–17' },
  { mode: 'weekly', sub: 'Review 15–20 menit', ket: 'Lihat angka, cek tiap kanal, bahas kendala dan sepakati aksi. Pakai slide', slide: '2 · 6 · 7 · 13 · 14 · 16 · 17' },
  { mode: 'monthly', sub: 'Evaluasi & rencana', ket: 'Evaluasi strategi bersama dan rencanakan bulan berikutnya. Pakai slide', slide: '2 dan 5–17' },
];

export function slideS01(c: Ctx): string {
  const medan = (kunci: string, label: string, path: string) =>
    `<div><div class="sp-l">${lb(c, `s01.${kunci}`, label)}</div><div class="sp-v">${tx(c, path)}</div></div>`;
  const mode = MODE_SAMPUL.map(
    (m, i) => `<div class="sp-mode${m.mode === c.dok.mode ? ' aktif' : ''}">
<div class="sp-mode-kep"><span class="sp-chip">${LABEL_MODE[m.mode]}</span><span class="sp-sub">${lb(c, `s01.sub.${i}`, m.sub)}</span></div>
<div class="sp-ket">${lb(c, `s01.ket.${i}`, m.ket)} <b>${lb(c, `s01.slide.${i}`, m.slide)}</b>.</div></div>`,
  ).join('');
  return `<div class="sp-logo"><i role="img" aria-label="MEA Digital Marketing"></i></div>
<div class="sp-merek">${lb(c, 's01.merek', 'MEA DIGITAL AGENCY')}</div>
<div class="sp-judul">${lb(c, 's01.judul', 'Master Deck')}</div>
<div class="sp-medan">${medan('lKlien', 'Klien', 's01.klien')}${medan('lPlatform', 'Platform', 's01.platform')}${medan('lPeriode', 'Periode data', 's01.periode')}${medan('lAm', 'Account Manager', 's01.am')}</div>
<div class="sp-kartu"><div class="sp-tiga">${lb(c, 's01.tiga', '3 IN 1')}</div>${mode}</div>`;
}

// ---- 02 · Executive summary ---------------------------------------------------

export function slideS02(c: Ctx): string {
  const kpi = larik(c, 's02.kpi')
    .map((_, i) => {
      const p = `s02.kpi.${i}`;
      return `<div class="k kpi brs"><div class="kpi-l">${tx(c, `${p}.label`)}</div><div class="kpi-v">${tx(c, `${p}.nilai`)}</div><div class="kpi-k">${tx(c, `${p}.ket`)}</div><div class="kpi-s">${lencana(c, `${p}.status`)}</div>${hapus(c, 's02.kpi', i)}</div>`;
    })
    .join('');
  return `<div class="g-kpi" style="--n:${Math.max(1, larik(c, 's02.kpi').length)}">${kpi}</div>${tambah(c, 's02.kpi', '+ KPI')}
<div class="g3 s02-bawah">
<div class="k tua"><div class="jk">${lb(c, 's02.hTantangan', 'Tantangan saat ini')}</div>${butir(c, 's02.tantangan')}</div>
<div class="k"><div class="jk">${lb(c, 's02.hPeluang', 'Peluang pertumbuhan')}</div>${butir(c, 's02.peluang')}</div>
<div class="k aks"><div class="jk">${lb(c, 's02.hFokus', 'Fokus & target')}</div>${butir(c, 's02.fokus', { nomor: true })}<div class="btr b o">${tx(c, 's02.target')}</div></div>
</div>`;
}

// ---- 03 · Business understanding ---------------------------------------------

/** Kurva siklus bisnis: naik (garis utuh) sampai puncak, lalu turun (putus-putus). x,y pada kanvas 1280. */
function yKurva(x: number): number {
  if (x <= 918) {
    const t = batasi((x - 85) / 833, 0, 1);
    return 222 - 52 * (t * t * (3 - 2 * t));
  }
  const u = batasi((x - 918) / 276, 0, 1);
  return 170 + 48 * Math.pow(u, 1.7);
}

export function slideS03(c: Ctx): string {
  const tahap = larik(c, 's03.tahap');
  const n = Math.max(1, tahap.length);
  const posisi = batasi(Math.round(angka(c, 's03.posisi') ?? 0), 0, n);
  const lebar = (1109 - 13.5 * (n - 1)) / n;
  const pusat = (i: number) => 85 + i * (lebar + 13.5) + lebar / 2;
  const titik = (dari: number, sampai: number) => {
    const pts: string[] = [];
    for (let x = dari; x <= sampai; x += 12) pts.push(`${x.toFixed(0)},${(yKurva(x) - 150).toFixed(1)}`);
    pts.push(`${sampai},${(yKurva(sampai) - 150).toFixed(1)}`);
    return pts.join(' ');
  };
  const dot = posisi >= 1
    ? `<circle cx="${pusat(posisi - 1).toFixed(1)}" cy="${(yKurva(pusat(posisi - 1)) - 150).toFixed(1)}" r="9" fill="#EA580C" stroke="#FFFFFF" stroke-width="3"/>`
    : '';
  const kurva = `<svg class="s03-kurva" viewBox="0 0 1280 90" width="1280" height="90" aria-hidden="true">
<polyline points="${titik(85, 918)}" fill="none" stroke="#C2410C" stroke-width="4" stroke-linecap="round"/>
<polyline points="${titik(918, 1194)}" fill="none" stroke="#9A8F88" stroke-width="3" stroke-dasharray="12 9" stroke-linecap="round"/>${dot}</svg>`;
  const kartu = tahap
    .map((_, i) => {
      const p = `s03.tahap.${i}`;
      const aktif = i === posisi - 1;
      return `<div class="k thp brs${aktif ? ' aktif' : ''}">${aktif ? `<div class="thp-pos">${lb(c, 's03.posisiKlien', 'POSISI KLIEN')}</div>` : ''}<div class="jk">${tx(c, `${p}.nama`)}</div><div>${tx(c, `${p}.ket`)}</div><div><b>${lb(c, 's03.next', 'Next:')}</b> ${tx(c, `${p}.next`)}</div>${hapus(c, 's03.tahap', i)}</div>`;
    })
    .join('');
  const profil = larik(c, 's03.profil')
    .map((_, i) => `<div class="k prf brs"><div class="kpi-l">${tx(c, `s03.profil.${i}.label`)}</div><div class="b o">${tx(c, `s03.profil.${i}.nilai`)}</div>${hapus(c, 's03.profil', i)}</div>`)
    .join('');
  const lingkar = `<svg viewBox="0 0 120 120" width="119" height="119" aria-hidden="true"><circle cx="60" cy="60" r="59" fill="#FFEEE2" stroke="#F2DFD2"/><circle cx="60" cy="60" r="39" fill="#FB923C"/><circle cx="60" cy="60" r="20" fill="#C2410C"/></svg>`;
  return `${kurva}${atribut(c, 's03.posisi', 'Posisi klien, tahap ke- (1–5):')}
<div class="s03-tahap" style="--n:${n}">${kartu}</div>${tambah(c, 's03.tahap', '+ tahap')}
<div class="s03-bawah"><div class="s03-profil">${profil}${tambah(c, 's03.profil', '+ profil')}</div>
<div class="k s03-gc">${lingkar}<div><div class="jk">${lb(c, 's03.hGolden', 'Golden circle')}</div>
<div class="gc-b"><b>${lb(c, 's03.why', 'WHY')}</b> · ${tx(c, 's03.why')}</div><div class="gc-b"><b>${lb(c, 's03.how', 'HOW')}</b> · ${tx(c, 's03.how')}</div><div class="gc-b"><b>${lb(c, 's03.what', 'WHAT')}</b> · ${tx(c, 's03.what')}</div></div></div></div>`;
}

// ---- 04 · Scope of work -------------------------------------------------------

/** Baris area terbanyak yang masih muat di kotak slide 04; tombol tambah hilang sesudahnya. */
export const MAKS_BARIS_SCOPE = 12;

/** Kerapatan tabel lingkup kerja menurut jumlah area, supaya baris tambahan tidak keluar dari slide. */
function rapatScope(n: number): string {
  if (n <= 7) return '';
  if (n <= 10) return ' rapat';
  return ' rapat2';
}

export function slideS04(c: Ctx): string {
  const nScope = larik(c, 's04.scope').length;
  const angkaKartu = larik(c, 's04.angka')
    .map((_, i) => `<div class="k ang brs"><div class="kpi-v">${tx(c, `s04.angka.${i}.nilai`)}</div><div>${tx(c, `s04.angka.${i}.ket`)}</div>${hapus(c, 's04.angka', i)}</div>`)
    .join('');
  const scope = larik(c, 's04.scope')
    .map((_, i) => {
      const p = `s04.scope.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.area`)}</td><td>${tx(c, `${p}.agency`)}</td><td>${tx(c, `${p}.brand`)}</td><td>${lencana(c, `${p}.status`, 'tanda')}${hapus(c, 's04.scope', i)}</td></tr>`;
    })
    .join('');
  const siap = larik(c, 's04.kesiapan')
    .map((_, i) => `<div class="siap brs"><span>${tx(c, `s04.kesiapan.${i}.item`)}</span>${lencana(c, `s04.kesiapan.${i}.status`)}${hapus(c, 's04.kesiapan', i)}</div>`)
    .join('');
  return `<div class="g-ang" style="--n:${Math.max(1, larik(c, 's04.angka').length)}">${angkaKartu}</div>
<div class="s04-bawah"><div><table class="tb${rapatScope(nScope)}"><thead><tr><th style="width:19%">${lb(c, 's04.thArea', 'Area')}</th><th style="width:31%">${lb(c, 's04.thAgency', 'Agency MEA')}</th><th style="width:31%">${lb(c, 's04.thBrand', 'Brand')}</th><th>${lb(c, 's04.thStatus', 'Status')}</th></tr></thead><tbody>${scope}</tbody></table>${nScope < MAKS_BARIS_SCOPE ? tambah(c, 's04.scope', '+ tambah area') : ''}</div>
<div><div class="jk">${lb(c, 's04.hTimeline', 'Timeline scope of work')}</div><div class="siap-daftar">${siap}</div>${tambah(c, 's04.kesiapan')}</div></div>`;
}

// ---- 05 · Store & channel audit ----------------------------------------------

export function slideS05(c: Ctx): string {
  const baris = larik(c, 's05.indikator')
    .map((_, i) => {
      const p = `s05.indikator.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.nama`)}</td><td>${tx(c, `${p}.kini`)}</td><td>${tx(c, `${p}.benchmark`)}</td><td>${lencana(c, `${p}.status`, 'tanda')}${hapus(c, 's05.indikator', i)}</td></tr>`;
    })
    .join('');
  const kanal = larik(c, 's05.kanal');
  const seg = kanal.map((_, i) => angka(c, `s05.kanal.${i}.persen`));
  const tengah = `<div class="jk">${tx(c, 's05.total')}</div><div>${lb(c, 's05.totalLabel', 'GMV toko')}</div>`;
  const legenda = kanal
    .map((_, i) => `<div class="leg brs"><i style="background:${WARNA_DONUT[i % WARNA_DONUT.length]}"></i><span><b>${tx(c, `s05.kanal.${i}.persen`)}</b> ${tx(c, `s05.kanal.${i}.nama`)}</span>${hapus(c, 's05.kanal', i)}</div>`)
    .join('');
  return `<div class="s05"><div><table class="tb"><thead><tr><th style="width:33%">${lb(c, 's05.thIndikator', 'Indikator')}</th><th style="width:26%">${lb(c, 's05.thKini', 'Saat ini')}</th><th style="width:20%">${lb(c, 's05.thBenchmark', 'Benchmark')}</th><th>${lb(c, 's05.thStatus', 'Status')}</th></tr></thead><tbody>${baris}</tbody></table>${tambah(c, 's05.indikator')}
<div class="cat">${lb(c, 's05.catatanTabel', 'Campaign affiliate berjalan, bila rating toko memenuhi benchmark/standard')}</div></div>
<div class="k s05-kanan"><div class="jk">${lb(c, 's05.hKanal', 'Dari mana penjualan datang')}</div>
<div class="s05-donut">${donut(seg, 178, tengah)}<div class="leg-daftar">${legenda}${tambah(c, 's05.kanal', '+ kanal')}</div></div>
<div class="cat">${lb(c, 's05.catatanKanal', 'Catatan: GMV iklan dihitung terpisah, jadi tidak ikut dijumlahkan di sini.')}</div></div></div>`;
}

// ---- 06 · Performance trend ---------------------------------------------------

function grafikBatang(c: Ctx, path: string, opsi: { maksPx: number; lebar: number; warna: string; delta?: boolean }): string {
  const baris = larik(c, path);
  const tinggi = tinggiBatang(baris.map((_, i) => angka(c, `${path}.${i}.nilai`)), opsi.maksPx);
  const kolom = baris
    .map((_, i) => {
      const akhir = i === baris.length - 1;
      const p = `${path}.${i}`;
      const delta = opsi.delta ? `<div class="bt-d">${tx(c, `${p}.delta`)}</div>` : '';
      return `<div class="bt brs" style="width:${opsi.lebar}px">${delta}<div class="bt-v">${tx(c, `${p}.nilai`)}</div><div class="bt-b" style="height:${tinggi[i]}px;background:${akhir ? '#EA580C' : opsi.warna}"></div><div class="bt-l">${tx(c, `${p}.label`)}</div>${hapus(c, path, i)}</div>`;
    })
    .join('');
  return `<div class="bt-baris">${kolom}</div>${tambah(c, path, '+ periode')}`;
}

export function slideS06(c: Ctx): string {
  return `<div class="s06"><div class="k s06-kiri"><div class="jk">${tx(c, 's06.kepalaGmv')}</div>${grafikBatang(c, 's06.gmv', { maksPx: 205, lebar: 90, warna: '#FDBA8C', delta: true })}</div>
<div class="s06-kanan"><div class="k s06-kecil"><div class="jk">${tx(c, 's06.kepalaBiaya')}</div>${grafikBatang(c, 's06.biaya', { maksPx: 75, lebar: 115, warna: '#FDBA8C' })}</div>
<div class="k s06-kecil"><div class="jk">${tx(c, 's06.kepalaRoi')}</div>${grafikBatang(c, 's06.roi', { maksPx: 80, lebar: 115, warna: '#C2410C' })}</div></div></div>
<div class="k aks ins"><b>${lb(c, 's06.insight', 'Insight:')}</b> ${tx(c, 's06.insight')}</div>`;
}

// ---- 07 · Traffic & conversion ------------------------------------------------

const WARNA_FUNNEL = ['#C2410C', '#D9541A', '#E0661C', '#FB923C', '#EA580C'] as const;

export function slideS07(c: Ctx): string {
  const langkah = larik(c, 's07.funnel');
  const n = langkah.length;
  const funnel = langkah
    .map((_, i) => {
      const p = `s07.funnel.${i}`;
      const lebar = n <= 1 ? 667 : Math.round(253 + (667 - 253) * Math.pow((n - 1 - i) / (n - 1), 1.19));
      const warna = WARNA_FUNNEL[i % WARNA_FUNNEL.length];
      const gelap = warna === '#FB923C';
      const lolos = nilai(c, `${p}.lolos`);
      const gap = /gap/i.test(lolos);
      const panah = i < n - 1 || c.sunting ? `<div class="fn-l${gap ? ' gap' : ''}">${tx(c, `${p}.lolos`)}</div>` : '';
      return `<div class="fn brs" style="width:${lebar}px;background:${warna};color:${gelap ? '#431407' : '#FFFFFF'}"><span>${tx(c, `${p}.label`)}</span><span>${tx(c, `${p}.nilai`)}</span>${hapus(c, 's07.funnel', i)}</div>${panah}`;
    })
    .join('');
  const aida = larik(c, 's07.aida')
    .map((_, i) => {
      const p = `s07.aida.${i}`;
      return `<div class="aida brs"><div class="aida-t">${tx(c, `${p}.tahap`)}</div><div><div>${tx(c, `${p}.konten`)}</div><div class="b o">${tx(c, `${p}.kpi`)}</div></div>${hapus(c, 's07.aida', i)}</div>`;
    })
    .join('');
  return `<div class="s07"><div class="fn-kol">${funnel}${tambah(c, 's07.funnel', '+ tahap')}</div>
<div class="k s07-kanan"><div class="jk">${lb(c, 's07.hAida', 'Perjalanan pembeli: konten & KPI tiap tahap')}</div>${aida}${tambah(c, 's07.aida')}</div></div>`;
}

// ---- 08 · Market & competitor -------------------------------------------------

export function slideS08(c: Ctx): string {
  const persona = larik(c, 's08.persona')
    .map((_, i) => {
      const p = `s08.persona.${i}`;
      return `<div class="k prs brs"><div class="prs-kep"><span class="prs-kode">${tx(c, `${p}.kode`)}</span><div><div class="b o">${tx(c, `${p}.nama`)}</div><div>${tx(c, `${p}.peran`)}</div></div></div>
<div><b>${lb(c, 's08.lMasalah', 'Masalah:')}</b> ${tx(c, `${p}.masalah`)}</div><div><b>${lb(c, 's08.lPemicu', 'Pemicu beli:')}</b> ${tx(c, `${p}.pemicu`)}</div><div><b>${lb(c, 's08.lKanal', 'Kanal:')}</b> ${tx(c, `${p}.kanal`)}</div>${hapus(c, 's08.persona', i)}</div>`;
    })
    .join('');
  // Area plot: 555×253 px, asal kiri-bawah. x,y = 0–100.
  const titik = larik(c, 's08.titik').map((_, i) => {
    const p = `s08.titik.${i}`;
    const x = batasi(angka(c, `${p}.x`) ?? 50, 0, 100);
    const y = batasi(angka(c, `${p}.y`) ?? 50, 0, 100);
    return { i, p, x, y, px: 14 + (x / 100) * 555, py: 13 + (1 - y / 100) * 253, jenis: nilai(c, `${p}.jenis`) };
  });
  const klien = titik.find((t) => t.jenis === 'klien');
  const target = titik.find((t) => t.jenis === 'target');
  const panah = klien && target
    ? `<svg class="peta-panah" viewBox="0 0 581 280" width="581" height="280" aria-hidden="true"><defs><marker id="mdp" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#EA580C"/></marker></defs><line x1="${(klien.px + 8).toFixed(1)}" y1="${(klien.py - 5).toFixed(1)}" x2="${(target.px - 10).toFixed(1)}" y2="${(target.py + 6).toFixed(1)}" stroke="#EA580C" stroke-width="2.5" stroke-dasharray="8 6" marker-end="url(#mdp)"/></svg>`
    : '';
  const dots = titik
    .map((t) => {
      const kiri = t.jenis === 'klien';
      const label = `<span class="peta-nama">${tx(c, `${t.p}.nama`)}${c.sunting ? ` <span class="atur">x ${tx(c, `${t.p}.x`)} y ${tx(c, `${t.p}.y`)}</span>${hapus(c, 's08.titik', t.i)}` : ''}</span>`;
      return `<div class="peta-titik j-${t.jenis === 'klien' || t.jenis === 'target' ? t.jenis : 'kompetitor'}${kiri ? ' kiri' : ''} brs" style="left:${t.px.toFixed(1)}px;top:${t.py.toFixed(1)}px"><i></i>${label}</div>`;
    })
    .join('');
  return `<div class="s08"><div class="s08-kiri">${persona}${tambah(c, 's08.persona', '+ persona')}</div>
<div><div class="k peta"><div class="peta-v"></div><div class="peta-h"></div><div class="peta-gap">${lb(c, 's08.gap', 'MARKET GAP')}</div>
<div class="peta-y abu">${lb(c, 's08.sumbuY', '↑ Uniqe Selling Proposition')}</div><div class="peta-x abu">${lb(c, 's08.sumbuX', 'Harga lebih tinggi →')}</div>${panah}${dots}</div>${tambah(c, 's08.titik', '+ titik')}
<div class="k pucat ins"><b>${lb(c, 's08.hPelajaran', 'Yang bisa kita pelajari dari kompetitor:')}</b> ${tx(c, 's08.pelajaran')}</div></div></div>`;
}

// ---- 09 · Product & SKU -------------------------------------------------------

export function slideS09(c: Ctx): string {
  const gaya = ['', ' tua', '', ' pucat'];
  const kuadran = larik(c, 's09.kuadran')
    .map((_, i) => {
      const p = `s09.kuadran.${i}`;
      return `<div class="k kdr${gaya[i % 4]}"><div class="jk">${tx(c, `${p}.nama`)}</div><div>${tx(c, `${p}.ket`)}</div><div class="b kdr-sku">${tx(c, `${p}.sku`)}</div></div>`;
    })
    .join('');
  const strategi = larik(c, 's09.strategi')
    .map((_, i) => `<tr class="brs"><td>${tx(c, `s09.strategi.${i}.kelompok`)}</td><td>${tx(c, `s09.strategi.${i}.strategi`)}${hapus(c, 's09.strategi', i)}</td></tr>`)
    .join('');
  return `<div class="s09"><div><div class="abu s09-y">${lb(c, 's09.sumbuY', '↑ Margin')}</div><div class="s09-kdr">${kuadran}</div><div class="abu s09-x">${lb(c, 's09.sumbuX', 'Kontribusi GMV →')}</div></div>
<div><table class="tb"><thead><tr><th style="width:26%">${lb(c, 's09.thKelompok', 'Kelompok')}</th><th>${lb(c, 's09.thStrategi', 'Strategi di iklan, konten, LIVE & promo')}</th></tr></thead><tbody>${strategi}</tbody></table>${tambah(c, 's09.strategi')}
<div class="k aks ins s09-usul"><b>${lb(c, 's09.hUsulan', 'Usulan paket sesuai masalah kulit:')}</b> ${tx(c, 's09.usulan')}</div></div></div>`;
}
