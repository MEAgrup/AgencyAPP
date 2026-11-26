<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K3 — Deck mode klien menampilkan target stretch saja; floor kontrak hanya di mode internal.** `strategi_target.nilai_stretch` adalah satu-satunya target di mode klien. `nilai_floor` (D-1) diberi `vis='internal'` keras. `docs/prd/CDPS_Module22_Brand_Deck.md` §2.6.3. | Sampel hanya punya satu kolom "Target". Floor adalah komitmen kontrak; dua angka mengundang klien menagih yang lebih tinggi sambil menganggap yang lebih rendah sebagai janji. **Berbeda dari** Blok Target `/s/{token}` hari ini yang menampilkan `floor → stretch` (`packages/domain/src/strategi.ts:6445-6453`); perbedaan ini disengaja dan hanya berlaku untuk deck. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
