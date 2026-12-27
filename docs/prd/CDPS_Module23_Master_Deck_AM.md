# CDPS — Module 23: Master Deck Account Manager ("Master Deck AM")

**Status:** DIBANGUN atas permintaan pemilik 2026-12-18 — "ini adalah req bentuk format laporan PDT yang dibutuhkan team. Setiap slide perlu dibuat menjadi tampilan sama dengan contoh termasuk gambar dan tabel. Untuk bagian text semua bisa di edit. Kalau ada bagian yang datanya tidak ada, beritahu." Rancangan di dokumen ini **menunggu persetujuan pemilik** (lihat `docs/decisions/2026-12-18-m23-master-deck-am.md`); migrasinya belum diterapkan ke produksi.
**Rujukan bentuk:** berkas tim Client Operation "Master Deck Account Manager MEA.pptx" (Google Drive, 22 slide: 17 utama + 5 lampiran). Isi teks, urutan, ukuran, warna, tabel, dan grafik tiap slide diambil dari berkas itu dan ditanam di `packages/core/src/masterdeck/templat.ts`.
**Bergantung pada:**
- PDT dan M20 (perakit Laporan PDT bulanan dan mingguan — sumber semua angka toko)
- M6A Strategi (kategori, USP, kompetitor, kata kunci, quick win, pilar, fase, risiko, resource)
- Phase 0 (ID, audit, Role Matrix)

**Hubungan dengan modul lain:** Laporan PDT (M20) tetap laporan angka berkala ke klien. **Brand Deck (M22) sudah pensiun dan digantikan modul ini** (keputusan pemilik 2026-12-22, `docs/decisions/2026-12-22-pensiun-brand-deck.md`). Master Deck AM adalah satu-satunya deck presentasi klien di CDPS.

---

## 1. Background

Tim Account menyiapkan deck presentasi klien secara manual di PowerPoint untuk tiga pertemuan: **Onboarding** (klien baru), **Weekly** (review 15–20 menit), dan **Monthly** (evaluasi & rencana). Tim sudah menyepakati satu bentuk baku "3 in 1": satu deck 22 slide, dan tiap mode memakai sebagian slide-nya. Angka di dalamnya disalin tangan dari dasbor marketplace, padahal sebagian besar sudah ada di Laporan PDT.

Modul ini membuat deck itu di CDPS dengan tampilan yang sama dengan berkas tim, mengisi otomatis bagian yang datanya ada di sistem, dan membiarkan AM menyunting **semua** teks langsung di slide.

### 1.1 Prinsip yang tidak boleh dilanggar

1. **Bentuk = berkas tim.** 22 slide, kanvas 16:9 (1280×720), palet oranye MEA, tabel dan grafik yang sama. Grafik digambar ulang sebagai SVG/HTML dari angka yang tertulis di slide, bukan gambar tempel — jadi ikut berubah saat angkanya disunting.
2. **Semua teks bisa disunting.** Isi maupun teks baku (judul slide, kepala kolom, label kartu). Tidak ada teks yang terkunci.
3. **Tidak ada angka karangan.** Bidang angka yang sumbernya tidak ada di sistem tampil `[perlu data]` (status `p`) — tidak pernah nol, perkiraan, atau angka ilustrasi dari berkas tim.
4. **Asal-usul setiap teks terlihat.** Tiap bidang membawa status: `d` data sistem · `u` usulan mesin (turunan beraturan tertulis dari angka sistem) · `c` contoh (teks ilustrasi berkas tim, belum diganti) · `p` perlu data · `a` usulan AI yang belum ditinjau (§4.4) · `i` isian/konfirmasi AM. Teks baku templat tidak berstatus.
5. **Angka identik dengan Laporan PDT** untuk toko dan periode yang sama. Deck memakai perakit Laporan PDT, bukan agregasi tandingan.
6. **Deck yang masih berisi teks contoh tidak bisa menyamar sebagai final:** tampilan baca/cetak membawa pita "DRAF · n teks masih contoh" di slide yang bersangkutan. Usulan AI yang belum ditinjau diperlakukan sama: pita menyebut "n usulan AI belum ditinjau".
7. **Model bahasa tidak menulis fakta.** Model hanya boleh mengusulkan narasi analisa & rekomendasi (§4.4) — tidak pernah angka, fakta klien, riset pasar/kompetitor, suara konsumen, tanggal, PIC, atau komitmen. Tanpa data toko, model tidak dipanggil.

---

## 2. Bentuk deck

### 2.1 Slide dan mode

