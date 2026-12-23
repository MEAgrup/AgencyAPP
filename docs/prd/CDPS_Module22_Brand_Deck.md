# CDPS — Module 22: Brand Analysis & Roadmap 90 Hari ("Brand Deck")

> ⛔ **PENSIUN 2026-12-22 — digantikan Master Deck AM (M23, `CDPS_Module23_Master_Deck_AM.md`).** Dokumen ini disimpan sebagai riwayat; jangan bangun dari sini. Keputusan: `docs/decisions/2026-12-22-pensiun-brand-deck.md`.

**Status:** DISETUJUI pemilik 2026-11-26 ("Setuju PRD dan OA-1–OA-10"). Fase 2 (mesin murni) berjalan.
**Keputusan dasar:** K1–K19 disetujui pemilik 2026-11-26. Berkasnya `docs/decisions/2026-11-26-m22-k*.md`. Nilai bawaan OA-1..OA-10 disetujui 2026-11-26: `docs/decisions/2026-11-26-m22-oa-nilai-bawaan.md`.
**Rujukan isi:** `docs/brand-deck/TEMPLATE_v1.md` (aturan isi tiap slide) dan `docs/brand-deck/SAMPEL_SMO_Wellness.pdf` (sampel 22 slide). Bila PRD ini dan template berbeda, **PRD ini yang berlaku**, dan setiap perbedaan disebut di §2.12.
**Audit sumber:** `docs/brand-deck/AUDIT_FASE0.md`.
**Bergantung pada:**
- PDT dan M20 (fakta toko, perakit laporan, definisi GMV/CVR, trio kiriman-narasi-publikasi)
- M6A Strategi (isi, tier visibilitas, versi)
- M6B Plan (periode, baris aksi, target terpakai)
- M4 kontrak
- Phase 0 (ID, `sm_transition`, audit, notifikasi, Role Matrix)

---

## 1. Background

Sales MEA menjanjikan "Brand Analysis" dan "Brand Roadmap" kepada klien premium. Sampai sekarang AM menyusunnya manual di Canva atau Google Slides. Akibatnya struktur berbeda tiap klien, kualitasnya berbeda tiap AM, dan ada tiga jenis salah hitung yang berulang:

1. target tanpa pendorong, atau pendorong yang tidak menghasilkan target bila dikalikan;
2. membandingkan 22 hari dengan sebulan penuh;
3. kuota kerja di satu slide berbeda dengan slide lain dan dengan Strategi.

Hampir semua angka yang dibutuhkan sudah ada di CDPS: fakta PDT dari export marketplace, Strategi M6A yang disetujui, Plan M6B, dan Interview. Modul ini adalah **lapisan perakit dan penyaji** di atas data itu, bukan modul input baru. Satu deck menjawab dua janji sales sekaligus:

- **Brand Analysis** = slide A1–A6, ditambah B1–B2 per channel.
- **Brand Roadmap** = slide T, B3–B6 per channel, ditambah C1–C2.

AM hanya mengisi yang memang tidak punya rumah di sistem (§2.7).

### 1.1 Prinsip yang tidak boleh dilanggar

- **Tidak ada angka karangan.** Nilai tanpa sumber berstatus `perlu_data` dan tampil sebagai penanda "Perlu data: …". Tidak pernah diisi nol atau perkiraan.
- **Angka identik dengan Laporan PDT** untuk periode dan platform yang sama. Deck memakai ulang perakit PDT, bukan agregasi tandingan.
- **Yang klien terima selalu berasal dari snapshot beku**, dan mode klien tidak pernah membangun blok internal.

---

## 2. Rules

### 2.1 Entitas, irama, dan jenis kiriman (K8)

1. **Satu `brand_deck` per (kontrak, siklus 90 hari).** Siklus dimulai dari `periode_mulai`, yaitu `tanggal_mulai` Plan periode 1 atau, bila Plan belum ada, `strategi.tanggal_mulai_siklus`. Siklus berakhir di `periode_akhir` = mulai + 3 bulan kalender − 1 hari.
2. **Satu deck memiliki banyak kiriman.** Kiriman adalah snapshot beku dan **tidak pernah diubah**. Ada dua jenis kiriman:

   | `jenis` | Isi | Dipakai |
   |---|---|---|
   | `penuh` | Seluruh struktur §2.2 | Saat onboarding siklus, dan bila AM merakit ulang deck penuh |
   | `evaluasi` | Sampul + B6 per channel | Review bulanan (template §2 C2, "Review bulanan memakai slide B6") |

3. **Mengubah angka berarti kiriman baru.** Kiriman baru diisi `menggantikan_kiriman_id`. Mengubah kata cukup dengan revisi narasi baru, bila publikasinya masih `[Draf]` (§2.8).
4. **Brand Analysis wajib dirakit ulang** (kiriman `penuh` baru) setiap awal siklus 90 hari berikutnya. Deck siklus berikutnya adalah `brand_deck` baru.

### 2.2 Struktur deck

| Kode | Slide | Bagian | Berulang per channel |
|---|---|---|---|
| `S0` | Sampul | — | tidak |
| `A1` | Ringkasan eksekutif | BRAND ANALYSIS | tidak |
| `A2` | Peta bisnis dan ketergantungan channel | BRAND ANALYSIS | tidak |
| `A3` | Produk dan harga | BRAND ANALYSIS | tidak (memakai channel terbesar, §2.6) |
| `A4` | Kompetitor dan pasar | BRAND ANALYSIS | tidak |
| `A5` | Audiens dan pesan | BRAND ANALYSIS | tidak |
| `A6` | Diagnosa dan peluang prioritas | BRAND ANALYSIS | tidak |
| `T` | Tesis pertumbuhan | — | tidak |
| `B1` | Audit performa dan baseline | per channel | **ya** |
| `B2` | Audit iklan dan pohon target | per channel | **ya** |
| `B3` | Roadmap 90 hari | per channel | **ya** |
| `B4` | Timeline per minggu | per channel | **ya** |
| `B5` | Papan target dan risiko | per channel | **ya** |
| `B6` | Evaluasi berjalan | per channel | **ya** |
| `C1` | Komitmen dua pihak dan anggaran | KESEPAKATAN | tidak |
| `C2` | Ritme review dan langkah berikutnya | KESEPAKATAN | tidak |

- **Channel deck** dipetakan dari `client_platforms` aktif (K16). Ada dua nilai:
  - `shopee` = Shopee.
  - `tiktok` = "TikTok Shop dan Tokopedia". Channel ini dihitung satu, dengan GMV TikTok Shop (`kanal='tiktok'`) dan Tokopedia (`kanal='tokopedia'`) dipisah lalu dijumlah.
- **Jumlah slide kiriman `penuh`:** 8 + 6 × jumlah channel + 2. Dua channel = 22 slide, satu channel = 16 slide.
- **B6 hanya dibangun bila bulan berjalan berada di dalam siklus** (K15). Di kiriman onboarding, bulan berjalan biasanya mendahului siklus, sehingga B6 tidak dibangun. Akibatnya dua channel menjadi 20 slide, satu channel 15 slide. Ini disengaja dan dicatat di `meta.strukturVarian`.
- **Mode brand baru (K18)** berlaku bila semua channel di Strategi berstatus `Belum Aktif`, **atau** tidak ada batch PDT `verified` untuk channel itu dalam 120 hari terakhir. Dalam mode ini:
  - B1 dan B6 tidak dibangun untuk channel itu.
  - A4 dibangun dua slide (`A4` pasar dan `A4b` kompetitor).
  - B2 berisi asumsi (`strategi_assumption`, D-8) dan target peluncuran dari `strategi_target`, bukan audit iklan.
  - `meta.mode = 'brand_baru'` bila semua channel memenuhi syarat; `'campuran'` bila sebagian.
- **Fase sama untuk semua channel (K19).** B3 tiap channel memakai fase `strategi_fase` yang sama. Aksi per fase diambil per channel (§2.5 B3), dan nama fase per channel adalah slot narasi yang boleh disunting AM.

### 2.3 Periode dan tanggal potong

1. **Tanggal potong per sumber** dicatat di `meta.tanggalPotong`:

   | Sumber | Tanggal potong |
   |---|---|
   | `toko` | Tanggal terakhir di `harian.titik` laporan PDT bulan berjalan |
   | `iklan` | `periode_selesai` batch `verified` terbaru yang memuat modul iklan |
   | `affiliate` | `periode_selesai` batch `verified` terbaru yang memuat modul affiliate |

   Tanggal potong ditentukan **per channel**.

   **Penyeragaman (keputusan 2026-11-26 m22-tanggal-potong-seragam).** Tanggal potong efektif bulan berjalan satu channel = tanggal **paling awal** di antara ketiga sumber di atas. Data toko (harian) dipotong pemuat domain ke tanggal itu. Iklan dan affiliate disimpan PDT per periode dan tidak bisa dipotong per tanggal; bila tanggal potongnya lebih panjang dari tanggal efektif, sumber itu **tidak dipakai** untuk bulan berjalan (`perlu_data`, `meta.strukturVarian` `iklan_berjalan_tidak_dipakai:<channel>` / `affiliate_berjalan_tidak_dipakai:<channel>`, QC-2 peringatan) dan tidak pernah diperkirakan. Bila data toko masih lebih panjang dari tanggal efektif, `meta.strukturVarian` memuat `toko_belum_dipotong:<channel>` dan QC-2 gagal.
2. **Baseline** = bulan kalender penuh terakhir sebelum tanggal potong `toko`. **Tiga bulan penuh** = baseline dan dua bulan sebelumnya. **Bulan berjalan** = bulan tanggal potong, bila tanggal potong bukan hari terakhir bulan itu.
3. **Rata-rata harian** dihitung dari jumlah hari yang datanya ada (`harian.hariTerisi`) untuk sumber toko. Untuk iklan dan affiliate, pembaginya adalah jumlah hari dari awal bulan sampai tanggal potong efektif channel (butir 1), yang setelah penyeragaman sama untuk semua sumber yang dipakai.
4. **Perbandingan bulan berjalan dengan bulan penuh selalu memakai rata-rata harian.** Field yang membandingkan total parsial dengan total penuh ditolak oleh QC-2.

### 2.4 Sumber angka PDT (K13, K4, K14)

1. **Bulan penuh** memakai payload `pdt_laporan_kiriman` bulanan terbaru berstatus `[Terbit]` untuk (`client_platform_id`, bulan) itu, bila ada. Sumber dicatat `pdt_kiriman:<id>`. Bila tidak ada kiriman terbit, angka dirakit langsung lewat perakit PDT dengan sumber `pdt_fakta:<batch_id terbaru>`.
2. **Bulan berjalan** selalu dirakit langsung, karena tidak pernah ada kiriman bulanan untuk bulan yang belum selesai.
3. **Perakitan langsung memakai varian perakit PDT yang tidak menulis kuadran** (§6.3, perubahan PDT yang disetujui lewat K13). Varian ini membaca `pdt_fact_sku_period.kuadran` yang tersimpan. Perakit TikTok yang tidak menemukan `pdt_benchmark` aktif menghasilkan `perlu_data` untuk bulan itu, bukan galat.
4. **Basis GMV mengikuti Laporan PDT sepenuhnya** (K4):

   | Platform | Basis GMV |
   |---|---|
   | Shopee | `siap_dikirim` |
   | TikTok Shop | `net` kotor, `kanal='tiktok'` |
   | Tokopedia | `net` kotor, `kanal='tokopedia'` |

   - **GMV gabungan** TikTok Shop + Tokopedia **boleh** dijumlah di Bagian B channel `tiktok`, dengan label "GMV gabungan".
   - Porsi channel di A2 menjumlah lintas basis, dan slide wajib membawa catatan kaki "Basis GMV mengikuti dasbor tiap platform".
