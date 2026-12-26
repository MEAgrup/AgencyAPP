import type { DefIsian, DefPaket, NilaiIsian } from './paket';

/**
 * Tipe bersama Draft Kontrak Otomatis (keputusan 2026-12-15
 * `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`).
 *
 * Generator (`isi.ts`) murni: menerima TEKS template (dibaca pemanggil dari
 * `docs/legal/templates/`, bukan ditanam di kode) + isian, mengembalikan blok
 * dokumen + Ringkasan untuk tim.
 */

/**
 * Kode template SPK. 2A–2I = 01 Matriks §2 (punya berkas SPK lengkap v2.1);
 * 2J–2T = keluarga baru dokumen 05 v2.2 (follow-up 3, 16 Des 2026) — badan SPK
 * memakai KERANGKA SEMENTARA dari 2F sampai teks resmi Legal tiba.
 */
export const VARIAN = ['2A', '2B', '2C', '2D', '2E', '2F', '2G', '2H', '2I',
  '2J', '2K', '2L', '2M', '2N', '2O', '2P', '2Q', '2R', '2S', '2T'] as const;
export type Varian = (typeof VARIAN)[number];
export const VARIAN_DASAR = ['2A', '2B', '2C', '2D', '2E', '2F', '2G', '2H', '2I'] as const;
export type VarianDasar = (typeof VARIAN_DASAR)[number];

export function isVarianDasar(s: string): s is VarianDasar {
  return (VARIAN_DASAR as readonly string[]).includes(s);
}

export function isVarian(s: string): s is Varian {
  return (VARIAN as readonly string[]).includes(s);
}

/** Varian dengan Modul A (komisi atas omzet) berlaku — 01 Matriks §2. */
export const VARIAN_BERKOMISI: ReadonlySet<Varian> = new Set<Varian>(['2B', '2C', '2F', '2I']);  // jalur lama (tanpa paket)
/** Varian dengan Modul B (binding) berlaku — hanya 2F. */
export const VARIAN_BINDING: ReadonlySet<Varian> = new Set<Varian>(['2F']);

/** Nama file template per varian dasar di `docs/legal/templates/`. */
export const FILE_TEMPLATE: Record<VarianDasar, string> = {
  '2A': '20-spk-2a-riset-awareness-ads.md',
  '2B': '20-spk-2b-traffic-marketplace-basic.md',
  '2C': '20-spk-2c-meta-ads-cpas-shopee-premium.md',
  '2D': '20-spk-2d-pengajuan-shopee-mall.md',
  '2E': '20-spk-2e-endorsement-konten-tiktok-basic.md',
  '2F': '20-spk-2f-gmv-max-basic.md',
  '2G': '20-spk-2g-buka-toko-online-basic.md',
  '2H': '20-spk-2h-content-service-premium.md',
  '2I': '20-spk-2i-shopee-booster-basic.md',
};
/** Kerangka badan SPK untuk 2J–2T sampai teks resmi v2.2 tiba: 2F (Modul A/B/C semuanya BERLAKU, dimatikan per paket). */
export const KERANGKA_SEMENTARA: VarianDasar = '2F';

/** Berkas kerangka SPK untuk sebuah kode template. */
export function fileKerangka(v: Varian): string {
  return isVarianDasar(v) ? FILE_TEMPLATE[v] : FILE_TEMPLATE[KERANGKA_SEMENTARA];
}

/** Berkas placeholder Lampiran 2 per kode template (diganti teks resmi Legal tanpa ubah kode). */
export function fileLampiran2(v: Varian): string {
  return `${isVarianDasar(v) ? '21' : '22'}-lampiran-2-${v.toLowerCase()}-placeholder.md`;
}

/** Syarat Umum induk — sumber teks pengganti Modul "Tidak digunakan". */
export const FILE_SYARAT_UMUM = '10-syarat-umum-induk-v2.1.md';

/**
 * WhatsApp resmi MEA untuk Lembar Data D bila env `KONTRAK_WHATSAPP_MEA` kosong.
 * Keputusan pemilik 15 Des 2026 ("No wa resmi cek yg ada di website"): nomor
 * tombol "Chat tim sales sekarang" di https://www.meagency.co.id/ dan
 * https://www.meagency.co.id/contactus/ (wa.me/6282117932648). Nomor kantor,
 * bukan data pribadi; env tetap bisa menimpanya.
 */
export const WHATSAPP_MEA_DEFAULT = '0821-1793-2648';

export type BentukUsaha = 'PT' | 'CV' | 'perorangan';
export const BENTUK_USAHA: readonly BentukUsaha[] = ['PT', 'CV', 'perorangan'];

export type SkemaBayar = 'lunas' | 'termin';
export type SkemaKomisi = 'skema1' | 'skema2' | 'tanpa_komisi';
export type KategoriPenyimpangan = 'HIJAU' | 'KUNING';

/** Satu termin: nominal (sen) ATAU persen dari Biaya Jasa; jatuh tempo opsional. */
export interface Termin {
  /** Money (sen). */
  nominal?: bigint | null;
  /** Persen "60" / "33,5" — dihitung dari Biaya Jasa SPK ini. */
  persen?: string | null;
  /** YYYY-MM-DD; kosong → kurung siku. */
  jatuhTempo?: string | null;
}

