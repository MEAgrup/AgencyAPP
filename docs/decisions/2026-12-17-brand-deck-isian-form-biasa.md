# Brand Deck: isian AM lewat formulir biasa (tanpa JSON)

Tanggal: 2026-12-17 · Lingkup: M22 §2.7 (isian AM), A-14/E-12 (kewajiban klien), A4 (harga per satuan) · Migrasi DB: **tidak ada**

## Konteks

Satu deck produksi menampilkan banyak slot "perlu diisi" walau AM sudah mengisi. Akar masalahnya umum (semua klien), bukan data satu toko:

1. **Isian terstruktur diketik sebagai teks bebas.** Layar isian hanya punya satu textarea ("teks, atau JSON"). Isian seperti persona, kutipan, langkah berikutnya, tindakan B-6 butuh daftar/objek; teks bebas disimpan apa adanya lalu diabaikan diam-diam oleh perakit slide.
2. **Kewajiban klien A-14 tidak bisa diberi tanggal.** `tanggal_kewajiban` hanya mengenal `ketergantungan_id` (E-12). Aset klien dari A-14 (mis. `budget_iklan`) selalu "perlu" dan memicu QC-17 di C1; labelnya pun kode mentah.
3. **A4 "Harga per satuan" selalu kosong.** `inputBulan` tidak pernah mengisi `pesanan` per SKU, padahal fakta per SKU dari PDT sudah ada.
4. **AM tidak tahu kunci kewajiban yang harus diisi** — tidak ada daftar dari API, hanya ID internal.

## Keputusan

- **Validasi satu tempat, di core** (`packages/core/src/branddeck/isian.ts` → `validasiIsian`). Domain `tulisIsian` memanggilnya sebelum insert dan menyimpan bentuk kanonik (trim, baris kosong dibuang, angka "25.000" → 25000). Payload tidak sah ditolak `ValidationError` berpesan Indonesia `[isian <label> tidak sah: <alasan>]`. Aturan channel (isian per channel wajib pilih channel; lintas channel dilarang pilih) juga ditegakkan di server.
- **Kunci kewajiban stabil**: `a14:<kode aset>` dan `e12:<id ketergantungan>`. `tanggal_kewajiban` = `[{kunci, tanggal}]`; kunci harus termasuk kewajiban Strategi aktif. Bentuk lama `{ketergantungan_id, tanggal}` tetap dibaca dan dikonversi ke `e12:`.
- **Detail deck mengirim konteks formulir**: `kewajiban_tanggal` (kunci + label ramah + sumber), `kata_kunci_strategi`, `sku_pilihan` (produk periode terbaru, maks 50/channel). Formulir tidak pernah meminta AM mengetik ID.
- **Perakit**: A-14 memakai `labelAsetKlien` ("Budget iklan") dan tanggal dari `a14:<kode>`; nilai lama yang bukan bentuk daftar untuk kutipan/langkah/tindakan B-6 menjadi **perlu** (terlihat), bukan hilang diam-diam.
- **A4**: `pesananSkuBulan` membaca `pdt_fact_sku_period` (sku_id null, batch tidak ditolak, basis TikTok `net` / Shopee `siap_dikirim`). Nilai di-*set* per produk, bukan dijumlah — indeks unik menjamin satu baris per (toko, produk, periode, basis).
- **web-internal**: `IsianForm` merender kontrol per jenis (teks, daftar teks, tabel baris dengan date picker, tabel posisi, tabel kata kunci, centang produk, tabel kewajiban). Nilai lama yang bukan bentuk formulir ditampilkan di banner peringatan sebagai rujukan; AM cukup simpan ulang lewat formulir. Riwayat menampilkan ringkasan, bukan JSON.

## Alternatif yang ditolak

- *Migrasi kolom/tabel baru untuk kewajiban A-14* — tidak perlu; isian append-only sudah cukup dengan kunci stabil.
- *Mem-parse teks bebas lama secara heuristik* — rawan salah tafsir; lebih jujur ditandai "perlu diisi ulang".
- *Validasi hanya di frontend* — API tetap bisa dipanggil langsung; core adalah satu-satunya sumber aturan.

## Konsekuensi

- Isian teks bebas lama tidak dihapus (append-only); isian baru yang sah menggantikannya karena yang terbaru per (kunci, channel) yang dipakai.
- Setelah AM mengisi, kiriman perlu dirakit ulang agar slide memakai isian terbaru.
