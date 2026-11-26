<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K14 — Konversi di deck = pembeli ÷ pengunjung, identik dengan `kpi.cvr` PDT; fixture diperbarui.** Kolom platform "Tingkat Konversi Pesanan" (`pdt_fact_shop_daily.cr`) tidak dipakai deck. Fixture Oktober menjadi 0,71% (1.160 ÷ 162.256), menggantikan 3,75%. Pohon target memakai GMV per pengunjung, bukan konversi. `docs/prd/CDPS_Module22_Brand_Deck.md` §2.4.5, §7.2. | Aturan "angka identik dengan PDT" dan QC-9 (persentase dihitung ulang dari angka mentah) hanya dapat dipenuhi definisi ini. Rasio harian platform tidak bisa dijumlahkan menjadi bulanan tanpa definisi baru. Rujukan: `2026-11-11-pdt-cvr-shopee-pembeli.md`. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
