-- CDPS — M0 §6 Closing Form: kolom **Catatan** (permintaan Cena, Sales, 2026-11-23).
--
-- Sales menulis catatan wajib saat Submit Closing; catatan itu ikut ke Client
-- Record dan tampil di kartu "Identitas & Baseline" supaya tim operasional
-- (Account, Creative, Ads, …) membaca konteks deal langsung dari Sales.
--
-- KENAPA KOLOM BARU DI `clients`:
--   * Tidak ada kolom catatan bebas di `clients` maupun `qualified_forms` yang
--     bisa dipakai ulang tanpa mengubah maknanya.
--   * Catatan lahir bersama Client Record di transaksi `sales.close` yang sama,
--     dan dibaca oleh `sales.getClient` — tempat alaminya baris klien itu sendiri
--     (RLS `clients_select` yang sudah ada otomatis berlaku: siapa yang boleh
--     melihat klien, boleh membaca catatannya; tidak ada policy baru).
--
-- NULLABLE DENGAN SENGAJA: klien yang lahir sebelum aturan ini tidak punya
-- catatan, dan mengarang isi untuk mereka berarti memalsukan input Sales.
-- WAJIB-nya ditegakkan di domain (`sales.close` → `normalizeCatatanClosing`:
-- kosong/spasi ⇒ `[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]`,
-- tidak ada CLI/TRX yang lahir). Batas panjang dijaga di DB juga, supaya jalur
-- lain mana pun tidak bisa menyelipkan teks raksasa.
--
-- Nilai tercatat di audit `closing` (`after_json.catatan_closing`), jadi riwayat
-- tetap utuh walau kolom ini kelak dikoreksi lewat jalur lain.

ALTER TABLE public.clients
    ADD COLUMN catatan_closing text NULL;

ALTER TABLE public.clients
    ADD CONSTRAINT ck_clients_catatan_closing_len
    CHECK (catatan_closing IS NULL OR char_length(catatan_closing) <= 2000);

COMMENT ON COLUMN public.clients.catatan_closing IS
  'Catatan Sales dari Closing Form (M0 §6, wajib sejak 2026-11-27 — ditegakkan di sales.close). NULL = klien lahir sebelum aturan ini. Tampil di Client Record › Identitas & Baseline.';
