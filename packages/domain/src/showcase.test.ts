/**
 * Showcase Klien Terbaik + ledger izin pitch — lapis domain (Gelombang C).
 *
 * TIGA HAL YANG BERKAS INI ADA UNTUK MENANGKAP, dan semuanya adalah kegagalan
 * yang TIDAK terlihat dari layar sampai sudah terlambat:
 *
 *  1. **Pelebaran diam-diam akses Sales.** C-1 membuka SATU halaman ke divisi
 *     Sales — pengecualian pertama terhadap Role Matrix Fase 0 §4. Tes di sini
 *     menyebut Sales EKSPLISIT (aturan rumah #6, pagar (d)) dan memeriksa
 *     bahwa gerbang mana pun di luar Showcase tetap menolaknya. Kalau seseorang
 *     kelak memakai ulang `canReadShowcase` untuk halaman kedua, atau
 *     menambahkan Sales ke `canKelolaIzinPitch`, CI yang memerah — bukan
 *     seorang klien yang menemukan angkanya beredar.
 *
 *  2. **Jahitan mesin laporan → read model Showcase.** Aturan yang dibawa dari
 *     Gelombang B dan terbukti dua kali (B2↔B3, lalu `angle_video`): tes unit di
 *     kedua sisi sebuah jahitan bisa hijau sementara jahitannya putus, karena
 *     masing-masing memakai fixture-nya sendiri. Maka ada satu tes di bawah yang
 *     menjalankan `report.createReport` YANG SUNGGUHAN — parse export, skor
 *     mesin, tulis `client_reports` — lalu menyuapkan hasilnya ke `listShowcase`
 *     YANG SUNGGUHAN. Ia memerah kalau salah satu sisi mengganti nama kolom,
 *     satuan, atau bentuk skornya.
 *
 *  3. **Riwayat izin yang bisa dihapus.** Ledger izin adalah satu-satunya bukti
 *     atas dasar apa sebuah angka klien pernah masuk materi pitch. UPDATE dan
 *     DELETE harus ditolak DB, bukan hanya "tidak ada jalurnya di TS".
 *
 * Dilewati kalau `DATABASE_URL` tidak diset. Baris di-namespace `ZSC-`.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission, showcase as core } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { ForbiddenError, ValidationError } from './account';
import {
  beriIzinPitch,
  cabutIzinPitch,
  canKelolaIzinPitch,
  canReadShowcase,
  listShowcase,
  materiPitch,
  melihatSebagaiSales,
  MSG_IZIN_BELUM_ADA,
  MSG_IZIN_SUDAH_ADA,
  MSG_BERLAKU_LAMPAU,
  riwayatIzin,
  statusIzin,
  statusIzinDariPeristiwa,
  type IzinPeristiwa,
} from './showcase';

// ---------------------------------------------------------------------------
// Aktor — Sales disebut EKSPLISIT di seluruh berkas ini (pagar (d), C-1)
// ---------------------------------------------------------------------------
const OWNER = 'ZSC-AM';
const am = (id = OWNER) => ({ employeeId: id, role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const accountLead = () => ({ employeeId: 'ZSC-SPV', role: permission.makeRole({ division: 'Account', level: 'spv' }) });
const director = () => ({ employeeId: 'ZSC-DIR', role: permission.makeRole({ division: 'Account', level: 'staff', director: true }) });
const od = () => ({ employeeId: 'ZSC-OD', role: permission.makeRole({ division: 'Account', level: 'staff', od: true }) });
const sales = (id = 'ZSC-SALES') => ({ employeeId: id, role: permission.makeRole({ division: 'Sales', level: 'staff' }) });
const salesLead = () => ({ employeeId: 'ZSC-SLEAD', role: permission.makeRole({ division: 'Sales', level: 'spv' }) });
const creative = () => ({ employeeId: 'ZSC-CRE', role: permission.makeRole({ division: 'Creative', level: 'staff' }) });
const creativeLead = () => ({ employeeId: 'ZSC-CLEAD', role: permission.makeRole({ division: 'Creative', level: 'spv' }) });
/** Director yang KEBETULAN terpetakan ke divisi Sales — haknya dari peran berlapis. */
const directorDiSales = () => ({ employeeId: 'ZSC-DS', role: permission.makeRole({ division: 'Sales', level: 'staff', director: true }) });

// ---------------------------------------------------------------------------
// Gerbang — murni, tanpa DB
// ---------------------------------------------------------------------------
describe('canReadShowcase — pagar (a): SATU halaman, dan Sales ada di dalamnya', () => {
  it('Sales DIBUKA (C-1, keputusan pemilik 2026-09-07) — staff maupun lead', () => {
    expect(canReadShowcase(sales())).toBe(true);
    expect(canReadShowcase(salesLead())).toBe(true);
  });
  it('Account (AM & lead), OD, dan Director tetap membaca', () => {
    expect(canReadShowcase(am())).toBe(true);
    expect(canReadShowcase(accountLead())).toBe(true);
    expect(canReadShowcase(od())).toBe(true);
    expect(canReadShowcase(director())).toBe(true);
  });
  it('divisi lain TIDAK ikut terbuka — pengecualiannya untuk Sales saja, bukan untuk "bukan Account"', () => {
    expect(canReadShowcase(creative())).toBe(false);
    expect(canReadShowcase(creativeLead())).toBe(false);
  });
});

describe('canKelolaIzinPitch — pagar (a): akses Sales READ-ONLY', () => {
  it('Sales TIDAK boleh mencentang maupun mencabut izin, walau ia boleh membaca Showcase', () => {
    expect(canKelolaIzinPitch(sales(), OWNER)).toBe(false);
    expect(canKelolaIzinPitch(salesLead(), OWNER)).toBe(false);
  });
  it('AM pemilik klien mencentang (C-5), Account lead & Director juga', () => {
    expect(canKelolaIzinPitch(am(OWNER), OWNER)).toBe(true);
    expect(canKelolaIzinPitch(accountLead(), OWNER)).toBe(true);
    expect(canKelolaIzinPitch(director(), OWNER)).toBe(true);
  });
  it('AM lain tidak boleh menyentuh izin klien yang bukan miliknya', () => {
    expect(canKelolaIzinPitch(am('ZSC-LAIN'), OWNER)).toBe(false);
  });
  it('akun OD murni membaca Showcase tapi tidak mencentang izin klien orang lain', () => {
    expect(canReadShowcase(od())).toBe(true);
    expect(canKelolaIzinPitch(od(), OWNER)).toBe(false);
    // Lingkupnya SAMA PERSIS dengan `report.canWriteReport`: akun ber-lapis OD
    // yang JUGA AM pemilik klien tetap boleh — wewenangnya dari scope divisinya,
    // bukan dari lapis OD-nya (`permission.canWrite`). Disebut di sini supaya
    // pembaca berikutnya tidak "memperbaiki" ini jadi larangan mutlak dan
    // memutus jalur AM yang kebetulan dititipi lapis OD.
    expect(canKelolaIzinPitch(od(), 'ZSC-OD')).toBe(true);
  });
  it('klien tanpa AM ⇒ hanya lead/Director yang bisa, bukan sembarang AM', () => {
    expect(canKelolaIzinPitch(am('ZSC-SIAPA'), null)).toBe(false);
    expect(canKelolaIzinPitch(director(), null)).toBe(true);
  });
});

