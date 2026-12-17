# Brand Deck: setiap isian AM yang tersimpan harus tampil di deck

Tanggal: 2026-12-17 · Lingkup: M22 §2.7 (isian AM), slide A4, A5, B1 · Migrasi DB: **tidak ada**

## Konteks

Deck Toko Syari Murah (BDK-202612-0005): isian Kelompok pembeli (usia 25–45, kota, pemicu beli) sudah terisi di Isian AM, tetapi slide "Audiens dan pesan" hanya mencetak kalimat porsi GMV lini produk. Audit menyeluruh kunci isian → validasi → perakit → renderer menemukan tiga pola yang sama untuk semua klien: nilai dibaca perakit tetapi tidak dicetak, ditimpa field lain, atau tidak pernah dibaca.

## Temuan dan perbaikan

| Isian | Temuan | Perbaikan |
|---|---|---|
| `persona` | Renderer memperlakukan tiap kelompok pembeli sebagai satu Nilai, padahal perakit mengirim objek `{nama, porsiGmv, usia, kota, pemicu}`; usia/kota/pemicu tidak pernah dicetak. Selain itu `nama` = lini produk `?? kelompok`, jadi isian Lini produk menimpa nama kelompok pembeli. | Perakit memisahkan `kelompok` (persona) dari `nama` (lini produk). Kartu A5 mencetak judul kelompok, kalimat porsi GMV lini produk, Usia, Kota, Pemicu beli (mode internal tetap bertanda "Perlu data" bila kosong). Deck lama tanpa `kelompok` tetap tampil (jatuh ke `nama`). |
| `kutipan_ulasan` | Renderer memanggil format Nilai pada objek `{teks, produk, sumber}` sehingga "Kata pembeli" kosong walau sudah diisi. | Kutipan dicetak: teks, lalu produk dan sumber. |
| `posisi_gmv_kategori` | Sama: objek `{peringkat, tanggal, sumber}` diperlakukan sebagai satu Nilai sehingga panel peringkat tidak pernah tampil di A4 (hanya penanda "Perlu data" saat kosong). | Peringkat toko, tanggal, dan sumber panel dicetak di A4. |
| `wawasan_penjualan_iklan`, `wawasan_affiliate` | Tersimpan tetapi tidak pernah dibaca perakit. PRD §2.7 dan §2.6.3: catatan selisih internal. | Masuk payload B1 dengan `vis='internal'`; tampil sebagai "Catatan internal Wawasan Bisnis" hanya di mode internal, tidak pernah di mode klien dan tidak menggantikan angka utama. |

Sudah aman (dibuktikan tes regresi `isian-tampil.test.ts`): `lini_produk`, `pesan_utama`, `klaim_boleh`, `klaim_tidak_boleh`, `volume_kata_kunci`, `tindakan_b6` (deck evaluasi), `langkah_berikutnya`, `tanggal_kewajiban`. `listing_grup` terbaca perakit (nama grup melekat di baris SKU A3 dan dipakai menjumlah temuan Pahlawan); sengaja tidak jadi kolom.

## Batas yang diketahui (bukan bug, tidak diubah)

- `lini_produk` dibaca hanya untuk channel yang dipakai slide A3 (channel utama); QC-17 menuntut channel itu.
- Slide A4 memuat paling banyak 7 baris kata kunci dan perakit memakai maksimal 10 kata kunci Strategi per channel; volume untuk kata kunci di luar batas itu tidak tampil.

## Setelah dirilis

Deck yang sudah terakit menyimpan payload beku. Rincian usia/kota/pemicu langsung tampil di pratinjau/PDF karena sudah tersimpan; judul kelompok pembeli, kutipan ulasan, dan posisi GMV tampil setelah **Rakit ulang** (kutipan dan posisi sudah tersimpan di payload dan langsung tampil; judul kelompok baru ikut setelah rakit ulang).
