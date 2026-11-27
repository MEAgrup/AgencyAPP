-- CDPS — Kelola Klien LANGKAH 1 (Riset Awal): kolom **Link Riset Awal**
-- (permintaan Yulianti, Head of Account, 2026-11-24/25).
--
-- AM/CRO menyertakan URL dokumen riset awalnya (Google Drive/Docs/Sheets dsb.)
-- saat menekan "Submit riset awal". Link itu tampil di Client Record ›
-- Identitas & Baseline (bisa diklik, buka tab baru).
--
-- KENAPA DI `interview_riset_awal`, BUKAN TABEL BARU / BUKAN `clients`:
--   * Tabel ini SUDAH satu baris per langkah Riset Awal (PK = interview_id) —
--     link adalah satu atribut dari langkah itu, sama seperti jangkar submitnya.
--   * RLS `interview_riset_awal_sel` yang ada (OD/Director, Account lead, AM
--     pemilik) otomatis menentukan siapa yang boleh membacanya — tidak ada policy
--     baru. Menaruhnya di `clients` akan membuka link ke semua pembaca klien
--     (Sales, Finance, …) tanpa keputusan yang mengizinkannya.
--
-- OPSIONAL (NULL): permintaan tidak mewajibkan link, dan riset awal yang sudah
-- disubmit sebelum kolom ini ada tidak punya link.
--
-- Trigger `trg_riset_awal_jangkar` TIDAK diubah: ia hanya membekukan jangkar
-- waktu/status, dan link ditulis di UPDATE yang sama dengan jangkar submit.
--
-- Bentuk dijaga di DB juga (http/https, ≤2048) supaya jalur lain mana pun tidak
-- bisa menyimpan `javascript:` atau teks bebas yang lalu dirender sebagai <a>.

ALTER TABLE public.interview_riset_awal
    ADD COLUMN link_riset_awal varchar(2048) NULL;

ALTER TABLE public.interview_riset_awal
    ADD CONSTRAINT ck_riset_awal_link_http
    CHECK (link_riset_awal IS NULL OR link_riset_awal ~* '^https?://[^[:space:]]+$');

COMMENT ON COLUMN public.interview_riset_awal.link_riset_awal IS
  'Link dokumen Riset Awal (opsional, http/https) — diisi AM/CRO saat Submit riset awal (2026-11-27). Tampil di Client Record › Identitas & Baseline; dibaca di bawah RLS interview_riset_awal_sel.';
