# Brand Deck: setiap isian AM yang tersimpan harus tampil di deck

Tanggal: 2026-12-17 · Lingkup: M22 §2.7 (isian AM), slide A4, A5, B5 · Migrasi DB: **tidak ada**

## Konteks

Deck Toko Syari Murah (BDK-202612-0005): isian Kelompok pembeli (usia 25–45, kota, pemicu beli) sudah terisi di Isian AM, tetapi slide "Audiens dan pesan" hanya mencetak kalimat porsi GMV lini produk. Audit menyeluruh kunci isian → validasi → perakit → renderer menemukan tiga pola yang sama untuk semua klien: nilai dibaca perakit tetapi tidak dicetak, ditimpa field lain, atau tidak pernah dibaca.

## Temuan dan perbaikan

| Isian | Temuan | Perbaikan |
|---|---|---|
| `persona` | Renderer memperlakukan tiap kelompok pembeli sebagai satu Nilai, padahal perakit mengirim objek `{nama, porsiGmv, usia, kota, pemicu}`; usia/kota/pemicu tidak pernah dicetak. Selain itu `nama` = lini produk `?? kelompok`, jadi isian Lini produk menimpa nama kelompok pembeli. | Perakit memisahkan `kelompok` (persona) dari `nama` (lini produk). Kartu A5 mencetak judul kelompok, kalimat porsi GMV lini produk, Usia, Kota, Pemicu beli (mode internal tetap bertanda "Perlu data" bila kosong). Deck lama tanpa `kelompok` tetap tampil (jatuh ke `nama`). |
| `kutipan_ulasan` | Renderer memanggil format Nilai pada objek `{teks, produk, sumber}` sehingga "Kata pembeli" kosong walau sudah diisi. | Kutipan dicetak: teks, lalu produk dan sumber. |
| `posisi_gmv_kategori` | Sama: objek `{peringkat, tanggal, sumber}` diperlakukan sebagai satu Nilai sehingga panel peringkat tidak pernah tampil di A4 (hanya penanda "Perlu data" saat kosong). | Peringkat toko, tanggal, dan sumber panel dicetak di A4. |
| `wawasan_penjualan_iklan`, `wawasan_affiliate` | Tersimpan tetapi tidak pernah dibaca perakit. | Masuk payload slide **B5** (Papan target dan risiko) per channel dengan `vis='klien'`; tampil di bagian **"Wawasan Bisnis"** (Penjualan dari iklan / Affiliate) di versi klien dan internal. Hanya catatan, tidak menggantikan angka utama. Diletakkan di B5, bukan B1, karena B1 sudah penuh (tabel TikTok 7 baris) sehingga catatan terpotong di PDF. |

Sudah aman (dibuktikan tes regresi `isian-tampil.test.ts`): `lini_produk`, `pesan_utama`, `klaim_boleh`, `klaim_tidak_boleh`, `volume_kata_kunci`, `tindakan_b6` (deck evaluasi), `langkah_berikutnya`, `tanggal_kewajiban`. `listing_grup` terbaca perakit (nama grup melekat di baris SKU A3 dan dipakai menjumlah temuan Pahlawan); sengaja tidak jadi kolom.

## Arahan pemilik 2026-12-17 (t269u): tampil juga di versi klien

Pak Yohan meminta **Demografi (persona), Kutipan ulasan, Posisi GMV kategori, dan Catatan Wawasan Bisnis** tampil di versi klien juga. Tiga yang pertama memang ber-`vis='klien'`. Wawasan Bisnis diubah dari internal ke klien, dan ini **mengganti** PRD §2.6.3 butir "Catatan selisih Wawasan Bisnis" serta §2.7 (kolom Slide `internal`) untuk `wawasan_*`. Isiannya tetap opsional (tidak pernah `perlu_data`, jadi QC-17 tidak berubah). Label form di web-internal tidak lagi bertuliskan "(internal)", tetapi "(tampil ke klien)", supaya AM tahu catatannya dibaca klien. Pratinjau, PDF, dan portal klien memakai render mode `klien` yang sama (`client-portal.ts` → `renderBrandDeckHtml(..., 'klien')`). Tes `isian-tampil.test.ts` menegaskan keempatnya muncul di mode klien (dengan dan tanpa pita pratinjau).

## Batas yang diketahui (bukan bug, tidak diubah)

- `lini_produk` dibaca hanya untuk channel yang dipakai slide A3 (channel utama); QC-17 menuntut channel itu.
- Slide A4 memuat paling banyak 7 baris kata kunci dan perakit memakai maksimal 10 kata kunci Strategi per channel; volume untuk kata kunci di luar batas itu tidak tampil.

## Setelah dirilis

Deck yang sudah terakit menyimpan payload beku. Usia, kota, pemicu beli, kutipan ulasan, dan posisi GMV kategori sudah tersimpan di payload, jadi langsung tampil di pratinjau/PDF. Judul kelompok pembeli (`kelompok`) baru ada di payload setelah **Rakit ulang**. Catatan Wawasan Bisnis juga baru masuk payload (slide B5) setelah rakit ulang.
