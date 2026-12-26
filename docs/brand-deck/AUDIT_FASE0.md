# Audit Fase 0 — Brand Analysis & Roadmap 90 Hari ("Brand Deck")

Disusun 26 November 2026. Tanpa kode. Rujukan: `docs/brand-deck/TEMPLATE_v1.md`, `docs/brand-deck/SAMPEL_SMO_Wellness.pdf`, prompt fase (struktur deck, payload, rumus, QC, fixture, model data, K1–K10).

Singkatan path: `sa` = `packages/domain/src/strategi.ts`, `pdt` = `packages/domain/src/pdt.ts`, `lap` = `packages/core/src/pdt/laporan.ts`, `M/` = `supabase/migrations/`. Status field: **ADA** (dibaca apa adanya), **TURUNAN** (ADA TAPI PERLU TURUNAN: dihitung mesin dari kolom yang ada), **TIDAK ADA** (tidak ada rumah di skema).

---

## 0. Ringkasan untuk pemilik

Delapan hal yang mengubah rencana di prompt. Detail di bagian berikutnya.

1. **Mesin Laporan PDT hanya merakit SATU bulan kalender per platform**, sedangkan deck butuh tiga bulan penuh + bulan berjalan per channel. Angka bulanan bisa diambil dengan memanggil perakit PDT per bulan, tetapi perakit itu **tidak murni baca**: `rakitLaporan*` memanggil `hitungSkor*` yang meng-`UPDATE pdt_fact_sku_period.kuadran` (`pdt:3349`, dipanggil dari `:3624`, `:3965`). Ini menjadi keputusan K13.
2. **Banyak angka deck tidak dihitung PDT sama sekali**: perubahan bulan-ke-bulan, tayangan per hari, biaya iklan ÷ GMV, kontribusi per SKU, porsi pembeli lama, creator beromzet ≥ Rp1 jt, porsi creator terbesar, ROAS per SKU. Semuanya bisa diturunkan dari tabel fakta yang sama, tetapi definisinya harus dikunci di PRD supaya tidak menjadi "definisi sendiri".
3. **Angka "konversi" di fixture tidak sama dengan definisi PDT.** PDT memakai CVR = pembeli ÷ pengunjung (keputusan `2026-11-11-pdt-cvr-shopee-pembeli.md`), jadi Oktober = 1.160 ÷ 162.256 = **0,71%**. Fixture dan sampel menulis **3,75%**, yang berasal dari kolom platform "Tingkat Konversi Pesanan" (`pdt_fact_shop_daily.cr`, rasio harian). Aturan "angka deck identik dengan Laporan PDT" dan fixture tidak bisa sama-sama benar. Ini menjadi keputusan K14.
4. **Dua angka di sampel tidak dipanen PDT**: "Penjualan Live & Video Affiliate" dan "Penjualan dari Iklan Shopee" versi Wawasan Bisnis (sheet asal penjualan sengaja tidak dipanen, `packages/core/src/pdt/modules.ts:624-627`). PDT hanya punya omzet affiliate dari AMS (Oktober ±Rp127,0 jt, bukan Rp62,6 jt) dan penjualan iklan dari dashboard iklan. Sumber per kanal Shopee (halaman produk 77%, affiliate 23%, …) juga TIDAK ADA.
5. **Margin per SKU berstatus *default-shareable*, bukan default-internal.** `strategi_channel.top_sku[].margin_persen` adalah field B-3.3, dan seluruh Bagian B shareable (`packages/core/src/visibility.ts:150,245`). Yang default-internal hanya A-3 `margin_kotor_persen`, F-1 anggaran iklan, dan E-4 floor price. Margin di `interview_kualifikasi` berstatus hard-internal di modul Interview (`packages/core/src/interview.ts:488`). K2 harus menimbang ini.
6. **Tidak ada permukaan klien yang bisa dipakai tanpa keputusan baru.** Portal dikunci tepat satu permukaan laporan (`apps/api/src/lib/route-parity.test.ts:169-193`, `web-client-portal/src/lib/nav.test.ts:6,11`). `/s/{token}` terikat ke kontrak dan selalu menyajikan Strategi Aktif. Rekomendasi K1: opsi (a), PDF unduh, untuk v1.
7. **Font template bertabrakan dengan keputusan CR-12 (2026-09-05).** Dokumen laporan wajib nol permintaan internet dan memakai font sistem, sedangkan template mewajibkan Instrument Serif dan Inter. Ini menjadi keputusan K11.
8. **Belum ada satu pun renderer lanskap 16:9 di repo.** `@page{margin:12mm}` bersifat global di `DOC_CSS` (`packages/core/src/docassets/css.ts:662`), jadi penyaji deck butuh stylesheet sendiri.

Fixture tidak bisa dipakai apa adanya; uji silangnya ada di §6. Nilai yang bisa dikunci sebagai tes emas:

- **Bisa dikunci:** target, ROAS, rata-rata harian, proyeksi, laju yang dibutuhkan, pengunjung dan pesanan yang dibutuhkan, kontribusi Sleep Patch, porsi pembeli lama, QC 1, QC 7.
- **Bermasalah:** konversi, efisiensi tersirat, dan cakupan QC 3.

---

## 1. Status berkas rujukan

| Berkas | Status |
|---|---|
| `docs/brand-deck/TEMPLATE_v1.md` | **Belum ada di repo** saat Fase 0 dimulai. Disalin dari unggahan pemilik tanpa perubahan isi (commit pertama PR ini). |
| `docs/brand-deck/SAMPEL_SMO_Wellness.pdf` | **Belum ada di repo.** Disalin dari unggahan (6,9 MB). Ke-22 halaman sudah dibaca. |

Selisih isi template dengan prompt yang perlu dicatat:

- **Mode brand baru.** Template §1: B1 dan B6 dihapus, A4 menjadi dua slide, B2 berisi asumsi. Prompt tidak menyebut mode ini. Menjadi K18.
- **Batas 40 karakter aktivitas di B4.** Template §2 B4 membatasinya, prompt tidak menyebutnya.
- **Daftar file export template §8** memakai penamaan unggahan PDT dan cocok dengan modul parser yang ada. Pengecualiannya: `[promo]-Voucher` tidak punya penulis fakta (`lap:1785-1791`).

---

## 2. (a) Peta sumber per slide

Semua angka PDT di tabel ini berlaku **per bulan per `client_platform`**. "PDT bulan X" berarti `bangunLaporanShopee`/`bangunLaporanTiktok` (`lap:2755`/`:2712`) untuk periode `YYYY-MM-01`, yang dimuat oleh `rakitLaporanShopee`/`rakitLaporanTiktok` (`pdt:4951`/`:4917`).

### 0 · Sampul

| Field | Sumber pasti | Status |
|---|---|---|
| Nama brand | `strategi.nama_brand` (A-1, shareable); cadangan `clients.toko` | ADA |
| Channel | `strategi_channel.channel` + `nama_toko` (B-0.1/B-0.3); dicocokkan ke `client_platforms.platform` | ADA (pencocokan nama channel Strategi ↔ `client_platforms` perlu aturan, lihat K16) |
| Periode 90 hari | Gabungan tiga baris `plan` (`tanggal_mulai` periode 1 s.d. `tanggal_akhir` periode 3, `M/20260810000000_m6b_plan.sql:124-173`); dasar: `strategi.tanggal_mulai_siklus` (G-0) | TURUNAN |
| Tanggal potong data | Tanggal terakhir di `harian.titik` payload PDT (`lap:263-265`) per platform; untuk iklan: `max(periode)` di `pdt_fact_ads` tidak memberi tanggal harian | TURUNAN untuk toko; **TIDAK ADA** untuk iklan (fakta iklan per bulan, tanpa tanggal harian, lihat §6.5) |

### A1 · Ringkasan eksekutif

Seluruhnya TURUNAN dari A6, B1, B2, B3, C1 (dirakit terakhir). Tidak ada sumber sendiri.

### A2 · Peta bisnis dan ketergantungan channel

