<!-- Open — M21 Tugas Grok Bot: autentikasi MCP server CDPS dari Grok Bot (B1, K-12, K-14, B9) -->

> **Lanjutan 2026-11-10:** konektor Grok Bot tidak bisa mengirim header dari variable/secret (jalur 1/2 gagal di PoC). Opsi jalur 2b (header diketik saat pasang) dan jalur 3 (OAuth minimal, kode MATI bawaan) — lihat `docs/decisions/open/grokbot-oauth-konektor.md`.

> ✅ **RESOLVED 2026-11-09 (urutan)** — K-12: jalur 1 → jalur 2; OAuth hanya dengan persetujuan pemilik. K-14: rule Auto Review sempit untuk 3 tool. Bukti B1 tetap menunggu PoC staging. Lihat `docs/decisions/2026-11-09-grokbot-jawaban-pemilik.md` no. 4, 6c, 6d.

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| B1/K-12 | Jalur autentikasi Grok Bot → MCP CDPS | Yohan + hasil PoC langkah 2 | **Ya untuk menyalakan flag** |
| K-14 | Rule Auto Review "Allow automatically" | Yohan | Hanya bila kartu approval muncul (B9) |

## Pertanyaan

1. Apakah Grok Bot mengirim header statis dari Team MCP / plugin variable
   (`Authorization: Bearer ${CDPS_MCP_TOKEN}`) ke server MCP kustom? Belum ada
   kalimat vendor yang eksplisit — wajib dibuktikan PoC langkah 2.
2. Bila jalur 1 (Team MCP/plugin) dan 2 ("Add this MCP server" + secure secret
   card) gagal: bangun OAuth 2.1 (+3–5 hari) atau berhenti? (K-12)
3. Bila run routine memunculkan kartu approval untuk tool `grok_task_*` (B9),
   setujui rule "Allow automatically" **sempit** hanya untuk `grok_task_*`? (K-14)

## Default yang dipakai sementara

- Jalur 1 didokumentasikan lengkap (`plugin.json` + `mcp.json`); jalur 2/3 hanya
  dokumen. Server: bearer `GROKBOT_MCP_SECRET` constant-time, env kosong ⇒ 401.
- Tidak ada kode OAuth 2.1.
- Rule Auto Review: tidak dipasang oleh sesi kode (tindakan pemilik).

## Siapa yang memutuskan

Yohan Agustian.
