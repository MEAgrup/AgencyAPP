# 2026-12-16 — Draft Kontrak: paket per keluarga jasa (peta 05 v2.2), isian manual, akses Lead tim/SPV

**Disetujui oleh:** Yohan Agustian (Direksi), follow-up 3 PR #616, 16 Des 2026.
**Menggantikan:** peta 6 seed (follow-up 1, `2026-12-15-draft-kontrak-keputusan-pemilik.md`) dan peta
lanjutan (follow-up 2: Premium = Basic, endorsement → 2E) di `2026-12-15-draft-kontrak-sales-head-cena.md`.
Tabel `kontrak_varian_map` dan skrip `supabase/scripts/2026-12-15_usulan_peta_varian_kontrak.sql` dicabut.

## Keputusan pemilik (16 Des)

1. **Qty di SEMUA kontrak = isian manual per kontrak** (Sales boleh memberi promo/bonus). Angka di peta
   = nilai awal yang bisa diubah.
2. **Satu SPK per keluarga jasa dengan pilihan paket.** Premium/Pro tidak lagi memakai template Basic apa adanya.
3. Endorsement dipecah: **2N** Matchmaking Live, **2O** Shopee Video, **2P** Massive Video Affiliate,
   **2T** KOL; Massive Video Production masuk **2S**. **2E dibekukan** untuk kontrak baru (draft lama tetap
   jalan); **2C tidak dijual** ke klien baru.

## Model (migrasi `20270101110000` + seed `20270101110100_kontrak_paket_seed.sql`)

- `kontrak_paket` (kode_paket, kode_template 2A–2T / `40-MEAGO`, nama_paket, modul_a/b/c ya|tidak|opsional,
  durasi_default_hari, status siap | default_perlu_konfirmasi | bukan_kontrak_agency, aktif).
- `kontrak_paket_isian` (key, label, tipe angka/teks/pilihan/uang_idr/uang_usd/persen/ya_tidak,
  nilai_default — kosong = "tanpa standar", wajib manual — opsi, arah_pelindung, satuan, petunjuk, wajib_jika,
  lembar_data).
- `kontrak_paket_peta_jasa` (nama jasa CDPS persis sesudah spasi dirapikan → kode_paket; satu nama dengan
  beberapa kode = dropdown, mis. Ads Pro, KOL).
- `kontrak_paket_pilihan` (per attempt × layanan: paket manual ATAU MSA + SOW).
- `kontrak_draft.kode_paket` + `isian_paket` (jsonb, masuk snapshot versi). `kontrak_penyimpangan.jenis`
  menerima `isian_paket` (KUNING otomatis). Gate tabel 212→221.
- Seed idempoten (ON CONFLICT DO UPDATE), **tidak dijalankan ke produksi** dari PR ini.

## Aturan

- Kolom umum semua paket Agency: `jangka_waktu` (hari, default = durasi paket). Modul A "ya" ⇒ skema komisi,
  persen, Baseline (Skema 2) wajib di Data Kontrak; "opsional" mati kecuali Sales mengisi komisi.
- **Validasi:** qty lebih besar = bebas. Pelindung MEA (anggaran iklan minimum, SES minimum, komisi
  Affiliator minimum, rating minimum, selisih komisi, fee manajemen/dana komitmen 2T) **diturunkan** ⇒ KUNING;
  batas Free Ads **diperbesar** ⇒ KUNING (arah baru `naik_kuning`); jangka waktu dipendekkan dengan qty
  sama/lebih besar ⇒ KUNING. KUNING = baris `kontrak_penyimpangan` jenis `isian_paket` lewat alur paraf
  Direksi yang sudah ada (teks sama dipertahankan sehingga paraf tidak hilang; teks yang tidak berlaku dicabut).
- Status `default_perlu_konfirmasi` = badge info, tidak memblokir. Isian wajib kosong memblokir **Final**
  (`[isian paket wajib belum lengkap — lengkapi sebelum Final]`); paket belum dipilih memblokir dokumen dan
  Final (`[pilih paket kontrak lebih dulu]`).
- **Free Ads (2Q):** batas kosong ⇒ klausul Free Ads tidak dicetak.
- **MEAGO Paket Konten Starter Basic** (`bukan_kontrak_agency`) tidak menghasilkan SPK Agency; panel
  menampilkan "pakai kontrak Merchant MEAGO".
- **Nama tidak cocok peta:** tidak ditebak. Panel menampilkan dropdown "pilih paket manual" + opsi
  **MSA + SOW (KUNING, dibuat manual di luar generator)**. Laporan `/kontrak/peta` (read-only) menandai
  nama yang hanya beda huruf besar/kecil sebagai petunjuk, tanpa mencocokkan otomatis.
- **Lampiran 2:** placeholder per kode template `docs/legal/templates/{21|22}-lampiran-2-<kode>-placeholder.md`
  dengan semua kolom isian sebagai variabel `{{key}}` (blok bersyarat `{{#key}}…{{/key}}`). Teks resmi Legal
  (`21-LAMPIRAN-2-PAKET-2A-2I-v2.2`, `22-LAMPIRAN-2-PAKET-2J-2T-v2.2`) cukup menimpa berkas ini, tanpa ubah kode.
  Template hukum yang sudah ada tidak diubah.

## Akses (rebase ke #615)

- **SPV divisi Sales:** baca semua kontrak Sales. **Lead:** baca kontrak yang pihak Sales-nya (pemilik /
  pembuat / Sales PIC / anggota alokasi) anggota timnya (`lead_team_members`, pola `*_lead_tim`).
  Keduanya **tidak** mendapat hak tulis (follow-up ini tidak memperluas tulis). Sales PIC & pemilik: miliknya.
- Sales Head tetap satu karyawan yang dikonfigurasi (Cena, `2101180004`) via `kontrak_pengaturan`.
- RLS: `private.jwt_team_kontrak_pihak_sales`, lengan `jwt_is_spv() AND jwt_division()='Sales'`, policy
  `kontrak_data_lead_tim`, `kontrak_draft_lead_tim`, `kontrak_paket_pilihan_lead_tim`; `rls_checks` §55.

## Asumsi yang perlu dikonfirmasi

1. ~~Director tetap tidak memfinalkan~~ — **terjawab 16 Des 2026:** Director juga boleh memfinalkan (`2026-12-16-draft-kontrak-director-final.md`).
2. Klasifikasi arah pelindung per kolom (mana `naik_bebas`, `turun_kuning`, `tidak_ada`) dan satuan
   (mis. batas Free Ads = angka tanpa satuan) disusun dari dokumen 05 v2.2 — mohon dicek Legal/Sales Head.
3. Pencocokan nama **peka huruf besar/kecil** (persis seperti diminta); beda kapital = tidak cocok.
4. Keluarga baru 2J–2T memakai **kerangka SPK 2F sementara** dengan modul dimatikan sesuai paket, sampai
   template SPK resmi per keluarga tersedia; draftnya memuat peringatan internal.
5. Jalur MSA + SOW hanya dicatat (pilihan + audit); dokumennya dibuat manual dan perlu paraf Direksi.