| Field | Sumber pasti | Status |
|---|---|---|
| GMV per channel, 3 bulan + berjalan | `kpi.gmv` dari PDT tiap bulan. Shopee: `pdt_fact_shop_daily` basis `siap_dikirim` (`pdt:4959`). TikTok Shop: basis `net`, `kanal='tiktok'` (`pdt:4039-4052`). Tokopedia: blok `tokopedia` (`lap:2399`), `kanal='tokopedia'`. | TURUNAN (tiga sampai empat panggilan perakit, satu per bulan) |
| Porsi tiap channel | Σ GMV di atas | TURUNAN. Catatan: lintas basis (Shopee `siap_dikirim` vs TikTok `net` kotor). PDT Rule 15 melarang menjumlah basis berbeda dalam satu total (`docs/prd/CDPS_PDT_Pusat_Data_Toko.md:249-255`), kecuali `recomputeTotalSalesPdt` (`pdt:5899`). Lihat K4. |
| Sumber penjualan TikTok | Blok `kanal` (LIVE / Video / Kartu Produk, `lap:366`) | ADA. Video affiliate dan video penjual **tidak dipisah** (sampel memisahkan 22,2% / 16,4%): TIDAK ADA |
| Sumber penjualan Shopee | Blok `kanal` Shopee (Shopee Ads / Affiliate / Meta CPAS / Shopee Video, selalu `lengkap:false`, `lap:400`) | ADA sebagian. "Sumber kunjungan" Wawasan Bisnis (halaman produk, live, video): **TIDAK ADA** (tidak dipanen) |
| Porsi penjualan dari iklan | `iklan.gmv ÷ kpi.gmv` | TURUNAN. Satu-satunya angka iklan adalah dashboard iklan (`pdt_fact_ads.gmv`); angka Wawasan Bisnis TIDAK ADA |
| Biaya iklan terhadap GMV | `iklan.biaya ÷ kpi.gmv` | TURUNAN (PDT tidak menghitung ACOS/TACOS) |
| Meta CPAS per bulan | Blok `metaCpas` (`lap:1117`, sumber `meta_ads` di batch Shopee, `pdt:2120-2143`) | ADA bila berkas Meta diunggah. Sampel menulis "Perlu data", yang berarti datanya memang belum diunggah, bukan tidak punya rumah. |

### A3 · Produk dan harga

| Field | Sumber pasti | Status |
|---|---|---|
| 5–10 SKU teratas: GMV, konversi | `pdt_fact_sku_period` (`gmv`, `cr`, `pengunjung`, `pesanan`) bulan baseline, basis `siap_dikirim` untuk Shopee | ADA. Payload PDT hanya membawa `produk.top` (12) dan `topAksi` (12) |
| Kontribusi SKU | `gmv SKU ÷ kpi.gmv` pada basis yang sama | TURUNAN (PDT hanya menghitung GMV per kuadran, `lap:881`) |
| ROAS iklan per SKU | `pdt_fact_ads` dikelompokkan per `sku_id`/`platform_product_id`: Σ`gmv` ÷ Σ`biaya` | TURUNAN. Iklan toko (tanpa SKU) dikeluarkan; definisinya perlu dikunci |
| Porsi biaya iklan per SKU | Σ`biaya` SKU ÷ Σ`biaya` semua iklan produk | TURUNAN. Penyebutnya (seluruh iklan atau hanya iklan produk) perlu dikunci; fixture 45,4% = ÷ total dashboard 41.056.434 |
| Margin per SKU | `strategi_channel.top_sku[].margin_persen` (B-3.3, **shareable**, manual, `sa:4926`) | ADA, tetapi `top_sku` ber-kunci **nama** (`{nama, gmv, unit_terjual, harga_jual, margin_persen}`), bukan `sku_id`. Pencocokan ke SKU PDT TIDAK ADA. Cadangan: `strategi.margin_kotor_persen` (A-3, default-internal, satu angka toko) |
| Peran SKU | `pdt_fact_sku_period.kuadran` (`bintang`, `hidden_gem`, `bocor_traffic`, `evaluasi`, `tidur`, `tidak_tayang`, `no_data`; `packages/core/src/pdt/kuadran.ts:35-38`); alternatif `strategi_pillar.peran` (`hero`, `pendamping`, `bundling`, `baru`, `dimatikan`) | TURUNAN (`usulan`). Pemetaan kuadran → Pahlawan/Pendukung/Tidur perlu dikunci |
| Tanda "harga belum kompetitif" | — | **TIDAK ADA** (tidak dipanen dari `[bisnis]-Produk`) |
| Konfirmasi stok (terjual bulan lalu, nol bulan ini) | `pdt_fact_sku_period` dua periode | TURUNAN. Stok per SKU TIDAK ADA; `strategi.kapasitas_stok` hanya enum `ready_stock`/`produksi_per_order`; `sku_stok_kritis` (B-3.5) berupa `string[]` |
| Listing ganda dijumlahkan | — | **TIDAK ADA** pengelompokan listing → produk; perlu isian AM (lihat K6) |

### A4 · Kompetitor dan pasar

| Field | Sumber pasti | Status |
|---|---|---|
| Nama kompetitor | `strategi_channel.kompetitor[].nama` (B-9.1, maksimal 3, `sa:464`) | ADA. Template meminta 3–5; Strategi membatasi 3 |
| Harga per satuan | `kompetitor[].harga_sebanding` | ADA sebagian: tanpa satuan (per lembar, per kapsul, per ml). Normalisasi satuan TIDAK ADA |
| Terjual per bulan | `kompetitor[].estimasi_penjualan_bulan` | ADA (estimasi AM) |
| Rating | — | **TIDAK ADA** (rating hanya untuk toko sendiri, `strategi_channel.rating_toko`) |
| Aktivitas (live, affiliate, voucher, bundling) + tanggal pengamatan | `kompetitor_lebih_baik` (set tertutup `harga, konten, ulasan, iklan, live, bundling`), `kompetitor_catatan`, `celah_kompetitor` | ADA sebagian: tanpa tanggal pengamatan dan tanpa "affiliate"/"voucher" |
| Posisi GMV kategori (panel peringkat TikTok) | — | **TIDAK ADA** |
| 10 kata kunci + volume | `strategi_channel.top_keyword[]` = `{keyword, jumlah_order}` (B-5.4) | ADA kata kuncinya; **volume pencarian TIDAK ADA** |

### A5 · Audiens dan pesan

| Field | Sumber pasti | Status |
|---|---|---|
| Kelompok pembeli (porsi GMV per lini) | `pdt_fact_sku_period` | TURUNAN, tetapi butuh pemetaan SKU → lini yang **TIDAK ADA** (`pdt_sku_master.kategori_platform` adalah kategori platform, bukan lini brand) |
| Usia, kota, pemicu beli | — | **TIDAK ADA** (persona tidak ada di Interview, Strategi, maupun PDT) |
| Porsi pembeli lama | Shopee: `(Σpembeli − Σpembeli_baru) ÷ Σpembeli` dari `pdt_fact_shop_daily` (`pembeli_baru` hanya ditulis Shopee, `pdt:1746`; laporan tidak memakainya, `repeatRate` = null di `pdt:3856`) | TURUNAN untuk Shopee; **TIDAK ADA** untuk TikTok |
| Tiga kutipan ulasan | — | **TIDAK ADA** (hanya `tema_keluhan` B-4.5 berupa daftar tema) |
| Pesan utama | — | **TIDAK ADA**. Terdekat: `strategi.usp` (A-5, `jsonb string[]`) |
| Klaim boleh/tidak boleh | `strategi.pantangan_klien` (A-11, shareable) | ADA sebagian: hanya sisi "tidak boleh". Blok Interview B9 (`B9B-3` klaim BPOM, `B9S-2` klaim dilarang) belum tersambung |

### A6 · Diagnosa dan peluang prioritas

| Field | Sumber pasti | Status |
|---|---|---|
| Hambatan utama per channel | `strategi_diagnosa.bottleneck` (C-1), satu baris per channel | ADA, tetapi **enum tidak cocok**: Strategi memakai `trafik, konversi, aov, repeat_order, margin, operasional, konten, harga, listing` (`M/20260807000000_m6a_section_c.sql:62-65`); template memakai traffic, konversi, nilai pesanan, efisiensi iklan, creator. "Efisiensi iklan" dan "creator" tidak ada. Lihat K17. |
| Dua angka bukti | `strategi_diagnosa.alasan` (teks) | TURUNAN: angka bukti harus dirakit mesin dari B1/B2; `alasan` hanya teks |
| Maksimal 5 peluang: aksi, dampak, divisi | `strategi_quick_win` (`aksi`, `channel`, `pic_divisi`, `dampak_diharapkan` teks); `pdt_usulan` + `pdt_usulan_katalog` (`kode_aksi`, `nilai_sekarang`, `target_nilai`, `divisi_tujuan`) | ADA. `dampak_diharapkan` adalah teks bebas: aturan "dampak hanya bila ada dasar hitung" tidak bisa ditegakkan mesin |
| Yang sengaja tidak dikerjakan | `strategi_pillar` jenis `tidak_dikerjakan` (E-11, shareable) | ADA |

### T · Tesis pertumbuhan

| Field | Sumber pasti | Status |
|---|---|---|
| Kalimat arah (≤12 kata) | `strategi.growth_thesis` (E-1, shareable) | ADA. Panjangnya bebas; batas 12 kata perlu QC atau suntingan narasi |
| Kalimat bukti angka | Rumus 8 (efisiensi tersirat) dari B2 | TURUNAN |

