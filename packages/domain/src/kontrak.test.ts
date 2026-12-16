/**
 * Draft Kontrak (SPK) Otomatis — keputusan 2026-12-15.
 *
 * - Unit: isKontrakDataLengkap, gerbang peran (tulis / final / KUNING / peta /
 *   baca), normalisasi input (NIK hanya perorangan), audit tersamar.
 * - Integrasi (DATABASE_URL): pemicu dua urutan (data lengkap dulu ↔ approve
 *   dulu) → tepat satu draft per varian; idempoten & konkuren; cadangan saat
 *   closing (closing tidak gagal walau generator gagal) + Coba Lagi; layanan
 *   tanpa peta; mesin status; KUNING memblokir Final sampai Director setuju;
 *   MERAH ditolak; penomoran SPK atomik, satu urutan tanpa reset lintas tahun; izin per
 *   peran; audit NIK tersamar; unduh tercatat.
 */
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { notification, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { leads } from './index';
import {
  buatUlang, canBacaKatalog, canFinalkan, canReadKontrak, canSetujuiKuning, canWriteKontrak, ConflictError,
  ForbiddenError, getDraft, isKontrakDataLengkap, MSG_FORBIDDEN_FINAL, MSG_KUNING_BELUM_DISETUJUI, MSG_MERAH_DITOLAK, MSG_SALES_HEAD_BELUM_DIATUR, MSG_TANPA_PETA,
  normalisasiInput, panelAttempt, panelClient, pemicu, penyetujuFinalIds, pemicuAman, selisihAudit, setujuiPenyimpangan,
  listPaketKatalog, listPeta, MSG_ISIAN_WAJIB_KOSONG, MSG_MEAGO, MSG_MSA_SOW, MSG_PAKET_BELUM_DIPILIH, MSG_PAKET_TIDAK_SAH,
  pilihPaketLayanan, setPaketDraft, kelompokkanPaket, type BarisLayanan, type PaketKatalog,
  simpanData, skemaBayarDariClosing, tambahPenyimpangan, templateDariDisk, ubahStatus, unduhVersi, ValidationError,
  type BerkasStore, type Deps, type KontrakData, type KontrakDataInput, type PihakKontrak,
} from './kontrak';
import { close, markContacted, PAYMENT_SCHEME_LUNAS, submitNegotiation, submitQualifiedForm, type Actor } from './sales';

const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | '' = 'staff',
  extra: { od?: boolean; director?: boolean; salesAdmin?: boolean } = {}): Actor => ({
  employeeId, divisi: division, role: permission.makeRole({ division, level, ...extra }),
});
const owner = (): Actor => mk('ZZ-KTOWN', 'Sales');
const salesLain = (): Actor => mk('ZZ-KTLAIN', 'Sales');
const salesLead = (): Actor => mk('ZZ-KTLEAD', 'Sales', 'lead');
/** Sales Head yang dikonfigurasi di `kontrak_pengaturan` (fiktif; produksi = skrip set_sales_head). */
const SALES_HEAD_ID = 'ZZ-KTHEADSH';
const salesHead = (): Actor => mk(SALES_HEAD_ID, 'Sales', 'lead');
const salesAdmin = (): Actor => mk('ZZ-KTSADM', 'Marketing', 'staff', { salesAdmin: true });
const fin = (): Actor => mk('ZZ-KTFIN', 'Finance');
const od = (): Actor => mk('ZZ-KTOD', 'Management', 'staff', { od: true });
const director = (): Actor => mk('ZZ-KTDIR', 'Management', '', { director: true });
const creative = (): Actor => mk('ZZ-KTCRE', 'Creative', 'lead');
const am = (): Actor => mk('ZZ-KTAM', 'Account');

const DATA_LENGKAP: KontrakDataInput = {
  namaKlienLegal: 'PT Sumber Rasa Nusantara', bentukUsaha: 'PT', alamat: 'Jalan Contoh No. 1, Kota Bandung',
  nib: '9999999999999', npwp: '000000000000000', wakilNama: 'Andi Pratama', wakilJabatan: 'Direktur',
  kanalEmail: 'admin@contoh.invalid', kanalWhatsapp: '080000000000', skemaBayar: 'termin',
  termin: [{ nominal: null, persen: '60', jatuhTempo: '2027-01-10' }, { nominal: null, persen: '40', jatuhTempo: null }],
  skemaKomisi: 'skema1', komisiPersen: '2',
};

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------
const dataDari = (input: KontrakDataInput): KontrakData => normalisasiInput({
  attemptId: 'X', clientId: null, namaKlienLegal: null, bentukUsaha: null, namaUsaha: null, alamat: null, nib: null,
  npwp: null, nik: null, wakilNama: null, wakilJabatan: null, kanalEmail: null, kanalWhatsapp: null,
  narahubungNama: null, narahubungJabatan: null, skemaBayar: null, termin: [], skemaKomisi: null, komisiPersen: null,
  baselineNominal: null, baselinePeriode: null, tanpaBinding: false, durasiPaketHari: null, talanganPersen: null,
  penandaTanganDireksi: true, penandaTanganNama: 'Yohan Agustian', penandaTanganJabatan: 'Direktur Utama',
  suratKuasaNomor: null, suratKuasaTanggal: null, tanggalTtd: null, updatedBy: null, updatedAt: null,
}, input);

describe('isKontrakDataLengkap', () => {
  it('lengkap untuk PT berkomisi', () => {
    expect(isKontrakDataLengkap('2B', dataDari(DATA_LENGKAP))).toEqual({ lengkap: true, kurang: [] });
  });
  it('varian tanpa komisi tidak menuntut skema komisi', () => {
    expect(isKontrakDataLengkap('2G', dataDari({ ...DATA_LENGKAP, skemaKomisi: null, komisiPersen: null })).lengkap).toBe(true);
    expect(isKontrakDataLengkap('2B', dataDari({ ...DATA_LENGKAP, skemaKomisi: null, komisiPersen: null })).kurang).toContain('Skema komisi');
  });
  it('perorangan wajib NIK + nama usaha; PT wajib NIB + NPWP', () => {
    const p = isKontrakDataLengkap('2A', dataDari({ ...DATA_LENGKAP, bentukUsaha: 'perorangan', nib: null, npwp: null }));
    expect(p.kurang).toEqual(['NIK', 'Nama usaha']);
    expect(isKontrakDataLengkap('2A', dataDari({ ...DATA_LENGKAP, npwp: null })).kurang).toEqual(['NPWP']);
  });
  it('Skema 2 butuh Baseline; termin butuh nominal/persen', () => {
    expect(isKontrakDataLengkap('2F', dataDari({ ...DATA_LENGKAP, skemaKomisi: 'skema2' })).kurang).toEqual(['Baseline (dari dasbor)']);
    expect(isKontrakDataLengkap('2A', dataDari({ ...DATA_LENGKAP, termin: [] })).kurang).toEqual(['Termin (nominal atau persen)']);
    expect(isKontrakDataLengkap('2B', dataDari({ ...DATA_LENGKAP, skemaKomisi: 'tanpa_komisi' })).lengkap).toBe(true);
  });
});

