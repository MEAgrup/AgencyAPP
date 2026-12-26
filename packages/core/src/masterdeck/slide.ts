/**
 * M23 Master Deck AM — daftar slide: urutan, nomor, kepala, mode, dan panduan AM.
 *
 * `mode` mengikuti sampul deck acuan: Onboarding = slide 2–17, Weekly =
 * 2 · 6 · 7 · 13 · 14 · 16 · 17, Monthly = 2 dan 5–17. Lampiran memakai tanda
 * mode di kepala slide masing-masing. `panduan` = catatan pembicara deck acuan
 * (tampil hanya di editor, tidak pernah dicetak).
 */
import { DAFTAR_SLIDE_LITE } from './lite/slide';
import { KUNCI_SLIDE_LITE, type DokDeck, type KunciSlide, type ModeDeck } from './types';

export interface DefSlide {
  kunci: KunciSlide;
  /** Nomor di kaki slide; sampul kosong. */
  nomor: string;
  /** Kepala kecil huruf besar, mis. `02 · EXECUTIVE SUMMARY`. */
  kepala: string;
  /** Judul bawaan (label, bisa ditimpa AM). */
  judul: string;
  mode: readonly ModeDeck[];
  panduan: string;
}

const SEMUA: readonly ModeDeck[] = ['onboarding', 'weekly', 'monthly'];
const OM: readonly ModeDeck[] = ['onboarding', 'monthly'];

