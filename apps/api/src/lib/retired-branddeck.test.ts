import { describe, expect, it } from 'vitest';
import * as internal from '@/app/api/v1/account/brand-deck/[[...rest]]/route';
import * as portal from '@/app/api/v1/client-portal/brand-deck/[[...rest]]/route';
import { MSG_BRAND_DECK_PENSIUN, MSG_BRAND_DECK_PORTAL_PENSIUN } from './retired-branddeck';

describe('Brand Deck pensiun (2026-12-22)', () => {
  it('path internal menjawab 410 dan menyebut Master Deck, untuk baca maupun tulis', async () => {
    for (const r of [internal.GET(), internal.POST()]) {
      expect(r.status).toBe(410);
      expect(JSON.stringify(await r.json())).toContain(MSG_BRAND_DECK_PENSIUN);
    }
  });

  it('path portal menjawab 410 tanpa menyebut menu internal', async () => {
    const r = portal.GET();
    expect(r.status).toBe(410);
    const badan = JSON.stringify(await r.json());
    expect(badan).toContain(MSG_BRAND_DECK_PORTAL_PENSIUN);
    expect(badan).not.toContain('Master Deck');
  });
});
