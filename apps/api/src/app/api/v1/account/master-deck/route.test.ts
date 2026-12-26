/**
 * /api/v1/account/master-deck/** — M23. Cakupan bisnis (izin per peran, isi =
 * Laporan PDT, bentrok revisi, riwayat, RLS) dibuktikan
 * `packages/domain/src/masterdeck.db.test.ts`; di sini bukti rute menyambungkan
 * auth, parsing body, pemetaan status galat, `*ToWire`, dan header dokumen HTML.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient, type Sql } from '@cdps/db';
import { GET as DAFTAR, POST as BUAT } from './route';
import { GET as DETAIL } from './[id]/route';
import { POST as SUNTING } from './[id]/sunting/route';
import { POST as SEGARKAN } from './[id]/segarkan/route';
import { GET as HTML, MASTER_DECK_HTML_CSP } from './[id]/html/route';
import { POST as ISI_AI, maxDuration as ISI_AI_MAX_DURASI } from './[id]/isi-ai/route';
import { POST as UNGGAH } from './[id]/gambar/route';
import { GET as GAMBAR } from './[id]/gambar/[gid]/route';
import { GET as SARAN } from './saran/route';
import { MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP } from '@/lib/masterdeck-storage';
import { MASTERDECK_LLM_MAX_DURASI_DETIK, masterDeckLlmAktif, modelMasterDeckLlm, MODEL_MASTERDECK_LLM } from '@/lib/masterdeck-llm';

const SECRET = 'test-jwt-secret-master-deck';
const prevSecret = process.env.SUPABASE_JWT_SECRET;
const b64 = (x: string): string => Buffer.from(x).toString('base64url');
function sign(employeeId: string, division: string, level: string, od = false): string {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify({ app_metadata: { employee_id: employeeId, division, level, od, director: false }, exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
const req = (path: string, token: string | null, method = 'GET', body?: unknown): Request =>
  new Request(`http://localhost/api/v1/account/master-deck${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const p = (id: string): { params: Promise<{ id: string }> } => ({ params: Promise.resolve({ id }) });
const pg = (id: string, gid: string): { params: Promise<{ id: string; gid: string }> } => ({ params: Promise.resolve({ id, gid }) });

const OWNER = sign('ZMDR-AM', 'Account', 'staff');
const LAIN = sign('ZMDR-AM2', 'Account', 'staff');
const SALES = sign('ZMDR-S', 'Sales', 'staff');
const OD = sign('ZMDR-OD', 'HR', 'staff', true);
const CLIENT = 'ZMDR-CLI-0001';

beforeAll(() => { process.env.SUPABASE_JWT_SECRET = SECRET; });
afterAll(() => {
  if (prevSecret === undefined) delete process.env.SUPABASE_JWT_SECRET;
  else process.env.SUPABASE_JWT_SECRET = prevSecret;
});

describe('master-deck routes — tanpa DB', () => {
  it('tanpa token → 401 di semua rute', async () => {
    expect((await DAFTAR(req('', null))).status).toBe(401);
    expect((await BUAT(req('', null, 'POST', {}))).status).toBe(401);
    expect((await DETAIL(req('/X', null), p('X'))).status).toBe(401);
    expect((await SUNTING(req('/X/sunting', null, 'POST', {}), p('X'))).status).toBe(401);
    expect((await SEGARKAN(req('/X/segarkan', null, 'POST', {}), p('X'))).status).toBe(401);
    expect((await HTML(req('/X/html', null), p('X'))).status).toBe(401);
    expect((await ISI_AI(req('/X/isi-ai', null, 'POST', {}), p('X'))).status).toBe(401);
    expect((await UNGGAH(req('/X/gambar', null, 'POST', {}), p('X'))).status).toBe(401);
    expect((await GAMBAR(req('/X/gambar/1', null), pg('X', '1'))).status).toBe(401);
    expect((await SARAN(req('/saran?client_platform_id=1', null))).status).toBe(401);
  });

  describe('isi-ai (M23 §4.4) — mati secara bawaan', () => {
    const simpan = { flag: process.env.MASTERDECK_LLM_ENABLED, key: process.env.ANTHROPIC_API_KEY, model: process.env.MASTERDECK_LLM_MODEL };
    const pulih = (k: string, v: string | undefined): void => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    afterAll(() => {
      pulih('MASTERDECK_LLM_ENABLED', simpan.flag);
      pulih('ANTHROPIC_API_KEY', simpan.key);
      pulih('MASTERDECK_LLM_MODEL', simpan.model);
    });

    it('butuh flag DAN kunci; salah satu saja → 503 berpesan BI, model tidak dipanggil', async () => {
      const kombinasi: [string | undefined, string | undefined][] = [[undefined, undefined], ['1', undefined], [undefined, 'kunci-uji'], ['true', 'kunci-uji'], ['1', '  ']];
      for (const [flag, key] of kombinasi) {
        pulih('MASTERDECK_LLM_ENABLED', flag);
        pulih('ANTHROPIC_API_KEY', key);
        expect(masterDeckLlmAktif()).toBe(false);
        const r = await ISI_AI(req('/X/isi-ai', OWNER, 'POST', { revisi: 0 }), p('X'));
        expect(r.status).toBe(503);
        expect(await r.json()).toEqual({ error: '[pengisian narasi dengan AI belum diaktifkan]' });
      }
      pulih('MASTERDECK_LLM_ENABLED', '1');
      pulih('ANTHROPIC_API_KEY', 'kunci-uji');
      expect(masterDeckLlmAktif()).toBe(true);
    });

    it('model bawaan Sonnet; bisa diganti lewat env; maxDuration rute = konstanta pustaka', () => {
      pulih('MASTERDECK_LLM_MODEL', undefined);
      expect(modelMasterDeckLlm()).toBe(MODEL_MASTERDECK_LLM);
      expect(MODEL_MASTERDECK_LLM).toBe('claude-sonnet-5-6');
      pulih('MASTERDECK_LLM_MODEL', ' model-lain ');
      expect(modelMasterDeckLlm()).toBe('model-lain');
      expect(ISI_AI_MAX_DURASI).toBe(MASTERDECK_LLM_MAX_DURASI_DETIK);
    });
  });
  it('client_platform_id bukan bilangan bulat positif → 400', async () => {
    expect((await DAFTAR(req('?client_platform_id=abc', OWNER))).status).toBe(400);
    expect((await DAFTAR(req('?client_platform_id=0', OWNER))).status).toBe(400);
  });
  it('saran: client_platform_id wajib bilangan bulat positif → 400', async () => {
    for (const q of ['', '?client_platform_id=abc', '?client_platform_id=0']) expect((await SARAN(req(`/saran${q}`, OWNER))).status).toBe(400);
  });
  it('html: CSP nol host eksternal dan tidak bisa memanggil jaringan', () => {
    expect(MASTER_DECK_HTML_CSP).toContain("default-src 'none'");
    expect(MASTER_DECK_HTML_CSP).toContain("connect-src 'none'");
    expect(MASTER_DECK_HTML_CSP).toContain("frame-ancestors 'self'");
    expect(MASTER_DECK_HTML_CSP).not.toMatch(/https?:/);
  });
});

const URL = process.env.DATABASE_URL;
describe.skipIf(!URL)('master-deck routes — DB', () => {
  let sql: Sql;
  let cp = 0;
  let id = '';
  const bersihkan = async (): Promise<void> => {
    await sql`truncate master_deck_gambar, master_deck_revisi, master_deck`;
    await sql`delete from client_platforms where client_id = ${CLIENT}`;
    await sql`delete from clients where id = ${CLIENT}`;
  };
  beforeAll(async () => {
    sql = createClient(URL!);
    for (const [e, d] of [['ZMDR-AM', 'Account'], ['ZMDR-AM2', 'Account'], ['ZMDR-S', 'Sales'], ['ZMDR-OD', 'HR']] as const) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${e}, ${e}, ${`${e}@mea.id`}, ${d}, ${`ZMDR-${d}`}, true, 'ZMDR-SEED') on conflict (employee_id) do nothing`;
    }
    await bersihkan();
    await sql`
      insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
        sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
      values (${CLIENT}, 'P', 'Toko MDR', 'Bandung', 'x', 'Kesehatan', 0, 0, 0, 'ZMDR-S', 'ZMDR-S', 'ZMDR-AM', now(), 'ZMDR-AM')`;
    const [r] = await sql<{ id: number }[]>`
      insert into client_platforms (client_id, platform, active, created_by) values (${CLIENT}, 'TikTok Shop', true, 'ZMDR-AM') returning id::int as id`;
    cp = r.id;
  });
  afterAll(async () => {
    await bersihkan();
    await sql`delete from employees where employee_id like 'ZMDR-%'`;
    await sql.end();
  });

  it('buat: body kosong → 400 pesan baku; mode/periode salah → 400 pesan khusus; AM lain → 403', async () => {
    let r = await BUAT(req('', OWNER, 'POST', {}));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]' });
    r = await BUAT(req('', OWNER, 'POST', { client_platform_id: cp, mode: 'weekly', periode_mulai: '2026-11-18' }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: '[periode weekly harus berupa tanggal hari Senin (YYYY-MM-DD)]' });
    r = await BUAT(req('', OWNER, 'POST', { client_platform_id: cp, mode: 'tahunan', periode_mulai: '2026-11-01' }));
    expect(await r.json()).toEqual({ error: "[mode deck harus 'onboarding', 'weekly', 'monthly', atau 'lite']" });
    expect((await BUAT(req('', LAIN, 'POST', { client_platform_id: cp, mode: 'onboarding', periode_mulai: '2026-11-01' }))).status).toBe(403);
    expect((await BUAT(req('', SALES, 'POST', { client_platform_id: cp, mode: 'onboarding', periode_mulai: '2026-11-01' }))).status).toBe(403);
  });

  it('buat → 201 snake_case; toko tanpa data PDT tetap jadi deck (bidang angka [perlu data]); duplikat → 409', async () => {
    const r = await BUAT(req('', OWNER, 'POST', { client_platform_id: cp, mode: 'onboarding', periode_mulai: '2026-11-01' }));
    expect(r.status).toBe(201);
    const d = (await r.json()) as Record<string, unknown> & { slide: Record<string, unknown>[]; total: Record<string, number> };
    id = d.id as string;
    expect(id).toMatch(/^MDK-\d{6}-\d{4}$/);
    expect(Object.keys(d).sort()).toEqual(['boleh_sunting', 'client_id', 'client_platform_id', 'created_at', 'created_by', 'data_disegarkan_pada',
      'id', 'klien_nama', 'mode', 'periode_mulai', 'periode_selesai', 'platform', 'revisi', 'slide', 'total', 'updated_at', 'updated_by']);
    expect(d).toMatchObject({ client_id: CLIENT, client_platform_id: cp, klien_nama: 'Toko MDR', platform: 'TikTok Shop', mode: 'onboarding',
      periode_mulai: '2026-11-01', periode_selesai: '2026-11-30', revisi: 0, boleh_sunting: true });
    expect(d.slide).toHaveLength(22);
    expect(Object.keys(d.slide[1]).sort()).toEqual(['contoh', 'dalam_mode', 'data', 'isian', 'judul', 'kunci', 'nomor', 'panduan', 'perlu_data', 'tampil', 'usulan', 'usulan_ai']);
    expect(Object.keys(d.total).sort()).toEqual(['contoh', 'data', 'isian', 'perlu_data', 'usulan', 'usulan_ai']);
    expect(d.total.perlu_data).toBeGreaterThan(20);

    const dupe = await BUAT(req('', OWNER, 'POST', { client_platform_id: cp, mode: 'onboarding', periode_mulai: '2026-11-01' }));
    expect(dupe.status).toBe(409);
    expect(await dupe.json()).toEqual({ error: '[master deck untuk toko, mode, dan periode ini sudah ada]' });
  });

  it('daftar & detail: pemilik, Sales PIC, dan OD membaca; AM lain tidak', async () => {
    const r = await DAFTAR(req(`?client_id=${CLIENT}`, OWNER));
    expect(r.status).toBe(200);
    const rows = (await r.json()) as Record<string, unknown>[];
    expect(rows.map((x) => x.id)).toEqual([id]);
    expect(rows[0]).not.toHaveProperty('slide');
    expect(await (await DAFTAR(req(`?client_id=${CLIENT}`, LAIN))).json()).toEqual([]);
    expect(((await (await DETAIL(req(`/${id}`, SALES), p(id))).json()) as { boleh_sunting: boolean }).boleh_sunting).toBe(false);
    expect((await DETAIL(req(`/${id}`, OD), p(id))).status).toBe(200);
    expect((await DETAIL(req(`/${id}`, LAIN), p(id))).status).toBe(403);
    const t = await DETAIL(req('/MDK-000000-0000', OWNER), p('MDK-000000-0000'));
    expect(t.status).toBe(404);
    expect(await t.json()).toEqual({ error: '[master deck tidak ditemukan]' });
  });

  it('sunting: 200 + HTML slide yang terkena; revisi basi → 409; path salah → 400; pembaca → 403', async () => {
    const r = await SUNTING(req(`/${id}/sunting`, OWNER, 'POST', { revisi: 0, ops: [{ op: 'set', path: 's02.target', nilai: 'Target GMV Rp200 jt' }] }), p(id));
    expect(r.status).toBe(200);
    const h = (await r.json()) as { deck: { revisi: number }; slide_html: { kunci: string; html: string }[]; muat_ulang: boolean };
    expect(h.deck.revisi).toBe(1);
    expect(h.muat_ulang).toBe(false);
    expect(h.slide_html.map((s) => s.kunci)).toEqual(['s02']);
    expect(h.slide_html[0].html).toContain('Target GMV Rp200 jt');

    const basi = await SUNTING(req(`/${id}/sunting`, OWNER, 'POST', { revisi: 0, ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] }), p(id));
    expect(basi.status).toBe(409);
    expect(await basi.json()).toEqual({ error: '[deck sudah diubah orang lain — muat ulang lalu ulangi perubahan Anda]' });
    const salah = await SUNTING(req(`/${id}/sunting`, OWNER, 'POST', { revisi: 1, ops: [{ op: 'set', path: 's99.x', nilai: 'x' }] }), p(id));
    expect(salah.status).toBe(400);
    expect(await salah.json()).toEqual({ error: '[bagian deck yang disunting tidak ditemukan]' });
    expect((await SUNTING(req(`/${id}/sunting`, OWNER, 'POST', { revisi: 1 }), p(id))).status).toBe(400);
    for (const t of [SALES, OD, LAIN]) {
      expect((await SUNTING(req(`/${id}/sunting`, t, 'POST', { revisi: 1, ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] }), p(id))).status).toBe(403);
    }
  });

  it('segarkan: 200 muat_ulang; pembaca → 403', async () => {
    expect((await SEGARKAN(req(`/${id}/segarkan`, SALES, 'POST', { revisi: 1 }), p(id))).status).toBe(403);
    const r = await SEGARKAN(req(`/${id}/segarkan`, OWNER, 'POST', { revisi: 1 }), p(id));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ muat_ulang: true, slide_html: [], deck: { revisi: 2 } });
  });

  it('html: baca untuk pembaca (tanpa perangkat sunting), sunting hanya penulis; header aman', async () => {
    const baca = await HTML(req(`/${id}/html`, SALES), p(id));
    expect(baca.status).toBe(200);
    expect(baca.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(baca.headers.get('content-security-policy')).toBe(MASTER_DECK_HTML_CSP);
    expect(baca.headers.get('cache-control')).toBe('private, no-store');
    expect(baca.headers.get('x-content-type-options')).toBe('nosniff');
    const teks = await baca.text();
    expect(teks).toContain('Target GMV Rp200 jt');
    expect(teks).not.toContain('contenteditable');

    expect((await HTML(req(`/${id}/html?sunting=1`, SALES), p(id))).status).toBe(403);
    expect((await HTML(req(`/${id}/html`, LAIN), p(id))).status).toBe(403);
    const sunting = await HTML(req(`/${id}/html?sunting=1`, OWNER), p(id));
    expect(await sunting.text()).toContain('contenteditable');
    const unduh = await HTML(req(`/${id}/html?download=1`, OWNER), p(id));
    expect(unduh.headers.get('content-disposition')).toBe('attachment; filename="MasterDeck-Onboarding-Toko-MDR-20261101.html"');
    expect((await HTML(req('/MDK-000000-0000/html', OWNER), p('MDK-000000-0000'))).status).toBe(404);
  });

  it('isi-ai (fitur aktif): 404/403/409/400 dijawab SEBELUM model dipanggil — deck tanpa data toko tidak dikirim ke model', async () => {
    const simpan = { flag: process.env.MASTERDECK_LLM_ENABLED, key: process.env.ANTHROPIC_API_KEY };
    process.env.MASTERDECK_LLM_ENABLED = '1';
    process.env.ANTHROPIC_API_KEY = 'kunci-uji-tidak-pernah-dipakai';
    try {
      const [{ revisi }] = await sql<{ revisi: number }[]>`select revisi from master_deck where id = ${id}`;
      expect((await ISI_AI(req('/MDK-000000-0000/isi-ai', OWNER, 'POST', { revisi: 0 }), p('MDK-000000-0000'))).status).toBe(404);
      expect((await ISI_AI(req(`/${id}/isi-ai`, LAIN, 'POST', { revisi }), p(id))).status).toBe(403);
      expect((await ISI_AI(req(`/${id}/isi-ai`, SALES, 'POST', { revisi }), p(id))).status).toBe(403);
      expect((await ISI_AI(req(`/${id}/isi-ai`, OWNER, 'POST', { revisi: revisi + 7 }), p(id))).status).toBe(409);
      const r = await ISI_AI(req(`/${id}/isi-ai`, OWNER, 'POST', { revisi }), p(id));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: '[deck ini belum punya data toko — AI tidak mengisi narasi tanpa data]' });
      const [sesudah] = await sql<{ revisi: number }[]>`select revisi from master_deck where id = ${id}`;
      expect(sesudah.revisi).toBe(revisi);
    } finally {
      if (simpan.flag === undefined) delete process.env.MASTERDECK_LLM_ENABLED; else process.env.MASTERDECK_LLM_ENABLED = simpan.flag;
      if (simpan.key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = simpan.key;
    }
  });

  describe('Master Deck Lite (PRD §2A)', () => {
    const awal = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
    const pulih = (k: string, v: string | undefined): void => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    const gudang = new Map<string, Uint8Array>();
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 3)]);
    let lite = '';
    beforeAll(() => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://penyimpanan.uji';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'kunci-uji';
      vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
        if (i?.method === 'POST') { gudang.set(u, new Uint8Array(i.body as unknown as Uint8Array)); return new Response('{}'); }
        const b = gudang.get(u);
        return b ? new Response(b as unknown as BodyInit) : new Response('', { status: 404 });
      });
    });
    afterAll(() => {
      vi.unstubAllGlobals();
      pulih('NEXT_PUBLIC_SUPABASE_URL', awal.url);
      pulih('SUPABASE_SERVICE_ROLE_KEY', awal.key);
    });

    it('saran → bentuk snake_case; AM lain → 403', async () => {
      const r = await SARAN(req(`/saran?client_platform_id=${cp}`, OWNER));
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ lite: false, layanan: [], alasan: 'Klien ini belum punya layanan aktif, jadi bentuk deck belum bisa disarankan dari paketnya.' });
      expect((await SARAN(req(`/saran?client_platform_id=${cp}`, LAIN))).status).toBe(403);
    });

    it('buat mode lite → 201, 24 slide', async () => {
      const r = await BUAT(req('', OWNER, 'POST', { client_platform_id: cp, mode: 'lite', periode_mulai: '2026-11-01' }));
      expect(r.status).toBe(201);
      const d = (await r.json()) as { id: string; mode: string; slide: unknown[] };
      expect(d.mode).toBe('lite');
      expect(d.slide).toHaveLength(24);
      lite = d.id;
    });

    it('unggah: isi kosong/bukan gambar/kebesaran → 400; pembaca → 403; basi → 409; tanpa penyimpanan → 503', async () => {
      const kirim = (tok: string, body: unknown) => UNGGAH(req(`/${lite}/gambar`, tok, 'POST', body), p(lite));
      const data = png.toString('base64');
      expect(await (await kirim(OWNER, {})).json()).toEqual({ error: '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]' });
      expect((await kirim(OWNER, { revisi: 0, slot: 't05.gambar.0', data_base64: Buffer.from('<svg></svg>'.repeat(9)).toString('base64') })).status).toBe(400);
      const besar = await kirim(OWNER, { revisi: 0, slot: 't05.gambar.0', data_base64: 'A'.repeat(4_194_308) });
      expect(besar.status).toBe(400);
      expect(((await besar.json()) as { error: string }).error).toContain('3 MB');
      expect((await kirim(SALES, { revisi: 0, slot: 't05.gambar.0', data_base64: data })).status).toBe(403);
      expect((await kirim(OWNER, { revisi: 9, slot: 't05.gambar.0', data_base64: data })).status).toBe(409);
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      const r = await kirim(OWNER, { revisi: 0, slot: 't05.gambar.0', data_base64: data });
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'kunci-uji';
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP });
      expect(gudang.size).toBe(0);
    });

    it('unggah → slide memuat alamat gambar; GET gambar = byte yang sama, privat, nosniff; AM lain → 403', async () => {
      const r = await UNGGAH(req(`/${lite}/gambar`, OWNER, 'POST', { revisi: 0, slot: 't05.gambar.0', data_base64: png.toString('base64') }), p(lite));
      expect(r.status).toBe(200);
      const h = (await r.json()) as { deck: { revisi: number }; slide_html: { kunci: string; html: string }[]; muat_ulang: boolean };
      expect(h.deck.revisi).toBe(1);
      expect(h.slide_html.map((x) => x.kunci)).toEqual(['t05']);
      const gid = /\/gambar\/(\d+)"/.exec(h.slide_html[0].html)?.[1] ?? '';
      const g = await GAMBAR(req(`/${lite}/gambar/${gid}`, SALES), pg(lite, gid));
      expect(g.status).toBe(200);
      expect(g.headers.get('content-type')).toBe('image/png');
      expect(g.headers.get('x-content-type-options')).toBe('nosniff');
      expect(g.headers.get('cache-control')).toMatch(/^private,/);
      expect(Buffer.from(await g.arrayBuffer()).equals(png)).toBe(true);
      expect((await GAMBAR(req(`/${lite}/gambar/${gid}`, LAIN), pg(lite, gid))).status).toBe(403);
      expect((await GAMBAR(req(`/${id}/gambar/${gid}`, OWNER), pg(id, gid))).status).toBe(404);
    });

    it('catatan=1: dokumen internal untuk Lite; deck Lengkap → 400; tampilan cetak tanpa catatan', async () => {
      const c = await HTML(req(`/${lite}/html?catatan=1`, OWNER), p(lite));
      expect(c.status).toBe(200);
      expect(c.headers.get('content-security-policy')).toBe(MASTER_DECK_HTML_CSP);
      expect(await c.text()).toContain('CATATAN INTERNAL');
      expect(await (await HTML(req(`/${lite}/html`, OWNER), p(lite))).text()).not.toMatch(/PANDUAN BICARA|CATATAN INTERNAL/i);
      expect((await HTML(req(`/${id}/html?catatan=1`, OWNER), p(id))).status).toBe(400);
    });
  });
});
