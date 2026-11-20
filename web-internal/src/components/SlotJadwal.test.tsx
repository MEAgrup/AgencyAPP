import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LABEL_CATATAN_LEADER, SlotDetailIsi, SlotKartuIsi } from '@/components/SlotJadwal';
import { ringkasCatatan, type SlotRow } from '@/lib/dailyops';

// Bug Boy (Creative), 17 Nov 2026: "Catatan Leader" tersimpan tapi tidak tampil
// di slot jadwal harian, dan slot tidak bisa dibuka untuk melihat detail.

const SLOT: SlotRow = {
  id: 'SLOT-202611-0007',
  tanggal: '2026-11-18',
  client_id: 'CLI-202601-0001',
  client_name: 'Alpha Digital',
  studio_code: 'RAJAWALI',
  studio_nama: 'Studio Rajawali',
  waktu_mulai: '09:00',
  waktu_selesai: '12:00',
  assigned_pic: '2609010726',
  assigned_pic_nama: 'Boy',
  jenis_paket: 'Paket A',
  task_type: 'Shoot',
  target_qty: 5,
  actual_qty: null,
  sisa_qty: null,
  penyelesaian_pct: null,
  instruksi_pic: [],
  notes: 'Bawa properti merah.\nTalent datang jam 08.30, jangan telat.',
  created_by: '2601010001',
  created_at: '2026-11-17T10:00:00Z',
};

describe('ringkasCatatan', () => {
  it('kosong / whitespace / null ⇒ null (kartu tidak merender baris catatan)', () => {
    expect(ringkasCatatan(null)).toBeNull();
    expect(ringkasCatatan(undefined)).toBeNull();
    expect(ringkasCatatan('   \n\t ')).toBeNull();
  });

  it('pendek ⇒ utuh, baris baru dilipat jadi spasi', () => {
    expect(ringkasCatatan('a\nb   c')).toBe('a b c');
  });

  it('panjang ⇒ dipotong dengan elipsis', () => {
    const out = ringkasCatatan('x'.repeat(200), 80);
    expect(out).toBe(`${'x'.repeat(80)}…`);
  });

  it('memotong per code point — emoji tidak terbelah', () => {
    const out = ringkasCatatan('😀'.repeat(10), 3);
    expect(out).toBe('😀😀😀…');
  });
});

describe('SlotKartuIsi — kartu di grid harian', () => {
  it('menampilkan pratinjau Catatan Leader', () => {
    const html = renderToStaticMarkup(<SlotKartuIsi slot={SLOT} bentrok={false} />);
    expect(html).toContain('data-testid="slot-catatan"');
    expect(html).toContain(`${LABEL_CATATAN_LEADER}:`);
    expect(html).toContain('Bawa properti merah. Talent datang jam 08.30');
    // info slot yang sudah ada tetap ada
    expect(html).toContain('Alpha Digital');
    expect(html).toContain('Boy');
    expect(html).toContain('Shoot');
  });

  it('tanpa catatan ⇒ tidak ada baris catatan', () => {
    const html = renderToStaticMarkup(<SlotKartuIsi slot={{ ...SLOT, notes: null }} bentrok={false} />);
    expect(html).not.toContain('slot-catatan');
    expect(html).not.toContain(LABEL_CATATAN_LEADER);
  });

  it('catatan panjang dipotong di kartu', () => {
    const panjang = `Mulai ${'detail '.repeat(40)}AKHIR-RAHASIA`;
    const html = renderToStaticMarkup(<SlotKartuIsi slot={{ ...SLOT, notes: panjang }} bentrok={false} />);
    expect(html).toContain('…');
    // teks lengkap hanya di atribut title (tooltip), bukan di isi kartu
    const isi = html.replace(/title="[^"]*"/g, '');
    expect(isi).not.toContain('AKHIR-RAHASIA');
  });
});

describe('SlotDetailIsi — detail slot', () => {
  it('menampilkan catatan LENGKAP (baris baru dipertahankan) + info slot', () => {
    const html = renderToStaticMarkup(<SlotDetailIsi slot={SLOT} />);
    expect(html).toContain('data-testid="slot-catatan-lengkap"');
    expect(html).toContain('Bawa properti merah.\nTalent datang jam 08.30, jangan telat.');
    expect(html).toContain('Alpha Digital (CLI-202601-0001)');
    expect(html).toContain('Boy (2609010726)');
    expect(html).toContain('2026-11-18');
    expect(html).toContain('09:00–12:00 WIB');
    expect(html).toContain('Studio Rajawali');
    expect(html).toContain('Shoot');
    expect(html).toContain('Belum ditutup');
    expect(html).toContain('SLOT-202611-0007');
  });

  it('tanpa catatan ⇒ pesan eksplisit, bukan kosong', () => {
    const html = renderToStaticMarkup(<SlotDetailIsi slot={{ ...SLOT, notes: '  ' }} />);
    expect(html).toContain('Tidak ada catatan dari Leader.');
    expect(html).not.toContain('slot-catatan-lengkap');
  });

  it('slot sudah ditutup ⇒ status & angka aktual', () => {
    const html = renderToStaticMarkup(
      <SlotDetailIsi slot={{ ...SLOT, actual_qty: 4, sisa_qty: 1, penyelesaian_pct: 80 }} />,
    );
    expect(html).toContain('Sudah ditutup');
    expect(html).toContain('80.00%');
  });
});

describe('grup tahapan di kartu slot (3 grup, Boy 2026-11-19)', () => {
  it('Shoot ⇒ "2/3 · Produksi"', () => {
    const html = renderToStaticMarkup(<SlotKartuIsi slot={SLOT} bentrok={false} />);
    expect(html).toContain('data-testid="slot-grup"');
    expect(html).toContain('2/3 · Produksi');
  });
  it('Script ⇒ Pra-produksi', () => {
    const html = renderToStaticMarkup(<SlotKartuIsi slot={{ ...SLOT, task_type: 'Script' }} bentrok={false} />);
    expect(html).toContain('1/3 · Pra-produksi');
  });
  it('Other ⇒ tidak ada baris grup', () => {
    const html = renderToStaticMarkup(<SlotKartuIsi slot={{ ...SLOT, task_type: 'Other' }} bentrok={false} />);
    expect(html).not.toContain('slot-grup');
  });
});