### B1 · Audit performa dan baseline (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| GMV, pengunjung, pesanan per bulan | PDT `kpi` per bulan | ADA (per panggilan bulan) |
| Konversi | PDT `kpi.cvr` = pembeli ÷ pengunjung (`lap:180-190`) | ADA, tetapi **beda definisi dengan fixture**, lihat K14 |
| Nilai per pesanan | `kpi.gmv ÷ kpi.pesanan` | TURUNAN (PDT punya `aov` di blok tertentu; dikunci di Fase 2) |
| GMV affiliate | Shopee: blok `afiliasi` dari AMS (`pdt_fact_creator_period`). TikTok: blok `kanal` + `afiliasi` | ADA, tetapi angka "Live & Video Affiliate" Wawasan Bisnis yang dipakai sampel **TIDAK ADA**. Ini kasus template §4 butir 4. |
| Rata-rata tiga bulan | Σ tiga bulan ÷ 3 | TURUNAN |
| Perubahan GMV per hari | Rumus 1 + 2, memakai `harian.hariTerisi` | TURUNAN (PDT hanya punya `gmvRataHarian`, `lap:270`) |
| TikTok: GMV video, kontribusi video, GMV LIVE | Blok `kanal` TikTok | ADA |
| TikTok + Tokopedia dipisah lalu dijumlah | `kpi` (`kanal='tiktok'`) + blok `tokopedia` | ADA terpisah; penjumlahan TURUNAN (K4) |
| Pesanan Tokopedia | blok `tokopedia` | ADA |
| Creator beromzet, ≥ Rp1 jt, porsi terbesar | `afiliasi.produktif` (gmv > 0, `pdt:4388`) ADA; ≥ Rp1 jt dan porsi top-1 TURUNAN dari `pdt_fact_creator_period` | ADA / TURUNAN |
| Tiga temuan, arah prioritas | Narasi revisi 0 dari aturan | TURUNAN (`usulan`) |
| Rujukan Strategi | `strategi_baseline_bulan` (B-1.x, `month_index` 1–6) | ADA, tetapi **jangan dipakai untuk angka deck**: isinya ketikan AM (prefill disarankan oleh `getBaselinePrefill`, ditulis oleh `saveBaseline` `sa:4991`) dan bisa berbeda dari PDT |

### B2 · Audit iklan dan pohon target (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| Biaya, penjualan iklan, ROAS per bulan | Blok `iklan` PDT (`lap:607` Shopee, `:477` TikTok) | ADA |
| Biaya per klik | Σ`biaya` ÷ Σ`klik` (`pdt_fact_ads`) | TURUNAN (PDT hanya menghitung CPC per kampanye, `lap:2320`) |
| Tayangan per hari | Σ`tayangan` ÷ hari | TURUNAN. "Hari" untuk iklan tidak diketahui karena fakta iklan per bulan, lihat §6.5 |
| TikTok: pendapatan kotor, ROI, biaya per pesanan | Blok `iklan` TikTok (`tujuan='lower'`; Ads Manager `upper` dikeluarkan sesuai guardrail M20 R9) | ADA |
| Skenario dasar | Rumus 6 | TURUNAN |
| Target | `strategi_target.nilai_stretch` metrik `gmv` per channel per `month_index` (D-2); `plan_target.nilai_dipakai` setelah Plan aktif | ADA, tetapi lihat §6.2: target fixture (+20% dari Oktober) **adalah usulan mesin**, sedangkan stretch Strategi berasal dari baseline +20% (`docs/decisions/2026-08-26-d-2-hitung-stretch-dari-baseline-sekarang-otomatis-bukan-lag.md`). Sumber resminya perlu diputuskan (K3, K15). |
| Pendorong (pengunjung, pesanan) | Rumus 7 | TURUNAN. `strategi_target` juga punya metrik `pengunjung`, `cr`, `aov`; QC 1 membandingkan keduanya |
| Efisiensi tersirat | Rumus 8 | TURUNAN; definisi porsi belum lengkap (§6.3) |
| Catatan penyebab | Narasi revisi 0 + AM | TURUNAN |
| Cek kapasitas | target GMV ÷ kuota konten | TURUNAN; sumber kuota lihat C1 |

### B3 · Roadmap 90 hari (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| Tiga fase: nama, periode | `strategi_fase` (G-1: `nama`, `tanggal_mulai`, `tanggal_akhir`, `tujuan`, `kriteria_lulus`, `urutan`) | ADA, tetapi **per Strategi, bukan per channel**. Sampel punya fase berbeda per channel ("Pulihkan creator" vs "Bangun materi dan mulai LIVE"). Lihat K19. |
| Tiga aksi per fase | `plan_row.aksi` per `plan` (periode = bulan) per `channel`; cadangan `strategi_pillar.aksi` per `channel` | ADA untuk periode 1. Periode 2–3 berstatus `Terjadwal` dan biasanya belum berisi baris. `strategi_pillar` tidak punya kaitan ke fase. |
| Angka hasil per fase | Target GMV bulan itu (B2) | TURUNAN |
| Syarat naik fase | `strategi_fase.kriteria_lulus` (teks, satu per fase) | ADA sebagai teks; "dua ukuran yang bisa diperiksa" tidak terstruktur |
| Prinsip eksekusi | `strategi.urutan_eksekusi_alasan` (E-13) paling dekat | ADA sebagian |
| Definisi berhasil 30/60/90 | `strategi.definisi_berhasil_30/60/90` (D-5) | ADA |

### B4 · Timeline per minggu (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| 13 baris minggu: mulai, aktivitas, PIC | `plan_row` (`aksi`, `divisi_pic`, `minggu_sasaran`, `visibilitas='Bagikan ke Klien'`) + `plan_row_week` (`minggu_no`, `kuota`) | TURUNAN. **Tidak ada entitas 13 minggu**: tiga `plan` × 4–6 minggu (`jumlah_minggu`, CHECK 4–6). Minggu dimulai di hari ulang bulan, bukan Senin (`weekOfDate` di `packages/domain/src/plan.ts:1698`). Tanggal mulai minggu TIDAK ADA sebagai kolom. |
| Cadangan bila Plan belum ada | `strategi_fase` + `strategi_pillar` | TURUNAN (`usulan`) |
| Tanggal kembar dan payday | `strategi_tanggal_besar` (G-2: `tanggal`, `nama`, `peran`) | ADA (diisi AM; tidak ada kalender platform di sistem) |
| Rutinitas bulanan | `strategi_resource` (F-2 konten, F-3 KOL, F-4 live vendor) dan/atau `plan_row.kuota` + `satuan` | ADA; lihat C1 untuk konflik sumber |

### B5 · Papan target dan risiko (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| Target GMV + 3–4 pendorong per bulan | `strategi_target` (`gmv`, `pengunjung`, `cr`, `aov`, `roas_min`, `acos_maks`, `affiliate_aktif`, `jam_live`, `jumlah_video`, `sku_winner`) per `month_index` per channel | ADA. "GMV affiliate per hari" dan "biaya iklan" bukan metrik `strategi_target` → TURUNAN dari pohon target |
| Kolom baseline | B1 | TURUNAN |
| Maksimal 3 risiko: pemilik, pencegahan | `strategi_risk` (H-1, **default-internal**: `risiko`, `dampak`, `kemungkinan`, `mitigasi`, `pic`) | ADA; tidak per channel. Tampil ke klien hanya bila AM membagikan H-1 |
| Catatan "bukan jaminan hasil" | Teks standar | ADA (konstanta) |

### B6 · Evaluasi berjalan (per channel)

| Field | Sumber pasti | Status |
|---|---|---|
| Realisasi, rata-rata harian | PDT bulan berjalan (`harian`, `kpi`) | ADA |
| Proyeksi, persen target, status, laju | Rumus 2–5 | TURUNAN |
| Target bulan berjalan | `plan_target.nilai_dipakai` (metrik `gmv`) bila bulan berjalan masuk periode Plan | ADA bila ada Plan. **Di deck onboarding (sampel), bulan berjalan November ada SEBELUM periode 90 hari (Des–Feb)**, sehingga target November (Rp330,5 jt = Oktober × 1,2) tidak punya sumber. Lihat K15. |
| Tabel per hari: GMV, pengunjung, pesanan, GMV affiliate, biaya iklan, ROAS | PDT dua bulan | TURUNAN |
| Realisasi Plan resmi | `plan_actual` (sumber `manual`/`otomatis`); `wrr_metrik` (`gmv_interim` **bukan** GMV resmi); `wrr_plan_rollup(plan_id)` | ADA, tetapi deck memakai PDT supaya identik dengan Laporan |
| Tiga tindakan + PIC + tanggal | — | **TIDAK ADA** terstruktur. Terdekat: `wrr_catatan.fokus_minggu_depan`, `plan_review.rekomendasi` (teks). Jadi isian AM (`usulan`). |

### C1 · Komitmen dua pihak dan anggaran