| No | Slide | Onboarding | Weekly | Monthly |
|---|---|---|---|---|
| — | Sampul "Master Deck" + penjelasan 3 in 1 | ✓ | ✓ | ✓ |
| 02 | Executive Summary — posisi bisnis brand | ✓ | ✓ | ✓ |
| 03 | Business Understanding — profil klien & posisi di siklus bisnis | ✓ | | |
| 04 | Scope of Work — Business Objective | ✓ | | |
| 05 | Store & Channel Audit — kesehatan toko & kontribusi kanal | ✓ | | ✓ |
| 06 | Performance Trend | ✓ | ✓ | ✓ |
| 07 | Traffic & Conversion — funnel konversi | ✓ | ✓ | ✓ |
| 08 | Market & Competitor — persona & market mapping | ✓ | | ✓ |
| 09 | Product & SKU — portofolio SKU | ✓ | | ✓ |
| 10 | Diagnosis — SWOT & akar masalah | ✓ | | ✓ |
| 11 | Gap & Priority | ✓ | | ✓ |
| 12 | Brand & Content — positioning & strategi konten | ✓ | | ✓ |
| 13 | Operational Execution — blueprint & jadwal LIVE | ✓ | ✓ | ✓ |
| 14 | Budget & Advertising | ✓ | ✓ | ✓ |
| 15 | Roadmap & Timeline 90 hari | ✓ | | ✓ |
| 16 | KPI & Measurement — scorecard | ✓ | ✓ | ✓ |
| 17 | Risk & Next Steps | ✓ | ✓ | ✓ |
| L1 | Lampiran — Market overview | ✓ | | ✓ |
| L2 | Lampiran — Competitor benchmark | ✓ | | ✓ |
| L3 | Lampiran — Consumer insight | ✓ | | ✓ |
| L4 | Lampiran — Data per channel | | ✓ | ✓ |
| L5 | Lampiran — Promo, retensi & proyeksi | ✓ | | ✓ |

Slide di luar mode tetap ada di dokumen dan terlihat di layar sunting (ditandai "di luar mode"), tetapi tidak ikut tampilan baca/cetak. AM boleh menyembunyikan slide mana pun dari cetakan.

### 2.2 Periode

- **Weekly:** satu minggu Senin–Minggu; `periode_mulai` wajib hari Senin. Selain itu `[periode weekly harus berupa tanggal hari Senin (YYYY-MM-DD)]`.
- **Monthly dan Onboarding:** satu bulan kalender; `periode_mulai` wajib tanggal 1. Selain itu `[periode harus berupa tanggal awal bulan (YYYY-MM-01)]`. Untuk Onboarding, bulan itu adalah bulan data acuan (baseline).
- Satu deck per **(toko, mode, periode)**. Membuat yang kedua ditolak `[master deck untuk toko, mode, dan periode ini sudah ada]`.
- Toko = satu `client_platform`. Hanya TikTok Shop dan Shopee (yang punya Laporan PDT, PDT-22); selain itu `[master deck hanya tersedia untuk toko TikTok Shop dan Shopee]`.

---

## 2A. Master Deck Lite (klien kecil, pertemuan pertama)

Permintaan pemilik 2026-12-22: versi yang lebih ringkas dari Master Deck untuk klien yang lebih kecil, mengikuti berkas contoh tim "Contoh Riset Awal CRO" (24 slide) termasuk gambarnya. Keputusan: `docs/decisions/2026-12-22-m23-master-deck-lite.md`.

### 2A.1 Bentuk
Mode kelima `lite`, skema dokumen sendiri `cdps.masterdeck.lite.v1`. 24 slide 16:9 (`t01`–`t24`), semuanya dicetak kecuali disembunyikan AM:

| Bagian | Slide |
|---|---|
| Pembuka | 01 sampul · 02 daftar isi · 03 ringkasan CRO · 04 profil toko dan SPK |
| Kondisi toko | 05 audit toko · 06 performa toko · 07 performa iklan · 08 AOV dan pesanan · 09 sumber traffic |
| Produk | 10 performa penjualan produk · 11 produk dominan · 12 produk potensial |
| Pasar dan kompetitor | 13 kata kunci · 14 produk terlaris kategori · 15 harga pasar · 16 analisis kompetitor |
| Rekomendasi CRO | 17 temuan dan kesenjangan · 18 rekomendasi SKU · 19 rekomendasi PDP · 20 hipotesis uji iklan · 21 rencana 30 hari · 22 risiko dan kesiapan KPI · 23 kesimpulan · 24 wawancara dan tindak lanjut |

Dipakai **satu kali, di pertemuan pertama**. Review mingguan/bulanan klien Lite cukup dengan Laporan PDT. Periode = satu bulan data acuan (tanggal 1); tren memakai bulan itu dan tiga bulan sebelumnya. Berlaku untuk Shopee dan TikTok Shop: susunannya sama, istilahnya mengikuti platform.

### 2A.2 Saran bentuk
Saat toko dipilih, layar menyarankan Lite atau Lengkap dari layanan klien yang tidak dibatalkan: **Lite** bila ada paket Basic dan tidak ada paket Premium / Pro / Growth; selain itu Lengkap. Tingkat dibaca dari `kontrak_paket_peta_jasa` dan nama layanan. Hanya saran — penyusun bebas memilih, dan server menerima bentuk mana pun.

### 2A.3 Aturan pengisi
Status asal-usul sama dengan §1.1. Fakta tambahan di luar payload Laporan PDT: pengembalian dana, pesanan dibatalkan (Shopee: basis `dibuat`; TikTok: penyebut `pesanan_penyebut_batal`), klik dan tayangan iklan (tanpa `meta_ads`), jumlah produk beriklan, dan penjualan per produk tiga bulan.

