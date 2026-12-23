# 2026-12-23 — Kebijakan Kelayakan SKU: batas segmen harga wajib di setiap versi baru

**Keputusan.** `createEligibilityPolicy` menolak versi baru tanpa `price_segment_bands`
dengan `[batas segmen harga wajib diisi!]`, aktif maupun draft. Form diisi dari versi yang
sedang aktif (bukan angka tertanam), menampilkan batas tiap segmen, dan wire mengirim
`price_segment_bands` (`null` eksplisit untuk versi 1).

**Alasan.** Form lama tidak mengirim band dan platform bawaannya hanya `tiktok`. Sekali klik
"Buat Versi Baru" akan melahirkan versi aktif tanpa band: `hitungPriceSegment` menjadi `null`
untuk semua harga, seluruh produk mundur ke `kategori_belum_dikonfirmasi`, dan toko Shopee
keluar dari gerbang L1. Belum pernah terjadi di produksi (versi aktif masih versi 3).

**Ditolak: mewarisi band versi aktif diam-diam.** Pemanggil tidak akan tahu nilai apa yang
tersimpan; penolakan eksplisit lebih jujur untuk kalibrasi yang menggerakkan gerbang uang.
Draft ikut wajib karena tabelnya append-only, jadi band tidak bisa dilengkapi belakangan.

**Batasan.** Nama segmen tidak bisa diubah dari form: kodenya harus sama dengan
`price_segment_t` di mcnapp (keputusan 2026-09-16 M3-02). Versi 1 tidak diubah.

**Disetujui:** Yohan Agustian (perbaikan form, 2026-12-23).
