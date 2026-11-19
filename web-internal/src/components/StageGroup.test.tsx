import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StageGroupBadge, StageGroupStepper } from '@/components/StageGroup';
import { groupOfStage } from '@/lib/stage-groups';

describe('StageGroupBadge', () => {
  it('staff: hanya grup, tanpa tahap internal', () => {
    const html = renderToStaticMarkup(<StageGroupBadge group={groupOfStage('Script')} />);
    expect(html).toContain('1/3 · Pra-produksi');
    expect(html).not.toContain('Tahap internal');
  });
  it('Leader/QC: grup + tahap internal', () => {
    const html = renderToStaticMarkup(<StageGroupBadge group={groupOfStage('QC internal')} internal="QC internal" />);
    expect(html).toContain('1/3 · Pra-produksi');
    expect(html).toContain('Tahap internal: QC internal');
  });
  it('tanpa grup ⇒ —', () => {
    expect(renderToStaticMarkup(<StageGroupBadge group={null} />)).toContain('—');
  });
});

describe('StageGroupStepper', () => {
  it('menandai grup yang sudah lewat dan grup aktif', () => {
    const html = renderToStaticMarkup(<StageGroupStepper current={groupOfStage('Edit')} />);
    expect(html).toContain('✓ Pra-produksi');
    expect(html).toMatch(/aria-current="step"[^>]*>2\. Produksi/);
    expect(html).toContain('3. Pasca-produksi &amp; QC');
  });
});
