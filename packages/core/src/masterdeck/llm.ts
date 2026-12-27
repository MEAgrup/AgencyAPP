/**
 * Master Deck AM — isian narasi oleh model bahasa (M23 §4.4, keputusan
 * `docs/decisions/2026-12-22-m23-isian-narasi-ai.md`).
 *
 * Mesin MURNI: tidak memanggil model, tidak menyentuh jaringan atau DB. Ia
 *   1. menentukan bidang mana yang BOLEH diisi model (`bidangLlm`) — daftar putih
 *      sempit: analisa dari data toko dan rekomendasi tindakan. Fakta dari klien,
 *      riset pasar/kompetitor, suara konsumen, komitmen (KPI, jadwal, PIC, tanggal),
 *      dan angka TIDAK pernah masuk daftar ini;
 *   2. merakit prompt deterministik dari dokumen + sumber + basis pengetahuan
 *      (`rakitPromptLlm`) — byte yang sama untuk masukan yang sama, supaya cache
 *      prompt di sisi penyedia bisa dipakai;
 *   3. menyaring keluaran model (`saringIsianLlm`): hanya path daftar putih yang
 *      masih berstatus contoh, muat di kotak slide, dan TANPA angka yang tidak
 *      tertulis di deck atau basis pengetahuan. Yang lolos menjadi operasi `usul`
 *      (status `a` — usulan AI, belum ditinjau AM).
 *
 * Pemanggil model (SDK, kunci API, model) ada di `apps/api`; domain menyuntikkannya.
 */
import { ambil, daun, tiapDaun } from './dok';
import { slideTampil } from './slide';
import type { LaporanPdt, SumberDeck } from './sumber';
import { KUNCI_ATRIBUT } from './dok';
import type { IsiDeck, KunciSlide, MasterDeckDok, OpDeck, Simpul } from './types';

// ---------------------------------------------------------------------------
// Daftar putih bidang
// ---------------------------------------------------------------------------

interface PolaBidang {
  re: RegExp;
  /** Arti bidang untuk model. `{n}` diganti nomor urut (mulai 1). */
  arti: string;
  /** Batas karakter; fungsi menerima panjang teks contoh templat. */
  batas: number | ((panjangContoh: number) => number);
}

const TAHAP_AIDA = ['Awareness', 'Interest', 'Desire', 'Action'] as const;

/**
 * Bidang yang boleh diusulkan model. Urutan = urutan slide. Batas karakter
 * diuji lewat render (tidak ada slide meluap saat semua bidang diisi sepanjang
 * batasnya) — `masterdeck.test.ts`.
 */
