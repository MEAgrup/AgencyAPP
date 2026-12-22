/**
 * M23 Master Deck AM — bentuk dokumen `cdps.masterdeck.v1`.
 * PRD `docs/prd/CDPS_Module23_Master_Deck_AM.md` §3.
 *
 * Satu deck = satu DOKUMEN yang seluruh teksnya bisa disunting AM. Dua lapis teks:
 *
 * - **Isi** (`dok.isi`): konten per slide. Setiap daun adalah STRING (angka pun
 *   disimpan sebagai teks tampil, mis. `Rp110,4 jt`), supaya AM menyunting persis
 *   apa yang terlihat. Grafik membaca angka dari teks itu (`angkaDariTeks`).
 *   Setiap objek membawa `_s` — asal tiap daunnya (`StatusIsi`).
 * - **Label** (`dok.label`): teks tetap templat (judul kartu, kepala tabel, sumbu).
 *   Bawaannya hidup di penyaji; yang tersimpan hanya TIMPAAN AM.
 *
 * Larik selalu berisi objek (bukan string polos) supaya status ikut pindah saat
 * baris dihapus/ditambah.
 */

export const SKEMA_MASTER_DECK = 'cdps.masterdeck.v1';
/** Dokumen Master Deck Lite (24 slide, pertemuan pertama klien paket Basic) — PRD M23 §2A. */
export const SKEMA_MASTER_DECK_LITE = 'cdps.masterdeck.lite.v1';

/** Tiga pemakaian deck lengkap ("3 in 1" di sampul). Menentukan slide yang tampil dan periode data. */
export type ModeLengkap = 'onboarding' | 'weekly' | 'monthly';
/** Semua mode deck: tiga mode deck lengkap + `lite` (bentuk 24 slide tersendiri). */
export type ModeDeck = ModeLengkap | 'lite';
export const MODE_LENGKAP: readonly ModeLengkap[] = ['onboarding', 'weekly', 'monthly'];
export const MODE_DECK: readonly ModeDeck[] = [...MODE_LENGKAP, 'lite'];
export const LABEL_MODE: Readonly<Record<ModeDeck, string>> = { onboarding: 'Onboarding', weekly: 'Weekly', monthly: 'Monthly', lite: 'Lite' };

/**
 * Asal satu daun isi.
 * - `d` data — dibaca dari sistem (Laporan PDT, Strategi, data klien).
 * - `u` usulan — dihitung mesin dari data dengan aturan tertulis (mis. target +20%).
 * - `c` contoh — teks ilustrasi templat, BELUM diganti AM.
 * - `p` perlu data — bidang angka yang sumbernya tidak ada di sistem; tampil `[perlu data]`.
 * - `i` isian — ditulis atau dikonfirmasi AM.
 * - `a` usulan AI — narasi yang ditulis model bahasa dari data toko + basis pengetahuan
 *   (M23 §4.4), BELUM ditinjau AM. Diperlakukan seperti `c` di tampilan cetak (pita DRAF)
 *   dan seperti `i` saat data disegarkan (tidak ditimpa).
 * Daun tanpa entri = teks tetap templat (metodologi baku), bukan contoh.
 */
export type StatusIsi = 'd' | 'u' | 'c' | 'p' | 'i' | 'a';
export const LABEL_STATUS: Readonly<Record<StatusIsi, string>> = {
  d: 'Data sistem',
  u: 'Usulan mesin',
  c: 'Contoh — belum diganti',
  p: 'Perlu data',
  i: 'Diisi AM',
  a: 'Usulan AI — belum ditinjau',
};

export const TEKS_PERLU_DATA = '[perlu data]';

export type St = Record<string, StatusIsi>;
/** Objek isi: daun string, larik objek isi, atau `_s`. */
export interface Simpul {
  _s?: St;
  [kunci: string]: string | Simpul | Simpul[] | St | undefined;
}

export interface Butir extends Simpul { t: string }

// ---------------------------------------------------------------------------
// Isi per slide
// ---------------------------------------------------------------------------

