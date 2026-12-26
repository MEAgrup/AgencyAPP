<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K16 — Channel deck dipetakan dari `client_platforms`: `shopee` dan `tiktok` (= TikTok Shop dan Tokopedia).** Channel `tiktok` = `client_platform` TikTok, dengan `kpi` (`kanal='tiktok'`) dan blok `tokopedia` (`kanal='tokopedia'`). Target channel `tiktok` = Σ `strategi_target` channel `TikTok Shop` + `Tokopedia`. Kuota dan anggaran per channel diambil dari `strategi_resource.channel` dengan pemetaan yang sama. `docs/prd/CDPS_Module22_Brand_Deck.md` §2.2. | Strategi memakai nama channel (`Shopee`, `TikTok Shop`, `Tokopedia`), PDT memakai `client_platforms` dengan Tokopedia sebagai kanal di dalam platform TikTok. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