5. **CVR toko = angka Laporan PDT, dibaca dari payload laporan, tidak dihitung ulang** (K14; keputusan 2026-11-26 m22-cvr-ikuti-laporan-pdt). Nilai = `kpi.cvr` (`persen5(pembeli ÷ pengunjung)`), label "CVR toko (pembeli / pengunjung)" sama dengan Laporan PDT; sumber `…#kpi.cvr`. CVR per SKU = `produk.top[].cvr` Laporan PDT (Shopee: pesanan dibuat ÷ pengunjung produk; TikTok: `ctor` atau pesanan ÷ klik); sumber `…#produk.cvr`. Kolom platform "Tingkat Konversi Pesanan" (`pdt_fact_shop_daily.cr`, mis. Shopee Oktober 3,75%) tidak ditampilkan Laporan PDT dan karena itu **tidak dipakai** deck.
6. **Penjualan dari iklan** = Σ`pdt_fact_ads.gmv` dengan `tujuan='lower'` (dashboard iklan), sumber yang sama dengan blok `iklan` PDT. Angka Wawasan Bisnis tidak tersedia di sistem; AM boleh mengisinya sebagai isian `wawasan_*` (§2.7), dan isian itu **hanya** tampil sebagai catatan selisih di mode internal (template §4 butir 4), tidak pernah menggantikan angka utama.
7. **GMV affiliate Shopee** = omzet AMS dari blok `afiliasi` PDT (`pdt_fact_creator_period`). Angka "Live & Video Affiliate" Wawasan Bisnis berlaku sama dengan butir 6.
8. **Turunan dari fakta** (creator ≥ Rp1 jt, porsi pembeli lama, ROAS per SKU, klik, tayangan) dibaca lewat pembaca `pdt-prefill.ts` yang sudah diekspor, dengan **filter basis, kanal, dan periode yang sama** dengan pembaca laporan. Kesamaan ini dibuktikan oleh tes kecocokan di Fase 3 (§6.6).

### 2.5 Isi tiap slide (spesifikasi field)

**Notasi kolom:**

- **Field:** nama field di `slides[].data`.
- **Status:** status bawaan nilai bila sumbernya ada (§3.2): `terisi` (dibaca apa adanya), `turunan` (rumus), atau `usulan` (usulan mesin atau AM).
- **Wajib:** bila sumber kosong, nilai menjadi `perlu_data`. Untuk slide wajib (§2.9 QC-8), kekosongan ini membuat QC **gagal**.

Semua nilai uang dalam rupiah penuh. Semua persen disimpan sebagai pecahan, misalnya `0.0375`. Pemformatan hanya terjadi di penyaji (§2.11).

#### S0 · Sampul

| Field | Sumber | Status |
|---|---|---|
| `namaBrand` | `strategi.nama_brand` (A-1); bila kosong `clients.toko` | terisi |
| `channel[]` | label channel deck (§2.2) | terisi |
| `periode` `{mulai, akhir}` | `brand_deck.periode_mulai/periode_akhir` | terisi |
| `tanggalPotong` | `meta.tanggalPotong.toko` paling lama di antara channel | turunan |
| `jenis` | `penuh` atau `evaluasi` | terisi |

#### A1 · Ringkasan eksekutif (dirakit paling akhir)

| Field | Sumber | Status |
|---|---|---|
| `temuan[3]` `{angka: Nilai, judul, kalimat}` | Mesin memilih tiga dari kandidat A6, B1, dan B2 dengan urutan prioritas §4.1 | turunan |
| `target[]` per channel `{baseline, bulan1, bulan2, bulan3}` | B2 `target` | turunan |
| `prioritas[3]` | Nama fase B3, satu per fase | terisi |
| `kebutuhanKlien[3]` `{item, tanggal}` | Tiga butir C1 `kewajibanKlien` dengan tanggal terdekat | terisi |

#### A2 · Peta bisnis dan ketergantungan channel

| Field | Sumber | Status |
|---|---|---|
| `gmvPerChannel[channel][bulan]` | PDT `kpi.gmv` (Tokopedia dari blok `tokopedia.gmv`) untuk tiga bulan penuh dan bulan berjalan; bulan berjalan diberi `periode` parsial | terisi |
| `porsiChannel[channel]` | GMV channel ÷ Σ GMV, bulan baseline | turunan |
| `sumberPenjualan.tiktok` | PDT `kanal` TikTok: LIVE, Video, Kartu Produk (porsi boleh berjumlah > 100%, rumus 14) | terisi |
| `sumberPenjualan.shopee` | PDT `kanal` Shopee: Shopee Ads, Affiliate, Meta CPAS, Shopee Video. "Sumber kunjungan" tidak dipanen sehingga **tidak ditampilkan** (bukan `perlu_data`) | terisi |
| `porsiPenjualanIklan[channel]` | Penjualan iklan ÷ GMV, bulan baseline (§2.4.6) | turunan |
| `biayaTerhadapGmv[channel]` | Biaya iklan ÷ GMV, bulan baseline | turunan |
| `metaCpas[bulan]` `{biaya, penjualan, roas}` | PDT blok `metaCpas` | terisi; `perlu_data` bila berkas Meta tidak diunggah, dengan petunjuk "unggah export Meta Ads Manager di batch Shopee" |

#### A3 · Produk dan harga

- **Channel:** channel dengan GMV baseline terbesar.
- **Periode dan basis:** bulan baseline. Untuk Shopee basisnya `siap_dikirim`.
- **SKU yang ditampilkan:** 5–10 SKU teratas menurut GMV. Jumlahnya ditentukan konfigurasi `a3_sku_maks` (bawaan 6).

| Field | Sumber | Status |
|---|---|---|
| `sku[]` `{nama, gmv, kontribusi, cvr, roasIklan, biayaIklan, margin, peran, listingGrup}` | `pdt_fact_sku_period` (`gmv`); `cvr` = Laporan PDT `produk.top[].cvr` (§2.4.5); iklan per SKU dari `pdt_fact_ads` dikelompokkan per `platform_product_id` atau `sku_id` | `gmv`, `cvr` terisi; `kontribusi`, `roasIklan` turunan |
| `sku[].margin` | `strategi_channel.top_sku[].margin_persen` (B-3.3), dicocokkan **nama persis** setelah normalisasi spasi dan huruf; tidak cocok → `perlu_data` "Margin per SKU dari klien (Strategi B-3.3)". **Tidak pernah** dari Interview (K2) | terisi |
| `sku[].peran` | Aturan §4.2 (kuadran tersimpan + kontribusi) | usulan |
| `sku[].listingGrup` | Isian `listing_grup` (§2.7) | terisi bila ada |
| `temuan.porsiGmvPahlawan` | Σ kontribusi SKU Pahlawan; bila Pahlawan tergabung dalam satu `listingGrup`, dijumlahkan per grup | turunan |
| `temuan.porsiBiayaIklanPahlawan` | Σ biaya iklan SKU Pahlawan ÷ Σ biaya seluruh iklan `tujuan='lower'` channel itu | turunan |
| `perluKonfirmasi[]` | SKU dengan kontribusi bulan baseline ≥ `qc_stok_kontribusi_min` (bawaan 1%) dan GMV bulan berjalan = 0 (sama dengan QC-7) | turunan |
| `roasImpas` | 1 ÷ margin, per SKU; **hanya mode internal** (K2) | turunan |

#### A4 · Kompetitor dan pasar

| Field | Sumber | Status |
|---|---|---|
| `kompetitor[≤5]` `{nama, hargaPerSatuan, satuan, rating, terjualPerBulan, aktivitas[], tanggalPengamatan}` | `strategi_channel.kompetitor` (B-9.1, diperluas K6, §6.1); `hargaPerSatuan` = `harga_sebanding ÷ isi_kemasan` | `rating`, `aktivitas`, dan `tanggalPengamatan` terisi; `hargaPerSatuan` turunan; kosong → `perlu_data` |
| `tokoSendiri` | Baris yang sama untuk klien: `rating_toko`; harga SKU Pahlawan | terisi |
| `posisiGmvKategori` | Isian `posisi_gmv_kategori` `{peringkat[], tanggal, sumber}` | terisi |
| `kataKunci[≤10]` `{keyword, volume}` | `keyword` dari `strategi_channel.top_keyword` (B-5.4); `volume` dari isian `volume_kata_kunci` | `volume` tanpa isian → `perlu_data` "riset kata kunci Shopee" |
| `celah` | `strategi_channel.celah_kompetitor` (B-9.3) | terisi |

#### A5 · Audiens dan pesan

| Field | Sumber | Status |
|---|---|---|
| `kelompokPembeli[≤2]` `{nama, porsiGmv, usia, kota, pemicu}` | `porsiGmv` = Σ GMV SKU dalam isian `lini_produk` ÷ GMV baseline; `usia`, `kota`, `pemicu` dari isian `persona` | `porsiGmv` turunan; tanpa isian → `perlu_data` |
| `porsiPembeliLama[bulan]` | (Σ`pembeli` − Σ`pembeli_baru`) ÷ Σ`pembeli`, Shopee, bulan baseline dan bulan berjalan; TikTok → tidak ditampilkan (tidak ada data) | turunan |
| `kutipanUlasan[3]` | Isian `kutipan_ulasan` | terisi |
| `pesanUtama` | Isian `pesan_utama`; usulan awal dari `strategi.usp[0]` (A-5) | terisi/usulan |
| `klaimBoleh[]` | Isian `klaim_boleh` | terisi |
| `klaimTidakBoleh[]` | `strategi.pantangan_klien` (A-11) ∪ isian `klaim_tidak_boleh` | terisi |
| `wajibKlaim` | `true` bila kategori klien termasuk wellness, kecantikan, atau makanan (`strategi.kategori_utama`, dipetakan konfigurasi `kategori_wajib_klaim`) | turunan |

#### A6 · Diagnosa dan peluang prioritas

| Field | Sumber | Status |
|---|---|---|
| `hambatan[channel]` `{jenis, bukti[2]: Nilai, catatan}` | `jenis` dari `strategi_diagnosa.bottleneck` (C-1, enum diperluas K17, §6.2) per channel; `bukti` dipilih mesin dari B1/B2 sesuai tabel §4.3; `catatan` dari `strategi_diagnosa.alasan` | `jenis`, `catatan` terisi; `bukti` turunan |
| `peluang[≤5]` `{aksi, dampak, divisi}` | Urutan: `pdt_usulan` aktif (aksi dari katalog, divisi `divisi_tujuan`, dampak = `target_nilai − nilai_sekarang` bila satuannya rupiah), lalu `strategi_quick_win` (aksi, `pic_divisi`, dampak dari `dampak_diharapkan`) | `aksi`, `divisi` terisi. `dampak`: turunan bila ada dasar hitung; selain itu teks "diisi setelah uji" dari slot narasi, **tanpa angka** |
| `tidakDikerjakan[≤2]` | `strategi_pillar` jenis `tidak_dikerjakan` (E-11): `aksi` + `target` sebagai alasan | terisi |

#### T · Tesis pertumbuhan

| Field | Sumber | Status |
|---|---|---|
| `arah` | `strategi.growth_thesis` (E-1). QC-12 memberi peringatan bila lebih dari 12 kata | terisi |
| `bukti` | Kalimat mesin dari pohon target channel terbesar: "Bila GMV mencapai target dengan biaya iklan sekitar {biayaDitahan} per bulan, ROAS bergerak dari {roasBerjalan} ke {e1}, {e2}, dan {e3}." `biayaDitahan` = realisasi iklan (rumus 8), bukan F-1. Tampil bila efisiensi tersirat tampil (ikut D-2); bila D-2 tidak dibagikan, slot kosong dan slide T hanya memuat kalimat arah (keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1) | turunan |

#### B1 · Audit performa dan baseline (per channel)

| Field | Sumber | Status |
|---|---|---|
| `kartu[4]` | `gmvBaseline`; `rataTigaBulan`; `perubahanGmvHarian` (bulan berjalan vs baseline, rumus 1+2); `angkaMasalah`, yaitu bukti pertama `hambatan` A6 channel ini | terisi / turunan |
| `tabel[bulan]` | `gmv`, `pengunjung`, `pesanan`, `cvrToko` (§2.4.5, label "CVR toko (pembeli / pengunjung)"), `nilaiPerPesanan` (gmv ÷ pesanan), `gmvAffiliate`, untuk tiga bulan penuh dan bulan berjalan | terisi / turunan |
| `tiktok.kanal[bulan]` | GMV TikTok Shop, GMV Tokopedia, GMV gabungan, pesanan TikTok Shop, GMV video, kontribusi video, GMV LIVE | terisi / turunan |
| `affiliate[bulan]` | Rumus 13: `creatorBeromzet`, `creatorBeromzet1jt`, `porsiCreatorTerbesar` dari `pdt_fact_creator_period` | turunan |
| `temuan[3]`, `arahPrioritas` | Slot narasi | usulan |

