# Handoff Tugas Grok Bot (M21) — Sesi 2 (2026-11-09)

Lanjutan `HANDOFF_GROK_BOT_SESI1.md` (PR #569–#574 merge, migrasi live selesai,
gate live 196/46/37/88). Sesi 2 menjalankan jawaban pemilik atas §G —
`docs/decisions/2026-11-09-grokbot-jawaban-pemilik.md`.

## Aturan baru yang mengikat (mulai 2026-11-09)

- **Tidak ada self-merge.** Setiap PR M21 = **draft**, menunggu persetujuan pemilik.
- **Production tidak disentuh** (env, flag, promote, migrasi) tanpa izin tertulis.
- Nyalakan hanya di **staging**; B1 dan B5 wajib lulus di staging dulu.

## PR sesi ini (draft, belum merge)

- 503 `[Fitur Grok Bot belum aktif]` untuk route user saat flag server mati
  (menu FE boleh menyala lebih dulu) — `MSG_FITUR_BELUM_AKTIF`, `grokUserDisabledResponse`.
- Migrasi `20261225010000_m21_grok_kosongkan_isi.sql`: jalur retensi MATI bawaan
  (`grok_kosongkan_isi`, admin DB saja, GUC + frasa, audit_log). Tabel tetap 196.
  **Belum diterapkan ke live** — menunggu izin pemilik bersama merge PR.
- Dokumen: keputusan jawaban pemilik, `open/grokbot-staging.md` (baru), status
  RESOLVED pada 5 berkas open, PRD Rule 17 + tabel pesan, DATA_MODEL,
  `GROK_BOT_SETUP.md` §7 (runbook staging, bukti B1/B5).

## BLOCKER — staging tidak ada

`docs/decisions/open/grokbot-staging.md`: nol custom environment di kedua proyek
Vercel; Preview `agency-app-api` tanpa env DB/JWT; satu-satunya DB = live CDPS SG.
Env sensitive tidak bisa disalin sesi build. Menunggu pilihan pemilik (A/B/C) +
nilai env. Karena itu **env staging belum diset, flag belum dinyalakan, dan PoC
B1/B5 belum bisa dijalankan** (status: BELUM DIUJI, bukan gagal).

## Fakta yang sudah diverifikasi

- Paket Vercel mendukung cron per jam: deploy production `agency-app-api`
  dengan cron `0 1-11 * * 1-5` READY sejak #571 (K-9 selesai, tanpa pg_cron).
- Live: migrasi M21 tercatat versi `20261109072143`; flag production mati.

## Langkah berikutnya (setelah pemilik menjawab)

1. Buat target staging (A/C) atau Supabase branch (B); pemilik mengisi env sensitive.
2. Sesi build: generate `GROKBOT_MCP_SECRET` + `CRON_SECRET` khusus staging, set
   env non-rahasia (`GROKBOT_ENABLED`, `NEXT_PUBLIC_GROKBOT_ENABLED`), redeploy staging.
3. Cek 401 MCP staging; pemilik memasang Team MCP + routine + rule Auto Review.
4. PoC B1 lalu B5 → laporan LULUS/GAGAL (`GROK_BOT_SETUP.md` §7.3–7.4).
