import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TablePager } from '@/components/TablePager';
import { paginate } from '@/lib/table-pager';

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const noop = () => {};

function render(total: number, page: number, size: 10 | 50 | 100 = 10) {
  return renderToStaticMarkup(
    <TablePager id="t" view={paginate(range(total), page, size)} pageSize={size} onPageChange={noop} onPageSizeChange={noop} />,
  );
}

describe('TablePager', () => {
  it('ringkasan, pilihan 10/50/100, dan nomor halaman', () => {
    const html = render(37, 1);
    expect(html).toContain('Menampilkan 1–10 dari 37 klien');
    expect(html).toContain('Hal. 1 dari 4');
    expect(html).toMatch(/<option value="10"[^>]*>10<\/option>/);
    expect(html).toContain('<option value="50">50</option>');
    expect(html).toContain('<option value="100">100</option>');
    expect(html).toContain('aria-label="Jumlah klien per halaman"');
  });
  it('halaman pertama: Sebelumnya disabled, Berikutnya aktif', () => {
    const html = render(37, 1);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Sebelumnya<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Berikutnya<\/button>/);
  });
  it('halaman terakhir: Berikutnya disabled', () => {
    const html = render(37, 4);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Berikutnya<\/button>/);
    expect(html).toContain('Menampilkan 31–37 dari 37 klien');
  });
  it('satu halaman saja: kedua tombol disabled', () => {
    const html = render(5, 1, 50);
    expect(html).toMatch(/disabled=""[^>]*>Sebelumnya/);
    expect(html).toMatch(/disabled=""[^>]*>Berikutnya/);
  });
});
