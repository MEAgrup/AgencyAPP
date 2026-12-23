/**
 * PDT (Pusat Data Toko) — tipe registry modul parser (G1-02, PRD §6.3/§7).
 *
 * `pdt_parser_modul.tanda_tangan_kolom` (jsonb) menyimpan EXACTLY the shape
 * declared here (`PdtSignature`) — lihat `modules.ts` untuk komentar "kenapa
 * bentuk ini" dan `detect.ts` untuk pencocokannya.
 */

/** Platform CHECK di `pdt_parser_modul` (migrasi G1-01). */
export type PdtPlatform = 'tiktok' | 'shopee' | 'meta';

/**
 * Versi mesin pipeline parse PDT (Rule 11) — dicatat ke
 * `pdt_upload_batch.parser_versi` dan (menyusul sub-langkah 2b) ke setiap
 * baris fakta. SATU angka global untuk seluruh pipeline G1-04..09 (bukan
 * per-modul — `pdt_parser_modul.versi` sudah memegang versi PER MODUL).
 * Naik hanya saat pipeline (deteksi/parse/identitas/periode) berubah dengan
 * cara yang mengubah hasil baris fakta — bukan setiap commit kode.
 *
 * Riwayat:
 *   1 — G1-09 sub-langkah 2a, pipeline awal.
 *   2 — B33-PARENT-SKU (PR #476, `docs/DECISIONS.md` 2026-09-20):
 *       `shopee_parent_sku` mulai memanen lima kolom baru DAN menulis
 *       `pdt_fact_sku_period` basis `dibuat`+`siap_dikirim`. Berkas yang
 *       SAMA karena itu melahirkan baris fakta yang BERBEDA sebelum dan
 *       sesudahnya — persis syarat kenaikan di paragraf atas.
 *   3 — B33-TIKTOK-UNIT + B33-TT-ORDERS-STATUS (`docs/DECISIONS.md`
 *       2026-09-20): `tt_product_analytics` memanen `'Produk terjual'`, dan
 *       `tt_orders` berhenti mencocokkan label status yang tidak pernah ada
 *       di ekspor nyata (`'Completed'`) sehingga ia menulis baris fakta
 *       untuk pertama kalinya. Dua-duanya mengubah hasil baris fakta dari
 *       berkas yang SAMA.
 *   4 — B1-BATAL-TIKTOK (`docs/DECISIONS.md` 2026-09-20, ketokan pemilik):
 *       `tt_orders` memanen `'Created Time'` dan mulai menulis
 *       `pdt_fact_shop_daily.pesanan_dibatalkan` + `pesanan_penyebut_batal`
 *       basis `'net'` — kolom yang sebelum ini 0/31 hari terisi untuk setiap
 *       toko TikTok. Berkas yang SAMA karena itu melahirkan baris fakta yang
 *       berbeda, syarat kenaikan di paragraf atas.
 *   5 — F-01 / M20-R8 (`docs/DECISIONS.md` 2026-09-23): modul baru
 *       `tt_shop_analytics_tokopedia` mulai menulis `pdt_fact_shop_daily`
 *       (kanal `'tokopedia'`) dari berkas Analitik Toko Tokopedia yang sudah
 *       lama diterima di dalam batch/ZIP TikTok Shop tapi sebelumnya tidak
 *       pernah dipanen sama sekali (nol modul cocok). Batch lama yang sudah
 *       membawa berkas itu baru mendapat baris faktanya kalau angka ini naik
 *       — syarat kenaikan di paragraf atas.
 *   6 — F-03 / M20-R9, videoviews-only (`docs/DECISIONS.md` 2026-09-23): modul
 *       baru `tt_ads_manager_videoviews` mulai menulis `pdt_fact_ads`
 *       (`tujuan='upper'`) dari ekspor TikTok Ads Manager Video Views yang
 *       sebelumnya tidak dikenali modul apa pun (nol modul cocok). Sama pola
 *       versi 5 — batch lama yang sudah membawa berkas ini butuh angka ini
 *       naik supaya `planPdtReparseTick` memprosesnya ulang.
 *   7 — F-03 lanjutan / M20-R9, empat tipe (`docs/DECISIONS.md` 2026-09-23):
 *       sample asli KEEMPAT tipe TTAM tiba sekaligus, membuktikan tanda
 *       tangan `tt_ads_manager_videoviews` versi 6 SALAH-ASUMSI (hanya
 *       menangkap satu dari tiga varian kolom/bahasa nyata) dan DUA kuirk
 *       struktural baru — baris "Total of N results"/"Total N hasil"
 *       sintetis (sebelumnya tertulis sebagai kampanye palsu) dan `Ad name`
 *       tidak unik per baris (sebelumnya berisiko melanggar
 *       `uq_pdt_fact_ads`, menggagalkan commit untuk berkas nyata
 *       multi-baris-per-ad). Tanda tangan+ekstraksi `tt_ads_manager_videoviews`
 *       DIKOREKSI (anyOf tiga varian + filter Total + gabung-jumlah duplikat
 *       `Ad name`), dan TIGA modul baru lahir (`tt_ads_manager_consideration`/
 *       `_follows`/`_showcase`), sama-sama pakai filter+gabung yang sama.
 *       Batch lama yang sudah membawa berkas TTAM apa pun (termasuk yang
 *       sudah "berhasil" ditulis versi 6, tapi dengan baris Total palsu)
 *       butuh angka ini naik supaya `planPdtReparseTick` memproses ulang
 *       dan mengganti baris fakta yang salah.
 *   8 — F-04 / M20-R9 lanjutan (`docs/DECISIONS.md` M20-R9-F-04-TAHAP-FUNNEL):
 *       kolom baru `pdt_fact_ads.hasil` mulai dipanen dari KEEMPAT modul TTAM
 *       (video views/paid follows/add-to-cart — `consideration` PERMANEN
 *       `null`, nol konsumen report). Batch lama yang sudah menulis baris
 *       TTAM versi 7 (tanpa `hasil`) butuh angka ini naik supaya
 *       `planPdtReparseTick` memproses ulang dan mengisi kolom yang
 *       sebelumnya kosong.
 *   9 — TT-ADS-GMVMAX-KAMPANYE (`docs/DECISIONS.md` 2026-09-30): TikTok
 *       mengganti tampilan ekspor GMV Max jadi ringkasan per kampanye
 *       ("Product campaign data …"/"Live campaign data …"), yang tidak cocok
 *       ke tanda tangan `tt_ads_product`/`tt_ads_live` (nol modul cocok ⇒
 *       bagian iklan kosong). Dua modul baru `tt_ads_product_kampanye`/
 *       `tt_ads_live_kampanye` kini menulis `pdt_fact_ads` dari berkas itu.
 *       Batch yang sudah terunggah dengan berkas format baru butuh angka ini
 *       naik supaya `planPdtReparseTick` memanennya — sama pola versi 5/6.
 *  10 — TT-ADS-KAMPANYE-PER-HARI (`docs/decisions/2026-11-10-tt-ads-kampanye-per-hari.md`):
 *       ekspor GMV Max yang diunduh dengan rincian "Per Hari" membawa satu
 *       baris per kampanye PER TANGGAL; dedup "berkas ganda" versi 9 berjalan
 *       per baris sehingga hanya hari pertama tiap kampanye yang tersimpan
 *       (biaya/GMV iklan laporan jauh di bawah dasbor). Baris per hari kini
 *       dijumlah per kampanye per berkas (`gabungBarisAdsPerKampanye`)
 *       sebelum dedup antar-berkas. Batch versi 9 dengan berkas per hari
 *       butuh angka ini naik supaya `planPdtReparseTick` menulis ulang
 *       `pdt_fact_ads`-nya.
 *  11 — PDT-PANEN-FUNNEL-JUDUL-JAM
 *       (`docs/decisions/2026-12-19-pdt-panen-funnel-shopee-judul-video-jam-live.md`,
 *       arahan pemilik): `shopee_parent_sku` memanen empat kolom funnel per
 *       produk (`impresi_unik`/`klik_unik`/`pengunjung_atc`/`atc`), `tt_video`
 *       dan `tt_affiliate_video` menulis `judul`, dan `tt_live` menulis
 *       `waktu_posting` (jam ekspor dianggap WIB), `klik_produk` dan `pesanan`.
 *       Berkas yang SAMA melahirkan baris fakta yang berbeda — batch lama butuh
 *       angka ini naik supaya `planPdtReparseTick` mengisinya.
 *  12 — PX-BASIS-TOTAL (`docs/decisions/2026-12-22-px-basis-gmv-total-dan-aktivasi.md`):
 *       `shopee_ams_produk` memanen `Harga(Rp)` → `pdt_fact_sku_period.harga_satuan`
 *       (konsumen: `price_segment` Product Exchange).
 *  13 — PDT-ANALITIK-TOKO-INGGRIS (`docs/decisions/2026-12-23-pdt-analitik-toko-header-inggris.md`):
 *       "Analitik toko"/"Tokopedia" berjudul kolom Inggris kini dikenali. Batch yang macet di
 *       `parsing` karenanya butuh angka ini naik supaya `planPdtReparseTick` memprosesnya.
 *  14 — PDT-LIVESTREAM-SHOPEE (`docs/decisions/2026-12-23-pdt-shopee-livestream.md`):
 *       ekspor Shopee LIVE berjudul "Informasi Livestream" kini terbaca. 83 berkas LIVE produksi
 *       gagal karenanya; paket ZIP-nya masih tersimpan, jadi reparse mengisinya tanpa unggah ulang.
 *
 * Kenaikan ini BUKAN kosmetik: `planPdtReparseTick` memilih batch lewat
 * `parser_versi < PDT_PARSER_VERSI`, jadi selama angkanya tetap 1 predikat
 * itu KOSONG dan tidak satu pun batch lama pernah memanen writer baru
 * (keputusan G1-11: "nol biaya pada hari biasa ... otomatis memproses
 * backlog begitu ia naik"). Menambah writer tanpa menaikkan angka ini =
 * fitur yang hanya berlaku untuk batch yang diunggah sesudahnya.
 */