| Field | Sumber pasti | Status |
|---|---|---|
| Kuota kerja MEA per bulan per channel | `strategi_resource` (F-2 `konten`: `jumlah`+`satuan`; F-3 `kol`: `kreator` / `video_per_kreator`; F-4 `live_vendor`: jam), kolom `channel` | ADA, tetapi **tanpa indeks bulan**, dan "sama persis dengan kontrak" tidak bisa diperiksa: kontrak tidak punya kuota terstruktur (`services.qty` + `master_service_versions.unit`/`frequency`; `service_plan_gate.kuota_per_periode`) |
| Kewajiban klien bertanggal | `strategi_prasyarat_klien` (C-7: `item`, `pic_klien`, `deadline date`); `strategi_ketergantungan_klien` (E-12: `kapan` **teks**); `strategi.aset_dari_klien` (A-14) | ADA (C-7 bertanggal; E-12 tanggalnya teks) |
| Anggaran iklan per bulan per channel | `strategi_resource` jenis `budget_iklan` (F-1, **default-internal**: `nilai`, `sumber_dana`, `channel`) | ADA, tanpa indeks bulan (sampel: Rp46 jt, lalu Rp52 jt di Februari) |
| Batas waktu persetujuan konten | `strategi.sla_klien_jam` (A-13, default-internal) paling dekat | ADA sebagian (SLA respons klien, bukan khusus persetujuan konten) |

### C2 · Ritme review dan langkah berikutnya

| Field | Sumber pasti | Status |
|---|---|---|
| Laporan mingguan (hari tetap), review bulanan | `strategi.review_klien_frekuensi`, `review_klien_format`, `review_klien_pic` (G-3, teks bebas) | ADA (teks) |
| Masa berlaku 3 bulan, catatan "bukan jaminan" | Konstanta | ADA |
| Tiga langkah berikutnya bertanggal | — | **TIDAK ADA** → isian AM |

### Rekap kekosongan → kandidat `brand_deck_isian`

Persona (usia, kota, pemicu beli), tiga kutipan ulasan, pesan utama, klaim yang boleh, rating kompetitor, aktivitas kompetitor bertanggal, posisi GMV kategori, volume kata kunci, normalisasi harga per satuan, pengelompokan listing dan lini produk, tiga tindakan B6, tiga langkah C2, angka Wawasan Bisnis (Live & Video Affiliate, Penjualan dari Iklan, sumber kunjungan), dan tanggal mulai minggu B4 bila tanpa Plan.

---

## 3. (b) Fungsi yang dipakai ulang tanpa disalin

| Kebutuhan | Fungsi | Catatan |
|---|---|---|
| Angka bulanan PDT | `rakitLaporanShopee` / `rakitLaporanTiktok` (`pdt:4951`/`:4917`, ekspor) → `bangunLaporan*` (`lap:2755`/`:2712`, murni). Pintu ber-izin: `bacaLaporanPdt` (`pdt:5095`) | **Efek samping:** `hitungSkor*` menulis `pdt_fact_sku_period.kuadran`. TikTok melempar `ValidationError` bila tidak ada `pdt_benchmark` aktif (`pdt:3564`). Periode wajib `YYYY-MM-01` (`validasiPeriodeAwalBulan`, `pdt:3325`). |
| Angka yang sudah dikirim ke klien | `bacaKirimanLaporanPdt` (`pdt:5474`), `laporanUntukRenderPdt` (`pdt:6169`) | Payload beku `pdt_laporan_kiriman.payload`. Ini satu-satunya cara agar angka identik dengan yang klien terima: rakit ulang belakangan bisa berbeda karena fakta ditulis ulang setiap unggah ulang. |
| Turunan dari fakta (creator ≥ Rp1 jt, pembeli lama, ROAS per SKU, klik, tayangan) | `pdt-prefill.ts`: `bacaFaktaShopDaily` (`:83`), `bacaFaktaSkuPeriode` (`:241`), `bacaFaktaCreatorPeriode` (`:396`), `bacaFaktaAds` (`:471`), `bacaPeriodeTerverifikasiTerbaru` (`:612`) | Sudah diekspor. Perlu dibuktikan di Fase 2/3 bahwa filter basis dan kanalnya sama dengan pembaca laporan (`bacaKpiShopDaily` `pdt:4008`, dan lainnya, yang privat). |
| Rumus kecil | `hitungCvr` (`lap:186`, privat), `persenPerubahan` (`lap:2393`, dipakai Tokopedia), `gmvRataHarian` (`lap:270`) | Diekspor bila perlu (perubahan kecil di `packages/core/src/pdt`, butuh persetujuan Fase 1) |
| Kuadran SKU | `klasifikasikanKuadranSkuShopee` / `…Tiktok` (`packages/core/src/pdt/kuadran.ts:199`/`:70`); kolom `pdt_fact_sku_period.kuadran` | Baca kolom yang sudah tersimpan (mode benchmark/absolut). Mode relatif tidak disimpan. |
| Strategi lengkap | `getStrategi(sql, actor, id)` (`sa:1892`) → `loadDetail` (`sa:2662`); tipe `StrategiDetail` (`sa:1457-1482`) | **`strategiDetail` (nama di prompt) tidak ada.** |
| Penyaring visibilitas | `shareableFieldIds(sql, id)` (`sa:6336`) → `visibility.shareableFields` (`packages/core/src/visibility.ts:287`) | Dipakai sebelum serialisasi payload mode klien, pola `resolveShareLink` (`sa:6611`). `clientView` (`sa:6423`) **tidak** dipakai ulang: hanya punya 4 blok dan memakai gerbang D-2 untuk D-1/D-4. |
| Strategi aktif per kontrak | `activeStrategiOfContract` (`sa:6404`, privat), `activeStrategi(sql, serviceId)` (`sa:3276`) | Pemaku versi: simpan `strategi.id` baris versi (preseden `plan.strategi_id`). |
| Saran baseline | `getBaselinePrefill(sql, actor, id)` (`sa:2253`) | Sebatas saran; mendahulukan fakta PDT bila ada batch `verified`. Tidak dipakai untuk angka deck. Berguna sebagai rujukan tes kecocokan. |
| Rollup Rekap Mingguan | `wrr_plan_rollup(p_plan_id) RETURNS jsonb` (`M/20260813090000_m6d_wrr_rollup.sql:41`), dibungkus `getPlanRekapRollup` (`packages/domain/src/recap.ts:524`) | Hanya rekap `Ditutup`/`Ditutup Otomatis`; tanpa target. Opsional untuk B6. |
| Periode Plan | `computePeriods` (`plan.ts:863`), `weekOfDate` (`:1698`), `deriveWeeklyDistribution` (`:1714`) | Untuk menyusun 13 baris B4 dari tiga periode. |
| Mesin status, ID, audit | `statemachine.transition` (`packages/core/src/statemachine.ts:113`), `ident.nextId` (`packages/core/src/ident.ts:265`), `sm_transition` 11 argumen (`M/20260925010000_d3_gerbang_edge_bertingkat.sql:96`) | Pola `runPdtLaporanTransition` (`pdt:~5835`). |
| Penyaji HTML | Pola `renderLaporanHtml(laporan, mode)` (`packages/core/src/pdt/render.ts:612`): blok internal di balik `mode==='internal' ? … : ''`, metrik null dihilangkan di mode klien | `DOC_CSS` **tidak** dipakai mentah karena `@page{margin:12mm}` global dan potret. Pakai ulang `PRINT_BOOT` (`packages/core/src/docassets/print.ts:21`) dan `icons.ts`. |
| Wire | Pola `PdtLaporanKirimanWire` / `pdtLaporanKirimanToWire` (`apps/api/src/lib/wire.ts:10782-10812`) | Antarmuka penuh, kunci nullable selalu hadir. |

---

## 4. (c) Tier visibilitas field Strategi yang dipakai deck

Sumber tier: `packages/core/src/visibility.ts`. Keterangan kolom "Klien": "Ya, bila dibagikan" berarti masuk payload mode klien hanya bila overlay `strategi_field_visibility` berisi `Bagikan ke Klien`. "Ya, kecuali dimatikan AM" berarti tier default-shareable.