export interface IsiS01 extends Simpul { klien: string; platform: string; periode: string; am: string }

export interface Kpi extends Simpul { label: string; nilai: string; ket: string; status: string }
export interface IsiS02 extends Simpul { kpi: Kpi[]; tantangan: Butir[]; peluang: Butir[]; fokus: Butir[]; target: string }

export interface Tahap extends Simpul { nama: string; ket: string; next: string }
export interface Pasang extends Simpul { label: string; nilai: string }
export interface IsiS03 extends Simpul {
  /** Nomor tahap (1–5) tempat klien berada. */
  posisi: string;
  tahap: Tahap[];
  profil: Pasang[];
  why: string;
  how: string;
  what: string;
}

export interface IsiS04 extends Simpul {
  angka: (Simpul & { nilai: string; ket: string })[];
  scope: (Simpul & { area: string; agency: string; brand: string; status: string })[];
  kesiapan: (Simpul & { item: string; status: string })[];
}

export interface IsiS05 extends Simpul {
  indikator: (Simpul & { nama: string; kini: string; benchmark: string; status: string })[];
  total: string;
  kanal: (Simpul & { persen: string; nama: string })[];
}

export interface Batang extends Simpul { label: string; nilai: string }
export interface IsiS06 extends Simpul {
  judul: string;
  kepalaGmv: string;
  gmv: (Batang & { delta: string })[];
  kepalaBiaya: string;
  biaya: Batang[];
  kepalaRoi: string;
  roi: Batang[];
  insight: string;
}

export interface IsiS07 extends Simpul {
  funnel: (Simpul & { label: string; nilai: string; lolos: string })[];
  aida: (Simpul & { tahap: string; konten: string; kpi: string })[];
}

export interface IsiS08 extends Simpul {
  persona: (Simpul & { kode: string; nama: string; peran: string; masalah: string; pemicu: string; kanal: string })[];
  /** `x`,`y` = posisi 0–100 (kiri→kanan, bawah→atas). `jenis`: kompetitor | klien | target. */
  titik: (Simpul & { nama: string; x: string; y: string; jenis: string })[];
  pelajaran: string;
}

export interface IsiS09 extends Simpul {
  kuadran: (Simpul & { nama: string; ket: string; sku: string })[];
  strategi: (Simpul & { kelompok: string; strategi: string })[];
  usulan: string;
}

export interface IsiS10 extends Simpul {
  s: Butir[];
  w: Butir[];
  o: Butir[];
  t: Butir[];
  akar: (Simpul & { temuan: string; akar: string; aksi: string })[];
}

export interface IsiS11 extends Simpul {
  gap: (Simpul & { nama: string; kini: string; target: string; gap: string })[];
  quick: Butir[];
  major: Butir[];
  fill: Butir[];
  low: Butir[];
}

export interface IsiS12 extends Simpul {
  kini: string;
  target: string;
  kepalaPilar: string;
  pilar: (Simpul & { jumlah: string; nama: string })[];
  catatanPilar: string;
  pesan: string;
  hook: Butir[];
  klaim: string;
}

export interface IsiS13 extends Simpul {
  kanal: (Simpul & { kanal: string; standar: string; kpi: string; status: string })[];
  jadwal: (Simpul & { jam: string; sel: Butir[] })[];
  catatan: string;
}

export interface IsiS14 extends Simpul {
  pita: (Simpul & { syarat: string; aksi: string; ket: string })[];
  impas: (Simpul & { margin: string; roi: string })[];
  /** Nomor baris `impas` (1-based) yang disorot = margin klien. */
  impasSorot: string;
  catatanImpas: string;
  skenario: (Simpul & { roi: string; gmv: string; nama: string; iklan: string })[];
}

export interface Palang extends Simpul {
  teks: string;
  /** Minggu mulai & selesai (1–12). */
  dari: string;
  sampai: string;
  /** tua | oranye | muda | pucat | chip | chiptua */
  gaya: string;
}
export interface IsiS15 extends Simpul {
  bulan: Butir[];
  baris: (Simpul & { nama: string; pic: string; palang: Palang[] })[];
}

