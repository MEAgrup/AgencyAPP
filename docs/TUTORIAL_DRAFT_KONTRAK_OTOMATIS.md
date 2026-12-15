# Tutorial CDPS — Draft Kontrak (SPK) Otomatis

> Fitur baru 15 Des 2026. Bahan untuk Google Doc "Tutorial & Changelog CDPS (Agency App) MEA"
> (tambahkan di bawah, jangan menimpa). Keputusan lengkap:
> `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`.

---

## Ringkasnya

Dulu Sales menyalin template SPK lalu mengetik data klien satu per satu. Sekarang:

1. Sales mengisi **Data Kontrak** klien di halaman prospek.
2. Begitu negosiasi **Approved** atau **Auto Approved** dan datanya lengkap, CDPS **membuat draft
   SPK sendiri** (berkas Word `.docx`) dari template resmi tim Legal.
3. Sales Head memeriksa, lalu menekan **Finalkan**. Nomor SPK keluar otomatis.
4. Di Closing Form, link kontrak bisa diisi dengan satu klik.

Satu jenis layanan = satu SPK. Kalau klien membeli dua jenis layanan (mis. GMV Max dan Buka Toko
Online), akan ada dua draft.

---

## 1. Mengisi Data Kontrak

**Siapa:** Sales pemilik prospek, Sales PIC, anggota alokasi, Sales Head, Sales Admin, Director.

**Langkah:**
1. Buka **Akuisisi → Sales Workspace**, klik prospeknya.
2. Gulir ke kartu **Kontrak (SPK)**, klik **Isi / Ubah Data Kontrak**.
3. Klik **Isi otomatis dari data prospek** — nama toko, surel, WhatsApp, dan nama PIC dari
   Qualified Form ikut terisi (hanya kolom yang masih kosong). **Periksa lagi**, karena kontrak
   butuh nama **sesuai dokumen legal**, bukan nama toko.
4. Lengkapi kolom bertanda `*`:
   - **Nama klien sesuai dokumen legal**, **Bentuk usaha**, **Alamat lengkap**.
   - PT / CV: **NIB** dan **NPWP**. Perorangan: **NIK** dan **Nama usaha**.
   - **Diwakili oleh** + **Jabatan**.
   - **Surel resmi** dan **WhatsApp resmi** klien.
   - **Skema bayar**: Lunas, atau Termin (isi nominal *atau* persen tiap termin; standarnya 2
     termin, mis. 60% / 40%).
   - Untuk layanan berkomisi (Traffic Marketplace, Meta Ads CPAS, GMV Max, Shopee Booster):
     **Skema komisi** dan **Persen komisi**. Skema 2 juga butuh **Baseline dari dasbor** —
     jangan pakai angka GMV di Qualified Form.
5. Klik **Simpan Data Kontrak**.

Di bawah tabel draft ada daftar **"belum lengkap — …"** per jenis layanan. Selama masih ada yang
kurang, draft belum dibuat.

**Tips:**
- Klien **tidak mau komisi**? Pilih **Tanpa komisi (keputusan tim)**. Ini bukan penyimpangan yang
  butuh paraf Direksi.
- GMV Max tanpa binding akun? Centang **Tanpa binding akun**. Ini penyimpangan **KUNING**:
  draft hanya bisa difinalkan Director setelah ia menyetujuinya.
- Penanda tangan MEA bawaan: **Yohan Agustian — Direktur Utama**. Kalau yang tanda tangan bukan
  Direksi, hilangkan centang dan isi nomor + tanggal surat kuasa.

---

## 2. Draft dibuat otomatis

Draft muncul di tabel kartu **Kontrak (SPK)** dengan status **[Draft]** dan Anda mendapat
notifikasi **"Draft kontrak dibuat"**.

- Bagian yang belum diketahui (mis. tanggal termin) tetap berupa **kurung siku berwarna kuning**
  di dokumen, contoh `[.....]`. Isi dulu sebelum dikirim ke klien.
- Kalau layanan muncul di pesan **"Layanan ini belum punya template SPK…"**, layanan itu belum
  dipetakan ke template. Minta Sales Admin / Director mengaturnya di **Peta Layanan Kontrak**,
  atau gunakan MSA + SOW.
- Kalau closing dilakukan sebelum Data Kontrak lengkap, CDPS tetap membuat draft **cadangan**
  (banyak kurung siku kuning). Closing tidak pernah gagal karena kontrak.

---

## 3. Memeriksa dan mengunduh draft

1. Klik **Buka** pada baris draft.
2. Baca **Ringkasan untuk Sales**: daftar yang **masih kosong**, yang **non-standar**,
   **peringatan** (mis. total termin tidak sama dengan Biaya Jasa, atau nilai ≥ Rp250 juta →
   disarankan review advokat), dan **Sebelum dikirim ke klien**.
3. Klik **Unduh .docx** untuk membuka berkas di Word / Google Docs.

**Data Kontrak diubah setelah draft jadi?** Muncul tulisan kuning **"Data Kontrak berubah sejak
versi ini — buat ulang?"**. Klik **Buat Ulang Draft** untuk membuat versi baru. Draft lama tidak
pernah ditimpa diam-diam; semua versi tersimpan di **Riwayat versi**.

**Dokumen gagal dibuat?** Muncul pesan merah. Klik **Coba Lagi**.

---

## 4. Penyimpangan (klien minta ubah isi kontrak)

Di halaman draft, bagian **Penyimpangan manual**:
1. Pilih kategori sesuai **Playbook** Legal:
   - **HIJAU** — boleh disetujui Sales.
   - **KUNING** — perlu paraf Director. Director mendapat notifikasi dan menekan **Setujui**.
   - **MERAH** — tidak bisa dicatat. Tolak, atau eskalasi ke Direksi.
