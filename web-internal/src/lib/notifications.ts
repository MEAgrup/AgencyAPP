/**
 * Notification inbox presentation: what a notification SAYS, and where it GOES.
 *
 * ## Why the link is computed here and not read from `deep_link`
 *
 * `notify_emit` (migration 20260723055732) defaults the column to
 * `'/' || entity_type || '/' || entity_id` whenever the emitter passes no
 * explicit link — and almost none do. That default is not a route in this app:
 * a published Performance Score arrives as `/performance_snapshot/PERF-…`, so
 * clicking the only notification a fresh staff account ever receives lands on a
 * 404. The two emitters that DO pass a link pass Go-era paths that were never
 * ported (`/transactions/{id}` — this app serves `/finance/transactions/{id}`;
 * `/attempts/{id}` — this app serves `/sales/{id}`), so they 404 as well.
 *
 * So `deep_link` is deliberately IGNORED here and the target is derived from
 * `(entity_type, entity_id)`, which are the durable facts. This also repairs the
 * rows already in the table: notifications are append-only (Phase 0 §8 — never
 * deletable, only read/unread), so a fix that only touched future emissions
 * would leave every existing inbox broken.
 *
 * An entity with no page in `web-internal` resolves to `null` — the row renders
 * unclickable rather than pretending to be a link. That is the honest failure
 * mode; a 404 is not.
 */
import type { NotificationItem } from '@/lib/types';

/**
 * Entity type → route template, `{}` standing in for the id. Keys are the
 * `entityType` values the domain actually emits (grep `notification.emit`), not a
 * guess at the table list.
 *
 * `null` = no page for this entity in web-internal:
 *   - `installment`: the schedule lives under its parent transaction and the
 *     notification carries only the INST- id, so there is nothing to link to.
 *   - `dependency`: M11 dependencies are edges on the board, with no detail page.
 *   - `client_health_snapshot`: `/health/{clientId}` is keyed by CLIENT, and the
 *     notification carries the CHR- id.
 * Each of these is a candidate for a real deep link once the emitter carries the
 * parent id; leaving them null keeps the gap visible instead of routing to a lie.
 */
const ENTITY_ROUTES: Record<string, string | null> = {
  // M0 Sales — the negotiation approval loop.
  prospect_attempt: '/sales/{}',
  // M1 Leads — co-pursuit + the delete-approval queue.
  lead: '/leads/{}',
  // M5 Finance.
  transaction: '/finance/transactions/{}',
  installment: null,
  // M6 Account & Service.
  complaint: '/account/complaints/{}',
  // M12 Task Execution — `/tasks/{id}` resolves BRF-/AST- by prefix (sourceOf).
  brief: '/tasks/{}',
  asset: '/tasks/{}',
  // PR-A rantai QC Creative (katalog v25): keputusan QC per batch dikirim
  // per Brief. Pihak Creative & AM membuka halaman Brief Creative; Store Ops
  // tidak punya akses ke sana, jadi dituju ke antreannya sendiri.
  creative_brief: '/creative/briefs/{}',
  // Satu-satunya notifikasi ber-entity `client` adalah Assign Advertiser (v34);
  // penerimanya bekerja dari daftar klien di /ads, bukan Client Record.
  client: '/ads',
  store_ops_qc_brief: '/store-ops/qc-creative?brief={}',
  demo_task: '/demo-tasks/{}',
  // Penugasan Internal — a SECOND task entity, and a separate page from `/tasks`
  // (M12). Without this row every penugasan notification renders unclickable,
  // which is the same dead end as the 404 logged on 2026-08-05.
  internal_task: '/penugasan/{}',
  // M10 Live Stream.
  live_stream_session: '/livestream/sessions/{}',
  // M13 / M14 snapshots.
  client_health_snapshot: null,
  // performance_snapshot is NOT here: `/performance/{id}` is keyed by STAFF id
  // (getStaffPerformance → /staff/{id}/performance), while the notification
  // carries the PERF- snapshot id. Resolved below from the viewer instead.
  // M11 board dependencies.
  dependency: null,
};

/**
 * Entities whose page is keyed by the VIEWER, not by the notification's entity.
 * `m14.performance.published` goes to each staff member about their OWN score
 * (catalog resolver = explicit), and the inbox is per-recipient by construction,
 * so the viewer IS the subject — `/performance/{ownEmployeeId}` is the page they
 * mean. Without an employee id the landing page is the honest fallback.
 */
const VIEWER_KEYED = new Set(['performance_snapshot']);

