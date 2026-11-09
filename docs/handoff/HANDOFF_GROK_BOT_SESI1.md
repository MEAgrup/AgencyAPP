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

## PR-4 (sedang berjalan saat handoff ini ditulis)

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
