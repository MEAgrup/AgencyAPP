/**
 * M23 §2A Master Deck Lite — builder 24 slide. Koordinat (px, kanvas 1280×720)
 * diukur dari berkas contoh tim. Grafik digambar dari teks angka di slide, jadi
 * ikut berubah saat angkanya disunting.
 */
import { esc, hapus, larik, lb, nilai, tambah, tx, atribut, batasi, type Ctx } from '../saji';
import { angkaDariTeks } from '../teks';
import type { KunciSlideLite } from '../types';

const ORANYE = '#E9712B';
const ABU = '#BFB8B0';
const PUCAT = '#E4E0DB';

const kotak = (x: number, y: number, w: number, h?: number): string => `left:${x}px;top:${y}px;width:${w}px${h === undefined ? '' : `;height:${h}px`}`;
const no = (x: number, y: number, d: number, n: string): string => `<div class="lt-no1" style="${kotak(x, y, d, d)}">${n}</div>`;

function butir(c: Ctx, path: string): string {
  return larik(c, path).map((_, i) => `<div class="lt-bl brs">${tx(c, `${path}.${i}.t`)}${hapus(c, path, i)}</div>`).join('') + tambah(c, path, '+ poin');
}

function dti(c: Ctx, k: string, gaya = ''): string {
  const bagian = (kunci: string, judul: string): string => {
    const p = `${k}.dti.${kunci}`;
    return `<h4>${lb(c, `${k}.${kunci}`, judul)}</h4>${larik(c, p).map((_, i) => `<div class="lt-bt brs">${tx(c, `${p}.${i}.t`)}${hapus(c, p, i)}</div>`).join('')}${tambah(c, p, '+ poin')}`;
  };
  return `<div class="lt-dti"${gaya ? ` style="${gaya}"` : ''}>${bagian('dampak', 'DAMPAK')}${bagian('tindakan', 'TINDAKAN')}${bagian('indikator', 'INDIKATOR')}</div>`;
}

interface Kolom { k: string; judul: string; w: number; tebal?: boolean }
interface OpsiTabel { x: number; y: number; hKepala: number; hBaris: number; nomor?: number; kelas?: string; maksH?: number; kaki?: string }

/** Tabel larik. Bila barisnya bertambah melewati `maksH`, tinggi baris dan hurufnya merapat supaya tidak keluar slide. */
function tabel(c: Ctx, k: string, path: string, kolom: Kolom[], o: OpsiTabel): string {
  const baris = larik(c, path);
  const lebar = kolom.reduce((a, x) => a + x.w, 0) + (o.nomor ?? 0);
  const maksH = o.maksH ?? o.hKepala + o.hBaris * baris.length;
  const h = Math.min(o.hBaris, Math.floor((maksH - o.hKepala) / Math.max(1, baris.length)));
  const rapat = h < 26 ? ' mini' : h < 34 ? ' kecil' : '';
  const kepala = (o.nomor ? `<th style="width:${o.nomor}px">#</th>` : '') + kolom.map((x) => `<th style="width:${x.w}px">${lb(c, `${k}.k${x.k}`, x.judul)}</th>`).join('');
  const isi = baris.map((_, i) => {
    const sel = kolom.map((x, j) => `<td${x.tebal ? ' class="lt-b"' : ''}>${tx(c, `${path}.${i}.${x.k}`)}${j === kolom.length - 1 ? hapus(c, path, i) : ''}</td>`).join('');
    return `<tr style="height:${h}px">${o.nomor ? `<td>${i + 1}</td>` : ''}${sel}</tr>`;
  }).join('');
  return `<table class="lt-t${rapat}${o.kelas ? ` ${o.kelas}` : ''}" style="${kotak(o.x, o.y, lebar)}"><thead><tr style="height:${o.hKepala}px">${kepala}</tr></thead><tbody>${isi}${o.kaki ?? ''}</tbody></table>
${c.sunting ? `<div class="lt-a" style="${kotak(o.x, o.y - 21, 200)}">${tambah(c, path, '+ baris')}</div>` : ''}`;
}

function kotakIsi(c: Ctx, k: string, kunciJudul: string, judul: string, path: string, x: number, y: number, w: number, h: number): string {
  return `<div class="lt-k" style="${kotak(x, y, w, h)}"><div class="lt-h">${lb(c, `${k}.${kunciJudul}`, judul)}</div>${butir(c, path)}</div>`;
}

// ---- grafik --------------------------------------------------------------------

/** Batas atas sumbu dan langkahnya: 1 / 2 / 2,5 / 5 × 10ⁿ, sekitar lima garis. */
export function sumbu(maks: number): { atas: number; langkah: number } {
  if (!(maks > 0)) return { atas: 1, langkah: 1 };
  const kasar = maks / 5;
  const p = 10 ** Math.floor(Math.log10(kasar));
  const langkah = [1, 2, 2.5, 5, 10].map((m) => m * p).find((l) => l >= kasar) as number;
  return { atas: Math.ceil((maks * 1.04) / langkah) * langkah, langkah };
}
const teksSumbu = (n: number): string => (n >= 1000 ? String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(Number(n.toFixed(2))).replace('.', ','));

