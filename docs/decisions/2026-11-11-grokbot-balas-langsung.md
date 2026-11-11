# 2026-11-11 — M21 Tugas Grok Bot: balasan pengguna langsung terkirim (satu langkah)

**Disetujui:** Yohan Agustian (pemilik), 2026-11-11, lewat Engineer Bot ("Revisi
dari Yohan untuk fitur Tugas Grok Bot") setelah trial GBT-202611-0001: Bot
bertanya, Yohan membalas di halaman tugas, balasan hanya tersimpan sebagai draft
dan Bot tidak terpanggil karena tombol "Kirim feedback" tidak ditekan.

**Mengubah:** PRD M21 §2 Rule 1(b), Rule 2, Rule 3; §5 baris edge 4/7/9 (pemicu);
§6 panel detail; §8 tabel route (route baru `…/balas`).

## Keputusan

| # | Keputusan |
|---|---|
| 1 | Satu kotak **"Balas ke Grok Bot"** menggantikan pasangan "Simpan catatan" + "Kirim feedback". Di `[Menunggu User]` / `[Hasil Siap]` / `[Gagal]` balasan **langsung** menjadi satu batch feedback + satu run (edge 4 / 7 / 9) + dispatch setelah commit — satu klik, satu transaksi. Draft yang masih tertunda ikut di batch yang sama (urutan: draft lama dulu, balasan terakhir). |
| 2 | Route baru `POST /api/v1/grok-tasks/{id}/balas` `{ isi, client_key }` (domain `grokbot.balas`). Route lama (`drafts`, `kirim-feedback`) **tetap** ada. |
| 3 | **Anti double-submit:** `client_key` per balasan (FE: `crypto.randomUUID`, diganti hanya setelah sukses) disimpan sebagai `grok_messages.client_message_id = 'u:<key>'` — memakai UNIQUE `uq_grok_messages_cmid` yang sudah ada. Kunci sama ⇒ jawaban sama (`duplikat: true`), tanpa batch/run/webhook kedua. Kunci yang sama dari orang lain ⇒ ditolak. FE juga menonaktifkan tombol selama mengirim. Batas 1 run aktif (partial UNIQUE) dan batas dispatch per jam (`claimAndDispatch`) **tidak berubah**. |
| 4 | Di `[Antre]` / `[Diproses]` / `[Revisi]` (Bot bekerja) balasan disimpan sebagai **catatan** dan UI menyatakannya terang-terangan. Ulangan isi identik dari penulis yang sama tidak menggandakan catatan. |
| 5 | **Kirim otomatis saat Bot bertanya:** bila Bot mengakhiri run dengan `pertanyaan`/`kendala` (edge 3) dan ada catatan tertunda, catatan itu langsung dikirim sebagai batch berikutnya dalam transaksi yang sama (edge 4, aktor `SISTEM`, pesan sistem "N catatan tertunda dikirim otomatis", audit `otomatis: true`); route MCP men-dispatch karena slot dilepas. Notifikasi pertanyaan tetap dikirim. |
| 6 | **TIDAK** dikirim otomatis saat Bot menyerahkan hasil (`[Hasil Siap]`) atau gagal (`[Gagal]`). Alasan: (a) Hasil Siap — kirim otomatis = revisi otomatis: memblokir "Terima hasil" dan memakai satu run untuk catatan yang mungkin sudah terjawab oleh hasilnya; (b) Gagal — coba ulang otomatis bisa berputar terus bila penyebabnya (mis. webhook 401/403) belum diperbaiki. Di kedua status catatan tetap tampil dengan tombol satu klik "Kirim N catatan tertunda sekarang" / "Coba ulang + kirim", dan ikut terkirim pada balasan berikutnya. |
| 7 | Tanpa migrasi DB. Draft lama yang sudah ada (mis. GBT-202611-0001) **tidak dihapus**: tetap tampil sebagai "Catatan menunggu dikirim" dan ikut terkirim pada balasan berikutnya atau lewat tombol kirim-tertunda; isinya pindah utuh ke `grok_messages` (immutable). |

## Risiko yang diterima

- Kirim otomatis saat Bot bertanya bisa membuat Bot menerima catatan yang belum
  menjawab pertanyaannya; Bot lalu bertanya lagi (satu run tambahan). Dipilih
  karena tujuan pemilik: Bot jangan sampai menunggu catatan yang sudah ditulis.