export const DAFTAR_SLIDE: readonly DefSlide[] = [
  {
    kunci: 's01', nomor: '', kepala: 'MEA DIGITAL AGENCY', judul: 'Master Deck', mode: SEMUA,
    panduan:
      'CARA PAKAI MASTER DECK. Satu deck per klien per periode. Ganti semua teks dalam [kurung siku] dan semua angka yang masih bertanda contoh. Onboarding: presentasikan slide 2–17 lengkap. Weekly: hanya slide bertanda Weekly, angka 7 hari terakhir. Monthly: tanpa slide 3–4. Aturan umum: setiap angka wajib punya sumber dan periode; tandai HIPOTESIS untuk dugaan dan PERLU DATA untuk data yang belum tersedia.',
  },
  {
    kunci: 's02', nomor: '02', kepala: '02 · EXECUTIVE SUMMARY', judul: 'Posisi bisnis brand', mode: SEMUA,
    panduan:
      'EXECUTIVE SNAPSHOT (dipakai di semua mode). Isi 6 KPI dengan data periode laporan: 30 hari terakhir untuk onboarding/monthly, 7 hari untuk weekly. Bandingkan dengan baseline (30 hari sebelum MEA) atau periode sebelumnya. Status: On track = capaian ≥95% target; Perhatian = 85–94%; Di bawah target = <85%. Tiga kotak bawah maksimal 3 poin, masing-masing satu kalimat berbasis angka. Target bulan depan mengikuti slide 16.',
  },
  {
    kunci: 's03', nomor: '03', kepala: '03 · BUSINESS UNDERSTANDING', judul: 'Profil klien & posisi di siklus bisnis', mode: ['onboarding'],
    panduan:
      'BUSINESS UNDERSTANDING (onboarding). Tentukan tahap bisnis online klien dari tren GMV 6–12 bulan: Seeding (produk baru), Start-up (order sedikit), Growth (omzet naik lalu melandai), Established (repeat order kuat), Decline (omzet turun). Pindahkan POSISI KLIEN ke tahap yang sesuai (ubah angka posisi 1–5); isi Next dengan fokus kerja sama. Enam kotak profil: diisi dari brief, notulen kick-off dan etalase toko. Golden circle: WHY = alasan brand ada, HOW = cara unik (pembeda), WHAT = produk.',
  },
  {
    kunci: 's04', nomor: '04', kepala: '04 · SCOPE OF WORK', judul: 'Business Objective', mode: ['onboarding'],
    panduan:
      'SCOPE, PERAN & KESIAPAN (onboarding). Angka pada lima kotak atas diambil dari SPK/lampiran paket klien. Tabel: satu baris per area kerja; status In scope, Rekomendasi (MEA memberi usulan, brand mengeksekusi) atau Di luar scope (butuh persetujuan & biaya terpisah). Area lain (mis. iklan Awareness & Consideration, event offline, event KOL) ditambah lewat tombol "+ tambah area"; area yang tidak dipakai dihapus lewat tanda × di ujung baris. Checklist kesiapan diperbarui tiap minggu sampai kick-off; aktivasi iklan terkunci sampai akses, sampel, saldo iklan dan KPI siap.',
  },
  {
    kunci: 's05', nomor: '05', kepala: '05 · STORE & CHANNEL AUDIT', judul: 'Kesehatan toko & kontribusi tiap kanal', mode: OM,
    panduan:
      'KESEHATAN TOKO & KANAL (onboarding, monthly). Indikator diambil dari Seller Center (kesehatan toko, chat, pengiriman, pelanggaran) dengan benchmark platform atau SPK. Status Kurang/Perhatian = harus jadi aksi di slide 11/17. Donut: kontribusi GMV per sumber transaksi; total harus sama dengan GMV toko. Atribusi iklan dilaporkan terpisah agar tidak double counting.',
  },
  {
    kunci: 's06', nomor: '06', kepala: '06 · PERFORMANCE TREND', judul: 'Tren performa', mode: SEMUA,
    panduan:
      'TREN PERFORMA (semua mode). Weekly: sumbu = 6–8 minggu terakhir. Monthly/onboarding: minimal 4–6 bulan + baseline sebelum MEA. Grafik kiri GMV, kanan biaya iklan & ROI. Batang oranye = periode yang sedang dibahas (batang terakhir). ROI = GMV iklan ÷ biaya iklan. Selalu tutup dengan satu kalimat insight yang menjelaskan sebab, bukan mengulang angka.',
  },
  {
    kunci: 's07', nomor: '07', kepala: '07 · TRAFFIC & CONVERSION', judul: 'Funnel konversi: Bottleneck', mode: SEMUA,
    panduan:
      'FUNNEL (semua mode). Isi dari Shop Analytics: impresi produk → kunjungan → tambah ke keranjang → checkout → pesanan dibayar. Tulis rasio konversi antar tahap; tandai rasio terendah sebagai titik bocor terbesar (tulis "GAP" di teks rasionya supaya tersorot). Bila ATC/checkout belum tersedia, tulis PERLU DATA. Dugaan penyebab tulis sebagai HIPOTESIS.',
  },
  {
    kunci: 's08', nomor: '08', kepala: '08 · MARKET & COMPETITOR', judul: 'Persona prioritas & Market mapping', mode: OM,
    panduan:
      'PASAR, PERSONA & KOMPETITOR (onboarding, monthly refresh). Persona: 2–3 persona dari data pembeli, kata kunci dan arahan brand; tandai HIPOTESIS bila belum divalidasi. Peta posisi: sumbu X = harga tampil listing hero, sumbu Y = jumlah pembeda yang bisa didemonstrasikan dalam video <20 detik. Geser titik lewat angka x,y (0–100) di tiap titik.',
  },
  {
    kunci: 's09', nomor: '09', kepala: '09 · PRODUCT & SKU', judul: 'Portofolio SKU: Strategi utama', mode: OM,
    panduan:
      'PORTOFOLIO SKU (onboarding, monthly). Petakan SKU dengan data Product Analytics 90 hari: kontribusi GMV (sumbu X) dan margin (sumbu Y); cek juga stok. Hero = mesin GMV & iklan; Traffic Puller = pembuka trafik; Potensial = tren naik, diuji; Margin Puller = penjaga profit lewat bundling; Slow Moving = dibundling atau dievaluasi. Daftar SKU dikunci setelah data penjualan, margin dan stok dicek bersama brand.',
  },
  {
    kunci: 's10', nomor: '10', kepala: '10 · BUSINESS DIAGNOSIS', judul: 'Diagnosis: SWOT & akar masalah', mode: OM,
    panduan:
      'DIAGNOSIS (onboarding, monthly). SWOT disusun dari audit (slide 5–9): setiap poin harus bisa ditunjuk datanya. Maksimal 3 poin per kotak. Tabel akar masalah: Temuan = fakta beserta angka; Akar masalah = hipotesis MEA yang diuji; Aksi = rekomendasi yang masuk ke slide 11 dan 13.',
  },
  {
    kunci: 's11', nomor: '11', kepala: '11 · GAP & PRIORITY', judul: 'Gap ke target & prioritas eksekusi', mode: OM,
    panduan:
      'GAP & PRIORITAS (onboarding, monthly). Batang = capaian saat ini terhadap target (garis oranye = 100%); untuk KPI biaya (target berawalan ≤) dihitung target ÷ aktual. Aturan target MEA: setiap KPI perbaikan minimal 20% dari periode acuan. Matriks: kelompokkan rekomendasi slide 10 menurut dampak dan usaha. Quick wins dikerjakan di 14 hari pertama.',
  },
  {
    kunci: 's12', nomor: '12', kepala: '12 · BRAND & CONTENT STRATEGY', judul: 'Positioning & strategi konten', mode: OM,
    panduan:
      'POSITIONING & KONTEN (onboarding, monthly). Rumuskan positioning dari gap di slide 8 dan akar masalah slide 10. Pilar konten: alokasikan total konten bulanan (sesuai SPK) ke 4–6 pilar; donut mengikuti angka tiap pilar. Hook per persona mengikuti gaya bahasa persona di slide 8. Batasan klaim wajib untuk kategori kecantikan, kesehatan, makanan.',
  },
  {
    kunci: 's13', nomor: '13', kepala: '13 · OPERATIONAL EXECUTION', judul: 'Blueprint', mode: SEMUA,
    panduan:
      'MESIN EKSEKUSI (semua mode). Satu baris per kanal: standar kerja, KPI kunci dan status minggu ini. Weekly: cukup update kolom Status dan sebut kendala di slide 17. Jadwal LIVE: tulis "Host", nama peran lain (mis. "Ahli"), atau "–" untuk kosong.',
  },
  {
    kunci: 's14', nomor: '14', kepala: '14 · BUDGET & ADVERTISING', judul: 'Performance Driven', mode: SEMUA,
    panduan:
      'BUDGET & IKLAN (semua mode). Weekly: cek posisi ROI di pita keputusan (kurangi / tahan / naikkan) per campaign. Break-even ROI = 1 ÷ margin kontribusi sebelum iklan. Bila margin rahasia, pakai asumsi tertulis. Skenario: GMV iklan = belanja × ROI; semua skenario wajib ≥ minimum iklan di SPK. Setiap kenaikan budget butuh persetujuan klien.',
  },
  {
    kunci: 's15', nomor: '15', kepala: '15 · 90-DAY ROADMAP', judul: 'Roadmap 90 hari: fondasi → optimasi → scaling', mode: OM,
    panduan:
      'ROADMAP 90 HARI (onboarding, monthly). Minggu 1 dimulai saat iklan aktif. Bulan 1 fondasi & validasi, bulan 2 optimasi, bulan 3 scaling. Tiap palang punya minggu mulai–selesai (1–12) dan gaya warna (tua, oranye, muda, pucat, chip, chiptua). Monthly: geser jendela roadmap ke 90 hari berikutnya.',
  },
  {
    kunci: 's16', nomor: '16', kepala: '16 · KPI SCORECARD', judul: 'KPI scorecard & winning periode ini', mode: SEMUA,
    panduan:
      'KPI SCORECARD (semua mode). Onboarding: isi Baseline dan Target saja (kolom Aktual kosong) sebagai kesepakatan KPI. Weekly: aktual 7 hari vs target mingguan. Monthly: aktual sebulan vs target bulan. Panel Winning diisi dari rekap TikTok Shop/Shopee: konten, jam, promo, afiliasi, SKU; semuanya menjadi acuan periode berikutnya.',
  },
  {
    kunci: 's17', nomor: '17', kepala: '17 · RISK & NEXT STEPS', judul: 'Risiko, kendala & langkah berikutnya', mode: SEMUA,
    panduan:
      'RISIKO & NEXT STEPS (semua mode). Matriks: posisikan setiap risiko menurut probabilitas (P 1–3, kanan = lebih mungkin) dan dampak (D 1–3, atas = lebih besar); kotak kanan atas dimitigasi lebih dulu. Aksi: maksimal 4–5 baris, masing-masing dengan PIC dan tanggal. Tutup presentasi dengan konfirmasi jadwal review berikutnya.',
  },
  {
    kunci: 'l1', nomor: 'L1', kepala: 'LAMPIRAN 1 · MARKET OVERVIEW', judul: 'Market Landscape', mode: OM,
    panduan:
      'LAMPIRAN 1, GAMBARAN PASAR & KATA KUNCI. Isi ukuran pasar, porsi online, musim dan wilayah dari riset yang bisa disebut sumbernya; jangan menulis angka tanpa sumber. Kata kunci: ambil 20–100 frasa dari pencarian platform, beri skor relevansi 1–5, lalu kelompokkan ke empat kuadran.',
  },
  {
    kunci: 'l2', nomor: 'L2', kepala: 'LAMPIRAN 2 · COMPETITOR BENCHMARK', judul: 'Benchmark kompetitor: di mana kita bisa unggul', mode: OM,
    panduan:
      'LAMPIRAN 2, BENCHMARK KOMPETITOR. Pilih 3–5 kompetitor langsung di kanal yang sama. Ambil data dari listing hero mereka pada tanggal yang sama (sebutkan tanggal observasi): harga tampil, terjual, rating, promo, gaya konten, pemakaian LIVE dan afiliasi.',
  },
  {
    kunci: 'l3', nomor: 'L3', kepala: 'LAMPIRAN 3 · CONSUMER INSIGHT', judul: 'Suara konsumen & pesan untuk tiap produk', mode: OM,
    panduan:
      'LAMPIRAN 3, SUARA KONSUMEN & PESAN PRODUK. Baca minimal 100 ulasan (toko klien + 3 kompetitor), komentar konten dan pertanyaan di chat/LIVE. Kelompokkan ke: dipuji, dikeluhkan, kebutuhan yang belum terpenuhi. Tabel SKU memakai pendekatan masalah → fitur → manfaat → pesan.',
  },
  {
    kunci: 'l4', nomor: 'L4', kepala: 'LAMPIRAN 4 · CHANNEL DEEP-DIVE', judul: 'Performa tiap channel', mode: ['weekly', 'monthly'],
    panduan:
      'LAMPIRAN 4, PERFORMA KANAL DETAIL (weekly, monthly). Dibuka saat slide 13 menunjukkan status Perhatian atau Di bawah. Konten: analitik video; LIVE: LIVE center; Afiliasi: affiliate center; Iklan: laporan GMV Max; SKU: analitik produk. Akhiri tiap kanal dengan satu aksi.',
  },
  {
    kunci: 'l5', nomor: 'L5', kepala: 'LAMPIRAN 5 · PROMO, RETENTION & PROJECTION', judul: 'Promo, retensi pelanggan & proyeksi 3 bulan', mode: OM,
    panduan:
      'LAMPIRAN 5, PROMO, RETENSI & PROYEKSI. Tangga promo adalah usulan; nominal dikunci setelah simulasi margin dan cek stok H−7. Proyeksi: GMV iklan = belanja iklan × ROI; profit kontribusi = GMV × margin kontribusi sebelum iklan − belanja iklan. Ganti asumsi dengan data margin klien dan tulis asumsinya.',
  },
];

