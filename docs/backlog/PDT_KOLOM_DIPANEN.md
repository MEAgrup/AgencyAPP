# `kolom_dipanen` per modul — PDT (Pusat Data Toko)

> Disusun sesi 2, 2026-09-13, sebagai Tugas 2 dari `docs/handoff/HANDOFF_PDT_SESI1.md` §4.
> Ini adalah **daftar sumber** untuk `pdt_parser_modul.kolom_dipanen` (PDT-27) — bukan migrasi,
> bukan kode. Format komentar konsumen mengikuti gaya `-- konsumen: report.dim_gmvmax(0.22),
> copilot.D1-D5, sectionB.B-2.3` yang diminta di §4 Tugas 2.
>
> **Tiga bucket**, per keputusan Nerissa §2.3 Q-6 dan §4 Tugas 2:
> 1. **Derived-keep** — sudah ada di PRD §7 **dan** punya konsumen nyata. **Auto**, dipindahkan
>    apa adanya dari §7 (daftar itu sendiri sudah diverifikasi konsumennya saat PRD ditulis).
> 2. **Derived-add** — §7 **melewatkan** kolom ini padahal kode mewajibkannya
>    (`docs/handoff/HANDOFF_PDT_SESI1.md` §3). **27 baris**, **Auto** — sudah disetujui ketokan F-1.
>    Setiap baris dikutip ke `requireCols`/pemanggil kolom yang sebenarnya, dengan nomor baris.
> 3. **Human call** — kolom tanpa konsumen ⇒ dibuang (ketokan Q-6 "Buang sesuai rekomendasi"),
>    kecuali `Kata Pencarian`/`SOV` yang **ditahan** menunggu Anty. **Satu gap dicatat apa
>    adanya**: daftar 11 nama kolom yang direkomendasikan dibuang tidak tertulis di repo mana pun
>    yang bisa ditemukan sesi ini — lihat §3 di bawah. Menebak nama kolomnya melanggar
>    `CLAUDE.md` ("never invent fields") dan PDT_BACKLOG.md §7 butir 1 ("menebaknya = whitelist
>    salah yang memegang data"), jadi baris itu **tidak** ditulis di sini.
>
> Kolom `platform_product_id`/`Seller SKU`/harga satuan/`Product category`/`gmv_dari_kreator`/
> `Sampel terkirim`/`ID Video`/`ID Kreator`/GMV basis **pesanan dibayar** — field Product Exchange
> yang PRD Rule 8 wajibkan meski laporan klien tidak memakainya — sudah masuk bucket 1 di bawah,
> ditandai `[PX]`. Jangan dihapus karena "tidak ada di report".

---

## 1. TikTok

### 1.1 `tt_orders` — `Semua pesanan-*.csv`
Bucket 1 (derived-keep), dari PRD §7.1:

| Kolom | Konsumen |
|---|---|
| `Order ID` | -- konsumen: pdt_fact_sku_period.basis_dibayar (kunci baris) |
| `SKU ID` | -- konsumen: pdt_sku_master.platform_product_id [PX] |
| `Seller SKU` | -- konsumen: pdt_sku_master.seller_sku [PX] |
| `Product Name` | -- konsumen: pdt_sku_master.nama_produk |
| `Variation` | -- konsumen: pdt_sku_master.nama_variasi |
| `Quantity` | -- konsumen: pdt_fact_sku_period.produk_terjual |
| `SKU Unit Original Price` | -- konsumen: pdt_sku_master.harga_satuan_terakhir [PX] — **bukan** input `price_segment` (K-4, kolom itu sendiri diblokir; harga mentahnya tetap boleh disimpan) |
| `SKU Subtotal After Discount` | -- konsumen: pdt_fact_sku_period.gmv basis dibayar [PX] |
| `Order Status` | -- konsumen: filter status pesanan dibayar |
| `Paid Time` | -- konsumen: periode/basis pesanan dibayar (PDT-19) |
| `Product Category` | -- konsumen: pdt_sku_master.kategori_platform [PX] |
| `Creator Handle` | -- konsumen: atribusi kreator, `is_akun_toko` |

Bucket 2 (ditambahkan sesudah §7, konsumen diverifikasi ke berkas asli):

| Kolom | Konsumen |
|---|---|
| `Created Time` | -- konsumen: `pdt_fact_shop_daily.pesanan_dibatalkan` + `pesanan_penyebut_batal` basis `net` (B-1 `% Batal`) — **opsional** (G1-08-SEBAGIAN) |

> `Created Time` ditambahkan 2026-09-20 (**B1-BATAL-TIKTOK**, `docs/DECISIONS.md`, ketokan
> pemilik). Ia satu-satunya kolom tanggal yang dibutuhkan `% Batal` B-1 TikTok: pembilangnya
> `Order Status = Dibatalkan`, penyebutnya cacah `Order ID` unik pada hari yang sama, dan
> keduanya diatribusikan ke tanggal pesanan DIBUAT — "dari pesanan yang masuk hari itu,
> berapa persen batal".
>
> `Cancelled Time` ADA di berkas tapi **sengaja tidak dipanen**: dengan atribusi `Created
> Time` ia nol konsumen, dan memanen kolom tanpa konsumen adalah skema spekulatif (aturan
> yang sama dipakai migrasi `20261105010000` saat menolak `'Penjualan Dibatalkan'`).
>
> Penyebutnya perlu kolom DB sendiri — bukan `pdt_fact_shop_daily.pesanan` — karena `pesanan`
> milik `tt_shop_analytics` dan populasinya berbeda: pada Avitaskin Juli 2026, Shop Analytics
> melaporkan **143** pesanan sementara `tt_orders` punya **169** `Order ID` unik yang dibuat
> bulan itu (119 non-batal), dengan selisih harian yang berayun dua arah. Rinciannya di
> migrasi `20261125010000`.

Sisa §7 sudah lengkap terhadap konsumen yang diverifikasi; `tt_orders` tetap kanonik sisi
rekonsiliasi TikTok (P-01).

### 1.2 `tt_product_analytics` — `product_list_*.xlsx` (176 kolom, header baris 4)
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `ID Produk` | -- konsumen: pdt_fact_sku_period (kunci) [PX] |
| `GMV` | -- konsumen: pdt_fact_sku_period.gmv |
| `GMV dari kreator` | -- konsumen: pdt_fact_sku_period.gmv_dari_kreator [PX] |
| `GMV dari video penjual` / `GMV dari LIVE penjual` | -- konsumen: pdt_fact_sku_period.gmv_video_penjual / gmv_live_penjual |
| `Pesanan SKU` | -- konsumen: pdt_fact_sku_period.pesanan_sku |
| `AOV (pesanan SKU)` | -- konsumen: pdt_fact_sku_period (turunan) — **ejaan DIKOREKSI 2026-09-19** dari `AOV` polos (alias) |
| `CTR` | -- konsumen: pdt_fact_sku_period.ctr — polos, ini memang ejaan nyatanya |
| `CTOR (pesanan SKU)` | -- konsumen: pdt_fact_sku_period.ctor — **ejaan DIKOREKSI 2026-09-19** dari `CTOR` polos (alias) |
| `Impresi produk` | -- konsumen: pdt_fact_sku_period.impresi |
| `Status daftar produk` | -- konsumen: pdt_sku_master.status_listing — **OPSIONAL sejak 2026-09-30**: ekspor tampilan baru (Sep 2026) tidak lagi membawanya (TT-ADS-GMVMAX-KAMPANYE) |

Bucket 2 (derived-add — `report/metrik.ts:457`, `adsscanner/tiktok/metrik.ts:58-77`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Nama` | -- konsumen: report.dim_produk(0.12) label sumbu, adsscanner.nama (`adsscanner/tiktok/metrik.ts:67`) | `requireCols` throw di `report/metrik.ts:457` |
| `Klik produk` | -- konsumen: report.dim_produk(0.12) sumbu X kuadran SKU, adsscanner.klik (`:62`) | dimensi Portfolio Produk 0.12 mati; sumbu X kuadran hilang |
| `Produk terjual` | -- konsumen: pdt_fact_sku_period.produk_terjual → Strategi B-3.3 (unit terjual per SKU) | kolom "unit terjual" B-3.3 TikTok kosong; berkas TETAP dipakai (`sebagian`, bukan `gagal`) |

> **`Produk terjual` DITAMBAHKAN 2026-09-20** (`docs/DECISIONS.md` B33-TIKTOK-UNIT).
> Kolom ke-22 di bawah kelompok `'Semua'`, jadi `header.findIndex` (kecocokan
> PERTAMA) mengambilnya seperti kolom lain. Ia BERBEDA dari `Pesanan SKU` yang
> sudah dipanen: pada tiga produk teratas berkas asli, `Pesanan SKU` 57/27/12
> vs `Produk terjual` 58/27/12 — unit selalu ≥ pesanan. Menukar keduanya akan
> membuat B-3.3 melaporkan pesanan sebagai unit.
>
> Ia masuk **Bucket 2 (opsional)**, bukan Bucket 1, dengan alasan yang sama
> `shopee_parent_sku`: modul ini `wajib: true`, jadi kolom WAJIB yang hilang
> menjatuhkan berkas ke `gagal` dan menutup pintu upload seluruh batch —
> persis regresi yang koreksi ejaan `AOV`/`CTOR` 2026-09-19 baru saja bereskan
> untuk modul INI.

### 1.3 `tt_transaction_product` — `Transaction_Analysis_Product_List_*.xlsx`
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `Product ID` | -- konsumen: pdt_sku_master (kunci) [PX] |
| `Product category` | -- konsumen: pdt_sku_master.kategori_platform [PX] |
| `GMV dari kreator` | -- konsumen: sinyal PX ("SKU sudah jalan di afiliasi") [PX] |
| `CTOR` | -- konsumen: pdt_fact_sku_period.ctor |
| `Video` / `Siaran LIVE` | -- konsumen: hitungan konten per SKU |
| `Sampel terkirim` | -- konsumen: pdt_fact_creator_period.sampel_terkirim [PX] |

Tidak ada baris bucket 2 — §7 sudah lengkap untuk modul ini.

### 1.4 `tt_transaction_creator` — `Transaction_Analysis_Creator_List_*.xlsx`
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `Creator name` | -- konsumen: pdt_fact_creator_period (kunci) |
| `GMV dari kreator` | -- konsumen: pdt_fact_creator_period.gmv |
| `AOV` | -- konsumen: pdt_fact_creator_period.aov |
| `CTOR` | -- konsumen: pdt_fact_creator_period.ctor |
| `Pesanan teratribusi` | -- konsumen: pdt_fact_creator_period.pesanan_teratribusi |
| `Tayangan video` | -- konsumen: copilot A1/A2 |

Bucket 2 (derived-add — `report/metrik.ts:540-545` `affiliateReport`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Video` | -- konsumen: pdt_fact_creator_period.jumlah_video, copilot A1/A2 | jumlah LIVE/video kreator tak terhitung |
| `Siaran LIVE` | -- konsumen: pdt_fact_creator_period.jumlah_live, copilot A1/A2 | idem |
| `Perkiraan komisi` | -- konsumen: copilot A1/A2, **PX Flow D `commission_pct`** (celah PX #1, §4 di bawah) | `commission_pct` PX kehilangan satu-satunya sumber TikTok |

### 1.5 `tt_video` — `Video Performance List_*.xlsx` (header baris 3)
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `ID Kreator` | -- konsumen: pdt_fact_content.creator_platform_id [PX] |
| `ID Video` | -- konsumen: pdt_fact_content.platform_content_id [PX] — menutup GMV Impact organik (PRD §6.2) |
| `Waktu` | -- konsumen: pdt_fact_content.waktu_posting |
| `Produk` | -- konsumen: pdt_fact_content.sku_id |
| `VV` | -- konsumen: pdt_fact_content.vv, report.dim_video(0.18) |
| `Likes` | -- konsumen: pdt_fact_content.likes |
| `Dibagikan` | -- konsumen: pdt_fact_content.dibagikan |
| `Klik Produk` | -- konsumen: pdt_fact_content.klik_produk |
| `Nama Kreator` | -- konsumen: label tampilan (fallback bila `ID Kreator` kosong) |

Bucket 2 (derived-add — `report/metrik.ts:361` `videoRows`, dimensi Video 0.18):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Informasi Video` | -- konsumen: report.dim_video(0.18) — caption/judul video (Rule O71: caption kosong ≠ video dibuang, `ID Video` tetap identitas); **sejak 2026-12-19 ditulis ke pdt_fact_content.judul** (Master Deck slide 16 / L4) | `requireCols` throw di `:361` |
| `GPM (Rp)` | -- konsumen: report.dim_video(0.18) — "Avg GPM" per video | idem |
| `GMV dari video (Rp)` | -- konsumen: report.dim_video(0.18), pdt_fact_content.gmv | idem — dimensi 0.18 mati |

### 1.6 `tt_live` — `Live Analysis*.xlsx` (header baris 3)
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `ID Kreator` | -- konsumen: pdt_fact_content.creator_platform_id [PX] |
| `Waktu Live` | -- konsumen: pdt_fact_content.platform_content_id (digit mentah) + `waktu_posting` — **TERISI sejak parser versi 11 (2026-12-19), jam dianggap WIB**; konsumen: Laporan PDT "Top 10 Sesi LIVE", Master Deck slot LIVE terbaik |
| `Durasi` | -- konsumen: pdt_fact_content.durasi_detik |
| `GMV dari LIVE (Rp)` | -- konsumen: pdt_fact_content.gmv, report.dim_live(0.22) |
| `Produk Terjual` | -- konsumen: pdt_fact_content (turunan) |

Bucket 2 (derived-add — `report/metrik.ts:299-311` `liveReport`, `baseline/metrik.ts:186-189` `live()`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Penonton` | -- konsumen: report.dim_live(0.22), copilot L3 | rata-rata penonton per sesi tidak terhitung |
| `CTOR` | -- konsumen: copilot L3 (`baseline/metrik.ts:188` `ctorMed`) | median CTOR LIVE hilang |
| `Kreator` (alias: `Nama panggilan`) | -- konsumen: `is_akun_toko` — pemisah toko-vs-afiliasi | sesi LIVE tak bisa dipisah toko vs kreator afiliasi |
| `Klik Produk` | -- konsumen: pdt_fact_content.klik_produk — penyebut CTOR LIVE (Master Deck L4) — **DITAMBAHKAN 2026-12-19, PDT-PANEN-FUNNEL-JUDUL-JAM** | CTOR LIVE tidak terhitung |
| `Pesanan Dibayar` | -- konsumen: pdt_fact_content.pesanan — pembilang CTOR LIVE (berkas asli: 4 ÷ 104 = 3,85% = kolom `CTOR` baris yang sama) — **DITAMBAHKAN 2026-12-19** | CTOR LIVE tidak terhitung |

### 1.7 `tt_shop_analytics` — `Shop Analytics_Key metrics_*.xlsx`
⚠️ P-01 terbuka (§6 handoff) — belum boleh jadi satu-satunya sisi rekonsiliasi; `tt_orders` kanonik.

Bucket 1:

| Kolom | Konsumen |
|---|---|
| `GMV` | -- konsumen: pdt_fact_shop_daily.gmv, sisi rekonsiliasi |
| `Pesanan` | -- konsumen: pdt_fact_shop_daily.pesanan |
| `Pembeli` | -- konsumen: pdt_fact_shop_daily.pembeli |
| `Pesanan SKU` | -- konsumen: pdt_fact_shop_daily (turunan) |
| `Pengunjung` | -- konsumen: pdt_fact_shop_daily.pengunjung |
| `Persentase konversi` | -- konsumen: pdt_fact_shop_daily.cr |
| `Pendapatan bruto` | -- konsumen: sisi rekonsiliasi Tokopedia (P-01, `baseline/detect.ts:26-27`) |

Bucket 2 (derived-add — `baseline/metrik.ts:55,63-72` `toko()`, dipakai ulang verbatim oleh report engine):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Pengembalian dana` | -- konsumen: `gmvNet` (standar GMV MEA = GMV − refund), report B-2.3 | `requireCols` throw di `baseline/metrik.ts:55`; `gmvNet` tidak bisa dihitung |
| `GMV dari LIVE kreator` | -- konsumen: kanal.live_kreator, dim kartu/live-split B-2.3 | idem (kolom wajib yang sama) |
| `GMV dari LIVE akun tertaut` (alias: `GMV LIVE penjual` / `GMV tidak langsung dari LIVE penjual`) | -- konsumen: kanal.live_toko (`report/metrik.ts:111-112`) | channel-mix GMV live toko-vs-afiliasi jatuh ke `null` |
| `GMV dari video afiliasi` | -- konsumen: kanal.video_kreator | channel-mix video jatuh ke `null` |
| `GMV dari video akun tertaut` | -- konsumen: kanal.video_toko, `kartu` (residual = GMV − live − video, `report/metrik.ts:113`) | `kartu` (Kartu Produk/Shop Tab) tidak terhitung — dimensi 0.14 kehilangan input |

### 1.8 `tt_ads_product` — `creative data for product campaigns *.xlsx`
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `ID Campaign` | -- konsumen: pdt_fact_ads.kampanye_id |
| `ID produk` | -- konsumen: pdt_fact_ads.sku_id |
| `ID video` | -- konsumen: pdt_fact_ads.content_id |
| `Akun TikTok` | -- konsumen: label kreatif |
| `Biaya` | -- konsumen: pdt_fact_ads.biaya, report.dim_gmvmax(0.22) |
| `Pesanan SKU` | -- konsumen: pdt_fact_ads.pesanan_sku |
| `Biaya per pesanan` | -- konsumen: pdt_fact_ads (turunan CPA) |
| `Impresi iklan produk` / `Jumlah klik iklan produk` | -- konsumen: pdt_fact_ads.tayangan / klik (ditambahkan `20261107010000`) |

**Kolom opsional G3-06** (dibaca, TIDAK di-whitelist — 2026-09-19): `Jenis materi iklan`
⇒ `pdt_fact_ads.tipe_kampanye_sumber`. Isi nyatanya `Video` → `video_ads`, `Kartu produk`
→ `lainnya`. Alasan tidak di-whitelist sama §2.3.

Bucket 2 (derived-add — `report/metrik.ts:150,171` `adsReport`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Pendapatan kotor` | -- konsumen: pdt_fact_ads.gmv/roas, report.dim_gmvmax(0.22) — sisi pendapatan ROAS | `requireCols` throw di `:150`; dimensi 0.22 mati — persis bug §1 PRD |

### 1.9 `tt_ads_live` — `livestream data for live campaigns *.xlsx`
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `Nama LIVE` | -- konsumen: pdt_fact_ads label |
| `ID Campaign` | -- konsumen: pdt_fact_ads.kampanye_id |
| `Biaya` | -- konsumen: pdt_fact_ads.biaya, report.dim_gmvmax(0.22) |
| `Pesanan SKU` | -- konsumen: pdt_fact_ads.pesanan_sku |
| ~~`ROI`~~ | **DIHAPUS `20261107010000`** — nama kolom aslinya `ROI (Toko saat ini)`, bukan `ROI` polos; membiarkannya menggagalkan setiap berkas nyata. `roas` toh diturunkan gmv÷biaya |
| `Tayangan LIVE` | -- konsumen: pdt_fact_ads.tayangan (ditambahkan `20261107010000`) |

`tt_ads_live` **nol kolom konfigurasi kampanye** — G3-06 menulis `tipe_kampanye_sumber = null`
untuk modul ini; tipenya (`live_ads`) sudah tertentu dari modulnya sendiri.

Bucket 2 (derived-add — `report/metrik.ts:151,191` `adsReport`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Pendapatan kotor` | -- konsumen: pdt_fact_ads.gmv/roas, report.dim_gmvmax(0.22) | `requireCols` throw di `:151`; dimensi 0.22 mati |

### 1.9b `tt_ads_product_kampanye` / `tt_ads_live_kampanye` — `Product campaign data *.xlsx` / `Live campaign data *.xlsx`

Ekspor GMV Max **tampilan baru** (TT-ADS-GMVMAX-KAMPANYE, `docs/DECISIONS.md` 2026-09-30):
satu baris per KAMPANYE, sheet `Data`, header baris 1. Menulis `pdt_fact_ads` dengan
`sumber` LAMA (`tt_ads_product` / `tt_ads_live`) — konsumen hilir sama persis dengan §1.8/§1.9.

| Modul | Kolom dipanen (semua wajib) | Konsumen |
|---|---|---|
| `tt_ads_product_kampanye` | `ID Campaign`, `Biaya`, `Pesanan SKU`, `Pendapatan kotor` | pdt_fact_ads.kampanye_id/biaya/pesanan_sku/gmv/roas |
| `tt_ads_live_kampanye` | `ID Campaign`, `Biaya`, `Pesanan SKU`, `Pendapatan kotor`, `Tayangan LIVE` | idem + pdt_fact_ads.tayangan |

Tidak ada lagi di berkasnya (⇒ `null`): `Impresi iklan produk`/`Jumlah klik iklan produk`
(tayangan/klik produk), `Jenis materi iklan` (`tipe_kampanye_sumber`), `Nama LIVE`.

### 1.10 `tt_affiliate_video` — `CustomReport_Campaign_Creator_Product_Shop_Video_*.xlsx`

**MODUL BARU (M9-OA-4, 2026-09-17)** — tidak ada di PRD §7 sama sekali; ia lahir
dari keputusan pemilik tentang dari mana `creator_bookings.attributed_gmv` diisi
(`docs/DECISIONS.md` 2026-09-17). Ini ekspor **sisi MCN/partner afiliasi (TAP)**,
bukan sisi seller — header berbahasa Inggris dan membawa kolom komisi partner
yang tidak pernah muncul di `tt_video`/`tt_transaction_creator`. Header di baris
1, **nol preamble**: periodenya dibaca dari kolom data `Date`
(`PdtModuleDef.kolomPeriode`, satu-satunya pengecualian ber-nama terhadap aturan
"periode selalu dari preamble").

⚠️ Baris pertama di bawah header adalah baris `Summary` milik TikTok dan
**dibuang** — dikenali dari kolom `Date` yang bukan rentang. ⚠️ Satu `Video ID`
bisa punya beberapa baris; ekstraktor **memilih satu, tidak pernah menjumlah**
(lihat `G-TTAFF-BARIS-GANDA`, `docs/DECISIONS.md` §Open).

> 📄 **CARA MENGEKSPOR BERKAS INI DENGAN BENAR (2026-09-19, sesi 43).** Ketiga ZIP sample pemilik
> dipindai seluruhnya — **78 berkas, 12 klien, NOL yang cocok modul ini**; semuanya ekspor sisi
> SELLER. Supaya ekspor berikutnya tidak meleset lagi:
>
> | Hal | Nilai |
> |---|---|
> | Sumber | TikTok Shop **Affiliate** (**bukan** Seller Center) |
> | Menu | **Custom report** |
> | Bahasa header | **Inggris** |
> | Kolom wajib | `Affiliate video-attributed GMV`, `Video ID` |
> | Periode | **yang GMV-nya TIDAK nol** ← paling sering meleset |
>
> Sample yang sudah ada (Anjalie Factory) **seluruh kolom uangnya `Rp0`**, jadi pemisah
> ribuan/desimal sisi partner **belum terverifikasi** — hari ini diparse dengan konvensi Seller
> Center (titik ribuan, koma desimal) seperti seluruh modul TikTok lain. Satu berkas yang benar
> menutup DUA hal sekaligus: aturan pilih-satu-baris DAN format angka uangnya.

Bucket 1:

| Kolom | Konsumen |
|---|---|
| `Date` | -- konsumen: periode batch (`kolomPeriode`) + penanda baris data vs `Summary` |
| `Video ID` | -- konsumen: pdt_fact_content.platform_content_id — **kunci join ke `creator_bookings.content_link` (M9-OA-4)** |
| `Shop ID` | -- konsumen: gerbang "satu berkas = satu toko" vs `client_platforms.shop_id` |
| `Creator name` | -- konsumen: pdt_fact_content.creator_handle |
| `Affiliate video-attributed GMV` | -- konsumen: pdt_fact_content.gmv → **creator_bookings.attributed_gmv** |
| `Video views` | -- konsumen: pdt_fact_content.vv |
| `Video likes` | -- konsumen: pdt_fact_content.likes |
| `Duration` | -- konsumen: pdt_fact_content.durasi_detik |

Bucket 2 (dipanen ke berkas mentah, **belum punya kolom tujuan** di `pdt_fact_content`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Campaign ID` / `Campaign name` | -- konsumen: konteks kampanye TAP | nol — belum ada kolom tujuan |
| `Creator follower count` | -- konsumen: pemutus seri pemilihan baris ganda | pemilihan jatuh ke kemunculan pertama |
| `Product ID` / `Product name` | -- konsumen: calon `sku_id` setelah SKU master TikTok ada | nol hari ini |
| `Shop code` / `Shop name` | -- konsumen: label tampilan | nol |
| `Video name` | -- konsumen: pdt_fact_content.judul (sejak 2026-12-19; hanya mengisi yang kosong — `Informasi Video` `tt_video` didahulukan) | judul video afiliasi kosong |
| `Post time` | -- konsumen: calon `waktu_posting` — **DITAHAN**, zona waktu ekspor sisi partner belum terverifikasi (anggapan WIB 2026-12-19 hanya disetujui untuk `Waktu Live` `tt_live`) | nol hari ini |
| `Creator video-attributed orders` / `Affiliate video orders` / `Creator-attributed items sold` | -- konsumen: belum ada (nol kolom pesanan/unit di `pdt_fact_content`) | nol |
| `Estimated affiliate partner commission ` (**berakhir spasi**, ejaan asli TikTok) / `Actual affiliate partner commission` | -- konsumen: calon komisi partner MCN | nol hari ini |
| `Video product RPM` | -- konsumen: belum ada | nol |

---

## 2. Shopee

### 2.1 `shopee_shop_stats` — `*.shopee-shop-stats.*.xlsx` (12 sheet)
Bucket 1 — 3 basis (`Pesanan Dibuat`/`Pesanan Siap Dikirim`/`Pesanan Dibayar`) × 14 metrik + asal
kunjungan + asal penjualan, semua ⇒ `pdt_fact_shop_daily` per basis (Rule 15). Tidak ada baris
bucket 2 — §7 sudah menandainya "3 basis × 14 metrik" secara utuh.

### 2.2 `shopee_parent_sku` — `parentskudetail.*.xlsx` (7 sheet, 40 kolom, 1.504 baris sample)
Bucket 1:

| Kolom | Konsumen |
|---|---|
| `Kode Produk` | -- konsumen: pdt_sku_master.platform_product_id [PX] |
| `Kode Variasi` | -- konsumen: pdt_sku_master.platform_variation_id [PX] |
| `SKU Induk` | -- konsumen: pdt_sku_master (grouping varian→induk) |
| `Total Penjualan (Pesanan Dibuat) (IDR)` / `Penjualan (Pesanan Siap Dikirim) (IDR)` | -- konsumen: pdt_fact_sku_period.gmv per basis (Rule 15/16) |
| `Jumlah Produk Dilihat` | -- konsumen: pdt_fact_sku_period (turunan CTR) |
| `Produk Diklik` | -- konsumen: pdt_fact_sku_period.klik |
| `Tingkat Konversi (Pesanan yang Dibuat)` | -- konsumen: pdt_fact_sku_period.cr |
| `Tingkat Pesanan Berulang (Pesanan Dibuat)` | -- konsumen: dim conversion_retention(0.18) — **ejaan DIKOREKSI 2026-09-19**; `repeat order` jadi alias |

Bucket 2 (derived-add — `report/shopee/metrik.ts:250` `pengunjung_produk`, sumbu X kuadran Shopee):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Pengunjung Produk (Kunjungan)` (alias: `pengunjung produk`) | -- konsumen: dim product_performance(0.14), sumbu X 4-kuadran Shopee (`report/shopee/metrik.ts:747-749` `computeQuadrants`) | sumbu traffic kuadran kolaps → dimensi 0.14 tak bisa dihitung |
| `Produk` | -- konsumen: pdt_fact_sku_period.nama_produk (TAMPILAN UI saja, Rule 20) — **DITAMBAHKAN 2026-09-20, B33-PARENT-SKU** | B-3.3 Top SKU menampilkan `platform_product_id` mentah, bukan nama produk |
| `Produk (Pesanan Dibuat)` / `Produk (Pesanan Siap Dikirim)` | -- konsumen: pdt_fact_sku_period.produk_terjual per basis — **UNIT terjual**, B-3.3 kolom "unit terjual" + turunan harga rata-rata (B33-HARGA-JUAL) | B-3.3 unit terjual & harga jual kosong (laporan pemilik 2026-09-20) |
| `Produk Unik Dilihat` / `Produk Unik Diklik` | -- konsumen: pdt_fact_sku_period.impresi_unik / klik_unik — ORANG, bukan tayangan (`Jumlah Produk Dilihat` 768.556 vs unik 197.314 pada baris yang sama); Master Deck slide 07 "Impresi produk" + rasio klik — **DITAMBAHKAN 2026-12-19, PDT-PANEN-FUNNEL-JUDUL-JAM (arahan pemilik)** | slide 07 Shopee: impresi produk `[perlu data]` |
| `Pengunjung Produk (Menambahkan Produk ke Keranjang)` / `Dimasukkan ke Keranjang (Produk)` | -- konsumen: pdt_fact_sku_period.pengunjung_atc (ORANG) / atc (UNIT) — 4.910 orang vs 11.108 unit pada baris yang sama; Master Deck slide 07 "Tambah ke keranjang" — **DITAMBAHKAN 2026-12-19** | slide 07 Shopee: keranjang `[perlu data]` |
| `Pesanan Dibuat` / `Pesanan Siap Dikirim` | -- konsumen: pdt_fact_sku_period.pesanan per basis — jumlah PESANAN, **bukan** unit (sample asli: 1.798 pesanan memuat 2.586 unit pada produk yang sama) | dim conversion tak punya penyebut pesanan per-SKU |

> **Kelima kolom B33 dan empat kolom funnel 2026-12-19 OPSIONAL dengan sengaja** (migrasi `20261123010000`, `20270101180000`).
> Modul ini `wajib: true`: kolom WAJIB yang hilang menjatuhkan berkas ke `gagal`,
> membuangnya dari `terparse`, dan ikut menggagalkan pasangan rekonsiliasi Shopee
> seluruh batch — menukar satu kolom B-3.3 yang kosong dengan pintu upload yang
> tertutup. Hilang ⇒ `sebagian`: berkasnya TETAP dipakai, hanya fakta per-SKU-nya
> yang tidak lahir. Lihat `docs/DECISIONS.md` 2026-09-20 B33-PARENT-SKU.

### 2.3 `shopee_ads_cpc` — `Data+Keseluruhan+Iklan+Shopee-*.csv` (header baris 8)
> **Dikoreksi sesi 19 (docs/DECISIONS.md 2026-09-14 modul KEENAM) terhadap sample EKSPOR ASLI
> (Fim Motor)** — dua koreksi terhadap versi sebelumnya di sini, keduanya TEBAKAN yang TIDAK
> PERNAH cocok berkas nyata: (1) `ID Toko`/`Periode` adalah PREAMBLE (baris 1-6, Rule 2),
> **BUKAN** kolom baris header — dipindah dari bucket 1 di bawah (dulu ditulis seolah kolom
> header, sempat membuat `kolomDipanen`/`pdt_parser_modul` SALAH selama G1-02 s.d. sesi 18: baris
> header manapun tidak akan pernah punya sel bernama "ID Toko"/"Periode" secara harfiah). (2)
> Kolom ACOS **bukan** "mis." lagi — ejaan PERSIS sample asli: `Persentase Biaya Iklan terhadap
> Penjualan dari Iklan (ACOS)`. **Grain baris TERBUKTI per IKLAN** (bukan per produk) — baris
> "Shop GMV Max" di sample asli TIDAK punya `Kode Produk` sama sekali (iklan toko, bukan iklan
> produk) tapi tetap baris data sah; `kampanye_id` (`pdt_fact_ads`) karena itu memakai `nama
> iklan`, bukan `Kode Produk` (lihat `packages/core/src/pdt/fakta.ts` docblock kepala berkas untuk
> rincian). `Kode Produk` **TIDAK** dipakai sebagai `pdt_fact_ads.sku_id` (dikoreksi dari baris di
> bawah) — ia level PRODUK INDUK, `pdt_sku_master` berkunci PER VARIAN, jadi lookup langsung akan
> mengarang varian; `sku_id` modul ini tetap `null`.
>
> **`G1-09-2BII-ADS-CPC-SKU` DITUTUP sesi 23 (docs/DECISIONS.md 2026-09-14)** — pemilik: "kebutuhan
> hanya GMV per produk bukan sampai varian". `Kode Produk` sekarang DISALIN LANGSUNG ke
> `pdt_fact_ads.platform_product_id varchar(128) NULL` (BUKAN lookup `pdt_sku_master`, `sku_id`
> tetap `null`) — `'-'`/kosong dipetakan `null`, bukan string `'-'`. Konsumen "GMV per produk" query
> `platform_product_id` langsung; JOIN opsional ke `pdt_sku_master WHERE platform_product_id = ...`
> (1-ke-banyak varian) kalau perlu daftar varian di baliknya.

Preamble (Rule 2, DIVALIDASI terpisah dari kolom baris header — lihat `ekstrakPreambleShopee`,
bukan bagian `kolomDipanen`):

| Kolom | Konsumen |
|---|---|
| `ID Toko` | -- konsumen: identitas toko (Rule 2) |
| `Periode` | -- konsumen: periode batch (Rule 5) |

Bucket 1 (kolom baris header sesungguhnya):

| Kolom | Konsumen |
|---|---|
| `nama iklan` | -- konsumen: pdt_fact_ads.kampanye_id (KUNCI baris — bukan Kode Produk, lihat catatan di atas) |
| `Kode Produk` | -- konsumen: identitas produk untuk konsumen LAIN (bukan `sku_id`, lihat catatan di atas — bisa `'-'` untuk iklan toko) |
| `Dilihat` | -- konsumen: pdt_fact_ads.tayangan |
| `Jumlah Klik` | -- konsumen: pdt_fact_ads.klik |
| `Konversi` | -- konsumen: pdt_fact_ads.pesanan_sku |
| `Biaya` | -- konsumen: pdt_fact_ads.biaya, dim roas_channel(0.22) |
| `omzet penjualan` | -- konsumen: pdt_fact_ads.gmv, dim roas_channel(0.22) |
| `Efektifitas Iklan` | -- konsumen: pdt_fact_ads.roas, dim roas_channel(0.22) (`metrik.ts:464`) |

**Kolom opsional G3-06** (dibaca ekstraktor, **TIDAK** masuk `kolomDipanen` — 2026-09-19;
ini BUKAN "bucket 3" §7, yang artinya kolom tanpa konsumen):

| Kolom | Konsumen | Kenapa tidak di `kolomDipanen` |
|---|---|---|
| `Mode Bidding` | -- konsumen: pdt_fact_ads.tipe_kampanye_sumber — teks MENTAH, dipetakan ke `CAMPAIGN_TYPES` oleh `strategi.petakanTipeKampanye` | `kolomDipanen` = kolom **WAJIB**; memasukkannya akan menggagalkan setiap ekspor yang tidak punya kolom ini. Absennya menghasilkan `null`, dan `null` ⇒ Section B jatuh ke payload AM — bukan error |

Bucket 2 (derived-add — `report/shopee/metrik.ts:460-477` `ads_toko`/`ads_produk`/`ads_banner`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Persentase Biaya Iklan terhadap Penjualan dari Iklan (ACOS)` | -- konsumen: `HealthAds.acos`, B-4.3 (`metrik.ts:465-466`) — TIDAK ada kolom skema `pdt_fact_ads` untuknya, konsumennya domain LAIN | ACOS toko tak terhitung |

### 2.4 `shopee_ads_search` — `Search-Ads-Overall-Data-*.csv` (header baris 8)
Bucket 1: `Jumlah Klik`, `Konversi`, `Nama Iklan`, `Biaya` ⇒ `pdt_fact_ads`. **Ejaan DIKOREKSI
sesi lanjutan pasca-sesi 20 (docs/DECISIONS.md 2026-09-14)** terhadap sample EKSPOR ASLI Fim
Motor — ejaan huruf kecil sebelumnya (`klik`/`konversi`) tidak pernah diverifikasi dan tidak
pernah cocok berkas nyata.

**`G1-09-2BII-ADS-SEARCH` DITUTUP sesi 22 (docs/DECISIONS.md 2026-09-14, modul KETUJUH):**
`Nama Iklan` (identitas kampanye) dan `Biaya` (`pdt_fact_ads.biaya` NOT NULL) DITAMBAHKAN ke
`kolomDipanen` — sample asli membuktikan keduanya sungguh ada, premis blocker lama ("nol kolom
biaya/identitas") sudah usang. `ekstrakBarisShopeeAdsSearch` (`packages/core/src/pdt/fakta.ts`)
+ writer `pdt_fact_ads` di `commitUploadBatch` sudah dibangun. `kampanye_id` **KOMPOSIT**
(`` `${namaIklan} :: ${kataPencarian}` ``, BUKAN `nama iklan` polos seperti `shopee_ads_cpc`) —
sample yang tersedia hanya satu baris, tidak membuktikan apakah satu iklan search bisa muncul
berkali-kali dengan `Kata Pencarian` berbeda dalam satu periode; komposit aman di kedua kasus.

**Kolom opsional G3-06** (dibaca, TIDAK di-whitelist — 2026-09-19): `Mode Bidding`
⇒ `pdt_fact_ads.tipe_kampanye_sumber`. Isi nyatanya `Bidding Manual` → `manual_keyword`,
`Bidding Otomatis` → `auto`. Alasan tidak di-whitelist sama §2.3.

Bucket 3 (human call — **ditahan**, bukan dibuang, ketokan Q-6): `Kata Pencarian`, `SOV`. `Kata
Pencarian` DIBACA oleh `ekstrakBarisShopeeAdsSearch` untuk membentuk `kampanye_id` (identitas
baris) — TIDAK ditambahkan ke `kolomDipanen` (isinya masih bukan dimensi laporan). Riset keyword
sendiri belum punya konsumen yang dibangun; menunggu Anty menjawab apakah dibangun atau memang
dibuang secara permanen (§6 handoff, baris ketiga).

### 2.5 `shopee_ads_live` — `Data-Semua-Iklan-Live-*.csv` (header baris 7)
Bucket 1: `ID Iklan`, `Penonton`, `Pesanan`, `Omzet Penjualan`, `Biaya`, `Efektifitas Iklan`
⇒ `pdt_fact_ads`. **Kolom opsional G3-06** (dibaca, TIDAK di-whitelist — 2026-09-19): `Tujuan`
⇒ `pdt_fact_ads.tipe_kampanye_sumber`, alasan sama §2.3 — absennya menghasilkan `null`, bukan error.
`shopee_ads_live` SELALU memetakan ke `live_ads` apa pun isi `Tujuan`-nya; kolomnya tetap disimpan
mentah supaya pemetaan bisa dikoreksi tanpa re-upload. Tidak ada baris bucket 2.

> ⚠️ **DUA ejaan DIKOREKSI 2026-09-19 (sesi 43) — keduanya memblokir SELURUH jalur `verified`.**
> `'Omzet'` → `'Omzet Penjualan'` dan `'Efektivitas Iklan'` → `'Efektifitas Iklan'` (ejaan Shopee
> sendiri, dengan **f**). Sebelum koreksi, `validasiKolomWajib` menolak SETIAP berkas
> `shopee_ads_live` nyata, `parse_status` jatuh ke `gagal`, dan berkasnya dibuang dari `terparse`
> seluruhnya. Ejaan lama didaftarkan sebagai alias `pdt_kolom_alias` (Rule 9, append-only).
> Simulasi pipeline penuh atas 78 berkas nyata 12 klien: **0/10 klien `verified` sebelum, 10/10
> sesudah, ΔGMV 0,0000%** (`docs/DECISIONS.md` 2026-09-19 "LIMA EJAAN WHITELIST").

### 2.6 `shopee_live` — `live_streaming_*.xlsx` (3 sheet, sheet "Daftar Streaming")
Bucket 1: `Informasi Streaming`, `Waktu Mulai`, `Pengunjung`, `Penjualan (Pesanan Siap Dikirim)(Rp)`
⇒ `pdt_fact_content` jenis `live`. **Ejaan kolom terakhir DIKOREKSI sesi lanjutan pasca-sesi 20**
terhadap sample asli Fim Motor (`'Penjualan'` polos tidak pernah cocok). Tidak ada baris bucket 2.

> **`G1-09-2BII-SHOPEELIVE` DITUTUP sesi 24 (docs/DECISIONS.md 2026-09-14, modul KESEMBILAN)** —
> `Waktu Mulai` (menit presisi, format `DD-MM-YYYY HH:mm`) dipakai sebagai `platform_content_id`
> (digit mentah `YYYYMMDDHHmm`, BUKAN lewat `Informasi Streaming` yang bisa berulang). Sample asli
> membuktikan `Waktu Mulai` TIDAK PERNAH berulang untuk satu akun, bahkan saat judul sesi sama
> persis — satu akun cuma bisa live satu sesi pada satu waktu. `Informasi Streaming` TETAP
> divalidasi (`kolomDipanen`) tapi TIDAK dipetakan ke kolom `pdt_fact_content` manapun (tidak ada
> slot judul di tabel ini). `is_akun_toko` SELALU `true` (laporan ini struktural hanya sesi live
> akun toko sendiri).

### 2.7 `shopee_video` — `video-overview-v3*.csv` (header 2 lapis, 54 kolom)
> **TEMUAN DEFINITIF sesi lanjutan pasca-sesi 20 (docs/DECISIONS.md 2026-09-14)** — sample asli
> Fim Motor (`video-overview-v3_1m_2026-07-31_h4hr6t1_1786349868376.csv`) akhirnya dibaca isinya
> secara PENUH (32 baris, bukan cuma dua baris header). Hasilnya BUKAN "kolom belum
> diverifikasi" seperti dicatat sejak G1-02 — berkas ini **TIDAK PUNYA BARIS PER VIDEO SAMA
> SEKALI**. Baris data satu-satunya (baris 3) adalah AGREGAT SATU AKUN untuk seluruh periode
> (`Periode Data` = rentang tanggal penuh, `User Id` = satu akun toko) — bukan satu baris per
> video. Baris 6-32 adalah blok ringkasan TAMBAHAN per sumber kunjungan ("Kunjungan - Sumber
> Penonton - Toko Saya"/"Pencarian"/"Rekomendasi"/dst.), juga agregat, bukan per video. **NOL
> dari 54 kolom adalah identitas video** (tidak ada "ID Video"/"Video ID"/nama file/URL apa pun)
> — konsisten dengan tidak adanya baris per video untuk dijadikan identitas.
>
> **Kesimpulan: berkas ini secara struktural TIDAK BISA menulis `pdt_fact_content` (grain per
> video, `platform_content_id` NOT NULL) — bukan soal kolom mana yang dipilih dari 54, tapi
> karena tidak ada baris video sama sekali di export "Video Overview" Shopee.** Ini BEDA dari
> `shopee_ads_cpc`/`shopee_ads_search` (data cukup, cuma ejaan salah) DAN dari
> `shopee_diskon`/`shopee_flash_sale` (data cukup, whitelist belum diputuskan) — di sini datanya
> sendiri secara struktural salah bentuk untuk tujuan modul ini. `tandaTanganKolom` TETAP
> `UNVERIFIED_SIGNATURE` (kode TIDAK diubah) — menyalakan deteksi untuk berkas yang tidak bisa
> menulis apa pun tetap tidak berguna. Kemungkinan sumber per-video yang benar (`Content
> Performance`/daftar video individual Shopee Seller Center) BELUM pernah diunggah.
>
> **`G1-09-2BII-SHOPEEVIDEO-GRAIN` DITUTUP sesi 23 (docs/DECISIONS.md 2026-09-14)** — pemilik
> mengonfirmasi Shopee Seller Center TIDAK punya laporan per-video lain ("Tidak ada"). `wajib`
> modul ini diturunkan `true` → `false` (deviasi PRD §7.2, disetujui pemilik langsung) — dimensi
> Video PDT sekarang HANYA terisi dari TikTok (`tt_video`, sudah jalan) sampai Shopee mengekspos
> laporan per-video di masa depan. `tandaTanganKolom`/`kolomDipanen` TETAP tidak berubah.

Bucket 1 LAMA (sebelum temuan di atas — TIDAK BERLAKU lagi, dipertahankan di sini sebagai
riwayat): transaksi, kunjungan, sumber penonton, konversi (11 dari 54 kolom) ⇒ `pdt_fact_content`.
Bucket ini TIDAK PERNAH bisa diisi dari sample yang ada — lihat catatan di atas.

### 2.8 `shopee_voucher` / `shopee_diskon` / `shopee_flash_sale`
`shopee_voucher` bucket 1: penjualan 2 basis, klaim, tingkat penggunaan, biaya promo ⇒ dimensi
promo + biaya promo (`modules.ts` — SUDAH cocok persis sample asli `voucher_*.xlsx`). Tidak ada
baris bucket 2.

> **`shopee_diskon`/`shopee_flash_sale` MASIH `UNVERIFIED_SIGNATURE` (kode tidak diubah sesi ini)
> — TAPI struktur header asli sudah terbaca sesi lanjutan pasca-sesi 20** (Fim Motor
> `discount_20260701-20260731.xlsx` sheet "Kriteria Utama"/"Rincian Performa" dan
> `In_Shop_Flash_Sale_Metrics_*.xlsx` sheet "Kriteria Utama"). Deskripsi prosa di atas ("penjualan
> 2 basis, klaim, tingkat penggunaan, biaya promo" — disamakan dengan `shopee_voucher`) TERNYATA
> **TIDAK COCOK** untuk `shopee_diskon`: sample asli TIDAK PUNYA kolom `Klaim`/`Tingkat
> Penggunaan`/`Total Biaya` sama sekali — strukturnya justru jauh lebih kaya (26 kolom: `Tanggal`,
> `Tipe Promosi` [nilai: "Semua"/"Diskon"/"Paket Diskon"/"Kombo Hemat"], penjualan 2 basis, produk
> terjual 2 basis, pembeli 2 basis, PLUS rincian "Paket Diskon"/"Kombo Hemat" — produk utama vs
> produk tambahan). Anchor pembeda YANG TERVERIFIKASI: `Tanggal`+`Tipe Promosi` (tidak dimiliki
> `shopee_voucher`, yang ber-`Periode Waktu`+`Klaim`).
>
> `shopee_flash_sale` (`In_Shop_Flash_Sale_Metrics_*.xlsx`) LEBIH dekat ke struktur `shopee_voucher`
> (sama-sama `Periode Waktu`) TAPI juga TIDAK punya `Klaim`/`Total Biaya` — kolom uniknya `Jumlah
> Produk Dilihat`/`Produk Diklik`/`Persentase Klik` (funnel tampilan, bukan promo cost). Anchor
> pembeda yang terverifikasi: `Periode Waktu`+`Jumlah Produk Dilihat` (tidak dimiliki
> `shopee_voucher`/`shopee_diskon`).
>
> **`G1-09-2BII-DISKON-FLASHSALE-STRUKTUR` DITUTUP sesi 23 (docs/DECISIONS.md 2026-09-14)** —
> pemilik: "Jalan rekomendasi" (MVP, opsi 1). Kedua modul dinyalakan dari `UNVERIFIED_SIGNATURE`:
> `shopee_diskon` `tandaTanganKolom: { must: ['Tanggal', 'Tipe Promosi'] }`,
> `kolomDipanen: ['Tanggal', 'Tipe Promosi', 'Penjualan (Pesanan Dibuat) (IDR)', 'Penjualan
> (Pesanan Siap Dikirim) (IDR)', 'Pesanan (Pesanan Dibuat)', 'Pesanan (Pesanan Siap Dikirim)']` —
> agregat harian sheet "Kriteria Utama" SAJA, BUKAN sheet "Rincian Performa" (per-promosi
> individual, ditunda sampai ada yang minta — opsi 2). `shopee_flash_sale`
> `tandaTanganKolom: { must: ['Periode Waktu', 'Jumlah Produk Dilihat'] }`,
> `kolomDipanen: ['Periode Waktu', 'Penjualan (Pesanan Dibuat)(Rp)', 'Penjualan (Pesanan Siap
> Dikirim)(Rp)', 'Pesanan (Pesanan Dibuat)', 'Pesanan (Pesanan Siap Dikirim)', 'Jumlah Produk
> Dilihat', 'Produk Diklik']`. ~~**Nol writer fact-table** untuk keduanya~~ — sama seperti
> `shopee_voucher`/`shopee_chat`/`shopee_chat_broadcast`/`meta_ads`, cukup `parse_status='ok'` +
> audit `pdt_file.kolom_dipanen`; konsumen fact-table menyusul kalau ada yang butuh.
>
> **PEMBARUAN 2026-09-19 (sesi 43, G4-03 aksi 4) — dua hal di atas sudah usang:**
> **(1) "MASIH `UNVERIFIED_SIGNATURE`" tidak berlaku** sejak sesi 23 (judul blok di atas
> tertinggal), dan premis aslinya — bahwa pasangan ini hanya terselesaikan lewat NAMA BERKAS,
> yang Rule 6 larang — kini terbantah pada korpus **6 klien nyata**: `shopee_diskon` menang
> tunggal lewat (`Tanggal`+`Tipe Promosi`), `shopee_flash_sale` lewat (`Periode Waktu`+`Jumlah
> Produk Dilihat`), **nol ambiguitas di 6 dari 6 berkas**. Satu-satunya yang masih
> `UNVERIFIED_SIGNATURE` hari ini adalah `shopee_video`.
> **(2) Writer fact-table SUDAH ADA** — `pdt_fact_promo` (migrasi `20261121010000`), satu tabel
> untuk keduanya dengan kolom `jenis` `diskon`/`flash_sale`, replace-on-recommit per
> (toko, jenis, periode). Daftar "nol writer" kini tinggal
> `shopee_voucher`/`shopee_chat_broadcast`/`meta_ads` (`shopee_chat` keluar lebih dulu lewat
> G3-02a, `pdt_fact_layanan_chat`).
>
> ⚠️ **Jangan pernah menjumlahkan baris `pdt_fact_promo`.** Baris `Tipe Promosi='Semua'`
> MEN-DEDUP, bukan menjumlah baris komponen: satu pesanan bisa membawa beberapa tipe promosi
> sekaligus. Pada 5 dari 6 klien Σ komponen KEBETULAN sama persis dengan 'Semua'; pada klien
> keenam ia **25% lebih tinggi** (Rp444.444.312 vs Rp354.987.431). Menjumlahkannya = bug kelas
> `G1-07-SHOPEE-DOBEL-HITUNG`.
>
> ⚠️ **Ejaan kolom uang BERBEDA antara kedua modul dan itu bukan salah ketik:** diskon memakai
> `' (IDR)'` (dengan spasi), flash sale memakai `'(Rp)'` (TANPA spasi). Menyalin ejaan yang satu
> ke yang lain menghasilkan seluruh kolom `null` **tanpa satu pun error**.

### 2.9 `shopee_chat` / `shopee_chat_broadcast`
> **`kolomDipanen` DIKOREKSI sesi lanjutan pasca-sesi 20 (docs/DECISIONS.md 2026-09-14)** terhadap
> sample EKSPOR ASLI (Fim Motor, `chat_*.xlsx` + `Chat_Broadcast_overview_*.xlsx`). `shopee_chat`:
> `'Persentase Chat Dibalas'` DIHAPUS — sample tidak punya kolom itu sama sekali (bukan salah eja).
> `shopee_chat_broadcast`: SELURUH whitelist huruf kecil (`penerima`/`dibaca`/`diklik`/`pesanan`,
> "TEBAKAN KONVENSI" per catatan lama) dikoreksi ke ejaan Title Case PERSIS sample asli — modul ini
> SELALU `parse_status='gagal'` sejak G1-02 (belum punya writer, jadi belum pernah terlihat di
> produksi, beda dari `shopee_ams_afiliasi` yang sudah SEMPAT rusak diam-diam di produksi).

Bucket 1: `Periode Waktu`, `Pengunjung`, `Jumlah Chat`, `Chat Dibalas`, `Waktu Respon Rata-rata`,
`CSAT %`, `Total Pesanan`, `Penjualan (IDR)`, `Tingkat Konversi (Chat Dibalas)` (`shopee_chat`);
`Total Penerima`, `Penerima yang Membaca`, `Penerima yang Mengklik`, `Pesanan`
(`shopee_chat_broadcast`) ⇒ dimensi layanan / CRM. Tidak ada baris bucket 2.

### 2.10 `shopee_ams_produk` / `shopee_ams_afiliasi`
> **Ejaan kolom DIKOREKSI sesi 20 (docs/DECISIONS.md 2026-09-14) terhadap sample EKSPOR ASLI**
> (Fim Motor, `ProductPerformance_*.csv` + `AMSAffiliatePerformance_*.csv`) — ejaan sebelumnya di
> sini ('Nama Produk' untuk `shopee_ams_produk`; 'Username'/'Omzet'/'Komisi' polos untuk
> keduanya) TIDAK PERNAH cocok berkas nyata: header sungguhan ber-`Nama Item` (bukan `Nama
> Produk` — deteksi `shopee_ams_produk` GAGAL TOTAL, bukan cuma kolomDipanen), `Username
> Affiliate` (bukan `Username` polos), `Omzet Penjualan(Rp)` (bukan `Omzet` polos), `Estimasi
> Komisi(Rp)` (bukan `Komisi` polos). Tabel di bawah sudah ejaan yang BENAR.

Bucket 1: `Kode Item` (`shopee_ams_produk`) / `ID Affiliates`+`Username Affiliate`
(`shopee_ams_afiliasi`), `Omzet Penjualan(Rp)`, **`Estimasi Komisi(Rp)`**, `ROI` ⇒ sinyal PX sisi
Shopee / `pdt_fact_creator_period` Shopee (afiliasi saja — `shopee_ams_produk` grain PER PRODUK,
lihat catatan `fakta.ts` kenapa saudaranya TIDAK dipetakan ke tabel per-kreator ini). `Harga(Rp)` (`shopee_ams_produk`,
opsional, sejak versi parser 12) ⇒ `pdt_fact_sku_period.harga_satuan`, konsumen: `price_segment` PX. `Estimasi
Komisi(Rp)` di sini adalah sumber **`commission_pct`** Shopee untuk PX Flow D (celah PX #1, §4) —
sudah bucket 1, bukan tambahan baru. Tidak ada baris bucket 2.

> **`shopee_ams_produk` DIPETAKAN sesi 23 (docs/DECISIONS.md 2026-09-14, modul KEDELAPAN) ke
> `pdt_fact_sku_period`** — `G1-09-2BII-ADS-CPC-SKU` DITUTUP membuka blocker `sku_id NOT NULL`
> yang menahannya sejak lahir. `Kode Item`→`platform_product_id` (salinan langsung, `sku_id`
> tetap NULL — level PRODUK INDUK, sama alasan `shopee_ads_cpc` §2.3), `Omzet Penjualan(Rp)`→
> `gmv`, `Produk Terjual`→`produk_terjual`, `Pesanan`→`pesanan`. `Estimasi Komisi(Rp)`/`ROI` TETAP
> tidak ditulis ke tabel manapun (`pdt_fact_sku_period` tidak punya kolom komisi/ROI sama
> sekali — sumbernya `commission_pct` PX Flow D di atas, konsumen domain LAIN yang belum
> dibangun). **`basis = 'dibayar'` LITERAL** — AMS tidak menyebutkan basis GMV-nya di kolom
> manapun (beda dari `shopee_parent_sku`/G1-07 yang eksplisit menulisnya di nama kolom);
> ditanyakan ke pemilik (`AskUserQuestion`), dijawab "Pesanan Dibayar/Selesai" (lazim untuk
> program afiliasi — komisi dihitung dari pesanan yang benar-benar selesai).

### 2.11 `shopee_kesehatan` — **MODUL BARU, tidak ada di §7 sama sekali**
Bucket 2 (derived-add — modul penuh, `report/shopee/metrik.ts:516-540` `parseKesehatan`,
`report/shopee/detect.ts:217`, deteksi konten `anyRowHas(aoa, 'poin pinalti'/'poin penalti')`):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Poin Penalti` | -- konsumen: dim kesehatan_toko(0.12), Section B-4.3 poin penalti (`skor.ts:104-111`) | dimensi kesehatan_toko permanen netral 5/10 |
| `Deskripsi` | -- konsumen: dim kesehatan_toko catatan, insight §"Pulihkan kesehatan toko" (`insight.ts:96-104`) | rekomendasi tidak bisa menyebut pelanggaran apa |
| `Durasi` | -- konsumen: insight timeline penalti (`insight.ts:104`: `"Segera — penalti berlaku ${p0?.durasi}"`) | AM tidak tahu sampai kapan penalti berlaku |

Header sheet-nya sendiri hanya tiga kolom ini (`Poin Penalti`, `Deskripsi`, `Durasi`) — bukan
kasus "27 kolom dari sekian ratus", modulnya sendiri yang absen dari §7.

---

## 3. Lintas platform

### 3.1 `meta_ads` — `Laporan-tanpa-judul-Jul-*.xlsx` (sheet "Raw Data Report")
> **Ejaan kolom DIKOREKSI sesi lanjutan pasca-sesi 20 (docs/DECISIONS.md 2026-09-14)** terhadap
> sample EKSPOR ASLI Fim Motor — 6 dari 11 kolom lama hilang sufiks panjang khas Meta Ads Manager
> yang sel asli sungguh punya (mis. `'Jumlah yang dibelanjakan'` → `'Jumlah yang dibelanjakan
> (IDR)'`, `'ROAS'` → `'ROAS pembelian khusus untuk item bersama'`). Set kolom TIDAK berubah
> secara konsep, cuma ejaannya dikoreksi.

Bucket 1: `Nama kampanye`, `Nama iklan`, `Jumlah yang dibelanjakan (IDR)`, `Nilai Konversi
Pembelian Khusus untuk Item Bersama`, `ROAS pembelian khusus untuk item bersama`, `Impresi`, `Klik
tautan`, `CTR Unik (rasio klik tayang tautan)`, `CPM (Biaya Per 1.000 Tayangan)`, `CPC (biaya per
klik tautan)` ⇒ modul opsional (PDT-22), tidak masuk rekonsiliasi.

Bucket 2 (derived-add):

| Kolom | Konsumen | Dampak bila hilang |
|---|---|---|
| `Minggu` | -- konsumen: kunci baris pemisah ringkasan vs mingguan | baris ringkasan dan baris mingguan tidak bisa dibedakan saat parse |

---

## 4. Dua konsumen tambahan yang PDT-27 tidak hitung

PDT-27 (§6.2 PRD) menyebut **lima** konsumen. Dua lagi membaca export yang **sama** — modulnya
sudah masuk bucket di atas, jadi ini bukan kolom baru, hanya konsumen tambahan yang wajib dicatat
di komentar migrasi supaya kolomnya tidak dianggap yatim saat modul konsumen aslinya (report/PX)
tidak ada:

- **Ads Scanner** (`packages/core/src/adsscanner/tiktok/metrik.ts:58-170`) — membaca
  `tt_product_analytics` (`ID Produk`, `GMV`, `Impresi produk`, `Klik produk`, `Pesanan SKU`,
  `Nama`, `Status daftar produk`, `GMV dari kreator`, `GMV dari video penjual`, `GMV dari LIVE
  penjual`, `CTR`, `Persentase tambahkan ke keranjang`), `tt_ads_product` (`ID produk`, `Biaya`,
  `Pendapatan kotor`, `Pesanan SKU`, `Nama kampanye`), dan `tt_video` (`Produk`, `VV`, `Nama
  Kreator`, `ID Video`, `Informasi Video`, `Waktu`, `Persentase Video yang Ditonton Hingga
  Selesai`).
- **SKU Screener** (`packages/core/src/skuscreener/parse.ts:165-173`) — membaca `shopee_parent_sku`
  lewat ejaan kolomnya sendiri; lihat alias §5 di bawah.

## 5. Alias SKU Screener → `shopee_parent_sku`

Ejaan kolom yang dibaca `readPerformaProduk` (`skuscreener/parse.ts:165-173`) bukan nama kanonik
terpisah — masuk `pdt_kolom_alias` sebagai alias dari `shopee_parent_sku`:

| Alias (SKU Screener) | Kanonik `shopee_parent_sku` |
|---|---|
| `Total Penjualan` | `Total Penjualan (Pesanan Dibuat) (IDR)` |
| `Jumlah Produk Dilihat` | `Jumlah Produk Dilihat` |
| `Persentase Klik` | CTR (nama kolom persis di export 40-kolom **belum terverifikasi** — sample asli tidak ada di repo, sama seperti catatan A-3 §2.4 handoff; jangan ditutup sampai sample datang) |
| `Tingkat Konversi Pesanan` | `Tingkat Konversi (Pesanan yang Dibuat)` |
| `Kode Produk` | `Kode Produk` (sudah kanonik, bukan alias) |
| `Kode Variasi` | `Kode Variasi` (sudah kanonik, bukan alias) |
| `Produk` | `Produk` (sudah kanonik, bukan alias) |
| `Pesanan Dibuat` | `Pesanan Dibuat` (sudah kanonik, bukan alias) |

### 5.1 Alias ejaan-lama → kanonik nyata (ditambahkan 2026-09-19, sesi 43)

Tujuh alias ditambahkan `PDT_KOLOM_ALIAS` supaya berkas lama tetap terbaca sesudah ejaan kanonik
dikoreksi ke ejaan yang benar-benar dipakai ekspor platform. **Append-only (Rule 9)** — alias lama
tidak pernah dihapus.

| Modul | Kanonik (ejaan NYATA) | Alias (ejaan lama/varian) |
|---|---|---|
| `tt_product_analytics` | `AOV (pesanan SKU)` | `AOV` |
| `tt_product_analytics` | `CTOR (pesanan SKU)` | `CTOR` |
| `shopee_parent_sku` | `Tingkat Pesanan Berulang (Pesanan Dibuat)` | `repeat order` |
| `shopee_ads_live` | `Omzet Penjualan` | `Omzet` |
| `shopee_kesehatan` | `Poin Penalti` | `Poin Pinalti` |
| `shopee_kesehatan` | `Deskripsi` | `Pinalti Berjalan` |
| `meta_ads` | `CTR Unik (rasio klik tayang tautan)` | `CTR (rasio klik tayang tautan)` |

> `meta_ads` **sengaja TIDAK dikoreksi kanoniknya**: kedua ejaan sama-sama NYATA di periode yang
> sama (3 klien masing-masing), jadi yang lama tetap kanonik dan yang baru jadi alias. Ini bukan
> kasus salah eja — ini dua varian ekspor Meta yang hidup berdampingan.

> ⚠️ **Bug tingkat dua yang ikut diperbaiki sesi ini:** alias selama ini HANYA dibaca
> `validasiKolomWajib`, tidak pernah oleh satu pun `ekstrakBaris*` — jadi sebuah alias membuat
> `parse_status` hijau sementara kolomnya diam-diam terbaca `null`. Ini sudah aktif menelan
> `tt_live` `Kreator`→`Nama panggilan` sejak alias pertama diseed. Perbaikannya `pencariKolom(header,
> modulKode)` di `packages/core/src/pdt/fakta.ts` — satu pencari sadar-alias, dipasang ke empat
> ekstraktor yang memang punya alias.

> 🛡️ **Pencegah kambuh:** `packages/core/src/pdt/header-nyata.fixture.ts` — korpus header NYATA
> (24 modul, 28 varian, 12 klien; **nama kolom saja, NOL baris data klien**) + `header-nyata.test.ts`
> (31 tes) yang **membalik arah pengujian**: header datang dari berkas, registry yang wajib
> menyesuaikan. Tes lama menulis fixture-nya sendiri DARI `kolomDipanen`, jadi ia hanya membuktikan
> registry konsisten dengan dirinya sendiri dan secara struktural tidak bisa menangkap kelas
> kegagalan ini.

## 6. Dua celah Product Exchange yang tidak punya sumber (§3 handoff)

1. **`commission_pct`** — **tertutup**. Sumbernya `Perkiraan komisi` (TikTok, §1.4 bucket 2) dan
   `komisi` (AMS Shopee, §2.10 bucket 1). Kedua kolom sudah masuk daftar ini.
2. **`stock_status`** — **TIDAK tertutup**. Tidak ada satu kolom export pun (TikTok maupun
   Shopee) yang memasoknya, padahal `requireStockIn: true` sudah ada di policy PX ter-seed
   (`px_eligibility_policy`). Ini **bukan** kolom yang bisa ditambahkan ke whitelist — sumbernya
   memang tidak ada di export platform manapun yang sample-nya diverifikasi. Diangkat di sini
   supaya tidak "ditemukan belakangan" saat G5 dibuka; jawabannya kemungkinan besar butuh sumber
   di luar PDT (mis. Seller Center API terpisah, atau input manual AM) — **bukan** keputusan yang
   diambil sesi ini.

---

## 7. Bucket 3 — kolom tanpa konsumen (Q-6 "buang sesuai rekomendasi")

**Status: tidak lengkap, dicatat apa adanya.** §2.3 Q-6 handoff menyebut *"11 kolom tanpa konsumen
dibuang"* sebagai ketokan yang sudah diputuskan Nerissa. Sesi ini mencari rekomendasi asli
(11 nama kolom) di seluruh `docs/` dan tidak menemukannya — bukan di PRD, bukan di
`PDT_BACKLOG.md`, bukan di handoff manapun. Yang tertulis eksplisit hanya **dua** kolom yang
**ditahan** (bukan dibuang): `Kata Pencarian` dan `SOV` (§2.4 di atas).

Menulis 11 nama kolom di sini tanpa sumber berarti **menebak isi whitelist yang akan memegang
data** — persis yang `PDT_BACKLOG.md` §7 butir 1 dan `CLAUDE.md` ("never invent fields") larang.
**Baris ini dibiarkan kosong dengan sengaja.** Yang perlu terjadi sebelum G1-02: rekomendasi asli
(dari Hans/Anty, yang sudah disetujui Nerissa sebagai "sesuai rekomendasi") ditempelkan di sini
apa adanya, bukan direkonstruksi.
