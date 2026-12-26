/**
 * PDT — "apa yang salah dan apa yang harus diperbaiki" dari satu unggahan
 * (PDT-UPLOAD-PERBAIKAN, `docs/decisions/2026-12-23-pdt-notif-upload-perlu-perbaikan.md`).
 *
 * Fungsi murni, deterministik, nol I/O. SATU sumber untuk pratinjau, hasil
 * simpan, riwayat batch, dan notifikasi `pdt.upload.perlu_perbaikan` — supaya
 * keempatnya tidak pernah memberi instruksi yang berbeda.
 *
 * Masukannya hasil yang SUDAH ada (status per berkas, alasan tolak batch);
 * modul ini tidak menilai ulang berkas dan tidak pernah mengubah status batch.
 *
 * **Salah tim vs format platform berubah.** Berkas yang kehilangan hampir semua
 * kolom wajib bukan ekspor modul itu (`modul_salah`). Yang hanya kehilangan
 * sebagian kecil hampir pasti ekspor yang BENAR dengan judul kolom yang diubah
 * platform (`kolom_kurang`) — bukti produksi 2026-12-23: "Informasi Streaming"
 * menjadi "Informasi Livestream" di puluhan batch Shopee. Yang kedua diarahkan
 * ke tim teknis dan TIDAK memicu notifikasi bila batch-nya terverifikasi.
 */
import { PDT_MODULES } from './modules';
import type { PdtPlatform } from './types';

export type PdtPerbaikanKode =
  | 'salah_toko'
  | 'akun_konten_belum_terdaftar'
  | 'identitas_belum_terikat'
  | 'identitas_tidak_terbaca'
  | 'selisih_angka'
  | 'periode_tidak_terbaca'
  | 'periode_berbeda'
  | 'berkas_wajib_kurang'
  | 'total_toko_tidak_terbaca'
  | 'modul_salah'
  | 'kolom_kurang'
  | 'berkas_tidak_dikenali'
  | 'berkas_ambigu'
  | 'berkas_rusak'
  | 'berkas_ditolak'
  | 'ditolak_lain';

/** Siapa yang bisa membereskannya. */
export type PdtPerbaikanPihak = 'pengunggah' | 'lead_account' | 'tim_teknis';

export interface PdtPerbaikan {
  kode: PdtPerbaikanKode;
  /** Nama entri di dalam ZIP; `null` bila masalahnya bukan pada satu berkas. */
  berkas: string | null;
  modulKode: string | null;
  /** Judul pendek (dipakai notifikasi). */
  judul: string;
  /** Apa yang salah. */
  masalah: string;
  /** Apa yang harus dilakukan. */
  perbaikan: string;
  /** `true` = batch tidak bisa Terverifikasi sebelum ini beres. */
  menghalangi: boolean;
  pihak: PdtPerbaikanPihak;
}

export interface PdtPerbaikanBerkasInput {
  nama: string;
  modulKode: string | null;
  /** `PdtPreviewBerkasStatus`, atau `pdt_file.parse_status` untuk batch lama. */
  status: string;
  pesan: string | null;
  /** Modul hasil deteksi OTOMATIS, sebelum ditimpa pengunggah; `null` bila tidak dikenali/tidak diketahui. */
  modulOtomatis?: string | null;
}

export interface PdtPerbaikanInput {
  platform: PdtPlatform;
  /** Status batch; `null` = pratinjau, belum disimpan. */
  status: string | null;
  /** Alasan tolak batch (commit/riwayat) atau pesan identitas `tolak` (pratinjau). */
  alasanDitolak: string | null;
  berkas: readonly PdtPerbaikanBerkasInput[];
  /** Modul wajib rekonsiliasi yang belum siap (`berkasKurangUntukRekonsiliasi`). */
  modulWajibKurang: readonly string[];
  /** Pratinjau saja: `undefined` = tidak dinilai, `null` = nol berkas terbaca. */
  periode?: { status: 'ok' } | { status: 'tolak'; pesan: string } | null;
}

const modul = (kode: string | null) => (kode == null ? undefined : PDT_MODULES.find((m) => m.kode === kode));
const namaModul = (kode: string): string => modul(kode)?.namaTampilan ?? kode;
const namaPendek = (nama: string): string => nama.split('/').pop() || nama;
/** Pesan aturan rumah ditulis `[...]`; di tengah kalimat kurungnya dilepas. */
const tanpaKurung = (s: string): string => s.trim().replace(/^\[/, '').replace(/\]$/, '');

