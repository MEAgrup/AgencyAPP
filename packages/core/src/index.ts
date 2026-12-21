/**
 * @cdps/core — Shared core engines for CDPS (ported from Go internal/core/)
 *
 * This package exports the following engines (ported incrementally per phase):
 * - money: Commission, allocation (Σ=100%), installment rollup, ROAS math ✅
 * - tz: WIB (UTC+7, no DST) calendar-date bucketing ✅
 * - page: keyset ("cursor") pagination over the house `created_at desc, id
 *   desc` list ordering — opaque cursor, over-fetch-by-one has-more probe,
 *   unbounded when no page is requested so internal aggregations never
 *   silently see one page (P2 §6) ✅
 * - permission: Role matrix predicates (staff/lead/SPV/OD/Director/layered) ✅
 * - bi: house-wide Bahasa Indonesia core messages + [...] invariant helpers ✅
 * - ident: prefix registry + ID format/parse + nextId wrapper (SQL ident_next) ✅
 * - statemachine: lifecycle transitions wrapper (SQL sm_transition) ✅
 * - audit: append-only immutable audit writer + no-secret guard ✅
 * - notification: 15 FROZEN events catalog + emit wrapper (SQL notify_emit) ✅
 * - visibility: M6A §4.1 / Rule 16 two-tier client visibility + FROZEN
 *   hard-internal set (mirrored by a DB CHECK — the two must not diverge) ✅
 * - division: registry divisi (M16) — satu sumber untuk "divisi apa saja yang
 *   ada dan boleh apa", menggantikan sembilan literal duplikat. Dual-home
 *   dengan tabel `division_registry` ✅
 * - plantask: katalog jenis task per divisi untuk baris Plan P-C (satuan
 *   turunan dari jenis, bukan teks bebas) — dijoin ke account.TASK_CATALOG
 *   lewat `jenis` yang sama ✅
 * - planpillar: pemetaan pilar Strategi Section E → baris kerja Plan P-C (M6B
 *   §6 Flow langkah 1). Dual-home dengan cermin manual
 *   `web-internal/src/lib/plan-row-suggest.ts` ✅
 * - baseline: Skor Kondisi Toko dari export TikTok (riset awal, pra-onboarding) ✅
 * - pilarkatalog: katalog aksi pilar Section E (4 pilar × 20 aksi) yang
 *   disajikan editor pilar manual. Bekas `copilot`; mesin aturannya dicabut
 *   bersama pensiunnya AM Co-Pilot (DECISIONS 2026-09-21 PENSIUN-AMTOOLS) ✅
 * - report: laporan performa klien mingguan/bulanan dari export yang sama ✅
 * - skuscreener: MEA SKU Screener (Gelombang 3) — routing SKU (R05), CPC
 *   Maksimum + anti-rule (R06), median toko iteratif (R04), before/after
 *   (R09-R12) ✅
 * - adsscanner: alat kerja skor SKU/bucket/realokasi budget per platform
 *   (`adsscanner.tiktok` — TikTok SKU Triage, DECISIONS.md O67) ✅
 * - reportShopee: sibling report engine untuk Shopee (`cdps.report.shopee.v1`),
 *   Gelombang 2 dari plan konsolidasi alat advertiser ✅
 *
 * All implementations must maintain house-rule compliance (CLAUDE.md §Non-negotiable):
 * - State machines server-side enforced + exact Bahasa Indonesia [...] messages
 * - ID generation only after mandatory validation passes
 * - Derived fields computed (never user-typed) and always recomputable from audit log
 * - Permission checks per role with tests for all levels including layered OD/Director
 * - Money math: round-half-up, div-by-zero → "—", IDR format Rp. X.XXX.XXX,00
 *
 * Reference: SUPABASE_MIGRATION_PLAN.md §3 + TECH_APPENDIX §B (pemetaan engine).
 */

