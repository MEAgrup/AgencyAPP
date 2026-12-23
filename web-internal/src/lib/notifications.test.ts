/**
 * Notification inbox routing tests.
 *
 * The regression this guards: the ONLY notification a fresh staff account
 * receives is `m14.performance.published`, and clicking it went to
 * `/performance_snapshot/PERF-…` — the `notify_emit` default deep link, which is
 * not a route in this app. Every assertion below is a route that must exist under
 * `web-internal/src/app/(shell)`, so a page move breaks this file rather than the
 * inbox.
 */
import { describe, expect, it } from 'vitest';
import { eventLabel, notificationDetail, notificationHref } from './notifications';

const n = (entity_type: string, entity_id: string) => ({ entity_type, entity_id });

describe('notificationHref — entity-keyed pages', () => {
  it('routes each emitted entity type to a page that exists', () => {
    expect(notificationHref(n('prospect_attempt', 'PRSP-202608-0001'))).toBe('/sales/PRSP-202608-0001');
    expect(notificationHref(n('lead', 'LEAD-202608-0001'))).toBe('/leads/LEAD-202608-0001');
    expect(notificationHref(n('transaction', 'TRX-202608-0001'))).toBe(
      '/finance/transactions/TRX-202608-0001',
    );
    expect(notificationHref(n('complaint', 'CPL-202608-0001'))).toBe('/account/complaints/CPL-202608-0001');
    expect(notificationHref(n('brief', 'BRF-202608-0001'))).toBe('/tasks/BRF-202608-0001');
    expect(notificationHref(n('asset', 'AST-202608-0001'))).toBe('/tasks/AST-202608-0001');
    expect(notificationHref(n('demo_task', 'DEMO-1'))).toBe('/demo-tasks/DEMO-1');
    // Penugasan Internal is its OWN page, not `/tasks/{}` (M12) — routing it
    // there would open a Brief/Asset detail that cannot resolve a TSK- id.
    expect(notificationHref(n('internal_task', 'TSK-202608-0001'))).toBe('/penugasan/TSK-202608-0001');
    expect(notificationHref(n('live_stream_session', 'LSS-202608-0001'))).toBe(
      '/livestream/sessions/LSS-202608-0001',
    );
  });

  it('never routes to the Go-era paths that were never ported', () => {
    // finance.ts emits deep_link '/transactions/{id}' and sales.ts '/attempts/{id}';
    // neither is a page here. Resolving from entity_type is what fixes them.
    expect(notificationHref(n('transaction', 'TRX-1'))).not.toBe('/transactions/TRX-1');
    expect(notificationHref(n('prospect_attempt', 'PRSP-1'))).not.toBe('/attempts/PRSP-1');
  });
});

describe('notificationHref — the m14 404 (the reported bug)', () => {
  it('sends a published Performance Score to the viewer own-score page', () => {
    // NOT /performance/PERF-… : that route is keyed by staff id, not snapshot id.
    expect(notificationHref(n('performance_snapshot', 'PERF-202606-0009'), 'EMP-0002')).toBe(
      '/performance/EMP-0002',
    );
  });

  it('falls back to the landing page when the viewer is not resolved yet', () => {
    expect(notificationHref(n('performance_snapshot', 'PERF-202606-0009'))).toBe('/performance');
    expect(notificationHref(n('performance_snapshot', 'PERF-202606-0009'), '  ')).toBe('/performance');
  });
});

describe('notificationHref — entities with no page render unclickable', () => {
  it('returns null rather than a 404 target', () => {
    // Each of these carries an id whose page is keyed by a DIFFERENT entity.
    expect(notificationHref(n('installment', 'INST-202608-0001'))).toBeNull();
    expect(notificationHref(n('client_health_snapshot', 'CHR-202608-0001'))).toBeNull();
    expect(notificationHref(n('dependency', 'DEP-202608-0001'))).toBeNull();
  });

  it('returns null for an unknown entity type or a blank id', () => {
    expect(notificationHref(n('something_new', 'X-1'))).toBeNull();
    expect(notificationHref(n('brief', '   '))).toBeNull();
  });

  it('encodes the id so a stray character cannot break the path', () => {
    expect(notificationHref(n('lead', 'LEAD/../admin'))).toBe('/leads/LEAD%2F..%2Fadmin');
  });
});

describe('eventLabel', () => {
  it('renders the frozen catalog identifiers as readable Bahasa Indonesia', () => {
    expect(eventLabel('m14.performance.published')).toBe('Skor performa bulanan dipublikasikan');
    expect(eventLabel('m6.complaint.logged')).toBe('Komplain baru dicatat');
  });

  it('falls back to the raw identifier for an event this build does not know', () => {
    expect(eventLabel('m99.future.event')).toBe('m99.future.event');
  });
});

