# Inventaris LEAD = tim / SPV = divisi (keputusan 2026-12-15)

Lampiran PR. Dibangkitkan dari DB lokal yang dibangun `scripts/db-rebuild.sh` (sebelum migrasi `20261231170000`) dan dari diff kode.

## A. Policy RLS yang memakai `jwt_is_lead()` (108 = 107 public + 1 storage)

Semua lengan `jwt_is_lead()` ditulis ulang MEKANIS menjadi `jwt_is_spv()` (perilaku se-divisi lama = SPV). Kolom *Lead (tim)* menyatakan pilihan per tabel.

| # | Tabel | Policy | Cmd | Lengan se-divisi | Lead (tim) |
|---|---|---|---|---|---|
| 1 | `ad_campaigns` | `ad_campaigns_select` | SELECT | → SPV | ✅ policy tambahan `ad_campaigns_lead_tim` |
| 2 | `ads_decision_log` | `ads_decision_log_select` | SELECT | → SPV | ✅ policy tambahan `ads_decision_log_lead_tim` |
| 3 | `ads_weekly_reports` | `ads_weekly_reports_insert` | INSERT | → SPV | staff-only (tidak relevan monitoring tim) |
| 4 | `adsscanner_run` | `adsscanner_run_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 5 | `asset_block_requests` | `asset_block_requests_select` | SELECT | → SPV | ✅ policy tambahan `asset_block_requests_lead_tim` |
| 6 | `asset_qc_langkah` | `asset_qc_langkah_select` | SELECT | → SPV | ✅ EXISTS ke `assets` (ikut `assets_lead_tim`) |
| 7 | `assets` | `assets_select` | SELECT | → SPV | ✅ policy tambahan `assets_lead_tim` |
| 8 | `audit_log` | `audit_log_select` | SELECT | → SPV | ✅ policy tambahan `audit_log_lead_tim` |
| 9 | `book_period_snapshots` | `book_period_snapshots_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 10 | `book_periods` | `book_periods_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 11 | `brand_deck` | `brand_deck_sel` | SELECT | → SPV | ✅ policy tambahan `brand_deck_lead_tim` |
| 12 | `brand_deck_isian` | `brand_deck_isian_sel` | SELECT | → SPV | ✅ lewat `jwt_can_read_brand_deck` (lengan tim) |
| 13 | `brand_deck_kiriman` | `brand_deck_kiriman_sel` | SELECT | → SPV | ✅ lewat `jwt_can_read_brand_deck` (lengan tim) |
| 14 | `brand_deck_narasi` | `brand_deck_narasi_sel` | SELECT | → SPV | ✅ lewat `jwt_can_read_brand_deck_kiriman` (lengan tim) |
| 15 | `brand_deck_publikasi` | `brand_deck_publikasi_sel` | SELECT | → SPV | ✅ lewat `jwt_can_read_brand_deck_kiriman` (lengan tim) |
| 16 | `brief_block_requests` | `brief_block_requests_select` | SELECT | → SPV | ✅ policy tambahan `brief_block_requests_lead_tim` |
| 17 | `brief_kirim_ulang` | `brief_kirim_ulang_select` | SELECT | → SPV | ✅ policy tambahan `brief_kirim_ulang_lead_tim` |
| 18 | `brief_pic_instruksi` | `brief_pic_instruksi_select` | SELECT | → SPV | ✅ policy tambahan `brief_pic_instruksi_lead_tim` |
| 19 | `brief_review` | `brief_review_select` | SELECT | → SPV | ✅ policy tambahan `brief_review_lead_tim` |
| 20 | `brief_stage_sla` | `brief_stage_sla_select` | SELECT | → SPV | ✅ policy tambahan `brief_stage_sla_lead_tim` |
| 21 | `briefs` | `briefs_select` | SELECT | → SPV | ✅ policy tambahan `briefs_lead_tim` |
| 22 | `client_external_billing` | `client_external_billing_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 23 | `client_external_ref` | `client_external_ref_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 24 | `client_health_snapshots` | `client_health_snapshots_select` | SELECT | → SPV | ✅ policy tambahan `client_health_snapshots_lead_tim` |
| 25 | `client_milestones` | `client_milestones_select` | SELECT | → SPV | ✅ policy tambahan `client_milestones_lead_tim` |
| 26 | `client_payment_adjustments` | `client_payment_adjustments_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 27 | `client_pitch_consents` | `client_pitch_consents_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 28 | `client_platforms` | `client_platforms_select` | SELECT | → SPV | ✅ policy tambahan `client_platforms_lead_tim` |
| 29 | `client_report_berkas` | `client_report_berkas_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 30 | `client_report_insight` | `client_report_insight_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 31 | `client_report_publikasi` | `client_report_publikasi_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 32 | `client_reports` | `client_reports_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 33 | `client_sales_allocations` | `client_sales_allocations_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 34 | `clients` | `clients_select` | SELECT | → SPV | ✅ policy tambahan `clients_lead_tim` |
| 35 | `contracts` | `contracts_select` | SELECT | → SPV | ✅ policy tambahan `contracts_lead_tim` |
| 36 | `creative_peran_pic` | `creative_peran_pic_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 37 | `creative_tahap_tugas` | `creative_tahap_tugas_select` | SELECT | → SPV | ✅ policy tambahan `creative_tahap_tugas_lead_tim` |
| 38 | `daily_activities` | `daily_activities_select` | SELECT | → SPV | ✅ policy tambahan `daily_activities_lead_tim` |
| 39 | `demo_task_block_requests` | `demo_task_block_requests_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 40 | `demo_tasks` | `demo_tasks_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 41 | `employees` | `employees_select` | SELECT | → SPV | ✅ policy tambahan `employees_lead_tim` |
| 42 | `external_orders` | `external_orders_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 43 | `grok_tasks` | `grok_tasks_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 44 | `installments` | `installments_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 45 | `internal_tasks` | `internal_tasks_select` | SELECT | → SPV | ✅ policy tambahan `internal_tasks_lead_tim` |
| 46 | `interview` | `interview_sel` | SELECT | → SPV | ✅ policy tambahan `interview_lead_tim` |
| 47 | `interview_answer` | `interview_answer_sel` | SELECT | → SPV | ✅ policy tambahan `interview_answer_lead_tim` |
| 48 | `interview_flag` | `interview_flag_sel` | SELECT | → SPV | ✅ policy tambahan `interview_flag_lead_tim` |
| 49 | `interview_jadwal` | `interview_jadwal_sel` | SELECT | → SPV | ✅ policy tambahan `interview_jadwal_lead_tim` |
| 50 | `interview_jadwal_riwayat` | `interview_jadwal_riwayat_sel` | SELECT | → SPV | ✅ policy tambahan `interview_jadwal_riwayat_lead_tim` |
| 51 | `interview_kualifikasi` | `interview_kualifikasi_sel` | SELECT | → SPV | ✅ policy tambahan `interview_kualifikasi_lead_tim` |
| 52 | `interview_outcome` | `interview_outcome_sel` | SELECT | → SPV | ✅ policy tambahan `interview_outcome_lead_tim` |
| 53 | `interview_riset_awal` | `interview_riset_awal_sel` | SELECT | → SPV | ✅ policy tambahan `interview_riset_awal_lead_tim` |
| 54 | `interview_riset_awal_isian` | `interview_riset_awal_isian_sel` | SELECT | → SPV | ✅ policy tambahan `interview_riset_awal_isian_lead_tim` |
| 55 | `interview_version` | `interview_version_sel` | SELECT | → SPV | ✅ policy tambahan `interview_version_lead_tim` |
| 56 | `lead_delete_requests` | `lead_delete_requests_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 57 | `leads` | `leads_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 58 | `optimization_tracker` | `optimization_tracker_select` | SELECT | → SPV | ✅ policy tambahan `optimization_tracker_lead_tim` |
| 59 | `pdt_fact_ads` | `pdt_fact_ads_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 60 | `pdt_fact_content` | `pdt_fact_content_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 61 | `pdt_fact_creator_period` | `pdt_fact_creator_period_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 62 | `pdt_fact_kesehatan_penalti` | `pdt_fact_kesehatan_penalti_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 63 | `pdt_fact_layanan_chat` | `pdt_fact_layanan_chat_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 64 | `pdt_fact_promo` | `pdt_fact_promo_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 65 | `pdt_fact_shop_daily` | `pdt_fact_shop_daily_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 66 | `pdt_fact_sku_period` | `pdt_fact_sku_period_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 67 | `pdt_fact_video_periode` | `pdt_fact_video_periode_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 68 | `pdt_file` | `pdt_file_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 69 | `pdt_laporan_insight` | `pdt_laporan_insight_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 70 | `pdt_laporan_kiriman` | `pdt_laporan_kiriman_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 71 | `pdt_laporan_publikasi` | `pdt_laporan_publikasi_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 72 | `pdt_sku_master` | `pdt_sku_master_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 73 | `pdt_upload_batch` | `pdt_upload_batch_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 74 | `pdt_usulan` | `pdt_usulan_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 75 | `performance_snapshots` | `performance_snapshots_select` | SELECT | → SPV | ✅ policy tambahan `performance_snapshots_lead_tim` |
| 76 | `permintaan` | `permintaan_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 77 | `pic_unavailability` | `pic_unavailability_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 78 | `plan` | `plan_select` | SELECT | → SPV | ✅ policy tambahan `plan_lead_tim` |
| 79 | `plan_row` | `plan_row_select` | SELECT | → SPV | ✅ lewat `jwt_can_read_plan` (lengan tim) |
| 80 | `plan_row_week` | `plan_row_week_select` | SELECT | → SPV | ✅ lewat `jwt_can_read_plan` (lengan tim) |
| 81 | `plan_satuan` | `plan_satuan_select` | SELECT | → SPV | ✅ policy tambahan `plan_satuan_lead_tim` |
| 82 | `prod_slots` | `prod_slots_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 83 | `prospect_activities` | `prospect_activities_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 84 | `prospect_attempts` | `prospect_attempts_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 85 | `px_sku_eligibility` | `px_sku_eligibility_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 86 | `px_sku_kategori` | `px_sku_kategori_sel` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 87 | `renewal_proposal_lines` | `renewal_proposal_lines_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 88 | `renewal_proposals` | `renewal_proposals_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 89 | `renewal_requests` | `renewal_requests_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 90 | `riset_awal_analisa` | `riset_awal_analisa_sel` | SELECT | → SPV | ✅ policy tambahan `riset_awal_analisa_lead_tim` |
| 91 | `riset_awal_sumber_berkas` | `riset_awal_sumber_berkas_sel` | SELECT | → SPV | ✅ policy tambahan `riset_awal_sumber_berkas_lead_tim` |
| 92 | `sales_targets` | `sales_targets_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 93 | `screening_run` | `screening_run_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 94 | `script_review_langkah` | `script_review_langkah_select` | SELECT | → SPV | ✅ EXISTS ke `creative_tahap_tugas` (ikut lengan tim) |
| 95 | `scs_tasks` | `scs_tasks_select` | SELECT | → SPV | ✅ policy tambahan `scs_tasks_lead_tim` |
| 96 | `service_plan_gate` | `service_plan_gate_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 97 | `service_refund_requests` | `service_refund_requests_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 98 | `services` | `services_select` | SELECT | → SPV | ✅ policy tambahan `services_lead_tim` |
| 99 | `store_ops_skus` | `store_ops_skus_select` | SELECT | → SPV | ✅ policy tambahan `store_ops_skus_lead_tim` |
| 100 | `strategi` | `strategi_select` | SELECT | → SPV | ✅ policy tambahan `strategi_lead_tim` |
| 101 | `strategi_pillar` | `strategi_pillar_select` | SELECT | → SPV | ✅ lewat `jwt_can_read_strategi` (lengan tim) |
| 102 | `strategi_resource` | `strategi_resource_select` | SELECT | → SPV | ✅ lewat `jwt_can_read_strategi` (lengan tim) |
| 103 | `strategy_plans` | `strategy_plans_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 104 | `transaction_issue_approvals` | `transaction_issue_approvals_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 105 | `transactions` | `transactions_select` | SELECT | → SPV | staff-only (tidak relevan monitoring tim) |
| 106 | `weekly_result_recap` | `weekly_result_recap_select` | SELECT | → SPV | ✅ policy tambahan `weekly_result_recap_lead_tim` |
| 107 | `wrr_catatan_divisi` | `wrr_catatan_divisi_insert` | INSERT | → SPV | staff-only (tidak relevan monitoring tim) |
| 108 | `storage.objects` | `pdt_raw_objects_select` | SELECT | → SPV | staff-only |

Ditambah: view `interview_verdict` (→ SPV + lengan tim `jwt_team_owns_client`), dan 8 helper:

| Helper | Se-divisi | Lead (tim) |
|---|---|---|
| `private.jwt_can_read_strategi` | → SPV | ✅ `jwt_team_owns_client(client_id)` |
| `private.jwt_can_read_plan` | → SPV | ✅ `jwt_team_owns_client(client_id)` |
| `private.jwt_can_write_plan` | → SPV | ✅ `jwt_in_team(assigned_am_id)` |
| `private.jwt_can_write_recap` | → SPV | ✅ `jwt_in_team(assigned_am_id)` |
| `private.jwt_can_read_recap` | → SPV | ✅ `jwt_team_owns_client(client_id)` |
| `private.jwt_can_read_brief` | → SPV | ✅ `jwt_team_owns_brief(id)` |
| `private.jwt_can_read_attempt` | → SPV | staff-only (prospek Sales) |
| `public.jwt_can_read_brand_deck` | → SPV | ✅ `jwt_team_owns_client(client_id)` |

## B. Pemanggil `isLead(` / `LevelLead` / `level === 'lead'` (non-tes)

Aturan: (a) SPV se-divisi = penggantian mekanis; (b)/(c) = ditambah lengan tim Lead (`permission.isTeamLeadOf` dengan tim dimuat `leadteam.withLeadTeam`, atau penyesuaian UI untuk level `lead`). Cabang "milik sendiri" yang dulu `level === staff` kini `isStaffOrTeamLead` (Lead ⊇ staff).

| File | Jumlah baris diganti | Jenis | Keputusan |
|---|---|---|---|
| `packages/core/src/permission.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/core/src/statemachine.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/account.ts` | 9 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/admin.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/adopsi.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/ads.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/adsscanner.ts` | 3 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/auth.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/board.ts` | 1 | isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/branddeck.ts` | 3 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/bridge.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/campaign.ts` | 3 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/client-portal-auth.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/client.ts` | 8 | LevelLead→LevelSpv/hasDivisionLevel | (c) SPV + Lead tim |
| `packages/domain/src/contract.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/creative-qc.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/creative-tahap.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/creative.ts` | 8 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/dailyops.ts` | 5 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/demo.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/finance.ts` | 5 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/grokbot.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv | (a) SPV saja |
| `packages/domain/src/health.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel | (c) SPV + Lead tim |
| `packages/domain/src/internaltask.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel | (c) SPV + Lead tim |
| `packages/domain/src/interview-template.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/interview.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/kol.ts` | 10 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/leads.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv | (a) SPV saja |
| `packages/domain/src/livestream.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/milestone.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/msl.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/paymenthistory.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/pdt.ts` | 3 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/performance.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel | (c) SPV + Lead tim |
| `packages/domain/src/plan.ts` | 2 | isLead→isSpv | (c) SPV + Lead tim |
| `packages/domain/src/plangate.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/portal.ts` | 3 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/productexchange-m3.ts` | 1 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/productexchange.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/recap.ts` | 9 | isLead→isSpv | (c) SPV + Lead tim |
| `packages/domain/src/refund.ts` | 3 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/renewal.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/report.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/req.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/sales.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel, staff→isStaffOrTeamLead | (a) SPV saja |
| `packages/domain/src/salesperf.ts` | 1 | LevelLead→LevelSpv/hasDivisionLevel | (a) SPV saja |
| `packages/domain/src/scs.ts` | 5 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/showcase.ts` | 3 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/skuscreener.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `packages/domain/src/stage.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/storeops.ts` | 4 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/strategi.ts` | 2 | isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/task.ts` | 9 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv, staff→isStaffOrTeamLead | (c) SPV + Lead tim |
| `packages/domain/src/tutupbuku.ts` | 2 | LevelLead→LevelSpv/hasDivisionLevel, isLead→isSpv | (a) SPV saja |
| `packages/domain/src/vendor.ts` | 2 | isLead→isSpv | (a) SPV saja |
| `web-internal/src/app/(shell)/account/briefs/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/admin/client-contacts/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/admin/employees/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/admin/interview-template/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/admin/vendor-accounts/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/ads/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/ads/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/aktivitas/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/board/my-tasks/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/creative/peran/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/finance/transactions/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/health/[clientId]/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/health/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/kol/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/leads/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/leads/page.tsx` | 2 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/marketing/[id]/page.tsx` | 2 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/marketing/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/master-services/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/penugasan/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/penugasan/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/persetujuan/page.tsx` | 2 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/portal/team/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/app/(shell)/px/kandidat/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/sales/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/sales/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/tasks/[id]/page.tsx` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/app/(shell)/tasks/block-requests/page.tsx` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/account.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/adopsi.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/adsscanner.ts` | 2 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/clients.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/contract.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/creative-qc.ts` | 2 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/creative-tahap.ts` | 3 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/creative.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/dailyops.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/health.ts` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/kol.ts` | 3 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/lead-progress.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/nav.ts` | 6 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/payment-history.ts` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/pdt.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/recap.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/refund.ts` | 1 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/renewal.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/scs.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/showcase.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
| `web-internal/src/lib/skuscreener.ts` | 2 | 'lead'→'spv' (UI) | (c) SPV + Lead tim |
| `web-internal/src/lib/storeops.ts` | 1 | 'lead'→'spv' (UI) | (a) SPV saja |
