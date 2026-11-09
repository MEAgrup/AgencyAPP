<!-- Open — M21 Tugas Grok Bot: inventaris akun, izin, paket Vercel (K-7, B6, B10, K-9) -->

> 🟡 **SEBAGIAN RESOLVED 2026-11-09** — pemilik routine, connector (folder GROKBOT), rule Auto Review, paket Vercel (cron per jam didukung — diverifikasi) terjawab. Jenis akun Bot & status "Trusted" app Grok dikonfirmasi saat PoC langkah 0. Lihat `docs/decisions/2026-11-09-grokbot-jawaban-pemilik.md` no. 3, 6a.

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| GROKBOT-AKUN | Inventaris akun Grok Bot MEA (plan §14 langkah 0) | Yohan (pemilik akun Bot) | **Ya untuk menyalakan flag**; tidak untuk kode |

## Pertanyaan

1. Jenis akun Grok Bot MEA (personal / The X Subscription / tim Cursor)? Apakah ada
   **tim Cursor** (menentukan jalur 1 Team MCP/plugin variable dan Admin API usage)?
2. Bot personal atau shared? **Siapa pemilik routine** "CDPS Task"? (Connector &
   usage run mengikuti pemilik routine — F17.)
3. Connector yang terpasang: Google Drive? Akun Google mana? Folder apa saja yang
   bisa dibuka akun itu?
4. Apakah admin Google Workspace MEA sudah men-"Trusted" app **Grok** (Security →
   API controls → Manage third-party app access)? (B10)
5. Auto Review on/off; rule "Allow automatically"/"Ask first" yang sudah ada.
6. **Paket Vercel** proyek `agency-app-api` (B6/K-9): Hobby hanya mengizinkan cron
   harian. Bila bukan Pro/Enterprise, jadwal `0 1-11 * * 1-5` tidak jalan.

## Default yang dipakai sementara

- Jadwal sweeper **opsi (a)**: Vercel Cron `0 1-11 * * 1-5` di `apps/api/vercel.json`
  → `GET /api/v1/internal/grok-bot/tick`. Bila paket tidak mengizinkan, fallback
  (b) pg_cron + `pg_net` **tidak** dipasang tanpa persetujuan pemilik (K-9).
- Dispatch dari kejadian user tidak bergantung pada sweeper, jadi fitur tetap
  berjalan tanpa cron; yang hilang hanya retry stuck otomatis.

## Siapa yang memutuskan

Yohan Agustian (Director / pemilik akun Bot & Vercel).