| Usulan mesin | Aturan |
|---|---|
| Pola produk | Tiga bulan: naik/turun konsisten; lonjakan bila bulan terakhir ≥ 3× bulan sebelumnya; naik lalu stabil bila penurunan terakhir ≤ 5%; selain itu fluktuatif. Satu bulan kosong → `[perlu data]` |
| Produk dominan | Omzet terbesar tiga bulan terakhir |
| Produk potensial | Dua konversi tertinggi di luar produk dominan, minimal 100 pengunjung |
| Peran SKU (18) | Dominan = Jaga; potensial = Dorong; sisanya = Uji |
| Status audit toko | Performa chat ≥ 70%, rating ≥ 4,5 → Baik; di bawahnya → Kurang |

**Datanya tidak ada di sistem** (tampil `[perlu data]` atau teks contoh, diisi AM/CRO): KPI dan pasal SPK, jumlah produk, pengikut, NIB, voucher, banner, performa chat TikTok, volume kata kunci, produk terlaris kategori, harga pasar setara, detail kartu pesaing, rating per produk, judul usulan.

### 2A.4 Gambar
Slide 05 (dua), 11, 12 (dua), 14, 15, dan 19 (satu per SKU) punya slot gambar. Sistem tidak mengambil screenshot sendiri: AM/CRO memilih berkas, menariknya ke slot, atau menempelnya (Ctrl+V). PNG/JPEG/WebP maks 3 MB; jenis dibaca dari isi berkas; layar memperkecil ke 1600 px. Angka penanda di screenshot toko (05) bisa digeser. Slot kosong tampil `[gambar belum diunggah]`.

Berkas di bucket privat `master-deck-gambar`, barisnya di `master_deck_gambar` (append-only: mengganti gambar menyimpan yang lama). Dokumen hanya menyimpan id gambar. Mengisi slot hanya lewat rute unggah; operasi `gambar` dari klien hanya boleh mengosongkan. Gambar keluar lewat rute yang memeriksa izin baca deck, tanpa signed URL.

### 2A.5 Catatan internal
Tiap slide punya catatan pembicara: Panduan bicara, Pertanyaan pendalaman, Sumber & URL, Detail tambahan. Tampil dan disunting di samping slide, dicetak sebagai dokumen A4 terpisah (`html?catatan=1`, nama berkas `INTERNAL-…`). **Tidak pernah ikut di tampilan klien atau PDF-nya**, dan tidak ikut hitungan status slide.

### 2A.6 Beda perilaku
Isian narasi AI (§4.4) tidak tersedia untuk Lite. Saat data disegarkan, daftar yang tidak memuat data sistem (risiko, pertanyaan, langkah, catatan) sepenuhnya milik AM: baris yang dihapus tidak muncul lagi.

---

## 3. Flow

### 3.1 Buat deck
AM memilih klien → toko → mode → periode. Server memuat **sumber** dalam satu transaksi: Laporan PDT periode deck, Laporan PDT periode sebelumnya (pembanding), tren empat periode (periode kosong di depan dibuang), data klien (nama toko, nama AM, platform aktif), dan Strategi versi Aktif/terbaru klien itu bila penyusun berhak membacanya. Mesin `isiDariSumber` menimpa templat dengan data itu, lalu deck disimpan dengan ID `MDK-YYYYMM-NNNN` (dibuat setelah validasi lolos) sebagai revisi 0.

### 3.2 Sunting
Deck tampil di dalam bingkai sebagai HTML yang sama dengan versi cetak. Klik teks → ubah → Enter (atau klik di luar) menyimpan; Esc membatalkan. Garis bawah berwarna menunjukkan status asal-usul. Grafik (batang, donut, funnel, matriks risiko, roadmap) membaca angka dari teks yang sama, jadi berubah begitu teksnya disimpan.

### 3.3 Operasi sunting
Satu simpan = daftar operasi = **satu revisi**:

| Operasi | Arti |
|---|---|
| `set` | Ubah satu bidang isi. Status menjadi `i`. Maksimal 600 karakter (`[teks terlalu panjang — maksimal 600 karakter per bidang]`). |
| `label` | Ubah teks baku (judul slide, kepala kolom, label). `null` = kembali ke bawaan. |
| `tambah` / `hapus` | Tambah/hapus baris tabel, poin, palang roadmap, titik peta. Maksimal 24 baris per larik (`[jumlah baris sudah mencapai batas maksimal]`). Area Scope of Work (slide 04) bebas ditambah/dihapus; tabelnya merapat otomatis di atas 7 area dan tombol tambah hilang pada 12 area (batas muat slide). |
| `konfirmasi` | Tandai teks contoh dan usulan AI sebagai sudah benar (`c`/`a` → `i`), satu slide atau seluruh deck. |
| `usul` | Tulis satu bidang sebagai usulan AI (status `a`) beserta `dasar`-nya. **Hanya ditulis server** lewat §4.4; dikirim klien lewat `/sunting` → `[perubahan deck tidak dikenali]`. |
| `sembunyi` | Sembunyikan/tampilkan satu slide dari tampilan cetak. |