#### B2 · Audit iklan dan pohon target (per channel)

Iklan TikTok memakai `tujuan='lower'`. Belanja Ads Manager (`upper`) **tidak** dihitung, mengikuti guardrail M20 R9.

**Field audit iklan:**

| Field | Sumber | Status |
|---|---|---|
| `iklan[bulan]` (Shopee) | `biaya`, `penjualan`, `roas`, `biayaPerKlik` (Σbiaya ÷ Σklik), `tayanganPerHari` | terisi / turunan |
| `iklan[bulan]` (TikTok) | `biaya`, `pendapatanKotor`, `roi`, `biayaPerPesanan`, `biayaTerhadapGmv` (÷ GMV gabungan) | terisi / turunan |
| `catatanPenyebab` | Slot narasi dengan kandidat angka: perubahan CPC sejak dua bulan sebelum baseline, porsi biaya iklan SKU Pahlawan, `biayaBilaEfisiensiTetap` | usulan |
| `cekKapasitas` | Rumus 12, `{gmvPerKonten, kuotaKonten}` | turunan |

**Field pohon target, satu baris per bulan siklus `{dasar, target, kanal{<kanal>: {target, pengunjungPerlu, pesananPerlu}}, efisiensiTersirat, biayaBilaEfisiensiTetap}`** (keputusan 2026-11-26 m22-pohon-tiktok-per-kanal). Kanal: Shopee = `shopee`; TikTok = `tiktok_shop` dan, bila ada GMV Tokopedia, `tokopedia`.

| Field | Sumber | Status |
|---|---|---|
| `dasar` | Rumus 6 | turunan |
| `target` | `strategi_target.nilai_stretch` metrik `gmv`, versi yang dipaku, `month_index` 1–3. Channel `tiktok` = Σ `TikTok Shop` + `Tokopedia` (K16). Plan Aktif dengan `plan_target.nilai_dipakai` berbeda → selisihnya tampil di mode internal | terisi |
| `kanal.<k>.target` | Satu kanal: = `target`. Lebih dari satu kanal: target Strategi per kanal (`TikTok Shop`, `Tokopedia`) bila **semua** kanal bertarget (status terisi); selain itu target gabungan × porsi GMV kanal bulan dasar (rumus 10a, `turunan`), dengan asumsi ditulis di keterangan | terisi / turunan |
| `kanal.<k>.pengunjungPerlu`, `kanal.<k>.pesananPerlu` | Rumus 7 dengan GMV, pengunjung, dan pesanan **kanal itu sendiri**. GMV gabungan tidak pernah dibagi pengunjung satu kanal. Kanal tanpa pengunjung/pesanan bulan dasar → `perlu_data` dengan petunjuk mengunggah Analitik Toko kanal itu, bukan perkiraan | turunan |
| `efisiensiTersirat` | Rumus 8, tingkat gabungan (laporan iklan mencakup kedua kanal) | turunan |
| `keterangan.porsiKanal`, `keterangan.pembagianTarget` | Porsi GMV kanal bulan dasar dan kalimat cara pembagian target (TikTok) | turunan / terisi |
| `targetStrategiPendorong` | `strategi_target` metrik `pengunjung`, `cr`, `aov` bila diisi; dipakai QC-1 | terisi |

**Keterangan pohon target:** cara menghitung dasar, target, dan pendorong ditulis otomatis di bawah tabel. Target dari Strategi (K15); mesin **tidak** menghitung target sendiri. Bila Strategi belum punya target (deck draf, K10), mesin mengisi target usulan = GMV baseline × (1 + `pertumbuhan_target_usulan`)^n dengan status `usulan`, dan QC-15 menahan penerbitan.

#### B3 · Roadmap 90 hari (per channel)

| Field | Sumber | Status |
|---|---|---|
| `fase[3]` `{bulan, nama, aksi[3], angkaHasil}` | `nama`: `strategi_fase` urutan 1–3 (G-1), slot narasi `B3.<channel>.fase<n>.nama` boleh menimpanya. `aksi`: `plan_row.aksi` milik `plan` periode n, `channel` ini, `visibilitas='Bagikan ke Klien'`, urut `prioritas` (Wajib → Penting) lalu id; bila kurang dari 3, ditambah dari `strategi_pillar.aksi` channel ini menurut `urutan`. `angkaHasil`: target GMV bulan itu | `nama` terisi; `aksi` dari pilar berstatus usulan; `angkaHasil` turunan |
| `syaratNaikFase[2]` | `strategi_fase.kriteria_lulus` fase 1 dan 2 | terisi |
| `prinsipEksekusi` | `strategi.urutan_eksekusi_alasan` (E-13), slot narasi | terisi |
| `definisiBerhasil` `{d30, d60, d90}` | `strategi.definisi_berhasil_30/60/90` (D-5), **hanya mode internal** sebagai rujukan AM | terisi |

#### B4 · Timeline per minggu (per channel)

| Field | Sumber | Status |
|---|---|---|
| `minggu[13]` `{no, mulai, aktivitas, pic}` | Minggu ke-k mulai = `periode_mulai + 7(k−1)` hari, k = 1..13. `aktivitas` = `plan_row` periode yang memuat minggu itu, channel ini, `visibilitas='Bagikan ke Klien'`, yang `minggu_sasaran`-nya memuat minggu Plan yang beririsan, dipilih satu dengan prioritas tertinggi, dipotong 40 karakter + "…" (QC-13 peringatan). `pic` = `plan_row.divisi_pic`. Bila tidak ada baris Plan: aksi pilar fase berjalan, status usulan | terisi / usulan |
| `minggu[].tanggalBesar[]` | `strategi_tanggal_besar` yang tanggalnya jatuh di minggu itu, ditambahkan di depan `aktivitas` | terisi |
| `rutinitasBulanan` `{konten, affiliator, kontenAffiliator, live, kelolaIklan}` | `strategi_resource` channel ini: `konten` (F-2, Σ`jumlah` per `satuan`), `kol` (F-3), `live_vendor` (F-4, jam); `kelolaIklan` = ada baris `budget_iklan` | terisi |

#### B5 · Papan target dan risiko (per channel)

| Field | Sumber | Status |
|---|---|---|
| `papan[metrik][kolom]` | Kolom: baseline + tiga bulan siklus. Metrik: `gmv` (B2 target) + 3–4 pendorong. Urutan pilihan pendorong: `pengunjung` (B2), `roas`/`roi` (= efisiensi tersirat, ditulis "≥ x"), `gmvAffiliatePerHari` (`strategi_target.affiliate_aktif` tidak dipakai sebagai GMV), `biayaIklan` (biaya ditahan), lalu metrik `strategi_target` lain yang diisi (`jumlah_video`, `jam_live`, `affiliate_aktif`) | terisi / turunan |
| `risiko[≤3]` `{judul, pemilik, pencegahan}` | `strategi_risk` (H-1) urut `kemungkinan` lalu `urutan`: `risiko`, `pic`, `mitigasi` | terisi |
| `catatanTarget` | Konstanta "Target adalah sasaran kerja, bukan jaminan hasil." + "Sasaran ROAS dikunci setelah margin per SKU tersedia." bila QC-5 aktif | terisi |

#### B6 · Evaluasi berjalan (per channel)

B6 hanya dibangun bila bulan berjalan ⊂ siklus (§2.2).

| Field | Sumber | Status |
|---|---|---|
| `judulRentang` | 1 s.d. tanggal potong toko | terisi |
| `kartu[4]` | `realisasi`, `proyeksi` (rumus 3), `persenTarget`, `status` (rumus 5) | turunan |
| `target` | `plan_target.nilai_dipakai` metrik `gmv`, periode Plan yang memuat bulan berjalan; bila Plan belum Aktif, `strategi_target.nilai_stretch` bulan itu | terisi |
| `perHari[metrik]` `{pembanding, berjalan, perubahan}` | Metrik: GMV, pengunjung, pesanan, GMV affiliate, biaya iklan, ROAS/ROI. Pembanding = baseline. Semua per hari (§2.3.3) | turunan |
| `tindakan[3]` `{aksi, pic, tanggal}` | Isian `tindakan_b6` | usulan |
| `laju` `{perHari, kelipatan}` | Rumus 4 + kelipatan terhadap rata-rata harian berjalan | turunan |

#### C1 · Komitmen dua pihak dan anggaran

| Field | Sumber | Status |
|---|---|---|
| `kuotaMea[channel]` | Dari `strategi_resource` per channel: `konten` (F-2), `kol` (F-3), `live_vendor` (F-4), dan pengelolaan iklan bila ada `budget_iklan`. **Sama persis** dengan B4 `rutinitasBulanan` (QC-4) | terisi |
| `kewajibanKlien[]` `{item, tanggal, pemilik}` | `strategi_prasyarat_klien` (C-7: `item`, `deadline`, `pic_klien`) ∪ `strategi_ketergantungan_klien` (E-12: `item`, `kapan` teks → `tanggal` diisi lewat isian `tanggal_kewajiban` bila `kapan` bukan tanggal) ∪ butir aset `strategi.aset_dari_klien` (A-14) yang tidak punya tanggal → `perlu_data` tanggal | terisi |
| `anggaranIklan[channel]` `{perBulan, catatan}` | `strategi_resource` jenis `budget_iklan` (F-1): `nilai` per `channel`; bila ada pohon target, biaya per bulan dari B5 | terisi |
| `batasPersetujuanKonten` | `strategi.sla_klien_jam` (A-13), ditampilkan dalam hari kerja = ⌈jam ÷ 8⌉ | turunan |
| `catatanUsulan` | Konstanta "Tanggal dan angka anggaran di atas adalah usulan. Keduanya dikunci bersama Anda sebelum roadmap berjalan." | terisi |

#### C2 · Ritme review dan langkah berikutnya

| Field | Sumber | Status |
|---|---|---|
| `ritme[]` `{kegiatan, kapan, bahan}` | Empat baris tetap. Laporan mingguan dan review bulanan: `kapan` dari `strategi.review_klien_frekuensi`/`format` (G-3). Update payday/twin date: konstanta. Tinjau ulang dokumen: `periode_akhir + 1 hari` | terisi |
| `masaBerlaku` | Konstanta "Dokumen ini berlaku tiga bulan sejak dibuat. Target adalah sasaran kerja, bukan jaminan hasil." | terisi |
| `langkahBerikutnya[3]` `{langkah, tanggal}` | Isian `langkah_berikutnya` | usulan |

### 2.6 Visibilitas dan mode render (K2, K3)

1. **Payload kiriman menyimpan semua nilai** dengan atribut `vis` per nilai:
   - `klien`: boleh tampil ke klien.
   - `internal`: tidak pernah dibangun di mode klien.
   - `strategi:<fieldId>`: mengikuti overlay Strategi yang **dibekukan** ke `meta.visibilitasStrategi` saat merakit.
2. **Diturunkan dari hard-internal = tidak dimuat sama sekali.** Field Strategi berstatus hard-internal (`STRATEGI_HARD_INTERNAL` + I-4: A-10, D-7, F-5, F-7, H-4, J-2, J-3, I-4) **tidak pernah dimuat** ke payload, termasuk untuk mode internal. Ini juga berlaku untuk margin Interview (B2-7, B2-8, Blok C).
3. **Tetap internal walau overlay Strategi membagikannya** (`vis='internal'` keras):
   - `sku[].margin`, karena B-3.3 diperlakukan default-internal khusus di deck (K2).
   - `roasImpas`.
   - `definisiBerhasil`.
   - Selisih target Strategi vs Plan.
   - ~~Catatan selisih Wawasan Bisnis.~~ Sejak 2026-12-17 tampil ke klien di B5 (`docs/decisions/2026-12-17-brand-deck-isian-tampil-semua.md`).
   - **Floor** (`strategi_target.nilai_floor`, K3): mode klien hanya menampilkan stretch.
