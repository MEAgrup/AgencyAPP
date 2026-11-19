# PROMPT EKSEKUSI — "Tugas Grok Bot" (CDPS)

Berkas ini adalah prompt lengkap untuk sesi Claude Code baru (model Opus) yang
mengerjakan plan `docs/plan/PLAN_TUGAS_GROK_BOT.md` (v4, disetujui pemilik
2026-11-09). Salin seluruh bagian **§A** ke chat baru sebagai pesan pertama.
Bagian **§B–§H** adalah lampiran yang dirujuk §A — ada di repo, jadi tidak
perlu ditempel.

---

## §A. Prompt untuk ditempel di chat baru

```text
Kamu mengerjakan repo MEAgrup/AgencyAPP (CDPS). Baca dulu, urut:
1. CLAUDE.md (aturan rumah — mengikat).
2. docs/plan/PLAN_TUGAS_GROK_BOT.md (plan v4, DISETUJUI — spesifikasi fitur).
3. docs/plan/PROMPT_EKSEKUSI_TUGAS_GROK_BOT.md §B–§H (cara kerja sesi ini: urutan PR, anggaran konteks, aturan merge, migrasi live di akhir, daftar pertanyaan akhir).
4. docs/handoff/HANDOFF_GROK_BOT_SESI*.md bernomor TERTINGGI bila ada — itu posisi sebenarnya; lanjutkan dari sana, jangan ulang PR yang sudah merge.

Tugas: implementasikan modul "Tugas Grok Bot" persis sesuai plan v4, dipecah menjadi PR berurutan sesuai §C, masing-masing di-merge otomatis saat CI hijau (§D). Seluruh fitur berada di balik flag GROKBOT_ENABLED yang default MATI sampai pemilik menyalakannya.

Aturan sesi:
- Anggaran konteks 600 ribu token (§B). Jaga konteks kecil: jangan baca berkas besar utuh, pakai Grep/Read ber-offset, delegasikan eksplorasi ke subagent, tulis handoff setelah tiap PR merge, dan compact sesudahnya. Bila konteks mendekati 500 ribu, selesaikan PR yang sedang berjalan, tulis handoff, lalu berhenti dan minta saya membuka sesi baru dengan prompt yang sama.
- JANGAN bertanya di tengah jalan. Pakai default yang tertulis di plan §16 dan §F; catat setiap asumsi sebagai berkas di docs/decisions/open/. Semua pertanyaan dikumpulkan dan diajukan SEKALI di akhir, setelah tidak ada pekerjaan terbuka (§G).
- Migrasi ke DB live Supabase (CDPS SG) HANYA di akhir, setelah semua PR merge dan tidak ada tiket terbuka, lewat apply_migration dengan berkas yang sudah ada di repo — bukan psql, bukan supabase db push (§E). Berkas migrasinya sendiri tetap masuk repo di PR-2 karena CI membangun DB sendiri.
- Jangan menyentuh archive/backend-go/**, jangan menulis Go, jangan reimplementasi engine sm_transition di TS, jangan menambah baris ke KNOWN_GAPS, jangan melewati/mematikan tes untuk membuat CI hijau.
- Jangan menyalakan GROKBOT_ENABLED, mengubah env Vercel production, atau mengubah konfigurasi Grok Bot — itu tindakan pemilik, masuk daftar pertanyaan akhir.

Mulai dari §C PR-1. Laporkan singkat setiap PR yang merge (nomor PR, isi, hasil CI). Di akhir, kirim laporan sesuai §H.
```

---

## §B. Anggaran konteks 600 ribu token

Sesi ini dibatasi 600 ribu token konteks supaya auto-compact tidak terjadi
pada titik yang buruk. Disiplin yang diminta:

1. **Baca selektif.** `ci.yml` 660 baris — baca hanya langkah gerbang hitung
   (`Verify migration seed counts`, `Verify table count`, `Verify entity_prefix
   registry`) lewat Grep + Read ber-offset. `docs/STATE_MACHINES.md`,
   `docs/DATA_MODEL.md`, `CDPS_Build_Plan.md` dibaca per bagian yang diubah
   saja. Template Penugasan Internal (`20260814110000_penugasan_internal.sql`,
   `packages/domain/src/internaltask.ts`, FE `penugasan/**`) dibaca satu kali
   lalu dipakai sebagai pola; jangan dibaca ulang tiap PR.