Operasi hanya boleh menunjuk bidang yang ada di dokumen; selain itu `[bagian deck yang disunting tidak ditemukan]`. Bentuk operasi yang tidak dikenal: `[perubahan deck tidak dikenali]`. Setiap simpan membawa nomor revisi yang dilihat penyunting; bila deck sudah diubah orang lain, simpan ditolak `[deck sudah diubah orang lain — muat ulang lalu ulangi perubahan Anda]` dan tidak ada yang tertimpa.

### 3.4 Segarkan data
Menarik ulang Laporan PDT + Strategi. Bidang (dan larik) yang sudah disentuh AM (`i`) atau berisi usulan AI (`a`) dipertahankan; sisanya mengikuti data terbaru. Tabel area kerja dan kesiapan klien di slide 04 selalu dipertahankan utuh, termasuk baris yang dihapus AM. Tercatat sebagai satu revisi `segarkan`.

### 3.5 Cetak / PDF
Tampilan baca membuka dokumen HTML mandiri (nol permintaan jaringan; logo, gaya, skrip tertanam) dengan tombol **Unduh PDF** — satu slide per halaman 16:9.

---

## 4. Data

### 4.1 Dokumen `cdps.masterdeck.v1`
`{ schema, mode, isi, label, sembunyi }`. `isi` = satu objek per slide (`s01`…`s17`, `l1`…`l5`) yang daunnya string; status per bidang di peta `_s` objek induknya. `label` = timpaan teks baku. `sembunyi` = kunci slide yang disembunyikan. Mesin murni: `packages/core/src/masterdeck/`.

### 4.2 Tabel
- **`master_deck`** — `id` (`MDK-`), `client_id`, `client_platform_id`, `mode`, `periode_mulai`, `periode_selesai`, `isi` (dokumen terkini), `revisi`, `data_disegarkan_pada`, pembuat/pengubah. UNIQUE (`client_platform_id`, `mode`, `periode_mulai`). **Tanpa kolom status** — deck ini alat kerja, tidak punya siklus hidup, jadi tidak ada mesin status.
- **`master_deck_revisi`** — append-only (UPDATE/DELETE ditolak `forbid_mutation`). Revisi 0 `buat` menyimpan dokumen awal; `sunting` menyimpan daftar operasi; `segarkan` menyimpan dokumen sesudah data ditarik ulang. `master_deck.isi` selalu sama dengan dokumen `buat`/`segarkan` terakhir + operasi `sunting` sesudahnya (diuji).
- Setiap perubahan juga menulis satu baris `audit_log` (`master_deck.dibuat`, `master_deck.disunting`, `master_deck.data_disegarkan`, `master_deck.diisi_ai`).

Migrasi: `supabase/migrations/20270101170000_m23_master_deck.sql`. Tidak ada jalur hapus deck di v1. Kolom fakta PDT yang dibaca deck sejak parser versi 11: `supabase/migrations/20270101180000_pdt_panen_funnel_shopee_judul_video_jam_live.sql`.

### 4.3 Aturan usulan mesin (`u`)
- **Target = acuan + 20%** (KPI biaya: − 20%) — "aturan target MEA" berkas tim (slide 11). Acuan: periode berjalan untuk Onboarding, periode sebelumnya untuk Weekly/Monthly.
- **Capaian = aktual ÷ target** (KPI biaya dibalik); status `On track` ≥ 95%, `Perhatian` 85–94%, `Di bawah` < 85% (slide 16).
- **Status tren KPI** (slide 2): membaik → `On track`; memburuk ≤ 10% → `Perhatian`; lebih → `Di bawah target`.
- Kalimat tantangan, fokus, insight, dan temuan hanya merangkai angka sumber; tidak menyimpulkan sebab.
- **Slot LIVE terbaik** (slide 16, L4): sesi dikelompokkan ke blok 3 jam menurut jam MULAI dalam WIB (00–03 … 21–24); GMV per jam blok = Σ GMV ÷ Σ durasi; hanya blok dengan ≥ 2 sesi dan total ≥ 1 jam yang dinilai; pemenang = GMV per jam tertinggi (seri → sesi terbanyak → blok paling pagi). Sesi toko dan afiliasi digabung, cakupan yang sama dengan GMV LIVE Laporan PDT.
- **Video perlu dievaluasi** (L4): video AKUN TOKO periode deck dengan tayangan terbanyak yang GMV-nya nol (satu video).
- **Afiliator baru** (L4): kreator di data afiliasi periode deck yang tidak muncul di periode mana pun sebelumnya; kosong bila toko belum punya data afiliasi periode sebelumnya.

### 4.4 Isian narasi oleh model bahasa (usulan AI, status `a`)

Keputusan `docs/decisions/2026-12-22-m23-isian-narasi-ai.md`. Tombol **"Isi narasi dengan AI"** di penyunting meminta model bahasa mengusulkan teks untuk bidang yang masih berstatus contoh (`c`). Mesin murni: `packages/core/src/masterdeck/llm.ts`.

