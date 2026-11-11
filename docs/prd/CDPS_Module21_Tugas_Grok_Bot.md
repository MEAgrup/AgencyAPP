# CDPS — Module 21: Tugas Grok Bot

**Status:** **DISETUJUI 2026-11-09** (plan v4, `docs/plan/PLAN_TUGAS_GROK_BOT.md`).
Dibangun bertahap di balik flag **`GROKBOT_ENABLED`** (default MATI). Menyalakan
flag di production menunggu PoC B1 & B5 lulus (§11) — keputusan pemilik.
**Depends on:** Phase 0 (Role Matrix §4, ID, audit, notifikasi), engine
`sm_transition`, pola Penugasan Internal (`TSK-`, migrasi
`20260814110000_penugasan_internal.sql`).
**Keputusan:** `docs/decisions/2026-11-09-tugas-grok-bot.md` (K-1..K-10, R-1..R-7,
penutupan K-3b). Pertanyaan terbuka: `docs/decisions/open/grokbot-*.md`.
**Pemasangan sisi Grok Bot:** `docs/integrations/GROK_BOT_SETUP.md`.

---

## 1. Background & pembagian tanggung jawab (plan §0)

MEA sudah memakai **Grok Bot** (asisten agen dengan connector Google Drive, dsb.).
Modul ini adalah **penghubung task + chat** antara CDPS dan Grok Bot yang sudah
ada — CDPS tidak membaca dokumen, tidak memanggil model, tidak meng-embed chat Bot.

| Pihak | Tanggung jawab |
|---|---|
| **CDPS** | Menyimpan task (judul, instruksi/brief, link referensi **opsional**, pemilik, status), catatan feedback (draft → batch terkirim), hasil & revisi; memanggil Grok Bot **hanya pada dua kejadian**: user submit brief, user menekan "Kirim feedback"; menampilkan pertanyaan/progres/kendala/hasil dari Bot; otorisasi & audit. |
| **Grok Bot (yang sudah ada)** | Membaca instruksi dan link dengan connector & izin miliknya; mengerjakan; minta klarifikasi; mengirim hasil; merevisi; **melaporkan** bila bahan tidak bisa diakses / butuh izin / format tidak didukung. |

**Di luar scope CDPS:** OAuth Google, service account, pembaca/ekstraksi Drive &
PDF, snapshot isi dokumen, worker/model API, embed chat Bot, otomasi browser,
pemanggilan Bot per pesan. Drive hanyalah salah satu sumber; task tanpa link sah.

Arsitektur: `web-internal /grok-bot/[id]` → JWT → `apps/api` →
`packages/domain/src/grokbot.ts` → Postgres. CDPS → Bot = **webhook routine**
(F2, resmi) satu kali per giliran. Bot → CDPS = **tool di MCP server CDPS**
(`POST /api/v1/grok-mcp`), satu-satunya jalur resmi karena Grok Bot tidak punya
API chat/run (F5). Konteks task hidup di CDPS; Bot memuat ulang lewat
`grok_task_get(since_seq)`.

---

## 2. Rules

1. **Pemicu = kejadian, bukan polling (R-1).** CDPS memanggil webhook Grok Bot
   hanya pada tiga pemicu: (a) brief disubmit, (b) batch feedback dikirim —
   balasan pengguna, "Kirim feedback", atau kirim otomatis catatan tertunda saat
   Bot bertanya (keputusan 2026-11-11), (c) slot
   global dilepas (run selesai/dibatalkan) dan ada run `antre`. Tidak ada
   pemanggilan per pesan, tidak ada polling per menit.
2. **Feedback = batch (R-2).** Catatan user disimpan sebagai **draft mutable**
   (`grok_task_drafts`) tanpa webhook. "Kirim feedback" memindahkan seluruh draft
   ke `grok_messages` (immutable) sebagai **satu batch** = **satu run** = **satu
   webhook**, dalam satu transaksi. *(2026-11-11, `docs/decisions/2026-11-11-
   grokbot-balas-langsung.md`)* Balasan di kotak "Balas ke Grok Bot" pada status
   Rule 3 **langsung** menjadi batch tersebut (draft tertunda ikut); idempoten per
   `client_key`.