export interface IsiS16 extends Simpul {
  kpi: (Simpul & { nama: string; baseline: string; target: string; aktual: string; capaian: string; status: string })[];
  menang: Pasang[];
}

export interface IsiS17 extends Simpul {
  /** `p` probabilitas & `d` dampak: 1 (rendah) – 3 (tinggi). */
  risiko: (Simpul & { judul: string; akibat: string; p: string; d: string })[];
  aksi: (Simpul & { aksi: string; pic: string; tanggal: string })[];
}

export interface IsiL1 extends Simpul {
  kartu: (Simpul & { label: string; nilai: string; ket: string })[];
  tren: string;
  longtail: Butir[];
  utama: Butir[];
  abaikan: Butir[];
  hindari: Butir[];
}

export interface IsiL2 extends Simpul {
  kolom: Butir[];
  baris: (Simpul & { dimensi: string; a: string; b: string; c: string; klien: string })[];
  tiru: string;
  celah: string;
  waspada: string;
}

export interface IsiL3 extends Simpul {
  positif: Butir[];
  negatif: Butir[];
  kebutuhan: Butir[];
  sku: (Simpul & { sku: string; masalah: string; fitur: string; manfaat: string; pesan: string })[];
  ulasan: (Simpul & { ulasan: string; hook: string })[];
}

export interface IsiL4 extends Simpul {
  kanal: (Simpul & { nama: string; m: Pasang[]; c: (Simpul & { label: string; t: string })[]; aksi: string })[];
}

export interface IsiL5 extends Simpul {
  promo: (Simpul & { nama: string; t: string })[];
  retensi: Butir[];
  proyeksi: Batang[];
  skenario: (Simpul & { nama: string; iklan: string; gmv: string; profit: string })[];
}

export interface IsiDeck {
  s01: IsiS01; s02: IsiS02; s03: IsiS03; s04: IsiS04; s05: IsiS05; s06: IsiS06; s07: IsiS07; s08: IsiS08;
  s09: IsiS09; s10: IsiS10; s11: IsiS11; s12: IsiS12; s13: IsiS13; s14: IsiS14; s15: IsiS15; s16: IsiS16;
  s17: IsiS17; l1: IsiL1; l2: IsiL2; l3: IsiL3; l4: IsiL4; l5: IsiL5;
}
export type KunciSlideLengkap = keyof IsiDeck;

/** 24 slide Master Deck Lite, urutan berkas contoh tim ("Riset Awal CRO"). */
export const KUNCI_SLIDE_LITE = [
  't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11', 't12',
  't13', 't14', 't15', 't16', 't17', 't18', 't19', 't20', 't21', 't22', 't23', 't24',
] as const;
export type KunciSlideLite = (typeof KUNCI_SLIDE_LITE)[number];
/** Isi deck Lite. Bentuk tiap slide ditetapkan `lite/templat.ts`; penyaji dan pengisi menunjuknya lewat path. */
export type IsiLite = Record<KunciSlideLite, Simpul> & { t01: Simpul & { klien: string } };

export type KunciSlide = KunciSlideLengkap | KunciSlideLite;

export interface MasterDeckDok {
  schema: typeof SKEMA_MASTER_DECK;
  mode: ModeLengkap;
  isi: IsiDeck;
  /** Timpaan label tetap: kunci label → teks. */
  label: Record<string, string>;
  /** Kunci slide yang disembunyikan AM (di luar aturan mode). */
  sembunyi: KunciSlide[];
}

/**
 * Dokumen Master Deck Lite. Selain teks slide, tiap slide memuat `catatan`
 * (panduan bicara, pertanyaan pendalaman, sumber & URL, detail tambahan) yang
 * HANYA untuk internal: tampil di penyunting dan cetakan catatan, tidak pernah
 * di tampilan baca/cetak klien. Simpul ber-kunci `gid` adalah slot gambar:
 * `gid` = id baris `master_deck_gambar` (kosong = belum ada gambar).
 */
