/**
 * Per-role visibility tests for the sidebar gate table (CLAUDE.md DoD
 * "permission tests per role", incl. the layered OD/Director roles).
 *
 * The assertions encode the SERVER gates the table mirrors; if a server gate
 * moves, this file should fail and be updated together with `nav.ts`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Role } from './types';
import {
  activeHrefOf, filterNav, isActiveHref, isSubGroup, NAV_SECTIONS, navFeatureOf, navTotalFor, sectionOfRoute,
  visibleLinks, visibleNav,
  type NavItem, type NavNode,
} from './nav';
// Predikat dua halaman Ads yang kini duduk di grup "Alat & Referensi" — di-import
// supaya pencocokannya BY REFERENCE, bukan salinan (lihat blok grup di bawah).
import { canUseSkuScreener } from './skuscreener';
import { canUseAdsScanner } from './adsscanner';
import { canUseGrokBot } from './grokbot';

// PR-B (OD 20 Nov 2026): menu kerja per peran Creative. Sejak IA v4 ketiganya
// tinggal di sub-grup "Produksi Creative", bukan lagi di "Papan Divisi".
const CREATIVE_PERAN = ['Content Strategist', 'Videographer / Content Creator', 'Social Media Officer'];

function role(division: string, level: string, extra: Partial<Role> = {}): Role {
  return { division, level, od: false, director: false, ...extra };
}

/** Flat set of hrefs a role may see — sub-groups (Papan Divisi) flattened. */
function hrefs(r: Role | null): string[] {
  return visibleLinks(r).map((i) => i.href);
}

/** Every link in the model, sub-groups flattened, before any role filtering. */
const ALL_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((s) =>
  s.items.flatMap((n) => (isSubGroup(n) ? n.items : [n])),
);
const ALL_HREFS = ALL_ITEMS.map((i) => i.href);

// Items with no gate at all — visible to every authenticated role.
const UNIVERSAL = [
  '/',
  // `/akun/password` dan `/notifications` TIDAK lagi di rail — sejak IA v3
  // keduanya tinggal di header ("Avatar menu", §2), lihat `Header.tsx`.
  // `/akun/password` tetap tanpa gerbang di sana, alasan yang sama (O44(c)):
  // karyawan yang dipaksa ganti password harus bisa menjangkau formnya.
  '/master-services',
  // M11 My Tasks is the universal cross-Client work view; the per-Client Client
  // Board moved into the Client Record (DECISIONS 2026-08-14), so `/board`
  // itself is no longer a nav destination.
  '/board/my-tasks',
  // F-6 (feedback lapangan 2026-09-14) — everyone logs their own daily
  // activity; scope is row-level (RLS), not division-level.
  '/aktivitas',
  // Penugasan Internal: anyone in any division can be assigned one, and the
  // scope is row-level (RLS + domain gate), not division-level.
  '/penugasan',
  '/performance',
  '/portal',
];


// M21: baris "Tugas Grok Bot" bergerbang flag FE NEXT_PUBLIC_GROKBOT_ENABLED
// (default mati). Tes yang mengklaim "Director melihat SEMUA href" menyalakannya
// sementara; tes lain berjalan dengan flag mati = keadaan produksi hari ini.
function withGrokFlag<T>(fn: () => T): T {
  const prev = process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
  process.env.NEXT_PUBLIC_GROKBOT_ENABLED = '1';
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
    else process.env.NEXT_PUBLIC_GROKBOT_ENABLED = prev;
  }
}

describe('visibleNav — universal items', () => {
  it('shows the ungated items to every division at staff level', () => {
    for (const division of [
      'Sales',
      'Marketing',
      'Finance',
      'Account',
      'Creative',
      'Ads',
      'KOL',
      'Live Stream',
    ]) {
      const seen = hrefs(role(division, 'staff'));
      for (const href of UNIVERSAL) {
        expect(seen, `${division} staff should see ${href}`).toContain(href);
      }
    }
  });

  it('shows only ungated items while /me is still loading (role null)', () => {
    expect(hrefs(null).sort()).toEqual([...UNIVERSAL].sort());
  });
});

describe('visibleNav — Peta Layanan Kontrak (Draft Kontrak Otomatis, 2026-12-15)', () => {
  it('Sales, Finance, Director, OD dan Sales Admin melihat; divisi delivery tidak', () => {
    expect(hrefs(role('Sales', 'staff'))).toContain('/kontrak/peta');
    expect(hrefs(role('Finance', 'staff'))).toContain('/kontrak/peta');
    expect(hrefs({ division: 'Management', level: '', od: false, director: true })).toContain('/kontrak/peta');
    expect(hrefs({ division: 'Management', level: '', od: true, director: false })).toContain('/kontrak/peta');
    expect(hrefs({ division: 'Marketing', level: 'staff', od: false, director: false, sales_admin: true })).toContain('/kontrak/peta');
    for (const d of ['Creative', 'Account', 'Ads', 'KOL']) {
      expect(hrefs(role(d, 'lead')), d).not.toContain('/kontrak/peta');
    }
  });
});

describe('visibleNav — Sales', () => {
  it('gives Sales staff its own workspace and hides every other division', () => {
    const seen = hrefs(role('Sales', 'staff'));
    // Own: M0 workspace + closing calculator, M1 Leads (canReadPool), M4 clients.
    expect(seen).toContain('/sales');
    expect(seen).toContain('/sales/klien-existing');
    expect(seen).toContain('/sales/kalkulator');
    expect(seen).toContain('/sales/kinerja');
    expect(seen).toContain('/leads');
    expect(seen).toContain('/clients');
    // Not Sales': the QA finding behind PR #58.
    for (const href of [
      '/account',
      '/creative',
      '/ads',
      '/kol',
      '/livestream',
      '/finance',
      '/finance/reminders',
      '/finance/selisih-pembayaran',
      '/finance/refund',
      '/finance/tutup-buku',
      '/marketing',
      '/marketing/performance',
      '/health',
      // `/account/pdt/laporan` DIBUKA untuk Sales sejak PDT-SALES-BACA
      // (2026-11-19, read-only, Sales PIC saja) — diuji di blok Laporan PDT.
      '/account/pdt/upload',
    ]) {
      expect(seen, `Sales staff must not see ${href}`).not.toContain(href);
    }
  });

  it('does not show Sales staff the Manajemen / Admin items', () => {
    const seen = hrefs(role('Sales', 'staff'));
    expect(seen).not.toContain('/portal/management');
    expect(seen).not.toContain('/admin/employees');
  });

  it('shows Karyawan to divisi HR — staff MAUPUN lead, yang memang menulis mutasi & resign', () => {
    // Gerbang server-nya `admin.canManageEmployeeAssignment` sudah mengizinkan
    // sejak 2026-08-10, tapi menunya dulu `director || od` saja — jadi
    // satu-satunya non-Director yang boleh menulis tidak pernah melihat
    // halamannya. Itu "hiding something reachable", persis yang kepala `nav.ts`
    // sebut regresi fungsional diam-diam.
    //
    // Sejak ketokan pemilik 2026-09-14 gerbangnya DIVISI, bukan level: tim OD
    // berisi satu lead dan dua staff yang memikul pekerjaan HR yang sama.
    const seen = hrefs(role('HR', 'spv'));
    expect(seen).toContain('/admin/employees');
    expect(hrefs(role('HR', 'staff'))).toContain('/admin/employees');
    // TIDAK melebar jadi "lead mana pun": Lead divisi lain tetap tidak melihatnya.
    expect(hrefs(role('Sales', 'spv'))).not.toContain('/admin/employees');
    expect(hrefs(role('Finance', 'spv'))).not.toContain('/admin/employees');
    // 2026-12-26: HR membuka halaman Role Mapping untuk mengelola Layered Role
    // SPV/Lead per karyawan. Menulis pemetaan jabatan global tetap khusus Direktur.
    expect(seen).toContain('/admin/role-mappings');
    expect(hrefs(role('HR', 'staff'))).toContain('/admin/role-mappings');
    expect(hrefs(role('HR', 'lead'))).toContain('/admin/role-mappings');
    expect(hrefs(role('Sales', 'spv'))).not.toContain('/admin/role-mappings');
    expect(hrefs(role('Sales', 'staff'))).not.toContain('/admin/role-mappings');
    expect(hrefs(role('Account', 'spv'))).not.toContain('/admin/role-mappings');
  });

  // Keputusan 2026-11-27 `sales-pic-delivery-klien-baca`: SEMUA Sales mendapat
  // "Kinerja Divisi" (board klien yang ia closing). Staff divisi lain tetap tidak.
  it('shows Kinerja Divisi (Portal Tim) to Sales staff, but not to staff of other divisions', () => {
    expect(hrefs(role('Sales', 'staff'))).toContain('/portal/team');
    expect(hrefs(role('Finance', 'staff'))).not.toContain('/portal/team');
    expect(hrefs(role('Creative', 'staff'))).not.toContain('/portal/team');
  });

  it('adds Portal Tim for a Sales lead (division lead), still no cross-division menus', () => {
    const seen = hrefs(role('Sales', 'spv'));
    expect(seen).toContain('/portal/team');
    expect(seen).not.toContain('/creative');
    expect(seen).not.toContain('/finance');
  });
});

