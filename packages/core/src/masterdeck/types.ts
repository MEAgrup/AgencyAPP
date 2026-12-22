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

/** Tiga pemakaian deck ("3 in 1" di sampul). Menentukan slide yang tampil dan periode data. */
export type ModeDeck = 'onboarding' | 'weekly' | 'monthly';
export const MODE_DECK: readonly ModeDeck[] = ['onboarding', 'weekly', 'monthly'];
export const LABEL_MODE: Readonly<Record<ModeDeck, string>> = { onboarding: 'Onboarding', weekly: 'Weekly', monthly: 'Monthly' };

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
export type KunciSlide = keyof IsiDeck;

export interface MasterDeckDok {
  schema: typeof SKEMA_MASTER_DECK;
  mode: ModeDeck;
  isi: IsiDeck;
  /** Timpaan label tetap: kunci label → teks. */
  label: Record<string, string>;
  /** Kunci slide yang disembunyikan AM (di luar aturan mode). */
  sembunyi: KunciSlide[];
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
  | { op: 'sembunyi'; slide: KunciSlide; nilai: boolean };

export const MSG_MD = {
  tidakLengkap: '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]',
  opTidakSah: '[perubahan deck tidak dikenali]',
  pathTidakAda: '[bagian deck yang disunting tidak ditemukan]',
  teksTerlaluPanjang: '[teks terlalu panjang — maksimal 600 karakter per bidang]',
  barisMaks: '[jumlah baris sudah mencapai batas maksimal]',
  barisMin: '[minimal harus ada satu baris]',
  modeTidakSah: "[mode deck harus 'onboarding', 'weekly', atau 'monthly']",
  periodeMingguan: '[periode weekly harus berupa tanggal hari Senin (YYYY-MM-DD)]',
  periodeBulanan: '[periode harus berupa tanggal awal bulan (YYYY-MM-01)]',
  tidakDitemukan: '[master deck tidak ditemukan]',
  bentrok: '[deck sudah diubah orang lain — muat ulang lalu ulangi perubahan Anda]',
  sudahAda: '[master deck untuk toko, mode, dan periode ini sudah ada]',
  opTerlaluBanyak: '[terlalu banyak perubahan dalam satu kali simpan]',
  platformTidakDidukung: '[master deck hanya tersedia untuk toko TikTok Shop dan Shopee]',
  aiMati: '[pengisian narasi dengan AI belum diaktifkan]',
  aiTanpaBidang: '[tidak ada teks contoh yang bisa diisi AI di deck ini]',
  aiGagal: '[AI tidak berhasil menyusun narasi — coba lagi beberapa saat]',
  aiTanpaData: '[deck ini belum punya data toko — AI tidak mengisi narasi tanpa data]',
} as const;

export const BATAS_TEKS = 600;
export const BATAS_BARIS = 24;
export const BATAS_OP_PER_SIMPAN = 200;