interface Seri { k: string; warna: string; nama?: string }

function angkaPath(c: Ctx, p: string): number | null {
  return angkaDariTeks(nilai(c, p));
}

function vGrafik(c: Ctx, kSlide: string, judul: string, path: string, seri: Seri[], x: number, y: number, w: number, h: number): string {
  const rows = larik(c, path);
  const semua = rows.flatMap((_, i) => seri.map((s) => angkaPath(c, `${path}.${i}.${s.k}`) ?? 0));
  const { atas, langkah } = sumbu(Math.max(0, ...semua));
  const garis: string[] = [];
  for (let v = 0; v <= atas + langkah / 1000; v += langkah) {
    const b = (v / atas) * 100;
    garis.push(`<div class="lt-gr${v === 0 ? ' nol' : ''}" style="bottom:${b.toFixed(2)}%"></div>${atas > 1 || langkah < 1 ? `<div class="lt-gt" style="top:${(100 - b).toFixed(2)}%">${teksSumbu(v)}</div>` : ''}`);
  }
  const grup = rows.map((_, i) => `<div class="lt-gg brs">${seri.map((s) => {
    const p = `${path}.${i}.${s.k}`;
    const v = angkaPath(c, p);
    return `<div class="lt-gb"><div class="lt-gv${v === null ? ' pd' : ''}">${tx(c, p)}</div><i style="height:${((batasi(v ?? 0, 0, atas) / atas) * 100).toFixed(2)}%;background:${s.warna}"></i></div>`;
  }).join('')}${hapus(c, path, i)}</div>`).join('');
  const legenda = seri.some((s) => s.nama)
    ? `<div class="lt-gl">${seri.map((s) => `<span><i style="background:${s.warna}"></i>${lb(c, `${kSlide}.g${s.k}`, s.nama ?? '')}</span>`).join('')}</div>`
    : '';
  return `<div class="lt-g" style="${kotak(x, y, w, h)}"><div class="lt-gj">${lb(c, `${kSlide}.grafik`, judul)}${tambah(c, path, '+ batang')}</div>
<div class="lt-gp">${garis.join('')}<div class="lt-gk">${grup}</div></div>
<div class="lt-gx">${rows.map((_, i) => `<div>${tx(c, `${path}.${i}.label`)}</div>`).join('')}</div>${legenda}</div>`;
}

interface SeriH { k: string; warna: string; nama?: string }

/** Batang mendatar berkelompok: satu baris per item, satu batang per seri. */
function hGrafik(c: Ctx, kSlide: string, judul: string, path: string, kunciNama: string, seri: SeriH[], o: { x: number; y: number; w: number; h: number; wNama: number; bisaTambah: boolean }): string {
  const rows = larik(c, path);
  const maks = Math.max(1e-9, ...rows.flatMap((_, i) => seri.map((s) => angkaPath(c, `${path}.${i}.${s.k}`) ?? 0)));
  const isi = rows.map((_, i) => `<div class="lt-ghb brs"><div class="lt-ghn" style="width:${o.wNama}px">${tx(c, `${path}.${i}.${kunciNama}`)}</div><div class="lt-ghs">${seri.map((s) => {
    const p = `${path}.${i}.${s.k}`;
    const v = angkaPath(c, p);
    return `<div class="lt-ghr"><i style="width:${((batasi(v ?? 0, 0, maks) / maks) * 78).toFixed(2)}%;background:${s.warna}"></i><span>${tx(c, p)}</span></div>`;
  }).join('')}</div>${o.bisaTambah ? hapus(c, path, i) : ''}</div>`).join('');
  const legenda = seri.some((s) => s.nama)
    ? `<div class="lt-gl">${seri.map((s) => `<span><i style="background:${s.warna}"></i>${s.nama}</span>`).join('')}</div>`
    : '';
  return `<div class="lt-g" style="${kotak(o.x, o.y, o.w, o.h)}"><div class="lt-gj">${lb(c, `${kSlide}.grafik`, judul)}${o.bisaTambah ? tambah(c, path, '+ batang') : ''}</div><div class="lt-gh">${isi}</div>${legenda}</div>`;
}

// ---- gambar --------------------------------------------------------------------

/**
 * Slot gambar. `slot` = path simpul yang punya daun `gid`. Sumber gambar adalah
 * rute API deck (asal yang sama, cek izin ulang tiap permintaan) — bukan URL luar.
 */