describe('visibleNav — the delivery divisions (symmetry)', () => {
  const cases: { division: string; own: string; foreign: string[] }[] = [
    { division: 'Creative', own: '/creative', foreign: ['/ads', '/kol', '/livestream'] },
    { division: 'Ads', own: '/ads', foreign: ['/creative', '/kol', '/livestream'] },
    { division: 'KOL', own: '/kol', foreign: ['/creative', '/ads', '/livestream'] },
    { division: 'Live Stream', own: '/livestream', foreign: ['/creative', '/ads', '/kol'] },
  ];

  it('AI Optimizer staff sees its own filtered Task Execution link, not the bespoke boards', () => {
    // AI Optimizer masih memakai antrean generik ber-filter; Store Operation
    // TIDAK lagi — M18 memberinya papan sendiri, karena unit kerjanya (baris
    // SKU) tidak punya tempat di `/tasks`.
    const seen = hrefs(role('AI Optimizer', 'staff'));
    expect(seen).toContain('/tasks?division=AI+Optimizer');
    expect(seen).toContain('/tasks');
    for (const href of ['/creative', '/ads', '/kol', '/livestream', '/store-ops']) {
      expect(seen, `AI Optimizer must not see ${href}`).not.toContain(href);
    }
  });

  it('Store Operation staff sees /store-ops, and no longer the filtered /tasks link (M18)', () => {
    const seen = hrefs(role('Store Operation', 'staff'));
    expect(seen).toContain('/store-ops');
    expect(seen).toContain('/tasks');
    expect(seen).not.toContain('/tasks?division=Store+Operation');
    for (const href of ['/creative', '/ads', '/kol', '/livestream']) {
      expect(seen, `Store Operation must not see ${href}`).not.toContain(href);
    }
  });

  it('AI Optimizer and Store Operation do not see each other\'s board', () => {
    expect(hrefs(role('AI Optimizer', 'staff'))).not.toContain('/store-ops');
    expect(hrefs(role('Store Operation', 'staff'))).not.toContain('/tasks?division=AI+Optimizer');
  });

  for (const { division, own, foreign } of cases) {
    it(`${division} staff sees only its own Brief queue`, () => {
      const seen = hrefs(role(division, 'staff'));
      expect(seen).toContain(own);
      for (const href of foreign) {
        expect(seen, `${division} must not see ${href}`).not.toContain(href);
      }
      // M12: execution divisions own Tasks.
      expect(seen).toContain('/tasks');
    });

    it(`${division} staff does not see the Sales / Marketing / Finance menus`, () => {
      const seen = hrefs(role(division, 'staff'));
      for (const href of [
        '/sales',
        '/sales/klien-existing',
        '/sales/kalkulator',
        '/sales/kinerja',
        '/leads',
        '/marketing',
        '/marketing/performance',
        '/finance',
        '/clients',
        '/health',
        // PDT-ADS-BANTU-AM (2026-10-01): Ads MELIHAT Laporan PDT — diuji
        // terpisah di blok Account di bawah.
        ...(division === 'Ads' || division === 'Sales' ? [] : ['/account/pdt/laporan']),
        '/account',
      ]) {
        expect(seen, `${division} must not see ${href}`).not.toContain(href);
      }
    });
  }
});

describe('visibleNav — Screening SKU (Gelombang 3)', () => {
  it('is on the menu for Ads staff and Ads lead', () => {
    expect(hrefs(role('Ads', 'staff'))).toContain('/ads/screening');
    expect(hrefs(role('Ads', 'spv'))).toContain('/ads/screening');
  });

  it('is NOT on the menu for the other delivery divisions', () => {
    for (const division of ['Creative', 'KOL', 'Live Stream', 'AI Optimizer', 'Store Operation']) {
      expect(hrefs(role(division, 'staff')), `${division} must not see /ads/screening`)
        .not.toContain('/ads/screening');
    }
  });

  it('is NOT on the menu for an Account lead — deliberately unlike /ads itself', () => {
    // `/ads` is a Brief queue, so `divisionQueue` lets an Account lead in for
    // dispatch monitoring. The screener is not a queue: it is the Ads division's
    // own pre-campaign tool, gated by `canUseSkuScreener` (which mirrors the
    // server write gate). This asymmetry is the point, so it is asserted.
    const seen = hrefs(role('Account', 'spv'));
    expect(seen).toContain('/ads');
    expect(seen).not.toContain('/ads/screening');
  });

  it('is on the menu for Director and for a layered OD (read-everywhere oversight)', () => {
    expect(hrefs(role('Sales', 'staff', { director: true }))).toContain('/ads/screening');
    expect(hrefs(role('Sales', 'staff', { od: true }))).toContain('/ads/screening');
  });

  it('is hidden from Sales / Marketing / Finance', () => {
    for (const division of ['Sales', 'Marketing', 'Finance']) {
      expect(hrefs(role(division, 'staff')), `${division} must not see /ads/screening`)
        .not.toContain('/ads/screening');
    }
  });
});

describe('visibleNav — Account', () => {
  it('Account staff (AM) sees its workspace, tasks, health and clients', () => {
    const seen = hrefs(role('Account', 'staff'));
    expect(seen).toContain('/account');
    expect(seen).toContain('/tasks');
    expect(seen).toContain('/health');
    expect(seen).toContain('/clients');
  });

  it('Account staff (AM), lead, dan divisi Ads see Laporan PDT (G2-01, PDT-ADS-BANTU-AM); other divisions do not', () => {
    expect(hrefs(role('Account', 'staff'))).toContain('/account/pdt/laporan');
    expect(hrefs(role('Account', 'spv'))).toContain('/account/pdt/laporan');
    // Ads membantu AM menyunting laporan — gerbang baris sesungguhnya
    // (`canKirimLaporan`: divisi Ads, seluruh klien) ada di server.
    expect(hrefs(role('Ads', 'staff'))).toContain('/account/pdt/laporan');
    expect(hrefs(role('Ads', 'spv'))).toContain('/account/pdt/laporan');
    // PDT-SALES-BACA (2026-11-19): Sales melihat menu (read-only); gerbang
    // baris Sales PIC (`canBacaLaporanPdt` + RLS) ada di server.
    expect(hrefs(role('Sales', 'staff'))).toContain('/account/pdt/laporan');
    expect(hrefs(role('Sales', 'spv'))).toContain('/account/pdt/laporan');
    for (const division of ['Marketing', 'Finance', 'Creative', 'KOL', 'Live Stream']) {
      expect(hrefs(role(division, 'staff')), `${division} must not see /account/pdt/laporan`)
        .not.toContain('/account/pdt/laporan');
    }
  });

  it('Brand Deck (M22) sudah pensiun: tidak ada peran yang melihat menunya', () => {
    for (const division of ['Account', 'Sales', 'Ads', 'Marketing', 'Finance', 'Creative', 'KOL', 'Live Stream']) {
      for (const level of ['staff', 'spv'] as const) {
        expect(hrefs(role(division, level)).filter((h) => h.includes('brand-deck'))).toEqual([]);
      }
    }
  });

  it('Master Deck AM (M23) mirrors pembaca Laporan PDT: Account + Ads + Sales (+ OD/Director); others do not', () => {
    for (const r of [role('Account', 'staff'), role('Account', 'spv'), role('Ads', 'staff'), role('Sales', 'staff'), role('Sales', 'spv')]) {
      expect(hrefs(r)).toContain('/account/master-deck');
    }
    for (const division of ['Marketing', 'Finance', 'Creative', 'KOL', 'Live Stream']) {
      expect(hrefs(role(division, 'staff')), `${division} must not see /account/master-deck`).not.toContain('/account/master-deck');
    }
  });

  it('Monitoring Laporan Klien mirrors monitoringLaporan.bolehPantau', () => {
    for (const r of [role('Account', 'lead'), role('Account', 'spv'), role('Ads', 'staff'), role('Sales', 'spv'), role('HR', 'staff', { od: true })]) {
      expect(hrefs(r)).toContain('/account/monitoring-laporan');
    }
    for (const division of ['Marketing', 'Finance', 'Creative', 'KOL', 'Live Stream']) {
      expect(hrefs(role(division, 'spv')), `${division} must not see monitoring`).not.toContain('/account/monitoring-laporan');
    }
  });

  it('Account staff (AM), lead, dan divisi Ads see Upload Data Toko PDT (G1-09 sub-langkah 3, PDT-ADS-BANTU-AM); other divisions do not', () => {
    expect(hrefs(role('Account', 'staff'))).toContain('/account/pdt/upload');
    expect(hrefs(role('Account', 'spv'))).toContain('/account/pdt/upload');
    expect(hrefs(role('Ads', 'staff'))).toContain('/account/pdt/upload');
    expect(hrefs(role('Ads', 'spv'))).toContain('/account/pdt/upload');
    for (const division of ['Sales', 'Marketing', 'Finance', 'Creative', 'KOL', 'Live Stream']) {
      expect(hrefs(role(division, 'staff')), `${division} must not see /account/pdt/upload`)
        .not.toContain('/account/pdt/upload');
    }
  });

  it('Account STAFF does not see the division Brief queues (listDivisionQueue denies an AM)', () => {
    const seen = hrefs(role('Account', 'staff'));
    for (const href of ['/creative', '/ads', '/kol', '/livestream']) {
      expect(seen, `Account staff must not see ${href}`).not.toContain(href);
    }
  });

  it('Account LEAD sees all four Brief queues (dispatch monitoring)', () => {
    const seen = hrefs(role('Account', 'spv'));
    for (const href of ['/creative', '/ads', '/kol', '/livestream']) {
      expect(seen, `Account lead should see ${href}`).toContain(href);
    }
  });

  it('Account lead still does not get the Sales or Marketing workspaces', () => {
    const seen = hrefs(role('Account', 'spv'));
    expect(seen).not.toContain('/sales');
    expect(seen).not.toContain('/marketing');
    expect(seen).not.toContain('/leads');
  });

  it('Account LEAD sees Akun Vendor (LT-61 follow-up); staff does not', () => {
    expect(hrefs(role('Account', 'spv'))).toContain('/admin/vendor-accounts');
    expect(hrefs(role('Account', 'staff'))).not.toContain('/admin/vendor-accounts');
  });
});