**Mati secara bawaan.** Butuh `MASTERDECK_LLM_ENABLED=1` DAN `ANTHROPIC_API_KEY` di environment API; selain itu rute menjawab 503 `[pengisian narasi dengan AI belum diaktifkan]`. Model bawaan `claude-sonnet-5-6` (`MASTERDECK_LLM_MODEL` untuk menggantinya).

**Daftar putih bidang** — hanya ini yang boleh diisi model, dan hanya bila statusnya `c` di slide yang tampil:

| Slide | Bidang |
|---|---|
| 02 | Peluang pertumbuhan |
| 07 | Arah konten per tahap AIDA |
| 10 | SWOT (S/W/O/T); hipotesis akar masalah + aksi per temuan |
| 11 | Major projects, Fill-ins, Low priority (Quick wins berasal dari Strategi) |
| 13 | Standar eksekusi per kanal |
| 15 | Teks palang roadmap baris kanal (bukan baris Momen promo / Review) |
| 17 | Aksi langkah berikutnya (bukan PIC / tanggal) |
| L4 | Aksi per kanal |

**Tidak pernah diisi model** (harus dari AM / data lain yang tidak ada di ekspor): profil & harapan klien (03), pasar & kompetitor (04), suara konsumen (08), margin/stok/usulan per SKU (09), positioning–hook–klaim–pilar (12), KPI/status/jadwal LIVE (13), unit economics & titik impas (14), tanggal momen promo (15), PIC & tanggal (17), risiko (17), L1–L3, L5, semua bidang angka, dan semua bidang `[perlu data]`.

**Yang dikirim ke model:** aturan + basis pengetahuan (bagian `system`, sama untuk semua klien di platform yang sama), lalu isi deck yang berstatus data/usulan mesin/isian AM, ringkasan Laporan PDT periode itu + pembanding + tren, Strategi klien, dan daftar bidang. Nama AM tidak dikirim. Teks contoh templat dan usulan AI terdahulu tidak dikirim sebagai fakta.

**Keluaran model tidak dipercaya.** Tiap bidang disaring server; yang gagal dibuang (bidang lain tetap jalan): path di luar daftar putih, ganda, kosong, melebihi batas karakter bidang (batas diuji tidak meluap dari kotak slide), berisi `[`/baris baru, atau memuat angka rupiah/persen/kelipatan (×) yang **tidak tertulis** di deck (status `d`/`u`/`i`) maupun basis pengetahuan.

**Aturan tulis.** Izin = izin sunting (§5). Izin dan revisi diperiksa sebelum model dipanggil; deck tanpa Laporan PDT → `[deck ini belum punya data toko — AI tidak mengisi narasi tanpa data]`; tidak ada bidang contoh tersisa → `[tidak ada teks contoh yang bisa diisi AI di deck ini]`. Tidak ada transaksi DB terbuka selama model bekerja; saat menulis, revisi diperiksa lagi — bila deck berubah selama itu → `[deck sudah diubah orang lain — muat ulang lalu ulangi perubahan Anda]` dan usulan dibuang. Model gagal/menolak/terpotong → 502 `[AI tidak berhasil menyusun narasi — coba lagi beberapa saat]`. Hasil = satu revisi `sunting` berisi operasi `usul` (tiap operasi menyimpan `dasar`), jadi dokumen tetap bisa dihitung ulang dari riwayat. `audit_log` `master_deck.diisi_ai` mencatat model yang melayani, token masuk/keluar/cache, jumlah bidang ditawarkan/diisi/ditolak per alasan — juga bila nol bidang lolos (token tetap terpakai).

**Sesudahnya.** Usulan AI bergaris toska di penyunting; layar menampilkan tabel usulan + dasarnya. AM menyunting (→ `i`) atau menandai benar (→ `i`). Selama masih ada `a`, tampilan cetak membawa pita DRAF.

**Basis pengetahuan** (keputusan `docs/decisions/2026-12-27-m23-kb-master-deck.md`): sari repo KB-Ecommerce di `docs/masterdeck-kb/` — `fundamental.md` untuk semua deck ditambah berkas platform toko deck itu (`tiktok-shop.md` atau `shopee.md`); KB platform lain tidak dikirim. Berkas dibaca saat runtime (teks tidak ditanam di kode; memperbarui KB = PR dokumen, aturan di `docs/masterdeck-kb/README.md`). Butir KB adalah kaidah kerja umum, bukan fakta toko: prompt memerintahkan temuan tetap dari data toko dan id sumber disebut di `dasar`. Angka rupiah/persen/× yang tertulis di KB sah dikutip (pagar angka), jadi daftarnya dikunci tes `apps/api/src/lib/masterdeck-kb.test.ts`. Bila berkas KB tidak terbaca, pengisian berjalan tanpa KB (rekomendasi dari data toko + Strategi saja) dan audit mencatat `jumlah_kb: 0`.

---

## 5. Izin

Menumpang predikat Laporan PDT — tidak ada aturan baru.

