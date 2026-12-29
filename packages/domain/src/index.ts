/**
 * @cdps/domain — CDPS domain services on top of @cdps/core (engines) and
 * @cdps/db (client + executors). Ported from Go's `internal/*` module packages.
 *
 * - employees: HRIS employee importer (sync + credential provisioning + GoTrue
 *   link), behind an EmployeeSource port (CSV fallback). Fase 1 langkah 3 / OQ-4.
 * - demo: the Sprint 0 demo-task service (S0-12) — the reference vertical that
 *   composes ident/sm_transition/notify/audit in one transaction. Fase 1 langkah 4.
 * - leads: M1 registration door (+ M0 §3) — the money-path entry point, minting
 *   the central LEAD record and the salesperson's PRSP attempt with dedup v2.
 * - sales: M0 Qualified stage — Contacted progression, the MSL v2 pricing
 *   calculator + commission quote, and the Qualified Lead Form submit.
 * - activity: the prospect activity log (ACT-) — Follow Up / Jadwal Meeting /
 *   Online Meeting / Visit recorded from `Qualified` until closing, with the
 *   derived effort rollups. Append-only; NOT a lifecycle (deviasi PRD, keputusan
 *   pemilik 2026-08-06).
 * - msl: Master Service List admin (S0-09) — Sales-owned catalog with immutable
 *   versions, plus the canonical MSL read (effectiveAt) consumed by `sales`.
 * - directory: the assignable-employee READ behind every "who does this?" picker
 *   (AM assignment, Brief/Task/Asset PIC, Booking Coordinator). Read-only, and
 *   its predicate mirrors the assignment validators so what is offered is what is
 *   accepted.
 * - audit: the cross-module audit-trail READ (GET /audit) the entity-history
 *   panels use. Read-only by construction; writes stay in @cdps/core audit.
 * - engine: transition-engine introspection (`allowedTransitions`) over `sm_edges`
 *   — what the detail views need to decide which action buttons exist. Read-only
 *   by construction; enforcement stays in the SQL `sm_transition`.
 * - finance: M5 Admin & Finance — payment verification + routing gate + the
 *   derived Amount Verified / commission-achievement read-models (M0 §5 / M5).
 * - client: M4 Client Record — the §4 lock matrix (server-side edit gate over the
 *   born Client Record) + the shared Client Record read.
 * - account: M6 Account & Service — client intake & AM assignment (§3), Strategy
 *   & Plan (§4, the plan-gated path), Brief breakdown/dispatch/review (§5–§7),
 *   and Complaint door #2 (§8).
 * - task: M12 Task Execution — the division-side brief_task edges (start/submit/
 *   rework/block/resume), PIC + SLA assignment, the block-request queue, the
 *   recompute-from-log Task metrics (turnaround / speed score), and the Brief→Asset
 *   roll-up. Serves the Brief-as-task and Creative Asset sources (Booking with M9).
 * - creative: M7 Creative — the Asset (AST-) entity: incremental Brief breakdown,
 *   the AM-side per-Asset review edges (§4 Flow 3 / §6), Hours Logged (§5), and the
 *   Asset reads. Execution edges + roll-up live in `task`.
 * - ads: M8 Ads — the Ad Campaign (ADC-): creation, the [Paused]/[Active]/[Ended]
 *   lifecycle with the launch dependency, Creative-Asset linkage, the Optimization
 *   Log (+ budget sign-off / creative swap), periodic Metric Entries with derived
 *   Total Spend / GMV / ROAS + Attributed-GMV feedback to Creative, and the setup
 *   Brief submit guard (§4 Rule 3) that `task` calls.
 * - kol: M9 KOL — the Creator Booking (BKG-): creation, the native 8-state
 *   lifecycle incl. KOL-side QC + escalate/drop, coordinator/SLA/hours, the
 *   Brief↔Booking roll-up, the Creator Payment Request (Finance-executed), the
 *   compiled Creator List, Attributed GMV, and §11-mapped Speed Score via
 *   task.computeMetrics.
 * - livestream: M10 Live Stream — the Live Stream Session (LSS-) vendor tracker:
 *   AM-owned request/result lifecycle over an off-machine [Dispatched to Vendor]
 *   Brief, requested-vs-actual reconciliation, and the off-machine Brief roll-up.
 * - campaign: M3 Campaign — the acquisition Campaign (CMP-): create (born Draft),
 *   the Draft→Active⇄Paused→Closed→Archived machine (Closed stamps end_date),
 *   ownership reassign (Marketing lead/Director), §5-scoped Get/List, and the
 *   read-only linkage rollups (leads/real-leads/clients-won/total-value-won).
 * - marketing: M2 Marketing — the Marketing Performance Record (1:1 Campaign, budget
 *   input) + the read-only Auto-Metrics Engine (Lead-by-Dashboard/Real/Quality,
 *   Attributed Sales last-touch, CPL/CPRL/ROAS, Collected-ROAS, junk breakdown) and
 *   the Lead/Staff dashboard split. Reuses `campaign` for the §5 gate + Online/Offline.
 * - vendor: M6A §7/D19 — the VND- entity. Live Stream is vendor mode (D15/Rule 18),
 *   so E-8 and F-4 need a vendor record before Section E can exist at all. Shared
 *   master data: Account lead/Director write, everyone reads, status via sm_transition.
 * - strategi: M6A — the STRG- entity + its child tables + machine #15. The record
 *   the Section A→J form is built on: versions are rows (Rule 13), the baseline is
 *   rows per (channel, month) not fixed columns (D11), and the submit gate is the
 *   PRD's own rules (3/5/8/9/17). Does NOT yet unlock Brief dispatch — that gate
 *   still reads the old M6 §4 entity until the form swap (A-05…A-09).
 * - notification: the in-app inbox (Phase 0 v2 §9) — the READ + mark-as-read side of
 *   the FROZEN 15-event catalog. Emission stays in @cdps/core `emit()`/`notify_emit`;
 *   there is no delete path here, by house rule §8.
 *

 * An @cdps/api route handler is a thin shell: resolve the actor from the JWT
 * app_metadata claim, validate inputs, then call one of these functions.
 */

