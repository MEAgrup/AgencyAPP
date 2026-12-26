/**
 * In-app notification center — TypeScript catalog + wrapper over the SQL
 * function `notify_emit` (migration 20260723055732_statemachine.sql).
 *
 * Ported from archive/backend-go/internal/core/notification. The event catalog is FROZEN,
 * and since O55 (DECISIONS 2026-08-07) "frozen" means VERSIONED rather than
 * "pinned to a literal": every event belongs to a catalog version, each version
 * is a registered row in `notif_catalog_versions`, and the invariant asserts the
 * catalog against that registry instead of against a hard-coded count. Adding an
 * event without registering it still fails; adding one together with its version
 * row is a visible amendment. v1 rows are frozen structurally (DB trigger).
 * The recipient resolution + per-recipient INSERT happen in `notify_emit`,
 * called inside the SAME transaction as the triggering change (atomic, never
 * best-effort). Notifications are never deletable (BEFORE DELETE trigger); the
 * only mutation is mark-as-read via `mark_notification_read`.
 */

/** How an event's recipients are resolved (mirror of the Go resolvers). */
/**
 * `leads*` = atasan divisi: SPV divisi (termasuk yang merangkap), Lead yang
 * timnya memuat aktor/penerima eksplisit, dan jabatan ber-level lead —
 * `private.atasan_divisi`, dipakai `notify_emit` (keputusan 2026-12-25).
 */
export type Resolver = 'explicit' | 'leadsOfDivision' | 'explicitOrLeads';

/**
 * The cataloged event types (stable identifiers). v1 values mirror the Go
 * `EventType` string constants verbatim; v2 values are written exactly as the
 * M6A/6B/6C PRDs spell them (`strategi_diajukan`, not `m6a.strategi.diajukan`).
 * The convention break is deliberate — the PRD wrote those identifiers, and
 * re-coining them would be the rename the house rules forbid.
 */
