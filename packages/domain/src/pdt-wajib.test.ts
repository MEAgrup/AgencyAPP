/**
 * PDT-WAJIB-STRG (keputusan pemilik 2026-12-23).
 *
 * - Unit: siapa yang wajib, bulan mana yang ditagih, tenggat, dan apa yang
 *   menahan penutupan layanan.
 * - Integrasi (DATABASE_URL): platform dari baris deal, gabungan lintas layanan,
 *   status publikasi, lingkup baca per peran, dan gerbang tutup O75.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { ForbiddenError, NotFoundError } from './account';
import { approveClosure, requestClosure, ServiceStateError } from './client';
import {
  bulanDikerjakan, daftarTagihan, kebutuhanLaporanPdt, kewajibanLayanan, laporanPenahanTutup, msgTutupTertahan,
  penahanTutup, platformSeharusnya, tahapPengingat, tenggatLaporan, tickPengingat, tokoDitagih,
  type LaporanWajib, type TokoKlien,
} from './pdt-wajib';

const wib = (s: string): Date => new Date(`${s}+07:00`);

describe('kebutuhanLaporanPdt', () => {
  const dasar = {
    dibuatPada: wib('2026-12-23T00:00:00'), status: '[Awaiting Onboarding]', tier: 'plan_wajib' as const,
    override: null, keputusanAm: null, tagihanKomisi: false, jenisWajibStrg: false,
  };
  it.each([
    ['ber-STRG sejak aturan berlaku', {}, true, 'pakai_strg'],
    ['layanan lama ber-STRG', { dibuatPada: wib('2026-08-01T00:00:00') }, true, 'pakai_strg'],
    ['layanan lama tanpa STRG, jenisnya kini wajib', { tier: 'tanpa_plan' as const, jenisWajibStrg: true, dibuatPada: wib('2026-12-22T23:59:59') }, true, 'jenis_strg'],
    ['layanan BARU tanpa STRG tidak ikut arm layanan lama', { tier: 'tanpa_plan' as const, jenisWajibStrg: true }, false, 'tanpa_strg'],
    ['layanan lama yang dibebaskan', { override: false, jenisWajibStrg: true, dibuatPada: wib('2026-08-01T00:00:00') }, false, 'tanpa_strg'],
    ['layanan lama yang jenisnya memang tanpa STRG', { tier: 'tanpa_plan' as const, dibuatPada: wib('2026-08-01T00:00:00') }, false, 'tanpa_strg'],
    ['tanpa STRG', { tier: 'tanpa_plan' as const }, false, 'tanpa_strg'],
    ['dibebaskan SPV/Director', { override: false }, false, 'tanpa_strg'],
    ['override ke STRG', { tier: 'tanpa_plan' as const, override: true }, true, 'pakai_strg'],
    ['AM memutuskan butuh Plan', { tier: 'ditentukan_am' as const, keputusanAm: 'butuh_plan' as const }, true, 'pakai_strg'],
    ['AM belum memutuskan', { tier: 'ditentukan_am' as const }, false, 'belum_ditentukan'],
    ['tagihan komisi', { tagihanKomisi: true }, false, 'tagihan_komisi'],
    ['void', { status: '[Cancelled — Service Voided]' }, false, 'dibatalkan'],
  ])('%s', (_n, ubah, wajib, alasan) => {
    expect(kebutuhanLaporanPdt({ ...dasar, ...ubah })).toEqual({ wajib, alasan });
  });
});

describe('bulanDikerjakan', () => {
  it('mulai dari [In Execution], bukan dari closing, sampai sekarang', () => {
    expect(bulanDikerjakan([
      { status: '[Briefed]', pada: wib('2026-12-24T10:00:00') },
      { status: '[In Execution]', pada: wib('2027-01-31T23:30:00') }, // masih Januari di WIB
    ], wib('2027-03-02T09:00:00'))).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
  });
  it('bulan yang seluruhnya On Hold dan masa menunggu persetujuan tutup tidak ditagih', () => {
    expect(bulanDikerjakan([
      { status: '[In Execution]', pada: wib('2027-01-10T10:00:00') },
      { status: '[On Hold]', pada: wib('2027-01-20T10:00:00') },
      { status: '[In Execution]', pada: wib('2027-03-05T10:00:00') },
      { status: '[Closure Requested]', pada: wib('2027-03-30T10:00:00') },
    ], wib('2027-05-02T09:00:00'))).toEqual(['2027-01-01', '2027-03-01']);
  });
  it('layanan lama mulai ditagih dari laporan Desember 2026', () => {
    expect(bulanDikerjakan([{ status: '[In Execution]', pada: wib('2026-09-28T10:00:00') }], wib('2027-01-02T09:00:00')))
      .toEqual(['2026-12-01', '2027-01-01']);
  });
  it('belum dikerjakan = kosong', () => {
    expect(bulanDikerjakan([{ status: '[Briefed]', pada: wib('2027-01-10T10:00:00') }], wib('2027-05-02T09:00:00'))).toEqual([]);
  });
});

describe('toko yang ditagih', () => {
  const t = (id: number, platform: string, aktif = true, dibuat = '2026-10-01'): TokoKlien =>
    ({ id, platform, aktif, dibuatPada: wib(`${dibuat}T08:00:00`) });
  it.each([
    ['platform di deal menang', ['Shopee'], [t(1, 'TikTok Shop')], ['Shopee']],
    ['deal di luar Shopee/TikTok', ['Others'], [t(1, 'Shopee')], []],
    ['deal tidak tercatat → toko aktif saja', [], [t(1, 'Shopee'), t(2, 'TikTok Shop', false)], ['Shopee']],
    ['deal tidak tercatat, semua toko nonaktif', [], [t(2, 'TikTok Shop', false)], ['TikTok Shop']],
    ['deal tidak tercatat, hanya Lazada', [], [t(1, 'Lazada')], []],
    ['tanpa jejak apa pun', [], [], ['Shopee / TikTok Shop']],
  ])('%s', (_n, deal, toko, hasil) => {
    expect(platformSeharusnya(deal, toko)).toEqual(hasil);
  });
  it('toko belum terdaftar tetap ditagih; toko pertama yang terlambat didaftarkan ditagih mundur, toko tambahan tidak', () => {
    expect(tokoDitagih(['Shopee'], [t(1, 'Shopee', false)], '2027-01-01')).toEqual([{ id: null, platform: 'Shopee' }]);
    const telat = [t(1, 'Shopee', true, '2027-03-01')];
    expect(tokoDitagih(['Shopee'], telat, '2027-01-01')).toEqual([{ id: 1, platform: 'Shopee' }]);
    expect(tokoDitagih(['Shopee'], [...telat, t(2, 'Shopee')], '2027-01-01')).toEqual([{ id: 2, platform: 'Shopee' }]);
  });
});

describe('tahapPengingat', () => {
  it.each([['2027-01-01', 'awal'], ['2027-01-03', 'awal'], ['2027-01-04', 'h1'], ['2027-01-05', 'h1'], ['2027-01-06', 'lewat']])(
    '%s → %s', (hari, tahap) => { expect(tahapPengingat('2027-01-05', hari)).toBe(tahap); });
});

describe('tenggat dan penahan tutup', () => {
  const l = (periode: string, berjalan: boolean, status: LaporanWajib['status']): LaporanWajib => ({
    clientPlatformId: 1, platform: 'Shopee', periode, tenggat: tenggatLaporan(periode), berjalan, status, terlambat: false,
  });
  it('tanggal 5 bulan berikutnya, lintas tahun', () => {
    expect(tenggatLaporan('2026-12-01')).toBe('2027-01-05');
    expect(tenggatLaporan('2027-01-01')).toBe('2027-02-05');
  });
  it('hanya bulan selesai yang belum terbit; bulan berjalan diabaikan', () => {
    const ditahan = penahanTutup({ wajib: true, laporan: [
      l('2027-01-01', false, 'terbit'), l('2027-02-01', false, 'draf'), l('2027-03-01', true, 'belum_dibuat')] });
    expect(ditahan.map((x) => x.periode)).toEqual(['2027-02-01']);
    expect(msgTutupTertahan(ditahan)).toBe('[layanan belum bisa ditutup — Laporan PDT wajib belum terbit: Shopee Februari 2027]');
  });
  it('layanan kurang dari satu bulan tetap butuh satu laporan', () => {
    expect(penahanTutup({ wajib: true, laporan: [l('2027-03-01', true, 'belum_dibuat')] })).toHaveLength(1);
    expect(penahanTutup({ wajib: true, laporan: [l('2027-03-01', true, 'terbit')] })).toHaveLength(0);
  });
  it('tidak wajib = tidak menahan', () => {
    expect(penahanTutup({ wajib: false, laporan: [] })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('PDT-WAJIB-STRG di DB', () => {
  const sql: Sql = DATABASE_URL ? createClient(DATABASE_URL) : (undefined as unknown as Sql);
  const R = randomUUID().slice(0, 6).toUpperCase(); // audit_log append-only ⇒ id unik per jalan
  const AM = `ZW-AM-${R}`;
  const clients: string[] = [];
  let n = 0;

  const actor = (id: string, division: string, extra: Partial<permission.Role> = {}): permission.Actor =>
    ({ employeeId: id, role: permission.makeRole({ division, level: 'staff', ...extra }) }) as permission.Actor;
  const am = () => actor(AM, 'Account');
  const amLain = () => actor(`ZW-AM2-${R}`, 'Account');
  const spv = () => actor(`ZW-SPV-${R}`, 'Account', { level: 'spv' });
  const od = () => actor(`ZW-OD-${R}`, 'Management', { od: true });
  const director = () => actor(`ZW-DIR-${R}`, 'Management', { director: true });
  const kreatif = () => actor(`ZW-CR-${R}`, 'Creative');

  async function klien(platforms: string[]): Promise<{ id: string; cp: Record<string, number> }> {
    const id = `CLI-ZW${R}-${n++}`;
    clients.push(id);
    await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, marketing_budget,
        total_sales, sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
      values (${id}, 'PIC', ${`Toko ${id}`}, 'Bandung', 'https://x', 'Fashion', 0, 0, 0, 0, 'ZW-SALES', 'ZW-SALES', ${AM}, 'SYSTEM')`;
    const cp: Record<string, number> = {};
    for (const p of platforms) {
      const [r] = await sql<{ id: string }[]>`insert into client_platforms (client_id, platform, created_at, created_by)
        values (${id}, ${p}, ${wib('2026-12-23T08:00:00')}, 'SYSTEM') returning id`;
      cp[p] = Number(r.id);
    }
    return { id, cp };
  }
  async function layanan(clientId: string, o: { tier?: string; msv?: string; mulai?: Date; dibuat?: Date; nama?: string } = {}): Promise<string> {
    const id = `SVC-ZW${R}-${n++}`;
    const tier = o.tier ?? 'plan_wajib';
    await sql`insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule,
        status, requires_strategy_plan, plan_tier, created_at, created_by)
      values (${id}, ${clientId}, ${o.msv ?? 'MSV-ZW'}, 1, ${o.nama ?? 'Shopee Booster'}, 1000000, 'rule', '[In Execution]',
        ${tier === 'plan_wajib'}, ${tier}, ${o.dibuat ?? wib('2026-12-23T09:00:00')}, 'SYSTEM')`;
    await sql`insert into audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_at, created_by)
      values ('service', ${id}, 'SYSTEM', 'transition:[Briefed]->[In Execution]', '{"status":"[Briefed]"}'::jsonb,
        '{"status":"[In Execution]"}'::jsonb, ${o.mulai ?? wib('2027-01-10T09:00:00')}, 'SYSTEM')`;
    return id;
  }
  async function laporan(cp: number, periode: string, status: '[Draf]' | '[Terbit]' | '[Dicabut]'): Promise<void> {
    const [k] = await sql<{ id: string }[]>`
      insert into pdt_laporan_kiriman (client_platform_id, periode_mulai, periode_selesai, payload, parser_versi, benchmark_versi, dikirim_oleh)
      values (${cp}, ${periode}::date, (${periode}::date + interval '1 month - 1 day')::date, '{}'::jsonb, 1, null, ${AM}) returning id`;
    await sql`insert into pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, ditulis_oleh)
      values (${k.id}, 0, 'mesin', 'r', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'o', '[]'::jsonb, ${AM})`;
    await sql`insert into pdt_laporan_publikasi (kiriman_id, status, alasan_cabut) values (${k.id}, ${status}, ${status === '[Dicabut]' ? 'uji' : null})`;
  }

  const siapkanAm = () => sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${AM}, 'AM Uji Wajib', ${`${AM.toLowerCase()}@mea.co.id`}, 'Account', 'AM', true, 'SYSTEM') on conflict do nothing`;

  afterEach(async () => {
    if (clients.length === 0) return;
    const ids = clients.splice(0);
    const cps = sql`select id from client_platforms where client_id = any(${ids})`;
    const kir = sql`select id from pdt_laporan_kiriman where client_platform_id in (${cps})`;
    await sql`delete from pdt_laporan_publikasi where kiriman_id in (${kir})`;
    await sql.begin(async (tx) => {
      await tx`alter table pdt_laporan_insight disable trigger trg_pdt_laporan_insight_frozen`;
      await tx`delete from pdt_laporan_insight where kiriman_id in (select k.id from pdt_laporan_kiriman k join client_platforms c on c.id = k.client_platform_id where c.client_id = any(${ids}))`;
      await tx`alter table pdt_laporan_insight enable trigger trg_pdt_laporan_insight_frozen`;
    });
    await sql`delete from pdt_laporan_kiriman where client_platform_id in (${cps})`;
    await sql`delete from services where client_id = any(${ids})`;
    await sql`delete from client_platforms where client_id = any(${ids})`;
    await sql`update clients set winning_attempt_id = null where id = any(${ids})`;
    await sql`delete from clients where id = any(${ids})`;
  });
  afterAll(async () => {
    if (!sql) return;
    await sql`delete from employees where employee_id = ${AM}`;
    await sql.end();
  });

  const MARET = wib('2027-03-03T10:00:00');

  it('status per bulan dibaca dari publikasi; draf dan dicabut belum dianggap terbit', async () => {
    await siapkanAm();
    const c = await klien(['Shopee', 'Tokopedia']);
    const svc = await layanan(c.id);
    await laporan(c.cp.Shopee, '2027-01-01', '[Terbit]');
    await laporan(c.cp.Shopee, '2027-01-01', '[Draf]'); // revisi baru tidak membatalkan yang sudah terbit
    await laporan(c.cp.Shopee, '2027-02-01', '[Dicabut]');
    const k = await kewajibanLayanan(sql, am(), svc, MARET);
    expect(k).toMatchObject({ wajib: true, alasan: 'pakai_strg', tokoKurang: [] });
    expect(k.laporan.map((l) => [l.platform, l.periode, l.status, l.berjalan, l.terlambat])).toEqual([
      ['Shopee', '2027-01-01', 'terbit', false, false],
      ['Shopee', '2027-02-01', 'dicabut', false, false],
      ['Shopee', '2027-03-01', 'belum_dibuat', true, false],
    ]);
    const lewat = await kewajibanLayanan(sql, am(), svc, wib('2027-03-06T00:00:00'));
    expect(lewat.laporan[1].terlambat).toBe(true);
    const tepat = await kewajibanLayanan(sql, am(), svc, wib('2027-03-05T23:59:00'));
    expect(tepat.laporan[1].terlambat).toBe(false);
  });

  it('layanan tanpa STRG: tidak perlu, tidak muncul di tagihan', async () => {
    await siapkanAm();
    const c = await klien(['Shopee']);
    const svc = await layanan(c.id, { tier: 'tanpa_plan' });
    expect(await kewajibanLayanan(sql, am(), svc, MARET)).toMatchObject({ wajib: false, alasan: 'tanpa_strg', laporan: [] });
    expect((await daftarTagihan(sql, am(), MARET)).filter((t) => t.clientId === c.id)).toEqual([]);
  });

  it('hanya toko platform yang dibeli yang ditagih; tanpa jejak deal = semua toko aktif', async () => {
    await siapkanAm();
    const c = await klien(['Shopee', 'TikTok Shop']);
    const tanpaDeal = await layanan(c.id, { msv: 'MSV-ZW-B' });
    const svc = await layanan(c.id, { msv: 'MSV-ZW-A' });
    const lead = `LEAD-ZW${R}`; const att = `PRSP-ZW${R}`; const neg = `NEG-ZW${R}`;
    await sql`insert into leads (id, lead_name, phone_number, phone_norm, source, origin_division, record_status, created_by)
      values (${lead}, 'Uji', ${`08${R}`}, ${`628${R}`}, 'TikTok', 'Sales', 'New', 'SYSTEM')`;
    await sql`insert into prospect_attempts (id, lead_id, owner_employee_id, status, created_by) values (${att}, ${lead}, 'ZW-SALES', 'Closed-Success', 'SYSTEM')`;
    await sql`insert into negotiation_proposals (id, attempt_id, version_no, proposed_by, created_by) values (${neg}, ${att}, 1, 'ZW-SALES', 'SYSTEM')`;
    await sql`insert into negotiation_proposal_lines (proposal_id, master_service_id, proposed_price, commission_rule, platform, created_by)
      values (${neg}, 'MSV-ZW-A', 1000000, 'rule', 'Shopee', 'SYSTEM')`;
    await sql`update clients set winning_attempt_id = ${att} where id = ${c.id}`;
    try {
      const platform = async (id: string) =>
        [...new Set((await kewajibanLayanan(sql, am(), id, MARET)).laporan.map((l) => l.platform))].sort();
      expect(await platform(svc)).toEqual(['Shopee']);
      expect(await platform(tanpaDeal)).toEqual(['Shopee', 'TikTok Shop']);
    } finally {
      await sql`update clients set winning_attempt_id = null where id = ${c.id}`;
      await sql`delete from negotiation_proposal_lines where proposal_id = ${neg}`;
      await sql`delete from negotiation_proposals where id = ${neg}`;
      await sql`delete from prospect_attempts where id = ${att}`;
      await sql`delete from leads where id = ${lead}`;
    }
  });

  it('dua layanan di toko dan bulan yang sama = satu tagihan; bulan berjalan tidak ditagih', async () => {
    await siapkanAm();
    const c = await klien(['Shopee']);
    await layanan(c.id, { nama: 'Booster' });
    await layanan(c.id, { nama: 'GMV Max', mulai: wib('2027-02-10T09:00:00') });
    const t = (await daftarTagihan(sql, am(), MARET)).filter((x) => x.clientId === c.id);
    expect(t.map((x) => [x.periode, x.layanan])).toEqual([['2027-01-01', ['Booster']], ['2027-02-01', ['Booster', 'GMV Max']]]);
    expect(t[0].terlambat).toBe(true);
  });

  it('toko yang seharusnya ada tetapi belum terdaftar tetap ditagih dan mengunci penutupan', async () => {
    await siapkanAm();
    const c = await klien([]);
    const svc = await layanan(c.id);
    const k = await kewajibanLayanan(sql, am(), svc, MARET);
    expect(k).toMatchObject({ wajib: true, tokoKurang: ['Shopee / TikTok Shop'] });
    expect(k.laporan.map((l) => [l.clientPlatformId, l.periode, l.status])).toEqual([
      [null, '2027-01-01', 'toko_belum_ada'], [null, '2027-02-01', 'toko_belum_ada'], [null, '2027-03-01', 'toko_belum_ada']]);
    expect((await daftarTagihan(sql, am(), MARET)).filter((t) => t.clientId === c.id)).toHaveLength(2);
    expect(msgTutupTertahan(await laporanPenahanTutup(sql, svc, MARET))).toContain('Januari 2027 (toko belum terdaftar)');
  });

  it('klien yang hanya berjualan di luar Shopee/TikTok tidak ditagih', async () => {
    await siapkanAm();
    const c = await klien(['Lazada']);
    const svc = await layanan(c.id);
    expect(await kewajibanLayanan(sql, am(), svc, MARET)).toMatchObject({ wajib: false, alasan: 'platform_lain', tokoKurang: [], laporan: [] });
    expect(await laporanPenahanTutup(sql, svc, MARET)).toEqual([]);
  });

  it('layanan lama: jenis yang kini Plan Wajib di katalog ditagih, jenis lain tidak', async () => {
    await siapkanAm();
    const c = await klien(['Shopee']);
    const [wajib] = await sql<{ service_id: string }[]>`
      select service_id from (select distinct on (service_id) service_id, plan_tier from master_service_versions
        where effective_from <= (now() at time zone 'Asia/Jakarta')::date order by service_id, effective_from desc, version_no desc) v
       where plan_tier = 'plan_wajib' limit 1`;
    const lama = { tier: 'tanpa_plan', dibuat: wib('2026-10-01T09:00:00'), mulai: wib('2026-10-05T09:00:00') };
    const ditagih = await layanan(c.id, { ...lama, msv: wajib.service_id });
    const bebas = await layanan(c.id, lama);
    const k = await kewajibanLayanan(sql, am(), ditagih, MARET);
    expect(k).toMatchObject({ wajib: true, alasan: 'jenis_strg' });
    expect(k.laporan[0].periode).toBe('2026-12-01'); // bukan Oktober
    expect(await kewajibanLayanan(sql, am(), bebas, MARET)).toMatchObject({ wajib: false, alasan: 'tanpa_strg' });
  });

  it('pengingat: satu per AM per bulan per tahap, idempoten, berhenti setelah terbit; terlambat ke lead juga', async () => {
    await siapkanAm();
    const c1 = await klien(['Shopee']);
    const c2 = await klien(['TikTok Shop']);
    await layanan(c1.id);
    await layanan(c2.id);
    const milik = async () => sql<{ event_type: string; entity_id: string; recipient_employee_id: string; deep_link: string }[]>`
      select event_type, entity_id, recipient_employee_id, deep_link from notifications
       where entity_type = 'pdt_laporan_wajib' and entity_id like ${`${AM}:%`} order by id`;
    await tickPengingat(sql, wib('2027-02-01T08:00:00'));
    await tickPengingat(sql, wib('2027-02-01T09:00:00')); // cron dobel
    await tickPengingat(sql, wib('2027-02-03T08:00:00')); // tahap yang sama
    let n = await milik();
    expect(n.map((x) => [x.event_type, x.entity_id, x.recipient_employee_id])).toEqual([
      ['pdt.laporan.wajib_pengingat', `${AM}:2027-01:awal`, AM]]);
    expect(n[0].deep_link).toBe('/account/pdt/laporan?wajib=2&periode=2027-01-01&tenggat=2027-02-05');

    await laporan(c1.cp.Shopee, '2027-01-01', '[Terbit]');
    await tickPengingat(sql, wib('2027-02-04T08:00:00'));
    n = await milik();
    expect(n).toHaveLength(2);
    expect(n[1].entity_id).toBe(`${AM}:2027-01:h1`);
    expect(n[1].deep_link).toContain('wajib=1&');

    // Atasan dibaca dari peran berlapis, bukan jabatan. Dihapus lagi supaya tidak jadi
    // penerima tambahan di berkas tes lain.
    const [LEAD, SPV, LEAD_LAIN] = ['LEAD', 'SPV', 'LEAD2'].map((x) => `ZW-${x}-${R}`);
    const semua = [LEAD, SPV, LEAD_LAIN];
    for (const id of semua) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        select ${id}, ${id}, ${`${id.toLowerCase()}@mea.co.id`}, rm.divisi, rm.jabatan, true, 'SYSTEM'
          from role_mappings rm where rm.division = 'Account' and rm.level = 'staff' limit 1`;
      await sql`insert into employee_layered_roles (employee_id, role) values (${id}, ${id === SPV ? 'spv' : 'lead'})`;
    }
    await sql`insert into lead_team_members (lead_employee_id, member_employee_id, created_by) values (${LEAD}, ${AM}, 'SYSTEM')`;
    try {
      await tickPengingat(sql, wib('2027-02-06T08:00:00'));
    } finally {
      await sql`delete from lead_team_members where lead_employee_id = any(${semua})`;
      await sql`delete from employee_layered_roles where employee_id = any(${semua})`;
      await sql`delete from employees where employee_id = any(${semua})`;
    }
    const lewat = (await milik()).filter((x) => x.entity_id.endsWith(':lewat'));
    expect(lewat.every((x) => x.event_type === 'pdt.laporan.wajib_terlambat')).toBe(true);
    expect(lewat.map((x) => x.recipient_employee_id).sort()).toEqual([AM, LEAD, SPV].sort()); // bukan lead tim lain
    expect(lewat[0].deep_link).toContain('am=AM+Uji+Wajib');

    await laporan(c2.cp['TikTok Shop'], '2027-01-01', '[Terbit]');
    const sebelum = (await milik()).length;
    await tickPengingat(sql, wib('2027-02-20T08:00:00'));
    expect(await milik()).toHaveLength(sebelum);
  });

  it('lingkup baca: AM pemilik, SPV Account, OD, Director; AM lain dan divisi lain ditolak', async () => {
    await siapkanAm();
    const c = await klien(['Shopee']);
    const svc = await layanan(c.id);
    for (const a of [am(), spv(), od(), director()]) {
      expect((await kewajibanLayanan(sql, a, svc, MARET)).wajib).toBe(true);
      expect((await daftarTagihan(sql, a, MARET)).some((t) => t.clientId === c.id)).toBe(true);
    }
    for (const a of [amLain(), kreatif()]) {
      await expect(kewajibanLayanan(sql, a, svc, MARET)).rejects.toBeInstanceOf(ForbiddenError);
      expect((await daftarTagihan(sql, a, MARET)).some((t) => t.clientId === c.id)).toBe(false);
    }
    await expect(kewajibanLayanan(sql, am(), 'SVC-TIDAK-ADA', MARET)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('tutup layanan ditahan sampai laporan terbit, dan diperiksa ulang saat Director menyetujui', async () => {
    await siapkanAm();
    const c = await klien(['Shopee']);
    const now = new Date();
    const svc = await layanan(c.id, { mulai: now });
    const statusOf = async () => (await sql<{ status: string }[]>`select status from services where id = ${svc}`)[0].status;
    await expect(requestClosure(sql, am(), svc, 'tuntas')).rejects.toThrow(/Laporan PDT wajib belum terbit: Shopee/);
    await expect(requestClosure(sql, am(), svc, 'tuntas')).rejects.toBeInstanceOf(ServiceStateError);
    expect(await statusOf()).toBe('[In Execution]');

    const [{ periode }] = await sql<{ periode: string }[]>`
      select to_char(date_trunc('month', ${now}::timestamptz at time zone 'Asia/Jakarta'), 'YYYY-MM-DD') as periode`;
    await laporan(c.cp.Shopee, periode, '[Terbit]');
    await requestClosure(sql, am(), svc, 'tuntas');
    expect(await statusOf()).toBe('[Closure Requested]');

    await sql`update pdt_laporan_publikasi set status = '[Dicabut]', alasan_cabut = 'uji'
      where kiriman_id in (select id from pdt_laporan_kiriman where client_platform_id = ${c.cp.Shopee})`;
    await expect(approveClosure(sql, director(), svc)).rejects.toThrow(/Laporan PDT wajib belum terbit/);
    await sql`update pdt_laporan_publikasi set status = '[Terbit]', alasan_cabut = null
      where kiriman_id in (select id from pdt_laporan_kiriman where client_platform_id = ${c.cp.Shopee})`;
    await approveClosure(sql, director(), svc);
    expect(await statusOf()).toBe('Done');
  });
});