const POLA_BIDANG_LLM: readonly PolaBidang[] = [
  { re: /^s02\.peluang\.\d+\.t$/, arti: 'Peluang pertumbuhan #{n}: satu kekuatan atau celah yang terlihat dari data toko dan layak dimanfaatkan', batas: 85 },
  { re: /^s07\.aida\.\d+\.konten$/, arti: 'Jenis konten yang disarankan untuk tahap perjalanan pembeli di baris ini', batas: 46 },
  { re: /^s10\.s\.\d+\.t$/, arti: 'SWOT — Strengths #{n}: kekuatan toko yang terbukti dari data', batas: 38 },
  { re: /^s10\.w\.\d+\.t$/, arti: 'SWOT — Weaknesses #{n}: kelemahan toko yang terbukti dari data', batas: 38 },
  { re: /^s10\.o\.\d+\.t$/, arti: 'SWOT — Opportunities #{n}: peluang yang didukung data toko atau Strategi klien', batas: 38 },
  { re: /^s10\.t\.\d+\.t$/, arti: 'SWOT — Threats #{n}: ancaman yang didukung data toko atau Strategi klien (jangan mengarang kompetitor)', batas: 38 },
  { re: /^s10\.akar\.\d+\.akar$/, arti: 'Hipotesis akar masalah untuk temuan di baris ini (nada dugaan, belum terbukti)', batas: 58 },
  { re: /^s10\.akar\.\d+\.aksi$/, arti: 'Aksi untuk menguji atau mengatasi akar masalah di baris ini', batas: 38 },
  { re: /^s11\.major\.\d+\.t$/, arti: 'Major project #{n}: inisiatif dampak tinggi, usaha tinggi', batas: 34 },
  { re: /^s11\.fill\.\d+\.t$/, arti: 'Fill-in #{n}: pekerjaan dampak rendah, usaha rendah', batas: 34 },
  { re: /^s11\.low\.\d+\.t$/, arti: 'Low priority #{n}: yang sebaiknya ditunda (dampak rendah, usaha tinggi)', batas: 34 },
  { re: /^s13\.kanal\.\d+\.standar$/, arti: 'Standar eksekusi kanal di baris ini: cara kerja yang disarankan untuk toko ini', batas: 58 },
  { re: /^s15\.baris\.[0-4]\.palang\.\d+\.teks$/, arti: 'Kegiatan roadmap 90 hari untuk baris ini pada rentang minggu palang ini (tanpa tanggal, tanpa PIC)', batas: (n) => Math.max(10, Math.round(n * 1.15)) },
  { re: /^s17\.aksi\.\d+\.aksi$/, arti: 'Langkah berikutnya #{n}: tindakan konkret sesudah presentasi ini (tanpa PIC, tanpa tanggal)', batas: 32 },
  { re: /^l4\.kanal\.\d+\.aksi$/, arti: 'Satu aksi prioritas untuk kanal di kartu ini, berdasarkan angka kartu yang sama', batas: 38 },
];

export interface BidangLlm {
  path: string;
  slide: KunciSlide;
  arti: string;
  /** Teks templat (untuk klien lain) — acuan panjang dan gaya saja. */
  contoh: string;
  batas: number;
  /** Daun lain di baris yang sama (label kanal, temuan, nama baris roadmap, …). */
  konteks: Record<string, string>;
}

function polaUntuk(path: string): PolaBidang | null {
  return POLA_BIDANG_LLM.find((p) => p.re.test(path)) ?? null;
}

function daunSejajar(x: unknown, kecuali: string | null, keluar: Record<string, string>): void {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return;
  for (const [k, v] of Object.entries(x as Simpul)) {
    if (k === '_s' || k === kecuali || KUNCI_ATRIBUT.has(k) || typeof v !== 'string' || v === '') continue;
    if (!(k in keluar)) keluar[k] = v;
  }
}

/** Konteks baris: daun string milik objek induk, lalu milik baris di atasnya (untuk larik bersarang). */
function konteksBaris(isi: IsiDeck, path: string): Record<string, string> {
  const seg = path.split('.');
  const kunci = seg[seg.length - 1];
  const keluar: Record<string, string> = {};
  daunSejajar(ambil(isi, seg.slice(0, -1).join('.')), kunci, keluar);
  // `s15.baris.2.palang.1.teks` → baris induknya `s15.baris.2` (nama baris, PIC).
  if (seg.length >= 6) daunSejajar(ambil(isi, seg.slice(0, -3).join('.')), null, keluar);
  if (/^s07\.aida\.\d+\.konten$/.test(path)) {
    const tahap = TAHAP_AIDA[Number(seg[2])];
    if (tahap) keluar.tahap = tahap;
  }
  return keluar;
}

/**
 * Bidang yang boleh diisi model SAAT INI: masuk daftar putih, masih berstatus
 * contoh (`c`), dan slidenya tampil di mode deck (slide di luar mode atau yang
 * disembunyikan tidak dicetak — tidak ada gunanya membayar tokennya).
 */