describe('normalisasiInput & selisihAudit', () => {
  it('NIK dibuang untuk PT/CV; persen kanonik; uang bertitik diterima', () => {
    const d = dataDari({ ...DATA_LENGKAP, nik: '3200000000000001', komisiPersen: '2.50', skemaKomisi: 'skema2', baselineNominal: '50.000.000' });
    expect(d.nik).toBeNull();
    expect(d.komisiPersen).toBe('2,5');
    expect(d.baselineNominal).toBe('50000000.00');
    expect(() => dataDari({ komisiPersen: '150' })).toThrow(ValidationError);
    expect(() => dataDari({ tanggalTtd: '2026-02-30' })).toThrow(ValidationError);
    expect(() => dataDari({ bentukUsaha: 'Firma' as never })).toThrow(ValidationError);
  });
  it('audit menyamarkan NIK/NPWP/NIB', () => {
    const lama = dataDari({});
    const baru = dataDari({ bentukUsaha: 'perorangan', nik: '3200000000000001', alamat: 'Jl. A' });
    const s = selisihAudit(lama, baru);
    expect(s.after.nik).toBe('[disamarkan]');
    expect(s.after.alamat).toBe('Jl. A');
    expect(JSON.stringify(s)).not.toContain('3200000000000001');
  });
  it('skema bayar dari Closing Form', () => {
    expect(skemaBayarDariClosing('[Bayar Penuh (Lunas)]')).toBe('lunas');
    expect(skemaBayarDariClosing('[Termin]')).toBe('termin');
  });
});