| Peran | Baca & cetak | Buat / sunting / segarkan |
|---|---|---|
| AM pemilik klien | ✓ | ✓ |
| SPV Account, Director | ✓ | ✓ |
| Divisi Ads (membantu AM, PDT-ADS-BANTU-AM) | ✓ | ✓ |
| OD | ✓ | — |
| Sales PIC klien itu; SPV Sales; Sales Admin | ✓ | — |
| Lead Account, untuk klien yang AM pemiliknya anggota timnya (mengikuti PDT-LEAD-TIM-BACA, 2026-12-18) | ✓ | — |
| Lainnya | — | — |

Selain itu `[anda tidak memiliki akses ke data ini]`. RLS `master_deck_sel` / `master_deck_revisi_sel` (plus lengan tim `master_deck_lead_tim` / `master_deck_revisi_lead_tim`) mencerminkan kolom baca; tulis hanya lewat domain (service role). Strategi hanya ikut mengisi deck bila penyusun berhak membaca Strategi itu (AM pemilik, SPV Account, OD, Director) — divisi Ads tetap bisa membuat deck, tetapi bagian Strategi dibiarkan templat.

Klien tidak mengakses modul ini (tidak ada jalur portal di v1); deck sampai ke klien sebagai PDF yang dipresentasikan AM.

---

## 6. API

| Method & path | Fungsi |
|---|---|
| `GET /api/v1/account/master-deck[?client_id=&client_platform_id=]` | Daftar deck yang boleh dibaca |
| `POST /api/v1/account/master-deck` `{client_platform_id, mode, periode_mulai}` | Buat deck |
| `GET /api/v1/account/master-deck/{id}` | Identitas + hitungan status per slide |
| `POST /api/v1/account/master-deck/{id}/sunting` `{revisi, ops[]}` | Terapkan operasi (satu revisi); balasan memuat HTML slide yang terkena |
| `POST /api/v1/account/master-deck/{id}/segarkan` `{revisi}` | Tarik ulang data |
| `POST /api/v1/account/master-deck/{id}/isi-ai` `{revisi}` | Usulan narasi dari model bahasa (§4.4); balasan = bentuk sunting + ringkasan `ai` (bidang ditawarkan/diisi/ditolak, usulan + dasar, model, token). 503 bila belum diaktifkan |
| `GET /api/v1/account/master-deck/{id}/html[?sunting=1][&download=1]` | Dokumen HTML deck (baca/cetak, atau sunting untuk penulis). `?catatan=1` = catatan internal deck Lite |
| `GET /api/v1/account/master-deck/saran?client_platform_id=` | Bentuk deck yang disarankan dari paket klien (§2A.2) |
| `POST /api/v1/account/master-deck/{id}/gambar` `{revisi, slot, data_base64}` | Isi satu slot gambar deck Lite (§2A.4); balasan = bentuk sunting. 503 bila penyimpanan belum siap |
| `GET /api/v1/account/master-deck/{id}/gambar/{gid}` | Byte satu gambar, untuk pembaca deck |

Layar: `web-internal` `/account/master-deck` (daftar + buat) dan `/account/master-deck/{id}` (penyunting).

---

## 7. Ketersediaan data per slide

`✓ sistem` = terisi otomatis. `usulan` = dihitung mesin dari angka sistem (bisa disunting). `✗ tidak ada` = **datanya tidak ada di CDPS** → tampil `[perlu data]`, diisi AM. `manual` = bagian kualitatif; templat berisi teks contoh yang wajib diganti AM.