2. **Delegasikan eksplorasi** ke subagent `Explore` bila perlu memindai
   banyak berkas; terima kesimpulannya, bukan isi berkasnya.
3. **Handoff setelah tiap PR merge**: tulis
   `docs/handoff/HANDOFF_GROK_BOT_SESI<N>.md` (N bertambah per sesi; satu
   sesi boleh menambah bagian "PR-k selesai" ke berkas yang sama) berisi: PR
   yang merge (nomor + commit), keputusan/asumsi yang dibuat, angka gate
   terbaru (tabel/prefix/mesin/event), apa yang belum, dan pertanyaan yang
   terkumpul. Berkas ini dikomit di PR berikutnya (atau PR kecil sendiri bila
   sesi berhenti).
4. **Compact sesudah handoff** ditulis, bukan sebelum.
5. **Ambang berhenti**: ≈500 ribu token terpakai ⇒ selesaikan PR berjalan,
   tulis handoff, berhenti, minta sesi baru. Jangan memulai PR baru di atas
   ambang itu.
6. Output tool yang panjang (log CI, hasil tes) diringkas; jangan ditempel
   utuh ke percakapan.

---

## §C. Urutan PR (berantai, satu per satu)

Setiap PR **bercabang dari `main` SETELAH PR sebelumnya merge** (rantai,
bukan paralel) karena semuanya menyentuh berkas bersama (`ident.ts`,
`notification.ts`, `ci.yml`, `db-rebuild.sh`, `wire.ts`, `nav.ts`). Nama
branch: `claude/grok-bot-pr<k>-<slug>`. Judul PR mengikuti gaya repo:
`feat(grokbot): … (M21 §x)` / `docs(grokbot): …`. Setiap PR wajib hijau di
kelima job CI (`web-internal`, `web-client-portal`, `api`, `core-engines`,
`db-and-migrations`) sebelum merge.

Bila PR plan ini (`claude/grok-bot-task-integration-9re0qa`) belum merge saat
sesi dimulai, PR-1 bercabang dari branch itu dan menyertakan kedua berkas plan;
jika sudah merge, bercabang dari `main`.