function gambar(c: Ctx, slot: string, ket: string, x: number, y: number, w: number, h: number, dalam = ''): string {
  const gid = nilai(c, `${slot}.gid`);
  const kecil = w < 120;
  const url = gid !== '' && c.urlGambar ? c.urlGambar(gid) : null;
  const isi = url
    ? `<img src="${esc(url)}" alt="${esc(ket)}">${dalam}`
    : `<div class="lt-ks">${c.sunting ? (kecil ? '<span>+ kartu</span>' : `<b>${esc(ket)}</b><span>Klik untuk memilih, tarik berkas ke sini,<br>atau arahkan kursor lalu Ctrl+V</span>`) : `<span>[gambar belum diunggah]</span>${kecil ? '' : `<span>${esc(ket)}</span>`}`}</div>${c.sunting ? dalam : ''}`;
  if (!c.sunting) return `<div class="lt-gm${kecil ? ' cil' : ''}" style="${kotak(x, y, w, h)}">${isi}</div>`;
  const alat = `<div class="lt-al"><button type="button" data-pilih="1">${url ? 'Ganti' : 'Pilih'}</button>${url ? `<button type="button" data-kosongkan="${esc(slot)}">Hapus</button>` : ''}</div>`;
  return `<div class="lt-gm${kecil ? ' cil' : ''}" style="${kotak(x, y, w, h)}" data-slot="${esc(slot)}" tabindex="0">${isi}${alat}</div>`;
}

/** Keterangan slot (teks alternatif gambar) — bidang kecil di penyunting saja. */
const ketGambar = (c: Ctx, slot: string, x: number, y: number): string =>
  c.sunting ? `<div class="lt-a" style="left:${x}px;top:${y}px">${atribut(c, `${slot}.ket`, 'Keterangan gambar:')}</div>` : '';

function metrik(c: Ctx, path: string, posisi: readonly [number, number][]): string {
  return larik(c, path).slice(0, posisi.length).map((_, i) => `<div class="lt-mt${i === 0 ? ' aks' : ''}" style="${kotak(posisi[i][0], posisi[i][1], 245, 91)}"><b>${tx(c, `${path}.${i}.nilai`)}</b><span>${tx(c, `${path}.${i}.ket`)}</span></div>`).join('');
}

// ---- slide ---------------------------------------------------------------------

function t01(c: Ctx): string {
  const r = (k: string, label: string, isi: string): string => `<tr><td>${lb(c, `t01.l${k}`, label)}</td><td>${isi}</td></tr>`;
  return `<svg class="lt-bulat" viewBox="0 0 1280 720" aria-hidden="true"><circle cx="1171.5" cy="115.5" r="249.5" stroke-width="16"/><circle cx="1229" cy="644" r="134.5" stroke-width="11"/></svg>
<div class="logo lt-lg" role="img" aria-label="MEA Digital Marketing"></div>
<div class="lt-a lt-b" style="${kotak(58, 176, 850)};font-size:16px;letter-spacing:.16em">${tx(c, 't01.pra')}</div>
<div class="lt-a lt-b" style="${kotak(58, 211, 850, 96)};font-size:52px;line-height:1.05;display:flex;align-items:center"><span>${tx(c, 't01.judul')}</span></div>
<div class="lt-a" style="${kotak(58, 314, 830)};font-size:22.67px;color:#FFF1E6;line-height:1.2">${tx(c, 't01.sub')}</div>
<table class="lt-tb"><tbody>${r('Klien', 'Klien', `${tx(c, 't01.klien')} · ${tx(c, 't01.platform')}`)}${r('Paket', 'Paket', tx(c, 't01.paket'))}${r('Kpi', 'KPI kontrak', tx(c, 't01.kpi'))}${r('Data', 'Data', tx(c, 't01.data'))}${r('Status', 'Status', tx(c, 't01.status'))}</tbody></table>
<div class="lt-a" style="${kotak(58, 612, 43, 43)};border-radius:50%;background:#fff"></div>
<div class="lt-a" style="${kotak(115, 612, 768, 43)};line-height:43px;color:#FFE0C7">${tx(c, 't01.penyusun')}</div>`;
}

function t02(c: Ctx): string {
  const n = Math.max(5, larik(c, 't02.bagian').length);
  const jarak = Math.min(98, 490 / n);
  return larik(c, 't02.bagian').map((_, i) => {
    const p = `t02.bagian.${i}`;
    const y = 158 + i * jarak;
    return `<div class="brs"><div class="lt-hr${i % 2 === 0 ? ' aks' : ''}" style="top:${y}px">${tx(c, `${p}.huruf`)}</div>
<div class="lt-a" style="${kotak(154, y - 4, 922, 82)};display:flex;flex-direction:column;justify-content:center;gap:2px"><span class="lt-b" style="font-size:21.33px">${tx(c, `${p}.nama`)}</span><span class="lt-s" style="font-size:16px">${tx(c, `${p}.isi`)}</span></div>
<div class="lt-a lt-b" style="${kotak(1085, y, 144, 72)};line-height:72px;text-align:right;font-size:17.33px">${tx(c, `${p}.slide`)}</div></div>`;
  }).join('');
}

function t03(c: Ctx): string {
  return larik(c, 't03.kartu').slice(0, 3).map((_, i) => {
    const p = `t03.kartu.${i}`;
    const x = [48, 447, 847][i];
    return `<div class="lt-k" style="${kotak(x, 154, 380, 499)};padding:0"></div>${no(x + 19, 173, 40, String(i + 1))}
<div class="lt-a lt-b" style="${kotak(x + 72, 165, 294, 58)};display:flex;align-items:center;font-size:16px"><span>${tx(c, `${p}.judul`)}</span></div>
<div class="lt-a" style="${kotak(x + 19, 236, 342, 300)}"><div class="lt-b lt-s" style="font-size:13.33px">${lb(c, 't03.temuan', 'Temuan')}</div>${tx(c, `${p}.temuan`)}<div class="lt-b lt-s" style="font-size:13.33px;margin-top:13px">${lb(c, 't03.dampak', 'Dampak bisnis')}</div>${tx(c, `${p}.dampak`)}</div>
<div class="lt-a" style="${kotak(x + 26, 547, 328, 96)};display:flex;align-items:center"><span><span class="lt-b lt-o">${lb(c, 't03.putusan', 'Keputusan dibahas:')}</span> ${tx(c, `${p}.putusan`)}</span></div>`;
  }).join('');
}

