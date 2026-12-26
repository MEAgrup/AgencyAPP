<!-- Pertanyaan terbuka Draft Kontrak Otomatis (PR #616) — interaksi dengan PR #615 (Lead = cakupan tim, SPV = se-divisi). 2026-12-15. -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| KTR-615-1 | ✅ **TERJAWAB 15 Des 2026 20:01 WIB** — "Sales head memang cena": Sales Head = satu karyawan yang dikonfigurasi (`kontrak_pengaturan.sales_head_employee_id` = `2101180004`, lewat `supabase/scripts/2026-12-15_set_sales_head.sql`), BUKAN level Lead/SPV, jadi tidak terpengaruh #615. Keputusan `docs/decisions/2026-12-15-draft-kontrak-sales-head-cena.md`. ~~Pertanyaan awal: Sales Head = SPV Sales saja, atau SPV Sales atau Lead divisi Sales.~~ | — | Tidak lagi |
| KTR-615-2 | ✅ **SELESAI 16 Des 2026** — #615 masuk main (`e7255ad7`) dan digabung ke #616. Modul kontrak tidak memakai `permission.isLead`, `jwt_is_lead()`, maupun `jwt_is_spv()`: Final, penerima "perlu review", dan lengan RLS memakai Sales Head yang dikonfigurasi; `canWriteKontrak` tidak memakai `sales.canWriteAttempt`. Semua uji lulus sesudah penggabungan. | — | Tidak |
| KTR-615-3 | ✅ **SELESAI** — #615 memakai `20261231180000_lead_tim_spv_divisi.sql`; `20270101110000_draft_kontrak_otomatis.sql` tetap paling akhir; gate tabel 212→218. | — | Tidak |
| KTR-615-4 | ✅ **SELESAI 16 Des 2026 (follow-up 3)** — sesudah rebase ke `e7255ad7`, akses baca kontrak memakai helper #615: SPV divisi Sales (semua kontrak Sales), Lead tim (`jwt_in_team` atas pihak Sales kontrak), tanpa perluasan tulis. Keputusan `docs/decisions/2026-12-16-draft-kontrak-paket-v22.md`. | — | Tidak |