export function bidangLlm(dok: MasterDeckDok): BidangLlm[] {
  const tampil = new Set<string>(slideTampil(dok).map((s) => s.kunci));
  const keluar: BidangLlm[] = [];
  tiapDaun(dok.isi, (path, nilai, st) => {
    if (st !== 'c') return;
    const slide = path.split('.')[0] as KunciSlide;
    if (!tampil.has(slide)) return;
    const pola = polaUntuk(path);
    if (!pola) return;
    const seg = path.split('.');
    const n = seg.map(Number).filter((x) => Number.isInteger(x)).pop();
    keluar.push({
      path,
      slide,
      arti: pola.arti.replace('{n}', String((n ?? 0) + 1)),
      contoh: nilai,
      batas: typeof pola.batas === 'number' ? pola.batas : pola.batas(nilai.length),
      konteks: konteksBaris(dok.isi, path),
    });
  });
  return keluar;
}

// ---------------------------------------------------------------------------
// Pagar angka
// ---------------------------------------------------------------------------

const RE_ANGKA = /Rp\s?\d[\d.,]*(?:\s?(?:rb|jt|M|T)\b)?|\d[\d.,]*\s?%|\d[\d.,]*\s?×/g;

const normalAngka = (t: string): string => t.replace(/\s+/g, '').replace(/[.,]+$/, '').toLowerCase();

/** Token angka "berat" dalam teks: rupiah, persen, kelipatan ×. Bilangan polos (mis. "3 variasi") tidak dihitung. */
export function angkaDalam(teks: string): string[] {
  return (teks.match(RE_ANGKA) ?? []).map(normalAngka);
}