/**
 * Human-readable event labels (Bahasa Indonesia). The raw `event_type`
 * (`m14.performance.published`) is a stable machine identifier from the FROZEN
 * Phase 0 §9 catalog — it is not a sentence, and the inbox was showing it as one.
 * These are display strings, NOT the `[...]` validation messages, so they carry
 * no brackets.
 */
const EVENT_LABELS: Record<string, string> = {
  'm0.negotiation.pending_approval': 'Negosiasi menunggu persetujuan',
  'm0.negotiation.decision': 'Keputusan negosiasi',
  'm0m5.installment.due': 'Termin pembayaran jatuh tempo',
  'm5.contract.not_received': 'Kontrak belum diterima',
  'm6.complaint.logged': 'Komplain baru dicatat',
  'm9.kol.qc_failed_or_escalated': 'QC kreator gagal / booking dieskalasi',
  'm10.session.discrepancy_flagged': 'Sesi live stream ditandai bermasalah',
  'm11.dependency.satisfied': 'Dependency blocking sudah terpenuhi',
  'm12.block_request.submitted': 'Permintaan block diajukan',
  'm12.block_request.decided': 'Permintaan block diputuskan',
  'm12.revision_count.flag': 'Revisi ≥ 3 — flag kualitas',
  'm13.client.band_drop': 'Health band klien turun',
  'm14.performance.published': 'Skor performa bulanan dipublikasikan',
  'm1.lead.co_pursuit': 'Lead dikerjakan lebih dari satu sales',
  'm7.hours_logged.reminder': 'Pengingat Hours Logged',
  'm1.lead.delete_requested': 'Permintaan hapus lead diajukan',
  'm1.lead.delete_decided': 'Permintaan hapus lead diputuskan',
  // Penugasan Internal (katalog v9 + v10). The raw identifiers read as
  // machine strings in an inbox, and this is the one module whose notifications
  // go to people who never touch a Brief.
  penugasan_ditugaskan: 'Anda mendapat penugasan baru',
  penugasan_selesai: 'Penugasan ditandai selesai',
  penugasan_mendekati_jatuh_tempo: 'Penugasan jatuh tempo besok',
  penugasan_jatuh_tempo: 'Penugasan lewat jatuh tempo',
  penugasan_dibatalkan: 'Penugasan dibatalkan',
  // P7 (katalog v22) — kiriman [Draf] menunggu Terbitkan AM pemilik / Lead Account.
  'pdt.laporan.siap_terbit': 'Laporan PDT siap diterbitkan',
  // Katalog v35 (PDT-UPLOAD-PERBAIKAN) — batch berhenti / memuat berkas yang salah.
  'pdt.upload.perlu_perbaikan': 'Upload PDT perlu diperbaiki',
  // Katalog v36 — pengingat harian Laporan PDT wajib (PDT-WAJIB-STRG).
  'pdt.laporan.wajib_pengingat': 'Laporan PDT wajib belum terbit',
  'pdt.laporan.wajib_terlambat': 'Laporan PDT wajib lewat tenggat',
  // Katalog v32 — Kelola Task › Tetapkan PIC (keluhan Meryntan 15-12).
  'm12.task.pic_ditugaskan': 'Anda ditetapkan sebagai PIC task',
  // Katalog v34 — Assign Advertiser (2026-12-23).
  'm8.advertiser.ditugaskan': 'Anda ditugaskan sebagai advertiser klien',
};

/**
 * Laporan PDT (P7) is the one entity whose page is keyed by QUERY (klien,
 * toko, jenis, periode), not by the kiriman id the notification carries — so
 * its `deep_link`, written by `kirimLaporanPdt`, IS read here, but only when it
 * points at that page. Anything else falls back to the bare page.
 */
const PDT_LAPORAN_PATH = '/account/pdt/laporan';
/** Sama alasannya: halaman Upload PDT ber-kunci klien + toko + batch di query (`deepLinkUploadPdt`). */
const PDT_UPLOAD_PATH = '/account/pdt/upload';

function tautanHalaman(path: string, deepLink: string | undefined): URL | null {
  if (!deepLink?.startsWith(`${path}?`)) return null;
  return new URL(deepLink, 'http://cdps.local');
}

function pdtLaporanLink(deepLink: string | undefined): URL | null {
  return tautanHalaman(PDT_LAPORAN_PATH, deepLink);
}

/**
 * notificationDetail is the inbox's second line: the entity id for most events,
 * "nama klien · periode" for a Laporan PDT notification (read from its deep link).
 */
