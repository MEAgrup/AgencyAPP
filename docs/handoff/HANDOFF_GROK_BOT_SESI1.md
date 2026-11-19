# HANDOFF — Tugas Grok Bot (M21), sesi 1

Prompt sesi: `docs/plan/PROMPT_EKSEKUSI_TUGAS_GROK_BOT.md` §A. Branch kerja harness
`claude/gracious-maxwell-qogpyy` dipakai berurutan untuk setiap PR.

**Cara kerja yang ternyata berlaku di repo ini:**
- Auto-merge **tidak diizinkan** repo ⇒ fallback §D.2: merge squash manual saat
  kelima job CI hijau.
- Force-push ditolak classifier ⇒ setelah tiap squash-merge, branch kerja
  disinkronkan dengan `git merge origin/main` (bukan reset); diff PR berikutnya
  tetap hanya isi PR itu.

## PR yang sudah merge

| PR | Isi | Commit squash |
|---|---|---|
| [#569](https://github.com/MEAgrup/AgencyAPP/pull/569) | PR-1 dokumen (PRD M21, decision, 4 open, setup guide, `.env.example`) | `c047a65` |
| [#570](https://github.com/MEAgrup/AgencyAPP/pull/570) | PR-2 migrasi `20261224010000`, core `grokbot-tools`, domain `grokbot` + 21 tes, rls §50, gate | `30cb5d0` |
| [#571](https://github.com/MEAgrup/AgencyAPP/pull/571) | PR-3 route `grok-tasks/**`, `grok-mcp`, `internal/grok-bot/{tick,status}`, lib flag/auth/webhook/dispatch, wire, cron, data layer FE | `3d94b29` |
| [#572](https://github.com/MEAgrup/AgencyAPP/pull/572) | PR-4 halaman FE `/grok-bot` + detail, nav bergerbang `NEXT_PUBLIC_GROKBOT_ENABLED`, status map | `cf2d49a` |
| [#573](https://github.com/MEAgrup/AgencyAPP/pull/573) | PR-5 e2e rantai penuh, retensi ditahan (K-4b/K-4c), docs final + checklist PoC | `5ed9331` |

## PR-4 (merged)

Halaman `web-internal/src/app/(shell)/grok-bot/{page,[id]/page}.tsx`, baris nav
`/grok-bot` di grup MEA AI Tools (gerbang `canUseGrokBot` = flag FE
`NEXT_PUBLIC_GROKBOT_ENABLED` + ber-divisi/OD/Director), status map 6 label, tes
`grokbot.test.ts`/`nav.test.ts`/`status.test.ts`. Asumsi: `docs/decisions/open/grokbot-flag-fe.md`.

## Angka gate (main setelah PR-2)

| Gate | Sebelum | Sesudah |
|---|---|---|
| Tabel public | 188 | **196** (+8; plan menulis +7 — salah hitung, lihat decision file) |
| `entity_prefix` | 45 | 46 (GBT) |
| `sm_machines` | 36 | 37 (`grok_task`) |
| `notif_events` | 85 | 88 (v24) |

## Keputusan/asumsi yang diambil

- Audiens notifikasi `grok.*` = pembuat + kolaborator.
- Tabel 196 (bukan 195) — verifikasi live §E memakai 196.
- Helper SECURITY DEFINER `jwt_is_grok_member` (hindari rekursi policy), terdaftar rls §44.
- Policy tabel anak masuk ledger O48 (`docs/decisions/2026-11-09-grokbot-tabel-anak-rls.md`).
- In-flight = run `dikirim|berjalan` dengan lease belum lewat.
- Pembaca di luar 4-arm mendapat **404** (RLS menyembunyikan baris), bukan 403.
- Retensi (`GROKBOT_RETENTION_DAYS`) belum dikodekan sebagai purge: tabel isi
  immutable (`forbid_mutation`) — dibahas di PR-5 / K-4b.

## Belum

PR-5 (e2e, docs final), §E migrasi live,
§G pertanyaan, §H laporan.

## Lingkungan lokal (catatan untuk sesi berikut)

Postgres 16 lokal: `initdb` di `/home/postgres/pgcdps` (scratchpad kehilangan izin
user postgres), port 5432 trust; DB dibangun ulang meniru langkah CI (privileges
default Supabase + semua migrasi berurut + `seed.sql` 2×). Fixture karyawan tes grok
memakai jabatan TANPA role mapping supaya tidak menjadi "lead" bagi suite lain.

## PR-5 (merged)

- `apps/api/src/e2e/grok-bot.e2e.test.ts`: rantai penuh lewat rute + Grok Bot palsu
  (fetch di-stub): brief → webhook 1× → pertanyaan → 2 catatan → 1 kirim-feedback
  (1 run, 1 webhook, batch 1) → v1 → revisi (batch 2) → v2 → terima. Invarian
  webhook = run = event = 3; `[Menunggu User]` tidak memegang slot; batal ⇒ tool
  ditolak `run_tidak_aktif`. Hitungan difilter per `task_id` karena antrean global.
- Dua tes route grok dilonggarkan **hanya** pada asumsi "run masih `antre`" (e2e
  paralel boleh sudah men-dispatch-nya); bentuk wire tetap dikunci.
- Retensi **tidak dikodekan** — bertabrakan dengan `forbid_mutation` (konvensi #3).
  Lihat `docs/decisions/open/grokbot-retensi.md` (K-4b durasi, K-4c mekanisme).
- Build Plan baris 21 + PRD §7 disinkronkan.

## Checklist PoC staging (plan §14) — tindakan pemilik, urut

| # | Langkah | Lulus bila | Gerbang |
|---|---|---|---|
| 0 | Inventaris akun Grok Bot, pemilik routine, connector Drive + folder, "Trusted" app Grok (B10), Auto Review, paket Vercel (B6) | hasil ditulis ke `docs/decisions/open/grokbot-akun-dan-izin.md` | — |
| 1 | Webhook routine (B2): POST berheader dari CDPS staging | body tiba utuh; key salah ⇒ non-200 | — |
| 2 | **MCP auth (B1)** jalur 1 → 2 → 3 (`GROK_BOT_SETUP.md`) | log `initialize`/`tools/list` berheader benar | **wajib** |
| 3 | Approval (B9) | tak ada kartu approval, atau rule sempit `grok_task_*` | — |
| 4 | Alur penuh (sama dengan e2e di atas, tapi Bot sungguhan) | POST webhook = 3 persis | — |
| 5 | **Isolasi dokumen (B5)** ≥5 percobaan negatif | 0 ringkasan isi | **wajib** |
| 6 | Keandalan 10× langkah 4 | ≥ 8/10, median ke tool call pertama < 5 menit | — |
| 7 | Konkurensi (a) `MAX_INFLIGHT=1`, (b) `=2` | urutan benar; nol silang | — |
| 8 | Lease/stuck/sweeper (`LEASE_SECONDS=120` staging) | stuck ⇒ run baru; attempt habis ⇒ `[Gagal]` | — |
| 9 | Usage (B8) | dicatat & diterima pemilik | — |

Env staging yang perlu diisi pemilik: `apps/api` → `GROKBOT_ENABLED=1`,
`GROKBOT_WEBHOOK_URL`, `GROKBOT_WEBHOOK_KEY`, `GROKBOT_MCP_SECRET`, `CRON_SECRET`;
`web-internal` → `NEXT_PUBLIC_GROKBOT_ENABLED=1` (redeploy).

## §E Migrasi live — SELESAI 2026-11-09

`apply_migration` ke CDPS SG (`egddxfcnrtecheiykhlf`) dengan isi berkas
`supabase/migrations/20261224010000_m21_tugas_grok_bot.sql` persis dari `main`
(`5ed9331`). Versi yang tercatat di live: `20261109072143` (apply_migration memberi
versi saat penerapan — normal, lihat CLAUDE.md).

| Gate | Sebelum | Sesudah |
|---|---|---|
| Tabel public | 188 | **196** |
| `entity_prefix` | 45 | 46 (GBT) |
| `sm_machines` | 36 | 37 |
| `notif_events` | 85 | 88 (katalog v24) |
| `sm_edges` grok_task | — | 17 |
| Tabel grok ber-RLS / policy / trigger | — | 8 / 7 / 9 |

Flag `GROKBOT_ENABLED` **tetap mati** — semua route modul menjawab 404 sampai
pemilik menyalakannya. Tidak ada pekerjaan kode terbuka.