const RE_KOLOM_WAJIB = /\[kolom wajib '([^']*)' tidak ditemukan di berkas\]/g;

/** Kolom wajib yang hilang, dibaca dari pesan `turunkanParseStatus`. */
export function kolomWajibHilang(pesan: string | null): string[] {
  return [...(pesan ?? '').matchAll(RE_KOLOM_WAJIB)].map((m) => m[1]);
}

/** Lebih dari separuh kolom wajib hilang ⇒ isinya bukan ekspor modul itu. */
function bukanBerkasModul(modulKode: string, hilang: number): boolean {
  const m = modul(modulKode);
  if (!m) return false;
  const opsional = new Set(m.kolomOpsional ?? []);
  const wajib = m.kolomDipanen.filter((k) => !opsional.has(k)).length;
  return wajib > 0 && hilang / wajib > 0.5;
}

function perbaikanBerkas(b: PdtPerbaikanBerkasInput): PdtPerbaikan | null {
  if (b.status === 'ok' || b.status === 'sebagian') return null; // 'sebagian' tetap dipakai
  const dasar = { berkas: b.nama, modulKode: b.modulKode, menghalangi: false, pihak: 'pengunggah' as const };
  const pesan = tanpaKurung(b.pesan ?? '');
  const pendek = namaPendek(b.nama);

  if (b.status === 'ditolak_pagar') {
    return {
      ...dasar, kode: 'berkas_ditolak', judul: 'Berkas tidak bisa dipakai',
      masalah: pesan || `berkas '${pendek}' ditolak`,
      perbaikan: 'Simpan ulang sebagai .xlsx, .xls, atau .csv tanpa ZIP di dalam ZIP, atau keluarkan berkas ini dari paket.',
    };
  }

  if (b.modulKode == null) {
    // 'perlu_pilih_modul' (pratinjau/commit) dan 'gagal' + pesan yang sama (`pdt_file`).
    if (/cocok lebih dari satu modul/.test(pesan)) {
      return {
        ...dasar, kode: 'berkas_ambigu', judul: 'Berkas cocok dengan lebih dari satu modul',
        masalah: pesan,
        perbaikan: 'Pilih modul yang benar di kolom Timpa Modul sebelum menyimpan batch.',
      };
    }
    if (/tidak dikenali sebagai modul/.test(pesan) || b.status === 'perlu_pilih_modul') {
      return {
        ...dasar, kode: 'berkas_tidak_dikenali', judul: 'Berkas tidak dikenali',
        masalah: `Isi berkas '${pendek}' tidak cocok dengan ekspor mana pun, jadi datanya tidak masuk laporan.`,
        perbaikan: 'Unduh ulang ekspornya langsung dari platform tanpa mengubah judul kolom atau sheet. Kalau memang ekspor yang benar, pilih modulnya di kolom Timpa Modul saat mengunggah. Kalau bukan data laporan, keluarkan dari ZIP.',
      };
    }
    return {
      ...dasar, kode: 'berkas_rusak', judul: 'Berkas tidak bisa dibuka',
      masalah: `Berkas '${pendek}' tidak bisa dibaca${pesan ? ` (${pesan})` : ''}.`,
      perbaikan: 'Buka berkasnya di Excel untuk memastikan tidak rusak dan tidak ber-password, lalu unduh ulang dari platform.',
    };
  }

  const nama = namaModul(b.modulKode);
  const hilang = kolomWajibHilang(b.pesan);
  if (b.modulOtomatis != null && b.modulOtomatis !== b.modulKode) {
    return {
      ...dasar, kode: 'modul_salah', judul: 'Modul yang dipilih salah',
      masalah: `Berkas '${pendek}' disimpan sebagai "${nama}", padahal isinya terbaca sebagai "${namaModul(b.modulOtomatis)}".`,
      perbaikan: `Unggah ulang, lalu pilih "${namaModul(b.modulOtomatis)}" atau biarkan deteksi otomatis.`,
    };
  }
  if (hilang.length === 0) {
    return {
      ...dasar, kode: 'berkas_rusak', judul: 'Berkas tidak bisa dibuka',
      masalah: `Berkas '${pendek}' (${nama}) gagal dibaca${pesan ? `: ${pesan}` : ''}.`,
      perbaikan: 'Unduh ulang berkas ini dari platform, lalu unggah lagi satu paket lengkap.',
    };
  }
  const daftar = hilang.slice(0, 3).map((k) => `"${k}"`).join(', ') + (hilang.length > 3 ? `, dan ${hilang.length - 3} kolom lain` : '');
  if (bukanBerkasModul(b.modulKode, hilang.length)) {
    return {
      ...dasar, kode: 'modul_salah', judul: 'Isi berkas tidak cocok dengan modulnya',
      masalah: `Berkas '${pendek}' dibaca sebagai "${nama}", tetapi sebagian besar kolomnya tidak ada (${daftar}).`,
      perbaikan: `Periksa pilihan di kolom Timpa Modul. Kalau ini memang ekspor "${nama}", unduh ulang tanpa mengubah judul kolom; kalau tetap gagal, laporkan ke tim teknis.`,
    };
  }
  return {
    ...dasar, kode: 'kolom_kurang', judul: 'Kolom berkas tidak lengkap', pihak: 'tim_teknis',
    masalah: `Berkas '${pendek}' (${nama}) dikenali, tetapi kolom ${daftar} tidak ditemukan.`,
    perbaikan: 'Unduh ulang sekali dengan semua kolom. Kalau hasilnya sama, platform kemungkinan mengubah nama kolom: laporkan ke tim teknis, bukan kesalahan unggah.',
  };
}