export function notificationDetail(n: Pick<NotificationItem, 'entity_type' | 'entity_id' | 'deep_link'>): string {
  if (n.entity_type === 'pdt_laporan_kiriman') {
    const link = pdtLaporanLink(n.deep_link);
    const nama = link?.searchParams.get('nama') ?? link?.searchParams.get('klien');
    const periode = link?.searchParams.get('periode');
    if (nama && periode) {
      const jenis = link?.searchParams.get('jenis') === 'mingguan' ? 'minggu' : 'periode';
      return `${nama} · ${jenis} ${periode}`;
    }
  }
  if (n.entity_type === 'pdt_upload_batch') {
    const q = tautanHalaman(PDT_UPLOAD_PATH, n.deep_link)?.searchParams;
    if (q) {
      const [mulai, selesai] = (q.get('periode') ?? '').split('_');
      const jumlah = Number(q.get('jumlah') ?? 0);
      const hal = q.get('hal');
      return [
        q.get('nama') ?? q.get('client'),
        mulai && selesai ? `${mulai} s/d ${selesai}` : null,
        hal ? (jumlah > 1 ? `${hal} (+${jumlah - 1} lainnya)` : hal) : jumlah > 0 ? `${jumlah} hal perlu diperbaiki` : null,
      ].filter((x): x is string => !!x).join(' · ');
    }
    return `Batch #${n.entity_id}`;
  }
  if (n.entity_type === 'pdt_laporan_wajib') {
    // Satu notifikasi per AM per bulan; jumlahnya dihitung saat dikirim.
    const q = pdtLaporanLink(n.deep_link)?.searchParams;
    const jumlah = q?.get('wajib');
    const periode = q?.get('periode');
    if (jumlah && periode) {
      return [q?.get('am'), `${jumlah} laporan bulan ${periode.slice(0, 7)}`, `tenggat ${q?.get('tenggat') ?? '—'}`]
        .filter((x): x is string => !!x).join(' · ');
    }
  }
  if ((n.entity_type === 'brief' || n.entity_type === 'asset') && n.deep_link?.startsWith('/tasks/')) {
    // m12.task.pic_ditugaskan membawa nama toko + judul Brief di deep link-nya
    // (task.ts notifyPicDitugaskan). Notifikasi Brief lain tanpa parameter itu
    // jatuh ke entity id seperti biasa.
    const link = new URL(n.deep_link, 'http://cdps.local');
    const bagian = [n.entity_id, link.searchParams.get('klien'), link.searchParams.get('judul')]
      .filter((x): x is string => !!x && x.trim() !== '');
    return bagian.join(' · ');
  }
  if (n.entity_type === 'client' && n.deep_link?.startsWith('/ads?')) {
    const klien = new URL(n.deep_link, 'http://cdps.local').searchParams.get('klien');
    return klien ? `${klien} · ${n.entity_id}` : n.entity_id;
  }
  return n.entity_id;
}

/**
 * eventLabel renders an event type for humans, falling back to the raw
 * identifier for an event this build does not know (a newer API should not make
 * the inbox render blank).
 */
export function eventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? eventType;
}

/**
 * notificationHref resolves where a notification opens, or `null` when this app
 * has no page for that entity. `viewerEmployeeId` is the logged-in employee, used
 * only by the viewer-keyed entities above. See the file header for why
 * `deep_link` is not used.
 */
export function notificationHref(
  n: Pick<NotificationItem, 'entity_type' | 'entity_id'> & { deep_link?: string },
  viewerEmployeeId?: string | null,
): string | null {
  if (n.entity_type === 'pdt_laporan_kiriman' || n.entity_type === 'pdt_laporan_wajib') {
    const link = pdtLaporanLink(n.deep_link);
    return link ? `${link.pathname}${link.search}` : PDT_LAPORAN_PATH;
  }
  if (n.entity_type === 'pdt_upload_batch') {
    const link = tautanHalaman(PDT_UPLOAD_PATH, n.deep_link);
    return link ? `${link.pathname}${link.search}` : PDT_UPLOAD_PATH;
  }
  if (VIEWER_KEYED.has(n.entity_type)) {
    const me = (viewerEmployeeId ?? '').trim();
    return me === '' ? '/performance' : `/performance/${encodeURIComponent(me)}`;
  }
  const template = ENTITY_ROUTES[n.entity_type];
  if (!template) {
    return null;
  }
  const id = (n.entity_id ?? '').trim();
  if (id === '') {
    return null;
  }
  return template.replace('{}', encodeURIComponent(id));
}