4. **Mengikuti overlay Strategi** (`vis='strategi:<id>'`):
   - A-3 (`margin_kotor_persen`)
   - E-4 (harga pilar)
   - F-1 (`anggaranIklan` dan `biayaDitahan` di C1, kolom bulan baris `biayaIklan` di B5 — hanya angka **rencana** anggaran)
   - H-1 (`risiko`)
   - A-13 (`batasPersetujuanKonten`)
   - Seluruh field default-shareable lainnya, yang tetap bisa dimatikan AM di Strategi.

   Efisiensi tersirat, biaya bila efisiensi tetap, dan kalimat bukti T **tidak** ikut F-1: ketiganya dihitung dari biaya iklan realisasi dan ber-`vis` = target (D-2). `biayaDitahan` di B2/T sendiri = fakta realisasi (`klien`). Mesin tidak pernah memakai F-1 sebagai pembagi efisiensi tersirat (keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1).
5. **Proyeksi klien dibuat sebelum render.** Mode klien dibangun dari `proyeksiKlien(payload)`, fungsi murni yang **menghapus** setiap nilai, baris, slot narasi, dan penanda yang tidak boleh tampil, termasuk `qc[]`, `tanda` berstatus `usulan`, `sumber`, dan `meta` selain `S0`. Penyaji tidak menerima apa pun yang tidak boleh tampil.
6. **Penanda `perlu_data` di mode klien.** Penanda tampil sebagai label "Perlu data: …" hanya di slide **tidak wajib** (A2, A4, A5, A6, B4, B6, C2). Di slide wajib, QC-8 sudah menahan penerbitan, sehingga mode klien tidak pernah menerima `perlu_data` di slide wajib.
7. **Istilah internal CDPS tidak tampil di mode klien.** Kata yang dilarang ada di daftar konstanta `ISTILAH_INTERNAL` (`kuadran`, `bintang`, `hidden_gem`, `bocor_traffic`, `PDT`, `batch`, `kiriman`, `Strategi`, `Plan`, `WRR`, `AM`, `usulan`, `perlu_data`, `QC`, kode field seperti `B-3.3`, prefix `BDK-`, dan sejenisnya). Ditegakkan oleh tes string keluaran (§6.6).

### 2.7 Isian deck (K6)

Nilai yang tidak punya rumah di modul lain diisi AM per deck. Isian bersifat **append-only**: nilai terbaru per (`deck_id`, `kunci`, `channel`) yang dipakai. Saat merakit, nilai itu dibekukan ke payload dengan sumber `isian:<id>`.

| `kunci` | Tipe nilai | Channel? | Slide | Petunjuk "Perlu data" |
|---|---|---|---|---|
| `persona` | `[{kelompok, usia, kota, pemicu}]` ≤2 | tidak | A5 | "usia, kota, dan pemicu beli (data demografi pembeli atau interview)" |
| `lini_produk` | `[{nama, sku_ids[]}]` ≤2 | ya | A5 | "pengelompokan SKU per lini produk" |
| `kutipan_ulasan` | `[{teks, produk, sumber}]` =3 | tidak | A5 | "tiga kutipan ulasan asli produk sendiri atau kompetitor" |
| `pesan_utama` | teks satu kalimat | tidak | A5 | "pesan utama dari klien" |
| `klaim_boleh` | `string[]` | tidak | A5 | "panduan klaim brand" |
| `klaim_tidak_boleh` | `string[]` | tidak | A5 | — |
| `listing_grup` | `[{nama, platform_product_ids[]}]` | ya | A3 | — |
| `posisi_gmv_kategori` | `{peringkat:[{toko, posisi}], tanggal, sumber}` | ya | A4 | "panel peringkat GMV kategori (Analitik Toko TikTok Shop)" |
| `volume_kata_kunci` | `[{keyword, volume}]` | ya | A4 | "riset kata kunci Shopee" |
| `tindakan_b6` | `[{aksi, pic, tanggal}]` =3 | ya | B6 | "tiga tindakan dengan PIC dan tanggal" |
| `langkah_berikutnya` | `[{langkah, tanggal}]` =3 | tidak | C2 | "tiga langkah berikutnya dengan tanggal" |
| `tanggal_kewajiban` | `[{ketergantungan_id, tanggal}]` | tidak | C1 | "tanggal kewajiban klien" |
| `wawasan_penjualan_iklan` | teks | ya | B5 (klien, sejak 2026-12-17) | — |
| `wawasan_affiliate` | teks | ya | B5 (klien, sejak 2026-12-17) | — |

**Isian wajib (QC-17, keputusan 2026-11-26 m22-isian-wajib):** setiap isian yang tampil ke klien wajib diisi sebelum deck bisa diajukan. Yang opsional hanya `klaim_tidak_boleh`, `listing_grup`, dan `wawasan_*` (internal). Isian per channel hanya dituntut untuk channel yang slidenya memakainya; contohnya `posisi_gmv_kategori` hanya TikTok, dan `volume_kata_kunci` hanya channel yang punya kata kunci Strategi. `pesan_utama` juga terpenuhi oleh usulan Strategi A-5.

Isian bernilai angka (`volume`, `wawasan_*`) diberi status `terisi` dengan sumber `isian`. Isian berupa tanggal atau tindakan diberi status `usulan` (aturan isi template §4 butir 5).

### 2.8 Narasi (aturan isi 8)

1. Setiap slide memiliki **slot narasi** bernama (§3.3). **Revisi 0** ditulis mesin dari aturan §4 saat kiriman dibuat, dengan `sumber='mesin'`.
2. AM menyunting dengan membuat **revisi baru** (append-only, `sumber='am'`) yang memuat **seluruh** slot. Penyuntingan hanya boleh selama publikasi berstatus `[Draf]`.
3. **Angka dalam narasi wajib berasal dari data deck.** Setiap literal angka di teks slot (pola `\d`), setelah dinormalisasi (titik ribuan, koma desimal, `jt`, `rb`, `%`), harus cocok dengan salah satu nilai payload yang diformat penyaji, atau dengan tanggal yang ada di payload. Bila tidak, QC-11 **gagal**. AM boleh mengubah kata, tidak boleh mengubah angka.
4. Slot narasi dibatasi 280 karakter (kecuali slot tesis `T.arah`, 120 karakter). Melebihi batas → `[narasi terlalu panjang untuk satu slide]`.

### 2.9 Pemeriksaan mutu (QC)

QC dijalankan mesin saat merakit (hasilnya ikut dibekukan di `qc`) dan **dijalankan ulang** saat mengajukan, atas payload beku plus revisi narasi terbaru.

- **Gagal** menahan transisi `[Draf] → [Diajukan]`.
- **Peringatan** tampil ke AM dan reviewer.

| ID | Pemeriksaan | Tingkat |
|---|---|---|
| QC-1 | **Per kanal:** tiap target kanal bulan n punya `pengunjungPerlu` dan `pesananPerlu`, dan `pengunjungPerlu × (GMV kanal ÷ pengunjung kanal bulan dasar)` = target kanal dalam toleransi `qc_toleransi_pendorong` (bawaan 1%). Bila `strategi_target` mengisi metrik `pengunjung` kanal itu, nilainya dibandingkan dengan `pengunjungPerlu` dalam toleransi yang sama. Kanal tanpa pendorong: **gagal** bila kanal itu ber-GMV bulan dasar terbesar di channelnya (atau satu-satunya), **peringatan** untuk kanal lain dengan petunjuk mengunggah Analitik Toko kanal itu. Lalu Σ target kanal = target gabungan dalam toleransi yang sama. QC-8 tidak menilai ulang pendorong per kanal. | gagal / peringatan |
| QC-2 | Setiap perbandingan bulan berjalan vs bulan penuh memakai rata-rata harian; setiap perbandingan dua total memakai dua bulan penuh. Tanggal potong bulan berjalan seragam per channel (§2.3.1): data toko lebih panjang dari tanggal efektif → gagal; iklan/affiliate lebih panjang → sumber tidak dipakai, peringatan. | gagal / peringatan |
| QC-3 | Penjualan iklan > GMV kanal yang sama di bulan mana pun, dengan pembanding Shopee = GMV Shopee dan TikTok = GMV **TikTok Shop** saja (bukan gabungan). Dibandingkan setelah penyeragaman tanggal potong (§2.3.1); pesan peringatan menyebut **selisih definisi** (atribusi platform iklan). Satu peringatan per bulan per channel. Wajib ada catatan definisi otomatis di catatan kaki B2: "Pendapatan iklan dihitung platform iklan dengan atribusinya sendiri dan bisa melebihi GMV toko." | peringatan |
| QC-4 | Kuota konten, affiliator, dan live di C1 = B4 `rutinitasBulanan` = Σ `strategi_resource` versi dipaku, per channel. | gagal |
| QC-5 | Ada sasaran ROAS/ROI (B5) tanpa margin (A-3 maupun B-3.3) untuk channel itu. | peringatan |
| QC-6 | Setiap tabel di payload membawa `tanggalPotong` dan `sumber`. | gagal |
| QC-7 | SKU dengan kontribusi bulan baseline ≥ `qc_stok_kontribusi_min` (bawaan 1%) dan GMV bulan berjalan = 0: "konfirmasi stok {nama}". | peringatan |
| QC-8 | Nilai `perlu_data` di slide wajib A1, B1, B2, B3, B5, C1 → gagal. Di slide lain → peringatan. Slide yang tidak dibangun (mis. B1 mode brand baru) dikecualikan. | gagal/peringatan |
| QC-9 | Semua persentase dan rasio turunan di payload dihitung mesin dari angka mentah yang ikut tersimpan dan dapat dihitung ulang dari `komponen` (§3.2). Persentase berstatus `terisi` hanya boleh berupa masukan manusia (Strategi, isian), konfigurasi, atau angka yang persis ditampilkan Laporan PDT (sumber `ref` menunjuk field-nya, mis. `#kpi.cvr`, `#produk.cvr`). Persentase platform yang tidak ditampilkan Laporan PDT tidak pernah masuk payload. | gagal |
| QC-10 | Untuk tiap channel, batch PDT acuan terbaru berstatus `verified`, dan `tanggal rakit − tanggal potong toko` ≤ `qc_umur_data_maks_hari` (bawaan 7). | peringatan |
| QC-11 | Angka di narasi ada di data deck (§2.8.3). | gagal |
| QC-12 | Tesis `T.arah` lebih dari 12 kata. | peringatan |
| QC-13 | Aktivitas B4 terpotong pada 40 karakter. | peringatan |
| QC-14 | Strategi yang dipaku berstatus `Aktif` (K10). | gagal |
| QC-15 | Target berstatus `usulan` (Strategi tanpa `strategi_target` gmv untuk channel/bulan itu). | gagal |
| QC-16 | Kiriman `penuh` tanpa satu pun channel bermode lengkap dan tanpa `strategi_assumption`. | gagal |
| QC-17 | Isian AM yang tampil ke klien masih kosong: nilai `perlu_data` dengan petunjuk "isian …" yang lolos `tampilKeKlien`, di slide mana pun. Pengecualian: klaim yang tidak boleh dan pengelompokan listing (opsional); `wawasan_*` bersifat internal (keputusan 2026-11-26 m22-isian-wajib). | gagal |

### 2.10 Publikasi dan peran (K1, K7)

1. Status publikasi hidup di `brand_deck_publikasi`, ditulis **eksklusif** oleh `sm_transition` mesin `brand_deck`. Statusnya `[Draf]`, `[Diajukan]`, `[Terbit]`, dan `[Dicabut]`. Tidak ada terminal state.

   | Dari → Ke | Siapa | Syarat |
   |---|---|---|
   | `[Draf]` → `[Diajukan]` | Penulis deck (§2.10.3) | QC tanpa gagal; memaku `narasi_revisi` terbaru |
   | `[Diajukan]` → `[Terbit]` | Lead Account atau Director (`require_lead`) | — |
   | `[Diajukan]` → `[Draf]` | Lead Account atau Director | `alasan_kembali` wajib |
   | `[Terbit]` → `[Dicabut]` | Penulis deck atau Lead | `alasan_cabut` wajib |
   | `[Dicabut]` → `[Draf]` | Penulis deck | — |

