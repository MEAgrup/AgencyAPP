# CDPS — Consolidated Permission Matrix

> Compiled from Phase 0 §4 + every module's Roles table. Phase 0 prevails on conflict. This file drives the permission test suite (CLAUDE.md DoD #2). Universal pattern (diperbarui keputusan **2026-12-15**, `docs/decisions/2026-12-15-lead-cakupan-tim-spv-divisi.md`): **Staff = own data; Lead = own + anggota tim yang ditugaskan (lintas divisi, tabel `lead_team_members`); SPV = division-wide; OD = read-only everywhere + manages OKR; Director = full view + manage employees.** OD/Director/SPV/Lead are layered roles on a normal employee account (`employee_layered_roles`; bila SPV dan Lead sama-sama aktif, SPV menang).

> **Cara membaca sisa dokumen ini (2026-12-15).** Teks yang lebih tua menyebut "Lead/SPV", "lead divisi",
> "Head of …", "Team Leader" untuk cakupan SE-DIVISI. Semua sebutan itu kini berarti **SPV**
> (`jwt_is_spv()` / `permission.isSpv`) — penggantian mekanis di RLS & TS, perilaku identik dengan
> sebelum 2026-12-15. **Lead** (`jwt_is_lead()` / `permission.isTeamLead`) mendapat hak staff atas
> datanya sendiri plus, di modul monitoring, hak baca + aksi yang dulu milik lead **hanya atas entitas
> anggota timnya** (lihat tabel "Lead (tim)" di bawah). Di luar modul monitoring Lead = staff.