export * as auth from './auth';
export * as employees from './employees';
export * as admin from './admin';
export * as leadteam from './leadteam';
export * as directory from './directory';
export * as demo from './demo';
export * as leads from './leads';
export * as sales from './sales';
export * as activity from './activity';
export * as msl from './msl';
export * as finance from './finance';
export * as client from './client';
export * as account from './account';
export * as plangate from './plangate';
export * as contract from './contract';
export * as vendor from './vendor';
export * as clientPortalAuth from './client-portal-auth';
export * as strategi from './strategi';
export * as interview from './interview';
export * as interviewTemplate from './interview-template';
export * as risetAwal from './riset-awal';
export * as plan from './plan';
export * as briefInherit from './brief-inherit';
export * as recap from './recap';
export * as report from './report';
// Gelombang C — Showcase Klien Terbaik + ledger izin pitch (C-1/C-3/C-5).
// Berdiri sendiri, TIDAK bagian dari `report`: modul ini adalah satu-satunya
// tempat divisi Sales boleh menyentuh data klien, dan menumpangkannya ke
// `report` akan membuat pelebaran itu terjadi karena pemakaian ulang.
export * as showcase from './showcase';
export * as task from './task';
export * as creative from './creative';
export * as creativeQc from './creative-qc';
export * as creativeTahap from './creative-tahap';
export * as ads from './ads';
export * as kol from './kol';
export * as performance from './performance';
export * as health from './health';
export * as milestone from './milestone';
// Penugasan Internal — a SECOND, standalone task entity. Deliberately not part
// of `task` (M12), whose Task is frozen to Asset | Booking | Brief-as-task.
export * as internaltask from './internaltask';
// M21 Tugas Grok Bot — penghubung task + chat ke Grok Bot MEA (GBT-, mesin #37).
export * as grokbot from './grokbot';
export * as board from './board';
export * as livestream from './livestream';
export * as campaign from './campaign';
export * as marketing from './marketing';
export * as portal from './portal';
// Client Portal (M15-C2) — the EXTERNAL realm's read-model. Deliberately NOT
// part of `portal` (the internal Team Portal) and deliberately not built from
// its queries: spec §6.1 requires a strict allow-list of its own, "never a
// permission-trimmed copy of Module 11". `clientPortalAuth` above is the
// account half (login/provisioning); this is the data half.
export * as clientPortal from './client-portal';
// Gelombang 3 (SKU Screener, SC-08) — Modul A/B/C/D domain layer over the
// schema-only migration 20260908050000. See skuscreener.ts's file header.
export * as skuscreener from './skuscreener';
// Gelombang 4 (TikTok Ads Scanner, AS-01..AS-04) — domain layer over migration
// 20260910010000 (`adsscanner_run`, `adsscanner_benchmark`). Internal Ads tool:
// deliberately no Client Portal surface — see adsscanner.ts's file header.
export * as adsscanner from './adsscanner';
// Riset (SCR-/ASR-) → form Buat Kampanye, 2026-12-23.
export * as adsriset from './adsriset';
export * as notification from './notification';
export * as audit from './audit';
export * as engine from './engine';
// M16 (Akun A "Tahapan & Metrik") — mesin tahapan produksi per Brief + lead time.
export * as stage from './stage';
export * as briefIntake from './brief-intake';
export * as clientLog from './client-log';
export * as leadtime from './leadtime';
// Permintaan (REQ-, M16 §5.5) — a SECOND, standalone client-linked request
// entity. Deliberately not `internaltask` (which is sengaja WITHOUT client_id)
// nor `task` M12 (not a deliverable an AM reviews).
export * as req from './req';
// Kinerja Sales (M0 §7.1) — Sales analytics dashboard + OKR. New file (not an
// addition to `sales.ts`), pure read-model over the existing money-path tables
// + `sales_targets` (new, natural key). See RENCANA_KINERJA_SALES.md.
export * as salesperf from './salesperf';
// Adopsi Sistem (pemilik 2026-09-10, Bagian 1) — seberapa jauh tim benar-benar
// memakai CDPS: jam/sesi/page-view per anggota per bulan + cakupan fitur
// perannya. Berkas BARU dan jaraknya dari `performance.ts` DISENGAJA: pemilik
// menyatakan ini "indikator adaptasi, BUKAN komponen reward", jadi modul ini
// mengembalikan angka mentah dan nol sambungan ke penilaian mana pun.
export * as adopsi from './adopsi';
// R-03 (Kinerja Sales) — renewal/cross-sell request on an EXISTING client.
// Parallel to `sales.ts`'s attempt-anchored negotiation/closing, not a reuse
// of it (nol LEAD-/PRSP- palsu). See renewal.ts's header + STATE_MACHINES §20.
export * as renewal from './renewal';
// Payment History per klien (Yulianti 2026-11-25) — riwayat turunan + refund/alih jasa (PAD-).
export * as paymenthistory from './paymenthistory';
// Refund layanan (Yulianti 2026-12-06): RFD- Delivery Klien → Antrean Refund
// Finance → Payment History (PAD- refund) + [Cancelled — Service Refunded].
export * as refund from './refund';
// D-3 (Gelombang D) — kunci tutup buku per bulan: angka beku BERVERSI, dua
// gerbang peran yang sengaja asimetris (menutup = Finance lead ATAU Director,
// membuka = Director SAJA), dan jurnal koreksi sebagai satu-satunya jalan sah
// memperbaiki bulan yang sudah dikunci. Juga pemanggil PERTAMA mesin accrual
// `@cdps/core`. Penegakannya ada di DB (20260925010000..40000), bukan di sini.
export * as tutupbuku from './tutupbuku';
// M18 — Store Operation: baris SKU (`SKU-`) sebagai unit kerja divisi. DUA
// penulis pada satu baris (AM menulis cakupan + target, Store Operation menulis
// hasil lalu dampak), dan dindingnya di DB — modul ini hanya wajib
// mendeklarasikan sisinya. Rollup Brief-nya tinggal di `task.ts` bersama
// saudara Creative/KOL-nya. Lihat `docs/prd/CDPS_Module18_Store_Ops.md`.
export * as storeops from './storeops';
// M19 — Creative Daily Ops: slot produksi harian (`SLOT-`), ketidaktersediaan
// PIC, dan angka penyelesaian hari-sama. NOL mesin status (PRD Rule 1/D1) dan
// NOL jalur ke Modul 14 (D5) — dua-duanya dengan sengaja.
export * as dailyops from './dailyops';
// M19 separuh kedua — `SMO & Content Strategist` (`SCS-`), mesin #34. Entitas
// SENDIRI dan bukan Task M12 (§2 Rule 1 membekukan Task sebagai turunan
// Klien→Service→Brief, dan baris "all client" tidak punya klien), TAPI dengan
// kosakata state IDENTIK `brief_task` supaya `task.computeMetrics()` dipakai
// ulang — nol definisi kedua Speed Score. Ketokan `M19-SCS-ENGINE` opsi (b).
export * as scs from './scs';
// Bridge MSDPS→CDPS Fase 1 — inbox order eksternal (`ORD-`) dari MEAGO!/MCN
// MEA (repo terpisah `MEAgrup/MEAGO_MSDPS`). BUKAN modul PRD (otoritasnya
// `docs/DECISIONS.md` 2026-09-10, preseden `TSK-` "di luar 18 PRD") dan
// implementasi PARALEL yang disengaja terhadap `sales.close()` — bukan
// reuse — preseden `renewal.ts`. Lihat header `bridge.ts` untuk amandemen
// D5/§4.3 terhadap rencana bridging asli.
export * as bridge from './bridge';
// WEBSITE-LEAD — lead form website (WordPress `mea-leads`, kontrak
// `mea.website_lead.v1`) masuk Pool lewat pintu import Marketing yang sama
// (`leads.poolIntake`). Otoritas: docs/DECISIONS.md 2026-10-27.
export * as websiteLead from './website-lead';
// PX-M2a — Shop ID Gate & Eligibility Policy (Product Exchange, sisi MEA
// Agency). Modul consent PRD asli (`px_consents`) DIHAPUS oleh ketokan
// pemilik 2026-09-12 — `client_platforms.shop_id` adalah gerbangnya sekarang.
// `px_eligibility_policy` Director-only, append-only, preseden
// `adsscanner_benchmark`. Pembaca kelayakan SKU (Flow D PRD) lahir di PX-M2b
// bersama M3 (`px_sku`). Lihat `docs/DECISIONS.md` 2026-09-12.
export * as productexchange from './productexchange';
// PDT (Pusat Data Toko), G1-01..09 — satu lapisan fakta yang menggantikan AM
// Baseline/AM Co-Pilot/Report Engine TikTok/Report Engine Shopee (PDT-17
// strangler). `pdt.ts` sampai G1-08 hanya predikat izin (nol pemanggil nyata);
// G1-09 (`previewUploadBatch`) adalah pemanggil PERTAMA yang menyambungkan
// `@cdps/core` `pdt` (deteksi/identitas/rekonsiliasi/parsestatus, murni) ke
// baris `client_platforms`/`clients` sungguhan. Lihat `docs/prd/CDPS_PDT_Pusat_Data_Toko.md`.
export * as pdt from './pdt';
// G3-01 — pembaca fakta bersama per client_platform_id+periode (Rule 33 provenance),
// dipakai ulang oleh G3-02..G3-06. Modul terpisah dari `pdt.ts` per catatan backlog
// (`docs/backlog/PDT_BACKLOG.md` §3): bukan perluasan `strategi.ts`.
export * as pdtPrefill from './pdt-prefill';
// PDT-WAJIB-STRG (2026-12-23) — Laporan PDT wajib untuk layanan ber-STRG; juga gerbang
// tutup layanan di `client.ts`.
export * as pdtWajib from './pdt-wajib';
// G4-03 Tahap 1 — mesin verdict Shopee (Rule 26-32, Flow C), dipanggil `pdt.ts`
// commitUploadBatch/reparsePdtBatch di dalam transaksi yang sama saat batch
// verified. Modul terpisah (pola sama pdt-prefill) — bukan perluasan pdt.ts.
export * as pdtVerdict from './pdt-verdict';
// F-6 (feedback lapangan 2026-09-14) — Daily Activity (DACT-): log aktivitas
// harian karyawan (keluaran kerja, bukan absensi), nyambung M14 Team
// Performance. Lihat docs/DECISIONS.md 2026-09-14 (F-6).
export * as dailyactivity from './dailyactivity';
// Draft Kontrak (SPK) Otomatis (Yohan 2026-12-15) — Data Kontrak per attempt →
// draft SPK dari template `docs/legal/templates/`, mesin #42 `kontrak_draft`.
export * as kontrak from './kontrak';
// M23 Master Deck AM (docs/prd/CDPS_Module23_Master_Deck_AM.md) — deck Onboarding /
// Weekly / Monthly per toko: isi awal dari Laporan PDT + Strategi, semua teks
// bisa disunting, riwayat append-only. Tanpa mesin status.
export * as masterdeck from './masterdeck';
// Monitoring Laporan Klien (2026-12-29) — rekap baca-saja Laporan PDT terbit + Master Deck per toko.
export * as monitoringLaporan from './monitoring-laporan';