function t04(c: Ctx): string {
  return `${tabel(c, 't04', 't04.spk', [{ k: 'item', judul: 'Item', w: 149 }, { k: 'tentu', judul: 'Ketentuan', w: 475 }, { k: 'pasal', judul: 'Pasal', w: 101 }], { x: 48, y: 154, hKepala: 52, hBaris: 48, maksH: 499 })}
${vGrafik(c, 't04', 'Budget iklan per 30 hari (Rp juta)', 't04.budget', [{ k: 'nilai', warna: ORANYE }], 797, 149, 437, 290)}
${kotakIsi(c, 't04', 'belumJudul', 'Belum diatur di SPK', 't04.belum', 797, 446, 437, 211)}`;
}

function t05(c: Ctx): string {
  const tanda = larik(c, 't05.penanda');
  const titik = tanda.map((_, i) => {
    const p = `t05.penanda.${i}`;
    const x = batasi(angkaPath(c, `${p}.x`) ?? 50, 0, 100);
    const y = batasi(angkaPath(c, `${p}.y`) ?? 50, 0, 100);
    return `<div class="lt-td" style="left:${x}%;top:${y}%"${c.sunting ? ` data-tanda="${p}" title="Geser untuk memindahkan penanda"` : ''}>${i + 1}</div>`;
  }).join('');
  const atur = c.sunting
    ? `<div class="lt-a" style="${kotak(48, 578, 413)};font-size:11px">Penanda angka (geser di gambar):<br>${tanda.map((_, i) => `<span class="brs atur">${i + 1}: x ${tx(c, `t05.penanda.${i}.x`)} y ${tx(c, `t05.penanda.${i}.y`)}${hapus(c, 't05.penanda', i)}</span>`).join('')}${tambah(c, 't05.penanda', '+ penanda')}</div>`
    : '';
  return `${gambar(c, 't05.gambar.0', nilai(c, 't05.gambar.0.ket'), 48, 154, 413, 295, titik)}${gambar(c, 't05.gambar.1', nilai(c, 't05.gambar.1.ket'), 48, 459, 413, 113)}
${ketGambar(c, 't05.gambar.0', 170, 132)}${ketGambar(c, 't05.gambar.1', 48, 644)}${atur}
${tabel(c, 't05', 't05.indikator', [{ k: 'nama', judul: 'Indikator', w: 110 }, { k: 'nilai', judul: 'Nilai', w: 110 }, { k: 'acuan', judul: 'Acuan MEA', w: 82 }, { k: 'status', judul: 'Status', w: 72 }], { x: 475, y: 154, hKepala: 40, hBaris: 40, maksH: 335 })}
${kotakIsi(c, 't05', 'hambatanJudul', 'Hambatan CTR di kartu produk', 't05.hambatan', 475, 499, 374, 158)}${dti(c, 't05')}`;
}

function t06(c: Ctx): string {
  return `${vGrafik(c, 't06', 'Omzet per bulan (Rp juta)', 't06.omzet', [{ k: 'kotor', warna: ORANYE, nama: 'Omzet' }, { k: 'bersih', warna: ABU, nama: 'Omzet bersih' }], 38, 147, 384, 509)}
${tabel(c, 't06', 't06.bulan', [{ k: 'bulan', judul: 'Bulan', w: 58 }, { k: 'kunjungan', judul: 'Kunjungan', w: 84 }, { k: 'pesanan', judul: 'Pesanan', w: 69 }, { k: 'konversi', judul: 'Konversi', w: 69 }, { k: 'batal', judul: 'Dibatalkan', w: 80 }, { k: 'rasio', judul: '% batal', w: 58 }], { x: 432, y: 154, hKepala: 40, hBaris: 48, maksH: 250, kelas: 'kecil' })}
${kotakIsi(c, 't06', 'catatanJudul', 'Catatan CRO', 't06.catatanCro', 432, 418, 418, 240)}${dti(c, 't06')}`;
}

