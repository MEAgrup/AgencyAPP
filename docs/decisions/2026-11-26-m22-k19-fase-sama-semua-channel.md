<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K19 — v1 memakai fase `strategi_fase` yang sama untuk semua channel; nama fase per channel dapat disunting sebagai narasi.** Aksi per fase diambil per channel dari `plan_row` periode itu, dilengkapi `strategi_pillar` channel itu (status usulan). Slot narasi `B3.<channel>.fase<n>.nama` boleh menimpa nama fase. Tidak ada kolom `channel` baru di `strategi_fase`. `docs/prd/CDPS_Module22_Brand_Deck.md` §2.2, §2.5 B3. | Menghindari perubahan skema Strategi; sampel yang punya fase berbeda per channel tetap dapat direproduksi lewat nama fase per channel. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
