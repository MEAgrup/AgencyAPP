/**
 * M23 §2A Master Deck Lite — isi TEMPLAT 24 slide.
 *
 * Bentuk, urutan, dan metodologinya mengikuti berkas contoh tim ("Riset Awal
 * CRO", 2026-12-22). Berkas contoh itu memuat data klien sungguhan, jadi
 * angkanya, nama produknya, dan nomor SPK-nya TIDAK disalin ke sini: bidang
 * khusus klien ditulis sebagai contoh netral ber-`[kurung siku]`.
 *
 * Penanda di awal teks (dilepas `bangunIsiLite`):
 * - `~teks` = contoh, wajib diganti atau dikonfirmasi (status `c`);
 * - `?`     = perlu data (status `p`, tampil `[perlu data]`);
 * - tanpa penanda = teks baku metodologi.
 */
import { TEKS_PERLU_DATA, type Butir, type IsiLite, type Simpul, type St } from '../types';

export type PlatformDeck = 'tiktok' | 'shopee';

/** Istilah per platform: bentuk slide sama, sebutan mengikuti dasbor platformnya. */
export const ISTILAH: Readonly<Record<PlatformDeck, { nama: string; pusat: string; iklan: string; rasio: string; cari: string }>> = {
  shopee: { nama: 'Shopee', pusat: 'Seller Centre', iklan: 'Iklan Shopee', rasio: 'ROAS', cari: 'hasil pencarian Shopee' },
  tiktok: { nama: 'TikTok Shop', pusat: 'Seller Center', iklan: 'GMV Max', rasio: 'ROI', cari: 'hasil pencarian TikTok Shop' },
};

const b = (...t: string[]): Butir[] => t.map((x) => ({ t: x }));
const tabel = (kunci: string[], ...baris: string[][]): Simpul[] => baris.map((r) => Object.fromEntries(kunci.map((k, i) => [k, r[i] ?? ''])));
const dti = (dampak: string[], tindakan: string[], indikator: string[]): Simpul => ({ dampak: b(...dampak), tindakan: b(...tindakan), indikator: b(...indikator) });
const catatan = (panduan: string[], tanya: string[], sumber: string[] = [], tambahan: string[] = []): Simpul => ({
  panduan: b(...panduan), tanya: b(...tanya), sumber: b(...sumber), tambahan: b(...tambahan),
});
/** Slot gambar kosong. */
const gbr = (ket: string): Simpul => ({ gid: '?', ket });
const metrik = (...m: [string, string][]): Simpul[] => m.map(([nilai, ket]) => ({ nilai, ket }));

