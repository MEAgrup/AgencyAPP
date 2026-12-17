-- LSEB-48 — Riset Awal & Strategi WAJIB untuk layanan inti, sisanya Tanpa Plan
-- (keputusan pemilik Yohan, 2026-12-17; docs/decisions/2026-12-17-wajib-riset-awal-strg-dan-override.md).
--
-- ⚠️ JANGAN diterapkan ke produksi tanpa instruksi eksplisit pemilik.
--
-- Tiga hal, semuanya idempoten:
--   (a) katalog: versi BARU (bukan UPDATE baris lama — rantai versi immutable,
--       lihat 20260806062000 "perubahan tier SESUDAH ini wajib lewat versi baru")
--       untuk setiap layanan yang tier-nya berbeda dari target:
--         25 layanan  → plan_wajib (Riset Awal + Strategi sebelum Brief)
--         67 layanan  → tanpa_plan (langsung Buat Brief)
--       Pola salin-apa-adanya = 20261117010000_msl_ai_optimizer_passthrough.sql:
--       semua kolom versi terakhir disalin, hanya plan_tier (+ boolean lewat
--       trigger normalize_plan_tier) yang berubah; opsi durasi ikut disalin.
--       Dua baris "jangan dipakai" SENGAJA tidak disentuh:
--         MSV-202607-0003  GMV Max (Jangan Dipakai)      — non-aktif
--         MSV-202608-0015  [JANGAN DIPAKAI] Jasa Iklan Traffic Marketplace Basic
--   (b) re-pin services.plan_tier untuk Service yang BELUM disentuh siapa pun —
--       aturan yang SAMA dengan msl.repinUnstartedServices (keputusan
--       2026-10-20 PLAN-TIER-REPIN): status [Awaiting Onboarding], tanpa override
--       M6-OA-1, tanpa penentuan G-B, tanpa STR-, tanpa STRG- di kontrak
--       payungnya. [Briefed]/[In Execution]/[Strategy Approved]/void/refund tidak
--       disentuh. master_version_no & harga tetap versi saat terjual.
--       Satu baris audit plan_tier_repin per Service (aktor SYSTEM).
--   (c) default kolom master_service_versions.plan_tier → 'plan_wajib': layanan
--       baru wajib Riset Awal & Strategi kecuali dipilih eksplisit lain
--       (msl.createService + form admin MSL membawa default yang sama).
--
-- Gerbang CI: nol tabel baru (222 tetap), nol mesin/event/prefix baru.

-- (c) default kolom --------------------------------------------------------
ALTER TABLE master_service_versions ALTER COLUMN plan_tier SET DEFAULT 'plan_wajib';
COMMENT ON COLUMN master_service_versions.plan_tier IS
  'M6C S4 tier katalog: plan_wajib / ditentukan_am / tanpa_plan. Default plan_wajib '
  'sejak LSEB-48 (2026-12-17): layanan baru wajib Riset Awal & Strategi kecuali '
  'dipilih eksplisit tanpa_plan.';

