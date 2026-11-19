import { describe, expect, it } from 'vitest';
import { clientsQueryString, picLabel, salesPicLabel } from './clients';

// Feedback OD 27-10-2026 — filter Direktori Klien dikirim ke server.
describe('clientsQueryString', () => {
  it('tanpa filter = tanpa query string', () => {
    expect(clientsQueryString()).toBe('');
    expect(clientsQueryString({ q: '', closing_dari: '', closing_sampai: '', status_rilis: '', urut: 'terbaru' })).toBe('');
  });

  it('membawa rentang tanggal closing, status rilis, urut, dan kursor', () => {
    const p = new URLSearchParams(clientsQueryString({
      q: 'Toko A', closing_dari: '2026-10-01', closing_sampai: '2026-10-27',
      status_rilis: 'menunggu_finance', urut: 'terlama', cursor: 'abc', limit: 50,
    }));
    expect(p.get('q')).toBe('Toko A');
    expect(p.get('closing_dari')).toBe('2026-10-01');
    expect(p.get('closing_sampai')).toBe('2026-10-27');
    expect(p.get('status_rilis')).toBe('menunggu_finance');
    expect(p.get('urut')).toBe('terlama');
    expect(p.get('cursor')).toBe('abc');
    expect(p.get('limit')).toBe('50');
  });
});

// Bug report Tim OD 2026-11-16 — kolom Sales PIC menampilkan NIK, bukan nama.
describe('salesPicLabel', () => {
  it('menampilkan nama lengkap Sales PIC bila server mengirimnya', () => {
    expect(salesPicLabel({ sales_pic_id: '2409230432', sales_pic_nama: 'Budi Santoso' })).toBe('Budi Santoso');
  });

  it('jatuh ke NIK hanya bila nama tidak ditemukan', () => {
    // Server sudah jatuh ke NIK (employee_display_name); FE juga tahan nama kosong
    // atau field yang hilang dari respons lama.
    expect(salesPicLabel({ sales_pic_id: '2409230432', sales_pic_nama: '2409230432' })).toBe('2409230432');
    expect(salesPicLabel({ sales_pic_id: '2409230432', sales_pic_nama: '  ' })).toBe('2409230432');
    expect(salesPicLabel({ sales_pic_id: '2409230432' } as { sales_pic_id: string; sales_pic_nama: string })).toBe('2409230432');
  });

  it('PIC kosong ⇒ —', () => {
    expect(salesPicLabel({ sales_pic_id: '', sales_pic_nama: '' })).toBe('—');
  });
});

// Persetujuan owner 2026-11-18: Commission & Payment PIC di Client Record ikut pola yang sama.
describe('picLabel (Commission & Payment PIC)', () => {
  it('nama bila ada, NIK bila nama kosong, — bila PIC kosong', () => {
    expect(picLabel('2409230432', 'Andi Komisi')).toBe('Andi Komisi');
    expect(picLabel('2409230432', '')).toBe('2409230432');
    expect(picLabel('2409230432', undefined)).toBe('2409230432');
    expect(picLabel('', '')).toBe('—');
  });
});