describe('visibleNav — grup "Alat & Referensi" (IA v4, dulu "MEA AI Tools")', () => {
  // Riwayat nama: "Alat Bantu AM" → "MEA AI Tools" (pemilik 2026-09-04) →
  // "Alat & Referensi" (pemilik 2026-12-23, IA v4). Sejak v4 grup ini juga rumah
  // dua bahan rujukan (Master Service List, Peta Layanan Kontrak), jadi judulnya
  // tampil untuk SEMUA orang — itu disengaja, lihat catatan grup di `nav.ts`.
  const TITLE = 'Alat & Referensi';

  function toolsSection(r: Role | null) {
    return visibleNav(r).find((s) => s.title === TITLE);
  }
  const hrefsOf = (r: Role | null) => ((toolsSection(r)?.items ?? []) as NavItem[]).map((i) => i.href);

  it('judul grupnya persis "Alat & Referensi" — nama-nama lama sudah tidak ada', () => {
    const titles = NAV_SECTIONS.map((s) => s.title);
    expect(titles).toContain(TITLE);
    for (const lama of ['MEA AI Tools', 'Alat', 'AI Tools MEA', 'Alat Bantu AM', 'Katalog & Penawaran']) {
      expect(titles, `judul lama "${lama}" masih ada`).not.toContain(lama);
    }
  });

  // Tiga alat di grup ini memakai predikat HALAMANNYA SENDIRI, dicocokkan
  // secara referensi: salinan lolos `toBe` hanya kalau identitasnya sama, jadi
  // tes ini yang menangkap drift menu-vs-halaman.
  const PREDIKAT_HALAMAN: Record<string, (r: Role) => boolean> = {
    '/ads/screening': canUseSkuScreener,
    '/ads/scanner': canUseAdsScanner,
    '/grok-bot': canUseGrokBot,
  };

  it('lima baris, datar, dalam urutan v4', () => {
    const section = NAV_SECTIONS.find((s) => s.title === TITLE)!;
    expect(section.items.every((n) => !isSubGroup(n))).toBe(true);
    expect((section.items as NavItem[]).map((i) => i.href)).toEqual([
      '/master-services',
      '/kontrak/peta',
      '/grok-bot',
      '/ads/screening',
      '/ads/scanner',
    ]);
  });

  it('tiga alatnya memakai predikat halamannya sendiri — by reference', () => {
    const section = NAV_SECTIONS.find((s) => s.title === TITLE)!;
    for (const [href, predikat] of Object.entries(PREDIKAT_HALAMAN)) {
      const item = (section.items as NavItem[]).find((i) => i.href === href);
      expect(item, `${href} harus ada di grup ${TITLE}`).toBeDefined();
      expect(item!.access, `${href} harus memakai predikat halamannya sendiri`).toBe(predikat);
    }
  });

  it('Master Service List universal — satu-satunya baris tanpa gerbang di grup ini', () => {
    const section = NAV_SECTIONS.find((s) => s.title === TITLE)!;
    const tanpaGerbang = (section.items as NavItem[]).filter((i) => !i.access).map((i) => i.href);
    expect(tanpaGerbang).toEqual(['/master-services']);
  });

  it('alat HTML ter-embed sudah TIDAK ADA — AM Baseline & AM Co-Pilot pensiun', () => {
    // Anti-regresi pensiun: registry `embedded-tools.ts`, halaman `/tools/[slug]`
    // dan asetnya sudah dihapus, jadi satu baris `/tools/*` yang muncul lagi di
    // sini adalah tautan mati — bukan fitur yang kembali.
    const semuaHref = NAV_SECTIONS.flatMap((s) =>
      (s.items as NavNode[]).flatMap((n) => (isSubGroup(n) ? n.items.map((i) => i.href) : [n.href])),
    );
    expect(semuaHref.filter((h) => h.startsWith('/tools/'))).toEqual([]);
  });

  it('dua halaman Ads tetap di grup ini (pindah 2026-09-06), bukan di Delivery', () => {
    const delivery = NAV_SECTIONS.find((s) => s.title === 'Delivery');
    const deliveryHrefs = delivery
      ? (delivery.items as NavNode[]).flatMap((n) =>
          isSubGroup(n) ? n.items.map((i) => i.href) : [n.href],
        )
      : [];
    expect(deliveryHrefs).not.toContain('/ads/screening');
    expect(deliveryHrefs).not.toContain('/ads/scanner');
  });

  it('Tugas Grok Bot: flag FE mati ⇒ tersembunyi; nyala ⇒ terlihat juga oleh divisi non-Ads', () => {
    const grok = (r: Role) => hrefsOf(r).includes('/grok-bot');
    expect(grok(role('Creative', 'staff'))).toBe(false);
    withGrokFlag(() => {
      expect(grok(role('Creative', 'staff'))).toBe(true);
      expect(grok(role('Sales', 'staff', { od: true }))).toBe(true);
      expect(grok(role('Ads', 'spv'))).toBe(true);
      // Tim AI Optimizer (M17; divisi CDPS persis `AI Optimizer`) — keputusan 2026-11-11.
      expect(grok(role('AI Optimizer', 'staff'))).toBe(true);
      expect(grok(role('AI Optimizer', 'spv'))).toBe(true);
    });
  });

  it('judul grup tampil untuk SEMUA divisi — karena Master Service List universal', () => {
    for (const division of [
      'Sales', 'Marketing', 'Finance', 'Account', 'Creative', 'Ads', 'KOL', 'Live Stream',
      'AI Optimizer', 'Store Operation', 'HR',
    ]) {
      for (const level of ['staff', 'lead', 'spv']) {
        expect(hrefsOf(role(division, level)), `${division} ${level}`).toContain('/master-services');
      }
    }
    // Juga selama peran masih dimuat: baris universal tidak menunggu `/me`.
    expect(hrefsOf(null)).toEqual(['/master-services']);
  });

  it('isi grup per divisi: alat Ads hanya untuk Ads, Peta Layanan Kontrak hanya Sales & Finance', () => {
    expect(hrefsOf(role('Ads', 'staff'))).toEqual(['/master-services', '/ads/screening', '/ads/scanner']);
    expect(hrefsOf(role('Ads', 'lead'))).toEqual(['/master-services', '/ads/screening', '/ads/scanner']);
    expect(hrefsOf(role('Sales', 'staff'))).toEqual(['/master-services', '/kontrak/peta']);
    expect(hrefsOf(role('Finance', 'staff'))).toEqual(['/master-services', '/kontrak/peta']);
    // Divisi lain: flag Grok mati ⇒ hanya MSL. Alat Ads TIDAK bocor ke mereka.
    for (const r of [
      role('Account', 'staff'), role('Account', 'spv'), role('Creative', 'staff'), role('Marketing', 'staff'),
      role('KOL', 'staff'), role('Live Stream', 'staff'), role('AI Optimizer', 'staff'), role('Store Operation', 'staff'),
    ]) {
      expect(hrefsOf(r), `${r.division}/${r.level}`).toEqual(['/master-services']);
    }
  });

  it('layer read-all (OD/Director) melihat kelima barisnya saat flag Grok nyala', () => {
    withGrokFlag(() => {
      for (const r of [role('Sales', 'staff', { director: true }), role('Creative', 'staff', { od: true })]) {
        expect(hrefsOf(r)).toEqual(['/master-services', '/kontrak/peta', '/grok-bot', '/ads/screening', '/ads/scanner']);
      }
    });
  });
});

describe('visibleNav — alat HTML ter-embed sudah pensiun', () => {
  // Grup ini dulu memuat "AM - baseline riset" (`/tools/video-factory`) dan
  // "AM Co-Pilot" (`/tools/am-copilot`), keduanya iframe ke HTML di
  // `public/tools/`. Ketokan pemilik 2026-09-21 ("PENSIUN-AMTOOLS") mencabut
  // keduanya berikut registry `embedded-tools.ts`, halaman `/tools/[slug]`, dan
  // asetnya. Yang menggantikannya: editor pilar manual di Section E Strategi.
  //
  // Tes per-divisi yang dulu ada di sini (siapa boleh melihat alatnya) ikut
  // dicabut karena tak ada lagi barisnya. Yang tinggal adalah satu pagar
  // anti-regresi: tak ada peran mana pun yang boleh melihat `/tools/*` lagi,
  // karena rutenya sudah tidak ada — barisnya akan jadi tautan mati.
  const PERAN = [
    null,
    role('Account', 'staff'),
    role('Account', 'spv'),
    role('Creative', 'staff'),
    role('Ads', 'staff'),
    role('Sales', 'staff', { director: true }),
    role('Sales', 'staff', { od: true }),
  ];

  it('tak ada peran mana pun yang melihat baris /tools/* — termasuk Director & OD', () => {
    for (const r of PERAN) {
      const punyaTools = hrefs(r).filter((h) => h.startsWith('/tools/'));
      expect(punyaTools, `peran ${JSON.stringify(r)} masih melihat ${punyaTools.join(', ')}`).toEqual([]);
    }
  });
});

