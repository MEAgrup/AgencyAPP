# CDPS Sidebar Information Architecture v4

Tanggal: 23 Des 2026 · Pemilik: Yohan · Menggantikan `CDPS_Sidebar_IA_v3.md` · Lingkup: pengelompokan menu, urutan, dan dua pintu baru

> **Status: sudah diimplementasikan** di `web-internal/src/lib/nav.ts` + `web-internal/src/components/Sidebar.tsx`
> (keputusan `docs/decisions/2026-12-23-sidebar-ia-v4.md`). Tes: `web-internal/src/lib/nav.test.ts`.

## 1. Kenapa v3 diganti

Hak akses per peran di v3 sudah benar: setiap menu mengikuti gerbang servernya. Yang berantakan adalah
pengelompokannya. Sejak v3 (September) menu bertambah dari 33 menjadi 57, dan menu baru ditaruh di grup
yang paling dekat saat itu, bukan di grup milik pemakainya:

- Grup **Admin** memuat alat kerja harian Account (Kandidat PX, Katalog PX, Akses Portal Klien) dan menu
  atasan (Tim Lead, Adopsi Sistem). Akibatnya hampir semua AM dan Lead/SPV melihat grup Admin untuk 1–2 menu.
- Grup **Keuangan** memuat Bridge MSDPS (dikerjakan SPV Account) dan Peta Layanan Kontrak (dibaca Sales).
- Banyak grup membuka **satu menu saja** untuk sebuah divisi: staff Finance melihat empat grup seperti itu,
  divisi delivery dua dari lima.
- Menu kinerja tersebar di tiga grup (Beranda, Akuisisi, Tim).
- Grup **Klien** mencampur data klien dengan alat laporan; divisi Ads melihat judul "Klien" padahal hanya
  memegang PDT dan Master Deck.
- Sub-grup **Papan Divisi** memuat sebelas baris: tujuh papan plus empat menu kerja Creative.

Prinsip v4: **grup = pekerjaan divisi.** Setiap orang melihat Beranda, grup kerja divisinya, Tim & Kinerja,
dan Alat & Referensi.

## 2. Struktur (9 grup, 59 menu)

```
BERANDA
  Dashboard · Kinerja Saya · Tugas Saya · Aktivitas Harian · Persetujuan

SALES & MARKETING            (v3: Akuisisi)
  Leads · Sales Workspace · Kalkulator Penawaran ← · Campaign Marketing

KLIEN
  Direktori Klien · Client Health · Pantauan Risiko Klien
  Showcase Klien Terbaik · Akses Portal Klien ←

LAPORAN KLIEN                (grup baru)
  Upload Data Toko (PDT) ← · Laporan PDT ← · Master Deck AM ← · Monitoring Laporan Klien (2026-12-29)

DELIVERY
  Task Execution · Rekap Mingguan
  Bridge MSDPS (MEAGO!) ← · Kandidat PX ← · Katalog PX ←
  Papan Divisi ▾
      Account & Service · AI Optimizer · Ads · Creative · KOL · Live Stream · Store Operation
  Produksi Creative ▾        (sub-grup baru)
      Jadwal Produksi ✚ · Content Strategist · Videographer / Content Creator
      Social Media Officer · Antrean SMO & Content Strategist ✚ · Leader Overview Dashboard

KEUANGAN
  Finance · Antrean Refund · Reminder Pembayaran · Rekap Selisih Pembayaran · Tutup Buku

TIM & KINERJA                (v3: Tim)
  Penugasan Internal · Kinerja Divisi · Team Performance
  Kinerja Sales ← · Performa Marketing ← · Tim Lead ← · Adopsi Sistem ←

ALAT & REFERENSI             (v3: MEA AI Tools)
  Master Service List ← · Peta Layanan Kontrak ← · Tugas Grok Bot
  Shopee Screening SKU · TikTok Ads Scanner

ADMIN
  Karyawan · Role Mapping · Hari Libur · Template Pertanyaan Interview · Akun Vendor
  Kebijakan Kelayakan SKU · Benchmark Skor PDT
```

`←` = pindah grup (alamat halaman tidak berubah). `✚` = pintu baru ke halaman yang sudah ada.

## 3. Perubahan dari v3

| Menu | v3 | v4 | Alasan |
|---|---|---|---|
| Kalkulator Penawaran | Katalog & Penawaran | Sales & Marketing | Alat closing Sales |
| Master Service List | Katalog & Penawaran | Alat & Referensi | Bahan rujukan semua divisi; grup lamanya dibubarkan |
| Kinerja Sales, Performa Marketing | Akuisisi | Tim & Kinerja | Semua menu kinerja satu tempat; Finance tidak lagi melihat grup Sales untuk satu menu |
| Upload PDT, Laporan PDT, Master Deck AM | Klien | Laporan Klien | Dipakai Ads dan Sales yang tidak memegang data klien lainnya |
| Akses Portal Klien | Admin | Klien | Pekerjaan AM atas kliennya |
| Kandidat PX, Katalog PX | Admin | Delivery | Pekerjaan Account |
| Bridge MSDPS (MEAGO!) | Keuangan | Delivery | Pintu masuk order ke delivery, dikerjakan SPV Account |
| Peta Layanan Kontrak | Keuangan | Alat & Referensi | Dibaca Sales dan Finance; di grup salah satunya ia jadi menu tunggal bagi yang lain |
| Tim Lead, Adopsi Sistem | Admin | Tim & Kinerja | Menu atasan atas timnya, bukan pengaturan sistem |
| Empat menu kerja Creative | sub-grup Papan Divisi | sub-grup Produksi Creative | Papan Divisi kembali berisi tujuh papan |
| Jadwal Produksi, Antrean SMO & Content Strategist | tombol di halaman Creative | Produksi Creative | Halaman kerja harian tanpa pintu di sidebar |

