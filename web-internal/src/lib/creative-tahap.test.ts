import { describe, expect, it } from 'vitest';
import {
  aksiTersedia, bottleneckTerbesar, canActTahap, canAssignTahap, canSeeHandover, canSeeOverview, cekBarisAksi,
  MSG_CATATAN_TAHAP_WAJIB, MSG_LINK_PUBLIKASI_WAJIB, MSG_LINK_WAJIB, persenSelesai, ST_BELUM, ST_MENUNGGU_AM,
  ST_MENUNGGU_QC, ST_REVISI, ST_SEDANG, ST_SELESAI, statusAsalAksi, tahapQuery, toAksiRows,
} from './creative-tahap';
import type { Role } from './types';

const role = (division: string, level: string, extra: Partial<Role> = {}): Role =>
  ({ division, level, od: false, director: false, ...extra }) as Role;

describe('creative-tahap — aksi per status (cermin edgeForAksi server)', () => {
  it('script: mulai → submit → QC → approval AM', () => {
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_BELUM })).toEqual(['mulai']);
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_SEDANG })).toEqual(['submit']);
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_MENUNGGU_QC })).toEqual(['qc_lolos', 'qc_revisi']);
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_MENUNGGU_AM })).toEqual(['am_approve', 'am_revisi']);
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_REVISI })).toEqual(['kerjakan_ulang']);
    expect(aksiTersedia({ tahap: 'script', status_efektif: ST_SELESAI })).toEqual([]);
  });
  it('guideline di-approve Leader (tanpa AM); shooting/posting tanpa QC', () => {
    expect(aksiTersedia({ tahap: 'content_guideline', status_efektif: ST_MENUNGGU_QC })).toEqual(['qc_lolos', 'qc_revisi']);
    expect(statusAsalAksi('am_approve', 'content_guideline')).toBeNull();
    expect(statusAsalAksi('qc_lolos', 'shooting')).toBeNull();
    expect(statusAsalAksi('qc_lolos', 'posting')).toBeNull();
  });
  it('editing tidak punya tombol di sini (lewat Asset)', () => {
    for (const st of [ST_BELUM, ST_SEDANG, ST_MENUNGGU_QC, ST_REVISI]) {
      expect(aksiTersedia({ tahap: 'editing', status_efektif: st })).toEqual([]);
    }
  });
});

describe('creative-tahap — validasi klien', () => {
  const t = (id: string, tahap: 'script' | 'posting', output_link: string | null = null) => ({ id, tahap, output_link });
  it('revisi wajib catatan per baris', () => {
    expect(cekBarisAksi('qc_revisi', [t('a', 'script')], {}, {})).toBe(MSG_CATATAN_TAHAP_WAJIB);
    expect(cekBarisAksi('qc_revisi', [t('a', 'script')], { a: 'perbaiki hook' }, {})).toBeNull();
  });
  it('submit wajib link; posting = link publikasi', () => {
    expect(cekBarisAksi('submit', [t('a', 'script')], {}, {})).toBe(MSG_LINK_WAJIB);
    expect(cekBarisAksi('submit', [t('a', 'posting')], {}, {})).toBe(MSG_LINK_PUBLIKASI_WAJIB);
    expect(cekBarisAksi('submit', [t('a', 'posting')], {}, { a: 'https://tiktok.com/x' })).toBeNull();
    expect(cekBarisAksi('submit', [t('a', 'script', 'https://docs/x')], {}, {})).toBeNull();
  });
  it('toAksiRows membuang kunci kosong', () => {
    expect(toAksiRows(['a', 'b'], { a: ' c ' }, { b: 'https://x' })).toEqual([
      { tugas_id: 'a', catatan: 'c' }, { tugas_id: 'b', output_link: 'https://x' },
    ]);
  });
  it('tahapQuery', () => {
    expect(tahapQuery({})).toBe('');
    expect(tahapQuery({ tahap: ['script', 'shooting'], saya: true })).toBe('?tahap=script%2Cshooting&saya=1');
  });
});

describe('creative-tahap — gerbang tampilan per peran', () => {
  const leaderCreative = role('Creative', 'lead');
  const staffCreative = role('Creative', 'staff');
  const am = role('Account', 'staff');
  const accountLead = role('Account', 'lead');
  const od = role('Management', 'staff', { od: true });
  const director = role('Management', 'staff', { director: true });
  it('assign: Leader Creative & Director saja', () => {
    expect(canAssignTahap(leaderCreative)).toBe(true);
    expect(canAssignTahap(director)).toBe(true);
    for (const r of [staffCreative, am, accountLead, od]) expect(canAssignTahap(r)).toBe(false);
  });
  it('overview: Leader Creative, Account lead, OD, Director', () => {
    for (const r of [leaderCreative, accountLead, od, director]) expect(canSeeOverview(r)).toBe(true);
    for (const r of [staffCreative, am]) expect(canSeeOverview(r)).toBe(false);
  });
  it('handover: Leader Creative, OD, Director', () => {
    for (const r of [leaderCreative, od, director]) expect(canSeeHandover(r)).toBe(true);
    for (const r of [staffCreative, am, accountLead]) expect(canSeeHandover(r)).toBe(false);
  });
  it('OD murni nol tombol; OD+Director boleh', () => {
    expect(canActTahap(od)).toBe(false);
    expect(canActTahap(role('Management', 'staff', { od: true, director: true }))).toBe(true);
    expect(canActTahap(staffCreative)).toBe(true);
  });
});

describe('creative-tahap — angka turunan', () => {
  it('persen selesai: pembagian nol → —', () => {
    expect(persenSelesai({ total: 0, selesai: 0 })).toBe('—');
    expect(persenSelesai({ total: 4, selesai: 1 })).toBe('25%');
  });
  it('bottleneck terbesar', () => {
    const b = { guideline: 0, script: 2, qc_script: 5, approval_script: 0, shooting: 1, editing: 0, qc_aset_smo: 3, approval_am_aset: 0, qc_store_ops: 0, posting: 0 };
    expect(bottleneckTerbesar(b)).toEqual({ key: 'qc_script', n: 5 });
    expect(bottleneckTerbesar({ ...b, script: 0, qc_script: 0, shooting: 0, qc_aset_smo: 0 })).toBeNull();
  });
});