describe('visibleNav — Rekap Mingguan (M6D two-party access)', () => {
  it('Account staff and lead see the weekly recap worklist', () => {
    expect(hrefs(role('Account', 'staff'))).toContain('/account/rekap');
    expect(hrefs(role('Account', 'spv'))).toContain('/account/rekap');
  });

  it('a lead of a touching execution division sees it (fills their division note)', () => {
    // AI Optimizer joined this list in M17 (wrr_divisi/wrr_catatan_divisi CHECK,
    // migration 20260831060000) — recap.ts DIVISIONS now includes it.
    for (const division of ['Creative', 'Ads', 'KOL', 'Live Stream', 'AI Optimizer']) {
      expect(hrefs(role(division, 'spv')), `${division} lead should see /account/rekap`).toContain('/account/rekap');
    }
  });

  it('execution-division STAFF do NOT see it (RM-D6 note is lead-scoped)', () => {
    for (const division of ['Creative', 'Ads', 'KOL', 'Live Stream', 'AI Optimizer']) {
      expect(hrefs(role(division, 'staff')), `${division} staff must not see /account/rekap`).not.toContain('/account/rekap');
    }
  });

  it('Store Operation never sees it (no task-quota / wrr_divisi row yet, LT-2 open)', () => {
    expect(hrefs(role('Store Operation', 'spv'))).not.toContain('/account/rekap');
    expect(hrefs(role('Store Operation', 'staff'))).not.toContain('/account/rekap');
  });

  it('Sales / Marketing / Finance leads never see it (not a touching division)', () => {
    for (const division of ['Sales', 'Marketing', 'Finance']) {
      expect(hrefs(role(division, 'spv')), `${division} lead must not see /account/rekap`).not.toContain('/account/rekap');
    }
  });

  it('OD (read-everywhere) sees it', () => {
    expect(hrefs(role('Sales', 'staff', { od: true }))).toContain('/account/rekap');
  });
});

describe('visibleNav — Marketing & Finance', () => {
  it('Marketing staff sees campaigns + Leads, not the Sales workspace', () => {
    const seen = hrefs(role('Marketing', 'staff'));
    expect(seen).toContain('/marketing');
    expect(seen).toContain('/marketing/performance');
    expect(seen).toContain('/leads'); // leadListScope: Marketing any level
    expect(seen).not.toContain('/sales');
    expect(seen).not.toContain('/sales/klien-existing');
    expect(seen).not.toContain('/sales/kalkulator');
    expect(seen).not.toContain('/finance');
  });

  it('D-3 Tutup Buku muncul untuk Finance LEAD, dan untuk OD/Director', () => {
    // Satu baris per entri nav baru, sesuai ANCHOR-NAV-KEUANGAN di nav.ts.
    // Yang diuji bukan kosmetik: menu ini menunjuk ke satu-satunya halaman
    // yang bisa mengunci angka keuangan, jadi siapa yang MELIHATnya harus
    // sesengaja siapa yang boleh menekannya.
    expect(hrefs(role('Finance', 'spv'))).toContain('/finance/tutup-buku');
    expect(hrefs(role('Finance', 'staff'))).not.toContain('/finance/tutup-buku');
    // Lead divisi lain tidak — `require_division = 'Finance'` di sm_edges.
    expect(hrefs(role('Creative', 'spv'))).not.toContain('/finance/tutup-buku');
    expect(hrefs(role('Sales', 'spv'))).not.toContain('/finance/tutup-buku');
  });

  it('Bridge MSDPS inbox: lead Account, Director, dan OD melihatnya — bukan divisi/level lain', () => {
    // Satu baris per entri nav baru. Gerbang D10 dibaca ulang (DECISIONS.md
    // 2026-09-10): lead Account ATAU Director bisa Accept/Reject; OD melihat
    // lewat canReadAll (read-only everywhere) tapi digerbang lagi di halaman
    // itu sendiri untuk aksinya.
    expect(hrefs(role('Account', 'spv'))).toContain('/bridge/inbox');
    expect(hrefs(role('Account', 'staff'))).not.toContain('/bridge/inbox');
    expect(hrefs(role('Sales', 'lead', { director: true }))).toContain('/bridge/inbox');
    expect(hrefs(role('Sales', 'staff', { od: true }))).toContain('/bridge/inbox');
    expect(hrefs(role('Creative', 'spv'))).not.toContain('/bridge/inbox');
    expect(hrefs(role('Sales', 'spv'))).not.toContain('/bridge/inbox');
  });

  it('Finance staff sees the payment queue + reminders + clients only', () => {
    const seen = hrefs(role('Finance', 'staff'));
    expect(seen).toContain('/finance');
    expect(seen).toContain('/finance/reminders');
    // Rekap Selisih Pembayaran: Finance semua level (cermin canReadFinanceQueue).
    expect(seen).toContain('/finance/selisih-pembayaran');
    // Antrean Refund (2026-12-11): Finance semua level (cermin refund.canViewRefundQueue).
    expect(seen).toContain('/finance/refund');
    // D-3: TIDAK untuk staf. RLS `book_periods` hanya membuka bacaan untuk
    // read-all atau lead, jadi menu di sini akan menjanjikan halaman kosong.
    expect(seen).not.toContain('/finance/tutup-buku');
    expect(seen).toContain('/clients');
    expect(seen).not.toContain('/leads');
    expect(seen).not.toContain('/creative');
    expect(seen).not.toContain('/health');
  });

  it('Finance (staff maupun lead) MELIHAT Kinerja Sales — pintu ke Laporan Penjualan', () => {
    // Permintaan pemilik 2026-09-10: laporan penjualan "bisa diakses Finance &
    // Head Sales, di halaman /sales/kinerja". Halaman itu memang berisi tab
    // lain yang 403 untuk Finance, tapi menyembunyikan seluruh menunya
    // membuat satu-satunya laporan yang diminta jadi tak punya pintu — persis
    // kegagalan yang dilarang kepala berkas nav.ts ("hiding something
    // reachable = a silent functional regression").
    expect(hrefs(role('Finance', 'staff'))).toContain('/sales/kinerja');
    expect(hrefs(role('Finance', 'spv'))).toContain('/sales/kinerja');
    // Batas atas: Finance TETAP bukan pemilik Sales Workspace / Kalkulator.
    expect(hrefs(role('Finance', 'staff'))).not.toContain('/sales');
    expect(hrefs(role('Finance', 'staff'))).not.toContain('/sales/kalkulator');
    // Dan divisi lain tetap tidak melihatnya sama sekali.
    expect(hrefs(role('Creative', 'spv'))).not.toContain('/sales/kinerja');
    expect(hrefs(role('Marketing', 'spv'))).not.toContain('/sales/kinerja');
  });
});

describe('visibleNav — layered OD / Director', () => {
  it('Director sees every item', () => {
    const seen = withGrokFlag(() => hrefs(role('Sales', 'staff', { director: true })));
    // Director is full-access (Role Matrix §4): every page of every division,
    // the embedded tool included (owner decision 2026-08-21).
    expect(seen.sort()).toEqual([...ALL_HREFS].sort());
  });

  it('OD sees every division item and the read-only admin/management items', () => {
    const seen = hrefs(role('Sales', 'staff', { od: true }));
    for (const href of [
      '/account',
      '/creative',
      '/ads',
      '/kol',
      '/livestream',
      '/finance',
      '/marketing',
      '/health',
      '/account/pdt/laporan',
      '/leads',
      '/sales',
      '/admin/employees',
      '/admin/vendor-accounts',
      '/portal/management',
      '/tasks?division=AI+Optimizer',
      '/store-ops',
    ]) {
      expect(seen, `OD should see ${href}`).toContain(href);
    }
  });

  it('OD does NOT gain Portal Tim (director + division lead only, unchanged)', () => {
    // Guards the one gate that is deliberately not read-everywhere: a layered OD
    // on a staff account must not inherit the team portal. (Contoh divisi
    // Creative: sejak 2026-11-27 Sales staff mendapat menu ini karena DIVISINYA,
    // bukan karena OD — jadi Sales tidak lagi menguji invarian OD di sini.)
    expect(hrefs(role('Creative', 'staff', { od: true }))).not.toContain('/portal/team');
    expect(hrefs(role('Creative', 'lead', { od: true }))).toContain('/portal/team');
  });

  it('a staff+OD layered account keeps its own division menus too', () => {
    const seen = hrefs(role('Creative', 'staff', { od: true }));
    expect(seen).toContain('/creative');
    expect(seen).toContain('/tasks');
  });

  it('OD does NOT gain PX-M2a Kebijakan Kelayakan SKU (Director-only, preseden adsscanner_benchmark)', () => {
    // Deliberately NOT the usual OD-read/Director-write admin pattern: this
    // calibration drives the Product Exchange M3 money gate directly.
    expect(hrefs(role('Account', 'lead', { od: true }))).not.toContain('/px/eligibility-policy');
    expect(hrefs(role('Account', 'staff', { director: true }))).toContain('/px/eligibility-policy');
  });

  it('Kandidat PX (M3-B): AM divisi Account (staff maupun lead) + Director; OD murni (divisi lain) TIDAK', () => {
    expect(hrefs(role('Account', 'staff'))).toContain('/px/kandidat');
    expect(hrefs(role('Account', 'spv'))).toContain('/px/kandidat');
    expect(hrefs(role('Account', 'staff', { director: true }))).toContain('/px/kandidat');
    // Staff+OD berlapis di divisi Account TETAP melihat menu divisinya sendiri
    // (pola sama "a staff+OD layered account keeps its own division menus too").
    expect(hrefs(role('Account', 'staff', { od: true }))).toContain('/px/kandidat');
    // OD murni di divisi LAIN tidak mendapat akses lintas-divisi ke alat kerja AM ini.
    expect(hrefs(role('Ads', 'staff', { od: true }))).not.toContain('/px/kandidat');
    expect(hrefs(role('Ads', 'staff'))).not.toContain('/px/kandidat');
  });

  it('Katalog PX (M3-B): Lead Account/Director/OD; AM staff TIDAK', () => {
    expect(hrefs(role('Account', 'spv'))).toContain('/px/katalog');
    expect(hrefs(role('Account', 'staff', { director: true }))).toContain('/px/katalog');
    expect(hrefs(role('Account', 'lead', { od: true }))).toContain('/px/katalog');
    expect(hrefs(role('Ads', 'staff', { od: true }))).toContain('/px/katalog'); // OD lintas-divisi
    expect(hrefs(role('Account', 'staff'))).not.toContain('/px/katalog');
  });
});