| Slide | Terisi otomatis | Tidak ada datanya / manual |
|---|---|---|
| Sampul | Nama klien, platform, periode, nama AM | — |
| 02 Executive Summary | GMV, pesanan, konversi toko, AOV, ROI GMV Max / ROAS iklan, rasio biaya iklan + perubahan vs periode lalu (sistem); status, tantangan, fokus, target +20% (usulan) | **Peluang pertumbuhan** (manual) |
| 03 Business Understanding | Kategori, USP (Strategi); AOV; kanal aktif | **Posisi di siklus bisnis** (Seeding…Decline) · **target market** · **model bisnis** · **Why / How / What** — manual |
| 04 Scope of Work | Lama kontrak, kuota konten + KOL, budget iklan, frekuensi review (Strategi) | **Target GMV kontrak** · **tabel lingkup kerja & status** · **kesiapan klien** — manual |
| 05 Store & Channel Audit | Rating toko (Strategi); total GMV & kontribusi kanal (PDT); **pengembalian dana** periode ini + perubahan vs periode lalu (PDT, `refund` harian; status: turun/tetap → Baik, naik → Perhatian); respons chat & poin penalti (**Shopee saja**) | ✗ **Kirim ≤ 48 jam** · ✗ **Pengikut toko** · ✗ **Respons chat & pelanggaran akun TikTok** |
| 06 Performance Trend | GMV, biaya iklan, ROI/ROAS empat periode; judul & insight (usulan) | Sebab & fokus periode berikutnya — manual. **Weekly:** ✗ biaya iklan & ROI per minggu (fakta iklan PDT disimpan per bulan) |
| 07 Traffic & Conversion | Kunjungan toko, pesanan dibayar. **Shopee (bulanan, parser PDT versi 11):** *Impresi produk* = Σ "Produk Unik Dilihat", rasio klik = Σ "Produk Unik Diklik" ÷ Σ "Produk Unik Dilihat", *Tambah ke keranjang* = Σ "Pengunjung Produk (Menambahkan Produk ke Keranjang)" — ketiganya dijumlah PER PRODUK (orang yang melihat dua produk terhitung dua kali); *Checkout* = Σ "Pesanan Dibuat" tingkat toko → funnel lima langkah lengkap. **TikTok:** tambah ke keranjang dari Ads Manager Showcase | ✗ **Impresi produk TikTok** (tingkat toko) · ✗ **Checkout TikTok** · rasio antar-tahap yang bergantung padanya. **Weekly Shopee:** ✗ impresi & keranjang (fakta produk disimpan per bulan). Tabel AIDA — manual |
| 08 Market & Competitor | Nama kompetitor (Strategi) | **Persona** · **posisi tiap brand di peta harga × USP** · **pelajaran dari kompetitor** — manual |
| 09 Product & SKU | Hero & Slow Moving (usulan dari SKU teratas & kuadran PDT); **sumbu margin dari Interview & Riset Awal** (Strategi B-3.3 margin per SKU unggulan): margin ≥ ambang → Hero, di bawahnya → Traffic Puller. Ambang = margin kotor brand (Strategi A-3), bawaan 30% bila kosong | Margin yang TIDAK diisi AM di Strategi → kotaknya meminta AM menulis **perkiraan** (`[tulis perkiraan: …]`), tidak dikarang mesin. **Margin Puller** selalu perkiraan (daftar Strategi hanya memuat SKU terlaris). Strategi produk — manual |
| 10 Diagnosis | Baris temuan (usulan dari angka) | **SWOT** · **akar masalah** · **aksi** — manual |
| 11 Gap & Priority | Posisi sekarang (sistem), target & gap +20% (usulan); Quick Wins & Major Projects (Strategi) | **Fill-ins** · **Low priority** — manual |
| 12 Brand & Content | Pesan utama (USP), batasan klaim, minimal konten/bulan (Strategi) | **Positioning statement** · **pilar konten & porsinya** · **hook** · **reason to believe** — manual |
| 13 Operational Execution | Target KPI LIVE, afiliasi, iklan (usulan) | **Blueprint per kanal** · ✗ **jadwal LIVE mingguan** (tidak ada jadwal host di sistem) — manual |
| 14 Budget & Advertising | Syarat scale (usulan); tiga skenario GMV (usulan; bulanan saja) | ✗ **Break-even ROI & profit kontribusi** (butuh margin) · aturan stop/hold — manual |
| 15 Roadmap & Timeline | Nama tiga fase (Strategi) | **Isi & posisi palang roadmap, PIC** — manual |
| 16 KPI Scorecard | Baseline, target +20%, aktual, capaian, status untuk GMV, pesanan, ROI/ROAS, konversi, GMV LIVE/jam, kreator menjual, konten tayang; **jam LIVE terbaik = slot 3 jam ber-GMV/jam tertinggi** (§4.3; bila belum ada slot yang memenuhi syarat: jam mulai sesi ber-GMV tertinggi, WIB), kreator teratas, SKU teratas; **konten winning = 5 video dengan penjualan tertinggi, video toko + afiliasi digabung** (bulanan); promo terbaik (**Shopee saja**) | ✗ **promo terbaik TikTok**. **Shopee:** ✗ konten winning & konten tayang (ekspor Video Shopee hanya ringkasan akun, tanpa rincian per video) · ✗ GMV LIVE/jam (ekspor LIVE Shopee tanpa durasi). **Weekly:** ✗ ROI, GMV LIVE/jam, kreator menjual, konten tayang per minggu |
| 17 Risk & Next Steps | Risiko + mitigasi + kemungkinan (Strategi) | **Dampak tiap risiko** · **langkah berikutnya, PIC, tenggat** — manual |
| L1 Market overview | Kata kunci utama, tanggal besar (Strategi) | ✗ **Ukuran pasar, pertumbuhan kategori, volume pencarian** |
| L2 Competitor benchmark | Nama, harga, terjual/bulan, rating, aktivitas kompetitor (Strategi); hero product & rating klien | Baris lain (USP, kekuatan konten, celah) — manual |
| L3 Consumer insight | — | Seluruhnya manual (✗ tidak ada data ulasan / riset konsumen di sistem) |
| L4 Data per channel | Video: GMV, CTR ke produk, jumlah video, **median tayangan video toko, video terlaris berikut judulnya, video toko bertayangan terbanyak tanpa penjualan** (usulan "perlu dievaluasi"; kartu hanya muat satu video per catatan — lima terlaris lengkapnya di slide 16); Shopee: GMV & CTR dari ringkasan Video Shopee. LIVE: GMV, jam, GMV/jam, **CTOR = Σ pesanan dibayar ÷ Σ klik produk** (TikTok), **slot terbaik**, host terbaik. Afiliasi: GMV, kontribusi, kreator menjual, kreator teratas, **afiliator baru** (kreator yang baru pertama kali muncul di data afiliasi toko; butuh ≥ 1 periode sebelumnya). Iklan: biaya, ROI/ROAS, GMV, **biaya per pesanan** (TikTok: angka Laporan PDT) | ✗ **kreatif iklan terbaik** · ✗ **stok aman / operasional toko** · ✗ retensi LIVE. **Shopee:** ✗ median tayangan, jumlah & daftar video · ✗ jam LIVE, GMV/jam, CTOR LIVE. **Weekly:** seluruh slide ini `[perlu data]` |
| L5 Promo, retensi & proyeksi | — | Seluruhnya manual (✗ kalender promo, repeat order, proyeksi) |