export * as money from './money';
export * as page from './page';
export * as tz from './tz';
export * as permission from './permission';
export * as bi from './bi';
export * as ident from './ident';
export * as statemachine from './statemachine';
export * as audit from './audit';
export * as notification from './notification';
export * as visibility from './visibility';
export * as division from './division';
export * as plantask from './plantask';
export * as planpillar from './planpillar';
export * as interview from './interview';
export * as baseline from './baseline';
export * as pilarkatalog from './pilarkatalog';
export * as report from './report';
export * as skuscreener from './skuscreener';
export * as adsscanner from './adsscanner';
export * as reportShopee from './report/shopee';
// G4-02 — satuan bertipe: kategori pengukuran (rupiah/persen/hitungan/jam/
// hari/views/rasio) untuk plan_row.kuota/strategi_resource.jumlah + satu
// formatter (Rule 27-28), reuse pdt_satuan_t (G1-01).
export * as satuan from './satuan';
// Gelombang C — pemilih "klien terbaik" untuk halaman Showcase (gerbang C-2/C-4).
export * as showcase from './showcase';
// Gelombang D — mesin accrual: kapan sebuah rupiah masuk ke bulan mana
// (ketokan D-1 hangus · D-2 hold menjeda · D-KOM penanda pengakuan; nilainya
// BRUTO, PPN tidak pernah disentuh mesin ini — D-4).
export * as accrual from './accrual';
// M18 — kosakata Store Operation (request_type / jenis_gambar / state mesin
// `store_ops_sku` + penanda sisi penulis). Dual-home dengan CHECK constraint di
// `store_ops_skus`, dijaga `packages/db/src/storeops.registry.test.ts`.
export * as storeops from './storeops';
// M19 — kosakata Creative Daily Ops (task_type slot, alasan ketidaktersediaan,
// registry studio + helper tumpang-tindih waktu). Dual-home dengan CHECK
// constraint `prod_slots`/`pic_unavailability` dan tabel `studios`, dijaga
// `packages/db/src/dailyops.registry.test.ts`. NOL nama state: modul ini nol
// mesin status dengan sengaja (PRD Rule 1/D1).
export * as dailyops from './dailyops';
// CR-12 — aset dokumen laporan yang ditempel (CSS, ikon, Chart.js, boot Print).
// Diekspor supaya tes di luar `packages/core` bisa memeriksa isinya.
export * as docassets from './docassets';
// G1-02 — registry modul parser PDT (Pusat Data Toko): 25 tanda tangan kolom
// (menyatukan baseline/report/report.shopee/adsscanner.tiktok detect.ts +
// modul baru) + pencocok generik `detectPdtModule` (Rule 6/7). Cermin
// `pdt_parser_modul`/`pdt_kolom_alias`, dijaga `packages/db/src/pdt.registry.test.ts`.
export * as pdt from './pdt';
// Product Exchange M3-B — gerbang admisi empat lapis (mesin murni, nol I/O).
// Lihat packages/domain/src/productexchange-m3.ts untuk pembaca DB + penulis
// px_sku_volume/px_sku_eligibility yang memanggil mesin ini.
export * as px from './px';
// M21 Tugas Grok Bot — skema 3 tool MCP, validasi argumen, konfigurasi
// GROKBOT_*, jendela sweeper WIB, payload webhook (murni, nol I/O).
export * as grokbot from './grokbot-tools';
// M22 — Brand Deck (Brand Analysis & Roadmap 90 Hari): mesin murni perakit
// payload `cdps.branddeck.v1` + rumus + QC-1..16 + narasi revisi 0 +
// `proyeksiKlien`. PRD `docs/prd/CDPS_Module22_Brand_Deck.md`.
export * as branddeck from './branddeck';

// M23 Master Deck AM — deck 16:9 "3 in 1" (Onboarding/Weekly/Monthly) berbentuk
// deck acuan tim Client Operation: dokumen `cdps.masterdeck.v1` yang seluruh
// teksnya bisa disunting, pengisi dari Laporan PDT + Strategi, penyaji HTML.
export * as masterdeck from './masterdeck';
// Draft Kontrak (SPK) Otomatis (Yohan 2026-12-15): generator isi dari template
// `docs/legal/templates/` (dibaca pemanggil saat runtime), terbilang, nomor SPK,
// penulis .docx murni. Keputusan `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`.
export * as kontrak from './kontrak';