2. **Jalur ke klien = portal klien** (keputusan 2026-11-26 m22-deck-tampil-di-portal-klien, menggantikan K1).
   - Kontak klien membaca render `klien` dari kiriman `[Terbit]` milik kontraknya sendiri, sebagai permukaan portal tersendiri di luar menu "Laporan". Kunci M20 R11 untuk laporan tidak berubah.
   - Render portal = `renderBrandDeckHtml` mode `klien` atas `proyeksiKlien(payload, narasiTerpaku)`, sama persis dengan pratinjau internal. Tombol cetak/unduh PDF tetap ada, jadi AM masih bisa mengirim PDF.
   - Render `klien` untuk kiriman yang belum terbit tetap tersedia di internal sebagai **pratinjau**. Setiap slide pratinjau diberi pita "PRATINJAU — BELUM TERBIT", dan nama berkas cetaknya diberi akhiran `-PRATINJAU`.
   - **Fase 5** (keputusan 2026-11-26 m22-portal-penuh-dan-catat-buka):
     - menu portal **"Brand Analysis & Roadmap"** (`/brand-deck`);
     - **hanya kiriman `penuh`** `[Terbit]`, satu per deck (yang terbit paling akhir), sedangkan kiriman `evaluasi` tidak tampil di portal;
     - setiap pembukaan dicatat di log akses portal (`view:brand_deck`), dan layar kiriman internal menampilkan "Dibuka klien" (pertama, terakhir, jumlah, jumlah kontak) atau "Belum dibuka klien".
   - Rute portal: `GET /api/v1/client-portal/brand-deck` dan `GET /api/v1/client-portal/brand-deck/{kid}/html`. Keduanya selalu mode `klien` dengan narasi terpaku, tanpa parameter `mode` atau `client_id`.
3. Peran:

   | Aksi | Siapa | Predikat TS |
   |---|---|---|
   | Buat deck, rakit kiriman, tulis isian, sunting narasi, ajukan, cabut, buka kembali | AM pemilik klien, Lead Account, Director | `canTulisDeck` |
   | Terbitkan, kembalikan | Lead Account, Director (AM tidak menyetujui deck sendiri) | `canTerbitkanDeck` |
   | Baca (daftar, payload, render klien dan internal, riwayat narasi) | `canTulisDeck` ∪ OD (read-only) ∪ Sales PIC klien itu (read-only, preseden `2026-11-19-pdt-laporan-sales-pic-baca.md`) | `canBacaDeck` |
   | Kontak klien | Baca render `klien` kiriman `penuh` `[Terbit]` kontraknya sendiri lewat portal | `clientPortal.contactScope` |
   | Lihat kepatuhan Brand Analysis (§2.13) | Director/OD dan Lead Account: semua; AM: klien yang ia pegang | `canLihatKepatuhan` |

   Ketiga predikat dicerminkan RLS `SELECT` di keenam tabel. Penulisan hanya lewat domain (service role), sesuai pola PDT.

### 2.11 Penyaji dan cetak (K11)

1. Penyaji HTML mandiri dua mode, `renderBrandDeckHtml(payload, narasi, mode)`, mengikuti pola `packages/core/src/pdt/render.ts`. Blok internal **tidak dibangun** di mode `klien`.
2. **Kanvas dan cetak.**
   - Kanvas 16:9 berukuran 1920 × 1080 px dengan margin 128 px, satu `section.slide` per halaman.
   - Cetak memakai `@page { size: 1920px 1080px; margin: 0 }` dan `break-after: page`.
   - Stylesheet milik deck sendiri. `DOC_CSS` **tidak** dipakai dan tidak diubah.
   - Pratinjau layar menskalakan slide agar muat lebar jendela.
3. Tombol cetak memakai `PRINT_BOOT` (`packages/core/src/docassets/print.ts`). Nama berkas: `BrandDeck-<Brand>-<YYYYMMDD>[-INTERNAL|-PRATINJAU].pdf`.
4. **Font (K11).** Instrument Serif (judul) dan Inter (isi) **ditanam** sebagai woff2 base64 di stylesheet. Kedua font berlisensi SIL OFL 1.1, dan atribusinya dirender di kaki slide C2. Dokumen nol permintaan internet, sesuai prinsip CR-12; tesnya disalin dari pola `docassets.test.ts`.
5. **Gaya** mengikuti template §6:
   - Hanya lima ukuran huruf: 24, 28, 36, 64, dan 112 px. Tidak ada teks di bawah 24 px.
   - Warna dari token MEA. Oranye hanya untuk bidang dan aksen.
   - Tabel maksimal tujuh baris isi.
   - Format angka: `Rp275,4 jt`, `162,3 rb`, `3,75%`, `+4,0%`, `−40,1%`, ROAS dua desimal.
   - Nilai `null` di mode klien dihilangkan, bukan ditampilkan sebagai `—` (pola M20 R2). Di mode internal tampil `—` + penanda.
6. **Penanda di mode internal.** Mode internal menambahkan:
   - Lencana status (`usulan`, `turunan`, `perlu_data`) per nilai.
   - Panel QC di slide pertama.
   - Panel sumber per tabel.
   - Pita "VERSI INTERNAL".

### 2.12 Perbedaan dari template dan sampel (dicatat, bukan disembunyikan)

| Template/sampel | PRD ini | Alasan |
|---|---|---|
| Konversi "Tingkat Konversi Pesanan" (sampel Oktober 3,75%) | CVR toko Laporan PDT, pembeli ÷ pengunjung (0,71%), label "CVR toko (pembeli / pengunjung)" | K14; keputusan 2026-11-26 m22-cvr-ikuti-laporan-pdt |
| Porsi penjualan iklan versi Wawasan Bisnis (A1 "94%") | Dashboard iklan (94,7%) | Tidak dipanen PDT; §2.4.6 |
| GMV affiliate "Live & Video Affiliate" (Oktober Rp62,6 jt) | Omzet AMS (±Rp127,0 jt) | §2.4.7 |
| Sumber kunjungan Shopee (halaman produk 77%, …) | Tidak ditampilkan | Tidak dipanen |
| Efisiensi tersirat 7,9 · 9,5 · 11,4 | 8,13 · 9,75 · 11,70 (porsi dashboard Oktober, tanpa pembulatan antara) | Rumus 8 dikunci §5 |
| Target dihitung "+20% dari Oktober" oleh deck | Target dari Strategi yang dipaku | K15 |
| B6 November di deck onboarding | B6 tidak dibangun bila bulan berjalan di luar siklus | K15 |
| Fase berbeda per channel | Fase sama, nama per channel bisa disunting | K19 |
| Klien melihat anggaran iklan dan floor | Anggaran rencana hanya bila F-1 dibagikan; floor tidak pernah. Efisiensi tersirat dan biaya realisasi ikut D-2, bukan F-1 | K2, K3; keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1 |
| Pohon target TikTok satu tingkat (GMV gabungan ÷ pengunjung TikTok Shop) | Target dan pendorong per kanal, rasio kanal sendiri | Keputusan 2026-11-26 m22-pohon-tiktok-per-kanal |
| Iklan s.d. 25, toko s.d. 24 dibandingkan apa adanya | Semua sumber bulan berjalan dipotong ke tanggal yang sama | Keputusan 2026-11-26 m22-tanggal-potong-seragam |
| Kompetitor 3–5 tanpa satuan | Hingga 5, dengan satuan, rating, aktivitas, tanggal | K6 |

---

### 2.13 Kepatuhan Brand Analysis dan skor AM (Fase 5)

Keputusan 2026-11-26 `m22-kepatuhan-brand-analysis` dan `m22-skor-am-brand-deck-discipline`.

1. **Kewajiban.** Setiap siklus 90 hari kontrak yang Strategi-nya pernah `Aktif` wajib punya kiriman `penuh` yang pernah `[Terbit]`.
   - Siklus dihitung dari jangkar §2.1.1, lalu +3 bulan selama ≤ akhir kontrak.
   - **Tenggat** = 14 hari setelah yang lebih akhir dari mulai siklus dan tanggal Strategi pertama kali Aktif.
   - Waktu terbit = transisi `[Terbit]` pertama di `audit_log`.
2. **Status** per kewajiban:
   - `tepat_waktu`: terbit ≤ tenggat;
   - `terlambat`: terbit sesudah tenggat;
   - `lewat_tenggat`: belum terbit, tenggat lewat;
   - `berjalan`: belum terbit, masih dalam tenggat.
3. **Tidak berlaku surut.** Hanya siklus yang titik awal hitungnya ≥ tanggal fitur berlaku (`brand_deck_konfig` v1 dibuat).
4. **Layar** `/account/brand-deck/kepatuhan`: rekap per AM dan daftar per klien. AM = `clients.assigned_am_id`.
5. **Skor AM (M14).** Komponen `brand_deck_discipline` ("Disiplin Brand Analysis") = % kewajiban AM yang tenggatnya jatuh di bulan skoring dan sudah lewat, yang terbit tepat waktu.
   - Bobot 10%, dipotong proporsional ×0,90 dari profil AM.
   - AM tanpa kewajiban jatuh tempo dikecualikan (M14 Rule 6).
6. **Notifikasi tenggat (Fase 6, keputusan `m22-notif-tenggat-brand-analysis`).** Job harian `brand_deck_tenggat_tick` (07:10 WIB) membaca kewajiban yang sama:
   - `berjalan` dengan tenggat tinggal 0..3 hari → `branddeck.tenggat_mendekat` ke AM pemilik;
   - `lewat_tenggat` → `branddeck.lewat_tenggat` ke AM pemilik + Lead Account.
   - Sekali per event per (kontrak, siklus); penandanya baris `notifications` (tidak dapat dihapus). Deep link ke layar Kepatuhan.

## 3. Payload `cdps.branddeck.v1`

### 3.1 Bentuk tingkat atas

```ts
interface BrandDeckPayload {
  schema: 'cdps.branddeck.v1';
  meta: {
    deckId: string;                 // BDK-YYYYMM-NNNN
    kirimanJenis: 'penuh' | 'evaluasi';
    mode: 'lengkap' | 'brand_baru' | 'campuran';
    strukturVarian: string[];       // mis. ['B6_tidak_dibangun:shopee']
    klien: { clientId: string; namaBrand: string; toko: string };
    kontrakId: string;
    strategi: { id: string; versiNo: number; status: string; disetujuiPada: string | null };
    planIds: (string | null)[];     // periode 1..3
    channel: ('shopee' | 'tiktok')[];
    periode: { mulai: string; akhir: string };                          // ISO date
    bulan: { baseline: string; tigaBulan: string[]; berjalan: string | null }; // 'YYYY-MM'
    tanggalPotong: Record<'shopee' | 'tiktok', { toko: string | null; iklan: string | null; affiliate: string | null }>;
    sumberPdt: Record<'shopee' | 'tiktok', Record<string /*YYYY-MM*/, string /*pdt_kiriman:id | pdt_fakta:batch*/>>;
    visibilitasStrategi: Record<string /*fieldId*/, 'Bagikan ke Klien' | 'Internal Saja'>;
    konfigVersi: number;
    mesinVersi: string;             // mis. 'branddeck-1.0.0'
    dirakitPada: string;            // ISO timestamp WIB
  };
  slides: BrandDeckSlide[];
  qc: QcHasil[];
}

interface BrandDeckSlide {
  kode: 'S0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A4b' | 'A5' | 'A6' | 'T' | 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6' | 'C1' | 'C2';
  channel: 'shopee' | 'tiktok' | null;
  wajib: boolean;                   // A1, B1, B2, B3, B5, C1
  data: Record<string, unknown>;    // bentuk per §2.5; daun bertipe Nilai
  narasiSlot: string[];             // nama slot yang dimiliki slide ini (§3.3)
  tanda: Tanda[];                   // satu per Nilai berstatus usulan/perlu_data
}
```

### 3.2 Nilai