function t07(c: Ctx): string {
  const tiktok = /tiktok/i.test(nilai(c, 't01.platform'));
  return `${vGrafik(c, 't07', 'Biaya vs omzet iklan (Rp juta)', 't07.iklan', [{ k: 'biaya', warna: ABU, nama: 'Biaya iklan' }, { k: 'omzet', warna: ORANYE, nama: 'Omzet iklan' }], 38, 149, 379, 509)}
${tabel(c, 't07', 't07.bulan', [{ k: 'bulan', judul: 'Bulan', w: 58 }, { k: 'roas', judul: tiktok ? 'ROI' : 'ROAS', w: 56 }, { k: 'klik', judul: 'Klik', w: 72 }, { k: 'bpk', judul: 'Biaya/klik', w: 77 }, { k: 'rasio', judul: '% omzet', w: 88 }, { k: 'produk', judul: 'Produk iklan', w: 71 }], { x: 427, y: 154, hKepala: 48, hBaris: 48, maksH: 258, kelas: 'kecil' })}
${kotakIsi(c, 't07', 'belumJudul', 'Bahan untuk menilai KPI', 't07.belum', 427, 427, 422, 230)}${dti(c, 't07')}`;
}

function t08(c: Ctx): string {
  return `${vGrafik(c, 't08', 'Jumlah pesanan per bulan', 't08.pesanan', [{ k: 'nilai', warna: ORANYE }], 38, 149, 413, 509)}
${tabel(c, 't08', 't08.bulan', [{ k: 'bulan', judul: 'Bulan', w: 77 }, { k: 'aov', judul: 'AOV', w: 96 }, { k: 'bpp', judul: 'Biaya iklan / pesanan', w: 115 }, { k: 'rasio', judul: '% dari AOV', w: 96 }], { x: 466, y: 154, hKepala: 44, hBaris: 44, maksH: 230 })}
${kotakIsi(c, 't08', 'peluangJudul', 'Peluang menaikkan nilai keranjang', 't08.peluang', 466, 398, 384, 259)}${dti(c, 't08')}`;
}

const kanalJalan = (status: string): boolean => /^(rutin|berjalan|aktif)/i.test(status.trim());

function t09(c: Ctx): string {
  const kartu = larik(c, 't09.kanal').slice(0, 4).map((_, i) => {
    const p = `t09.kanal.${i}`;
    const jalan = kanalJalan(nilai(c, `${p}.status`));
    return `<div class="lt-kn${jalan ? ' aks' : ''}" style="left:${[48, 250, 451, 653][i]}px;top:154px"><i>${jalan ? '✓' : '–'}</i><b>${tx(c, `${p}.nama`)}</b><b>${tx(c, `${p}.status`)}</b><span class="lt-s">${tx(c, `${p}.ket`)}</span></div>`;
  }).join('');
  return `${kartu}${tabel(c, 't09', 't09.peran', [{ k: 'kanal', judul: 'Kanal', w: 125 }, { k: 'peran', judul: 'Peran untuk KPI CTR', w: 451 }, { k: 'pelaksana', judul: 'Siapa yang menjalankan', w: 216 }], { x: 48, y: 418, hKepala: 58, hBaris: 58, maksH: 236 })}${dti(c, 't09')}`;
}

function t10(c: Ctx): string {
  const seri: SeriH[] = [{ k: 'u3', warna: ORANYE, nama: tx(c, 't10.b3') }, { k: 'u2', warna: ABU, nama: tx(c, 't10.b2') }, { k: 'u1', warna: PUCAT, nama: tx(c, 't10.b1') }];
  return `${hGrafik(c, 't10', 'Unit terjual per produk', 't10.produk', 'nama', seri, { x: 38, y: 149, w: 499, h: 509, wNama: 130, bisaTambah: false })}
${tabel(c, 't10', 't10.produk', [{ k: 'nama', judul: 'Produk', w: 130 }, { k: 'rerata', judul: 'Rerata', w: 58 }, { k: 'pola', judul: 'Pola', w: 110 }], { x: 552, y: 154, hKepala: 46, hBaris: 46, maksH: 280, kelas: 'kecil' })}
${kotakIsi(c, 't10', 'catatanJudul', 'Catatan CRO', 't10.catatanCro', 552, 446, 298, 211)}${dti(c, 't10')}`;
}

function t11(c: Ctx): string {
  return `${gambar(c, 't11.gambar.0', nilai(c, 't11.gambar.0.ket'), 48, 154, 499, 287)}${ketGambar(c, 't11.gambar.0', 48, 132)}
${metrik(c, 't11.metrik', [[48, 456], [302, 456], [48, 557], [302, 557]])}
${kotakIsi(c, 't11', 'alasanJudul', 'Mengapa produk ini dijaga', 't11.alasan', 562, 154, 288, 504)}${dti(c, 't11')}`;
}

function t12(c: Ctx): string {
  const m = (p: string, k: string, label: string, x: number, y: number, aks = false): string =>
    `<div class="lt-mt${aks ? ' aks' : ''}" style="${kotak(x, y, 149, 91)};padding:0 10px;font-size:12.67px"><b>${tx(c, `${p}.${k}`)}</b><span>${lb(c, `t12.${k}`, label)}</span></div>`;
  return larik(c, 't12.produk').slice(0, 2).map((_, i) => {
    const p = `t12.produk.${i}`;
    const y = [154, 408][i];
    return `${gambar(c, p, `Screenshot halaman ${nilai(c, `${p}.nama`)}`, 48, y, 317, 165)}
<div class="lt-a" style="${kotak(379, y, 470, 58)}"><span class="lt-b" style="font-size:16px">${tx(c, `${p}.nama`)}</span><br><span class="lt-s">${tx(c, `${p}.ket`)}</span></div>
${m(p, 'm1', 'Pengunjung produk', 379, y + 67)}${m(p, 'm2', 'Pesanan', 538, y + 67)}${m(p, 'm3', 'Konversi pesanan', 696, y + 67, true)}
<div class="lt-a" style="${kotak(379, y + 170, 470, 58)}"><b>${lb(c, 't12.arah', 'Arah:')}</b> ${tx(c, `${p}.arah`)}</div>`;
  }).join('') + dti(c, 't12');
}