-- (a) + (b) ----------------------------------------------------------------
-- Target dikunci per (service_id, nama versi terakhir di produksi 2026-12-17).
-- Nama ikut dicocokkan karena ID MSV dibangkitkan ident_next: di basis baru
-- (CI/lokal) ID yang sama bisa milik layanan lain (mis. MSV-202612-0001 =
-- 'Komisi' di DB hasil rebuild, tapi 'Jasa GMV MAX PAKET A Event' di produksi).
-- Baris yang nama/ID-nya tidak cocok dilewati — no-op di basis selain produksi.
DROP TABLE IF EXISTS pg_temp._lseb48_target;
CREATE TEMP TABLE _lseb48_target (service_id text PRIMARY KEY, name text NOT NULL, tier text NOT NULL);
INSERT INTO _lseb48_target (service_id, name, tier) VALUES
        ('MSV-202607-0001', 'Store Management (Paket)', 'plan_wajib'),
        ('MSV-202608-0002', 'Jasa Buka Toko Online Basic', 'plan_wajib'),
        ('MSV-202608-0003', 'Jasa Buka Toko Online Premium', 'plan_wajib'),
        ('MSV-202608-0004', 'Jasa Buka Toko Online Pro', 'plan_wajib'),
        ('MSV-202608-0042', 'Jasa Website Online Store', 'plan_wajib'),
        ('MSV-202607-0002', 'Awareness & Consideration Ads Spending', 'plan_wajib'),
        ('MSV-202608-0047', 'Optimasi SKU', 'plan_wajib'),
        ('MSV-202608-0008', 'GMV MAX MEA BASIC', 'plan_wajib'),
        ('MSV-202608-0010', 'GMV MAX MEA PRO', 'plan_wajib'),
        ('MSV-202608-0009', 'GMV MAX PREMIUM', 'plan_wajib'),
        ('MSV-202612-0001', 'Jasa GMV MAX PAKET A Event', 'plan_wajib'),
        ('MSV-202612-0002', 'Jasa GMV MAX PAKET B Event', 'plan_wajib'),
        ('MSV-202609-0007', 'Jasa Iklan Shopee 10 SKU', 'plan_wajib'),
        ('MSV-202608-0014', 'Jasa Iklan Traffic Marketplace Basic', 'plan_wajib'),
        ('MSV-202612-0003', 'Jasa SHOPEE BOOSTER Paket EVENT', 'plan_wajib'),
        ('MSV-202608-0011', 'SHOPEE BOOSTER BASIC', 'plan_wajib'),
        ('MSV-202608-0012', 'SHOPEE BOOSTER PREMIUM', 'plan_wajib'),
        ('MSV-202608-0013', 'SHOPEE BOOSTER PRO', 'plan_wajib'),
        ('MSV-202608-0039', 'MEA Tiktok Growth Program', 'plan_wajib'),
        ('MSV-202608-0017', 'META ADS/TIKTOK ADS/GOOGLE ADS', 'plan_wajib'),
        ('MSV-202608-0043', 'traffic seo awareness', 'plan_wajib'),
        ('MSV-202608-0044', 'traffic seo consideration', 'plan_wajib'),
        ('MSV-202608-0018', 'Traffic Tiktok Shop 360 Service Basic', 'plan_wajib'),
        ('MSV-202608-0019', 'Traffic Tiktok Shop 360 Service Premium', 'plan_wajib'),
        ('MSV-202608-0020', 'Traffic Tiktok Shop 360 Service PREMIUM+', 'plan_wajib'),
        ('MSV-202607-0004', 'Product Catalog Photos – 4 Outputs', 'tanpa_plan'),
        ('MSV-202607-0005', 'Product Catalog Photo – 1 Output', 'tanpa_plan'),
        ('MSV-202607-0006', 'Thematic Product Photos – 4 Outputs', 'tanpa_plan'),
        ('MSV-202607-0007', 'SKU Video', 'tanpa_plan'),
        ('MSV-202607-0008', 'SKU Design', 'tanpa_plan'),
        ('MSV-202607-0009', 'Model (Add On) — Asset Produk', 'tanpa_plan'),
        ('MSV-202607-0010', 'Banner / OBS Design', 'tanpa_plan'),
        ('MSV-202607-0011', 'Short Video (UGC Style) / Ad Content', 'tanpa_plan'),
        ('MSV-202607-0012', 'Short Video (Premium)', 'tanpa_plan'),
        ('MSV-202607-0013', 'Carousel Content', 'tanpa_plan'),
        ('MSV-202607-0014', 'Single Image Content', 'tanpa_plan'),
        ('MSV-202607-0015', 'Model (Add On) — Konten Organik', 'tanpa_plan'),
        ('MSV-202607-0016', 'Special Spot — Konten Organik', 'tanpa_plan'),
        ('MSV-202607-0017', 'Nano KOL (1K–10K followers)', 'tanpa_plan'),
        ('MSV-202607-0018', 'Micro KOL (10K–50K followers)', 'tanpa_plan'),
        ('MSV-202607-0019', 'Macro & Mega KOL (50K–500K followers)', 'tanpa_plan'),
        ('MSV-202607-0020', 'Massive Video Production (sample required)', 'tanpa_plan'),
        ('MSV-202607-0021', 'Total Awareness', 'tanpa_plan'),
        ('MSV-202607-0022', 'Live Streaming (education & selling)', 'tanpa_plan'),
        ('MSV-202607-0023', 'Educational Videos', 'tanpa_plan'),
        ('MSV-202607-0024', 'Special Talent', 'tanpa_plan'),
        ('MSV-202607-0025', 'Live with TC / KOL / Celebrities (10% Rate Card)', 'tanpa_plan'),
        ('MSV-202607-0026', 'Video with TC / KOL / Celebrities (10% Rate Card)', 'tanpa_plan'),
        ('MSV-202607-0027', 'Special Spot — Live & Content', 'tanpa_plan'),
        ('MSV-202607-0028', 'Night & Weekend Sessions', 'tanpa_plan'),
        ('MSV-202607-0029', 'Customer Review Management', 'tanpa_plan'),
        ('MSV-202607-0030', 'Video Review', 'tanpa_plan'),
        ('MSV-202607-0031', 'Shopee Rating Optimization', 'tanpa_plan'),
        ('MSV-202607-0032', 'TikTok Rating Optimization', 'tanpa_plan'),
        ('MSV-202608-0001', 'Komisi', 'tanpa_plan'),
        ('MSV-202608-0005', 'Jasa Pengajuan Shopee Mall', 'tanpa_plan'),
        ('MSV-202608-0006', 'Jasa Pengajuan Tiktok Mall', 'tanpa_plan'),
        ('MSV-202608-0007', 'Jasa Pengajuan Tiktok GO', 'tanpa_plan'),
        ('MSV-202608-0021', 'Matchmaking Creator Live Shopee/ Tiktok 1 Affiliator 16 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0022', 'Matchmaking Creator Live Shopee/ Tiktok 1 Affiliator 30 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0023', 'Matchmaking Creator Live Shopee/ Tiktok 1 Affiliator 60 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0024', 'Matchmaking Creator Live Shopee/ Tiktok 3 Affiliator 16 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0025', 'Matchmaking Creator Live Shopee/ Tiktok 3 Affiliator 30 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0026', 'Matchmaking Creator Live Shopee/ Tiktok 3 Affiliator 60 Jam Night', 'tanpa_plan'),
        ('MSV-202608-0027', 'Shopee Video Affiliate 1 affiliate 3 video', 'tanpa_plan'),
        ('MSV-202608-0028', 'Shopee Video Affiliate 1 affiliate 5 video', 'tanpa_plan'),
        ('MSV-202608-0029', 'Shopee Video Affiliate 3 affiliate 3 video', 'tanpa_plan'),
        ('MSV-202608-0030', 'Shopee Video Affiliate 3 affiliate 5 video', 'tanpa_plan'),
        ('MSV-202608-0031', 'Massive Video Affiliate Basic', 'tanpa_plan'),
        ('MSV-202608-0032', 'Massive Video Affiliate Premium', 'tanpa_plan'),
        ('MSV-202608-0033', 'Massive Video Affiliate Premium+', 'tanpa_plan'),
        ('MSV-202608-0034', 'Jasa Live Streaming Shopee/Tiktok SIANG 150 JAM', 'tanpa_plan'),
        ('MSV-202608-0035', 'Jasa Live Streaming Shopee/Tiktok MALAM 150 JAM', 'tanpa_plan'),
        ('MSV-202608-0036', 'Jasa Live Streaming Shopee/Tiktok SUBUH150 JAM', 'tanpa_plan'),
        ('MSV-202608-0037', 'Content Service Premium', 'tanpa_plan'),
        ('MSV-202608-0038', 'Content Service Premium+', 'tanpa_plan'),
        ('MSV-202608-0040', 'konten feed & reels instagram PRO', 'tanpa_plan'),
        ('MSV-202608-0041', 'konten feed & Reels Instagram PRO +', 'tanpa_plan'),
        ('MSV-202608-0045', 'Jasa Digital Marketing Personal Branding', 'tanpa_plan'),
        ('MSV-202608-0046', 'AI Video', 'tanpa_plan'),
        ('MSV-202609-0001', 'Massive Video Basic 100 video', 'tanpa_plan'),
        ('MSV-202609-0002', 'Bridge MEAGO — Account', 'tanpa_plan'),
        ('MSV-202609-0003', 'Bridge MEAGO — Ads', 'tanpa_plan'),
        ('MSV-202609-0004', 'Bridge MEAGO — Creative', 'tanpa_plan'),
        ('MSV-202609-0005', 'Bridge MEAGO — Store Operation', 'tanpa_plan'),
        ('MSV-202609-0006', 'Bridge MEAGO — KOL Non-Roster', 'tanpa_plan'),
        ('MSV-202610-0001', 'haki', 'tanpa_plan'),
        ('MSV-202610-0002', 'nib', 'tanpa_plan'),
        ('MSV-202610-0003', 'Matchmaking Creator Live Shopee/ Tiktok 1 Affiliator 16 Jam Day', 'tanpa_plan'),
        ('MSV-202611-0001', 'Paket Konten Starter MEA GO', 'tanpa_plan'),
        ('MSV-202611-0002', 'Bridge MEAGO — Live Stream', 'tanpa_plan'),
        ('MSV-202611-0003', 'Jasa Live Streaming 400 Jam', 'tanpa_plan');

