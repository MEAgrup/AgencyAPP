-- ============================================================================
-- PDT — retensi paket mentah batch `ditolak` disamakan 120 hari (2026-12-11)
-- Keputusan: docs/decisions/2026-12-11-pdt-identitas-tiktok-non-blocking.md §4
--
-- Kode baru (`commitUploadBatch`) sudah menulis 120 hari untuk batch `ditolak`.
-- Migrasi ini MEMPERPANJANG batch `ditolak` lama (dulu 30 hari) yang paketnya
-- BELUM dipurge, supaya masih bisa diproses ulang (reparse) setelah perbaikan
-- pengaman identitas TikTok. Rule 45: retensi hanya diperpanjang, TIDAK PERNAH
-- diperpendek — `greatest(...)` menjaga itu. `retensi_alasan` tetap 'ditolak'.
-- ============================================================================

UPDATE pdt_upload_batch
   SET retensi_sampai = greatest(retensi_sampai, ((dibuat_pada AT TIME ZONE 'Asia/Jakarta')::date + 120))
 WHERE status = 'ditolak'
   AND raw_dihapus_pada IS NULL;
