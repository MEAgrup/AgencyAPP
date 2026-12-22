# Backlog — PDT (Pusat Data Toko)

> Disusun 2026-09-12 dari `docs/prd/CDPS_PDT_Pusat_Data_Toko.md` (PRD v1.1) + 10 keputusan terkunci
> `PDT-15`…`PDT-27` (`docs/DECISIONS.md`, tiga baris 2026-09-12).
>
> ### Status hari ini: **NOL KODE, NOL MIGRASI.** Yang sudah ada hanya dokumen.
> Ini disengaja, bukan tertinggal. PRD sendiri (§Langkah konkret #1/#2/#2b) menaruh **tiga** hal
> sebagai prasyarat *sebelum migrasi pertama di-merge*: entri `DECISIONS.md` (✅ selesai),
> jawaban P-01…P-11 (⚠️ 6 dari 11 masih menunggu manusia), dan daftar `kolom_dipanen` per modul
> (❌ belum — pekerjaan Hans + Anty).
>
> **Jangan mulai G1 sebelum §5 dan §6 di bawah tertutup.** Verifikasi ke kode menemukan **tiga dari
> sebelas asumsi premisnya keliru**; dua di antaranya menyebut tipe kolom yang tidak ada di CDPS.
>
> ### Update sesi 2 (2026-09-13, ketokan Nerissa — masih **NOL KODE, NOL MIGRASI**)
> Sembilan dari sebelas Open Assumptions sekarang tertutup (§6 di bawah) — P-01/P-06/P-08/P-10/P-11
> ditutup sesi ini, di atas empat yang sesi 1 sudah jawab. **Daftar `kolom_dipanen`
> (`docs/backlog/PDT_KOLOM_DIPANEN.md`) sudah ada**, tapi **belum lengkap secara sengaja**: bucket
> "human call" (11 kolom tanpa konsumen ⇒ buang, ketokan Q-6) tidak ditulis karena rekomendasi
> aslinya tidak ditemukan di repo mana pun — lihat berkas itu §7. Ini **tidak** memblokir G1 (G1-02
> sudah punya bucket 1 + bucket 2 lengkap, yang memang whitelist-nya); ia memblokir kelengkapan
> penuh `pdt_parser_modul.kolom_dipanen` sebelum daftar itu jadi kanonik selamanya.
>
> ### Ringkasan jumlah tiket per gelombang (2026-09-14 — jauh sesudah "NOL KODE" di atas)
> **17 tiket bernomor** di seluruh §1-§5 (`### G<gelombang>-<nomor>`): **G1** 12 (`G1-00`…`G1-11`),
> **G2** 2 (`G2-01`/`G2-02`), **G3** 0 (§3 masih prosa, belum dipecah jadi tiket bernomor), **G4** 3
> (`G4-01`…`G4-03`), **G5** 0 (⛔ diblokir, sengaja belum dijadwalkan — §5). Status ringkas: **G1-00
> s.d. G1-08 SELESAI** (migrasi+engine+tes, lihat commit/`docs/DECISIONS.md` per tiket); **G1-09
> SEDANG BERJALAN** — bukan satu langkah, sudah 5 dari ~6 sub-langkah (pratinjau, G1-09-BODY-BESAR,
> commit 2a, rekonsiliasi 2b-i, baris fakta 2b-ii DIMULAI SATU modul dari 25 — halaman UI
> sub-langkah 3 masih menyusul, lihat catatan status di bawah DoD G1-09 §1); **G1-10**/**G1-11**
> belum dimulai; **G2**/**G4**
> belum dimulai (nol seed/nol UI di luar struktur tabel G1-01). Angka ini TIDAK termasuk tiket
> non-coding §7 atau Open Assumptions §6 (bukan "tiket G", pertanyaan/keputusan pemilik).

---

## 0. Prasyarat & gerbang

Semua tiket di berkas ini tunduk pada delapan pagar berikut. Melanggar salah satunya =
CI merah, bukan diskusi gaya.

1. **Migrasi HANYA** lewat `supabase/migrations/**` + `apply_migration` **per berkas**.
   Jangan `psql -f` (O38), jangan `supabase db push` (O65), jangan hand-edit schema.
2. **Empat gerbang hitung CI**, dan keduanya naik dalam **SATU commit** —
   `.github/workflows/ci.yml` **dan** `scripts/db-rebuild.sh`. Menaikkan salah satu saja
   menghasilkan suite hijau palsu (pelajaran PR #170 / #335).

   | Gerbang | Nilai hari ini | Bergerak untuk PDT? |
   |---|---|---|
   | `public` base tables | **161** | ✅ ya — naik sebanyak tabel `pdt_*` yang lahir |
   | `entity_prefix` | **44** | ❌ **tidak** — semua tabel PDT `bigint identity`, nol prefix baru (koreksi K-2) |
   | `sm_machines` | **35** | ❌ tidak, kecuali sebuah entitas PDT diberi lifecycle (lihat G1-03) |
   | `notif_events` | **74** | ⚠️ naik **hanya** bila katalog versi baru didaftarkan (O55) |

3. **`route-parity.test.ts` `KNOWN_GAPS` tetap KOSONG.** Setiap path yang dipanggil
   `web-internal` wajib dilayani `apps/api`. Menambah satu baris = mengakui satu halaman
   tidak berfungsi, dan itu butuh entri `DECISIONS.md` tersendiri.
4. **`shape-parity.test.ts`** — tiap objek domain yang keluar lewat `apps/api` melewati
   `*ToWire` di `apps/api/src/lib/wire.ts`, dengan `null` eksplisit. **Kunci yang HILANG lebih
   berbahaya daripada `null`** (kelas bug O43: halaman blank walau route menjawab 200).
5. **Status ditulis eksklusif oleh `sm_transition`.** Tidak ada kolom status yang diset
   `UPDATE` mentah. Alternatif sah: **nol** state machine, secara sengaja (preseden M19 `dailyops`).
6. **Pesan validasi Bahasa Indonesia dalam `[...]`**, string persis dari PRD.
7. **Izin = predikat bernama** di `packages/domain/src/pdt.ts`, bukan permission-key
   (koreksi K-3; ketokan PX-M2a 2026-09-12). RLS memikul row-scope.
8. **`archive/backend-go/**` tidak disentuh.** Arsip read-only (C-05).

> ⚠️ **Status 2026-09-17 (sesi 35).** Live `CDPS SG` ditemukan tertinggal 23 migrasi (sejak
> `20261018010000` sampai `20261109010000` — praktis seluruh G1-09 sub-langkah 2b-ii, G1-10,
> G2-01, G2-02, dan G4-01) meski backlog/DECISIONS mencatatnya DITUTUP. Sudah ditutup (lihat
> `docs/DECISIONS.md` 2026-09-17 "DRIFT SKEMA LIVE DITEMUKAN+DITUTUP"). **Pelajaran untuk sesi
> berikutnya: jangan percaya "sudah di-apply live" dari catatan sesi lalu — jalankan
> `mcp__Supabase__list_migrations` terhadap `egddxfcnrtecheiykhlf` di awal sesi dan bandingkan
> langsung ke `supabase/migrations/**` sebelum mulai tiket baru.**

---

## 1. G1 — Fondasi: tabel, parser, rekonsiliasi, upload

> **Gerbang keluar G1:** ≥ **10 klien nyata** berstatus `verified` (campuran TikTok & Shopee),
> rekonsiliasi ≤ 0,5% — **bukan** data seed. Dan sejak G1 merge: **nol batch baru** lewat tool lama.

### G1-00 · Prasyarat data ("G0") — **sebelum G1 bisa lulus UAT**
Ditambahkan sesi 2 (`docs/handoff/HANDOFF_PDT_SESI1.md` §5 menyebutnya "G0"; nomor tiketnya
`G1-00` supaya tetap satu urutan dengan G1-01…G1-11 di backlog ini). ⚠️ **G1 tidak bisa lulus UAT
sebelum tiket ini selesai** — gerbang keluar G1 (≥10 klien nyata `verified`) tidak tercapai kalau
data klien di bawahnya masih kotor.

Fakta hari ini (§7.1 handoff, query read-only 2026-09-12): **16 dari 27** klien tanpa AM
(mayoritas testing, ketokan F-8); kosakata `client_platforms.platform` = `Shopee | TikTok Shop |
TikTok Shop, Shopee | TikTok Shop, Shopee, Tokopedia | Tokopedia` dengan **nol CHECK**.

- **Hapus klien testing** (ketokan F-8: *"Klien tanpa AM mayoritas testing. Yang testing dihapus,
  yang belum di-assign."*). Ini keputusan **manusia per baris** (Nerissa/Anty menentukan mana
  testing, mana belum sempat di-assign) — dieksekusi sebagai transaksi SQL langsung + baris
  `audit_log` per penghapusan/nonaktivasi, pola yang sama dengan pembersihan baris kembar
  `client_platforms` di PX-M2a §4b (`DECISIONS.md` 2026-09-12). **Bukan** DELETE mentah tanpa jejak.
- **Assign AM ke klien real** yang tersisa tanpa AM — prasyarat `canUploadBatch(actor, ownerAm)`
  (K-3) punya `ownerAm` untuk digigit; klien tanpa AM tidak bisa punya batch PDT yang sah.
- **`client_platforms.platform` jadi pilihan** — migrasi kecil: enum/CHECK ke
  (`tiktok`/`shopee`/`meta`/`tokopedia`), plus normalisasi baris live yang hari ini menyimpan
  gabungan teks bebas (`"TikTok Shop, Shopee"` dll., ketokan F-5: *"toko yang melanggar itu toko
  testing"* — dua baris gabungan diperkirakan terhapus bersama data testing di atas, bukan
  dinormalisasi terpisah). ⚠️ Ini **satu-satunya** bagian tiket ini yang benar-benar migrasi;
  pembersihan datanya sendiri manual/SOP, bukan kode aplikasi.

**DoD:** nol klien testing tersisa · nol klien real tanpa AM · `client_platforms.platform` ber-CHECK
· nol baris `platform` bergabung tersisa · baseline "10 klien nyata `verified`" (gerbang G1) diukur
dari data yang sudah bersih ini, bukan dari 27 klien hari ini yang 16-nya testing.

### G1-01 · Migrasi tabel `pdt_*` + RLS + gerbang CI
Tabel dari PRD §6.1–§6.4. Semua `bigint GENERATED ALWAYS AS IDENTITY` (koreksi K-2).

- **Batch & berkas:** `pdt_upload_batch` (termasuk kolom paket raw PDT-25/PDT-26:
  `raw_path`, `raw_sha256`, `raw_bytes`, `raw_entri`, `raw_entri_dilewati`,
  `retensi_sampai date NOT NULL`, `retensi_alasan`, `raw_dihapus_pada`, `legal_hold`),
  `pdt_file` (satu baris per **entri di dalam ZIP**).
- **Fakta:** `pdt_fact_shop_daily`, `pdt_sku_master`, `pdt_fact_sku_period`,
  `pdt_fact_content`, `pdt_fact_creator_period`, `pdt_fact_ads`.
- **Konfigurasi:** `pdt_parser_modul`, `pdt_kolom_alias`, `pdt_benchmark`, `pdt_usulan_katalog`,
  ENUM `pdt_satuan_t`.
- **Usulan & laporan:** `pdt_usulan`, `pdt_laporan_kiriman`.

⛔ **JANGAN lahirkan `level2_category` dan `price_segment` di `pdt_sku_master`** (koreksi K-4) —
tipenya tidak ada di CDPS. Keduanya milik G5, yang diblokir. Menambahkan kolom `text` "sementara"
adalah persis cara taksonomi bercabang dua.

**Pola yang disalin, bukan dikarang:**
- `pdt_benchmark` → **huruf per huruf `adsscanner_benchmark`**
  (`20260910010000_gelombang4_adsscanner.sql:81-148`): `versi integer PK`, `nilai jsonb`,
  `aktif boolean default true`, trigger `_frozen()` yang menolak **semua** UPDATE dan DELETE,
  `REVOKE` + `ENABLE RLS` + **nol policy**. Versi aktif dibaca
  `where aktif = true order by versi desc limit 1`. **`aktif` tidak pernah dibalik** — sebuah versi
  boleh **lahir** non-aktif (draft/rollback). Nol partial unique. Preseden kedua yang sudah
  mengikuti pola ini: `px_eligibility_policy`.
- `pdt_laporan_kiriman` append-only → trigger `_frozen()`, pola `client_reports_frozen()`.
- RLS varian B (GRANT SELECT + satu policy ber-scope Account) untuk tabel yang dibaca AM;
  varian A (nol policy, default-deny) untuk `pdt_benchmark` dan `pdt_usulan_katalog`.

**Constraint yang PRD sebut eksplisit dan mudah terlewat:**
- Unique partial `(client_platform_id, periode_mulai, periode_selesai)` **WHERE `status='verified'`**
  — batch `ditolak`/`digantikan` **tidak** boleh memblokir penggantinya (Rule 36).
- CHECK `raw_dihapus_pada IS NULL OR raw_path IS NOT NULL`.
- Index `(retensi_sampai)` **WHERE** `raw_dihapus_pada IS NULL AND legal_hold = false` — indeks
  kerja job purge.
- **Tiap kolom fakta wajib menyebut konsumennya di komentar migrasi**
  (`-- konsumen: report.dimensi_roas, px.L2`). Kolom tanpa konsumen tidak boleh lahir (PDT-27).

**DoD:** `scripts/db-rebuild.sh` hijau di angka tabel yang baru · gerbang CI + `db-rebuild.sh`
naik dalam satu commit · tes RLS per peran · tes immutability (`pdt_benchmark`,
`pdt_laporan_kiriman` tanpa jalur UPDATE/DELETE) · tes unique-partial menggigit di DB
(batch `ditolak` boleh diganti, batch `verified` tidak).

### G1-02 · Seed `pdt_parser_modul` — **menyatukan EMPAT registry, bukan satu**
> **`kolom_dipanen` per modul sudah disusun** di `docs/backlog/PDT_KOLOM_DIPANEN.md` (sesi 2,
> Task §4 Tugas 2) — pakai berkas itu, jangan menyusun ulang whitelist dari §7 PRD secara harfiah
> (§7 PRD sendiri sekarang menunjuk balik ke `PDT_KOLOM_DIPANEN.md` sebagai daftar yang mengikat).
> Satu bucket di berkas itu **belum lengkap secara sengaja** — bucket 3 "human call" (11 kolom
> tanpa konsumen ⇒ buang) menunggu rekomendasi asli Hans/Anty; itu tidak menghalangi seed modul,
> karena bucket 1 + bucket 2 (yang justru harus **masuk** whitelist) sudah lengkap.

Konsekuensi P-04 (🟠 sebagian, §5). Yang harus disatukan ke `tanda_tangan_kolom jsonb`:

| Registry hari ini | Isi |
|---|---|
| `packages/core/src/baseline/detect.ts` | 12 tipe Seller Center (`shop_tt`, `prod_tt`, `vid_toko`, `ads_prod`, …) |
| `packages/core/src/report/detect.ts` | 4 tipe TikTok Ads Manager (`ttam_*`) |
| `packages/core/src/report/shopee/detect.ts` | 17 tanda tangan Shopee |
| `packages/core/src/adsscanner/tiktok/detect.ts` | tanda tangan Ads Scanner |

Plus modul baru dari PRD §7 yang belum punya registry sama sekali (`shopee_video` header 2 lapis,
`shopee_chat_broadcast`, `meta_ads`).

- **Deteksi modul TIDAK BOLEH bergantung nama berkas** (Rule 6). UAT Fim Motor membuktikan
  kenapa: `parseFilename` mengembalikan `null` untuk **15 dari 15** berkas nyata, dan fallback
  tanda tangan memberi 8 benar · **3 SALAH SLOT** · 4 tak terdeteksi. Salah-slot adalah kasus
  berbahayanya (bagian Affiliate diam-diam terisi angka search-ads).
- **Baris header dicari, tidak diasumsikan** (Rule 7): CSV iklan Shopee baris **8**,
  `Data-Semua-Iklan-Live` baris **7**, TikTok `Live Analysis`/`Video Performance List` baris **3**,
  `product_list` baris **4**, `video-overview` **dua lapis**.
- Pakai ulang `readSheet` (`packages/core/src/baseline/sheet.ts`) — ia **sudah** menangani
  header dua lapis dan kolom duplikat lewat sufiks `nama#j` (perbaikan O70). ⛔ Jangan ubah
  heuristik hitungan LABEL UNIK-nya.

**DoD:** setiap modul di PRD §7 punya baris seed · deteksi diuji terhadap **28 berkas sample**
(Fim Motor/Shopee, Avitaskin/TikTok) dengan target **nol salah-slot** · `pdt_kolom_alias`
append-only terisi untuk alias yang sudah diketahui.

### G1-03 · Normalisasi angka terpusat — **pilih NaN, bukan 0**
PRD §6.7 minta "normalisasi angka lokal terpusat, bukan per modul". Hari ini ada **dua** semantik
yang berbeda dan keduanya dipakai:

| Fungsi | Gagal parse ⇒ | Dipakai di |
|---|---|---|
| `n()` — `packages/core/src/baseline/angka.ts` | **`0`** | baseline, report |
| `parseIndonesianNumber()` — `packages/core/src/skuscreener/parse.ts` | **`NaN`** | SKU screener |

**Keputusan: NaN** untuk jalur PDT. PRD Product Exchange Rule 14 sudah memutuskan hal yang sama
untuk alasan yang sama, dan `0`-diam-diam adalah persis kelas bug yang PDT Rule 12 hapus.

⚠️ **Tapi `n()` BUKAN bug — jangan "perbaiki" ia.** Docblock-nya menyatakan maksudnya:
*"a present-but-empty cell is 0. Absence of the whole COLUMN is a different thing — see
metrik.ts."* Jadi ia membedakan **sel kosong** (sah bernilai 0) dari **kolom yang tidak ada**
(ditangani di tempat lain). Mengubah `n()` akan menggeser skor seluruh laporan & baseline yang
sudah berjalan. Yang benar: fungsi PDT **membedakan tiga keadaan** — sel kosong ⇒ `0`,
nilai tak terbaca ⇒ `NaN`, kolom tak ada ⇒ kegagalan parse bernama (Rule 9). Dua parser lama
tetap di tempatnya sampai pemakainya ikut pindah. Encoding: CSV Shopee `utf-8-sig`, pemisah koma, angka format
Indonesia (`1.234,56`); Ads Manager memakai `.` sebagai desimal sedangkan Seller Center sebagai
ribuan — keduanya wajib ditangani satu fungsi.

**DoD:** satu fungsi, diuji terhadap kedua konvensi · nol pemanggil baru `n()` di jalur PDT.

### G1-04 · Bucket `pdt-raw` + pagar paket ZIP — **infrastruktur pertama di repo ini**
P-09 ✅ terkonfirmasi: **nol preseden**. Tidak ada bucket, `supabase/functions/`, atau
`createSignedUrl` di mana pun.

- Bucket **privat**, path `{client_id}/{client_platform_id}/{periode_selesai}/{batch_id}.zip`.
  **Tidak pernah** publik; akses hanya lewat signed URL **≤ 15 menit**, hanya untuk peran yang
  boleh membaca batch itu.
- **Pagar sebelum satu entri pun dibaca** (Rule 42): ≤ **50 MB** · ≤ **40 entri** ·
  rasio dekompresi ≤ **100:1**.
- **Entri ditolak** (Rule 41): ZIP bersarang · entri terenkripsi/berkata sandi · ekstensi di luar
  `.xlsx`/`.xls`/`.csv` · **zip-slip** (path keluar dari akar arsip).
- **Entri dilewati tanpa peringatan:** `__MACOSX/`, `.DS_Store`, berkas berawalan `._` —
  sample nyata membawanya dan itu normal untuk zip dari macOS.
- Ekstraksi **streaming ke disk sementara**, tidak seluruhnya ke memori.
- `sha256` dihitung untuk **paket** dan **tiap entri**. Sidik jari entri sama pada
  `client_platform_id` berbeda ⇒ **peringatan keras**. (Hari ini indeksnya ada di
  `riset_awal_sumber_berkas`/`client_report_berkas` tapi **nol query** pernah memakainya.)

**DoD:** bucket ada di staging · pagar diuji dengan zip bomb sintetis + zip-slip + ZIP bersarang ·
signed URL kedaluwarsa benar-benar menolak.

### G1-05 · Parse **di server** — pemindahan arsitektur yang sesungguhnya
Hari ini `XLSX.read` jalan **di browser** (`web-internal/src/lib/{riset-awal,report,skuscreener,adsscanner}.ts`);
server hanya menerima array-of-arrays. PRD §6.7 minta parse **di server**.

Yang **tidak** perlu ditulis ulang: seluruh engine di `packages/core` sudah murni, DOM-free, dan
menerima AoA. Yang pindah hanyalah **dekode berkasnya**.

- `xlsx@0.18.5` hari ini dependensi **`web-internal` saja** — perlu masuk sisi server.
  ⚠️ **Lisensi SheetJS pernah jadi ketidakpastian terbuka** (`RISET_AWAL_BASELINE_BACKLOG.md` §0);
  pastikan terjawab sebelum menambah dependensi di `apps/api`.
- Target < **45 detik** untuk batch 13 berkas (~1.500 baris SKU + ~2.000 baris konten). Bila lebih:
  pindah ke **job asinkron dengan status polling** — **bukan** dengan mengurangi kedalaman parse.
- **Nol perhitungan di berkas HTML mandiri; nol `localStorage` sebagai tempat bergantung.**

**DoD:** parse jalan tanpa browser (tes integrasi memanggil domain langsung) · 28 berkas sample
lewat · waktu diukur dan dicatat.

### G1-06 · Identitas toko & periode dari BERKAS, bukan dari input AM
- **Shopee** (Rule 2): preamble tiga CSV iklan membawa `Username`, `Nama Toko`, `ID Toko`,
  `Periode` (baris 1–6). `ID Toko` ≠ `client_platforms.shop_id` ⇒ batch **ditolak** dengan pesan
  yang **menyebut kedua nilai**.
  - **Pengikatan `shop_id` (Q-1 opsi A, sesi 2 — simetris Rule 4 TikTok).** Bila `shop_id` toko itu
    **masih kosong** (F-4: Product Exchange belum dimulai untuk toko ini), batch Shopee pertama
    masuk berstatus `identitas_belum_terikat` → sistem mengusulkan `ID Toko` dari preamble → AM
    mengonfirmasi **sekali** → nilai terikat permanen ke `client_platforms.shop_id`. `shop_id`
    terisi sebagai **efek samping** validasi PDT, bukan field AM ketik terpisah — dan Product
    Exchange (konsumen lain kolom yang sama) ikut siap begitu batch pertama `verified`.
- **TikTok** (Rule 3–4): export TikTok **tidak membawa shop_id sama sekali** (fakta terverifikasi).
  Identitas divalidasi dari `ID Kreator` akun toko terhadap `client_platforms.akun_konten_toko`.
  Bila masih kosong: batch pertama boleh masuk berstatus `identitas_belum_terikat`, sistem
  mengusulkan `ID Kreator` yang paling sering muncul, AM mengonfirmasi **sekali**, nilainya
  terikat permanen.
- **Periode** (Rule 5) dari berkas, bukan input AM. Dua berkas beda periode dalam satu batch ⇒
  ditolak. Modul yang tidak membawa tanggal **mewarisi** dari berkas lain di batch yang sama.
- `tanggal_tarik_data` **selalu jam server** (Rule 37), tidak pernah jam browser.

**Perubahan pada tabel yang sudah ada (PRD §6.5):** `client_platforms + akun_konten_toko jsonb`,
`client_platforms + shop_username text`. `client_platforms.shop_id` **sudah ada** (PX-M2a,
`20261008010000`). `clients.target_gmv` tinggal dibaca.

> **Sebagian sudah ada:** `createReport` hari ini **sudah** menolak 400 bila `client_platforms`
> tidak membawa handle toko (UAT Avitaskin). Yang baru adalah menjadikannya kolom terikat
> alih-alih `linked_accounts` yang **diketik ulang di setiap request** laporan dan baseline.

**DoD:** batch export Agustus yang dimasukkan ke batch Juli **ditolak** · pesan tolak menyebut
kedua nilai · `linked_accounts` tidak lagi diketik di jalur PDT.

### G1-07 · Rekonsiliasi (PDT-16) — dan larangan mencampur basis
- **Toleransi Rule 5 bulan-sama (sesi 2, §2.4 handoff).** Batch ditolak **hanya** bila
  berkas-berkasnya berasal dari BULAN kalender berbeda, bukan lagi setiap kali rentang tanggalnya
  sedikit berbeda (1–31 vs 1–28 Juli **diterima**, keduanya sama-sama Juli). `periode_mulai`/
  `periode_selesai` batch = rentang **terluas** di antara berkas dalam batch itu. ⛔ Jangan
  hardcode ambang 28 hari — rentang per modul dicatat di `pdt_parser_modul`, ditinjau setelah A-3.
- Σ GMV per-SKU vs GMV shop-level **pada basis yang sama**; Σ pesanan per-SKU vs shop-level.
- ≤ 0,5% ⇒ `verified`. > 0,5% ⇒ `ditolak` + `reconcile_delta_pct` tersimpan + UI menunjuk modul
  penyebab (modul ber-`parse_status != 'ok'` disebut lebih dulu).
- **Basis tidak boleh dicampur** (Rule 15): TikTok = GMV − refund; Shopee punya **tiga** basis
  terpisah (`Pesanan Dibuat`, `Pesanan Siap Dikirim`, `Pesanan Dibayar`), disimpan sebagai
  **baris berbeda** di `pdt_fact_shop_daily`, bukan dijumlah. Kasus Fim Motor
  (Rp 295.710.122 = **18,2%**) adalah akibat pencampuran ini.
- Basis default laporan klien Shopee = **Pesanan Siap Dikirim**; basis gerbang PX =
  **Pesanan Dibayar** (PDT-19). Keduanya hidup berdampingan karena keduanya tersimpan.
- ~~⚠️ `tt_shop_analytics` tidak boleh jadi satu-satunya sisi rekonsiliasi TikTok sampai P-01
  terjawab. Pakai `tt_orders` sebagai sisi kanonik.~~ **SUPERSEDED sesi 33** (§6 P-01) — sample
  asli membuktikan `tt_shop_analytics` (shop-level) vs `tt_product_analytics` (Σ per-SKU) cocok
  PERSIS (GMV dan Pesanan SKU keduanya), jadi keduanya dipakai langsung — lihat
  `docs/DECISIONS.md` sesi 33.

**DoD:** kasus Fim Motor direproduksi sebagai fixture dan **ditolak** oleh gerbang 0,5% ketika
basisnya dicampur, lolos ketika tidak.

### G1-08 · Kegagalan parse tidak boleh ditelan (Rule 10) + skor netral dihapus (Rule 12)
- Tiap berkas punya `parse_status` (`ok`/`sebagian`/`gagal`) + `parse_error` **tersimpan**.
  Pesan **"berkas tidak diunggah" DILARANG** dipakai untuk berkas yang diunggah tapi gagal parse —
  keduanya wajib bisa dibedakan di UI **dan** di DB.
- Kolom wajib yang tidak ditemukan **dan** tidak punya alias ⇒ `parse_status='gagal'` dengan pesan
  yang **menyebut nama kolom yang dicari**.
- **Skor netral 5/10 DIHAPUS.** Dimensi tanpa berkas ⇒ `null` + label `data tidak tersedia`, dan
  dimensi itu **dikeluarkan dari pembobotan** (bobot dinormalisasi ulang). Kelengkapan berkas
  tidak boleh lagi menurunkan skor performa klien.

> Ini menutup kegagalan yang **sudah terkirim ke klien**: laporan Shopee dengan error 16 dari 17
> modul dibuang diam-diam, dan dimensi ROAS berbobot 22% diberi 5/10 dengan alasan salah.
> Preseden normalisasi-ulang bobot sudah ada di `performance.ts` (Rule 6 M14).

**DoD:** tes yang membuktikan dimensi `null` **tidak** menurunkan skor total · tes yang
membedakan "tidak diunggah" dari "gagal parse".

### G1-09 · Halaman upload + tabel hasil deteksi
- Satu ZIP, bukan 13 berkas longgar (PDT-25). Nama berkas **di dalam** ZIP tidak diatur dan tidak
  divalidasi; struktur folder diabaikan (sistem membaca seluruh entri secara rata).
- Tabel hasil deteksi ditampilkan **SEBELUM disimpan**: modul terdeteksi, baris header,
  kolom dipanen, kolom baru (**nama saja**), status.
- AM dapat menimpa deteksi per berkas dari dropdown **SELURUH** modul — bukan 4 dari 16
  seperti sekarang.
- UI batch wajib menampilkan status paket: **tersedia** (+ tanggal kedaluwarsa),
  **kedaluwarsa** (+ tanggal purge), atau **legal hold** (Rule 50).
- *Error path:* kegagalan di langkah parse/rekonsiliasi menyisakan batch `ditolak` yang **tetap
  tersimpan** beserta `parse_error` per berkas, agar bisa didiagnosis **tanpa upload ulang**.

**DoD:** `route-parity` hijau (`KNOWN_GAPS` kosong) · `shape-parity` hijau · tiap field wire
punya `null` eksplisit.

> **Status 2026-09-13 (sub-langkah 1/3 SELESAI, lihat `docs/DECISIONS.md` baris teratas)** —
> `POST /account/pdt/batches/preview` (`packages/domain/src/pdt.ts` `previewUploadBatch` +
> `apps/api/.../pdt/batches/preview/route.ts`) menutup bullet 1-2 (satu ZIP, tabel deteksi
> SEBELUM disimpan) dan separuh bullet 4 dari sisi identitas/periode (Rule 2-5 DIPANGGIL
> untuk pertama kalinya dari alur nyata) — **nol tulis DB, nol upload storage**. Kontrak wire
> (`PdtPreviewBatchWire` + FE mirror `web-internal/src/lib/pdt.ts`) sudah ada; **halaman UI-nya
> BELUM** (tidak ada tombol/form yang memanggil route ini hari ini). **Belum dibangun:** dropdown
> override AM per berkas (bullet 3 — moduleOptions sudah dikirim, penegakan overridenya
> butuh commit endpoint), UI status paket (bullet 4, batch belum ada untuk dibaca statusnya),
> commit sungguhan (menulis `pdt_upload_batch`/`pdt_file`, upload ke `pdt-raw`, rekonsiliasi
> Rule 13-16), dan error path bullet 5 (butuh baris batch untuk ditandai `ditolak`).
>
> **Status 2026-09-13 (G1-09-BODY-BESAR DITUTUP, sesi sama — lihat `docs/DECISIONS.md` baris
> teratas)** — dikonfirmasi (riset dokumentasi Vercel): platform deploy membatasi badan
> request/respons ke **4,5 MB keras**, jauh di bawah Rule 42 (≤50 MB). Route `preview` di atas
> **DIRETROFIT**: body sekarang JSON `{client_platform_id, storage_path}`, bukan bytes ZIP
> mentah. Endpoint BARU `POST /account/pdt/batches/upload-url` (gerbang izin
> `pdt.siapkanUploadBatch` + signed upload URL Storage `buatPdtRawSignedUploadUrl`) mendahului
> Flow A langkah 2: AM/browser meng-PUT ZIP LANGSUNG ke bucket `pdt-raw` (path staging, BUKAN
> path final Rule 44), lalu memanggil `preview` dengan `storage_path` yang sama — route itu
> mengunduhnya balik server-ke-server (`unduhPdtRawObjek`) sebelum pipeline G1-04/05/09 yang
> sudah ada berjalan TIDAK BERUBAH. Ini menutup risiko 413 produksi untuk pratinjau, BUKAN cuma
> untuk commit seperti dugaan Open row semula. Sub-langkah 2 (commit) sekarang tinggal
> memindahkan objek staging ke path final Rule 44 (bukan mengunggah ulang dari nol).
>
> **Status 2026-09-14 (sub-langkah 2a SELESAI, lihat `docs/DECISIONS.md` baris teratas)** —
> `POST /account/pdt/batches` (`pdt.commitUploadBatch` + `pdt.markRawStored` +
> `apps/api/.../pdt/batches/route.ts`) menutup bullet 1 (satu ZIP → batch sungguhan) dan
> separuh bullet 3-5: dropdown override AM DITEGAKKAN (`overrides`, `deteksi_oleh` DB
> mencatat `tanda_tangan` vs `override_am`), status batch ditulis dari identitas (Rule 2-4:
> `tolak`→`ditolak`, `usulkan_ikat`→`identitas_belum_terikat`, `cocok`/`tidak_dapat_divalidasi`→
> `parsing`), error path bullet 5 (gagal identitas/periode TETAP tersimpan sebagai batch
> `ditolak`, kecuali periode sendiri yang gagal — lihat catatan skema di `docs/DECISIONS.md`).
> **Bukan** "pindah objek staging" seperti dugaan status sebelumnya — byte yang sudah di
> tangan (dari unduh ulang untuk parse) diunggah LANGSUNG ke path final via
> `unggahPdtRawObjek` (POST + upsert), objek staging lama dibiarkan jadi yatim (Rule 49).
> **Belum dibangun (sengaja, sub-langkah 2b):** rekonsiliasi (Rule 13-16, PDT-16 — `status`
> tidak pernah `verified` hari ini), penulisan baris fakta tertipe (`pdt_fact_*`, peta
> kolomDipanen→tabel BELUM ada), UI status paket bullet 4 (batch sudah ada untuk dibaca
> statusnya, tapi halaman `web-internal` masih sub-langkah 3), dan endpoint konfirmasi AM
> untuk `usulkan_ikat` (menulis `client_platforms.shop_id`/`akun_konten_toko` — Rule 2/4
> eksplisit minta AM "mengonfirmasi sekali", BUKAN otomatis saat commit).
>
> **Status 2026-09-14 (sub-langkah 2b-i SELESAI, lihat `docs/DECISIONS.md` baris teratas)** —
> `commitUploadBatch` sekarang menjalankan rekonsiliasi Shopee (Rule 13-16,
> `pdt.rekonsiliasiGmvPesanan` G1-07, AKHIRNYA dipanggil dari alur nyata) begitu identitas
> `cocok`/`tidak_dapat_divalidasi` DAN batch membawa `shopee_shop_stats` + `shopee_parent_sku`
> ber-status `ok` berdua — basis **Siap Dikirim** (Rule 16, default laporan klien). `status`
> **BISA `'verified'` sekarang** (bukan lagi selalu berhenti di `'parsing'`), atau `'ditolak'`
> dengan `reconcile_delta_pct` + alasan menyebut modul penyebab. **Perbandingan pesanan (separuh
> Rule 13) DILEWATI** — nol kolom jumlah-pesanan per-SKU terverifikasi di `shopee_parent_sku`
> (`G1-07-PERSKU-PESANAN`, Open BARU) — verdict murni dari GMV sampai kolomnya ditemukan.
> **TikTok TIDAK direkonsiliasi** (`G1-07-TIKTOK-REKONSILIASI`, Open BARU) — G1-07 belum punya
> mesin shop-level-vs-per-SKU setara Shopee untuk TikTok; batch TikTok tetap berhenti di
> `'parsing'`. `uq_pdt_upload_batch_verified` (Rule 36, batch verified kedua untuk toko+periode
> yang sama) diterjemahkan jadi `ValidationError` BI, bukan 500 mentah. **Masih belum dibangun:**
> baris fakta tertipe (sub-langkah 2b-ii), UI (sub-langkah 3), endpoint konfirmasi identitas AM.
>
> **Status 2026-09-14 (sub-langkah 2b-ii DIMULAI — SATU modul, `docs/DECISIONS.md` baris
> teratas)** — baris fakta tertipe PERTAMA ditulis sungguhan: `shopee_ads_live` →
> `pdt_fact_ads` (`packages/core/src/pdt/fakta.ts` `ekstrakBarisShopeeAdsLive`, dipanggil
> `commitUploadBatch`). Dipilih dari ketiga modul iklan Shopee karena satu-satunya yang kunci
> uniknya (`ID Iklan`) tidak butuh `pdt_sku_master` (belum ada) — `shopee_ads_cpc`/
> `shopee_ads_search` **BELUM dipetakan**, masing-masing punya blocker BERBEDA yang ditemukan
> saat membangun (bukan sekadar "belum sempat"): lihat Open baru `G1-09-2BII-ADS-CPC` (butuh
> `pdt_sku_master`) dan `G1-09-2BII-ADS-SEARCH` (kolomDipanen tidak cukup — nol biaya/identitas).
> Commit-ulang periode yang sama = replace (DELETE+INSERT dalam transaksi yang sama), bukan
> `ON CONFLICT` (`sku_id`/`content_id` NULL membuat unique index tidak bisa jadi target
> conflict). **Sisa peta kolomDipanen→tabel fakta untuk 24 modul/5 tabel lain BELUM disentuh**
> — pekerjaan besar tersendiri, lihat `docs/handoff/HANDOFF_PDT_SESI14.md` §1 untuk kandidat
> modul berikutnya (`tt_video`→`pdt_fact_content` direkomendasikan, kolomnya paling verified).
>
> **Status 2026-09-14 (sub-langkah 2b-ii — MODUL KEDUA, `docs/DECISIONS.md` baris teratas)** —
> `tt_video` → `pdt_fact_content` (`ekstrakBarisTtVideo`) ditulis sungguhan, dua tabel fakta
> sekarang punya penulis (`pdt_fact_ads`, `pdt_fact_content`). Investigasi ulang (bukan percaya
> framing "kolomnya paling verified" apa adanya) menemukan `Likes`/`Dibagikan`/`Klik Produk`
> AMAN dipanen (verified di `baseline/metrik.ts`/`report/metrik.ts`, dua modul yang sebelumnya
> tidak dicek) — `waktu_posting`/`sku_id` TETAP NULL (nol parser `Waktu` terverifikasi; SKU
> master belum ada). `is_akun_toko` — fungsi PERTAMA turunan boolean per-baris `ID Kreator` vs
> `akun_konten_toko`, baru ditulis sesi ini. Modul ini pakai `ON CONFLICT DO UPDATE` SUNGGUHAN
> (kunci uniknya, beda dari `pdt_fact_ads`, tidak punya komponen NULL). **Efek samping**: bug
> test-fixture double-encoding jsonb ditemukan+diperbaiki (`pdt.test.ts` `insertClientPlatform`)
> — seluruh tes identitas TikTok lama diam-diam menguji perilaku yang salah (substring-match
> kebetulan cocok, bukan keanggotaan array sungguhan), sekarang diperbaiki. **Sisa 23 modul/3
> tabel fakta lain BELUM disentuh** — lihat `docs/handoff/HANDOFF_PDT_SESI15.md` untuk kandidat
> berikutnya.
>
> **Status 2026-09-14 (PR #368 DI-MERGE ke `main`, `docs/handoff/HANDOFF_PDT_SESI16.md`)** —
> seluruh isi sub-langkah 2a+2b-i+2b-ii (dua modul di atas) sekarang di `main`, bukan lagi di
> branch PR terpisah. Sesi berikutnya mulai dari `main` langsung.
>
> **Status 2026-09-14 (sub-langkah 2b-ii — MODUL KETIGA, `docs/DECISIONS.md` baris teratas)** —
> rekomendasi sesi lalu (`shopee_live`/`shopee_video`) diinvestigasi dulu, KEDUANYA ternyata
> BLOCKED (`shopee_live`: kelas blocker sama `tt_live`, nol kolom identitas sesi live stabil —
> `G1-09-2BII-SHOPEELIVE`, Open baru; `shopee_video`: masih `UNVERIFIED_SIGNATURE`, tidak
> berubah). **`pdt_sku_master` dibangun sebagai gantinya** — `shopee_parent_sku` (Shopee,
> sendirian, Rule 18) + `tt_orders` (TikTok, sendirian — DEVIASI SADAR dari Rule 18 harfiah yang
> minta digabung `tt_transaction_product`, karena nol kunci gabung terverifikasi antara dua grain
> berbeda, lihat `docs/DECISIONS.md`) → `pdt_sku_master`. **UPSERT sungguhan** (bukan
> delete-then-insert/`ON CONFLICT DO UPDATE` polos seperti dua tabel fakta sebelumnya) — Rule 19
> (SKU tidak pernah dihapus) ditegakkan lewat `COALESCE` field opsional + `status_listing`
> selalu `'aktif'` saat terlihat + `first_seen_at` hanya diisi sekali. **Belum dibangun (sengaja):**
> transisi `status_listing` ke `nonaktif`/`dihapus_platform` untuk SKU yang berhenti muncul
> (`G1-09-2BII-SKU-STATUS-TRANSISI`, Open baru — PRD tidak merinci kriteria pemicu); `sku_id` di
> `pdt_fact_content`/`pdt_fact_ads` TETAP NULL (resolusi FK adalah pekerjaan lanjutan terpisah,
> lihat `docs/handoff/HANDOFF_PDT_SESI17.md` untuk kandidat modul berikutnya). Tiga
> modul/tiga tabel fakta (dari enam) kini punya penulis: `pdt_fact_ads`, `pdt_fact_content`,
> `pdt_sku_master`. Sisa 21 modul/3 tabel fakta lain (`pdt_fact_sku_period`,
> `pdt_fact_creator_period`, sisa `pdt_fact_ads`/`pdt_fact_content`) belum disentuh.
>
> **Status 2026-09-14 (sub-langkah 2b-ii — MODUL KEEMPAT, `docs/DECISIONS.md` baris teratas)** —
> `tt_transaction_creator` → `pdt_fact_creator_period` (`ekstrakBarisKreatorTtTransactionCreator`).
> Dipilih SETELAH mengevaluasi `shopee_ads_cpc` lebih dulu (blocker lamanya — SKU master belum
> ada — sudah tertutup) dan menemukan blocker BARU yang lebih dalam: legacy parser
> (`report/shopee/metrik.ts` `parseAdsCsv`) mengunci baris lewat `nama iklan`, bukan `Kode Produk`
> — menyiratkan grain SEBENARNYA modul itu mungkin satu baris PER IKLAN (bukan per produk), dan
> salah tebak `kampanye_id` berisiko unique-violation di runtime, bukan cuma salah data. `G1-09-
> 2BII-ADS-CPC` diperbarui (bukan ditutup) mencatat temuan ini — TETAP terbuka, butuh sample asli.
> `tt_transaction_creator` dipilih sebagai gantinya: grain barisnya SUDAH per-kreator, cocok
> persis kunci `pdt_fact_creator_period`, nol ambiguitas serupa. `ON CONFLICT DO UPDATE` (bukan
> delete-then-insert) — kunci unik tabel ini tidak pernah punya komponen NULL. `Tayangan video`/
> `Perkiraan komisi` (whitelist modul ini) SENGAJA tidak ditulis ke tabel ini (konsumen Co-Pilot/PX,
> belum dibangun). **Empat modul/empat tabel fakta (dari enam) kini punya penulis**: `pdt_fact_ads`,
> `pdt_fact_content`, `pdt_sku_master`, `pdt_fact_creator_period`. Sisa: `pdt_fact_sku_period`
> (nol penulis) + 20 modul lain yang belum dipetakan ke tabel yang SUDAH punya penulis.
>
> **Status 2026-09-14 (sub-langkah 2b-ii — MODUL KELIMA, `docs/DECISIONS.md` baris teratas)** —
> `shopee_ams_afiliasi` → `pdt_fact_creator_period` (`ekstrakBarisKreatorShopeeAmsAfiliasi`),
> sisi Shopee untuk tabel yang modul keempat baru mengisi sisi TikTok-nya. `shopee_ams_produk`
> (dikelompokkan bersama di `PDT_KOLOM_DIPANEN.md` §2.10) SENGAJA TIDAK ikut dipetakan — grainnya
> PER PRODUK, bukan per-kreator, tidak cocok kunci tabel ini. `Username`→`creator_handle` (bukan
> `ID Affiliates` — cermin legacy `parseAffCsv`), `Omzet`→`gmv`, `Pesanan`→`pesanan_teratribusi`.
> `Komisi`/`ROI` SENGAJA tidak ditulis (konsumen PX Flow D `commission_pct`, domain lain, tabel
> ini tidak punya kolom untuk keduanya). `pdt_fact_creator_period` sekarang punya penulis di
> KEDUA platform (TikTok + Shopee) — lima modul/empat tabel fakta (dari enam) kini punya penulis.
> Sisa: `pdt_fact_sku_period` (nol penulis) + 19 modul lain belum dipetakan.
>
> **Status 2026-09-14 (sesi 19, sub-langkah 2b-ii — MODUL KEENAM, `docs/DECISIONS.md` baris
> teratas)** — `shopee_ads_cpc` → `pdt_fact_ads` (`ekstrakBarisShopeeAdsCpc`), blocker grain
> `G1-09-2BII-ADS-CPC` TERTUTUP: pemilik mengunggah sample EKSPOR ASLI (Fim Motor), grain TERBUKTI
> per IKLAN (`nama iklan` sebagai `kampanye_id`, BUKAN `Kode Produk` — baris "Shop GMV Max" di
> sample asli tidak punya `Kode Produk` sama sekali tapi tetap baris sah). `Dilihat`→`tayangan`,
> `Jumlah Klik`→`klik` (beda dari `shopee_ads_live` yang tidak punya kolom klik), `Konversi`→
> `pesanan_sku`, `omzet penjualan`→`gmv`, `Biaya`→`biaya`, `Efektifitas Iklan`→`roas`. `sku_id`
> SENGAJA tetap `null` — `Kode Produk` level produk induk, `pdt_sku_master` berkunci per varian,
> lookup langsung akan mengarang varian (Open baru `G1-09-2BII-ADS-CPC-SKU`, kelas ambiguitas sama
> dengan modul KEENAM/KETUJUH `pdt_fact_sku_period` di bawah, belum punya preseden). **Bug LATEN
> ditemukan & diperbaiki**: `kolomDipanen` modul ini (`modules.ts`/`pdt_parser_modul`) salah sejak
> G1-02 — `ID Toko`/`Periode` (preamble) salah dimasukkan sebagai kolom header (`validasiKolomWajib`
> akan SELALU gagal untuk berkas asli), dan ejaan kolom ACOS adalah tebakan yang tidak pernah cocok
> sample nyata; keduanya dikoreksi (`modules.ts` + migrasi `UPDATE pdt_parser_modul`), plus migrasi
> melebarkan `pdt_fact_ads.kampanye_id` ke `varchar(255)` (nama iklan bisa sepanjang judul produk).
> **Enam modul/lima tabel fakta (dari enam) kini punya penulis.** Sisa: `pdt_fact_sku_period` (nol
> penulis, tabel fakta TERAKHIR tanpa penulis) + 19 modul lain belum dipetakan.
>
> **Status 2026-09-14 (sesi 20) — dua bug LATEN dikoreksi (bukan modul baru), ditemukan saat
> menginvestigasi kandidat modul KETUJUH.** `shopee_ams_produk` (`ProductPerformance_*.csv`)
> TIDAK PERNAH terdeteksi sejak G1-02 — `tandaTanganKolom` lama mensyaratkan substring `'nama
> produk'`, header asli ber-`'Nama Item'`; dikoreksi ke `must: ['Kode Item', 'Omzet'], mustNot:
> ['ID Affiliates']`. `shopee_ams_afiliasi` (modul KELIMA, sesi 17, SUDAH menulis
> `pdt_fact_creator_period`) terdeteksi BENAR tapi `kolomDipanen`-nya (`'Username'`/`'Omzet'`/
> `'Komisi'` polos) tidak pernah cocok header asli (`'Username Affiliate'`/`'Omzet
> Penjualan(Rp)'`/`'Estimasi Komisi(Rp)'`) — modul ini SELALU `parse_status='gagal'` di produksi
> sejak lahir. Keduanya dikoreksi (`modules.ts`, `fakta.ts` `ekstrakBarisKreatorShopeeAmsAfiliasi`,
> migrasi `UPDATE pdt_parser_modul`). **Modul KETUJUH (`shopee_ams_produk` → `pdt_fact_sku_period`)
> BELUM dibangun** — `sku_id` NOT NULL DAN bagian kunci unik tabel itu, jadi TIDAK ADA baris yang
> bisa ditulis sampai lookup `Kode Item` (produk induk) → `pdt_sku_master.id` (per varian)
> diputuskan (Open `G1-09-2BII-ADS-CPC-SKU`, sekarang menunggu DUA modul nyata).
>
> **Status 2026-09-14 (sesi lanjutan pasca-sesi 20) — EMPAT bug `kolomDipanen` lagi dikoreksi**
> (`shopee_ads_search`, `shopee_live`, `shopee_chat`, `shopee_chat_broadcast`), ZIP Fim Motor
> LENGKAP (15 berkas) diekstrak ulang untuk memeriksa berkas yang belum pernah dibaca sesi
> mana pun. Pola sama seluruhnya: ejaan `kolomDipanen` tidak pernah diverifikasi, tidak pernah
> cocok berkas nyata. `shopee_ads_search`: sample JUGA membuktikan `Nama Iklan`/`Biaya` ada
> (premis `G1-09-2BII-ADS-SEARCH` usang) — writer BELUM dibangun (keputusan whitelist baru,
> lihat Open diperbarui). `shopee_live`: ejaan diperbaiki, blocker identitas
> `G1-09-2BII-SHOPEELIVE` TETAP terbuka. `shopee_chat`/`shopee_chat_broadcast`: keduanya belum
> punya writer, jadi koreksi ini murni mencegah `parse_status='gagal'` sejak modul ini kelak
> dibangun. **Investigasi TANPA kode** untuk `shopee_diskon`/`shopee_flash_sale`
> (`UNVERIFIED_SIGNATURE` sejak G1-02): header asli dibaca pertama kali, deskripsi lama
> "sama struktur `shopee_voucher`" TERBUKTI SALAH — dicatat Open baru
> `G1-09-2BII-DISKON-FLASHSALE-STRUKTUR`, menunggu keputusan kolom mana yang dipanen.
>
> **Status 2026-09-14 (sesi lanjutan, PR #378 sudah merge) — bug `kolomDipanen` KELIMA: `meta_ads`.**
> Berkas TERAKHIR yang tersisa di ZIP Fim Motor (`Laporan-tanpa-judul-*.xlsx`) diperiksa — pola
> sama: 6 dari 11 kolom lama hilang sufiks Meta Ads Manager (`'(IDR)'`, `'Khusus untuk Item
> Bersama'`, dsb.). Dikoreksi (modul opsional PDT-22, belum ada writer — koreksi ini tidak
> membuka konsumen baru).
>
> **Status 2026-09-14 (sesi lanjutan, PR #379 sudah merge) — `shopee_video` TEMUAN DEFINITIF, nol
> perubahan kode.** Satu-satunya berkas ZIP Fim Motor yang belum dibaca ISINYA secara penuh
> (`video-overview-v3*.csv`, 32 baris) akhirnya dibaca lengkap — bukan "kolom belum
> diverifikasi" seperti dicatat sejak G1-02, tapi berkas ini TIDAK PUNYA BARIS PER VIDEO SAMA
> SEKALI (satu baris agregat per akun per periode + blok ringkasan per sumber kunjungan, nol
> identitas video di 54 kolom). Modul ini secara STRUKTURAL tidak bisa menulis
> `pdt_fact_content` dari sumber laporan "Video Overview" — dicatat Open baru
> `G1-09-2BII-SHOPEEVIDEO-GRAIN`, menunggu konfirmasi apakah ada laporan Shopee per-video lain
> yang belum diunggah. `shopee_video` TETAP `UNVERIFIED_SIGNATURE`. **Ini menutup investigasi ZIP
> Fim Motor — seluruh 15 berkas sudah diperiksa minimal sekali.**
>
> **Status 2026-09-14 (sesi 22) — MODUL KETUJUH: `shopee_ads_search` → `pdt_fact_ads`,
> `G1-09-2BII-ADS-SEARCH` DITUTUP.** `HANDOFF_PDT_SESI21.md` §3.B menandai ini murni
> implementasi (pola sudah ada) — dikerjakan tanpa menunggu pemilik. `kolomDipanen` dilebarkan
> `'Nama Iklan'`/`'Biaya'`; `ekstrakBarisShopeeAdsSearch` + writer `pdt_fact_ads` dibangun.
> `kampanye_id` **KOMPOSIT** (`nama iklan :: kata pencarian`, BUKAN `nama iklan` polos seperti
> `shopee_ads_cpc`) — aman kalau satu iklan search ternyata punya banyak baris per keyword
> (belum terbukti dari sample 1 baris, tapi mahal untuk salah tebak). `Kata Pencarian` dibaca
> untuk identitas baris TAPI TIDAK ditambahkan ke `kolomDipanen` — Q-6 (isinya sebagai dimensi
> laporan) TETAP terbuka menunggu Anty. **Tiga tabel fakta sekarang punya total TUJUH modul
> penulis** (`pdt_fact_ads`: `shopee_ads_live`/`shopee_ads_cpc`/`shopee_ads_search`;
> `pdt_fact_content`: `tt_video`; `pdt_sku_master`: `shopee_parent_sku`/`tt_orders`;
> `pdt_fact_creator_period`: `tt_transaction_creator`/`shopee_ams_afiliasi`). Migrasi baru:
> `20261023010000_..._pdt_parser_modul_ads_search_kolom.sql`. Diverifikasi (DB lokal rebuild
> bersih): `@cdps/core` 1191/1191, `@cdps/domain` 2590/2590 (1 skip), `@cdps/db` 107/107,
> `@cdps/api` 576/576 (2 skip); typecheck + lint bersih.
>
> **Status 2026-09-14 (sesi 23) — pemilik menjawab TIGA keputusan `HANDOFF_PDT_SESI22.md` §2
> sekaligus (A/C/D); MODUL KEDELAPAN: `shopee_ams_produk` → `pdt_fact_sku_period`.**
> **A** ("kebutuhan hanya GMV per produk bukan sampai varian", `G1-09-2BII-ADS-CPC-SKU` DITUTUP):
> `platform_product_id varchar(128) NULL` (salinan identitas, bukan lookup) ditambah ke
> `pdt_fact_ads`/`pdt_fact_sku_period`; `pdt_fact_sku_period.sku_id` DILONGGARKAN nullable + CHECK
> identitas + dua unique index PARSIAL + RLS pindah ke `jwt_owns_client_platform_am` langsung
> (migrasi `20261025010000`) — membuka blocker `sku_id NOT NULL` yang menahan `shopee_ams_produk`
> sejak lahir ("BLOCKED TOTAL", SESI21 §1). `shopee_ads_cpc` sekarang mengisi `platform_product_id`
> dari `Kode Produk`. `shopee_ams_produk` (modul KEDELAPAN) akhirnya dibangun: `Kode Item`→
> `platform_product_id`, `Omzet Penjualan(Rp)`→`gmv`, `Produk Terjual`/`Pesanan` terisi,
> `Estimasi Komisi(Rp)`/`ROI` TETAP tidak ditulis (sumber PX Flow D, domain lain). `basis =
> 'dibayar'` — ditanyakan lewat `AskUserQuestion` (AMS tidak menyebut basisnya), pemilik memilih
> "Pesanan Dibayar/Selesai". **B (C di §2)** ("Jalan rekomendasi", `G1-09-2BII-DISKON-FLASHSALE-
> STRUKTUR` DITUTUP): `shopee_diskon`/`shopee_flash_sale` dinyalakan dari `UNVERIFIED_SIGNATURE`
> ke whitelist MVP (agregat harian sheet "Kriteria Utama" saja) — nol writer fact-table, sama
> pola `shopee_voucher`/`shopee_chat`. **C (D di §2)** ("Tidak ada" laporan per-video lain di
> Shopee Seller Center, `G1-09-2BII-SHOPEEVIDEO-GRAIN` DITUTUP): `shopee_video.wajib` diturunkan
> `true`→`false` (deviasi PRD §7.2, disetujui pemilik langsung) — dimensi Video PDT sekarang
> hanya dari TikTok. **Empat tabel fakta sekarang punya total DELAPAN modul penulis** (`pdt_fact_
> ads`: `shopee_ads_live`/`shopee_ads_cpc`/`shopee_ads_search`; `pdt_fact_content`: `tt_video`;
> `pdt_sku_master`: `shopee_parent_sku`/`tt_orders`; `pdt_fact_creator_period`:
> `tt_transaction_creator`/`shopee_ams_afiliasi`; `pdt_fact_sku_period`: `shopee_ams_produk`
> — PENULIS PERTAMA tabel ini). Migrasi baru: `20261024010000_..._diskon_flashsale_video.sql`,
> `20261025010000_..._ads_cpc_sku_platform_product_id.sql`. Diverifikasi (DB lokal rebuild bersih,
> `rls_checks` invariant lolos): `@cdps/core` 1199/1199, `@cdps/domain` 2594/2594 (1 skip),
> `@cdps/db` 107/107, `@cdps/api` 576/576 (2 skip); typecheck + lint bersih.
>
> **Status 2026-09-14 (sesi 24) — MODUL KESEMBILAN: `shopee_live` → `pdt_fact_content`,
> `G1-09-2BII-SHOPEELIVE` DITUTUP.** `HANDOFF_PDT_SESI23.md` §4 menandai item E ini "risiko
> rendah, boleh dikerjakan tanpa menunggu pemilik" — dikerjakan langsung. `platform_content_id`
> dibentuk dari digit mentah `Waktu Mulai` (`YYYYMMDDHHmm`), BUKAN `Informasi Streaming` (judul
> bebas AM, bisa berulang — sample membuktikan `Waktu Mulai` menit-presisi TIDAK PERNAH berulang
> untuk satu akun, termasuk saat judul sesi sama persis). Identitas dari DIGIT MENTAH string
> (bukan lewat `Date`/konversi TZ) supaya tidak tersandung ambiguitas WIB↔UTC; kolom informasi
> `waktu_posting` tetap dihitung sebagai instant UTC sungguhan (WIB − 7 jam). `is_akun_toko`
> SELALU `true` (laporan ini struktural hanya sesi live akun toko sendiri). **Nol migrasi baru**
> — `jenis IN ('video','live')` sudah mengizinkan 'live' sejak G1-01, `kolomDipanen`/
> `tandaTanganKolom` tidak berubah. **Lima tabel fakta sekarang punya total SEMBILAN modul
> penulis** (`pdt_fact_content` kini `tt_video`+`shopee_live`, kedua-duanya). Diverifikasi (DB
> lokal rebuild bersih): `@cdps/core` 1206/1206, `@cdps/domain` 2599/2599 (1 skip), `@cdps/db`
> 107/107, `@cdps/api` 576/576 (2 skip); typecheck + lint bersih.
>
> **Status 2026-09-15 (sesi 27) — `G1-09-DETEKSI-PREAMBLE-AMBIGU` DITUTUP dengan sample asli;
> TEMUAN BARU severity tinggi: `G1-09-SHEET-BUKAN-PERTAMA`.** Pemilik mengunggah ZIP "Sample nama
> asli" (Fim Motor/Shopee + Avitaskin/TikTok, sample nyata bukan fixture). Ambiguitas CPC/Search
> vs `shopee_ams_afiliasi` TERBUKTI nyata (bukan hipotetis) lewat `detectPdtModule` sungguhan —
> ditutup dengan `mustNot: ['ID Toko']` di `shopee_ams_afiliasi` (pola sama `shopee_ams_produk`).
> Investigasi yang sama membuka temuan JAUH LEBIH SERIUS: pipeline (`pdt-parse.ts`) hanya pernah
> membaca SHEET PERTAMA tiap xlsx — tapi `shopee_live` (modul KESEMBILAN, DITUTUP sesi 24) data
> sungguhannya ada di sheet KETIGA ("Daftar Streaming") dari workbook 3-sheet, dan
> `shopee_shop_stats` (basis rekonsiliasi G1-07) markernya ('Pesanan Dibuat' dkk.) ternyata NAMA
> TAB sheet pada workbook 12-sheet, bukan isi sel yang bisa dicocokkan `detectPdtModule` maupun
> `parseShopeeShopStatsPerBasis` (keduanya baca SATU aoa sheet pertama). **Kedua modul TIDAK
> PERNAH terdeteksi/berfungsi untuk berkas ASLI** — dicatat `docs/DECISIONS.md` `G1-09-SHEET-
> BUKAN-PERTAMA` sebagai Open BARU (butuh keputusan arsitektur pemilik: satu ZIP entry masih 1
> baris `pdt_file`, atau berubah jadi 1 per sheet yang cocok — PRD tidak pernah membahas workbook
> multi-sheet). **Tidak diperbaiki sesi ini** — di luar cakupan (butuh keputusan arsitektur
> lebih dulu). Tes baru `detect.test.ts` (+1 regresi ambiguitas + 2 fixture CPC/Search preamble
> penuh). Diverifikasi (DB lokal rebuild bersih ×2): `@cdps/core` 1207/1207, `@cdps/domain`
> 2605/2605 (1 skip), `@cdps/api` 584/584 (2 skip); typecheck 4 paket + lint bersih.
>
> **Status 2026-09-15 (sesi 30) — `G1-09-SHEET-BUKAN-PERTAMA` DITUTUP.** Pemilik menjawab lewat
> `AskUserQuestion`: opsi (c), `namaSheet` eksplisit per modul (`PdtModuleDef.namaSheet?: string`,
> `undefined` = sheet pertama). `detectPdtModuleAntarSheet` (baru, `@cdps/core` `pdt/detect.ts`)
> mencocokkan tiap modul terhadap sheet-nya SENDIRI, bukan satu sheet dipaksakan untuk semua —
> `shopee_live` dikunci ke `'Daftar Streaming'`, `shopee_shop_stats` ke `'Pesanan Siap Dikirim'`
> (basis default laporan klien, sudah dipakai `commitUploadBatch`) dengan tanda tangan diperbaiki
> (marker 'Pesanan Dibuat' yang TERBUKTI salah → kolom yang sungguh ada di sheet terisolasi).
> Override AM ikut diperbaiki (`PdtPreviewBerkasInput.sheets` baru membawa seluruh sheet relevan,
> `aoaUntukModulEfektif` me-remap ke sheet yang benar saat override) — root cause yang sama,
> bukan tiket terpisah. Migrasi baru `20261028010000_g1_09_shopee_shop_stats_sheet_terisolasi.sql`
> (UPDATE seed `pdt_parser_modul`, gerbang dual-home). **Sengaja TIDAK diubah**: pembacaan NILAI
> shop-level dari sheet terisolasi (`parseShopeeShopStatsPerBasis`) — struktur baris di dalamnya
> belum terverifikasi ke sample, dicatat Open baru `G1-09-SHOPEESHOPSTATS-BASIS-TOTAL` (bukan
> regresi — jalur itu sudah nol dari sumber ini sebelum perbaikan ini juga). Diverifikasi (DB
> lokal rebuild bersih, 247 migrasi): `@cdps/core` 1212/1212, `@cdps/domain` 2619/2619 (1 skip),
> `@cdps/db` 107/107, `@cdps/api` 595/595 (2 skip); typecheck 5 paket + lint bersih.
>
> **Status 2026-09-15 (sesi 31) — `G1-09-SHOPEESHOPSTATS-BASIS-TOTAL` DITUTUP.** Pemilik
> mengunggah ZIP kedua ("Shopee - Fim Motor.zip", sample xlsx asli) segera sesudah merge sesi 30,
> menutup gap yang baris itu sengaja tinggalkan. Sheet `'Pesanan Siap Dikirim'` TERBUKTI: header
> baris 1, baris TEPAT SESUDAHNYA ringkasan PERIODE PENUH (kolom `Tanggal` = rentang, bukan satu
> tanggal) — dibuktikan aritmetika (Σ 31 baris harian PERSIS sama dengan baris ringkasan itu,
> angka identik `UAT_SHOPEE_FIM_MOTOR_20260903.md`). `parseShopeeShopStatsBasisTerisolasi` (baru,
> `rekonsiliasi.ts`) menggantikan `parseShopeeShopStatsPerBasis`/`parseShopStatsSection`/
> `MARKER_BASIS`/`cariBaris` (DIHAPUS, dead code — satu-satunya pemanggil sudah diganti dan
> `namaSheet` mengunci bentuk `aoa` yang pernah sampai ke situ). Diverifikasi tambahan: script
> ad-hoc terhadap SELURUH 15 berkas Shopee ZIP ini lewat `detectPdtModuleAntarSheet` — 14/15 tepat
> nol ambigu (`shopee_video`→`null` memang sengaja `UNVERIFIED_SIGNATURE`, bukan cacat). Diverifikasi
> (DB lokal rebuild bersih, 247 migrasi — nol migrasi baru): `@cdps/core` 1213/1213, `@cdps/domain`
> 2619/2619 (1 skip), `@cdps/db` 107/107, `@cdps/api` 595/595 (2 skip); typecheck 5 paket + lint
> bersih. **G1 sekarang benar-benar nol item murni-teknis DAN nol item severity-tinggi tersisa.**
>
> **Status 2026-09-15 (sesi 32) — `G1-09-2BII-SKU-STATUS-TRANSISI` DITUTUP, keputusan (c).**
> Pemilik memilih lewat `AskUserQuestion`: **ditinggalkan manual untuk saat ini** — TIDAK
> membangun mesin transisi `status_listing` ke `'nonaktif'`. Alasan (rekomendasi yang diketok):
> G2 (laporan)/G4 (katalog usulan) — satu-satunya konsumen kolom `status_listing` — belum
> dibangun sama sekali (0%, `docs/backlog/PDT_BACKLOG.md` §2/§4), jadi membangun mesin transisi
> sekarang berarti mengarang kriteria pemicu yang PRD Rule 19 belum tentukan, untuk kolom yang
> belum ada satu pun pemakai nyata. **Nol kode berubah** — keputusan didokumentasikan sebagai
> Decided sadar (`docs/DECISIONS.md`), bukan dibiarkan diam-diam. `pdt_sku_master.status_listing`
> tetap SELALU `'aktif'` sekali SKU pernah terlihat; SKU yang delisted/dihapus platform tidak
> pernah pindah status sampai G2/G4 dibangun DAN sesi yang membangunnya memutuskan ulang (opsi
> (a)/(b) tetap tercatat sebagai jalan yang tersedia bila keputusan berubah).
>
> **Status 2026-09-15 (sesi 33) — TIGA Open TikTok DITUTUP SEKALIGUS lewat sample asli pertama
> "Tiktok - Avitaskin.zip": `G1-06-PERIODE-TIKTOK`, `G1-09-2BII-TTLIVE`, `G1-07-TIKTOK-
> REKONSILIASI`.** Pemilik mengunggah 13 berkas TikTok nyata bersamaan dengan ZIP Shopee kedua.
> **Periode** (G1-06): ketiga kandidat label (`Date Range`/`Rentang Tanggal`/`Tanggal analisis`)
> TERNYATA ada, tapi sebagai PREAMBLE satu-sel sebelum header (pola sama Shopee), bukan kolom —
> `ekstrakPeriodeKolomTiktok` (arsitektur salah total) diganti `ekstrakPeriodePreambleTiktok`.
> **Bug ditemukan+diperbaiki SEBELUM merge**: `XLSX.utils.sheet_to_json` memadatkan baris pendek
> ke lebar sheet (bukan ragged array) — cek `row.length===1` gagal terhadap bentuk ASLI maupun
> round-trip xlsx nyata (ditemukan lewat test `apps/api` yang menulis xlsx sungguhan, bukan
> menyuntik AOA langsung). **`tt_live`** (G1-09-2BII-TTLIVE): `ID Kreator`+`Waktu Live` menit
> presisi TERBUKTI 100% unik (149 baris nyata) — `ekstrakBarisTtLive` baru, modul KESEPULUH ke
> `pdt_fact_content`. **Rekonsiliasi TikTok** (G1-07-TIKTOK-REKONSILIASI): `tt_shop_analytics`
> vs `tt_product_analytics` — GMV DAN Pesanan SKU keduanya Σ PERSIS sama (26.560.049/145,
> dihitung ulang dari sample) — BEDA dari Shopee, pesanan TIDAK perlu dilewati. Diverifikasi (DB
> lokal rebuild bersih, 247 migrasi — nol migrasi baru): `@cdps/core` 1237/1237, `@cdps/domain`
> 2630/2630 (1 skip), `@cdps/db` 107/107, `@cdps/api` 595/595 (2 skip); typecheck 5 paket + lint
> bersih. **G1 SEKARANG genuinely nol Open TikTok tersisa** — sisa Open G1 hanyalah
> `G1-10-RETENSI-RECOMPUTE` (menunggu G2-01/G5 punya baris produksi pertama, struktural bukan
> data) dan `G1-11-REPARSE-RECOMPUTE-STATUS` (pertanyaan desain jarang-terjadi, tidak memblokir).
>
> **Status 2026-09-15 (sesi 34, riset G2-01) — celah `pdt_fact_shop_daily` (nol penulis sejak
> lahir) DITUTUP untuk TikTok, `tt_shop_analytics` → `pdt_fact_shop_daily`.** Ditemukan saat
> riset arsitektur G2-01 (§2 di bawah): dari enam tabel fakta G1-01, HANYA tabel ini yang tidak
> pernah dipetakan, meski ia paling mendasar (prasyarat mesin skor G2) — `HANDOFF_PDT_SESI14.md`
> sudah mencatatnya "NOL modul dipetakan" sejak sesi 14, tapi tidak pernah masuk daftar kandidat
> sembilan sesi fact-mapping sesudahnya. Sample asli sheet yang sama yang sudah dipakai G1-07
> rekonsiliasi TERNYATA membawa blok "Data harian" di bawah "Ringkasan data" — dibuktikan
> aritmetika (Σ GMV/Pesanan SKU 31 baris harian PERSIS sama dengan Ringkasan). `gmv`/`refund`
> disimpan MENTAH (tidak di-net-kan) — Rule 15 "GMV−refund" adalah kontrak KONSUMEN (mesin skor
> G2), bukan sesuatu yang dibakukan saat tulis. Lihat `docs/DECISIONS.md` untuk rincian lengkap.
> **Sisi Shopee (`shopee_shop_stats`, tiga basis) BELUM dipetakan** — Open baru
> `G1-09-2BII-SHOPDAILY-SHOPEE` di bawah, di luar cakupan sesi ini (TikTok dulu, atas pilihan
> pemilik). Diverifikasi (DB lokal rebuild bersih): `@cdps/core` 1244/1244, `@cdps/domain`
> 2635/2635 (1 skip), `@cdps/db` 107/107, `@cdps/api` 595/595 (2 skip); typecheck 4 paket + lint
> bersih.

> **Status 2026-09-16 — sub-langkah 3 DITUTUP: halaman upload AM (`/account/pdt/upload`)
> dibangun, gerbang keluar G1 sekarang genuinely bisa diuji dengan klien nyata.** Verifikasi
> ulang ke kode (bukan percaya ringkasan lama) menemukan bullet 1-3+5 (satu ZIP, tabel deteksi,
> dropdown override, error path) sudah punya kontrak API sejak sub-langkah 2a/2b (`preview`/
> `batches` POST) TAPI **nol pemanggil FE** — `web-internal/src/lib/pdt.ts` hanya membawa tipe,
> `find web-internal/src/app -ipath "*pdt*"` hanya menemukan `account/pdt/laporan` +
> `pdt/benchmark`. AM tidak bisa mengunggah SATU batch pun lewat PDT nyata; gerbang keluar G1
> (≥10 klien nyata `verified`) tidak bisa mulai diukur. Dibangun: `web-internal/src/lib/pdt.ts`
> tiga fungsi baru (`siapkanUploadBatchPdt`/`previewBatchPdt`/`commitBatchPdt`) memanggil TIGA
> endpoint yang sudah ada apa adanya (nol perubahan API); halaman baru
> `web-internal/src/app/(shell)/account/pdt/upload/page.tsx` (pola pemilihan klien/platform SAMA
> `account/pdt/laporan/page.tsx`) — unggah ZIP lewat signed upload URL (`fetch` PUT langsung ke
> Storage, BUKAN lewat `api` wrapper — beda content-type/base URL), tabel deteksi + dropdown
> override per berkas dari `module_options`, tombol Simpan Batch memanggil commit, hasil
> menampilkan status/rekonsiliasi; nav `/account/pdt/upload` (`ownedBy(ACCOUNT)`, pola sama
> Laporan PDT).
>
> **Bullet 4 (status paket) BELUM punya endpoint sama sekali sebelum sesi ini** — ditutup
> sekalian, satu-satunya penambahan API baru di ticket ini: `GET /account/pdt/batches`
> (`pdt.listRiwayatBatchPdt`, gerbang `canUploadBatch` — lingkup baca SAMA lingkup unggah, pola
> `riwayatKirimanPdt`/`canKirimLaporan`) — SELURUH batch toko ini TERMASUK `ditolak` (Rule 10:
> diagnosis tanpa upload ulang, sebelumnya cuma bisa dibaca lewat SQL langsung), `paket_status`
> (`tersedia`/`kedaluwarsa`/`legal_hold`) diturunkan dari tiga kolom yang SUDAH ada
> (`legal_hold`/`raw_dihapus_pada`/`retensi_sampai`, migrasi G1-01) — **nol kolom/migrasi baru**.
> Wire `PdtBatchRingkasWire`/`pdtBatchRingkasToWire` terdaftar `WIRE_TO_FE`. Halaman menampilkan
> riwayat ini di bawah form upload, disegarkan setelah commit.
>
> **Bug ditemukan+diperbaiki lewat tes route (bukan tes domain)**: `pdt_upload_batch.id`/
> `client_platform_id` (`bigint`) dikembalikan driver sebagai STRING (pencegahan presisi
> postgres.js, pola SAMA `Number(r.gmv_30d)` px/productexchange) — nol konversi awal menghasilkan
> wire `client_platform_id: "626"` (string) bukan `626` (number). Tes `listRiwayatBatchPdt`
> langsung (`packages/domain/src/pdt.test.ts`) SEMPAT lolos palsu karena kedua sisi perbandingan
> (`insertBatchRow`/`insertClientPlatform` fixture DAN kolom yang dibaca) sama-sama string tak
> terkonversi — JSON round-trip di tes route (`apps/api`) yang membongkarnya. Diperbaiki:
> `Number(r.id)`/`Number(r.client_platform_id)` di `listRiwayatBatchPdt`, fixture tes disamakan.
>
> **Sengaja BELUM dibangun (dicatat, bukan terlewat)**: endpoint konfirmasi identitas satu-kali AM
> (Rule 2/4, `usulkan_ikat` → `client_platforms.shop_id`/`akun_konten_toko` terikat permanen) TETAP
> tidak ada — dicatat sejak sub-langkah 2a, MASIH terbuka. Batch `identitas_belum_terikat` tetap
> tersimpan (bisa direparse nanti), halaman menampilkan usulan sistem + catatan eksplisit bahwa
> konfirmasi belum tersedia di UI. **Tiket baru: `G1-09-KONFIRMASI-IDENTITAS`** — kemungkinan
> jarang tersentuh di praktik (klien lama sudah punya `shop_id`/`akun_konten_toko` dari alur
> Report Engine lama, `createReport` sudah menolak 400 tanpa itu sejak sebelum PDT), tapi wajib
> ditutup sebelum toko BARU pertama kali di-PDT-kan.
>
> Diverifikasi (DB lokal rebuild bersih, 259 migrasi — **nol migrasi baru**, ticket ini murni
> baca): `@cdps/core` 1442/1442, `@cdps/db` 107/107, `@cdps/domain` 2801/2802 (1 skip pra-ada +
> 9 tes baru `listRiwayatBatchPdt`), `@cdps/api` 645/647 (2 skip pra-ada + tes baru
> `GET /pdt/batches`); typecheck bersih 4 paket + `web-internal` + `web-client-portal`; lint
> `@cdps/api` bersih (gerbang CI); `next build` `web-internal` sukses, `/account/pdt/upload`
> muncul di daftar route statis; `nav.test.ts` (regresi href + visibilitas per-divisi)
> diperbarui dan lolos; `route-parity`/`shape-parity` hijau (`WIRE_TO_FE` terdaftar).

> **Status 2026-09-16 (lanjutan) — `G1-09-KONFIRMASI-IDENTITAS` DITUTUP: AM sekarang bisa
> mengonfirmasi identitas satu-kali (Rule 2 Shopee/Rule 4 TikTok) langsung dari halaman
> upload.** `docs/DECISIONS.md` (cari "G1-09-KONFIRMASI-IDENTITAS") untuk rincian lengkap.
> Ringkas: `pdt.konfirmasiIdentitasBatch` (BARU, `packages/domain/src/pdt.ts`) mengikat nilai
> yang SUDAH diusulkan sistem (`pdt_upload_batch.identitas_sumber`, ditulis
> `commitUploadBatch`/`reparsePdtBatch` untuk verdict `usulkan_ikat`) ke
> `client_platforms.shop_id` (Shopee) atau APPEND ke `akun_konten_toko` (TikTok, array) —
> PERMANEN, dengan `for update` row-lock + guard "tidak pernah menimpa" (mencerminkan
> `validasiIdentitasShopee`/`validasiIdentitasTiktok` yang HANYA mengusulkan saat kolom
> tujuan kosong) + baris `audit_log` (`pdt_identitas_dikonfirmasi`). Domain TIDAK menyentuh
> Storage sendiri (arah dependensi tetap) — route baru
> `POST /account/pdt/batches/konfirmasi-identitas` yang, SEGERA setelah pengikatan sukses,
> menjalankan ULANG pipeline reparse (G1-11, pola SAMA `internal/pdt/reparse/tick`) untuk
> batch yang SAMA, supaya AM melihat batch pindah dari `identitas_belum_terikat` ke
> `verified`/`parsing`/`ditolak` tanpa menunggu tick harian besok. Paket sudah dipurge atau
> reparse gagal ⇒ identitas TETAP terikat (langkah itu sudah commit lebih dulu),
> `status_setelah_reparse` dibalas `null`. Halaman upload: tombol "Konfirmasi Identitas" di
> hasil commit yang baru terjadi DAN di setiap baris riwayat berstatus
> `identitas_belum_terikat` (batch lama yang tertunda, bukan hanya yang baru saja diunggah).
>
> **Bug lain ditemukan+diperbaiki sekalian (SATU baris, wire boundary)**:
> `pdtCommitBatchToWire`'s `batch_id` — diketik `number` tapi mengalirkan
> `PdtCommitPersiapan.batchId` (bigint dari `insert ... returning id`) APA ADANYA, jadi
> respons JSON `POST /account/pdt/batches` sebenarnya mengirim `batch_id` sebagai STRING,
> bukan number — ditemukan lewat tes route `konfirmasi-identitas` yang mengirim `batch_id`
> balik ke server (validasi `typeof === 'number'` menolaknya). Ini bug LAMA (sejak sub-langkah
> 2a) yang baru kelihatan sekarang karena baru sesi ini ada pemanggil FE yang membaca
> `batch_id` balik dari respons commit. Diperbaiki `Number(h.batchId)` di titik wire — satu
> baris, nol pemanggil lain tersentuh (tidak ada test lama yang menegaskan tipe field itu).
>
> Diverifikasi (DB lokal rebuild bersih, 259 migrasi — **nol migrasi baru**): `@cdps/core`
> 1442/1442, `@cdps/db` 107/107, `@cdps/domain` 2807/2808 (1 skip pra-ada + 15 tes baru
> `konfirmasiIdentitasBatch`), `@cdps/api` 651/653 (2 skip pra-ada + 6 tes baru
> `POST .../konfirmasi-identitas`, termasuk skenario sukses end-to-end: commit →
> identitas_belum_terikat → konfirmasi → reparse → parsing); typecheck bersih 4 paket +
> `web-internal` + `web-client-portal` (satu perbaikan tipe: `loadClientPlatformUntukPdt`
> diperluas menerima `Queryable`, bukan hanya `Sql`, supaya bisa dipanggil di dalam transaksi
> `konfirmasiIdentitasBatch` sendiri); lint `@cdps/api --max-warnings 0` bersih; `next build`
> + `vitest run` `web-internal` sukses.

### G1-09-2BII-SHOPDAILY-SHOPEE (DITUTUP, sesi 34 lanjutan)
`shopee_shop_stats` (sheet terisolasi `'Pesanan Siap Dikirim'`, sudah dipakai G1-07 rekonsiliasi
lewat `parseShopeeShopStatsBasisTerisolasi`) belum dipetakan ke `pdt_fact_shop_daily`. Sheet ini
SUDAH terbukti membawa baris harian (sesi 31, "31 baris harian" dibuktikan aritmetika terhadap
baris ringkasan) — jadi kemungkinan besar pola sama TikTok berlaku (header di `aoa[0]`, ringkasan
di `aoa[1]`, baris harian menyusul sesudah baris kosong + header berulang), tapi BELUM diverifikasi
posisi persis baris harian dimulai di sheet TERISOLASI ini (beda dari workbook 12-sheet asli yang
sudah diverifikasi strukturnya sesi 31 — perlu dicek ulang di BENTUK yang sampai ke pemanggil).
Shopee juga TIGA basis (`dibuat`/`siap_dikirim`/`dibayar`), tapi sheet terisolasi HANYA membawa
SATU basis (`siap_dikirim`) — dua basis lain butuh sheet lain yang belum dianalisis untuk baris
harian sama sekali. Tidak memblokir G2-01 TikTok; perlu ditutup sebelum G2-01 Shopee dimulai.

> **Status 2026-09-15 (sesi 34 lanjutan, DITUTUP — `docs/DECISIONS.md`) — TIGA basis Shopee
> sekaligus, dari SATU berkas.** Diverifikasi dari sample nyata ("Shopee - Fim Motor.zip"):
> workbook 12-sheet punya TIGA sheet basis (`'Pesanan Dibuat'`/`'Pesanan Siap Dikirim'`/
> `'Pesanan Dibayar'`) dengan struktur IDENTIK (header → ringkasan → baris kosong → header
> berulang → baris harian). `ekstrakBarisShopDailyShopee` (`@cdps/core` `pdt/fakta.ts`) memetakan
> kolom harian → `pdt_fact_shop_daily` (gmv, pesanan, pengunjung, produk_diklik, cr, pembeli,
> pembeli_baru, refund). Ditemukan format tanggal BEDA dari yang sudah ada: kolom `Tanggal` baris
> harian pakai DASH `DD-MM-YYYY` (`parseTanggalIdStrip`, baru), bukan SLASH `DD/MM/YYYY` yang
> dipakai preamble ads (`parseTanggalId`, existing) — fungsi baru ditambah, kontrak lama tidak
> diubah.
>
> **Perluasan arsitektur registry parser** (keputusan pemilik via `AskUserQuestion`): satu berkas
> `shopee_shop_stats` perlu TIGA sheet sekaligus, tapi modul PDT selama ini asumsi satu-sheet-satu-
> modul (`namaSheet` dipakai baik untuk deteksi MAUPUN ekstraksi). Opsi naif — daftarkan tiga
> modul sibling yang masing-masing mengunci satu sheet basis — akan MEREGRESI deteksi: karena
> `detectPdtModuleAntarSheet` mencocokkan tanda tangan kolom per sheet, satu berkas dengan tiga
> sheet bertanda-tangan identik akan cocok ke TIGA kode modul sekaligus → `ambiguous: true`,
> merusak deteksi `shopee_shop_stats` yang sudah berjalan untuk pengguna existing. Fix yang
> dipilih: field baru `PdtModuleDef.sheetTambahan?: readonly string[]` — TS-only (bukan kolom
> `pdt_parser_modul`, tidak disentuh sinkronisasi dual-home, tidak diperiksa
> `pdt.registry.test.ts`), hanya memengaruhi `decodeSheetsRelevan` (sheet mana yang dikumpulkan
> ke `PdtPreviewBerkasInput.sheets`), TIDAK PERNAH dibaca `detectPdtModuleAntarSheet`. Satu modul
> (`shopee_shop_stats`) tetap satu-satunya yang dideteksi; fungsi ekstraksinya membaca ketiga
> sheet lewat `input.sheets.get(nama)`.
>
> **Open baru**: `pdt_fact_shop_daily` belum punya kolom untuk `Pesanan Dibatalkan`/
> `Penjualan Dibatalkan`/`Tingkat Pembelian Berulang` — kolom sumbernya TERVERIFIKASI ada di
> sample nyata dan sudah masuk whitelist `kolomDipanen` modul, tapi belum ada tempat menyimpannya.
> Dicatat `G2-01-SHOPEE-CANCEL-REPEAT-RATE` (Open) — memblokir sebagian dimensi Conversion &
> Retention mesin skor Shopee (lihat §G2-01 di bawah untuk gap G2-01 Shopee selengkapnya).
> Diverifikasi (DB lokal rebuild bersih, 249 migrasi — nol migrasi baru): `@cdps/core` 1279/1279,
> `@cdps/domain` 2651/2651 (2 gagal — flaky pre-existing tidak terkait, `client.test.ts` audit-
> count di bawah beban paralel — 1 skip), `@cdps/db` 27/27 (80 skip), `@cdps/api` 530/530 (67
> skip); lint bersih.

### G1-10 · Job purge harian — **Vercel Cron, BUKAN pg_cron**
Konsekuensi P-09: pola `pg_cron`-di-balik-guard yang ada (`20260811040000_interview_cron.sql`)
hanya bisa menyentuh baris DB. Menghapus **objek storage** butuh panggilan API.

⇒ Inangnya **`/api/v1/internal/pdt/purge/tick`** dengan `tickSecretOk`
(`apps/api/src/lib/tick-auth.ts` — menerima `x-plan-tick-secret` **atau** `Authorization: Bearer`,
constant-time, **fail-closed bila secret tidak dikonfigurasi**), didaftarkan di
`apps/api/vercel.json` seperti tiga tick yang sudah jalan.

Urutan kerja (Flow E):
1. Pilih batch `retensi_sampai < current_date`, `legal_hold = false`, `raw_dihapus_pada IS NULL`.
2. **Hitung ulang perpanjangan retensi lebih dulu** — laporan terkirim dan keanggotaan katalog PX
   bisa berubah sejak batch dibuat. `retensi_sampai` **tidak pernah diperpendek**.
3. **Pagar 5%/hari** (Rule 48): terlampaui ⇒ **berhenti**, notifikasi Director, **nol objek dihapus**.
4. Hapus objek → isi `raw_dihapus_pada` → tulis `audit_logs` (`type='auto'`,
   `action='pdt_raw_purged'`, jumlah objek + total byte).
5. Pass kedua: objek **yatim** (ada di bucket, nol baris `pdt_upload_batch`) > **7 hari**.
6. *Error path:* gagal hapus satu objek **tidak** menghentikan sisanya; dicoba lagi besok.
   `raw_dihapus_pada` **hanya** diisi setelah penghapusan benar-benar berhasil.

⛔ **Purge menghapus OBJEK STORAGE saja.** Baris fakta, laporan, verdict, dan `pdt_file`
**tidak pernah** ikut terhapus — purge storage bukan penghapusan data. Aturan rumah #3 utuh:
`audit_log` tidak pernah disentuh.

**Retensi TETAP 120 hari (P-08 tertutup, §2.4 sesi 2) — saran PRD "turunkan ke jendela platform"
SENGAJA tidak dijalankan.** TikTok mundur 180 hari (> 120, aman); Shopee mundur 90 hari
(**< 120** — 30 hari di mana paket ZIP kita satu-satunya salinan). Menurunkan retensi akan
menghapus salinan itu tepat saat ia mulai jadi satu-satunya. Yang **ditambahkan** sebagai
gantinya: status batch **`tidak_dapat_dipulihkan`**, ambang **per platform** (TikTok umur batch
> 180 hari, Shopee > 90 hari, dihitung dari `periode_selesai`) — dipasangkan dengan
`perlu_upload_ulang` (Rule 11 PRD, direvisi sesi 2). Batch di luar ambang platformnya ditandai
`tidak_dapat_dipulihkan`, bukan `perlu_upload_ulang`: menyuruh AM "upload ulang" di luar jendela
mundur platform adalah instruksi yang mustahil dijalankan.

**DoD:** purge jalan di staging, `audit_logs` terisi · pagar 5% diuji dengan sengaja
melampauinya (harus berhenti di nol objek) · selesai < 2 menit pada 500 klien × 12 bulan riwayat.

> **Status 2026-09-15 (sesi 26, pass PERTAMA Flow E selesai — lihat `docs/DECISIONS.md` baris
> teratas) — job purge harian dibangun.** `POST/GET /api/v1/internal/pdt/purge/tick` (pola sama
> `plan`/`health`/`performance`/`penugasan` tick, `tickSecretOk` dibagi) memanggil
> `pdt.planPdtPurgeTick` (langkah 1-3: pilih kandidat `retensi_sampai < today` + `legal_hold=false`
> + belum dihapus, pagar 5%/hari Rule 48) lalu, untuk tiap kandidat, `hapusPdtRawObjek`
> (`pdt-storage.ts`, baru) satu-per-satu (Rule 46 error path) sebelum `pdt.finalizePdtPurgeTick`
> (langkah 4/6: isi `raw_dihapus_pada` untuk yang berhasil + SATU `audit_log` rekap per tick, Rule
> 47). Pagar terlampaui ⇒ notifikasi katalog v18 baru `pdt.purge.guard_exceeded` ke Directors,
> kandidat dikosongkan, nol baris disentuh — DoD "pagar 5% diuji dengan sengaja melampauinya"
> terpenuhi (`pdt.test.ts`). Cron terdaftar `apps/api/vercel.json` (`45 17 * * *` = 00:45 WIB
> harian). **BELUM dibangun (sengaja, dicatat `docs/DECISIONS.md` Open baru):** recompute
> perpanjangan retensi PENUH (Rule 45 langkah 2 — dua dari empat pemicu menunjuk tabel yang belum
> ada, `G1-10-RETENSI-RECOMPUTE`) dan pass KEDUA Flow E (Rule 49, objek yatim > 7 hari — butuh
> listing bucket rekursif, `G1-10-ORPHAN-PASS`). DoD "selesai < 2 menit pada 500 klien × 12 bulan"
> tidak diuji beban sungguhan (tidak ada 500 klien nyata) — pola loop per-objek sekuensial sama
> `sweepPlanSatuanPeriodeBerjalan` dkk., bukan batch/paralel.
>
> **Status 2026-09-15 (sesi 28, pass KEDUA Flow E selesai — `G1-10-ORPHAN-PASS` DITUTUP,
> `docs/DECISIONS.md`) — job purge harian sekarang menjalankan Rule 49.** Route yang SAMA
> (`internal/pdt/purge/tick`) menjalankan pass kedua setelah pass pertama: `listPdtRawObjekRekursif`
> (`pdt-storage.ts`, baru — Storage REST tidak punya mode rekursif bawaan, folder ditandai `id:
> null` di respons, fungsi menelusuri sendiri) me-list SELURUH objek bucket, `pdt.planPdtOrphanPurgeTick`
> menandai yang path-nya nol baris `pdt_upload_batch` MANA PUN dan `createdAt`-nya > 7 hari
> (umur tak diketahui ⇒ tidak pernah kandidat — pagar konservatif), lalu `hapusPdtRawObjek`
> per-objek (Rule 46) dan `pdt.finalizePdtOrphanPurgeTick` (satu `audit_log`
> `pdt_raw_orphan_purged` per tick, Rule 47). Nol pagar 5% di pass ini (Rule 48 bicara soal
> `retensi_sampai`, objek yatim tidak punya kolom itu). **`G1-10-RETENSI-RECOMPUTE` TETAP
> TERBUKA** (di luar cakupan, menunggu G2-01/G5) — G1-10 sekarang selesai untuk seluruh cakupan
> yang bisa dikerjakan tanpa tabel itu.
>
> **Status 2026-09-16 — `G1-10-RETENSI-RECOMPUTE` DITUTUP: `kirimLaporanPdt` memperpanjang
> retensi batch yang menopang laporan terkirim, G1-10 SEKARANG TERTUTUP PENUH.**
> `docs/DECISIONS.md` (cari "G1-10-RETENSI-RECOMPUTE DITUTUP") untuk rincian lengkap. Ringkas:
> blocker asli (`pdt_laporan_kiriman` belum ada) sudah tidak berlaku sejak G2-01 dibangun —
> pemicu Rule 45 baris ketiga ("laporan terkirim" → +12 bulan sejak kirim) sekarang ditulis
> LANGSUNG oleh `kirimLaporanPdt` saat kejadian terjadi, pola sama PX-M3-08 ("SKU di katalog PX",
> pemicu keempat, sudah tertutup lebih dulu). Batch "yang menopang" dipilih lewat overlap
> rentang tanggal `client_platform_id` yang sama dengan periode kiriman — TANPA memfilter
> `status` batch (fakta bisa sudah tertulis sebelum batch akhirnya `ditolak` rekonsiliasi;
> `bacaLaporanPdt` sendiri membaca `pdt_fact_*` tanpa filter status), `legal_hold` dikecualikan.
> `retensi_alasan` baru `'laporan_terkirim'` SUDAH ada di CHECK constraint sejak migrasi G1-01 —
> skema memang dirancang mengantisipasi ini. Nol migrasi baru. **G1-10 (kedua sub-item) SEKARANG
> TERTUTUP PENUH.** Sisa satu-satunya item G1: `G1-11-REPARSE-RECOMPUTE-STATUS` — pertanyaan
> desain kasus langka, genuinely menunggu pemilik/Hans/Anty, TIDAK ditebak.

### G1-11 · Reparse dari paket ZIP (Flow D)
- `parser_versi` dicatat **per batch dan per baris fakta**.
- Job reparse mengunduh paket batch lama yang **masih dalam masa retensi**, memparse ulang,
  menaikkan `parser_versi`, mencatat `audit_logs` (`action='pdt_reparse'`).
- Batch yang paketnya sudah dipurge **dilewati dan dilaporkan sebagai daftar** — bukan digagalkan
  diam-diam — lalu ditandai `perlu_upload_ulang` **secara eksplisit, dan hanya batch itu**.
  UI wajib menyebut **tanggal purge**-nya, bukan hanya "tidak tersedia".

> Inilah yang O70/O71 tidak punya: saat kedua bug itu diperbaiki, batch lama tidak bisa
> direparse sama sekali karena berkasnya sudah dibuang.

**DoD:** reparse mengubah angka pada fixture yang sengaja diparse dengan parser lama · batch
ber-paket-terpurge muncul di daftar laporan, bukan hilang.

> **Status 2026-09-15 (sesi 29, DITUTUP — `docs/DECISIONS.md`) — job reparse dibangun.**
> `POST/GET /api/v1/internal/pdt/reparse/tick` (pola sama `pdt/purge` tick) memanggil
> `pdt.planPdtReparseTick` (pilih `parser_versi < PDT_PARSER_VERSI` + `raw_path` ada, pisah
> `kandidat`/`perluUploadUlang`) lalu, untuk tiap kandidat, mengulang pipeline unduh-ekstrak-
> deteksi commit (Flow A: `unduhPdtRawObjek` → `bacaDanEkstrakPdtZip` → `parsePdtZipEntries`
> dengan `tandaTanganKolom` TERKINI → `bangunPreviewBerkasInputs`) sebelum `pdt.reparsePdtBatch`
> menulis ulang baris fakta (via `tulisFaktaModulTerparse`, diekstrak dari `commitUploadBatch`
> supaya SQL-nya identik, nol duplikasi) + menaikkan `parser_versi` batch + satu `audit_log`
> (`pdt_reparse`). AM override commit asli (`pdt_file.deteksi_oleh='override_am'`) dipertahankan
> otomatis. **Cakupan SENGAJA dipersempit ke bacaan literal Flow D** (dicatat `docs/DECISIONS.md`
> Open baru `G1-11-REPARSE-RECOMPUTE-STATUS`): status/identitas/periode/reconcile batch TIDAK
> disentuh — hanya baris fakta + `parser_versi`. Cron `apps/api/vercel.json` (`0 18 * * *`; sejak 2026-12-22 `0 18-22 * * *` dengan anggaran waktu per tick — `docs/decisions/2026-12-22-pdt-reparse-anggaran-waktu.md`).
> `perlu_upload_ulang` (Flow D langkah 4) TIDAK butuh kolom/migrasi baru — status ini derived
> sejak migrasi G1-01 (dicatat di sana: "dihitung job G1-10/pembaca G1-11"), tick ini melaporkannya
> di respons JSON, bukan menulis kolom.
>
> **Status 2026-09-16 — `G1-11-REPARSE-RECOMPUTE-STATUS` DITUTUP: pemilik menjawab "WAJIB".**
> `docs/DECISIONS.md` (cari "G1-11-REPARSE-RECOMPUTE-STATUS DITUTUP") untuk rincian lengkap.
> Ringkas: `reparsePdtBatch` sekarang menjalankan ULANG `resolveStatusIdentitasRekonsiliasi`
> (fungsi yang SAMA dipakai `commitUploadBatch`, diekstrak dari sana supaya nol duplikasi) atas
> hasil parse baru, dan menulis ulang `status`/`alasan_ditolak`/`reconcile_delta_pct`/
> `identitas_sumber` batch bila hasilnya berubah. `uq_pdt_upload_batch_verified` yang terbentur
> (batch verified LAIN sudah berdiri untuk periode sama) diterjemahkan `ValidationError` BI, pola
> sama `commitUploadBatch`. `retensi_sampai`/`retensi_alasan` TETAP tidak disentuh (di luar
> keputusan pemilik). Snapshot laporan terkirim (`pdt_laporan_kiriman`) tetap tidak berubah — sudah
> terjamin struktural (`reparsePdtBatch` tidak pernah menyentuh tabel itu). **G1 SEKARANG TERTUTUP
> PENUH — nol item tersisa.**

---

## 2. G2 — Laporan sebagai view + benchmark UI admin

> Mematikan: **Report Engine TikTok & Shopee**.

> **Update 2026-09-22 — "mematikan" itu punya harga yang belum dibayar.** Audit pemilik ("report
> klien vs PDT, fitur serupa tapi double") menemukan PDT belum bisa menggantikan M14 di EMPAT titik:
> nol renderer HTML `klien`/`internal`, nol permukaan portal + state machine publikasi, nol tulisan ke
> `clients.total_sales`/Health Score/baseline Ads (PDT Rule 24 belum punya mekanisme sama sekali), dan
> dua bagian yang belum ada modulnya (Tokopedia, TikTok Ads Manager — celah inilah yang melahirkan
> pita kuning "Belum lengkap" di bagian Tahap). Port-nya sekarang punya PRD sendiri:
> **`docs/prd/CDPS_Module20_PDT_Laporan_Klien.md`**, rencana eksekusi
> **`docs/plan/PLAN_PORT_M14_KE_PDT.md`** (gelombang A–G), keputusan `docs/DECISIONS.md` Open
> `M14-VS-PDT-DUPLIKASI`. Kenyataan live saat audit: `client_reports` 0 baris, `pdt_laporan_kiriman`
> 0 baris, `pdt_upload_batch` 14 — M14 belum pernah dipakai di produksi, tapi ia tetap satu-satunya
> jalur pengiriman ke klien yang pernah dibangun, jadi ia dicabut SEKALI di Gelombang G, bukan dicicil.
>
> **Update 2026-09-22 sore — posisi M20 + satu koreksi bentuk.** Gelombang A/B/C M20 sudah merge
> (PR #494/#496/#497): renderer dua mode, rute HTML, `pdt_laporan_insight`/`pdt_laporan_publikasi`,
> mesin `pdt_laporan`. **Migrasi C-01 belum diterapkan ke live** (`M20-C01-LIVE`, DECISIONS Open).
> Gelombang D **direvisi**: requirement pemilik "klien hanya melihat 1 bagian report" ⇒ D
> **mengganti sumber** halaman `/laporan` portal + rute `client-portal/reports*` dari
> `client_reports` ke `pdt_laporan_*`, bukan membangun halaman "Laporan PDT" kedua (PRD M20 R11,
> dikunci tes di `route-parity.test.ts`). Jalur portal M14 berhenti dipanggil di D; kode M14 tetap
> sampai G. Rincian: `docs/plan/PLAN_PORT_M14_KE_PDT.md` §3 Gelombang D dan
> `docs/handoff/HANDOFF_M20_AUDIT_SATU_LAPORAN_20260922.md`.

### G2-01 · ⚠️ Membalik invarian `client_reports` yang sedang berjalan (PDT-21)
Hari ini `client_reports` **adalah** snapshot beku saat **dibuat** (`trg_client_reports_frozen`),
dan ia **penulis tunggal `clients.total_sales`** (gap C1). UAT Fim Motor §7.4 mencatat akibatnya:
laporan lama **tidak pernah** dihitung ulang saat parser diperbaiki.

PDT-21 membaliknya: laporan = **view atas fakta**; snapshot beku **hanya saat dikirim ke klien**.

**Yang meringankan — sebagian sudah terbangun.** `packages/domain/src/report.ts` sudah punya
`publishReport`, `republishReport`, `revokeReport`, dan `recomputeTotalSales`. Rule 24
(pencabutan memicu hitung ulang agregat klien) sebagian tinggal disambungkan.

- Tidak ada baris laporan yang menyimpan angka yang bisa dihitung dari fakta (Rule 21).
- `pdt_laporan_kiriman` menyimpan payload final + `parser_versi` + `benchmark_versi` +
  `dikirim_pada`; append-only, trigger `_frozen()`.
- Laporan revisi = snapshot baru menunjuk `menggantikan_kiriman_id`. **Tidak meminta berkas ulang.**
- Pencabutan **wajib** memicu hitung ulang `total_sales`, Health Score, baseline Ads.
  **Nol jalan keluar lewat SQL manual** (Rule 24).

> **Koreksi 2026-09-15 (sesi 34)** — catatan "yang meringankan — sebagian sudah terbangun" DI
> ATAS menyesatkan pada satu hal: `publishReport`/`republishReport`/`revokeReport`/
> `recomputeTotalSales` adalah mesin LAMA `client_reports` (draft/publish/revoke narasi insight),
> BUKAN kode PDT yang tinggal disambung ke `pdt_laporan_kiriman`/`pdt_fact_*`. Yang benar-benar
> sudah ada sebelum sesi ini: skema DB (`pdt_laporan_kiriman`+`pdt_benchmark`, G1-01) dan tiga
> predikat izin (`canKirimLaporan`/`canKelolaBenchmark`/`canUploadBatch`, `pdt.ts`). Mesin skor/
> laporan itu sendiri **belum ada sama sekali** sebelum sesi 34.
>
> **Status 2026-09-15 (sesi 34) — tiga langkah prasyarat DITUTUP, platform TikTok dipilih lebih
> dulu (keputusan pemilik).** (1) Celah `pdt_fact_shop_daily` (nol penulis sejak G1-01, prasyarat
> GMV harian shop-level) ditutup untuk TikTok — lihat §G1-09 di atas & `docs/DECISIONS.md`. (2)
> Kolom `periode` ditambah ke `pdt_fact_content` (migrasi `20261029010000`) — tabel itu SATU-
> SATUNYA fakta G1-01 yang lahir tanpa periode, akan menimpa data lintas bulan tanpa perbaikan
> ini. (3) `packages/core/src/pdt/skor.ts` `computeSkorTiktok` — mesin skor MURNI (fungsi, nol
> DB) enam dimensi TikTok, porting formula mesin lama (`report/skor.ts`) TAPI dengan Rule 12
> ditegakkan sampai level sub-formula (bukan cuma level dimensi seperti keputusan 2026-09-13) —
> lihat `docs/DECISIONS.md` untuk rincian lengkap.
>
> **Open baru, ditemukan sesi ini**: dimensi Portfolio Produk `computeSkorTiktok` butuh
> `pdt_fact_sku_period.kuadran` (kolom sudah ada sejak migrasi G1-01) TERISI per SKU — kolom ini
> **belum pernah ditulis** modul manapun (G1-09 sub-langkah 2b-ii menulis field lain
> `pdt_fact_sku_period`, tidak pernah `kuadran`). Klasifikasi kuadran (percentile klik/CVR per
> SKU, `quad_klik`/`quad_cvr` di benchmark) adalah pekerjaan TERSENDIRI sebelum dimensi ini bisa
> hidup dari data sungguhan — dicatat `G2-01-KUADRAN-SKU` (Open), di luar cakupan sesi 34.
>
> **Status 2026-09-16 — `G2-01-KUADRAN-SKU` langkah 1 DITUTUP: `tt_product_analytics` →
> `pdt_fact_sku_period` (`ekstrakBarisTtProductAnalytics`, `@cdps/core` `pdt/fakta.ts`), basis
> `'net'`.** Re-verifikasi sesi ini menemukan sisi TikTok belum punya penulis SAMA SEKALI (beda
> dari Shopee, yang sudah punya `shopee_ams_produk` sejak sesi 23) — modul deteksi sudah
> terdaftar+`kolomDipanen` sudah lengkap, tinggal ekstraktor+writer. `basis='net'` diverifikasi
> lewat kesetaraan `G1-07-TIKTOK-REKONSILIASI` (Σ GMV/Pesanan SKU per-SKU = shop-level
> `tt_shop_analytics`, yang sudah memakai `basis='net'`), bukan ditebak. `sku_id` selalu `null`,
> `platform_product_id` = `'ID Produk'` (pola sama `shopee_ams_produk`/`tt_ads_product`).
> **Status 2026-09-16 — `G2-01-KUADRAN-SKU` langkah 2 DITUTUP: klasifikasi kuadran
> ditulis+disambung ke skor.** `pdt_benchmark` TikTok versi 2 (migrasi `20261104010000`,
> versi 1 immutable — `trg_pdt_benchmark_frozen` menolak UPDATE — jadi dua kunci baru
> HARUS versi baru, bukan menyisipkan ke baris lama) menambah `quad_klik`/`quad_cvr` (PORT
> `REPORT_BENCH_V1` apa adanya). `packages/core/src/pdt/kuadran.ts` — `klasifikasikanKuadranSkuTiktok`
> (fungsi murni, disalin dari `report/metrik.ts` `kuadranProduk`, MODE BENCHMARK SAJA —
> bukan percentile relatif mesin lama, supaya kuadran sebanding lintas bulan per Rule 19).
> `packages/domain/src/pdt.ts` — `klasifikasiUlangKuadranSkuTiktok` membaca baris
> `pdt_fact_sku_period` (`sku_id is null`, `basis='net'`) + benchmark aktif, menulis kolom
> `kuadran`; dipanggil `hitungSkorTiktok` SEBELUM `rakitInputSkorTiktok` (yang sekarang
> membaca `kuadran` sungguhan via `GROUP BY`, bukan hardcode `null`). `cvr` per SKU pakai
> `ctor` kalau ada, fallback `pesananSku/klik` — cermin persis mesin lama. Shopee TETAP
> `null` (methodology KUADRAN Shopee beda total — visitor/CR dari "Bisnis — Produk", modul
> yang belum terdaftar PDT sama sekali — di luar cakupan langkah ini). Diverifikasi:
> `@cdps/core` 1425/1425, `@cdps/domain` 2764/2765 (1 skip tak terkait), `@cdps/db` 107/107,
> `@cdps/api` 638/640 (2 skip); DB rebuild 254 migrasi. **`G2-01-KUADRAN-SKU` SEKARANG
> TERTUTUP PENUH untuk TikTok** — Shopee tetap Open (methodology berbeda, belum ada modul
> sumber data).
>
> **Status 2026-09-15 (sesi 34, lanjutan) — query agregasi SQL DITUTUP.**
> `rakitInputSkorTiktok` (`packages/domain/src/pdt.ts`) membaca `pdt_fact_ads`/`pdt_fact_content`/
> `pdt_fact_shop_daily`/`pdt_fact_creator_period` per `client_platform_id`+periode dan merakit
> `PdtSkorInputTiktok` — MURNI-BACA, nol tulis, nol pemanggilan `computeSkorTiktok` (benchmark
> aktif belum bisa dibaca — bentuk JSON `pdt_benchmark.nilai` milik G2-02, belum diputuskan).
> Lima dimensi diverifikasi dari mesin LAMA yang SEDANG PRODUKSI (`report/metrik.ts`/`skor.ts`,
> `docs/DECISIONS.md`), bukan ditebak — termasuk satu detail yang MUDAH salah tanpa verifikasi:
> dimensi **LIVE Streaming** mesin lama membaca `slots.live_toko` yang TERPISAH dari
> `slots.live_aff` (LIVE afiliasi masuk dimensi Affiliate, BUKAN LIVE) — jadi agregasi di sini
> memfilter `is_akun_toko = true` untuk LIVE, TAPI menggabung toko+afiliasi untuk **Video** (mesin
> lama menerima `vid_toko` DAN `vid_aff` sekaligus ke satu `videoReport`). Portfolio Produk TETAP
> `null` (lihat Open `G2-01-KUADRAN-SKU` di atas — tidak berubah).
>
> **Status 2026-09-15 (sesi 34, lanjutan) — jalur LENGKAP fakta→skor TikTok hidup.**
> `hitungSkorTiktok` (`packages/domain/src/pdt.ts`) merakit `rakitInputSkorTiktok` +
> `bacaBenchmarkAktifTiktok` + `computeSkorTiktok` dalam satu pemanggilan — pertama kalinya skor
> TikTok bisa dihitung dari `pdt_fact_*` sungguhan sampai selesai. `pdt_benchmark` sekarang
> berversi **PER PLATFORM** (PK majemuk `platform, versi`, migrasi `20261030010000`; keputusan
> pemilik lewat `AskUserQuestion` — lihat `docs/DECISIONS.md`), diseed versi 1 TikTok = PORT
> `REPORT_BENCH_V1` (`report/bench.ts`) apa adanya, delapan kunci `PdtBenchmarkTiktok`. `versi`
> TETAP UNIQUE global (constraint terpisah dari PK) supaya `pdt_laporan_kiriman.benchmark_versi`
> tidak perlu kolom `platform` tambahan.
>
> **Belum dikerjakan (sengaja, urutan berikutnya):** UI/route admin untuk menambah versi
> benchmark baru TANPA migrasi+deploy (Rule 25 — hari ini versi baru MASIH lewat migrasi SQL,
> seperti seed versi 1; G2-02 belum benar-benar "selesai" sampai Director bisa menambah versi
> lewat UI), keputusan mekanisme "pencabutan"/revoke untuk `pdt_laporan_kiriman` (tabel itu TOTAL
> frozen sejak baris pertama, nol kolom status — Rule 24 butuh cara menandai "dicabut" tanpa
> melanggar `UPDATE` yang diblok trigger), route HTTP untuk `hitungSkorTiktok`, dan seluruh sisi
> Shopee (dimensi/bobot berbeda, benchmark versi Shopee sendiri, `report/shopee/skor.ts` sebagai
> rujukan porting berikutnya).
>
> **Riset G2-01 Shopee (sesi 34 lanjutan, keputusan pemilik via `AskUserQuestion`) — celah data
> LEBIH BANYAK dari TikTok, dicatat sebelum mesin skor Shopee mulai dibangun.**
> `report/shopee/skor.ts` (mesin PRODUKSI, rujukan porting) punya ENAM dimensi berbeda dari
> TikTok — ROAS & Channel 0.22, Traffic Quality 0.22, Conversion & Retention 0.18, Product
> Performance 0.14, Live Streaming 0.12, Kesehatan Toko 0.12 — dan (asimetri nyata, BUKAN bug
> untuk "diperbaiki" saat porting) `computeSkor(M: ShopeeMetrics)` TIDAK menerima parameter
> benchmark sama sekali: setiap ambang adalah konstanta hardcode di dalam fungsi, beda total dari
> pola TikTok. Prasyarat `shopee_shop_stats` → `pdt_fact_shop_daily` (tiga basis) sudah DITUTUP
> (§G1-09-2BII-SHOPDAILY-SHOPEE di atas), tapi tiga dimensi lain masih terblokir data:
> - **Conversion & Retention** — sebagian terblokir: `G2-01-SHOPEE-CANCEL-REPEAT-RATE` (kolom
>   cancel-rate/repeat-rate belum ada di `pdt_fact_shop_daily`, lihat catatan G1-09-2BII di atas).
>
> **Status 2026-09-16 — `G2-01-SHOPEE-CANCEL-REPEAT-RATE` SEPARUH DITUTUP: cancelRate hidup,
> repeatRate SENGAJA ditunda (keputusan pemilik via `AskUserQuestion`).** `pdt_fact_shop_daily.
> pesanan_dibatalkan` (migrasi `20261105010000`) diisi `ekstrakBarisShopDailyShopee` dari kolom
> `'Pesanan Dibatalkan'` (sudah terverifikasi sejak sesi 27); `rakitInputSkorShopee` menghitung
> `cancelRate = Σpesanan_dibatalkan/Σpesanan` (ratio-of-sums basis `'dibuat'` saja, pola sama
> `cr`). **repeatRate DITUNDA**: berbeda kelas metrik dari `cr`/`cancelRate` — "pembeli unik beli
> >1x SATU PERIODE PENUH" tidak bisa direkonstruksi dari Σ/rata-rata baris HARIAN (`pdt_fact_
> shop_daily` berskema per-hari), Shopee sendiri hanya menyediakan SATU angka per periode.
> Pemilik memilih tunda sampai pola penyimpanan metrik per-periode (bukan per-hari) matang —
> kemungkinan dipakai bersama `G2-01-SHOPEE-KESEHATAN-WRITER` (skor Kesehatan Toko kemungkinan
> juga per-periode) supaya satu solusi menutup dua Open sekaligus. `PdtSkorInputPesananDibuatShopee.
> repeatRate` TETAP `null` — dicatat, bukan tiket baru terpisah, lanjutan `G2-01-SHOPEE-CANCEL-
> REPEAT-RATE` yang SAMA. Diverifikasi: `@cdps/core` 1425/1425, `@cdps/domain` 2767/2768 (1 skip
> tak terkait), `@cdps/db` 107/107, `@cdps/api` 638/640 (2 skip); DB rebuild 255 migrasi.
> - **Product Performance** — terblokir gap YANG SAMA dengan TikTok, `G2-01-KUADRAN-SKU`
>   (`pdt_fact_sku_period.kuadran` belum pernah ditulis modul manapun).
> - **Kesehatan Toko** — terblokir TOTAL: modul parser `shopee_kesehatan` sudah terdaftar dan bisa
>   dideteksi, tapi NOL fungsi penulis fakta untuk modul ini di manapun dalam skema — dicatat Open
>   baru `G2-01-SHOPEE-KESEHATAN-WRITER`.
>
> **Status 2026-09-16 — `G2-01-SHOPEE-KESEHATAN-WRITER` DITUTUP.** Tabel baru
> `pdt_fact_kesehatan_penalti` (migrasi `20261106010000`, satu baris per pelanggaran aktif —
> nol identitas natural di sumber, replace-on-recommit sama pola `pdt_fact_ads`).
> `ekstrakBarisKesehatanShopee` (`@cdps/core` `pdt/fakta.ts`) — modul PALING sederhana di
> registry ("seluruh sheet hanya 3 kolom"). `rakitInputSkorShopee`'s `kesehatan` sekarang
> membaca "modul PERNAH terdeteksi untuk periode ini" (pola sama `live`) + Σ poin — `null`
> hanya bila modul tidak pernah diunggah, `{poinTotal:0}` bila diunggah dan toko bersih.
> `computeSkorShopee`'s `scoreKesehatanToko` (sudah dibangun+diuji sejak sesi 34) TIDAK
> disentuh — nol perubahan formula, murni menyambungkan input sungguhan. Diverifikasi:
> `@cdps/core` 1431/1431, `@cdps/domain` 2772/2773 (1 skip tak terkait), `@cdps/db` 107/107,
> `@cdps/api` 638/640 (2 skip); DB rebuild 256 migrasi (satu tabel baru, `scripts/db-rebuild.sh`
> gerbang `tabel public` 181→182 diperbarui).
>
> Tidak ditebak/dibangun di sesi ini (konsisten aturan rumah: tidak menebak skema/ambang tanpa
> verifikasi) — mesin skor Shopee berikutnya realistis akan mengembalikan `null` untuk Product
> Performance dan Kesehatan Toko sampai kedua Open itu ditutup, mirip pola `null` Portfolio Produk
> TikTok hari ini.
>
> **Status 2026-09-15 (sesi 34 lanjutan) — `computeSkorShopee` (fungsi murni, nol I/O) DIBANGUN
> di `packages/core/src/pdt/skor.ts`, mengikuti pola `computeSkorTiktok` di berkas yang sama.**
> Ambang tiap dimensi (piecewise ROAS, rentang `scale()` Traffic Quality/Conversion & Retention,
> pembobotan hitungan-SKU Product Performance, tiga-kondisi Live Streaming, poin penalti
> Kesehatan Toko) diverifikasi LANGSUNG dari `report/shopee/skor.ts` yang SEDANG PRODUKSI, bukan
> ditebak. **Diverifikasi TIDAK menerima benchmark** (asimetri dipertahankan apa adanya, sesuai
> catatan riset di atas). Fix Rule 12 yang sama diterapkan seperti TikTok: setiap cabang
> "berkas/modul tidak ada" yang dulu netral 5/10 sekarang `null` (dikeluarkan, bobot dinormalisasi
> ulang) — KECUALI satu sinyal Live Streaming yang dipertahankan apa adanya karena ia SUNGGUHAN
> (diunggah tapi nol sesi ⇒ 1, bukan data hilang) dan satu quirk metodologi ASLI yang sengaja
> tidak "diperbaiki" (diunggah dengan aktivitas APA PUN ⇒ flat 5 tanpa memandang volume,
> dicatat eksplisit di docblock mesin lama sebagai non-fix, bukan oversight porting). Tiga input
> (`PdtSkorInputShopee.dibuat.repeatRate`/`.cancelRate`, `.produk`, `.kesehatan`) tetap `| null`
> menunggu Open masing-masing (`G2-01-SHOPEE-CANCEL-REPEAT-RATE`/`G2-01-KUADRAN-SKU`/
> `G2-01-SHOPEE-KESEHATAN-WRITER`) — TIDAK berubah sesi ini, hanya kontrak inputnya yang sudah
> siap begitu masing-masing writer dibangun. Diverifikasi:
> `@cdps/core` 1305/1305 (naik dari 1279 — 26 tes baru murni unit, nol DB), typecheck 3 paket
> (`core`/`domain`/`api`) + lint bersih; `domain`/`db`/`api` TIDAK disentuh sesi ini (nol
> pemanggil `computeSkorShopee` ada, jadi nol risiko regresi lintas paket).
>
> **Status 2026-09-15 (sesi 34 lanjutan) — `rakitInputSkorShopee` DIBANGUN, jalur LENGKAP
> fakta→skor Shopee hidup (`hitungSkorShopee`).** Pemetaan `sumber` `pdt_fact_ads` ↔ kategori
> mesin lama yang sebelumnya ditunda kini DITUTUP — diverifikasi dari `report/shopee/detect.ts`
> (docblock produksi eksplisit, bukan ditebak): `shopee_ads_cpc` ↔ `ads_toko` lama, `shopee_
> ads_search` ↔ `ads_produk` lama, `shopee_ads_live` ↔ `ads_live` lama; `ads_banner` lama TIDAK
> punya padanan modul PDT (bukan gap baru — trio `ads_toko`/`ads_produk`/`ads_banner` "diparse
> SATU parser dan DIJUMLAH bersama untuk SETIAP angka terhitung", kutipan `detect.ts`, jadi
> kehilangan satu dari tiga TIDAK mengubah metodologi, hanya mengurangi volume Σ). Spend/omzet
> Shopee = Σ ketiga sumber PDT yang ada; CTR (`Σklik/Σtayangan`) HANYA dari `shopee_ads_cpc`+
> `shopee_ads_search` — `shopee_ads_live` DIKECUALIKAN dari CTR (mesin lama `computeHealth`
> menyetel `dilihat: null, klik: null` eksplisit untuk baris `ads_live` sebelum menjumlahkan).
> **Live Streaming** butuh status "pernah diunggah" yang TIDAK bisa dibaca dari `pdt_fact_content`
> semata (nol baris ambigu antara "tidak pernah diunggah" vs "diunggah, sungguh nol sesi") —
> dibaca dari `pdt_file`/`pdt_upload_batch` (modul `shopee_live` PERNAH terdeteksi di batch
> BUKAN `ditolak` yang periodenya mencakup periode target). `hitungSkorShopee` BEDA dari
> `hitungSkorTiktok`: nol `benchmarkVersi` dikembalikan (asimetri asli, Shopee tidak punya
> benchmark). Diverifikasi (DB lokal rebuild bersih, 249 migrasi — nol migrasi baru):
> `@cdps/domain` 2663/2666 (2 gagal pre-existing tidak terkait, `client.test.ts` — 1 skip),
> `@cdps/db` 107/107, `@cdps/api` 595/597 (2 skip); typecheck 3 paket + lint bersih.
>
> **G2-01 Shopee sekarang paritas TikTok**: jalur fakta→skor LENGKAP untuk kedua platform, sisa
> gap TERSTRUKTUR (dicatat sebagai `null` sampai Open ditutup) identik posisinya — Portfolio
> Produk/Product Performance sama-sama menunggu `G2-01-KUADRAN-SKU`, sisanya platform-spesifik
> (`G2-01-SHOPEE-CANCEL-REPEAT-RATE`, `G2-01-SHOPEE-KESEHATAN-WRITER`).
>
> **Status 2026-09-15 (sesi 34 lanjutan, keputusan pemilik via `AskUserQuestion` — DUA kali)
> — payload "laporan" v1 DIRANCANG dan DIBANGUN: KPI ringkas + skor, route HTTP BELUM ada.**
> Sebelum membangun route sempit `GET /pdt/skor` yang kemungkinan besar harus diganti total
> begitu payload laporan lengkap dirancang (risiko dua-route-berbeda-bentuk yang sama, dikonfirmasi
> pemilik), didesain dulu bentuk payload "laporan" (`packages/core/src/pdt/laporan.ts`,
> `bangunLaporanTiktok`/`bangunLaporanShopee`) + perakit agregasinya (`packages/domain/src/pdt.ts`,
> `rakitLaporanTiktok`/`rakitLaporanShopee`). **Mesin laporan LAMA (`report/payload.ts`
> `buildReportPayload`) punya DUA BELAS bagian** (kpi, kanal, iklan, live, video, produk, afiliasi,
> tokopedia, ads_manager, skor, tahap, insight) — v1 di sini SENGAJA hanya mencakup DUA (kpi ringkas
> + skor, keputusan pemilik eksplisit); SEPULUH bagian lain (kanal/iklan/live/video/produk/afiliasi/
> tokopedia/ads_manager/tahap/insight) TETAP di luar cakupan, masing-masing butuh fungsi agregasi
> fakta BARU (pola sama `rakitInputSkorTiktok`/`Shopee`) yang belum ada satupun — ditambahkan
> satu-per-satu di sesi mendatang, TIDAK ditebak/dibangun sekaligus.
>
> **Basis KPI ringkas per platform DIVERIFIKASI dari PRD (bukan ditebak)**: TikTok = basis `'net'`,
> GMV−refund (Rule 15 — `pdt_fact_shop_daily` menyimpan gmv/refund MENTAH, netting dihitung
> pemanggil); Shopee = basis `'siap_dikirim'` (Rule 16, "Basis default untuk laporan klien Shopee =
> Pesanan Siap Dikirim") — BEDA dari basis `'dibuat'` yang dipakai `rakitInputSkorShopee` untuk
> dimensi Conversion & Retention (dua tujuan berbeda, PRD memisahkan eksplisit). GMV Shopee TIDAK
> di-net-kan dengan refund — Rule 15 hanya menyebut netting untuk TikTok secara eksplisit.
> Diverifikasi (DB lokal rebuild bersih, 249 migrasi — nol migrasi baru): `@cdps/core` 1311/1311
> (naik dari 1305 — 12 tes baru murni unit, nol DB), `@cdps/domain` 2669/2672 (2 gagal pre-existing
> tidak terkait — 1 skip), `@cdps/db` 107/107, `@cdps/api` 595/597 (2 skip); typecheck 3 paket +
> lint bersih.
>
> **Catatan skema ditemukan, BELUM diselesaikan (di luar cakupan v1 ini)**: `pdt_laporan_kiriman.
> benchmark_versi` adalah `NOT NULL REFERENCES pdt_benchmark(versi)` — kolom ini akan bentrok saat
> laporan SHOPEE (nol benchmark, `hitungSkorShopee`/`rakitLaporanShopee` tidak mengembalikan
> `benchmarkVersi` sama sekali) dibekukan ke tabel itu (Flow B langkah 4, "Kirim ke klien").
> Tidak relevan bagi v1 di sini (murni VIEW, nol tulis ke `pdt_laporan_kiriman`) — dicatat supaya
> tidak jadi kejutan saat "Kirim ke klien" mulai dibangun untuk Shopee.
>
> **Status 2026-09-15 (sesi 34 lanjutan) — route HTTP DIBANGUN: `GET /api/v1/account/pdt/laporan`
> (Flow B langkah 1).** Query `client_platform_id`+`periode`; platform toko dibaca dari
> `client_platforms.platform` sendiri (bukan parameter caller), pola sama `previewUploadBatch`/
> `commitUploadBatch` — domain baru `pdt.bacaLaporanPdt` (gerbang `canKirimLaporan` + pemilihan
> `rakitLaporanTiktok`/`rakitLaporanShopee`). **Route memakai `db()` (koneksi service-role), BUKAN
> `readAsActor`** — `pdt_benchmark` sengaja NOL policy RLS ("dibaca/ditulis HANYA service-role saat
> menskor", migrasi G1-01); memakai `readAsActor` di sini akan mengosongkan `pdt_benchmark` diam-
> diam untuk laporan TikTok. Wire baru (`apps/api/src/lib/wire.ts`): `PdtLaporanWire`/
> `PdtLaporanKpiWire`/`PdtLaporanSkorWire`/`PdtLaporanDimensiWire` — SATU bentuk wire untuk kedua
> platform (`platform` diskriminator), `benchmark_versi` SELALU ada sebagai kunci (aturan rumah
> #4/O43), `null` eksplisit untuk Shopee. Tipe FE cermin ditambahkan `web-internal/src/lib/pdt.ts`
> (`PdtLaporan`/`PdtLaporanKpi`/`PdtLaporanSkor`/`PdtLaporanDimensi`) dan didaftarkan
> `shape-parity.test.ts` — belum ada halaman yang memanggilnya, sama seperti `PdtPreviewBatch`/
> `PdtCommitBatch` sebelumnya (kontrak datanya lebih dulu). Diverifikasi (DB lokal rebuild bersih,
> 249 migrasi — nol migrasi baru): `@cdps/core` 1311/1311, `@cdps/domain` 2676/2677 (1 skip, NOL
> gagal — rebuild bersih juga menutup flakiness `client.test.ts` yang terlihat beberapa kali sesi
> ini), `@cdps/db` 107/107, `@cdps/api` 603/605 (2 skip); typecheck `core`/`domain`/`api`/
> `web-internal` + lint keempatnya bersih.
>
> **Belum dikerjakan (sengaja, urutan berikutnya):** halaman `web-internal` yang memanggil route
> ini, sepuluh bagian payload laporan yang belum tercakup, mekanisme "Kirim ke klien" (Flow B
> langkah 4, termasuk menyelesaikan catatan skema `benchmark_versi` NOT NULL di atas), dan G2-02
> (UI admin benchmark TikTok, revoke mechanism `pdt_laporan_kiriman`) yang sudah tercatat
> sebelumnya.
>
> **Status 2026-09-16 — halaman `web-internal` DIBANGUN** (`/account/pdt/laporan`): pilih klien →
> toko Shopee/TikTok Shop aktif → periode, render KPI+skor dari route di atas. Sepuluh bagian
> payload lainnya TETAP belum tercakup (tidak berubah).
>
> **Status 2026-09-16 — "Kirim ke klien" (Flow B langkah 4) DIBANGUN, catatan skema
> `benchmark_versi` NOT NULL DITUTUP.** `docs/DECISIONS.md` (cari "Tombol \"Kirim ke Klien\"") untuk
> penjelasan lengkap + opsi yang ditolak; ringkas: migrasi `20261031010000` men-drop NOT NULL kolom
> itu (keputusan pemilik via `AskUserQuestion`) — NULL untuk Shopee (nol benchmark bernomor), TETAP
> terisi untuk TikTok. `pdt.kirimLaporanPdt` (domain) menghitung ulang lewat `bacaLaporanPdt` lalu
> membekukan hasilnya; kirim kedua untuk toko+periode yang sama otomatis jadi revisi
> (`menggantikan_kiriman_id` menunjuk kiriman terakhir, Flow B langkah 5/Rule 23) — BUKAN error,
> BUKAN upsert. `POST /api/v1/account/pdt/laporan/kirim` + tombol di halaman laporan (konfirmasi,
> banner sukses/gagal). **Sengaja TIDAK dibangun di sini** (di luar cakupan "tombol kirim"): endpoint
> daftar/riwayat kiriman (halaman tidak tahu toko+periode ini sudah pernah dikirim sebelumnya —
> label tombol netral "Kirim ke Klien", bukan "Kirim Ulang"), dan Rule 24 (pencabutan ⇒ hitung ulang
> `total_sales`/Health Score/baseline Ads — mekanismenya sendiri BELUM ada sama sekali, `pdt_laporan_
> kiriman` nol kolom status, dicatat terpisah di bawah G2-02).
>
> **Status 2026-09-16 (lanjutan) — endpoint riwayat/daftar kiriman DIBANGUN, catatan di atas
> DITUTUP.** `pdt.riwayatKirimanPdt` (preseden `showcase.riwayatIzin`): seluruh baris
> `pdt_laporan_kiriman` satu toko, terbaru dulu, gerbang izin `canKirimLaporan` sama seperti
> `bacaLaporanPdt`/`kirimLaporanPdt`. **`payload` (snapshot beku) SENGAJA TIDAK diikutkan** — daftar
> ini menjawab "kapan/oleh siapa/revisi dari yang mana", bukan "seperti apa isinya persis" (melihat
> isi snapshot yang sudah dibekukan adalah kebutuhan terpisah, belum ada endpoint untuk itu).
> `GET /api/v1/account/pdt/laporan/kiriman?client_platform_id=` (wire `PdtKirimanRingkasWire`,
> dibungkus `{ data: [...] }` pola sama `intake`/`workload`). Halaman laporan sekarang memuat riwayat
> sekali per toko (bukan per-periode) dan: (1) label tombol jadi "Kirim Ulang" (bukan "Kirim ke
> Klien") kalau periode yang sedang dilihat sudah pernah dikirim, (2) menampilkan tabel "Riwayat
> Pengiriman" (seluruh periode toko ini, terbaru dulu, revisi menunjuk kiriman yang digantikannya).
> Diverifikasi (DB lokal rebuild bersih, 250 migrasi — nol migrasi baru, murni kode): `@cdps/domain`
> 2696/2697 (1 skip, nol gagal berkaitan — satu flake pre-existing tidak terkait `admin.test.ts`
> "hari libur" HANYA muncul saat SELURUH suite dijalankan dua kali berturut-turut tanpa rebuild DB di
> antaranya, `audit_log` append-only mengakumulasi baris `entity_id` tetap lintas run; hilang total
> begitu DB dibangun ulang, dan lolos bersih dijalankan sendirian/bersama `pdt.test.ts` — nol
> keterkaitan dengan modul PDT), `@cdps/core` 1311/1311, `@cdps/db` 107/107, `@cdps/api` 619/621
> (2 skip); typecheck `core`/`domain`/`api`/`web-internal` + lint `api`/`web-internal` bersih;
> `npm run build` `web-internal` sukses. **Rule 24 (pencabutan) TETAP di luar cakupan** — dicatat
> terpisah di bawah G2-02.
>
> **Status 2026-09-16 (lanjutan) — bagian laporan "kanal" (sumber GMV) DIBANGUN untuk KEDUA
> platform, TIDAK simetris (keputusan pemilik via `AskUserQuestion` — cari "kanal" di
> `docs/DECISIONS.md` untuk penjelasan lengkap).** TikTok penuh (`PdtLaporanKanal.lengkap: true`):
> Live+Video dari `pdt_fact_content` (toko+afiliasi digabung, TANPA filter `is_akun_toko` — beda
> dimensi skor LIVE), Kartu Produk & Shop Tab = sisa, penyebut persen = GMV gross basis `'net'`.
> Shopee SELALU `lengkap: false`: hanya Shopee Ads (`pdt_fact_ads`) + Affiliate
> (`pdt_fact_creator_period`) — dua dari enam sumber legacy (`report/shopee/metrik.ts`
> `computeChannels()`); voucher/chat/meta_cpas/shopee_video terdaftar sebagai modul parser
> (`PDT_MODULES`) tapi NOL penulis fakta, pekerjaan TERPISAH dari "kanal". Penyebut persen Shopee =
> GMV basis `'dibuat'` (Pesanan Dibuat, BEDA dari basis `'siap_dikirim'` KPI ringkas Rule 16). Nol
> migrasi baru (murni agregasi fakta yang sudah ada, `pdt_fact_content`/`pdt_fact_ads`/`pdt_fact_
> creator_period` semuanya sudah terisi sejak G1-09). Halaman `web-internal` menampilkan catatan
> peringatan eksplisit saat `lengkap: false`. Diverifikasi (DB lokal rebuild bersih, 250 migrasi —
> nol baru): `@cdps/core` 1318/1318, `@cdps/domain` 2697/2697 (1 skip, nol gagal), `@cdps/db`
> 107/107, `@cdps/api` 619/621 (2 skip); typecheck+lint bersih; `npm run build` `web-internal`
> sukses. **Sisa: SEMBILAN bagian laporan lain** (iklan, live, video, produk, afiliasi, tokopedia,
> ads_manager, tahap, insight) TETAP di luar cakupan.
>
> **Status 2026-09-16 (lanjutan) — bagian laporan "live" (Live Streaming) DIBANGUN, SATU bentuk
> untuk KEDUA platform (nol asimetri platform kali ini — beda "kanal").** `docs/DECISIONS.md` (cari
> "bagian laporan \"live\"") untuk perbandingan tractability lengkap empat kandidat (live/iklan/
> video/afiliasi) dan alasan pemilihan. Ringkas: `pdt_fact_content` jenis `'live'` (`tt_live`/
> `shopee_live`, keduanya sudah punya penulis fakta) — `pdt.bacaLive` (SATU query dipakai kedua
> platform, beda dari "kanal" yang butuh dua fungsi). `vv`+`gmv` terisi kedua penulis; `durasi_detik`
> (jam siaran) HANYA `tt_live` — `jam`/`gmv_per_jam` `null` PERMANEN untuk Shopee (kolom sumbernya
> kosong, bukan kekurangan cakupan). `likes`/`komentar`/`produk_dilihat`/`pengikut_baru` ADA di
> skema `pdt_fact_content` tapi TIDAK PERNAH diisi kedua penulis — SENGAJA tidak diikutkan (aturan
> rumah #7: jangan mengarang 0 dari kolom genuinely kosong). Whole-object `null` saat nol sesi live
> sama sekali (cermin dimensi skor LIVE, Rule 12) — BUKAN `sesi: 0`; halaman `web-internal`
> menyembunyikan seksi "Live Streaming" seluruhnya saat `null` (bukan menampilkan nol). Diverifikasi
> (DB lokal rebuild bersih, 251 migrasi — nol migrasi baru, murni kode): `@cdps/core` 1344/1344,
> `@cdps/domain` 2729/2729 (1 skip, nol gagal), `@cdps/db` 107/107, `@cdps/api` 636/638 (2 skip);
> typecheck+lint `api`/`web-internal` bersih; `npm run build` `web-internal` sukses. **Sisa: DELAPAN
> bagian laporan lain** (iklan, video, produk, afiliasi, tokopedia, ads_manager, tahap, insight)
> TETAP di luar cakupan — masing-masing punya keterbatasannya sendiri, dicatat di `DECISIONS.md`
> untuk rujukan sesi berikutnya.

> **Status 2026-09-16 (lanjutan) — bagian laporan "video" (Video/Konten) DIBANGUN, TikTok-only.**
> `docs/DECISIONS.md` (cari "bagian laporan \"video\"") untuk alasan lengkap. Ringkas:
> `pdt_fact_content` jenis `'video'` — `tt_video` sudah punya penulis fakta (G1-09, `vv`/`likes`/
> `dibagikan`/`klik_produk`/`gmv` terisi), TAPI `shopee_video` MASIH cuma modul parser terdaftar
> (`PDT_MODULES`) — NOL baris pernah ditulis, beda sifat dari "kanal": bukan cakupan parsial,
> genuinely KOSONG PERMANEN sampai ada yang membangun writer-nya. `pdt.bacaVideo` TETAP SATU query
> platform-agnostic (sama pola `bacaLive`) — Shopee otomatis `null` karena nol baris nyata di
> produksi, BUKAN filter platform eksplisit di kode (dibuktikan lewat tes baris mentah). SELURUH
> baris (toko+afiliasi) diikutkan TANPA filter `is_akun_toko` (cermin dimensi skor Video, beda
> dimensi skor LIVE). `komentar`/`pengikut_baru`/`produk_dilihat` ADA di skema tapi tidak pernah
> diisi `tt_video` — TIDAK diikutkan (aturan rumah #7). Whole-object `null` saat nol baris video
> (cermin Rule 12), BUKAN `total: 0`; halaman `web-internal` membedakan pesan lewat
> `laporan.platform` — Shopee catatan "belum didukung", TikTok sembunyikan seksi seluruhnya.
> Diverifikasi (DB lokal rebuild bersih, 251 migrasi — nol migrasi baru): `@cdps/core` 1349/1349,
> `@cdps/domain` 2733/2733 (1 skip, nol gagal), `@cdps/db` 107/107, `@cdps/api` 636/638 (2 skip);
> typecheck bersih `core`/`domain`/`api`/`web-internal`, lint `@cdps/api` (satu-satunya workspace
> yang digerbang CI) bersih; `npm run build` `web-internal` sukses. **Sisa: TUJUH bagian laporan
> lain** (iklan, produk, afiliasi, tokopedia, ads_manager, tahap, insight) TETAP di luar cakupan.

> **Status 2026-09-16 (lanjutan) — `tt_ads_product`/`tt_ads_live` → `pdt_fact_ads` AKHIRNYA punya
> penulis fakta, dibangun KONSERVATIF TANPA sample file asli.** `docs/DECISIONS.md` (cari
> "tt_ads_product/tt_ads_live") untuk alasan lengkap dan gap yang ditemukan. Ringkas: kedua modul
> terdaftar sbg parser (`PDT_MODULES`) sejak G1-01 tapi NOL baris pernah ditulis — root cause yang
> memblokir bagian laporan "iklan" (asimetri kebalikan "video": Shopee lengkap, TikTok nol) DAN
> "ads_manager". `ekstrakBarisTtAdsProduct`/`ekstrakBarisTtAdsLive` (`@cdps/core` `pdt/fakta.ts`)
> HANYA mengekstrak `ID Campaign`→`kampanye_id`, `Biaya`, `Pesanan SKU`, `Pendapatan kotor`→`gmv`
> (kolom skema nyata) — `roas` DITURUNKAN `gmv÷biaya` (BUKAN dibaca dari kolom `ROI` mentah
> `tt_ads_live`, cermin `report/metrik.ts` legacy yang juga mengabaikannya), `sku_id`/`content_id`
> SELALU `null` (nol lookup FK ke `pdt_sku_master`/`pdt_fact_content` — belum ada sample asli untuk
> memverifikasi format `ID produk`/`ID video`, menghindari mengulang kesalahan
> `G1-09-2BII-ADS-CPC-SKU`). `rakitInputSkorTiktok`'s dimensi `ads` (`packages/domain/src/pdt.ts`)
> NOL diubah — query itu SUDAH benar sejak ditulis sesi 34, cuma menunggu jalur data; kini otomatis
> terisi begitu klien TikTok upload file Ads Manager asli. **Nol migrasi baru.** Diverifikasi (DB
> lokal rebuild bersih, 251 migrasi): `@cdps/core` — 11 tes baru extractor; `@cdps/domain` — 5 tes
> baru `commitUploadBatch` (satu baris per kampanye, replace-on-recommit, roas diturunkan bukan ROI
> mentah, dua sumber tidak saling menimpa); typecheck bersih `core`/`domain`. **Open baru
> (belum ada tiket sebelumnya):** `G1-09-2BII-TTADS-SAMPLE` — asumsi roas-diturunkan/sku_id-null/
> konvensi Ads Manager raw=true BELUM diverifikasi terhadap sample asli TikTok Ads Manager (Product
> +Live campaigns); mudah dikoreksi begitu sample muncul (kolom sudah null-aware, nol breaking
> change struktural), tapi harus diverifikasi sebelum modul ini dianggap SELESAI seperti modul
> `pdt_fact_ads` lain.

> **Status 2026-09-16 (lanjutan) — bagian laporan "iklan" DIBANGUN untuk KEDUA platform, TETAP
> tidak simetris (beda root cause dari "kanal").** `docs/DECISIONS.md` (cari "bagian laporan
> \"iklan\" dibangun untuk KEDUA platform") untuk alasan lengkap. Ringkas: `tt_ads_product`/
> `tt_ads_live` (TikTok) dan `shopee_ads_cpc`/`search`/`live` (Shopee) semuanya sudah punya
> fact-writer — TAPI Shopee legacy py EMPAT sumber iklan asli (`ads_toko`/`ads_produk`/
> `ads_banner`/`ads_live`) dan `ads_banner` TIDAK PERNAH punya modul PDT sama sekali, sementara
> TikTok cuma py DUA sumber asli, keduanya sudah lengkap. Hasil: TikTok `lengkap: true` PERMANEN,
> Shopee `lengkap: false` PERMANEN. `bangunIklanTiktok`/`bangunIklanShopee` (`@cdps/core`
> `pdt/laporan.ts`) — dua fungsi terpisah (pola "kanal", beda dari "live"/"video" satu fungsi
> bersama) — items per sumber, `roas` per item+total DITURUNKAN `Σgmv÷Σbiaya`. Whole-object `null`
> saat nol baris iklan seluruh sumber platform ini (cermin "live"/"video", BEDA dari "kanal" yang
> selalu objek ada). `bacaIklanTiktok`/`bacaIklanShopee` (`@cdps/domain` `pdt.ts`) — `group by
> sumber`, total gmv null-aware (null HANYA bila SELURUH sumber gmv tidak diketahui, bukan bila
> satu sumber saja). Diverifikasi (DB lokal rebuild bersih, 251 migrasi — nol migrasi baru):
> `@cdps/core` 1371/1371, `@cdps/domain` 2742/2743 (1 skip, nol gagal), `@cdps/db` 107/107,
> `@cdps/api` 636/638 (2 skip); typecheck bersih `core`/`domain`/`api`/`web-internal`, lint
> `@cdps/api` bersih; `npm run build` `web-internal` sukses. **Sisa: ENAM bagian laporan lain**
> (produk, afiliasi, tokopedia, ads_manager, tahap, insight) TETAP di luar cakupan — `G1-09-2BII-
> TTADS-SAMPLE` (di atas) TETAP terbuka, tidak tersentuh sesi ini.

> **Status 2026-09-16 (lanjutan) — bagian laporan "afiliasi" DIBANGUN sebagai RINGKASAN saja untuk
> KEDUA platform, BUKAN daftar per-kreator.** `docs/DECISIONS.md` (cari "bagian laporan \"afiliasi\"
> dibangun sebagai RINGKASAN") untuk alasan lengkap. Ringkas: `pdt_fact_creator_period` (migrasi
> `20261011010000` §5e, dibaca lengkap) TIDAK PERNAH punya kolom `refund`/`komisi`/`roi_komisi` yang
> dibawa `KreatorRec`/`AffiliateReport` mesin lama, dan mesin lama juga menampilkan daftar top-15
> kreator per nama — di luar cakupan RINGKASAN yang dipilih pemilik. `PdtLaporanAfiliasi`/
> `bangunLaporanAfiliasi` (`@cdps/core` `pdt/laporan.ts`) — SATU fungsi/bentuk untuk kedua platform
> (pola "live"/"video", nol `lengkap` flag), `bacaAfiliasi` (`@cdps/domain` `pdt.ts`) SATU query
> platform-agnostic: `totalKreator`/`produktif` (cermin `coalesce(gmv,0)>0`)/`gmv`/`pesanan`/`aov`
> (DITURUNKAN Σgmv÷Σpesanan, bukan kolom mentah)/`jumlahLive`/`jumlahVideo` — dua field terakhir
> SELALU `null` untuk Shopee (`shopee_ams_afiliasi` tidak pernah menulisnya). `ctor` SENGAJA tidak
> diagregasi (nol preseden). Whole-object `null` saat nol baris kreator (cermin Rule 12). Diverifikasi
> (DB lokal rebuild bersih, 251 migrasi — nol migrasi baru): `@cdps/core` 1377/1377, `@cdps/domain`
> 2746/2747 (1 skip, nol gagal), `@cdps/db` 107/107, `@cdps/api` 636/638 (2 skip); typecheck bersih
> `core`/`domain`/`api`/`web-internal`, lint `@cdps/api` bersih; `npm run build`+test `web-internal`
> sukses. **Sisa: LIMA bagian laporan lain** (produk, tokopedia, ads_manager, tahap, insight) TETAP
> di luar cakupan — `G1-09-2BII-TTADS-SAMPLE` (di atas) TETAP terbuka, tidak tersentuh sesi ini.

> **Status 2026-09-16 (lanjutan) — bagian laporan "tahap" (buyer-journey) DIBANGUN TikTok-ONLY, Shopee
> `tahap: null` PERMANEN.** `docs/DECISIONS.md` (cari "bagian laporan \"tahap\" (buyer-journey)
> dibangun TikTok-ONLY") untuk alasan lengkap (dua ronde `AskUserQuestion`). Ringkas: riset awal
> menemukan section ini BUKAN reprojection murni — rung "Impresi" butuh `pdt_fact_sku_period.impresi`
> (grain PER SKU, bukan shop-level, TIDAK dijumlah — kelas kesalahan sama `G1-09-2BII-ADS-CPC-SKU`),
> blok Consideration/Conversion butuh hitungan baru ("kreator posting", "cpa"). Temuan KEDUA (sebelum
> kode ditulis): `report/shopee/insight.ts:146-151` eksplisit Shopee TIDAK PERNAH punya konsep
> buyer-journey sama sekali (beda root cause dari "video" — bukan sekadar writer belum dibangun).
> `PdtLaporanTahap`/`bangunLaporanTahap` (`@cdps/core` `pdt/laporan.ts`) menerima kpi/iklan/afiliasi/
> video yang SUDAH dibangun (nol query ulang) plus EMPAT input baru dari `pdt.bacaTahapTiktok`:
> `tahap_fokus` (`client_platforms`, kolom sama mesin lama, nol migrasi), `klik`
> (`pdt_fact_shop_daily.produk_diklik` basis `net`), `cpaInput` (`pdt_fact_ads.pesanan_sku` sumber
> `tt_ads_*`, query terpisah dari `bacaIklanTiktok`), `affPosting` (hitungan baru `pdt_fact_creator_
> period` ber-`jumlah_live>0 OR jumlah_video>0`). `flag`/`band` pewarnaan SENGAJA tidak diikutkan v1
> (keputusan desain, AM tetap bisa lihat warna dari `skor.dimensi`). Rung "Impresi"/"Add to Cart"
> PERMANEN `null` dengan `catatan` eksplisit (kolom genuinely tidak ada / butuh `ads_manager`).
> Whole-object `null` saat `kpi` seluruhnya `null`. Diverifikasi (DB lokal rebuild bersih, 252 migrasi
> — nol migrasi PDT baru): `@cdps/core` 1386/1386, `@cdps/domain` 2750/2751 (1 skip, nol gagal),
> `@cdps/db` 107/107, `@cdps/api` 636/638 (2 skip); typecheck bersih `core`/`domain`/`api`/
> `web-internal`, lint `@cdps/api` bersih; `npm run build`+test `web-internal` sukses. **Sisa: EMPAT
> bagian laporan lain** (produk, tokopedia, ads_manager, insight) TETAP di luar cakupan —
> `G1-09-2BII-TTADS-SAMPLE` (di atas) TETAP terbuka, tidak tersentuh sesi ini.

> **Status 2026-09-16 (lanjutan) — bagian laporan "insight" (narasi+rekomendasi) DIBANGUN KEDUA
> platform SATU bentuk, AM menyunting di layar pratinjau (BUKAN state machine draft/publikasi baru).**
> `docs/DECISIONS.md` (cari "bagian laporan \"insight\" (narasi+rekomendasi) dibangun KEDUA platform")
> untuk alasan lengkap (DUA keputusan `AskUserQuestion` terpisah). Ringkas: riset (subagent Explore)
> menemukan mesin lama punya PULUHAN aturan rekomendasi ber-ambang PER METRIK yang membaca bagian PDT
> belum punya (`kuadran`, `meta_cpas`, dll) — port penuh tanpa verifikasi adalah menebak; dan
> penyimpanannya (`client_report_insight`/`client_report_publikasi`, append-only revisi + status
> draft/terbit dipaku) ada KARENA client portal terus membaca `client_reports` — PDT tidak punya
> client portal sama sekali, jadi replika penuh berarti mengubah Rule 22 (PDT-21 "beku HANYA saat
> dikirim") jadi dua tahap, deviasi PRD baru. Keputusan final: `PdtLaporanInsight`/
> `bangunLaporanInsight` (`@cdps/core` `pdt/laporan.ts`) NOL query fakta baru — dirangkai dari
> kpi/kanal/iklan/live/video/afiliasi/tahap yang SUDAH dibangun, plus `skor.dimensi` untuk rekomendasi
> (`nilai < SKOR_PERHATIAN_MIN` → tinggi, `< SKOR_SEHAT_MIN` → sedang — ambang yang SUDAH dipakai
> produksi, bukan ambang baru per metrik). TikTok `indikator` memakai `PdtBenchmarkTiktok` yang SAMA
> dipakai `computeSkorTiktok` (`hitungSkorTiktok` sekarang juga mengembalikan `bench`, additive); Shopee
> tidak punya bench serupa (ambang skornya hardcode) jadi `indikator` Shopee HANYA skor total. `insight`
> TIDAK PERNAH `null`. Penyuntingan teks AM (kalau ada) adalah tiket TERPISAH di layar pratinjau
> sebelum kirim — wiring override ke `kirimLaporanPdt` BELUM dibangun, dicatat di sini sebagai tiket
> baru. Nol tabel/kolom/migrasi baru. Diverifikasi (DB lokal rebuild bersih, 253 migrasi — nol migrasi
> PDT baru): `@cdps/core` 1394/1394 (naik dari 1386), `@cdps/domain` 2750/2751 (1 skip, nol gagal),
> `@cdps/db` 107/107, `@cdps/api` 636/638 (2 skip); typecheck bersih `core`/`domain`/`api`/
> `web-internal`, lint `@cdps/api` bersih; `next build`+test `web-internal` sukses. **Sisa: TIGA
> bagian laporan lain** (produk, tokopedia, ads_manager) TETAP di luar cakupan — semuanya hard-blocked
> (butuh fact-writer baru sekelas G1-09), bukan keputusan scope. **Tiket baru: `G2-01-INSIGHT-EDIT`** —
> wiring override teks insight AM ke `kirimLaporanPdt` (Flow B langkah 4) + kotak edit di layar
> pratinjau FE sebelum tombol "Kirim ke Klien", supaya AM bisa memperbaiki kalimat sebelum klien
> membacanya via WA/export, TANPA mengubah Rule 22 (`kirimLaporanPdt` tetap satu aksi atomik).
> `G1-09-2BII-TTADS-SAMPLE` (di atas) TETAP terbuka, tidak tersentuh sesi ini.

> **Status 2026-09-16 (lanjutan) — `G2-01-INSIGHT-EDIT` DITUTUP: AM sekarang bisa menyunting narasi
> "insight" di layar pratinjau, divalidasi sebelum menggantikan insight mesin pada payload beku.**
> `docs/DECISIONS.md` (cari "G2-01-INSIGHT-EDIT") untuk rincian lengkap. Ringkas: `packages/core/src/
> pdt/insight-edit.ts` (BARU) — `normalizePdtInsightDraft`, batas karakter/daftar + pesan BI DISALIN
> persis `report/insight-edit.ts` (fitur identik, sudah disetujui pemilik), MINUS narasi tahap (tahap
> PDT sudah data terstruktur). `kirimLaporanPdt` dapat parameter opsional `insightDraft` (ke-6, append —
> nol call site lama berubah); gagal validasi ⇒ `pdt.ValidationError` SEBELUM transaksi dibuka, nol
> baris ditulis. `POST .../laporan/kirim` menerima kunci `insight` opsional (`toPdtInsightDraft` di
> `wire.ts`, pass-through — satu-satunya pengecualian house rule wire↔domain, gerbang sungguhannya di
> core). FE: editor baru (state lokal `insightDraft`, nol persistensi) dengan `PoinEditor`/`RekEditor`/
> `IndEditor` disalin+disederhanakan dari `InsightEditor.tsx` mesin lama. Nol tabel/kolom/migrasi baru.
> Diverifikasi (DB lokal rebuild bersih, 253 migrasi — nol migrasi baru): `@cdps/core` 1408/1408 (naik
> dari 1394), `@cdps/domain` 2754/2755 (1 skip, naik dari 2750), `@cdps/db` 107/107, `@cdps/api`
> 638/640 (2 skip, naik dari 636); typecheck bersih `core`/`domain`/`api`/`web-internal`, lint
> `@cdps/api` bersih; `next build`+test `web-internal` sukses. **Sisa: TIGA bagian laporan lain**
> (produk, tokopedia, ads_manager) TETAP di luar cakupan — semuanya hard-blocked (butuh fact-writer
> baru sekelas G1-09). `G1-09-2BII-TTADS-SAMPLE` (di atas) TETAP terbuka, tidak tersentuh sesi ini.

> **Status 2026-09-16 (lanjutan) — `G1-09-2BII-TTADS-SAMPLE` DITUTUP: sample ekspor asli TikTok Ads
> Manager (Avitaskin, Juli 2026) diterima dari pemilik, `tt_ads_product`/`tt_ads_live` diverifikasi.**
> `docs/DECISIONS.md` (cari "G1-09-2BII-TTADS-SAMPLE") untuk rincian lengkap. Ringkas: sample
> "creative data for product campaigns" (2093 baris) MEMBUKTIKAN seluruh asumsi konservatif sesi
> sebelumnya BENAR — nama kolom `ID Campaign` persis, `Biaya`/`Pendapatan kotor` STRING desimal-titik
> tanpa pemisah ribuan (konvensi `parsePdtAngka(v, true)` sudah tepat) — DAN menemukan dua kolom
> funnel yang selalu terisi (`Impresi iklan produk`/`Jumlah klik iklan produk`, 100% baris), sekarang
> diekstrak jadi `pdt_fact_ads.tayangan`/`klik` (sama pola `shopee_ads_cpc`). Sample "livestream data
> for live campaigns" (HEADER saja, nol baris — toko ini nol kampanye LIVE Juli 2026) menemukan
> **bug laten nyata**: `tt_ads_live.kolomDipanen` mendaftar `'ROI'` sebagai kolom WAJIB
> (`validasiKolomWajib` memeriksa SELURUH `kolomDipanen`, bukan cuma `tandaTanganKolom.must` —
> ditemukan lewat kegagalan tes domain saat kolom itu diperluas), padahal nama kolom asli adalah
> `'ROI (Toko saat ini)'` — file live-campaign nyata APA PUN akan gagal parse total begitu ada baris
> data (kolom itu toh tidak pernah dibaca, `roas` diturunkan gmv÷biaya). `ROI` DIHAPUS dari
> `kolomDipanen`, `Tayangan LIVE` (kolom nyata, funnel) ditambahkan sebagai `tayangan`. `kolomDipanen`
> **BUKAN** dokumentasi "semua kolom nyata" (godaan awal sesi ini, keliru — sempat menambah SELURUH
> 26/19 kolom asli lalu ditolak `validasiKolomWajib` untuk fixture manapun yang tidak membawa semua)
> — HANYA kolom yang benar-benar diekstrak yang boleh masuk, sisanya tetap `kolomBaru` informational
> (Rule 8), persis preseden `shopee_ads_cpc` (`docs/DECISIONS.md` 2026-09-14 modul KEENAM). Migrasi
> BARU (`20261107010000`, HANYA `UPDATE pdt_parser_modul.kolom_dipanen`, nol tabel/kolom) menjaga
> registry TS≡DB sinkron (`pdt.registry.test.ts`), sama pola migrasi `shopee_ads_cpc`
> (`20261019010000`). **Bukan `ads_manager`** — sample ini mengonfirmasi/melengkapi `tt_ads_product`/
> `tt_ads_live` (bagian laporan "iklan", SUDAH `lengkap: true`), BUKAN bagian laporan `ads_manager`
> yang masih di luar cakupan: `report/metrik.ts`/`report/detect.ts` legacy mengonfirmasi `ads_manager`
> ("TikTok Ads Manager — Brand & Upper Funnel") adalah EMPAT jenis ekspor TERPISAH
> (`ttam_consideration`/`ttam_follows`/`ttam_showcase`/`ttam_videoviews` — kolom `New consideration
> size`/`Paid follows`/kolom funnel shop/`Video views`+`CPM`), NOL modul PDT untuk keempatnya sampai
> hari ini (dikonfirmasi eksplisit docblock `PdtLaporanTahap`: "`ttam`/TikTok Ads Manager belum
> punya modul PDT sama sekali"). Diverifikasi (DB lokal rebuild bersih, 257 migrasi — SATU migrasi
> baru, seed-only): `@cdps/core` 1433/1433, `@cdps/domain` 2774/2775 (1 skip, nol gagal — satu
> kegagalan `client.test.ts` yang sempat muncul di SATU full-suite run adalah flake test-isolation
> pra-ada tak terkait, lolos bersih saat dijalankan sendiri MAUPUN di full-suite run berikutnya),
> `@cdps/db` 107/107 (`pdt.registry.test.ts` TS≡DB kembali sinkron),
> `@cdps/api` 638/640 (2 skip); typecheck bersih `core`/`domain`/`api`. **Sisa: TIGA bagian laporan
> lain** (produk, tokopedia, ads_manager) TETAP di luar cakupan — `ads_manager` sekarang punya
> deskripsi CONCRETE (4 jenis ekspor di atas) tapi NOL sample, ditanyakan ke pemilik terpisah dari
> status ini (lihat `docs/DECISIONS.md`).

> **Status 2026-09-16 (lanjutan) — bagian laporan "produk" (Portfolio Produk/kuadran) DIBANGUN,
> TikTok-ONLY, keputusan pemilik via `AskUserQuestion`.** `docs/DECISIONS.md` (cari
> "G2-01-KUADRAN-SKU (produk)") untuk rincian lengkap. Ringkas: setelah `ads_manager` (backlog)
> di-skip pemilik (nol sample 4-jenis-ekspor, dicatat gap di atas) dan tokopedia PERMANEN manual,
> "produk" adalah SATU-SATUNYA sisa bagian laporan yang tidak hard-blocked sample — datanya
> (`pdt_fact_sku_period` + kolom `kuadran`, `G2-01-KUADRAN-SKU` langkah 2) sudah ada, TAPI tabel itu
> tidak pernah menyimpan nama produk (`sku_id` selalu `null` untuk TikTok, nol join ke
> `pdt_sku_master`) — tanpa itu v1 cuma bisa RINGKASAN jumlah per kuadran, AM tidak tahu SKU MANA
> yang perlu ditindak. Ditanyakan ke pemilik: tambah capture `nama_produk` (disalin LANGSUNG dari
> kolom `'Nama'` `tt_product_analytics`, sudah terverifikasi ada di whitelist sejak G1-01, BUKAN
> lookup FK — sama pola `pdt_fact_ads.platform_product_id`) vs ringkasan-agregat-saja vs tunda.
> Pemilik memilih tambah capture (rekomendasi). Implementasi: migrasi `20261108010000` menambah
> `pdt_fact_sku_period.nama_produk varchar(255) NULL` (TAMPILAN UI SAJA, Rule 20, nol tabel baru);
> `ekstrakBarisTtProductAnalytics` (`@cdps/core` `pdt/fakta.ts`) sekarang memetakan `'Nama'` (trimmed,
> kosong ⇒ `null`); writer `tt_product_analytics` → `pdt_fact_sku_period` (`@cdps/domain` `pdt.ts`)
> menulis kolom baru. `PdtLaporanProduk`/`bangunLaporanProduk` (`@cdps/core` `pdt/laporan.ts`) —
> mode BENCHMARK SAJA (keputusan desain sudah diambil sebelumnya, bukan baru di sini): `distribusi`
> (jumlah+Σgmv per KEENAM kuadran) + `topAksi` (HANYA bintang/bocor_traffic/hidden_gem, diurutkan
> GMV desc, dipotong 12 — angka SAMA mesin lama `report/render.ts` `seksiProduk`, bukan ambang baru).
> `bacaProdukTiktok` (`@cdps/domain` `pdt.ts`, fungsi privat sama pola `bacaTahapTiktok`) HARUS
> dipanggil SETELAH `hitungSkorTiktok` (yang menulis kolom `kuadran` via
> `klasifikasiUlangKuadranSkuTiktok`) — `rakitLaporanTiktok` membacanya SEBAGAI langkah SEQUENTIAL
> setelah `Promise.all`, bukan di dalamnya (race kalau paralel). Shopee `produk: null` PERMANEN —
> methodology kuadran Shopee beda total dari TikTok, belum ada modul PDT sumber data (sama gap
> "tahap"). Wire: `PdtLaporanProdukWire`/`PdtLaporanProdukItemWire`/`PdtLaporanProdukDistribusiWire`
> (`apps/api/src/lib/wire.ts`) + FE `PdtLaporanProduk`/`PdtLaporanProdukItem`/
> `PdtLaporanProdukDistribusi` (`web-internal/src/lib/pdt.ts`, `shape-parity.test.ts` diperbarui) +
> seksi "Portfolio Produk" baru di halaman laporan (`web-internal`, tabel Top Produk by GMV + tile
> distribusi kuadran, label BI SAMA `report/render.ts` `KUADRAN_META`). Diverifikasi (DB lokal
> rebuild bersih, 258 migrasi — SATU migrasi baru, satu kolom NULLABLE): `@cdps/core` 1442/1442
> (naik dari 1433), `@cdps/domain` 2777/2778 (1 skip, nol gagal — satu kegagalan `client.test.ts`
> yang sempat muncul di SATU full-suite run adalah flake test-isolation pra-ada tak terkait, lolos
> bersih saat dijalankan sendiri), `@cdps/db` 107/107, `@cdps/api` 638/640 (2 skip); typecheck bersih
> `core`/`domain`/`api`/`web-internal`, lint `@cdps/api` bersih, `next build` `web-internal` sukses.
> **Sisa: DUA bagian laporan lain** (tokopedia, ads_manager) TETAP di luar cakupan — tokopedia
> PERMANEN manual (PDT-22), ads_manager menunggu sample 4-jenis-ekspor dari pemilik.

### G2-02 · Benchmark UI admin (Director)
- Ganti versi ⇒ seluruh laporan **yang belum dikirim** otomatis ikut versi baru; yang **sudah
  dikirim** tetap memakai versi saat pengiriman (Rule 23). **Nol permintaan upload ulang ke AM.**
- Mengubah ambang **tidak boleh lagi** butuh migrasi SQL + deploy (Rule 25).
- Gate: `canKelolaBenchmark(actor)` = **Director saja** (preseden `productexchange.canKelolaPolicy`).

> **Status 2026-09-15 (sesi 34, lanjutan) — skema + seed versi 1 TikTok DITUTUP, UI admin BELUM.**
> `pdt_benchmark` berversi per platform + `bacaBenchmarkAktifTiktok` (baca versi aktif tertinggi)
> sudah ada — lihat status G2-01 di atas untuk rincian lengkap. Rule 25 ("mengubah ambang tidak
> boleh lagi butuh migrasi+deploy") **belum** terpenuhi: menambah versi baru hari ini masih lewat
> migrasi SQL (sama seperti seed versi 1), belum ada route/UI Director untuk INSERT baris baru
> langsung. Itu pekerjaan tersisa G2-02.

> **Status 2026-09-16 — G2-02 DITUTUP: UI admin kalibrasi `pdt_benchmark` dibangun, Rule 25
> TERPENUHI.** `docs/DECISIONS.md` (cari "G2-02 DITUTUP") untuk rincian lengkap. Ringkas: preseden
> HURUF PER HURUF `productexchange.createEligibilityPolicy`/`listEligibilityPolicy` +
> `/px/eligibility-policy` (append-only, `aktif` tidak pernah dibalik, versi = counter GLOBAL).
> `pdt.listBenchmarkVersi`/`pdt.tambahVersiBenchmark` (`packages/domain/src/pdt.ts`) — TikTok SAJA
> (platform lain ditolak eksplisit; **koreksi 2026-09-17 sesi 41**: Shopee SEKARANG memakai
> `pdt_benchmark` — mesin verdict G4-03 Tahap 1 membaca `platform='shopee'` versi 3 — kalimat
> "Shopee tidak memakai pdt_benchmark" di baris ini sudah tidak benar; yang benar ADMIN KALIBRASI
> Shopee lewat form ini belum dibangun, hanya lewat migrasi seed), memvalidasi PERSIS
> sepuluh kunci `PdtBenchmarkTiktok`+`PdtBenchmarkKuadranTiktok`. Route baru
> `GET/POST /api/v1/account/pdt/benchmark` + halaman Director-only `/pdt/benchmark`
> (`web-internal`, prefill dari versi aktif). Uji DoD eksplisit (kirim laporan versi lama → naikkan
> kalibrasi → laporan belum-terkirim ikut versi baru, kiriman lama tetap versi lama) — Rule 23+25
> dibuktikan bersama satu tes. Diverifikasi: `@cdps/core` 1442/1442, `@cdps/domain` 2784/2785
> (1 skip, nol gagal), `@cdps/db` 107/107, `@cdps/api` 638/640 (2 skip); typecheck+lint bersih,
> `next build` `web-internal` sukses. **Sisa tersisa G2-02:** revoke mechanism `pdt_laporan_kiriman`
> (Rule 24) — dicatat terpisah, di luar cakupan DoD "UI admin kalibrasi" di atas.

**DoD:** mengubah ambang lewat UI menggeser skor laporan belum-terkirim dan **tidak** menggeser
yang sudah terkirim, dibuktikan satu tes. **✅ TERPENUHI** (lihat status 2026-09-16 di atas).

---

## 3. G3 — Prefill (PDT-18)

> Mematikan: **AM Baseline (Riset Awal + Video Factory)** — termasuk iframe
> `web-internal/public/tools/video-factory.html`.

**Permukaan sebenarnya hari ini jauh lebih sempit dari yang PRD sangka.** Menurut
`DECISIONS.md` 2026-08-20, yang terwarisi dari Riset Awal ke Section B **hanya**: B-0.6
(provenance), B-0.7 (periode), dan B-1 (GMV + jumlah pesanan per bulan). Selebihnya —
% batal, belanja iklan, ROAS, ACOS per bulan, dan **seluruh B-2…B-9** — masih manual.
Itulah ruang ekspansi terbesar PDT.

- Field yang punya sumber di fakta **wajib** terisi otomatis dan **read-only**, dengan tautan ke
  batch sumbernya (Rule 33). AM tidak boleh diminta "memeriksa satu per satu" field yang sistem
  sudah tahu.
- Field tanpa sumber tetap manual, **ditandai jelas sebagai input manusia** (Rule 34).
- **Riwayat GMV 6 bulan tidak pernah diketik** (hari ini sampai **24 sel** manual) — dihitung dari
  `pdt_fact_shop_daily` batch-batch sebelumnya (Rule 35).
- **Jalur koreksi Riset Awal** (Rule 36): submit kedua membuat batch baru dengan
  `menggantikan_batch_id`; batch lama ditandai `digantikan`, **bukan dihapus**. Salah upload
  sekali tidak boleh mengunci skor klien selamanya.

⚠️ **Dua pagar yang sudah ada dan wajib dihormati:**
1. **CHECK Rule 5 `strategi_channel`** (`20260806064000_m6a_strategi.sql:282-296`): bila ada angka
   baseline terisi, maka `periode_baseline_bulan` (1–6) **DAN** `sumber_data` **DAN**
   `tanggal_ambil_data` **DAN** `lampiran` wajib non-kosong; `periode_baseline_bulan < 3`
   menuntut `alasan_periode_pendek`. Prefill wajib memenuhi ini, bukan menabraknya.
2. `mergeBaselinePrefill` (`web-internal/src/lib/strategi-baseline-inherit.ts`) **hanya mengisi
   yang kosong, tidak pernah menimpa**. Pertahankan.

⛔ **`strategi.ts` (7.763 baris) tidak disentuh** secara luas (PDT-18) — baca ini sebagai "jangan
refactor besar-besaran", bukan "jangan sentuh sama sekali": `getBaselinePrefill`/
`getStrategiPrefill` adalah titik integrasi yang MEMANG ditunjuk pagar #2 di atas untuk diperluas
(persis pola G4-02 yang menambah field ke `strategi.ts` secara bedah, bukan menulis ulang berkas).
Yang dilarang adalah menyebar perubahan ke Section C–I yang tidak relevan.

> ⚠️ **Status 2026-09-17 (sesi 35) — dipecah jadi tiket bernomor (di bawah), BELUM diimplementasikan
> apa pun.** Backlog-grooming murni (nol kode, nol migrasi) — pemetaan field→tabel di bawah
> diverifikasi ke `CREATE TABLE` sungguhan (`supabase/migrations/20261011010000_g1_01_pdt_tables.sql`
> + `20261106010000_g2_01_shopee_kesehatan_writer.sql`), bukan ditebak. **Satu gap ditemukan saat
> memetakan**: `chatResponseRatePersen`/`chatResponseMenit`/`poinPenalti` Section B — `poinPenalti`
> SUDAH punya fakta (`pdt_fact_kesehatan_penalti.poin`, G2-01), tapi **chat response rate/menit
> belum punya tabel fakta apa pun** (modul parser `chat_search_live` terdeteksi sejak G1-09 sub-2b-ii,
> tapi nol writer — pola yang SAMA seperti `pdt_fact_kesehatan_penalti` sebelum G2-01 menutupnya).
> G3-02 di bawah mencatat ini sebagai prasyaratnya sendiri, bukan tebakan skema.

### G3-01 · Pembaca fakta bersama per `client_platform_id` + periode
Satu modul baru (`packages/domain/src/pdt-prefill.ts` atau perluasan `pdt.ts` — bukan `strategi.ts`)
yang membungkus query agregasi bulanan atas `pdt_fact_shop_daily`/`pdt_fact_sku_period`/
`pdt_fact_content`/`pdt_fact_creator_period`/`pdt_fact_ads`/`pdt_fact_kesehatan_penalti`, dipakai
ulang oleh G3-02…G3-06 (satu jalur baca, bukan lima query ad-hoc). Mengembalikan, per field,
nilai + `batch_id` sumbernya (Rule 33 "tautan ke batch sumbernya") + `parser_versi`.

**Status 2026-09-17 (sesi 36) — DITUTUP.** Modul baru `packages/domain/src/pdt-prefill.ts`
(diekspor `pdtPrefill` di barrel domain), NOL migrasi (murni pembaca atas skema G1-01/G2-01 yang
sudah ada). Bentuk balik SENGAJA tidak seragam per tabel, digrounding ke granularitas asli tiap
tabel (bukan dipaksa satu bentuk):
- `bacaFaktaShopDaily` — SATU-SATUNYA yang mengagregasi (tabel berbutir harian): jumlah bulanan
  null-aware per kolom (`count(kolom)=0` ⇒ `null`, bukan 0, pola sama `bacaLive`/`bacaVideo` di
  `pdt.ts`), `basis` WAJIB eksplisit (Rule 15/16), dan `sumberBatch` adalah DAFTAR distinct
  `(batchId, parserVersi)` — bukan satu "batch kanonik" ditebak (Rule 1 membuat satu batch/periode
  jadi kasus normal, tapi jalur koreksi G3-08/Rule 36 bisa membuatnya tidak selalu tunggal; pembaca
  menampilkan apa adanya daripada menyembunyikan campuran).
- `bacaFaktaSkuPeriode`/`bacaFaktaContent`/`bacaFaktaCreatorPeriode`/`bacaFaktaAds`/
  `bacaFaktaKesehatanPenalti` — kelimanya SUDAH berbutir bulanan di skema aslinya (kunci unik
  masing-masing sudah menyertakan `periode`), jadi mengembalikan DAFTAR baris apa adanya (batch_id/
  parser_versi asli per baris) — penjumlahan/derivasi metrik (distribusi kuadran, jumlah video,
  weighted ROAS, dst.) sengaja diserahkan ke G3-03…G3-06 masing-masing, bukan ditebak di sini.
- **Temuan sampingan dipatch di jalan**: draf awal `bacaFaktaSkuPeriode` men-join `pdt_sku_master`
  untuk scoping `client_platform_id` — SALAH, migrasi `20261025010000` (G1-09-2BII-ADS-CPC-SKU)
  sudah mendenormalisasi `client_platform_id`/`platform_product_id` LANGSUNG ke
  `pdt_fact_sku_period` justru supaya baris level-produk-induk (`sku_id IS NULL`, mis.
  `tt_product_analytics`) tetap terjangkau tanpa join lewat `sku_id` — join itu akan diam-diam
  membuang baris itu (kelas bug RLS yang SAMA yang migrasi itu tutup, kali ini di jalur baca).
  Diperbaiki sebelum commit: query langsung ke `pdt_fact_sku_period.client_platform_id`, `skuId`
  nullable, `platformProductId`/`namaProduk` (tampilan UI saja, Rule 20) ditambah ke bentuk balik.
- Test DB nyata (`pdt-prefill.test.ts`, 8 kasus) meliputi: agregasi lintas hari + null-aware,
  isolasi basis (Rule 15/16), nol-baris ⇒ `null`, baris level-SKU vs level-produk-induk,
  filter `isAkunToko`/`sumber` opsional, urutan `poin desc` kesehatan toko. Full suite domain
  2817/2818 (1 skip, bukan regresi) + typecheck seluruh paket + `web-internal` bersih.

### G3-02 · Autofill B-0.6/B-0.7/B-1 + kesehatan toko

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — pemilik memilih opsi (B): periode PDT yang diikat Section B
> DIDEKLARASIKAN AM SENDIRI lewat field baru, cermin `periode_baseline_bulan` (bukan otomatis
> "batch verified terbaru" [opsi A], bukan "periode skor interview" [opsi C]). Butuh kolom baru +
> UI pemilih periode di layar Strategi Section B (deklarasi kebijakan AM, bukan sekadar ganti
> sumber baca). Rincian lengkap `docs/DECISIONS.md` 2026-09-17 ("G3-REFERENCE-PERIODE DIKETOK").
> **Sama berlaku untuk G3-03…G3-06** (seluruhnya field snapshot-satu-periode) — **G3-01 (sudah
> tutup) dan G3-07 (definisinya sendiri "6 batch PDT terbaru", tidak butuh `periodeReferensi`)
> TIDAK terpengaruh**. **Boleh mulai coding G3-02…G3-06** atas dasar opsi (B).

- B-0.6 (provenance)/B-0.7 (periode)/B-1 (GMV+pesanan per bulan) — **sudah** terwarisi hari ini
  dari `riset_awal_analisa.payload` (`DECISIONS.md` 2026-08-20); tiket ini mengganti SUMBERNYA ke
  `pdt_fact_shop_daily` (basis sesuai Rule 15/16 — TikTok `net`, Shopee tiga basis terpisah,
  **tidak pernah dijumlah**) lewat G3-01, bukan payload Riset Awal.
- `refundRatePersen` ← `pdt_fact_shop_daily.refund / gmv`.
- `pengunjungPerBulan`/`conversionRatePersen` ← `pdt_fact_shop_daily.pengunjung`/`cr`.
- `poinPenalti` ← `pdt_fact_kesehatan_penalti.poin` (Σ periode, sudah ada sejak G2-01).
- ✅ **`G3-02a` DITUTUP (2026-09-18)** — `chatResponseRatePersen`/`chatResponseMenit` ← tabel
  fakta baru `pdt_fact_layanan_chat` (`shopee_chat` writer, pola sama
  `20261106010000_g2_01_shopee_kesehatan_writer.sql`). Rincian lengkap di bawah blok DITUTUP
  G3-02.

**Status 2026-09-17 (sesi 39) — DITUTUP.** Migrasi `20261112010000_g3_02_periode_referensi_pdt.sql`
menambah `strategi_channel.periode_referensi_pdt` (date, awal bulan, nullable — CHECK
`ck_strch_periode_referensi_pdt_awal_bulan`), dieksekusi ke live `CDPS SG` via `apply_migration`.
`ChannelInput`/`StrategiChannel`/`ChannelBaselineSuggestion` (`strategi.ts`) dan `wire.ts` dapat
field ini penuh (write + read + suggestion), thread lewat `saveChannels` (insert + validasi shape
`validateChannel`, awal-bulan-saja) dan `copyChildren` (revisi mewarisi deklarasi lama).
`getBaselinePrefill` menghitung `periodeReferensiPdtSaran` (deklarasi tersimpan di
`strategi_channel` MENANG mutlak bila ada; jatuh ke batch `verified` PALING BARU sebagai saran
default hanya bila belum pernah dideklarasikan — opsi (B) persis, BUKAN opsi (A)) +
`periodeReferensiPdtOpsi` (seluruh periode verified tersedia, untuk dropdown AM, bukan tebakan
bebas). `refundRatePersen` = `refund/gmv×100`, `pengunjungPerBulan` = `pengunjung` mentah,
`conversionRatePersen` = `pesanan/pengunjung×100` (BUKAN kolom `cr` — itu rasio harian yang tidak
bisa dijumlah, Rule 7) — ketiganya berlaku KEDUA platform (basis `net` TikTok/`siap_dikirim`
Shopee, sama seperti G3-07). `poinPenalti` = Σ `pdt_fact_kesehatan_penalti.poin` periode itu,
Shopee-only (nol writer TikTok, sama batasan `chatResponseRatePersen`/`chatResponseMenit` yang
TETAP payload-only). Setiap field jatuh ke payload Riset Awal lama bila PDT mengembalikan `null`
(nol data periode itu) — strangler coexistence persis G3-07, nol angka yang diam-diam salah.
UI: `web-internal/src/components/strategi/SectionB.tsx` dapat dropdown "Periode acuan PDT
(B-0.7a)" (opsi dari `periode_referensi_pdt_opsi`, placeholder dari saran) di bawah blok B-0.7 —
TIDAK auto-terapkan seperti `periode_baseline_bulan` (AM boleh sengaja pilih bulan lampau). Dua
test DB nyata baru di `strategi.test.ts` (default-ke-terbaru + deklarasi-menang-atas-terbaru,
termasuk poinPenalti Shopee) — full suite domain 2830/2831 (1 skip, bukan regresi; dua kegagalan
`admin.test.ts`/`client.test.ts` yang sempat muncul terbukti flakiness lintas-run tanpa
`db-rebuild` di antaranya, bukan regresi — hilang total setelah DB dibangun ulang bersih), api/
core/db package suites, dan `web-internal` (test + build) semuanya hijau. **G3-03..G3-06 sekarang
punya jalur `periodeReferensiPdtSaran` siap pakai — sub-tiket berikutnya tinggal memanggil
`pdt-prefill.ts` dengan periode itu, pola identik ticket ini.**

**Status 2026-09-18 (sesi 42) — `G3-02a` DITUTUP: `shopee_chat` → `pdt_fact_layanan_chat`.**
Modul `shopee_chat` ("Performa Chat", sheet "Kriteria Utama") terdaftar+terdeteksi sejak G1-02
tapi nol penulis fakta sampai tiket ini (`docs/DECISIONS.md` `G4-03-KATALOG-KESIAPAN` sudah
mencatatnya sebagai gap #2, dan G3-02 mencatatnya sebagai prasyarat belum terpenuhi). Migrasi
`20261115010000_g3_02a_shopee_chat_writer.sql` menambah `pdt_fact_layanan_chat` (satu baris
ringkasan per unggahan, replace-on-recommit — pola sama `pdt_fact_kesehatan_penalti`, nol
identitas natural per-baris di sumber). `ekstrakBarisLayananChatShopee` (`@cdps/core`
`pdt/fakta.ts`) membaca `Pengunjung`/`Jumlah Chat`/`Chat Dibalas`/`Waktu Respon Rata-rata`/
`CSAT %`/`Total Pesanan`/`Penjualan (IDR)`/`Tingkat Konversi (Chat Dibalas)` — format angka
Seller Center (BUKAN `raw=true` Ads Manager, modul ini bukan ekspor AMS). Dipanggil
`commitUploadBatch`+`reparsePdtBatch` (pola sama sembilan writer lain). `pdt-prefill.ts`
`bacaFaktaLayananChat` membaca `chat_masuk`/`chat_dibalas`/`waktu_respon_detik` MENTAH (bukan
rasio pra-hitung); `strategi.ts` `getBaselinePrefill` menghitung `chatResponseRatePersen` =
Σ`chatDibalas`/Σ`chatMasuk`×100 (ratio-of-sums, pola sama seluruh rasio PDT lain — BUKAN dari
kolom `Tingkat Konversi (Chat Dibalas)`, yang semantiknya beda dan tetap disimpan APA ADANYA
sebagai insight, `modules.ts` sudah mendokumentasikan ini) dan `chatResponseMenit` = rata-rata
`waktuResponDetik`÷60 dibulatkan (Shopee mengekspor detik, dikonfirmasi `docs/DECISIONS.md`
2026-09-06 "B-4 Shopee otomatis" — jalur payload lama yang sudah memakai kolom sumber yang sama).
Kedua field sekarang mengikuti pola G3-02 lain: sumber `pdt_fact_*` menang bila periode acuan
resolve ke batch verified sungguhan, jatuh ke payload lama bila `null`. `pengunjung`/`csatPersen`/
`totalPesanan`/`penjualan`/`tingkatKonversiChatDibalas` disimpan tapi BELUM ada konsumen (insight,
menyusul kalau ada yang butuh — pola sama `deskripsi`/`durasi` kesehatan). **Konsekuensi untuk
`G4-03-KATALOG-KESIAPAN` (Rule 30, ≥6 aksi Shopee):** aksi 2 (chat response rate) sekarang PUNYA
fakta (dulu 🔴 nol fakta) — ambang JUGA sudah ada (`report_benchmark_shopee`
`chat_response_rate_good: 0.95`) — tapi `divisi_tujuan`-nya BELUM diketok (gap sama
`G4-03-DIVISI-STORE-OPS`? **TIDAK** — chat response rate adalah metrik LAYANAN/CS, bukan store-ops
seperti cancel rate/GMV; katalog verdict aksi 2 TETAP di luar cakupan tiket ini, dicatat sebagai
kandidat sesi berikutnya, bukan diasumsikan otomatis mengikuti G4-03-DIVISI-STORE-OPS). Nol
migrasi lain, nol perubahan skema di luar SATU tabel baru. Diverifikasi: `db-rebuild.sh` bersih
(266 migrasi + gate/invariant lolos); full suite `npm test --workspaces` + `npm test --prefix
web-internal` hijau (rincian jumlah di commit/PR); typecheck+lint bersih.

### G3-03 · Dimensi SKU (B-2 portofolio SKU)

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — sama seperti G3-02: opsi (B), periode dideklarasikan AM
> sendiri (field baru cermin `periode_baseline_bulan`). Lihat `DECISIONS.md` 2026-09-17
> ("G3-REFERENCE-PERIODE DIKETOK"). Boleh mulai coding.

`skuListed`/`skuAktif` ← hitungan `pdt_sku_master.status_listing` (Rule 19, SKU tidak pernah
dihapus). `skuPareto80`/`skuSlowMoving`/`topSku` ← distribusi `gmv` `pdt_fact_sku_period` per
periode (kolom `kuadran` sudah membawa klasifikasi Riset Awal — pakai ulang, jangan hitung ulang
ambang yang berbeda tanpa alasan).

**Status 2026-09-17 (sesi 40) — DITUTUP.** Diimplementasi tanpa migrasi baru (nol kolom baru —
tiket ini murni sumber-ulang field yang sudah ada di `ChannelBaselineSuggestion`/wire/UI sejak
sebelum PDT):

- `packages/domain/src/pdt-prefill.ts` — `bacaJumlahSkuMaster(sql, clientPlatformId)` baru:
  `count(*)` (⇒ `skuListed`) dan `count(*) filter (where status_listing='aktif')` (⇒ `skuAktif`)
  atas `pdt_sku_master`. SENGAJA tidak berbutir periode (Rule 19 — `status_listing`/`last_seen_at`
  mencerminkan keadaan TERKINI toko, bukan snapshot bulan tertentu) — sama untuk periode acuan
  PDT mana pun yang dipilih.
- `packages/domain/src/strategi.ts` — tiga fungsi murni BARU (`skuPareto80DariFakta`,
  `skuSlowMovingDariFakta`, `topSkuDariFakta`), disalin (bukan diimpor) dari `@cdps/core`
  `baseline/payload.ts` (`skuPareto80`/`skuSlowMoving`, mesin Riset Awal lama) — pola "copy, don't
  cross-import" yang sama dipakai `pdt/kuadran.ts` (`report/`/`baseline/` sedang di-strangle,
  PDT-17). **Keputusan desain yang perlu dicatat:** ticket ini semula menyebut "kolom `kuadran`
  sudah membawa klasifikasi ... pakai ulang" — TERNYATA tidak berlaku untuk `skuPareto80`/
  `skuSlowMoving`: `kuadran` (`pdt/kuadran.ts`, klik/CVR 4-kuadran) HANYA ditulis untuk TikTok
  (`klasifikasikanKuadranSkuTiktok`) — toko Shopee SELALU `kuadran IS NULL`, dan menganggap itu
  "nol SKU slow-moving" akan melanggar "absen ≠ nol" (prinsip eksplisit `baseline/payload.ts`
  §B1). Konsentrasi omzet (Pareto 80%/slow-moving) dihitung LANGSUNG dari `gmv` — bekerja sama di
  kedua platform, sama definisi PRD B-3.2/B-3.4, dan sama persis dengan formula lama yang sudah
  teruji. `gmv: null` (baris fakta yang metrik ini belum terpanen) DIKELUARKAN dari kedua
  hitungan (bukan `0`) — alasan "absen ≠ nol" yang sama.
  `getBaselinePrefill` memanggil `bacaJumlahSkuMaster` + `bacaFaktaSkuPeriode` (basis sama dengan
  `basisShopDaily` G3-02 — `net` TikTok/`siap_dikirim` Shopee) di gerbang yang SAMA dengan B-4:
  `periodeReferensiPdtSaran !== null` (channel ini punya ≥1 batch `verified`) — BUKAN eksistensi
  baris master itu sendiri, supaya batch `ditolak`/`parsing` tidak diam-diam masuk Section B.
  Strangler fallback identik G3-02: `pdtValue ?? b.value` per field.
- Satu tes DB-backed baru di `strategi.test.ts` (261→262 total): 5 SKU master (4 aktif/1
  nonaktif) + 4 baris fakta GMV (7jt/2jt/1jt/0, satu SKU master tanpa baris fakta sama sekali)
  membuktikan `skuListed=5`, `skuAktif=4`, `skuPareto80=2` (7jt+2jt=90% dari 10jt ≥ ambang 80%),
  `skuSlowMoving=1` (SKU gmv=0), `topSku` terurut GMV desc dengan `ctorPersen` benar (pecahan→
  persen, 2 desimal) dan SKU tanpa `ctor` terpanen tetap `ctorPersen: null`; plus verifikasi
  channel Shopee (nol batch PDT) tetap jatuh ke payload lama.
- Validasi penuh: `db-rebuild.sh --yes` (263 migrasi, tanpa migrasi baru tiket ini), full
  `npm test --workspaces` (2831/2831, 1 skip pre-existing) sekali jalan di DB segar (tanpa flaky
  cross-run seperti sesi 39), `npm run typecheck --workspaces` bersih, `npm run lint -w @cdps/api
  -- --max-warnings 0` bersih. `wire.ts`/`web-internal` TIDAK disentuh — kelima field ini sudah
  ada di kontrak wire dan UI Section B sejak sebelum PDT, tiket ini murni mengganti sumbernya.
- Lanjutan: G3-04/05/06 bisa memakai ulang pola identik (`periodeReferensiPdtSaran` dari
  `getBaselinePrefill`, gerbang yang sama, fallback `pdtValue ?? b.value`) — G3-04/G3-05 bisa
  jalan tanpa fungsi pure baru (agregat langsung dari `bacaFaktaContent`/`bacaFaktaCreatorPeriode`
  tanpa distribusi), G3-06 butuh rata-rata tertimbang ROAS (lihat catatan `report/dimensi_roas`
  yang sudah ada, jangan rata-rata polos).

### G3-04 · Dimensi konten (video/live, bagian B-7)

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — sama seperti G3-02: opsi (B), periode dideklarasikan AM
> sendiri (field baru cermin `periode_baseline_bulan`). Lihat `DECISIONS.md` 2026-09-17
> ("G3-REFERENCE-PERIODE DIKETOK"). Boleh mulai coding.

`jumlahVideoPerBulan`/`totalViews`/`gmvVideo` ← `pdt_fact_content` `jenis='video'` (vv/gmv, filter
`is_akun_toko` sesuai kebutuhan toko-vs-afiliasi). `jamLivePerBulan`/`gmvLive` ← `jenis='live'`
(`durasi_detik`/3600, `gmv`).

**Status 2026-09-17 (sesi 40) — DITUTUP.** `packages/domain/src/strategi.ts` — dua fungsi murni
baru: `ringkasVideoDariFakta` (B-7.1) dan `ringkasLiveDariFakta` (B-7.2). **Klarifikasi "filter
`is_akun_toko` sesuai kebutuhan":** formula DISALIN dari `@cdps/core` `baseline/section-b.ts`
(mesin Riset Awal lama) mengungkap bahwa filternya ASIMETRIS antar dua sub-field, bukan satu
filter yang sama dipakai ulang:
- B-7.1 (video) menjumlahkan **toko + afiliasi digabung, TANPA filter** — komentar `section-b.ts`
  eksplisit: "B-7.1 menghitung SELURUH video yang tayang di periode itu — toko + afiliasi."
- B-7.2 (live) **toko SAJA** (`isAkunToko: true` diteruskan ke `bacaFaktaContent`) — komentar yang
  sama: "jam & GMV live afiliasi bukan kapasitas yang tim MEA jadwalkan, dan menjumlahkannya
  membuat GMV per jam (turunan) salah."

`jumlahVideoPerBulan` = `rows.length` (jumlah baris video, selalu diketahui begitu ada ≥1 baris).
`totalViews`/`gmvVideo`/`gmvLive` = Σ metrik, MENGELUARKAN baris yang metriknya `null` (belum
terpanen) dari jumlahnya — absen ≠ nol. `jamLivePerBulan` = Σ`durasi_detik`/3600, dibulatkan 2
desimal. Gerbang sama seperti G3-03/G3-02 (`periodeReferensiPdtSaran !== null`), fallback
`pdtValue ?? b.value` yang sama. Satu tes DB-backed baru di `strategi.test.ts` — 3 video (toko+
afiliasi+satu `vv=null`) + 2 live (toko+afiliasi, live afiliasi sengaja GMV sangat besar supaya
tes gagal keras kalau salah ikut dijumlah) membuktikan kedua sisi asimetri di atas.
`wire.ts`/`web-internal` tidak disentuh (field sudah ada sejak sebelum PDT).

### G3-05 · Dimensi afiliasi/kreator (B-6)

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — sama seperti G3-02: opsi (B), periode dideklarasikan AM
> sendiri (field baru cermin `periode_baseline_bulan`). Lihat `DECISIONS.md` 2026-09-17
> ("G3-REFERENCE-PERIODE DIKETOK"). Boleh mulai coding.

`affiliateAktif30Hari`/`gmvAffiliate`/`gmvAffiliatePersen`/`topKreator`/`sampelTerkirim` ←
`pdt_fact_creator_period` (join `pdt_fact_content.creator_handle` bila hitungan "aktif 30 hari"
butuh tanggal posting, bukan cuma agregat bulanan).

**Status 2026-09-17 (sesi 40) — DITUTUP.** `packages/domain/src/strategi.ts` — fungsi murni baru
`ringkasAfiliasiDariFakta`. **Join `pdt_fact_content.creator_handle` TERNYATA tidak diperlukan**:
`pdt_fact_creator_period` SUDAH berbutir bulanan per kreator (kunci `client_platform_id,
creator_handle, periode`) — "aktif 30 hari" diterjemahkan sebagai "kreator yang punya baris fakta
di bulan acuan ini", BUKAN jendela bergulir 30-hari-dari-hari-ini: periode acuan boleh
dideklarasikan AM ke bulan yang lebih lama (G3-REFERENCE-PERIODE opsi B), dan jendela dari "hari
ini" tidak berarti apa-apa untuk bulan yang sudah lewat. `affiliateAktif30Hari` = `rows.length`.
`gmvAffiliate` = Σ`gmv` (baris `gmv=null` dikeluarkan, absen ≠ nol). `gmvAffiliatePersen` = formula
DISALIN dari `baseline/section-b.ts` (`gmvAffiliate ÷ gmvTokoBulan × 100`, boleh >100%
"over-attribution" per DECISIONS 2026-08-23, TIDAK dipangkas) — `gmvTokoBulan` DIHOIST dari
`pdt_fact_shop_daily` yang sudah dibaca di blok G3-02 (satu query, dipakai ulang, bukan query
kedua). `topKreator` = Top 5 by GMV (B-6.4). `sampelTerkirim` = Σ, absen ≠ nol yang sama. Gerbang
dan fallback sama seperti G3-03/04. Satu tes DB-backed baru — 3 kreator (2 ber-GMV + 1 `gmv=null`)
+ satu baris `pdt_fact_shop_daily` (penyebut) membuktikan hitungan dan rasio.

### G3-06 · Dimensi iklan (B-4/B-5 belanja+ROAS+kampanye)

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — sama seperti G3-02: opsi (B), periode dideklarasikan AM
> sendiri (field baru cermin `periode_baseline_bulan`). Lihat `DECISIONS.md` 2026-09-17
> ("G3-REFERENCE-PERIODE DIKETOK"). Boleh mulai coding.

`adSpend`/`roas` ← `pdt_fact_ads` (Σ `biaya`, `roas` rata-rata tertimbang — **bukan** rata-rata
polos, lihat catatan `report/dimensi_roas` yang sudah ada). `jumlahKampanyeAktif`/`tipeKampanye` ←
distinct `kampanye_id`/`sumber` periode berjalan.

> ✅ **DITUTUP PENUH 2026-09-19 (sesi 43)** — `tipeKampanye` akhirnya punya sumber fakta yang jujur.
> Lihat "Status 2026-09-19" di bawah blok sesi 40; catatan sesi 40 sengaja dibiarkan utuh karena
> alasan penundaannya masih benar (ia menolak `sumber`, dan `sumber` memang tetap ditolak).

**Status 2026-09-17 (sesi 40) — SEBAGIAN DITUTUP** (`adSpend`/`roas`/`jumlahKampanyeAktif` selesai,
`tipeKampanye` SENGAJA ditunda — lihat alasan di bawah, bukan lupa):

- `packages/domain/src/strategi.ts` — fungsi murni baru `ringkasIklanDariFakta`. `adSpend` = Σ
  `biaya` (kolom `pdt_fact_ads.biaya` TIDAK NULLABLE, jadi selalu diketahui begitu ≥1 baris ada).
  `roas` = Σ`gmv` ÷ Σ`biaya` — **BUKAN rata-rata kolom `roas` mentah per baris** (formula DISALIN
  dari pola `report/dimensi_roas` yang sudah ada, `packages/core/src/pdt/laporan.ts`: "`roas` PER
  ITEM dan TOTAL diturunkan Σgmv ÷ Σbiaya, bukan rata-rata kolom `roas` mentah per baris"), dibulat
  2 desimal. `jumlahKampanyeAktif` = jumlah `kampanye_id` DISTINCT. Gerbang dan fallback sama
  seperti G3-03/04/05.
- **`tipeKampanye` TIDAK diimplementasi tiket ini — keputusan sadar, bukan celah.** Backlog di atas
  bilang "distinct `sumber`" tapi `pdt_fact_ads.sumber` adalah NAMA MODUL PARSER
  (`shopee_ads_cpc`/`shopee_ads_live`/`shopee_ads_search`/`tt_ads_product`/`tt_ads_live`), BUKAN
  nilai taksonomi `CAMPAIGN_TYPES` (`gmv_max`/`manual_keyword`/`auto`/`live_ads`/`video_ads`/
  `affiliate_ads`/`lainnya`) — satu modul export (mis. `shopee_ads_cpc`) bisa memuat kampanye dari
  BEBERAPA tipe sekaligus di dalam Shopee Ads Manager; nama modul hanya menandai file/sumber
  ekspornya, bukan konfigurasi kampanye di dalamnya. Memetakan nama modul → tipe kampanye akan
  MENGARANG klasifikasi yang tidak pernah benar-benar diverifikasi dari isi berkas — kelas
  kesalahan yang sama yang `MATERI_IKLAN` (`baseline/payload.ts`, mesin lama) SENGAJA hindari: mesin
  itu hanya meloloskan 3 dari 7 nilai `CAMPAIGN_TYPES` secara otomatis (`gmv_max`/`live_ads`/
  `video_ads`, lewat regex atas TEKS BEBAS yang benar-benar ada di file), dan sengaja membiarkan
  4 sisanya (termasuk `manual_keyword`) tetap manual karena "bukan nilai yang pernah kami lihat di
  berkas". `sumber` tidak lolos ambang yang sama (tidak ada satu pun nilainya yang secara tekstual
  cocok dengan nilai `CAMPAIGN_TYPES` mana pun). `tipeKampanye` tetap payload-only untuk sekarang;
  kalau AM Ads/Hans punya pemetaan sumber→tipe yang terverifikasi (bukan tebakan), itu keputusan
  baru untuk `docs/DECISIONS.md`, bukan sesuatu yang aman diasumsikan di sini.
- Satu tes DB-backed baru di `strategi.test.ts` — 3 kampanye lintas sumber (satu `gmv=null`)
  membuktikan `roas` Σgmv÷Σbiaya (2.94) BERBEDA dari rata-rata polos kolom `roas` mentah (yang
  akan memberi 3), dan `jumlahKampanyeAktif`/`adSpend` menghitung dengan benar termasuk kampanye
  ber-`gmv=null`.

**Status 2026-09-19 (sesi 43) — `tipeKampanye` DITUTUP; tiket G3-06 SELESAI PENUH.**
Ketokan pemilik: pemetaan **penuh** (semua 5 nilai yang berkasnya nyatakan), bukan subset.
Yang membuka jalannya bukan perubahan pikiran soal `sumber` — `sumber` tetap ditolak sebagai
sumber taksonomi, persis seperti sesi 40 putuskan. Yang berubah: sample nyata membuktikan berkas
iklan memang MEMUAT kolom konfigurasi kampanye, hanya namanya berbeda per modul.

- **Kolom baru `pdt_fact_ads.tipe_kampanye_sumber`** (migrasi `20261120010000`) menyimpan **teks
  MENTAH** kolom itu apa adanya, bukan nilai taksonomi hasil pemetaan — supaya pemetaannya bisa
  dikoreksi kapan saja tanpa re-upload (house convention #4, "selalu bisa dihitung ulang dari log").
  Peta sumbernya: `shopee_ads_live`→`Tujuan`, `shopee_ads_cpc`→`Mode Bidding`,
  `shopee_ads_search`→`Mode Bidding`, `tt_ads_product`→`Jenis materi iklan`. **`tt_ads_live` menulis
  `null`** — berkasnya memang nol kolom konfigurasi, dan tipenya sudah tertentu dari modulnya sendiri.
- **Pemetaan mentah→`CAMPAIGN_TYPES` hidup di SATU tempat**, `strategi.ts` `petakanTipeKampanye`
  (taksonomi tidak boleh punya dua rumah). Lima dari tujuh nilai kini otomatis: `gmv_max`
  (regex `gmv max` atas teks bebas), `manual_keyword`/`auto` (`Mode Bidding` Shopee Search),
  `live_ads` (`shopee_ads_live` + `tt_ads_live`, diperiksa SEBELUM `gmv_max` karena berkas live
  Shopee juga bisa menulis "GMV Max" di `Tujuan`), `video_ads` (`Jenis materi iklan`='Video');
  `lainnya` untuk 'Kartu produk'. **`affiliate_ads` TIDAK dipetakan dari modul iklan mana pun** —
  nol berkas iklan menyatakannya, dan mengarangnya adalah kesalahan yang sama yang sesi 40 hindari.
- **Teks tak dikenal → `null`, BUKAN `lainnya`.** "Tidak tahu" tidak dilipat jadi "kategori lain"
  (pola sama Rule 13 PX: `data_kurang` ≠ `tidak layak`).
- `ringkasIklanDariFakta` mengembalikan `tipeKampanye: CampaignType[] | null`, terurut mengikuti
  urutan `CAMPAIGN_TYPES` (stabil, bukan urutan kemunculan). `null` ⇒ Section B jatuh ke payload AM
  persis seperti sebelum tiket ini — **strangler coexistence** yang sama dengan G3-07, bukan
  hard-swap yang mengosongkan field untuk toko yang belum PDT.
- Rincian ketokan: `docs/DECISIONS.md` 2026-09-19 (baris Decided "G3-06 `tipeKampanye` DITUTUP").

### G3-07 · Riwayat GMV 6 bulan (Rule 35)

> ✅ **TIDAK terkena blokir G3-REFERENCE-PERIODE** (lihat catatan STOP di G3-02) — definisinya
> sendiri "6 batch PDT TERBARU" per `client_platform_id`, self-contained, tidak butuh
> `periodeReferensi` apa pun. Boleh dikerjakan sekarang.

`baselineBulan` (24 sel manual hari ini) ← rollup bulanan `pdt_fact_shop_daily` 6 batch
sebelumnya per `client_platform_id`, disusun `monthIndex` 1..6 sama seperti `getBaselinePrefill`
hari ini — **bentuk keluaran TIDAK berubah**, hanya sumbernya.

**Status 2026-09-17 (sesi 36) — DITUTUP.** `pdt-prefill.ts` mendapat `bacaPeriodeTerverifikasiTerbaru`
(N batch `status='verified'` TERBARU per `client_platform_id`, urut kronologis naik — `status='verified'`
saja sudah cukup menegakkan G3-08: batch `digantikan`/`ditolak`/`parsing` tidak pernah masuk). `getBaselinePrefill`
(`strategi.ts`) memakainya: **strangler coexistence** (bukan hard-swap) — `client_platform_id` dengan
≥1 batch verified membangun `baselineBulan` dari `pdt_fact_shop_daily` (`bacaFaktaShopDaily`, basis
`'net'` TikTok/`'siap_dikirim'` Shopee — basis yang SAMA dipakai `bacaKpiShopDaily` untuk "KPI ringkas
laporan", Rule 16, bukan basis baru ditebak); channel yang belum pernah PDT (nol batch verified) tetap
jatuh ke `riwayat` payload Riset Awal PERSIS seperti sebelum tiket ini — mengganti sumber TANPA syarat
ini akan mengosongkan riwayat setiap toko yang belum onboarding PDT (G1 belum lulus gerbang ≥10 klien
nyata). `monthIndex` 1..N kronologis naik (1=bulan tertua, N=terbaru — diverifikasi cocok urutan
`riwayat` payload yang ada, `strategi.test.ts` baris `Agu 2026`/index 1), `label` diformat via
`@cdps/core` `baseline.MON` (array yang SAMA dipakai payload sendiri, "Agu 2026") supaya bentuknya
identik. Field LAIN (`periodeBaselineBulan`/`cakupanRiwayat`/`alasanPeriodePendekWajib`) **tidak
disentuh** — tetap payload-derived (field deklarasi kebijakan AM, Rule 5a, bukan field fakta — G3-02
STOP salah mencatatnya sebagai "in scope", dikoreksi di sesi ini: field itu memang tidak pernah
seharusnya bersumber PDT). Test baru: `pdt-prefill.test.ts` (3 kasus `bacaPeriodeTerverifikasiTerbaru`)
+ `strategi.test.ts` (1 kasus G3-07 — TikTok dengan 2 batch verified membaca PDT dengan GMV/bulan
BERBEDA dari payload, Shopee tanpa batch tetap fallback payload). Full suite domain 2821/2822 (1 skip,
2 flake audit-count di bawah beban paralel yang SUDAH terdokumentasi — bersih pada `db-rebuild.sh`
segar + re-run terisolasi) + `@cdps/api` 559/653 (94 skip) + typecheck seluruh paket + `web-internal`
bersih.

### G3-08 · Jalur koreksi (Rule 36)
Prefill selalu membaca `pdt_upload_batch` yang **belum digantikan** (`menggantikan_batch_id`
chain, sama pola G1 D-16/reparse) — batch `digantikan` tidak pernah dibaca sebagai sumber baru,
persis prinsip yang sudah ditegakkan di jalur upload sendiri.

**Status 2026-09-17 (sesi 37) — DITUTUP, dengan temuan.** Diverifikasi: SETIAP pembaca G3-01/G3-07
(`bacaFaktaShopDaily`, `bacaFaktaSkuPeriode`, `bacaFaktaContent`, `bacaFaktaCreatorPeriode`,
`bacaFaktaAds`, `bacaFaktaKesehatanPenalti`, `bacaPeriodeTerverifikasiTerbaru`) menyaring
`status = 'verified'` secara eksplisit di query-nya masing-masing — jadi klaim tiket ini ("batch
`digantikan` tidak pernah dibaca sebagai sumber baru") **terpenuhi**.

**Temuan sampingan (bukan blocker G3, dicatat untuk penjadwalan G1 nanti):** `status='digantikan'`
sendiri **TIDAK PERNAH bisa terjadi** di kode hari ini — `PdtCommitStatus` (`pdt.ts:538`) hanya
punya EMPAT nilai (`'parsing' | 'identitas_belum_terikat' | 'verified' | 'ditolak'`), `'digantikan'`
tidak termasuk di union type-nya sama sekali. Baik `commitUploadBatch` maupun `reparsePdtBatch`
menulis `status` dari `resolveStatusIdentitasRekonsiliasi` yang HANYA menghasilkan keempat nilai
itu; tidak ada baris kode yang pernah menulis `'digantikan'` atau mengisi `menggantikan_batch_id`
(digrep di seluruh `packages/`+`apps/` — nol hasil di luar definisi kolom migrasi). Separuh kedua
Rule 36 ("submit kedua membuat batch baru dengan `menggantikan_batch_id`; batch lama ditandai
`digantikan`") secara faktual **belum diimplementasikan** — jalur koreksi yang ADA hari ini
hanyalah reparse-in-place (G1-11, menimpa baris batch YANG SAMA), bukan penggantian-dengan-batch-
baru. Kolom `status='digantikan'`/`menggantikan_batch_id` di skema (`20261011010000`) menunggu
penulisnya. Ini gap sisi G1 (alur commit upload), bukan G3 (Prefill) — di luar cakupan tiket ini,
tidak diimplementasikan di sini (scope creep tanpa tiket sendiri). Verifikasi G3-08 tetap TUTUP
karena klaimnya ("Prefill tidak pernah membaca batch digantikan") terbukti benar dan bahkan
lebih kuat dari yang diminta: hari ini tidak ada baris `digantikan` yang bisa muncul sama sekali,
jadi filter `status='verified'` sudah menegakkannya secara vakum. Disarankan tiket G1 lanjutan
(mis. "G1-12 · Jalur supersede batch verified") sebelum Rule 36 benar-benar tertutup end-to-end.

### G3-09 · `tanggal_tarik_data` dari jam server (Rule 37)
Verifikasi (kemungkinan sudah benar — `commitUploadBatch` sudah pakai `now()` server, bukan
input klien): audit satu per satu titik di mana Prefill menulis tanggal, pastikan nol
`new Date()` sisi browser lolos ke kolom ini.

**Status 2026-09-17 (sesi 37) — DITUTUP, bersih.** Kolom yang dimaksud PRD §3.7 Rule 37 adalah
`pdt_upload_batch.dibuat_pada` (`20261011010000:139`, komentar migrasi sendiri sudah mengutip
"Rule 37"): `timestamptz NOT NULL DEFAULT now()` — enforced di LEVEL DB, bukan cuma TS (pola rumah
CLAUDE.md §"Penegakan aturan ada di DB"). Diaudit setiap penulis: `commitUploadBatch`'s INSERT
(`pdt.ts:849-858`) TIDAK menyertakan `dibuat_pada` di daftar kolomnya sama sekali → selalu jatuh
ke DEFAULT kolom (jam server Postgres, bukan `new Date()` Node apalagi jam browser).
`reparsePdtBatch`'s UPDATE (`pdt.ts:2235-2239`) juga tidak pernah menyentuh `dibuat_pada` (hanya
`parser_versi`/`status`/`alasan_ditolak`/`reconcile_delta_pct`/`identitas_sumber`) — kolom ini
immutable pasca-insert. Digrep seluruh `pdt.ts`: TIGA kemunculan `dibuat_pada` lainnya SEMUA
`select`/read-back (baris 1623/1632/1647 baca-balik untuk respons; tidak ada write eksplisit di
mana pun). Tidak ditemukan jalur — domain, API route, atau seed — yang menerima timestamp dari
klien lalu meneruskannya ke kolom ini. `tanggalAmbil`/`tanggal_ambil_data` yang muncul di
`strategi.ts`/`riset-awal.ts` (mis. `riset_awal_sumber_berkas.tanggal_ambil`, `strategi_channel
.tanggal_ambil_data`) adalah field BERBEDA secara konsep — atribusi AM "kapan file sumber ini
saya unduh dari platform" (Rule 5/B-0.6, legitimately AM-entered), bukan jam sistem menarik data
PDT — jadi di luar cakupan Rule 37 dan sengaja tidak disentuh tiket ini. Nol perubahan kode;
verifikasi murni.

### G3-10 · Matikan AM Baseline (Riset Awal manual + Video Factory)

> 🟡 **MASIH DIBLOKIR 2026-09-19 (sesi 43) — gerbang bisnisnya TETAP belum tercapai, tapi
> premis blokirnya BERUBAH dan itu penting.** Sebelum sesi ini, backlog membaca seolah G3-10
> hanya menunggu "≥10 klien verified" — sebuah gerbang BISNIS, seakan jalur teknisnya sudah siap.
> Simulasi pipeline penuh atas 78 berkas nyata 12 klien membuktikan sebaliknya: **0 dari 10 klien
> bisa mencapai `verified` di kedua platform**, karena lima ejaan `kolomDipanen` tidak pernah cocok
> dengan satu pun berkas nyata (`docs/DECISIONS.md` 2026-09-19 "LIMA EJAAN WHITELIST"). Sesudah
> perbaikan: **10 dari 10 klien mencapai `verified`, ΔGMV 0,0000%**. Jadi jalur teknisnya kini
> BENAR-BENAR terbuka untuk pertama kalinya; yang tersisa memang tinggal gerbang bisnisnya —
> 10 klien nyata di-upload ke sistem produksi, bukan disimulasikan dari ZIP sample.
> **Jangan matikan AM Baseline sebelum itu**, dan jangan membaca "0/10" historis di atas sebagai
> bukti PDT tidak akurat: akurasinya nol persen selisih begitu whitelist-nya benar.

> 🔒 **KETOKAN PEMILIK 2026-09-19: AM Baseline TETAP HIDUP sebagai fallback — jangan dimatikan,
> juga TIDAK otomatis mati begitu gerbang ≥10 klien verified tercapai.** Ini mengubah bentuk tiket
> G3-10, bukan sekadar menunda tanggalnya: "matikan" berubah jadi "PDT jadi sumber utama, AM
> Baseline jadi jaring pengaman yang tetap ada". Alasannya nyata — sesi ini baru membuktikan satu
> kegagalan senyap yang membuat 0 dari 10 klien tidak bisa `verified` tanpa ada satu pun error;
> kalau AM Baseline sudah dimatikan saat itu terjadi, Riset Awal akan kosong total tanpa jalan
> mundur. Konsekuensi praktis: pola **strangler coexistence** yang sudah dipakai G3-07 dan G3-06
> (`null`/nol batch verified ⇒ jatuh ke payload AM) menjadi **bentuk akhir yang disengaja**, bukan
> tahap transisi menuju penghapusan. Iframe `video-factory.html` juga tetap. Mematikan AM Baseline
> di kemudian hari butuh ketokan pemilik BARU + entri `DECISIONS.md` tersendiri.

Hanya setelah G3-02…G3-09 menutup field yang PUNYA sumber fakta (Rule 33) — field yang **tidak**
punya sumber (mayoritas B-2…B-9 di luar yang disebut di atas) **tetap manual** (Rule 34) selamanya,
bukan menunggu tiket lanjutan. Iframe `web-internal/public/tools/video-factory.html` dimatikan
mengikuti pola strangler PDT-17 (halaman lama dibiarkan sampai lalu lintasnya nol, bukan dihapus
paksa di tengah periode aktif).

---

## 4. G4 — Katalog usulan bersatuan

> Mematikan: **AM Co-Pilot**, termasuk iframe `web-internal/public/tools/am-copilot.html`.

**Ini bukan port.** `packages/core/src/copilot.ts` (1.002 baris, 4 pilar × 20 aksi, `verdict()`,
`skor()`, `saranD5()`) **sudah** di server, dengan rute `GET /api/v1/strategi/{id}/copilot`.
Yang G4 kerjakan adalah tiga hal yang belum ada:

### G4-01 · Katalog pindah **kode → DB**
`pdt_usulan_katalog` (`kode` PK, `platform_berlaku text[]`, `kondisi jsonb`, `metrik_kunci`,
`satuan pdt_satuan_t`, `target_formula jsonb`, `divisi_tujuan`, `aktif`). Nol logika perhitungan
di berkas HTML mandiri. Nol komponen LLM — seluruh usulan **deterministik**.

> **Status 2026-09-16 (DITUTUP sebagian — `docs/DECISIONS.md`) — 20 aksi diseed ke DB, engine
> membaca DB.** Migrasi `20261109010000` menerjemahkan `copilot.ts` `KATALOG` (20 aksi asli) ke
> `pdt_usulan_katalog` — `platform_berlaku` seluruhnya `{tiktok,shopee,meta}` (perilaku produksi
> hari ini nol cabang per platform, TIDAK ditebak dipersempit). `copilot.gabungKatalogDb` (baru)
> menggabungkan baris DB (`platform_berlaku`/`kondisi`/`aktif` — YANG DIKONSUMSI) dengan metadata
> kode TETAP di `copilot.ts` (nama/deskripsi/jembatan/arah/minggu/fieldIdBukti/quickWin/pilar —
> Rule 5, label BI di-review PR bukan admin UI). `copilot.susunUsulan` sekarang WAJIB menerima
> `katalog` (bukan default ke `KATALOG` internal); `strategi.susunPilarUsulan` merakitnya dari
> `pdt.listAksiKatalogAktif` per panggilan. `metrik_kunci`/`satuan`/`target_formula`/
> `divisi_tujuan` diisi BENAR (satuan dipetakan dari `unit` string: Rp→rupiah, %→persen,
> VV→views, video/kreator→hitungan, jam→jam, x→rasio; `target_formula.ambisi_persen` = nilai
> `skalaAmbisi(minggu)` saat ini) tapi BELUM dikonsumsi perhitungan — target hitung tetap
> `skalaAmbisi(kat.minggu)` dari metadata kode, TIDAK berubah sesi ini (di luar cakupan "katalog
> kode→DB"; admin-tunable target menyusul G4-02/G4-03). **Belum tertutup**: ≥6 aksi khusus Shopee
> (G4-03), UI admin CRUD katalog (G4-03), Rule 26's "nol logika di HTML mandiri" — `am-copilot.html`
> MASIH membawa reimplementasi penuh (KATALOG/verdict/skor/saranD5), belum disentuh sesi ini.

### G4-02 · Satuan bertipe — **tidak ada enum untuk dipakai ulang**
Diverifikasi: `plan_row.satuan` (`varchar(32)`) dan `strategi_resource.satuan` (`varchar(24)`)
adalah **teks bebas tanpa CHECK**; `master_service.unit` bahkan pernah harus dibersihkan migrasi
(`20260920010000_d0_bersihkan_unit_sisa_angka.sql`, 16 baris masih berisi hitungan bulan).
Jadi `pdt_satuan_t` (`rupiah`, `persen`, `hitungan`, `jam`, `hari`, `views`) **benar-benar baru**.

- Target disimpan sebagai **`(nilai numeric, satuan enum)`** (Rule 27). Ini yang menutup bug
  "20 sesi live dicetak Rp 20,00" dan "CTOR 1,5% dicetak sebagai Rupiah".
- Rendering ke brief divisi **wajib** lewat **satu** formatter yang membaca `satuan`.
  **Formatter bebas-satuan dilarang** (Rule 28).
- ⚠️ **Sebutkan formatter mana.** Repo punya **tiga** gaya IDR yang hidup berdampingan:
  `formatIDR` (`web-internal/src/lib/money.ts` + `packages/core/src/money.ts`) untuk konvensi
  rumah `Rp. X.XXX.XXX,00`; bentuk ringkas yang **sengaja menyimpang** di
  `packages/core/src/report/render.ts` dan `adsscanner/tiktok/render.ts`; dan
  `toLocaleString('id-ID')` mentah di `brief-inherit.ts:182` + `ads.ts:1766`.

> **Status 2026-09-17 (sesi 35) — DITUTUP.** `plan_row.satuan_kategori` dan
> `strategi_resource.jumlah_satuan_kategori`, keduanya `pdt_satuan_t` — **dipakai ulang** enum
> G1-01 (`pdt_usulan_katalog.satuan`), bukan enum baru untuk konsep yang sama. Kategori diturunkan
> dari label `satuan` bebas yang sudah ada lewat **satu** mapper (`packages/core/src/satuan.ts`
> `kategoriDariSatuanLabel`), dan **satu** formatter (`formatNilaiSatuan`, sama berkas + mirrornya
> di `web-internal/src/lib/money.ts` untuk sisi FE) menutup Rule 28 — ini yang menutup kedua bug
> historis yang disebut ticket ("20 sesi live dicetak Rp 20,00" pada `account/plan/[id]`, dan CTOR
> persen `copilot.ts` L3 yang sebelumnya `unit: 'Rp'`). Label `satuan`/`jumlah` sendiri **TIDAK
> berubah peran** — tetap teks bebas untuk tampilan dan (untuk divisi ber-katalog) kunci identitas
> `jenisBySatuan`; kolom kategori murni sidecar tertulis-ulang di SETIAP jalur tulis
> (`seedRowFromPillar`/`createPlanRow`/`seedRowsFromPillars`/`copyRowToPeriod`/`saveResources`),
> bukan cuma migrasi satu kali. `strategi_resource.jumlah_satuan_kategori` nullable dengan
> `CHECK (satuan IS NULL) = (jumlah_satuan_kategori IS NULL)` — NULL tidak pernah diam-diam jadi
> `hitungan`. Backfill live diverifikasi terhadap data nyata (`plan_row` 10 baris, `strategi_resource`
> 0 baris) sebelum ditulis — nol risiko backfill salah kategori. Migrasi `20261110010000` diterapkan
> ke live `CDPS SG`; gate tidak bergerak (182/45/35/76). **Belum disentuh sesi ini** (di luar
> cakupan G4-02): konsolidasi tiga-gaya-IDR yang disebut di atas (`report/render.ts`,
> `adsscanner/tiktok/render.ts`, `brief-inherit.ts:182`, `ads.ts:1766`) — itu bukan bug G4-02
> menutup, formatter BARU ini hanya dipakai jalur `plan_row`/`strategi_resource` yang memang
> ticket ini sebut; dan bug `copilot.ts` L3/liveCtor unit-mislabeling (ditemukan sesi ini,
> sengaja dibiarkan untuk G4-03 yang memang menyentuh ulang katalog Shopee).

### G4-03 · Minimal **6 aksi khusus Shopee** + loop verdict
- Tiap aksi menyatakan `platform_berlaku` **eksplisit**. Aksi yang hanya berlaku TikTok
  **tidak boleh** membuat klien Shopee menerima nol usulan **tanpa pesan**; bila nol aksi memenuhi
  syarat, UI wajib menampilkan alasannya per aksi terdekat (Rule 29).
- ≥ 6 aksi Shopee **sebelum tool lama dimatikan** — populasi klien miring ke Shopee, dan Co-Pilot
  lama menghasilkan **nol** usulan untuk seluruh populasi itu (Rule 30).
- **Loop evaluasi wajib hidup** (Rule 31): `pdt_usulan` menyimpan `nilai_sekarang`,
  `target_nilai`, `realisasi_nilai`, `verdict` (`tidak_dikerjakan` / `gagal` / `tercapai`).
  Pemisahan **"tidak dikerjakan" (masalah tim)** vs **"gagal" (masalah taktik)** adalah
  satu-satunya sinyal yang membedakan keduanya — dan hari ini ia **tidak pernah jalan**.

⚠️ **Jangan tulis `wrr_metrik` langsung.** Baris ber-`otomatis` di sana UPDATE-blocked untuk AM;
jalur yang benar dari hasil parse adalah membuat **Metric Entry (`MTR-`, `entry_method='File Export'`)**.
GMV bulanan otoritatif tetap entri manual AM (M6B P-E / M6D §3 Rule 11).

> ✅ **RESOLVED 2026-09-17 (sesi 39)** — pemilik memilih opsi (A): mesin BARU membaca `pdt_fact_*`
> langsung per `client_platform_id`+periode, dipicu saat batch mencapai `status='verified'`, menulis
> `pdt_usulan` (`batch_id` FK), dievaluasi ulang saat batch periode berikutnya tiba — PRD-literal,
> TIDAK memakai ulang `copilot.susunUsulan`/Section E. Katalog kerja delapan aksi dikonfirmasi (dua
> ronde `AskUserQuestion`): (1) cancel rate `pesanan_dibatalkan`, (2) chat response rate/menit
> `pdt_fact_kesehatan_penalti`, (3) efisiensi CPC/AMS `pdt_fact_ads`, (4) diskon/flash sale modul
> `diskon_flashsale_video`, (5) GMV/jam live Shopee vs benchmark, (6) affiliate/KOL Shopee aktif,
> (7) **GMV (pesanan selesai)** — basis `'dibayar'` `pdt_fact_shop_daily` (dikonfirmasi eksplisit
> bukan sheet baru), (8) **ROAS** — `pdt_fact_ads.roas` (rata-rata tertimbang, pola sama
> `report.ts` `dimensi_roas`). Rincian lengkap `docs/DECISIONS.md` 2026-09-17
> ("G4-03-VERDICT-ENGINE DIKETOK"). **Boleh mulai coding G4-03** (mesin + migrasi + 8 aksi katalog).

> ### 🔴 KOREKSI PREMIS 2026-09-17 (sesi 40) — kesiapan data per aksi diverifikasi ke kode
>
> Riset persiapan implementasi menemukan bahwa "8 aksi dikonfirmasi" (keputusan sesi 39) adalah
> katalog yang **disetujui secara bisnis**, bukan katalog yang **siap secara data**. Dari 8:
>
> | # | Aksi | Jalur fakta hari ini | Status |
> |---|---|---|---|
> | 1 | cancel rate | `pdt_fact_shop_daily.pesanan_dibatalkan` (ditulis `shopee_shop_stats`, 3 basis) | ✅ **SIAP** |
> | 2 | chat response rate/menit | — modul `shopee_chat`/`_broadcast` terdeteksi tapi **nol `ekstrakBaris*`, nol routing `pdt.ts`** | 🔴 nol fakta (ambang justru ADA: `bench.ts` `chat_response_rate_good: 0.95`) |
> | 3 | efisiensi CPC/AMS | `pdt_fact_ads.biaya` (3 modul) + `klik` (**hanya** `_cpc`/`_search`; NULL di `shopee_ads_live`) | ✅ **SIAP** — lihat KOREKSI KEDUA: ACoS 0.25/0.40 ADA di `report_benchmark_shopee` |
> | 4 | diskon/flash sale | — `shopee_diskon`/`shopee_flash_sale` ada di himpunan `UNVERIFIED` (`detect.test.ts`), nol writer | 🔴 nol fakta + parser belum terverifikasi |
> | 5 | GMV/jam live Shopee | `pdt_fact_content` `jenis='live'` via `berkasShopeeLive` — `gmv` **TERISI**, `durasi_detik` **SELALU NULL** | 🟡 **BUTUH KETOKAN** — lihat KOREKSI KEDUA: Shopee nol ambang live-GMV |
> | 6 | afiliasi/KOL Shopee aktif | `pdt_fact_creator_period` via `shopee_ams_afiliasi` (grain bulanan/kreator) | 🟡 fakta ada, **ambang "aktif" nol** |
> | 7 | GMV (pesanan selesai) | `pdt_fact_shop_daily` basis `dibayar` (sheet "Pesanan Dibayar") | ✅ **SIAP** |
> | 8 | ROAS | `pdt_fact_ads.roas` (ketiga modul ads Shopee) | ✅ **SIAP** |
>
> **Dua koreksi terhadap catatan awal riset ini** (dicatat supaya tidak diwarisi salah lagi):
> (a) aksi **5 BUKAN "nol writer"** — `shopee_live` punya writer penuh dan GMV live Shopee bisa
> dihitung hari ini; yang hilang hanya `durasi_detik` (denominator "per jam"), yang `tt_live`
> mengisi tapi `shopee_live` tidak. (b) aksi **2 dan 3 saling terbalik**: aksi 3 punya fakta tanpa
> ambang, aksi 2 punya ambang tanpa fakta — keduanya "belum siap" karena alasan yang berlawanan,
> dan solusinya pun berlawanan (3 butuh ketokan pemilik, 2 butuh kode parser).
>
> **Konsekuensi Rule 30 (≥6 aksi khusus Shopee) — lebih baik dari dugaan awal:** 4 aksi siap
> tanpa keputusan apa pun (**1, 3, 7, 8** — dikoreksi di blok bawah) + 2 aksi yang butuh **hanya ketokan ambang** dan
> **nol kode parser baru** (**5, 6** — dikoreksi) = **6 aksi ⇒ Rule 30 tercapai tanpa membangun satu pun writer
> fakta baru**. Hanya aksi 2 dan 4 yang benar-benar butuh writer baru, dan keduanya bisa menyusul
> tanpa memblokir Rule 30. Ini mengoreksi kesimpulan awal bahwa Rule 30 "tidak terpenuhi dari 3
> aksi siap".
>
> ### 🔴 KOREKSI KEDUA (sesi 40) — `report_benchmark_shopee` terlewat di audit ambang
>
> Audit ambang di tabel atas hanya memeriksa `pdt_benchmark`, yang isinya **HANYA**
> `platform='tiktok'` (versi 1+2, nol baris Shopee), dan melewatkan tabel
> **`report_benchmark_shopee`** (versi 1, `aktif=true`, live) yang memuat ambang Shopee
> sungguhan: `health.roas_good 4`/`roas_warn 2`, `health.acos_good 0.25`/`acos_warn 0.40`,
> `layanan.cancel_rate_good 0.05`/`cancel_rate_warn 0.10`, `layanan.chat_response_rate_good 0.95`.
>
> - **Aksi 3 naik jadi SIAP.** Bukan "ambang nol" — pasangan ACoS 0.25/0.40 ada, jadi sisanya
>   cuma INTERPRETASI (apakah "efisiensi CPC/AMS" dibaca sebagai ACoS), bukan angka yang hilang.
> - **Aksi 5 turun jadi BUTUH KETOKAN.** Satu-satunya ambang live-GMV (`gmv_per_jam_live`
>   300k/150k) hidup di `pdt_benchmark` **platform=tiktok**, jadi Shopee nol ambang untuk metrik
>   ini — per-jam MAUPUN absolut. Klaim "GMV live absolut siap" keliru.
>
> **Komposisi benar: SIAP = 1, 3, 7, 8 · BUTUH AMBANG = 5, 6 · BUTUH WRITER = 2, 4.**
> Aritmetika Rule 30 tidak berubah (4 + 2 = 6, tanpa writer baru) — isi keranjangnya yang tertukar.
>
> **Konflik baru:** cancel rate punya DUA sumber ambang — `report_benchmark_shopee` 0.05/0.10
> versus `packages/core/src/pdt/skor.ts` yang men-`scale(cancelRate, 0.02, 0.2)` hardcoded untuk
> skor kesehatan. Mana yang otoritatif untuk **pemicu aksi** (bukan skor) belum diputuskan —
> lihat `docs/DECISIONS.md` §Open.
>
> **Arsitektur:** mesin verdict PDT semestinya baca `pdt_benchmark` (tabel miliknya), bukan tabel
> mesin laporan. Preseden G2-02 mem-port `REPORT_BENCH_V1` → `pdt_benchmark` `platform='tiktok'`;
> langkah cerminnya port `BENCH` Shopee → `pdt_benchmark` `platform='shopee'` lewat migrasi seed
> — nol angka dikarang.
>
> **Tahap 1 (mode otonom, boleh jalan sekarang):** mesin verdict + aksi **1, 7, 8** — tiga aksi
> nol-ambiguitas. Trigger di `pdt.ts` (`commitUploadBatch` saat status→`verified`; `reparsePdtBatch`
> yang sudah punya `statusBerubah`), writer `pdt_usulan` (`batch_id` FK), loop `realisasi_nilai`
> dari fakta periode berikutnya. **Jangan** bangun aksi 3/5/6 sampai `G4-03-KATALOG-KESIAPAN`
> (`docs/DECISIONS.md` §Open) dijawab — ketiganya berubah DEFINISI, bukan implementasi. Cek skema
> `pdt_usulan`/`pdt_usulan_katalog` yang sudah ada (G1-01/G4-01) sebelum menambah kolom.

> **Status 2026-09-17 (sesi 41) — Tahap 1 DIKERJAKAN, tapi bukan aksi 1/7/8: aksi 3 (ACoS) + 8
> (ROAS).** Riset implementasi sebelum kode ditulis menemukan blocker yang catatan Tahap 1 di atas
> belum cek: `divisi_tujuan` (dibaca Flow C langkah 3, "usulan → Plan → Brief divisi") hanya bisa
> `Creative`/`Ads`/`KOL`/`Live Stream` (`briefs.assigned_division` CHECK). ROAS+ACoS memetakan
> bersih ke `Ads` (preseden G4-01 D1-D5); cancel rate (1) dan GMV pesanan selesai (7) TIDAK —
> keduanya metrik operasional toko tanpa divisi Brief yang jujur, dicatat `docs/DECISIONS.md` §Open
> `G4-03-DIVISI-STORE-OPS`, BELUM dikodekan. Jawaban pemilik atas `G4-03-KATALOG-KESIAPAN`
> (Q1-Q4, sesi ini): cancel rate pemicu = `cancel_rate_good` 5% (report_benchmark_shopee), target
> 2% (skor.ts) — siap dikodekan begitu `G4-03-DIVISI-STORE-OPS` terjawab; afiliasi aktif (6) =
> `gmv > 0` (definisi diketok, TARGET/ambang count masih tidak bersumber — dicatat opsional di baris
> Open yang sama); GMV/jam live (5) — bangun parser durasi `shopee_live` DULU (belum dikerjakan,
> prasyarat, bukan bagian Tahap 1); ACoS (3) dibaca sebagai ACoS (diketok, DIKODEKAN).
> **Yang lahir:** migrasi `20261114010000` (`pdt_benchmark` platform='shopee' versi 3 — PORT
> `roas_good`/`acos_good` dari `report_benchmark_shopee`; katalog `SHP-ROAS`/`SHP-ACOS`),
> `packages/core/src/pdt/verdict.ts` (murni — Σgmv/Σbiaya ratio-of-sums, `tentukanVerdict` Rule 31:
> `plan_ref IS NULL` ⇒ selalu `tidak_dikerjakan`, jembatan Plan/Brief belum dibangun sesi ini),
> `packages/domain/src/pdt-verdict.ts` (baca `pdt-prefill.bacaFaktaAds`, tulis/loop `pdt_usulan`),
> dipanggil `commitUploadBatch`+`reparsePdtBatch` di dalam transaksi yang sama. Rule 30 (≥6 aksi
> Shopee): **2 dari ≥6** — TIDAK tercapai sesi ini, menunggu `G4-03-DIVISI-STORE-OPS` + parser
> durasi (5) + writer chat/diskon (2/4). Diverifikasi: 265 migrasi + gate/invariant lolos
> `db-rebuild.sh`; 2850/2850 tes `npm test --workspaces` (15 baru: 11 `verdict.test.ts` + 4
> `pdt-verdict.test.ts`) + 795/795 `web-internal`; typecheck+lint bersih. Bug sampingan ditemukan
> diperbaiki: `pdt.test.ts` afterEach `delete pdt_benchmark where versi > 2` (asumsi "versi>2 =
> scratch tes", patah begitu Shopee dapat seed versi 3 sungguhan) → diganti
> `where dibuat_oleh <> 'SYSTEM'`; tes `tambahVersiBenchmark: mint versi GLOBAL` yang
> mengasumsikan versi TikTok aktif == versi global tertinggi → diganti baca `max(versi)` langsung.

> **Status 2026-09-18 (sesi 42) — aksi 6 (afiliasi/KOL Shopee aktif) DIKODEKAN; `G4-03-DIVISI-STORE-OPS`
> RESOLVED (opsi (c), read-only); aksi 5 masih tertunda murni karena angka Rupiah belum ada.**
> Tiga ketokan langsung dari pemilik (`AskUserQuestion`, bukan mode otonom — semuanya keputusan
> bisnis/routing Brief): **(1)** cancel rate (1) & GMV pesanan selesai (7) — opsi (c) dipilih:
> TIDAK PERNAH menulis `pdt_usulan`, tetap metrik read-only di laporan/dashboard. **(2)** Aksi 2
> (chat response, baru SIAP fakta dari G3-02a) — ketokan TERPISAH seperti dicatat baris di atas
> ("jangan diasumsikan otomatis ikut store-ops"): jawabannya SAMA, read-only. **(3)** Aksi 5 (GMV
> live Shopee) — definisi "absolut" (bukan per-jam) DIKETOK, tapi riset kode (sebelum ditanya)
> memastikan NOL angka ambang live-GMV absolut di `pdt_benchmark`/`report_benchmark_shopee` mana
> pun untuk platform mana pun (`gmv_per_jam_live` TikTok itu PER JAM, satuan beda, tidak bisa
> dipakai ulang) — pemilik memilih TUNDA sampai ada angka Rupiah `good`/`warn`, TIDAK dikodekan.
> **Aksi 6 sendiri:** pemicu paling konservatif dari tiga opsi yang diajukan — **nol kreator aktif**
> (floor alami, bukan target COUNT dikarang — `report/shopee/bench.ts` memang nol kunci kreator),
> `target_nilai` tetap **1** (keluar dari nol). Migrasi `20261116010000` (seed `pdt_usulan_katalog`
> `SHP-KREATOR-AKTIF`, divisi `KOL` — bersih, beda dari 1/2/7; nol tabel/kolom baru, `satuan`
> `hitungan` sudah ada di enum sejak G1-01). `packages/core/src/pdt/verdict.ts`
> `evaluasiKreatorAktifShopee` (murni, SELALU mengembalikan hasil — beda ROAS/ACoS yang bisa
> `null`) + `packages/domain/src/pdt-verdict.ts` (baca `bacaFaktaCreatorPeriode` G3-05, COUNT baris
> `gmv > 0`; nol benchmark dikonsumsi — mesin direstrukturkan supaya aksi ini tetap dievaluasi walau
> `pdt_benchmark` platform='shopee' kosong). Rule 30 (≥6 aksi Shopee **actionable**): **3 dari ≥6**
> (ROAS, ACoS, kreator aktif) — 1/2/7 PERMANEN tidak akan pernah menyumbang (read-only, RESOLVED),
> sisa jalur ke 6 lewat aksi 4 (diskon/flash sale, masih nol fakta+parser) dan/atau aksi 5 (menunggu
> angka Rp dari pemilik). **Bug sampingan ditemukan+diperbaiki:** `pdt.test.ts` `afterEach` tidak
> pernah menghapus `pdt_usulan` sebelum `pdt_upload_batch` (FK `batch_id` tanpa `ON DELETE CASCADE`)
> — laten sejak Tahap 1 karena fixture Shopee berkas itu tidak pernah memicu ROAS/ACoS, langsung
> pecah begitu aksi 6 SELALU menyala untuk fixture tanpa kreator (mencemari namespace `ZZ-%` bersama
> lintas berkas tes lain via `fileParallelism: false` sequential run) → ditambah baris cleanup dengan
> urutan FK yang sama. Diverifikasi: `db-rebuild.sh --yes` 267 migrasi + gate/4 invariant lolos;
> `npm test --workspaces` 2858/2859 (1 skip pra-ada, +5 tes baru: 2 unit `verdict.test.ts` + 3
> integrasi `pdt-verdict.test.ts`); `npm test --prefix web-internal` 795/795 (tidak tersentuh);
> `typecheck --workspaces` + `tsc --noEmit` web-internal + `eslint apps/api --max-warnings 0` bersih.
> Rincian lengkap ketokan: `docs/DECISIONS.md` 2026-09-18 (baris Decided) + `G4-03-DIVISI-STORE-OPS`
> (RESOLVED) + `G4-03-KATALOG-KESIAPAN` (UPDATE).

> **Status 2026-09-19 (sesi 43) — aksi 4: lapisan FAKTA dibangun, aksi katalognya TIDAK.
> Rule 30 TETAP 3 dari ≥6.** Ketokan pemilik: "Tulis fakta dulu, aksi menyusul".
>
> **Premis "modul ini sengaja UNVERIFIED" GUGUR.** Catatan G1-02 bahwa `shopee_diskon`/
> `shopee_flash_sale` "hanya terselesaikan lewat NAMA BERKAS MENTAH (`discount_`/`flash_sale`),
> yang Rule 6 larang" benar pada sample TUNGGAL Fim Motor; pada korpus 6 klien nyata ia tidak lagi
> benar — `shopee_diskon` menang tunggal lewat (`Tanggal`+`Tipe Promosi`), `shopee_flash_sale` lewat
> (`Periode Waktu`+`Jumlah Produk Dilihat`), **nol ambiguitas di 6 dari 6 berkas**, nol andalan nama
> berkas. Catatan lama di `modules.ts` sudah dicoret di tempatnya, bukan dibiarkan menyesatkan.
>
> **Yang dibangun:** migrasi `20261121010000` → `pdt_fact_promo` (satu tabel, kolom `jenis`
> `diskon`/`flash_sale`; replace-on-recommit per (toko, jenis, periode) — pola sama
> `pdt_fact_layanan_chat`/`pdt_fact_kesehatan_penalti`); dua ekstraktor baru `pdt/fakta.ts`
> (`ekstrakBarisPromoDiskonShopee`/`ekstrakBarisPromoFlashSaleShopee`); routing di
> `commitUploadBatch` DAN `reparsePdtBatch`. Gate tabel **183→184** (`db-rebuild.sh` + CI).
>
> ⚠️ **Temuan yang menentukan bentuk tabelnya: baris `Tipe Promosi='Semua'` MEN-DEDUP, bukan
> menjumlah baris komponen.** Pada 5 dari 6 klien Σ(Diskon+Paket Diskon+Kombo Hemat) KEBETULAN sama
> persis dengan baris 'Semua' — klien kelimalah yang membongkarnya: Nubutik Σ komponen
> Rp444.444.312 (2.338 pesanan) vs 'Semua' Rp354.987.431 (2.019), **25% lebih tinggi**, karena satu
> pesanan bisa membawa beberapa tipe promosi sekaligus. Karena itu SELURUH baris disimpan apa
> adanya dan **menjumlahkan baris tabel ini adalah bug** kelas `G1-07-SHOPEE-DOBEL-HITUNG` —
> diperingatkan di `COMMENT ON COLUMN`, docblock ekstraktor, dan docblock writer. Bentuknya
> ditegakkan **di DB** (`CHECK`: flash sale tidak pernah punya `tipe_promosi`, diskon tidak pernah
> punya funnel `produk_dilihat`/`produk_diklik`), bukan hanya di TS.
>
> **Kenapa aksi katalognya TIDAK dikodekan:** riset kode memastikan **NOL** angka ambang
> diskon/flash-sale di `pdt_benchmark` MAUPUN `report_benchmark_shopee` untuk platform mana pun —
> situasi yang sama persis dengan aksi 5 (GMV live) yang pemilik tunda sesi 42. Mengarang ambang
> `good`/`warn` melanggar house convention #4. Aksi 4 tinggal membaca `pdt_fact_promo` begitu angka
> Rupiah/persennya datang. **Rule 30 (≥6 aksi Shopee actionable): 3 dari ≥6** — tidak bergerak sesi
> ini; sisa jalur ke 6 tetap aksi 4 (kini tinggal ambang) dan aksi 5 (tinggal ambang).
> Rincian: `docs/DECISIONS.md` 2026-09-19 (baris Decided "G4-03 aksi 4").

> **Status 2026-09-24 (mode otonom) — aksi 1 (cancel rate) + aksi 7 (GMV pesanan selesai)
> DITAMPILKAN di laporan PDT Shopee, menutup janji "ditampilkan di laporan/dashboard kelak"
> yang `G4-03-DIVISI-STORE-OPS` (sesi 42) sengaja sisakan.** Read-only PERMANEN, TIDAK
> menghitung ke Rule 30 (nilainya TIDAK berubah, TETAP 3 dari ≥6) — baris ini murni
> menyambungkan angka yang sudah dihitung (`cancelRate` sudah ada di mesin skor Conversion &
> Retention sejak G2-01) ke bagian "Layanan & Kesehatan Toko" laporan (`kartuOpsional`,
> pola sama chat/CSAT). Nol migrasi baru. Rincian: `docs/DECISIONS.md` 2026-09-24
> ("G4-03 aksi 1/7 DITAMPILKAN"). **Sisa jalur ke Rule 30 tidak berubah**: aksi 4
> (diskon/flash sale) dan aksi 5 (GMV live absolut) tetap menunggu ambang Rupiah dari pemilik.

---

## 5. G5 — Product Exchange — ⛔ **DIBLOKIR, jangan dijadwalkan**

**Blokirnya:** `pdt_sku_master.level2_category` dan `price_segment` **tidak punya tipe di CDPS**.
Grep seluruh `supabase/migrations/**`: nol hasil untuk keduanya dan untuk enum `price_segment_t`.
Keduanya hidup di sisi **MCN/MSDPS** (`bridge.px_creator_capability`,
`creator_subcat_segment_gmv`). Pertanyaan asli P-02 ("apakah granularitasnya cocok") belum bisa
**diajukan** sebelum diputuskan bagaimana taksonomi lintas-sistem itu masuk CDPS.

**Blokir kedua:** `px_sku_volume` dan `px_sku_eligibility` **belum ada** — keduanya milik
**PX-M2b**, ditunda bersama M3 (`20261008010000:33-34`). Yang ada hari ini hanya
`px_eligibility_policy`.

**Yang PDT akan suplai bila kedua blokir terbuka** (dan ini memang jawaban atas A-08 PRD PX,
*"per-SKU rows exist in the platform pull but are not persisted"*):
- baris per-SKU persisten (`platform_product_id`, `Seller SKU`, kategori, harga satuan),
- `px_sku_volume` basis **pesanan dibayar**, jendela **30 hari** (PDT-19),
- `sumber_report` menunjuk balik ke sumbernya.

**Yang tidak berubah:** Rule 13 PX — tiga keluaran **layak / tidak layak / `data_kurang`**;
"tidak tahu" tidak boleh dilipat jadi "tidak layak". Rule 16 — `px_sku_volume` default-deny,
**angka volume berhenti di CDPS, hanya verdict yang menyeberang ke MCN**.

**P-05 sudah terjawab dan jawabannya TIDAK** — lihat §6.

---

## 6. Open Assumptions — status verifikasi

Empat dari sebelas sudah terjawab dari kode (sesi 1). **Tiga di antaranya premisnya keliru.**
**Update sesi 2 (ketokan Nerissa 2026-09-13):** lima lagi tertutup — P-01 (verifikasi kode),
P-06/P-08/P-10/P-11 (ketokan pemilik, `HANDOFF_PDT_SESI1.md` §2–§2.4). **Sembilan dari sebelas**
sekarang tertutup. Sisa dua: **P-04** (🟠 sebagian) dan **P-07** (🟡 terbuka, kapasitas partisi) —
**tidak satu pun dari sebelas memblokir G1.**

| # | Status | Temuan | Penjawab | Memblokir |
|---|---|---|---|---|
| **P-01** | ✅ **tertutup (sesi 2), rekomendasi DIREVISI sesi 33 via sample asli** | Dua sample sesi 2 adalah **TikTok vs Tokopedia** (`shop_tt`/`shop_tp`, 35 baris sama, periode sama), bukan filter produk — `baseline/detect.ts:26-27`, verifikasi KODE saja (nol sample TikTok asli sesi itu). Rekomendasi awal ("pakai `tt_orders`, hindari `tt_shop_analytics`") **DIREVISI** sesi 33 begitu sample asli PERTAMA ("Tiktok - Avitaskin.zip") tersedia: `tt_shop_analytics` TERNYATA berstruktur jelas (kolomDipanen SUDAH cocok persis sejak G1-02) dan Σ `tt_product_analytics` per-SKU (`'GMV'`/`'Pesanan SKU'`) TERBUKTI SAMA PERSIS dengan shop-level `tt_shop_analytics` (26.560.049/145, dihitung ulang dari file asli) — bukti aritmetika langsung mengalahkan kekhawatiran spekulatif sesi 2 yang lahir dari investigasi kode TANPA data nyata. `tt_orders` (order-level, butuh agregasi tambahan tanpa manfaat lebih) tidak jadi dipakai. | Claude (sesi 2: verifikasi kode; sesi 33: verifikasi sample asli, direkomendasikan ulang) | selesai — G1-07 memakai `tt_shop_analytics` + `tt_product_analytics`, `docs/DECISIONS.md` sesi 33 |
| **P-02** | 🔴 **premis salah** | `level2_category` **nol hasil** di `supabase/migrations/**`; ia hidup di MCN | Hans | **G5** |
| **P-03** | 🔴 **premis salah** | enum `price_segment_t` **tidak ada di CDPS sama sekali** | Hans | **G5** |
| **P-04** | 🟠 **sebagian** | `readSheet` memang dipakai bersama — tapi ada **4 registry tanda tangan terpisah** + **2 parser angka beda perilaku** (`n()`→0 vs `parseIndonesianNumber()`→NaN) | — | melebarkan **G1-02/G1-03** |
| **P-05** | ✅ **tertutup (premis salah)** | `optimization_tracker` = tracker A/B before-after, **mutable**, `product_code` jatuh balik ke **nama produk** ⇒ melanggar Rule 20. **Bukan** master SKU, **tidak dimigrasi**; riwayat kuadran yang dikhawatirkan hilang **tidak pernah ada** di sana | Claude (verifikasi kode) | tidak memblokir |
| **P-06** | ✅ **tertutup (F-9, sesi 2)** | Ketokan F-9 ("SKU tanpa Kode Produk tidak dimasukkan ke Product Exchange") membuat stabilitas `Kode Produk` **tidak lagi jadi prasyarat**: Rule 20 menang apa pun jawabannya — SKU dengan kunci tak stabil/hilang jadi baris yatim yang di-*resolve*, bukan alasan menunda `pdt_sku_master` | Nerissa (ketokan 2026-09-13) | tidak memblokir — stabilitas empirisnya tetap layak dipantau AM/Hans, di luar jalur kritis |
| **P-07** | 🟡 terbuka | ≈9 juta baris/tahun di `pdt_fact_sku_period` | Hans | butuh partisi per tahun **sejak awal** |
| **P-08** | ✅ **tertutup (§2.4, sesi 2)** | TikTok 180 hari mundur > retensi 120 hari (aman); **Shopee 90 hari < 120 hari** — 30 hari paket ZIP jadi satu-satunya salinan. Saran PRD ("turunkan retensi") **sengaja tidak dijalankan** — itu menghapus salinan tepat saat ia mulai jadi satu-satunya | Nerissa (ketokan 2026-09-13) | **retensi TETAP 120 hari**; G1-10 menambah status `tidak_dapat_dipulihkan` per platform (TikTok >180h, Shopee >90h) sebagai gantinya |
| **P-09** | ✅ **terkonfirmasi** | nol bucket, nol `supabase/functions/`, `storage.objects` kosong ⇒ **purge tidak bisa pure SQL** | — | memindahkan **G1-10** ke Vercel Cron |
| **P-10** | ✅ **tertutup (150–300, sesi 2)** | Desain dikunci ke **batas atas 300 klien**: ≈5,4 jt baris/tahun `pdt_fact_sku_period`, ≈0,72 GB ZIP pasca-purge, ≈5,3 GB fakta | Anty (ketokan 2026-09-13) | §6.8 PRD masih terhitung di atas asumsi 500 klien — revisi angka itu dicatat sebagai gap terbuka, di luar cakupan sesi 2 |
| **P-11** | ✅ **tertutup (SOP, sesi 2) — bersyarat** | Jawabannya bukan "AM pasti bisa tanpa bantuan": F-3/F-10 — adopsi rendah tool lama adalah **gejala** tool HTML lama yang tidak membantu, bukan bukti AM menolak berubah. Syarat: SOP tertulis **dan** tombol "cek paket" (sudah di desain G1-09) | Nerissa + Anty (ketokan F-3/F-10) | tiket SOP non-coding tetap di §7 butir 5 — **wajib selesai sebelum G1 merge** |

---

## 7. Yang belum dikerjakan dan BUKAN tiket coding

| # | Pekerjaan | Owner | Kenapa bukan Claude |
|---|---|---|---|
| 1 | **Daftar `kolom_dipanen` per modul (PDT-27) — bucket 1+2 SELESAI sesi 2** (`docs/backlog/PDT_KOLOM_DIPANEN.md`), **bucket 3 belum** | Hans + Anty | Bucket 3 ("human call", 11 kolom tanpa konsumen ⇒ buang, ketokan Q-6) butuh rekomendasi asli — tidak tertulis di repo mana pun yang sesi 2 temukan. Menebaknya = whitelist salah yang memegang data. Field Product Exchange (`SKU ID`/`Product ID`, `Seller SKU`, harga satuan, `Product category`, `gmv_dari_kreator`, `Sampel terkirim`, `ID Video`, `ID Kreator`, GMV basis **pesanan dibayar**) sudah masuk bucket 1, ditandai `[PX]` |
| 2 | Jawab P-07 | Hans | butuh fakta kapasitas operasional; **P-01/P-06/P-08/P-10 sudah tertutup sesi 2** (§6) |
| ~~3~~ | ~~Jawab P-11~~ | — | **tertutup sesi 2** (§6) — bersyarat SOP + tombol "cek paket", lihat butir 5 di bawah |
| 4 | Kumpulkan sample ≥ 2 klien lain per platform | Anty | ≥ 4 set sample supaya tanda tangan kolom tidak overfit ke 2 klien; juga menjawab A-3 (rentang per modul, §2.4 handoff) |
| 5 | **SOP AM**: satu batch per toko per periode + arti mengisi Shop ID | **Nerissa** + Anty | 100% AM tersosialisasi **sebelum** G1 merge — prasyarat P-11 (§6) |
| 6 | Matikan tulis di tool lama saat G1 merge | Hans | aturan strangler §8 |
| 7 | Cek tarif per GB Supabase | Hans | §6.8 mengikat pada **ukuran**, bukan tarif — jangan kutip rupiah sebelum dicek; §6.8 juga masih terhitung di atas asumsi 500 klien, bukan 300 (P-10, §6) |

---

## 8. Aturan strangler yang tidak boleh dilanggar (PDT-17)

> **Dibiarkan apa adanya (ketokan F-3/F-10, sesi 2).** Nerissa: *"Kita sedang mulai pakai CDPS,
> bertahap; 12 bulan adaptasi 100%. Adopsi rendah justru KARENA tool HTML lama tidak membantu — AM
> berulang kali mengisi kolom yang sama."* Adopsi rendah tool lama dengan demikian dibaca sebagai
> **gejala yang PDT obati**, bukan bukti bahwa strangler-nya harus dilonggarkan atau jadwalnya
> dipercepat/ditunda. Aturan di bawah **tidak direvisi** oleh ketokan ini — dicatat di sini supaya
> jelas bahwa itu keputusan sadar, bukan terlewat dipertimbangkan.

Sejak **G1 merge**: **nol batch baru** boleh masuk lewat tool lama. Tool lama hanya boleh
**dibaca** (data historis), tidak ditulis.

Tanpa aturan ini, strangler berubah menjadi *"dua sistem paralel selamanya"* — dan duplikasi
kerja AM justru **naik**, yang persis kebalikan dari alasan PDT dibangun.

**Gerbang antar gelombang:** sebuah gelombang hanya boleh merge bila gelombang sebelumnya sudah
`verified` pada **minimal 10 klien nyata** (campuran TikTok & Shopee), **bukan pada data seed**.

| Gelombang | Tool lama yang mati | Permukaan yang ikut mati |
|---|---|---|
| G1 | — (PDT jalan berdampingan, **wajib** untuk semua batch baru) | — |
| G2 | Report Engine TikTok & Shopee | — |
| G3 | AM Baseline (Riset Awal + Video Factory) | iframe `public/tools/video-factory.html` |
| G4 | AM Co-Pilot | iframe `public/tools/am-copilot.html` + jalur paste "MEA AM Cockpit" |
| G5 | — | — |

Setelah G4, `web-internal/public/tools/` seharusnya **kosong dari tool yang mengeksekusi logika**
(tersisa `xlsx.full.min.js` yang ikut terhapus bersama pemakainya), dan
`web-internal/src/lib/embedded-tools.ts` beserta dua baris nav-nya ikut dicabut.