describe('visibleNav — section shape', () => {
  it('never returns a section with zero items (no empty headers render)', () => {
    for (const r of [
      null,
      role('Sales', 'staff'),
      role('Creative', 'staff'),
      role('Finance', 'staff'),
      role('Account', 'spv'),
      role('Sales', 'staff', { od: true }),
    ]) {
      for (const section of visibleNav(r)) {
        expect(section.items.length).toBeGreaterThan(0);
      }
    }
  });

  it('drops the Delivery and Admin sections entirely for Sales staff', () => {
    const titles = visibleNav(role('Sales', 'staff')).map((s) => s.title);
    expect(titles).not.toContain('Delivery');
    expect(titles).not.toContain('Admin');
    expect(titles).not.toContain('Keuangan');
    expect(titles).toContain('Sales & Marketing');
  });

  it('keeps division casing tolerant (lowercased HRIS mappings still match)', () => {
    expect(hrefs(role('sales', 'staff'))).toContain('/sales');
    expect(hrefs(role('live stream', 'staff'))).toContain('/livestream');
  });
});


// ══════════════════════════════════════════════════════════════════════════
describe('Sidebar IA v4 — struktur 9 grup', () => {
  // `docs/CDPS_Sidebar_IA_v4.md` §2 (keputusan pemilik 2026-12-23). Grup dan
  // LABEL adalah kontraknya; rute, prefix entitas, nomor modul DAN setiap gerbang
  // `access` sengaja tidak disentuh.
  const GRUP = [
    'Beranda',
    'Sales & Marketing',
    'Klien',
    'Laporan Klien',
    'Delivery',
    'Keuangan',
    'Tim & Kinerja',
    'Alat & Referensi',
    'Admin',
  ];

  /** Href sebuah grup di MODEL (sebelum saring peran), sub-grup diratakan. */
  const hrefGrup = (title: string) =>
    (NAV_SECTIONS.find((s) => s.title === title)!.items as NavNode[]).flatMap((n) =>
      isSubGroup(n) ? n.items.map((i) => i.href) : [n.href],
    );

  it('sembilan grup, dalam urutan dokumen, semuanya berjudul', () => {
    expect(NAV_SECTIONS.map((s) => s.title)).toEqual(GRUP);
    // Grup "Portal" dibubarkan (v3 §1) dan tetap bubar.
    expect(NAV_SECTIONS.map((s) => s.title)).not.toContain('Portal');
    expect(NAV_SECTIONS.map((s) => s.title)).not.toContain('Visibilitas');
    // Tiga judul v3 yang diganti/dibubarkan v4.
    for (const lama of ['Akuisisi', 'Katalog & Penawaran', 'Tim', 'MEA AI Tools']) {
      expect(NAV_SECTIONS.map((s) => s.title), `judul v3 "${lama}" masih ada`).not.toContain(lama);
    }
  });

  it('isi tiap grup persis seperti IA v4 §2', () => {
    expect(hrefGrup('Beranda')).toEqual(['/', '/portal', '/board/my-tasks', '/aktivitas', '/persetujuan']);
    expect(hrefGrup('Sales & Marketing')).toEqual(['/leads', '/sales/klien-existing', '/sales', '/sales/kalkulator', '/marketing']);
    expect(hrefGrup('Klien')).toEqual(['/clients', '/health', '/portal/management', '/showcase', '/admin/client-contacts']);
    expect(hrefGrup('Laporan Klien')).toEqual(['/account/pdt/upload', '/account/pdt/laporan', '/account/master-deck', '/account/monitoring-laporan']);
    expect(hrefGrup('Delivery')).toEqual([
      '/tasks', '/account/rekap', '/bridge/inbox', '/px/kandidat', '/px/katalog',
      // Papan Divisi
      '/account', '/tasks?division=AI+Optimizer', '/ads', '/creative', '/kol', '/livestream', '/store-ops',
      // Produksi Creative
      '/creative/schedule', '/creative/content-strategist', '/creative/videographer', '/creative/smo',
      '/creative/scs', '/creative/overview',
    ]);
    expect(hrefGrup('Keuangan')).toEqual([
      '/finance', '/finance/refund', '/finance/reminders', '/finance/selisih-pembayaran', '/finance/tutup-buku',
    ]);
    expect(hrefGrup('Tim & Kinerja')).toEqual([
      '/penugasan', '/portal/team', '/performance', '/sales/kinerja', '/marketing/performance',
      '/admin/tim-lead', '/admin/adopsi',
    ]);
    expect(hrefGrup('Admin')).toEqual([
      '/admin/employees', '/admin/role-mappings', '/admin/hari-libur', '/admin/interview-template',
      '/admin/vendor-accounts', '/px/eligibility-policy', '/pdt/benchmark',
    ]);
  });

  it('grup Keuangan hanya berisi pekerjaan Finance — Bridge & Peta Layanan sudah pindah', () => {
    expect(hrefGrup('Keuangan')).not.toContain('/bridge/inbox');
    expect(hrefGrup('Keuangan')).not.toContain('/kontrak/peta');
    // Sales tidak lagi melihat judul grup Keuangan untuk satu menu.
    expect(visibleNav(role('Sales', 'staff')).map((s) => s.title)).not.toContain('Keuangan');
    // Dan SPV Account juga tidak (dulu hanya untuk Bridge MSDPS).
    expect(visibleNav(role('Account', 'spv')).map((s) => s.title)).not.toContain('Keuangan');
  });

  it('grup Admin tidak lagi memuat alat kerja harian: hanya HR, SPV Account, OD, Director yang melihatnya', () => {
    const lihatAdmin = (r: Role) => visibleNav(r).some((s) => s.title === 'Admin');
    expect(lihatAdmin(role('HR', 'staff'))).toBe(true);
    expect(lihatAdmin(role('Account', 'spv'))).toBe(true);
    expect(lihatAdmin(role('Sales', 'staff', { od: true }))).toBe(true);
    expect(lihatAdmin(role('Sales', 'staff', { director: true }))).toBe(true);
    // AM (Account staff/lead) dulu melihat Admin hanya untuk Kandidat PX & Akses
    // Portal Klien; Lead/SPV divisi lain hanya untuk Tim Lead & Adopsi Sistem.
    for (const r of [
      role('Account', 'staff'), role('Account', 'lead'),
      role('Sales', 'lead'), role('Sales', 'spv'), role('Finance', 'spv'), role('Creative', 'spv'),
      role('Ads', 'lead'), role('KOL', 'spv'), role('Marketing', 'spv'),
    ]) {
      expect(lihatAdmin(r), `${r.division}/${r.level} tidak boleh melihat grup Admin`).toBe(false);
    }
  });

  describe('tujuan v4: tidak ada grup yang membuka satu menu saja', () => {
    // Inilah yang dirapikan v4. Dihitung dengan flag Grok NYALA (keadaan
    // produksi sejak modulnya dinyalakan pemilik).
    const grupTunggal = (r: Role) =>
      withGrokFlag(() => visibleNav(r).filter((s) => visibleLinksOf(s.items).length === 1).map((s) => s.title));
    const visibleLinksOf = (nodes: NavNode[]) => nodes.flatMap((n) => (isSubGroup(n) ? n.items : [n]));

    it('nol grup-satu-menu untuk sembilan divisi, di ketiga level', () => {
      for (const division of [
        'Sales', 'Marketing', 'Account', 'Creative', 'Ads', 'KOL', 'Live Stream', 'AI Optimizer', 'Store Operation',
      ]) {
        for (const level of ['staff', 'lead', 'spv']) {
          expect(grupTunggal(role(division, level)), `${division} ${level}`).toEqual([]);
        }
      }
    });

    it('sisa yang DIKETAHUI: Finance (Klien); HR (Admin) kini punya dua menu', () => {
      // Bukan kelalaian: Direktori Klien memang satu-satunya halaman klien milik
      // Finance. Sejak 2026-12-26 HR juga melihat Role Mapping di samping Karyawan.
      for (const level of ['staff', 'lead', 'spv']) {
        expect(grupTunggal(role('Finance', level))).toEqual(['Klien']);
        expect(grupTunggal(role('HR', level))).toEqual([]);
      }
    });

    it('OD dan Director tidak punya grup-satu-menu', () => {
      expect(grupTunggal(role('Management', 'staff', { od: true }))).toEqual([]);
      expect(grupTunggal(role('Management', 'staff', { director: true }))).toEqual([]);
    });
  });

  it('label v3 dipakai, label lama sudah tidak ada', () => {
    const label = (href: string) => ALL_ITEMS.find((i) => i.href === href)?.label;
    expect(label('/portal')).toBe('Kinerja Saya');           // was "Portal Saya"
    expect(label('/portal/team')).toBe('Kinerja Divisi');    // was "Portal Tim"
    expect(label('/portal/management')).toBe('Pantauan Risiko Klien'); // was "Manajemen"
    expect(label('/admin/client-contacts')).toBe('Akses Portal Klien'); // was "Kontak Klien (Portal)"
    expect(label('/clients')).toBe('Direktori Klien');       // was "Klien"
    expect(label('/persetujuan')).toBe('Persetujuan');       // was "Perlu Persetujuan Saya"
  });

  it('setiap halaman yang dulu ada di menu masih terjangkau — nol regresi', () => {
    // Kalau satu href hilang dari model, sebuah halaman jadi tak punya pintu.
    // `/akun/password` dan `/notifications` PINDAH ke header (Avatar menu, §2),
    // jadi keduanya sengaja tidak ada di sini.
    for (const href of [
      '/', '/portal', '/board/my-tasks', '/persetujuan',
      '/leads', '/sales', '/marketing', '/sales/kinerja', '/marketing/performance',
      '/master-services', '/sales/kalkulator',
      '/clients', '/portal/management', '/health', '/account/pdt/laporan', '/account/pdt/upload', '/showcase',
      '/tasks', '/account/rekap', '/account', '/ads', '/creative', '/kol', '/livestream',
      '/tasks?division=AI+Optimizer', '/store-ops',
      '/ads/screening', '/ads/scanner', '/grok-bot',
      // '/tools/video-factory' + '/tools/am-copilot' SENGAJA tidak di sini:
      // keduanya pensiun 2026-09-21 ("PENSIUN-AMTOOLS") berikut rutenya, jadi
      // "masih terjangkau" tidak lagi berlaku untuk mereka.
      '/finance', '/finance/refund', '/finance/reminders', '/finance/selisih-pembayaran',
      '/penugasan', '/portal/team', '/performance',
      '/admin/employees', '/admin/role-mappings', '/admin/hari-libur',
      '/admin/vendor-accounts', '/admin/client-contacts', '/px/eligibility-policy',
      '/px/kandidat', '/px/katalog', '/admin/interview-template',
      '/kontrak/peta',
      // Yang belum ada di daftar v3 (mendarat sesudahnya) — v4 tidak boleh
      // menghilangkan satu pun.
      '/aktivitas', '/account/master-deck', '/finance/tutup-buku', '/bridge/inbox',
      '/admin/tim-lead', '/admin/adopsi', '/pdt/benchmark',
      '/creative/content-strategist', '/creative/videographer', '/creative/smo', '/creative/overview',
      // Dua pintu BARU di v4.
      '/creative/schedule', '/creative/scs',
    ]) {
      expect(ALL_HREFS, `${href} hilang dari model navigasi`).toContain(href);
    }
  });

  it('tidak ada href ganda — satu halaman satu pintu', () => {
    expect(new Set(ALL_HREFS).size).toBe(ALL_HREFS.length);
  });

  describe('sub-grup Delivery: "Papan Divisi" dan "Produksi Creative" (kedalaman 2)', () => {
    const subModel = (label: string) => {
      const delivery = NAV_SECTIONS.find((s) => s.title === 'Delivery')!;
      const g = delivery.items.find((n) => isSubGroup(n) && n.label === label);
      return g && isSubGroup(g) ? g.items.map((i) => i.label) : null;
    };
    /** Delivery sebagaimana DILIHAT sebuah peran: tautan polos + sub-grup. */
    const deliveryOf = (r: Role) => {
      const delivery = visibleNav(r).find((s) => s.title === 'Delivery');
      const polos: string[] = [];
      const sub: Record<string, string[]> = {};
      for (const n of delivery?.items ?? []) {
        if (isSubGroup(n)) sub[n.label] = n.items.map((i) => i.label);
        else polos.push(n.label);
      }
      return { polos, sub };
    };

    it('Papan Divisi memuat TUJUH papan divisi — tidak lebih', () => {
      expect(subModel('Papan Divisi')).toEqual([
        'Account & Service', 'AI Optimizer', 'Ads', 'Creative', 'KOL', 'Live Stream', 'Store Operation',
      ]);
    });

    it('Produksi Creative memuat jadwal, tiga menu peran, antrean SMO & CS, dan overview Leader', () => {
      expect(subModel('Produksi Creative')).toEqual([
        'Jadwal Produksi', ...CREATIVE_PERAN, 'Antrean SMO & Content Strategist', 'Leader Overview Dashboard',
      ]);
    });

    it('kedalaman berhenti di 2 — tak ada sub-grup di dalam sub-grup', () => {
      for (const s of NAV_SECTIONS) {
        for (const n of s.items) {
          if (!isSubGroup(n)) continue;
          expect(n.items.every((i) => !isSubGroup(i)), `${n.label} memuat sub-grup bersarang`).toBe(true);
        }
      }
    });

    it('label sub-grup unik — Sidebar memakainya sebagai kunci lipatan', () => {
      const labels = NAV_SECTIONS.flatMap((s) => s.items.filter(isSubGroup).map((n) => n.label));
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels).toEqual(['Papan Divisi', 'Produksi Creative']);
    });

    it('sub-grup berisi SATU papan diratakan jadi tautan biasa (v4) — eksekutor kanal', () => {
      // Auto-scope §5.6 tetap: eksekutor hanya melihat papan divisinya sendiri.
      // Yang baru: papan tunggal itu tampil sebagai menu, bukan lipatan berisi satu.
      expect(deliveryOf(role('KOL', 'staff'))).toEqual({ polos: ['Task Execution', 'KOL'], sub: {} });
      expect(deliveryOf(role('Live Stream', 'spv'))).toEqual({
        polos: ['Task Execution', 'Rekap Mingguan', 'Live Stream'], sub: {},
      });
      expect(deliveryOf(role('AI Optimizer', 'staff'))).toEqual({ polos: ['Task Execution', 'AI Optimizer'], sub: {} });
      expect(deliveryOf(role('Store Operation', 'staff'))).toEqual({
        polos: ['Task Execution', 'Store Operation'], sub: {},
      });
      expect(deliveryOf(role('Ads', 'staff'))).toEqual({ polos: ['Task Execution', 'Ads'], sub: {} });
      // AM: satu papan (Account & Service) + Kandidat PX, tanpa lipatan.
      expect(deliveryOf(role('Account', 'staff'))).toEqual({
        polos: ['Task Execution', 'Rekap Mingguan', 'Kandidat PX', 'Account & Service'], sub: {},
      });
    });

    it('Creative: papannya rata, menu kerjanya di sub-grup Produksi Creative', () => {
      expect(deliveryOf(role('Creative', 'staff'))).toEqual({
        polos: ['Task Execution', 'Creative'],
        sub: { 'Produksi Creative': ['Jadwal Produksi', ...CREATIVE_PERAN, 'Antrean SMO & Content Strategist'] },
      });
      // Leader Creative juga melihat Rekap Mingguan dan Leader Overview Dashboard.
      expect(deliveryOf(role('Creative', 'spv'))).toEqual({
        polos: ['Task Execution', 'Rekap Mingguan', 'Creative'],
        sub: {
          'Produksi Creative': [
            'Jadwal Produksi', ...CREATIVE_PERAN, 'Antrean SMO & Content Strategist', 'Leader Overview Dashboard',
          ],
        },
      });
    });

    it('SPV Account melihat ketujuh papan; di Produksi Creative ia TIDAK mendapat Jadwal & Antrean', () => {
      // `dailyops.canReadSchedule` / `scs.canReadQueue` tidak punya lengan SPV
      // Account — beda dari papan `/creative` (divisionQueue). Menu mengikutinya.
      const d = deliveryOf(role('Account', 'spv'));
      expect(d.polos).toEqual(['Task Execution', 'Rekap Mingguan', 'Bridge MSDPS (MEAGO!)', 'Kandidat PX', 'Katalog PX']);
      expect(d.sub['Papan Divisi']).toHaveLength(7);
      expect(d.sub['Produksi Creative']).toEqual([...CREATIVE_PERAN, 'Leader Overview Dashboard']);
    });

    it('Direktur/OD melihat ketujuh papan dan keenam menu Produksi Creative', () => {
      for (const r of [role('Management', 'staff', { director: true }), role('Management', 'staff', { od: true })]) {
        const d = deliveryOf(r);
        expect(d.sub['Papan Divisi']).toHaveLength(7);
        expect(d.sub['Produksi Creative']).toHaveLength(6);
      }
    });

    it('sub-grup yang jadi kosong ikut hilang, tidak menyisakan judul menggantung', () => {
      // Sales tidak punya satu pun papan divisi — dan memang tidak melihat
      // grup Delivery sama sekali.
      const delivery = visibleNav(role('Sales', 'staff')).find((s) => s.title === 'Delivery');
      expect(delivery).toBeUndefined();
      // Finance juga bukan pemilik task mana pun.
      expect(visibleNav(role('Finance', 'staff')).find((s) => s.title === 'Delivery')).toBeUndefined();
    });

    it('Jadwal Produksi & Antrean SMO-CS (pintu baru v4): Creative semua level + OD/Director saja', () => {
      for (const href of ['/creative/schedule', '/creative/scs']) {
        for (const level of ['staff', 'lead', 'spv']) {
          expect(hrefs(role('Creative', level)), `Creative ${level} ${href}`).toContain(href);
        }
        expect(hrefs(role('Sales', 'staff', { od: true }))).toContain(href);
        expect(hrefs(role('Sales', 'staff', { director: true }))).toContain(href);
        // SPV Account TIDAK (server menolak baca jadwal/antrean untuknya).
        expect(hrefs(role('Account', 'spv')), `Account spv ${href}`).not.toContain(href);
        for (const division of ['Account', 'Ads', 'KOL', 'Live Stream', 'Sales', 'Marketing', 'Finance', 'HR']) {
          expect(hrefs(role(division, 'staff')), `${division} ${href}`).not.toContain(href);
        }
      }
    });
  });

  it('tiga pasang "mungkin duplikat" (§4) SEMUANYA dipertahankan — keputusan pemilik 2026-09-04', () => {
    // Ketiganya beda kemampuan, bukan cuma beda scope: Tugas Saya punya filter
    // divisi + "Lihat Tugas Staff Lain"; Team Performance universal + halaman
    // Konfigurasi bobot; Client Health punya trigger Pemindaian Skor.
    for (const href of ['/portal', '/board/my-tasks', '/portal/team', '/performance', '/portal/management', '/health']) {
      expect(ALL_HREFS, `${href} tidak boleh dihapus`).toContain(href);
    }
  });
});