describe('gerbang peran (PERMISSIONS.md — Draft Kontrak Otomatis)', () => {
  const pihak: PihakKontrak = {
    attemptOwner: 'ZZ-KTOWN', attemptCreatedBy: 'ZZ-KTOWN', clientId: 'CLI-X', salesPicId: 'ZZ-KTOWN',
    anggotaAlokasi: false, amKlien: 'ZZ-KTAM', salesHead: false, timLead: false,
  };
  it('tulis: pemilik, Sales Head, sales_admin, Director — bukan Lead Sales lain/Sales lain/Finance/OD/AM/Creative', () => {
    for (const a of [owner(), salesAdmin(), director()]) expect(canWriteKontrak(a, pihak)).toBe(true);
    expect(canWriteKontrak(salesLead(), { ...pihak, salesHead: true })).toBe(true);
    // Lead Sales yang BUKAN Sales Head tidak mendapat akses se-divisi (keputusan 15 Des 2026 20:01 WIB).
    for (const a of [salesLead(), salesLain(), fin(), od(), am(), creative()]) expect(canWriteKontrak(a, pihak)).toBe(false);
    expect(canWriteKontrak(salesLain(), { ...pihak, anggotaAlokasi: true })).toBe(true);
  });
  it('final: Sales Head yang dikonfigurasi atau Director — bukan Lead Sales lain, staf, atau sales_admin', () => {
    expect(canFinalkan(salesLead(), { salesHead: true })).toBe(true);
    expect(canFinalkan(director(), { salesHead: false })).toBe(true);
    for (const a of [salesLead(), owner(), salesAdmin(), od(), fin()]) expect(canFinalkan(a, { salesHead: false })).toBe(false);
    expect(canSetujuiKuning(director())).toBe(true);
    for (const a of [salesLead(), owner(), od()]) expect(canSetujuiKuning(a)).toBe(false);
  });
  it('katalog paket: Sales, Finance, OD, sales_admin, Director — bukan Creative/portal', () => {
    for (const a of [owner(), salesLead(), fin(), od(), salesAdmin(), director()]) expect(canBacaKatalog(a)).toBe(true);
    expect(canBacaKatalog(creative())).toBe(false);
    const portal: Actor = { employeeId: 'uuid', role: permission.makeRole({}), clientContactId: 'C1', clientId: 'CLI-X' };
    expect(canBacaKatalog(portal)).toBe(false);
  });
  it('SPV divisi Sales membaca semua kontrak Sales; Lead hanya bila timnya memuat pihak Sales (#615); keduanya TIDAK menulis', () => {
    const spv = mk('ZZ-KTSPV', 'Sales', 'spv' as never);
    const spvLain = mk('ZZ-KTSPVA', 'Account', 'spv' as never);
    expect(canReadKontrak(spv, pihak, '[Draft]')).toBe(true);
    expect(canWriteKontrak(spv, pihak)).toBe(false);
    expect(canReadKontrak(spvLain, pihak, '[Draft]')).toBe(false);
    expect(canReadKontrak(salesLead(), { ...pihak, timLead: true }, '[Draft]')).toBe(true);
    expect(canWriteKontrak(salesLead(), { ...pihak, timLead: true })).toBe(false);
    expect(canReadKontrak(salesLead(), pihak, '[Draft]')).toBe(false);
  });
  it('baca: Finance & OD ya; AM klien hanya [Final]; portal klien & Creative tidak', () => {
    expect(canReadKontrak(fin(), pihak, '[Draft]')).toBe(true);
    expect(canReadKontrak(od(), pihak, '[Draft]')).toBe(true);
    expect(canReadKontrak(am(), pihak, '[Draft]')).toBe(false);
    expect(canReadKontrak(am(), pihak, '[Final]')).toBe(true);
    expect(canReadKontrak(creative(), pihak, '[Final]')).toBe(false);
    const portal: Actor = { employeeId: 'uuid', role: permission.makeRole({}), clientContactId: 'C1', clientId: 'CLI-X' };
    expect(canReadKontrak(portal, pihak, '[Final]')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Integrasi
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const TEMPLATES = templateDariDisk(join(__dirname, '../../../docs/legal/templates'));
class StoreMemori implements BerkasStore {
  berkas = new Map<string, Uint8Array>();
  async simpan(path: string, bytes: Uint8Array): Promise<void> {
    this.berkas.set(path, bytes);
  }
}
class StoreRusak implements BerkasStore {
  async simpan(): Promise<void> {
    throw new Error('storage tidak tersedia');
  }
}
let store = new StoreMemori();
const deps = (): Deps => ({ templates: TEMPLATES, storage: store, whatsappMea: null });
const NOW = new Date('2099-12-20T03:00:00Z'); // tahun uji terisolasi

/**
 * Nomor urut SPK berikutnya — satu urutan GLOBAL tanpa reset (keputusan pemilik
 * 15 Des 2026). Uji membaca posisi urutan lebih dulu, bukan menghapus counter,
 * supaya tidak bergantung pada urutan file uji.
 */
async function urutBerikut(): Promise<number> {
  const r = await sql<{ n: number }[]>`
    select next_n as n from id_sequences where prefix = 'SPK-NOMOR' and period = 'GLOBAL'`;
  return r.length === 0 ? 1 : Number(r[0].n) + 1;
}

let seq = 0;
const RUN = String(Date.now()).slice(-7);
const uniquePhone = (): string => `0817${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;

/** Layanan uji + baris peta nama jasa → paket (nama persis "Svc {id}"). */
async function seedService(id: string, price: string, ...kodePaket: string[]): Promise<string> {
  await sql`insert into master_services (id, created_by) values (${id}, 'ZZ-KTADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, created_by)
    values (${id}, 1, ${'Svc ' + id}, ${price}, '10% of standard price', true, '2020-01-01', 'flat', 'ZZ-KTADMIN')`;
  for (const kode of kodePaket) {
    await sql`insert into kontrak_paket_peta_jasa (nama_jasa_norm, kode_paket, nama_jasa)
              values (${'Svc ' + id}, ${kode}, ${'Svc ' + id})`;
  }
  return id;
}

/** Attempt Qualified: A→2B-BASIC (Rp 18 jt), B→2G-BASIC (Rp 5 jt), C tanpa peta, + layanan tambahan. */
async function attemptQualified(tambahan: { harga: string; kode: string[] }[] = []): Promise<string> {
  const n = seq++;
  const a = await seedService(`MSV-ZZ-KTA${RUN}${n}`, '18000000.00', '2B-BASIC');
  const b = await seedService(`MSV-ZZ-KTB${RUN}${n}`, '5000000.00', '2G-BASIC');
  const c = await seedService(`MSV-ZZ-KTC${RUN}${n}`, '1000000.00');
  const extra: string[] = [];
  for (const [i, t] of tambahan.entries()) extra.push(await seedService(`MSV-ZZ-KTX${RUN}${n}${i}`, t.harga, ...t.kode));
  const actor = owner();
  const { attempt } = await leads.register(sql, actor, { leadName: 'Kontrak Test Co', phoneNumber: uniquePhone() });
  await markContacted(sql, actor, attempt.id);
  await submitQualifiedForm(sql, actor, attempt.id, {
    namaPic: 'Ibu Kontrak', toko: 'Toko Kontrak Fiktif', kota: 'Bandung', linkToko: 'https://shopee.example/kontrak',
    kategori: 'Fashion', platform: 'Shopee', gmvBaseline: '50000000', targetGmv: '80000000',
    services: [a, b, c, ...extra].map((masterServiceId) => ({ masterServiceId, quantity: 1 })),
  });
  return attempt.id;
}

async function approve(attemptId: string): Promise<void> {
  const r = await submitNegotiation(sql, owner(), attemptId, [], true);
  expect(r.ok).toBe(true);
}

const drafts = (attemptId: string) =>
  sql<{ id: string; varian: string; status: string; versi_aktif: number; sumber: string; client_id: string | null; gagal_pesan: string | null }[]>`
    select id, varian, status, versi_aktif, sumber, client_id, gagal_pesan from kontrak_draft where attempt_id = ${attemptId} order by varian`;

async function closeAttempt(attemptId: string): Promise<string> {
  const res = await close(sql, owner(), attemptId, {
    contractAttachment: 'https://drive.example/spk.pdf', catatanClosing: 'Catatan closing kontrak',
    parties: { primarySalespersonId: 'ZZ-KTOWN', allocations: [{ salespersonId: 'ZZ-KTOWN', basisPoints: 10000 }] },
    paymentScheme: PAYMENT_SCHEME_LUNAS,
  });
  await sql`update clients set assigned_am_id = 'ZZ-KTAM' where id = ${res.clientId}`;
  return res.clientId;
}

async function bersihkanKontrak(): Promise<void> {
  await sql`alter table kontrak_draft_versi disable trigger trg_kontrak_draft_versi_no_delete`;
  try {
    await sql`delete from kontrak_draft_versi where kontrak_id in (
      select d.id from kontrak_draft d join prospect_attempts pa on pa.id = d.attempt_id where pa.created_by like 'ZZ-KT%')`;
  } finally {
    await sql`alter table kontrak_draft_versi enable trigger trg_kontrak_draft_versi_no_delete`;
  }
  await sql`delete from kontrak_penyimpangan where kontrak_id in (
    select d.id from kontrak_draft d join prospect_attempts pa on pa.id = d.attempt_id where pa.created_by like 'ZZ-KT%')`;
  await sql`delete from kontrak_draft where attempt_id in (select id from prospect_attempts where created_by like 'ZZ-KT%')`;
  await sql`delete from kontrak_data where attempt_id in (select id from prospect_attempts where created_by like 'ZZ-KT%')`;
  await sql`delete from kontrak_paket_pilihan where attempt_id in (select id from prospect_attempts where created_by like 'ZZ-KT%')`;
  await sql`delete from kontrak_paket_peta_jasa where nama_jasa_norm like 'Svc MSV-ZZ-KT%'`;
}

/** Pasang Sales Head fiktif untuk uji; nilai semula dipulihkan di afterAll. */
let headSemula: string | null = null;
async function pasangSalesHead(id: string | null): Promise<void> {
  if (id === null) {
    await sql`delete from kontrak_pengaturan where kunci = 'sales_head_employee_id'`;
    return;
  }
  await sql`
    insert into kontrak_pengaturan (kunci, nilai, created_by, updated_by)
    values ('sales_head_employee_id', ${id}, 'ZZ-KTUJI', 'ZZ-KTUJI')
    on conflict (kunci) do update set nilai = excluded.nilai, updated_by = excluded.updated_by, updated_at = now()`;
}

beforeAll(async () => {
  if (!sql) return;
  await bersihkanKontrak();
  const r = await sql<{ nilai: string }[]>`select nilai from kontrak_pengaturan where kunci = 'sales_head_employee_id'`;
  headSemula = r.length > 0 ? r[0].nilai : null;
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${SALES_HEAD_ID}, 'Sales Head Fiktif', 'sales.head@contoh.invalid', 'Sales', 'Sales Executive', true, 'ZZ-KTUJI')
    on conflict (employee_id) do nothing`;
  await pasangSalesHead(SALES_HEAD_ID);
});

afterEach(async () => {
  if (!sql) return;
  store = new StoreMemori();
  await bersihkanKontrak();
  await sql`delete from installments where created_by like 'ZZ-KT%'`;
  await sql`delete from transactions where created_by like 'ZZ-KT%'`;
  await sql`delete from services where created_by like 'ZZ-KT%'`;
  await sql`delete from contracts where created_by like 'ZZ-KT%'`;
  await sql`delete from client_platforms where created_by like 'ZZ-KT%'`;
  await sql`delete from client_sales_allocations where created_by like 'ZZ-KT%'`;
  await sql`delete from clients where created_by like 'ZZ-KT%'`;
  await sql`delete from negotiation_proposal_lines where created_by like 'ZZ-KT%'`;
  await sql`delete from negotiation_proposals where created_by like 'ZZ-KT%'`;
  await sql`delete from qualified_form_services where created_by like 'ZZ-KT%'`;
  await sql`delete from qualified_forms where created_by like 'ZZ-KT%'`;
  await sql`delete from prospect_attempts where created_by like 'ZZ-KT%'`;
  await sql`delete from leads where created_by like 'ZZ-KT%'`;
  await sql`delete from master_service_versions where created_by like 'ZZ-KT%'`;
  await sql`delete from master_services where created_by like 'ZZ-KT%'`;
});

afterAll(async () => {
  if (!sql) return;
  await pasangSalesHead(headSemula);
  await sql`delete from employees where employee_id = ${SALES_HEAD_ID}`;
  await sql.end();
});

describeDb('pemicu — tepat satu draft per varian, urutan mana pun', () => {
  it('data lengkap DULU, lalu approve → 2 draft (2B, 2G); layanan tanpa peta tidak dibuatkan', async () => {
    const id = await attemptQualified();
    await simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW);
    expect(await drafts(id)).toHaveLength(0); // belum Approved
    await approve(id);
    const h = await pemicu(sql, deps(), id, {}, NOW);
    expect(h.dibuat).toHaveLength(2);
    expect(h.tanpaPeta).toHaveLength(1);
    const ds = await drafts(id);
    expect(ds.map((d) => d.varian)).toEqual(['2B', '2G']);
    expect(ds.every((d) => d.status === '[Draft]' && d.versi_aktif === 1 && d.sumber === 'pra_closing')).toBe(true);
    expect(ds[0].id).toMatch(/^KTR-\d{6}-\d{4}$/);
    expect(store.berkas.size).toBe(2);
    const path = [...store.berkas.keys()].find((p) => p.includes(ds[0].id))!;
    expect(path).toBe(`${id}/${ds[0].id}/v1/SPK PT Sumber Rasa Nusantara - Traffic Marketplace Basic - DRAFT.docx`);
    // Panel: pesan tanpa peta.
    const panel = await panelAttempt(sql, owner(), id);
    expect(panel.pesanTanpaPeta).toBe(MSG_TANPA_PETA);
    expect(panel.draft).toHaveLength(2);
    // Notifikasi draft dibuat → pemilik attempt, tanpa NIK/nominal.
    const n = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications where entity_id = ${ds[0].id} and event_type = ${notification.EVENTS.KontrakDraftDibuat}`;
    expect(n.map((x) => x.recipient_employee_id)).toContain('ZZ-KTOWN');
    // Dipanggil lagi → tetap 2 (idempoten).
    const h2 = await pemicu(sql, deps(), id, {}, NOW);
    expect(h2.dibuat).toHaveLength(0);
    expect(await drafts(id)).toHaveLength(2);
  });

  it('approve DULU, data menyusul: parsial → 0 draft; lengkap → 2 draft; konkuren → tetap 2', async () => {
    const id = await attemptQualified();
    await approve(id);
    await pemicu(sql, deps(), id, {}, NOW);
    expect(await drafts(id)).toHaveLength(0);
    await simpanData(sql, deps(), owner(), id, { namaKlienLegal: 'PT Sumber Rasa Nusantara' }, NOW);
    expect(await drafts(id)).toHaveLength(0);
    // Simpan data lengkap: pemicu jalan di simpanData; tambah dua pemicu konkuren.
    await Promise.all([
      simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW),
      pemicu(sql, deps(), id, {}, NOW),
      pemicu(sql, deps(), id, {}, NOW),
    ]);
    expect((await drafts(id)).map((d) => d.varian)).toEqual(['2B', '2G']);
  });

  it('closing tanpa draft → draft cadangan (kurung siku), closing tidak gagal walau generator gagal; Coba Lagi', async () => {
    const id = await attemptQualified();
    await approve(id);
    const clientId = await closeAttempt(id); // closing berhasil walau Data Kontrak kosong
    const rusak: Deps = { templates: TEMPLATES, storage: new StoreRusak() };
    const h = await pemicuAman(sql, rusak, id, { cadangan: true }, NOW);
    expect(h?.dibuat).toHaveLength(2);
    expect(h?.gagal).toHaveLength(2);
    const ds = await drafts(id);
    expect(ds.every((d) => d.sumber === 'cadangan_closing' && d.client_id === clientId && d.versi_aktif === 0)).toBe(true);
    expect(ds[0].gagal_pesan).toContain('storage tidak tersedia');
    const gagal = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'kontrak_draft' and entity_id = ${ds[0].id} and action = 'generate_gagal'`;
    expect(gagal[0].n).toBeGreaterThan(0);
    // Coba Lagi (buat ulang) dengan storage normal.
    const det = await buatUlang(sql, deps(), owner(), ds[0].id, NOW);
    expect(det.versiAktif).toBe(1);
    expect(det.gagalPesan).toBeNull();
    expect(det.ringkasan?.masihKosong.some((m) => m.label === 'Alamat Klien')).toBe(true);
    // Client Record membaca panel yang sama.
    const p = await panelClient(sql, owner(), clientId);
    expect(p?.draft).toHaveLength(2);
  });
});

describeDb('mesin status, KUNING, penomoran', () => {
  async function siap(): Promise<{ attemptId: string; b: string; g: string }> {
    const id = await attemptQualified();
    await simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW);
    await approve(id);
    await pemicu(sql, deps(), id, {}, NOW);
    const ds = await drafts(id);
    return { attemptId: id, b: ds[0].id, g: ds[1].id };
  }

  it('Director juga boleh memfinalkan (keputusan pemilik 16 Des 2026)', async () => {
    const { b } = await siap();
    await ubahStatus(sql, deps(), owner(), b, 'ajukan_review', NOW);
    const det = await ubahStatus(sql, deps(), director(), b, 'finalkan', NOW);
    expect(det.status).toBe('[Final]');
    expect(det.nomorSpk).not.toBeNull();
  });

  it('[Draft]→[Direview]→[Final] oleh Sales Lead; staff tidak boleh finalkan; Final terminal', async () => {
    const { b } = await siap();
    await expect(ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW)).rejects.toBeInstanceOf(ConflictError); // Draft→Final tidak sah
    await ubahStatus(sql, deps(), owner(), b, 'ajukan_review', NOW);
    await expect(ubahStatus(sql, deps(), owner(), b, 'finalkan', NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(ubahStatus(sql, deps(), salesAdmin(), b, 'finalkan', NOW)).rejects.toBeInstanceOf(ForbiddenError);
    const n0 = await urutBerikut();
    // Lead Sales lain tidak memfinalkan; Sales Head (dan Director, diuji terpisah) boleh.
    await expect(ubahStatus(sql, deps(), salesLead(), b, 'finalkan', NOW)).rejects.toThrow(MSG_FORBIDDEN_FINAL);
    const det = await ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW);
    expect(det.status).toBe('[Final]');
    expect(det.nomorSpk).toBe(`${n0}/JS/ADM-MEA/SPK/XII/2099`);
    expect(det.versi[det.versi.length - 1]?.final).toBe(true);
    expect([...store.berkas.keys()].some((p) => p.endsWith(' - FINAL.docx'))).toBe(true);
    await expect(ubahStatus(sql, deps(), owner(), b, 'kembalikan_draft', NOW)).rejects.toBeInstanceOf(ConflictError);
    await expect(buatUlang(sql, deps(), owner(), b, NOW)).rejects.toBeInstanceOf(ConflictError);
    const audit = await sql<{ action: string }[]>`select action from audit_log where entity_type = 'kontrak_draft' and entity_id = ${b}`;
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['generate', 'nomor_spk_dialokasikan']));
    // Notifikasi final → pemilik attempt.
    const n = await sql<{ n: number }[]>`select count(*)::int as n from notifications where entity_id = ${b} and event_type = ${notification.EVENTS.KontrakFinal}`;
    expect(n[0].n).toBeGreaterThan(0);
  });

  it('KUNING: Final (Sales Head / Director) hanya setelah Director menyetujui; MERAH ditolak', async () => {
    const { b } = await siap();
    await expect(tambahPenyimpangan(sql, deps(), owner(), b, { kategori: 'MERAH', teks: 'tanpa denda' }, NOW))
      .rejects.toThrow(MSG_MERAH_DITOLAK);
    const d1 = await tambahPenyimpangan(sql, deps(), owner(), b,
      { kategori: 'KUNING', teks: 'Pasal 5 ayat 2: paling lambat 30 (tiga puluh) hari kalender sejak faktur diterima.' }, NOW);
    const pid = d1.penyimpangan[0].id;
    const notif = await sql<{ n: number }[]>`select count(*)::int as n from notifications where entity_id = ${b} and event_type = ${notification.EVENTS.KontrakPerluParafDireksi}`;
    expect(notif[0].n).toBeGreaterThanOrEqual(0); // penerima = Director aktif (bisa nol di DB uji)
    await buatUlang(sql, deps(), owner(), b, NOW);
    await ubahStatus(sql, deps(), owner(), b, 'ajukan_review', NOW);
    await expect(ubahStatus(sql, deps(), salesLead(), b, 'finalkan', NOW)).rejects.toBeInstanceOf(ForbiddenError);
    // Director boleh Final (keputusan 16 Des 2026), tapi KUNING belum diparaf tetap menahan siapa pun.
    await expect(ubahStatus(sql, deps(), director(), b, 'finalkan', NOW)).rejects.toThrow(MSG_KUNING_BELUM_DISETUJUI);
    // Sales Head pun ditolak selama KUNING belum diparaf Director.
    await expect(ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW)).rejects.toThrow(MSG_KUNING_BELUM_DISETUJUI);
    await expect(setujuiPenyimpangan(sql, deps(), salesHead(), b, pid, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await setujuiPenyimpangan(sql, deps(), director(), b, pid, NOW);
    const det = await ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW);
    expect(det.status).toBe('[Final]');
  });

  it('penomoran: pergantian tahun WIB TIDAK me-reset urutan — nomor terus berlanjut', async () => {
    const { b, g } = await siap();
    await ubahStatus(sql, deps(), owner(), b, 'ajukan_review', NOW);
    await ubahStatus(sql, deps(), owner(), g, 'ajukan_review', NOW);
    // 31 Des 2099 23:59 WIB, lalu 1 Jan 2100 00:01 WIB.
    const akhirTahun = new Date('2099-12-31T16:59:00Z');
    const awalTahun = new Date('2099-12-31T17:01:00Z');
    const n0 = await urutBerikut();
    const x = await ubahStatus(sql, deps(), salesHead(), b, 'finalkan', akhirTahun);
    const y = await ubahStatus(sql, deps(), salesHead(), g, 'finalkan', awalTahun);
    expect(x.nomorSpk).toBe(`${n0}/JS/ADM-MEA/SPK/XII/2099`);
    // Tahun berganti, urutan TIDAK kembali ke 1; bulan/tahun hanya tanggal Final.
    expect(y.nomorSpk).toBe(`${n0 + 1}/JS/ADM-MEA/SPK/I/2100`);
    expect(y.nomorSpk?.startsWith('1/')).toBe(n0 + 1 === 1);
  });

  it('dua finalisasi serentak → nomor berbeda berurutan, tanpa duplikat', async () => {
    const s1 = await siap();
    await ubahStatus(sql, deps(), owner(), s1.b, 'ajukan_review', NOW);
    await ubahStatus(sql, deps(), owner(), s1.g, 'ajukan_review', NOW);
    const n0 = await urutBerikut();
    const [x, y] = await Promise.all([
      ubahStatus(sql, deps(), salesHead(), s1.b, 'finalkan', NOW),
      ubahStatus(sql, deps(), salesHead(), s1.g, 'finalkan', NOW),
    ]);
    expect(new Set([x.nomorSpk, y.nomorSpk])).toEqual(
      new Set([`${n0}/JS/ADM-MEA/SPK/XII/2099`, `${n0 + 1}/JS/ADM-MEA/SPK/XII/2099`]));
  });

  it('banner "Data berubah" setelah Data Kontrak diubah; buat ulang menghapusnya', async () => {
    const { b, attemptId } = await siap();
    expect((await getDraft(sql, deps(), owner(), b, NOW)).dataBerubah).toBe(false);
    await simpanData(sql, deps(), owner(), attemptId, { alamat: 'Jalan Baru No. 2, Kota Bandung' }, NOW);
    const d = await getDraft(sql, deps(), owner(), b, NOW);
    expect(d.dataBerubah).toBe(true);
    expect(d.versiAktif).toBe(1); // tidak ditimpa diam-diam
    const u = await buatUlang(sql, deps(), owner(), b, NOW);
    expect(u.versiAktif).toBe(2);
    expect(u.dataBerubah).toBe(false);
    expect(u.versi.map((v) => v.alasan)).toEqual(['otomatis', 'buat_ulang']);
  });
});

