/**
 * M22 Brand Deck — penyaji HTML mandiri dua mode (PRD §2.11, template §6).
 *
 * `renderBrandDeckHtml(payload, narasi, mode, opsi)`:
 * - Mode `klien` dirender HANYA dari `proyeksiKlien(payload, narasi)` (§2.6.5):
 *   penyaji tidak pernah memegang nilai internal, `qc`, `sumber`, atau `meta`
 *   selain yang dibawa S0. Inilah render yang sama untuk pratinjau internal,
 *   cetak PDF, dan portal klien (keputusan 2026-11-26 m22-deck-tampil-di-portal-klien).
 * - Mode `internal` dirender dari payload penuh: lencana status per nilai,
 *   penanda nilai yang tidak tampil ke klien, panel QC di halaman pertama,
 *   panel sumber per slide, dan pita "VERSI INTERNAL".
 *
 * Dokumen mandiri: CSS + font tertanam + dua skrip kecil inline (skala pratinjau
 * dan `PRINT_BOOT`). Nol permintaan internet (dikunci `render.test.ts`).
 */
import { esc } from '../baseline/angka';
import { PRINT_BOOT } from '../docassets';
import { jsonForScript } from '../report/render';
import { DECK_CSS } from './css';
import { ATRIBUSI_FONT } from './fonts';
import { angka, hitunganPendek, namaBulan, perubahanPersen, persen, rasio, rupiahPendek, tanggalPanjang } from './format';
import { LABEL_HAMBATAN } from './narasi';
import { proyeksiKlien, tampilKeKlien } from './visibilitas';
import type { BrandDeckPayload, Channel, KodeSlide, NarasiSlot, QcHasil, Sumber } from './types';
import { LABEL_CHANNEL } from './types';

export type ModeRender = 'klien' | 'internal';

export interface OpsiRender {
  /** Kiriman belum `[Terbit]`: pita "PRATINJAU — BELUM TERBIT" di setiap slide + akhiran `-PRATINJAU` (§2.10.2). */
  pratinjau?: boolean;
}

export const PITA_PRATINJAU = 'PRATINJAU — BELUM TERBIT';
export const PITA_INTERNAL = 'VERSI INTERNAL';

const NAMA_SLIDE: Readonly<Record<KodeSlide, string>> = {
  S0: 'Sampul',
  A1: 'Ringkasan eksekutif',
  A2: 'Peta bisnis dan ketergantungan channel',
  A3: 'Produk dan harga',
  A4: 'Kompetitor dan pasar',
  A4b: 'Kompetitor',
  A5: 'Audiens dan pesan',
  A6: 'Diagnosa dan peluang prioritas',
  T: 'Tesis pertumbuhan',
  B1: 'Audit performa dan baseline',
  B2: 'Audit iklan dan pohon target',
  B3: 'Roadmap 90 hari',
  B4: 'Timeline per minggu',
  B5: 'Papan target dan risiko',
  B6: 'Evaluasi berjalan',
  C1: 'Komitmen dua pihak dan anggaran',
  C2: 'Ritme review dan langkah berikutnya',
};

const LABEL: Readonly<Record<string, string>> = {
  // B1 tabel
  gmv: 'GMV', pengunjung: 'Pengunjung', pesanan: 'Pesanan', cvrToko: 'CVR toko (pembeli / pengunjung)',
  nilaiPerPesanan: 'Nilai per pesanan', gmvAffiliate: 'GMV affiliate',
  creatorBeromzet: 'Creator beromzet', creatorBeromzet1jt: 'Creator beromzet ≥ Rp1 jt', porsiCreatorTerbesar: 'Porsi creator terbesar',
  gmvTiktokShop: 'GMV TikTok Shop', gmvTokopedia: 'GMV Tokopedia', gmvGabungan: 'GMV gabungan', pesananTiktokShop: 'Pesanan TikTok Shop',
  gmvVideo: 'GMV video', kontribusiVideo: 'Kontribusi video', gmvLive: 'GMV LIVE',
  // B2 iklan
  biaya: 'Biaya iklan', penjualan: 'Penjualan iklan', roas: 'ROAS', biayaPerKlik: 'Biaya per klik', tayanganPerHari: 'Tayangan per hari',
  biayaTerhadapGmv: 'Biaya iklan terhadap GMV', roi: 'ROI',
  // B5/B6
  gmvAffiliatePerHari: 'GMV affiliate per hari', biayaIklan: 'Biaya iklan',
  // A2 sumber penjualan
  shopee_ads: 'Iklan Shopee', affiliate: 'Affiliate', meta_cpas: 'Meta CPAS', shopee_video: 'Shopee Video', live: 'LIVE', video: 'Video', kartu_produk: 'Kartu produk',
  // kuota
  konten: 'Konten', affiliator: 'Affiliator', kontenAffiliator: 'Konten affiliator', kelolaIklan: 'Kelola iklan',
  // kanal pohon
  shopee: 'Shopee', tiktok_shop: 'TikTok Shop', tokopedia: 'Tokopedia',
};

const LABEL_STATUS_TARGET: Readonly<Record<string, string>> = { aman: 'Aman', berisiko: 'Berisiko', meleset: 'Meleset' };
const LABEL_JENIS: Readonly<Record<string, string>> = { penuh: 'Brand Analysis & Roadmap 90 Hari', evaluasi: 'Evaluasi bulanan' };
const LABEL_STATUS_NILAI: Readonly<Record<string, string>> = { usulan: 'usulan', turunan: 'turunan', perlu_data: 'perlu data' };

/** `camelCase` → "Camel case" — cadangan untuk kunci tanpa label. */
function manusiawi(k: string): string {
  const s = k.replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const label = (k: string): string => LABEL[k] ?? manusiawi(k);

// ---------------------------------------------------------------------------
// Nilai tampilan — satu bentuk untuk dua mode
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

interface Tampil {
  nilai: number | string | null;
  satuan: string;
  periode: { mulai: string; selesai: string; parsial: boolean } | null;
  perluData?: { apa: string; dariMana?: string };
  perubahan?: boolean;
  // hanya mode internal
  status?: string;
  vis?: string;
  sumber?: Sumber[];
  komponen?: Record<string, number>;
}

function isTampil(x: unknown): x is Tampil {
  return x !== null && typeof x === 'object' && !Array.isArray(x) && 'satuan' in x && 'nilai' in x;
}
function obj(x: unknown): Obj | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null;
}
function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : [];
}
function ambil(x: unknown, ...path: (string | number)[]): unknown {
  let cur = x;
  for (const p of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[p];
  }
  return cur;
}

interface Ctx {
  mode: ModeRender;
  overlay: Readonly<Record<string, string>>;
}

function angkaMentah(v: Tampil, kunci?: string): string {
  const n = v.nilai;
  if (typeof n === 'string') {
    if (v.satuan === 'tanggal') return tanggalPanjang(n);
    if (n === 'ya') return 'Ya';
    if (n === 'tidak') return 'Tidak';
    return n;
  }
  if (typeof n !== 'number') return '';
  const perubahan = v.perubahan === true || (v.komponen !== undefined && 'baru' in v.komponen);
  switch (v.satuan) {
    case 'rupiah': return rupiahPendek(n);
    case 'persen': return perubahan ? perubahanPersen(n) : persen(n);
    case 'rasio': return rasio(n);
    case 'hitungan': return hitunganPendek(n);
    case 'hari': return kunci === 'live' ? `${angka(n, 0)} jam` : `${angka(n, 0)} hari`;
    default: return angka(n, 0);
  }
}