| Field ID | Kolom | Slide | Tier | Klien |
|---|---|---|---|---|
| A-1 | `nama_brand` | 0 | default_shareable | Ya, kecuali dimatikan AM |
| **A-3** | `margin_kotor_persen` | A3 | **default_internal** | Ya, bila dibagikan |
| A-5 | `usp` | A5 | default_shareable | Ya, kecuali dimatikan AM |
| A-6 | `kapasitas_stok`, `lead_time_restock_hari` | A3 | default_shareable | Ya, kecuali dimatikan AM |
| A-11 | `pantangan_klien` | A5 | default_shareable | Ya, kecuali dimatikan AM |
| **A-13** | `sla_klien_jam` | C1 | **default_internal** | Ya, bila dibagikan |
| A-14 | `aset_dari_klien` | C1 | default_shareable | Ya, kecuali dimatikan AM |
| B-0.x, B-1.x, B-2.x, B-5.x | channel, baseline, trafik, iklan | 0, B1 | default_shareable | Ya, kecuali dimatikan AM (angka deck tetap dari PDT) |
| **B-3.3** | `top_sku[].margin_persen` | A3 | **default_shareable** (seluruh Bagian B) | **Ya, kecuali dimatikan AM**, berbeda dari asumsi prompt |
| B-3.5 | `sku_stok_kritis` | A3 | default_shareable | Ya, kecuali dimatikan AM |
| B-5.4 | `top_keyword` | A4 | default_shareable | Ya, kecuali dimatikan AM |
| B-9.1/2/3 | `kompetitor`, `kompetitor_lebih_baik`, `celah_kompetitor` | A4 | default_shareable | Ya, kecuali dimatikan AM |
| C-1..C-4 | `strategi_diagnosa` | A6 | default_shareable | Ya, kecuali dimatikan AM |
| C-5 | `strategi_quick_win` | A6 | default_shareable | Ya, kecuali dimatikan AM |
| **C-6** | `strategi_risiko_struktural` | — | **default_internal** | Ya, bila dibagikan (tidak dipakai deck) |
| C-7 | `strategi_prasyarat_klien` | C1 | default_shareable | Ya, kecuali dimatikan AM |
| D-1 | `strategi_target.nilai_floor` | B2, B5 | default_shareable | Ya, kecuali dimatikan AM (lihat K3) |
| D-2, D-4 | `strategi_target.nilai_stretch` | B2, B5 | default_shareable | Ya, kecuali dimatikan AM |
| D-5 | `definisi_berhasil_30/60/90` | B3 | default_shareable | Ya, kecuali dimatikan AM |
| **D-7** | `sanggahan_*` | — | **hard_internal** | **Tidak pernah** (juga di mode internal deck, jangan dimuat) |
| E-1 | `growth_thesis` | T | default_shareable | Ya, kecuali dimatikan AM |
| E-3/E-5..E-10 | `strategi_pillar` | B3, B4 | default_shareable | Ya, kecuali dimatikan AM |
| **E-4** | `strategi_pillar` jenis `harga` (`floor_price`) | A3 | **default_internal** | Ya, bila dibagikan |
| E-11 | `strategi_pillar` jenis `tidak_dikerjakan` | A6 | default_shareable | Ya, kecuali dimatikan AM |
| E-12 | `strategi_ketergantungan_klien` | C1 | default_shareable | Ya, kecuali dimatikan AM |
| E-13 | `urutan_eksekusi_alasan` | B3 | default_shareable | Ya, kecuali dimatikan AM |
| **F-1** | `strategi_resource` jenis `budget_iklan` | C1, B2, B5 | **default_internal** | Ya, bila dibagikan |
| F-2, F-3, F-4 | `strategi_resource` konten, KOL, live vendor | B4, C1 | default_shareable | Ya, kecuali dimatikan AM |
| **F-5** | `strategi_resource` jenis `divisi` | — | **hard_internal** | **Tidak pernah** |
| G-0, G-1, G-2, G-3 | siklus, fase, tanggal besar, review klien | 0, B3, B4, C2 | default_shareable | Ya, kecuali dimatikan AM |
| **H-1** | `strategi_risk` | B5 | **default_internal** | Ya, bila dibagikan |

Catatan penting:

1. **Diff J-4 menandai SELURUH Bagian F sebagai F-5** (`sa:6870`) dan seluruh pilar sebagai E-3 (`sa:6878`). Peta itu tidak boleh dipakai deck untuk menentukan tier; deck butuh peta field-ID → kolom sendiri yang diuji.
2. **Margin di Interview** (`interview_kualifikasi.margin_bersih`/`margin_kotor`, `interview_answer` B2-7/B2-8) berada di luar registri Strategi dan berstatus hard-internal di modul Interview (`packages/core/src/interview.ts:488`). Deck **tidak boleh** mengambil margin dari Interview, termasuk di mode internal, kecuali Anda memutuskan lain (K2).
3. Test yang ada untuk `/s/{token}` hanya memeriksa **tag** `fieldId`, bukan teks nilai (`packages/domain/src/strategi.test.ts:3966`). Kriteria selesai nomor 4 meminta pemeriksaan **string keluaran**, jadi pola tesnya baru.

---

## 5. (d) Keputusan yang bersinggungan

| Topik | Keputusan | Dampak ke deck |
|---|---|---|
| Satu permukaan laporan klien | `docs/decisions/2026-09-22-m20-satu-laporan-portal.md`; `…-m20-r11-versi-terbaru.md`; PRD M20 R11 (`docs/prd/CDPS_Module20_PDT_Laporan_Klien.md:216-268`). Dikunci `apps/api/src/lib/route-parity.test.ts:169-193` dan `web-client-portal/src/lib/nav.test.ts:6,11`. | Menu atau halaman portal baru melanggar kehendak pemilik ("jangan sampai ada 2 report") **meskipun** rute bernama `deck` lolos regex `report\|laporan\|pdt`. Menu baru pasti memerahkan `nav.test.ts`. |
| Tautan `/s/{token}` | `docs/decisions/2026-08-09-a-11-mendarat.md`, `2026-08-11-m6a-ditutup.md`; PRD M6A D20 (`docs/prd/CDPS_Module6A_Strategi.md:382`) | `strategi_share_token` terikat `contract_id` dan selalu me-resolve Strategi `Aktif` (`sa:6611`). Tidak ada keputusan yang mengizinkan dokumen lain. LT-61 sengaja tidak memakai pola ini. Rute `/s/` di luar `route-parity` (`apps/api/src/lib/parity-scan.ts:20`). |
| Snapshot beku | PDT Rule 21–23 (`docs/prd/CDPS_PDT_Pusat_Data_Toko.md:278-286`); `docs/decisions/2026-09-22-m20-insight-revisi-ganti-2026-09-16.md` | Trio kiriman beku (`_frozen()` memblokir UPDATE; DELETE masih terbuka), narasi append-only, publikasi bermesin status. Ubah angka berarti kiriman baru (`menggantikan_kiriman_id`). Pola ini cocok untuk deck. |
| Definisi GMV dan CVR | Shopee: basis `siap_dikirim` (Rule 16; `2026-09-15-pdt-g2-01-2.md`). TikTok: GMV kotor tanpa dikurangi refund (`2026-11-11-pdt-gmv-cvr-ikut-dasbor-tiktok.md`). Tokopedia: `kanal='tokopedia'`, tidak dicampur ke TikTok (`2026-09-23-m20-r8-f-01-tokopedia.md`). CVR = pembeli ÷ pengunjung di ketiganya (`2026-11-11-pdt-cvr-shopee-pembeli.md`). | Deck mewarisi semuanya (K4). Konversi fixture berbeda (K14). `open/pdt-cvr-skor-strategi.md` masih terbuka: skor dan prefill Strategi B-2.2 masih pesanan ÷ pengunjung. |
| Sales PIC membaca laporan | `docs/decisions/2026-11-19-pdt-laporan-sales-pic-baca.md`; `M/20261228010000_pdt_laporan_sales_pic_baca.sql` | Preseden untuk K7 (predikat `canBacaLaporanPdt` plus cabang RLS `jwt_is_sales_pic_*`). |
| Tier X-16 | `docs/decisions/2026-08-11-batch-keputusan-pemilik-pasca-merge-pr-126-b-08.md` butir 4 | I-4 hard-internal; A-15, A-16, I-1, J-1 default-internal; diff J-4 wajib disaring per field. |
| Floor vs stretch | `2026-08-07-o57-resolved.md`; `2026-09-24-o76-ditutup.md` (floor `dari_kontrak` beku); `2026-08-26-d-2-…` (stretch = baseline +20%) | K3. Terkait `open/x-11.md` (komposisi channel D-3) yang masih terbuka. |
| Dokumen tanpa internet | `docs/decisions/2026-09-05-cr-12-selesai.md` (opsi "Ringan"): font sistem, nol permintaan keluar, `window.print()` | K11 (font template). |
| Render same-origin | `docs/decisions/2026-09-08-laporan-klien-dirender-same-origin-oleh-cdps-sendiri-oq-8-me.md` | Bila kelak deck tampil di portal, polanya iframe same-origin. |

---

## 6. Uji silang fixture

Dihitung ulang secara independen dari angka mentah fixture, sebelum ada kode.

### 6.1 Lolos: siap dikunci sebagai tes emas Fase 2