### PR-1 — Dokumen & keputusan (plan T0; nol kode)
- `docs/prd/CDPS_Module21_Tugas_Grok_Bot.md`: PRD modul yang menyalin §0, §5–§12, §16 plan ke format PRD repo (lihat `CDPS_Module19_Creative_Daily_Ops.md` sebagai pola). Status, edge, pesan BI `[...]` persis plan §8.
- `docs/prd/CDPS_Build_Plan.md` §1: baris 21 untuk M21 (pola baris 19/20).
- `CLAUDE.md` paragraf pembuka: tambahkan **M21** (Tugas Grok Bot — penghubung task + chat ke Grok Bot yang sudah ada; plan `docs/plan/PLAN_TUGAS_GROK_BOT.md`).
- `docs/decisions/2026-11-09-tugas-grok-bot.md`: keputusan pemilik (K-1..K-10, R-1..R-7 plan §4) termasuk **penutupan K-3b** (Lead divisi baca task divisinya mengikuti `canReadDivision` + pola `internal_tasks_select`, F18).
- `docs/decisions/open/grokbot-akun-dan-izin.md` (inventaris K-7, B10, paket Vercel B6), `docs/decisions/open/grokbot-retensi.md` (K-4b), `docs/decisions/open/grokbot-mitigasi-b5.md` (K-11), `docs/decisions/open/grokbot-mcp-auth.md` (B1/K-12). Isi: pertanyaan, default yang dipakai sementara, siapa yang memutuskan.
- `docs/integrations/GROK_BOT_SETUP.md`: `plugin.json` + `mcp.json` dengan `${CDPS_MCP_TOKEN}` (plan §10b jalur 1), teks instruksi routine (plan §10a `mcp.aturan`), langkah pemasangan jalur 1/2/3, runbook rotasi secret, penjelasan sweeper CDPS vs routine Grok Bot (plan §9).
- `docs/STATE_MACHINES.md` **§26** `grok_task` (mesin #37) dan `docs/DATA_MODEL.md` §1 (prefix `GBT`, 7 tabel) — boleh ditandai "menunggu migrasi PR-2".
- `apps/api/.env.example`: blok `GROKBOT_*` (semua variabel plan §9/§11 dengan default tertulis sebagai komentar; nilai kosong).
- Acceptance: nol perubahan kode; CI hijau (dokumen tidak mengubah gate).

### PR-2 — Migrasi (berkas), core, domain (plan T2 bagian backend)
- `supabase/migrations/<YYYYMMDDHHMMSS>_m21_tugas_grok_bot.sql`, nomor unik > `20261223010000` dan lolos `scripts/check-migration-versions.sh`. Isi, mengikuti templat `20260814110000_penugasan_internal.sql` bagian per bagian: prefix `GBT` ke `entity_prefix`; mesin #37 `grok_task` ke `sm_machines/sm_edges/sm_terminal_states` dengan 10 edge plan §8 (SISTEM-only edge digerbang di domain, bukan `require_lead`); 7 tabel plan §7 dengan CHECK status↔jangkar; trigger beku `grok_tasks_beku`; `forbid_mutation()` pada `grok_messages`, `grok_results`, `grok_task_links`, `grok_tool_calls`; partial UNIQUE `grok_runs(task_id) WHERE status IN ('antre','dikirim','berjalan')`; RLS 4-arm plan §7 pada `grok_tasks` + policy anak via EXISTS; `GRANT SELECT TO authenticated` setiap tabel, `REVOKE ALL FROM anon`; katalog notifikasi **v24** (+3: `grok.pertanyaan`, `grok.hasil_siap`, `grok.gagal`) dengan baris `notif_catalog_versions`.
- Gate dinaikkan **dalam commit yang sama** di `.github/workflows/ci.yml` DAN `scripts/db-rebuild.sh`: tabel 188→**195**, prefix 45→**46**, mesin 36→**37**, event 85→**88**; tambahkan komentar riwayat sesuai gaya berkas.
- `packages/core/src/ident.ts` (`GBT`), `packages/core/src/notification.ts` (v24, uji katalog), `packages/core/src/grokbot-tools.ts` (skema 3 tool + validasi argumen, pure).
- `packages/domain/src/grokbot.ts`: `create`, `list`, `get`, `listMessages`, `draft*`, `kirimFeedback` (batch → pesan immutable → run baru), `terimaHasil`, `batalkan`, `setMembers`, `toolGet/toolPostMessage/toolSubmitResult` (gerbang `run_id` hidup = statement heartbeat plan §9), `claimAndDispatch` (port `fetchImpl` diinjeksi, belum dipakai route), `sweep` (jendela WIB via `packages/core/src/tz.ts`, idle 1 query), gate role 1:1 dengan RLS (`canReadAll ∨ canReadDivision ∨ pembuat ∨ kolaborator`; tulis = pembuat/kolaborator; terima = pembuat; batal = pembuat ∨ `isLead`). Ekspor di `index.ts`.
- Tes `grokbot.test.ts` (integration, pola tes domain yang ada): transisi 10 edge + penolakan edge tak sah dengan pesan BI; permission per role (staff lain, lead divisi sama/beda, OD, Director, kolaborator, vendor/klien-portal = ditolak); immutability (UPDATE/DELETE pesan/hasil ditolak); draft mutable; batch = 1 run; konkurensi (1 run aktif per task, `MAX_INFLIGHT`); lease/stuck/retry/`[Gagal]`; dedupe `client_message_id`; sweeper idle & jendela.
- `supabase/tests/rls_checks.sql` / `immutability_checks.sql`: tambah pemeriksaan tabel baru mengikuti pola berkas.
- Acceptance: `db-and-migrations` hijau dengan gate baru; `packages/db/src/ident.registry.test.ts` hijau (prefix TS = DB).

### PR-3 — API, MCP server, webhook, antrean (plan T3) — di balik flag
- `apps/api/src/lib/grokbot-flag.ts`: `GROKBOT_ENABLED !== '1'` ⇒ semua route modul mengembalikan 404 JSON `{ok:false, error:'[integrasi Grok Bot belum dikonfigurasi]'}`; tick & status tetap boleh menjawab "nonaktif".
- `apps/api/src/lib/wire.ts` (`grokTaskToWire`, `grokMessageToWire`, `grokResultToWire`, `grokRunToWire`, `grokDraftToWire` — snake_case, `null` eksplisit), `http.ts` (`GrokTask{Validation,Forbidden,NotFound,Conflict}Error` ke `STATUS_BY_ERROR_NAME`), `grok-mcp-auth.ts` (bearer constant-time, env kosong ⇒ 401), `grok-webhook.ts` (adapter POST, timeout 10 s, redaksi error), `token-equal.ts` bila `tokenEqual` perlu dipakai bersama.
- Route plan §13: `grok-tasks/**` (list/create/get/messages/drafts/kirim-feedback/terima/batal/members), `grok-mcp/route.ts` (Streamable HTTP stateless: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`; `GET` 405; `DELETE` 204), `internal/grok-bot/tick` (`tickSecretOk`), `internal/grok-bot/status`. `claimAndDispatch` dipanggil pada tiga pemicu plan §9 (create, kirim-feedback, pelepasan slot di tool call).
- `apps/api/vercel.json`: cron `0 1-11 * * 1-5` → tick (opsi (a) plan §9). Bila paket Vercel ternyata tidak mengizinkan cron per jam (B6), tetap komit jadwalnya dan catat di pertanyaan akhir — jangan memasang `pg_net` tanpa persetujuan.
- Tes route (pola `apps/api/src/**/*.test.ts`): auth 401/403, bentuk wire (`shape-parity.test.ts`), flag mati ⇒ 404, MCP `tools/list` & `tools/call` dengan `run_id` mati ⇒ `run_tidak_aktif`, webhook adapter dengan `fetchImpl` palsu (200 tidak mengubah status; 401 ⇒ `[Gagal]`), tick idle.
- Acceptance: `api` + `db-and-migrations` hijau; `route-parity.test.ts` masih lolos (FE belum ada ⇒ tidak ada path baru yang dipanggil FE).

### PR-4 — Frontend `web-internal` (plan T2 bagian FE + §6)
- `src/app/(shell)/grok-bot/page.tsx` (daftar), `src/app/(shell)/grok-bot/[id]/page.tsx` (detail: chat, panel draft + "Kirim feedback" aktif hanya di `[Menunggu User]`/`[Hasil Siap]`/`[Gagal]`, kartu hasil per versi, terima, batal, riwayat run), `src/lib/grokbot.ts` (data layer; pola `lib/penugasan.ts`), `src/lib/nav.ts` entri "Tugas Grok Bot" di seksi **MEA AI Tools** + baris `nav.test.ts`, `src/lib/status.ts` `EXACT_MAP` untuk 8 status plan §8.
- Markdown hasil disanitasi; link ditampilkan sebagai teks + konfirmasi klik; polling 5 s hanya saat tab aktif & status non-terminal.
- `apps/api/src/lib/route-parity.test.ts`: semua path yang dipanggil FE terlayani; `KNOWN_GAPS` tetap kosong. `body-parity`/`page-parity` bila repo memilikinya untuk halaman baru.
- Acceptance: `web-internal` build + test hijau; parity hijau.

### PR-5 — Hardening, e2e, dokumentasi akhir (plan T4)
- E2E staging-less (pola `src/e2e/*.e2e.test.ts` terhadap DB CI): brief → webhook palsu tercatat 1× → tool `pertanyaan` → `[Menunggu User]` → 2 draft → kirim-feedback (1 run, 1 webhook) → `submit_result` → `[Hasil Siap]` → revisi batch → v2 → terima → `[Selesai]`; jumlah webhook = jumlah kejadian; `[Menunggu User]` tidak menahan task lain; batal menolak tool.
- Status endpoint, retensi (`GROKBOT_RETENTION_DAYS` kosong = tanpa purge), log terstruktur tanpa body.
- Sinkronkan `docs/STATE_MACHINES.md` §26, `docs/DATA_MODEL.md`, `docs/prd/CDPS_Module21_*.md` dengan yang benar-benar dibangun; perbarui `CDPS_Build_Plan.md` baris 21 (status).
- `docs/handoff/HANDOFF_GROK_BOT_SESI<N>.md` final + checklist PoC §F.
- Acceptance: seluruh CI hijau; nol `KNOWN_GAPS`; nol TODO terbuka di kode.

Setelah PR-5 merge dan `main` hijau ⇒ §E (migrasi live) ⇒ §G (pertanyaan) ⇒ §H (laporan).

**Deviasi urutan yang disengaja (catat di decision file PR-1):** plan v4 §15
menempatkan PoC T1 sebelum kode T2. Atas arahan pemilik 2026-11-09 (beberapa PR,
merge otomatis, pertanyaan di akhir), kode dibangun lebih dulu **di balik flag
mati**, dan gerbang B1/B5 dipindah menjadi gerbang **menyalakan flag / pilot
(T5)**, bukan gerbang menulis kode. Nol risiko produksi selama flag mati dan
migrasi live belum diterapkan.

---

## §D. Aturan PR & merge otomatis

1. Buat PR **non-draft** (ready for review) dengan badan: ringkasan, rujukan
   bagian plan/PRD (mis. "plan §8 edge 4", "M21 §x"), daftar tes yang
   ditambah, angka gate bila berubah, catatan asumsi.
2. Segera setelah PR dibuat: `enable_pr_auto_merge` (metode **squash**) lalu
   `subscribe_pr_activity`. Bila repo belum mengizinkan auto-merge (error
   "auto-merge not allowed"), gunakan fallback: tunggu kejadian CI dari
   langganan PR; saat SEMUA check hijau, `merge_pull_request` (squash). Bila
   branch protection menuntut review manusia, jangan memaksa — catat PR-nya di
   §G dan lanjutkan menyiapkan PR berikutnya di atas branch PR itu **hanya jika**
   tidak ada cara lain; lebih baik berhenti di situ dan laporkan.
3. CI merah ⇒ reproduksi lokal (`npm test -w <pkg>`, `scripts/db-rebuild.sh`
   bila ada DB lokal), perbaiki pada akar masalahnya, tunjukkan tes yang sama
   lolos, push. **Dilarang**: skip/disable/quarantine tes, commit kosong,
   tutup-buka PR untuk memicu CI, rewrite history branch orang lain.
4. Sebelum push, jalankan pemeriksaan cepat repo pada yang diubah: typecheck +
   test paket terkait, `npm run lint -w @cdps/api -- --max-warnings 0`,
   `scripts/check-migration-versions.sh` (PR-2), `nav.test.ts` (PR-4).
5. Setelah merge: `git fetch origin main && git checkout -B
   claude/grok-bot-pr<k+1>-<slug> origin/main`; tulis/perbarui handoff; compact.
6. Komentar GitHub hanya bila perlu menjelaskan mengapa saran review tidak
   bisa dilakukan; akhiri dengan footer atribusi yang berlaku di sesi.

---

## §E. Migrasi live — HANYA di akhir

Prasyarat: PR-1..PR-5 merge, `main` hijau, tidak ada tiket terbuka, handoff
tertulis. Lalu, dengan Supabase MCP pada proyek `CDPS SG`
(`egddxfcnrtecheiykhlf`), **read-only dulu**:

1. `execute_sql` baca: `select count(*) from information_schema.tables where
   table_schema='public' and table_type='BASE TABLE'` (harus 188),
   `select count(*) from entity_prefix` (45), `select count(*) from
   sm_machines` (36), `select count(*) from notif_events` (85),
   `select 1 from entity_prefix where prefix='GBT'` (harus kosong). Bila angka
   live berbeda dari ekspektasi ⇒ **berhenti**, jangan apply, laporkan di §G.
2. `apply_migration` dengan nama dan isi **persis** berkas
   `supabase/migrations/<...>_m21_tugas_grok_bot.sql` dari `main`.
3. Verifikasi pasca-apply (read-only): angka menjadi 195/46/37/88; policy
   `grok_tasks_select` ada; `has_table_privilege('authenticated','grok_tasks','SELECT')`
   true dan untuk `anon` false; trigger beku & `forbid_mutation` terpasang;
   `select * from notif_catalog_versions order by version desc limit 1` = 24.
4. Catat hasil (waktu, angka sebelum/sesudah) di handoff final.
5. **Jangan** menyetel env `GROKBOT_*` di Vercel, jangan menyalakan
   `GROKBOT_ENABLED`, jangan membuat routine/plugin di Grok Bot — tindakan
   pemilik (§G).

---

## §F. Default yang dipakai tanpa bertanya (dari plan §9/§16)

| Hal | Default yang dipakai | Dicatat di |
|---|---|---|
| `GROKBOT_LEASE_SECONDS` | 2400 | `.env.example`, PRD |
| `GROKBOT_MAX_INFLIGHT` | 1 | idem |
| `GROKBOT_MAX_ATTEMPTS` | 3 | idem |
| `GROKBOT_MAX_TOOL_CALLS_PER_RUN` | 500 | idem |
| `GROKBOT_MAX_DISPATCH_PER_HOUR` | 100 | idem |
| `GROKBOT_SWEEP_DAYS` / `GROKBOT_SWEEP_HOURS_WIB` | `1-5` / `8-18` | idem |
| `GROKBOT_RETENTION_DAYS` | kosong (tanpa purge) | `open/grokbot-retensi.md` |
| Jadwal sweeper | Vercel Cron `0 1-11 * * 1-5` (opsi a) | `open/grokbot-akun-dan-izin.md` (B6) |
| Pemasangan MCP | jalur 1 (Team MCP/plugin variable) didokumentasikan; jalur 2/3 hanya dokumen | `open/grokbot-mcp-auth.md` |
| Akses Lead divisi | baca divisinya (F18); tidak menulis feedback kecuali kolaborator; boleh batal | decision file PR-1 |
| Nomor modul / prefix / mesin | M21 / `GBT` / #37 `grok_task` | PRD |
| `link_artefak` | diizinkan hanya bila diminta user di brief; CDPS simpan link | PRD |
| Tindakan eksternal Bot | dilarang di instruksi routine kecuali diminta eksplisit di brief | `GROK_BOT_SETUP.md` |

Bila sebuah keputusan benar-benar tidak punya default yang aman dan menghalangi
pekerjaan, pilih opsi **paling konservatif** (fitur mati / akses lebih sempit),
tulis di `docs/decisions/open/`, lanjutkan.

---

## §G. Pertanyaan yang dikumpulkan untuk akhir sesi

Ajukan sekali, setelah §E selesai (atau setelah berhenti karena blocker),
dalam satu pesan, dikelompokkan:

**Untuk menyalakan fitur (tindakan pemilik):**
1. Nilai env Vercel (project `agency-app-api`, environment yang dipilih
   pemilik): `GROKBOT_WEBHOOK_URL`, `GROKBOT_WEBHOOK_KEY` (dari routine Grok
   Bot "CDPS Task"), `GROKBOT_MCP_SECRET` (dibuat pemilik, nilai sama dipasang
   sebagai `${CDPS_MCP_TOKEN}` di dashboard Cursor Plugins & MCPs), `CRON_SECRET`
   bila belum ada, `GROKBOT_ENABLED=1` **hanya di staging dulu**.
2. Pemasangan di sisi Grok Bot sesuai `docs/integrations/GROK_BOT_SETUP.md`:
   routine + webhook; MCP server (jalur 1 atau 2); rule Auto Review bila kartu
   approval muncul (B9).
3. Inventaris akun (plan §14 langkah 0): jenis akun/tim Cursor, Bot
   personal/shared & pemilik routine, connector Google yang terpasang dan
   folder yang dibukanya, status "Trusted" app Grok di Google Workspace, paket
   Vercel (menentukan cron per jam).

**Keputusan terbuka (plan §16):** K-4b retensi; K-9 bila cron per jam tidak
tersedia (pasang `pg_net`?); K-11 mitigasi B5 (akun/folder connector, Cursor
user tersendiri); K-12 bila jalur 1–2 gagal (OAuth 2.1 +3–5 hari atau
berhenti); K-14 rule "Allow automatically" sempit.

**PoC (plan §14) — dijalankan pemilik bersama sesi berikutnya setelah env
staging terisi:** langkah 1–9 dengan gerbang B1 & B5 wajib lulus sebelum
`GROKBOT_ENABLED=1` di production / pilot T5.

**Blocker yang ditemui sesi** (bila ada): PR yang tidak bisa merge otomatis,
angka DB live yang tidak cocok, dsb.

---

## §H. Laporan akhir (format)

1. Daftar PR (nomor, judul, status merge, commit squash).
2. Angka gate akhir di `main` dan di DB live (sebelum → sesudah §E).
3. Berkas handoff terbaru dan isi ringkasnya.
4. Asumsi yang diambil (tautan ke `docs/decisions/open/*`).
5. Pertanyaan §G.
6. Yang sengaja belum dilakukan: `GROKBOT_ENABLED` masih mati; PoC B1/B5 belum
   dijalankan; env Vercel & konfigurasi Grok Bot belum dipasang.
