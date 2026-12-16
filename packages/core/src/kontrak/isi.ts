/**
 * Generator isi Draft SPK (03 Instruksi Draft Otomatis + Keputusan Direksi
 * 15 Des 2026). MURNI: teks template masuk sebagai string (dibaca pemanggil dari
 * `docs/legal/templates/` saat runtime), tidak ada teks kontrak yang ditanam di
 * sini selain jangkar (label baris) untuk menemukan tempat isian.
 *
 * Aturan yang ditegakkan (nomor = 03 §):
 *  §3  salin template UTUH mulai LEMBAR DATA KOMERSIAL; hapus KARTU VARIAN,
 *      "Petunjuk (hapus sebelum dikirim)", "Catatan internal", "Daftar periksa
 *      internal". Tidak meringkas, memparafrase, atau mengurutkan ulang.
 *  §4  isi kurung siku yang datanya ada; yang tidak ada TETAP kurung siku
 *      (disorot kuning di docx). Uang & persen: angka + terbilang. Isian tetap
 *      (durasi, pemicu, iklan minimum, rekening, PN Bandung, 30%) tidak diubah.
 *      Penanda tangan MEA default Direksi → Lampiran 5 dihapus.
 *  §5  satu skema komisi; Lampiran 3 bagian B hanya skema terpilih berjudul
 *      "B. Skema Komisi". Tanpa komisi → Pasal 6 teks pengganti dokumen 10,
 *      C "TIDAK BERLAKU", Lampiran 3 dihapus, F Playbook #21 (keputusan tim).
 *      2F tanpa binding → Modul B teks pengganti, F Playbook #22 (KUNING).
 *  §6  F default "Tidak ada"/"tidak diperlukan"; HIJAU/KUNING manual; MERAH
 *      tidak pernah masuk (ditolak lapisan domain sebelum sampai sini).
 *
 * Bila template berubah sehingga sebuah jangkar tidak ditemukan, generator
 * MELEMPAR `TemplateTidakCocokError` — lebih baik gagal keras daripada diam-diam
 * menghasilkan kontrak yang isiannya hilang.
 */
import { formatNomorSpk, hariTanggalPanjang, nomorSpkDraft, tanggalPanjang, uraiTanggal } from './nomor';
import {
  normalisasiPersen, persenKePecahan, persenKontrak, rupiahKontrak, senKeRupiahBulat,
} from './terbilang';
import { hurufLampiran2, renderLampiran2, teksNilaiIsian, KUNCI_JANGKA_WAKTU } from './paket';
import {
  VARIAN_BERKOMISI, VARIAN_BINDING, isVarianDasar, KERANGKA_SEMENTARA,
  type Blok, type HasilDraft, type IsianKontrak, type KurungSikuTersisa, type Ringkasan, type Run, type Varian,
} from './types';

export class TemplateTidakCocokError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KontrakTemplateTidakCocokError';
  }
}

/** Teks bagian F untuk "tanpa komisi" (Playbook #21, keputusan tim 15 Des 2026). */
export const TEKS_F_TANPA_KOMISI =
  'Modul A (Pasal 6 Lampiran 1, Komisi atas Omzet) tidak digunakan atas keputusan tim; Lampiran 3 tidak digunakan, ' +
  'dan prasyarat memparaf Lampiran 3 dalam Lampiran 2 tidak berlaku.';
/** Teks bagian F untuk 2F tanpa binding (Playbook #22, dikutip apa adanya). */
export const TEKS_F_TANPA_BINDING =
  'Modul B (Pasal 10 ayat 6 sampai dengan ayat 9 Lampiran 1, Binding Akun) tidak digunakan. ' +
  'Tanpa Binding Akun, ketidaktercapaian hasil menjadi risiko Klien sebagaimana Lampiran 2-F, dan data dasbor yang ' +
  'dibagikan Klien menurut Pasal 6 ayat 5 menjadi dasar komisi.';

export const PERSETUJUAN_HIJAU = 'kategori HIJAU, disetujui penanda tangan pemegang Surat Kuasa Direksi';
export const PERSETUJUAN_KUNING_MENUNGGU = 'MENUNGGU PARAF DIREKSI';
export const PERSETUJUAN_KEPUTUSAN_TIM = 'tidak diperlukan, keputusan tim';
export const PERSETUJUAN_TIDAK_DIPERLUKAN = 'tidak diperlukan';

/** Biaya Jasa ≥ Rp250.000.000 ⇒ sarankan review advokat (03 §8). */
export const AMBANG_REVIEW_ADVOKAT_SEN = 250_000_000n * 100n;

/** Kurung siku yang memang tempat fisik (bukan data) — tidak disorot/dilaporkan. */
const KURUNG_FISIK = new Set(['[meterai Rp10.000]']);
const RE_KURUNG = /\[[^\]\n]*\]/g;

const PREFIX_INTERNAL = ['Petunjuk (hapus sebelum dikirim)', 'Catatan internal', 'Daftar periksa internal'];

/** Baris internal (03 §3): berlabel Petunjuk/Catatan internal/Daftar periksa internal, atau bertanda "(hapus sebelum dikirim)". */
export function barisInternal(teks: string): boolean {
  const t = teks.trimStart();
  return t.includes('(hapus sebelum dikirim)') || PREFIX_INTERNAL.some((x) => t.startsWith(x));
}

/** Paket 2E: durasi hari → jumlah Kreator paket (Lampiran 2-E "Pilihan paket"). */
const PAKET_2E: Record<number, { durasi: string; kreator: string }> = {
  30: { durasi: '30 (tiga puluh)', kreator: '10' },
  45: { durasi: '45 (empat puluh lima)', kreator: '30' },
  60: { durasi: '60 (enam puluh)', kreator: '55' },
};

interface Baris {
  teks: string;
  bagian: string;
}

// ---------------------------------------------------------------------------
// Parsing template
// ---------------------------------------------------------------------------

