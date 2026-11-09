-- CDPS — M21 Tugas Grok Bot: jalur PENGOSONGAN ISI (retensi) — MATI BAWAAN.
--
-- Keputusan pemilik 2026-11-09 (jawaban §G no. 5, docs/decisions/2026-11-09-
-- grokbot-jawaban-pemilik.md): TIDAK ada penghapusan otomatis — semua isi
-- disimpan sampai pemilik memutuskan jumlah harinya. Jalur khusus boleh
-- disiapkan, tetapi:
--   * MATI: tanpa cron, tanpa endpoint, tanpa pemanggil di kode aplikasi;
--   * HANYA ADMIN DB: EXECUTE dicabut dari public, anon, authenticated, DAN
--     service_role — aplikasi (service-role) pun tidak bisa memanggilnya;
--   * TERCATAT: satu baris audit_log per tugas yang dikosongkan.
--
-- Cara kerja: yang dikosongkan hanya ISI (`grok_messages.isi`,
-- `grok_results.markdown`/`ringkasan`) milik tugas TERMINAL; baris, urutan,
-- metadata, dan audit_log tetap. Trigger `forbid_mutation` TIDAK diubah dan
-- TIDAK dilepas: fungsi ini menonaktifkan trigger UPDATE dua tabel itu hanya di
-- dalam transaksinya sendiri (DDL Postgres transaksional — gagal di tengah =
-- trigger kembali seperti semula), lalu menyalakannya lagi sebelum selesai.
--
-- Tiga kunci sebelum fungsi mau bekerja:
--   1. GUC sesi `cdps.grok_retensi_aktif = 'on'` (SET LOCAL di transaksi admin);
--   2. frasa konfirmasi persis 'KOSONGKAN ISI GROK';
--   3. aktor (employee_id admin) wajib diisi — masuk ke audit_log.
--
-- Contoh (HANYA setelah pemilik menetapkan jumlah hari; jangan dijalankan
-- sebelum itu):
--   BEGIN;
--   SET LOCAL cdps.grok_retensi_aktif = 'on';
--   SELECT grok_kosongkan_isi(now() - interval '<N> days', '<EMPLOYEE_ID_ADMIN>',
--                             'KOSONGKAN ISI GROK');
--   COMMIT;

CREATE OR REPLACE FUNCTION public.grok_kosongkan_isi(
    p_sebelum    timestamptz,
    p_actor      varchar,
    p_konfirmasi text,
    p_task_id    varchar DEFAULT NULL)   -- NULL = semua tugas terminal sebelum p_sebelum
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    c_isi constant text := '[dihapus — retensi]';
    v_task record;
    v_pesan integer;
    v_hasil integer;
    v_n integer := 0;
BEGIN
    IF current_setting('cdps.grok_retensi_aktif', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'grok_kosongkan_isi MATI: retensi belum diputuskan pemilik (set cdps.grok_retensi_aktif=on di transaksi admin)';
    END IF;
    IF p_konfirmasi IS DISTINCT FROM 'KOSONGKAN ISI GROK' THEN
        RAISE EXCEPTION 'grok_kosongkan_isi: frasa konfirmasi salah';
    END IF;
    IF p_actor IS NULL OR btrim(p_actor) = '' THEN
        RAISE EXCEPTION 'grok_kosongkan_isi: aktor wajib diisi (masuk audit_log)';
    END IF;
    IF p_sebelum IS NULL OR p_sebelum > now() THEN
        RAISE EXCEPTION 'grok_kosongkan_isi: batas waktu wajib diisi dan tidak boleh di masa depan';
    END IF;

    ALTER TABLE public.grok_messages DISABLE TRIGGER trg_grok_messages_no_update;
    ALTER TABLE public.grok_results  DISABLE TRIGGER trg_grok_results_no_update;

    FOR v_task IN
        SELECT t.id, t.status
          FROM public.grok_tasks t
         WHERE t.status IN ('[Selesai]', '[Dibatalkan]')
           AND coalesce(t.selesai_pada, t.dibatalkan_pada) <= p_sebelum
           AND (p_task_id IS NULL OR t.id = p_task_id)
         ORDER BY t.id
    LOOP
        UPDATE public.grok_messages SET isi = c_isi
         WHERE task_id = v_task.id AND isi <> c_isi;
        GET DIAGNOSTICS v_pesan = ROW_COUNT;
        UPDATE public.grok_results SET markdown = c_isi, ringkasan = ''
         WHERE task_id = v_task.id AND markdown <> c_isi;
        GET DIAGNOSTICS v_hasil = ROW_COUNT;
        IF v_pesan + v_hasil > 0 THEN
            INSERT INTO public.audit_log
                (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
            VALUES ('grok_task', v_task.id, p_actor, 'grok.retensi_kosongkan', NULL,
                    jsonb_build_object('status', v_task.status, 'pesan_dikosongkan', v_pesan,
                                       'hasil_dikosongkan', v_hasil, 'batas', p_sebelum),
                    p_actor);
            v_n := v_n + 1;
        END IF;
    END LOOP;

    ALTER TABLE public.grok_messages ENABLE TRIGGER trg_grok_messages_no_update;
    ALTER TABLE public.grok_results  ENABLE TRIGGER trg_grok_results_no_update;
    RETURN v_n;
END;
$$;

-- Hanya admin DB (pemilik fungsi / superuser). Supabase memasang hibah
-- EKSPLISIT per-role lewat default privileges, jadi setiap role disebut.
REVOKE EXECUTE ON FUNCTION public.grok_kosongkan_isi(timestamptz, varchar, text, varchar)
    FROM public, anon, authenticated, service_role;

COMMENT ON FUNCTION public.grok_kosongkan_isi(timestamptz, varchar, text, varchar) IS
    'M21 retensi — MATI BAWAAN. Hanya admin DB; butuh SET LOCAL cdps.grok_retensi_aktif=on + frasa konfirmasi. Mengosongkan isi pesan/hasil tugas terminal, mencatat audit_log. Keputusan pemilik 2026-11-09.';