/** Lencana mode internal: status nilai + penanda "tidak tampil ke klien". */
function lencana(v: Tampil, ctx: Ctx): string {
  if (ctx.mode !== 'internal') return '';
  let out = '';
  if (v.status && v.status !== 'terisi') {
    out += `<span class="lencana ${esc(v.status)}">${esc(LABEL_STATUS_NILAI[v.status] ?? v.status)}</span>`;
  }
  if (v.vis && !tampilKeKlien(v.vis as never, ctx.overlay)) out += '<span class="lencana tertutup">tidak tampil ke klien</span>';
  return out;
}

/**
 * Format sebuah nilai menjadi HTML. `null` = tidak ada yang ditampilkan
 * (mode klien menghilangkan nilai kosong, pola M20 R2).
 */
function f(x: unknown, ctx: Ctx, kunci?: string, peta?: Readonly<Record<string, string>>): string | null {
  if (!isTampil(x)) return null;
  if (x.nilai === null || x.nilai === '') {
    if (ctx.mode === 'internal') {
      // Rincian apa/dari mana ada di panel tanda di bawah slide; di sel cukup penanda + tooltip.
      const judul = x.perluData ? ` title="${esc(x.perluData.apa)}${x.perluData.dariMana ? ` — ${esc(x.perluData.dariMana)}` : ''}"` : '';
      return `<span${judul}>—${lencana(x, ctx)}</span>`;
    }
    return x.perluData && x.perluData.apa ? `<span class="perlu">Perlu data: ${esc(x.perluData.apa)}</span>` : null;
  }
  const mentah = typeof x.nilai === 'string' && peta ? peta[x.nilai] ?? angkaMentah(x, kunci) : angkaMentah(x, kunci);
  return esc(mentah) + lencana(x, ctx);
}

/** Seperti `f`, tetapi string kosong (bukan null) — untuk sel tabel. */
const sel = (x: unknown, ctx: Ctx, kunci?: string): string => f(x, ctx, kunci) ?? '';

// ---------------------------------------------------------------------------
// Potongan tata letak
// ---------------------------------------------------------------------------