function t13(c: Ctx): string {
  return `${hGrafik(c, 't13', 'Volume kata kunci teratas', 't13.kata', 'kata', [{ k: 'volume', warna: ORANYE }], { x: 38, y: 149, w: 451, h: 509, wNama: 162, bisaTambah: true })}
${tabel(c, 't13', 't13.usulan', [{ k: 'kueri', judul: 'Kueri usulan untuk produk toko', w: 226 }, { k: 'sku', judul: 'SKU tujuan', w: 120 }], { x: 504, y: 154, hKepala: 35, hBaris: 35, maksH: 352, kelas: 'kecil' })}
${kotakIsi(c, 't13', 'visJudul', 'Uji visibilitas', 't13.visibilitas', 504, 518, 346, 139)}${dti(c, 't13')}`;
}

function t14(c: Ctx): string {
  return `${gambar(c, 't14.gambar.0', nilai(c, 't14.gambar.0.ket'), 48, 154, 278, 497)}${ketGambar(c, 't14.gambar.0', 48, 132)}
${metrik(c, 't14.metrik', [[346, 154], [600, 154], [346, 254], [600, 254]])}
${tabel(c, 't14', 't14.unsur', [{ k: 'unsur', judul: 'Unsur kartu', w: 120 }, { k: 'acuan', judul: 'Acuan kategori', w: 202 }, { k: 'klien', judul: 'Toko klien', w: 182 }], { x: 346, y: 370, hKepala: 53, hBaris: 53, maksH: 283, kelas: 'kecil' })}${dti(c, 't14')}`;
}

function t15(c: Ctx): string {
  return `${gambar(c, 't15.gambar.0', nilai(c, 't15.gambar.0.ket'), 48, 154, 413, 305)}${ketGambar(c, 't15.gambar.0', 48, 132)}
${kotakIsi(c, 't15', 'alasanJudul', 'Mengapa rentang harga pasar belum bisa dipakai', 't15.alasan', 48, 475, 413, 182)}
${tabel(c, 't15', 't15.harga', [{ k: 'produk', judul: 'Produk toko', w: 130 }, { k: 'harga', judul: 'Harga rata-rata terjual', w: 114 }, { k: 'banding', judul: 'Pembanding yang setara', w: 130 }], { x: 475, y: 154, hKepala: 58, hBaris: 58, maksH: 350, kelas: 'kecil' })}
${kotakIsi(c, 't15', 'rumusJudul', 'Rumus setelah ada ≥ 3 sampel setara', 't15.rumus', 475, 514, 374, 144)}${dti(c, 't15')}`;
}

function t16(c: Ctx): string {
  const grup = larik(c, 't16.kueri');
  const nBaris = grup.reduce((a, _, i) => a + 1 + Math.max(1, larik(c, `t16.kueri.${i}.pesaing`).length), 0);
  const h = Math.min(42, Math.floor(457 / Math.max(1, nBaris)));
  const isi = grup.map((_, i) => {
    const p = `t16.kueri.${i}`;
    const pesaing = larik(c, `${p}.pesaing`);
    const acuan = `<tr class="acu" style="height:${h}px"><td class="lt-b">${tx(c, `${p}.kueri`)}</td><td colspan="4">${tx(c, `${p}.acuan`)}${tambah(c, `${p}.pesaing`, '+ pesaing')}${hapus(c, 't16.kueri', i)}</td></tr>`;
    const baris = pesaing.length === 0
      ? `<tr style="height:${h}px"><td></td><td colspan="4" class="lt-s"><i>${lb(c, 't16.kosong', 'Diisi dari hasil pencarian kueri di kolom kiri')}</i></td></tr>`
      : pesaing.map((__, j) => {
          const q = `${p}.pesaing.${j}`;
          return `<tr style="height:${h}px"><td>${tx(c, `${q}.nama`)}</td><td>${tx(c, `${q}.toko`)}</td><td>${tx(c, `${q}.harga`)}</td><td>${tx(c, `${q}.rating`)}</td><td>${tx(c, `${q}.kartu`)}${hapus(c, `${p}.pesaing`, j)}</td></tr>`;
        }).join('');
    return acuan + baris;
  }).join('');
  const kep = [['kueri', 'Kueri / produk', 182], ['toko', 'Toko', 144], ['harga', 'Harga', 110], ['rating', 'Rating · terjual', 134], ['kartu', 'Judul · foto · label', 230]] as const;
  return `<table class="lt-t ${h < 26 ? 'mini' : 'kecil'}" style="${kotak(48, 154, 800)}"><thead><tr style="height:42px">${kep.map(([k, t, w]) => `<th style="width:${w}px">${lb(c, `t16.k${k}`, t)}</th>`).join('')}</tr></thead><tbody>${isi}</tbody></table>
${c.sunting ? `<div class="lt-a" style="${kotak(48, 133, 200)}">${tambah(c, 't16.kueri', '+ kueri')}</div>` : ''}${dti(c, 't16')}`;
}

