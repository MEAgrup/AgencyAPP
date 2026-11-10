<!-- Open — M21 Tugas Grok Bot: konektor Grok Bot tidak bisa mengirim header bearer statis (K-12 jalur 3) -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| K-12b | Pilih jalur konektor: 2b (header statis diketik) atau 3 (OAuth minimal) | Yohan | **Ya** — konektor Grok Bot belum tersambung |
| K-12c | Bila jalur 3: setujui env + redeploy production, siapa Director penyetuju | Yohan | Ya untuk jalur 3 |

## Masalah (laporan Engineer Bot, 2026-11-10)

- MCP `https://agency-app-api.vercel.app/api/v1/grok-mcp` live; tanpa token / token
  salah ⇒ 401; dengan `GROKBOT_MCP_SECRET` benar ⇒ `tools/list` 3 tool.
- Konektor Grok Bot terpasang hanya dengan URL ⇒ 401 ⇒ Grok mengira butuh OAuth
  ("perlu login"), tetapi CDPS tidak punya metadata OAuth (404) ⇒ connect gagal.
- Secret di komputer bot hanya env shell; tidak bisa disisipkan ke header konektor;
  jembatan stdio gagal membacanya.
- Grok Bot mendukung: (i) konektor kustom dengan header statis diketik saat
  pemasangan; (ii) OAuth dengan client pre-registered (CLIENT_ID [+ SECRET] +
  scopes); (iii) OAuth biasa dengan discovery.

## Opsi

| Opsi | Perubahan CDPS | Keamanan | Dampak B1 / B5 |
|---|---|---|---|
| **2b. Header statis diketik admin saat pasang konektor** | **Nol** (sudah live) | Secret statis tidak kedaluwarsa, tersimpan di config konektor; bocor ⇒ berlaku sampai dirotasi. Gerbang `run_id` hidup tetap membatasi apa yang bisa dilakukan. | B1 persis seperti rencana awal (bearer valid diterima, salah/kosong 401). B5 tidak terpengaruh. |
| **3. OAuth 2.1 minimal, client pre-registered, login hanya Director** (dibangun di PR ini, MATI bawaan) | 5 route baru + 1 lib, **tanpa migrasi**; 5 env wajib baru | Token 1 jam + refresh 30 hari terikat `aud`/`typ`/client; tanpa DCR (tidak ada pendaftaran client publik); redirect allow-list persis; PKCE S256 wajib; hanya Director (+ allow-list email) via login CDPS yang sama (rate limit sama); dicabut dengan ganti kunci atau matikan flag; Director nonaktif ⇒ refresh ditolak. Permukaan serangan baru: halaman login di domain API (phishing/brute force — dimitigasi rate limit, CSP, frame-ancestors none). Kode sekali-pakai hanya best-effort per instance (PKCE tetap mengikat). | B1 diperluas: token OAuth valid diterima, kosong/salah/kedaluwarsa/aud lain 401. B5 tidak terpengaruh — kebocoran ringkasan ditentukan gerbang `run_id` + akses dokumen pemohon di domain, bukan cara transport mengautentikasi. |
| 3' OAuth penuh + dynamic client registration | + endpoint registrasi publik, + tabel client (migrasi) | Siapa pun bisa mendaftarkan client; butuh penyimpanan + pembersihan | Sama dengan 3 |
| ✗ Secret di path URL (`/grok-mcp/k/<secret>`) | Kecil | **Ditolak:** secret masuk log akses Vercel/Grok/proxy dan riwayat | — |
| ✗ Matikan auth MCP / allow-list IP | Kecil | **Ditolak:** IP Grok tidak stabil/terdokumentasi; endpoint jadi publik | — |

## Rekomendasi

1. **Coba jalur 2b dulu** (nol kode, sesuai urutan K-12 pemilik 2026-11-09:
   jalur 1 → 2 → OAuth hanya dengan persetujuan). Langkah: `GROK_BOT_SETUP.md` §4
   "Jalur 2b".
2. Bila 2b tidak bisa (mis. form konektor tidak punya field header, atau pemilik
   tidak mau secret statis tersimpan di konektor): **setujui jalur 3**, isi env
   (§4 "Jalur 3"), redeploy, connect dengan akun Director.

## Default yang dipakai sementara

- Kode jalur 3 ada di repo tetapi **mati**: tanpa `GROKBOT_OAUTH_ENABLED=1` dan
  konfigurasi lengkap, semua endpoint OAuth 404 dan MCP hanya menerima bearer
  statis — perilaku production tidak berubah sama sekali.
- Tidak ada env/migrasi production yang diubah oleh sesi kode.

## Siapa yang memutuskan

Yohan Agustian.
