# 2026-12-11 — PDT: identitas TikTok non-blocking, pengaman salah-toko ketat, header ekspor baru, retensi & isolasi batch ditolak

- **Tanggal:** 2026-12-11
- **Disetujui:** Yohan (owner)
- **Modul:** PDT (Pusat Data Toko) Rule 2-5, 13-16, 45; M22 Brand Deck (pembaca fakta)
- **Menggantikan sebagian:** `2026-10-20-pdt-identitas-tiktok-koreksi.md` (keputusan 1 tetap; tolak TikTok karena kreator terbanyak dicabut)

## Konteks (produksi)

- 15/15 batch PDT `ditolak` di produksi adalah TikTok dengan
  `[ID Kreator di berkas (X) tidak terdaftar di akun_konten_toko klien (Y)]`. Ekspor `tt_video`/`tt_live`
  memuat SEMUA kreator, termasuk ribuan afiliasi; afiliasi yang sangat aktif bisa punya baris lebih banyak
  daripada akun resmi toko (`CLI-202608-0008` Medikam Hijamah: afiliasi `kangdahlan.rsa1` 323 baris vs
  `medikam.hijamah` 291 baris). Toko yang ditolak itu toko yang BENAR.
- Sebagian batch macet di `parsing` karena header ekspor versi baru (`Total Penjualan (IDR)`, `Informasi
  Streaming`, `Pesanan`/`Pembeli`, `ID Campaign`) tidak dikenali, sehingga pasangan rekonsiliasi hilang
  tanpa pesan yang jelas.
- Batch yang ditolak rekonsiliasi tetap menulis baris fakta, dan baris `pdt_fact_*` di-upsert per
  (toko, periode) — data batch ditolak bisa menimpa data batch verified dan terbaca Laporan/Brand Deck.

## Batasan keras dari owner

- Cek `shop_id` Shopee dan pengaman salah-toko **TIDAK BOLEH di-skip**. `validasiIdentitasShopee` tidak diubah:
  `shop_id` tidak cocok/hilang ⇒ tetap `ditolak`; `shop_id` belum terikat ⇒ tetap `identitas_belum_terikat`.

## Keputusan

1. **TikTok — kreator terbanyak bukan lagi gerbang.** `validasiIdentitasTiktok` mengembalikan `cocok` +
   `peringatan` (non-blocking) bila kreator terbanyak tidak terdaftar, dan juga bila `akun_konten_toko`
   masih kosong (tidak lagi `usulkan_ikat` → `identitas_belum_terikat` untuk TikTok). Satu-satunya tolak
   identitas TikTok yang tersisa: kolom `ID Kreator` tidak ada sama sekali.
2. **Pengaman salah-toko TikTok yang ketat** (pengganti): batch `ditolak` bila
   (a) `platform_product_id` di `tt_product_analytics` sudah ada di `pdt_sku_master` milik `client_platform`
   TikTok Shop aktif LAIN, atau
   (b) hash paket ZIP (`sha256`) yang sama persis sudah diunggah untuk `client_platform` aktif LAIN
   (batch lain yang sendirinya `ditolak` tidak dihitung, supaya salah unggah pertama tidak memblokir unggahan
   yang benar). (a) juga dinilai di preview; (b) di commit dan reparse.
3. **Official vs Afiliasi otomatis.** Kreator yang tidak terdaftar dicatat `is_akun_toko = false` tanpa
   menolak batch. Angka level toko dibaca dari kolom atribusi `tt_shop_analytics` (`GMV dari LIVE akun
   tertaut`/`GMV LIVE penjual`, `GMV dari video akun tertaut`/`GMV video penjual`, `GMV dari LIVE kreator`,
   `GMV dari video afiliasi`) lewat `ekstrakAtribusiResmiTiktok` dan disimpan di
   `pdt_upload_batch.identitas_sumber.atribusi_resmi`. (Pemakaian angka ini di skor/laporan = tindak lanjut.)
4. **Header ekspor baru.** Header dikanonkan SEKALI begitu modul diketahui (`kanonkanHeaderAoa`):
   normalisasi longgar (NBSP, spasi ganda, spasi di sekitar kurung, huruf besar-kecil) + alias
   `PDT_KOLOM_ALIAS` (Rule 9, append-only; migrasi `20261231110000`). Pencocok tanda tangan juga
   sadar-alias untuk kolom `must`. Preview & commit menampilkan **berkas pasangan rekonsiliasi yang kurang**
   (`berkasKurang`), supaya batch tidak diam-diam berhenti di `parsing`.
   ⚠ Ejaan alias kata-beda adalah variasi yang masuk akal, BELUM diverifikasi ke berkas produksi yang gagal —
   bila masih ada yang gagal, tambahkan alias persis dari `pdt_file.kolom_baru` batch itu.
5. **Retensi & isolasi batch `ditolak`.** Retensi paket mentah batch `ditolak` = 120 hari (sama default;
   `retensi_alasan` tetap `ditolak`). Migrasi `20261231120000` memperpanjang batch `ditolak` lama yang
   paketnya belum dipurge (Rule 45: hanya diperpanjang). Batch `ditolak` (identitas, salah-toko, atau
   rekonsiliasi) **tidak menulis baris fakta**. Pembaca: Brand Deck (`branddeck.ts`) dan prefill
   (`pdt-prefill.ts`) hanya membaca fakta batch `verified`; pembaca Laporan/skor/verdict (`pdt.ts`)
   mengecualikan batch `ditolak`.

## Konsekuensi

- 15 batch TikTok lama yang `ditolak` bisa diproses ulang (reparse) dan akan lolos ke rekonsiliasi.
  Jalur koreksi `akun_konten_toko` (keputusan 2026-10-20 butir 2) tetap berfungsi untuk batch lama itu.
- Laporan PDT masih membaca fakta batch `parsing`/`digantikan` (bukan hanya `verified`) — sengaja, supaya
  laporan mingguan/batch tanpa pasangan rekonsiliasi tidak kosong. Brand Deck untuk bulan penuh merakit dari
  laporan itu ⇒ dapat memuat fakta batch `parsing` (tidak pernah `ditolak`).
- Baris fakta LAMA yang ditulis batch `ditolak` sebelum perbaikan tetap ada di DB tapi tidak lagi terbaca.
