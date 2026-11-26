<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K17 — Enum `strategi_diagnosa.bottleneck` ditambah `efisiensi_iklan` dan `creator`.** Migrasi menulis ulang `ck_strdiag_bottleneck`; `BOTTLENECK_KINDS` dan label form Strategi diperbarui. Bukti angka A6 per jenis di `docs/prd/CDPS_Module22_Brand_Deck.md` §4.3. | Hambatan sampel Shopee ("efisiensi iklan dan creator") dan dua dari lima kategori template tidak bisa diwakili enum lama (`M/20260807000000_m6a_section_c.sql:62-65`). Ini **perubahan modul Strategi yang disetujui**. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