function t17(c: Ctx): string {
  return tabel(c, 't17', 't17.baris', [{ k: 'celah', judul: 'Kesenjangan', w: 173 }, { k: 'bukti', judul: 'Bukti', w: 221 }, { k: 'dampak', judul: 'Dampak pada KPI dan bisnis', w: 192 }, { k: 'validasi', judul: 'Validasi', w: 182 }], { x: 48, y: 154, hKepala: 81, hBaris: 81, nomor: 34, maksH: 499 }) + dti(c, 't17');
}

function t18(c: Ctx): string {
  const kaki = `<tr style="height:65px"><td colspan="5" class="lt-s"><i>${tx(c, 't18.pantau')}</i></td></tr>`;
  return tabel(c, 't18', 't18.sku', [{ k: 'nama', judul: 'SKU', w: 168 }, { k: 'peran', judul: 'Peran', w: 110, tebal: true }, { k: 'bukti', judul: 'Bukti', w: 211 }, { k: 'syarat', judul: 'Syarat sebelum iklan', w: 158 }, { k: 'perlakuan', judul: 'Perlakuan iklan', w: 154 }], { x: 48, y: 154, hKepala: 65, hBaris: 65, maksH: 430, kaki }) + dti(c, 't18');
}

function t19(c: Ctx): string {
  const rows = larik(c, 't19.sku');
  const h = Math.min(79, Math.floor(458 / Math.max(1, rows.length)));
  const kartu = rows.map((_, i) => gambar(c, `t19.sku.${i}`, `Kartu ${nilai(c, `t19.sku.${i}.nama`)}`, 48, 194 + i * h + 2, 96, h - 4)).join('');
  return `<div class="lt-a lt-b" style="${kotak(48, 154, 96, 40)};font-size:12px;line-height:40px">${lb(c, 't19.kartu', 'Kartu sekarang')}</div>${kartu}
${tabel(c, 't19', 't19.sku', [{ k: 'nama', judul: 'SKU', w: 134 }, { k: 'usul', judul: 'Judul usulan (draf)', w: 293 }, { k: 'foto', judul: 'Foto pertama', w: 144 }, { k: 'bukti', judul: 'Isi / bukti', w: 125 }], { x: 154, y: 154, hKepala: 40, hBaris: 79, maksH: 498, kelas: 'kecil' })}${dti(c, 't19')}`;
}

function t20(c: Ctx): string {
  const k = (kunci: string, judul: string, x: number, aks = false): string =>
    `<div class="lt-k${aks ? ' aks' : ''}" style="${kotak(x, 432, 259, 226)};padding:10px 14px"><div class="lt-b" style="font-size:16px;margin-bottom:4px">${lb(c, `t20.${kunci}`, judul)}</div>${tx(c, `t20.${kunci}`)}</div>`;
  return `${tabel(c, 't20', 't20.uji', [{ k: 'uji', judul: 'Uji', w: 53 }, { k: 'tanya', judul: 'Pertanyaan', w: 288 }, { k: 'ubah', judul: 'Perubahan tunggal', w: 226 }, { k: 'jaga', judul: 'Variabel dijaga', w: 211 }, { k: 'periode', judul: 'Periode', w: 192 }, { k: 'indikator', judul: 'Indikator', w: 214 }], { x: 48, y: 154, hKepala: 63, hBaris: 63, maksH: 262 })}
${k('lanjut', 'Lanjut', 48, true)}${k('tunda', 'Tunda', 322)}${k('ubah', 'Ubah', 595)}${dti(c, 't20', 'top:432px;height:226px;padding:15px 23px;font-size:13.33px')}`;
}

function t21(c: Ctx): string {
  const fase = larik(c, 't21.fase').slice(0, 4).map((_, i) => {
    const p = `t21.fase.${i}`;
    const x = [48, 346, 643, 941][i];
    return `<div class="lt-k${i > 0 ? ' aks' : ''}" style="${kotak(x, 154, 283, 91)};display:flex;flex-direction:column;justify-content:center"><b style="font-size:16px">${tx(c, `${p}.nama`)}</b><span>${tx(c, `${p}.kapan`)}</span></div>
<div class="lt-k" style="${kotak(x, 259, 283, 250)}"><div class="lt-h">${lb(c, 't21.kegiatan', 'Kegiatan')}</div>${butir(c, `${p}.kegiatan`)}</div>`;
  }).join('');
  return `${fase}${tabel(c, 't21', 't21.laporan', [{ k: 'nama', judul: 'Laporan', w: 144 }, { k: 'isi', judul: 'Isi utama', w: 792 }, { k: 'kanal', judul: 'Kanal', w: 240 }], { x: 48, y: 530, hKepala: 40, hBaris: 40, maksH: 124 })}`;
}

