-- ============================================================================
-- SALES ADMIN — hibah layered `sales_admin` kepada SATU orang.
--
-- Feedback email 2026-11-18 (Sales Admin, employee_id 2304260271). Kapabilitas
-- dan batasnya didefinisikan migrasi SEBELUMNYA
-- (`20261230010000_sales_admin_capability.sql`); berkas ini HANYA hibahnya,
-- dipisah supaya bisa diterapkan paling akhir dan dicabut sendiri:
--
--   UPDATE public.employee_layered_roles SET enabled = false
--    WHERE employee_id = '2304260271' AND role = 'sales_admin';
--
-- (`trg_sync_claims_layered` merambatkan hibah/pencabutan ke klaim JWT; token
-- yang sudah terbit berlaku sampai refresh berikutnya.)
--
-- Dijaga `WHERE EXISTS`: lingkungan tanpa karyawan itu (CI, DB lokal yang
-- dibangun ulang dari migrasi) mendapat NOL baris, bukan pelanggaran FK
-- `fk_layered_employee`. `ON CONFLICT` membuatnya idempoten.
-- ============================================================================

INSERT INTO public.employee_layered_roles (employee_id, role, enabled, created_by)
SELECT '2304260271', 'sales_admin', true, 'FEEDBACK-2026-11-18'
 WHERE EXISTS (SELECT 1 FROM public.employees WHERE employee_id = '2304260271')
ON CONFLICT (employee_id, role) DO UPDATE SET enabled = true;