export const PDT_PARSER_VERSI = 14;

/**
 * Satu grup AND/NOT: seluruh `must` harus muncul (cocok substring, tanpa
 * membedakan huruf besar/kecil) DI SUATU BARIS pada sheet, dan tak satu pun
 * `mustNot` boleh muncul. Ini mengizinkan kolom penanda seksi (mis. baris
 * `['Pesanan Dibuat']` sebelum header `shopee_shop_stats`) ikut jadi sinyal,
 * bukan cuma nama kolom header literal — konsisten dengan Rule 7 ("baris
 * header dicari, tidak diasumsikan"): pemindaian tidak bergantung pada baris
 * mana yang sebenarnya header.
 */
export interface PdtMatchGroup {
  must?: readonly string[];
  mustNot?: readonly string[];
}

/**
 * Tanda tangan isi (Rule 6 — TIDAK PERNAH bergantung nama berkas). `must`/
 * `mustNot` di level atas adalah gerbang AND/NOT dasar; `anyOf`, bila ada,
 * menambah syarat OR — SALAH SATU grupnya juga harus cocok, di atas gerbang
 * dasar. Bentuk ini cukup ekspresif untuk memindahkan tanda tangan EMPAT
 * registry lama secara verbatim:
 *  - `baseline/detect.ts` (has() AND / !has() NOT),
 *  - `report/detect.ts` TTAM (must AND, mustNot NOT — `ttam_follows` vs
 *    `ttam_showcase`),
 *  - `report/shopee/detect.ts` CONTENT_SIGNATURES (OR-dari-AND-grup),
 *  - `adsscanner/tiktok/detect.ts` FILE_SIGS (must AND per baris header tetap).
 *
 * Modul yang BELUM punya sinyal isi terverifikasi (lihat `modules.ts` §catatan
 * per modul, dan `docs/DECISIONS.md` G1-02) memakai sentinel
 * `UNVERIFIED_SIGNATURE` — sebuah `must` yang sengaja tidak mungkin cocok ke
 * berkas nyata mana pun, supaya modul itu TIDAK PERNAH "menang" pencocokan
 * secara diam-diam. Baris seed-nya tetap ada (DoD: "setiap modul di PRD §7
 * punya baris"), tapi deteksinya jujur menyerah ke pilihan manual AM
 * (dropdown, Rule G1-09) sampai sample asli menemukan pembedanya.
 */
