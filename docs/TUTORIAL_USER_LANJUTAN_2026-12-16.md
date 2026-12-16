# Tutorial User CDPS — Lanjutan 16 Des 2026

> Bahan untuk ditambahkan ke Google Doc "Tutorial & Changelog CDPS (Agency App) MEA"
> (append, bukan menimpa). Ditulis dari kode PR *Link hasil pengerjaan saat Submit Brief-as-task*.
> Keputusan: `docs/decisions/2026-12-16-link-hasil-brief-task.md`.

---

## Changelog — Update 16 Des 2026

| Perubahan | Pelapor | Role terdampak | Status |
|---|---|---|---|
| Field **Link hasil pengerjaan** di samping tombol **Submit** pada Detail Brief (`/tasks/BRF-...`) | Meryntan (Lead AI Optimizer), 15 Des | Staff & Lead semua divisi yang mengerjakan Brief lewat Task Execution | Menunggu review |
| Link **wajib** untuk Brief **semua divisi eksekusi** (Creative, Ads, KOL, Live Stream, AI Optimizer, Store Operation) — keputusan Yohan 16 Des | Meryntan, 15 Des | Semua divisi eksekusi | Menunggu review |
| **Hasil Pengerjaan → Lihat Hasil** tampil di Detail Brief dan di halaman review AM | Meryntan, 15 Des | Lead divisi, AM, Head of Account | Menunggu review |

---

## 1. Staff divisi eksekusi: Mulai Kerjakan → isi Link hasil pengerjaan → Submit

1. Buka **Task Execution**, lalu klik Brief Anda (alamatnya `/tasks/BRF-...`).
2. Di kartu **Aksi Eksekusi**, klik **Mulai Kerjakan**. Status berubah jadi `[In Progress]`.
3. Kerjakan task-nya. Simpan hasilnya di tempat yang bisa dibuka Lead dan AM (mis. Google Drive / Google Docs / Sheets, dengan akses "siapa pun yang memiliki link").
4. Kembali ke Detail Brief. Di kartu **Aksi Eksekusi** sekarang ada kolom **Link hasil pengerjaan (wajib)**. Tempel link-nya, diawali `https://`.
5. Klik **Submit**. Status berubah jadi `[Submitted]` dan link tersimpan di Brief.

Kalau kolom dikosongkan, Submit ditolak dengan pesan **`[link output wajib diisi sebelum submit]`** dan status tetap `[In Progress]`.

## 2. Diminta revisi oleh AM

1. Status Brief menjadi `[Revision Requested]`. Klik **Kerjakan Ulang (Rework)** → status kembali `[In Progress]`.
2. Perbaiki hasilnya. Boleh pakai link yang sama atau link baru.
3. Isi lagi **Link hasil pengerjaan**, lalu **Submit**. Link baru **menggantikan** link lama. Link baru terkunci setelah Brief `[Approved]`.

## 3. Berlaku untuk semua divisi eksekusi

Kolom **Link hasil pengerjaan (wajib)** muncul untuk Brief divisi Creative, Ads, KOL, Live Stream, AI Optimizer, dan Store Operation (keputusan Yohan 16 Des 2026). Tanpa link, Submit ditolak.

## 4. Lead divisi & AM: memeriksa hasil

- **Detail Brief** (`/tasks/BRF-...`): kartu ringkasan punya baris **Hasil Pengerjaan** dengan tautan **Lihat Hasil**.
- **Halaman review AM** (Account › Brief › detail): baris **Hasil Pengerjaan** di ringkasan, dan di kartu **Review Brief (AM)** tepat di atas tombol **Setujui / Minta Revisi**. Buka link-nya dulu sebelum menyetujui.
- `—` artinya belum ada link (Brief yang disubmit sebelum fitur ini ada).

> Link hasil **tidak** tampil di Portal Klien.


---

# Bagian B — Notifikasi lonceng ke PIC saat Tetapkan PIC

> Bahan untuk ditambahkan ke Google Doc "Tutorial & Changelog CDPS (Agency App) MEA"
> (append, bukan menimpa). Ditulis dari kode PR *notifikasi lonceng ke PIC saat Tetapkan PIC*.
> Keputusan: `docs/decisions/2026-12-16-notifikasi-pic-task-ditetapkan.md`.

---

## Changelog — Update 16 Des 2026

| Perubahan | Pelapor | Role terdampak | Status |
|---|---|---|---|
| Staff mendapat **notifikasi lonceng** saat ditetapkan/diganti sebagai PIC lewat **Kelola Task › Tetapkan PIC** (Brief maupun Aset) | Meryntan (Lead AI Optimizer), 15 Des | Staff semua divisi eksekusi, Lead/SPV | Menunggu review |

---

## 1. Staff: tahu ada task baru dari lonceng

Saat Lead menetapkan Anda sebagai PIC, lonceng kanan atas menampilkan notifikasi; klik untuk membuka task.

- Judul notifikasi: **Anda ditetapkan sebagai PIC task**.
- Baris kedua berisi **ID Brief/Aset · nama toko klien · judul brief**, contoh: `BRF-202612-0001 · Toko Alpha · Video Promo 12.12`.
- Klik notifikasi → halaman **Detail Task** (`/tasks/{ID}`), tempat Anda menekan **Mulai Kerjakan**.
- Angka merah di lonceng = jumlah notifikasi yang belum dibaca. Tandai dibaca di halaman **Notifikasi**.

## 2. Lead/SPV: yang perlu diketahui

- Notifikasi terkirim otomatis setiap **Tetapkan PIC** atau **Ganti PIC**, hanya ke **PIC baru**. Lead tidak perlu mengabari manual lagi.
- Menetapkan PIC yang **sama** dua kali tidak mengirim notifikasi kedua.
- PIC lama yang diganti **tidak** mendapat notifikasi.
- Bila penetapan ditolak (misalnya karyawan bukan staff aktif divisi tujuan), tidak ada notifikasi yang terkirim.

## 3. Yang belum dinotifikasi

- Staff yang **mengambil sendiri** Brief tanpa PIC (Mulai Kerjakan) tidak mendapat notifikasi, karena dialah yang menekan tombolnya.
- PIC Brief KOL yang terisi otomatis dari Coordinator booking belum dinotifikasi. Ini kandidat perbaikan berikutnya.