function t22(c: Ctx): string {
  return tabel(c, 't22', 't22.risiko', [{ k: 'risiko', judul: 'Risiko', w: 226 }, { k: 'bukti', judul: 'Bukti yang dibutuhkan', w: 264 }, { k: 'dampak', judul: 'Dampak', w: 230 }, { k: 'pic', judul: 'PIC', w: 139 }, { k: 'mitigasi', judul: 'Mitigasi', w: 324 }], { x: 48, y: 154, hKepala: 54, hBaris: 54, maksH: 499 });
}

function t23(c: Ctx): string {
  return larik(c, 't23.kartu').slice(0, 6).map((_, i) => {
    const p = `t23.kartu.${i}`;
    const x = i % 2 === 0 ? 48 : 643;
    const y = 154 + Math.floor(i / 2) * 168;
    return `<div class="lt-k${i === 5 ? ' aks' : ''}" style="${kotak(x, y, 576, 154)};padding:0"></div>${no(x + 19, y + 21, 38, String(i + 1))}
<div class="lt-a" style="${kotak(x + 77, y + 12, 480, 134)}"><b style="font-size:16px">${tx(c, `${p}.nama`)}</b><br>${tx(c, `${p}.isi`)}</div>`;
  }).join('');
}

function t24(c: Ctx): string {
  const langkah = larik(c, 't24.langkah');
  const n = Math.max(1, langkah.length);
  const w = Math.min(73, Math.floor((464 - 5 * (n - 1)) / n));
  const alur = langkah.map((_, i) => `<div class="lt-k brs${i === n - 1 ? ' aks' : ''}" style="position:absolute;${kotak(768 + i * (w + 5), 571, w, 82)};padding:2px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:11.33px;font-weight:700"><span>${tx(c, `t24.langkah.${i}.t`)}</span>${hapus(c, 't24.langkah', i)}</div>`).join('');
  return `${tabel(c, 't24', 't24.tanya', [{ k: 'topik', judul: 'Topik', w: 101 }, { k: 'tanya', judul: 'Pertanyaan', w: 374 }, { k: 'putusan', judul: 'Keputusan', w: 192 }], { x: 48, y: 154, hKepala: 63, hBaris: 63, nomor: 34, maksH: 499 })}
${tabel(c, 't24', 't24.data', [{ k: 'data', judul: 'Data / langkah', w: 286 }, { k: 'pic', judul: 'PIC', w: 110 }, { k: 'tenggat', judul: 'Tenggat', w: 67 }], { x: 768, y: 154, hKepala: 40, hBaris: 40, maksH: 372 })}
<div class="lt-a lt-b" style="${kotak(768, 543, 464)}">${lb(c, 't24.langkahJudul', 'Langkah setelah wawancara')} ${tambah(c, 't24.langkah', '+ langkah')}</div>${alur}`;
}

export const PENYAJI_LITE: Readonly<Record<KunciSlideLite, (c: Ctx) => string>> = {
  t01, t02, t03, t04, t05, t06, t07, t08, t09, t10, t11, t12, t13, t14, t15, t16, t17, t18, t19, t20, t21, t22, t23, t24,
};

/** Empat kelompok catatan internal, urutan berkas contoh. */
export const KELOMPOK_CATATAN: readonly { k: string; judul: string; nomor: boolean }[] = [
  { k: 'panduan', judul: 'PANDUAN BICARA', nomor: false },
  { k: 'tanya', judul: 'PERTANYAAN PENDALAMAN', nomor: true },
  { k: 'sumber', judul: 'SUMBER & URL', nomor: false },
  { k: 'tambahan', judul: 'DETAIL TAMBAHAN', nomor: false },
];

/** Panel catatan internal di samping slide — penyunting saja. */
export function panelCatatan(c: Ctx, kunci: KunciSlideLite): string {
  if (!c.sunting) return '';
  const isi = KELOMPOK_CATATAN.map((g) => {
    const p = `${kunci}.catatan.${g.k}`;
    return `<h5>${g.judul}</h5>${larik(c, p).map((_, i) => `<div class="brs">${g.nomor ? `${i + 1}. ` : '• '}${tx(c, `${p}.${i}.t`)}${hapus(c, p, i)}</div>`).join('')}${tambah(c, p, '+ tambah')}`;
  }).join('');
  return `<aside class="ctt"><div class="kunci">Catatan internal — tidak ikut dicetak ke klien</div>${isi}</aside>`;
}

/** Isi catatan satu slide untuk cetakan internal. */
export function catatanCetak(c: Ctx, kunci: KunciSlideLite): string {
  return KELOMPOK_CATATAN.map((g) => {
    const p = `${kunci}.catatan.${g.k}`;
    const baris = larik(c, p).map((_, i) => nilai(c, `${p}.${i}.t`)).filter((t) => t !== '');
    if (baris.length === 0) return '';
    const tag = g.nomor ? 'ol' : 'ul';
    return `<h5>${g.judul}</h5><${tag}>${baris.map((t) => `<li>${esc(t)}</li>`).join('')}</${tag}>`;
  }).join('');
}