// ══════════════════════════════════════════════════════════════════════════
describe('perilaku rail (Sidebar IA v3 §5, berlaku juga di v4)', () => {
  // Bagian MURNI dari `Sidebar.tsx` — accordion & pencarian. Ini yang bisa
  // diam-diam rusak tanpa ada tes yang menjerit.
  const sections = visibleNav(role('Management', 'staff', { director: true }));

  describe('isActiveHref', () => {
    it('mencocokkan rute persis dan anaknya', () => {
      expect(isActiveHref('/clients', '/clients')).toBe(true);
      expect(isActiveHref('/clients/CLI-1', '/clients')).toBe(true);
      expect(isActiveHref('/clientsX', '/clients')).toBe(false);
    });

    it('Dashboard hanya aktif di "/" persis — bukan di setiap halaman', () => {
      expect(isActiveHref('/', '/')).toBe(true);
      expect(isActiveHref('/clients', '/')).toBe(false);
    });

    it('item ber-query string tidak pernah ditandai aktif (batasan yang disengaja)', () => {
      expect(isActiveHref('/tasks', '/tasks?division=AI+Optimizer')).toBe(false);
    });
  });

  describe('sectionOfRoute — grup mana yang terbuka saat halaman dimuat (§5.1)', () => {
    it('menemukan grup dari tautan biasa', () => {
      expect(sectionOfRoute(sections, '/finance/reminders')).toBe('Keuangan');
      expect(sectionOfRoute(sections, '/admin/employees')).toBe('Admin');
    });

    it('menemukan grup dari tautan DI DALAM sub-grup (Papan Divisi, Produksi Creative)', () => {
      expect(sectionOfRoute(sections, '/creative')).toBe('Delivery');
      expect(sectionOfRoute(sections, '/kol/briefs/BRF-1')).toBe('Delivery');
      expect(sectionOfRoute(sections, '/creative/schedule')).toBe('Delivery');
    });

    it('menu yang pindah grup di v4 membuka grup BARUNYA', () => {
      expect(sectionOfRoute(sections, '/admin/tim-lead')).toBe('Tim & Kinerja');
      expect(sectionOfRoute(sections, '/admin/adopsi')).toBe('Tim & Kinerja');
      expect(sectionOfRoute(sections, '/sales/kinerja')).toBe('Tim & Kinerja');
      expect(sectionOfRoute(sections, '/admin/client-contacts')).toBe('Klien');
      expect(sectionOfRoute(sections, '/bridge/inbox')).toBe('Delivery');
      expect(sectionOfRoute(sections, '/px/kandidat')).toBe('Delivery');
      expect(sectionOfRoute(sections, '/account/pdt/laporan')).toBe('Laporan Klien');
      expect(sectionOfRoute(sections, '/master-services')).toBe('Alat & Referensi');
      expect(sectionOfRoute(sections, '/kontrak/peta')).toBe('Alat & Referensi');
    });

    it('rute berawalan sama: menu PALING SPESIFIK yang menang, bukan yang pertama cocok', () => {
      // Sebelum v4 pasangan ini kebanyakan satu grup, jadi "yang pertama cocok"
      // tidak kelihatan salah. Sekarang tidak lagi.
      expect(activeHrefOf(sections, '/sales/kinerja')).toBe('/sales/kinerja');
      expect(activeHrefOf(sections, '/sales/PRSP-0001')).toBe('/sales');
      expect(sectionOfRoute(sections, '/sales/PRSP-0001')).toBe('Sales & Marketing');
      expect(sectionOfRoute(sections, '/marketing/performance')).toBe('Tim & Kinerja');
      expect(sectionOfRoute(sections, '/marketing/CMP-1')).toBe('Sales & Marketing');
      // `/portal` (Beranda) vs dua anaknya di grup lain.
      expect(sectionOfRoute(sections, '/portal')).toBe('Beranda');
      expect(sectionOfRoute(sections, '/portal/team')).toBe('Tim & Kinerja');
      expect(sectionOfRoute(sections, '/portal/management')).toBe('Klien');
      // `/account` (Delivery) vs halaman PDT & Master Deck (Laporan Klien).
      expect(sectionOfRoute(sections, '/account/services/SVC-1')).toBe('Delivery');
      expect(sectionOfRoute(sections, '/account/master-deck/MDK-1')).toBe('Laporan Klien');
      // Satu menu tersorot, bukan dua.
      expect(activeHrefOf(sections, '/creative/schedule/rekap')).toBe('/creative/schedule');
      expect(activeHrefOf(sections, '/creative/briefs/BRF-1')).toBe('/creative');
      expect(activeHrefOf(sections, '/demo-tasks')).toBeNull();
    });

    it('null untuk rute yang tidak ada di menu (mis. halaman detail lepas)', () => {
      expect(sectionOfRoute(sections, '/demo-tasks')).toBeNull();
    });
  });

  describe('filterNav — kotak cari (§5.3)', () => {
    const titles = (q: string) => filterNav(sections, q).map((s) => s.title);
    const labels = (q: string) =>
      filterNav(sections, q).flatMap((s) => s.items.flatMap((n) => (isSubGroup(n) ? n.items : [n]))).map((i) => i.label);

    it('kueri kosong mengembalikan model apa adanya', () => {
      expect(filterNav(sections, '')).toBe(sections);
      expect(filterNav(sections, '   ')).toBe(sections);
    });

    it('menyaring per label item dan membuang grup yang tak menyisakan apa pun', () => {
      expect(labels('reminder')).toEqual(['Reminder Pembayaran']);
      expect(titles('reminder')).toEqual(['Keuangan']);
    });

    it('judul grup yang cocok mempertahankan SELURUH isinya', () => {
      // Mencari nama grup harus memperlihatkan isinya, bukan grup kosong.
      expect(titles('keuangan')).toEqual(['Keuangan']);
      expect(labels('keuangan')).toEqual(['Finance', 'Antrean Refund', 'Reminder Pembayaran', 'Rekap Selisih Pembayaran', 'Tutup Buku']);
    });

    it('mencari ke DALAM sub-grup, dan judul sub-grup yang cocok membawa seluruh papannya', () => {
      expect(labels('creative')).toContain('Creative');
      expect(labels('papan')).toEqual([
        'Account & Service', 'AI Optimizer', 'Ads', 'Creative', 'KOL', 'Live Stream', 'Store Operation',
      ]);
      expect(labels('produksi')).toEqual([
        'Jadwal Produksi', ...CREATIVE_PERAN, 'Antrean SMO & Content Strategist', 'Leader Overview Dashboard',
      ]);
    });

    it('tidak peduli huruf besar-kecil dan spasi di ujung', () => {
      expect(labels('  KARYAWAN ')).toEqual(['Karyawan']);
    });

    it('kueri tanpa hasil mengembalikan daftar kosong, bukan seluruh menu', () => {
      expect(filterNav(sections, 'zzz-tidak-ada')).toEqual([]);
    });
  });
});


