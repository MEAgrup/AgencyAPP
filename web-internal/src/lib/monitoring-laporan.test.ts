import { describe, expect, it } from 'vitest';
import { hrefDetail, labelPeriode, labelToko, labelWaktuWib, saringKlien, type BarisMonitoring } from './monitoring-laporan';

const dok = { id: '7', periode_mulai: '2026-12-21', periode_selesai: '2026-12-27', selesai_pada: '', lite: false };
const baris = (o: Partial<BarisMonitoring> = {}): BarisMonitoring => ({
  client_id: 'CLI-1', client_platform_id: 5, klien_nama: 'Alpha Digital', platform: 'Shopee', toko_penanda: null,
  layanan: [], am_nama: null, sales_nama: null, advertiser_nama: [], boleh_buka_laporan: true,
  weekly_report: [], monthly_report: [], onboarding_deck: [], weekly_deck: [], monthly_deck: [], ...o,
});

describe('monitoring laporan', () => {
  it('mencari nama klien tanpa peduli huruf besar/kecil', () => {
    const rows = [baris(), baris({ klien_nama: 'Beta' })];
    expect(saringKlien(rows, '  ALPHA ')).toHaveLength(1);
    expect(saringKlien(rows, '')).toHaveLength(2);
  });
  it('label periode dan toko', () => {
    expect(labelPeriode(dok, true)).toBe('21–27 Des 2026');
    expect(labelPeriode({ periode_mulai: '2026-11-30', periode_selesai: '2026-12-06' }, true)).toBe('30 Nov–6 Des 2026');
    expect(labelPeriode({ periode_mulai: '2026-12-28', periode_selesai: '2027-01-03' }, true)).toBe('28 Des 2026–3 Jan 2027');
    expect(labelPeriode({ periode_mulai: '2026-11-01', periode_selesai: '2026-11-30' }, false)).toBe('November 2026');
    expect(labelToko(baris({ toko_penanda: '99' }))).toBe('Shopee (99)');
  });
  it('waktu dalam WIB', () => {
    expect(labelWaktuWib('2026-12-20T18:05:00.000Z')).toBe('21 Des 2026, 01.05 WIB');
  });
  it('tautan detail', () => {
    expect(hrefDetail(baris(), 'weekly_report', dok)).toBe('/account/pdt/laporan?klien=CLI-1&platform=5&jenis=mingguan&periode=2026-12-21');
    expect(hrefDetail(baris(), 'monthly_report', dok)).toContain('jenis=bulanan');
    expect(hrefDetail(baris({ boleh_buka_laporan: false }), 'monthly_report', dok)).toBeNull();
    expect(hrefDetail(baris(), 'weekly_deck', dok)).toBe('/account/master-deck/7');
  });
});