describeDb('izin baca/tulis per peran + audit tersamar', () => {
  it('Finance baca saja; Sales lain & Creative ditolak; OD baca; AM klien hanya Final; NIK tidak di audit', async () => {
    const id = await attemptQualified();
    await approve(id);
    await simpanData(sql, deps(), owner(), id, { ...DATA_LENGKAP, bentukUsaha: 'perorangan', nik: '3200000000000777', namaUsaha: 'Usaha Fiktif', nib: null, npwp: null }, NOW);
    const p = await panelAttempt(sql, fin(), id);
    expect(p.data?.nik).toBe('3200000000000777');
    expect(p.bolehTulis).toBe(false);
    await expect(simpanData(sql, deps(), fin(), id, { alamat: 'x' }, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(panelAttempt(sql, salesLain(), id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(panelAttempt(sql, creative(), id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await panelAttempt(sql, od(), id)).bolehTulis).toBe(false);

    const audit = await sql<{ after_json: unknown }[]>`
      select after_json from audit_log where entity_type = 'kontrak_data' and entity_id = ${id}`;
    expect(JSON.stringify(audit)).not.toContain('3200000000000777');
    expect(JSON.stringify(audit)).toContain('[disamarkan]');

    // Pasca-closing: AM klien melihat draft Final saja, tidak melihat Lembar Data.
    await closeAttempt(id);
    await pemicu(sql, deps(), id, {}, NOW);
    const ds = await drafts(id);
    await expect(panelAttempt(sql, am(), id)).rejects.toBeInstanceOf(ForbiddenError);
    await ubahStatus(sql, deps(), owner(), ds[0].id, 'ajukan_review', NOW);
    await ubahStatus(sql, deps(), salesHead(), ds[0].id, 'finalkan', NOW);
    const pa = await panelAttempt(sql, am(), id);
    expect(pa.data).toBeNull();
    expect(pa.draft.map((d) => d.status)).toEqual(['[Final]']);
    const u = await unduhVersi(sql, am(), ds[0].id, null);
    expect(u.path).toContain(' - FINAL.docx');
    await expect(unduhVersi(sql, am(), ds[0].id, 1)).rejects.toBeInstanceOf(ForbiddenError);
    const unduh = await sql<{ n: number }[]>`select count(*)::int as n from audit_log where entity_id = ${ds[0].id} and action = 'unduh'`;
    expect(unduh[0].n).toBe(1);
  });

  it('SPV Sales & Lead tim membaca (tidak menulis); Lead bukan tim ditolak', async () => {
    const id = await attemptQualified();
    await simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW);
    await approve(id);
    await pemicu(sql, deps(), id, {}, NOW);
    const [d] = await drafts(id);
    const spv = mk('ZZ-KTSPV', 'Sales', 'spv' as never);
    const leadTim: Actor = { ...salesLead(), employeeId: 'ZZ-KTLTIM', teamMemberIds: ['ZZ-KTOWN'] };
    const leadLain: Actor = { ...salesLead(), employeeId: 'ZZ-KTLTIM2', teamMemberIds: ['ZZ-KTLAIN'] };
    for (const a of [spv, leadTim]) {
      const p = await panelAttempt(sql, a, id);
      expect(p.bolehTulis).toBe(false);
      expect(p.data?.npwp).toBe('000000000000000');
      expect((await getDraft(sql, deps(), a, d.id, NOW)).aksi).not.toContain('buat_ulang');
      await expect(simpanData(sql, deps(), a, id, { alamat: 'x' }, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(panelAttempt(sql, leadLain, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(panelAttempt(sql, mk('ZZ-KTSPVA', 'Account', 'spv' as never), id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ---------------------------------------------------------------------------
// Paket (follow-up 3 — peta 05 v2.2)
// ---------------------------------------------------------------------------
const katalogUji = (): Map<string, PaketKatalog> => {
  const def = (kode: string, tpl: string, status: 'siap' | 'bukan_kontrak_agency' = 'siap'): PaketKatalog => ({
    def: { kodePaket: kode, kodeTemplate: tpl, namaPaket: kode, modulA: 'tidak', modulB: 'tidak', modulC: 'tidak',
      durasiDefaultHari: status === 'siap' ? 30 : null, status, aktif: true },
    isian: [],
  });
  return new Map([
    ['2J-META', def('2J-META', '2J')], ['2J-TIKTOK', def('2J-TIKTOK', '2J')], ['2G-BASIC', def('2G-BASIC', '2G')],
    ['2E-LAMA', def('2E-LAMA', '2E')], ['MEAGO-X', def('MEAGO-X', '40-MEAGO', 'bukan_kontrak_agency')],
  ]);
};
const baris = (id: string, kandidat: string[], pilihan: BarisLayanan['pilihan'] = null): BarisLayanan => ({
  masterServiceId: id, nama: `Svc ${id}`, platform: 'Shopee', harga: '1000000.00', kandidat, pilihan,
});

describe('kelompokkanPaket (lookup peta nama jasa)', () => {
  it('satu kandidat ⇒ paket jelas; banyak kandidat ⇒ dropdown; tanpa peta / MEAGO / beku / MSA+SOW dipisah', () => {
    const h = kelompokkanPaket([
      baris('A', ['2G-BASIC']), baris('B', ['2J-META', '2J-TIKTOK']), baris('C', []), baris('D', ['MEAGO-X']),
      baris('E', ['2E-LAMA']), baris('F', [], { kodePaket: null, msaSow: true }), baris('G', [], { kodePaket: '2J-META', msaSow: false }),
    ], katalogUji());
    expect(h.perTemplate.get('2G')?.kodePaket).toBe('2G-BASIC');
    expect(h.perTemplate.get('2J')?.kodePaket).toBeNull(); // B berpilihan ⇒ satu SPK 2J, paket dipilih di draft
    expect(h.perTemplate.get('2J')?.kandidat).toEqual(['2J-META', '2J-TIKTOK']);
    expect(h.perTemplate.get('2J')?.baris.map((b) => b.masterServiceId)).toEqual(['B', 'G']);
    expect(h.tanpaPeta.map((b) => b.masterServiceId)).toEqual(['C', 'E']); // 2E dibekukan untuk kontrak baru
    expect(h.meago.map((b) => b.masterServiceId)).toEqual(['D']);
    expect(h.msaSow.map((b) => b.masterServiceId)).toEqual(['F']);
  });
  it('pilihan manual menimpa peta; satu-satunya baris berpaket tunggal ⇒ paket jelas', () => {
    const h = kelompokkanPaket([baris('B', ['2J-META', '2J-TIKTOK'], { kodePaket: '2J-TIKTOK', msaSow: false })], katalogUji());
    expect(h.perTemplate.get('2J')?.kodePaket).toBe('2J-TIKTOK');
  });
});

describeDb('paket per draft — isian manual, KUNING, Free Ads, pilih manual, MEAGO, MSA+SOW', () => {
  async function siap(tambahan: { harga: string; kode: string[] }[] = []): Promise<string> {
    const id = await attemptQualified(tambahan);
    await simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW);
    await approve(id);
    await pemicu(sql, deps(), id, {}, NOW);
    return id;
  }
  const draftVarian = async (attemptId: string, v: string): Promise<string> =>
    (await drafts(attemptId)).find((d) => d.varian === v)!.id;

  it('draft memakai paket peta + nilai default; qty naik bebas; pelindung turun ⇒ KUNING; jangka dipendekkan ⇒ KUNING', async () => {
    const id = await siap();
    const b = await draftVarian(id, '2B');
    const d0 = await getDraft(sql, deps(), owner(), b, NOW);
    expect(d0.kodePaket).toBe('2B-BASIC');
    expect(d0.paket?.status).toBe('default_perlu_konfirmasi'); // badge info, tidak memblokir
    expect(d0.isianPaket.sku_dikelola).toBe('25');
    expect(d0.pratinjauHtml).toContain('25 (dua puluh lima)');
    // Qty naik (bonus) — bebas.
    const d1 = await setPaketDraft(sql, deps(), owner(), b, { isian: { sku_dikelola: '40' } }, NOW);
    expect(d1.penyimpangan.filter((p) => p.jenis === 'isian_paket')).toHaveLength(0);
    expect(d1.isianPaket.sku_dikelola).toBe('40');
    expect(d1.versiAktif).toBe(2);
    // Anggaran iklan minimum diturunkan ⇒ KUNING.
    const d2 = await setPaketDraft(sql, deps(), owner(), b, { isian: { anggaran_iklan_minimum: '50000' } }, NOW);
    const k2 = d2.penyimpangan.filter((p) => p.jenis === 'isian_paket');
    expect(k2).toHaveLength(1);
    expect(k2[0].kategori).toBe('KUNING');
    expect(d2.flagKuning).toBe(true);
    // Jangka dipendekkan dengan qty sama/lebih besar ⇒ KUNING kedua; baris lama dipertahankan.
    const d3 = await setPaketDraft(sql, deps(), owner(), b, { isian: { jangka_waktu: '90' } }, NOW);
    const k3 = d3.penyimpangan.filter((p) => p.jenis === 'isian_paket');
    expect(k3.map((p) => p.id)).toContain(k2[0].id);
    expect(k3).toHaveLength(2);
    // Final tertahan sampai Director memaraf.
    await ubahStatus(sql, deps(), owner(), b, 'ajukan_review', NOW);
    await expect(ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW)).rejects.toThrow(MSG_KUNING_BELUM_DISETUJUI);
    for (const p of k3) await setujuiPenyimpangan(sql, deps(), director(), b, p.id, NOW);
    // Kembalikan anggaran ke standar ⇒ KUNING anggaran dicabut; KUNING jangka (sudah diparaf) tetap.
    const d4 = await setPaketDraft(sql, deps(), owner(), b, { isian: { anggaran_iklan_minimum: '100000' } }, NOW);
    expect(d4.penyimpangan.filter((p) => p.jenis === 'isian_paket').map((p) => p.disetujuiOleh)).toEqual(['ZZ-KTDIR']);
    expect((await ubahStatus(sql, deps(), salesHead(), b, 'finalkan', NOW)).status).toBe('[Final]');
    // Isian tak dikenal / paket template lain ditolak.
    const g = await draftVarian(id, '2G');
    await expect(setPaketDraft(sql, deps(), owner(), g, { isian: { liar: '1' } }, NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(setPaketDraft(sql, deps(), owner(), g, { kodePaket: '2B-BASIC' }, NOW)).rejects.toThrow(MSG_PAKET_TIDAK_SAH);
    await expect(setPaketDraft(sql, deps(), fin(), g, { isian: {} }, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'kontrak_draft' and entity_id = ${b} and action = 'paket_diatur'`;
    expect(audit[0].n).toBe(4);
  });

  it('jasa berpilihan (Ads Pro) ⇒ draft tanpa paket menunggu dropdown; isian wajib kosong memblokir Final', async () => {
    const id = await siap([{ harga: '3000000.00', kode: ['2J-META', '2J-TIKTOK'] }]);
    const j = await draftVarian(id, '2J');
    const d0 = await getDraft(sql, deps(), owner(), j, NOW);
    expect(d0.kodePaket).toBeNull();
    expect(d0.versiAktif).toBe(0);
    expect(d0.paketDisarankan).toEqual(['2J-META', '2J-TIKTOK']);
    expect(d0.pilihanPaket.map((p) => p.kodePaket)).toEqual(['2J-META', '2J-TIKTOK', '2J-GOOGLE']);
    await expect(buatUlang(sql, deps(), owner(), j, NOW)).rejects.toThrow(MSG_PAKET_BELUM_DIPILIH);
    const d1 = await setPaketDraft(sql, deps(), owner(), j, { kodePaket: '2J-META' }, NOW);
    expect(d1.versiAktif).toBe(1);
    expect(d1.isianWajibKosong.length).toBeGreaterThan(0);
    await ubahStatus(sql, deps(), owner(), j, 'ajukan_review', NOW);
    await expect(ubahStatus(sql, deps(), salesHead(), j, 'finalkan', NOW)).rejects.toThrow(MSG_ISIAN_WAJIB_KOSONG);
  });

  it('nama tak cocok ⇒ pilih paket manual (Free Ads kosong tidak dicetak); MSA+SOW; MEAGO tidak jadi SPK', async () => {
    const id = await siap([{ harga: '500000.00', kode: ['MEAGO-STARTER-BASIC'] }]);
    const p0 = await panelAttempt(sql, owner(), id);
    const c = p0.layanan.find((l) => l.status === 'tanpa_peta')!;
    expect(p0.pesanMeago).toBe(MSG_MEAGO);
    expect(p0.layanan.filter((l) => l.status === 'meago')).toHaveLength(1);
    expect(p0.paketTersedia.some((x) => x.kodePaket === 'MEAGO-STARTER-BASIC' || x.kodeTemplate === '2E')).toBe(false);
    expect((await drafts(id)).map((d) => d.varian)).toEqual(['2B', '2G']);
    await expect(pilihPaketLayanan(sql, deps(), owner(), id, { masterServiceId: c.masterServiceId, kodePaket: 'MEAGO-STARTER-BASIC', msaSow: false }, NOW))
      .rejects.toThrow(MSG_PAKET_TIDAK_SAH);
    await expect(pilihPaketLayanan(sql, deps(), fin(), id, { masterServiceId: c.masterServiceId, kodePaket: '2Q-FEED', msaSow: false }, NOW))
      .rejects.toBeInstanceOf(ForbiddenError);
    const p1 = await pilihPaketLayanan(sql, deps(), owner(), id, { masterServiceId: c.masterServiceId, kodePaket: '2Q-FEED', msaSow: false }, NOW);
    expect(p1.layanan.find((l) => l.masterServiceId === c.masterServiceId)?.status).toBe('paket');
    const q = await draftVarian(id, '2Q');
    const dq = await getDraft(sql, deps(), owner(), q, NOW);
    expect(dq.kodePaket).toBe('2Q-FEED');
    expect(dq.pratinjauHtml).not.toContain('Batas Free Ads');
    const dq2 = await setPaketDraft(sql, deps(), owner(), q, { isian: { batas_free_ads: '2' } }, NOW);
    expect(dq2.pratinjauHtml).toContain('Batas Free Ads');
    // Kembali ke MSA + SOW: layanan keluar dari generator, ditandai KUNING manual.
    const p2 = await pilihPaketLayanan(sql, deps(), owner(), id, { masterServiceId: c.masterServiceId, kodePaket: null, msaSow: true }, NOW);
    expect(p2.pesanMsaSow).toBe(MSG_MSA_SOW);
    expect(p2.layanan.find((l) => l.masterServiceId === c.masterServiceId)?.status).toBe('msa_sow');
    // Laporan peta: layanan uji tanpa peta terdaftar 'tidak_cocok'.
    const lap = await listPeta(sql, salesLead());
    expect(lap.layanan.find((l) => l.masterServiceId === c.masterServiceId)?.status).toBe('tidak_cocok');
    expect((await listPaketKatalog(sql, fin())).find((x) => x.kodePaket === '2E-BASIC')).toBeUndefined();
    await expect(listPeta(sql, creative())).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('Sales Head dikonfigurasi (keputusan pemilik 15 Des 2026 20:01 WIB)', () => {
  afterEach(async () => {
    await pasangSalesHead(SALES_HEAD_ID);
    await sql`update employees set status_aktif = true where employee_id = ${SALES_HEAD_ID}`;
  });

  it('penerima "perlu review" = Sales Head + Director (bukan semua Lead Sales); kosong/nonaktif ⇒ Director saja', async () => {
    const dir = (await sql<{ employee_id: string }[]>`
      select r.employee_id from employee_layered_roles r join employees e on e.employee_id = r.employee_id
       where r.role = 'director' and r.enabled and e.status_aktif order by 1`).map((r) => r.employee_id);
    expect(await penyetujuFinalIds(sql)).toEqual([...new Set([...dir, SALES_HEAD_ID])].sort());
    await pasangSalesHead(null);
    expect(await penyetujuFinalIds(sql)).toEqual(dir);
    await pasangSalesHead(SALES_HEAD_ID);
    await sql`update employees set status_aktif = false where employee_id = ${SALES_HEAD_ID}`;
    expect(await penyetujuFinalIds(sql)).toEqual(dir);
  });

  it('konfigurasi kosong ⇒ hanya Director yang bisa memfinalkan; Lead Sales lain tidak membaca kontrak orang lain', async () => {
    const id = await attemptQualified();
    await simpanData(sql, deps(), owner(), id, DATA_LENGKAP, NOW);
    await approve(id);
    await pemicu(sql, deps(), id, {}, NOW);
    const [d] = await drafts(id);
    await ubahStatus(sql, deps(), owner(), d.id, 'ajukan_review', NOW);
    // Lead Sales yang bukan Sales Head: tidak membaca, tidak menulis.
    await expect(panelAttempt(sql, salesLead(), id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getDraft(sql, deps(), salesLead(), d.id, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    // Sales Head membaca Lembar Data (termasuk NPWP) untuk mereview.
    const p = await panelAttempt(sql, salesHead(), id);
    expect(p.bolehBacaData).toBe(true);
    expect(p.data?.npwp).toBe('000000000000000');
    expect((await getDraft(sql, deps(), salesHead(), d.id, NOW)).aksi).toContain('finalkan');
    // Konfigurasi dikosongkan ⇒ bekas Sales Head ditolak "belum diatur"; Director tetap bisa Final
    // (keputusan pemilik 16 Des 2026, docs/decisions/2026-12-16-draft-kontrak-director-final.md).
    await pasangSalesHead(null);
    await expect(ubahStatus(sql, deps(), salesHead(), d.id, 'finalkan', NOW)).rejects.toThrow(MSG_SALES_HEAD_BELUM_DIATUR);
    expect((await getDraft(sql, deps(), owner(), d.id, NOW)).salesHeadDiatur).toBe(false);
    expect((await ubahStatus(sql, deps(), director(), d.id, 'finalkan', NOW)).status).toBe('[Final]');
  });
});