/** Nama bagian dari heading `## ...`. */
function namaBagian(heading: string): string {
  const h = heading.replace(/^##\s+/, '');
  if (h.startsWith('LEMBAR DATA')) return 'Lembar Data';
  if (h.startsWith('SURAT PERJANJIAN')) return 'Badan SPK';
  if (h.startsWith('LAMPIRAN 1')) return 'Lampiran 1';
  if (h.startsWith('LAMPIRAN 2')) return 'Lampiran 2';
  if (h.startsWith('LAMPIRAN 3')) return 'Lampiran 3';
  if (h.startsWith('LAMPIRAN 4')) return 'Lampiran 4 (BAST)';
  if (h.startsWith('LAMPIRAN 5')) return 'Lampiran 5';
  if (h.startsWith('KARTU VARIAN')) return 'Kartu Varian';
  return h;
}

export interface TemplateTerurai {
  /** Judul template (`# SPK JASA KLIEN — ...`), internal. */
  judul: string;
  kartuVarian: string[];
  /** Baris dokumen mulai LEMBAR DATA KOMERSIAL (belum dibersihkan). */
  baris: Baris[];
}

/** Urai satu file template SPK. */
export function uraiTemplate(md: string): TemplateTerurai {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let judul = '';
  const kartu: string[] = [];
  const baris: Baris[] = [];
  let bagian = '';
  for (const raw of lines) {
    const t = raw.replace(/\s+$/, '');
    if (t.startsWith('<!--')) continue;
    if (/^#\s/.test(t)) {
      if (judul === '') judul = t.replace(/^#\s+/, '');
      continue;
    }
    if (/^##\s/.test(t)) bagian = namaBagian(t);
    if (bagian === '') continue; // baris meta sebelum heading pertama
    if (bagian === 'Kartu Varian') {
      if (!/^##\s/.test(t) && t.trim() !== '') kartu.push(t.trim());
      continue;
    }
    baris.push({ teks: t, bagian });
  }
  if (!baris.some((b) => b.teks.startsWith('## LEMBAR DATA'))) {
    throw new TemplateTidakCocokError('template tidak memuat "## LEMBAR DATA KOMERSIAL"');
  }
  return { judul, kartuVarian: kartu, baris };
}

/** Teks pengganti Modul A/B dari dokumen 10 (bagian "Teks pengganti bila Modul tidak berlaku"). */
export interface TeksPengganti {
  pasal6: string;
  modulB: string;
  /** Pasal 11 (Modul C) — null bila dokumen 10 versi lama belum memuatnya. */
  pasal11: string | null;
}

export function uraiTeksPengganti(syaratUmumMd: string): TeksPengganti {
  const lines = syaratUmumMd.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim());
  const awal = lines.findIndex((l) => l.startsWith('Teks pengganti bila Modul tidak berlaku'));
  if (awal < 0) throw new TemplateTidakCocokError('dokumen 10: "Teks pengganti bila Modul tidak berlaku" tidak ditemukan');
  const sisa = lines.slice(awal);
  const pasal6 = sisa.find((l) => l.startsWith('Tidak digunakan. Perjanjian ini tidak memuat komisi atas omzet'));
  const modulBMentah = sisa.find((l) => l.includes('(Modul B, Binding Akun): tidak digunakan'));
  if (pasal6 === undefined || modulBMentah === undefined) {
    throw new TemplateTidakCocokError('dokumen 10: teks pengganti Modul A/B tidak lengkap');
  }
  // Rekonstruksi otomatis memberi nomor "2." di depan baris ini (lihat README
  // status salinan); yang diambil hanya kalimatnya, nomor ayatnya "6." dari
  // posisi di Pasal 10.
  const modulB = modulBMentah.replace(/^\d+\.\s+/, '');
  const pasal11 = sisa.find((l) => l.startsWith('Tidak digunakan. Layanan dalam Perjanjian ini tidak melibatkan Kreator')) ?? null;
  return { pasal6, modulB, pasal11 };
}

/** Baris "Lampiran 3: tidak digunakan…" dari varian tanpa komisi (teks template, bukan kode). */
export function uraiBarisLampiran3TidakDigunakan(templateTanpaKomisiMd: string): string {
  const l = templateTanpaKomisiMd.split('\n').find((x) => /^\s*c\.\s+Lampiran 3: tidak digunakan/.test(x));
  if (l === undefined) throw new TemplateTidakCocokError('baris "c. Lampiran 3: tidak digunakan" tidak ditemukan');
  return l.replace(/\s+$/, '');
}

// ---------------------------------------------------------------------------
// Helper isian
// ---------------------------------------------------------------------------

function kosong(s: string | null | undefined): boolean {
  return s === null || s === undefined || s.trim() === '';
}

function atauKurung(s: string | null | undefined, kurung: string): string {
  return kosong(s) ? kurung : (s as string).trim();
}

class Pengisi {
  readonly sudahDiisi: string[] = [];
  readonly nonStandar: string[] = [];
  readonly peringatan: string[] = [];
  private readonly ditemukan = new Set<string>();

  constructor(private readonly baris: Baris[]) {}

  catat(label: string): void {
    if (!this.sudahDiisi.includes(label)) this.sudahDiisi.push(label);
  }

  /** Index baris (di bagian tertentu) yang diawali `awal`; occurrence ke-n (0-based). */
  cari(bagian: string, awal: string, ke = 0, wajib = true): number {
    let n = 0;
    for (let i = 0; i < this.baris.length; i++) {
      if (this.baris[i].bagian === bagian && this.baris[i].teks.trimStart().startsWith(awal)) {
        if (n === ke) {
          this.ditemukan.add(`${bagian}|${awal}|${ke}`);
          return i;
        }
        n++;
      }
    }
    if (wajib) throw new TemplateTidakCocokError(`jangkar tidak ditemukan di ${bagian}: "${awal}" (#${ke + 1})`);
    return -1;
  }

  /** Ganti nilai setelah label "Label: nilai" (prefix label dipertahankan persis). */
  setNilai(bagian: string, label: string, nilai: string, ke = 0): void {
    const i = this.cari(bagian, label, ke);
    const t = this.baris[i].teks;
    const indent = t.length - t.trimStart().length;
    this.baris[i] = { ...this.baris[i], teks: `${t.slice(0, indent)}${label} ${nilai}` };
  }

  /** Ganti substring tepat di satu baris. */
  ganti(bagian: string, awal: string, dari: string, ke: string, urutan = 0): void {
    const i = this.cari(bagian, awal, urutan);
    const t = this.baris[i].teks;
    if (!t.includes(dari)) throw new TemplateTidakCocokError(`"${dari}" tidak ada di baris "${t.slice(0, 60)}…"`);
    this.baris[i] = { ...this.baris[i], teks: t.replace(dari, ke) };
  }

  hapusBaris(pred: (b: Baris) => boolean): void {
    for (let i = this.baris.length - 1; i >= 0; i--) if (pred(this.baris[i])) this.baris.splice(i, 1);
  }

  hapusBagian(bagian: string): void {
    this.hapusBaris((b) => b.bagian === bagian);
  }

  hasil(): Baris[] {
    return this.baris;
  }

  get daftar(): Baris[] {
    return this.baris;
  }
}

/** Nilai rupiah kontrak dari sen; null bila kosong/≤0/bersen. */
function rupiah(sen: bigint | null | undefined): string | null {
  if (sen === null || sen === undefined) return null;
  const r = senKeRupiahBulat(sen);
  return r === null ? null : rupiahKontrak(r);
}

/** Nominal termin dari persen Biaya Jasa, dibulatkan ke rupiah penuh (half-up). */
function nominalDariPersen(biayaSen: bigint, persen: string): bigint {
  const { pembilang, skala } = persenKePecahan(persen);
  const penyebut = 100n * 10n ** BigInt(skala);
  const rupiahBiaya = biayaSen / 100n;
  const kali = rupiahBiaya * pembilang;
  const hasil = (kali * 2n + penyebut) / (2n * penyebut);
  return hasil * 100n;
}

// ---------------------------------------------------------------------------
// Generator utama
// ---------------------------------------------------------------------------

export interface TemplateSet {
  /** Isi file template varian (`FILE_TEMPLATE[varian]`). */
  spk: string;
  /** Isi `10-syarat-umum-induk-v2.1.md`. */
  syaratUmum: string;
  /** Isi template varian TANPA komisi (sumber baris "c. Lampiran 3: tidak digunakan…"), mis. 2A. */
  spkTanpaKomisi: string;
  /** Placeholder Lampiran 2 per kode template (`fileLampiran2`) — wajib bila isian memuat paket. */
  lampiran2?: string | null;
}

/** Nama layanan dari Lembar Data A ("Nama layanan: …") — teks template. */
function namaLayananDari(baris: Baris[]): string {
  const b = baris.find((x) => x.bagian === 'Lembar Data' && x.teks.startsWith('Nama layanan:'));
  if (b === undefined) throw new TemplateTidakCocokError('jangkar "Nama layanan:" tidak ditemukan');
  return b.teks.slice('Nama layanan:'.length).trim();
}

function kodeLampiran2Dari(baris: Baris[]): string {
  const b = baris.find((x) => x.bagian === 'Lembar Data' && x.teks.startsWith('Lampiran 2 yang dipakai:'));
  if (b === undefined) throw new TemplateTidakCocokError('jangkar "Lampiran 2 yang dipakai:" tidak ditemukan');
  return b.teks.slice('Lampiran 2 yang dipakai:'.length).trim();
}

/** Sanitasi nama berkas (03 §7: "SPK [Nama Klien] - [Nama Layanan] - DRAFT"). */
export function namaBerkasAman(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
}

export function buatDraft(isian: IsianKontrak, tpl: TemplateSet): HasilDraft {
  const terurai = uraiTemplate(tpl.spk);
  const pengganti = uraiTeksPengganti(tpl.syaratUmum);
  const v: Varian = isian.varian;
  const paket = isian.paket ?? null;
  const p = new Pengisi(terurai.baris.map((b) => ({ ...b })));
  const LD = 'Lembar Data';
  const SPK = 'Badan SPK';
  const sementara = paket !== null && !isVarianDasar(v);
  const barisModulAwal = p.daftar.find((b) => b.bagian === LD && b.teks.startsWith('Modul Syarat Umum yang berlaku:'))?.teks ?? '';
  const frameA = /Modul A Komisi atas Omzet \(Pasal 6\): BERLAKU/.test(barisModulAwal);
  const frameB = /Modul B Binding Akun \(Pasal 10 ayat 6 sampai dengan ayat 9\): BERLAKU/.test(barisModulAwal);
  const frameC = /Modul C Ketentuan Kreator \(Pasal 11\): BERLAKU/.test(barisModulAwal);
  // Modul A: jalur lama = varian berkomisi; paket = modul_a ya (kecuali tim memilih tanpa komisi) /
  // opsional (aktif bila tim mengisi skema komisi) / tidak.
  const skemaKomisi = isian.komisi.skema;
  const modulAPaket = paket?.def.modulA ?? null;
  const komisiDiminta = modulAPaket === null ? VARIAN_BERKOMISI.has(v) : modulAPaket !== 'tidak';
  const aktifA = modulAPaket === null
    ? VARIAN_BERKOMISI.has(v) && skemaKomisi !== 'tanpa_komisi'
    : modulAPaket === 'ya' ? skemaKomisi !== 'tanpa_komisi'
      : modulAPaket === 'opsional' ? skemaKomisi === 'skema1' || skemaKomisi === 'skema2' : false;
  if (aktifA && !frameA) throw new TemplateTidakCocokError(`kerangka ${v} tidak memuat Modul A, padahal paket memerlukannya`);
  let namaLayanan = namaLayananDari(p.daftar);
  let kodeL2 = kodeLampiran2Dari(p.daftar);
  const peringatanPaket: string[] = [];
  if (paket !== null) {
    namaLayanan = paket.def.namaPaket;
    kodeL2 = `Lampiran 2-${hurufLampiran2(paket.def.kodeTemplate)}`;
    p.setNilai(LD, 'Nama layanan:', namaLayanan);
    p.setNilai(LD, 'Lampiran 2 yang dipakai:', kodeL2);
    // Lampiran 2 → placeholder per kode template berisi isian paket (qty manual per kontrak).
    if (tpl.lampiran2 === null || tpl.lampiran2 === undefined) {
      throw new TemplateTidakCocokError(`placeholder Lampiran 2 untuk ${v} tidak tersedia`);
    }
    const l2 = renderLampiran2(tpl.lampiran2, paket.def, paket.isian, paket.nilai);
    const d = p.daftar;
    const i0 = d.findIndex((b) => b.bagian === 'Lampiran 2');
    if (i0 < 0) throw new TemplateTidakCocokError('kerangka tidak memuat bagian Lampiran 2');
    let i1 = i0;
    while (i1 < d.length && d[i1].bagian === 'Lampiran 2') i1++;
    d.splice(i0, i1 - i0, ...l2.map((t) => ({ teks: t, bagian: 'Lampiran 2' })), { teks: '', bagian: 'Lampiran 2' });
    // Lembar Data C dari isian paket.
    for (const def of paket.isian) {
      const nilai = paket.nilai[def.key];
      const teks = nilai === null || nilai === undefined || nilai.trim() === '' ? `[${def.label.toLowerCase()}]` : teksNilaiIsian(def, nilai.trim());
      if (def.lembarData === 'jangka_waktu') p.setNilai(LD, 'Jangka Waktu Layanan:', teks);
      if (def.lembarData === 'anggaran_iklan_minimum') p.setNilai(LD, 'Anggaran iklan minimum di luar Biaya Jasa:', teks);
    }
    if (sementara) {
      if (!paket.isian.some((x) => x.lembarData === 'anggaran_iklan_minimum')) {
        p.setNilai(LD, 'Anggaran iklan minimum di luar Biaya Jasa:', 'tidak berlaku');
      }
      p.setNilai(LD, 'Peristiwa pemicu Tanggal Mulai Efektif:', '[peristiwa pemicu Tanggal Mulai Efektif]');
      p.setNilai(LD, 'Biaya lain di luar Biaya Jasa:', '[biaya lain di luar Biaya Jasa]; biaya pengelolaan talangan (Pasal 7 ayat 3 Lampiran 1): [..% / tidak ada]');
      peringatanPaket.push(`Badan SPK, Lampiran 1, Lampiran 3, dan Lampiran 4 memakai KERANGKA SEMENTARA dari 20-SPK-${KERANGKA_SEMENTARA} sampai teks resmi ${v} v2.2 diterima dari Legal; peristiwa pemicu dan biaya lain tetap kurung siku.`);
    }
    peringatanPaket.push(`${kodeL2} masih PLACEHOLDER (bukan teks hukum) — ganti dengan dokumen Legal v2.2 sebelum dikirim ke Klien.`);
    if (paket.def.status === 'default_perlu_konfirmasi') {
      peringatanPaket.push(`Nilai default paket ${paket.def.kodePaket} masih "perlu konfirmasi" pemilik — periksa setiap isian.`);
    }
  }

  // §3 — buang bagian internal (isinya dipakai panel Ringkasan, tidak masuk dokumen).
  const petunjukInternal = p.daftar.filter((b) => barisInternal(b.teks)).map((b) => b.teks.trim());
  p.hapusBaris((b) => barisInternal(b.teks));

  p.peringatan.push(...peringatanPaket);

  // ---------------- A. Identitas ----------------
  const nomor = isian.nomorSpk ?? nomorSpkDraft(isian.bulanBerjalan, isian.tahunBerjalan);
  p.setNilai(LD, 'Nomor SPK:', nomor);
  if (isian.nomorSpk !== null) p.catat('nomor SPK');
  const ttd = uraiTanggal(isian.tanggalTtd) !== null ? (isian.tanggalTtd as string) : null;
  if (ttd !== null) {
    p.setNilai(LD, 'Tanggal penandatanganan:', hariTanggalPanjang(ttd));
    p.catat('tanggal penandatanganan');
  }

  // ---------------- B. Para Pihak ----------------
  const mea = isian.penandaTanganMea;
  p.setNilai(LD, 'Diwakili oleh:', `${atauKurung(mea.nama, '[nama]')}, ${atauKurung(mea.jabatan, '[jabatan]')}`, 0);
  if (mea.direksi) {
    p.setNilai(LD, 'Dasar kewenangan:', 'Anggaran Dasar');
  } else {
    const nomorSk = atauKurung(mea.suratKuasaNomor, '[.....]');
    const tglSk = uraiTanggal(mea.suratKuasaTanggal) !== null ? tanggalPanjang(mea.suratKuasaTanggal as string) : '[.....]';
    p.setNilai(LD, 'Dasar kewenangan:', `Surat Kuasa Direksi Nomor ${nomorSk} tanggal ${tglSk}, dilampirkan sebagai Lampiran 5`);
  }
  p.catat('penanda tangan MEA');

  const k = isian.klien;
  const namaKlien = kosong(k.namaLegal) ? null : (k.namaLegal as string).trim();
  if (namaKlien !== null) {
    const klienTeks = k.bentukUsaha === 'perorangan' && !kosong(k.namaUsaha)
      ? `${namaKlien} (nama usaha: ${(k.namaUsaha as string).trim()})`
      : k.bentukUsaha === 'perorangan'
        ? `${namaKlien} (nama usaha: [nama usaha])`
        : namaKlien;
    p.setNilai(LD, 'Klien:', klienTeks, 0);
    p.catat('nama Klien');
    if (k.bentukUsaha === 'perorangan') {
      p.nonStandar.push('Nama usaha Klien perorangan ditulis di baris "Klien" (template tidak punya baris khusus nama usaha).');
    }
  }
  if (k.bentukUsaha !== null) {
    p.setNilai(LD, 'Bentuk usaha Klien:', k.bentukUsaha === 'perorangan' ? 'perorangan pelaku usaha' : k.bentukUsaha);
    p.catat('bentuk usaha');
  }
  if (!kosong(k.alamat)) {
    p.setNilai(LD, 'Alamat Klien:', (k.alamat as string).trim());
    p.catat('alamat Klien');
  }
  if (!kosong(k.nib) || !kosong(k.npwp)) {
    p.setNilai(LD, 'NIB / NPWP Klien:', `${atauKurung(k.nib, '[NIB]')} / ${atauKurung(k.npwp, '[NPWP]')}`);
    p.catat('NIB/NPWP');
  }
  if (k.bentukUsaha === 'PT' || k.bentukUsaha === 'CV') {
    p.setNilai(LD, 'NIK (wajib untuk Klien perorangan):', 'tidak berlaku');
  } else if (k.bentukUsaha === 'perorangan') {
    p.setNilai(LD, 'NIK (wajib untuk Klien perorangan):', atauKurung(k.nik, '[.....]'));
    if (!kosong(k.nik)) p.catat('NIK');
  }
  if (!kosong(k.wakilNama) || !kosong(k.wakilJabatan)) {
    p.setNilai(LD, 'Diwakili oleh:', `${atauKurung(k.wakilNama, '[nama]')}, ${atauKurung(k.wakilJabatan, '[jabatan]')}`, 1);
    p.catat('wakil Klien');
  }
  const toko = k.toko.filter((t) => !kosong(t.nama) || !kosong(t.platform) || !kosong(t.tautan));
  if (toko.length > 0) {
    p.setNilai(LD, 'Toko dan akun yang dikelola:', toko
      .map((t) => `${atauKurung(t.nama, '[nama toko]')}, ${atauKurung(t.platform, '[platform]')}, ${atauKurung(t.tautan, '[tautan toko]')}`)
      .join('; '));
    p.catat('toko yang dikelola');
  }

  // ---------------- C. Komersial ----------------
  const biayaTeks = rupiah(isian.biayaJasa);
  if (biayaTeks !== null) {
    p.setNilai(LD, 'Biaya Jasa (belum termasuk PPN):', biayaTeks);
    p.catat('Biaya Jasa');
  } else {
    p.peringatan.push('Biaya Jasa belum ada (atau bukan rupiah bulat) — tetap kurung siku; jangan mengarang harga.');
  }
  if (isian.biayaJasa !== null && isian.biayaJasa >= AMBANG_REVIEW_ADVOKAT_SEN) {
    p.peringatan.push('Biaya Jasa ≥ Rp250.000.000 — disarankan review advokat sebelum dikirim.');
  }

  const bayar = isian.pembayaran;
  if (bayar.skema === 'lunas') {
    p.setNilai(LD, 'Termin pembayaran:', 'lunas di muka sebelum layanan dimulai');
    p.catat('skema bayar (lunas)');
  } else if (bayar.skema === 'termin') {
    const daftar = bayar.termin.length > 0 ? bayar.termin : [{}, {}];
    const bagianTermin = daftar.map((t, idx) => {
      let nominal: string | null = null;
      const persenT = normalisasiPersen(t.persen);
      if (t.nominal !== null && t.nominal !== undefined) {
        nominal = rupiah(t.nominal);
      } else if (persenT !== null && isian.biayaJasa !== null) {
        nominal = rupiah(nominalDariPersen(isian.biayaJasa, persenT));
      }
      const nominalTeks = nominal ?? '[Rp.....]';
      const jt = uraiTanggal(t.jatuhTempo) !== null ? tanggalPanjang(t.jatuhTempo as string) : '[.....]';
      return `Termin ${idx + 1}: ${nominalTeks} paling lambat ${jt}`;
    });
    p.setNilai(LD, 'Termin pembayaran:', bagianTermin.join('; '));
    p.catat('skema bayar (termin)');
    if (daftar.length > 2) p.nonStandar.push(`Termin ditulis ${daftar.length} kali (template memuat 2 termin).`);
    // Jumlah termin nominal harus = Biaya Jasa.
    if (isian.biayaJasa !== null) {
      let total = 0n;
      let lengkap = true;
      for (const t of daftar) {
        if (t.nominal !== null && t.nominal !== undefined) total += t.nominal;
        else if (!kosong(t.persen) && normalisasiPersen(t.persen) !== null) {
          total += nominalDariPersen(isian.biayaJasa, normalisasiPersen(t.persen) as string);
        } else lengkap = false;
      }
      if (lengkap && total !== isian.biayaJasa) {
        p.peringatan.push('Jumlah termin tidak sama dengan Biaya Jasa SPK ini — periksa pembagian termin per SPK.');
      }
    }
  }

  // 2E — durasi paket (jalur lama; 2E dibekukan untuk kontrak baru).
  if (paket === null && v === '2E' && isian.durasiPaketHari !== null && PAKET_2E[isian.durasiPaketHari] !== undefined) {
    const paket = PAKET_2E[isian.durasiPaketHari];
    p.ganti(LD, 'Jangka Waktu Layanan:', '[30 (tiga puluh) / 45 (empat puluh lima) / 60 (enam puluh)]', paket.durasi);
    p.ganti('Lampiran 2', 'Paket yang dipilih:', '[10 / 30 / 55]', paket.kreator);
    p.catat('durasi paket');
  }

  // Komisi (Modul A).
  const komisi = isian.komisi;
  // tanpaKomisi = kerangka memuat Modul A tetapi kontrak ini tidak memakainya.
  const tanpaKomisi = frameA && !aktifA;
  // Bagian F "tanpa komisi" hanya bila komisi memang bagian standar paket (bukan opsional).
  const fTanpaKomisi = tanpaKomisi && (modulAPaket === null ? true : modulAPaket === 'ya');
  const persenK = normalisasiPersen(komisi.persen);
  const baselineTeks = rupiah(komisi.baselineNominal);
  if (aktifA) {
    const skema = komisi.skema === 'skema2' ? 'skema2' : 'skema1';
    const persenTeks = persenK === null ? '[..]% ([..... persen])' : persenKontrak(persenK);
    const persenRingkas = persenK === null ? '[..]%' : persenKontrak(persenK);
    if (komisi.skema === null) {
      p.peringatan.push('Komisi belum disebut — pilih skema dan isi angkanya (draft memakai Skema 1 dengan kurung siku).');
    }
    const ringkas = skema === 'skema1'
      ? `BERLAKU, ${persenRingkas} dari GMV per bulan; lihat Pasal 6 Syarat Umum (Modul A) dan Lampiran 3`
      : `BERLAKU, ${persenRingkas} dari kenaikan GMV per bulan di atas Baseline ${baselineTeks ?? 'Rp[.....]'}; lihat Pasal 6 Syarat Umum (Modul A) dan Lampiran 3`;
    p.setNilai(LD, 'Komisi atas omzet:', ringkas);
    if (persenK !== null) p.catat(`komisi ${persenK}% (${skema === 'skema1' ? 'Skema 1' : 'Skema 2'})`);

    // Lampiran 3 — satu skema saja.
    p.ganti('Lampiran 3', '#### B. Skema Komisi', '#### B. Skema Komisi (pilih satu)', '#### B. Skema Komisi');
    p.hapusBaris((b) => b.bagian === 'Lampiran 3' && /^Skema [12] — /.test(b.teks));
    if (skema === 'skema1') {
      p.hapusBaris((b) => b.bagian === 'Lampiran 3' &&
        (b.teks.includes('dari kenaikan GMV setiap bulan di atas Baseline') || b.teks.startsWith('Baseline')));
      p.ganti('Lampiran 3', 'Komisi sebesar', '[..]% ([..... persen])', persenTeks);
    } else {
      p.hapusBaris((b) => b.bagian === 'Lampiran 3' && b.teks.startsWith('Komisi sebesar') &&
        b.teks.includes('dari GMV setiap bulan selama Jangka Waktu Layanan'));
      p.ganti('Lampiran 3', 'Komisi sebesar', '[..]% ([..... persen])', persenTeks);
      if (baselineTeks !== null) {
        p.ganti('Lampiran 3', 'Baseline: Rp', 'Rp[.....] ([..... rupiah])', baselineTeks);
        p.catat('Baseline');
      }
      if (!kosong(komisi.baselinePeriode)) {
        p.ganti('Lampiran 3', 'Baseline: Rp', '[bulan–bulan tahun]', (komisi.baselinePeriode as string).trim());
        p.catat('periode Baseline');
      }
      p.peringatan.push('Baseline harus diambil dari dasbor Platform (Lampiran 3 bagian A) dan Lampiran 3 diparaf Klien sebelum tanda tangan.');
    }
  } else if (tanpaKomisi) {
    p.setNilai(LD, 'Komisi atas omzet:', 'TIDAK BERLAKU');
    const barisL3 = uraiBarisLampiran3TidakDigunakan(tpl.spkTanpaKomisi);
    const iL3 = p.cari(SPK, 'c. Lampiran 3:');
    p.daftar[iL3] = { ...p.daftar[iL3], teks: barisL3 };
    // Pasal 6 → teks pengganti dokumen 10.
    gantiIsiPasal(p, 'PASAL 6 —', 'PASAL 7 —', [pengganti.pasal6]);
    p.hapusBagian('Lampiran 3');
    p.catat(fTanpaKomisi ? 'tanpa komisi (keputusan tim)' : 'komisi tidak berlaku (paket)');
  }

  // Modul B — binding (2F; paket ber-modul_b "ya"). Klien menolak binding ⇒ KUNING.
  const bindingStandar = paket === null ? VARIAN_BINDING.has(v) : paket.def.modulB === 'ya';
  const tanpaBinding = bindingStandar && isian.tanpaBinding;
  const aktifB = bindingStandar && !tanpaBinding;
  if (aktifB && !frameB) throw new TemplateTidakCocokError(`kerangka ${v} tidak memuat Modul B, padahal paket memerlukannya`);
  if (frameB && !aktifB) gantiAyatModulB(p, `6. ${pengganti.modulB}`);

  // Modul C — Kreator.
  const aktifC = paket === null ? frameC : paket.def.modulC === 'ya';
  if (aktifC && !frameC) throw new TemplateTidakCocokError(`kerangka ${v} tidak memuat Modul C, padahal paket memerlukannya`);
  if (frameC && !aktifC) {
    if (pengganti.pasal11 === null) throw new TemplateTidakCocokError('dokumen 10: teks pengganti Modul C tidak ditemukan');
    gantiIsiPasal(p, 'PASAL 11 —', 'PASAL 12 —', [pengganti.pasal11]);
  }
  const fmtModul = (on: boolean): string => (on ? 'BERLAKU' : 'tidak digunakan');
  p.setNilai(LD, 'Modul Syarat Umum yang berlaku:',
    `Modul A Komisi atas Omzet (Pasal 6): ${fmtModul(aktifA)}; Modul B Binding Akun (Pasal 10 ayat 6 sampai dengan ayat 9): ${fmtModul(aktifB)}; Modul C Ketentuan Kreator (Pasal 11): ${fmtModul(aktifC)}`);

  // Talangan.
  const talangan = normalisasiPersen(isian.talanganPersen);
  p.ganti(LD, 'Biaya lain di luar Biaya Jasa:', '[..% / tidak ada]', talangan === null ? 'tidak ada' : persenKontrak(talangan));

  // ---------------- D. Kanal Resmi ----------------
  if (!kosong(isian.kanal.whatsappMea)) {
    p.ganti(LD, 'MEA: surel', 'WhatsApp [.....]', `WhatsApp ${(isian.kanal.whatsappMea as string).trim()}`);
    p.catat('WhatsApp MEA');
  }
  if (!kosong(isian.kanal.emailKlien) || !kosong(isian.kanal.whatsappKlien)) {
    const i = p.cari(LD, 'Klien: surel', 0);
    p.daftar[i] = {
      ...p.daftar[i],
      teks: `Klien: surel ${atauKurung(isian.kanal.emailKlien, '[.....]')}, WhatsApp ${atauKurung(isian.kanal.whatsappKlien, '[.....]')}`,
    };
    p.catat('kanal resmi Klien');
  }
  if (!kosong(isian.kanal.narahubungNama) || !kosong(isian.kanal.narahubungJabatan)) {
    p.setNilai(LD, 'Narahubung Klien yang berwenang memutus:',
      `${atauKurung(isian.kanal.narahubungNama, '[nama]')}, ${atauKurung(isian.kanal.narahubungJabatan, '[jabatan]')}`);
    p.catat('narahubung Klien');
  }

  // ---------------- F. Penyimpangan ----------------
  const butirF: string[] = [];
  const persetujuan: string[] = [];
  let adaKuning = false;
  let kuningBelum = false;
  if (fTanpaKomisi) {
    butirF.push(TEKS_F_TANPA_KOMISI);
    persetujuan.push(PERSETUJUAN_KEPUTUSAN_TIM);
  }
  if (tanpaBinding) {
    butirF.push(TEKS_F_TANPA_BINDING);
    adaKuning = true;
    if (kosong(isian.tanpaBindingDisetujuiOleh)) kuningBelum = true;
    else persetujuan.push(`${(isian.tanpaBindingDisetujuiOleh as string).trim()} __________`);
  }
  for (const m of paket?.kuning ?? []) {
    butirF.push(m.teks.trim());
    adaKuning = true;
    if (kosong(m.disetujuiOleh)) kuningBelum = true;
    else persetujuan.push(`${(m.disetujuiOleh as string).trim()} __________`);
  }
  for (const m of isian.penyimpangan) {
    butirF.push(m.teks.trim());
    if (m.kategori === 'HIJAU') persetujuan.push(PERSETUJUAN_HIJAU);
    else {
      adaKuning = true;
      if (kosong(m.disetujuiOleh)) kuningBelum = true;
      else persetujuan.push(`${(m.disetujuiOleh as string).trim()} __________`);
    }
  }
  if (kuningBelum) persetujuan.unshift(PERSETUJUAN_KUNING_MENUNGGU);
  const teksF = butirF.length === 0 ? 'Tidak ada'
    : butirF.length === 1 ? butirF[0]
      : butirF.map((b, i) => `(${i + 1}) ${b}`).join(' ');
  p.setNilai(LD, 'Penyimpangan:', teksF);
  const unik = [...new Set(persetujuan)];
  p.setNilai(LD, 'Persetujuan Direksi atas penyimpangan:', unik.length === 0 ? PERSETUJUAN_TIDAK_DIPERLUKAN : unik.join('; '));

  // ---------------- Badan SPK ----------------
  const nomorBadan = isian.nomorSpk ?? nomorSpkDraft(isian.bulanBerjalan, isian.tahunBerjalan);
  p.setNilai(SPK, 'Nomor:', nomorBadan);
  if (namaKlien !== null) {
    p.ganti(SPK, '[NAMA KLIEN], dengan identitas', '[NAMA KLIEN]', namaKlien.toUpperCase());
    p.ganti(SPK, 'Klien: [NAMA KLIEN]', '[NAMA KLIEN]', namaKlien.toUpperCase());
  }
  if (ttd !== null) p.ganti(SPK, 'Bandung, [tanggal]', '[tanggal]', tanggalPanjang(ttd));
  p.ganti(SPK, '[nama penanda tangan], [jabatan]', '[nama penanda tangan], [jabatan]',
    `${atauKurung(mea.nama, '[nama penanda tangan]')}, ${atauKurung(mea.jabatan, '[jabatan]')}`, 0);
  if (!kosong(k.wakilNama) || !kosong(k.wakilJabatan)) {
    // Setelah baris pertama diganti, occurrence klien menjadi yang pertama tersisa.
    p.ganti(SPK, '[nama penanda tangan], [jabatan]', '[nama penanda tangan], [jabatan]',
      `${atauKurung(k.wakilNama, '[nama penanda tangan]')}, ${atauKurung(k.wakilJabatan, '[jabatan]')}`, 0);
  }

  // ---------------- Lampiran 4 BAST ----------------
  const BAST = 'Lampiran 4 (BAST)';
  p.setNilai(BAST, 'Nomor SPK:', nomorBadan);
  p.setNilai(BAST, 'Layanan dan kode Lampiran 2:', `${namaLayanan}, ${kodeL2}`);
  if (namaKlien !== null) p.setNilai(BAST, 'Klien:', namaKlien, 0);

  // ---------------- Lampiran 5 ----------------
  if (mea.direksi) p.hapusBagian('Lampiran 5');

  // ---------------- Ke blok ----------------
  const blok: Blok[] = [];
  const teksPolos: string[] = [];
  const masihKosong: KurungSikuTersisa[] = [];
  for (const b of p.hasil()) {
    const t = b.teks;
    if (t.trim() === '') continue;
    let jenis: Blok['jenis'] = 'paragraf';
    let isi = t;
    if (t.startsWith('## ')) { jenis = 'judul1'; isi = t.slice(3); }
    else if (t.startsWith('### ')) { jenis = 'judul2'; isi = t.slice(4); }
    else if (t.startsWith('#### ')) { jenis = 'judul3'; isi = t.slice(5); }
    const indent = jenis === 'paragraf' ? Math.min(2, Math.floor((t.length - t.trimStart().length) / 4)) : 0;
    isi = isi.trim();
    const runs = keRuns(isi, jenis !== 'paragraf');
    const titikDua = isi.indexOf(':');
    const label = titikDua > 0 && titikDua <= 60 && !isi.slice(0, titikDua).includes('[')
      ? isi.slice(0, titikDua) : isi.replace(RE_KURUNG, '…').slice(0, 50).trim();
    for (const r of runs) if (r.sorot) masihKosong.push({ bagian: labelBagian(b, p.hasil()), label, teks: r.teks });
    blok.push({ jenis, indent, runs });
    teksPolos.push(isi);
  }

  const modulA = aktifA ? 'A berlaku' : 'A tidak digunakan';
  const modulB = aktifB ? 'B berlaku' : 'B tidak digunakan';
  const modulC = aktifC ? 'C berlaku' : 'C tidak digunakan';
  void komisiDiminta;

  const sebelumKirim = [
    'isi semua kurung siku',
    'paraf Sales/Ops/Legal di Lembar Data',
  ];
  if (aktifA) sebelumKirim.push('Lampiran 3 diparaf klien sebelum TTD');
  if (paket !== null) sebelumKirim.push('ganti Lampiran 2 placeholder dengan teks resmi Legal v2.2');
  if (!mea.direksi) sebelumKirim.push('cek Surat Kuasa bila bukan Direksi');
  if (adaKuning && kuningBelum) sebelumKirim.push('minta persetujuan Direksi untuk penyimpangan KUNING');

  const judulKlien = namaKlien ?? '[Nama Klien]';
  const ringkasan: Ringkasan = {
    dokumen: paket === null ? `20-SPK-${v} ${namaLayanan}` : `20-SPK-${v} ${namaLayanan} (${paket.def.kodePaket})`,
    namaLayanan,
    modul: `${modulA} · ${modulB} · ${modulC}`,
    sudahDiisi: p.sudahDiisi,
    masihKosong,
    nonStandar: p.nonStandar,
    penyimpanganF: teksF,
    peringatan: p.peringatan,
    sebelumKirim,
    kartuVarian: paket === null ? terurai.kartuVarian : [
      `Paket: ${paket.def.namaPaket} (${paket.def.kodePaket}) — template ${v}${sementara ? `, kerangka sementara 20-SPK-${KERANGKA_SEMENTARA}` : ''}.`,
      `Modul: A ${paket.def.modulA} · B ${paket.def.modulB} · C ${paket.def.modulC}; status paket: ${paket.def.status}.`,
      ...paket.isian.map((x) => `${x.label}: ${paket.nilai[x.key] ?? '— (wajib diisi)'}${x.key === KUNCI_JANGKA_WAKTU ? ' hari' : ''}`),
    ],
    petunjukInternal,
    kuningBelumDisetujui: kuningBelum,
    adaKuning,
  };
  return {
    judulBerkas: namaBerkasAman(`SPK ${judulKlien} - ${namaLayanan} - DRAFT`),
    blok,
    ringkasan,
    teksPolos,
  };
}

/** Label bagian untuk Ringkasan: Lembar Data diperinci per huruf A–F. */
function labelBagian(b: Baris, semua: Baris[]): string {
  if (b.bagian !== 'Lembar Data') return b.bagian;
  const i = semua.indexOf(b);
  for (let j = i; j >= 0; j--) {
    const m = /^#### ([A-F])\./.exec(semua[j].teks);
    if (m !== null && semua[j].bagian === 'Lembar Data') return `Lembar Data ${m[1]}`;
  }
  return 'Lembar Data';
}

/** Pisah teks jadi run; kurung siku (selain tempat meterai) disorot. */
export function keRuns(teks: string, tebal = false): Run[] {
  const runs: Run[] = [];
  let terakhir = 0;
  for (const m of teks.matchAll(RE_KURUNG)) {
    const idx = m.index ?? 0;
    if (idx > terakhir) runs.push({ teks: teks.slice(terakhir, idx), ...(tebal ? { tebal } : {}) });
    const sorot = !KURUNG_FISIK.has(m[0]);
    runs.push({ teks: m[0], ...(sorot ? { sorot: true } : {}), ...(tebal ? { tebal } : {}) });
    terakhir = idx + m[0].length;
  }
  if (terakhir < teks.length) runs.push({ teks: teks.slice(terakhir), ...(tebal ? { tebal } : {}) });
  return runs.length === 0 ? [{ teks: '' }] : runs;
}

/** Ganti seluruh isi satu pasal Lampiran 1 (antara heading pasal dan heading pasal berikut). */
function gantiIsiPasal(p: Pengisi, awalPasal: string, awalBerikut: string, isiBaru: string[]): void {
  const d = p.daftar;
  const i = d.findIndex((b) => b.bagian === 'Lampiran 1' && b.teks.startsWith(`### ${awalPasal}`));
  const j = d.findIndex((b, idx) => idx > i && b.bagian === 'Lampiran 1' && b.teks.startsWith(`### ${awalBerikut}`));
  if (i < 0 || j < 0) throw new TemplateTidakCocokError(`pasal "${awalPasal}" tidak ditemukan di Lampiran 1`);
  d.splice(i + 1, j - i - 1, { teks: '', bagian: 'Lampiran 1' }, ...isiBaru.map((t) => ({ teks: t, bagian: 'Lampiran 1' })),
    { teks: '', bagian: 'Lampiran 1' });
}

/** Pasal 10: ayat 6 dst. (Modul B) diganti satu baris teks pengganti. */
function gantiAyatModulB(p: Pengisi, barisBaru: string): void {
  const d = p.daftar;
  const i = d.findIndex((b) => b.bagian === 'Lampiran 1' && b.teks.startsWith('### PASAL 10 —'));
  const j = d.findIndex((b, idx) => idx > i && b.bagian === 'Lampiran 1' && b.teks.startsWith('### PASAL 11 —'));
  if (i < 0 || j < 0) throw new TemplateTidakCocokError('Pasal 10/11 tidak ditemukan di Lampiran 1');
  const k = d.findIndex((b, idx) => idx > i && idx < j && /^6\.\s/.test(b.teks));
  if (k < 0) throw new TemplateTidakCocokError('Pasal 10 ayat 6 (Modul B) tidak ditemukan');
  d.splice(k, j - k, { teks: barisBaru, bagian: 'Lampiran 1' });
}
