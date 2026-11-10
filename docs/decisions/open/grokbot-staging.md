<!-- Open — M21 Tugas Grok Bot: lingkungan STAGING belum ada -->

> **SUPERSEDED 2026-11-09:** pemilik memilih langsung production — lihat `docs/decisions/2026-11-09-grokbot-langsung-production.md`. Opsi A staging tidak dijalankan.

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| GROKBOT-STAGING | Wujud "staging" untuk menyalakan M21 + PoC B1/B5 | Yohan | **Ya** — keputusan 2026-11-09 no. 1 (staging saja) tidak bisa dijalankan tanpanya |

## Temuan (2026-11-09, dibaca lewat Vercel API, tanpa mendekripsi nilai)

- `agency-app-api` dan `web-internal-mea`: **nol custom environment** (kuota akun: 1 per project).
- Target **Preview** `agency-app-api` hanya membawa `CRON_SECRET` dan `PLAN_TICK_SECRET`.
  `DATABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`,
  `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY` **production saja** dan bertipe *sensitive*
  (tidak bisa dibaca/disalin sesi build).
- DB: hanya live `CDPS SG` (`egddxfcnrtecheiykhlf`). Tidak ada DB staging.

## Pilihan

| | Wujud staging | DB | Biaya/risiko |
|---|---|---|---|
| **A** (usul) | Custom environment `staging` di kedua project, terikat branch `staging` | live `CDPS SG` (bersama) | Murah. Data tugas staging masuk tabel `grok_*` live — tabelnya baru & kosong, production tetap flag mati sehingga tidak melihat apa pun sampai dinyalakan. Login staging = akun yang sama. |
| B | Sama seperti A | Supabase **branch** terpisah | Isolasi penuh; biaya branch per jam; perlu seed karyawan + akun auth di branch; JWT secret berbeda. |
| C | Env Preview khusus git branch `staging` (tanpa custom environment) | seperti A atau B | Sama dengan A/B, tanpa memakai kuota custom environment. |

## Yang dibutuhkan dari pemilik (sesi build tidak punya aksesnya)

1. Pilih A / B / C.
2. Isi env staging yang bertipe sensitive dan tidak bisa disalin sesi build:
   `DATABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_JWT_PUBLIC_JWK`,
   `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (agency-app-api) + padanan web-internal —
   atau beri izin eksplisit agar sesi build membuat environment & env lainnya.
3. `GROKBOT_WEBHOOK_URL` / `GROKBOT_WEBHOOK_KEY` (dikirim terpisah, tidak ke repo).

Langkah lengkap: `docs/integrations/GROK_BOT_SETUP.md` §"Menyalakan di staging".