// ══════════════════════════════════════════════════════════════════════════
describe('accordion benar-benar melipat (regresi CSS, 2026-09-04)', () => {
  // Bug yang lolos 534 tes dan hanya ketahuan dari screenshot browser: panel
  // grup diberi `hidden`, tapi `.navGroupItems { display: flex }` (stylesheet
  // PENULIS) mengalahkan `[hidden] { display: none }` (stylesheet BAWAAN
  // BROWSER) — jadi setiap grup "tertutup" tetap memperlihatkan isinya walau
  // chevron-nya `▸` dan `aria-expanded="false"`.
  //
  // Tak ada DOM di test suite ini, jadi yang dikunci adalah SEBABNYA: selama
  // panelnya diberi `display` oleh sebuah kelas, kelas itu WAJIB punya
  // pasangan `[hidden]`-nya. Tes ini membaca CSS-nya sebagai teks — kasar,
  // tapi persis menutup lubang yang jebol.
  const css = readFileSync(
    fileURLToPath(new URL('../components/Shell.module.css', import.meta.url)),
    'utf8',
  );

  it('setiap panel yang bisa dilipat punya aturan [hidden] tandingannya', () => {
    for (const cls of ['navGroupItems', 'navSubItems']) {
      expect(css, `.${cls} memberi display lewat kelas, jadi butuh .${cls}[hidden]`)
        .toMatch(new RegExp(`\\.${cls}\\[hidden\\]`));
    }
  });

  it('aturan [hidden] itu menyetel display:none', () => {
    const blok = css.slice(css.indexOf('.navGroupItems[hidden]'));
    expect(blok.slice(0, blok.indexOf('}'))).toContain('display: none');
  });
});