export interface PdtSignature extends PdtMatchGroup {
  anyOf?: readonly PdtMatchGroup[];
}

export interface PdtModuleDef {
  kode: string;
  platform: PdtPlatform;
  namaTampilan: string;
  tandaTanganKolom: PdtSignature;
  /**
   * Nama sheet PERSIS (case-sensitive) tempat modul ini hidup di workbook —
   * `undefined` berarti SHEET PERTAMA (`wb.SheetNames[0]`, perilaku lama).
   * Ditambahkan G1-09-SHEET-BUKAN-PERTAMA (`docs/DECISIONS.md`): pipeline
   * dulu SELALU membaca sheet pertama saja, dan TERBUKTI dua modul ber-sinyal-
   * terverifikasi (`shopee_live`/`shopee_shop_stats`) datanya justru ada di
   * sheet lain pada workbook multi-sheet asli — nol baris pernah tertulis
   * untuk keduanya walau kode penulisnya sudah lengkap. Dicek SEBELUM
   * `tandaTanganKolom`: modul ini TIDAK PERNAH cocok bila workbook tidak
   * punya sheet bernama ini (lihat `detect.ts` `detectPdtModuleAntarSheet`).
   */
  namaSheet?: string;
  /**
   * Sheet TAMBAHAN (nama persis) yang modul ini juga butuh untuk EKSTRAKSI —
   * BUKAN untuk deteksi (`detectPdtModuleAntarSheet` tidak pernah membacanya,
   * `tandaTanganKolom` tetap hanya dicek terhadap `namaSheet`). Ditambahkan
   * sesi 34 (G1-09-2BII-SHOPDAILY-SHOPEE): `shopee_shop_stats` sungguhan
   * TIGA sheet basis terpisah (`Pesanan Dibuat`/`Pesanan Siap Dikirim`/
   * `Pesanan Dibayar`, tab persis) untuk SATU modul yang sama — mendaftarkan
   * dua sheet lain sebagai modul TERPISAH ber-`tandaTanganKolom` identik akan
   * membuat SATU berkas cocok ke BEBERAPA `kode` sekaligus
   * (`detectPdtModuleAntarSheet` menghitungnya sebagai `matches.length > 1`
   * ⇒ ambigu, meregresi deteksi `shopee_shop_stats` yang sudah benar).
   * Field ini murni menambah entri ke `namaDibutuhkan`
   * (`apps/api/src/lib/pdt-parse.ts` `decodeSheetsRelevan`) supaya sheet itu
   * ikut masuk `PdtPreviewBerkasInput.sheets`, dibaca lewat `input.sheets.get(...)`
   * oleh fungsi ekstraksi modul yang SAMA — bukan lewat `aoa`/`namaSheet` modul
   * lain. TS-only, TIDAK ada kolom pasangannya di `pdt_parser_modul` (sama
   * seperti `namaSheet` sendiri — `packages/db/src/pdt.registry.test.ts` tidak
   * membandingkannya).
   */
  sheetTambahan?: readonly string[];
  /** Baris header, 1-terindeks — HINT untuk parser (Rule 7: dicari, bukan diasumsikan), bukan indeks mutlak. */
  barisHeaderHint: number;
  /** Whitelist PDT-27 (`docs/backlog/PDT_KOLOM_DIPANEN.md`) — kolom yang benar-benar dipanen ke tabel fakta. Boleh berbeda dari `tandaTanganKolom` (sinyal deteksi boleh memakai kolom yang tidak dipanen). */
  kolomDipanen: readonly string[];
  /**
   * Subset `kolomDipanen` yang boleh HILANG tanpa membuat berkas `gagal`
   * (G1-08-SEBAGIAN, `docs/DECISIONS.md` — opsi (a) yang diketok pemilik).
   * Persis "Bucket 2 (derived-add)" `PDT_KOLOM_DIPANEN.md` per modul: kolom
   * yang dibutuhkan KONSUMEN LAIN (mesin laporan — `requireCols` di
   * `report/metrik.ts` dst., dimensi skor Rule 12) tapi TIDAK dibutuhkan
   * gerbang penerimaan PDT sendiri (rekonsiliasi Rule 13-16/PX). Kolom di
   * `kolomDipanen` yang TIDAK ada di sini tetap WAJIB (perilaku lama, tidak
   * berubah) — `undefined`/`[]` = seluruh `kolomDipanen` tetap wajib, sama
   * seperti sebelum field ini ada. Modul yang PDT_KOLOM_DIPANEN.md tulis
   * "Tidak ada baris bucket 2" SENGAJA tidak mengisi field ini.
   */
  kolomOpsional?: readonly string[];
  /**
   * Nama kolom DATA yang membawa rentang periode berkas, dipakai HANYA bila
   * preamble tidak menghasilkan rentang apa pun. `undefined` = perilaku lama
   * (preamble saja).
   *
   * Seluruh resolusi periode PDT membaca PREAMBLE (baris di atas header),
   * tidak pernah sel data — dan itu tetap aturannya. Field ini adalah
   * pengecualian ber-nama untuk satu bentuk ekspor yang TERBUKTI tidak punya
   * preamble sama sekali (`tt_affiliate_video`: header di baris 1, rentangnya
   * ada di kolom `Date` dan KONSTAN di seluruh baris). Tanpa ini berkas
   * semacam itu selalu "tidak membawa periode terbaca" (Rule 5 ayat 2) dan
   * batch yang HANYA berisi berkas itu ditolak.
   *
   * Yang dibaca adalah nilai TERBANYAK kolom tsb (`kolomTerbanyak`, pola sama
   * `ID Kreator`), bukan baris pertama — supaya baris `Summary`/placeholder
   * tidak bisa menang. TS-only, TIDAK ada kolom pasangannya di
   * `pdt_parser_modul` (sama seperti `namaSheet`/`sheetTambahan`).
   */
  kolomPeriode?: string;
  wajib: boolean;
}

export interface PdtKolomAliasDef {
  modulKode: string;
  kolomKanonik: string;
  alias: string;
}