| Harapan fixture | Hasil hitung |
|---|---|
| ROAS 7,50; 9,96; 6,35; 5,83 | 7,5036; 9,9636; 6,3499; 5,8317 ✓ |
| Target Nov–Feb | 330.519.092; 396.622.911; 475.947.493; 571.136.992 ✓ |
| Rata-rata harian GMV | Oktober 8.884.922; November 9.241.839; +4,02% ✓ |
| Pengunjung per hari | 5.234,1 → 6.021,3; +15,04% ✓ |
| Proyeksi November | 277.255.166; 83,88% (berisiko) ✓ |
| Laju yang dibutuhkan | 18.119.160 per hari (sisa 6 hari); 1,961 × laju sekarang ✓ |
| Pengunjung yang dibutuhkan | 233.648,6; 280.378,4; 336.454,0 ✓ (±2) |
| Pesanan yang dibutuhkan | 1.913,76; 2.296,51; 2.755,81 ✓ (setelah dibulatkan) |
| Kontribusi Sleep Patch | 36,98% ✓; dua listing 43,18% ✓; porsi biaya iklan 45,42% ✓ (÷ total dashboard) |
| Pembeli lama Oktober | 50,86% ✓ |
| Skenario dasar Des–Feb | 304.980.683; 335.478.751; 369.026.626 (cocok dengan sampel Rp305,0 / 335,5 / 369,0 jt) |
| Rata-rata tiga bulan | 402.789.625 (46,2% di atas baseline, cocok dengan sampel) |
| GMV affiliate per hari | −40,08% (cocok dengan sampel), **tetapi** memakai angka Wawasan Bisnis yang tidak ada di PDT (§6.4) |
| ROI TikTok | 3,53; 3,82; 2,79; 3,56 (cocok dengan sampel) |

### 6.2 Masalah definisi: perlu keputusan sebelum Fase 2

1. **Konversi (K14).** Fixture: 3,70%; 4,39%; 3,75%; 3,50%. Pesanan ÷ pengunjung = 0,70%; 1,14%; 0,82%; 0,76%. Pembeli ÷ pengunjung (definisi PDT) Oktober = 0,71%. Angka fixture adalah kolom platform "Tingkat Konversi Pesanan" (`pdt_fact_shop_daily.cr`, rasio **harian**; `packages/core/src/pdt/modules.ts:630,1095`), yang tidak bisa dijumlah menjadi angka bulanan tanpa definisi baru dan tidak bisa dihitung ulang dari angka mentah. Akibatnya QC 9 ("persentase dihitung ulang dari angka mentah") tidak bisa diterapkan pada angka itu. Pohon target dengan konversi platform juga tidak menutup: 233.649 × 3,75% × Rp207.248 ≈ Rp1,82 M ≠ Rp396,6 jt. Pohon target **wajib** memakai GMV per pengunjung atau pembeli ÷ pengunjung.
2. **Target dan "nilai resmi" (K15).** Target fixture (+20% dari Oktober) dihitung oleh deck. Dalam sistem, target resmi adalah `strategi_target.nilai_stretch` (Strategi disetujui), lalu `plan_target.nilai_dipakai`. Deck tidak boleh menghasilkan target sendiri yang berbeda dari Strategi yang dipaku. Rekomendasi: target deck **dibaca** dari Strategi. Rumus "+g per bulan" hanya menjadi usulan mesin saat Strategi belum punya target (draf).
3. **Efisiensi tersirat (rumus 8).** Sampel: 7,9 · 9,5 · 11,4 dengan biaya ditahan ±Rp46 jt. Hasil hitung:
   - Biaya ditahan = 38.490.426 ÷ **25** hari × 30 = 46.188.511 ✓. Data iklan sampai tanggal 25; data toko sampai tanggal 24.
   - Porsi penjualan iklan tidak didefinisikan periode maupun sumbernya. Wawasan Bisnis November (91,63%) menghasilkan 7,87 · 9,44 · 11,33. Wawasan Bisnis Oktober (93,65%) menghasilkan 8,04 · 9,65 · 11,58. Dashboard Oktober (94,65%) menghasilkan 8,13 · 9,75 · 11,70. **Sampel ternyata memakai porsi yang dibulatkan 92%** (7,90 · 9,48 · 11,38).
   - Catatan penyebab sampel ("ROAS 6 kali → biaya Rp60,8 jt") juga memakai 92%.
   - Fixture tidak memuat harapan untuk rumus ini. PRD perlu menetapkan: porsi = penjualan iklan **dashboard** ÷ GMV bulan baseline (satu-satunya sumber di PDT), tanpa pembulatan antara. Konsekuensinya, angka deck akan berbeda dari sampel di desimal pertama.
4. **QC 3 TikTok.** Pendapatan kotor iklan lebih besar dari GMV TikTok Shop di **keempat** bulan (14,9 jt > 7,9 jt; 13,8 > 9,8; 9,2 > 5,0; 10,9 > 5,1), bukan hanya Oktober. Bila pembandingnya GMV gabungan TikTok + Tokopedia, Oktober (10,2 jt > 9,2 jt) **tidak** memicu peringatan. Harapan fixture hanya konsisten dengan pembanding = GMV TikTok Shop. Usul: peringatan per bulan, empat butir untuk fixture.
5. **QC 1 TikTok.** Pohon target TikTok di sampel (B2 TikTok) **tanpa kolom pendorong**, sehingga QC 1 akan gagal untuk TikTok. Pengunjung TikTok tidak ada di fixture; tes emas TikTok butuh angka pengunjung dari PDT nyata.

### 6.3 Inkonsistensi kecil di sampel (tidak menghambat)

- B5 Shopee Februari menulis ROAS "≥ 10" dengan biaya ±Rp52 jt, sedangkan tesis dan B2 menulis 11,4 dengan biaya Rp46 jt. Keduanya konsisten bila biaya Februari Rp52 jt (571,1 jt × 92% ÷ 52 jt = 10,06), tetapi B2 menulis "biaya ditahan sekitar Rp46 jt per bulan" untuk ketiga bulan.
- Catatan B2 Shopee "Biaya per klik naik 36% sejak September" adalah September → November (2.324 → 3.155 = +35,8%). Fixture tidak memuat klik, sehingga CPC tidak bisa diuji.

### 6.4 Selisih dua sumber (template §4 butir 4)

| Hal | Sumber A | Sumber B | Selisih Oktober |
|---|---|---|---|
| Penjualan dari iklan Shopee | Dashboard iklan (`pdt_fact_ads`) 260.706.088 | Wawasan Bisnis 257.932.787 (tidak dipanen) | +1,1%. September: 440,0 jt vs 343,6 jt (+28%) |
| GMV affiliate Shopee | AMS (`pdt_fact_creator_period`) 126.998.843 | Wawasan Bisnis "Live & Video Affiliate" 62.643.487 (tidak dipanen) | +103% |

Deck hanya bisa memakai sumber A. Perbandingan "GMV affiliate per hari −40%" di sampel tidak dapat direproduksi.

### 6.5 Tanggal potong per sumber

Toko memakai data harian (sampai tanggal 24). Fakta iklan disimpan **per bulan** tanpa tanggal harian (`pdt_fact_ads.periode`), jadi "data iklan sampai tanggal 25" hanya bisa diketahui dari `pdt_upload_batch.periode_selesai` batch iklan. Rata-rata harian iklan bergantung pada angka itu: 38,49 jt ÷ 25 vs ÷ 24 memberi Rp1,54 jt vs Rp1,60 jt. Payload menyimpan `tanggal_potong` per sumber dari `periode_selesai` batch.

---

## 7. (e) Keputusan terbuka

Format: opsi → rekomendasi (alasan). Penomoran K1–K10 sama dengan prompt; K11 dan seterusnya adalah temuan audit.

**K1. Jalur ke klien**

| Opsi | Kelebihan | Biaya |
|---|---|---|
| (a) PDF unduh, AM kirim sendiri | Nol permukaan baru; tidak menyentuh R11, `nav.test.ts`, atau `/s/`; pola cetak sudah ada (CR-12) | Tidak ada jejak "sudah dibuka klien"; PDF bisa diteruskan tanpa batas waktu |
| (b) Perluas `/s/{token}` | Tautan bisa dicabut, ada log akses | Token terikat kontrak dan selalu Strategi Aktif; butuh tabel token kedua atau kolom jenis; rute di luar route-parity; tetap menjadi "dokumen kedua" yang bisa dilihat klien |
| (c) Permukaan portal baru | Satu login klien | Melawan R11 secara langsung; memerahkan `nav.test.ts`; butuh keputusan pemilik yang membatalkan sebagian R11 |

→ **Rekomendasi (a) untuk v1.** Kriteria selesai 6 (PDF 16:9) sudah menuntutnya. Status publikasi tetap ada sebagai tanda "versi final yang boleh dikirim" dan menahan QC gagal. (b) atau (c) baru dibahas setelah ada pemakaian nyata.