/** Himpunan angka yang sah dikutip: angka klien yang tertulis di deck (status d/u/i) + basis pengetahuan. */
export function angkaBersumber(dok: MasterDeckDok, kb: readonly PotonganKb[]): Set<string> {
  const set = new Set<string>();
  tiapDaun(dok.isi, (_p, nilai, st) => {
    // Hanya angka klien ini: data sistem, usulan hitung mesin, isian AM. Teks tetap templat
    // (tanpa status — mis. tabel titik impas generik), teks contoh, dan usulan AI bukan sumber.
    if (st !== 'd' && st !== 'u' && st !== 'i') return;
    for (const a of angkaDalam(nilai)) set.add(a);
  });
  for (const k of kb) for (const a of angkaDalam(k.isi)) set.add(a);
  return set;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

export interface PotonganKb {
  judul: string;
  isi: string;
}

export const ATURAN_LLM = `Kamu membantu Account Manager MEA Digital Agency menulis narasi deck presentasi klien (Master Deck) untuk satu toko di TikTok Shop atau Shopee. Deck dibaca pemilik brand. Account Manager meninjau setiap kalimatmu sebelum tampil ke klien, jadi tugasmu memberi draf yang jujur dan spesifik, bukan draf yang terdengar meyakinkan.

Yang kamu isi hanya bidang yang terdaftar di BIDANG: analisa dari data toko dan rekomendasi tindakan, dalam Bahasa Indonesia yang lugas.

Aturan isi:
1. Setiap kalimat harus bisa ditelusuri ke ISI DECK, DATA TOKO, STRATEGI KLIEN, atau BASIS PENGETAHUAN. Tulis dasarnya secara singkat di \`dasar\` (contoh: "ROI 22,52× → 25,77×; GMV LIVE per jam turun 44%").
2. Angka rupiah, persen, dan kelipatan (×) hanya boleh dikutip PERSIS seperti tertulis di ISI DECK atau BASIS PENGETAHUAN. Jangan menghitung angka baru, jangan membulatkan ulang, jangan menebak. Sistem menolak bidang yang memuat angka tanpa sumber.
3. Jangan mengarang fakta di luar data: nama atau perilaku kompetitor, harga pasar, ulasan pembeli, stok, margin, tanggal, PIC, atau klaim produk. Kalau data tidak cukup untuk mengisi sebuah bidang dengan jujur, lewati bidang itu — jangan masukkan ke keluaran. Bidang yang dilewati tetap ditulis Account Manager; itu lebih baik daripada karangan.
4. Rekomendasi diambil dari BASIS PENGETAHUAN bila ada yang relevan; bila tidak ada, turunkan dari data toko dan Strategi klien. Rekomendasi harus spesifik untuk toko ini — sebut kanal, produk, atau metrik yang dimaksud — bukan nasihat umum yang berlaku untuk toko mana pun.
5. \`contoh\` di tiap bidang adalah teks templat untuk klien LAIN (kategori skincare). Pakai hanya sebagai acuan panjang dan gaya; jangan menyalin isinya.
6. Patuhi \`batas\` karakter tiap bidang: teks tampil di kotak slide berukuran tetap. Satu baris, tanpa markdown, tanpa tanda kurung siku.
7. Gaya: kalimat pendek, kata kerja aktif, tanpa superlatif. Untuk hipotesis akar masalah pakai nada dugaan ("kemungkinan", "diduga") karena belum terbukti.
8. Bidang dalam satu kelompok (mis. tiga peluang, empat aksi) tidak boleh mengulang hal yang sama.`;

/**
 * Pengantar BASIS PENGETAHUAN di prompt. KB berisi kaidah kerja umum — tanpa
 * pengantar ini model cenderung menuliskannya sebagai temuan tentang toko.
 */
export const CARA_PAKAI_KB = `Butir di bawah adalah kaidah kerja umum, BUKAN fakta tentang toko ini. Cara pakai:
- Pakai hanya butir yang cocok dengan angka di DATA TOKO atau ISI DECK. Butir yang gejalanya tidak terlihat di data toko ini diabaikan.
- Jangan menulis butir KB sebagai temuan (kekuatan, kelemahan, peluang, ancaman). Temuan selalu dari data toko; KB dipakai untuk menjelaskan kemungkinan akar masalah dan memilih aksi.
- Bila sebuah teks bersandar pada butir KB, sebut id sumbernya di \`dasar\` bersama datanya dengan pola "<data toko>; KB <id sumber>".
- Penanda "(sumber: …)" hanya untuk \`dasar\`; jangan menuliskannya di teks slide.`;

/** Bagian Laporan PDT yang dibawa ke model — angka mentah untuk bernalar, bukan untuk dikutip. */
function ringkasLaporan(l: LaporanPdt | null): Record<string, unknown> | null {
  if (!l) return null;
  const x = l as unknown as Record<string, unknown>;
  const ambilKunci = (kunci: readonly string[]): Record<string, unknown> => {
    const o: Record<string, unknown> = {};
    for (const k of kunci) if (x[k] !== undefined && x[k] !== null) o[k] = x[k];
    return o;
  };
  const keluar = ambilKunci(['kpi', 'live', 'iklan', 'kanal', 'video', 'videoShopee', 'afiliasi', 'promo', 'layanan']);
  const produk = (x.produk as { top?: Record<string, unknown>[] } | null | undefined)?.top;
  if (produk) keluar.produkTeratas = produk.slice(0, 12).map((p) => ({ nama: p.namaProduk, gmv: p.gmv, cvr: p.cvr, kuadran: p.kuadran }));
  const kampanye = x.kampanye as { totalKampanye?: number; top?: Record<string, unknown>[] } | null | undefined;
  if (kampanye?.top) {
    keluar.kampanye = {
      total: kampanye.totalKampanye ?? null,
      teratas: kampanye.top.slice(0, 15).map((k) => ({ label: k.label, biaya: k.biaya, pesanan: k.pesanan, roas: k.roas, gmv: k.gmv })),
    };
  }
  const kreator = (x.kreator as { top?: Record<string, unknown>[] } | null | undefined)?.top;
  if (kreator) keluar.kreatorTeratas = kreator.slice(0, 5).map((k) => ({ handle: k.handle, gmv: k.gmv }));
  const funnel = (x.tahap as { funnel?: Record<string, unknown>[] } | null | undefined)?.funnel;
  if (funnel) keluar.funnel = funnel.map((f) => ({ langkah: f.label ?? f.kode, nilai: f.nilai ?? null }));
  const sesi = (x.sesiLive as { top?: Record<string, unknown>[] } | null | undefined)?.top;
  if (sesi) keluar.sesiLiveTeratas = sesi.slice(0, 5).map((s) => ({ mulai: s.waktuPosting, durasiDetik: s.durasiDetik, gmv: s.gmv, gmvPerJam: s.gmvPerJam, akunToko: s.akunToko }));
  return keluar;
}

/** Data toko untuk model: JSON dengan urutan kunci tetap. */
export function paketDataLlm(s: SumberDeck): Record<string, unknown> {
  const lalu = ringkasLaporan(s.pembanding);
  return {
    klien: { nama: s.klien.nama, platform: s.klien.platformLabel, kanalAktif: s.klien.kanalAktif },
    mode: s.mode,
    periode: s.periode,
    periodeIni: ringkasLaporan(s.laporan),
    // Periode pembanding: cukup angka tingkat toko — rincian produk/kampanye hanya untuk periode ini.
    periodeSebelumnya: lalu ? Object.fromEntries(Object.entries(lalu).filter(([k]) => ['kpi', 'live', 'iklan', 'video', 'afiliasi', 'kanal'].includes(k))) : null,
    tren: s.tren,
    faktaTambahan: s.tambahan ?? null,
    kontrakBulan: s.kontrakBulan,
  };
}

/**
 * Bidang deck yang TIDAK dikirim ke model walau berisi data: nama orang yang tidak
 * berguna untuk analisa (minimalisasi data — keputusan 2026-12-22 butir 6).
 */
export const BIDANG_TIDAK_DIKIRIM: ReadonlySet<string> = new Set(['s01.am']);

function isiDeckUntukModel(dok: MasterDeckDok): string {
  const tampil = new Set<string>(slideTampil(dok).map((x) => x.kunci));
  const baris: string[] = [];
  tiapDaun(dok.isi, (path, nilai, st) => {
    if (!tampil.has(path.split('.')[0]) || BIDANG_TIDAK_DIKIRIM.has(path)) return;
    // Teks contoh templat dan usulan AI terdahulu BUKAN fakta — tidak ikut.
    if (st === 'c' || st === 'a' || nilai === '') return;
    if (st === undefined && KUNCI_ATRIBUT.has(path.split('.').pop() as string)) return;
    baris.push(`${path} = ${nilai}${st === 'p' ? '  (kosong — belum ada datanya)' : ''}`);
  });
  return baris.join('\n');
}

export interface PromptLlm {
  /** Aturan + basis pengetahuan — stabil lintas klien, kandidat cache. */
  system: string;
  /** Data toko + daftar bidang — berbeda tiap deck. */
  user: string;
  bidang: BidangLlm[];
}

export function rakitPromptLlm(masuk: { dok: MasterDeckDok; sumber: SumberDeck; kb: readonly PotonganKb[] }): PromptLlm {
  const bidang = bidangLlm(masuk.dok);
  const kb = masuk.kb.length > 0
    ? `${CARA_PAKAI_KB}\n\n${masuk.kb.map((k, i) => `### ${i + 1}. ${k.judul}\n${k.isi.trim()}`).join('\n\n')}`
    : '(Belum ada basis pengetahuan yang disambungkan. Turunkan rekomendasi dari data toko dan Strategi klien saja.)';
  const system = `${ATURAN_LLM}\n\n## BASIS PENGETAHUAN\n${kb}`;
  const user = [
    '## ISI DECK (angka dan teks yang sudah ada di slide — satu-satunya sumber angka yang boleh dikutip)',
    isiDeckUntukModel(masuk.dok),
    '',
    '## DATA TOKO (angka mentah untuk bernalar; jangan dikutip sebagai angka di narasi)',
    JSON.stringify(paketDataLlm(masuk.sumber)),
    '',
    '## STRATEGI KLIEN',
    masuk.sumber.strategi ? JSON.stringify(masuk.sumber.strategi) : '(Belum ada Strategi untuk klien ini.)',
    '',
    '## BIDANG (isi yang bisa kamu isi dengan jujur; lewati sisanya)',
    JSON.stringify(bidang.map((b) => ({ path: b.path, arti: b.arti, baris: b.konteks, contoh: b.contoh, batas: b.batas }))),
  ].join('\n');
  return { system, user, bidang };
}

/** Skema keluaran terstruktur (JSON Schema). */
export const SKEMA_KELUARAN_LLM = {
  type: 'object',
  properties: {
    isian: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path bidang, persis seperti di BIDANG.' },
          teks: { type: 'string', description: 'Teks untuk slide, satu baris, dalam batas karakter bidang.' },
          dasar: { type: 'string', description: 'Data atau butir basis pengetahuan yang mendasari teks ini, singkat.' },
        },
        required: ['path', 'teks', 'dasar'],
        additionalProperties: false,
      },
    },
  },
  required: ['isian'],
  additionalProperties: false,
} as const;

