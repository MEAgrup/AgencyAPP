<!-- Open — M21 Tugas Grok Bot: durasi DAN mekanisme retensi isi chat/hasil (K-4b) -->

> ✅ **RESOLVED 2026-11-09** — tidak ada penghapusan otomatis; jalur `grok_kosongkan_isi` disiapkan MATI (migrasi `20261225010000`). Jumlah hari tetap menunggu pemilik. Lihat `docs/decisions/2026-11-09-grokbot-jawaban-pemilik.md` no. 5.

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| K-4b | Durasi retensi isi `grok_messages.isi` / `grok_results.markdown` untuk tugas terminal | Yohan (Director) | Tidak |
| K-4c | **Mekanisme** purge — bertabrakan dengan konvensi rumah #3 (riwayat immutable) | Yohan (Director) | Tidak |

## Pertanyaan

1. Berapa hari isi chat & hasil tugas terminal (`[Selesai]`/`[Dibatalkan]`) disimpan
   sebelum dikosongkan? (Baris, metadata, dan `audit_log` tetap.)
2. Bolehkah dibuat **satu** jalur pengosongan isi (bukan hapus baris) untuk
   `grok_messages`/`grok_results`, padahal keduanya dilindungi trigger
   `forbid_mutation` (UPDATE/DELETE ditolak) sesuai CLAUDE.md konvensi #3?

## Keadaan kode (PR-5, 2026-11-09) — sengaja TIDAK dikodekan

Plan v4 menulis "retensi bila `GROKBOT_RETENTION_DAYS` diisi" di sweeper. Itu
**tidak diimplementasikan**: purge membutuhkan UPDATE pada tabel yang immutable,
dan membuat celah di trigger `forbid_mutation` adalah penyimpangan konvensi rumah
yang wajib diputuskan pemilik, bukan diambil diam-diam oleh sesi build.

- `configFromEnv` tetap membaca `GROKBOT_RETENTION_DAYS` (nilai tersedia di
  `GrokConfig.retentionDays`), tetapi **tidak ada kode yang memakainya**. Mengisi
  env ini hari ini **tidak berpengaruh**; `.env.example` dan PRD §7 menyatakannya.
- Usulan bila disetujui: migrasi baru berisi fungsi `grok_purge_isi(p_before
  timestamptz)` SECURITY DEFINER yang mengosongkan `isi`/`markdown` menjadi
  `'[dihapus — retensi]'` lewat GUC lokal yang dikecualikan trigger, mencatat satu
  baris `audit_log` per tugas, dipanggil tick sweeper sekali sehari. Butuh entri
  keputusan baru + tes immutability yang membuktikan jalur lain tetap tertutup.

## Siapa yang memutuskan

Yohan Agustian.