**K2. Margin dan anggaran iklan ke klien**

- Opsi: (a) tidak pernah tampil ke klien, dipakai menghitung dan tampil di mode internal; (b) ikuti overlay visibilitas Strategi per field; (c) selalu tampil.
- → **Rekomendasi (b) dengan satu pengetatan**: A-3, E-4, dan F-1 mengikuti overlay (default internal); B-3.3 margin per SKU **diperlakukan default-internal khusus di deck** walau tier Strategi-nya shareable, dan dicatat sebagai keputusan. ROAS impas (rumus 11) internal saja sampai diputuskan lain. Margin dari Interview tidak pernah dipakai.
- Catatan: sampel C1 menampilkan anggaran iklan ke klien ("untuk disetujui"). Dengan (b), AM harus membagikan F-1 secara sadar.

**K3. Floor dan stretch**

- Opsi: (a) floor dan stretch; (b) stretch saja; (c) stretch, floor hanya di mode internal.
- → **Rekomendasi (b) stretch saja di mode klien, floor di mode internal.** Sampel hanya punya satu kolom "Target". Floor adalah komitmen kontrak (D-1); menampilkan dua angka mengundang klien menagih yang lebih tinggi sambil menganggap yang lebih rendah sebagai janji. Tautan `/s/` hari ini menampilkan floor → stretch; perbedaan ini perlu dicatat di keputusan.

**K4. Basis GMV per platform**

- → **Rekomendasi: ikut Laporan PDT sepenuhnya** (Shopee `siap_dikirim`, TikTok `net` kotor, Tokopedia terpisah).
- Tambahan yang perlu Anda setujui: TikTok Shop + Tokopedia **boleh dijumlah** menjadi "GMV gabungan" di Bagian B TikTok (template §1 menuntutnya; PDT tidak pernah menjumlahnya kecuali `recomputeTotalSalesPdt`).
- Porsi channel di A2 menjumlah lintas basis dengan label yang jelas: "basis berbeda per platform".

**K5. Ambang 95%/80% dan pertumbuhan dasar 10%**

- → **Setuju sebagai bawaan**, disimpan sebagai konfigurasi berversi dan dipaku ke tiap kiriman (`konfig_versi`). Fixture lolos dengan nilai ini.

**K6. Field tanpa rumah**

- Opsi: (a) tambah ke Strategi/Interview; (b) isian khusus deck; (c) campuran.
- → **Rekomendasi (c).**
  - Ke Strategi B-9.1 (karena bermanfaat di luar deck): rating dan aktivitas kompetitor bertanggal, satuan harga, serta naikkan batas kompetitor dari 3 ke 5.
  - Ke `brand_deck_isian` (per deck, bertipe, berpengisi): persona, kutipan ulasan, pesan utama, klaim yang boleh, volume kata kunci, pengelompokan listing dan lini produk, tiga tindakan B6, tiga langkah C2.
  - Perubahan Strategi menyentuh form Strategi, jadi butuh persetujuan eksplisit di Fase 1.
  - Bila Anda tidak ingin menyentuh Strategi, semuanya masuk (b).

**K7. Penerbit dan Sales PIC**

- Opsi: (a) AM menerbitkan sendiri seperti Laporan PDT; (b) AM mengajukan, Lead Account menyetujui.
- → **Rekomendasi (b)**. Deck adalah komitmen 90 hari dengan anggaran dan target, bukan laporan rutin, dan template §10 sendiri bertanya "siapa yang menyetujui". Gunakan `require_lead` di edge `Diajukan → Terbit`.
- Sales PIC **boleh membaca** mengikuti preseden 2026-11-19 (sales menjanjikan deck ini ke klien).

**K8. Irama**

- Opsi: (a) satu entitas per kontrak per siklus 90 hari dengan kiriman berulang; (b) entitas terpisah untuk Analysis, Roadmap, dan Evaluasi.
- → **Rekomendasi (a)**: `brand_deck` per (kontrak, siklus). Kiriman ke-n bisa berupa deck penuh atau **jenis `evaluasi`** (hanya B6 per channel, bulanan).
- Brand Analysis per kuartal atau per enam bulan (template §10) cukup menjadi aturan kapan deck penuh wajib dibuat ulang.

**K9. Fixture**

- → **Rekomendasi: disamarkan** ("Klien Wellness A", nama SKU generik).
- Repo publik untuk tim dan seed Alpha Digital sudah menjadi preseden contoh fiktif. Angka tetap sama persis.

**K10. Strategi belum Aktif atau Plan belum ada**

- → **Rekomendasi: boleh dirakit sebagai draf internal dengan penanda**, tetapi **tidak bisa diajukan atau diterbitkan** sebelum Strategi `Aktif` (gagal QC baru "strategi_aktif").
- Plan yang belum ada **tidak** menahan penerbitan: B4 dirakit dari fase dan pilar (`usulan`), sesuai struktur deck di prompt.

**K11 (baru). Font template vs CR-12**

- Opsi: (a) font sistem, judul serif sistem (Georgia/"Times New Roman"); (b) tanam Instrument Serif dan Inter sebagai woff2 base64 (keduanya berlisensi OFL; menambah ±150–300 KB per dokumen; tetap nol permintaan internet); (c) Google Fonts (melanggar CR-12).
- → **Rekomendasi (b)**. Memenuhi CR-12 ("nol permintaan internet") dan identitas visual template. Butuh keputusan karena CR-12 secara eksplisit memilih font sistem untuk dokumen laporan.

**K12 (baru). Nomor modul dan prefix**

- → **M22 "Brand Deck"**. Prefix `ident_next` baru **`BDK`** untuk `brand_deck`. Kiriman, narasi, dan publikasi memakai `bigint identity` tanpa prefix (preseden `pdt_laporan_kiriman`, `docs/DATA_MODEL.md:121-135`).

**K13 (baru). Cara mengambil angka PDT**

| Opsi | Kelebihan | Kelemahan |
|---|---|---|
| (a) Hanya dari kiriman PDT beku per bulan | Identik dengan yang klien terima | Bulan tanpa kiriman tidak bisa dipakai; bulan berjalan tidak pernah punya kiriman bulanan |
| (b) Panggil `rakitLaporan*` per bulan | Selalu tersedia | Menulis `kuadran` (idempoten, tetapi menulis di jalur baca); TikTok wajib punya benchmark |
| (c) Campuran | Bulan penuh memakai kiriman `[Terbit]` terbaru bila ada, selain itu rakit langsung; tiap nilai membawa `sumber` = `kiriman:<id>` atau `fakta:<batch>` | Dua jalur yang harus dijaga sama |

→ **Rekomendasi (c).** Ditambah penambahan kecil di PDT yang perlu Anda setujui di Fase 1: varian perakit **tanpa menulis kuadran** (membaca kuadran yang tersimpan) untuk dipakai deck.

**K14 (baru). Definisi konversi di deck**

- Opsi: (a) pembeli ÷ pengunjung (identik dengan PDT; fixture diubah ke 0,71%); (b) "Tingkat Konversi Pesanan" platform (cocok dengan sampel, tetapi tidak bisa dihitung ulang dan butuh aturan agregasi bulanan baru).
- → **Rekomendasi (a)**, sekaligus memperbarui fixture. Aturan "identik dengan PDT" dan QC 9 hanya bisa dipenuhi oleh (a).

**K15 (baru). Sumber target, termasuk bulan berjalan sebelum siklus**

- Target bulan 1–3 dibaca dari `strategi_target.nilai_stretch` versi yang dipaku, dan setelah Plan aktif dari `plan_target.nilai_dipakai`. Selisih keduanya tampil di mode internal.
- Target bulan berjalan yang mendahului siklus (November di sampel): opsi (a) `contracts.target_gmv_bulanan`; (b) `clients.target_gmv`; (c) rumus mesin berlabel `usulan`; (d) B6 tidak dibuat di deck onboarding.
- → **Rekomendasi (d) untuk deck pertama.** Template sendiri menghapus B6 untuk brand baru, dan evaluasi melawan target yang belum disepakati tidak adil. Bila Anda tetap ingin B6 seperti sampel, pakai (c) dengan label usulan.

**K16 (baru). Pemetaan channel**

- Strategi memakai `Shopee` / `TikTok Shop` / `Tokopedia`; PDT memakai `client_platforms` (tiktok / shopee), dengan Tokopedia sebagai `kanal` di dalam platform TikTok.
- → Aturan: Bagian B "TikTok Shop dan Tokopedia" = `client_platform` TikTok (`kpi` + `tokopedia`). Target diambil dari `strategi_target` channel `TikTok Shop` **ditambah** `Tokopedia` bila keduanya ada.

**K17 (baru). Enum hambatan utama**

