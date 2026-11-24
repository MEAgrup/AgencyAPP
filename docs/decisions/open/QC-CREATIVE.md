<!-- Pertanyaan terbuka paket "Workflow QC Creative & Penugasan per Tahap" (2026-11-24). -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| QC-1 (Q1) | 🟡 **Leader masih boleh QC aset sesudah dipindah ke SMO?** Boy: "dipindahkan"; dibangun dengan **default**: SMO pemilik antrean, Leader & Director tetap bisa sebagai cadangan (cuti/kosong). Membalik = hapus cabang `permission.isLead` di `creative.canQcAksi` (smo_*), nol migrasi. | Yohan / Boy | Tidak |
| QC-2 (Q2) | 🟡 **AM masih boleh "Loloskan QC" ([Submitted]→[In Review])?** Dibangun dengan **default: dicabut** (QC internal milik Creative). Director tetap. Mengembalikan = tambah cabang AM di `canQcAksi('smo_lolos')`. | Yohan / OD | Tidak |
| QC-3 (Q6) | 🟡 **Revisi dari Store Ops dihitung Revision Count?** Default: **ya** (lewat pintu `[In Review]`, ukuran revisi pihak klien/AM). Revisi SMO tidak. Membalik butuh menurunkan count dari `asset_qc_langkah` alih-alih `audit_log` — keputusan baru. | Yohan / OD | Tidak |
| QC-4 (Q7) | 🟡 **Notes opsional (Boy) vs wajib (OD/PRD M7 §6 Rule 1)?** Default: opsional saat lolos/teruskan, **wajib saat Revisi** (CHECK di DB). | Yohan | Tidak |
| QC-5 (Q9) | 🟡 **SMO vs Content Strategist satu jabatan HRIS.** Default: tabel `creative_peran_pic`, seed keduanya untuk jabatan gabungan; Leader bisa mempersempit di `/creative/peran`. Karyawan tanpa baris memakai peran bawaan jabatan (pola nama jabatan `SOCIAL MEDIA` / `CONTENT STRATEGIST` / `CONTENT CREATOR`/`VIDEOGRAPHER`). Bila HRIS mengganti nama jabatan, peran bawaan ikut berubah — Leader cukup mencentang manual. | Yohan / HR | Tidak |
| QC-6 (Q10) | 🟡 **Script juga diteruskan ke Store Ops?** PR-B **tidak** mengerjakannya: script = QC Content Strategist → Approval AM, tanpa Store Ops (keputusan `2026-11-24-creative-tahap-tugas.md` butir 9). Bila diperlukan, menyusul sebagai posisi tambahan di `[Menunggu Approval AM]`. | Yohan / OD | Tidak |
