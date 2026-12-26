# 2026-12-23 — PDT: "Analitik toko" TikTok berjudul kolom Inggris dikenali

**Masalah.** 14 dari 18 batch yang macet di `parsing` berisi berkas TikTok "Analitik toko"
yang tidak dikenali. Sepuluh di antaranya terbukti berjudul kolom Inggris (`SKU orders`,
`Visitors`, `Gross revenue`, dibaca dari `pdt_file.kolom_baru`), dua (150/151) adalah berkas
yang sama persis dengan 143, dan 156 terbukti dari berkas Tokopedia pasangannya. Batch 152
(iSleep) hanya bergejala sama. Berkas lain di ZIP yang sama tetap berbahasa Indonesia, jadi
ini perubahan ekspor TikTok, bukan setelan bahasa AM. Tanpa "Analitik toko" pasangan
rekonsiliasi Rule 13-14 tidak lengkap dan batch tidak pernah `verified`.

**Keputusan.** Migrasi `20270101220000`: alias Inggris → kanonik (Rule 9, append-only) untuk
`tt_shop_analytics` dan `tt_shop_analytics_tokopedia`, plus penyangkal
`Creator LIVE-attributed GMV` pada tanda tangan Tokopedia (tanpa itu satu berkas cocok ke dua
modul). `PDT_PARSER_VERSI` 13 supaya `planPdtReparseTick` memproses batch lama sendiri.
Ambang rekonsiliasi 0,5% tidak berubah: batch yang angkanya selisih tetap `ditolak`.

**Yang belum terbukti dari berkas asli.** Ejaan penanda blok harian dan kolom tanggalnya
(`Data harian`/`Tanggal`) tidak tercatat di `kolom_baru`. Karena itu header harian juga
dikenali dari bentuknya (kolom `Tanggal`/`Date` + `GMV`), dan tanggal tetap dibaca DD/MM/YYYY
seperti preamble berkas ini. Setelah reparse, `pdt_fact_shop_daily` batch-batch itu harus
dicek: jumlah hari = panjang periode dan Σ GMV harian = GMV per produk.

**Tidak tertolong reparse.** 144 dan 156 punya pilihan modul manual AM yang salah, dan reparse
mempertahankannya, jadi perlu unggah ulang. Duplikat periode yang sama (123; 141–143, 150)
tetap `parsing` karena satu periode hanya boleh punya satu batch `verified`.

**Disetujui:** Yohan Agustian, 2026-12-23.