-- Sisakan hanya yang (ID, nama versi terakhir) cocok.
DELETE FROM _lseb48_target t
 WHERE NOT EXISTS (
        SELECT 1 FROM (
            SELECT DISTINCT ON (v.service_id) v.service_id, v.name
              FROM master_service_versions v
             ORDER BY v.service_id, v.effective_from DESC, v.version_no DESC
        ) latest
         WHERE latest.service_id = t.service_id AND latest.name = t.name);

DO $$
DECLARE
    v_service_id text;
    v_target text;
    v_latest_id bigint;
    v_latest_tier text;
    v_next_version_no int;
    v_new_id bigint;
    v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    r record;
BEGIN
    FOR v_service_id, v_target IN SELECT service_id, tier FROM _lseb48_target ORDER BY service_id
    LOOP
        SELECT id, plan_tier INTO v_latest_id, v_latest_tier
          FROM master_service_versions
         WHERE service_id = v_service_id
         ORDER BY effective_from DESC, version_no DESC
         LIMIT 1;

        -- Tier sudah sesuai (migrasi pernah jalan / Admin sudah mengubahnya).
        CONTINUE WHEN v_latest_tier = v_target;
        SELECT max(version_no) + 1 INTO v_next_version_no
          FROM master_service_versions WHERE service_id = v_service_id;

        INSERT INTO master_service_versions
            (service_id, name, standard_price, commission_rule, category, unit, min_qty,
             pricing_mode, apply_ppn, frequency, price_note, description, active,
             requires_strategy_plan, plan_tier, durasi_bulan, qty_menambah, pengakuan,
             version_no, effective_from, created_by)
        SELECT service_id, name, standard_price, commission_rule, category, unit, min_qty,
               pricing_mode, apply_ppn, frequency, price_note, description, active,
               (v_target = 'plan_wajib'), v_target, durasi_bulan, qty_menambah, pengakuan,
               v_next_version_no, v_today, 'SYSTEM'
          FROM master_service_versions
         WHERE id = v_latest_id
        RETURNING id INTO v_new_id;

        INSERT INTO master_service_duration_options (version_id, durasi_bulan, harga, created_by)
        SELECT v_new_id, durasi_bulan, harga, 'SYSTEM'
          FROM master_service_duration_options
         WHERE version_id = v_latest_id;

        INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
        VALUES ('master_service', v_service_id, 'SYSTEM', 'new_version',
                jsonb_build_object('plan_tier', v_latest_tier),
                jsonb_build_object('version_no', v_next_version_no, 'plan_tier', v_target,
                                   'alasan', 'LSEB-48 keputusan pemilik 2026-12-17'),
                'SYSTEM');
    END LOOP;

    -- (b) re-pin Service yang belum disentuh (cermin msl.repinUnstartedServices).
    FOR r IN
        SELECT sv.id, sv.plan_tier AS old_tier, sv.requires_strategy_plan AS old_requires,
               t.tier AS new_tier,
               (SELECT max(v.version_no) FROM master_service_versions v
                 WHERE v.service_id = sv.master_service_id) AS katalog_versi
          FROM services sv
          JOIN _lseb48_target t ON t.service_id = sv.master_service_id
         WHERE sv.status = '[Awaiting Onboarding]'
           AND sv.requires_strategy_plan_override IS NULL
           AND sv.plan_tier <> t.tier
           AND NOT EXISTS (SELECT 1 FROM service_plan_gate g WHERE g.service_id = sv.id)
           AND NOT EXISTS (SELECT 1 FROM strategy_plans sp WHERE sp.service_id = sv.id)
           AND NOT EXISTS (SELECT 1 FROM strategi s
                            WHERE s.contract_id = payung_contract_of(sv.contract_id))
         FOR UPDATE OF sv
    LOOP
        UPDATE services
           SET plan_tier = r.new_tier,
               requires_strategy_plan = (r.new_tier = 'plan_wajib')
         WHERE id = r.id;

        INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
        VALUES ('service', r.id, 'SYSTEM', 'plan_tier_repin',
                jsonb_build_object('plan_tier', r.old_tier, 'requires_strategy_plan', r.old_requires),
                jsonb_build_object('plan_tier', r.new_tier,
                                   'requires_strategy_plan', (r.new_tier = 'plan_wajib'),
                                   'master_service_version', r.katalog_versi,
                                   'alasan', 'LSEB-48 keputusan pemilik 2026-12-17'),
                'SYSTEM');
    END LOOP;
END $$;

DROP TABLE IF EXISTS pg_temp._lseb48_target;