function perbaikanAlasanTolak(alasan: string): PdtPerbaikan {
  const dasar = { berkas: null, modulKode: null, masalah: tanpaKurung(alasan), menghalangi: true, pihak: 'pengunggah' as const };
  if (/^\[(ID Toko di berkas|ID produk di berkas|paket ZIP yang sama persis)/.test(alasan)) {
    return {
      ...dasar, kode: 'salah_toko', judul: 'Data milik toko lain',
      perbaikan: 'Cek klien dan toko yang dipilih di atas. Kalau pilihannya sudah benar, isi ZIP-nya yang salah: unduh ekspor dari akun toko ini, lalu unggah ulang.',
    };
  }
  if (alasan.startsWith('[ID Kreator di berkas (')) {
    return {
      ...dasar, kode: 'akun_konten_belum_terdaftar', judul: 'Akun konten toko belum terdaftar', pihak: 'lead_account',
      perbaikan: 'Kalau berkasnya sudah dari toko yang benar, minta Lead Account menekan "Koreksi akun konten toko" di Riwayat Batch. Kalau bukan, unggah ulang berkas toko ini.',
    };
  }
  if (/^\[ID (Toko|Kreator) tidak ditemukan/.test(alasan)) {
    return {
      ...dasar, kode: 'identitas_tidak_terbaca', judul: 'Identitas toko tidak terbaca',
      perbaikan: 'Unduh ulang ekspornya dan jangan menghapus baris keterangan di atas tabel.',
    };
  }
  if (alasan.startsWith('[selisih rekonsiliasi')) {
    return {
      ...dasar, kode: 'selisih_angka', judul: 'Angka toko dan produk tidak sama',
      perbaikan: 'Berkas total toko dan berkas per produk biasanya beda rentang tanggal atau salah satunya memakai filter. Unduh ulang keduanya dengan tanggal yang sama persis dan tanpa filter, lalu unggah lagi satu paket.',
    };
  }
  return { ...dasar, kode: 'ditolak_lain', judul: 'Batch ditolak', perbaikan: 'Perbaiki sesuai alasan di atas, lalu unggah ulang satu paket lengkap.' };
}

/** Daftar perbaikan, yang menghalangi verifikasi lebih dulu. Kosong = tidak ada yang perlu diperbaiki. */
export function susunPerbaikan(input: PdtPerbaikanInput): PdtPerbaikan[] {
  if (input.status === 'digantikan') return [];
  const perBerkas = input.berkas.map(perbaikanBerkas).filter((p): p is PdtPerbaikan => p !== null);
  const batch: PdtPerbaikan[] = [];

  if (input.periode === null) {
    batch.push({
      kode: 'periode_tidak_terbaca', berkas: null, modulKode: null, judul: 'Tidak ada berkas yang terbaca', menghalangi: true, pihak: 'pengunggah',
      masalah: 'Tidak satu pun berkas di paket ini berhasil dibaca, jadi batch belum bisa disimpan.',
      perbaikan: 'Pastikan ZIP berisi ekspor asli dari toko dan platform yang dipilih, lalu unggah ulang.',
    });
  } else if (input.periode?.status === 'tolak') {
    const beda = input.periode.pesan.includes('bulan kalender berbeda');
    batch.push({
      kode: beda ? 'periode_berbeda' : 'periode_tidak_terbaca', berkas: null, modulKode: null, menghalangi: true, pihak: 'pengunggah',
      judul: beda ? 'Periode berkas tidak sama' : 'Periode tidak terbaca',
      masalah: tanpaKurung(input.periode.pesan),
      perbaikan: beda
        ? 'Satu ZIP hanya untuk satu periode. Unduh ulang berkas yang bulannya berbeda dengan rentang tanggal yang sama, atau keluarkan dari ZIP.'
        : 'Unduh ulang ekspornya dan jangan menghapus baris keterangan tanggal di atas tabel.',
    });
  }

  if (input.alasanDitolak) batch.push(perbaikanAlasanTolak(input.alasanDitolak));

  if (input.status === 'identitas_belum_terikat') {
    batch.push({
      kode: 'identitas_belum_terikat', berkas: null, modulKode: null, judul: 'Identitas toko belum dikonfirmasi', menghalangi: true, pihak: 'pengunggah',
      masalah: 'Toko ini belum pernah dihubungkan dengan ID tokonya, jadi batch berhenti sebelum angkanya diperiksa.',
      perbaikan: 'Tekan "Konfirmasi Identitas" pada batch ini di Riwayat Batch. Cukup sekali per toko, tidak perlu unggah ulang.',
    });
  }

  // Verified ⇒ pasangan wajibnya pasti lengkap; selain itu tiap modul wajib yang belum siap
  // menghalangi — ditandai di baris berkasnya sendiri bila berkas itu ada tapi gagal dibaca.
  if (input.status !== 'verified') {
    const belumJelas = perBerkas.filter((p) => p.kode === 'berkas_tidak_dikenali' || p.kode === 'berkas_ambigu').length;
    for (const kode of input.modulWajibKurang) {
      const milik = perBerkas.filter((p) => p.modulKode === kode);
      if (milik.length > 0) {
        for (const p of milik) p.menghalangi = true;
        continue;
      }
      const nama = namaModul(kode);
      batch.push({
        kode: 'berkas_wajib_kurang', berkas: null, modulKode: kode, judul: `Berkas wajib belum ada: ${nama}`, menghalangi: true, pihak: 'pengunggah',
        masalah: `Berkas "${nama}" tidak ada di paket. Tanpa berkas ini batch berhenti di status Diproses dan angkanya tidak bisa diperiksa.`,
        perbaikan: belumJelas > 0
          ? `Cek dulu ${belumJelas} berkas yang belum dikenali di bawah: kalau salah satunya "${nama}", ${input.status === null ? 'pilih' : 'unggah ulang lalu pilih'} modulnya di Timpa Modul. Kalau tidak ada, unduh berkasnya dan unggah ulang satu paket lengkap.`
          : `Unduh "${nama}" untuk periode yang sama, masukkan ke ZIP bersama berkas lainnya, lalu unggah ulang satu paket lengkap.`,
      });
    }
  }

  if (input.status === 'parsing' && !batch.some((p) => p.menghalangi) && !perBerkas.some((p) => p.menghalangi)) {
    batch.push({
      kode: 'total_toko_tidak_terbaca', berkas: null, modulKode: null, judul: 'Total toko tidak terbaca', menghalangi: true, pihak: 'tim_teknis',
      masalah: 'Berkas wajibnya lengkap, tetapi angka total toko tidak ditemukan di dalamnya.',
      perbaikan: 'Unduh ulang berkas total toko tanpa filter, lalu unggah lagi. Kalau tetap sama, laporkan ke tim teknis dengan menyebut nomor batch ini.',
    });
  }

  const urut = (p: PdtPerbaikan) => (p.menghalangi ? 0 : p.pihak === 'pengunggah' ? 1 : 2);
  return [...batch, ...perBerkas].sort((a, b) => urut(a) - urut(b));
}

/**
 * Batch ini perlu memicu notifikasi? Batch yang berhenti (`parsing`/`ditolak`/
 * `identitas_belum_terikat`) selalu. Batch `verified` hanya bila ada berkas yang
 * BISA dibetulkan pengunggah — bukan karena platform mengubah nama kolom.
 */
export function perluNotifPerbaikan(status: string, daftar: readonly PdtPerbaikan[]): boolean {
  if (daftar.length === 0 || status === 'digantikan') return false;
  if (status === 'verified') return daftar.some((p) => p.pihak === 'pengunggah');
  return true;
}