// ---------------------------------------------------------------------------
// Saringan keluaran
// ---------------------------------------------------------------------------

export type AlasanTolak = 'bukan_bidang' | 'ganda' | 'kosong' | 'terlalu_panjang' | 'format' | 'angka_tanpa_sumber';

export interface HasilSaringLlm {
  ops: Extract<OpDeck, { op: 'usul' }>[];
  ditolak: { path: string; alasan: AlasanTolak }[];
}

const BATAS_DASAR = 300;

/**
 * Saring keluaran model. `mentah` = hasil `JSON.parse` keluaran (bentuk tidak
 * dipercaya). Tidak pernah melempar karena isi yang buruk — bidang yang gagal
 * hanya ditolak, bidang lain tetap jalan.
 */
export function saringIsianLlm(dok: MasterDeckDok, mentah: unknown, kb: readonly PotonganKb[]): HasilSaringLlm {
  const boleh = new Map(bidangLlm(dok).map((b) => [b.path, b]));
  const angkaSah = angkaBersumber(dok, kb);
  const ops: HasilSaringLlm['ops'] = [];
  const ditolak: HasilSaringLlm['ditolak'] = [];
  const terpakai = new Set<string>();
  const daftar = mentah !== null && typeof mentah === 'object' && Array.isArray((mentah as { isian?: unknown }).isian)
    ? (mentah as { isian: unknown[] }).isian
    : [];
  for (const item of daftar) {
    if (item === null || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const path = typeof o.path === 'string' ? o.path : '';
    const tolak = (alasan: AlasanTolak): void => { ditolak.push({ path: path.slice(0, 80), alasan }); };
    const b = boleh.get(path);
    if (!b || daun(dok.isi, path)?.status !== 'c') { tolak('bukan_bidang'); continue; }
    if (terpakai.has(path)) { tolak('ganda'); continue; }
    const teks = typeof o.teks === 'string' ? o.teks.replace(/\s+/g, ' ').trim() : '';
    if (teks.length < 3) { tolak('kosong'); continue; }
    if (teks.length > b.batas) { tolak('terlalu_panjang'); continue; }
    if (/[[\]]/.test(teks) || /[*_`#]{2,}/.test(teks)) { tolak('format'); continue; }
    if (angkaDalam(teks).some((a) => !angkaSah.has(a))) { tolak('angka_tanpa_sumber'); continue; }
    terpakai.add(path);
    const dasar = typeof o.dasar === 'string' ? o.dasar.replace(/\s+/g, ' ').trim().slice(0, BATAS_DASAR) : '';
    ops.push({ op: 'usul', path, nilai: teks, dasar });
  }
  return { ops, ditolak };
}
