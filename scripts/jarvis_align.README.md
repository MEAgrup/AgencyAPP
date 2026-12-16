# jarvis_align — penyelarasan identitas HRIS (dijalankan SAAT DEPLOY)

Tool sekali-jalan untuk menyiapkan akun karyawan agar login Jarvis bisa aktif.
Mengisi `jarvis_id` + `office_email`, dan menyamakan email akun ke email HRIS.
**Bukan** bagian CI; dijalankan manual saat deploy, setelah migrasi `jarvis_id`
diterapkan dan `JARVIS_API_KEY` tersedia.

## Yang dilakukan
- **ALIGN (default):** untuk tiap karyawan terkonek, set email app + auth ke
  email HRIS (personal) dan stamp `jarvis_id` + `office_email`. Grup "email sama"
  dicocokkan otomatis; grup "email beda" dari `jarvis_align.<app>.json`.
  **Tidak mencabut sesi** — orang tetap login, pindah ke Jarvis saat login baru.
- **`--deactivate`:** tambahan — set `active=false` + cabut sesi untuk karyawan
  yang sudah keluar di HRIS (daftar di file json).

Aman: default **dry-run** (hanya membaca + mencetak rencana). Menulis hanya
dengan `--apply`. Idempoten.

## Menjalankan
```bash
# dari root repo
APP=<mcn|msdps|cdps> \
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
JARVIS_API_KEY=... \
node scripts/jarvis_align.mjs                 # dry-run (lihat rencana)

# jalankan sungguhan:
... node scripts/jarvis_align.mjs --apply
# sekalian nonaktifkan yang sudah keluar:
... node scripts/jarvis_align.mjs --apply --deactivate
```

Urutan deploy per app: (1) merge PR, (2) terapkan migrasi `jarvis_id`,
(3) set env Jarvis + `JARVIS_LOGIN_ENABLED=true`, (4) `node scripts/jarvis_align.mjs`
dry-run → cek → `--apply`, (5) uji login satu akun, (6) `--deactivate`.
