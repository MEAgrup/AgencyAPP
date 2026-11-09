# 2026-11-09 — M21 Tugas Grok Bot: jawaban pemilik atas pertanyaan §G

**Disetujui:** Yohan Agustian (pemilik), 2026-11-09, lewat sesi build M21.
**Konteks:** pertanyaan akhir §G (`docs/plan/PROMPT_EKSEKUSI_TUGAS_GROK_BOT.md`)
setelah PR #569–#574 merge dan migrasi live. Berkas ini mencatat jawabannya;
berkas `docs/decisions/open/grokbot-*.md` diberi status RESOLVED / sebagian.

## Keputusan

| # | Topik | Keputusan |
|---|---|---|
| 1 | Lingkungan | Nyalakan **hanya di STAGING**. Production tidak disentuh sampai B1 **dan** B5 lulus dan pemilik menyetujui **tertulis**. |
| 2 | Dua flag | Server (`GROKBOT_ENABLED`) dan menu (`NEXT_PUBLIC_GROKBOT_ENABLED`) dinyalakan **bersamaan**; tanpa request tambahan untuk membaca status flag. Bila menu menyala tapi server mati, route user wajib menjawab error jelas — diimplementasikan: **503 `[Fitur Grok Bot belum aktif]`** (`MSG_FITUR_BELUM_AKTIF`), bukan 404/crash. Route mesin (MCP) tetap 404 `[integrasi Grok Bot belum dikonfigurasi]`. |
| 3 | Inventaris | Pemilik routine: Yohan. Connector Drive: akun Google pemilik, **hanya folder GROKBOT** (bukan seluruh Drive). Auto Review: rule sempit "Allow automatically" HANYA untuk `grok_task_get`, `grok_task_post_message`, `grok_task_submit_result`; tool lain tetap lewat review. Jenis akun Bot dan status "Trusted" app Grok di Admin Console: **dikonfirmasi pemilik saat PoC langkah 0** (jawaban berisi isian templat). |
| 4 | PoC | B1 dan B5 **wajib lulus di staging** sebelum production. B1: log panggilan nyata Grok Bot → MCP CDPS staging (token valid diterima; salah/kosong 401). B5: ≥5 percobaan pemohon tanpa akses dokumen, 0 ringkasan bocor, tabel per percobaan. Gagal ⇒ berhenti di T1 dan lapor; **tidak** lanjut ke OAuth tanpa persetujuan. |
| 5 | Retensi (K-4b/K-4c) | **Tidak ada penghapusan otomatis**; semua isi disimpan sampai pemilik menetapkan jumlah hari. Jalur pengosongan boleh disiapkan dalam keadaan **mati** — diimplementasikan di migrasi `20261225010000_m21_grok_kosongkan_isi.sql`: fungsi `grok_kosongkan_isi` tanpa cron/endpoint/pemanggil aplikasi, EXECUTE dicabut dari anon/authenticated/service_role (hanya admin DB), butuh `SET LOCAL cdps.grok_retensi_aktif=on` + frasa konfirmasi, satu baris `audit_log` per tugas. Trigger `forbid_mutation` tidak diubah. `GROKBOT_RETENTION_DAYS` tetap tidak dipakai kode. |
| 6a | K-9 cron | Ikuti paket Vercel. **Diverifikasi 2026-11-09:** deploy production `agency-app-api` sesudah cron per jam `0 1-11 * * 1-5` dipasang (#571) berstatus READY, dan tim punya kuota custom environment ⇒ paket mendukung cron per jam. pg_cron **tidak** diperlukan. |
| 6b | K-11 | Batasi connector ke akun + folder GROKBOT (no. 3) **sebelum** tes B5. |
| 6c | K-12 | Urutan: jalur 1 (Team MCP `${CDPS_MCP_TOKEN}`) → jalur 2 (Add MCP + secret card). OAuth hanya bila keduanya gagal **dan** pemilik menyetujui. |
| 6d | K-14 | Rule Auto Review sempit seperti no. 3. |
| 7a | Merge | **Tidak ada self-merge** untuk fitur ini, walau CI hijau. Setiap PR dibuat **draft** dan menunggu persetujuan pemilik. Tidak ada migrasi atau promote ke production tanpa izin tertulis. (Mencabut aturan §D "merge otomatis saat CI hijau" untuk M21 mulai 2026-11-09.) |
| 7b | Hitungan tabel | 196 (8 tabel baru) disetujui. Migrasi retensi tidak menambah tabel (tetap 196). |

## Temuan saat menjalankan keputusan no. 1 (belum diputuskan — lihat open/grokbot-staging.md)

Tidak ada lingkungan staging: kedua project Vercel (`agency-app-api`,
`web-internal-mea`) tanpa custom environment, dan target Preview `agency-app-api`
tidak membawa `DATABASE_URL` / `SUPABASE_JWT_SECRET` / `NEXT_PUBLIC_SUPABASE_*`
(hanya production). Satu-satunya DB adalah live `CDPS SG`. Pilihan dicatat di
`docs/decisions/open/grokbot-staging.md`.