2. Tulis pasal/ayat dan teks penggantinya, klik **Catat Penyimpangan**.
3. Klik **Buat Ulang Draft** supaya catatan itu masuk ke Lembar Data F di dokumen.

---

## 5. Review dan Final

| Langkah | Tombol | Siapa |
|---|---|---|
| Kirim untuk diperiksa | **Ajukan Review** | Sales |
| Ada yang harus diperbaiki | **Kembalikan ke Draft** | Sales / Sales Head |
| Setuju | **Finalkan** | Sales Head atau Director (ada KUNING: Director saja) |
| Tidak jadi | **Batalkan** | Sales |

Saat **Finalkan**, CDPS memberi **Nomor SPK** dengan format
`38/JS/ADM-MEA/SPK/XII/2026` dan membuat berkas **FINAL**. Nomor urutnya **satu urutan
yang berjalan terus** — tidak kembali ke 1 di awal tahun atau awal bulan. Bulan (angka romawi)
dan tahun di nomor adalah tanggal saat draft difinalkan.
Nomor tidak bisa diubah dan tidak pernah dipakai ulang.

---

## 6. Closing Form

Bila draft sudah **[Final]**, di bawah kolom **Link Kontrak SPK/MoU** muncul tombol
**Pakai link draft Final**. Klik untuk mengisi link otomatis. Kalau skema bayar di kontrak
berbeda dengan pilihan di Closing Form, muncul peringatan — samakan dulu sebelum Submit.

---

## 7. Siapa bisa melihat apa

| Peran | Akses |
|---|---|
| Sales (pemilik/PIC/alokasi), Sales Head, Sales Admin, Director | Isi data, kelola draft |
| Finance, OD | Lihat saja |
| AM klien | Hanya draft **[Final]** setelah closing (tanpa NIK/NPWP) |
| Klien (portal) | Tidak ada |

## 8. Peta Layanan Kontrak (Sales Admin / Director)

Menu **Keuangan → Peta Layanan Kontrak**. Pilih varian SPK (2A–2I) untuk setiap layanan. Layanan
"— belum dipetakan —" tidak akan dibuatkan draft otomatis.

---

## Pembaruan 15 Des 2026 (keputusan pemilik)

- **Yang memfinalkan cukup Sales Head** (kepala divisi Sales) atau Director. Aturan Playbook tetap:
  draft dengan penyimpangan **KUNING** hanya bisa difinalkan setelah Director memberi paraf
  (tombol **Setujui**), dan permintaan **MERAH** tetap tidak bisa dicatat.
- **Nomor SPK tidak pernah direset.** Urutan berjalan terus dari nomor manual terakhir.
- **WhatsApp resmi MEA** di Lembar Data D terisi otomatis dengan nomor di website MEA
  (0821-1793-2648), jadi tidak lagi berupa kurung siku kuning.
- **Peta Layanan Kontrak:** usulan awal hanya 6 paket yang namanya sama persis dengan template
  (Traffic Marketplace Basic, Pengajuan Shopee Mall, GMV MAX MEA BASIC, Buka Toko Online Basic,
  Content Service Premium, SHOPEE BOOSTER BASIC); dipasang setelah disetujui pemilik. Paket
  Premium/Pro/Event dan layanan lain masih dibahas. Selama belum dipetakan, layanan itu tidak
  dibuatkan draft otomatis.

---

## Pembaruan 15 Des 2026 malam (keputusan pemilik, 20:01 WIB)

- **Yang memfinalkan HANYA Sales Head (Cena).** Sales Head ditentukan lewat pengaturan sistem,
  bukan jabatan Lead. Lead Sales lain dan Director tidak punya tombol **Finalkan** (Director masih
  menunggu konfirmasi pemilik). Bila ada penyimpangan **KUNING**, Sales Head baru bisa memfinalkan
  setelah Director memberi paraf (**Setujui**). **MERAH** tetap tidak bisa dicatat.
- Bila muncul peringatan kuning **"Sales Head untuk kontrak belum diatur — draft belum bisa
  difinalkan, hubungi Director"**, berarti pengaturan Sales Head belum dipasang (atau karyawannya
  nonaktif). Draft tetap bisa diisi dan diajukan review; hanya Final yang tertahan.
- Notifikasi **"perlu review"** sekarang hanya ke Sales Head.
- Lead Sales tidak lagi melihat semua kontrak divisi; yang melihat: pemilik attempt, Sales PIC,
  anggota alokasi, Sales Head, Sales Admin, Finance/OD (lihat saja), Director.
- **Peta Layanan Kontrak (usulan, dipasang setelah ACC):**
  - Paket **Premium/Pro/Event** memakai template versi Basic-nya: GMV MAX → 2F, SHOPEE BOOSTER → 2I,
    Buka Toko Online → 2G, Content Service Premium+ → 2H.
  - **Endorsement/affiliate → 2E:** Massive Video Affiliate, Massive Video Basic 100 video, Shopee
    Video Affiliate, Nano/Micro/Macro & Mega KOL. Paket **10/30/55 Kreator** dan durasi
    **30/45/60 hari** tetap kamu pilih sendiri di Data Kontrak.
  - **Tidak dipetakan** (draft tidak dibuat otomatis, pakai jalur manual): META ADS/TIKTOK ADS/GOOGLE
    ADS, Traffic Tiktok Shop 360, Store Management, Jasa Iklan Shopee 10 SKU, traffic seo, Awareness &
    Consideration Ads Spending, Massive Video Production (masih ditanyakan).