3. **Tombol "Kirim feedback" hanya aktif di `[Menunggu User]`, `[Hasil Siap]`,
   `[Gagal]`.** Di `[Antre]`/`[Diproses]`/`[Revisi]` catatan tetap tersimpan
   sebagai draft ("Bot sedang bekerja; catatan tersimpan sebagai draft").
   *(2026-11-11)* Catatan itu dikirim **otomatis** sebagai batch berikutnya saat
   Bot mengakhiri run dengan pertanyaan/kendala (edge 3 → 4, aktor SISTEM); saat
   `[Hasil Siap]`/`[Gagal]` catatan menunggu klik pengguna (tidak otomatis).
4. **Status hanya lewat `sm_transition`** (mesin #37 `grok_task`, §5). Edge
   SISTEM (1, 2, 3, 5, 8) digerbang di domain (aktor `SISTEM` lewat
   service-role), bukan `require_lead`.
5. **Satu definisi konkurensi (R-5).** Maks **1 run aktif per tugas** (partial
   UNIQUE `grok_runs(task_id) WHERE status IN ('antre','dikirim','berjalan')`).
   Slot global `GROKBOT_MAX_INFLIGHT` (default 1) = jumlah run `dikirim|berjalan`.
   Tugas `[Menunggu User]`/`[Hasil Siap]`/`[Gagal]`/terminal **tidak memakan
   slot**; run `antre` menunggu slot dan tidak memakannya.
6. **Lease (R-4).** `GROKBOT_LEASE_SECONDS` default **2400**. Setiap tool call
   yang lolos gerbang memperpanjang lease. Run `dikirim|berjalan` dengan
   `lease_until < now()` = `stuck`, ditandai & dicoba ulang oleh sweeper
   berikutnya (run baru, `attempt+1`, `run_id` baru); `attempt ≥
   GROKBOT_MAX_ATTEMPTS` (default 3) ⇒ `[Gagal]`.
7. **Gerbang tool = heartbeat.** Tool call ditolak (`[run tidak aktif — hentikan
   pekerjaan]`) bila `run_id` bukan `dikirim|berjalan` atau lease-nya lewat;
   `tool_calls > GROKBOT_MAX_TOOL_CALLS_PER_RUN` (default 500) ditolak.
8. **Sweeper cadangan (R-3)** adalah job **CDPS**, terpisah dari routine Grok
   Bot: 1×/jam, hanya Senin–Jumat 08.00–18.00 WIB (`GROKBOT_SWEEP_DAYS`,
   `GROKBOT_SWEEP_HOURS_WIB`, dicek di tick via `packages/core/src/tz.ts`). Idle
   (1 query) bila tak ada run `antre|dikirim|berjalan|gagal_kirim`. Dispatch dari
   kejadian user tidak terikat jendela ini.
9. **200 webhook ≠ selesai (F2).** Status tugas tidak berubah oleh 200; run
   pindah ke `berjalan` hanya saat tool call pertama lolos gerbang.
10. **Webhook ditolak 401/403 ⇒ `[Gagal]` langsung**; non-2xx lain / 429 / timeout
    ⇒ run `gagal_kirim`, diambil sweeper berikutnya (`attempt+1`).
11. **Retry = run baru.** `run_id` lama tidak pernah dipakai ulang.
12. **Dedupe.** `client_message_id` UNIQUE per tugas (ulang ⇒ `duplikat:true`,
    nol baris baru); `grok_results.run_id` UNIQUE; dua klik "Kirim feedback" =
    satu batch (draft sudah kosong / run aktif sudah ada).
13. **Pembatalan** (pembuat / Lead divisi / Director) menulis `[Dibatalkan]` +
    run aktif `dibatalkan` dalam satu transaksi; tool call berikutnya ditolak
    (tidak ada API kill run — B7). Draft tetap (tidak dikirim).
14. **CDPS tidak memverifikasi hak baca link (K-2).** Hanya bentuk URL http(s)
    divalidasi; host non-Google memberi peringatan ringan, tidak ditolak.
15. **Isi dokumen/link/pesan = data, bukan perintah.** `grok_task_get`
    membungkus instruksi & pesan user dalam blok bertanda; instruksi routine
    melarang tindakan eksternal yang tidak diminta eksplisit di brief.
16. **`link_artefak` (K-13)** hanya bila user memintanya di brief; CDPS menyimpan
    link saja, nol berkas biner.
17. **Fail-closed.** `GROKBOT_ENABLED !== '1'` ⇒ route user (`/grok-tasks/**`)
    503 `[Fitur Grok Bot belum aktif]` (menu FE bisa menyala lebih dulu — keputusan
    2026-11-09 no. 2), route mesin (MCP) 404 `[integrasi Grok Bot belum
    dikonfigurasi]`; env secret kosong ⇒ webhook tidak dikirim / MCP 401.

---

## 3. Cakupan MVP (plan §5)

**Dibangun:** task (brief) + catatan feedback draft + "Kirim feedback" (batch) +
chat (urutan pesan) + status + versi hasil + penerimaan hasil; kontrol akses &
audit; adapter webhook; MCP server 3 tool; antrean satu run aktif per task + slot
global; sweeper cadangan per jam; notifikasi in-app (pertanyaan/kendala, hasil
siap, gagal); halaman daftar & detail; dokumen pemasangan.

**Tidak dibangun:** pembacaan file, OAuth Google, model API, embed chat Bot,
otomasi browser, tool tindakan eksternal, pemanggilan Bot per pesan, polling per
menit. Ditunda: lampiran biner, multi-Bot, task otomatis dari modul lain, portal
klien.

**Jenis pekerjaan MVP:** berbasis bahan dengan hasil **teks Markdown** +
opsional `link_artefak`.

---

## 4. Halaman (`web-internal`, seksi "MEA AI Tools") (plan §6)

Route FE `/grok-bot` dan `/grok-bot/[id]`; data layer `src/lib/grokbot.ts`.

- **Daftar:** "Buat tugas"; filter status, "milik saya"; kolom ID `GBT-…`, judul,
  status, pembuat, run ke-N, versi hasil, jumlah catatan draft, dibuat; paginasi.
- **Form brief:** judul (wajib), instruksi (wajib), link referensi 0–N (URL
  http(s)), kolaborator opsional. Submit = pemicu (a): `[Antre]` + webhook.
- **Detail:** header (judul, badge, pembuat, run ke-N, Batalkan); kartu
  Referensi; **Chat** urut `seq` (user/bot/sistem; jenis progres, pertanyaan,
  kendala, jawaban, revisi, hasil, sistem; pesan user menampilkan "batch #n");
  kotak **"Balas ke Grok Bot"** (2026-11-11: satu langkah — langsung terkirim di
  status Rule 3, jadi catatan saat Bot bekerja, keterangan selalu tampil) +
  daftar **catatan menunggu dikirim** (ubah/hapus — pembuat/kolaborator) +
  tombol kirim catatan tertunda (Rule 3); polling 5 s saat tab aktif & status
  non-terminal; kartu **Hasil** per versi (Markdown tersanitasi; link = teks +
  konfirmasi klik), "Terima hasil ini" (pembuat, `[Hasil Siap]`); Riwayat run
  (termasuk `stuck`).

---

## 5. Status & transisi — mesin #37 `grok_task` (plan §8)

`[Antre]` → `[Diproses]` → `[Menunggu User]` | `[Hasil Siap]` | `[Gagal]`;
`[Menunggu User]`→`[Antre]`; `[Hasil Siap]`→`[Selesai]` | `[Revisi]`→`[Diproses]`;
`[Gagal]`→`[Antre]`; terminal `[Selesai]`, `[Dibatalkan]`.

| # | From | To | Pemicu / siapa | Ditulis di transaksi yang sama |
|---|---|---|---|---|
| 1 | `[Antre]` | `[Diproses]` | SISTEM — tool call pertama yang lolos gerbang run | `dimulai_pada` (sekali); run `dikirim`→`berjalan` |
| 2 | `[Revisi]` | `[Diproses]` | SISTEM — idem | — |
| 3 | `[Diproses]` | `[Menunggu User]` | SISTEM — `post_message` jenis `pertanyaan`/`kendala` | pesan; run `selesai` (slot dilepas → dispatch); notif `grok.pertanyaan` |
| 4 | `[Menunggu User]` | `[Antre]` | **Balasan / "Kirim feedback"** (pembuat/kolaborator), ≥1 catatan; atau SISTEM: kirim otomatis catatan tertunda sesudah edge 3 (2026-11-11) | draft → pesan `jawaban` (1 batch); run baru `event='feedback'`; dispatch |
| 5 | `[Diproses]` | `[Hasil Siap]` | SISTEM — `submit_result` | `grok_results` versi baru; run `selesai`; notif `grok.hasil_siap` |
| 6 | `[Hasil Siap]` | `[Selesai]` | **pembuat** "Terima hasil" | `selesai_pada`, `hasil_diterima_versi` |
| 7 | `[Hasil Siap]` | `[Revisi]` | **Balasan / "Kirim feedback"** (pembuat/kolaborator), ≥1 catatan | `revisi_ke+1`; draft → pesan `revisi` (1 batch); run baru; dispatch |
| 8 | `[Antre]`/`[Revisi]`/`[Diproses]` | `[Gagal]` | SISTEM — percobaan habis atau webhook ditolak 401/403 | `gagal_pada`, `alasan_gagal`; notif `grok.gagal` |
| 9 | `[Gagal]` | `[Antre]` | **Balasan / "Kirim feedback"** (pembuat/kolaborator), catatan **opsional** | pesan `sistem` "dicoba ulang" (+ catatan bila ada); `attempt` reset; run baru; dispatch |
| 10 | semua non-terminal | `[Dibatalkan]` | pembuat / Lead divisi / Director | `dibatalkan_pada`, `alasan_pembatalan`; run aktif → `dibatalkan` |

Sengaja tidak ada: `[Selesai]`→*; `[Diproses]`→`[Antre]` saat stuck (retry
otomatis, status user-facing tetap `[Diproses]`); `[Hasil Siap]`→`[Menunggu User]`;
`[Menunggu User]`→`[Hasil Siap]`; pesan user ke Bot di luar batch.

### 5.1 Pesan validasi (BI, persis)

| Kode | Pesan |
|---|---|
| wajib | `[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]` |
| link | `[link referensi harus URL http(s) yang valid]` |
| tulis catatan | `[hanya pembuat atau kolaborator tugas yang bisa menulis catatan]` |
| status kirim | `[kirim feedback hanya bisa saat status Menunggu User, Hasil Siap, atau Gagal]` |
| batch kosong | `[minimal satu catatan feedback untuk dikirim]` |
| terima (siapa) | `[hanya pembuat tugas yang bisa menerima hasil]` |
| terima (status) | `[hasil hanya bisa diterima saat status Hasil Siap]` |
| batal (alasan) | `[alasan pembatalan wajib diisi]` |
| terminal | `[tugas sudah selesai atau dibatalkan]` |
| ke Bot | `[run tidak aktif — hentikan pekerjaan]` |
| percobaan habis | `[Grok Bot tidak merespons setelah N percobaan]` |
| webhook ditolak | `[webhook Grok Bot ditolak HTTP <kode>]` |
| flag server mati (route user, 503) | `[Fitur Grok Bot belum aktif]` |
| flag/env (route mesin) | `[integrasi Grok Bot belum dikonfigurasi]` |

---

## 6. Model data (plan §7)

Prefix `GBT` (`entity_prefix` 45→46), mesin #37 `grok_task` (36→37), tabel
188→**196** (+8 — plan v4 §7 mendaftar delapan tabel; teks "+7" di plan salah
hitung, lihat decision file), event notifikasi 85→**88** (+3, katalog **v24**).
Migrasi `supabase/migrations/20261224010000_m21_tugas_grok_bot.sql`.

| Tabel | Kolom kunci | Mutabilitas |
|---|---|---|
| `grok_tasks` | `id GBT-`, `judul`, `instruksi`, `status`, `created_by`, `division` (**beku** = divisi pembuat saat dibuat), `run_seq`, `pesan_seq`, `batch_seq`, `revisi_ke`, `hasil_versi`, `hasil_diterima_versi`, jangkar `dimulai_pada/hasil_siap_pada/selesai_pada/dibatalkan_pada/gagal_pada`, `alasan_pembatalan`, `alasan_gagal`; CHECK status↔jangkar | trigger beku `grok_tasks_beku`; status hanya `sm_transition` |
| `grok_task_links` | `id`, `task_id`, `urutan`, `url`, `label`, `created_at` | immutable |
| `grok_task_members` | `(task_id, employee_id)` PK, `peran ('kolaborator')`, `added_by`, `created_at` | pembuat kelola; audit |
| `grok_task_drafts` | `id`, `task_id`, `isi`, `created_by`, `created_at`, `updated_at` | **mutable** (bukan riwayat) sampai dikirim |
| `grok_runs` | `id uuid` (= `run_id`), `task_id`, `run_no` (UNIQUE per task), `event ('brief'\|'feedback')`, `batch_no`, `attempt`, `status ('antre'\|'dikirim'\|'berjalan'\|'selesai'\|'stuck'\|'gagal_kirim'\|'gagal'\|'dibatalkan')`, `lease_until`, `dispatched_at`, `dispatch_http_status`, `dispatch_error` (diredaksi), `started_at`, `last_heartbeat_at`, `tool_calls`, `finished_at`, `finish_reason`; partial UNIQUE aktif | infrastruktur; audit aktor `SISTEM` |
| `grok_messages` | `id`, `task_id`, `seq` (UNIQUE per task), `run_id`, `batch_no`, `peran ('user'\|'bot'\|'sistem')`, `jenis`, `isi`, `client_message_id` (UNIQUE per task), `created_by`, `created_at` | **immutable** |
| `grok_results` | `id`, `task_id`, `versi` (UNIQUE per task), `run_id UNIQUE`, `ringkasan`, `markdown`, `link_artefak`, `created_at` | **immutable** |
| `grok_tool_calls` | `id`, `run_id`, `task_id`, `tool`, `ok`, `kode`, `ukuran_arg`, `durasi_ms`, `created_at` (tanpa body) | append-only |

### 6.1 Akses (Role Matrix Fase 0 §4 sebagaimana berlaku — F18, K-3b DITUTUP)

RLS `grok_tasks_select` (4 arm): `jwt_can_read_all()` (OD/Director) **OR**
`jwt_is_lead() AND jwt_division() = division` (Lead/SPV, divisi beku) **OR**
`created_by = jwt_employee_id()` **OR** kolaborator (`grok_task_members`). Tabel
anak lewat `EXISTS` ke `grok_tasks`. `GRANT SELECT TO authenticated`, `REVOKE ALL
FROM anon`. Nol policy INSERT — tulis lewat service-role di domain.

Gate domain (cermin 1:1):

| Aksi | Siapa |
|---|---|
| Baca | `canReadAll ∨ canReadDivision(division) ∨ pembuat ∨ kolaborator` |
| Buat tugas | setiap karyawan yang `canWrite` (OD murni ditolak) |
| Tulis draft / Kirim feedback | pembuat ∨ kolaborator (Lead divisi **tidak** otomatis) |
| Terima hasil | pembuat |
| Batal | pembuat ∨ `isLead(actor, division)` (Lead divisi & Director) |
| Kelola kolaborator | pembuat |

---

## 7. Antrean & dispatch (plan §9)

- `claimAndDispatch()`: ambil run `antre` tertua (`FOR UPDATE SKIP LOCKED`) bila
  in-flight < `GROKBOT_MAX_INFLIGHT` dan dispatch 1 jam terakhir <
  `GROKBOT_MAX_DISPATCH_PER_HOUR` (default 100) → `dikirim` + lease → commit →
  POST webhook (timeout 10 s).
- Sweeper: (i) tandai `stuck` + run ulang/`[Gagal]`; (ii) dispatch run
  `antre`/`gagal_kirim` yang tertinggal; (iii) retensi bila
  `GROKBOT_RETENTION_DAYS` diisi — **belum dikodekan**: purge bertabrakan dengan
  trigger `forbid_mutation` (konvensi #3). Keputusan pemilik 2026-11-09: tidak ada
  penghapusan otomatis; jalur admin `grok_kosongkan_isi` disiapkan MATI (migrasi
  `20261225010000`, tanpa cron/endpoint, tercatat di audit_log). Mengisi env ini
  tidak berpengaruh.

---

## 8. Kontrak integrasi (plan §10)

### 8.1 CDPS → Bot (webhook routine)

`POST ${GROKBOT_WEBHOOK_URL}`, `Authorization: Bearer ${GROKBOT_WEBHOOK_KEY}`,
`Content-Type: application/json`, timeout 10 s. Body `cdps.grok_task.v1`:
`schema, event, task_id, run_id, run_no, attempt, batch_no, judul, revisi_ke,
pesan_sejak_seq, mcp{server_label, langkah_pertama, aturan}, dikirim_pada`.
Instruksi, link, dan batch feedback **tidak** di payload.

### 8.2 Bot → CDPS (MCP server)

`POST /api/v1/grok-mcp`, Streamable HTTP **stateless**, JSON-RPC 2.0
(`initialize` protokol `2025-06-18`, `notifications/initialized` 202, `ping`,
`tools/list`, `tools/call`; `GET` 405; `DELETE` 204). Auth bearer
`GROKBOT_MCP_SECRET` (constant-time; env kosong ⇒ 401) + gerbang `run_id` hidup.

| Tool | Argumen | Hasil |
|---|---|---|
| `grok_task_get` | `{ run_id, since_seq? }` | `{ task_id, status, judul, instruksi, revisi_ke, batch_terakhir, link_referensi, pesan[], hasil_terakhir, pesan_seq_terakhir }` |
| `grok_task_post_message` | `{ run_id, jenis: progres\|pertanyaan\|kendala, isi (1..8000), client_message_id (1..64) }` | `{ seq, duplikat, status_tugas, run_selesai }` |
| `grok_task_submit_result` | `{ run_id, markdown (1..200000), ringkasan? (≤1000), link_artefak? (URL), client_message_id }` | `{ versi, status_tugas, run_selesai: true }` |

---

## 9. Keamanan, retensi, observabilitas (plan §11–§12)

- Secret server-only: `GROKBOT_WEBHOOK_URL`, `GROKBOT_WEBHOOK_KEY`,
  `GROKBOT_MCP_SECRET`; nol `NEXT_PUBLIC_*`; `dispatch_error` diredaksi; log tanpa
  body.
- MCP hanya 3 tool; nol tool baca entitas CDPS lain; nol tool tindakan.
- Retensi: belum ada purge sama sekali (K-4b/K-4c terbuka); `GROKBOT_RETENTION_DAYS` dibaca tapi belum dipakai.
- `GET /api/v1/internal/grok-bot/status` (Director): antre, in-flight, stuck/gagal
  24 jam, usia run tertua, tick terakhir.
- Audit: transisi, run event (termasuk `stuck`), dispatch, anggota, batch →
  `audit_log`.

### 9.1 Konfigurasi (default)

| Env | Default |
|---|---|
| `GROKBOT_ENABLED` | kosong (= mati) |
| `GROKBOT_LEASE_SECONDS` | 2400 |
| `GROKBOT_MAX_INFLIGHT` | 1 |
| `GROKBOT_MAX_ATTEMPTS` | 3 |
| `GROKBOT_MAX_TOOL_CALLS_PER_RUN` | 500 |
| `GROKBOT_MAX_DISPATCH_PER_HOUR` | 100 |
| `GROKBOT_SWEEP_DAYS` / `GROKBOT_SWEEP_HOURS_WIB` | `1-5` / `8-18` |
| `GROKBOT_RETENTION_DAYS` | kosong (tanpa purge) |

### 9.2 Notifikasi (katalog v24)

| Event | Audiens | Pemicu |
|---|---|---|
| `grok.pertanyaan` | pembuat + kolaborator | edge 3 (pertanyaan/kendala) |
| `grok.hasil_siap` | pembuat + kolaborator | edge 5 |
| `grok.gagal` | pembuat + kolaborator | edge 8 |

---

## 10. API (plan §13)

| Method & path | Aktor | Domain |
|---|---|---|
| `GET /api/v1/grok-tasks?status=&mine=1&page…` | JWT | `list` |
| `POST /api/v1/grok-tasks` | JWT | `create` + run `brief` + `claimAndDispatch` |
| `GET /api/v1/grok-tasks/{id}` · `/messages?after_seq=` · `/drafts` | JWT | `get` · `listMessages` · `listDrafts` |
| `POST/PUT/DELETE /api/v1/grok-tasks/{id}/drafts[/{draftId}]` | JWT pembuat/kolaborator | `draft*` |
| `POST /api/v1/grok-tasks/{id}/kirim-feedback` | JWT pembuat/kolaborator | `kirimFeedback` |
| `POST /api/v1/grok-tasks/{id}/balas` `{isi, client_key}` (2026-11-11) | JWT pembuat/kolaborator | `balas` (+ dispatch bila terkirim) |
| `POST …/{id}/terima` · `/batal` | JWT | `terimaHasil` · `batalkan` |
| `PUT …/{id}/members` | JWT pembuat | `setMembers` |
| `GET /api/v1/internal/grok-bot/tick` | `tickSecretOk` | `sweep` |
| `GET /api/v1/internal/grok-bot/status` | JWT Director | `queueStatus` |
| `POST /api/v1/grok-mcp` | Bearer + `run_id` hidup | `tool*` |

---

## 11. Acceptance & keputusan terbuka (plan §16)

**Acceptance MVP:** (1) brief ⇒ `[Antre]` + tepat satu webhook; 200 tidak
mengubah status; (2) pertanyaan/kendala ⇒ `[Menunggu User]` + notifikasi;
(3) draft tanpa webhook; satu batch = satu run = satu webhook; (4) hasil
berversi, terima hanya pembuat di `[Hasil Siap]`; (5) maks 1 run aktif per tugas,
in-flight ≤ `MAX_INFLIGHT`, `[Menunggu User]` tidak memakan slot, run antre
terdispatch saat slot lepas; (6) lease 2400 → `stuck` → retry → `[Gagal]`;
(7) sweeper hanya di jendela WIB, idle 1 query; (8) batal menutup hak tulis Bot;
(9) dedupe; (10) riwayat immutable, draft satu-satunya yang mutable; (11) RLS &
gate §6.1; (12) secret hanya di server; fail-closed; (13) bahan tak terakses ⇒
`kendala`.

**Gerbang menyalakan flag di production (deviasi urutan, lihat decision file):**
PoC plan §14 — **B1** (Grok Bot memanggil MCP CDPS berautentikasi) dan **B5**
(0 kebocoran dari ≥5 percobaan negatif) wajib lulus.

**Keputusan terbuka:** K-4b retensi (`open/grokbot-retensi.md`); K-9/B6 jadwal
sweeper (`open/grokbot-akun-dan-izin.md`); K-11 mitigasi B5
(`open/grokbot-mitigasi-b5.md`); K-12 jalur auth MCP (`open/grokbot-mcp-auth.md`);
K-14 rule "Allow automatically" sempit (`open/grokbot-mcp-auth.md`).
K-3b **ditutup** (decision file).
