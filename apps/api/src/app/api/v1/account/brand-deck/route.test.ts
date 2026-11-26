/**
 * /api/v1/account/brand-deck/** — M22 Fase 3. Cakupan bisnis (pemuat, alur
 * publikasi, RLS, imutabilitas, kecocokan PDT) dibuktikan
 * `packages/domain/src/branddeck.db.test.ts`; di sini cukup bukti rute
 * menyambungkan auth, parsing id/body, pemetaan status galat, dan `*ToWire`.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type Sql } from '@cdps/db';
import { GET as DAFTAR, POST as BUAT } from './route';
import { GET as DETAIL } from './[id]/route';
import { GET as KIRIMAN } from './kiriman/[kid]/route';
import { POST as KEMBALIKAN } from './kiriman/[kid]/kembalikan/route';
import { POST as ISIAN } from './[id]/isian/route';
import { BRAND_DECK_HTML_CSP, GET as HTML } from './kiriman/[kid]/html/route';
import { GET as KEPATUHAN } from './kepatuhan/route';
import { GET as PORTAL_DAFTAR } from '../../client-portal/brand-deck/route';
import { GET as PORTAL_HTML } from '../../client-portal/brand-deck/[kid]/html/route';
import { GET as TICK_GET, POST as TICK_POST } from '../../internal/brand-deck/tick/route';

const SECRET = 'test-jwt-secret-brand-deck';
const prevSecret = process.env.SUPABASE_JWT_SECRET;
const b64 = (x: string): string => Buffer.from(x).toString('base64url');
function sign(employeeId: string, division: string, level: string): string {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify({ app_metadata: { employee_id: employeeId, division, level, od: false, director: false }, exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
const req = (path: string, token: string | null, method = 'GET', body?: unknown): Request =>
  new Request(`http://localhost/api/v1/account/brand-deck${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const p = <T extends Record<string, string>>(v: T): { params: Promise<T> } => ({ params: Promise.resolve(v) });

const OWNER = sign('ZBDR-AM', 'Account', 'staff');
const LAIN = sign('ZBDR-AM2', 'Account', 'staff');
const CLIENT = 'ZBDR-CLI-0001';

beforeAll(() => { process.env.SUPABASE_JWT_SECRET = SECRET; });
afterAll(() => {
  if (prevSecret === undefined) delete process.env.SUPABASE_JWT_SECRET;
  else process.env.SUPABASE_JWT_SECRET = prevSecret;
});

describe('brand-deck routes — tanpa DB', () => {
  it('tanpa token → 401', async () => {
    expect((await DAFTAR(req('?client_id=X', null))).status).toBe(401);
  });
  it('client_id wajib → 400', async () => {
    expect((await DAFTAR(req('', OWNER))).status).toBe(400);
  });
  it('html: mode wajib klien|internal → 400 tanpa default diam-diam', async () => {
    expect((await HTML(req('/kiriman/1/html', OWNER), p({ kid: '1' }))).status).toBe(400);
    expect((await HTML(req('/kiriman/1/html?mode=semua', OWNER), p({ kid: '1' }))).status).toBe(400);
    expect((await HTML(req('/kiriman/x/html?mode=klien', OWNER), p({ kid: 'x' }))).status).toBe(400);
    expect((await HTML(req('/kiriman/1/html?mode=klien', null), p({ kid: '1' }))).status).toBe(401);
  });
  it('Fase 6: tick tenggat tertutup tanpa rahasia (token pengguna pun ditolak) → 401', async () => {
    const t = (init: RequestInit = {}): Request => new Request('http://localhost/api/v1/internal/brand-deck/tick', init);
    expect((await TICK_GET(t())).status).toBe(401);
    expect((await TICK_POST(t({ method: 'POST', body: '{}' }))).status).toBe(401);
    expect((await TICK_GET(t({ headers: { 'x-plan-tick-secret': 'salah' } }))).status).toBe(401);
    expect((await TICK_GET(t({ headers: { authorization: 'Bearer bukan-rahasia' } }))).status).toBe(401);
  });
  it('Fase 5: kepatuhan dan dua rute portal menolak tanpa sesi → 401', async () => {
    expect((await KEPATUHAN(req('/kepatuhan', null))).status).toBe(401);
    const portal = (path: string): Request => new Request(`http://localhost/api/v1/client-portal/brand-deck${path}`);
    expect((await PORTAL_DAFTAR(portal(''))).status).toBe(401);
    expect((await PORTAL_HTML(portal('/1/html'), p({ kid: '1' }))).status).toBe(401);
  });
  it('html: CSP nol host eksternal, font hanya dari data:', () => {
    expect(BRAND_DECK_HTML_CSP).toContain("default-src 'none'");
    expect(BRAND_DECK_HTML_CSP).toContain('font-src data:');
    expect(BRAND_DECK_HTML_CSP).not.toMatch(/https?:/);
  });
  it('id kiriman bukan bilangan bulat positif → 400', async () => {
    expect((await KIRIMAN(req('/kiriman/abc', OWNER), p({ kid: 'abc' }))).status).toBe(400);
  });
});

const URL = process.env.DATABASE_URL;
describe.skipIf(!URL)('brand-deck routes — DB', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = createClient(URL!);
    await sql`delete from clients where id = ${CLIENT}`;
    await sql`
      insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
        sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
      values (${CLIENT}, 'P', 'Toko R', 'Bandung', 'x', 'Kesehatan', 0, 0, 0, 'ZBDR-S', 'ZBDR-S', 'ZBDR-AM', now(), 'ZBDR-AM')`;
  });
  afterAll(async () => {
    await sql`delete from clients where id = ${CLIENT}`;
    await sql.end();
  });

  it('kepatuhan: AM 200 (snake_case), Sales 403', async () => {
    const r = await KEPATUHAN(req('/kepatuhan', OWNER));
    expect(r.status).toBe(200);
    const rows = (await r.json()) as Record<string, unknown>[];
    expect(Array.isArray(rows)).toBe(true);
    for (const x of rows) expect(Object.keys(x)).toContain('siklus_mulai');
    expect((await KEPATUHAN(req('/kepatuhan', sign('ZBDR-S', 'Sales', 'staff')))).status).toBe(403);
  });

  it('portal: token karyawan bukan sesi kontak klien → 403 (realm terpisah, tanpa data)', async () => {
    const internal = new Request('http://localhost/api/v1/client-portal/brand-deck', { headers: { authorization: `Bearer ${OWNER}` } });
    expect((await PORTAL_DAFTAR(internal)).status).toBe(403);
    const html = new Request('http://localhost/api/v1/client-portal/brand-deck/1/html', { headers: { authorization: `Bearer ${OWNER}` } });
    expect((await PORTAL_HTML(html, p({ kid: '1' }))).status).toBe(403);
  });

  it('daftar: pemilik 200 [] (snake_case), AM lain 403', async () => {
    const r = await DAFTAR(req(`?client_id=${CLIENT}`, OWNER));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual([]);
    expect((await DAFTAR(req(`?client_id=${CLIENT}`, LAIN))).status).toBe(403);
  });
  // Validasi isi body ada di domain (dipanggil sesudah `db()`), jadi butuh DB.
  it('alasan kosong → 400 dengan pesan baku', async () => {
    const r = await KEMBALIKAN(req('/kiriman/1/kembalikan', OWNER, 'POST', { alasan: ' ' }), p({ kid: '1' }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: '[alasan wajib diisi]' });
  });
  it('kunci isian tak dikenal → 400 dengan pesan baku', async () => {
    const r = await ISIAN(req('/X/isian', OWNER, 'POST', { kunci: 'bukan', nilai: 'x' }), p({ id: 'X' }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: '[jenis isian tidak dikenal]' });
  });
  it('contract_id kosong → 400', async () => {
    const r = await BUAT(req('', OWNER, 'POST', {}));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]' });
  });
  it('deck tidak ada → 404 dengan pesan baku', async () => {
    const r = await DETAIL(req('/BDK-000000-0000', OWNER), p({ id: 'BDK-000000-0000' }));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: '[brand deck tidak ditemukan]' });
  });
  it('html kiriman tidak ada → 404', async () => {
    const r = await HTML(req('/kiriman/999999999/html?mode=klien', OWNER), p({ kid: '999999999' }));
    expect(r.status).toBe(404);
  });
  it('kiriman tidak ada → 404', async () => {
    const r = await KIRIMAN(req('/kiriman/999999999', OWNER), p({ kid: '999999999' }));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: '[kiriman brand deck tidak ditemukan]' });
  });
});
