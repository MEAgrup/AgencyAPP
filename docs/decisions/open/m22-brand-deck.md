<!-- Pertanyaan terbuka M22 Brand Deck (Fase 1, 2026-11-26). Nilai bawaan baru yang belum diketok pemilik; tidak menghalangi Fase 2 karena semuanya konfigurasi berversi atau aturan yang mudah dibalik. PRD: docs/prd/CDPS_Module22_Brand_Deck.md §9. -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| OA-1 | 🟡 **Ambang umur data QC-10.** Bawaan: tanggal rakit − tanggal potong toko ≤ **7 hari**, lebih dari itu peringatan. Disimpan di `brand_deck_konfig.qc_umur_data_maks_hari`. | Yohan | Tidak |
| OA-2 | 🟡 **Ambang "konfirmasi stok" (QC-7, A3 Perlu konfirmasi).** Bawaan: SKU dengan kontribusi bulan baseline ≥ **1%** GMV toko dan GMV bulan berjalan 0. Fixture Produk E (5,6%) terkena. | Yohan | Tidak |
| OA-3 | 🟡 **Peran SKU Pahlawan.** Bawaan: kontribusi ≥ **15%**, maksimal **3**, urut GMV; kuadran tersimpan `tidur`/`tidak_tayang` atau GMV 0 → Tidur; selain itu Pendukung. Selalu berstatus usulan. | Yohan / Lead Account | Tidak |
| OA-4 | 🟡 **Angka di narasi.** Bawaan: setiap literal angka di narasi wajib cocok dengan nilai payload yang sudah diformat atau tanggal di payload; bila tidak, QC-11 **gagal**. Alternatif lebih longgar: hanya peringatan. | Yohan | Tidak |
| OA-5 | 🟡 **Jumlah SKU di A3.** Bawaan **6** (sampel), rentang template 5–10. | Lead Account | Tidak |
| OA-6 | 🟡 **Target usulan saat Strategi belum punya target** (hanya untuk deck draf, QC-15 tetap gagal). Bawaan: GMV baseline × 1,2^n. | Yohan | Tidak |
| OA-7 | 🟡 **Batas "tidak ada data" untuk mode brand baru.** Bawaan: tidak ada batch PDT `verified` dalam **120 hari** terakhir. | Yohan | Tidak |
| OA-8 | 🟡 **Panjang slot narasi.** Bawaan 280 karakter; tesis 120 karakter. | Lead Account | Tidak |
| OA-9 | 🟡 **Pencocokan margin per SKU.** `strategi_channel.top_sku[]` berkunci nama, bukan `sku_id`; bawaan: cocok nama persis setelah normalisasi spasi/huruf, selain itu `perlu_data`. Mengganti kunci ke `sku_id` adalah perubahan Strategi terpisah. | Yohan | Tidak |
| OA-10 | 🟡 **Baris M22 di `CLAUDE.md`.** Diusulkan mengikuti pola M16–M21 (satu kalimat ringkas di "What this project is"). Belum ditulis karena `CLAUDE.md` adalah instruksi proyek. | Yohan | Tidak |
