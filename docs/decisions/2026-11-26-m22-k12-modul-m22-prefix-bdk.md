<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K12 — Nomor modul M22 "Brand Deck"; prefix `ident_next` baru `BDK` untuk `brand_deck`.** Kiriman, narasi, isian, publikasi, dan konfigurasi memakai `bigint identity` atau `int` tanpa prefix (preseden `pdt_laporan_kiriman`, `docs/DATA_MODEL.md`). Gerbang `entity_prefix` 47 → 48 di CI dan `scripts/db-rebuild.sh` dalam satu commit. `docs/prd/CDPS_Module22_Brand_Deck.md` §6.3. | M22 belum dipakai di repo (diverifikasi Fase 0). Hanya entitas yang dirujuk manusia (deck per klien) yang perlu ID baca-manusia. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
