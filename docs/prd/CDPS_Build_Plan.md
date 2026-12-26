# CDPS — Build Plan (v1)

**Date:** 9 July 2026 · **Owner:** Nerissa (COO) · **Dev:** internal team (head 10+ yrs)
**Scale basis:** >100 employees, >500 clients · **Stack:** Golang + React/Next + MySQL (same as existing HRIS)
**Architecture (confirmed):** CDPS is a **standalone application**, integrated with the existing HRIS via the thin contract in Phase 0 v2 §8 (employee sync only — auth is local to CDPS, see `docs/DECISIONS.md` 2026-07-19). Not built inside the HRIS codebase.

---

## 1. Package manifest — the complete PRD set (18 documents at v1; 21 as-built)

> **Catatan 2026-09-08.** Manifest ini dibekukan pada 18 dokumen saat v1 ditulis, lalu
> tiga modul lahir dari interview pemilik sesudahnya (M16, M17, M18) dan sempat tidak
> tercatat di sini sama sekali. Ketiganya ditambahkan ke tabel di bawah. Nomor modul
> **tidak pernah dipakai ulang**; "18 documents" dipertahankan sebagai catatan sejarah
> paket aslinya, bukan sebagai hitungan berkas hari ini.

| # | Document | Version status |
|---|---|---|
| P0 | `CDPS_Phase0_Foundation_v2.md` | **v2 — updated** (adds §8 Integration Contract, §9 Notification Spec in-app, §10 Master Service List, §11 Portal security) |
| 0 | `CDPS_Module0_Sales.md` | **Final — all decisions confirmed** (OD-1/2/3 resolved 9 Jul 2026) |
| 1 | `CDPS_Module1_Leads_Database.md` | Final, unchanged |
| 2 | `CDPS_Module2_Marketing.md` | Final, unchanged — *use your existing copy* |
| 3 | `CDPS_Module3_Campaign.md` | Final, unchanged — *use your existing copy* |
| 4 | `CDPS_Module4_Client_Record_v2.md` | **v2 — updated** (adds Commission & Payment PIC + Sales Allocation per OD-1; module-number refs fixed). Supersedes the v1 file. |
| 5 | `CDPS_Module5_Admin_Finance.md` | Final, unchanged |
| 6 | `CDPS_Module6_Account_Service.md` | Final, unchanged |
| 6D | `CDPS_Module6D_Rekap_Hasil_Mingguan.md` | **New — added 2026-08-12** (Weekly Result Update: AM/CRO consolidates per-division production + view/GMV/CTR/CVR/ROAS weekly, rolls up into M6B P-E). Owner request, `docs/DECISIONS.md` 2026-08-12. |
| 7 | `CDPS_Module7_Creative.md` | Final, unchanged |
| 8 | `CDPS_Module8_Ads.md` | Final, unchanged |
| 9 | `CDPS_Module9_KOL.md` | Final, unchanged |
| 10 | `CDPS_Module10_Live_Stream.md` | Final, unchanged — *use your existing copy* |
| 11 | `CDPS_Module11_PM_Kanban.md` | Final, unchanged — *use your existing copy* |
| 12 | `CDPS_Module12_Task_Execution.md` | Final, unchanged — *use your existing copy* |
| 13 | `CDPS_Module13_Client_Health_Report.md` | Final, unchanged — *use your existing copy* |
| 14 | `CDPS_Module14_Team_Performance.md` | Final, unchanged — *use your existing copy* |
| 15 | `CDPS_Module15_Client_Team_Portal.md` | Final, unchanged — *use your existing copy* |
| 16 | `CDPS_Module16_Lead_Time.md` | **New — added 2026-08-28** (lead time per tahapan divisi: `brief_stage`, pipeline per divisi, gerbang intake *Cek Brief AM*). Owner interview, `docs/DECISIONS.md` 2026-08-28 M16. |
| 17 | `CDPS_Module17_AI_Optimizer.md` | **New — added 2026-08-28** (divisi eksekusi AI Optimizer: optimasi SKU + AI video, dengan jalur balik bernomor ke STRG). |
| 18 | `CDPS_Module18_Store_Ops.md` | **New — added 2026-09-08** (divisi Store Operation: baris SKU `SKU-` sebagai unit kerja, mesin #32, dinding dua penulis AM↔Store Ops). Ketokan pemilik K-4/K-5/K-6 (2026-09-07) + pembagian peran (2026-09-08), `docs/DECISIONS.md`. |
| 19 | `CDPS_Module19_Creative_Daily_Ops.md` | **New — added 2026-09-09** (ketokan D1/D3/D4/D5/D8 2026-09-09; realisasi bagian "jadwal harian leader" dari K-1 2026-09-07). Lapisan RENCANA di bawah lapisan eksekusi M7: slot produksi harian per studio, ketidaktersediaan produksi PIC, penyelesaian hari-sama. Separuh `SMO & Content Strategist` DITAHAN — lihat `DECISIONS.md` §Open `M19-SCS-ENGINE`. |
| 20 | `CDPS_Module20_PDT_Laporan_Klien.md` | **New — added 2026-09-22** (permukaan laporan klien PDT: renderer HTML `klien`/`internal`, revisi insight + publikasi, portal klien, penulis `clients.total_sales`/Health Score/baseline Ads untuk PDT Rule 24, plus bagian Tokopedia & TikTok Ads Manager). Ini **port M14 → PDT**, bukan fitur baru — lahir dari audit pemilik "report klien vs PDT, fitur serupa tapi double" (`docs/DECISIONS.md` Open `M14-VS-PDT-DUPLIKASI`). Rencana eksekusi: `docs/plan/PLAN_PORT_M14_KE_PDT.md`. **Status 2026-09-22 malam: Gelombang A/B/C/D/E selesai** (PR #494/#496/#497; audit R11/R11.3 #499; migrasi C-01 di live + D-00 #501; Gelombang D #502 — `client-portal.ts` GANTI SUMBER ke tabel PDT, tes R11.3, tes penjaga R11 tetap hijau; Gelombang E #503 + PR E-03 lanjutan — PDT satu-satunya penulis `clients.total_sales` (R7) dan `metric_entries`/ROAS Attainment (E-03), kedua penulis M14 dimatikan lewat flag, `docs/DECISIONS.md` `M20-R6-HEALTH-SCORE-SNAPSHOT-LAMA`/`M20-E03-ADS-METRIC-ENTRIES`). Gelombang F (Tokopedia + TikTok Ads Manager, R8/R9): **F-01/F-02/F-03 selesai — `M20-TTAM-SAMPLE` ditutup, nol blocker tersisa di Gelombang F.** F-02 (#505 — kolom `pdt_fact_ads.tujuan`, guardrail R9 ditegakkan di query, migrasi live di produksi, `docs/DECISIONS.md` `M20-F02-PDT-FACT-ADS-TUJUAN`). F-01 (2026-09-23 — modul parser `tt_shop_analytics_tokopedia`, `pdt_fact_shop_daily.kanal`, bagian laporan "Toko Tokopedia"; sample asli pemilik (Ultrasleep) diverifikasi, `PDT_PARSER_VERSI` 4→5, `docs/DECISIONS.md` `M20-R8-F-01-TOKOPEDIA`). F-03 (2026-09-23, SELESAI PENUH — KEEMPAT modul TTAM: `tt_ads_manager_videoviews`/`consideration`/`follows`/`showcase`; pemilik mengunggah sample asli keempat tipe sekaligus menyusul PR videoviews-only pertama, membuktikan `videoviews` butuh `anyOf` TIGA varian EN/EN/ID sekaligus — signature DIKOREKSI kedua kalinya; dua kuirk baru ditemukan+ditutup di keempatnya (baris "Total of N results" sintetis difilter, `Ad name` tidak unik per baris digabung-jumlah mencegah pelanggaran `uq_pdt_fact_ads`), `PDT_PARSER_VERSI` 6→7, `docs/DECISIONS.md` `M20-R9-F-03-EMPAT-TIPE`). **F-04/F-05 SELESAI 2026-09-23** — kolom `pdt_fact_ads.hasil` (migrasi `20261207010000`, `PDT_PARSER_VERSI` 7→8) mengisi `vv_*`/`fol_*`/`sc_atc`/`sc_cost_atc` + funnel puncak langkah `atc` dari KEEMPAT modul TTAM; sekalian menutup bug F-03 (`sc_impresi`/`sc_klik` DULU salah sumber GMV Max, dikoreksi ke `tt_ads_manager_showcase`); `bangunLaporanKelengkapan` tidak lagi menuduh "Ads Manager belum punya modul" untuk rung yang sudah terisi. **Gelombang F SELESAI PENUH** — `docs/DECISIONS.md` `M20-R9-F-04-TAHAP-FUNNEL`. Satu item terbuka SENGAJA di luar scope: rung funnel `impresi` ("Impresi produk toko") tetap `null` permanen, gap `pdt_fact_shop_daily` terpisah tidak terkait Ads Manager. **Gelombang G (pencabutan M14) SELESAI 2026-09-23** — rute/FE M14 dicabut (`ReportPanel.tsx`/`ShopeeReportForm.tsx`/`InsightEditor.tsx`/`lib/report.ts`, 10 rute backend, blok `wire.ts` terkait), `client_reports`/`packages/core/src/report/**`/`packages/domain/src/report.ts` sengaja dipertahankan (riwayat + pemanggil hidup di luar M14), kontrol `tahap_fokus` dipindah ke tabel Platform sebelum `ReportPanel.tsx` dihapus, `docs/DECISIONS.md` `M20-R9-GELOMBANG-G-SELESAI`. **Dengan ini seluruh plan M20 (Gelombang A→G) TUNTAS.** |
| 21 | `CDPS_Module21_Tugas_Grok_Bot.md` | **New — added 2026-11-09** (Tugas Grok Bot: penghubung task + chat CDPS ↔ Grok Bot MEA yang sudah ada — brief, catatan feedback draft → batch "Kirim feedback", hasil berversi; webhook routine masuk, MCP server 3 tool keluar; prefix `GBT`, mesin #37 `grok_task`). Plan v4 `docs/plan/PLAN_TUGAS_GROK_BOT.md`, keputusan `docs/decisions/2026-11-09-tugas-grok-bot.md`. Di balik flag `GROKBOT_ENABLED` (default mati); flag production menunggu PoC B1/B5. **Status: kode lengkap (PR berantai #569 dst. — lihat `docs/handoff/HANDOFF_GROK_BOT_SESI1.md`), flag MATI; retensi (K-4b/K-4c) belum dikodekan; production menunggu PoC B1/B5.** |
| 22 | `CDPS_Module22_Brand_Deck.md` | ⛔ **PENSIUN 2026-12-22, digantikan M23** (`docs/decisions/2026-12-22-pensiun-brand-deck.md`). Riwayat: **New — added 2026-11-26 (PRD disetujui 2026-11-26)** (Brand Analysis & Roadmap 90 Hari: deck 22 slide untuk klien premium yang dirakit otomatis dari PDT, Strategi, dan Plan; snapshot beku + narasi append-only + publikasi bermesin status `brand_deck`, prefix `BDK`, render HTML 16:9 dua mode `klien`/`internal`, jalur ke klien = PDF unduh). Audit `docs/brand-deck/AUDIT_FASE0.md`, keputusan `docs/decisions/2026-11-26-m22-k*.md` (K1–K19), OA-1..OA-10 `docs/decisions/2026-11-26-m22-oa-nilai-bawaan.md`. Menyentuh Strategi (K6 kompetitor, K17 enum hambatan) dan PDT (K13 opsi `tulisKuadran`) — penambahan disetujui. **Status: PRD disetujui; Fase 2 mesin murni `packages/core/src/branddeck/`.** |
| 23 | `CDPS_Module23_Master_Deck_AM.md` | **New — added 2026-12-18** (Master Deck AM: deck presentasi klien "3 in 1" Onboarding / Weekly / Monthly dengan bentuk baku tim Client Operation, 22 slide 16:9; isi awal dari Laporan PDT + Strategi, semua teks bisa disunting dengan status asal-usul per bidang, bidang tanpa sumber `[perlu data]`; prefix `MDK`, tanpa mesin status, riwayat append-only; mesin murni `packages/core/src/masterdeck/`; **bentuk Lite** 24 slide untuk pertemuan pertama klien paket Basic, §2A, `docs/decisions/2026-12-22-m23-master-deck-lite.md`). Keputusan `docs/decisions/2026-12-18-m23-master-deck-am.md`; menggantikan Brand Deck (M22) sejak 2026-12-22. **Status: dibangun atas permintaan pemilik 2026-12-18; rancangan & penerapan migrasi menunggu persetujuan pemilik.** |
| PX | `CDPS_ProductExchange_M1_M2.md` + `CDPS_ProductExchange_M3.md` | **New — added 2026-09-12, M3 ditambah 2026-09-15** (Product Exchange; bukan modul bernomor. PX-M2a mendarat 2026-09-12. **PX-M3-B mendarat 2026-09-15** — `px_sku_volume`/`px_sku_kategori`/`px_sku_eligibility`/`px_coverage_snapshot`/`px_coverage_push`, gerbang empat lapis, bridge coverage MCN, halaman Kandidat/Katalog PX — lihat `docs/DECISIONS.md` 2026-09-15 untuk deviasi PX-M3-01..08. **Aktivasi tick/hook DITUNDA** sampai PDT G1 `verified` di ≥10 klien, `docs/backlog/PX_M3_BACKLOG.md`. M3-A — sisi `mcnapp` — sesi terpisah, belum dikerjakan). |
| PDT | `CDPS_PDT_Pusat_Data_Toko.md` | **New — added 2026-09-12** (Pusat Data Toko; bukan modul bernomor, pola sama PX). Satu lapisan fakta yang menggantikan **empat** tool: AM Baseline (Riset Awal + Video Factory), AM Co-Pilot, Report Engine TikTok, Report Engine Shopee. 10 keputusan terkunci `PDT-15`…`PDT-27` (`docs/DECISIONS.md` 2026-09-12) + backlog gelombang G1–G5 di `docs/backlog/PDT_BACKLOG.md`. **Status: dokumen saja, nol migrasi** — G5 diblokir (P-02/P-03), 6 dari 11 asumsi masih menunggu manusia. |
| — | `CDPS_Build_Plan.md` (this file) | New |

*"Use your existing copy" = the file from the original batch is already final; no content changed, so no regenerated version is issued (avoids accidental drift). This manifest supersedes README v2's file list.*

**Remaining open items (do not block ticketing):** Phase 0 OA-6 CSAT capture (Phase 2); Module 12 Task-SLA-vs-Brief-SLA validation + revision-threshold retuning (post-live-data); Ads benchmark numbers (operational data entry, Phase 0 OA-5); detailed Portal security spec (write before Wave 3, minimums already in Phase 0 v2 §11); `mea-client-reporting` embeddability check (before Wave 3); data-migration spec (write during Wave 1, §6 risk R4).

---

## 2. Technical shape (recommendation to validate with head dev)

1. **Modular monolith, one Golang service** — module boundaries as Go packages mirroring the PRD modules, one MySQL schema. With 100+ internal users and 500+ clients, microservices add operational cost with zero benefit at this scale. Split later only if a hotspot proves it.
2. **Two frontends, one design system:** internal app (React/Next — workspaces, boards, dashboards) and the external Client Portal (separate Next app or isolated route-group with its **own auth realm** — never shares session infrastructure with internal, per Phase 0 v2 §11).
3. **Core engines built once in Sprint 0, reused by every module** (this is where the PRD's consistency pays off):
   - **Status-machine engine** — declarative transition tables per entity, server-side blocking, BI `[...]` messages, actor+timestamp on every transition.
   - **Immutable audit log** — append-only (before→after, actor, timestamp); notifications derive from it.
   - **ID generator** — `PREFIX-YYYYMM-NNNN`, issued only after mandatory-field validation passes.
   - **Permission layer** — Phase 0 Role Matrix + role-mapping table from HRIS sync.
   - **In-app notification center** — event catalog per Phase 0 v2 §9.
   - **Derived-field recompute** — event-driven (on transition/entity change) for rollups; cron only for monthly snapshots (M13/M14) and reminder schedules.
4. **HRIS side-work (parallel, small):** `GET /employees` only — no auth/token endpoint (CDPS auth is local). This is the only external blocker for Sprint 0 — schedule it with the HRIS maintainer first.

---

## 3. Sprint 0 — Foundation (Epic P0)

**Goal:** a running skeleton where a synced HRIS employee can log in, has a mapped CDPS role, and every core engine works on a dummy entity.

1. Repo, CI/CD, environments (dev/staging/prod), seed script with the Alpha Digital worked-example data (Phase 0 OA-14) as permanent test fixtures.
2. HRIS integration: employee sync + role-mapping admin UI + deactivation propagation (Phase 0 v2 §8); local auth (login, change-password, admin password reset) built in CDPS.
3. Core engines (§2.3 above), each with unit tests: illegal-transition blocking, history immutability, permission denial, ID-after-validation.
4. Master Service List admin (Phase 0 v2 §10) — needed before Module 0 can compute anything.
5. Notification center shell + event registration API.

**Exit criteria:** login via local CDPS credentials works; deactivating a test employee in HRIS kills CDPS access; a dummy entity demonstrates blocked transitions with BI messages and a complete audit trail.

---

## 4. Delivery waves

### Wave 1 — Money path (Epics: M0, M1, M4, M5)
Lead → close → payment gate. Everything downstream depends on this.

- **M0 Sales:** registration/dedup, Qualified form (incl. the 5 new fields), auto Estimasi Nilai & Komisi from Master Service List, negotiation + superior approval + versioning, closing (allocation ≤5, Σ=100%, Commission & Payment PIC), Client/Transaction/Service ID generation.
- **M1 Leads Database:** central LEAD registry, bulk import, dedup decision table, Pool vs Scouted, competitive claim + win resolution, Last-Touch Campaign field, bad-lead evaluation.
- **M4 Client Record (v2):** provenance inheritance, lock matrix server-side, Void Service + cascade, payment-intent handoff, new OD-1 fields.
- **M5 Admin & Finance:** Transaction + `INST-…` schedule, 4 schemes, verification, routing gate (first confirmed payment releases to Account), reminder dashboard + dual-audience reminders (OD-3), contract 7-day flag.
- **Migration:** import existing leads/clients from spreadsheets through M1's dedup engine (spec written during this wave — see R4).

**Exit criteria (UAT with Sales + Finance pilot):** one real deal runs end-to-end — registered → qualified → negotiated (with a real superior approval) → closed → IDs generated → Termin schedule created → Finance verifies → client routes to Account queue; commission math independently spot-checked against the Master Service List.

### Wave 2 — Delivery engine (Epics: M6, M7, M8, M9, M10, M12)
- **M6 Account & Service:** AM assignment (manual SPV), Strategy & Plan gate, Service→Brief fan-out, Brief Kanban, complaint door (AM/WhatsApp + Sales source), revision routing.
- **Riset Awal Baseline Engine + M6B Route Surface + Brief inherit (RAB-01…RAB-20, `docs/backlog/RISET_AWAL_BASELINE_BACKLOG.md`)** — sits inside M6 / this wave (no wave shifted). Three clusters: **(a) Riset Awal baseline** — 4 baseline tables (`riset_awal_analisa`, `riset_awal_sumber_berkas`, `interview_riset_awal_isian`, `riset_awal_benchmark`), TikTok-Shop export analysis engine (registry adapter so a Shopee engine = plug an adapter), per-figure usulan→konfirmasi, Skor Kondisi Toko, prerequisite gate (`assertRisetAwalGate` blocks starting an interview until active-platform baselines exist); baseline then flows into Strategi Section B (`getBaselinePrefill`) — this is the pipeline that finally *satisfies* M6A Rule 5. **(b) M6B route surface** — `plan_row` write path (`createPlanRow`) + 11 M6B routes wired to `apps/api`, `route-parity` `KNOWN_GAPS` kept empty. **(c) Brief inherit (RAB-16/17)** — "satu klik, warisi semua": an `Aktif` Plan period inherits one Brief per qualifying `plan_row` to its PIC division (`inheritBriefsFromPlan`), AM fills only due date + priority; the manual STR- path stays served. **Corrects five PRD points (RAB-19) — see M6A D5/D18/OA-9/Rule 5 + M6B_Plan P3, `docs/DECISIONS.md` 2026-08-18.** New module PRD written: `docs/prd/CDPS_Module6_Interview.md` (RAB-18, the drift root).
- **M6D Rekap Hasil Mingguan (Weekly Result Update)** — built **at the end of this wave, after M7/M8/M9/M10 expose their metrics** (same dependency shape as M6B P-E auto metrics). Auto-generated weekly per active client; consolidates per-division production (Creative # video, KOL # creator, Live Stream # live) and movement metrics (total view, GMV, CTR, CVR, ROAS) from the owning modules, manual fallback where the system owns nothing. Rolls up into the monthly M6B P-E realisasi — never replaces it (single-source GMV guardrail). Covers **all active clients incl. Direct/`Tanpa Plan`**, closing the gap that non-plan services have no periodic results record. State machine #18; catalog v3 (+3 events). **Feeds the Client Health Report view (M13 §8 amendment) as its progress/results/complaint summary — view only, the Health Score's 7 components and weights are untouched.** Owner request, `docs/DECISIONS.md` 2026-08-12.
- **M12 Task Execution** built **early in this wave**, not last — M7/M8/M9 all plug into its canonical machine, turnaround/speed/revision computation, `[Blocked]` SPV-only permission, block-request queue.
- **M7 Creative** (Asset fan-out, revision loop, Daily Output), **M8 Ads** (Ad Campaign/Metric Entry/Optimization Log, Creative-asset launch guardrail, attribution feedback), **M9 KOL** (Booking lifecycle, QC/escalation, Creator Payment Request → Finance), **M10 Live Stream** (vendor tracker, reconciliation, GMV confidence tier).

**Exit criteria:** Alpha-Digital-style client runs a full delivery cycle: Service → Briefs across ≥2 divisions → Tasks with live Speed Scores → one revision loop → one blocked interval excluded from turnaround → live-stream session reconciled. **Riset-awal path proven:** a client's Riset Awal is completed (active-platform baselines entered, each figure AM-confirmed, Skor Kondisi Toko computed) → the interview cannot start until that gate passes → the baseline flows into Strategi Section B → an `Aktif` Plan period inherits Briefs one-click to PIC divisions, with the manual STR- path still available.

### Wave 3 — Attribution, visibility & scoring (Epics: M2, M3, M11, M13, M14, M15)
- **M2 Marketing + M3 Campaign:** performance records, CPL/CPRL/ROAS/Collected-ROAS, campaign lifecycle, last-touch vs origin attribution.
- **M11 Unified Board:** universal-column mapping, Dependency entity (circular check), My Tasks.
- **M13 Client Health:** monthly snapshot job, weight redistribution, ROAS toggle, band-drop flags.
- **M14 Team Performance:** KPI profiles per role (admin-configurable weights), Client-Outcome Modifier, monthly snapshots.
- **M15 Portals:** Team Portal (aggregation + block-approval queue + Management Dashboard) and **Client Portal last** — after the detailed security spec (Phase 0 v2 §11) and the `mea-client-reporting` embeddability check are done.

**Exit criteria:** management can open one dashboard and see every client's Health band; a staff member sees their monthly score with full breakdown; one pilot client logs into the Portal.

---

## 5. Cross-cutting Definition of Done (every epic)

1. All validation **server-side**; every blocked action shows its specified BI `[...]` message.
2. Permission matrix tests per role per endpoint (incl. layered OD/Director roles).
3. History immutability proven by test (no update/delete path on transition logs).
4. Derived fields recomputable from the timestamp log (Module 12 §5.2 principle applies system-wide).
5. Seed/worked-example data (Alpha Digital et al.) passes as an automated end-to-end fixture.
6. Notification events registered per the Phase 0 v2 §9 catalog.
7. IDR formatting `Rp. X.XXX.XXX,00`; IDs `PREFIX-YYYYMM-NNNN`.

---

## 6. Risks & dependencies

| # | Risk / dependency | Mitigation |
|---|---|---|
| R1 | **HRIS endpoint not ready** → Sprint 0 blocked | Schedule the endpoint with the HRIS maintainer **this week**; it's small (read-only employees). Fallback: temporary CSV employee import behind the same sync interface, swapped later without touching consumers. |
| R2 | `mea-client-reporting` not embeddable | Check before Wave 3 starts (one afternoon). Fallback: Module 15 renders a link-out for v1 — the PRD's embed decision degrades gracefully. |
| R3 | Master Service List data quality (prices/commission rules) | Sales Head compiles & validates the list during Sprint 0 — it's a data task, not a dev task; commission correctness in Wave 1 UAT depends on it. |
| R4 | Spreadsheet data migration messier than expected | Write the migration spec during Wave 1 (owner: 1 dev + 1 ops PIC per division); everything imports through M1's dedup engine — never direct DB inserts. |
| R5 | Scope creep across 16 epics | Wave gates: no Wave-2 tickets started before Wave-1 exit criteria pass UAT. Changes to confirmed PRD decisions go through Nerissa + decision log only. |
| R6 | Benchmark/target data (ROAS targets, period targets for M14) missing at Wave 3 | Operational data entry (Phase 0 OA-5) — assign to SPV Ads + OD during Wave 2 so Wave 3 scoring lands with real targets, not placeholders. |

---

## 7. Estimation & governance — needs one input from you

Durations are deliberately **not** attached to waves yet, because they depend on one number I don't have: **how many devs (BE/FE) are allocated, and are they full-time on CDPS?** Relative sizing for planning:

- Sprint 0 ≈ the foundation of everything — do not compress it.
- Wave 1 ≈ comparable effort to Sprint 0 + Wave 1 being the two largest blocks (state machines + money correctness).
- Wave 2 ≈ largest ticket count, but highly repetitive once M12's engine exists (M7/M8/M9 are variations on one pattern).
- Wave 3 ≈ mostly read/aggregate layers + two batch jobs; Client Portal is the only genuinely new surface.

**Governance:** weekly build review (Nerissa + head dev): wave burndown, blockers, any PRD-decision change requests → decision log. UAT sign-off per wave by the pilot division's Lead + Nerissa.

---

## 8. Immediate next steps (this week)

1. **Nerissa → HRIS maintainer:** request the endpoint (Phase 0 v2 §8) — this is the critical path.
2. **Nerissa → head dev:** hand over this package (manifest §1); ask for (a) validation of the modular-monolith recommendation, (b) dev headcount for CDPS → converts §7 sizing into a dated timeline.
3. **Sales Head:** start compiling the Master Service List (name, standard price, commission rule) — deadline: end of Sprint 0.
4. **Head dev:** ticket Phase 0 + Module 0 first (System Requirements → data-model tickets; Rules → validation tickets; Flow → UI/workflow tickets).