```ts
interface Nilai {
  nilai: number | string | null;    // angka mentah; persen = pecahan
  satuan: 'rupiah' | 'persen' | 'rasio' | 'hitungan' | 'hari' | 'tanggal' | 'teks';
  status: 'terisi' | 'turunan' | 'usulan' | 'perlu_data';
  sumber: { jenis: 'pdt_kiriman' | 'pdt_fakta' | 'strategi' | 'plan' | 'isian' | 'konfig' | 'rumus'; ref: string }[];
  periode: { mulai: string; selesai: string; parsial: boolean } | null;
  vis: 'klien' | 'internal' | `strategi:${string}`;
  komponen?: Record<string, number>; // untuk turunan: pembilang/penyebut mentah (QC-9)
  perluData?: { apa: string; dariMana: string };
}
interface Tanda { path: string; status: 'usulan' | 'perlu_data'; pesan: string }
interface QcHasil { id: string; hasil: 'lolos' | 'peringatan' | 'gagal'; field: string[]; pesan: string }
```

- `status = 'perlu_data'` ⇔ `nilai = null` ⇔ `perluData` terisi. Ketiganya dicek oleh tes dan QC-8.
- Pemformatan Indonesia **tidak pernah** masuk payload.

### 3.3 Slot narasi

Nama slot berbentuk `<kode>[.<channel>].<slot>`:

| Slide | Slot |
|---|---|
| A1 | `temuan1..3.kalimat`, `prioritas.catatan` |
| A2 | `ringkasan` |
| A3 | `temuan`, `perluKonfirmasi` |
| A4 | `catatan` |
| A5 | `kelompok1..2.kalimat` |
| A6 | `hambatan.<ch>.judul`, `peluang1..5.dampakTeks`, `tidakDikerjakan` |
| T | `arah`, `bukti` |
| B1 | `.<ch>.temuan1..3`, `.<ch>.arahPrioritas` |
| B2 | `.<ch>.catatanPenyebab`, `.<ch>.keteranganSkenario` |
| B3 | `.<ch>.fase1..3.nama`, `.<ch>.prinsipEksekusi` |
| B5 | `.<ch>.catatanTarget` |
| B6 | `.<ch>.catatanLaju` |
| C1 | `catatan` |
| C2 | `penutup` |

---

## 4. Aturan narasi revisi 0 dan pilihan mesin

### 4.1 Tiga temuan A1

Kandidat dihitung dari payload, lalu dipilih tiga dengan skor tertinggi. Satu kandidat per jenis.

1. **Ketergantungan channel**, bila porsi channel terbesar ≥ 80%.
2. **Perubahan creator beromzet**, bila turun ≥ 20% dari bulan penuh pertama ke bulan berjalan.
3. **Perubahan GMV per hari** terbesar dalam nilai mutlak, lintas channel.
4. **Perubahan GMV video per hari** (TikTok), bila naik ≥ 30%.
5. **ROAS bulan berjalan vs rata-rata tiga bulan**, bila turun ≥ 10%.

Skor = |perubahan| atau porsi. Kalimatnya memakai pola template §7, dan angkanya diambil dari token.

### 4.2 Peran SKU (usulan)

Peran diberikan per SKU atau per `listing_grup`, dengan urutan:

1. **Pahlawan:** kontribusi ≥ `peran_pahlawan_min` (bawaan 15%), maksimal `peran_pahlawan_maks` (bawaan 3), urut GMV.
2. **Tidur:** kuadran tersimpan `tidur` atau `tidak_tayang`, atau GMV bulan baseline 0.
3. **Pendukung:** selain itu.

Hasil disimpan dengan status `usulan` dan `komponen` berisi `kontribusi` dan `kuadran`.

### 4.3 Bukti hambatan A6

| `bottleneck` | Bukti 1 | Bukti 2 |
|---|---|---|
| `trafik` | Perubahan pengunjung per hari (berjalan vs baseline) | Perubahan pengunjung baseline vs bulan penuh pertama |
| `konversi` | CVR toko baseline (Laporan PDT `kpi.cvr`) | Perubahan CVR toko (poin) |
| `aov` | Nilai per pesanan baseline | Perubahan |
| `efisiensi_iklan` (K17) | Perubahan CPC dua bulan sebelum baseline → bulan berjalan | ROAS bulan berjalan |
| `creator` (K17) | Creator beromzet bulan penuh pertama → bulan berjalan | Perubahan GMV affiliate per hari |
| lainnya (`repeat_order`, `margin`, `operasional`, `konten`, `harga`, `listing`) | Tidak ada bukti mesin → `perlu_data` "dua angka bukti" (slide tidak wajib, QC peringatan) | — |

---

## 5. Rumus (dihitung mesin, read-only)

