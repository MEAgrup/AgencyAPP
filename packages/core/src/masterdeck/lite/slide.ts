/**
 * M23 §2A Master Deck Lite — daftar 24 slide (urutan, nomor, kepala, panduan).
 *
 * Urutan dan kepala mengikuti berkas contoh tim Client Operation "Riset Awal
 * CRO" (2026-12-22). `panduan` tampil di bilah penyunting saja; catatan
 * pembicara yang bisa disunting ada di dokumen (`tNN.catatan`).
 */
import type { DefSlide } from '../slide';
import type { KunciSlideLite, ModeDeck } from '../types';

const LITE: readonly ModeDeck[] = ['lite'];
const s = (kunci: KunciSlideLite, judul: string, panduan: string): DefSlide => {
  const nomor = kunci.slice(1);
  return { kunci, nomor: kunci === 't01' ? '' : nomor, kepala: `${nomor} · ${judul.toUpperCase()}`, judul, mode: LITE, panduan };
};

export const DAFTAR_SLIDE_LITE: readonly DefSlide[] = [
  s('t01', 'Sampul', 'Nama toko, paket, dan rentang data terisi dari sistem. KPI kontrak ditulis sesuai SPK. Status tetap "Pra-wawancara" sampai pertemuan pertama selesai.'),
  s('t02', 'Daftar isi', 'Sesuaikan bila ada slide yang disembunyikan dari cetakan.'),
  s('t03', 'Ringkasan CRO', 'Tiga temuan paling penting saja. Tiap kartu: fakta berangka → dampak bisnis → keputusan yang perlu diambil di pertemuan ini.'),
  s('t04', 'Profil toko dan SPK', 'Isi tabel dari SPK yang sudah ditandatangani, sebutkan pasalnya. Grafik = perhitungan budget iklan per 30 hari menurut klausul SPK, bukan anggaran final. Yang belum diatur di SPK ditulis di kotak kanan bawah.'),
  s('t05', 'Audit toko', 'Unggah dua screenshot: beranda toko dan deretan kartu produk. Geser penanda angka lewat posisi x,y (0–100). "Acuan MEA" = acuan internal, bukan standar platform.'),
  s('t06', 'Performa toko', 'Empat bulan terakhir dari Laporan PDT. Omzet bersih = omzet − pengembalian dana. Tulis catatan yang menjelaskan sebab, bukan mengulang angka.'),
  s('t07', 'Performa iklan', 'Dari Laporan PDT. Omzet iklan memakai atribusi platform, jadi bisa melebihi omzet toko dan tidak boleh dijumlahkan dengan omzet organik.'),
  s('t08', 'AOV dan pesanan', 'AOV = omzet ÷ pesanan. Biaya iklan per pesanan = biaya iklan ÷ pesanan; bandingkan dengan margin per pesanan klien.'),
  s('t09', 'Sumber traffic', 'Status kanal dari Laporan PDT bulan data acuan. Bedakan yang dijalankan MEA (sesuai SPK) dan yang menjadi saran untuk klien.'),
  s('t10', 'Performa penjualan produk', 'Lima produk teratas tiga bulan terakhir. Label pola dihitung dari tiga angka itu; koreksi bila ada promo atau stok kosong.'),
  s('t11', 'Produk dominan', 'Produk penyumbang omzet terbesar. Unggah screenshot halaman produknya. Tugas pertama: jaga, bukan ubah.'),
  s('t12', 'Produk potensial', 'Dua produk dengan konversi tinggi di luar produk dominan. Unggah screenshot halaman produk masing-masing.'),
  s('t13', 'Kata kunci', 'Volume pencarian diisi dari alat riset kata kunci (sebutkan alat dan periodenya di sumber). Kueri usulan disusun dari judul produk toko.'),
  s('t14', 'Produk terlaris kategori', 'Acuan standar kartu produk, bukan pesaing langsung. Unggah screenshot kartu produk terlaris di kategori yang sama.'),
  s('t15', 'Harga pasar', 'Bandingkan hanya produk yang setara (merek, ukuran, isi paket). Unggah screenshot hasil pencarian kategori.'),
  s('t16', 'Analisis kompetitor', 'Pesaing dipilih dari hasil pencarian yang sama dengan pembeli. Baris acuan = produk klien; tambah baris pesaing di bawahnya.'),
  s('t17', 'Temuan dan kesenjangan', 'Maksimal lima baris. Tiap baris harus punya bukti dari slide 05–16 dan cara memvalidasinya.'),
  s('t18', 'Rekomendasi SKU', 'Jaga = produk andalan, Dorong = konversi bagus dan layak ditambah traffic, Uji = tempat mencoba perubahan.'),
  s('t19', 'Rekomendasi PDP', 'Unggah kartu produk yang sekarang di tiap baris. Judul adalah draf dan baru dipakai setelah klien setuju; klaim hanya bila ada bukti.'),
  s('t20', 'Hipotesis uji iklan', 'Satu uji = satu perubahan. Sepakati tayangan minimum sebelum uji dimulai.'),
  s('t21', 'Rencana 30 hari pertama', 'Hari ke-1 = iklan pertama aktif. Kegiatan maksimal 4–5 poin per fase.'),
  s('t22', 'Risiko dan kesiapan KPI', 'Prasyarat kerja bersama; setiap risiko punya PIC dan mitigasi.'),
  s('t23', 'Kesimpulan dan saran', 'Penutup analisis: enam kartu, masing-masing satu sampai dua kalimat.'),
  s('t24', 'Wawancara dan tindak lanjut', 'Setiap pertanyaan mengunci satu keputusan. Tutup dengan membacakan data yang diminta, PIC, dan tenggatnya.'),
];
