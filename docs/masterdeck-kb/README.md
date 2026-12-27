# Basis pengetahuan (KB) Master Deck

Folder ini adalah **satu-satunya sumber isi KB** yang dibaca model bahasa saat mengisi narasi Master Deck
(PRD M23 §4.4, tombol "Isi dengan AI"). Keputusan: `docs/decisions/2026-12-27-m23-kb-master-deck.md`.
Berkas README ini **tidak** dikirim ke model.

## Berkas

| Berkas | Dikirim untuk | Isi |
|---|---|---|
| `fundamental.md` | semua deck | prinsip lintas platform: urutan diagnosa, siklus produk, harga, corong konten, pembelian ulang |
| `tiktok-shop.md` | deck toko TikTok Shop | trafik, produk dan SKU, PDP, konten, LIVE, afiliasi, iklan GMV Max, campaign, pengukuran, kepatuhan |
| `shopee.md` | deck toko Shopee | analisis performa toko, PDP, LIVE dan Video, kesehatan toko, chat dan ulasan, status toko, iklan, promosi |

Satu panggilan model menerima `fundamental.md` + berkas platform toko deck itu. KB platform lain tidak ikut.

## Asal isi

Sari dari repo `MEAgrup/KB-Ecommerce` (`kb/fundamental`, `kb/tiktok-shop`, `kb/shopee`) pada commit `8e3d848`.
Tiap butir diakhiri `(sumber: <id entry>)` — `id` dari front matter entry di repo itu — supaya setiap
kalimat bisa ditelusuri dan diperiksa ulang.

Yang diambil hanya yang berguna untuk bidang yang diisi model: diagnosa (gejala di metrik → kemungkinan
akar → aksi), standar eksekusi per kanal, urutan dan prioritas kerja, dan yang harus dihindari.
Langkah klik Seller Center, tarif dan biaya platform, syarat administrasi, dan pengumuman bertanggal
tidak dimasukkan.

## Aturan menyunting

1. **Bentuk.** Hanya judul `## ` dan butir `- ` satu baris yang diakhiri `(sumber: id)` atau
   `(sumber: id, id)`. Tanpa tabel, tanpa sub-butir, tanpa kurung siku. Komentar HTML dan apa pun
   sebelum judul `## ` pertama tidak dikirim ke model.
2. **Sumber.** Hanya entry KB-Ecommerce berstatus `canonical`. Entry `blocked`, `draft-ai`, dan
   ber-`confidence: rendah` tidak dipakai. Bila dua entry bertentangan, butirnya tidak ditulis sampai
   konfliknya diputuskan di KB-Ecommerce.
3. **Bilangan patokan** (pesanan per hari, jumlah hari, jumlah atribut, dan sejenisnya) hanya dari entry
   `canonical` + `confidence: tinggi` + `sensitif_waktu: false`, dan harus tertulis di entry itu
   (keputusan pemilik 2026-12-27). Dari entry lain, ambil logikanya dan tulis kualitatif.
4. **Angka rupiah, persen, dan kelipatan (×) — hati-hati.** Mesin Master Deck punya pagar angka: model
   hanya boleh menulis angka jenis ini bila tertulis di deck **atau di KB**. Artinya setiap persen yang
   ditulis dengan angka di sini menjadi sah dikutip model untuk kalimat **apa pun** di slide klien —
   menulis "20%" di KB membuat "turun 20%" lolos pagar walau data toko tidak menyebutnya. Karena itu:
   - tulis persen dengan angka **hanya** bila itu aturan resmi platform yang memang layak dikutip apa
     adanya; selebihnya tulis dengan kata ("sepuluh sampai dua puluh persen", "separuh");
   - daftar angka yang sah dikunci di `apps/api/src/lib/masterdeck-kb.test.ts` (`ANGKA_KB_DISETUJUI`).
     Menambah angka = mengubah daftar itu di PR yang sama, dengan id entry sumbernya.
5. **Bahasa.** Bahasa Indonesia baku-lugas dari sudut pandang agensi pengelola toko: kalimat pendek,
   kata kerja aktif, tanpa sapaan, tanpa superlatif. Butir harus terkait metrik atau kanal; nasihat umum
   yang berlaku untuk toko mana pun tidak dimasukkan.
6. **Ukuran.** KB dikirim utuh di setiap panggilan. Batas karakter per platform (umum + platform) dijaga
   tes yang sama. Menambah butir baru sebaiknya diimbangi membuang butir yang paling jarang terpakai.

## Cara memperbarui

1. Sunting berkas `.md` di folder ini lewat PR (tidak ada kode yang perlu diubah, kecuali daftar angka
   pada aturan 4).
2. Jalankan `npm test -w @cdps/api -- masterdeck-kb` — tes menolak butir tanpa sumber, kurung siku,
   angka di luar daftar, dan ukuran di atas batas.
3. Sesudah rilis, KB baru berlaku untuk pengisian berikutnya. Usulan AI yang sudah tertulis di deck tidak
   berubah. Jumlah potongan KB yang dipakai tercatat di audit `master_deck.diisi_ai` (`jumlah_kb`).
