/**
 * Data contoh untuk screenshot panduan per divisi (`web-internal/public/panduan/<divisi>/`).
 * Hanya untuk DB lokal hasil `scripts/db-rebuild.sh`; jalankan sekali per rebuild.
 *
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/cdps \
 *   npx tsx scripts/seed-panduan-tim.ts > panduan-ids.json
 *
 * Semua toko, orang, dan angka adalah karangan. Tiap langkah berdiri sendiri:
 * yang gagal dicatat di stderr dan tidak menghentikan sisanya.
 */
import { permission } from '@cdps/core';
import { createClient } from '@cdps/db';
import {
  leads, sales, finance, account, creative, kol, storeops, ads,
  campaign, dailyactivity, internaltask, creativeTahap, dailyops, task, stage,
} from '@cdps/domain';
import { seedRisetAwalSelesai } from '../packages/domain/src/__fixtures__/riset-awal';

const URL = process.env.DATABASE_URL ?? '';
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(URL)) throw new Error('seed-panduan-tim hanya untuk DB lokal');
const sql = createClient(URL);
const ids: Record<string, unknown> = {};

type Lvl = 'staff' | 'lead' | 'spv';
const act = (employeeId: string, division: string, level: Lvl = 'staff') =>
  ({ employeeId, divisi: division, role: permission.makeRole({ division, level }) });
const dir = { employeeId: 'EMP-0008', divisi: 'Management', role: permission.makeRole({ director: true }) };
const budi = act('EMP-0001', 'Sales');
const sinta = act('EMP-0002', 'Account');
const kenny = act('EMP-0004', 'Ads');
const putri = act('EMP-0005', 'KOL');