function tabel(kepala: string[], baris: string[][], opsi: { angka?: boolean[]; sorot?: number[]; kelas?: string } = {}): string {
  if (baris.length === 0) return '';
  const nCls = (i: number): string => (opsi.angka?.[i] ? ' class="n"' : '');
  const th = kepala.map((h, i) => `<th${nCls(i)}>${h}</th>`).join('');
  const tr = baris.map((r, ri) => `<tr${opsi.sorot?.includes(ri) ? ' class="sorot"' : ''}>${r.map((c, i) => `<td${nCls(i)}>${c}</td>`).join('')}</tr>`).join('');
  return `<table${opsi.kelas ? ` class="${opsi.kelas}"` : ''}><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

function kartu(label_: string, isi: string | null, ket = '', kecil = false): string {
  if (isi === null) return '';
  return `<div class="kartu${kecil ? ' kecil' : ''}"><div class="label">${esc(label_)}</div><div class="angka">${isi}</div>${ket ? `<div class="ket">${ket}</div>` : ''}</div>`;
}

function barisKartu(items: string[]): string {
  const ada = items.filter((x) => x !== '');
  return ada.length ? `<div class="kartu-baris" style="--n:${ada.length}">${ada.join('')}</div>` : '';
}

function kalimat(t: string | undefined, kelas = 'kalimat'): string {
  return t && t.trim() !== '' ? `<p class="${kelas}" style="margin:0">${esc(t)}</p>` : '';
}

function catatan(t: string | null | undefined): string {
  return t && t.trim() !== '' ? `<div class="catatan">${t}</div>` : '';
}

/** Kolom bulan: "Okt 2026", atau "Nov 2026 (s.d. 24)" bila bulan berjalan. */
function kepalaBulan(bulan: string, contoh: unknown): string {
  const [y] = bulan.split('-');
  const t = esc(`${namaBulan(bulan, true)} ${y}`);
  const per = isTampil(contoh) ? contoh.periode : null;
  return per && per.parsial ? `${t}<br>s.d. ${Number(per.selesai.slice(8, 10))}` : t;
}

/** Contoh nilai pertama yang punya periode di sebuah objek per-bulan. */
function contohBulan(baris: unknown): unknown {
  const o = obj(baris);
  if (!o) return null;
  for (const v of Object.values(o)) if (isTampil(v) && v.periode) return v;
  return null;
}

/**
 * Tabel metrik × bulan dari objek `{bulan: {metrik: Nilai}}`. Baris yang
 * seluruh selnya kosong (mis. semua nilai internal di mode klien) hilang.
 */
function tabelBulan(perBulan: unknown, ctx: Ctx, urutan?: string[], judulKolom = '', kelas = 'label-nowrap'): string {
  const o = obj(perBulan);
  if (!o) return '';
  const bulan = Object.keys(o).sort();
  if (bulan.length === 0) return '';
  const metrik = urutan ?? [...new Set(bulan.flatMap((b) => Object.keys(obj(o[b]) ?? {})))];
  const baris: string[][] = [];
  for (const m of metrik) {
    const sel_ = bulan.map((b) => sel(ambil(o, b, m), ctx, m));
    if (sel_.every((c) => c === '')) continue;
    baris.push([esc(label(m)), ...sel_]);
  }
  return tabel([esc(judulKolom), ...bulan.map((b) => kepalaBulan(b, contohBulan(o[b])))], baris, { angka: [false, ...bulan.map(() => true)], kelas });
}

// ---------------------------------------------------------------------------
// Slide
// ---------------------------------------------------------------------------

interface SlideView {
  kode: KodeSlide;
  channel: Channel | null;
  data: Obj;
  narasi: Record<string, string>;
  // internal
  tanda?: { path: string; status: string; pesan: string }[];
}

interface Dok {
  brand: string;
  ctx: Ctx;
  pratinjau: boolean;
  /** Teks `s.d. …` tanggal potong untuk kepala. */
}

function bagianSlide(s: SlideView): string {
  if (s.kode === 'S0') return '';
  if (s.kode === 'T') return '';
  if (s.kode.startsWith('A')) return 'BRAND ANALYSIS';
  if (s.kode.startsWith('C')) return 'KESEPAKATAN';
  return s.channel ? LABEL_CHANNEL[s.channel].toUpperCase() : '';
}

function judulSlide(s: SlideView): string {
  if (s.kode === 'B6') {
    const m = ambil(s.data, 'judulRentang', 'mulai');
    const sl = ambil(s.data, 'judulRentang', 'selesai');
    if (isTampil(m) && isTampil(sl) && typeof m.nilai === 'string' && typeof sl.nilai === 'string') {
      return `${NAMA_SLIDE.B6}, ${tanggalPanjang(m.nilai)} – ${tanggalPanjang(sl.nilai)}`;
    }
  }
  return NAMA_SLIDE[s.kode];
}

function bungkus(s: SlideView, d: Dok, isi: string, kelas = ''): string {
  const pita = [
    d.pratinjau ? `<div class="pita pratinjau">${PITA_PRATINJAU}</div>` : '',
    d.ctx.mode === 'internal' ? `<div class="pita internal">${PITA_INTERNAL}</div>` : '',
  ].join('');
  const kepala = s.kode === 'S0' ? '' : `<header class="kepala"><div class="garis-oranye"></div><div class="bagian">${esc(bagianSlide(s))}</div><h1 class="judul">${esc(judulSlide(s))}</h1></header>`;
  const kode = s.kode === 'S0' ? '' : `${s.kode}${s.channel ? ` · ${LABEL_CHANNEL[s.channel]}` : ''} · ${NAMA_SLIDE[s.kode]}`;
  const kaki = `<footer class="kaki"><span>MEA Agency × ${esc(d.brand)}</span><span>${esc(kode)}</span></footer>`;
  return `<div class="bingkai"><section class="slide ${kelas}" data-kode="${s.kode}"${s.channel ? ` data-channel="${s.channel}"` : ''}>${pita}${kepala}<div class="isi">${isi}</div>${kaki}</section></div>`;
}

function n(s: SlideView, slot: string): string | undefined {
  const t = s.narasi[slot];
  return typeof t === 'string' && t.trim() !== '' ? t : undefined;
}

function slotCh(s: SlideView, slot: string): string | undefined {
  return n(s, `${s.kode}.${s.channel}.${slot}`);
}

// ---- S0 ---------------------------------------------------------------------

function slideS0(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const ch = arr(s.data.channel).map((c) => f(c, ctx)).filter((x): x is string => x !== null).join(' · ');
  const mulai = f(ambil(s.data, 'periode', 'mulai'), ctx);
  const akhir = f(ambil(s.data, 'periode', 'akhir'), ctx);
  const potong = f(s.data.tanggalPotong, ctx);
  const jenis = f(s.data.jenis, ctx, undefined, LABEL_JENIS);
  const isi = `<div class="blok-oranye"></div>
<div class="isi">
  <div class="bagian">${jenis ?? ''}</div>
  <h1>${esc(d.brand)}</h1>
  ${ch ? `<p class="besar" style="margin:0">${ch}</p>` : ''}
  ${mulai && akhir ? `<p class="kalimat" style="margin:0">Periode ${mulai} – ${akhir}</p>` : ''}
  ${potong ? `<p class="kalimat" style="margin:0">Data s.d. ${potong}</p>` : ''}
  <p class="kalimat" style="margin:0">MEA Agency · Part of MEA Grup</p>
</div>`;
  const pita = [
    d.pratinjau ? `<div class="pita pratinjau">${PITA_PRATINJAU}</div>` : '',
    ctx.mode === 'internal' ? `<div class="pita internal">${PITA_INTERNAL}</div>` : '',
  ].join('');
  return `<div class="bingkai"><section class="slide gelap sampul" data-kode="S0">${pita}${isi}</section></div>`;
}

// ---- A1 ---------------------------------------------------------------------

function slideA1(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const temuan = arr(s.data.temuan).map((t, i) => {
    const a = f(ambil(t, 'angka'), ctx);
    const kal = n(s, `A1.temuan${i + 1}.kalimat`) ?? (isTampil(ambil(t, 'judul')) ? String((ambil(t, 'judul') as Tampil).nilai ?? '') : '');
    if (!a && !kal) return '';
    return `<div class="kartu">${a ? `<div class="angka">${a}</div>` : ''}<div class="kalimat">${esc(kal)}</div></div>`;
  });
  const target = arr(s.data.target).map((r) => [
    sel(ambil(r, 'channel'), ctx), sel(ambil(r, 'baseline'), ctx), sel(ambil(r, 'bulan1'), ctx), sel(ambil(r, 'bulan2'), ctx), sel(ambil(r, 'bulan3'), ctx),
  ]);
  const prioritas = arr(s.data.prioritas).map((p) => f(p, ctx)).filter((x): x is string => x !== null);
  const butuh = arr(s.data.kebutuhanKlien).map((k) => {
    const item = f(ambil(k, 'item'), ctx);
    const tgl = f(ambil(k, 'tanggal'), ctx);
    return item ? `<li>${item}${tgl ? ` — ${tgl}` : ''}</li>` : '';
  }).filter((x) => x !== '');
  return bungkus(s, d, `
${barisKartu(temuan)}
<div class="kolom" style="--n:2">
  <div>${tabel(['Target', 'Bulan dasar', 'Bulan 1', 'Bulan 2', 'Bulan 3'], target, { angka: [false, true, true, true, true] })}</div>
  <div class="kolom" style="--n:2">
    ${prioritas.length ? `<div><div class="bagian">Prioritas kerja</div><ol class="daftar">${prioritas.map((p) => `<li>${p}</li>`).join('')}</ol>${kalimat(n(s, 'A1.prioritas.catatan'), 'redup')}</div>` : ''}
    ${butuh.length ? `<div><div class="bagian">Yang kami butuhkan</div><ul class="daftar">${butuh.join('')}</ul></div>` : ''}
  </div>
</div>`);
}

// ---- A2 ---------------------------------------------------------------------

function slideA2(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const gmv = obj(s.data.gmvPerChannel) ?? {};
  const ch = Object.keys(gmv) as Channel[];
  const bulan = [...new Set(ch.flatMap((c) => Object.keys(obj(gmv[c]) ?? {})))].sort();
  const barisGmv = ch.map((c) => [esc(LABEL_CHANNEL[c] ?? c), ...bulan.map((b) => sel(ambil(gmv, c, b), ctx)), sel(ambil(s.data, 'porsiChannel', c), ctx)]);
  const contoh = (b: string): unknown => ch.map((c) => ambil(gmv, c, b)).find((v) => isTampil(v) && v.periode);
  const tGmv = tabel(['GMV', ...bulan.map((b) => kepalaBulan(b, contoh(b))), 'Porsi'], barisGmv, { angka: [false, ...bulan.map(() => true), true] });
  const sumber = ch.map((c) => {
    const o = obj(ambil(s.data, 'sumberPenjualan', c)) ?? {};
    const isi = Object.keys(o).map((k) => {
      const v = f(o[k], ctx);
      return v ? `<li>${esc(label(k))}: ${v}</li>` : '';
    }).join('');
    const iklan = f(ambil(s.data, 'porsiPenjualanIklan', c), ctx);
    const biaya = f(ambil(s.data, 'biayaTerhadapGmv', c), ctx);
    return `<div><div class="bagian">${esc(LABEL_CHANNEL[c] ?? c)}</div><ul class="daftar">${isi}
      ${iklan ? `<li>Penjualan dari iklan: ${iklan}</li>` : ''}${biaya ? `<li>Biaya iklan terhadap GMV: ${biaya}</li>` : ''}</ul></div>`;
  }).join('');
  const meta = obj(s.data.metaCpas);
  const adaAngkaMeta = meta !== null && Object.values(meta).some((b) => Object.values(obj(b) ?? {}).some((v) => isTampil(v) && v.nilai !== null));
  const barisMeta = meta && adaAngkaMeta
    ? Object.keys(meta).sort().map((b) => [kepalaBulan(b, null), sel(ambil(meta, b, 'biaya'), ctx), sel(ambil(meta, b, 'penjualan'), ctx), sel(ambil(meta, b, 'roas'), ctx)]).filter((r) => r.slice(1).some((c) => c !== ''))
    : [];
  // Semua bulan kosong: satu penanda, bukan tabel berisi "Perlu data" berulang.
  const metaKosong = meta && !adaAngkaMeta ? f(Object.values(obj(Object.values(meta)[0]) ?? {})[0], ctx) : null;
  return bungkus(s, d, `
${kalimat(n(s, 'A2.ringkasan'), 'besar')}
${tGmv}
<div class="kolom" style="--n:${Math.max(ch.length, 1) + (barisMeta.length || metaKosong ? 1 : 0)}">${sumber}
${barisMeta.length ? `<div><div class="bagian">Meta CPAS</div>${tabel(['Bulan', 'Biaya', 'Penjualan', 'ROAS'], barisMeta, { angka: [false, true, true, true], kelas: 'label-nowrap' })}</div>` : ''}
${metaKosong ? `<div><div class="bagian">Meta CPAS</div>${metaKosong}</div>` : ''}</div>
${catatan(f(s.data.catatanKaki, ctx))}`);
}

// ---- A3 ---------------------------------------------------------------------

function slideA3(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const sku = arr(s.data.sku).slice(0, 7);
  const kol: [string, string][] = [['gmv', 'GMV'], ['kontribusi', 'Kontribusi'], ['cvr', 'Konversi'], ['roasIklan', 'ROAS iklan'], ['biayaIklan', 'Biaya iklan'], ['margin', 'Margin'], ['roasImpas', 'ROAS impas'], ['peran', 'Peran']];
  const kolAda = kol.filter(([k]) => sku.some((r) => sel(ambil(r, k), ctx) !== ''));
  const baris = sku.map((r) => [sel(ambil(r, 'nama'), ctx), ...kolAda.map(([k]) => sel(ambil(r, k), ctx))]);
  const sorot = sku.map((r, i) => (isTampil(ambil(r, 'peran')) && (ambil(r, 'peran') as Tampil).nilai === 'Pahlawan' ? i : -1)).filter((i) => i >= 0);
  const kanal = f(s.data.channel, ctx);
  const konfirmasi = n(s, 'A3.perluKonfirmasi');
  return bungkus(s, d, `
${kanal ? `<div class="bagian">${kanal}${f(s.data.tanggalPotong, ctx) ? ` · data s.d. ${f(s.data.tanggalPotong, ctx)}` : ''}</div>` : ''}
${tabel(['Produk', ...kolAda.map(([, l]) => l)], baris, { angka: [false, ...kolAda.map(([k]) => k !== 'peran')], sorot })}
${kalimat(n(s, 'A3.temuan'), 'besar')}
${catatan(konfirmasi ? esc(konfirmasi) : null)}`);
}

// ---- A4 / A4b ---------------------------------------------------------------

/**
 * Posisi GMV kategori satu channel. Isian terisi berbentuk `{peringkat[{toko, posisi}], tanggal, sumber}`
 * (bukan satu Nilai); yang belum diisi berupa satu Nilai "Perlu data".
 */
function teksPosisi(x: unknown, ctx: Ctx): string | null {
  if (isTampil(x)) return f(x, ctx);
  const o = obj(x);
  if (!o) return null;
  const rank = arr(o.peringkat).map((r) => {
    const toko = f(ambil(r, 'toko'), ctx);
    const pos = f(ambil(r, 'posisi'), ctx);
    return toko ? `${toko}${pos ? ` (#${pos})` : ''}` : null;
  }).filter((v): v is string => v !== null);
  if (rank.length === 0) return null;
  const sumber = f(o.sumber, ctx);
  const tgl = f(o.tanggal, ctx);
  const ket = [sumber, tgl].filter((v): v is string => v !== null && v !== '').join(', ');
  return `${rank.join(', ')}${ket ? ` <span class="redup">— ${ket}</span>` : ''}`;
}

function slideA4(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const komp = arr(s.data.kompetitor).map((k) => [
    sel(ambil(k, 'nama'), ctx),
    (() => { const h = f(ambil(k, 'hargaPerSatuan'), ctx); const st = f(ambil(k, 'satuan'), ctx); return h ? `${h}${st ? ` / ${st}` : ''}` : ''; })(),
    sel(ambil(k, 'rating'), ctx),
    sel(ambil(k, 'terjualPerBulan'), ctx),
    arr(ambil(k, 'aktivitas')).map((a) => f(a, ctx)).filter(Boolean).join(', '),
    sel(ambil(k, 'tanggalPengamatan'), ctx),
  ]);
  const sendiri = obj(s.data.tokoSendiri);
  if (sendiri) {
    const h = f(sendiri.hargaPahlawan, ctx);
    const r = f(sendiri.rating, ctx);
    if (h || r) komp.push(['<b>Toko Anda</b>', h ?? '', r ?? '', '', '', '']);
  }
  const kk = obj(s.data.kataKunci) ?? {};
  const barisKk = Object.keys(kk).flatMap((c) => arr(kk[c]).map((r) => [esc(LABEL_CHANNEL[c as Channel] ?? c), sel(ambil(r, 'keyword'), ctx), sel(ambil(r, 'volume'), ctx)])).slice(0, 7);
  const posisi = obj(s.data.posisiGmvKategori) ?? {};
  const barisPosisi = Object.keys(posisi).map((c) => { const v = teksPosisi(posisi[c], ctx); return v ? `<li>${esc(LABEL_CHANNEL[c as Channel] ?? c)}: ${v}</li>` : ''; }).join('');
  return bungkus(s, d, `
${tabel(['Kompetitor', 'Harga per satuan', 'Rating', 'Terjual per bulan', 'Aktivitas', 'Diamati'], komp, { angka: [false, true, true, true, false, false], sorot: sendiri ? [komp.length - 1] : [] })}
<div class="kolom" style="--n:2">
  <div>${barisKk.length ? `<div class="bagian">Kata kunci</div>${tabel(['Channel', 'Kata kunci', 'Volume'], barisKk, { angka: [false, false, true] })}` : ''}</div>
  <div>${barisPosisi ? `<div class="bagian">Posisi GMV kategori</div><ul class="daftar">${barisPosisi}</ul>` : ''}
  ${f(s.data.celah, ctx) ? `<div class="bagian">Celah</div><p class="kalimat" style="margin:0">${f(s.data.celah, ctx)}</p>` : ''}</div>
</div>
${kalimat(n(s, 'A4.catatan'), 'redup')}`);
}

// ---- A5 ---------------------------------------------------------------------

function daftarNilai(x: unknown, ctx: Ctx): string {
  const items = arr(x).map((v) => f(v, ctx)).filter((v): v is string => v !== null);
  return items.length ? `<ul class="daftar">${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '';
}

/** Kartu kelompok pembeli yang belum diisi: satu Nilai "Perlu data" (bukan objek persona). */
function kartuPlaceholder(k: Tampil, kal: string | undefined, ctx: Ctx): string {
  const v = f(k, ctx);
  return v || kal ? `<div class="kartu"><div class="judul-kelompok">${v ?? ''}</div>${kal ? `<div class="porsi">${esc(kal)}</div>` : ''}</div>` : '';
}

/** Satu baris rincian kartu kelompok pembeli ("Usia 25–45"); nilai kosong tetap bertanda "Perlu data" di mode internal. */
function rincianKelompok(label_: string, v: string | null): string {
  return v === null ? '' : `<div class="rincian"><span class="redup">${esc(label_)}</span> ${v}</div>`;
}

/**
 * Kartu kelompok pembeli: judul kelompok (persona), kalimat porsi GMV lini produk
 * (narasi), lalu Usia / Kota / Pemicu beli. Deck lama tanpa `kelompok` jatuh ke `nama`
 * (lini produk atau kelompok) agar tidak ada kartu yang kosong.
 */
function kartuKelompok(k: unknown, kal: string | undefined, ctx: Ctx): string {
  const judul = f(ambil(k, 'kelompok'), ctx);
  const nama = judul === null && !kal ? f(ambil(k, 'nama'), ctx) : null;
  const rincian = rincianKelompok('Usia', f(ambil(k, 'usia'), ctx))
    + rincianKelompok('Kota', f(ambil(k, 'kota'), ctx))
    + rincianKelompok('Pemicu beli', f(ambil(k, 'pemicu'), ctx));
  const kepala = judul ?? nama;
  if (!kepala && !kal && rincian === '') return '';
  return `<div class="kartu">${kepala ? `<div class="judul-kelompok">${kepala}</div>` : ''}${kal ? `<div class="porsi">${esc(kal)}</div>` : ''}${rincian}</div>`;
}

/** Kutipan ulasan: `{teks, produk, sumber}` per butir (bukan satu Nilai); butir "Perlu data" tetap lewat `f`. */
function daftarKutipan(x: unknown, ctx: Ctx): string {
  const items = arr(x).map((q) => {
    if (isTampil(q)) return f(q, ctx);
    const t = f(ambil(q, 'teks'), ctx);
    if (t === null) return null;
    const ket = [f(ambil(q, 'produk'), ctx), f(ambil(q, 'sumber'), ctx)].filter((v): v is string => v !== null && v !== '').join(' · ');
    return `“${t}”${ket ? ` <span class="redup">— ${ket}</span>` : ''}`;
  }).filter((v): v is string => v !== null);
  return items.length ? `<ul class="daftar">${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '';
}

function slideA5(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const kelompok = arr(s.data.kelompokPembeli).map((k, i) => (
    isTampil(k) ? kartuPlaceholder(k, n(s, `A5.kelompok${i + 1}.kalimat`), ctx) : kartuKelompok(k, n(s, `A5.kelompok${i + 1}.kalimat`), ctx)
  )).filter((x) => x !== '');
  const lama = obj(s.data.porsiPembeliLama) ?? {};
  const barisLama = Object.keys(lama).sort().map((b) => { const v = f(lama[b], ctx); return v ? `<li>${kepalaBulan(b, lama[b])}: ${v}</li>` : ''; }).join('');
  const pesan = f(s.data.pesanUtama, ctx);
  const ulasan = daftarKutipan(s.data.kutipanUlasan, ctx);
  const boleh = daftarNilai(s.data.klaimBoleh, ctx);
  const tidak = daftarNilai(s.data.klaimTidakBoleh, ctx);
  return bungkus(s, d, `
${pesan ? `<div class="catatan besar">${pesan}</div>` : ''}
${kelompok.length ? `<div class="kolom" style="--n:${kelompok.length}">${kelompok.join('')}</div>` : ''}
<div class="kolom" style="--n:3;grid-template-columns:.7fr 1.5fr 1fr">
  <div>${barisLama ? `<div class="bagian">Porsi pembeli lama</div><ul class="daftar">${barisLama}</ul>` : ''}</div>
  <div>${ulasan ? `<div class="bagian">Kata pembeli</div>${ulasan}` : ''}</div>
  <div>${boleh ? `<div class="bagian">Klaim yang boleh</div>${boleh}` : ''}${tidak ? `<div class="bagian">Klaim yang tidak boleh</div>${tidak}` : ''}</div>
</div>`);
}

// ---- A6 ---------------------------------------------------------------------

function slideA6(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const ham = obj(s.data.hambatan) ?? {};
  const kartuHam = Object.keys(ham).map((c) => {
    const h = ham[c];
    const judul = n(s, `A6.hambatan.${c}.judul`) ?? (() => { const j = f(ambil(h, 'jenis'), ctx, undefined, LABEL_HAMBATAN); return j ? `${LABEL_CHANNEL[c as Channel] ?? c}: ${j}` : ''; })();
    const bukti = arr(ambil(h, 'bukti')).map((b) => f(b, ctx)).filter((x): x is string => x !== null);
    const cat = f(ambil(h, 'catatan'), ctx);
    if (!judul && bukti.length === 0) return '';
    return `<div class="kartu"><div class="besar">${esc(judul)}</div>${bukti.length ? `<div class="angka">${bukti.join(' · ')}</div>` : ''}${cat ? `<div class="ket">${cat}</div>` : ''}</div>`;
  }).filter((x) => x !== '');
  const peluang = arr(s.data.peluang).slice(0, 5).map((p, i) => [
    sel(ambil(p, 'aksi'), ctx), sel(ambil(p, 'divisi'), ctx), f(ambil(p, 'dampak'), ctx) ?? esc(n(s, `A6.peluang${i + 1}.dampakTeks`) ?? ''),
  ]);
  const tidak = arr(s.data.tidakDikerjakan).map((t) => {
    const a = f(ambil(t, 'aksi'), ctx);
    const al = f(ambil(t, 'alasan'), ctx);
    return a ? `<li>${a}${al ? ` — ${al}` : ''}</li>` : '';
  }).join('');
  return bungkus(s, d, `
<div class="kolom" style="--n:${Math.max(kartuHam.length, 1)}">${kartuHam.join('')}</div>
${tabel(['Peluang', 'Divisi', 'Perkiraan dampak'], peluang, { angka: [false, false, true] })}
${tidak ? `<div class="catatan">${kalimat(n(s, 'A6.tidakDikerjakan'))}<ul class="daftar">${tidak}</ul></div>` : ''}`);
}

// ---- T ----------------------------------------------------------------------

function slideT(s: SlideView, d: Dok): string {
  const arah = n(s, 'T.arah') ?? (isTampil(s.data.arah) && typeof s.data.arah.nilai === 'string' ? s.data.arah.nilai : '');
  const bukti = n(s, 'T.bukti');
  const lenc = d.ctx.mode === 'internal' && isTampil(s.data.arah) ? lencana(s.data.arah, d.ctx) : '';
  return bungkus(s, d, `
<div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:36px">
  <p class="tesis" style="margin:0">${esc(arah)}${lenc}</p>
  ${bukti ? `<p class="besar" style="margin:0">${esc(bukti)}</p>` : ''}
</div>`, 'oranye');
}

// ---- B1 ---------------------------------------------------------------------

function slideB1(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const k = obj(s.data.kartu) ?? {};
  const kartuB1 = barisKartu([
    kartu('GMV bulan dasar', f(k.gmvBaseline, ctx), '', true),
    kartu('Rata-rata tiga bulan', f(k.rataTigaBulan, ctx), '', true),
    kartu('Perubahan GMV per hari', f(k.perubahanGmvHarian, ctx), '', true),
    kartu('Angka masalah utama', f(k.angkaMasalah, ctx), '', true),
  ]);
  const tbl = tabelBulan(s.data.tabel, ctx, ['gmv', 'pengunjung', 'pesanan', 'cvrToko', 'nilaiPerPesanan', 'gmvAffiliate'], 'Toko', 'sempit');
  // TikTok: tabel kanal (template B1) di kanan, creator beromzet sebagai baris ke-7.
  // Shopee: tabel creator affiliate di kanan.
  const kanan = obj(ambil(s.data, 'tiktok', 'kanal'))
    ? tabelBulan(gabungBulan(ambil(s.data, 'tiktok', 'kanal'), s.data.affiliate, ['creatorBeromzet']), ctx,
      ['gmvTiktokShop', 'gmvTokopedia', 'gmvGabungan', 'gmvVideo', 'kontribusiVideo', 'gmvLive', 'creatorBeromzet'], 'Kanal', 'sempit label-nowrap')
    : tabelBulan(s.data.affiliate, ctx, ['creatorBeromzet', 'creatorBeromzet1jt', 'porsiCreatorTerbesar'], 'Affiliate', 'sempit');
  const temuan = [1, 2, 3].map((i) => slotCh(s, `temuan${i}`)).filter((t): t is string => !!t);
  const arah = slotCh(s, 'arahPrioritas');
  const kolBawah = temuan.length + (arah ? 1 : 0);
  return bungkus(s, d, `
${kartuB1}
<div class="kolom" style="--n:2">
  <div>${tbl}</div>
  <div>${kanan}</div>
</div>
${kolBawah ? `<div class="kolom" style="--n:${kolBawah}">${temuan.map((t) => `<p class="temuan">${esc(t)}</p>`).join('')}${arah ? `<p class="temuan redup">${esc(arah)}</p>` : ''}</div>` : ''}`);
}

/** Gabungkan metrik terpilih dari objek per-bulan kedua ke objek per-bulan pertama. */
function gabungBulan(a: unknown, b: unknown, metrik: string[]): Obj {
  const out: Obj = {};
  const oa = obj(a) ?? {};
  const ob = obj(b) ?? {};
  for (const bln of new Set([...Object.keys(oa), ...Object.keys(ob)])) {
    const baris: Obj = { ...(obj(oa[bln]) ?? {}) };
    for (const m of metrik) {
      const v = ambil(ob, bln, m);
      if (v !== undefined) baris[m] = v;
    }
    out[bln] = baris;
  }
  return out;
}

// ---- B2 ---------------------------------------------------------------------

function slideB2(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const iklan = tabelBulan(s.data.iklan, ctx, ['biaya', 'penjualan', 'roas', 'roi', 'biayaPerKlik', 'tayanganPerHari', 'biayaTerhadapGmv'], 'Iklan');
  const pohon = arr(s.data.pohon);
  const kanal = [...new Set(pohon.flatMap((r) => Object.keys(obj(ambil(r, 'kanal')) ?? {})))];
  const banyakKanal = kanal.length > 1;
  const kepala = ['Bulan', 'Dasar', 'Target', ...kanal.flatMap((k) => (banyakKanal ? [`Target ${label(k)}`, `Pengunjung ${label(k)}`] : ['Pengunjung perlu'])), 'Efisiensi tersirat'];
  const baris = pohon.map((r) => [
    (() => { const b = ambil(r, 'bulan'); return isTampil(b) && typeof b.nilai === 'string' ? kepalaBulan(b.nilai.slice(0, 7), null) : ''; })(),
    sel(ambil(r, 'dasar'), ctx), sel(ambil(r, 'target'), ctx),
    ...kanal.flatMap((k) => (banyakKanal
      ? [sel(ambil(r, 'kanal', k, 'target'), ctx), sel(ambil(r, 'kanal', k, 'pengunjungPerlu'), ctx)]
      : [sel(ambil(r, 'kanal', k, 'pengunjungPerlu'), ctx)])),
    sel(ambil(r, 'efisiensiTersirat'), ctx),
  ]);
  // Kolom yang seluruhnya kosong (mis. target tidak dibagikan) dibuang bersama kepalanya.
  const pakai = kepala.map((_, i) => i === 0 || baris.some((r) => r[i] !== ''));
  const kp = kepala.filter((_, i) => pakai[i]);
  const bp = baris.map((r) => r.filter((_, i) => pakai[i]));
  const kap = obj(s.data.cekKapasitas);
  const kapTeks = kap ? (() => { const q = f(kap.kuotaKonten, ctx); const g = f(kap.gmvPerKonten, ctx); return q && g ? `Cek kapasitas: ${q} konten per bulan, artinya ${g} GMV per konten untuk mencapai target bulan pertama.` : ''; })() : '';
  return bungkus(s, d, `
<div class="kolom" style="--n:2">
  <div>${iklan}${catatan(f(s.data.catatanKaki, ctx))}</div>
  <div>${tabel(kp.map(esc), bp, { angka: kp.map((_, i) => i > 0), kelas: 'label-nowrap' })}
  ${kalimat(slotCh(s, 'keteranganSkenario'), 'redup')}</div>
</div>
${kalimat(slotCh(s, 'catatanPenyebab'))}
${kapTeks ? `<p class="kalimat redup" style="margin:0">${kapTeks}</p>` : ''}`);
}

// ---- B3 ---------------------------------------------------------------------

function slideB3(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const fase = arr(s.data.fase).map((fz, i) => {
    const nama = slotCh(s, `fase${i + 1}.nama`) ?? (isTampil(ambil(fz, 'nama')) ? String((ambil(fz, 'nama') as Tampil).nilai ?? '') : '');
    const b = ambil(fz, 'bulan');
    const bulan = isTampil(b) && typeof b.nilai === 'string' ? namaBulan(b.nilai.slice(0, 7)) : '';
    const aksi = arr(ambil(fz, 'aksi')).slice(0, 3).map((a) => f(a, ctx)).filter((x): x is string => x !== null);
    const hasil = f(ambil(fz, 'angkaHasil'), ctx);
    return `<div class="kartu"><div class="label">Fase ${i + 1}${bulan ? ` · ${esc(bulan)}` : ''}</div><div class="besar">${esc(nama)}</div>
      ${aksi.length ? `<ul class="daftar">${aksi.map((a) => `<li>${a}</li>`).join('')}</ul>` : ''}${hasil ? `<div class="ket">Target GMV: ${hasil}</div>` : ''}</div>`;
  });
  const syarat = daftarNilai(s.data.syaratNaikFase, ctx);
  const berhasil = obj(s.data.definisiBerhasil);
  const barisBerhasil = berhasil ? ['d30', 'd60', 'd90'].map((k) => { const v = f(berhasil[k], ctx); return v ? `<li>${k.slice(1)} hari: ${v}</li>` : ''; }).join('') : '';
  return bungkus(s, d, `
<div class="kolom" style="--n:${Math.max(fase.length, 1)}">${fase.join('')}</div>
<div class="kolom" style="--n:2">
  <div>${syarat ? `<div class="bagian">Syarat naik fase</div>${syarat}` : ''}</div>
  <div>${catatan(slotCh(s, 'prinsipEksekusi') ? esc(slotCh(s, 'prinsipEksekusi')!) : f(s.data.prinsipEksekusi, ctx))}
  ${barisBerhasil ? `<div class="bagian">Definisi berhasil</div><ul class="daftar">${barisBerhasil}</ul>` : ''}</div>
</div>`);
}

// ---- B4 ---------------------------------------------------------------------

function slideB4(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const baris = arr(s.data.minggu).map((m) => [
    sel(ambil(m, 'no'), ctx), sel(ambil(m, 'mulai'), ctx),
    [f(ambil(m, 'aktivitas'), ctx), ...arr(ambil(m, 'tanggalBesar')).map((t) => f(t, ctx))].filter(Boolean).join(' · '),
    sel(ambil(m, 'pic'), ctx),
  ]);
  const rut = obj(s.data.rutinitasBulanan) ?? {};
  const barisRut = Object.keys(rut).map((k) => { const v = f(rut[k], ctx, k); return v ? `<li>${esc(label(k))}: ${v}</li>` : ''; }).join('');
  return bungkus(s, d, `
<div class="kolom" style="--n:1;grid-template-columns:minmax(0,3fr) minmax(0,1fr)">
  <div>${tabel(['Minggu', 'Mulai', 'Aktivitas utama', 'PIC'], baris, { angka: [true, false, false, false], kelas: 'rapat' })}</div>
  <div>${barisRut ? `<div class="bagian">Rutinitas bulanan</div><ul class="daftar">${barisRut}</ul>` : ''}</div>
</div>`);
}

// ---- B5 ---------------------------------------------------------------------

function slideB5(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const kol = ['baseline', 'bulan1', 'bulan2', 'bulan3'];
  const baris = arr(s.data.papan).map((r) => {
    const m = ambil(r, 'metrik');
    return [esc(label(typeof m === 'string' ? m : '')), ...kol.map((k) => sel(ambil(r, 'kolom', k), ctx))];
  }).filter((r) => r.slice(1).some((c) => c !== ''));
  const risiko = arr(s.data.risiko).slice(0, 3).map((r) => [sel(ambil(r, 'judul'), ctx), sel(ambil(r, 'pemilik'), ctx), sel(ambil(r, 'pencegahan'), ctx)]).filter((r) => r[0] !== '');
  const cat = slotCh(s, 'catatanTarget') ?? arr(s.data.catatanTarget).map((c) => (isTampil(c) && typeof c.nilai === 'string' ? c.nilai : '')).join(' ');
  // Catatan Wawasan Bisnis dari AM (isian wawasan_*): tampil di versi klien dan internal.
  const wawasan = obj(s.data.catatanWawasan) ?? {};
  const barisWawasan = ([['penjualanIklan', 'Penjualan dari iklan'], ['affiliate', 'Affiliate']] as const)
    .map(([k, l]) => { const v = f(wawasan[k], ctx); return v ? `<li><b>${l}:</b> ${v}</li>` : ''; }).join('');
  return bungkus(s, d, `
${tabel(['Target', 'Bulan dasar', 'Bulan 1', 'Bulan 2', 'Bulan 3'], baris, { angka: [false, true, true, true, true], sorot: [0] })}
${risiko.length ? `<div class="bagian">Risiko</div>${tabel(['Risiko', 'Pemilik', 'Pencegahan'], risiko)}` : ''}
${barisWawasan ? `<div><div class="bagian">Wawasan Bisnis</div><ul class="daftar">${barisWawasan}</ul></div>` : ''}
${catatan(cat ? esc(cat) : null)}`);
}

// ---- B6 ---------------------------------------------------------------------

function slideB6(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const k = obj(s.data.kartu) ?? {};
  const kartuB6 = barisKartu([
    kartu('Realisasi', f(k.realisasi, ctx)),
    kartu('Proyeksi akhir bulan', f(k.proyeksi, ctx)),
    kartu('Persen target', f(k.persenTarget, ctx), f(s.data.target, ctx) ? `Target ${f(s.data.target, ctx)}` : ''),
    kartu('Status', f(k.status, ctx, undefined, LABEL_STATUS_TARGET)),
  ]);
  const ph = obj(s.data.perHari) ?? {};
  const baris = Object.keys(ph).map((m) => [esc(label(m)), sel(ambil(ph, m, 'pembanding'), ctx), sel(ambil(ph, m, 'berjalan'), ctx), sel(ambil(ph, m, 'perubahan'), ctx)])
    .filter((r) => r.slice(1).some((c) => c !== ''));
  const tindakan = arr(s.data.tindakan).slice(0, 3).map((t) => [sel(ambil(t, 'aksi'), ctx), sel(ambil(t, 'pic'), ctx), sel(ambil(t, 'tanggal'), ctx)]).filter((r) => r[0] !== '');
  const laju = obj(s.data.laju);
  const lajuTeks = laju ? (() => { const p = f(laju.perHari, ctx); const x = f(laju.kelipatan, ctx); return p ? `Laju yang dibutuhkan: ${p} per hari${x ? ` (${x}× laju sekarang)` : ''}.` : ''; })() : '';
  return bungkus(s, d, `
${kartuB6}
<div class="kolom" style="--n:2">
  <div>${tabel(['Per hari', 'Bulan pembanding', 'Bulan berjalan', 'Perubahan'], baris, { angka: [false, true, true, true] })}</div>
  <div>${tindakan.length ? `<div class="bagian">Tindakan</div>${tabel(['Aksi', 'PIC', 'Tanggal'], tindakan)}` : ''}
  ${lajuTeks ? `<div class="catatan besar">${lajuTeks}</div>` : ''}${kalimat(slotCh(s, 'catatanLaju'))}</div>
</div>`);
}

// ---- C1 ---------------------------------------------------------------------

function slideC1(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const kuota = obj(s.data.kuotaMea) ?? {};
  const blokKuota = Object.keys(kuota).map((c) => {
    const o = obj(kuota[c]) ?? {};
    const isi = Object.keys(o).map((k) => { const v = f(o[k], ctx, k); return v ? `<li>${esc(label(k === 'live' ? 'jamLive' : k))}: ${v}</li>` : ''; }).join('');
    return isi ? `<div><div class="bagian">${esc(LABEL_CHANNEL[c as Channel] ?? c)}</div><ul class="daftar">${isi}</ul></div>` : '';
  }).filter((x) => x !== '');
  const kew = arr(s.data.kewajibanKlien).map((k) => [sel(ambil(k, 'item'), ctx), sel(ambil(k, 'tanggal'), ctx), sel(ambil(k, 'pemilik'), ctx)]).filter((r) => r[0] !== '');
  const ang = obj(s.data.anggaranIklan) ?? {};
  const barisAng = Object.keys(ang).map((c) => [esc(LABEL_CHANNEL[c as Channel] ?? c), sel(ambil(ang, c, 'perBulan'), ctx), sel(ambil(ang, c, 'biayaDitahan'), ctx)]).filter((r) => r[1] !== '' || r[2] !== '');
  const batas = f(s.data.batasPersetujuanKonten, ctx);
  return bungkus(s, d, `
<div class="kolom" style="--n:3">
  <div><div class="bagian">Kuota kerja MEA per bulan</div><div class="kolom" style="--n:${Math.max(blokKuota.length, 1)}">${blokKuota.join('')}</div></div>
  <div><div class="bagian">Kewajiban Anda</div>${tabel(['Butir', 'Tanggal', 'Penanggung jawab'], kew)}</div>
  <div>${barisAng.length ? `<div class="bagian">Anggaran iklan</div>${tabel(['Channel', 'Per bulan', 'Laju sekarang'], barisAng, { angka: [false, true, true] })}` : ''}
  ${batas ? `<p class="kalimat">Batas persetujuan konten: ${batas} kerja.</p>` : ''}</div>
</div>
${kalimat(n(s, 'C1.catatan'))}
${catatan(f(s.data.catatanUsulan, ctx))}`);
}

// ---- C2 ---------------------------------------------------------------------

function slideC2(s: SlideView, d: Dok): string {
  const ctx = d.ctx;
  const ritme = arr(s.data.ritme).map((r) => [sel(ambil(r, 'kegiatan'), ctx), sel(ambil(r, 'kapan'), ctx), sel(ambil(r, 'bahan'), ctx)]).filter((r) => r[0] !== '');
  const langkah = arr(s.data.langkahBerikutnya).map((l) => {
    const t = f(ambil(l, 'langkah'), ctx);
    const tg = f(ambil(l, 'tanggal'), ctx);
    return t ? `<li>${t}${tg ? ` — ${tg}` : ''}</li>` : '';
  }).join('');
  return bungkus(s, d, `
${tabel(['Ritme', 'Kapan', 'Bahan'], ritme)}
${langkah ? `<div class="bagian">Langkah berikutnya</div><ol class="daftar kalimat">${langkah}</ol>` : ''}
${catatan(f(s.data.masaBerlaku, ctx))}
${kalimat(n(s, 'C2.penutup'), 'besar')}
<p class="redup" style="margin:0">${esc(ATRIBUSI_FONT)}</p>`);
}

const PENYAJI: Readonly<Record<KodeSlide, (s: SlideView, d: Dok) => string>> = {
  S0: slideS0, A1: slideA1, A2: slideA2, A3: slideA3, A4: slideA4, A4b: slideA4, A5: slideA5, A6: slideA6, T: slideT,
  B1: slideB1, B2: slideB2, B3: slideB3, B4: slideB4, B5: slideB5, B6: slideB6, C1: slideC1, C2: slideC2,
};

// ---------------------------------------------------------------------------
// Panel internal
// ---------------------------------------------------------------------------

function panelQc(qc: QcHasil[], d: Dok): string {
  const urut = [...qc].sort((a, b) => ['gagal', 'peringatan', 'lolos'].indexOf(a.hasil) - ['gagal', 'peringatan', 'lolos'].indexOf(b.hasil));
  const bukanLolos = urut.filter((q) => q.hasil !== 'lolos');
  const jml = (h: string): number => qc.filter((q) => q.hasil === h).length;
  const baris = bukanLolos.slice(0, 12).map((q) => [esc(q.id), esc(q.hasil), esc(q.pesan)]);
  const isi = `<div class="panel-internal"><div class="besar">Pemeriksaan mutu: ${jml('gagal')} gagal · ${jml('peringatan')} peringatan · ${jml('lolos')} lolos</div></div>
${tabel(['Butir', 'Hasil', 'Pesan'], baris, { sorot: bukanLolos.map((q, i) => (q.hasil === 'gagal' ? i : -1)).filter((i) => i >= 0) })}
${bukanLolos.length > 12 ? `<p class="redup">dan ${bukanLolos.length - 12} butir lain di layar detail.</p>` : ''}`;
  return `<div class="bingkai"><section class="slide" data-kode="QC"><div class="pita internal">${PITA_INTERNAL}</div>
<header class="kepala"><div class="garis-oranye"></div><div class="bagian">INTERNAL</div><h1 class="judul">Pemeriksaan mutu</h1></header>
<div class="isi">${isi}</div><footer class="kaki"><span>MEA Agency × ${esc(d.brand)}</span><span>QC</span></footer></section></div>`;
}

function kumpulkanSumber(x: unknown, out: Set<string>): void {
  if (isTampil(x)) {
    for (const sb of x.sumber ?? []) out.add(`${sb.jenis}:${sb.ref}`);
    return;
  }
  if (Array.isArray(x)) for (const e of x) kumpulkanSumber(e, out);
  else if (x !== null && typeof x === 'object') for (const v of Object.values(x)) kumpulkanSumber(v, out);
}

/** Panel di bawah slide (layar saja): tanda usulan/perlu data + sumber. */
function panelSlide(s: SlideView): string {
  const sumber = new Set<string>();
  kumpulkanSumber(s.data, sumber);
  const tanda = (s.tanda ?? []).map((t) => `<li>${esc(t.status)} · ${esc(t.path)} — ${esc(t.pesan)}</li>`).join('');
  if (!tanda && sumber.size === 0) return '';
  return `<div class="anotasi" style="width:min(100%,1920px);margin:-12px auto 24px;padding:0 16px"><div class="panel-internal">
${tanda ? `<div><b>Tanda (${s.tanda!.length})</b><ul>${tanda}</ul></div>` : ''}
${sumber.size ? `<div><b>Sumber</b>: ${[...sumber].sort().map(esc).join(', ')}</div>` : ''}</div></div>`;
}

// ---------------------------------------------------------------------------
// Dokumen
// ---------------------------------------------------------------------------

const SKALA_BOOT = `
(function(){
 function atur(){ var b=document.querySelectorAll('.bingkai'); for(var i=0;i<b.length;i++){ var k=b[i].clientWidth/1920, s=b[i].firstElementChild; if(!s) continue; s.style.setProperty('--skala', String(k)); b[i].style.aspectRatio='auto'; b[i].style.height=(s.offsetHeight*k)+'px'; } }
 atur(); window.addEventListener('resize', atur);
 window.addEventListener('beforeprint', function(){ var b=document.querySelectorAll('.bingkai'); for(var i=0;i<b.length;i++){ var s=b[i].firstElementChild; if(s) s.style.setProperty('--skala','1'); b[i].style.height=''; } });
 window.addEventListener('afterprint', atur);
})();`;

function tanggalBerkas(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, '');
}

function namaBersih(s: string): string {
  return s.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'Brand';
}

/** §2.11.3 — `BrandDeck-<Brand>-<YYYYMMDD>[-INTERNAL|-PRATINJAU].pdf`. */
export function namaBerkasDeck(payload: BrandDeckPayload, mode: ModeRender, opsi: OpsiRender = {}): string {
  const akhiran = mode === 'internal' ? '-INTERNAL' : opsi.pratinjau ? '-PRATINJAU' : '';
  return `BrandDeck-${namaBersih(payload.meta.klien.namaBrand)}-${tanggalBerkas(payload.meta.dirakitPada)}${akhiran}.pdf`;
}

function namaBrandKlien(slides: SlideView[]): string {
  const s0 = slides.find((s) => s.kode === 'S0');
  const v = s0 ? s0.data.namaBrand : null;
  return isTampil(v) && typeof v.nilai === 'string' ? v.nilai : '';
}

/**
 * Dokumen HTML mandiri satu deck. Mode `klien` tidak pernah membaca payload
 * di luar `proyeksiKlien` (kecuali nama berkas cetak, yang memakai nama brand
 * dan tanggal rakit — dua hal yang sudah tampil di sampul).
 */
export function renderBrandDeckHtml(payload: BrandDeckPayload, narasi: NarasiSlot, mode: ModeRender, opsi: OpsiRender = {}): string {
  const pratinjau = opsi.pratinjau === true;
  let slides: SlideView[];
  if (mode === 'klien') {
    const p = proyeksiKlien(payload, narasi);
    slides = p.slides.map((s) => ({ kode: s.kode, channel: s.channel, data: s.data, narasi: s.narasi }));
  } else {
    slides = payload.slides.map((s) => {
      const nar: Record<string, string> = {};
      for (const slot of s.narasiSlot) if (typeof narasi[slot] === 'string') nar[slot] = narasi[slot];
      return { kode: s.kode, channel: s.channel, data: s.data, narasi: nar, tanda: s.tanda };
    });
  }
  const ctx: Ctx = { mode, overlay: payload.meta.visibilitasStrategi };
  const brand = namaBrandKlien(slides) || (mode === 'internal' ? payload.meta.klien.namaBrand : '');
  const d: Dok = { brand, ctx, pratinjau };
  const isi = slides.map((s) => PENYAJI[s.kode](s, d) + (mode === 'internal' ? panelSlide(s) : '')).join('\n');
  const qc = mode === 'internal' ? panelQc(payload.qc, d) : '';
  const judul = `${brand ? `${brand} — ` : ''}Brand Analysis & Roadmap 90 Hari${mode === 'internal' ? ' — Internal' : ''}${pratinjau ? ' — Pratinjau' : ''}`;
  const namaPdf = namaBerkasDeck(payload, mode, opsi);
  return `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${esc(judul)}</title>
<style>${DECK_CSS}
@media print{.anotasi{display:none}}</style></head>
<body data-mode="${mode}"${pratinjau ? ' data-pratinjau="1"' : ''}>
<div class="alat"><span class="label-alat">${esc(judul)}</span><button id="btnPdf" type="button">Unduh PDF (Ctrl+P)</button></div>
<main class="deck">${qc}
${isi}</main>
<script>window.REPORT_PDF_NAME=${jsonForScript(namaPdf)};</script>
<script>${SKALA_BOOT}</script>
<script>${PRINT_BOOT}</script></body></html>`;
}
