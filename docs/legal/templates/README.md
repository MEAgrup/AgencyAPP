# Template Kontrak MEA Agency v2.1 (sumber: Claude Project "Legal Counsil Grup")

Disalin 15 Des 2026 atas permintaan Yohan (Direksi) untuk fitur **Draft Kontrak Otomatis CDPS**
(lihat `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`). Pemilik isi: Direksi (Yohan Agustian).
Semua template adalah **draf internal, belum divalidasi advokat**.

## Status salinan — BACA DULU
- Teks diambil dari *preview* file di Claude Project, sehingga format Markdown asli hilang.
  **Kata per kata utuh** (sudah dicek: urutan kata identik dengan sumber).
- Yang **direkonstruksi otomatis**: heading (`#`), penomoran ayat (`1.`, `2.`) di setiap PASAL,
  huruf sub-butir (`a.`, `b.`), dan angka definisi Pasal 1 (dicek: "Pasal 1 angka 19" = Modul,
  "Pasal 2 ayat 7" = Modul, "Pasal 19 ayat 5" = biaya pembatalan — cocok).
- Tabel di `01` dan `03` disusun ulang manual. Tabel di `02` (Playbook) masih rusak (kolom menempel) — rujukan saja.
- Sebelum fitur dipakai di produksi, Direksi/Legal wajib membandingkan dengan file `.md` asli dan
  mengganti file di folder ini bila ada beda. Generator wajib membaca template dari folder ini
  (bukan teks yang ditanam di kode) supaya penggantian cukup lewat PR dokumen.

## Isi
| File | Dipakai generator v1? |
|---|---|
| 01-matriks-varian.md | Ya — pemilihan varian |
| 03-instruksi-draft-otomatis.md | Ya — aturan pengisian |
| 10-syarat-umum-induk-v2.1.md | Ya — teks pengganti Modul "Tidak digunakan" |
| 20-spk-2a … 2i | Ya — 9 template SPK |
| 02-playbook-permintaan-khusus.md | Rujukan (penyimpangan F tidak diisi otomatis) |
| 90-log-keputusan-dan-perubahan.md | Rujukan keputusan Direksi |
| 30-msa-dan-sow.md, 31-adendum.md, 33-surat-kuasa-direksi.md | Belum (di luar cakupan v1) |

## Keputusan Direksi 15 Des 2026 (instruksi Project, berlaku di atas 01/02/03/90 bila bertentangan)
a) Kontrak "tanpa komisi" dan besaran komisi minimal untuk paket Traffic Marketplace dan Shopee Booster adalah keputusan tim (sales yang closing). Tidak dinilai Kuning dan tidak perlu paraf Direksi.
b) Permintaan HIJAU boleh disetujui pemegang Surat Kuasa Direksi (dokumen 33, Pasal 2 ayat 2 huruf b) tanpa paraf Direksi. KUNING tetap perlu paraf Direksi; MERAH tetap ditolak.

Template MEAGO (40–43) **tidak** termasuk (milik MSDPS/MEAGO).

## Placeholder Lampiran 2 per paket (follow-up 3, 16 Des 2026)
`21-lampiran-2-<2b|2d|2f|2g|2h|2i>-placeholder.md` dan `22-lampiran-2-<2j…2t>-placeholder.md` **BUKAN teks hukum** — hanya kerangka berisi semua kolom isian paket sebagai variabel `{{key}}` (blok bersyarat `{{#key}}…{{/key}}`; variabel umum `{{nama_paket}}`, `{{kode_paket}}`, `{{kode_lampiran}}`). Teks resmi Legal (`21-LAMPIRAN-2-PAKET-2A-2I-v2.2`, `22-LAMPIRAN-2-PAKET-2J-2T-v2.2`) cukup menimpa isi berkas ini dengan nama yang sama — generator membacanya saat runtime, tanpa perubahan kode. Template SPK 20-… dan syarat umum tidak diubah. Keluarga 2J–2T sementara memakai kerangka SPK 2F (keputusan `docs/decisions/2026-12-16-draft-kontrak-paket-v22.md`).