- Opsi: (a) perluas enum `strategi_diagnosa.bottleneck` dengan `efisiensi_iklan` dan `creator` (sentuh Strategi); (b) deck memetakan enum Strategi ke lima kategori template, dan yang tidak terpetakan diisi AM di deck.
- → **Rekomendasi (a)**, karena diagnosa sampel Shopee ("efisiensi iklan dan creator") tidak bisa diwakili enum sekarang.

**K18 (baru). Mode brand baru**

- → Masuk v1 sebagai varian struktur: B1 dan B6 tidak dibangun, A4 dua slide, B2 berisi asumsi (`strategi_assumption`, D-8).
- Pemicunya: semua channel berstatus `Belum Aktif` di Strategi, atau tidak ada batch PDT `verified`.

**K19 (baru). Fase per channel**

- `strategi_fase` berlaku per Strategi, sedangkan sampel punya fase per channel.
- Opsi: (a) fase sama untuk semua channel, aksi per channel dari Plan/pilar; (b) tambah kolom `channel` ke `strategi_fase` (sentuh Strategi).
- → **Rekomendasi (a) untuk v1.** Nama fase menjadi narasi per channel yang boleh disunting AM.

---

## 8. (f) Rencana gelombang kerja

Perkiraan berkas. "Baru" = berkas baru; "ubah" = sunting berkas yang ada.

**Gelombang 1 — Fase 1, PRD dan keputusan (dokumen saja)**
- Baru: `docs/prd/CDPS_Module22_Brand_Deck.md`.
- Baru: satu berkas `docs/decisions/2026-11-xx-<slug>.md` per jawaban K.
- Baru: sisa pertanyaan di `docs/decisions/open/m22-*.md`.
- Ubah: `docs/prd/CDPS_Build_Plan.md` (manifest), `docs/DATA_MODEL.md` (baris BDK dan tabel), `docs/STATE_MACHINES.md` (mesin `brand_deck`; sekalian mencatat celah §pdt_laporan, tanpa memperbaikinya).
- Usulan, butuh izin Anda: satu baris di `CLAUDE.md` untuk M22, mengikuti pola M16–M21.

**Gelombang 2 — Fase 2, mesin murni (`packages/core`, tanpa DB/UI)**
- Baru: `packages/core/src/branddeck/`:
  - `types.ts` (payload berversi `cdps.branddeck.v1`, `Nilai{nilai, sumber, periode, status}`)
  - `rumus.ts` (rumus 1–14)
  - `pohon.ts` (pohon target dan efisiensi)
  - `qc.ts` (QC 1–10)
  - `narasi.ts` (revisi 0 dari aturan)
  - `rakit.ts` (input terstruktur → payload)
  - `visibilitas.ts` (peta field-ID deck → tier, total, diuji)
  - `konfig.ts` (ambang berversi)
  - `index.ts`
- Baru: tes `*.test.ts` per berkas dan `fixture-klien-wellness.ts`.
- Ubah: `packages/core/src/index.ts` (ekspor). Bila K13 disetujui: ekspor kecil di `packages/core/src/pdt/laporan.ts`.
- Perkiraan 12–15 berkas.

**Gelombang 3 — Fase 3, skema, domain, route**
- Baru: `supabase/migrations/2026MMDD010000_m22_brand_deck.sql`, berisi:
  - Tabel: `brand_deck`, `brand_deck_kiriman` (beku), `brand_deck_narasi` (append-only), `brand_deck_isian`, `brand_deck_publikasi`, `brand_deck_konfig` (berversi, append-only)
  - Mesin `brand_deck` di `sm_machines`/`sm_edges`, prefix `BDK`
  - RLS dengan helper `jwt_*` baru bila perlu
  - Event notifikasi katalog v27 bila K7(b) (mis. `branddeck.diajukan`)
- Ubah: `packages/core/src/ident.ts` (PREFIXES), `packages/core/src/notification.ts`.
- Baru: `packages/domain/src/branddeck.ts` (pemuat data, rakit, simpan snapshot, sunting narasi, isian, ajukan, terbitkan, cabut), `branddeck.test.ts`, `branddeck.rls.test.ts`.
- Bila K13 disetujui: varian baca kuadran di `packages/domain/src/pdt.ts`.
- Baru: `apps/api/src/app/api/v1/account/brand-deck/**/route.ts` (±8 rute); ubah `apps/api/src/lib/wire.ts`.
- Ubah gerbang hitungan, **keduanya dalam satu commit**:
  - `.github/workflows/ci.yml` dan `scripts/db-rebuild.sh`: tabel 202→208, prefix 47→48, mesin 38→39, event 98→99 bila ada.
  - `supabase/tests/immutability_checks.sql`, `supabase/tests/rls_checks.sql` (ledger §44 bila ada helper baru).
- Perkiraan 20–25 berkas.
- Migrasi **hanya ditulis**, tidak diterapkan ke CDPS SG.

**Gelombang 4 — Fase 4, layar internal dan penyaji**
- Baru: `packages/core/src/branddeck/render.ts` + `css.ts` (16:9, `@page size:1920px 1080px`, satu slide per halaman, tanpa menyentuh `DOC_CSS`), `render.test.ts` (termasuk tes string mode klien: nol field hard-internal, nol default-internal yang belum dibagikan, nol penanda QC, nol istilah internal).
- Baru: `web-internal/src/app/(shell)/account/brand-deck/page.tsx`, `[id]/page.tsx`, komponen (rakit, isian, narasi, QC, pratinjau, cetak), dan `lib`.
- Ubah: navigasi sidebar `web-internal`.
- Verifikasi mata di Chromium: cetak 22 halaman, tanpa teks terpotong.
- Perkiraan 12–18 berkas.

**Gelombang 5 — Fase 5, jalur ke klien.** Bergantung K1. Dengan (a): nol berkas tambahan di luar Gelombang 4.

---

## 9. Temuan di luar cakupan (dicatat, tidak diperbaiki)

1. **`sesiLive` TikTok selalu kosong.** `bacaSesiLive` menyaring `waktu_posting` (`pdt:4742`), sedangkan penulis `tt_live` menyimpan `waktu_posting: null` (`pdt:1655`). Diverifikasi langsung.
2. `docs/STATE_MACHINES.md` tidak punya bagian untuk mesin #36 `pdt_laporan`.
3. `docs/DATA_MODEL.md` §1 tidak punya baris `pdt_laporan_insight` maupun `pdt_laporan_publikasi`.
4. `pdt_laporan_insight` memakai trigger beku khusus, bukan `forbid_mutation()`, sehingga tidak tercakup larik `supabase/tests/immutability_checks.sql:86-95`.
5. `pdt_laporan_kiriman` hanya memblokir UPDATE; DELETE masih terbuka (mengikuti preseden `client_reports`; mungkin disengaja).
6. Komentar basi di `lap:2493` (distribusi Shopee "selalu null", padahal sekarang terisi) dan `lap:1695-1697` (mengaku tidak ada kolom batal, padahal `pesanan_dibatalkan` ada).
7. `clientView` Strategi (`sa:6445-6453`) menampilkan D-1 floor dan seluruh metrik D-4 di bawah gerbang D-2, sehingga mematikan D-1 atau D-4 tidak berefek. Nilainya juga mentah (`"180000000.00 → 200000000.00"`), tidak diformat.
8. PRD M6A berlawanan dengan dirinya sendiri: Rule 9 menyebut "E-9 Tidak Dikerjakan", sedangkan tabel §4 dan kode memakai E-11.
9. `interview_pertanyaan_template` (`M/20261228090000_…`) bertajuk "tidak diterapkan ke produksi oleh PR ini"; mungkin belum ada di live.

---

## 10. Verifikasi yang dijalankan di Fase 0

- Baseline sebelum perubahan apa pun:
  - `npm run typecheck`: lolos.
  - `npm run lint -w @cdps/api -- --max-warnings 0`: lolos.
  - Tes:

    | Paket | Lulus | Dilewati | Gagal |
    | --- | --- | --- | --- |
    | core | 1.757 | 0 | 0 |
    | domain | 617 | 2.724 | 0 |
    | api | 645 | 144 | 0 |
    | db | 29 | 81 | 0 |

  - Tes yang dilewati butuh `DATABASE_URL`, yang tidak tersedia di container ini. CI menjalankannya dengan Postgres 17.
- Uji silang fixture (§6) dihitung dengan skrip Python terpisah dari angka mentah, bukan dari kode repo.
- Klaim-klaim kunci diverifikasi langsung ke kode:
  - Efek samping tulis kuadran: `pdt:3349`.
  - Definisi CVR: `lap:180-190`.
  - Kunci satu permukaan laporan: `route-parity.test.ts:169-193`, `nav.test.ts`.
  - Blok Target `/s/`: `sa:6445-6453`.
  - Enum bottleneck: `M/20260807000000:62-65`.
  - Bug `sesiLive`.
  - Tier B-3.3: `visibility.ts`.
