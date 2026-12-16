-- ============================================================================
-- Sales Head untuk Draft Kontrak (SPK) Otomatis — 2026-12-15
--
-- BUKAN migrasi. Migrasi 20270101110000 sengaja TIDAK mengisi
-- `kontrak_pengaturan` (tidak ada data produksi di migrasi).
--
-- Keputusan pemilik 15 Des 2026 20:01 WIB: "Sales head memang cena".
-- Sales Head = satu-satunya yang boleh memfinalkan draft kontrak
-- ([Direview] → [Final]); KUNING tetap butuh persetujuan Director lebih dulu,
-- MERAH tetap ditolak. Sales Head dikenali lewat employee id di tabel ini —
-- BUKAN lewat level/role/layered role. Skrip ini TIDAK mengubah data
-- karyawan, layered role, atau status siapa pun.
--
-- Karyawan: employee_id 2101180004 (Cena), divisi Sales.
-- Bila karyawan ini dinonaktifkan (HRIS), Final terkunci sampai konfigurasi
-- diganti; penerima notifikasi `m0.kontrak.perlu_review` jatuh ke Director.
--
-- Pemeriksa di bawah menampilkan karyawan yang dirujuk: pastikan ADA,
-- status_aktif = true, dan divisinya Sales SEBELUM mengganti ROLLBACK ke
-- COMMIT. JANGAN dijalankan di produksi tanpa ACC.
-- ============================================================================

BEGIN;

INSERT INTO kontrak_pengaturan (kunci, nilai, created_by, updated_by)
VALUES ('sales_head_employee_id', '2101180004', 'SKRIP-SALES-HEAD-2026-12-15', 'SKRIP-SALES-HEAD-2026-12-15')
ON CONFLICT (kunci) DO UPDATE
   SET nilai = EXCLUDED.nilai,
       updated_by = EXCLUDED.updated_by,
       updated_at = now();

-- Pemeriksa: konfigurasi yang berlaku + karyawan yang dirujuk.
SELECT k.kunci,
       k.nilai               AS employee_id,
       e.nama,
       e.divisi,
       e.status_aktif,
       CASE WHEN e.employee_id IS NULL THEN 'TIDAK COCOK: karyawan tidak ada'
            WHEN NOT e.status_aktif    THEN 'TIDAK COCOK: karyawan nonaktif'
            ELSE 'OK' END     AS hasil
  FROM kontrak_pengaturan k
  LEFT JOIN employees e ON e.employee_id = k.nilai
 WHERE k.kunci = 'sales_head_employee_id';

-- COMMIT;   -- ← aktifkan hanya setelah ACC pemilik dan hasil SELECT di atas "OK"
ROLLBACK;