export const EVENTS = {
  NegotiationPendingApproval: 'm0.negotiation.pending_approval', // -> Sales Head/SPV
  NegotiationDecision: 'm0.negotiation.decision', // -> Salesperson
  // R-03 (Kinerja Sales) — renewal/cross-sell, same shape as the two above.
  RenewalPendingApproval: 'm0.renewal.pending_approval', // -> Sales Head/SPV
  RenewalDecision: 'm0.renewal.decision', // -> the proposer
  InstallmentDue: 'm0m5.installment.due', // -> Sales PIC + Finance
  ContractNotReceived: 'm5.contract.not_received', // -> Finance + SPV
  ComplaintLogged: 'm6.complaint.logged', // -> AM + SPV Account
  KOLQCFailedOrEscalated: 'm9.kol.qc_failed_or_escalated', // -> KOL Lead
  SessionDiscrepancyFlagged: 'm10.session.discrepancy_flagged', // -> SPV Account
  DependencySatisfied: 'm11.dependency.satisfied', // -> Target Brief PIC
  BlockRequestSubmitted: 'm12.block_request.submitted', // -> SPV/Lead
  BlockRequestDecided: 'm12.block_request.decided', // -> Requester
  RevisionCountFlag: 'm12.revision_count.flag', // -> Team Leader/SPV
  ClientBandDrop: 'm13.client.band_drop', // -> SPV
  PerformancePublished: 'm14.performance.published', // -> Each staff
  LeadCoPursuit: 'm1.lead.co_pursuit', // -> co-pursuit owners + registrant
  HoursLoggedReminder: 'm7.hours_logged.reminder', // -> Asset's assigned PIC
  // Lead-delete approval (owner decision 2026-07-29, DECISIONS.md). The two
  // entries below are the ONLY additions past the Go catalog: the ACC flow
  // cannot function if the Head is never told a request is waiting.
  LeadDeleteRequested: 'm1.lead.delete_requested', // -> Head of the lead's origin division
  LeadDeleteDecided: 'm1.lead.delete_decided', // -> Requester


  // ----- catalog v2 (O55) — 4 Strategi (M6A §7 D12) -----
  StrategiDiajukan: 'strategi_diajukan', // -> SPV / Head of Account
  StrategiDisetujui: 'strategi_disetujui', // -> AM + execution division leads + Finance
  StrategiDikembalikan: 'strategi_dikembalikan', // -> AM
  StrategiRevisiDisarankan: 'strategi_revisi_disarankan', // -> AM + SPV
  // ----- catalog v2 — 6 Plan (M6B §9) -----
  PlanPeriodeAktif: 'plan_periode_aktif', // -> AM + division leads with rows
  PlanTargetDiturunkan: 'plan_target_diturunkan', // -> SPV
  PlanBarisBelumDieksekusi: 'plan_baris_belum_dieksekusi', // -> AM + SPV
  PlanKeberatanKapasitas: 'plan_keberatan_kapasitas', // -> AM + SPV
  PlanRealisasiBelumLengkap: 'plan_realisasi_belum_lengkap', // -> AM + SPV
  PlanPeriodeDitutup: 'plan_periode_ditutup', // -> AM + SPV + Finance
  // ----- catalog v2 — 3 Gate (M6C §10) -----
  GateOverrideDicatat: 'gate_override_dicatat', // -> SPV
  PlanSekarangDisarankan: 'plan_sekarang_disarankan', // -> AM + SPV
  GateDeeskalasiDiminta: 'gate_deeskalasi_diminta', // -> SPV
  // ----- catalog v2 — 1 Account (O53) -----
  ClientAssigned: 'm6.client.assigned', // -> the assigned AM
  // ----- catalog v3 (M5-OA-7) — 2 Finance -----
  // Owner decision 2026-08-04: SPV/Head Finance may only REQUEST a
  // payment-scheme change, so the Director has to be told one is waiting, and
  // the requester has to be told how it was decided. A SEPARATE version from
  // v2: v2 is the M6A/6B/6C amendment, and folding a Finance event into it
  // would misdescribe what that amendment was.
  TransactionChangeRequested: 'm5.transaction.change_requested', // -> Directors
  TransactionChangeDecided: 'm5.transaction.change_decided', // -> Requester
  // ----- catalog v4 (A-08) — 1 Strategi -----
  // M6A §4 marks D-7 `O (notif SPV + Head of Sales)`, but §7 D12 lists only the
  // four `strategi_*` events and none of them is a target challenge. The PRD
  // contradicting itself is not a licence to pick silently, so §4 is built (the
  // PRD wins) through the mechanism O55 exists for: its own version row.
  // The identifier is DOTTED, unlike the four PRD-named ones — the v2 naming
  // rule says the plain style is used precisely because the PRD wrote it that
  // way. The PRD never wrote this one, so it follows the house convention,
  // exactly like `m6.client.assigned` (O53).
  StrategiSanggahanTarget: 'm6a.strategi.sanggahan_target', // -> SPV Account + Head of Sales

  // ----- catalog v5 (Interview / Kelola Klien tab 1) — 9 events -----
  // Names verbatim from the Interview spec's notification table. All advisory:
  // `kualifikasi_tidak_siap` is INFORMATIONAL and blocks nothing (the verdict
  // never gates). Dotted `mN` convention is NOT used because — like the v2
  // `strategi_*` names — the spec spelled these identifiers itself.
  InterviewDijadwalkan: 'interview_dijadwalkan', // -> AM + SPV
  InterviewPengingat: 'interview_pengingat', // -> AM (H-1 08:00, H-day 07:00 WIB)
  InterviewTerlewat: 'interview_terlewat', // -> AM, then SPV escalation at 7
  InterviewButuhDataKlien: 'interview_butuh_data_klien', // -> AM (3-day nudge, max 5)
  InterviewDiajukanDenganKekosongan: 'interview_diajukan_dengan_kekosongan', // -> SPV (approval)
  InterviewSelesai: 'interview_selesai', // -> AM + SPV + Head of Account
  KualifikasiTidakSiap: 'kualifikasi_tidak_siap', // -> SPV + Head of Account (info only)
  KualifikasiTurun: 'kualifikasi_turun', // -> SPV + Head of Account
  InterviewVersiBaru: 'interview_versi_baru', // -> AM + SPV

  // ----- catalog v6 (Interview bagian 2 — eskalasi prasyarat) — 1 event -----
  // Owner decision 2026-08-11: an AM with >= 2 hanging `bersyarat` prerequisites
  // (unfinished, past the 7-day mark) escalates to the AM's superiors. Its own
  // version (O55) — v5 was the Interview surface; this is the escalation the
  // owner added after that surface shipped.
  KualifikasiPrasyaratMenggantung: 'kualifikasi_prasyarat_menggantung', // -> SPV + Head of Account

  // ----- catalog v7 (M6D Rekap Hasil Mingguan) — 4 events -----
  // Owner signed off v7=48 on 2026-08-13 ("Iya ini benar."), clearing the M6B
  // PA-8 catalog gate. Names verbatim from PRD §9/§10.1-C. Plain snake_case (not
  // dotted) because the PRD wrote the identifiers itself — same rule as the v2
  // `strategi_*` / v5 `interview_*` names. Emission lands in D-06 (the Monday job:
  // rekap_mingguan_terbuka + belum_dikonfirmasi + catatan_divisi_belum_diisi at
  // force-close) and D-09 (AM close: rekap_sengketa_angka + catatan_divisi).
  RekapMingguanTerbuka: 'rekap_mingguan_terbuka', // -> AM/CRO owning the client
  RekapMingguanBelumDikonfirmasi: 'rekap_mingguan_belum_dikonfirmasi', // -> AM/CRO + SPV
  RekapSengketaAngka: 'rekap_sengketa_angka', // -> SPV
  CatatanDivisiBelumDiisi: 'catatan_divisi_belum_diisi', // -> division lead + AM

  // v8 (T-2c) — Hold Service two-step approval flow.
  ServiceHoldRequested: 'service_hold_requested', // -> Head of Account (Account leads)
  ServiceHeld: 'service_held', // -> owning AM
  ServiceHoldRejected: 'service_hold_rejected', // -> owning AM
  ServiceResumed: 'service_resumed', // -> owning AM

  // v20 (T-2d) — Void Service two-step approval flow (docs/DECISIONS.md
  // 2026-09-28 "VOID-DUA-LANGKAH DIPUTUS"). Mirrors v8 Hold Service exactly.
  ServiceVoidRequested: 'service_void_requested', // -> Head of Account (Account leads)
  ServiceVoided: 'service_voided', // -> owning AM
  ServiceVoidRejected: 'service_void_rejected', // -> owning AM

  // v9 — Penugasan Internal.
  PenugasanDitugaskan: 'penugasan_ditugaskan', // -> the assigned employee
  PenugasanSelesai: 'penugasan_selesai', // -> the assigner (atasan)

  // v10 — Penugasan Internal, due-date + cancellation. The first two are emitted
  // by the daily job `penugasan_reminder_tick` (once each, guarded by a marker
  // column); the third from the domain, because its trigger is an action rather
  // than the passing of time.
  PenugasanMendekatiJatuhTempo: 'penugasan_mendekati_jatuh_tempo', // -> PIC (H-1)
  PenugasanJatuhTempo: 'penugasan_jatuh_tempo', // -> PIC + assigner + division lead
  PenugasanDibatalkan: 'penugasan_dibatalkan', // -> PIC

  // ----- catalog v11 (M8 Ads — C4) — 1 event -----
  // Owner decision 2026-08-18: opened the frozen catalog for ONE event so a
  // campaign whose ROAS is below target for 2 consecutive periods (§8 Rule 4 /
  // M8-OA-5) escalates instead of only lighting a passive read-flag. Dotted `mN`
  // convention (the PRD never spelled an identifier for it) — like m6.client.assigned.
  AdsRoasUnderperforming: 'm8.ads.roas_underperforming', // -> owning AM + SPV Ads

  // --- v12 (M16 lead time + M17). SATU bump untuk SELURUH event kedua stream
  // paralel (docs/handoff/PARALEL_M16_DUA_AKUN.md F-4): invariant di sini
  // menjumlahkan `eventCount` per versi DAN `notif_catalog.reals.test.ts`
  // membandingkan TS↔DB set-equal, jadi dua bump terpisah akan memecahkan
  // keduanya dua kali. Emitter dipasang stream masing-masing — mendaftarkan
  // event tanpa emitter aman, gate-nya membandingkan NAMA, bukan pemanggil.

  // Menutup lubang lama: dispatch Brief ke divisi selama ini TIDAK punya
  // notifikasi sama sekali, divisi harus memantau antriannya sendiri.
  BriefDispatched: 'm16.brief.dispatched',             // -> lead divisi tujuan
  BriefDiterimaDivisi: 'm16.brief.diterima_divisi',    // -> AM pemilik klien
  BriefDikembalikan: 'm16.brief.dikembalikan',         // -> AM pemilik klien (+ alasan)
  BriefDikirimUlang: 'm16.brief.dikirim_ulang',        // -> divisi (penolak + PIC), katalog v21
  // HANYA untuk tahap ber-gate (`gate_pihak` AM/KLIEN) — memberi tahu AM setiap
  // tahap maju akan membanjiri dia dengan 7 notifikasi per Brief.
  TahapButuhAksiAm: 'm16.tahap.butuh_aksi_am',         // -> AM pemilik klien
  TahapLewatTarget: 'm16.tahap.lewat_target',          // -> PIC + lead divisi + AM
  PermintaanDiajukan: 'm16.permintaan.diajukan',       // -> tujuan (AM / Finance)
  PermintaanJatuhTempo: 'm16.permintaan.jatuh_tempo',  // -> pengaju + tujuan + lead

  // ----- catalog v14 (Revisi Sales/Creative/Performa L2) — 2 lead-aging events -----
  // Emitted by the daily job `leads_unrespon_tick` (SQL, 20260911060000_m1_unrespon_tick.sql)
  // — a lead being pulled off a salesperson's desk by the SYSTEM is exactly the
  // kind of silent change that erodes trust in the system if it isn't announced.
  AttemptUnrespon: 'm1.attempt.unrespon',                       // -> attempt owner
  AttemptAutoNotQualified: 'm1.attempt.auto_not_qualified',     // -> attempt owner

  // ----- catalog v15 (Feedback OD 2026-09-07) — 4 event -----
  // SATU bump untuk KEEMPATNYA, alasan yang sama persis dengan v12: invariant
  // di sini menjumlahkan `eventCount` per versi DAN `notif_catalog.reals.test.ts`
  // membandingkan TS↔DB set-equal, jadi dua bump dari dua jalur paralel akan
  // memecahkan keduanya dua kali. Emitter dipasang jalur masing-masing —
  // MENDAFTARKAN EVENT TANPA EMITTER ITU AMAN, gate-nya membandingkan NAMA
  // event, bukan keberadaan pemanggilnya.
  //
  // Keluhan yang ditutup (Account #3 & #4): katalog hari ini memberi tahu AM
  // saat divisi MENERIMA (v12 `diterima_divisi`) atau MENGEMBALIKAN
  // (`dikembalikan`) sebuah Brief — dan sesudah itu tidak pernah lagi. Divisi
  // bilang "sudah beres", AM tidak pernah tahu, dan yang tampak di CRO cuma
  // status yang tidak bergerak. Dua event pertama menutup ujung diam itu.
  // Dotted `mN` karena PRD-nya tidak pernah menuliskan identifiernya sendiri —
  // aturan yang sama dipakai `m6.client.assigned` (O53).
  BriefSiapReviewAm: 'm6.brief.siap_review_am',        // -> AM pemilik klien
  BriefSelesai: 'm6.brief.selesai',                    // -> AM pemilik klien
  // KOL #1: worksheet KOL aslinya berputar di sekitar `end date` dan jatuh
  // tempo, dan CDPS tidak pernah membunyikan keduanya — itulah kenapa timnya
  // masih memakai Google Sheet paralel.
  BookingJatuhTempo: 'm9.booking.jatuh_tempo',         // -> koordinator KOL + AM
  CampaignMendekatiAkhir: 'm9.campaign.mendekati_akhir', // -> koordinator KOL + AM

  // Bridge MSDPS→CDPS Fase 1 — SATU event, bukan tiga. `[Ditolak]` nol
  // audiens CDPS di Fase 1 (nol callback ke MSDPS, itu Fase 2); `[Diterima]`
  // adalah aksi actor sendiri. Emitter: packages/domain/src/bridge.ts intake().
  BridgeOrderMasuk: 'bridge.order.masuk',               // -> lead Account

  // F-2 feedback lapangan 2026-09-14 (F-5) — installment settles (§4 Rule 3)
  // with a total ≠ its planned `amount` (payment_verifications already lets
  // Finance type any received nominal per event; nothing told anyone the two
  // numbers had drifted). Emitter: packages/domain/src/finance.ts verifyPayment().
  InstallmentAmountMismatch: 'm5.installment.amount_mismatch', // -> Sales PIC + Finance lead

  // ----- catalog v18 (PDT G1-10 — purge harian) — 1 event -----
  // Rule 48 (PDT PRD §3, Flow E langkah 3): pagar 5%/hari terlampaui ⇒ job
  // berhenti, NOL objek dihapus, Director diberi tahu. Dotted `mN`-style tidak
  // dipakai (PDT bukan modul M-berangka) — konvensi `pdt.*` sendiri, sama alasan
  // `bridge.order.masuk` memakai namanya sendiri. Emitter:
  // packages/domain/src/pdt.ts planPdtPurgeTick().
  PdtPurgeGuardExceeded: 'pdt.purge.guard_exceeded', // -> Directors

  // ----- catalog v22 (P7 — Laporan PDT siap diterbitkan) — 1 event -----
  // "Kirim" melahirkan kiriman `[Draf]`; hanya AM pemilik atau Lead Account
  // yang boleh Terbitkan (`canTerbitkanLaporan`). Sejak PDT-ADS-BANTU-AM divisi
  // Ads ikut mengirim, dan tanpa event ini tidak ada yang tahu ada draf yang
  // menunggu — laporan menumpuk tanpa diterbitkan. Konvensi `pdt.*` (sama v18).
  // Emitter: packages/domain/src/pdt.ts kirimLaporanPdt().
  PdtLaporanSiapTerbit: 'pdt.laporan.siap_terbit', // -> AM pemilik + lead Account

  // ----- catalog v19 (O75 — Service closure two-step) — 3 event -----
  // Mirrors v8 Hold exactly, but the approver is Director only (owner
  // decision, narrower than Hold's Head-of-Account-or-Director) — so the
  // request event cannot use `leadsOfDivision` (Director is a layered role,
  // not resolvable by division) and instead goes 'explicit' to
  // `finance.directorIds`. Emitter: packages/domain/src/client.ts
  // requestClosure()/approveClosure()/rejectClosure().
  ServiceClosureRequested: 'service_closure_requested', // -> Directors
  ServiceClosed: 'service_closed', // -> owning AM
  ServiceClosureRejected: 'service_closure_rejected', // -> owning AM

  // ----- catalog v23 (WEBSITE-LEAD) — 1 event -----
  // Lead dari form website (WordPress mea-leads) diterima pintu mesin
  // `/internal/website-leads`. Ke lead Sales; bila nomornya sudah diproses,
  // juga ke pemilik attempt terbuka (explicit). Emitter:
  // packages/domain/src/website-lead.ts intake().
  LeadWebsiteMasuk: 'm1.lead.website_masuk', // -> lead Sales (+ pemilik attempt)

  // ----- catalog v24 (M21 Tugas Grok Bot) — 3 event -----
  // Emitter: packages/domain/src/grokbot.ts (tool call Bot / sweeper).
  // Audiens explicit = pembuat + kolaborator tugas.
  GrokPertanyaan: 'grok.pertanyaan', // -> pembuat + kolaborator
  GrokHasilSiap: 'grok.hasil_siap', // -> pembuat + kolaborator
  GrokGagal: 'grok.gagal', // -> pembuat + kolaborator

  // ----- catalog v25 (QC Creative rantai SMO → AM → Store Ops) — 5 event -----
  // Emitter: packages/domain/src/creative-qc-notify.ts (dipanggil task.ts saat
  // submit aset dan creative.ts di tiap keputusan QC). Satu emisi per batch.
  AsetMasukQcSmo: 'm7.aset.masuk_qc_smo', // -> SMO (peran aktif)
  AsetLolosQcSmo: 'm7.aset.lolos_qc_smo', // -> AM pemilik klien
  AsetRevisiQc: 'm7.aset.revisi_qc', // -> PIC + Leader Creative (+ AM bila dari Store Ops)
  AsetDiteruskanStoreOps: 'm7.aset.diteruskan_store_ops', // -> Store Operation
  AsetLolosQcStoreOps: 'm7.aset.lolos_qc_store_ops', // -> AM pemilik klien

  // ----- catalog v26 (Tugas tahap Creative, PR-B) — 5 event -----
  // Emitter: packages/domain/src/creative-tahap.ts. Satu emisi per batch.
  TahapDitugaskan: 'm7.tahap.ditugaskan', // -> PIC
  TahapMenungguQc: 'm7.tahap.menunggu_qc', // -> Content Strategist (script) / Leader (guideline)
  TahapMenungguApprovalAm: 'm7.tahap.menunggu_approval_am', // -> AM pemilik
  TahapRevisi: 'm7.tahap.revisi', // -> PIC + Leader Creative
  TahapSelesai: 'm7.tahap.selesai', // -> Leader Creative (handover)

  // ----- catalog v27 (Brand Deck M22) — 3 event -----
  // PENSIUN 2026-12-22 (docs/decisions/2026-12-22-pensiun-brand-deck.md): kelima event
  // branddeck.* tidak dipancarkan lagi. Tetap terdaftar karena baris
  // `notifications` lama merujuknya dan registry DB tidak pernah menyusut.
  BrandDeckDiajukan: 'branddeck.diajukan', // -> Lead Account
  BrandDeckDikembalikan: 'branddeck.dikembalikan', // -> pengaju
  BrandDeckTerbit: 'branddeck.terbit', // -> pengaju + AM pemilik

  // ----- catalog v28 (Brand Deck M22 Fase 6) — 2 event tenggat -----
  // PENSIUN — job harian emitternya dicabut 20270101200000_pensiun_brand_deck.sql.
  BrandDeckTenggatMendekat: 'branddeck.tenggat_mendekat', // -> AM pemilik (H-3)
  BrandDeckLewatTenggat: 'branddeck.lewat_tenggat', // -> AM pemilik + Lead Account

  // ----- catalog v29 (Payment History) — 1 event -----
  // Emitter: packages/domain/src/paymenthistory.ts createPenyesuaian, dalam
  // transaksi yang sama dengan INSERT baris PAD-. Ditandai terbaca untuk semua
  // penerima saat refund/alih jasa diputus (verifikasiPenyesuaian).
  PenyesuaianMenungguVerifikasi: 'm5.penyesuaian.menunggu_verifikasi', // -> Finance + Director (bukan penginput)

  // ----- catalog v30 (LSEB-28 review script Account) — 2 event -----
  // Emitter: packages/domain/src/creative-tahap.ts aksiTahapBatch. Satu emisi
  // per Brief per batch. Revisi memakai m7.tahap.revisi, loloskan m7.tahap.selesai.
  ScriptDiteruskanStoreOps: 'm7.script.diteruskan_store_ops', // -> Store Operation
  ScriptLolosQcStoreOps: 'm7.script.lolos_qc_store_ops', // -> AM/CRO pemilik klien

  // ----- catalog v31 (Refund layanan) — 3 event -----
  // Emitter: packages/domain/src/refund.ts, dalam transaksi yang sama dengan
  // tulisan RFD-. `diajukan` ditandai terbaca untuk semua penerima saat diputus.
  RefundDiajukan: 'm5.refund.diajukan', // -> Finance + Director (bukan pengaju)
  RefundDisetujui: 'm5.refund.disetujui', // -> pengaju + Sales PIC
  RefundDitolak: 'm5.refund.ditolak', // -> pengaju + Sales PIC

  // ----- catalog v32 (PIC Task M12 ditetapkan) — 1 event -----
  // Emitter: packages/domain/src/task.ts `assign` (Kelola Task › Tetapkan PIC,
  // Brief-as-task dan Asset), dalam transaksi yang sama dengan update + audit
  // `pic_assigned`. Hanya ke PIC BARU; PIC sama / aktor sendiri ⇒ nol emisi.
  TaskPicDitugaskan: 'm12.task.pic_ditugaskan', // -> PIC baru

  // ----- catalog v33 (Draft Kontrak Otomatis) — 4 event -----
  // Emitter: packages/domain/src/kontrak.ts. Isi notifikasi hanya id draft +
  // varian — TIDAK PERNAH NIK/NPWP/nominal (keputusan 2026-12-15).
  KontrakDraftDibuat: 'm0.kontrak.draft_dibuat', // -> pemilik attempt / Sales PIC + alokasi
  KontrakPerluReview: 'm0.kontrak.perlu_review', // -> Sales Head yang dikonfigurasi (Director bila belum diatur)
  KontrakPerluParafDireksi: 'm0.kontrak.perlu_paraf_direksi', // -> Director
  KontrakFinal: 'm0.kontrak.final', // -> pemilik attempt / Sales PIC

  // ----- catalog v34 (Advertiser ditugaskan) — 1 event -----
  // Emitter: packages/domain/src/account.ts `assignIntakeAdvertisers`, dalam
  // transaksi yang sama dengan update + audit `advertiser_assigned`. Satu
  // notifikasi per advertiser per klien; advertiser yang sama ⇒ nol emisi.
  AdvertiserDitugaskan: 'm8.advertiser.ditugaskan', // -> advertiser baru

  // ----- catalog v35 (Upload PDT perlu diperbaiki) — 1 event -----
  // Emitter: packages/domain/src/pdt.ts beritahuPerbaikanUpload().
  PdtUploadPerluPerbaikan: 'pdt.upload.perlu_perbaikan', // -> pengunggah + AM pemilik klien + Lead Account

  // ----- catalog v36 (Pengingat Laporan PDT wajib) — 2 event -----
  // Emitter: packages/domain/src/pdt-wajib.ts tickPengingat (job harian
  // /internal/pdt/laporan-wajib/tick). Satu notifikasi per AM per bulan laporan.
  PdtLaporanWajibPengingat: 'pdt.laporan.wajib_pengingat', // -> AM (SPV Account bila klien tanpa AM)
  PdtLaporanWajibTerlambat: 'pdt.laporan.wajib_terlambat', // -> AM + Lead timnya + SPV Account

} as const;

