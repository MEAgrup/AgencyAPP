<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K5 — Ambang status 95%/80% dan pertumbuhan skenario dasar 10% disetujui sebagai bawaan, disimpan sebagai konfigurasi berversi.** Tabel `brand_deck_konfig` append-only, versi berlaku = versi terbesar, dipaku ke tiap kiriman (`konfig_versi`). Seed v1: `status_aman` 0,95; `status_berisiko` 0,80; `pertumbuhan_dasar` 0,10; ditambah ambang lain di `docs/prd/CDPS_Module22_Brand_Deck.md` §5. | Fixture sampel lolos dengan nilai ini (proyeksi November 83,9% = berisiko). Menyimpan versi di tiap kiriman membuat status deck lama tetap bisa dihitung ulang walau ambang berubah. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