describe('Laporan PDT siap terbit (P7, katalog v22)', () => {
  const link = '/account/pdt/laporan?klien=CLI-202607-0001&platform=12&jenis=bulanan&periode=2026-07-01&nama=Toko+Alpha';
  const pdtN = (deep_link: string) => ({ entity_type: 'pdt_laporan_kiriman', entity_id: '42', deep_link });

  it('opens the Laporan PDT page on the kiriman toko+periode from deep_link', () => {
    expect(notificationHref(pdtN(link))).toBe(link);
  });

  it('never follows a deep_link that points elsewhere — falls back to the bare page', () => {
    expect(notificationHref(pdtN('https://evil.example/account/pdt/laporan?x=1'))).toBe('/account/pdt/laporan');
    expect(notificationHref(pdtN('/admin?x=1'))).toBe('/account/pdt/laporan');
    expect(notificationHref({ entity_type: 'pdt_laporan_kiriman', entity_id: '42' })).toBe('/account/pdt/laporan');
  });

  it('shows client name and period, falling back to the id', () => {
    expect(notificationDetail(pdtN(link))).toBe('Toko Alpha · periode 2026-07-01');
    expect(notificationDetail(pdtN('/account/pdt/laporan?klien=CLI-1&jenis=mingguan&periode=2026-07-06'))).toBe(
      'CLI-1 · minggu 2026-07-06',
    );
    expect(notificationDetail(pdtN(''))).toBe('42');
    expect(notificationDetail({ entity_type: 'brief', entity_id: 'BRF-1', deep_link: '/brief/BRF-1' })).toBe('BRF-1');
  });

  it('has a human label', () => {
    expect(eventLabel('pdt.laporan.siap_terbit')).toBe('Laporan PDT siap diterbitkan');
  });
});

describe('m12.task.pic_ditugaskan (katalog v32 — Tetapkan PIC)', () => {
  const link = '/tasks/BRF-202612-0001?klien=Toko+Alpha&judul=Video+Promo+12.12';
  it('has a human label', () => {
    expect(eventLabel('m12.task.pic_ditugaskan')).toBe('Anda ditetapkan sebagai PIC task');
  });
  it('shows id · klien · judul from the deep link, and still opens /tasks/{id}', () => {
    const b = { entity_type: 'brief', entity_id: 'BRF-202612-0001', deep_link: link };
    expect(notificationDetail(b)).toBe('BRF-202612-0001 · Toko Alpha · Video Promo 12.12');
    expect(notificationHref(b)).toBe('/tasks/BRF-202612-0001');
    const a = { entity_type: 'asset', entity_id: 'AST-202612-0003', deep_link: '/tasks/AST-202612-0003?klien=Toko+Alpha' };
    expect(notificationDetail(a)).toBe('AST-202612-0003 · Toko Alpha');
    expect(notificationHref(a)).toBe('/tasks/AST-202612-0003');
  });
});

describe('pdt.upload.perlu_perbaikan (katalog v35)', () => {
  const link = '/account/pdt/upload?client=CLI-1&platform=12&batch=175&periode=2026-12-14_2026-12-20&jumlah=3&nama=Toko+Alpha&hal=Modul+yang+dipilih+salah';
  const n = (deep_link: string) => ({ entity_type: 'pdt_upload_batch', entity_id: '175', deep_link });
  it('opens the upload page on that batch, never an outside link', () => {
    expect(eventLabel('pdt.upload.perlu_perbaikan')).toBe('Upload PDT perlu diperbaiki');
    expect(notificationHref(n(link))).toBe(link);
    expect(notificationHref(n('https://evil.example/account/pdt/upload?x=1'))).toBe('/account/pdt/upload');
  });
  it('says whose data, which period, and what to fix', () => {
    expect(notificationDetail(n(link))).toBe('Toko Alpha · 2026-12-14 s/d 2026-12-20 · Modul yang dipilih salah (+2 lainnya)');
    expect(notificationDetail(n('/account/pdt/upload?client=CLI-1&batch=175&periode=2026-12-14_2026-12-20&jumlah=3')))
      .toBe('CLI-1 · 2026-12-14 s/d 2026-12-20 · 3 hal perlu diperbaiki');
    expect(notificationDetail(n(''))).toBe('Batch #175');
  });
});

describe('pdt.laporan.wajib_* (katalog v36 — pengingat Laporan PDT wajib)', () => {
  const link = '/account/pdt/laporan?wajib=3&periode=2026-12-01&tenggat=2027-01-05';
  const n = (deep_link: string) => ({ entity_type: 'pdt_laporan_wajib', entity_id: 'EMP-1:2026-12:awal', deep_link });
  it('has human labels', () => {
    expect(eventLabel('pdt.laporan.wajib_pengingat')).toBe('Laporan PDT wajib belum terbit');
    expect(eventLabel('pdt.laporan.wajib_terlambat')).toBe('Laporan PDT wajib lewat tenggat');
  });
  it('shows count, month and deadline (plus the AM for leads), and opens Laporan PDT', () => {
    expect(notificationDetail(n(link))).toBe('3 laporan bulan 2026-12 · tenggat 2027-01-05');
    expect(notificationDetail(n(`${link}&am=Sinta+Rahma`))).toBe('Sinta Rahma · 3 laporan bulan 2026-12 · tenggat 2027-01-05');
    expect(notificationHref(n(link))).toBe(link);
    expect(notificationHref(n('https://evil.example/x'))).toBe('/account/pdt/laporan');
  });
});