// ---------------------------------------------------------------------------
// Gelombang C — Showcase Klien Terbaik: pengecualian PERTAMA terhadap Role
// Matrix Fase 0 §4 (C-1, keputusan pemilik 2026-09-07).
//
// Tes ini menyebut Sales EKSPLISIT (aturan rumah #6) supaya pelebaran diam-diam
// ke halaman klien yang lain memerahkan CI, bukan ditemukan manusia. Ia
// mencerminkan `packages/domain/src/showcase.ts` `canReadShowcase`.
// ---------------------------------------------------------------------------
describe('visibleNav — Showcase Klien Terbaik (C-1)', () => {
  it('Sales staff DAN Sales lead melihatnya — inilah pengecualiannya', () => {
    expect(hrefs(role('Sales', 'staff'))).toContain('/showcase');
    expect(hrefs(role('Sales', 'spv'))).toContain('/showcase');
  });

  it('seluruh tim Sales melihatnya (pemilik 2026-12-19): Lead Sales, Sales Admin, SPV divisi lain dengan Sales tambahan', () => {
    expect(hrefs(role('Sales', 'lead'))).toContain('/showcase');
    expect(hrefs(role('Sales', 'staff', { sales_admin: true }))).toContain('/showcase');
    expect(hrefs(role('Finance', 'staff', { sales_admin: true }))).toContain('/showcase');
    expect(hrefs(role('Creative', 'spv', { spv_divisi_tambahan: ['Sales'] }))).toContain('/showcase');
  });

  it('...dan pengecualian itu berhenti di SATU halaman: Sales tetap tak melihat halaman klien lain', () => {
    const seen = hrefs(role('Sales', 'staff'));
    for (const href of ['/health', '/portal/management', '/account', '/account/rekap']) {
      expect(seen, `pengecualian C-1 melebar ke ${href} — itu butuh keputusan pemilik baru`).not.toContain(href);
    }
    // `/clients` memang sudah terbuka untuk Sales sejak M4 (PIC penjualan);
    // disebut di sini supaya pembaca berikutnya tidak mengira ia bagian C-1.
    expect(seen).toContain('/clients');
  });

  it('Account (AM & lead), OD, dan Director melihatnya', () => {
    expect(hrefs(role('Account', 'staff'))).toContain('/showcase');
    expect(hrefs(role('Account', 'spv'))).toContain('/showcase');
    expect(hrefs(role('Sales', 'staff', { od: true }))).toContain('/showcase');
    expect(hrefs(role('Sales', 'staff', { director: true }))).toContain('/showcase');
  });

  it('divisi lain TIDAK — pengecualiannya untuk Sales, bukan untuk "bukan Account"', () => {
    for (const d of ['Creative', 'Ads', 'KOL', 'Live Stream', 'Finance', 'Marketing']) {
      expect(hrefs(role(d, 'staff')), `${d} tidak boleh melihat /showcase`).not.toContain('/showcase');
      expect(hrefs(role(d, 'spv')), `${d} lead tidak boleh melihat /showcase`).not.toContain('/showcase');
    }
  });
});

// ---------------------------------------------------------------------------
// Adopsi Sistem (pemilik 2026-09-10, Bagian 1) — dua angka yang HANYA nav.ts
// tahu, dan yang dilaporkan pelacak page-view.
// ---------------------------------------------------------------------------

describe('navFeatureOf / navTotalFor — penyedia angka cakupan fitur', () => {
  it('memilih entri menu yang PALING SPESIFIK, bukan yang pertama cocok', () => {
    // `/sales/kinerja` juga cocok dengan `/sales` lewat isActiveHref. Kalau
    // yang pertama menang, setiap kunjungan ke Kinerja Sales akan dilaporkan
    // sebagai kunjungan ke Sales Workspace — dan "Fitur Dibuka" jadi angka
    // yang mengukur hal lain.
    const r = role('Sales', 'spv');
    expect(navFeatureOf(r, '/sales/kinerja')).toBe('/sales/kinerja');
    expect(navFeatureOf(r, '/sales')).toBe('/sales');
  });

  it('rute dalam yang bukan entri menu -> null (bukan tebakan)', () => {
    // null berarti "rutenya memang bukan entri menu", jadi ia dihitung sebagai
    // page view tapi bukan sebagai fitur.
    expect(navFeatureOf(role('Sales', 'staff'), '/sales/PRSP-0001')).toBe('/sales');
    expect(navFeatureOf(role('Sales', 'staff'), '/rute-yang-tidak-ada')).toBeNull();
  });

  it('hanya melaporkan menu yang BOLEH dibuka peran itu', () => {
    // Seorang Creative yang entah bagaimana membuka /finance tidak boleh
    // membuatnya terhitung sebagai fitur miliknya — penyebutnya tidak memuat
    // menu itu, jadi pembilangnya juga tidak boleh.
    expect(navFeatureOf(role('Creative', 'staff'), '/finance')).toBeNull();
    expect(navFeatureOf(role('Finance', 'staff'), '/finance')).toBe('/finance');
  });

  it('penyebutnya = jumlah tautan yang terlihat, dan berbeda per peran', () => {
    const dir = withGrokFlag(() => navTotalFor(role('Sales', 'staff', { director: true })));
    const staf = navTotalFor(role('Creative', 'staff'));
    expect(dir).toBe(ALL_HREFS.length);
    expect(staf).toBeGreaterThan(0);
    expect(staf).toBeLessThan(dir);
  });

  it('peran null (auth belum termuat) memberi penyebut yang MENYESATKAN — karena itu pelacak menunggu', () => {
    // `visibleLinks(null)` mengembalikan item universal (yang tanpa gerbang),
    // jadi penyebutnya kecil tapi BUKAN nol — dan sebuah baris log dengan
    // penyebut itu akan melaporkan cakupan fitur yang menggelembung. Inilah
    // alasan `AdopsiTracker` menunggu `role` ada sebelum melapor; tes ini
    // merekam kenapa penjagaan itu perlu, bukan sekadar bahwa ia ada.
    const kosong = navTotalFor(null);
    expect(kosong).toBeGreaterThan(0);
    expect(kosong).toBeLessThan(navTotalFor(role('Creative', 'staff')));
    // Dan rute bergerbang tetap tidak pernah cocok tanpa peran.
    expect(navFeatureOf(null, '/sales')).toBeNull();
  });
});

describe('visibleNav — Adopsi Sistem', () => {
  it('OD, Director, dan lead divisi mana pun melihat menunya; staff tidak', () => {
    // Cermin `adopsi.canViewAdopsi` sesudah ketokan pemilik 2026-09-11
    // (`PR4-SIAPA-BOLEH-LIHAT`): lead divisi boleh, tapi hanya untuk DIVISINYA
    // — dan penyaringan barisnya ada di server, bukan di menu ini.
    expect(hrefs(role('Sales', 'staff', { od: true }))).toContain('/admin/adopsi');
    expect(hrefs(role('Sales', 'staff', { director: true }))).toContain('/admin/adopsi');
    expect(hrefs(role('Sales', 'spv'))).toContain('/admin/adopsi');
    expect(hrefs(role('HR', 'spv'))).toContain('/admin/adopsi');
    expect(hrefs(role('Finance', 'spv'))).toContain('/admin/adopsi');
    // Batas bawahnya tetap: staff tidak pernah, dan lead tanpa divisi ter-map
    // bukan lead divisi mana pun.
    expect(hrefs(role('Sales', 'staff'))).not.toContain('/admin/adopsi');
    expect(hrefs(role('', 'spv'))).not.toContain('/admin/adopsi');
  });
});