| # | Rumus | Catatan |
|---|---|---|
| 1 | Perubahan = (baru − lama) ÷ lama | Selisih antarpersen ditulis dalam poin (`satuan: 'rasio'`, `komponen` dua persen). Lama = 0 → `null` (aturan rumah #7) |
| 2 | Rata-rata harian = nilai ÷ hari data (§2.3.3) | — |
| 3 | Proyeksi = rata-rata harian × jumlah hari bulan itu | — |
| 4 | Laju dibutuhkan = (target − realisasi) ÷ sisa hari | Sisa hari = hari bulan − hari data. Sisa 0 → `null` |
| 5 | Status: aman ≥ `status_aman` (0,95); berisiko ≥ `status_berisiko` (0,80); selain itu meleset | Diterapkan pada proyeksi ÷ target |
| 6 | Dasar bulan ke-n = proyeksi bulan berjalan × (1 + `pertumbuhan_dasar`)^n | Bawaan 0,10. n = 1 untuk bulan pertama siklus. Bila bulan berjalan tidak ada: GMV baseline × (1+g)^n |
| 7 | Pengunjung perlu = target kanal ÷ (GMV kanal baseline ÷ pengunjung kanal baseline); pesanan perlu = target kanal ÷ (GMV kanal baseline ÷ pesanan kanal baseline) | Dibulatkan ke atas ke bilangan bulat. Per kanal (§2.5 B2) |
| 8 | Efisiensi tersirat = (target × porsi iklan) ÷ biaya ditahan | Porsi iklan = penjualan iklan dashboard **bulan baseline** ÷ GMV **bulan baseline** (§2.4.6). Biaya ditahan = biaya iklan **realisasi** bulan berjalan ÷ hari data iklan × 30; bila bulan berjalan tidak ada (atau tidak dipakai, §2.3.1), biaya bulan baseline ÷ hari bulan × 30. Anggaran F-1 tidak pernah dipakai. Tanpa pembulatan antara |
| 9 | CPC = Σbiaya ÷ Σklik; tayangan per hari = Σtayangan ÷ hari; biaya ÷ GMV | Pembagi nol → `null` |
| 10 | Kontribusi SKU = GMV SKU ÷ GMV toko (periode dan basis sama) | — |
| 10a | Target kanal = target gabungan × (GMV kanal baseline ÷ GMV gabungan baseline) | Hanya bila Strategi tidak punya target untuk semua kanal |
| 11 | ROAS impas = 1 ÷ margin | Hanya mode internal (K2) |
| 12 | Cek kapasitas = target bulan 1 ÷ Σ kuota konten bulanan (F-2 + konten F-3) | Ditampilkan sebagai GMV per konten |
| 13 | Affiliate per periode: count(gmv > 0), count(gmv ≥ 1.000.000), max(gmv) ÷ Σgmv | Dari `pdt_fact_creator_period` periode itu |
| 14 | Porsi sumber penjualan tidak dinormalisasi | Boleh berjumlah > 100% |
| 15 | Biaya bila efisiensi tetap = target × porsi iklan ÷ ROAS bulan berjalan | Catatan penyebab B2 |

Konfigurasi berversi ada di `brand_deck_konfig`. Nilai v1:

```json
{
  "status_aman": 0.95,
  "status_berisiko": 0.80,
  "pertumbuhan_dasar": 0.10,
  "pertumbuhan_target_usulan": 0.20,
  "qc_toleransi_pendorong": 0.01,
  "qc_umur_data_maks_hari": 7,
  "qc_stok_kontribusi_min": 0.01,
  "peran_pahlawan_min": 0.15,
  "peran_pahlawan_maks": 3,
  "a3_sku_maks": 6,
  "kategori_wajib_klaim": ["wellness", "kesehatan", "kecantikan", "makanan", "minuman"]
}
```

---

## 6. System Requirements

### 6.1 Perubahan M6A Strategi (disetujui lewat K6 dan K17)

1. **K6 — kompetitor diperluas.** Elemen `strategi_channel.kompetitor[]` (B-9.1, jsonb, snake_case) ditambah kunci opsional berikut. Semuanya divalidasi di `sa` dan tidak butuh migrasi kolom:

   | Kunci | Tipe | Keterangan |
   |---|---|---|
   | `isi_kemasan` | numeric > 0 | Jumlah satuan per kemasan |
   | `satuan` | teks | Mis. `lembar`, `kapsul`, `ml` |
   | `rating` | numeric 0–5 | Dua desimal |
   | `aktivitas` | array dari `live`, `affiliate`, `voucher`, `bundling`, `iklan`, `konten` | — |
   | `tanggal_pengamatan` | date | — |

   Batas `KOMPETITOR_MAX` naik dari 3 menjadi 5. Tier tetap B-9.1 (default-shareable). Form Strategi Bagian B menampilkan kolom baru itu, dan prefill tidak berubah.
2. **K17 — enum hambatan diperluas.** `strategi_diagnosa.bottleneck` ditambah `efisiensi_iklan` dan `creator`. Migrasi menulis ulang `ck_strdiag_bottleneck`, `BOTTLENECK_KINDS` diperbarui, dan label form ditambah.

### 6.2 Perubahan PDT (disetujui lewat K13)

`rakitLaporanShopee` dan `rakitLaporanTiktok` mendapat opsi `{ tulisKuadran?: boolean }`.

- Bawaannya `true`, sehingga perilaku Laporan PDT **tidak berubah**.
- Dengan `false`, perakit membaca `pdt_fact_sku_period.kuadran` yang tersimpan dan tidak menjalankan `UPDATE`.
- Skor tetap dihitung, karena dibutuhkan laporan.
- Tes kecocokan: payload dari kedua opsi identik untuk fixture yang kuadrannya sudah tersimpan.

### 6.3 Model data (migrasi baru, satu berkas)

Semua tabel memakai `REVOKE ALL FROM anon, authenticated; GRANT SELECT TO authenticated`, kebijakan `SELECT` saja, dan penulisan lewat domain. Prefix baru **`BDK`** didaftarkan di `entity_prefix` dan `PREFIXES` (K12).

**`brand_deck`**

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | varchar(32) PK | `BDK-YYYYMM-NNNN` lewat `ident_next`, setelah validasi |
| `client_id` | varchar(32) NOT NULL FK `clients` | — |
| `contract_id` | varchar(32) NOT NULL FK `contracts` | — |
| `periode_mulai` | date NOT NULL | §2.1.1 |
| `periode_akhir` | date NOT NULL | CHECK `periode_akhir > periode_mulai` |
| `created_by` | varchar(32) NOT NULL | employee id |
| `created_at`, `updated_at` | timestamptz | — |

UNIQUE (`contract_id`, `periode_mulai`). Tidak ada kolom status.

**`brand_deck_konfig`** (append-only; yang berlaku = `versi` terbesar)

| Kolom | Tipe |
|---|---|
| `versi` | int PK |
| `nilai` | jsonb NOT NULL CHECK object |
| `catatan` | text |
| `dibuat_oleh`, `dibuat_pada` | — |

Trigger beku memakai `forbid_mutation()`. Seed v1 = §5.

**`brand_deck_kiriman`** (beku)

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | bigint GENERATED ALWAYS AS IDENTITY PK | tanpa prefix (preseden `pdt_laporan_kiriman`) |
| `deck_id` | varchar(32) NOT NULL FK | — |
| `jenis` | varchar(12) | CHECK `penuh`/`evaluasi` |
| `strategi_id` | varchar(32) NOT NULL FK `strategi` | baris versi yang dipaku |
| `strategi_versi_no` | int NOT NULL | — |
| `payload` | jsonb NOT NULL | CHECK object, `payload->>'schema' = payload_schema` |
| `payload_schema` | varchar(32) NOT NULL | `cdps.branddeck.v1` |
| `mesin_versi` | varchar(32) NOT NULL | — |
| `konfig_versi` | int NOT NULL FK `brand_deck_konfig` | — |
| `tanggal_potong` | jsonb NOT NULL | salinan `meta.tanggalPotong` |
| `qc` | jsonb NOT NULL | hasil QC saat rakit |
| `qc_gagal` | int NOT NULL | jumlah butir gagal |
| `dirakit_oleh`, `dirakit_pada` | — | — |
| `menggantikan_kiriman_id` | bigint FK diri | — |

Trigger beku memakai `forbid_mutation()` dan memblokir **UPDATE dan DELETE**. Ini lebih ketat dari `pdt_laporan_kiriman` dan disengaja, sehingga tabel ini ikut tercakup `immutability_checks.sql`.

**`brand_deck_narasi`** (append-only)

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | bigint identity PK | — |
| `kiriman_id` | bigint NOT NULL FK | — |
| `revisi` | int NOT NULL ≥ 0 | UNIQUE (`kiriman_id`, `revisi`) |
| `sumber` | varchar(8) | CHECK `mesin`/`am`; CHECK `(revisi = 0) = (sumber = 'mesin')` |
| `slot` | jsonb NOT NULL | objek `{namaSlot: teks}` lengkap |
| `ditulis_oleh`, `ditulis_pada` | — | — |

Trigger beku: `forbid_mutation()`.

**`brand_deck_isian`** (append-only)

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | bigint identity PK | — |
| `deck_id` | varchar(32) NOT NULL FK | — |
| `kunci` | varchar(32) NOT NULL | CHECK daftar §2.7 |
| `channel` | varchar(8) | CHECK `shopee`/`tiktok` atau NULL |
| `nilai` | jsonb NOT NULL | — |
| `diisi_oleh`, `diisi_pada` | — | — |

Trigger beku: `forbid_mutation()`. Indeks (`deck_id`, `kunci`, `channel`, `id desc`).

**`brand_deck_publikasi`**

| Kolom | Tipe | Aturan |
|---|---|---|
| `kiriman_id` | bigint PK FK | — |
| `status` | varchar(16) NOT NULL | CHECK `[Draf]`/`[Diajukan]`/`[Terbit]`/`[Dicabut]`; ditulis hanya `sm_transition` |
| `narasi_revisi` | int | FK komposit (`kiriman_id`, `narasi_revisi`) → narasi; NOT NULL bila status ≠ `[Draf]` |
| `diajukan_oleh/pada`, `diterbitkan_oleh/pada` | — | — |
| `alasan_kembali` | text | wajib saat masuk `[Draf]` dari `[Diajukan]` |
| `alasan_cabut` | text | CHECK wajib bila `[Dicabut]` |

**Mesin `brand_deck`.** Baris `sm_machines('brand_deck', '[Draf]', …)` dan lima edge §2.10.1. `require_lead = true` untuk `[Diajukan] → [Terbit]` dan `[Diajukan] → [Draf]`.

**Konsekuensi gerbang CI.** Gerbang di `.github/workflows/ci.yml` dan `scripts/db-rebuild.sh` diubah dalam satu commit:

| Gerbang | Lama | Baru |
|---|---|---|
| Tabel | 202 | 208 |
| Prefix | 47 | 48 |
| Mesin | 38 | 39 |
| Event | 98 | 101 (§6.5) |

Ledger EXECUTE `rls_checks.sql` §44 ikut diperbarui bila helper baru lahir.

### 6.4 RLS

Kebijakan `SELECT` dipasang di keenam tabel:

- **`brand_deck`:** `jwt_can_read_all()` OR (`jwt_is_lead()` AND `jwt_division() = 'Account'`) OR `jwt_owns_client_am(client_id)` OR `jwt_is_sales_pic_client(client_id)` (helper baru, SECURITY DEFINER, pola `20261228010000`).
- **Tabel anak:** lewat `deck_id`/`kiriman_id` ke `brand_deck`, dengan helper `jwt_can_read_brand_deck(deck_id)`.
- **`brand_deck_konfig`:** dapat dibaca semua `authenticated`.

Tes RLS mengikuti pola `client-report-rls.test.ts`: `withClaims`, satu kasus per peran, dan klaim kosong = tolak.

### 6.5 Notifikasi (katalog v27 + v28)

| Event | Pemicu | Resolver |
|---|---|---|
| `branddeck.diajukan` | `[Draf]` → `[Diajukan]` | `leadsOfDivision` (Account) |
| `branddeck.dikembalikan` | `[Diajukan]` → `[Draf]` | `explicit` (pengaju) |
| `branddeck.terbit` | `[Diajukan]` → `[Terbit]` | `explicit` (pengaju + AM pemilik) |
| `branddeck.tenggat_mendekat` (v28) | Job harian: kewajiban `berjalan`, tenggat 0..3 hari lagi (§2.13 butir 6) | `explicit` (AM pemilik) |
| `branddeck.lewat_tenggat` (v28) | Job harian: kewajiban `lewat_tenggat` (§2.13 butir 6) | `explicitOrLeads` (AM pemilik + Lead Account) |

Event v27 dipancarkan dalam transaksi transisi; event v28 dipancarkan job `public.brand_deck_tenggat_tick` (migrasi `20261231030000`).

Event diturunkan dari baris `audit_log` dalam transaksi yang sama. Pendaftarannya lewat migrasi + `packages/core/src/notification.ts` (`EVENTS`, `CATALOG_VERSIONS`, `CATALOG`).

### 6.6 Komponen kode

| Lapisan | Berkas | Isi |
|---|---|---|
| Mesin murni | `packages/core/src/branddeck/` | `types.ts`, `rumus.ts`, `pohon.ts`, `qc.ts`, `narasi.ts`, `rakit.ts`, `visibilitas.ts` (`proyeksiKlien`, peta field → `vis`, total dan diuji), `konfig.ts`, `render.ts`, `css.ts`, `fonts.ts` (GENERATED, sha256 dikunci) |
| Domain | `packages/domain/src/branddeck.ts` | Pemuat input (Strategi via `getStrategi`/`loadDetail` + `shareableFieldIds`, Plan, PDT §2.4, isian, konfig), `buatDeck`, `pratinjauDeck` (tanpa simpan), `rakitKiriman`, `tulisIsian`, `suntingNarasi`, `ajukan`, `terbitkan`, `kembalikan`, `cabut`, `bukaKembali`, `bacaDeck`, `bacaKiriman` (+ `dibukaKlien`), `renderKiriman`, `daftarKepatuhan` |
| Domain portal | `packages/domain/src/client-portal.ts` | `listBrandDecks`, `brandDeckHtml` (mode klien, narasi terpaku), aksi log `view:brand_decks`/`view:brand_deck` |
| SQL | `supabase/migrations/20261231020000_m22_portal_kepatuhan.sql` | `private.brand_deck_kewajiban_semua`, `private.am_brand_deck_discipline`, bobot M14 AM |
| SQL + job | `supabase/migrations/20261231030000_m22_notif_tenggat.sql` | Katalog v28, `public.brand_deck_tenggat_tick` + pg_cron 07:10 WIB; domain `runTenggatTick`, rute `/api/v1/internal/brand-deck/tick` |
| API | `apps/api/src/app/api/v1/account/brand-deck/**` | Rute di bawah, plus `*ToWire` di `wire.ts` dengan antarmuka penuh |
| UI | `web-internal/src/app/(shell)/account/brand-deck/` | Daftar, detail (rakit, isian + penanda wajib, narasi, QC, pratinjau klien/internal, cetak), kiriman (+ "Dibuka klien"), `kepatuhan/`; menu "Brand Deck" dan "Kepatuhan Brand Analysis" di grup Account |
| UI portal | `web-client-portal/src/app/(portal)/brand-deck/` | Daftar dan dokumen (iframe same-origin); menu "Brand Analysis & Roadmap" |

**Rute internal** (semua di bawah `/api/v1/account/brand-deck`):

| Metode dan path | Aksi | Predikat |
|---|---|---|
| `GET /?client_id=` | Daftar deck klien + kiriman terbaru + status | `canBacaDeck` |
| `POST /` `{contract_id}` | Buat deck siklus berikutnya | `canTulisDeck` |
| `GET /{id}` | Detail deck, kiriman, isian terbaru | `canBacaDeck` |
| `POST /{id}/pratinjau` `{jenis}` | Rakit tanpa simpan → payload + QC | `canTulisDeck` |
| `POST /{id}/kiriman` `{jenis}` | Rakit dan bekukan, narasi revisi 0, publikasi `[Draf]` | `canTulisDeck` |
| `POST /{id}/isian` `{kunci, channel, nilai}` | Tambah isian | `canTulisDeck` |
| `GET /kiriman/{kid}` | Payload + narasi terbaru dan terpaku + publikasi + QC ulang | `canBacaDeck` |
| `GET /kiriman/{kid}/html?mode=klien\|internal` | Render HTML | `canBacaDeck` |
| `POST /kiriman/{kid}/narasi` `{slot}` | Revisi narasi baru | `canTulisDeck` |
| `POST /kiriman/{kid}/ajukan` | `[Draf]` → `[Diajukan]` | `canTulisDeck` |
| `POST /kiriman/{kid}/terbitkan` | `[Diajukan]` → `[Terbit]` | `canTerbitkanDeck` |
| `POST /kiriman/{kid}/kembalikan` `{alasan}` | `[Diajukan]` → `[Draf]` | `canTerbitkanDeck` |
| `POST /kiriman/{kid}/cabut` `{alasan}` | `[Terbit]` → `[Dicabut]` | `canTulisDeck` |
| `POST /kiriman/{kid}/buka-kembali` | `[Dicabut]` → `[Draf]` | `canTulisDeck` |
| `GET /kepatuhan` | Kewajiban Brand Analysis per kontrak × siklus + status (§2.13) | `canLihatKepatuhan` |

`route-parity.test.ts`: setiap path yang dipanggil `web-internal` dilayani, dan `KNOWN_GAPS` tetap kosong.

### 6.7 Pesan validasi (Bahasa Indonesia, persis)

| Konstanta | Pesan |
|---|---|
| `MSG_INCOMPLETE` | `[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]` |
| `MSG_DECK_NOT_FOUND` | `[brand deck tidak ditemukan]` |
| `MSG_KIRIMAN_NOT_FOUND` | `[kiriman brand deck tidak ditemukan]` |
| `MSG_DECK_SUDAH_ADA` | `[brand deck untuk kontrak dan periode ini sudah ada]` |
| `MSG_TANPA_STRATEGI` | `[kontrak ini belum punya Strategi, buat Strategi terlebih dahulu]` |
| `MSG_TANPA_CHANNEL` | `[klien belum punya platform aktif]` |
| `MSG_QC_GAGAL` | `[brand deck belum lolos pemeriksaan mutu, perbaiki butir yang gagal]` |
| `MSG_NARASI_BUKAN_DRAF` | `[narasi hanya bisa disunting saat status Draf]` |
| `MSG_NARASI_SLOT` | `[slot narasi tidak dikenal]` |
| `MSG_NARASI_PANJANG` | `[narasi terlalu panjang untuk satu slide]` |
| `MSG_ISIAN_KUNCI` | `[jenis isian tidak dikenal]` |
| `MSG_ALASAN_WAJIB` | `[alasan wajib diisi]` |
| `MSG_TRANSISI` | Pesan baku `sm_transition` |

### 6.8 Tes wajib (Definition of Done)

1. Mesin murni dengan fixture §7: semua angka harapan lolos. Termasuk QC-1 gagal untuk pengunjung 162.256 ×3 dan Tokopedia tanpa pendorong ×3, QC-7 untuk SKU Stomach Relief tersamar, dan QC-3 empat peringatan TikTok.
2. **Tes string mode klien.** Render `klien` atas fixture yang memuat semua jenis nilai internal **tidak** memuat:
   - Nilai margin (dalam format apa pun).
   - Floor.
   - Anggaran F-1 yang tidak dibagikan.
   - Kata dari `ISTILAH_INTERNAL`.
   - Teks `qc`, sumber, dan lencana status.

   Tes yang sama atas `proyeksiKlien(payload)` di JSON.
3. **Imutabilitas.** UPDATE/DELETE pada `brand_deck_kiriman`, `brand_deck_narasi`, `brand_deck_isian`, dan `brand_deck_konfig` ditolak, dan keempatnya masuk larik `immutability_checks.sql`.
4. **Hitung ulang dari log.** Merakit ulang `pratinjau` dari input yang sama menghasilkan payload yang sama (deterministik, kecuali `dirakitPada`). Nilai turunan dapat dihitung ulang dari `komponen`.
5. **Izin per peran** (TS + RLS): AM pemilik, AM lain, Lead Account, Lead divisi lain, OD, Director, Sales PIC, Sales non-PIC, dan klaim kosong.
6. **Kecocokan PDT.** Untuk satu bulan fixture DB, `kpi.gmv`, `iklan.biaya`, dan `afiliasi.produktif` di payload deck = payload `bacaLaporanPdt` bulan yang sama. Pembaca turunan `pdt-prefill` memberi Σ yang sama dengan blok laporan terkait.
7. Seed Alpha Digital tetap lolos end-to-end. Gerbang hitungan CI diperbarui.

---

## 7. Example (fixture "Klien Wellness A", disamarkan — K9)

Angka berasal dari sampel; nama brand dan SKU disamarkan. Data toko sampai tanggal 24 November 2026, data iklan sampai tanggal 25. Siklus 1 Desember 2026 – 28 Februari 2027. Channel: Shopee + TikTok Shop/Tokopedia.

### 7.1 Input Shopee (basis `siap_dikirim`)

| Metrik | Agustus | September | Oktober | Nov 1–24 |
|---|---|---|---|---|
| GMV | 452.669.263 | 480.267.034 | 275.432.577 | 221.804.133 |
| Pesanan | 2.295 | 2.849 | 1.329 | 1.096 |
| Pengunjung | 325.987 | 249.910 | 162.256 | 144.512 |
| Pembeli | — | — | 1.160 (590 lama) | — |
| Biaya iklan (hingga 25 Nov) | 56.131.195 | 44.164.917 | 41.056.434 | 38.490.426 |
| Penjualan iklan | 421.185.876 | 440.041.840 | 260.706.088 | 224.466.335 |
| GMV affiliate (input uji) | 92.557.541 | 97.622.312 | 62.643.487 | 29.058.050 |

**Isi `strategi_target` gmv Shopee** (dipaku): Des 396.622.911; Jan 475.947.493; Feb 571.136.992. Target November untuk uji rumus B6: 330.519.092.

**SKU Oktober:**

| SKU tersamar | GMV | ROAS | Biaya iklan | November |
|---|---|---|---|---|
| Produk A ("Patch Tidur") | 101.861.912 | 5,45 | 18.649.346 | — |
| Produk B | 23.501.400 | 7,70 | — | — |
| Produk C | 20.655.432 | 8,80 | — | — |
| Produk A listing kedua | 17.078.375 | 7,46 | — | — |
| Produk D | 16.505.284 | 6,64 | — | — |
| Produk E ("Patch Perut") | 15.432.051 | 8,11 | — | 0 |

Isian `listing_grup`: A + A listing kedua.

**Creator beromzet:** September 321 / ≥Rp1 jt 27; Oktober 228 / 17; November 193 / 8.

**TikTok:**

| Metrik | Agustus | September | Oktober | Nov 1–25 |
|---|---|---|---|---|
| GMV TikTok Shop | 7.904.659 | 9.779.580 | 4.957.019 | 5.143.211 |
| GMV video | 1.669.475 | 2.621.437 | 1.914.981 | 3.014.441 |
| GMV LIVE | 0 | 0 | 0 | 0 |
| GMV Tokopedia | 7.961.134 | nilai fakta PDT | nilai fakta PDT | 4.907.755 |
| Biaya iklan | 4.225.352 | 3.622.135 | 3.303.251 | 3.060.651 |
| Pendapatan kotor iklan | 14.908.533 | 13.831.774 | 9.202.146 | 10.898.763 |

### 7.2 Hasil yang harus keluar

**Shopee — ROAS dan rata-rata harian:**

- ROAS iklan: 7,50; 9,96; 6,35; 5,83.
- Rata-rata harian GMV: Oktober 8.884.922; November 9.241.839; perubahan +4,0%.
- Pengunjung per hari: 5.234 → 6.021; perubahan +15,0%.

**Shopee — CVR toko (K14, Laporan PDT `kpi.cvr`):** Oktober = persen5(1.160 ÷ 162.256) = **0,00715 (0,71%)**. Ini menggantikan 3,75% di fixture lama; bulan lain `perlu_data` di fixture karena pembeli tidak tersedia.

**Tanggal potong Shopee November:** toko, iklan, dan affiliate s.d. 24 (iklan uji dipotong proporsional di fixture dari s.d. 25: biaya 36.950.809). Varian iklan s.d. 25 → iklan November tidak dipakai, QC-2 peringatan.

**Shopee — pohon target:**

| Bulan | Dasar (rumus 6) | Pengunjung perlu | Pesanan perlu | Efisiensi tersirat (rumus 8) |
|---|---|---|---|---|
| Desember | 304.980.683 | 233.649 | 1.914 | **8,13** |
| Januari | 335.478.751 | 280.379 | 2.297 | **9,75** |
| Februari | 369.026.626 | 336.455 | 2.756 | **11,70** |

- Pengunjung dan pesanan perlu dibulatkan ke atas (toleransi ±2 untuk pengunjung).
- Efisiensi tersirat memakai porsi iklan 0,94653 (Oktober, dashboard) dan biaya ditahan realisasi 46.188.511 (36.950.809 ÷ 24 × 30).
- Biaya bila ROAS tetap 5,83: Desember ≈ 64,4 jt (rumus 15).

**Shopee — uji rumus B6 (deck `evaluasi`, bulan berjalan di dalam siklus):** proyeksi November 277.255.166; 83,9% dari target 330.519.092; status **berisiko**; laju 18.119.160 per hari, 1,96 × laju sekarang.

**Shopee — A3 dan A5:**

- Kontribusi Produk A 37,0%; grup A (dua listing) 43,2%; porsi biaya iklan Produk A 45,4%.
- Peran usulan: Produk A **Pahlawan** (37,0% ≥ 15%), yang lain **Pendukung**.
- Pembeli lama Oktober 50,9%.

**QC:**

| Butir | Kondisi uji | Hasil yang diharapkan |
|---|---|---|
| QC-1 | `strategi_target` metrik `pengunjung` diisi 162.256 untuk ketiga bulan (kesalahan deck manual lama) | **gagal** ×3 (Shopee) |
| QC-1 | TikTok: Tokopedia (GMV Oktober 6,5 jt > TikTok Shop 4,96 jt) tanpa pengunjung/pesanan | **gagal** ×3 |
| QC-7 | Produk E | **peringatan** |
| QC-3 | TikTok, pembanding GMV TikTok Shop | **empat peringatan** (Agustus–November) |
| QC-14 | Strategi berstatus Draft | **gagal** |

**Struktur:** kiriman `penuh` onboarding dua channel = **20 slide**. B6 tidak dibangun karena November di luar siklus.

---

## 8. Flow

1. **Syarat.** Klien punya kontrak, Strategi `Aktif` (selain itu kiriman hanya bisa draf, QC-14), `client_platforms` aktif, dan batch PDT `verified` (selain itu channel itu masuk mode brand baru).
2. **AM membuka Klien → Brand Deck → "Buat deck"** dan memilih kontrak. Sistem membuat `BDK-` dengan periode dari Plan periode 1 atau `tanggal_mulai_siklus`.
3. **"Pratinjau rakit."** Sistem memuat semua sumber (§2.4, §6.6) dan merakit payload + QC tanpa menyimpan. Layar menampilkan daftar QC dan daftar `perlu_data` beserta petunjuk sumbernya.
4. **AM melengkapi data.**
   - Kekosongan yang punya rumah di modul lain dilengkapi di modul itu. Contohnya margin di Strategi B-3.3, unggahan Meta di PDT, dan baris Plan.
   - Kekosongan tanpa rumah diisi lewat panel Isian (§2.7).
   - AM merakit pratinjau ulang sampai puas.
5. **"Rakit & bekukan."** Kiriman `penuh` dibuat beserta narasi revisi 0, dan publikasi masuk `[Draf]`.
6. **AM menyunting narasi** (revisi baru, QC-11 langsung dijalankan) dan melihat pratinjau `klien` serta `internal`.
7. **"Ajukan."** QC dijalankan ulang; bila ada yang gagal, ditolak dengan `MSG_QC_GAGAL`. Publikasi pindah ke `[Diajukan]`, revisi narasi dipaku, dan Lead Account menerima notifikasi `branddeck.diajukan`.
8. **Lead meninjau render internal**, lalu memilih "Terbitkan" (`[Terbit]`, notifikasi ke AM) atau "Kembalikan" dengan alasan (`[Draf]`).
9. **Kiriman `penuh` `[Terbit]` tampil di portal klien** (menu "Brand Analysis & Roadmap", render `klien`). Setiap pembukaan dicatat dan terlihat oleh AM ("Dibuka klien"). AM juga bisa mencetaknya ke PDF (16:9, satu slide per halaman) bila klien meminta berkas.
9a. **Kepatuhan (§2.13).** Deck penuh siklus ini wajib terbit ≤ 14 hari. Yang belum atau terlambat tampil di layar Kepatuhan Brand Analysis dan masuk skor AM (M14 `brand_deck_discipline`).
10. **Review bulanan.** AM merakit kiriman `evaluasi` (sampul + B6 per channel) dan menjalani langkah 5–9 yang sama.
11. **Angka sumber berubah** (unggah ulang, revisi Strategi). Kiriman lama tidak berubah. AM merakit kiriman baru dengan `menggantikan_kiriman_id`, dan bila kiriman lama sudah terbit, AM mencabutnya.

---

## 9. Open Assumptions

✅ Semua disetujui pemilik 2026-11-26 dengan nilai bawaan di bawah (`docs/decisions/2026-11-26-m22-oa-nilai-bawaan.md`).

| # | Asumsi | Bawaan |
|---|---|---|
| OA-1 | Ambang umur data QC-10 | 7 hari |
| OA-2 | Ambang kontribusi untuk konfirmasi stok (QC-7, A3) | 1% GMV toko |
| OA-3 | Peran Pahlawan | kontribusi ≥ 15%, maksimal 3 |
| OA-4 | Aturan angka di narasi (§2.8.3) | Literal angka wajib cocok dengan nilai payload yang diformat atau tanggal payload; selain itu QC gagal |
| OA-5 | Jumlah SKU A3 | 6 |
| OA-6 | Pertumbuhan target usulan saat Strategi tanpa target (hanya draf) | 20% |
| OA-7 | Mode brand baru bila tidak ada batch `verified` | dalam 120 hari |
| OA-8 | Batas panjang slot narasi | 280 karakter; tesis 120 |
| OA-9 | Margin per SKU dicocokkan lewat nama persis (B-3.3 tidak punya `sku_id`) | Nama tidak cocok → `perlu_data`. Mengganti ke kunci `sku_id` adalah perubahan Strategi terpisah |
| OA-10 | Baris M22 di `CLAUDE.md` mengikuti pola M16–M21 | Diusulkan, belum ditulis |

---

## 10. Success Metrics

| Ukuran | Sasaran |
|---|---|
| Waktu AM dari Strategi `Aktif` sampai kiriman `penuh` diajukan, untuk klien dengan batch PDT `verified` | ≤ 2 jam kerja, diukur dari `audit_log` (`strategi` Aktif → `brand_deck` diajukan) |
| Klien premium aktif yang punya deck `[Terbit]` ≤ 14 hari setelah Strategi `Aktif` | ≥ 90% per kuartal. Diukur dan ditegakkan lewat §2.13: layar kepatuhan plus komponen skor AM |
| Angka di deck terbit yang tidak berasal dari sumber sistem atau isian bertanda | 0, dijamin QC-8, QC-9, QC-11 |
| Deck terbit yang mengandung tiga kesalahan klasik (target tanpa pendorong, 22 hari vs sebulan, kuota tidak konsisten) | 0, dijamin QC-1, QC-2, QC-4 |
| Kiriman yang dikembalikan Lead lebih dari sekali | ≤ 20%, dipantau sebagai indikator kualitas draf mesin |
| Kebocoran field internal ke mode klien | 0, dijamin tes string §6.8 butir 2 |