**Catatan Weekly.** Laporan PDT mingguan hanya memuat KPI toko harian (GMV, pesanan, pengunjung, konversi). Iklan, LIVE, video, afiliasi, dan produk disimpan PDT satu slot per bulan, jadi tidak bisa dipotong per minggu (PDT-MINGGUAN) — di deck Weekly bagian itu `[perlu data]` dan tidak dipinjam dari angka bulanan.

---

## 8. Batasan v1 (belum dikerjakan — perlu keputusan bila ingin)

1. **Target dari Strategi/Plan.** Target deck memakai aturan +20% berkas tim; target GMV/ROAS per bulan di Strategi (D-2) dan Plan belum ditarik otomatis.
2. **Portal klien.** Tidak ada publikasi/portal; deck dibagikan sebagai PDF.
3. **Sumber data baru** untuk bidang `✗` di §7. Hasil pemeriksaan ekspor nyata 2026-12-19 (Produk Shopee; Video/LIVE toko & afiliasi dan Iklan LIVE TikTok): **(a) kolom yang ada di ekspor — SUDAH dipanen sejak parser PDT versi 11** (`docs/decisions/2026-12-19-pdt-panen-funnel-shopee-judul-video-jam-live.md`, migrasi `20270101180000`): Shopee *Produk Unik Dilihat/Diklik* dan *Pengunjung Produk (Menambahkan Produk ke Keranjang)*; TikTok *Informasi Video* (judul), *Waktu Live* sebagai jam siaran (dianggap WIB), *Klik Produk* + *Pesanan Dibayar* LIVE (penyusun CTOR). Batch lama terisi lewat proses-ulang otomatis selama paket mentahnya masih tersimpan; yang paketnya sudah dihapus perlu diunggah ulang. **(b) yang sudah tersimpan — SUDAH disambungkan**: afiliator baru, biaya per pesanan iklan, pengembalian dana. **(c) tidak ada di ekspor mana pun — tetap isian AM**: kirim ≤ 48 jam, pengikut toko, respons chat & pelanggaran TikTok, impresi produk tingkat toko & checkout TikTok, promo terbaik TikTok, kreatif iklan terbaik, stok, ukuran pasar, teks ulasan; Shopee: rincian per video dan durasi LIVE. *Impresi produk* TikTok tersimpan PER PRODUK (`pdt_fact_sku_period.impresi`); menjumlahkannya seperti Shopee belum diputuskan pemilik.
4. **Hapus deck / salin deck dari periode lalu.**
5. **Unggah gambar** (foto produk, tangkapan layar) ke slide.

---

## 9. Tes

- `packages/core/src/masterdeck/masterdeck.test.ts` — struktur 22 slide & slide per mode; format/parse angka; setiap bidang bisa disunting dan tidak ada jalan menulis di luar bidang; pengisi data (bulanan, mingguan, onboarding, tanpa data) tidak membawa angka ilustrasi ke bidang data; penyaji mandiri, aman dari HTML titipan, tampilan baca tanpa perangkat sunting.
- `packages/domain/src/masterdeck.db.test.ts` — izin per peran, validasi sebelum ID, angka deck = payload Laporan PDT, satu deck per (toko, mode, periode), kunci optimistik, riwayat append-only + hitung ulang dari riwayat, CHECK skema, segarkan data, RLS per peran.
- `apps/api/src/app/api/v1/account/master-deck/route.test.ts` — auth, status galat + pesan BI, bentuk snake_case, header dokumen HTML; `isi-ai` mati secara bawaan (503) dan menolak 404/403/409/400 sebelum model dipanggil.
- `packages/core/src/masterdeck/llm.test.ts` — daftar putih bidang & yang dilarang, pagar angka, saringan keluaran, status `a` (pita, konfirmasi, segarkan), prompt deterministik dan tanpa nama AM.
- `masterdeck.db.test.ts` (bagian isi AI, pemanggil model palsu) — operasi `usul` dari klien ditolak, izin/revisi sebelum model, satu revisi + audit token, bentrok selama model bekerja, keluaran rusak, deck tanpa data.
- `packages/core/src/masterdeck/lite.test.ts` — deck Lite: 24 slide, isi dari sumber, catatan internal tidak pernah di dokumen klien, slot gambar, segarkan data. Bagian DB-nya di `masterdeck.db.test.ts`, rutenya di `route.test.ts`, penyimpanannya di `apps/api/src/lib/masterdeck-storage.test.ts`.