export interface MasterDeckLiteDok {
  schema: typeof SKEMA_MASTER_DECK_LITE;
  mode: 'lite';
  isi: IsiLite;
  label: Record<string, string>;
  sembunyi: KunciSlide[];
}

export type DokDeck = MasterDeckDok | MasterDeckLiteDok;
export type IsiDok = IsiDeck | IsiLite;

export function dokLite(dok: DokDeck): dok is MasterDeckLiteDok {
  return dok.mode === 'lite';
}

// ---------------------------------------------------------------------------
// Operasi sunting
// ---------------------------------------------------------------------------

export type OpDeck =
  | { op: 'set'; path: string; nilai: string }
  | { op: 'label'; kunci: string; nilai: string | null }
  | { op: 'tambah'; path: string }
  | { op: 'hapus'; path: string; index: number }
  | { op: 'konfirmasi'; slide: KunciSlide | null }
  /** Usulan AI (M23 §4.4): HANYA ditulis domain `isiDenganLlm` — rute sunting menolaknya dari klien. */
  | { op: 'usul'; path: string; nilai: string; dasar: string }
  | { op: 'sembunyi'; slide: KunciSlide; nilai: boolean }
  /** Isi/kosongkan slot gambar (deck Lite). `gid` terisi HANYA ditulis domain `unggahGambar`; klien hanya boleh mengosongkan. */
  | { op: 'gambar'; path: string; gid: string | null };

export const MSG_MD = {
  tidakLengkap: '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]',
  opTidakSah: '[perubahan deck tidak dikenali]',
  pathTidakAda: '[bagian deck yang disunting tidak ditemukan]',
  teksTerlaluPanjang: '[teks terlalu panjang — maksimal 600 karakter per bidang]',
  barisMaks: '[jumlah baris sudah mencapai batas maksimal]',
  barisMin: '[minimal harus ada satu baris]',
  modeTidakSah: "[mode deck harus 'onboarding', 'weekly', 'monthly', atau 'lite']",
  periodeMingguan: '[periode weekly harus berupa tanggal hari Senin (YYYY-MM-DD)]',
  periodeBulanan: '[periode harus berupa tanggal awal bulan (YYYY-MM-01)]',
  tidakDitemukan: '[master deck tidak ditemukan]',
  bentrok: '[deck sudah diubah orang lain — muat ulang lalu ulangi perubahan Anda]',
  sudahAda: '[master deck untuk toko, mode, dan periode ini sudah ada]',
  opTerlaluBanyak: '[terlalu banyak perubahan dalam satu kali simpan]',
  platformTidakDidukung: '[master deck hanya tersedia untuk toko TikTok Shop dan Shopee]',
  slotTidakAda: '[tempat gambar tidak ditemukan di deck ini]',
  gambarTidakSah: '[berkas harus berupa gambar PNG, JPG, atau WEBP]',
  gambarTerlaluBesar: '[ukuran gambar maksimal 3 MB]',
  gambarTidakAda: '[gambar tidak ditemukan]',
  catatanHanyaLite: '[catatan internal hanya tersedia di Master Deck Lite]',
  aiTidakUntukLite: '[pengisian narasi dengan AI belum tersedia untuk Master Deck Lite]',
  aiMati: '[pengisian narasi dengan AI belum diaktifkan]',
  aiTanpaBidang: '[tidak ada teks contoh yang bisa diisi AI di deck ini]',
  aiGagal: '[AI tidak berhasil menyusun narasi — coba lagi beberapa saat]',
  aiTanpaData: '[deck ini belum punya data toko — AI tidak mengisi narasi tanpa data]',
} as const;

export const BATAS_TEKS = 600;
export const BATAS_BARIS = 24;
export const BATAS_OP_PER_SIMPAN = 200;
/** Ukuran satu gambar deck sesudah diperkecil layar (bita). */
export const BATAS_GAMBAR_BYTE = 3 * 1024 * 1024;
