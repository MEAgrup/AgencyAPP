/**
 * Search + pagination antrean `/account` (feedback Yulianti, Head of Account,
 * 6 Des 2026). Mengunci perilaku murni yang dipakai Antrean Intake dan Antrean
 * Layanan Klien sekaligus.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  INITIAL_TABLE_STATE,
  matchesSearch,
  noSearchMatchMessage,
  normalizeSearch,
  PAGE_SIZE_OPTIONS,
  pageSummary,
  paginate,
  tableReducer,
  toPageSize,
  totalPagesFor,
  type TableState,
} from './table-pager';

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('matchesSearch', () => {
  it('kata kunci kosong / spasi saja = semua cocok', () => {
    expect(matchesSearch(['lindahijab.id'], '')).toBe(true);
    expect(matchesSearch(['lindahijab.id'], '   ')).toBe(true);
    expect(matchesSearch([], undefined)).toBe(true);
  });
  it('case-insensitive + substring', () => {
    expect(matchesSearch(['Kerbau Gold & Jewelry'], 'gold')).toBe(true);
    expect(matchesSearch(['Kerbau Gold & Jewelry'], 'KERBAU G')).toBe(true);
    expect(matchesSearch(['Kerbau Gold & Jewelry'], 'silver')).toBe(false);
  });
  it('trim + rapatkan spasi di kata kunci', () => {
    expect(matchesSearch(['Collina Eileen Wijono'], '  eileen   wijono ')).toBe(true);
  });
  it('cocok bila SALAH SATU field cocok; null diabaikan', () => {
    expect(matchesSearch([null, '@sajira_shop', 'TJE HIAN'], 'tje')).toBe(true);
    expect(matchesSearch([null, undefined], 'x')).toBe(false);
  });
  it('normalizeSearch', () => {
    expect(normalizeSearch('  A  B ')).toBe('a b');
    expect(normalizeSearch(null)).toBe('');
  });
});

describe('PAGE_SIZE_OPTIONS / toPageSize', () => {
  it('pilihan tepat 10, 50, 100 — default 10', () => {
    expect([...PAGE_SIZE_OPTIONS]).toEqual([10, 50, 100]);
    expect(DEFAULT_PAGE_SIZE).toBe(10);
  });
  it('nilai asing (mis. dari localStorage) jatuh ke default', () => {
    expect(toPageSize('50')).toBe(50);
    expect(toPageSize(100)).toBe(100);
    expect(toPageSize('25')).toBe(10);
    expect(toPageSize('abc')).toBe(10);
    expect(toPageSize(null)).toBe(10);
  });
});

describe('paginate', () => {
  it.each([10, 50, 100])('ukuran %i: halaman pertama berisi min(ukuran, total)', (size) => {
    const v = paginate(range(137), 1, size);
    expect(v.items).toEqual(range(size));
    expect(v.totalPages).toBe(Math.ceil(137 / size));
    expect(v.start).toBe(1);
    expect(v.end).toBe(size);
  });
  it('halaman terakhir berisi sisa', () => {
    const v = paginate(range(37), 4, 10);
    expect(v.items).toEqual([31, 32, 33, 34, 35, 36, 37]);
    expect(v.page).toBe(4);
    expect(v.start).toBe(31);
    expect(v.end).toBe(37);
  });
  it('halaman melebihi total di-clamp ke halaman terakhir yang valid (data mengecil)', () => {
    // mis. sesudah Assign AM: dari 21 klien jadi 20 → halaman 3 tidak ada lagi.
    const v = paginate(range(20), 3, 10);
    expect(v.page).toBe(2);
    expect(v.items).toEqual(range(20).slice(10));
  });
  it('halaman < 1 / NaN di-clamp ke 1', () => {
    expect(paginate(range(5), 0, 10).page).toBe(1);
    expect(paginate(range(5), -3, 10).page).toBe(1);
    expect(paginate(range(5), Number.NaN, 10).page).toBe(1);
  });
  it('0 data ⇒ 1 halaman, kosong', () => {
    const v = paginate([], 5, 10);
    expect(v).toEqual({ items: [], page: 1, totalPages: 1, total: 0, start: 0, end: 0 });
    expect(totalPagesFor(0, 10)).toBe(1);
  });
  it('tepat kelipatan ukuran: tidak ada halaman kosong ekstra', () => {
    expect(paginate(range(100), 1, 50).totalPages).toBe(2);
    expect(paginate(range(100), 1, 100).totalPages).toBe(1);
  });
});

describe('pageSummary / noSearchMatchMessage', () => {
  it('ringkasan', () => {
    expect(pageSummary(paginate(range(37), 1, 10))).toBe('Menampilkan 1–10 dari 37 klien');
    expect(pageSummary(paginate(range(37), 4, 10))).toBe('Menampilkan 31–37 dari 37 klien');
    expect(pageSummary(paginate([], 1, 10))).toBe('Menampilkan 0 dari 0 klien');
  });
  it('pesan tidak ketemu', () => {
    expect(noSearchMatchMessage('  zzz ')).toBe('Tidak ada klien yang cocok dengan "zzz".');
  });
});

describe('tableReducer — kapan kembali ke halaman 1', () => {
  const at3: TableState = { ...INITIAL_TABLE_STATE, input: 'hijab', query: 'hijab', page: 3 };

  it('mengetik saja tidak mengubah kata kunci aktif maupun halaman (menunggu debounce)', () => {
    const s = tableReducer(at3, { type: 'input', value: 'hijab.id' });
    expect(s.query).toBe('hijab');
    expect(s.page).toBe(3);
  });
  it('kata kunci diterapkan ⇒ halaman 1', () => {
    const s = tableReducer(tableReducer(at3, { type: 'input', value: 'lin' }), { type: 'apply' });
    expect(s.query).toBe('lin');
    expect(s.page).toBe(1);
  });
  it('apply tanpa perubahan kata kunci tidak mereset halaman', () => {
    expect(tableReducer(at3, { type: 'apply' })).toBe(at3);
  });
  it('ganti ukuran halaman ⇒ halaman 1, kata kunci tetap', () => {
    const s = tableReducer(at3, { type: 'size', size: 50 });
    expect(s).toMatchObject({ page: 1, pageSize: 50, query: 'hijab' });
  });
  it('filter luar berubah (toggle Perlu Dikelola/Semua) ⇒ halaman 1, kata kunci tetap', () => {
    const s = tableReducer(at3, { type: 'resetPage' });
    expect(s).toMatchObject({ page: 1, query: 'hijab', input: 'hijab' });
  });
  it('clear menghapus kata kunci dan kembali ke halaman 1', () => {
    expect(tableReducer(at3, { type: 'clear' })).toMatchObject({ input: '', query: '', page: 1 });
  });
  it('navigasi halaman', () => {
    expect(tableReducer(at3, { type: 'page', page: 4 }).page).toBe(4);
    expect(tableReducer(at3, { type: 'page', page: 0 }).page).toBe(1);
  });
});