const ORANG: [string, string, string, string, string, Lvl][] = [
  ['EMP-0101', 'Ayu Permata', 'Account', 'Account Lead', 'Account', 'lead'],
  ['EMP-0102', 'Bayu Saputra', 'Ads', 'Ads Lead', 'Ads', 'lead'],
  ['EMP-0103', 'Citra Dewanti', 'Creative', 'Creative Lead', 'Creative', 'lead'],
  ['EMP-0104', 'Dimas Prakoso', 'KOL', 'KOL Lead', 'KOL', 'lead'],
  ['EMP-0105', 'Eka Wulandari', 'Finance', 'Finance Head', 'Finance', 'lead'],
  ['EMP-0106', 'Farah Amalia', 'Marketing', 'Marketing Staff', 'Marketing', 'staff'],
  ['EMP-0107', 'Gilang Ramadhan', 'Live Stream', 'Live Staff', 'Live Stream', 'staff'],
  ['EMP-0108', 'Hana Safira', 'AI Optimizer', 'AI Optimizer', 'AI Optimizer', 'staff'],
  ['EMP-0109', 'Indra Kusuma', 'Store Operation', 'Store Operation', 'Store Operation', 'staff'],
  ['EMP-0110', 'Joko Susilo', 'Creative', 'Content Creator', 'Creative', 'staff'],
  ['EMP-0111', 'Kirana Putri', 'Creative', 'Social Media Officer', 'Creative', 'staff'],
];

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  try { const r = await fn(); console.error('ok   ', name); return r; } catch (e) {
    console.error('GAGAL', name, '-', (e as Error).message); return null;
  }
}
let seq = 0;
const phone = () => `0812${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;
const hari = (n: number) => { const d = new Date(Date.now() + 7 * 3600e3 + n * 864e5); return d.toISOString().slice(0, 10); };

async function layanan(id: string, nama: string, harga: string) {
  await sql`insert into master_services (id, created_by) values (${id}, 'EMP-0006') on conflict do nothing`;
  await sql`insert into master_service_versions (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, plan_tier, durasi_bulan, created_by)
    values (${id}, 1, ${nama}, ${harga}, '10% of standard price', true, '2020-01-01', 'flat', 'ditentukan_am', 3, 'EMP-0006') on conflict do nothing`;
}
async function qualified(nama: string, toko: string, kategori: string, platform: string, svc: string[]) {
  const reg = await leads.register(sql, budi, { leadName: nama, phoneNumber: phone() });
  await sales.markContacted(sql, budi, reg.attempt.id);
  await sales.submitQualifiedForm(sql, budi, reg.attempt.id, {
    namaPic: nama, toko, kota: 'Bandung', linkToko: 'https://contoh.id/toko', kategori, platform,
    gmvBaseline: '150000000', targetGmv: '300000000', services: svc.map((s) => ({ masterServiceId: s, quantity: 1 })),
  });
  return reg.attempt.id;
}
async function tutup(attempt: string, nilai: string, termin: string) {
  await sales.submitNegotiation(sql, budi, attempt, [], true);
  return sales.close(sql, budi, attempt, {
    contractAttachment: 'https://drive.google.com/contoh-spk',
    catatanClosing: 'Owner minta laporan tiap Senin. Fokus TikTok Shop dulu, Shopee menyusul bulan kedua.',
    parties: { primarySalespersonId: 'EMP-0001', allocations: [{ salespersonId: 'EMP-0001', basisPoints: 10000 }] },
    paymentScheme: sales.PAYMENT_SCHEME_TERMIN,
    installments: [{ amount: nilai, dueDate: hari(-20) }, { amount: termin, dueDate: hari(10) }],
  });
}

async function main() {
  await sql`update employees set nama = 'Direktur Contoh' where employee_id = 'EMP-0008'`;
  await sql`update employees set nama = 'Direktur Contoh 2' where employee_id = 'EMP-0009'`;
  await sql`update employees set nama = 'Direktur Contoh 3' where employee_id = 'EMP-0010'`;
  for (const [id, nama, divisi, jabatan, division, level] of ORANG) {
    await sql`insert into role_mappings (divisi, jabatan, division, level) values (${divisi}, ${jabatan}, ${division}, ${level === 'lead' ? 'staff' : level}) on conflict do nothing`;
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) values (${id}, ${nama}, ${`${id.toLowerCase()}@contoh.id`}, ${divisi}, ${jabatan}, true, 'SYSTEM') on conflict do nothing`;
    if (level === 'lead') await sql`insert into employee_layered_roles (employee_id, role) values (${id}, 'spv') on conflict do nothing`;
  }
  await sql`insert into employee_layered_roles (employee_id, role) values ('EMP-0006', 'spv') on conflict do nothing`;
  for (const [e, p] of [['EMP-0003', 'content_strategist'], ['EMP-0110', 'content_creator'], ['EMP-0111', 'smo']]) {
    await sql`insert into creative_peran_pic (employee_id, peran, created_by, updated_by) values (${e}, ${p}, 'EMP-0103', 'EMP-0103') on conflict do nothing`;
  }
  await layanan('MSV-CTH-1', 'Kelola TikTok Shop + GMV Max', '9000000.00');
  await layanan('MSV-CTH-2', 'Paket Video Konten 12', '6000000.00');
  await layanan('MSV-CTH-3', 'KOL & Affiliate Management', '5000000.00');

  // Marketing dan pipeline Sales di berbagai tahap.
  await step('campaign marketing', async () => {
    const f = act('EMP-0106', 'Marketing');
    const c = await campaign.createCampaign(sql, f, { name: 'Webinar Naik Kelas TikTok Shop', channel: 'TikTok', online: true, startDate: hari(-14) });
    await campaign.transitionCampaign(sql, f, c.id, 'Active');
    ids.campaign = c.id;
  });
  await step('lead baru', async () => { ids.attemptBaru = (await leads.register(sql, budi, { leadName: 'Ibu Ratna', phoneNumber: phone() })).attempt.id; });
  await step('lead contacted', async () => {
    const r = await leads.register(sql, budi, { leadName: 'Pak Hendra', phoneNumber: phone() });
    await sales.markContacted(sql, budi, r.attempt.id); ids.attemptContacted = r.attempt.id;
  });
  ids.attemptQualified = await step('lead qualified', () => qualified('Ibu Sari', 'Contoh Skincare Store', 'Kecantikan', 'Shopee', ['MSV-CTH-1']));

  ids.attemptClosing = await step('siap closing', async () => {
    const a = await qualified('Pak Anton', 'Contoh Dapur Kita', 'Rumah Tangga', 'Shopee', ['MSV-CTH-1']);
    await sales.submitNegotiation(sql, budi, a, [], true); return a;
  });
  await step('negosiasi menunggu', async () => {
    const a = await qualified('Ibu Tika', 'Contoh Bayi Ceria', 'Ibu & Bayi', 'TikTok Shop', ['MSV-CTH-1']);
    await sales.submitNegotiation(sql, budi, a, [{ masterServiceId: 'MSV-CTH-1', proposedPrice: '7500000.00', commissionRule: '10% of standard price' }] as never, false, 'Kontrak langsung 6 bulan, minta potongan bulan pertama.');
    ids.attemptNego = a;
  });

  // Klien utama: lunas termin pertama dan sudah punya AM.
  const a1 = await qualified('Ibu Laras', 'Toko Contoh Hijab', 'Fashion Muslim', 'TikTok Shop', ['MSV-CTH-1', 'MSV-CTH-2', 'MSV-CTH-3']);
  const c1 = await tutup(a1, '10000000', '10000000');
  ids.clientId = c1.clientId; ids.trxId = c1.transactionId;
  const inst = await sql<{ id: string }[]>`select id from installments where transaction_id = ${c1.transactionId} order by installment_no`;
  await finance.verifyPayment(sql, dir, { transactionId: c1.transactionId, installmentId: inst[0].id, amount: '10000000', receivedDate: hari(-18), proofOfPayment: 'https://drive.google.com/contoh-bukti' });
  await account.assignAM(sql, dir, c1.clientId, 'EMP-0002');
  // Klien kedua: sudah bayar, menunggu AM. Klien ketiga: menunggu verifikasi Finance.
  await step('klien intake', async () => {
    const c = await tutup(await qualified('Pak Yusuf', 'Contoh Elektronik', 'Elektronik', 'Shopee', ['MSV-CTH-1']), '4500000', '4500000');
    const i = await sql<{ id: string }[]>`select id from installments where transaction_id = ${c.transactionId} order by installment_no`;
    await finance.verifyPayment(sql, dir, { transactionId: c.transactionId, installmentId: i[0].id, amount: '4500000', receivedDate: hari(-2) });
  });
  await step('klien belum bayar', async () => {
    const c = await tutup(await qualified('Ibu Mega', 'Contoh Snack Nusantara', 'Makanan', 'TikTok Shop', ['MSV-CTH-2']), '3000000', '3000000');
    ids.trxBaru = c.transactionId;
  });

  const svc = (await sql<{ id: string; name: string }[]>`select id, name from services where client_id = ${c1.clientId} order by id`);
  [ids.svc1, ids.svc2, ids.svc3] = svc.map((s) => s.id);
  await seedRisetAwalSelesai(sql, c1.clientId);
  for (const s of svc) await step(`tanpa strategi ${s.name}`, () => account.setStrategyRequirement(sql, dir, s.id, false, 'Data contoh panduan'));

  const brief = (n: string, division: string, title: string, type: string, qty: number, svcId: string, extra: object = {}) =>
    step(`brief ${division}`, async () => {
      const b = await account.createBrief(sql, sinta, svcId, { title, assignedDivision: division, deliverableType: type, quantityTarget: qty, dueDate: hari(7), priority: 'High', instructions: 'Sorot bahan adem dan 5 pilihan warna. Referensi ada di folder Drive klien.', ...extra } as never);
      ids[n] = b.id; return b.id;
    });
  const bCre = await brief('briefCreative', 'Creative', 'Video Pashmina Instan 12.12', 'Video', 4, svc[1].id, { creativeNeedType: 'script' });
  const bAds = await brief('briefAds', 'Ads', 'GMV Max Pashmina Januari', 'Iklan', 1, svc[0].id);
  const bKol = await brief('briefKol', 'KOL', 'Affiliate Pashmina 10 Kreator', 'Konten KOL', 3, svc[2].id);
  await brief('briefLive', 'Live Stream', 'Live Promo Akhir Tahun', 'Live', 2, svc[0].id);
  await brief('briefAi', 'AI Optimizer', 'Optimasi Judul & Gambar 5 SKU', 'Optimasi SKU', 5, svc[0].id);
  const bSto = await brief('briefStore', 'Store Operation', 'Upload Listing 5 SKU Unggulan', 'Optimasi SKU', 5, svc[0].id);
  const bRev = await brief('briefReview', 'AI Optimizer', 'Riset Kata Kunci Hijab Sport', 'Optimasi SKU', 1, svc[0].id);

  if (bCre) {
    for (let i = 1; i <= 4; i += 1) await step(`aset ${i}`, () => creative.createAsset(sql, dir, bCre, { sequenceNo: i, contentName: `Pashmina Instan - Video ${i}` } as never));
    const aset = await sql<{ id: string }[]>`select id from assets where brief_id = ${bCre} order by sequence_no`;
    ids.assetId = aset[0]?.id;
    const spv = act('EMP-0103', 'Creative', 'spv');
    await step('tugas script', () => creativeTahap.assignTahap(sql, spv, bCre, { tahap: 'script', assetIds: aset.map((x) => x.id), picEmployeeId: 'EMP-0110', dueDate: hari(2) }));
    await step('tugas shooting', () => creativeTahap.assignTahap(sql, spv, bCre, { tahap: 'shooting', assetIds: aset.map((x) => x.id), picEmployeeId: 'EMP-0110', dueDate: hari(4) }));
    await step('tugas editing', () => creativeTahap.assignTahap(sql, spv, bCre, { tahap: 'editing', assetIds: aset.map((x) => x.id), picEmployeeId: 'EMP-0110', dueDate: hari(6) }));
    await step('tugas posting', () => creativeTahap.assignTahap(sql, spv, bCre, { tahap: 'posting', assetIds: aset.map((x) => x.id), picEmployeeId: 'EMP-0111', dueDate: hari(7) }));
    const joko = act('EMP-0110', 'Creative');
    await step('script menunggu QC', async () => {
      const t = await sql<{ id: string }[]>`select id from creative_tahap_tugas where brief_id = ${bCre} and tahap = 'script' order by id limit 2`;
      for (const [aksi, link] of [['mulai', ''], ['submit', 'https://docs.google.com/contoh-script']]) {
        const r = await creativeTahap.aksiTahapBatch(sql, joko, aksi, t.map((x) => ({ tugasId: x.id, outputLink: link })) as never);
        if (r.rejected) throw new Error(r.rejections[0].reason);
      }
    });
    await step('aset menunggu SMO', async () => {
      await task.startAsset(sql, joko, aset[3].id);
      await task.submitAsset(sql, joko, aset[3].id, 'https://drive.google.com/contoh-video-final');
    });
    await step('slot produksi', () => dailyops.createSlot(sql, spv, { tanggal: hari(0), clientId: c1.clientId, studioCode: 'RAJAWALI', waktuMulai: '09:00', waktuSelesai: '11:00', assignedPic: 'EMP-0110', jenisPaket: 'Paket Video', taskType: 'Shoot', targetQty: 4, notes: '' } as never));
  }
  await brief('briefCreative2', 'Creative', 'Video Hijab Sport Januari', 'Video', 6, svc[1].id, { creativeNeedType: 'script' });
  const bJalan = await brief('briefJalan', 'AI Optimizer', 'Optimasi Deskripsi 3 SKU', 'Optimasi SKU', 3, svc[0].id);
  if (bKol) {
    const k1 = await step('booking 1', () => kol.createBooking(sql, putri, bKol, { creatorName: '@kreator.contoh1', platform: 'TikTok', sourcePool: 'MCN MEA Roster', agreedRate: '750000' }));
    ids.booking = k1?.id;
    const k2 = await step('booking 2', () => kol.createBooking(sql, putri, bKol, { creatorName: '@kreator.contoh2', platform: 'TikTok', sourcePool: 'MCN MEA Roster', agreedRate: '500000' }));
    if (k2) await step('booking sampai QC', async () => {
      await kol.book(sql, putri, k2.id); await kol.startContent(sql, putri, k2.id);
      await kol.submitContent(sql, putri, k2.id, 'https://www.tiktok.com/@contoh/video/1');
      await kol.sendToQCReview(sql, putri, k2.id); await kol.passQC(sql, dir, k2.id);
      const p = await kol.createPaymentRequest(sql, putri, k2.id, '500000', 'BCA 0000000000 a.n. Kreator Contoh');
      ids.paymentRequest = p.id; ids.bookingQc = k2.id;
    });
  }
  if (bSto) for (const [i, n] of ['Pashmina Instan Premium', 'Hijab Sport Dryfit', 'Bergo Kerut Harian'].entries()) {
    await step(`sku ${n}`, async () => {
      const r = await storeops.createSku(sql, dir, bSto, { namaProduk: n, requestType: 'Shopee New', jenisGambar: 'Cover Only', totalReqPicture: 5, expectedDone: hari(5 + i), targetCtr: 3.5, targetCvr: 1.2, targetRating: 4.5 });
      await storeops.assignPic(sql, dir, r.id, 'EMP-0109');
    });
  }
  if (bAds) await step('campaign ads', async () => {
    await task.startTask(sql, kenny, bAds);
    const c = await ads.createCampaign(sql, kenny, bAds, { platform: 'TikTok Shop Ads', objective: 'Penjualan produk', budget: '500000', startDate: hari(-7), targetKpi: 'ROAS 5', tipeIklan: 'GMV Max Product' });
    ids.adsCampaign = c.id;
  });
  for (const [b, p, d] of [[ids.briefAi, 'EMP-0108', 'AI Optimizer'], [bRev, 'EMP-0108', 'AI Optimizer'], [bSto, 'EMP-0109', 'Store Operation'], [bAds, 'EMP-0004', 'Ads']] as [string, string, string][]) {
    await step(`pic ${d}`, () => task.assignPic(sql, dir, b, p));
  }
  if (bRev) await step('brief siap review', async () => {
    const hana = act('EMP-0108', 'AI Optimizer');
    await task.startTask(sql, hana, bRev);
    const tahap = await sql<{ stage_code: string }[]>`select d.stage_code from stage_definition d join briefs b on b.stage_pipeline_code = d.pipeline_code where b.id = ${bRev} and d.sumber = 'stage' order by d.urutan`;
    for (const t of tahap) { try { await stage.advanceStage(sql, dir, bRev, t.stage_code); } catch (e) { console.error('   tahap', t.stage_code, (e as Error).message); } }
    await task.submitTask(sql, hana, bRev, 'https://docs.google.com/contoh-hasil');
  });

  if (bJalan) await step('brief sedang dikerjakan', async () => {
    const hana = act('EMP-0108', 'AI Optimizer');
    await task.assignPic(sql, dir, bJalan, 'EMP-0108');
    await task.startTask(sql, hana, bJalan);
    for (const t of ['Ambil SKU', 'Riset', 'Perbaikan', 'QC', 'Approve', 'Terapkan']) await stage.advanceStage(sql, dir, bJalan, t);
  });

  // Aktivitas harian + penugasan.
  for (const [a, jenis, ket, m, s] of [
    [sinta, 'Meeting Klien', 'Weekly meeting Toko Contoh Hijab, bahas stok promo 12.12', '09:00', '10:00'],
    [sinta, 'Input Data', 'Rekap Mingguan Toko Contoh Hijab', '13:00', '13:30'],
    [kenny, 'Input Data', 'Upload PDT mingguan Toko Contoh Hijab', '09:00', '09:20'],
    [budi, 'Meeting Klien', 'Presentasi penawaran Contoh Skincare Store', '14:00', '15:00'],
  ] as const) await step(`aktivitas ${jenis}`, () => dailyactivity.log(sql, a, { activityType: jenis, activityDate: hari(0), jamMulai: m, jamSelesai: s, keterangan: ket } as never));
  await step('penugasan', () => internaltask.createTask(sql, act('EMP-0101', 'Account', 'spv'), { judul: 'Rapikan data PIC klien', deskripsi: 'Cek nama dan nomor PIC semua klien Anda.', assigneeId: 'EMP-0002', dueDate: hari(3) }));

  // PDT: empat bulan penuh; tiga laporan terbit, November masih draf.
  await step('pdt', async () => {
    const cp = Number((await sql<{ id: number }[]>`select id::int as id from client_platforms where client_id = ${c1.clientId} and active limit 1`)[0].id);
    ids.clientPlatformId = cp;
    const bulan: [string, string, number, number, number][] = [['2026-08-01', '2026-08-31', 31, 4_300_000, 8.0], ['2026-09-01', '2026-09-30', 30, 5_200_000, 8.1], ['2026-10-01', '2026-10-31', 31, 6_800_000, 8.4], ['2026-11-01', '2026-11-30', 30, 8_900_000, 8.8]];
    for (const [mulai, selesai, n, gmv] of bulan) {
      const [b] = await sql<{ id: number }[]>`insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
        values (${c1.clientId}, ${cp}, 'tiktok', ${mulai}::date, ${selesai}::date, 'verified', 11, '2099-01-01', 'EMP-0004') returning id::int as id`;
      for (let d = 1; d <= n; d += 1) await sql`insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pembeli, pembeli_baru)
        values (${cp}, ${mulai.slice(0, 8) + String(d).padStart(2, '0')}::date, 'net', 'tiktok', ${b.id}, 11, ${gmv + (d % 7) * 350_000}, ${50 + (d % 9)}, ${1500 + d * 12}, ${46 + (d % 9)}, ${20 + (d % 5)})`;
    }
    ids.kiriman = [];
    for (const [mulai, selesai, n, gmv, skor] of bulan) {
      const payload = { schema: 'cdps.pdt.laporan.tiktok.v1', kpi: { gmv: gmv * n }, skor: { total: skor, label: 'SEHAT' } };
      const [k] = await sql<{ id: number }[]>`insert into pdt_laporan_kiriman (client_platform_id, jenis_periode, periode_mulai, periode_selesai, payload, parser_versi, dikirim_pada, dikirim_oleh)
        values (${cp}, 'bulanan', ${mulai}::date, ${selesai}::date, ${sql.json(payload as never)}, 11, now(), 'EMP-0002') returning id::int as id`;
      await sql`insert into pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, ditulis_oleh)
        values (${k.id}, 0, 'mesin', 'Penjualan naik stabil.', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'Lanjutkan.', '[]'::jsonb, 'EMP-0002')`;
      await sql`insert into pdt_laporan_publikasi (kiriman_id, status, insight_revisi, diterbitkan_pada, diterbitkan_oleh)
        values (${k.id}, ${mulai === '2026-11-01' ? '[Draf]' : '[Terbit]'}, 0, ${mulai === '2026-11-01' ? null : new Date()}, ${mulai === '2026-11-01' ? null : 'EMP-0002'})`;
      (ids.kiriman as number[]).push(k.id);
    }
  });
  await step('rekap mingguan', async () => {
    await sql`insert into weekly_result_recap (id, client_id, plan_id, iso_year, iso_week, minggu_mulai, minggu_akhir, status, created_by)
      values ('WRR-202612-9001', ${c1.clientId}, null, 2026, 51, '2026-12-14', '2026-12-20', 'Terbuka', 'SYSTEM') on conflict do nothing`;
    await sql`select wrr_aggregate('WRR-202612-9001')`;
    ids.recap = 'WRR-202612-9001';
  });
  console.log(JSON.stringify(ids, null, 2));
}
main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(() => sql.end());
