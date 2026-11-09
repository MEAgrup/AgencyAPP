# 2026-11-09 — M21 Tugas Grok Bot: dinyalakan langsung di PRODUCTION

**Disetujui:** Yohan Agustian (pemilik), 2026-11-09, lewat sesi build M21
("buat langsung semua perubahan di production"; dikonfirmasi ulang lewat
pertanyaan eksplisit soal gerbang B1/B5 — jawaban: "Ya, nyalakan di production").

**Mengubah:** `2026-11-09-grokbot-jawaban-pemilik.md` keputusan no. 1 dan no. 4
("staging dulu; production tidak disentuh sampai B1 dan B5 lulus"). Opsi A
staging di `open/grokbot-staging.md` tidak dijalankan.

## Keputusan

| # | Keputusan |
|---|---|
| 1 | Fitur Grok Bot dinyalakan **langsung di production**. Gerbang "B1/B5 lulus di staging dulu" **dicabut** pemilik; B1 dan B5 diuji **di production** sesudah fitur menyala. |
| 2 | Env production yang diisi asisten (nama saja): `agency-app-api` → `GROKBOT_ENABLED`; `web-internal-mea` → `NEXT_PUBLIC_GROKBOT_ENABLED`. `CRON_SECRET` sudah ada (dipakai bersama preview+production) dan **tidak diubah**. |
| 3 | Env rahasia diisi **pemilik sendiri** di dashboard Vercel (`agency-app-api`, Production): `GROKBOT_WEBHOOK_URL`, `GROKBOT_WEBHOOK_KEY`, `GROKBOT_MCP_SECRET` (acak ≥32 byte; nilai yang sama dipasang di konfigurasi MCP Grok Bot). Nilainya tidak ditulis di repo/PR/log. |
| 4 | Redeploy production kedua project dilakukan **setelah** pemilik menyatakan env rahasia terisi. Sebelum itu env baru belum berlaku. |
| 5 | Mematikan kembali: hapus/ubah kedua flag lalu redeploy. Route user menjawab 503 `[Fitur Grok Bot belum aktif]`, MCP 404. |

## Risiko yang diterima pemilik

- Menu dan endpoint MCP terbuka untuk pengguna CDPS production sebelum B1
  (penolakan token salah/kosong) dan B5 (0 ringkasan bocor ke pemohon tanpa
  akses dokumen) terbukti pada Grok Bot nyata.
- Bila B1 atau B5 gagal di production: matikan flag (no. 5), lapor, berhenti di
  T1; OAuth tetap butuh persetujuan pemilik.
