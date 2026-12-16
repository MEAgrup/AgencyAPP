/**
 * Link hasil pengerjaan Brief-as-task (keputusan 2026-12-16-link-hasil-brief-task,
 * Meryntan 15-12): field tampil di samping Submit, wajib untuk semua divisi
 * eksekusi (keputusan Yohan 16-12); Submit mengirim `{ output_link }`; "Lihat Hasil"
 * hanya untuk http(s).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const posts = vi.hoisted(() => [] as { path: string; data: unknown }[]);
vi.mock('@/lib/api', () => ({
  api: {
    post: async (path: string, data?: unknown) => {
      posts.push({ path, data });
      return { ok: true, from: '[In Progress]', to: '[Submitted]' };
    },
  },
}));

const { BriefOutputLinkField, BriefOutputLinkView, LABEL_BRIEF_OUTPUT_LINK } = await import('./BriefOutputLink');
const { submitTask } = await import('@/lib/tasks');
const { BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS, briefOutputLinkRequired } = await import('@/lib/brief');

beforeEach(() => {
  posts.length = 0;
});

describe('BriefOutputLinkField', () => {
  it('AI Optimizer: input URL wajib', () => {
    const html = renderToStaticMarkup(<BriefOutputLinkField division="AI Optimizer" value="" onChange={() => {}} />);
    expect(html).toContain(LABEL_BRIEF_OUTPUT_LINK);
    expect(html).toContain('(wajib)');
    expect(html).toContain('type="url"');
    expect(html).toContain('required=""');
  });

  it('divisi eksekusi lain (Store Operation): juga wajib', () => {
    const html = renderToStaticMarkup(<BriefOutputLinkField division="Store Operation" value="" onChange={() => {}} />);
    expect(html).toContain('(wajib)');
    expect(html).toContain('required=""');
  });

  it('label divisi di luar daftar (data lama): opsional', () => {
    const html = renderToStaticMarkup(<BriefOutputLinkField division="Divisi Lama" value="" onChange={() => {}} />);
    expect(html).toContain('(opsional)');
    expect(html).not.toContain('required=""');
  });

  it('daftar divisi wajib = semua divisi eksekusi (BRIEF_DIVISIONS, keputusan Yohan 16-12)', () => {
    expect(BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS).toEqual(['Creative', 'Ads', 'KOL', 'Live Stream', 'AI Optimizer', 'Store Operation']);
    for (const d of ['Creative', 'Ads', 'KOL', 'AI Optimizer', 'Store Operation']) expect(briefOutputLinkRequired(d)).toBe(true);
  });
});

describe('submitTask (Brief-as-task)', () => {
  it('mengirim link hasil pengerjaan (di-trim) ke /tasks/{id}/submit', async () => {
    await submitTask('brief', 'BRF-202612-0001', '  https://drive.google.com/x ');
    expect(posts).toEqual([{ path: '/tasks/BRF-202612-0001/submit', data: { output_link: 'https://drive.google.com/x' } }]);
  });

  it('tanpa link → output_link kosong (server yang menilai wajib/opsional)', async () => {
    await submitTask('brief', 'BRF-202612-0002');
    expect(posts).toEqual([{ path: '/tasks/BRF-202612-0002/submit', data: { output_link: '' } }]);
  });

  it('Asset tetap ke /assets/{id}/submit', async () => {
    await submitTask('asset', 'AST-202612-0001', 'https://x.y');
    expect(posts[0].path).toBe('/assets/AST-202612-0001/submit');
  });
});

describe('BriefOutputLinkView', () => {
  it('http(s) → tautan "Lihat Hasil"; kosong → —; bukan URL → teks', () => {
    expect(renderToStaticMarkup(<BriefOutputLinkView link="https://drive.google.com/x" />))
      .toContain('<a href="https://drive.google.com/x" target="_blank" rel="noreferrer">Lihat Hasil</a>');
    expect(renderToStaticMarkup(<BriefOutputLinkView link={null} />)).toBe('—');
    const js = renderToStaticMarkup(<BriefOutputLinkView link="javascript:alert(1)" />);
    expect(js).not.toContain('<a ');
  });
});
