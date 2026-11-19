<!-- Decided — M21 Tugas Grok Bot (modul baru, plan v4) -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-09 | **Modul baru M21 "Tugas Grok Bot"** — penghubung task + chat antara CDPS dan Grok Bot MEA yang sudah ada, sesuai `docs/plan/PLAN_TUGAS_GROK_BOT.md` v4 dan PRD `docs/prd/CDPS_Module21_Tugas_Grok_Bot.md`. Prefix `GBT`, mesin #37 `grok_task`, route `/api/v1/grok-tasks`, FE `/grok-bot`, seksi nav "MEA AI Tools". Seluruh fitur di balik flag `GROKBOT_ENABLED` (default mati). | Kebutuhan pemilik: tugas berbasis bahan (Drive dsb.) dikerjakan Grok Bot dengan connector miliknya, sementara CDPS memegang task, riwayat, otorisasi, audit. Grok Bot tidak punya API chat/run (F5) ⇒ masuk lewat webhook routine, keluar lewat MCP server CDPS. | Yohan Agustian, 2026-11-09 |

## Arah pemilik yang diadopsi (plan §4)

| ID | Arah | Penerapan |
|---|---|---|
| K-1 | Grok Bot yang ada; tidak ada pengalihan otomatis ke pendekatan lain | No-go PoC ⇒ berhenti & lapor |
| K-2 | Nol OAuth/SA/pembaca Drive di CDPS; Bot membaca dengan connector-nya | CDPS hanya validasi bentuk URL |
| K-3 | Ikuti role CDPS yang ada | RLS 4-arm + gate domain 1:1 (PRD §6.1) |
| **K-3b** | **DITUTUP**: Lead divisi **membaca** task divisinya (divisi beku = divisi pembuat saat dibuat), mengikuti `canReadDivision` + pola `internal_tasks_select` (F18). Lead tidak menulis feedback kecuali kolaborator; boleh membatalkan (`isLead(actor, division)`). | Bukan open question lagi. |
| K-4 | Tanpa snapshot isi Drive; retensi = konfigurasi | `GROKBOT_RETENTION_DAYS` kosong = tanpa purge (K-4b terbuka) |
| K-5 | Satu eksekusi aktif; menunggu user tidak memakan slot; dedupe + retry aman | PRD Rule 5, 11, 12 |
| K-6 | Nol pdf-parse/OCR | — |
| K-7 | Bot yang ada + connector; jangan asumsikan Teams/Enterprise | Inventaris `open/grokbot-akun-dan-izin.md` |
| K-9 | Dispatch singkat di backend; cron hanya cadangan | Pemicu kejadian; sweeper 1×/jam jam kerja |
| K-10 | Nama "Tugas Grok Bot"; konvensi repo | `GBT` / `grok_task` / `/grok-tasks` / `/grok-bot` |
| R-1 | Pemicu berbasis kejadian | PRD Rule 1 |
| R-2 | Feedback per batch; 1 batch = 1 run | PRD Rule 2 |
| R-3 | Sweeper 1×/jam Sen–Jum 08–18 WIB, idle bila kosong | PRD Rule 8 |
| R-4 | Lease default 2400 s | PRD Rule 6 |
| R-5 | Satu definisi konkurensi | PRD Rule 5 |
| R-6 | K-3b mengikuti role CDPS di kode | baris K-3b |
| R-7 | B1 & B5 wajib lulus PoC | Lihat deviasi urutan di bawah |

## Deviasi urutan yang disengaja (prompt eksekusi §C)

Plan v4 §15 menempatkan PoC T1 sebelum kode T2. Atas arahan pemilik 2026-11-09
(beberapa PR berantai, merge otomatis saat CI hijau, pertanyaan dikumpulkan di
akhir), kode dibangun lebih dulu **di balik flag mati**. Gerbang B1/B5 dipindah
dari "gerbang menulis kode" menjadi **gerbang menyalakan flag / pilot (T5)**.
Nol risiko produksi selama `GROKBOT_ENABLED` mati; migrasi DB live diterapkan di
akhir sesi hanya untuk tabel/mesin/katalog (tanpa data, tanpa env).

## Asumsi implementasi (default tanpa bertanya, prompt §F)

- Audiens notifikasi `grok.pertanyaan` / `grok.hasil_siap` / `grok.gagal` =
  pembuat + kolaborator (plan tidak menyebut audiens; Lead divisi tidak
  dinotifikasi karena tidak menulis feedback).
- **Hitungan tabel:** plan v4 §7 menulis "tabel 188→195 (+7)" tetapi tabelnya
  mendaftar DELAPAN (`grok_tasks`, `grok_task_links`, `grok_task_members`,
  `grok_task_drafts`, `grok_runs`, `grok_messages`, `grok_results`,
  `grok_tool_calls`). Daftar tabel diperlakukan sebagai spesifikasi; gate CI &
  `db-rebuild.sh` = **196**. Verifikasi live (§E prompt eksekusi) memakai 196.
- Arm kolaborator RLS memakai helper SECURITY DEFINER `jwt_is_grok_member`
  (policy anak merujuk balik `grok_tasks` ⇒ sub-query langsung = rekursi policy);
  terdaftar di `rls_checks.sql` §44. Policy tabel anak masuk ledger O48 — lihat
  `2026-11-09-grokbot-tabel-anak-rls.md`.
- Slot in-flight dihitung atas run `dikirim|berjalan` yang lease-nya BELUM lewat:
  run yang lease-nya habis tetapi belum ditandai sweeper sudah ditolak gerbang
  tool, jadi tidak lagi memegang slot.
- Sesi eksekusi memakai satu branch kerja yang ditetapkan harness
  (`claude/gracious-maxwell-qogpyy`), di-reset dari `main` setelah tiap PR merge,
  alih-alih nama `claude/grok-bot-pr<k>-<slug>` — rantai PR-nya sama.
