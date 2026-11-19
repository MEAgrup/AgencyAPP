# 2026-11-10 — M21 Tugas Grok Bot: konektor pakai header statis (jalur 2b)

**Disetujui:** Yohan Agustian (pemilik), 2026-11-10, lewat sesi build M21
("Pilih yg sederhana dl").

**Konteks:** `docs/decisions/open/grokbot-oauth-konektor.md` — konektor Grok Bot
yang hanya ber-URL tidak mengirim `Authorization` (401 ⇒ Grok mengira butuh OAuth).

## Keputusan

| # | Keputusan |
|---|---|
| 1 | Pakai **jalur 2b**: pasang ulang konektor kustom Grok Bot dengan header `Authorization: Bearer <GROKBOT_MCP_SECRET>` diketik admin saat pemasangan. **Nol perubahan kode/env/migrasi** di CDPS. Langkah: `docs/integrations/GROK_BOT_SETUP.md` §4 "Jalur 2b". |
| 2 | Jalur 3 (OAuth minimal, PR `claude/grokbot-oauth`) **tidak** dinyalakan; PR tetap draft sebagai cadangan bila 2b gagal. Menyalakannya tetap butuh persetujuan pemilik. |
| 3 | Risiko yang diterima: secret statis tersimpan di konfigurasi konektor dan tidak kedaluwarsa. Mitigasi: rotasi berkala (runbook §6), gerbang `run_id` hidup di domain tetap berlaku. |
