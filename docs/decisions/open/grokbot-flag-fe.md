# grokbot-flag-fe — flag menu FE terpisah dari flag server

> ✅ **RESOLVED 2026-11-09** — dua flag dinyalakan bersamaan; server mati ⇒ route user 503 `[Fitur Grok Bot belum aktif]`. Markdown tetap teks apa adanya. Lihat `docs/decisions/2026-11-09-grokbot-jawaban-pemilik.md` no. 2.

**Status:** asumsi (default plan §16/§F dipakai, dicatat untuk dikonfirmasi pemilik)
**Tanggal:** 2026-11-09 · **Modul:** M21 Tugas Grok Bot · **PR:** PR-4 (FE)

## Konteks
`GROKBOT_ENABLED` dibaca `apps/api` (server). `web-internal` adalah project
Vercel terpisah dan tidak bisa membaca env server saat merender sidebar. Tanpa
gerbang di FE, menu "Tugas Grok Bot" akan tampil untuk semua karyawan walaupun
setiap route menjawab 404.

## Asumsi yang dipakai
- Menu digerbang `canUseGrokBot(role)` = `NEXT_PUBLIC_GROKBOT_ENABLED === '1'` **dan**
  (Director ∨ OD ∨ punya divisi). Default kosong ⇒ menu tersembunyi untuk semua
  (konservatif — sejalan dengan "default MATI sampai pemilik menyalakan").
- Grup "MEA AI Tools" kini memuat 3 baris: dua halaman Ads + `/grok-bot`.
  Tes `nav.test.ts` diperbarui (predikat by-reference, flag mati/nyala).
- Hasil markdown dari bot ditampilkan sebagai **teks apa adanya** (pre-wrap,
  di-escape React) — tidak ada renderer HTML/markdown, jadi tidak ada permukaan
  XSS. Link eksternal hanya http(s) dan selalu lewat konfirmasi.
- Kolaborator dipilih dari `/employees/assignable` tanpa filter divisi.

## Yang perlu diputuskan pemilik
1. Setuju dua flag (server + FE) dinyalakan bersamaan? Alternatif: FE memanggil
   endpoint status ringan untuk mengetahui flag server (tambah 1 request per load).
2. Perlu renderer markdown (heading/list/tabel) untuk hasil? Bila ya, butuh
   library sanitasi — keputusan dependensi baru.