export interface TokoDikelola {
  nama: string | null;
  platform: string | null;
  tautan: string | null;
}

/** Satu baris penyimpangan F yang ditambah tim (teks hasil analisa Project Legal Council). */
export interface PenyimpanganManual {
  kategori: KategoriPenyimpangan;
  teks: string;
  /** Nama Direktur yang menyetujui di CDPS (KUNING); null = belum. */
  disetujuiOleh?: string | null;
}

export interface PenandaTanganMea {
  nama: string;
  jabatan: string;
  /** true ⇒ Direksi (dasar Anggaran Dasar, Lampiran 5 dihapus). */
  direksi: boolean;
  suratKuasaNomor?: string | null;
  /** YYYY-MM-DD. */
  suratKuasaTanggal?: string | null;
}

/** Paket terpilih + isiannya (follow-up 3). */
export interface PaketKontrak {
  def: DefPaket;
  isian: DefIsian[];
  nilai: NilaiIsian;
  /** KUNING otomatis dari validasi isian (teks + nama Direktur bila sudah disetujui). */
  kuning: { teks: string; disetujuiOleh: string | null }[];
}

/** Semua isian satu SPK. Field null/kosong ⇒ kurung siku tetap. */
export interface IsianKontrak {
  varian: Varian;
  /** Nomor final (dialokasikan saat [Final]); null ⇒ tampilan draft. */
  nomorSpk: string | null;
  /** Bulan/tahun berjalan (WIB) untuk tampilan nomor draft. */
  bulanBerjalan: number;
  tahunBerjalan: number;
  /** YYYY-MM-DD; opsional (biasanya diisi saat TTD). */
  tanggalTtd: string | null;
  penandaTanganMea: PenandaTanganMea;
  klien: {
    namaLegal: string | null;
    bentukUsaha: BentukUsaha | null;
    namaUsaha: string | null;
    alamat: string | null;
    nib: string | null;
    npwp: string | null;
    nik: string | null;
    wakilNama: string | null;
    wakilJabatan: string | null;
    toko: TokoDikelola[];
  };
  kanal: {
    whatsappMea: string | null;
    emailKlien: string | null;
    whatsappKlien: string | null;
    narahubungNama: string | null;
    narahubungJabatan: string | null;
  };
  /** Biaya Jasa SPK ini (sen, tanpa PPN). null/0 ⇒ kurung siku. */
  biayaJasa: bigint | null;
  pembayaran: { skema: SkemaBayar | null; termin: Termin[] };
  komisi: {
    skema: SkemaKomisi | null;
    persen: string | null;
    /** Money (sen). */
    baselineNominal: bigint | null;
    baselinePeriode: string | null;
  };
  /** 2F saja: klien menolak binding (KUNING). */
  tanpaBinding: boolean;
  /** Nama Direktur yang menyetujui "tanpa binding" di CDPS; null = belum. */
  tanpaBindingDisetujuiOleh: string | null;
  /** 2E saja: 30 | 45 | 60. */
  durasiPaketHari: number | null;
  /** Persen biaya pengelolaan talangan; null ⇒ "tidak ada". */
  talanganPersen: string | null;
  penyimpangan: PenyimpanganManual[];
  /** Paket kontrak (null = jalur lama tanpa paket, hanya untuk draft 2C/2E yang dibekukan). */
  paket?: PaketKontrak | null;
}

/** Satu potongan teks; `sorot` = kurung siku tersisa (highlight kuning di docx). */
export interface Run {
  teks: string;
  sorot?: boolean;
  tebal?: boolean;
}

export type JenisBlok = 'judul1' | 'judul2' | 'judul3' | 'paragraf';

export interface Blok {
  jenis: JenisBlok;
  /** Indentasi (0 = rata kiri; 1 = butir huruf a., b.). */
  indent: number;
  runs: Run[];
}

export interface KurungSikuTersisa {
  /** Nama bagian (mis. "Lembar Data B", "Lampiran 4 (BAST)"). */
  bagian: string;
  /** Label baris (teks sebelum ":"), mis. "Alamat Klien". */
  label: string;
  teks: string;
}

export interface Ringkasan {
  dokumen: string;
  namaLayanan: string;
  modul: string;
  sudahDiisi: string[];
  masihKosong: KurungSikuTersisa[];
  nonStandar: string[];
  penyimpanganF: string;
  peringatan: string[];
  sebelumKirim: string[];
  /** Isi kotak KARTU VARIAN (internal) — dipakai di panel, tidak masuk dokumen. */
  kartuVarian: string[];
  /** Baris "Petunjuk/Catatan internal/Daftar periksa internal" yang dihapus dari dokumen. */
  petunjukInternal: string[];
  /** Ada penyimpangan KUNING yang belum disetujui Director ⇒ blokir [Final]. */
  kuningBelumDisetujui: boolean;
  /** Ada penyimpangan KUNING (disetujui atau belum). */
  adaKuning: boolean;
}

export interface HasilDraft {
  judulBerkas: string;
  blok: Blok[];
  ringkasan: Ringkasan;
  /** Teks polos (baris per blok) — untuk pratinjau, hash isi, dan uji. */
  teksPolos: string[];
}