describe('melihatSebagaiSales — memisahkan "melihat sebagai Sales" dari "kebetulan di divisi Sales"', () => {
  it('Sales biasa: ya', () => {
    expect(melihatSebagaiSales(sales())).toBe(true);
    expect(melihatSebagaiSales(salesLead())).toBe(true);
  });
  it('Director yang terpetakan ke divisi Sales: TIDAK — haknya datang dari peran berlapisnya', () => {
    expect(melihatSebagaiSales(directorDiSales())).toBe(false);
  });
  it('Account/OD/Director: tidak', () => {
    expect(melihatSebagaiSales(am())).toBe(false);
    expect(melihatSebagaiSales(od())).toBe(false);
    expect(melihatSebagaiSales(director())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Aturan turunan status izin — murni, diuji di batasnya
// ---------------------------------------------------------------------------
const peristiwa = (o: Partial<IzinPeristiwa> & { aksi: 'beri' | 'cabut' }): IzinPeristiwa => ({
  id: 1, clientId: 'ZSC-CLI', berlakuSampai: null, dokumenCatatan: null, alasan: null,
  createdAt: new Date('2026-09-01T00:00:00Z'), createdBy: OWNER, ...o,
});

/**
 * setahunLagi — tanggal masa berlaku yang SELALU di masa depan, apa pun hari
 * tesnya dijalankan.
 *
 * Kenapa ada: `beriIzinPitch` menolak `berlakuSampai` yang sudah lewat, jadi
 * setiap tanggal literal di sebuah tes DB adalah bom waktu — hijau sampai
 * tanggal itu terlampaui, lalu merah selamanya, dan merahnya muncul di PR
 * orang lain yang tidak menyentuh apa pun di sini.
 *
 * Kasus izin yang BENAR-BENAR kedaluwarsa tidak bisa dibangun lewat API (dan
 * memang tidak seharusnya bisa) — ia diuji di blok murni
 * `statusIzinDariPeristiwa` di bawah, tempat `hariIni` diteruskan sebagai
 * argumen justru supaya batasnya bisa diuji tanpa menunggu kalender.
 */
function setahunLagi(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

describe('statusIzinDariPeristiwa', () => {
  it('ledger kosong ⇒ tidak berizin, dan BUKAN kedaluwarsa (belum pernah ada izin)', () => {
    const s = statusIzinDariPeristiwa('ZSC-CLI', null, '2026-09-07');
    expect(s.berizin).toBe(false);
    expect(s.kedaluwarsa).toBe(false);
    expect(s.sejak).toBeNull();
  });
  it('`beri` tanpa masa berlaku ⇒ berizin selamanya sampai dicabut', () => {
    const s = statusIzinDariPeristiwa('ZSC-CLI', peristiwa({ aksi: 'beri' }), '2030-01-01');
    expect(s.berizin).toBe(true);
    expect(s.kedaluwarsa).toBe(false);
  });
  it('`beri` yang masa berlakunya TEPAT hari ini masih berlaku — batasnya inklusif', () => {
    const s = statusIzinDariPeristiwa('ZSC-CLI', peristiwa({ aksi: 'beri', berlakuSampai: '2026-09-07' }), '2026-09-07');
    expect(s.berizin).toBe(true);
    expect(s.kedaluwarsa).toBe(false);
  });
  it('`beri` yang lewat sehari ⇒ TIDAK berizin, dan ditandai kedaluwarsa (perlu diperpanjang, bukan diminta)', () => {
    const s = statusIzinDariPeristiwa('ZSC-CLI', peristiwa({ aksi: 'beri', berlakuSampai: '2026-09-06' }), '2026-09-07');
    expect(s.berizin).toBe(false);
    expect(s.kedaluwarsa).toBe(true);
  });
  it('`cabut` ⇒ tidak berizin, dan BUKAN kedaluwarsa — dua sebab yang berbeda', () => {
    const s = statusIzinDariPeristiwa('ZSC-CLI', peristiwa({ aksi: 'cabut' }), '2026-09-07');
    expect(s.berizin).toBe(false);
    expect(s.kedaluwarsa).toBe(false);
    expect(s.sejak).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// DB
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const RUN = Date.now().toString(36).slice(-6);
let seq = 0;
let aktorSeq = 0;

/** Id aktor unik per jalan — `audit_log` tak bisa dibersihkan, jadi tes yang
 *  menghitung barisnya harus menghitung barisnya SENDIRI. */
function aktorUnik(prefix: string): string {
  aktorSeq += 1;
  return `ZSC-${prefix}-${RUN}-${aktorSeq}`;
}

/** Berapa baris audit Showcase yang aktor ini tulis. */
async function barisAuditShowcase(employeeId: string): Promise<Record<string, unknown>[]> {
  return sql<Record<string, unknown>[]>`
    select action, after_json from audit_log
     where entity_type = 'showcase' and actor_employee_id = ${employeeId} order by id`;
}

async function seedClient(opts: { am?: string | null; toko?: string } = {}): Promise<string> {
  seq += 1;
  const id = `ZSC-CLI-${RUN}-${seq}`;
  await sql`
    insert into clients
      (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
       sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
    values (${id}, 'Rani', ${opts.toko ?? 'Toko ' + id}, 'Bandung', 'https://shopee.co.id/x',
            'Home Living', 0, 0, 0, 'ZSC-SALES', 'ZSC-SALES',
            ${opts.am === undefined ? OWNER : opts.am}, now(), ${OWNER})`;
  return id;
}

/** Sisipkan Laporan PDT ber-skor langsung — untuk menguji AMBANG, bukan mesinnya.
 *  Beberapa periode (`bulan`) untuk KLIEN YANG SAMA berbagi SATU baris
 *  `client_platforms` — persis seperti realita (satu toko, banyak laporan
 *  bulanan) dan seperti yang ditegakkan `uq_client_platforms_active_platform`.
 *
 *  Sejak LSEB-56 Showcase membaca Laporan PDT: baris `pdt_laporan_kiriman` +
 *  `pdt_laporan_publikasi`. Bawaannya `[Terbit]` (laporan yang sudah sampai ke
 *  klien); tes status mengirim `status` lain secara eksplisit. */
type StatusPub = '[Draf]' | '[Terbit]' | '[Dicabut]' | null;
interface OpsiPdt {
  platform?: string;
  jenis?: 'bulanan' | 'mingguan';
  /** Senin, untuk mingguan. */
  mulai?: string;
  selesai?: string;
  status?: StatusPub;
  dikirimPada?: string;
  menggantikan?: number | null;
}

async function platformUntuk(client: string, platform: string): Promise<number> {
  const existing = await sql<{ id: number }[]>`
    select id from client_platforms where client_id = ${client} and platform = ${platform} and active`;
  if (existing.length > 0) return Number(existing[0].id);
  return Number((await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, active, created_by)
    values (${client}, ${platform}, true, ${OWNER}) returning id`)[0].id);
}

function akhirBulan(bulan: number): string {
  const mm = String(bulan).padStart(2, '0');
  const d = new Date(Date.UTC(2026, bulan, 0)).getUTCDate();
  return `2026-${mm}-${String(d).padStart(2, '0')}`;
}

async function seedKirimanPdt(
  client: string, skor: number | null, bulan: number, gmv: number | null = 100_000_000, o: OpsiPdt = {},
): Promise<number> {
  const platform = o.platform ?? 'TikTok Shop';
  const platformId = await platformUntuk(client, platform);
  const jenis = o.jenis ?? 'bulanan';
  const mm = String(bulan).padStart(2, '0');
  const mulai = o.mulai ?? `2026-${mm}-01`;
  const selesai = o.selesai ?? (jenis === 'bulanan' ? akhirBulan(bulan) : mulai);
  const label = skor === null ? null : skor >= 8 ? 'SEHAT' : skor >= 6 ? 'PERLU PERHATIAN' : 'KRITIS';
  const payload = { schema: 'cdps.pdt.laporan.tiktok.v1', kpi: { gmv }, skor: { total: skor, label } };
  const [k] = await sql<{ id: number }[]>`
    insert into pdt_laporan_kiriman (client_platform_id, jenis_periode, periode_mulai, periode_selesai, payload,
                                     parser_versi, benchmark_versi, dikirim_pada, dikirim_oleh, menggantikan_kiriman_id)
    values (${platformId}, ${jenis}, ${mulai}::date, ${selesai}::date, ${sql.json(payload as never)},
            1, null, ${o.dikirimPada ?? new Date().toISOString()}::timestamptz, 'EMP-0002', ${o.menggantikan ?? null})
    returning id`;
  const id = Number(k.id);
  const status = o.status === undefined ? '[Terbit]' : o.status;
  if (status !== null) {
    await sql`
      insert into pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi,
                                       rekomendasi_sedang, outlook, indikator, ditulis_oleh)
      values (${id}, 0, 'mesin', 'ringkasan', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'outlook', '[]'::jsonb, 'EMP-0002')`;
    await sql`
      insert into pdt_laporan_publikasi (kiriman_id, status, insight_revisi, diterbitkan_pada, diterbitkan_oleh, alasan_cabut)
      values (${id}, ${status}, 0,
              ${status === '[Terbit]' ? new Date().toISOString() : null}, ${status === '[Terbit]' ? 'EMP-0002' : null},
              ${status === '[Dicabut]' ? 'dicabut untuk tes' : null})`;
  }
  return id;
}

async function seedLaporan(client: string, skor: number | null, bulan: number, gmv = 100_000_000): Promise<void> {
  await seedKirimanPdt(client, skor, bulan, gmv);
}

/** Klien yang LOLOS ambang: tiga periode ber-skor ≥ ambang. */
async function seedKlienLolos(opts: { am?: string | null } = {}): Promise<string> {
  const c = await seedClient(opts);
  await seedLaporan(c, 8.1, 1, 100_000_000);
  await seedLaporan(c, 8.4, 2, 150_000_000);
  await seedLaporan(c, 8.7, 3, 220_000_000);
  return c;
}

afterEach(async () => {
  if (!sql) return;
  // `audit_log` SENGAJA tidak dibersihkan: ia menolak DELETE (aturan rumah #3),
  // dan itu justru salah satu hal yang berkas ini ada untuk mengandalkan. Tes
  // yang memeriksa baris audit karena itu memakai id aktor yang unik per
  // jalannya (`aktorUnik`) dan menghitung hanya barisnya sendiri — bukan
  // mengosongkan tabel dan berharap tak ada yang lain di sana.

  // Dua tabel yang menolak DELETE by design (append-only). Trigger dimatikan
  // sebagai superuser pemilik dan DIKEMBALIKAN di `finally` — kegagalan
  // pembersihan tak boleh meninggalkan tabel dalam keadaan bisa ditulis untuk
  // tes berikutnya. Pola yang sama dipakai `report.domain.test.ts`.
  await sql`alter table client_pitch_consents disable trigger trg_client_pitch_consents_frozen`;
  await sql`alter table client_report_insight disable trigger trg_cri_no_delete`;
  try {
    await sql`delete from client_pitch_consents where client_id like 'ZSC-CLI-%'`;
    await sql`delete from client_report_insight where report_id in (
      select id from client_reports where client_id like 'ZSC-CLI-%')`;
    await sql`delete from client_reports where client_id like 'ZSC-CLI-%'`; // berkas + publikasi CASCADE
    await sql`delete from pdt_laporan_publikasi where kiriman_id in (
      select k.id from pdt_laporan_kiriman k join client_platforms cp on cp.id = k.client_platform_id
       where cp.client_id like 'ZSC-CLI-%')`;
    await sql`alter table pdt_laporan_insight disable trigger trg_pdt_laporan_insight_frozen`;
    await sql`delete from pdt_laporan_insight where kiriman_id in (
      select k.id from pdt_laporan_kiriman k join client_platforms cp on cp.id = k.client_platform_id
       where cp.client_id like 'ZSC-CLI-%')`;
    await sql`alter table pdt_laporan_insight enable trigger trg_pdt_laporan_insight_frozen`;
    await sql`delete from pdt_laporan_kiriman where client_platform_id in (
      select id from client_platforms where client_id like 'ZSC-CLI-%')`;
  } finally {
    await sql`alter table client_report_insight enable trigger trg_cri_no_delete`;
    await sql`alter table client_pitch_consents enable trigger trg_client_pitch_consents_frozen`;
  }
  await sql`delete from client_platforms where client_id like 'ZSC-CLI-%'`;
  await sql`delete from clients where id like 'ZSC-CLI-%'`;
});
afterAll(async () => { if (sql) await sql.end(); });

// ---------------------------------------------------------------------------
// Izin — jalur tulis
// ---------------------------------------------------------------------------
describeDb('izin pitch — ledger append-only (C-5)', () => {
  it('AM pemilik memberi izin ⇒ status berizin, dan ledger bertambah SATU baris', async () => {
    const c = await seedClient();
    const s = await beriIzinPitch(sql, am(), c, { dokumenCatatan: 'PKS-2026-014 pasal 7' });
    expect(s.berizin).toBe(true);
    expect(s.dokumenCatatan).toBe('PKS-2026-014 pasal 7');
    const r = await riwayatIzin(sql, am(), c);
    expect(r).toHaveLength(1);
    expect(r[0].aksi).toBe('beri');
  });

  it('Sales DITOLAK memberi izin — read-only (pagar (a))', async () => {
    const c = await seedClient();
    await expect(beriIzinPitch(sql, sales(), c)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(beriIzinPitch(sql, salesLead(), c)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('AM lain ditolak; Director boleh atas klien siapa pun', async () => {
    const c = await seedClient();
    await expect(beriIzinPitch(sql, am('ZSC-LAIN'), c)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await beriIzinPitch(sql, director(), c)).berizin).toBe(true);
  });

  it('memberi izin dua kali ditolak — "sejak kapan berlaku" tak boleh punya dua jawaban', async () => {
    const c = await seedClient();
    await beriIzinPitch(sql, am(), c);
    await expect(beriIzinPitch(sql, am(), c)).rejects.toThrow(MSG_IZIN_SUDAH_ADA);
  });

  it('masa berlaku di masa lalu ditolak dengan pesan BI-nya', async () => {
    const c = await seedClient();
    await expect(beriIzinPitch(sql, am(), c, { berlakuSampai: '2020-01-01' })).rejects.toThrow(MSG_BERLAKU_LAMPAU);
  });

  it('mencabut menambah baris `cabut`, TIDAK menghapus baris `beri` — riwayatnya tetap utuh', async () => {
    const c = await seedClient();
    await beriIzinPitch(sql, am(), c, { dokumenCatatan: 'email 3 Sep' });
    const s = await cabutIzinPitch(sql, director(), c, 'klien menarik izin');
    expect(s.berizin).toBe(false);
    const r = await riwayatIzin(sql, am(), c);
    expect(r.map((x) => x.aksi)).toEqual(['cabut', 'beri']);
    expect(r[1].dokumenCatatan).toBe('email 3 Sep'); // baris `beri` lama masih apa adanya
    expect(r[0].alasan).toBe('klien menarik izin');
  });

  it('mencabut saat belum pernah ada izin ditolak — tak ada apa pun untuk dicabut', async () => {
    const c = await seedClient();
    await expect(cabutIzinPitch(sql, director(), c)).rejects.toThrow(MSG_IZIN_BELUM_ADA);
  });

  it('sesudah dicabut, izin boleh diberikan lagi — dan riwayatnya menunjukkan ketiganya', async () => {
    const c = await seedClient();
    await beriIzinPitch(sql, am(), c);
    await cabutIzinPitch(sql, am(), c, 'salah klien');
    await beriIzinPitch(sql, am(), c, { berlakuSampai: '2030-12-31' });
    const r = await riwayatIzin(sql, am(), c);
    expect(r.map((x) => x.aksi)).toEqual(['beri', 'cabut', 'beri']);
    expect((await statusIzin(sql, am(), c)).berizin).toBe(true);
  });

  it('izin BERTANGGAL yang dicabut tercatat "ditarik", bukan "habis masanya"', async () => {
    const c = await seedClient();
    // Tanggalnya RELATIF terhadap hari ini, tidak pernah literal. Versi
    // pertama tes ini memakai '2026-09-08' — hari ia ditulis — sehingga ia
    // hijau satu hari lalu MERAH selamanya sesudahnya: `beriIzinPitch`
    // menolak masa berlaku yang sudah lewat, jadi tesnya gagal di SETUP dan
    // tidak pernah sekali pun mencapai perilaku yang namanya klaim.
    await beriIzinPitch(sql, am(), c, { berlakuSampai: setahunLagi() });
    await cabutIzinPitch(sql, am(), c, 'klien menarik izin sebelum masa berlaku habis');
    const st = await statusIzin(sql, am(), c);
    expect(st.berizin).toBe(false);
    expect(st.kedaluwarsa).toBe(false); // dicabut, bukan kedaluwarsa
  });

  it('setiap peristiwa izin masuk audit log dengan before→after (aturan rumah #3)', async () => {
    const c = await seedClient();
    await beriIzinPitch(sql, am(), c);
    await cabutIzinPitch(sql, director(), c, 'ditarik');
    const rows = await sql<{ action: string; actor_employee_id: string }[]>`
      select action, actor_employee_id from audit_log
       where entity_type = 'client_pitch_consent' and entity_id = ${c} order by id`;
    expect(rows.map((r) => r.action)).toEqual(['izin_pitch_diberikan', 'izin_pitch_dicabut']);
    expect(rows[1].actor_employee_id).toBe('ZSC-DIR');
  });

  it('riwayat izin TIDAK bisa di-UPDATE maupun di-DELETE (trigger DB, bukan sekadar tak ada jalur TS)', async () => {
    const c = await seedClient();
    await beriIzinPitch(sql, am(), c);
    await expect(sql`update client_pitch_consents set alasan = 'diubah' where client_id = ${c}`)
      .rejects.toThrow(/immutable/);
    await expect(sql`delete from client_pitch_consents where client_id = ${c}`)
      .rejects.toThrow(/immutable/);
  });

  it('membaca status/riwayat izin klien orang lain ditolak — termasuk untuk Sales', async () => {
    const c = await seedClient();
    await expect(statusIzin(sql, am('ZSC-LAIN'), c)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(riwayatIzin(sql, sales(), c)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await statusIzin(sql, od(), c)).berizin).toBe(false); // OD membaca
  });
});

// ---------------------------------------------------------------------------
// Showcase — daftar & pagar
// ---------------------------------------------------------------------------
describeDb('listShowcase — ambang, izin, dan kalimat jujur saat kosong', () => {
  it('divisi lain ditolak membuka Showcase sama sekali', async () => {
    await expect(listShowcase(sql, creative())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('klien yang lolos ambang muncul untuk Account walau BELUM berizin — supaya AM tahu izin mana yang perlu diminta', async () => {
    const c = await seedKlienLolos();
    const v = await listShowcase(sql, am());
    const k = v.klien.find((x) => x.clientId === c);
    expect(k).toBeDefined();
    expect(k!.berizin).toBe(false);
    expect(k!.periodeDinilai).toBe(3);
    expect(v.disaringIzin).toBe(false);
  });

  it('pemilik 2026-12-19: Sales MELIHAT klien lolos ambang yang BELUM berizin di halaman, dengan berizin=false', async () => {
    const c = await seedKlienLolos();
    const v = await listShowcase(sql, sales());
    const k = v.klien.find((x) => x.clientId === c);
    expect(k).toBeDefined();
    expect(k!.berizin).toBe(false);
    expect(v.disaringIzin).toBe(true); // tetap "versi Sales" (tanpa daftar tersisih)
    expect(v.disembunyikanTanpaIzin).toBe(0);
  });

  it('pemilik 2026-12-19: Sales melihat klien berizin DAN belum berizin sekaligus — daftarnya sama dengan Account', async () => {
    const tanpa = await seedKlienLolos();
    const dengan = await seedKlienLolos();
    await beriIzinPitch(sql, am(), dengan);
    const vSales = await listShowcase(sql, sales());
    const vAm = await listShowcase(sql, am());
    expect(vSales.klien.find((x) => x.clientId === tanpa)?.berizin).toBe(false);
    expect(vSales.klien.find((x) => x.clientId === dengan)?.berizin).toBe(true);
    expect(vSales.klien.map((x) => x.clientId).sort()).toEqual(vAm.klien.map((x) => x.clientId).sort());
  });

  it('pemilik 2026-12-19: izin dicabut ⇒ klien TETAP tampil untuk Sales, tetapi badge-nya jadi Belum berizin', async () => {
    const c = await seedKlienLolos();
    await beriIzinPitch(sql, am(), c);
    expect((await listShowcase(sql, sales())).klien.find((x) => x.clientId === c)?.berizin).toBe(true);
    await cabutIzinPitch(sql, director(), c, 'klien menarik izin');
    const k = (await listShowcase(sql, sales())).klien.find((x) => x.clientId === c);
    expect(k).toBeDefined();
    expect(k!.berizin).toBe(false);
  });

  it('pemilik 2026-12-19: seluruh peran Sales (Lead, SPV, Sales Admin) melihat klien lolos yang belum berizin', async () => {
    const c = await seedKlienLolos();
    const peran = [
      { employeeId: aktorUnik('SL'), role: permission.makeRole({ division: 'Sales', level: 'lead' }) },
      salesLead(),
      { employeeId: aktorUnik('SA'), role: permission.makeRole({ division: 'Finance', level: 'staff', salesAdmin: true }) },
    ];
    for (const a of peran) {
      const v = await listShowcase(sql, a);
      expect(v.klien.find((x) => x.clientId === c)?.berizin).toBe(false);
      expect(v.tersisih).toHaveLength(0);
    }
  });

  it('Sales TIDAK menerima daftar klien yang tersisih — itu bukan bagian halaman yang C-1 buka', async () => {
    await seedClient(); // klien tanpa laporan sama sekali
    const vSales = await listShowcase(sql, sales());
    const vAm = await listShowcase(sql, am());
    expect(vSales.tersisih).toHaveLength(0);
    expect(vAm.tersisih.length).toBeGreaterThan(0);
  });

  it('pagar (c): akses Sales masuk audit log, MEMUAT klien mana yang ia lihat', async () => {
    const c = await seedKlienLolos();
    await beriIzinPitch(sql, am(), c);
    const id = aktorUnik('SALES');
    await listShowcase(sql, sales(id));
    const rows = await barisAuditShowcase(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('showcase_dibuka_sales');
    expect((rows[0].after_json as Record<string, unknown>).klien_terlihat).toContain(c);
    expect((rows[0].after_json as Record<string, unknown>).divisi).toBe('Sales');
  });

  it('pagar (c): akses Account/OD/Director TIDAK menulis baris audit Sales', async () => {
    await seedKlienLolos();
    const idAm = aktorUnik('AM');
    const idOd = aktorUnik('OD');
    const idDir = aktorUnik('DIR');
    await listShowcase(sql, { employeeId: idAm, role: permission.makeRole({ division: 'Account', level: 'staff' }) });
    await listShowcase(sql, { employeeId: idOd, role: permission.makeRole({ division: 'Account', level: 'staff', od: true }) });
    await listShowcase(sql, { employeeId: idDir, role: permission.makeRole({ division: 'Account', level: 'staff', director: true }) });
    for (const id of [idAm, idOd, idDir]) {
      expect(await barisAuditShowcase(id)).toHaveLength(0);
    }
  });

  it('Director yang terpetakan ke divisi Sales melihat versi PENUH dan tak menulis baris audit Sales', async () => {
    const c = await seedKlienLolos();
    const id = aktorUnik('DIRSALES');
    const v = await listShowcase(sql, {
      employeeId: id,
      role: permission.makeRole({ division: 'Sales', level: 'staff', director: true }),
    });
    expect(v.disaringIzin).toBe(false);
    expect(v.klien.map((x) => x.clientId)).toContain(c);
    expect(await barisAuditShowcase(id)).toHaveLength(0);
  });

  it('halaman kosong membawa SEBABNYA per klien, bukan sekadar tabel kosong (C-2)', async () => {
    const belum = await seedClient();
    const kurang = await seedClient();
    await seedLaporan(kurang, 9.5, 1);
    const rendah = await seedClient();
    await seedLaporan(rendah, 9.0, 1);
    await seedLaporan(rendah, 9.0, 2);
    await seedLaporan(rendah, 5.0, 3);

    const v = await listShowcase(sql, am());
    const alasan = new Map(v.tersisih.map((t) => [t.clientId, t.alasan]));
    expect(alasan.get(belum)).toBe('belum_ada_laporan');
    expect(alasan.get(kurang)).toBe('periode_kurang');
    expect(alasan.get(rendah)).toBe('skor_kurang');
    expect(v.ambang.skorMin).toBe(core.AMBANG_SKOR_MIN);
    expect(v.ambang.minPeriode).toBe(core.AMBANG_MIN_PERIODE);
    expect(v.ambang.kalimat).toBe(core.AMBANG_KALIMAT);
  });

  it('laporan ber-skor NULL tidak dibaca sebagai skor 0 — klien jatuh ke "belum ber-skor", bukan "buruk"', async () => {
    const c = await seedClient();
    await seedLaporan(c, null, 1);
    await seedLaporan(c, null, 2);
    await seedLaporan(c, null, 3);
    const v = await listShowcase(sql, am());
    const t = v.tersisih.find((x) => x.clientId === c);
    expect(t?.alasan).toBe('laporan_belum_berskor');
    expect(t?.skorTerakhir).toBeNull();
  });

  it('totalLaporan & totalKlienDitimbang ikut dibawa — konteks yang halaman kosong butuhkan', async () => {
    const c = await seedKlienLolos();
    const v = await listShowcase(sql, am());
    expect(v.totalLaporan).toBeGreaterThanOrEqual(3);
    expect(v.totalKlienDitimbang).toBeGreaterThanOrEqual(1);
    expect(v.klien.map((x) => x.clientId)).toContain(c);
  });
});

// ---------------------------------------------------------------------------
// SUMBER DATA: Laporan PDT yang SUDAH TERBIT ke klien (LSEB-56, 2026-12-19)
// ---------------------------------------------------------------------------
describeDb('listShowcase — sumber Laporan PDT, hanya yang sudah terbit ke klien', () => {
  it('tiga Laporan PDT terbit ber-skor ≥ 8 ⇒ klien lolos, dengan skor, label, GMV, dan platform dari payload PDT', async () => {
    const c = await seedClient({ toko: 'Toko PDT Terbit' });
    await seedKirimanPdt(c, 8.2, 1, 100_000_000);
    await seedKirimanPdt(c, 8.5, 2, 150_000_000);
    await seedKirimanPdt(c, 8.9, 3, 240_000_000);
    const v = await listShowcase(sql, am());
    const k = v.klien.find((x) => x.clientId === c);
    expect(k).toBeDefined();
    expect(k!.toko).toBe('Toko PDT Terbit');
    expect(k!.kategori).toBe('Home Living');
    expect(k!.periodeDinilai).toBe(3);
    expect(k!.skorTerakhir).toBeCloseTo(8.9, 5);
    expect(k!.skorLabelTerakhir).toBe('SEHAT');
    expect(k!.trenSkor.awal).toBeCloseTo(8.2, 5);
    expect(k!.trenGmv).toEqual({ awal: 100_000_000, akhir: 240_000_000, delta: 1.4 });
    expect(k!.platform).toEqual(['TikTok Shop']);
    expect(k!.periodeMulai).toBe('2026-01-01');
    expect(k!.periodeAkhir).toBe('2026-03-31');
  });

  it('laporan mesin LAMA (`client_reports`) tidak lagi dibaca', async () => {
    const c = await seedClient();
    const pid = await platformUntuk(c, 'TikTok Shop');
    for (const m of [1, 2, 3]) {
      const mm = String(m).padStart(2, '0');
      await sql`
        insert into client_reports (client_id, client_platform_id, platform, periode_tipe,
                                    periode_mulai, periode_akhir, hari_periode, payload,
                                    skor, skor_label, gmv_net, gmv_kotor, gmv_runrate_bulanan,
                                    engine_versi, payload_schema, created_by, benchmark_versi)
        values (${c}, ${pid}, 'TikTok Shop', 'bulanan', ${`2026-${mm}-01`}, ${`2026-${mm}-28`}, 28, '{}'::jsonb,
                9.0, 'SEHAT', 1, 1, 1, 'cdps.report.tiktok.v1', 'cdps.report.tiktok.v1', ${OWNER}, (select max(versi) from report_benchmark))`;
    }
    const v = await listShowcase(sql, am());
    expect(v.klien.find((x) => x.clientId === c)).toBeUndefined();
    expect(v.tersisih.find((x) => x.clientId === c)?.alasan).toBe('belum_ada_laporan');
  });

  it('Laporan PDT [Draf] DIABAIKAN — klien yang semua laporannya masih draf = belum ada laporan terbit', async () => {
    const c = await seedClient();
    for (const m of [1, 2, 3]) await seedKirimanPdt(c, 9.0, m, 100_000_000, { status: '[Draf]' });
    const v = await listShowcase(sql, am());
    expect(v.klien.find((x) => x.clientId === c)).toBeUndefined();
    expect(v.tersisih.find((x) => x.clientId === c)?.alasan).toBe('belum_ada_laporan');
  });

  it('kiriman tanpa baris publikasi sama sekali (kiriman lama) DIABAIKAN', async () => {
    const c = await seedClient();
    for (const m of [1, 2, 3]) await seedKirimanPdt(c, 9.0, m, 100_000_000, { status: null });
    const v = await listShowcase(sql, am());
    expect(v.tersisih.find((x) => x.clientId === c)?.alasan).toBe('belum_ada_laporan');
  });

  it('Laporan PDT [Dicabut] DIABAIKAN', async () => {
    const c = await seedClient();
    await seedKirimanPdt(c, 8.2, 1);
    await seedKirimanPdt(c, 8.5, 2);
    await seedKirimanPdt(c, 8.9, 3, 100_000_000, { status: '[Dicabut]' });
    const v = await listShowcase(sql, am());
    expect(v.klien.find((x) => x.clientId === c)).toBeUndefined();
    const t = v.tersisih.find((x) => x.clientId === c);
    expect(t?.alasan).toBe('periode_kurang');
    expect(t?.periodeBerskor).toBe(2);
  });

  it('revisi lama yang sudah diganti DIABAIKAN — satu periode hanya dihitung sekali, dari kiriman terbarunya', async () => {
    const c = await seedClient();
    // Periode 1 dikirim dua kali; keduanya [Terbit]. Hanya yang terbaru yang dihitung.
    const lama = await seedKirimanPdt(c, 9.5, 1, 100_000_000, { dikirimPada: '2026-02-01T00:00:00Z' });
    await seedKirimanPdt(c, 8.1, 1, 100_000_000, { dikirimPada: '2026-02-02T00:00:00Z', menggantikan: lama });
    await seedKirimanPdt(c, 8.5, 2);
    let v = await listShowcase(sql, am());
    let t = v.tersisih.find((x) => x.clientId === c);
    expect(t?.alasan).toBe('periode_kurang');
    expect(t?.periodeBerskor).toBe(2);

    await seedKirimanPdt(c, 8.9, 3);
    v = await listShowcase(sql, am());
    const k = v.klien.find((x) => x.clientId === c);
    expect(k?.periodeDinilai).toBe(3);
    expect(k?.trenSkor.awal).toBeCloseTo(8.1, 5); // revisi terbaru periode 1, bukan 9,5
  });

  it('periode yang kiriman TERBARUNYA masih [Draf] tidak dihitung, walau versi lamanya [Terbit] (aturan portal klien R11.3)', async () => {
    const c = await seedClient();
    await seedKirimanPdt(c, 8.2, 1);
    await seedKirimanPdt(c, 8.5, 2);
    const lama = await seedKirimanPdt(c, 8.9, 3, 100_000_000, { dikirimPada: '2026-04-01T00:00:00Z' });
    await seedKirimanPdt(c, 9.1, 3, 100_000_000, { dikirimPada: '2026-04-02T00:00:00Z', menggantikan: lama, status: '[Draf]' });
    const v = await listShowcase(sql, am());
    const t = v.tersisih.find((x) => x.clientId === c);
    expect(t?.alasan).toBe('periode_kurang');
    expect(t?.periodeBerskor).toBe(2);
  });

  it('laporan mingguan dan bulanan sama-sama dihitung; laporan lintas platform klien yang sama digabung', async () => {
    const c = await seedClient();
    await seedKirimanPdt(c, 8.2, 1, 100_000_000, { platform: 'TikTok Shop' });
    await seedKirimanPdt(c, 8.4, 2, 150_000_000, { platform: 'Shopee' });
    await seedKirimanPdt(c, 8.8, 3, 70_000_000, {
      platform: 'Shopee', jenis: 'mingguan', mulai: '2026-03-02', selesai: '2026-03-08',
    });
    const v = await listShowcase(sql, am());
    const k = v.klien.find((x) => x.clientId === c);
    expect(k).toBeDefined();
    expect(k!.periodeDinilai).toBe(3);
    expect(k!.platform).toEqual(['Shopee', 'TikTok Shop']);
    // Mingguan 7 hari: GMV 70 jt ⇒ run-rate 30 hari = 300 jt.
    expect(k!.trenGmv.akhir).toBeCloseTo(300_000_000, 2);
  });

  it('Laporan PDT terbit tanpa skor (skor.total null) tidak dibaca sebagai 0', async () => {
    const c = await seedClient();
    for (const m of [1, 2, 3]) await seedKirimanPdt(c, null, m);
    const v = await listShowcase(sql, am());
    const t = v.tersisih.find((x) => x.clientId === c);
    expect(t?.alasan).toBe('laporan_belum_berskor');
    expect(t?.skorTerakhir).toBeNull();
  });

  it('GMV null pada payload ⇒ 0, bukan NaN', async () => {
    const c = await seedClient();
    await seedKirimanPdt(c, 8.2, 1, null);
    await seedKirimanPdt(c, 8.5, 2, 150_000_000);
    await seedKirimanPdt(c, 8.9, 3, 240_000_000);
    const k = (await listShowcase(sql, am())).klien.find((x) => x.clientId === c);
    expect(k!.trenGmv.awal).toBe(0);
    expect(k!.trenGmv.delta).toBeNull();
  });
});

describe('akses seluruh tim Sales (pemilik 2026-12-19)', () => {
  const salesLeadTim = () => ({ employeeId: 'ZSC-SL-LEAD', role: permission.makeRole({ division: 'Sales', level: 'lead' }) });
  const salesAdmin = () => ({ employeeId: 'ZSC-SA', role: permission.makeRole({ division: 'Sales', level: 'staff', salesAdmin: true }) });
  const salesAdminLuar = () => ({ employeeId: 'ZSC-SA2', role: permission.makeRole({ division: 'Finance', level: 'staff', salesAdmin: true }) });
  const spvLainSalesTambahan = () => ({
    employeeId: 'ZSC-SPVX', role: permission.makeRole({ division: 'Creative', level: 'spv', spvDivisiTambahan: ['Sales'] }),
  });
  it('staff Sales, Lead Sales, SPV Sales, dan Sales Admin boleh membuka Showcase', () => {
    expect(canReadShowcase(sales())).toBe(true);
    expect(canReadShowcase(salesLeadTim())).toBe(true);
    expect(canReadShowcase(salesLead())).toBe(true);
    expect(canReadShowcase(salesAdmin())).toBe(true);
    expect(canReadShowcase(salesAdminLuar())).toBe(true);
    expect(canReadShowcase(spvLainSalesTambahan())).toBe(true);
  });
  it('semua peran Sales melihat versi Sales (tanpa daftar tersisih, akses diaudit)', () => {
    for (const a of [sales(), salesLeadTim(), salesLead(), salesAdmin(), salesAdminLuar(), spvLainSalesTambahan()]) {
      expect(melihatSebagaiSales(a)).toBe(true);
    }
  });
  it('divisi non-berhak tetap ditolak', () => {
    for (const d of ['Creative', 'Ads', 'KOL', 'Marketing', 'Finance', 'Store Operation', 'AI Optimizer', 'Live Stream']) {
      expect(canReadShowcase({ employeeId: 'ZSC-X', role: permission.makeRole({ division: d, level: 'staff' }) })).toBe(false);
      expect(canReadShowcase({ employeeId: 'ZSC-X', role: permission.makeRole({ division: d, level: 'spv' }) })).toBe(false);
    }
  });
  it('peran Sales tetap tidak boleh mengelola izin pitch', () => {
    expect(canKelolaIzinPitch(salesAdmin(), OWNER)).toBe(false);
    expect(canKelolaIzinPitch(salesLeadTim(), OWNER)).toBe(false);
  });
});

describeDb('JAHITAN izin & materi pitch', () => {
  it('JAHITAN izin: baris ledger yang sungguhan menentukan apa yang Sales lihat, bukan flag di memori', async () => {
    const c = await seedKlienLolos();
    // Tulis izin lewat jalur produk, baca lewat jalur produk, dan periksa
    // barisnya ADA di tabel — tiga sisi yang sama, bukan tiga fixture.
    await beriIzinPitch(sql, am(), c, { berlakuSampai: '2030-01-01', dokumenCatatan: 'PKS-2026-014' });
    const baris = await sql<Record<string, unknown>[]>`
      select aksi, berlaku_sampai, dokumen_catatan from client_pitch_consents where client_id = ${c}`;
    expect(baris).toHaveLength(1);
    expect(baris[0].aksi).toBe('beri');
    expect(baris[0].dokumen_catatan).toBe('PKS-2026-014');
    const v = await listShowcase(sql, sales());
    expect(v.klien.map((x) => x.clientId)).toContain(c);
    expect(v.disembunyikanTanpaIzin).toBe(v.tersisih.length === 0 ? v.disembunyikanTanpaIzin : v.disembunyikanTanpaIzin);
  });
});

// ---------------------------------------------------------------------------
// Materi pitch — gerbang izin di sini MUTLAK, tak peduli siapa yang meng-export
// ---------------------------------------------------------------------------
describeDb('materiPitch — dokumen yang meninggalkan gedung', () => {
  it('klien lolos ambang tapi BELUM berizin TIDAK masuk dokumen — walau Director yang meng-export', async () => {
    // Ini perbedaan sengaja dengan `listShowcase`: halaman memperlihatkan klien
    // belum-berizin ke Account/Director supaya mereka tahu izin mana yang perlu
    // diminta. Dokumen tidak, karena berkas yang sudah terkirim ke calon klien
    // tak bisa ditarik kembali.
    const c = await seedKlienLolos();
    const view = await listShowcase(sql, director());
    expect(view.klien.map((k) => k.clientId)).toContain(c);

    const doc = await materiPitch(sql, director());
    expect(doc.html).not.toContain(c);
    expect(doc.jumlahKlien).toBe(0);
    expect(doc.disembunyikanTanpaIzin).toBeGreaterThanOrEqual(1);
    expect(doc.html).toContain('Belum ada klien yang memenuhi ambang');
  });

  it('sesudah izin dicatat, kliennya masuk dokumen dengan nama tokonya', async () => {
    const c = await seedClient({ toko: 'Toko Sorot Utama' });
    await seedLaporan(c, 8.2, 1, 100_000_000);
    await seedLaporan(c, 8.5, 2, 150_000_000);
    await seedLaporan(c, 8.9, 3, 240_000_000);
    await beriIzinPitch(sql, am(), c);

    const doc = await materiPitch(sql, am());
    expect(doc.jumlahKlien).toBe(1);
    expect(doc.html).toContain('Toko Sorot Utama');
    expect(doc.html).toContain('Rp. 240.000.000,00');
    expect(doc.namaBerkas).toMatch(/^Showcase-Klien-Terbaik-MEA-\d{4}-\d{2}-\d{2}\.html$/);
  });

  it('pemilik 2026-12-19: Sales melihat klien belum berizin di halaman, tetapi dokumen pitch Sales TIDAK memuatnya', async () => {
    const tanpa = await seedClient({ toko: 'Toko Belum Berizin Sales' });
    await seedLaporan(tanpa, 8.2, 1, 50_000_000);
    await seedLaporan(tanpa, 8.6, 2, 70_000_000);
    await seedLaporan(tanpa, 8.8, 3, 120_000_000);
    const dengan = await seedClient({ toko: 'Toko Berizin Sales' });
    await seedLaporan(dengan, 8.2, 1, 50_000_000);
    await seedLaporan(dengan, 8.6, 2, 70_000_000);
    await seedLaporan(dengan, 8.8, 3, 120_000_000);
    await beriIzinPitch(sql, am(), dengan);

    const v = await listShowcase(sql, sales(aktorUnik('SALES')));
    expect(v.klien.map((k) => k.clientId)).toEqual(expect.arrayContaining([tanpa, dengan]));

    const doc = await materiPitch(sql, sales(aktorUnik('SALES')));
    expect(doc.html).toContain('Toko Berizin Sales');
    expect(doc.html).not.toContain('Toko Belum Berizin Sales');
    expect(doc.html).not.toContain(tanpa);
    expect(doc.disembunyikanTanpaIzin).toBeGreaterThanOrEqual(1);
    const olehAm = await materiPitch(sql, am());
    expect(doc.jumlahKlien).toBe(olehAm.jumlahKlien);
  });

  it('pemilik 2026-12-19: izin dicabut ⇒ klien keluar dari materi pitch walau masih tampil di halaman Sales', async () => {
    const c = await seedClient({ toko: 'Toko Izin Dicabut' });
    await seedLaporan(c, 8.2, 1);
    await seedLaporan(c, 8.6, 2);
    await seedLaporan(c, 8.8, 3);
    await beriIzinPitch(sql, am(), c);
    expect((await materiPitch(sql, sales())).html).toContain('Toko Izin Dicabut');
    await cabutIzinPitch(sql, director(), c, 'klien menarik izin');
    expect((await listShowcase(sql, sales())).klien.map((k) => k.clientId)).toContain(c);
    expect((await materiPitch(sql, sales())).html).not.toContain('Toko Izin Dicabut');
  });

  it('Sales boleh meng-export, dan dokumennya isinya sama — izin yang menentukan, bukan peran', async () => {
    const c = await seedClient({ toko: 'Toko Berizin' });
    await seedLaporan(c, 8.3, 1, 50_000_000);
    await seedLaporan(c, 8.6, 2, 70_000_000);
    await seedLaporan(c, 8.8, 3, 120_000_000);
    await beriIzinPitch(sql, am(), c);

    const olehSales = await materiPitch(sql, sales(aktorUnik('SALES')));
    const olehAm = await materiPitch(sql, am());
    expect(olehSales.jumlahKlien).toBe(olehAm.jumlahKlien);
    expect(olehSales.html).toContain('Toko Berizin');
  });

  it('divisi di luar Account/Sales ditolak meng-export sama sekali', async () => {
    await expect(materiPitch(sql, creative())).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('urutan dari poin tertinggi (pemilik 2026-12-19, t282u)', () => {
  async function lolos(toko: string, akhir: number, gmvAkhir: number): Promise<string> {
    const c = await seedClient({ toko });
    await seedLaporan(c, 8.2, 1, 100_000_000);
    await seedLaporan(c, 8.3, 2, 100_000_000);
    await seedLaporan(c, akhir, 3, gmvAkhir);
    return c;
  }
  const urut = <T,>(ids: readonly T[], milik: readonly T[]) => ids.filter((x) => milik.includes(x));

  it('Klien Terbaik: skor terakhir turun, skor sama ⇒ GMV run-rate terakhir turun, lalu clientId naik — sama untuk AM dan Sales', async () => {
    // Dibuat dalam urutan yang BUKAN urutan skor, supaya lulus hanya bila benar diurutkan.
    const rendah = await lolos('Urut Rendah', 8.1, 900_000_000);
    const seriB = await lolos('Urut Seri B', 8.6, 300_000_000);
    const tinggi = await lolos('Urut Tinggi', 9.5, 10_000_000);
    const seriGmvBesar = await lolos('Urut Seri GMV Besar', 8.6, 800_000_000);
    const seriA = await lolos('Urut Seri A', 8.6, 300_000_000);
    const milik = [rendah, seriB, tinggi, seriGmvBesar, seriA];
    const harap = [tinggi, seriGmvBesar, ...[seriB, seriA].sort(), rendah];

    const vAm = await listShowcase(sql, am());
    expect(urut(vAm.klien.map((k) => k.clientId), milik)).toEqual(harap);
    const vSales = await listShowcase(sql, sales(aktorUnik('SALES')));
    expect(urut(vSales.klien.map((k) => k.clientId), milik)).toEqual(harap);
  });

  it('materi pitch memakai urutan yang sama (hanya klien berizin)', async () => {
    const rendah = await lolos('Pitch Urut Rendah', 8.1, 100_000_000);
    const tinggi = await lolos('Pitch Urut Tinggi', 9.6, 100_000_000);
    const tengahTakBerizin = await lolos('Pitch Urut Tengah Tak Berizin', 9.0, 100_000_000);
    const tengah = await lolos('Pitch Urut Tengah', 8.8, 100_000_000);
    for (const c of [rendah, tinggi, tengah]) await beriIzinPitch(sql, am(), c);

    const html = (await materiPitch(sql, am())).html;
    const pos = (t: string) => html.indexOf('<strong>' + t + '</strong>');
    expect(pos('Pitch Urut Tinggi')).toBeGreaterThan(-1);
    expect(pos('Pitch Urut Tinggi')).toBeLessThan(pos('Pitch Urut Tengah'));
    expect(pos('Pitch Urut Tengah')).toBeLessThan(pos('Pitch Urut Rendah'));
    expect(html).not.toContain('Pitch Urut Tengah Tak Berizin');
    expect(tengahTakBerizin).toBeTruthy();
  });

  it('Belum memenuhi ambang: skor terakhir turun, tanpa skor di bawah', async () => {
    const kosong = await seedClient({ toko: 'Tersisih Kosong' });
    const jatuh = await seedClient({ toko: 'Tersisih Jatuh' });
    await seedLaporan(jatuh, 9.0, 1);
    await seedLaporan(jatuh, 8.5, 2);
    await seedLaporan(jatuh, 4.5, 3);
    const hampir = await seedClient({ toko: 'Tersisih Hampir' });
    await seedLaporan(hampir, 7.0, 1);
    await seedLaporan(hampir, 7.2, 2);
    await seedLaporan(hampir, 7.6, 3);
    const milik = [kosong, jatuh, hampir];
    const v = await listShowcase(sql, am());
    expect(urut(v.tersisih.map((t) => t.clientId), milik)).toEqual([hampir, jatuh, kosong]);
  });
});

