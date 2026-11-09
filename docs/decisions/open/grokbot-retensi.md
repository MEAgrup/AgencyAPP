<!-- Open — M21 Tugas Grok Bot: durasi retensi isi chat/hasil (K-4b) -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| K-4b | Durasi retensi isi `grok_messages.isi` / `grok_results.markdown` untuk tugas terminal | Yohan (Director) | Tidak |

## Pertanyaan

Berapa hari isi chat & hasil tugas terminal (`[Selesai]`/`[Dibatalkan]`) disimpan
sebelum dikosongkan? (Baris, metadata, dan `audit_log` tetap.)

## Default yang dipakai sementara

`GROKBOT_RETENTION_DAYS` **kosong = tanpa purge**. Kode retensi tetap disiapkan di
tick sweeper dan baru aktif bila env diisi.

## Siapa yang memutuskan

Yohan Agustian.
