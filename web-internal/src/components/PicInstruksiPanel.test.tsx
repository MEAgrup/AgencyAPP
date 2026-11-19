import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PicInstruksiDaftar } from '@/components/PicInstruksiPanel';
import { LABEL_INSTRUKSI_PIC, SlotDetailIsi, SlotKartuIsi } from '@/components/SlotJadwal';
import {
  assignRowPicNoteError,
  assignRowToInput,
  dueDatePicLabel,
  MSG_PIC_INSTRUKSI_BUTUH_PIC,
  type PicInstruksi,
} from '@/lib/creative';
import type { SlotRow } from '@/lib/dailyops';

// Permintaan Boy (Creative), disetujui pemilik 2026-11-19: Leader memberi tiap
// PIC brief/instruksi dan due date sendiri.

const ROW = (o: Partial<PicInstruksi>): PicInstruksi => ({
  brief_id: 'BRF-202611-0001',
  pic_employee_id: 'EMP-RIAN',
  pic_nama: 'Rian',
  instruksi: 'Hook A, 3 variasi',
  pic_due_date: '2026-11-22',
  brief_due_date: '2026-11-30',
  due_date: '2026-11-22',
  updated_by: 'EMP-LEAD',
  updated_at: '2026-11-19T10:00:00Z',
  ...o,
});

describe('assignRowToInput', () => {
  it('instruksi/due date kosong TIDAK dikirim (kunci absen = jangan sentuh instruksi lama)', () => {
    const out = assignRowToInput({ assigned_pic: 'EMP-RIAN', quantity: '2', instruksi: '  ', due_date: '' });
    expect(out).toEqual({ assigned_pic: 'EMP-RIAN', quantity: 2 });
    expect('instruksi' in out).toBe(false);
    expect('due_date' in out).toBe(false);
  });
  it('instruksi + due date terisi ikut terkirim, di-trim', () => {
    expect(assignRowToInput({ assigned_pic: 'EMP-RIAN', quantity: '3', instruksi: ' Hook A ', due_date: '2026-11-22' }))
      .toEqual({ assigned_pic: 'EMP-RIAN', quantity: 3, instruksi: 'Hook A', due_date: '2026-11-22' });
  });
  it('PIC kosong ⇒ undefined (self-claim/queue umum, perilaku lama)', () => {
    expect(assignRowToInput({ assigned_pic: '', quantity: '1', instruksi: '', due_date: '' }).assigned_pic).toBeUndefined();
  });
});

describe('assignRowPicNoteError', () => {
  it('instruksi atau due date tanpa PIC ⇒ pesan BI yang sama dengan server', () => {
    expect(assignRowPicNoteError({ assigned_pic: '', quantity: '1', instruksi: 'x', due_date: '' })).toBe(MSG_PIC_INSTRUKSI_BUTUH_PIC);
    expect(assignRowPicNoteError({ assigned_pic: '', quantity: '1', instruksi: '', due_date: '2026-11-22' })).toBe(MSG_PIC_INSTRUKSI_BUTUH_PIC);
  });
  it('dengan PIC, atau tanpa catatan ⇒ null', () => {
    expect(assignRowPicNoteError({ assigned_pic: 'EMP-RIAN', quantity: '1', instruksi: 'x', due_date: '' })).toBeNull();
    expect(assignRowPicNoteError({ assigned_pic: '', quantity: '1', instruksi: '', due_date: '' })).toBeNull();
  });
});

describe('dueDatePicLabel', () => {
  it('khusus PIC / fallback Brief / kosong', () => {
    expect(dueDatePicLabel({ due_date: '2026-11-22', pic_due_date: '2026-11-22' })).toBe('2026-11-22 (khusus PIC)');
    expect(dueDatePicLabel({ due_date: '2026-11-30', pic_due_date: null })).toBe('2026-11-30 (Due Date Brief)');
    expect(dueDatePicLabel({ due_date: null, pic_due_date: null })).toBe('—');
  });
});

describe('PicInstruksiDaftar', () => {
  it('Leader: semua PIC + tombol Ubah', () => {
    const html = renderToStaticMarkup(
      <PicInstruksiDaftar
        canEdit
        rows={[ROW({}), ROW({ pic_employee_id: 'EMP-DITA', pic_nama: 'Dita', instruksi: null, pic_due_date: null, due_date: '2026-11-30' })]}
      />,
    );
    expect(html.match(/data-testid="pic-instruksi-row"/g)).toHaveLength(2);
    expect(html).toContain('Hook A, 3 variasi');
    expect(html).toContain('2026-11-22 (khusus PIC)');
    expect(html).toContain('2026-11-30 (Due Date Brief)');
    expect(html).toContain('ikut Instruksi Brief');
    expect(html).toContain('Ubah');
  });
  it('staff: tanpa tombol Ubah; kosong ⇒ pesan ikut Brief', () => {
    expect(renderToStaticMarkup(<PicInstruksiDaftar canEdit={false} rows={[ROW({})]} />)).not.toContain('Ubah');
    expect(renderToStaticMarkup(<PicInstruksiDaftar canEdit={false} rows={[]} />)).toContain('Tidak ada instruksi khusus untuk Anda');
  });
});

describe('Jadwal Produksi — instruksi PIC di slot', () => {
  const SLOT: SlotRow = {
    id: 'SLOT-202611-0007', tanggal: '2026-11-20', client_id: 'CLI-1', client_name: 'Alpha Digital',
    studio_code: 'RAJAWALI', studio_nama: 'Rajawali', waktu_mulai: '09:00', waktu_selesai: '12:00',
    assigned_pic: 'EMP-RIAN', assigned_pic_nama: 'Rian', jenis_paket: null, task_type: 'Shoot',
    target_qty: 5, actual_qty: null, sisa_qty: null, penyelesaian_pct: null, notes: null,
    instruksi_pic: [
      { brief_id: 'BRF-1', brief_title: 'Video Produk', instruksi: 'Hook A', due_date: '2026-11-22', due_date_khusus_pic: true },
    ],
    created_by: 'EMP-LEAD', created_at: '2026-11-19T10:00:00Z',
  };
  it('detail slot menampilkan instruksi + due date khusus PIC', () => {
    const html = renderToStaticMarkup(<SlotDetailIsi slot={SLOT} />);
    expect(html).toContain(LABEL_INSTRUKSI_PIC);
    expect(html).toContain('Hook A');
    expect(html).toContain('2026-11-22');
    expect(html).toContain('(khusus PIC)');
  });
  it('kartu slot memberi penanda; tanpa instruksi ⇒ tidak ada bagian/penanda', () => {
    expect(renderToStaticMarkup(<SlotKartuIsi slot={SLOT} bentrok={false} />)).toContain('slot-instruksi-badge');
    const kosong = { ...SLOT, instruksi_pic: [] };
    expect(renderToStaticMarkup(<SlotKartuIsi slot={kosong} bentrok={false} />)).not.toContain('slot-instruksi-badge');
    expect(renderToStaticMarkup(<SlotDetailIsi slot={kosong} />)).not.toContain(LABEL_INSTRUKSI_PIC);
  });
});
