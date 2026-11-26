<!-- Decided -->

| Date | Decision | Reason / trade-off | Approved by |
|---|---|---|---|
| 2026-11-26 | **M22-K11 — Brand Deck menanam Instrument Serif dan Inter sebagai woff2 base64; tetap nol permintaan internet.** Font ditanam di stylesheet deck (`packages/core/src/branddeck/fonts.ts`, GENERATED, sha256 dikunci). Atribusi SIL OFL 1.1 dirender di kaki slide C2. Stylesheet deck terpisah dari `DOC_CSS`. `docs/prd/CDPS_Module22_Brand_Deck.md` §2.11.4. | Template mewajibkan kedua font. CR-12 (`2026-09-05-cr-12-selesai.md`) mewajibkan nol permintaan internet dan memilih font sistem untuk dokumen **laporan**. Penanaman memenuhi prinsip CR-12; pilihan font sistem CR-12 tetap berlaku untuk laporan PDT. Ongkos: ±150–300 KB per dokumen. | Yohan (pemilik), 2026-11-26 — "Setuju semua rekomendasi K1–K19" atas `docs/brand-deck/AUDIT_FASE0.md` §7 |