/** A cataloged event type. */
export type EventType = (typeof EVENTS)[keyof typeof EVENTS];

/** A registered catalog version (mirror of a `notif_catalog_versions` row). */
export interface CatalogVersion {
  version: number;
  description: string;
  /** How many events THIS version introduces (not cumulative). */
  eventCount: number;
  decisionRef: string;
}

/**
 * The registered catalog versions. This is the replacement for the literal the
 * invariant test used to assert: `eventCount` here is the number the test now
 * checks the catalog against, and it must equal the `notif_catalog_versions`
 * rows in the DB.
 */
export const CATALOG_VERSIONS: readonly CatalogVersion[] = [
  {
    version: 1,
    description: 'Fase 0 v2 §9 — 15 event beku + 2 deviasi lead-delete tercatat',
    eventCount: 17,
    decisionRef: 'docs/DECISIONS.md 2026-07-29 (lead delete) + Phase 0 v2 §9',
  },
  {
    version: 2,
    description: 'M6A §7 D12 + M6B §9 + M6C §10 — 4 Strategi, 6 Plan, 3 Gate; + m6.client.assigned (O53)',
    eventCount: 14,
    decisionRef: 'docs/DECISIONS.md 2026-08-07 (O55 pilihan a; menutup O53)',
  },
  {
    version: 3,
    description: 'M5-OA-7 — perubahan skema transaksi wajib ACC Direktur: 2 event Finance',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-08-04 (M5-OA-7)',
  },
  {
    version: 4,
    description:
      'M6A §4 D-7 — sanggahan target memberi tahu SPV Account + Head of Sales: 1 event Strategi',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-08-08 (A-08 — §4 vs §7 D12)',
  },
  {
    version: 5,
    description:
      'Interview / Kelola Klien tab 1 — 9 event (jadwal, pengingat, terlewat, butuh data, kekosongan, selesai, kualifikasi tidak siap/turun, versi baru). Semua advisory; kualifikasi_tidak_siap informasional (verdict tidak pernah memblok).',
    eventCount: 9,
    decisionRef: 'docs/DECISIONS.md 2026-08-11 (Interview — verdict advisory non-blocking)',
  },
  {
    version: 6,
    description:
      'Interview bagian 2 — eskalasi prasyarat menggantung: 1 event (kualifikasi_prasyarat_menggantung, >= 2 per AM). Advisory; verdict tetap tidak memblok.',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-08-11 (Interview — bagian 2: resolusi + eskalasi N=2)',
  },
  {
    version: 7,
    description:
      'M6D Rekap Hasil Mingguan — 4 event (rekap_mingguan_terbuka, rekap_mingguan_belum_dikonfirmasi, rekap_sengketa_angka, catatan_divisi_belum_diisi wajib RM-8)',
    eventCount: 4,
    decisionRef: 'docs/DECISIONS.md 2026-08-13 (RM-6 sign-off v7=48; RM-8 catatan divisi wajib)',
  },
  {
    version: 8,
    description:
      'T-2c Hold Service two-step — 4 event (service_hold_requested → Head of Account; service_held / service_hold_rejected / service_resumed → AM pemilik)',
    eventCount: 4,
    decisionRef: 'docs/DECISIONS.md 2026-08-14 (T-2b/T-2c — hold dua-langkah + notif, keputusan pemilik)',
  },
  {
    version: 9,
    description:
      'Penugasan Internal — 2 event (penugasan_ditugaskan → karyawan yang ditugaskan; penugasan_selesai → pemberi tugas). Notifikasi jatuh tempo BELUM didaftarkan: emitter cron-nya belum ada.',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-08-14 (Penugasan Internal — permintaan pemilik)',
  },
  {
    version: 10,
    description:
      'Penugasan Internal — 3 event jatuh tempo & pembatalan (penugasan_mendekati_jatuh_tempo H-1 → PIC; penugasan_jatuh_tempo → PIC + pemberi tugas + lead divisi; penugasan_dibatalkan → PIC). Menutup lubang yang dicatat v9: emitter-nya job harian `penugasan_reminder_tick`.',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-08-14 (Penugasan Internal — notifikasi tambahan, permintaan pemilik)',
  },
  {
    version: 11,
    description:
      'M8 Ads eskalasi ROAS underperforming — 1 event (m8.ads.roas_underperforming: ROAS < target 2 periode berturut → AM pemilik + SPV Ads)',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-08-18 (C4 — pemilik setuju membuka satu event katalog)',
  },
  {
    version: 12,
    description:
      'M16 Lead Time + M17 — 7 event: 3 Brief (dispatched → lead divisi tujuan, menutup lubang "dispatch tanpa notifikasi"; diterima_divisi / dikembalikan → AM pemilik), 2 tahapan (butuh_aksi_am HANYA untuk tahap ber-gate; lewat_target → PIC + lead + AM), 2 Permintaan REQ- (diajukan, jatuh_tempo). Didaftarkan sekaligus dalam SATU bump karena dua stream paralel mengerjakan emitternya masing-masing.',
    eventCount: 7,
    decisionRef: 'docs/DECISIONS.md 2026-08-28 (M16) + docs/handoff/PARALEL_M16_DUA_AKUN.md F-4',
  },
  {
    version: 13,
    description:
      'R-03 (Kinerja Sales) — 2 event renewal/cross-sell (m0.renewal.pending_approval → Sales Head/SPV saat baris custom menunggu persetujuan; m0.renewal.decision → pengaju saat diputuskan)',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-08-29 (Kinerja Sales #5)',
  },
  {
    version: 14,
    description:
      'Revisi Sales/Creative/Performa L2 — 2 event lead aging otomatis (m1.attempt.unrespon → pemilik attempt saat New Lead/Contacted menua 3 hari diam; m1.attempt.auto_not_qualified → pemilik attempt saat [Unrespon] menua 14 hari, auto Not Qualified). Emitter: job harian leads_unrespon_tick.',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-09-04 (REV-1..REV-4, permintaan Nerissa/COO)',
  },
  {
    version: 15,
    description:
      'Feedback OD 2026-09-07 — 4 event: 2 Brief menutup ujung diam ke AM (m6.brief.siap_review_am → AM pemilik klien saat QC internal divisi lolos; m6.brief.selesai → AM pemilik klien saat rollup Brief mencapai selesai) + 2 KOL berbasis waktu (m9.booking.jatuh_tempo → koordinator KOL + AM saat Booking mendekati/lewat jatuh tempo; m9.campaign.mendekati_akhir → koordinator KOL + AM saat campaign mendekati tanggal akhir). Didaftarkan sekaligus dalam SATU bump karena dua jalur paralel mengerjakan emitternya masing-masing; emitter Brief di recomputeBriefRollup, emitter KOL di job tick.',
    eventCount: 4,
    decisionRef:
      'docs/DECISIONS.md 2026-09-07 (K-1..K-7) + docs/handoff/PARALEL_FEEDBACK_OD_DUA_AKUN.md §1 F-3',
  },
  {
    version: 16,
    description:
      'Bridge MSDPS→CDPS Fase 1 — 1 event: bridge.order.masuk (order [Masuk] baru dari MSDPS) → lead Account. Satu event, bukan tiga: [Ditolak] nol audiens CDPS di Fase 1 (nol callback), [Diterima] adalah aksi actor sendiri.',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-09-10 (Bridge MSDPS→CDPS Fase 1)',
  },
  {
    version: 17,
    description:
      'Feedback lapangan 2026-09-14 (F-5) — 1 event: m5.installment.amount_mismatch (termin settle dengan total diterima ≠ rencana, dari payment_verifications yang sudah ada sejak wave 1) → Sales PIC + lead Finance, sebelum rekap bulanan.',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-09-14 (F-5, koreksi diagnosis handoff)',
  },
  {
    version: 18,
    description:
      'PDT G1-10 (job purge harian) — 1 event: pdt.purge.guard_exceeded (pagar 5%/hari, Rule 48, terlampaui → Directors, nol objek dihapus tick itu).',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-09-15 (G1-10 purge harian)',
  },
  {
    version: 19,
    description:
      'O75 Service Closure two-step — 3 event (service_closure_requested, service_closed, service_closure_rejected). Account/AM mengajukan, Director menyetujui/menolak — mirrors v8 Hold, approver lebih sempit (Director saja).',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-09-18 (O75 — Service selesai)',
  },
  {
    version: 20,
    description:
      'T-2d Void Service two-step — 3 event (service_void_requested, service_voided, service_void_rejected). Staff mengajukan, Head of Account/Director menyetujui/menolak — mirrors v8 Hold exactly, plus [On Hold] sebagai origin BARU.',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-09-28 (VOID-DUA-LANGKAH DIPUTUS)',
  },
  {
    version: 21,
    description:
      'BRIEF-KEMBALI-SIKLUS — 1 event (m16.brief.dikirim_ulang): AM merevisi & mengirim ulang brief yang dikembalikan divisi.',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-09-30 (BRIEF-KEMBALI-SIKLUS)',
  },
  {
    version: 22,
    description:
      'P7 — 1 event (pdt.laporan.siap_terbit): Laporan PDT dikirim sebagai [Draf] dan menunggu Terbitkan — ke AM pemilik klien + lead Account (aktor dikecualikan).',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-10-19 (P7 — notifikasi Laporan PDT siap terbit, disetujui Yohan)',
  },
  {
    version: 23,
    description:
      'WEBSITE-LEAD — 1 event (m1.lead.website_masuk): lead dari form website diterima — ke lead Sales, plus pemilik attempt terbuka bila nomornya sudah diproses.',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-10-27 (WEBSITE-LEAD — lead form website masuk Pool, disetujui Yohan)',
  },
  {
    version: 24,
    description:
      'M21 Tugas Grok Bot — 3 event (grok.pertanyaan, grok.hasil_siap, grok.gagal): Bot bertanya/melapor kendala, hasil siap ditinjau, atau tugas gagal — ke pembuat + kolaborator tugas.',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-11-09 (M21 Tugas Grok Bot — docs/decisions/2026-11-09-tugas-grok-bot.md, disetujui Yohan)',
  },
  {
    version: 25,
    description:
      'QC Creative rantai SMO → AM → Store Ops — 5 event (m7.aset.masuk_qc_smo, m7.aset.lolos_qc_smo, m7.aset.revisi_qc, m7.aset.diteruskan_store_ops, m7.aset.lolos_qc_store_ops).',
    eventCount: 5,
    decisionRef: 'docs/DECISIONS.md 2026-11-24 (QC Creative rantai SMO/Store Ops — docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md, disetujui Yohan)',
  },
  {
    version: 26,
    description:
      'Tugas tahap Creative — 5 event (m7.tahap.ditugaskan, m7.tahap.menunggu_qc, m7.tahap.menunggu_approval_am, m7.tahap.revisi, m7.tahap.selesai).',
    eventCount: 5,
    decisionRef: 'docs/DECISIONS.md 2026-11-24 (Tugas tahap Creative — docs/decisions/2026-11-24-creative-tahap-tugas.md, disetujui Yohan)',
  },
  {
    version: 27,
    description: 'Brand Deck M22 — 3 event (branddeck.diajukan, branddeck.dikembalikan, branddeck.terbit).',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-11-26 (Brand Deck M22 — docs/decisions/2026-11-26-m22-k12-modul-m22-prefix-bdk.md, PRD M22 §6.5, disetujui Yohan)',
  },
  {
    version: 28,
    description:
      'Brand Deck M22 Fase 6 — 2 event tenggat Brand Analysis (branddeck.tenggat_mendekat H-3 → AM; branddeck.lewat_tenggat → AM + Lead Account). Emitter: job harian brand_deck_tenggat_tick.',
    eventCount: 2,
    decisionRef:
      'docs/DECISIONS.md 2026-11-26 (M22 Fase 6 — docs/decisions/2026-11-26-m22-notif-tenggat-brand-analysis.md, jawaban pemilik atas pertanyaan 2 & 3 laporan Fase 5)',
  },
  {
    version: 29,
    description:
      'Payment History — 1 event (m5.penyesuaian.menunggu_verifikasi → Finance + Director, bukan penginput; ditandai terbaca saat diputus).',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-11-28 (Payment History — docs/decisions/2026-11-28-payment-history.md, keputusan Yohan butir f)',
  },
  {
    version: 30,
    description:
      'Review script Account — 2 event (m7.script.diteruskan_store_ops → Store Operation; m7.script.lolos_qc_store_ops → AM/CRO pemilik klien).',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-12-11 (LSEB-28 — docs/decisions/2026-12-11-lseb28-jenis-kebutuhan-creative-review-script.md)',
  },
  {
    version: 31,
    description:
      'Refund layanan — 3 event (m5.refund.diajukan → Finance + Director; m5.refund.disetujui / m5.refund.ditolak → pengaju + Sales PIC).',
    eventCount: 3,
    decisionRef: 'docs/DECISIONS.md 2026-12-11 (Refund layanan — docs/decisions/2026-12-11-refund-layanan.md)',
  },
  {
    version: 32,
    description:
      'PIC Task M12 ditetapkan — 1 event (m12.task.pic_ditugaskan → PIC baru Brief-as-task / Asset lewat Kelola Task › Tetapkan PIC).',
    eventCount: 1,
    decisionRef:
      'docs/DECISIONS.md 2026-12-16 (Notifikasi PIC Task ditetapkan — docs/decisions/2026-12-16-notifikasi-pic-task-ditetapkan.md, keluhan Meryntan 15-12)',
  },
  {
    version: 33,
    description:
      'Draft Kontrak Otomatis — 4 event (m0.kontrak.draft_dibuat → pemilik attempt/Sales PIC + alokasi; m0.kontrak.perlu_review → Sales Head yang dikonfigurasi (Director bila belum diatur); m0.kontrak.perlu_paraf_direksi → Director; m0.kontrak.final → pemilik attempt/Sales PIC).',
    eventCount: 4,
    decisionRef: 'docs/DECISIONS.md 2026-12-15 (Draft Kontrak Otomatis — docs/decisions/2026-12-15-draft-kontrak-otomatis.md)',
  },
  {
    version: 34,
    description:
      'Advertiser ditugaskan — 1 event (m8.advertiser.ditugaskan → advertiser yang baru ditetapkan untuk layanan klien).',
    eventCount: 1,
    decisionRef:
      'docs/DECISIONS.md 2026-12-23 (Advertiser ditugaskan — docs/decisions/2026-12-23-alur-advertiser-dan-kampanye-otomatis.md)',
  },
  {
    version: 35,
    description: 'Upload PDT perlu diperbaiki — 1 event (pdt.upload.perlu_perbaikan → pengunggah + AM pemilik klien + Lead Account).',
    eventCount: 1,
    decisionRef: 'docs/DECISIONS.md 2026-12-23 (docs/decisions/2026-12-23-pdt-notif-upload-perlu-perbaikan.md)',
  },
  {
    version: 36,
    description:
      'Pengingat Laporan PDT wajib — 2 event (pdt.laporan.wajib_pengingat → AM pemilik klien, SPV Account bila klien tanpa AM; pdt.laporan.wajib_terlambat → AM pemilik klien + Lead timnya + SPV Account).',
    eventCount: 2,
    decisionRef: 'docs/DECISIONS.md 2026-12-23 (Laporan PDT wajib — docs/decisions/2026-12-23-laporan-pdt-wajib-jasa-lama-pengingat.md)',
  },
] as const;

/** The catalog version currently in force. */
export const CATALOG_VERSION = CATALOG_VERSIONS[CATALOG_VERSIONS.length - 1].version;

/**
 * registeredEventCount is the total the catalog MUST have, derived from the
 * registry. The invariant asserts against this, never against a literal (O55).
 */
export function registeredEventCount(): number {
  return CATALOG_VERSIONS.reduce((n, v) => n + v.eventCount, 0);
}

/** One catalog entry: human description + recipient resolver + its version. */
export interface CatalogEntry {
  description: string;
  resolver: Resolver;
  /** Catalog version that introduced this event. */
  version: number;
  /**
   * Pengingat rutin: resolver divisi TIDAK diperluas ke SPV / Lead tim
   * (`notif_events.ke_atasan = false`, keputusan 2026-12-25).
   */
  rutin?: true;
}

/**
 * The catalog — event → {description, resolver, version}. Must stay identical to
 * the `notif_events` seed in the migrations, including the version column.
 *
 * v1 (17): the 15 FROZEN Phase 0 v2 §9 entries, identical to Go's NewCatalog,
 * plus the two `m1.lead.delete_*` entries — a logged deviation (DECISIONS
 * 2026-07-29, seeded in 20260729162101_lead_delete_request.sql) that postdates
 * the Go build. These are frozen structurally: the DB rejects UPDATE/DELETE on
 * any v1 row.
 *
 * v2 (14): the single M6A/6B/6C amendment (O55, seeded in
 * 20260807010000_notif_catalog_v2.sql) plus `m6.client.assigned` (O53).
 *
 * v3 (2): the Finance ACC flow (M5-OA-7, seeded in
 * 20260807130000_transaction_change_request.sql).
 *
 * v4 (1): D-7 Sanggahan Target (A-08, seeded in
 * 20260808000000_m6a_section_d.sql). Its own version rather than an addition to
 * v2 for the same reason v3 got one: v2 is the M6A/6B/6C §7 amendment, and an
 * event §7 never lists would make the registry misdescribe it.
 */
export const CATALOG: Record<EventType, CatalogEntry> = {

  [EVENTS.NegotiationPendingApproval]: { description: 'Negotiation Pending Approval submitted', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.NegotiationDecision]: { description: 'Negotiation decision', resolver: 'explicit', version: 1 },
  [EVENTS.RenewalPendingApproval]: { description: 'Renewal/cross-sell Pending Approval submitted', resolver: 'leadsOfDivision', version: 13 },
  [EVENTS.RenewalDecision]: { description: 'Renewal/cross-sell decision', resolver: 'explicit', version: 13 },
  [EVENTS.InstallmentDue]: { description: 'Installment due/overdue', resolver: 'explicitOrLeads', version: 1 },
  [EVENTS.ContractNotReceived]: { description: 'Contract not received 7 days after routing', resolver: 'explicitOrLeads', version: 1 },
  [EVENTS.ComplaintLogged]: { description: 'Complaint logged (any door)', resolver: 'explicitOrLeads', version: 1 },
  [EVENTS.KOLQCFailedOrEscalated]: { description: 'QC Failed / Booking Escalated', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.SessionDiscrepancyFlagged]: { description: 'Session Discrepancy Flagged', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.DependencySatisfied]: { description: 'Blocking Dependency Satisfied', resolver: 'explicit', version: 1 },
  [EVENTS.BlockRequestSubmitted]: { description: 'Block request submitted', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.BlockRequestDecided]: { description: 'Block request approved/rejected', resolver: 'explicit', version: 1 },
  [EVENTS.RevisionCountFlag]: { description: 'Revision Count >= 3 (Quality flag)', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.ClientBandDrop]: { description: 'Client band drop', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.PerformancePublished]: { description: 'Monthly Performance Score published', resolver: 'explicit', version: 1 },
  [EVENTS.LeadCoPursuit]: { description: 'Lead dikerjakan lebih dari satu sales', resolver: 'explicit', version: 1 },
  [EVENTS.HoursLoggedReminder]: { description: 'Hours Logged end-of-day reminder', resolver: 'explicit', version: 1 },
  [EVENTS.LeadDeleteRequested]: { description: 'Permintaan hapus lead diajukan', resolver: 'leadsOfDivision', version: 1 },
  [EVENTS.LeadDeleteDecided]: { description: 'Permintaan hapus lead di-ACC/tolak', resolver: 'explicit', version: 1 },

  // --- v2 (O55) — descriptions and resolvers must match the migration seed ---
  [EVENTS.StrategiDiajukan]: { description: 'Strategi diajukan AM (v1 atau revisi) — ke SPV/Head of Account', resolver: 'leadsOfDivision', version: 2 },
  [EVENTS.StrategiDisetujui]: { description: 'Strategi disetujui reviewer — ke AM, lead divisi eksekusi, Finance', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.StrategiDikembalikan]: { description: 'Strategi dikembalikan reviewer dengan catatan — ke AM', resolver: 'explicit', version: 2 },
  [EVENTS.StrategiRevisiDisarankan]: { description: 'Pemicu H-2 menyala atau asumsi D-8 flip ke Gugur — ke AM + SPV', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.PlanPeriodeAktif]: { description: 'Periode Plan aktif (manual atau otomatis) — ke AM + lead divisi yang punya baris', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.PlanTargetDiturunkan]: { description: 'Penyesuaian target ke bawah — ke SPV (>10% = permintaan persetujuan)', resolver: 'leadsOfDivision', version: 2 },
  [EVENTS.PlanBarisBelumDieksekusi]: { description: 'Baris tanpa Brief di tengah periode — ke AM + SPV', resolver: 'explicitOrLeads', version: 2, rutin: true },
  [EVENTS.PlanKeberatanKapasitas]: { description: 'Divisi mengajukan keberatan kapasitas — ke AM + SPV', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.PlanRealisasiBelumLengkap]: { description: 'GMV manual belum diisi 5 hari setelah tutup — ke AM + SPV', resolver: 'explicitOrLeads', version: 2, rutin: true },
  [EVENTS.PlanPeriodeDitutup]: { description: 'Periode ditutup (termasuk auto-close, dengan flag) — ke AM, SPV, Finance', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.GateOverrideDicatat]: { description: 'Keputusan AM menyimpang dari rekomendasi gerbang — ke SPV', resolver: 'leadsOfDivision', version: 2 },
  [EVENTS.PlanSekarangDisarankan]: { description: 'Pemicu keras muncul pada service tanpa Plan — ke AM + SPV', resolver: 'explicitOrLeads', version: 2 },
  [EVENTS.GateDeeskalasiDiminta]: { description: 'AM minta mematikan Plan di tengah service — ke SPV (butuh persetujuan)', resolver: 'leadsOfDivision', version: 2 },
  [EVENTS.ClientAssigned]: { description: 'Klien di-assign ke AM — ke AM bersangkutan', resolver: 'explicit', version: 2 },
  [EVENTS.TransactionChangeRequested]: { description: 'Pengajuan perubahan transaksi menunggu ACC Direktur', resolver: 'explicit', version: 3 },
  [EVENTS.TransactionChangeDecided]: { description: 'Pengajuan perubahan transaksi di-ACC/tolak', resolver: 'explicit', version: 3 },

  // --- v4 (A-08) — description and resolver must match the migration seed ---
  [EVENTS.StrategiSanggahanTarget]: { description: 'AM mengajukan Sanggahan Target (D-7, advisory) — ke SPV Account + Head of Sales', resolver: 'explicitOrLeads', version: 4 },

  // --- v5 (Interview) — descriptions and resolvers must match the migration seed ---
  // Resolver rule (per notif_catalog_v2 header): single explicit recipient ->
  // explicit; only lead/SPV of a division -> leadsOfDivision; explicit AND
  // lead/SPV -> explicitOrLeads.
  [EVENTS.InterviewDijadwalkan]: { description: 'Jadwal interview diset/diubah (IA-3) — ke AM + SPV', resolver: 'explicitOrLeads', version: 5 },
  [EVENTS.InterviewPengingat]: { description: 'Pengingat interview H-1 08:00 & H-hari 07:00 WIB — ke AM', resolver: 'explicit', version: 5 },
  [EVENTS.InterviewTerlewat]: { description: 'Interview terlewat (harian, maks 7) lalu eskalasi SPV — ke AM, lalu SPV', resolver: 'explicitOrLeads', version: 5 },
  [EVENTS.InterviewButuhDataKlien]: { description: 'Status Butuh Data Klien — nudge tiap 3 hari (maks 5) — ke AM', resolver: 'explicit', version: 5 },
  [EVENTS.InterviewDiajukanDenganKekosongan]: { description: 'Blok B diajukan dengan kekosongan (I11) — permintaan persetujuan ke SPV', resolver: 'leadsOfDivision', version: 5 },
  [EVENTS.InterviewSelesai]: { description: 'Interview Selesai / Selesai Dengan Catatan — ke AM + SPV + Head of Account', resolver: 'explicitOrLeads', version: 5 },
  [EVENTS.KualifikasiTidakSiap]: { description: 'Verdict tidak_siap (informasional, tidak memblok apa pun) — ke SPV + Head of Account', resolver: 'leadsOfDivision', version: 5 },
  [EVENTS.KualifikasiTurun]: { description: 'Re-interview menurunkan verdict pada kontrak berjalan — ke SPV + Head of Account', resolver: 'leadsOfDivision', version: 5 },
  [EVENTS.InterviewVersiBaru]: { description: 'Versi re-interview disetujui dengan perubahan field ter-mapping — ke AM + SPV', resolver: 'explicitOrLeads', version: 5 },

  // --- v6 (Interview bagian 2) — resolver must match the migration seed ---
  [EVENTS.KualifikasiPrasyaratMenggantung]: { description: '>= 2 prasyarat bersyarat menggantung pada satu AM (belum selesai, lewat hari-7) — eskalasi ke SPV + Head of Account', resolver: 'leadsOfDivision', version: 6 },

  // --- v7 (M6D Rekap Hasil Mingguan) — descriptions and resolvers must match the migration seed ---
  // Resolver rule (per notif_catalog_v2 header): single explicit recipient ->
  // explicit; only lead/SPV of a division -> leadsOfDivision; explicit AND
  // lead/SPV -> explicitOrLeads.
  [EVENTS.RekapMingguanTerbuka]: { description: 'Rekap hasil mingguan dibuka (job Senin 00:00 WIB) — ke AM/CRO pemilik klien', resolver: 'explicit', version: 7 },
  [EVENTS.RekapMingguanBelumDikonfirmasi]: { description: 'Rekap belum dikonfirmasi N=2 hari kerja setelah minggu tutup — ke AM/CRO + SPV', resolver: 'explicitOrLeads', version: 7, rutin: true },
  [EVENTS.RekapSengketaAngka]: { description: 'AM mengajukan Sengketa Angka atas angka otomatis (RM-B6/RM-C) — ke SPV', resolver: 'leadsOfDivision', version: 7 },
  [EVENTS.CatatanDivisiBelumDiisi]: { description: 'Divisi berutang catatan mingguan wajib (RM-8) belum mengisi saat rekap tutup — ke lead divisi + AM', resolver: 'explicitOrLeads', version: 7, rutin: true },

  // --- v8 (T-2c) — Hold Service two-step. Descriptions/resolvers must match the
  // migration seed (20260814080000_t2b_hold_twostep.sql). ---
  [EVENTS.ServiceHoldRequested]: { description: 'AM mengajukan Hold Service — ke Head of Account', resolver: 'leadsOfDivision', version: 8 },
  [EVENTS.ServiceHeld]: { description: 'Hold Service disetujui Head of Account — ke AM pemilik', resolver: 'explicit', version: 8 },
  [EVENTS.ServiceHoldRejected]: { description: 'Hold Service ditolak Head of Account — ke AM pemilik', resolver: 'explicit', version: 8 },
  [EVENTS.ServiceResumed]: { description: 'Service dilanjutkan dari On Hold — ke AM pemilik', resolver: 'explicit', version: 8 },

  // --- v9 — Penugasan Internal. Descriptions/resolvers must match the migration
  // seed (20260814110000_penugasan_internal.sql). ---
  [EVENTS.PenugasanDitugaskan]: { description: 'Penugasan internal baru diberikan — ke karyawan yang ditugaskan', resolver: 'explicit', version: 9 },
  [EVENTS.PenugasanSelesai]: { description: 'Penugasan internal ditandai selesai PIC — ke pemberi tugas', resolver: 'explicit', version: 9 },

  // --- v10 — Penugasan Internal jatuh tempo + pembatalan. Descriptions/resolvers
  // must match the migration seed (20260814120000_penugasan_notif_jatuh_tempo.sql). ---
  // H-1 goes to the PIC ALONE on purpose: a reminder copied to the boss stops
  // being a reminder and becomes a report, and nobody is late yet.
  [EVENTS.PenugasanMendekatiJatuhTempo]: { description: 'Penugasan internal jatuh tempo besok (H-1) — ke karyawan yang ditugaskan', resolver: 'explicit', version: 10 },
  // Past due is where the atasan legitimately needs to know: PIC + assigner
  // explicit, division lead resolved from `division`.
  [EVENTS.PenugasanJatuhTempo]: { description: 'Penugasan internal lewat jatuh tempo & belum selesai — ke PIC, pemberi tugas, lead divisi', resolver: 'explicitOrLeads', version: 10 },
  [EVENTS.PenugasanDibatalkan]: { description: 'Penugasan internal dibatalkan atasan — ke karyawan yang ditugaskan', resolver: 'explicit', version: 10 },

  // --- v11 (M8 Ads — C4). Description/resolver must match the migration seed
  // (20260818040000_m8_roas_underperforming_notif.sql). ---
  [EVENTS.AdsRoasUnderperforming]: { description: 'ROAS di bawah target 2 periode berturut (§8 Rule 4 / M8-OA-5) — ke AM pemilik + SPV Ads', resolver: 'explicitOrLeads', version: 11 },

  // --- v12 (M16 Lead Time + M17). Description/resolver WAJIB sama persis
  // dengan seed migrasi 20260829001000_m16_fondasi.sql — `notif_catalog.reals.test.ts`
  // membandingkan (event_type, catalog_version, resolver) set-equal TS↔DB. ---
  [EVENTS.BriefDispatched]: { description: 'Brief didispatch AM ke divisi — ke lead divisi tujuan', resolver: 'leadsOfDivision', version: 12 },
  [EVENTS.BriefDiterimaDivisi]: { description: 'Divisi menerima & memproses Brief (Cek Brief AM) — ke AM pemilik klien', resolver: 'explicit', version: 12 },
  [EVENTS.BriefDikembalikan]: { description: 'Brief dikembalikan ke AM oleh divisi + alasan terstruktur — ke AM pemilik klien', resolver: 'explicit', version: 12 },
  [EVENTS.TahapButuhAksiAm]: { description: 'Tahapan mencapai gate yang menunggu AM/klien — ke AM pemilik klien', resolver: 'explicit', version: 12 },
  [EVENTS.TahapLewatTarget]: { description: 'Tahapan melewati target hari kerjanya — ke PIC + lead divisi + AM pemilik', resolver: 'explicitOrLeads', version: 12 },
  [EVENTS.PermintaanDiajukan]: { description: 'Permintaan (REQ-) diajukan divisi — ke tujuan (AM / Finance)', resolver: 'explicitOrLeads', version: 12 },
  [EVENTS.PermintaanJatuhTempo]: { description: 'Permintaan (REQ-) lewat jatuh tempo 1 hari kerja — ke pengaju + tujuan + lead divisi', resolver: 'explicitOrLeads', version: 12 },

  // --- v14 (Revisi Sales/Creative/Performa L2). Description/resolver WAJIB sama
  // persis dengan seed migrasi 20260911050000_m1_unrespon_notif.sql. ---
  [EVENTS.AttemptUnrespon]: { description: 'Attempt menua ke [Unrespon] setelah 3 hari diam — ke pemilik attempt', resolver: 'explicit', version: 14 },
  [EVENTS.AttemptAutoNotQualified]: { description: 'Attempt auto Not Qualified setelah 14 hari diam di [Unrespon] — ke pemilik attempt', resolver: 'explicit', version: 14 },

  // --- v15 (Feedback OD 2026-09-07). Description/resolver WAJIB sama persis
  // dengan seed migrasi 20260922100100_f3_notif_feedback_od.sql —
  // `notif_catalog.reals.test.ts` membandingkan
  // (event_type, catalog_version, resolver) set-equal TS↔DB. ---
  [EVENTS.BriefSiapReviewAm]: { description: 'Brief lolos QC internal divisi dan menunggu review AM — ke AM pemilik klien', resolver: 'explicit', version: 15 },
  [EVENTS.BriefSelesai]: { description: 'Rollup Brief mencapai selesai — ke AM pemilik klien', resolver: 'explicit', version: 15 },
  [EVENTS.BookingJatuhTempo]: { description: 'Booking KOL mendekati (H-1) atau melewati jatuh tempo — ke koordinator KOL + AM pemilik klien', resolver: 'explicitOrLeads', version: 15, rutin: true },
  [EVENTS.CampaignMendekatiAkhir]: { description: 'Campaign KOL mendekati tanggal akhir — ke koordinator KOL + AM pemilik klien', resolver: 'explicitOrLeads', version: 15, rutin: true },

  // --- v16 (Bridge MSDPS→CDPS Fase 1). Description/resolver WAJIB sama
  // persis dengan seed migrasi 20261007010000_bridge_msdps_fase1.sql. ---
  [EVENTS.BridgeOrderMasuk]: { description: 'Order baru [Masuk] dari MSDPS — ke lead Account', resolver: 'leadsOfDivision', version: 16 },

  // --- v17 (Feedback lapangan 2026-09-14, F-5). Description/resolver WAJIB
  // sama persis dengan seed migrasi
  // 20261020010000_feedback_lapangan_20260914.sql. ---
  [EVENTS.InstallmentAmountMismatch]: {
    description: 'Termin settle dengan total diterima ≠ rencana — ke Sales PIC + lead Finance',
    resolver: 'explicitOrLeads',
    version: 17,
  },

  // --- v18 (PDT G1-10 — purge harian, Rule 48). Description/resolver WAJIB
  // sama persis dengan seed migrasi <lihat migrasi G1-10 purge>. ---
  [EVENTS.PdtPurgeGuardExceeded]: {
    description: 'Pagar 5%/hari purge PDT terlampaui — nol objek dihapus, ke Directors',
    resolver: 'explicit',
    version: 18,
  },

  // --- v19 (O75 — Service Closure two-step). Description/resolver WAJIB sama
  // persis dengan seed migrasi 20261118010000_o75_service_closure_twostep.sql.
  // 'explicit' (bukan 'leadsOfDivision' seperti Hold) karena approver-nya
  // Director — layered role, tidak resolvable lewat divisi (sama alasan
  // PdtPurgeGuardExceeded di atas). Caller memasok `finance.directorIds`. ---
  [EVENTS.ServiceClosureRequested]: {
    description: 'Account/AM mengajukan penutupan Service — ke Director',
    resolver: 'explicit',
    version: 19,
  },
  [EVENTS.ServiceClosed]: {
    description: 'Penutupan Service disetujui Director — ke AM pemilik',
    resolver: 'explicit',
    version: 19,
  },
  [EVENTS.ServiceClosureRejected]: {
    description: 'Penutupan Service ditolak Director — ke AM pemilik',
    resolver: 'explicit',
    version: 19,
  },

  // --- v20 (T-2d — Void Service two-step). Description/resolver WAJIB sama
  // persis dengan seed migrasi 20261211010000_t2d_void_twostep.sql. Mirrors v8
  // Hold Service: 'leadsOfDivision' for the request event, 'explicit' for
  // approve/reject (owning AM, supplied by the caller). ---
  [EVENTS.ServiceVoidRequested]: {
    description: 'Staff mengajukan Void Service — ke Head of Account',
    resolver: 'leadsOfDivision',
    version: 20,
  },
  [EVENTS.ServiceVoided]: {
    description: 'Void Service disetujui Head of Account — ke AM pemilik',
    resolver: 'explicit',
    version: 20,
  },
  [EVENTS.ServiceVoidRejected]: {
    description: 'Void Service ditolak Head of Account — ke AM pemilik',
    resolver: 'explicit',
    version: 20,
  },

  // --- v21 (BRIEF-KEMBALI-SIKLUS). Description/resolver WAJIB sama persis dengan
  // seed migrasi 20261213010000_brief_kembali_revisi_kirim_ulang.sql. 'explicit':
  // penerimanya (penolak putaran itu + PIC) dipasok brief-intake.kirimUlangBrief. ---
  [EVENTS.BriefDikirimUlang]: {
    description: 'AM merevisi & mengirim ulang brief yang dikembalikan — ke divisi (penolak + PIC)',
    resolver: 'explicit',
    version: 21,
  },

  // --- v22 (P7 — Laporan PDT siap terbit). Description/resolver WAJIB sama persis
  // dengan seed migrasi 20261219010000_pdt_laporan_siap_terbit_notif.sql.
  // 'explicitOrLeads': AM pemilik dipasok kirimLaporanPdt, lead Account
  // di-resolve dari division 'Account' — dua pihak yang boleh Terbitkan. ---
  [EVENTS.PdtLaporanSiapTerbit]: {
    description: 'Laporan PDT dikirim [Draf] dan menunggu Terbitkan — ke AM pemilik klien + lead Account',
    resolver: 'explicitOrLeads',
    version: 22,
  },

  // --- v23 (WEBSITE-LEAD). Description/resolver WAJIB sama persis dengan seed
  // migrasi 20261221010000_website_lead_inbox.sql. 'explicitOrLeads': pemilik
  // attempt terbuka dipasok intake() saat nomornya duplikat, lead Sales
  // di-resolve dari division 'Sales'. ---
  [EVENTS.LeadWebsiteMasuk]: {
    description: 'Lead website baru — ke lead Sales (+ pemilik attempt bila nomor sudah diproses)',
    resolver: 'explicitOrLeads',
    version: 23,
  },

  // --- v24 (M21 Tugas Grok Bot). Description/resolver WAJIB sama persis dengan
  // seed migrasi 20261224010000_m21_tugas_grok_bot.sql. ---
  [EVENTS.GrokPertanyaan]: {
    description: 'Grok Bot bertanya / melapor kendala pada tugas — ke pembuat + kolaborator',
    resolver: 'explicit',
    version: 24,
  },
  [EVENTS.GrokHasilSiap]: {
    description: 'Hasil Grok Bot siap ditinjau — ke pembuat + kolaborator',
    resolver: 'explicit',
    version: 24,
  },
  [EVENTS.GrokGagal]: {
    description: 'Tugas Grok Bot gagal — ke pembuat + kolaborator',
    resolver: 'explicit',
    version: 24,
  },

  // --- v25 (QC Creative rantai SMO/Store Ops). Description/resolver WAJIB sama
  // persis dengan seed migrasi 20261230030000_creative_qc_rantai_smo_storeops.sql. ---
  [EVENTS.AsetMasukQcSmo]: {
    description: 'Aset disubmit dan masuk antrean QC SMO — ke SMO',
    resolver: 'explicit',
    version: 25,
  },
  [EVENTS.AsetLolosQcSmo]: {
    description: 'Aset lolos QC SMO dan menunggu review AM — ke AM pemilik klien',
    resolver: 'explicit',
    version: 25,
  },
  [EVENTS.AsetRevisiQc]: {
    description: 'Aset dikembalikan untuk revisi (QC SMO / AM / Store Ops) — ke PIC + Leader Creative',
    resolver: 'explicitOrLeads',
    version: 25,
  },
  [EVENTS.AsetDiteruskanStoreOps]: {
    description: 'Aset diteruskan AM ke QC Store Operation — ke Store Operation',
    resolver: 'explicit',
    version: 25,
  },
  [EVENTS.AsetLolosQcStoreOps]: {
    description: 'Aset lolos QC Store Operation, siap Approve — ke AM pemilik klien',
    resolver: 'explicit',
    version: 25,
  },

  // --- v26 (Tugas tahap Creative). WAJIB sama persis dengan seed migrasi
  // 20261230040000_creative_tahap_tugas.sql. ---
  [EVENTS.TahapDitugaskan]: {
    description: 'Tugas tahap Creative ditugaskan / dialihkan — ke PIC',
    resolver: 'explicit',
    version: 26,
  },
  [EVENTS.TahapMenungguQc]: {
    description: 'Tugas tahap menunggu QC (script → Content Strategist, guideline → Leader)',
    resolver: 'explicitOrLeads',
    version: 26,
  },
  [EVENTS.TahapMenungguApprovalAm]: {
    description: 'Script lolos QC dan menunggu approval — ke AM pemilik klien',
    resolver: 'explicit',
    version: 26,
  },
  [EVENTS.TahapRevisi]: {
    description: 'Tugas tahap dikembalikan untuk revisi — ke PIC + Leader Creative',
    resolver: 'explicitOrLeads',
    version: 26,
  },
  [EVENTS.TahapSelesai]: {
    description: 'Tugas tahap selesai, tahap berikutnya siap ditugaskan — ke Leader Creative',
    resolver: 'leadsOfDivision',
    version: 26,
  },
  // --- v27 Brand Deck M22 (PRD §6.5), 20261231010000_m22_brand_deck.sql. ---
  [EVENTS.BrandDeckDiajukan]: {
    description: 'Brand Deck diajukan untuk ditinjau — ke Lead Account',
    resolver: 'leadsOfDivision',
    version: 27,
  },
  [EVENTS.BrandDeckDikembalikan]: {
    description: 'Brand Deck dikembalikan ke Draf dengan alasan — ke pengaju',
    resolver: 'explicit',
    version: 27,
  },
  [EVENTS.BrandDeckTerbit]: {
    description: 'Brand Deck diterbitkan — ke pengaju dan AM pemilik klien',
    resolver: 'explicit',
    version: 27,
  },
  [EVENTS.BrandDeckTenggatMendekat]: {
    description: 'Tenggat Brand Analysis tinggal ≤ 3 hari dan deck penuh belum terbit — ke AM pemilik klien',
    resolver: 'explicit',
    version: 28,
  },
  [EVENTS.BrandDeckLewatTenggat]: {
    description: 'Tenggat Brand Analysis terlewat tanpa deck penuh terbit — ke AM pemilik klien dan Lead Account',
    resolver: 'explicitOrLeads',
    version: 28,
  },
  // --- v29 Payment History, 20261231090000_payment_history_notif.sql. ---
  [EVENTS.PenyesuaianMenungguVerifikasi]: {
    description: 'Refund / alih jasa baru menunggu verifikasi — ke Finance dan Director (bukan penginput)',
    resolver: 'explicit',
    version: 29,
  },
  // --- v30 LSEB-28 review script Account, 20261231150000_lseb28_*.sql. ---
  [EVENTS.ScriptDiteruskanStoreOps]: {
    description: 'Script diteruskan AM/CRO ke QC Store Operation — ke Store Operation',
    resolver: 'explicit',
    version: 30,
  },
  [EVENTS.ScriptLolosQcStoreOps]: {
    description: 'Script lolos QC Store Operation, siap diputus — ke AM/CRO pemilik klien',
    resolver: 'explicit',
    version: 30,
  },
  // --- v31 Refund layanan, 20261231160000_refund_layanan.sql. ---
  [EVENTS.RefundDiajukan]: {
    description: 'Pengajuan refund layanan baru menunggu verifikasi — ke Finance dan Director (bukan pengaju)',
    resolver: 'explicit',
    version: 31,
  },
  [EVENTS.RefundDisetujui]: {
    description: 'Refund layanan disetujui dan diproses Finance — ke pengaju (AM/CRO) dan Sales PIC',
    resolver: 'explicit',
    version: 31,
  },
  [EVENTS.RefundDitolak]: {
    description: 'Pengajuan refund layanan ditolak Finance (dengan Catatan Finance) — ke pengaju dan Sales PIC',
    resolver: 'explicit',
    version: 31,
  },
  // --- v32 PIC Task M12, 20261231200000_notif_pic_task_ditetapkan.sql. ---
  [EVENTS.TaskPicDitugaskan]: {
    description: 'PIC Task (Brief/Asset) ditetapkan atau diganti lewat Kelola Task — ke PIC baru',
    resolver: 'explicit',
    version: 32,
  },
  // --- v33 Draft Kontrak Otomatis, 20270101110000_draft_kontrak_otomatis.sql. ---
  [EVENTS.KontrakDraftDibuat]: {
    description: 'Draft kontrak (SPK) dibuat otomatis — ke pemilik attempt / Sales PIC dan anggota alokasi',
    resolver: 'explicit',
    version: 33,
  },
  [EVENTS.KontrakPerluReview]: {
    description: 'Draft kontrak diajukan untuk direview sebelum Final — ke Sales Head yang dikonfigurasi (Director bila belum diatur)',
    resolver: 'explicit',
    version: 33,
  },
  [EVENTS.KontrakPerluParafDireksi]: {
    description: 'Draft kontrak memuat penyimpangan KUNING yang menunggu persetujuan Direksi — ke Director',
    resolver: 'explicit',
    version: 33,
  },
  [EVENTS.KontrakFinal]: {
    description: 'Draft kontrak difinalkan dan diberi nomor SPK — ke pemilik attempt / Sales PIC',
    resolver: 'explicit',
    version: 33,
  },
  // --- v34 Advertiser ditugaskan, 20270102010000_ads_alur_advertiser.sql. ---
  [EVENTS.AdvertiserDitugaskan]: {
    description: 'Advertiser ditetapkan untuk layanan klien (Assign Advertiser) — ke advertiser baru',
    resolver: 'explicit',
    version: 34,
  },
  // --- v35 Upload PDT perlu diperbaiki, 20270102020000_pdt_upload_perlu_perbaikan_notif.sql. ---
  [EVENTS.PdtUploadPerluPerbaikan]: {
    description: 'Batch Upload PDT berhenti atau memuat berkas yang salah — ke pengunggah + AM pemilik klien + Lead Account',
    resolver: 'explicit',
    version: 35,
  },
  // --- v36 Pengingat Laporan PDT wajib, 20270102040000_notif_laporan_pdt_wajib.sql. ---
  [EVENTS.PdtLaporanWajibPengingat]: {
    description: 'Laporan PDT wajib bulan lalu belum terbit, sebelum tenggat — ke AM pemilik klien (SPV Account bila klien tanpa AM)',
    resolver: 'explicitOrLeads',
    version: 36,
  },
  [EVENTS.PdtLaporanWajibTerlambat]: {
    description: 'Laporan PDT wajib lewat tenggat dan belum terbit — ke AM pemilik klien + Lead timnya + SPV Account',
    resolver: 'explicitOrLeads',
    version: 36,
  },
};

/** All registered event types (introspection / tests). */
export function events(): EventType[] {
  return Object.keys(CATALOG) as EventType[];
}

/** The event types introduced by one catalog version. */
export function eventsOfVersion(version: number): EventType[] {
  return events().filter((e) => CATALOG[e].version === version);
}

/** isEventType reports whether s is a cataloged event. */
export function isEventType(s: string): s is EventType {
  return Object.prototype.hasOwnProperty.call(CATALOG, s);
}

/** One notification-generating occurrence (mirror of Go's Emission). */
export interface Emission {
  event: EventType;
  entityType: string;
  entityId: string;
  actor: string;
  /** optional; defaulted to `/entityType/entityId` by the SQL function. */
  deepLink?: string;
  /** CDPS division for role-based recipient resolution. */
  division?: string;
  /** used when the caller already knows recipients. */
  explicitRecipients?: string[];
  /** include the actor as a recipient (default: exclude). */
  notifyActor?: boolean;
}

/** Arguments passed straight through to the SQL function `notify_emit`. */
export interface NotifyEmitArgs {
  event: string;
  entityType: string;
  entityId: string;
  actor: string;
  deepLink: string;
  division: string;
  explicit: string[];
  notifyActor: boolean;
}

/**
 * Executor over the atomic SQL emitter. The real implementation wraps
 * postgres.js/drizzle and runs inside the caller's transaction:
 *
 *   sql`select notify_emit(${event}, ...) as r`.then(r => r[0].r)
 */
export interface NotifyExecutor {
  notifyEmit(args: NotifyEmitArgs): Promise<{ ok: true; notified: string[] }>;
}

/**
 * emit resolves recipients and inserts one notification per recipient via
 * `notify_emit`, inside the caller's transaction. Returns the recipient ids
 * actually notified. Rejects an uncataloged event before touching the DB
 * (mirror of Go's "unknown event" error).
 */
export async function emit(exec: NotifyExecutor, em: Emission): Promise<string[]> {
  if (!isEventType(em.event)) {
    throw new Error(`notification: unknown event ${JSON.stringify(em.event)}`);
  }
  const res = await exec.notifyEmit({
    event: em.event,
    entityType: em.entityType,
    entityId: em.entityId,
    actor: em.actor,
    deepLink: em.deepLink ?? '',
    division: em.division ?? '',
    explicit: em.explicitRecipients ?? [],
    notifyActor: em.notifyActor ?? false,
  });
  return res.notified;
}