function templat(p: PlatformDeck): IsiLite {
  const i = ISTILAH[p];
  const tiktok = p === 'tiktok';
  return {
    t01: {
      pra: 'RISET AWAL & RENCANA PENGELOLAAN · PERTEMUAN PERTAMA',
      judul: `~[Nama toko] di ${i.nama}`,
      sub: '~Kondisi toko, peluang produk, dan langkah 30 hari pertama untuk mengejar KPI [KPI kontrak]',
      klien: '~[Nama toko]',
      platform: i.nama,
      paket: '~[Nama paket di SPK]',
      kpi: '~[KPI di SPK] · [jumlah SKU] · [durasi] sejak iklan pertama aktif',
      data: '~[Rentang data dasbor] · [tanggal observasi toko]',
      status: 'Pra-wawancara · pengelolaan belum dimulai',
      penyusun: 'Disusun oleh Client Relationship Officer · PT MEA Digital Marketing',
      catatan: catatan(
        [
          'Buka dengan tujuan pertemuan: menyamakan gambaran kondisi toko, menyepakati keputusan awal, dan menyiapkan hari ke-1 iklan.',
          'Sampaikan sumber angkanya: data dasbor toko (Laporan PDT) dan observasi halaman toko pada tanggal yang tertulis.',
          'Hari ke-1 kontrak dihitung sejak iklan pertama aktif; cek pasalnya di SPK klien.',
        ],
        ['Siapa yang ikut mengambil keputusan dari sisi toko?', 'Apa target Anda untuk toko dalam 3 bulan ke depan?'],
        ['SPK klien (nomor, tanggal tanda tangan)', 'Tanggal dan jam screenshot halaman toko'],
      ),
    },
    t02: {
      judul: 'Alur pembahasan: dari kondisi toko ke keputusan 30 hari pertama',
      sumber: 'Topik yang tidak memengaruhi keputusan awal pengelolaan sengaja tidak dibahas di pertemuan ini.',
      bagian: tabel(['huruf', 'nama', 'isi', 'slide'],
        ['A', 'Pembuka', 'Ringkasan CRO · profil toko dan SPK', 'Slide 03–04'],
        ['B', 'Kondisi toko', 'Audit toko · performa toko · performa iklan · AOV dan pesanan · sumber traffic', 'Slide 05–09'],
        ['C', 'Produk', 'Performa penjualan produk · produk dominan · produk potensial', 'Slide 10–12'],
        ['D', 'Pasar dan kompetitor', 'Kata kunci · produk terlaris kategori · harga pasar · kompetitor', 'Slide 13–16'],
        ['E', 'Rekomendasi CRO', 'Temuan · rekomendasi SKU · rekomendasi PDP · hipotesis uji · rencana 30 hari · risiko · kesimpulan · tindak lanjut', 'Slide 17–24']),
      catatan: catatan(['Tunjukkan alur singkat; bagian E adalah inti percakapan.'], ['Bagian mana yang paling ingin Anda bahas lebih dulu?']),
    },
    t03: {
      judul: '~[Satu kalimat: posisi toko sekarang dan tugas awal MEA]',
      sumber: 'Sumber: Laporan PDT (data dasbor toko), SPK, dan observasi halaman toko.',
      kartu: tabel(['judul', 'temuan', 'dampak', 'putusan'],
        ['Ketergantungan pada iklan', '~[Perubahan pesanan dan omzet, porsi omzet dari iklan, biaya iklan per pesanan]', '~Margin tertekan dan penjualan rentan turun bila iklan berhenti atau saldo terlambat.', `~Ukuran efisiensi yang dijaga (${i.rasio}, biaya per pesanan) di samping KPI kontrak.`],
        ['Kartu produk', '~[Produk penarik yang sudah ada dan kelemahan judul atau foto pertamanya]', '~Klik ke produk sangat ditentukan oleh judul dan foto pertama di kartu produk.', '~Izin mengubah judul dan foto, serta bukti untuk klaim yang dipakai.'],
        ['Kesiapan KPI dan budget', '~[Bagian KPI atau budget di SPK yang belum punya definisi atau angka awal]', '~Tanpa kesepakatan ini, hari ke-1 bisa mundur dan penilaian KPI berpotensi diperdebatkan.', '~Definisi KPI, jumlah SKU awal, dan klausul budget yang berlaku.']),
      catatan: catatan(
        ['Posisikan MEA sebagai mitra yang melanjutkan pertumbuhan toko, bukan memulai dari nol.', 'Tiga keputusan di bagian bawah kartu adalah agenda utama pertemuan.'],
        [`Berapa margin kotor rata-rata per pesanan setelah potongan ${i.nama}?`, 'Apakah Anda lebih ingin menambah pesanan atau menurunkan biaya iklan per pesanan?', 'Seberapa besar budget iklan yang nyaman untuk 3 bulan ke depan?'],
      ),
    },
    t04: {
      judul: '~SPK mengatur lingkup dan KPI; [bagian yang belum diatur] perlu disepakati',
      sumber: 'Sumber: SPK klien dan Laporan PDT (biaya iklan bulan data). Grafik: hasil hitung per 30 hari, bukan anggaran final.',
      spk: tabel(['item', 'tentu', 'pasal'],
        ['Bisnis', '~[Kategori, jumlah produk, lama toko berjalan]', '–'],
        ['Paket & platform', '~[Nama paket], [platform]', '~2'],
        ['Lingkup', '~[Lingkup kerja di SPK, mis. riset kata kunci, pengelolaan iklan, laporan]', '~2'],
        ['KPI', '~[KPI dan cara mengukurnya]', '~2'],
        ['Durasi & hari ke-1', '~[Durasi] sejak iklan pertama aktif; bergeser bila data, akses, atau persetujuan tertunda', '~1'],
        ['Budget iklan', '~Dari klien, di luar biaya jasa: [ketentuan minimum di SPK]', '~2, 4'],
        ['Pelaporan', '~Mingguan & bulanan setelah iklan berjalan', '~3'],
        ['Batas tanggung jawab', '~Kebijakan platform, kualitas-harga-layanan produk, keputusan bisnis klien', '~5, 10']),
      budget: tabel(['label', 'nilai'], ['Bulan ini', '?'], ['+20%', '?'], ['~Rp100rb × 5 SKU', '~15'], ['~Rp100rb × 10 SKU', '~30']),
      belum: b('~Definisi KPI: level, periode, cara agregasi', '~Klausul budget yang dipakai dan arti "budget normal"'),
      catatan: catatan(
        ['Bacakan klausul budget yang berlaku, bandingkan dengan biaya iklan bulan terakhir, lalu minta klien memilih dan catat di notulen.', 'Bedakan KPI kontrak dari indikator pendukung (omzet, pesanan).'],
        ['Klausul budget mana yang ingin Anda pakai?', 'Apakah produk yang diiklankan sekarang tetap dipertahankan?', 'Siapa yang mengisi saldo iklan dan seberapa sering?'],
        ['SPK klien (nomor, tanggal tanda tangan)'],
      ),
    },
    t05: {
      judul: '~[Yang sudah baik]; [yang masih menahan kepercayaan dan klik]',
      sumber: '~Sumber: acuan internal MEA; observasi screenshot toko [tanggal, jam]. Penanda angka ditambahkan MEA.',
      gambar: [gbr('Screenshot beranda toko'), gbr('Screenshot deretan kartu produk')],
      penanda: tabel(['x', 'y'], ['36', '86'], ['4', '70'], ['28', '43'], ['44', '19']),
      indikator: tabel(['nama', 'nilai', 'acuan', 'status'],
        ['Performa chat', '?', 'min. 70%', '?'],
        ['Rating toko', '?', 'min. 4,5', '?'],
        ['Total produk', '?', 'min. 40', '?'],
        ['Pengikut', '?', 'min. 10rb', '?'],
        ['NIB', '?', 'Terisi', '?'],
        ['Voucher', '?', '≤ AOV', '?'],
        ['Banner', '?', 'Ada', '?']),
      hambatan: b('~① [Kelemahan judul kartu produk]', '~② [Kelemahan foto pertama]'),
      dti: dti(['~Kartu yang tidak langsung menyebut merek dan ukuran kalah relevan di hasil pencarian'], ['~Perbaiki judul [produk] (slide 19)'], ['CTR per SKU']),
      catatan: catatan(
        ['Mulai dari kekuatan toko, baru ke yang perlu diperbaiki.', `Acuan MEA adalah acuan internal, bukan standar ${i.nama}.`],
        ['Apakah toko memiliki NIB?', 'Mengapa ambang voucher sekarang dipilih?', 'Apakah pernah memakai voucher ikuti toko untuk menambah pengikut?'],
        ['Tautan toko, tanggal dan jam screenshot'],
        ['Ambang voucher jauh di atas AOV jarang terpakai untuk menaikkan nilai keranjang.', 'NIB kosong dan pengikut sedikit melemahkan rasa aman pembeli.'],
      ),
    },
    t06: {
      judul: '~[Perubahan omzet dalam empat bulan dan bulan terkuatnya]',
      sumber: 'Sumber: Laporan PDT (data dasbor toko). Konversi = pembeli ÷ pengunjung; omzet bersih = omzet − pengembalian dana.',
      omzet: tabel(['label', 'kotor', 'bersih'], ['Bulan 1', '?', '?'], ['Bulan 2', '?', '?'], ['Bulan 3', '?', '?'], ['Bulan 4', '?', '?']),
      bulan: tabel(['bulan', 'kunjungan', 'pesanan', 'konversi', 'batal', 'rasio'], ['Bulan 1', '?', '?', '?', '?', '?'], ['Bulan 2', '?', '?', '?', '?', '?'], ['Bulan 3', '?', '?', '?', '?', '?'], ['Bulan 4', '?', '?', '?', '?', '?']),
      catatanCro: b('~[Catatan tentang pengembalian atau pembatalan]', '~[Catatan tentang konversi saat traffic berubah]'),
      dti: dti(['~[Arti angka ini untuk bisnis klien]'], [`~Minta alasan pembatalan dari ${i.pusat}`], ['Konversi toko per minggu']),
      catatan: catatan(
        ['Konversi yang turun saat traffic naik adalah wajar, tetapi perlu dijaga agar biaya iklan tidak membeli traffic yang tidak relevan.'],
        ['Apa alasan pembatalan yang paling sering?', 'Apakah ada kendala stok di bulan-bulan ini?', 'Bagaimana performa bulan berjalan sejauh ini?'],
      ),
    },
    t07: {
      judul: `~[${i.rasio} dan porsi biaya iklan terhadap omzet dalam empat bulan]`,
      sumber: `Sumber: Laporan PDT (data ${i.iklan}). Biaya per klik dan % omzet dihitung MEA. Omzet iklan memakai atribusi ${i.nama}, jadi bisa melebihi omzet toko.`,
      iklan: tabel(['label', 'biaya', 'omzet'], ['Bulan 1', '?', '?'], ['Bulan 2', '?', '?'], ['Bulan 3', '?', '?'], ['Bulan 4', '?', '?']),
      bulan: tabel(['bulan', 'roas', 'klik', 'bpk', 'rasio', 'produk'], ['Bulan 1', '?', '?', '?', '?', '?'], ['Bulan 2', '?', '?', '?', '?', '?'], ['Bulan 3', '?', '?', '?', '?', '?'], ['Bulan 4', '?', '?', '?', '?', '?']),
      belum: b('~[Data yang belum ada untuk menilai KPI, mis. tayangan per bulan]'),
      dti: dti([`~[Arti ${i.rasio} dibanding margin kotor klien]`], ['~Ekspor laporan iklan per produk 90 hari: tayangan, klik, CTR, biaya, pesanan'], [`CTR, biaya/klik, ${i.rasio} per SKU`]),
      catatan: catatan(
        [`${i.nama} mencatat pesanan sebagai hasil iklan memakai jendela atribusinya sendiri. Jangan menjumlahkan omzet iklan dengan omzet organik.`],
        [tiktok ? 'GMV Max produk, LIVE, atau keduanya yang berjalan sekarang?' : 'Apakah iklan berjalan dengan GMV Max atau kata kunci manual?', `Berapa target ${i.rasio} yang dipasang?`, `Menurut Anda, mengapa ${i.rasio} paling rendah di bulan itu?`],
        [], [`Hitung margin per SKU untuk menetapkan ${i.rasio} impas.`],
      ),
    },
    t08: {
      judul: '~[Perubahan pesanan, nilai per pesanan, dan porsi biaya iklannya]',
      sumber: 'Sumber: Laporan PDT (data dasbor toko). AOV = omzet ÷ pesanan. Biaya iklan per pesanan = biaya iklan ÷ pesanan.',
      pesanan: tabel(['label', 'nilai'], ['Bulan 1', '?'], ['Bulan 2', '?'], ['Bulan 3', '?'], ['Bulan 4', '?']),
      bulan: tabel(['bulan', 'aov', 'bpp', 'rasio'], ['Bulan 1', '?', '?', '?'], ['Bulan 2', '?', '?', '?'], ['Bulan 3', '?', '?', '?'], ['Bulan 4', '?', '?', '?']),
      peluang: b('~[Paket produk yang bisa menaikkan nilai keranjang]', '~[Voucher dengan ambang dekat AOV]'),
      dti: dti(['~[Ruang biaya iklan per pesanan dibanding AOV]'], ['~Konfirmasi margin per SKU'], ['AOV per minggu']),
      catatan: catatan(
        ['Porsi biaya iklan terhadap nilai pesanan adalah angka kunci untuk percakapan soal margin.'],
        ['Berapa margin kotor rata-rata per pesanan?', 'Apakah pembeli sering membeli lebih dari satu item?', 'Apakah ada pembeli grosir atau yang membeli berulang?'],
        [], ['Kenaikan AOV menurunkan porsi biaya iklan tanpa memotong traffic.'],
      ),
    },
    t09: {
      judul: '~[Kanal yang rutin berjalan dan yang belum dipakai]',
      sumber: '~Sumber: Laporan PDT bulan data acuan. [Kanal di luar lingkup paket sesuai SPK].',
      kanal: tabel(['nama', 'status', 'ket'], ['Iklan', '?', '?'], ['Affiliate', '?', '?'], ['Live', '?', '?'], ['Video', '?', '?']),
      peran: tabel(['kanal', 'peran', 'pelaksana'],
        ['Iklan', 'Langsung: CTR diukur dari tayangan dan klik iklan', '~MEA (lingkup SPK)'],
        ['Video / live', tiktok ? 'Langsung: sumber traffic utama TikTok Shop dan bahan materi GMV Max' : 'Tidak langsung: video di halaman produk dapat menambah daya tarik kartu', '~Klien (di luar paket Basic)'],
        ['Affiliate', 'Menambah traffic organik dan ulasan, mengurangi ketergantungan iklan', '~Klien (di luar paket Basic)']),
      dti: dti(['~[Risiko bila toko bergantung pada satu kanal]'], ['~Fokus MEA: efisiensi iklan sesuai SPK'], ['Porsi omzet non-iklan per bulan']),
      catatan: catatan(
        ['Tegaskan batas peran: MEA menjalankan yang tertulis di SPK; kanal lain adalah saran yang dijalankan klien.'],
        ['Apakah Anda punya waktu atau tim untuk membuat video produk?', `Apakah pernah mencoba program affiliate ${i.nama}?`],
      ),
    },
    t10: {
      judul: '~[Produk yang tumbuh paling tajam dan yang melemah]',
      sumber: 'Sumber: Laporan PDT (penjualan per produk). Pola dihitung dari tiga bulan terakhir.',
      b1: 'Bulan 1', b2: 'Bulan 2', b3: 'Bulan 3',
      produk: tabel(['nama', 'u1', 'u2', 'u3', 'rerata', 'pola'], ...[1, 2, 3, 4, 5].map((n) => [`~[Produk ${n}]`, '?', '?', '?', '?', '?'])),
      catatanCro: b('~[Produk yang polanya perlu dijelaskan: iklan, promo, atau stok]'),
      dti: dti(['~[Kelompok produk yang menopang penjualan]'], ['~Pastikan stok lima produk ini untuk 90 hari'], ['Unit terjual per SKU per minggu']),
      catatan: catatan(
        ['Lonjakan satu bulan belum cukup untuk menjadikan sebuah produk andalan.'],
        ['Apa yang terjadi pada produk yang melonjak di bulan terakhir?', 'Produk mana yang paling sering kehabisan stok?'],
      ),
    },
    t11: {
      judul: '~[Produk dominan] menyumbang [..]% penjualan; jaga stok dan batasi perubahan',
      sumber: '~Sumber: Laporan PDT (kontribusi dan perubahan); rating dan harga dari halaman produk [tanggal].',
      gambar: [gbr('Screenshot halaman produk dominan')],
      metrik: metrik(['?', 'Proporsi penjualan toko'], ['?', 'Perubahan omzet vs bulan lalu'], ['?', 'Rating produk'], ['?', 'Harga rata-rata terjual']),
      alasan: b('Sumber traffic organik: pembeli masuk lewat produk ini lalu melihat produk lain', 'Sumber kepercayaan: ulasan positif membangun reputasi toko'),
      dti: dti(['Kehabisan stok atau perubahan besar pada judul dan foto dapat menurunkan peringkat dan penjualan toko secara keseluruhan'], ['Iklan dipertahankan dengan budget stabil'], ['Proporsi penjualan produk ini']),
      catatan: catatan(
        ['Tugas pertama adalah menjaga produk ini, bukan mengubahnya. Uji perubahan dilakukan dulu di produk lain yang serupa.'],
        ['Berapa stok produk ini per variasi saat ini?', 'Variasi mana yang paling laku?', 'Berapa lama pemasok mengirim ulang?'],
      ),
    },
    t12: {
      judul: '~[Dua produk berkonversi tinggi]; layak didorong iklan setelah klaim dan stok siap',
      sumber: 'Sumber: Laporan PDT (metrik per produk bulan data acuan). Konversi = pesanan ÷ pengunjung produk.',
      produk: [1, 2].map((n): Simpul => ({ nama: `~[Produk potensial ${n}]`, ket: '~[Tingkat traffic · tingkat konversi]', m1: '?', m2: '?', m3: '?', arah: '~[Tindakan untuk produk ini]', gid: '?' })),
      dti: dti(['Produk dengan konversi tinggi mengubah klik menjadi pesanan lebih efisien, sehingga biaya iklan per pesanan lebih rendah'], ['~Siapkan bukti klaim dan stok kedua produk'], ['Konversi per produk mingguan']),
      catatan: catatan(
        ['Dorong traffic hanya setelah judul, klaim, dan stoknya siap.'],
        ['Dari mana Anda mendapat stok kedua produk ini?', 'Apakah ada bukti untuk klaim yang tertulis di judul?', 'Apa keluhan pembeli yang paling sering?'],
      ),
    },
    t13: {
      judul: '~[Kueri bervolume terbesar dan kueri yang paling cocok dengan produk toko]',
      sumber: '~Sumber: riset kata kunci MEA ([alat], [periode]). Kueri usulan disusun dari judul produk toko.',
      kata: tabel(['kata', 'volume'], ...Array.from({ length: 10 }, (_, n) => [`~[kata kunci ${n + 1}]`, '?'])),
      usulan: tabel(['kueri', 'sku'], ...Array.from({ length: 6 }, (_, n) => [`~[kueri merek + ukuran ${n + 1}]`, `~[SKU ${n + 1}]`])),
      visibilitas: b('~Posisi kartu toko di 60 hasil teratas tiap kueri, dua sesi (belum dilakukan)'),
      dti: dti(['Kueri generik bervolume besar tetapi kurang spesifik; kliknya berisiko mahal dan kurang relevan untuk produk tertentu'], ['~Ukur volume kueri usulan dengan periode tertulis'], ['Volume per kueri']),
      catatan: catatan(
        [tiktok ? 'Di TikTok Shop kata kunci dipakai untuk judul, deskripsi, dan naskah video, bukan untuk penawaran per kata kunci.' : 'Bila akun hanya menyediakan GMV Max, kata kunci dipakai untuk judul dan deskripsi, bukan untuk penawaran per kata kunci.', 'Kueri spesifik bervolume lebih kecil, tetapi pencarinya lebih dekat ke pembelian; ini hipotesis yang akan diuji.'],
        ['Kata apa yang biasa dipakai pembeli saat bertanya di chat?', 'Produk apa yang sering ditanyakan tetapi belum Anda jual?'],
        ['Nama alat riset kata kunci dan periodenya'],
      ),
    },
    t14: {
      judul: '~[Pemimpin kategori] dipakai sebagai acuan standar kartu, bukan pesaing langsung',
      sumber: '~Sumber: riset MEA, produk terlaris kategori ([tanggal screenshot]).',
      gambar: [gbr('Screenshot kartu produk terlaris kategori')],
      metrik: metrik(['?', 'Ulasan'], ['?', 'Rating'], ['?', 'Terjual per bulan'], ['?', 'Harga tampil']),
      unsur: tabel(['unsur', 'acuan', 'klien'],
        ['Awal judul', '~[Merek + fungsi]', '~[Kondisi sekarang]'],
        ['Foto pertama', '~[Produk besar, satu pesan]', '~[Kondisi sekarang]'],
        ['Label kepercayaan', '~[Mall, garansi, …]', '~[Kondisi sekarang]'],
        ['Video', '~[Ada]', '~[Kondisi sekarang]']),
      dti: dti(['Pembeli membandingkan kartu toko dengan pemimpin kategori di halaman yang sama; kartu yang kurang jelas kalah klik'], ['~Terapkan pola judul merek + ukuran di awal'], ['CTR kartu sebelum vs sesudah perbaikan']),
      catatan: catatan(['Yang dipelajari adalah cara menyusun kartu: judul langsung menyebut merek dan fungsi, foto pertama sederhana dengan satu pesan.'], ['Toko mana yang Anda lihat sebagai contoh yang ingin ditiru?'], ['Tautan produk dan tanggal screenshot']),
    },
    t15: {
      judul: '~[Rentang harga pasar] terlalu lebar untuk menentukan harga; banding per produk setara',
      sumber: '~Sumber: riset MEA, [jumlah] produk sekategori ([tanggal]); harga toko dari Laporan PDT.',
      gambar: [gbr(`Screenshot ${i.cari} kategori`)],
      alasan: b('Merek, ukuran, dan isi paket berbeda-beda', 'Harga terendah sering berasal dari variasi termurah, bukan produk utama'),
      harga: tabel(['produk', 'harga', 'banding'], ...[1, 2, 3, 4, 5].map((n) => [`~[Produk ${n}]`, '?', '~[Produk setara: merek, ukuran, isi paket]'])),
      rumus: b('Min, median, maks; selisih = (harga klien − median) ÷ median'),
      dti: dti(['Harga di kartu ikut menentukan klik; tanpa pembanding setara, keputusan naik atau turun harga bisa salah arah'], ['~Kumpulkan 3–5 harga setara per produk pada tanggal yang sama (slide 16)'], ['Selisih harga terhadap median per produk']),
      catatan: catatan(
        ['Riset harga awal berguna untuk melihat luasnya pasar, tetapi rentangnya mencampur produk yang tidak setara.', 'Keputusan harga tetap di tangan klien.'],
        ['Berapa harga modal tiap produk?', `Apakah diskon di kartu berasal dari program ${i.nama} atau dari toko?`],
      ),
    },
    t16: {
      judul: '~[Posisi produk klien terhadap pesaing setara]',
      sumber: '~Sumber: hasil pencarian [tanggal, jam]. Baris acuan = produk klien.',
      kueri: Array.from({ length: 5 }, (_, n): Simpul => ({
        kueri: `~[kueri ${n + 1}]`,
        acuan: '~[Produk klien: harga · rating · terjual · catatan judul]',
        pesaing: tabel(['nama', 'toko', 'harga', 'rating', 'kartu'], ['Pesaing 1', '~[toko]', '?', '?', '~[judul · foto · label]']),
      })),
      dti: dti(['Tanpa pesaing setara, celah judul, foto, dan harga belum dapat dikaitkan dengan klik'], ['Kriteria: muncul di 60 hasil teratas, dua sesi; ukuran dan isi paket setara'], ['≥ 3 pesaing setara per kueri']),
      catatan: catatan(
        ['Pesaing dipilih dari hasil pencarian yang sama dengan pembeli, bukan dari ingatan.', 'Bila klien menyebut pesaing tertentu, catat dan masukkan ke tabel bila setara.'],
        ['Toko mana yang Anda anggap pesaing utama, dan mengapa?', 'Apakah ada pesaing yang sering menurunkan harga?'],
        ['Tautan tiap pesaing, tanggal dan jam pencarian'],
      ),
    },
    t17: {
      judul: '~Lima kesenjangan yang paling memengaruhi KPI dan efisiensi iklan',
      sumber: 'Sumber: slide 05–16. Dampak = potensi, belum diuji.',
      baris: tabel(['celah', 'bukti', 'dampak', 'validasi'],
        ['~Biaya iklan per pesanan tinggi', '~[Biaya per pesanan dan % AOV]', '~Margin tertekan; klik naik pun belum tentu menguntungkan', `~Margin per SKU dan ${i.rasio} impas`],
        ['~Judul kartu tidak menyebut merek atau ukuran di awal', '~[Contoh judul sekarang]', '~Relevansi kartu turun, CTR tertahan', '~Uji judul H2 (slide 20)'],
        ['~Foto pertama padat', '~[Yang terlihat di foto pertama]', '~Produk sulit dikenali di layar ponsel', '~Uji foto H1 (slide 20)'],
        ['~Klaim belum berbukti', '~[Klaim yang tertulis di judul atau foto]', '~Kepercayaan turun; risiko laporan atau penolakan iklan', '~Bukti dari pemasok'],
        ['~Data KPI belum lengkap', '~[Data yang belum ada]', '~KPI tidak dapat dinilai', '~Ekspor iklan 90 hari']),
      dti: dti(['~[Kesenjangan yang bisa ditutup tanpa menambah budget]'], ['~Pra hari-1: tutup data dan bukti klaim'], ['Status kesenjangan: terbuka, divalidasi, ditutup']),
      catatan: catatan(['Bacakan sebagai daftar kerja bersama; setiap baris punya cara validasi.'], ['Dari lima hal ini, mana yang paling ingin Anda selesaikan dulu?']),
    },
    t18: {
      judul: '~Lima SKU untuk 30 hari pertama, dengan peran berbeda: jaga, dorong, dan uji',
      sumber: 'Sumber: Laporan PDT (kontribusi, konversi). Usulan awal; final setelah stok, margin, dan bukti klaim dikonfirmasi klien.',
      sku: tabel(['nama', 'peran', 'bukti', 'syarat', 'perlakuan'],
        ['~[Produk 1]', 'Jaga (hero)', '~[Kontribusi penjualan]', '~Stok per variasi cukup', 'Budget stabil; tanpa perubahan besar'],
        ['~[Produk 2]', 'Dorong', '~[Konversi dan pengunjung]', '~Bukti klaim; judul baru', 'Naik bertahap setelah PDP'],
        ['~[Produk 3]', 'Dorong', '~[Konversi dan pengunjung]', '~Bukti klaim; isi paket jelas', 'Naik bertahap setelah PDP'],
        ['~[Produk 4]', 'Uji', '~[Alasan dipilih]', '~Stok tersedia selama uji', 'Uji tambah traffic 14 hari'],
        ['~[Produk 5]', 'Uji', '~[Alasan dipilih]', '~Isi paket jelas', 'Tempat uji foto pertama (H1)']),
      pantau: '~Pantau: [produk lain]. Masuk iklan bila stok dan margin siap.',
      dti: dti(['~Jumlah SKU yang terbatas membuat budget lebih terfokus'], ['~Konfirmasi stok, modal, dan margin kelima SKU'], ['Biaya iklan per pesanan per SKU']),
      catatan: catatan(
        ['Jaga = produk andalan yang tidak boleh terganggu. Dorong = konversi bagus, layak ditambah traffic. Uji = tempat mencoba perubahan.', 'Pemusatan ke beberapa SKU adalah usulan; keputusan ada di klien.'],
        ['Produk mana yang paling menguntungkan per unit?', 'Apakah lima produk ini selalu tersedia stoknya?', 'Apakah ada produk baru yang ingin dimasukkan?'],
        [],
        ['Rubrik seleksi SKU (internal MEA): permintaan 25% · indikasi penjualan 20% · harga setara 15% · kualitas ulasan 15% · kesiapan PDP 15% · pembeda 10%.', 'Skor 1–5 per indikator; bandingkan dalam kategori setara dan tunda peringkat bila datanya belum ada.'],
      ),
    },
    t19: {
      judul: 'Usulan judul dan foto pertama per SKU; satu perubahan per listing, setelah disetujui klien',
      sumber: '~Usulan MEA berdasarkan kartu toko [tanggal]. Judul adalah draf; klaim dipakai hanya bila ada bukti.',
      sku: [1, 2, 3, 4, 5].map((n): Simpul => ({ gid: '?', nama: `~[Produk ${n}]`, usul: '~[Judul usulan: merek + ukuran + fungsi]', foto: '~[Satu produk, satu pesan]', bukti: '~[Isi paket / bukti klaim]' })),
      dti: dti(['Merek dan ukuran di awal judul membuat kartu langsung cocok dengan kueri pembeli'], ['~Prioritas 1: judul [produk]'], ['CTR 7 hari sebelum vs sesudah']),
      catatan: catatan(
        [`Judul di sini adalah draf untuk didiskusikan. Sesuaikan dengan batas karakter ${i.nama}.`, 'Satu listing diubah satu unsur dalam satu periode uji agar efeknya terbaca.'],
        ['Apakah Anda punya foto produk asli tanpa teks?', 'Siapa yang membuat desain foto saat ini?', 'Bukti apa yang Anda punya untuk klaim di judul?'],
      ),
    },
    t20: {
      judul: 'Tiga uji pertama: satu perubahan, variabel lain dijaga, periode pembanding setara',
      sumber: 'Sumber: rancangan uji MEA. CTR = klik ÷ tayangan. Ketersediaan fitur di akun klien perlu dicek.',
      uji: tabel(['uji', 'tanya', 'ubah', 'jaga', 'periode', 'indikator'],
        ['H1', '~Apakah foto pertama satu produk + satu pesan menaikkan CTR?', '~Foto pertama [produk]', 'Harga, judul, budget, mode iklan, promo', '7 hari sebelum vs 7 hari sesudah', 'CTR, klik, biaya/klik, pesanan, biaya/pesanan'],
        ['H2', '~Apakah judul berawalan merek + ukuran menaikkan CTR?', '~Judul [produk] (setelah bukti klaim)', 'Foto, harga, budget, mode iklan', 'Sama dengan H1', 'Sama dengan H1'],
        tiktok
          ? ['H3', '~Apakah video produk baru menurunkan biaya per pesanan GMV Max?', '~Tambah [jumlah] video untuk [produk]', 'Harga, budget, target ROI', 'Periode sama, produk terpisah', 'ROI, biaya/pesanan']
          : ['H3', '~Bila kata kunci manual tersedia: apakah kueri spesifik memberi CTR lebih tinggi dari kueri generik?', '~Set kata kunci per kelompok', 'Materi kartu, budget per kelompok', 'Periode sama, kelompok terpisah', 'CTR per kueri, biaya/pesanan']),
      lanjut: 'CTR varian ≥ pembanding, biaya per pesanan tidak memburuk, tayangan mencapai minimum yang disepakati',
      tunda: 'Tayangan di bawah minimum, stok atau saldo terganggu, atau kampanye besar jatuh di satu periode saja',
      ubah: 'CTR naik tetapi biaya per pesanan memburuk: periksa harga dan PDP sebelum menambah budget',
      dti: dti(['GMV Max mengatur penawaran dan penempatan sendiri, jadi hasil uji dibaca per produk, bukan per kata kunci'], ['Cek mode iklan di akun'], ['CTR, biaya/klik, biaya/pesanan']),
      catatan: catatan(
        ['Uji dijalankan di produk selain produk dominan agar produk andalan tidak terganggu.', 'Ambang tayangan minimum disepakati bersama sebelum uji; tidak ada target CTR per uji di deck ini.'],
        ['Mode iklan apa yang aktif sekarang?', 'Ada kampanye toko dalam 30 hari ke depan?', 'Berapa lama Anda nyaman menunggu hasil uji?'],
      ),
    },
    t21: {
      judul: 'Siapkan data dan bukti sebelum hari ke-1, lalu uji dua perubahan kartu di bulan pertama',
      sumber: 'Rencana usulan CRO; tanggal mengikuti hari ke-1 (iklan pertama aktif). W = tanggal wawancara.',
      fase: ([
        ['Pra hari-1', 'W s.d. W+5', ['Notulen definisi KPI dan budget', 'Ekspor iklan dan produk 90 hari']],
        ['Minggu 1', 'Hari 1–7', ['Iklan SKU prioritas aktif', 'Baseline CTR per SKU']],
        ['Minggu 2', 'Hari 8–14', ['Mulai uji foto (H1)', 'Evaluasi H2: lanjut/tunda/ubah']],
        ['Minggu 3–4', 'Hari 15–30', ['Evaluasi H1', 'Terapkan perubahan yang menang']],
      ] as [string, string, string[]][]).map(([nama, kapan, kegiatan]): Simpul => ({ nama, kapan, kegiatan: b(...kegiatan) })),
      laporan: tabel(['nama', 'isi', 'kanal'],
        ['Mingguan', 'CTR per SKU, klik, biaya/klik, pesanan, biaya/pesanan, status uji', 'Kanal resmi MEA'],
        ['Bulanan', `Ringkasan KPI terhadap baseline, ${i.rasio}, AOV, rekomendasi bulan berikutnya`, 'Kanal resmi MEA']),
      catatan: catatan(
        ['Hari ke-1 baru dimulai setelah notulen, akses, dan budget siap.', 'Bulan pertama sengaja hanya dua uji agar hasilnya jelas dan mudah dilaporkan.'],
        ['Hari apa laporan mingguan paling nyaman Anda terima?', 'Siapa yang menerima laporan selain Anda?'],
      ),
    },
    t22: {
      judul: 'Sebelum hari ke-1: definisi KPI, baseline, saldo, stok, dan izin perubahan harus siap',
      sumber: 'Sumber: SPK, Laporan PDT, dan observasi toko. Ketercapaian KPI tidak diprediksi sebelum baseline ada.',
      risiko: tabel(['risiko', 'bukti', 'dampak', 'pic', 'mitigasi'],
        ['Definisi KPI berbeda tafsir', 'Kesepakatan level, periode, agregasi', 'Penilaian KPI diperdebatkan', 'CRO MEA + klien', 'Notulen sebelum iklan aktif'],
        ['Baseline KPI belum ada', 'Ekspor iklan 90 hari: tayangan dan klik', 'Perubahan tidak terukur', 'Klien; MEA olah', 'Periode baseline tertulis'],
        ['Biaya iklan melampaui margin', 'Margin per SKU', 'Rugi per pesanan meski omzet naik', 'Klien + MEA', `${i.rasio} impas per SKU`],
        ['Saldo kurang atau terlambat', 'Jadwal top-up', 'Iklan berhenti; hari ke-1 bergeser', 'Klien', 'Kalender top-up, ambang peringatan'],
        ['Stok SKU iklan habis', 'Stok dan lead time', 'Iklan terjeda; peringkat turun', 'Klien', 'Cek stok SKU prioritas tiap minggu'],
        ['Klaim produk tanpa bukti', 'Dokumen pemasok, ketentuan garansi', 'Laporan pembeli, sanksi platform', 'Klien', 'Sesuaikan klaim sebelum iklan'],
        ['Perubahan fitur iklan', 'Mode iklan di akun', 'Kontrol iklan terbatas', 'MEA', 'Sesuaikan desain uji'],
        ['Ekspektasi omzet vs KPI kontrak', 'Tujuan klien tertulis', 'Kecewa meski KPI tercapai', 'CRO MEA', 'Bedakan KPI dan indikator pendukung']),
      catatan: catatan(
        ['Daftar ini adalah prasyarat kerja bersama, bukan tuduhan. Setiap risiko punya PIC.', 'Risiko biaya iklan melampaui margin paling penting untuk menjaga hubungan: klien bisa merasa rugi meski KPI tercapai.'],
        [`Siapa yang memegang akses ${i.pusat} dan saldo?`, 'Berapa lama persetujuan perubahan biasanya?', 'Apa yang Anda harapkan terjadi pada omzet selama kontrak?'],
      ),
    },
    t23: {
      judul: '~[Satu kalimat: kondisi toko dan fokus selama kontrak]',
      sumber: 'Ringkasan dari Laporan PDT, riset MEA, dan analisis CRO. Setiap informasi dapat berubah seiring waktu; riset diperbarui berkala.',
      kartu: tabel(['nama', 'isi'],
        ['Kondisi toko', '~[Indikator yang sudah di atas acuan dan yang perlu ditingkatkan]'],
        ['Performa', '~[Perubahan pesanan, omzet, dan efisiensi iklan]'],
        ['Produk', '~[Produk yang dijaga dan yang didorong]'],
        ['Pasar', '~[Kueri dan harga pembanding yang relevan]'],
        ['Traffic', '~[Kanal yang rutin dan yang disarankan]'],
        ['Langkah berikut', '~Sepakati definisi KPI, budget, dan SKU awal, lalu jalankan dua uji kartu di 30 hari pertama.']),
      catatan: catatan(['Bacakan sebagai penutup analisis sebelum masuk ke pertanyaan wawancara.'], ['Apakah ada kesimpulan yang tidak sesuai dengan pengalaman Anda menjalankan toko?']),
    },
    t24: {
      judul: 'Enam pertanyaan wawancara dan data yang diminta sesudahnya',
      sumber: 'W = tanggal wawancara; tenggat dalam hari kerja.',
      tanya: tabel(['topik', 'tanya', 'putusan'],
        ['Tujuan', 'Selama kontrak, apa yang paling penting: klik, pesanan, atau omzet?', 'Ukuran sukses di samping KPI kontrak'],
        ['Produk', 'Apakah SKU usulan sesuai, dan berapa stok serta marginnya?', 'SKU iklan dan budget'],
        ['Kendala', 'Apa keluhan pembeli dan alasan pembatalan yang paling sering?', 'Prioritas PDP'],
        ['Riwayat', `Mode iklan dan target ${i.rasio} apa yang dipakai sekarang?`, 'Baseline dan desain uji'],
        ['Kelayakan', 'Apa bukti untuk klaim dan ketentuan garansi produk?', 'Produk boleh didorong'],
        ['Persetujuan', 'Siapa yang menyetujui perubahan judul, foto, dan budget?', 'Tanggal hari ke-1']),
      data: tabel(['data', 'pic', 'tenggat'],
        ['Notulen definisi KPI dan budget', 'CRO MEA', 'W+1'],
        ['Stok, modal, margin SKU usulan', 'Klien', 'W+2'],
        ['Laporan iklan 90 hari per produk', 'Klien', 'W+2'],
        [`Akses ${i.pusat} / akun iklan`, 'Klien', 'W+2'],
        ['Bukti klaim dan garansi produk', 'Klien', 'W+3'],
        ['Data kompetitor, harga setara, ulasan', 'Tim riset MEA', 'W+3'],
        ['Deck v2 dan rencana uji', 'CRO MEA', 'W+5']),
      langkah: b('Wawancara', 'Notulen', 'Validasi data', 'Deck v2', 'Persetujuan', 'Iklan aktif = hari ke-1'),
      catatan: catatan(
        ['Ajukan enam pertanyaan berurutan; setiap jawaban mengunci satu keputusan.', 'Tutup dengan membacakan daftar data, PIC, dan tenggat; kirim notulen lewat kanal resmi MEA.'],
        ['Tujuan: angka apa yang Anda cek setiap minggu?', 'Kendala: berapa persen pesanan dibatalkan karena stok?', 'Persetujuan: bolehkah perubahan diuji di satu listing dulu?'],
      ),
    },
  };
}

function olah(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(olah);
  const keluar: Simpul = {};
  const s: St = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (typeof v !== 'string') keluar[k] = olah(v) as Simpul | Simpul[];
    else if (v === '?') {
      keluar[k] = k === 'gid' ? '' : TEKS_PERLU_DATA;
      s[k] = 'p';
    } else if (v.startsWith('~')) {
      keluar[k] = v.slice(1);
      s[k] = 'c';
    } else keluar[k] = v;
  }
  if (Object.keys(s).length > 0) keluar._s = s;
  return keluar;
}

/** Isi templat Lite segar (objek baru setiap panggilan — aman dimutasi pengisi). */
export function bangunIsiLite(platform: PlatformDeck): IsiLite {
  return olah(templat(platform)) as IsiLite;
}