/** Kunci slide deck lengkap (22). */
export const KUNCI_SLIDE: readonly KunciSlide[] = DAFTAR_SLIDE.map((s) => s.kunci);
/** Semua kunci slide yang dikenal, lintas bentuk deck — pagar path operasi sunting. */
export const KUNCI_SLIDE_SEMUA: readonly KunciSlide[] = [...KUNCI_SLIDE, ...KUNCI_SLIDE_LITE];

/** Daftar slide bentuk deck ini: 22 slide deck lengkap, atau 24 slide Lite. */
export function daftarSlide(mode: ModeDeck): readonly DefSlide[] {
  return mode === 'lite' ? DAFTAR_SLIDE_LITE : DAFTAR_SLIDE;
}

export function defSlide(kunci: KunciSlide): DefSlide {
  const d = DAFTAR_SLIDE.find((s) => s.kunci === kunci) ?? DAFTAR_SLIDE_LITE.find((s) => s.kunci === kunci);
  if (!d) throw new Error(`slide tidak dikenal: ${kunci}`);
  return d;
}

/** Slide yang tampil untuk dokumen ini: aturan mode, dikurangi yang disembunyikan AM. `semua` = abaikan keduanya (editor). */
export function slideTampil(dok: Pick<DokDeck, 'mode' | 'sembunyi'>, semua = false): DefSlide[] {
  const daftar = daftarSlide(dok.mode);
  if (semua) return [...daftar];
  return daftar.filter((s) => s.mode.includes(dok.mode) && !dok.sembunyi.includes(s.kunci));
}