Nama grup: `Akuisisi` → `Sales & Marketing`, `Tim` → `Tim & Kinerja`, `MEA AI Tools` → `Alat & Referensi`.
Grup `Katalog & Penawaran` dibubarkan; grup `Laporan Klien` baru. Jumlah grup tetap sembilan.

## 4. Yang TIDAK berubah

- **Tidak ada satu pun gerbang akses yang berubah.** Setiap menu yang pindah membawa predikat `access`-nya
  apa adanya. Diverifikasi untuk 35 peran (11 divisi × staff/lead/SPV, plus OD dan Director): himpunan
  halaman yang terlihat sama persis dengan v3, kecuali dua pintu baru.
- Alamat halaman (`href`), prefix entitas, nomor modul, mesin status, katalog notifikasi.
- Tiga pasang halaman yang "mungkin duplikat" (v3 §4) tetap dipertahankan, sesuai keputusan pemilik 2026-09-04.
- Dua alat Ads tetap di grup alat bantu, sesuai keputusan pemilik 2026-09-06.
- `Kinerja Saya` tetap di Beranda: ia termasuk halaman yang paling sering dibuka semua orang, dan grup yang
  terlipat menambah satu klik.

Gerbang dua pintu baru mencerminkan gerbang baca servernya: `dailyops.canReadSchedule` dan
`scs.canReadQueue` (OD/Director, SPV Creative, orang divisi Creative). SPV Account **tidak** termasuk,
berbeda dari papan `/creative`.

## 5. Perilaku rail

Berlaku seperti v3 §5 (accordion satu grup terbuka, kotak cari ⌘K, kedalaman maksimal 2, rail 270px), dengan
tiga perubahan:

1. **Sub-grup berisi satu menu diratakan.** Staff KOL melihat `KOL` langsung di grup Delivery, tanpa lipatan
   `Papan Divisi` berisi satu baris. Yang melihat dua papan atau lebih tetap mendapat lipatannya.
2. **Tiap sub-grup mengingat lipatannya sendiri** di browser. `Papan Divisi` memakai kunci yang sama dengan
   v3, jadi pilihan yang sudah tersimpan tidak hilang.
3. **Menu yang paling spesifik yang tersorot.** Di v3 membuka `Kinerja Sales` ikut menyorot `Sales Workspace`
   karena alamatnya berawalan sama. Di v4 keduanya beda grup, jadi aturan "yang pertama cocok" akan membuka
   grup yang salah; sekarang yang terpanjang menang, untuk sorotan, grup yang terbuka, dan laporan Adopsi.

## 6. Peran → grup yang terlihat (staff)

| Divisi | Grup |
|---|---|
| Sales | Beranda, Sales & Marketing, Klien, Laporan Klien, Tim & Kinerja, Alat & Referensi |
| Marketing | Beranda, Sales & Marketing, Tim & Kinerja, Alat & Referensi |
| Finance | Beranda, Klien (Direktori), Keuangan, Tim & Kinerja, Alat & Referensi |
| Account | Beranda, Klien, Laporan Klien, Delivery, Tim & Kinerja, Alat & Referensi |
| Ads | Beranda, Laporan Klien, Delivery, Tim & Kinerja, Alat & Referensi |
| Creative, KOL, Live Stream, AI Optimizer, Store Operation | Beranda, Delivery, Tim & Kinerja, Alat & Referensi |
| HR | Beranda, Tim & Kinerja, Alat & Referensi, Admin (Karyawan) |

Lead dan SPV melihat grup yang sama dengan menu tambahan di dalamnya (Kinerja Divisi, Tim Lead, Adopsi
Sistem, Rekap Mingguan). SPV Account juga melihat Admin (Template Interview, Akun Vendor). OD dan Director
melihat kesembilannya.

Grup yang membuka satu menu saja kini tinggal dua kasus, keduanya diketahui: **Finance → Klien** (Direktori
Klien) dan **HR → Admin** (Karyawan). Tabel ini hanya ringkasan; sumber kebenarannya tetap Role Mapping dan
gerbang di `nav.ts`.

## 7. Tahap dua (belum dikerjakan)

**Menu peran Creative sesuai peran orangnya.** Tiga menu peran masih tampil untuk semua orang Creative karena
peran (`creative_peran_pic`) adalah data runtime, bukan klaim login. Menampilkan hanya menu peran miliknya
butuh `/me` mengirim peran itu, berikut tesnya. Disetujui pemilik sebagai pekerjaan terpisah.

Badge angka (v3 §5.4) tetap ditunda dengan alasan yang sama: tiap badge butuh endpoint hitungan sendiri.