## Global
| Capability | Staff | Lead (tim) | SPV (own div) | OD | Director |
|---|---|---|---|---|---|
| View own records/tasks | ✅ | ✅ | ✅ | ✅ (read-all) | ✅ |
| View anggota tim yang ditugaskan (lintas divisi) | ❌ | ✅ | — (sudah se-divisi) | ✅ read-only | ✅ |
| View division-wide | ❌ | ❌ | ✅ | ✅ read-only | ✅ |
| View cross-division / all clients | ❌ | ❌ (hanya klien anggota tim) | ❌ (see notes) | ✅ read-only | ✅ |
| Edit auto-computed fields | ❌ nobody — system only | ❌ | ❌ | ❌ | ❌ |
| Manage OKR | ❌ | ❌ | ❌ | ✅ | ✅ |
| Manage employees / role mapping | ❌ | ❌ | ❌ (roster: divisi **HR**, lihat catatan) | ❌ | ✅ (+ system admin) |
| Aktifkan SPV / Lead (layered) | ❌ (divisi **HR**: ✅) | ❌ (divisi **HR**: ✅) | ❌ (divisi **HR**: ✅) | ✅ | ✅ |
| Atur anggota tim seorang Lead | ❌ (divisi **HR**: ✅) | ❌ (baca timnya sendiri; divisi **HR**: ✅) | ✅ hanya Lead sedivisi (divisi **HR**: semua) | ✅ | ✅ |
| Read audit trail | ✅ **own entries only** | ✅ own + entri yang aktornya anggota tim | ✅ own division (by entry's actor) | ✅ read-all | ✅ read-all |

> **2026-12-26** (`docs/decisions/2026-12-26-od-hr-akses-layered-role-lead-spv.md`): Direktur, OD,
> dan divisi **HR** (semua level) mengelola layered SPV/Lead per karyawan dan anggota Tim Lead.
> OD/HR tidak mengubah akun Direktur atau akses SPV/Lead dirinya sendiri. Role mapping global dan
> layered OD/Direktur tetap khusus Direktur.

### Lead (tim) — tabel & aksi (2026-12-15)

> Baca (RLS, policy tambahan `<tabel>_lead_tim`): `clients`, `client_platforms` (invarian §45 tetap:
> toko terlihat ⇔ klien terlihat), `services`, `contracts`, `client_health_snapshots`,
> `client_milestones`, `optimization_tracker`, `ad_campaigns`, `ads_decision_log`, `strategi`
> (+ anak lewat `jwt_can_read_strategi`), `plan`/`plan_satuan` (+ anak lewat `jwt_can_read_plan`),
> `weekly_result_recap` (+ `jwt_can_read_recap`), `brand_deck` (+ anak), `interview` + 11 tabel anak,
> `briefs` + `brief_*`, `assets`, `asset_block_requests`, `creative_tahap_tugas`, `scs_tasks`,
> `store_ops_skus`, `internal_tasks`, `daily_activities`, `performance_snapshots`, `audit_log`,
> `employees`, view `interview_verdict`. "Milik tim" = PIC/pemilik baris (AM klien, PIC brief/aset/
> tugas, pelaku aktivitas, staff KPI, aktor audit) adalah anggota tim AKTIF.
>
> Aksi Lead atas entitas timnya: buat/batal Penugasan ke anggota tim; putuskan block request yang
> diajukan anggota tim; eksekusi Task/Stage/KOL booking/Store Op SKU yang PIC-nya anggota tim
> (dalam divisinya sendiri); request Hold/Void/Closure layanan klien AM anggota tim; kelola komplain
> klien AM anggota tim; tulis Plan & Rekap Mingguan klien AM anggota tim (cermin
> `jwt_can_write_plan/recap`); toggle ROAS Health klien anggota tim. **SPV saja**: approve
> Hold/Void/Closure (Closure: 2026-12-29), reopen Rekap, reset password, kelola slot/ketidaktersediaan Creative, SCS review,
> semua gerbang Sales/Finance/PX/PDT.

> ### Audit trail scope — O46 decided, fixed, applied, and VERIFIED live 2026-07-30 (`docs/DECISIONS.md`)
> `audit_log` visibility follows the universal pattern literally, and the two edges matter:
> - **Staff = own entries only.** Scope is the entry's **actor**, not the entity it describes.
>   Consequence, stated deliberately rather than discovered later: an entity's history panel
>   (e.g. Creative Asset) is **partial** for a staff viewer — they see their own transitions,
>   not their lead's approval. That is PRD behaviour, not a defect. Making it whole is a PRD
>   change plus its own ticket, not an RLS patch.
> - **SPV = division-wide** (dulu "Lead/SPV"; sejak 2026-12-15 lengan ini `jwt_is_spv()`), resolved from the **entry actor's** division. **Lead** (tim) membaca entri yang aktornya anggota timnya (`audit_log_lead_tim`). Added by migration
>   `20260730091540` and made to actually fire by `20260730120433`; before them, a lead could not
>   read their own division's trail at all.
>
> ✅ **This row IS true in production, and that was proven by probe rather than assumed.**
> `20260730091540` shipped **dead**: it compared `employees.divisi` (an **HRIS department**, `SALES`)
> against `jwt_division()` (a **CDPS division**, `Sales`) — two vocabularies bridged by
> `role_mappings` — so `EXISTS(...)` was always false and both lead arms never fired. A read-only
> probe of live found it; the local tests did **not**, because their fixture used the CDPS spelling
> and so matched by coincidence. `20260730120433_fix_o46_division_resolution.sql` resolves both sides
> through `public.employee_claims()` — the same function that populates the JWT claims, so the two
> sides cannot diverge again. It was **applied to live `CDPS SG` 2026-07-30 12:04 UTC** and the
> post-apply probe (8 scenarios, both controls green) confirms the arm now fires: Sales lead
> `2101180004` reads **36** division rows where own-only would be **32**, cross-division Creative lead
> still reads **0**, and Sales **staff** still reads **0**.
>
> The `jwt_division() <> ''` guard in that migration is **load-bearing, not defensive tidiness**:
> **7** live employees currently resolve to an empty division, so without it any empty-division lead
> would match all of them. Probed: empty-division lead reads **0**.
>
> Enforced in the DB (`audit_log_select`), locked by `supabase/tests/rls_checks.sql` checks 21–23 —
> including a guard check that goes **red** if anyone widens staff beyond own-entries without a
> `DECISIONS.md` row. `audit_log` is append-only (trigger `audit_log_no_delete`); there is no write
> policy and no mutation path (house rule #3).
>
> ⚠️ **Known narrower-than-spec elsewhere: `O48`.** A survey of every `SELECT` policy found **36 of
> 45** carry no lead/division arm at all — including `assets_select` and `employees_select`, where a
> Lead/SPV cannot see their own division's rows. Direction is always **narrower**, so there is no
> leak; but until O48 is decided, "Lead/SPV = division-wide" above carries an arm **only on
> `transactions`/`audit_log`, and is aspirational for the rest.** Do not read this table as fully
> enforced house-wide.
>
> 🟠 **Update 2026-07-30 — the survey number itself was off, and O48 is now partly decided.**
> Re-measured against live: **35 of 45** carry no lead/division arm (not 36), **10** do (not 9), and
> **3 of the 35 are deliberately not division-scoped** (`notifications` is personal by design;
> `master_services`/`master_service_versions` are the public MSL catalog) — so the real candidate
> count is **32**. Full classification: `docs/handoff/O48_ANALISIS_KEPUTUSAN.md`.
>
> **Grup C + D (6 policy) were decided and implemented** — migration `20260730160000`,
> **not yet applied to live**. Grup D matters most: four M14 routes read through `readAsActor`, so
> RLS actually bites, and `GET /performance/teams/{division}` was averaging only the rows that
> survived RLS and rendering that as the **team** average — a wrong number that looks right, not an
> empty page. Grup A/B/E remain **open**. Until `20260730160000` is live, the M14 rows in the table
> above are aspirational.
>
> **36 of 45 is the correct figure again as of `20260730120433` being live.** Between
> `20260730091540` and that fix it was briefly **45 of 45**: the arm existed in both policies' text
> but resolved division through the wrong vocabulary, so it never fired. That interval is worth
> keeping on the page because of what it exposed — **the O48 survey counts policy TEXT, not whether
> the arm actually fires.** A future survey that recounts text alone will make the same mistake; the
> only thing that distinguished 36 from 45 was a probe against live data.
>
> ⚠️ **One caveat on the evidence, stated rather than left implicit:** the probe exercised the
> `audit_log` arm against real rows. `transactions` is **empty in live (0 rows)**, so its arm is
> verified only by the shared helper (`private.jwt_division_owns_client`, same
> `employee_claims()` resolution, unit-covered by `rls_checks`) and **not** by live data. Re-probe it
> once transactions exist.


> ### Roster karyawan — Lead HR menulis mutasi & resign (2026-08-10 + 2026-09-10)
>
> **2026-12-15:** hak "Lead HR" di bawah kini dibaca sebagai **"SPV HR"** untuk lengan RLS
> `employees_select` (`jwt_is_spv() AND jwt_division() = 'HR'`). Gerbang TULIS mutasi/resign
> (`permission.canManageHr`) sejak 2026-09-14 sudah = Director ATAU divisi HR level apa pun, jadi
> tidak berubah. Konsekuensi: pemegang HR yang menjadi **Lead** (bukan SPV) hanya MEMBACA roster
> dirinya + anggota timnya — kecuali ia juga OD (contoh Arsy 2026-12-15: layered OD ⇒ read-all).
> Baris "Manage employees / role mapping" di atas tetap **Director** untuk `role_mappings` dan
> layered role. Yang punya satu pengecualian bernama adalah **roster karyawan**:
> `admin.canManageEmployeeAssignment` (`packages/domain/src/admin.ts`) mengizinkan **Director
> ATAU Lead divisi CDPS `HR`** untuk (a) **mutasi** — menyunting `divisi`/`jabatan`, sejak
> keputusan pemilik 2026-08-10 — dan (b) **resign** — mencabut akses secara permanen, ketokan
> pemilik 2026-09-10. Gerbangnya satu predikat untuk keduanya: mencabut akses dan memindahkan
> divisi adalah otoritas HR yang sama, dan predikat kedua hanya akan jadi hal kedua yang harus
> dijaga sejalan.
>
> **OD tidak termasuk, dan itu memang keputusannya.** Pemilik ditanya langsung dan memilih
> Director + Lead HR; invarian "OD tidak pernah menulis" (`permission.canWrite` /
> `canManageAdmin`) **tidak disentuh**. OD tetap membaca roster dan riwayatnya.
>
> **Membaca menyertai menulis.** `admin.canReadAdmin` ikut membawa lengan HR sejak 2026-09-10,
> dan `employees_select` diberi lengan `jwt_is_lead() AND jwt_division() = 'HR'` (migrasi
> `20260929010000`). Sebelum itu Lead HR boleh memutasi tapi hanya bisa membaca baris dirinya
> sendiri — otoritas menulis yang tidak bisa menemukan subjeknya. Lengan HR itu **seluruh
> tabel**, bukan per-divisi seperti lengan Sales/Account, karena HR memang mengelola roster
> semua divisi. Ledger O48 di `supabase/tests/rls_checks.sql` karena itu **menyusut** satu baris.
>
> ⚠️ **Password TIDAK ikut.** `auth.canManagePasswords` / `adminMayManage` tidak berubah: HR
> membaca roster, tapi tidak me-reset password siapa pun di luar divisi terpetakannya — itu
> eskalasi hak lewat pengambilalihan password, dan `adminMayManage` sudah menolaknya untuk
> setiap Lead lain. Di halaman Karyawan, kolom kredensial baris yang tak boleh ia baca tampil
> `—`, bukan "Belum".
>
> 🟠 **Nol pemegang sampai pemilik memetakannya.** Belum ada baris `role_mappings` nyata yang
> menunjuk divisi `HR` (`supabase/seed/role_mappings_riil.csv` sengaja tidak disentuh — isinya
> pemetaan sungguhan, dan pasangan HRIS `divisi,jabatan` HR yang asli tidak diketahui dari
> repo). Fixture `supabase/seed.sql` punya `EMP-0011` (`HR`/`HR Head`) supaya tes gerbangnya
> tidak hanya pernah menguji cabang Director. Sampai Director membuat pemetaan riilnya lewat
> `/admin/role-mappings`, mutasi & resign praktis Director-only.

### Layered `sales_admin` — kapabilitas SEMPIT per-orang (2026-11-24)

> Feedback Sales Admin 2026-11-18; keputusan `docs/decisions/2026-11-24-sales-admin-capability.md`.
> Baris `employee_layered_roles (role = 'sales_admin')`, dirambatkan ke klaim JWT
> `app_metadata.sales_admin` (migrasi `20261230010000`). **Bukan level** — tidak dibaca
> `isLead` / `canReadAll` / `canReadDivision`; setiap gerbang yang menghormatinya memanggil
> `permission.isSalesAdmin` secara eksplisit.

| Capability | Sales staff | Sales lead/SPV | **Sales staff + `sales_admin`** |
|---|---|---|---|
| Baca `clients` (Direktori Klien) | own (PIC/pembuat) | seluruh divisi | **SELURUH klien** (RLS `clients_select`) |
| Baca `client_platforms` (toko) | own | seluruh | **SELURUH** (cermin §45) |
| Baca `contracts` (CTR-) | own (`jwt_owns_client`) | seluruh | **SELURUH** (RLS + `canReadContract`) |
| Tambah / ubah jendela kontrak (`POST /clients/{id}/contracts`, `PUT /contracts/{id}`) | ✗ | ✗ | **✓ klien mana pun** (`canManageContractWindow`; kunci `MSG_WINDOW_LOCKED` setelah Strategi tetap berlaku; audit `create`/`update` tetap ditulis; dikonfirmasi pemilik 2026-11-24) |
| Isi / ganti **link SPK** transaksi (`POST /transactions/{id}/contract`) — keputusan pemilik: "SPK" = link dokumen transaksi | PIC / anggota alokasi | ✓ | **✓ klien mana pun** (`canAttachContract`; audit `contract_attached`) |
| Baca link SPK klien orang lain | — | via RLS | **✓ hanya link + id transaksi** (`finance.spkLinkOfClient`), bukan nominal/status |
| Attach/detach Service ke kontrak | ✗ | ✗ | ✗ (`canWriteContract` tidak berubah) |
| Approval negosiasi | ✗ | ✓ | ✗ |
| Reassign Sales / Commission PIC | ✗ | ✓ | ✗ |
| Edit profil / baseline / target klien | — | — | ✗ (tidak berubah) |
| Kinerja Sales / target | own | divisi | own (tidak berubah) |
| `services` / `transactions` / `installments` / alokasi | own | divisi | own (tidak berubah) — bagian itu tampil kosong pada Client Record klien orang lain |
| Verifikasi Finance, data divisi lain, OD/Director | ✗ | ✗ | ✗ |

**Menambah klien:** lewat jalur closing yang sudah ada (lead → attempt → closing atas nama
sendiri) — keputusan pemilik 2026-11-24 opsi (a), `docs/decisions/open/sales-admin-tambah-klien.md`.
Tidak ada jalur bypass `clients`.

## Per-module specifics (exceptions & named rights)
| Module | Rule |
|---|---|
| M0 Sales | Salesperson: own attempts only. **Negotiation approval: Superior (Sales Head/SPV) only.** Closing: Primary Salesperson; allocation Σ=100% enforced. **Kinerja Sales (M0 §7.1, S-01):** Sales staff = own row only (`prospect_attempts`/`clients`/`transactions`/`installments`/`sales_targets`); Sales lead/SPV = **whole division** on all five, matching the Finance/Account precedent (`jwt_is_lead() AND jwt_division() = 'Sales'`) — closed 2026-08-29, was previously staff-only-in-practice for a Head/SPV reading under RLS (`DECISIONS.md` Kinerja Sales #1). OD read-all + **writes Sales OKR** (`sales_targets`, the one write path a pure-OD account has here); Director full. |
| M1 Leads | Marketing imports (campaign must be `[Active]`); Sales claims/registers; bad-lead evaluation per M1 roles. **Leads Database terbuka untuk Sales di semua level** (keputusan pemilik 2026-08-06): gate endpoint mengizinkan, RLS `leads_select` yang mempersempit — staff hanya lead yang ia daftarkan / ia pegang. Pool tetap `[Pool]` saja; lead scouted eksklusif (M1 §6 rule 3). **Log aktivitas (`ACT-`)**: menulis = pemilik attempt / Sales Lead / Director (`canWriteAttempt`); membaca = kembar `prospect_attempts_select` (pemilik, penulis, Head sedivisi, OD/Director). Append-only untuk semua peran, termasuk Director. |
| M2/M3 Marketing & Campaign | Marketing Staff: own campaigns/records only. Marketing Lead: all + **reassign campaign ownership**. Sales: read-only campaign label. Execution: read-only trace. |
| M4 Client Record | (2026-12-15: "Account Lead" = **SPV Account**; Lead (tim) = own + klien AM anggota tim, read.) Locked identity fields: **correction only by Account Lead or OD**, logged. Baseline GMV correction: **OD only**. Target GMV/Marketing Budget: **Account**, logged. Sales PIC & Commission/Payment PIC reassign: **Sales Lead**, logged. Sales Staff: own clients only; allocation members get read-only visibility. |
| M5 Finance | **Only Finance sets authoritative Payment Status.** Pre-verification records visible to Finance only. `[Bermasalah]` resolution: **joint SPV Finance + SPV Account**, escalate Director on disagreement. **Transaction change (scheme/schedule): SPV/Head Finance FILES, only a Director APPROVES** — approval is what applies it (M5-OA-7, owner decision 2026-08-04). Finance staff cannot file; Sales/Account cannot even read the approval queue. |
| M6 Account | AM: assigned clients; Account Lead (= **SPV Account** sejak 2026-12-15): all; **Lead (tim)**: own + klien AM anggota tim (antrean layanan, strategi, komplain). AM assignment: **manual by SPV**. Strategy approval gate per M6. Complaint logging: AM (WhatsApp door) / Sales / Portal contact. |
| M7/M8/M9 Execution | PIC: own Assets/Bookings/Brief-as-task. Review/approve: AM/Team Leader per module. KOL escalation final call on disagreement: **SPV/Head Account**. |
| M10 Live Stream | AM creates/reconciles Sessions; SPV owns vendor follow-up; vendor has **no access**. |
| M11 Board | (2026-12-15: Lead (tim) melihat My Tasks & Client Board anggota timnya.) **Dependency create: AM or SPV/Account Lead only** (not division staff). Client Board: AM/SPV/OD/Director all clients; Staff only Clients where they're a PIC. |
| M12 Tasks | **`[Blocked]` transition: SPV (se-divisi) / Lead (hanya permintaan anggota timnya, 2026-12-15)**; staff/AM submit block requests. SLA Target set at breakdown by Team Leader/SPV. |
| M13 Health | Visibility: AM/SPV/OD/Director. **Not client-facing** except band label via M15. ROAS toggle: AM/SPV per client. |
| M14 Performance | Staff: own score (always with full breakdown); SPV: divisi; Lead (2026-12-15): anggota timnya; OD/Director: everyone. KPI weight config: **admin UI** (Yohan/HR-level) — Director all role types; **OD (COO layer) for role `Sales` only** (2026-11-06 `sales-kpi-m14-bobot-default`, default equal weights until set). |
| M15 Portals | Client contacts: strict allow-list only (Service Progress relabeled, embedded reports, Health band, complaint form). **Block-approval queue: SPV (divisi) / Lead (anggota timnya, 2026-12-15).** Management Dashboard: Director/OD/management, read-only. **Team Portal Sales: Head Sales/Director see a read-only service-status board (`GET /portal/team/layanan`, 2026-11-06 `portal-tim-progres-layanan-sales`). Since 2026-11-27 (`sales-pic-delivery-klien-baca`) every Sales staff sees the same board filtered server-side to clients where they are Sales PIC, and reads those clients' Unified Board (`GET /board`, RLS arm `briefs_select`) and Riset & Interview LOG (`GET /interview?client_id=`, no score; full record stays Account-only) — read-only.** |
| PX-M2a Product Exchange | **Eligibility policy (`px_eligibility_policy`): Director ONLY** — read AND write, `productexchange.canKelolaPolicy` (preseden `adsscanner_benchmark`, BUKAN pola OD-baca/Director-tulis — kalibrasi ini langsung menggerakkan gerbang uang M3). Append-only: `aktif` tidak pernah dibalik, versi aktif = versi tertinggi yang aktif. **Shop ID (`client_platforms.shop_id`): Account Lead/Director OR the client's owning AM** (`productexchange.canIsiShopId`) — WIDER than `client.canEditProfile` (Account Lead/OD/Director only) used for the rest of the Platform row, a deliberate separate gate (docs/DECISIONS.md 2026-09-12), not a piggyback. |
| PX-M3-B Product Exchange | **Konfirmasi kategori (`px_sku_kategori`, halaman Kandidat PX): lingkup SAMA `canIsiShopId`** — `productexchange.canKonfirmasiKategoriSku` (AM pemilik klien ATAU lead Account/Director), predikat SENDIRI bukan alias (jangan menumpang). **Kandidat PX (`GET /px/kandidat`): scoping di DOMAIN, bukan gerbang binari** — AM melihat kliennya sendiri, Lead Account/Director/**OD** melihat semua (`listKandidat`, `clients.assigned_am_id`). **Katalog PX + laporan `kreator_kosong`: Lead Account/Director/OD SAJA** (`productexchange.canLihatKatalogPx`) — AM staff TIDAK melihat (beda dari Kandidat: katalog adalah bacaan agregat lintas klien, bukan alat kerja per-klien). **Bridge coverage (`POST /internal/bridge/px-coverage`) dan tick (`POST/GET /internal/px/evaluate/tick`): BUKAN aktor berlogin** — secret bersama (`BRIDGE_PX_SECRET`/`PLAN_TICK_SECRET`+`CRON_SECRET`), fail-closed bila tidak dikonfigurasi. Nav: `/px/kandidat` = AM divisi Account (staff/lead) + Director; `/px/katalog` = Lead Account/Director/OD. |
| Draft Kontrak (SPK) Otomatis | Keputusan `docs/decisions/2026-12-15-draft-kontrak-otomatis.md` + `2026-12-15-draft-kontrak-sales-head-cena.md`. **Sales Head = satu karyawan yang dikonfigurasi** (`kontrak_pengaturan.sales_head_employee_id`, diisi skrip `supabase/scripts/2026-12-15_set_sales_head.sql`) dan harus aktif — BUKAN level/role; Lead divisi Sales lain tidak mendapat akses kontrak apa pun karena level-nya. **Tulis Data Kontrak / Buat Ulang / Ajukan Review / Batalkan / catat penyimpangan:** pemilik attempt, Sales PIC, anggota alokasi (ketiganya divisi Sales), Sales Head yang dikonfigurasi, `sales_admin`, Director (`kontrak.canWriteKontrak`). **Finalkan:** Sales Head yang dikonfigurasi **atau Director** (`kontrak.canFinalkan`; edge `[Direview]→[Final]` tanpa `require_lead`, gerbang di domain; Director ditambahkan keputusan pemilik 16 Des 2026 `2026-12-16-draft-kontrak-director-final.md`); Sales Head belum diatur ⇒ non-Director mendapat `[Sales Head untuk kontrak belum diatur — hubungi Director]`, hanya Director yang bisa memfinalkan; ada penyimpangan KUNING ⇒ ditolak sampai semua KUNING disetujui Director. **Setujui KUNING:** Director. **Baca:** + Finance (read-only), OD (read-only); **AM klien: hanya draft `[Final]` setelah closing**, tanpa Lembar Data (NIK/NPWP/NIB); Sales lain, divisi delivery, dan **portal klien: tidak ada akses**. **Peta layanan → varian:** ubah = Director & `sales_admin`; lihat = Sales, Finance, OD/Director. **Follow-up 3 (`docs/decisions/2026-12-16-draft-kontrak-paket-v22.md`):** peta varian dicabut, diganti katalog paket + peta nama jasa (read-only, isi lewat migrasi seed; lihat = Sales, Finance, OD/read-all, `sales_admin`, Director — `kontrak.canBacaKatalog`). **Baca** ditambah **SPV divisi Sales** (semua kontrak Sales) dan **Lead** yang timnya (`lead_team_members`, #615) memuat pemilik/pembuat/Sales PIC/anggota alokasi — keduanya baca saja. Pilih paket & isian draft / pilih paket manual layanan / MSA+SOW = penulis (`canWriteKontrak`). Unduh `.docx` = signed URL ≤ 5 menit, setiap unduhan tercatat audit. RLS SELECT-only (`private.jwt_kontrak_pihak_sales`, `private.jwt_can_read_kontrak_draft`, lengan Sales Head `private.jwt_is_sales_head_kontrak()`; `kontrak_pengaturan` tanpa grant ke `authenticated`), tulis hanya lewat domain; `rls_checks` §55. |

## Test-suite note
For every endpoint, generate cases: (allow) the named role, (deny) one role below it, (deny) cross-division same-level, (allow-read-only) OD, (allow) Director. Layered-role case: one fixture employee who is Staff+OD must get write access from Staff scope and read access from OD scope, never write from OD.
