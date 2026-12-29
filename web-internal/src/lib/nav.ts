/**
 * Sidebar navigation model + per-division visibility gates.
 *
 * Framework-free on purpose: `Sidebar.tsx` only renders what `visibleNav()`
 * returns, so the gate table is unit-testable per role (CLAUDE.md DoD
 * "permission tests per role").
 *
 * ## The gating rule
 *
 * A nav item is hidden ONLY when the server would deny that role outright. Two
 * failure modes are not symmetric:
 *
 * - hiding something reachable = a silent functional regression;
 * - showing something unreachable = mild noise the user sees and understands.
 *
 * So every gate below cites the server-side gate it mirrors, and anything whose
 * visibility is merely ROW-scoped (RLS) stays visible — an empty list is honest,
 * and a second copy of a row predicate in the UI could only drift from RLS.
 *
 * **The server remains the final authority.** This table trims the menu; it is
 * never the access check. Deep links keep working for roles that legitimately
 * reach a record through a notification (e.g. the SPV Account who must vote on a
 * `[Bermasalah]` transaction, M5-OA-5, without owning the Finance queue).
 */
import { canUseSkuScreener } from './skuscreener';
import { canManageLeadershipRolesUi } from './leadership-access';
import { canUseAdsScanner } from './adsscanner';
import { canUseGrokBot } from './grokbot';
import type { Role } from './types';

export interface NavItem {
  href: string;
  label: string;
  /**
   * Visibility gate. Absent = always visible (universal item, or a page whose
   * scope is row-level only). Each gate embeds its own OD/Director allowance
   * rather than relying on a blanket bypass, so items that are deliberately
   * NOT read-everywhere (Portal Tim) keep their exact current behaviour.
   */
  access?: (role: Role) => boolean;
}

/**
 * Sub-grup: satu tingkat lipatan DI DALAM sebuah seksi (Sidebar IA v3 §5.2 —
 * "max depth 2"). Dua sub-grup memakainya, keduanya di Delivery: `Papan Divisi`
 * dan (sejak IA v4) `Produksi Creative`. Sub-grup tidak boleh memuat sub-grup
 * lagi, karena `NavSubGroup.items` sengaja bertipe `NavItem[]`, bukan
 * `NavNode[]`. Kedalaman dibatasi oleh TIPE-nya, tak perlu dijaga lewat konvensi.
 */
export interface NavSubGroup {
  label: string;
  items: NavItem[];
}

/** Isi sebuah seksi: sebuah tautan, atau satu sub-grup yang bisa dilipat. */
export type NavNode = NavItem | NavSubGroup;

export interface NavSection {
  /** Judul seksi. Sejak IA v3 setiap seksi berjudul — tak ada lagi blok tanpa judul. */
  title: string;
  items: NavNode[];
}

// ---------------------------------------------------------------------------
// Division helpers
// ---------------------------------------------------------------------------

/** The canonical CDPS divisions (packages/domain: `*_DIVISION` constants). */
const SALES = 'Sales';
const MARKETING = 'Marketing';
const FINANCE = 'Finance';
const ACCOUNT = 'Account';
const CREATIVE = 'Creative';
const ADS = 'Ads';
const KOL = 'KOL';
const LIVE_STREAM = 'Live Stream';
// M16/M17 (DECISIONS.md 2026-08-28/2026-09-01): two later divisions, registered
// in `division_registry` / `packages/core/src/division.ts`. Neither has a
// bespoke board page yet (no /ai-optimizer or /store-ops, unlike the four
// above) — both reach their Brief queue through /tasks (division mode),
// mirroring how Account/Ops already work without a dedicated board.
const AI_OPTIMIZER = 'AI Optimizer';
const STORE_OPS = 'Store Operation';

/**
 * Case-insensitive division match. `/me` returns canonical capitalized
 * divisions, but the existing per-page gates (`marketing/page.tsx`,
 * `kol/page.tsx`) lowercase both sides because some HRIS role mappings arrive
 * lowercased — mirror that tolerance here rather than trusting the casing.
 */
function inDivision(role: Role, ...names: string[]): boolean {
  const d = (role.division ?? '').toLowerCase();
  return names.some((n) => n.toLowerCase() === d);
}

/** canReadAll — cross-division read (packages/core permission.canReadAll). */
function canReadAll(role: Role): boolean {
  return Boolean(role.director || role.od);
}

/** isLead — lead/SPV level of one division (packages/core permission.isLead). */
function isLead(role: Role, division: string): boolean {
  return role.level === 'spv' && inDivision(role, division);
}

/**
 * A workspace owned by one or more divisions: OD/Director (read everywhere)
 * plus any level of the owning divisions.
 */
function ownedBy(...divisions: string[]): (role: Role) => boolean {
  return (role) => canReadAll(role) || inDivision(role, ...divisions);
}

/**
 * A delivery workspace whose landing view is the division Brief queue.
 * Mirrors `account.listDivisionQueue` exactly: OD/Director, Account **lead**
 * (dispatch monitoring — decision Nerissa 2026-07-12), or staff/lead of that
 * division. An individual AM (Account staff) is denied there, so the menu is
 * hidden from them too.
 */
function divisionQueue(division: string): (role: Role) => boolean {
  return (role) => canReadAll(role) || isLead(role, ACCOUNT) || inDivision(role, division);
}

// ---------------------------------------------------------------------------
// The table. Every gate names the server gate it mirrors; every UNGATED item
// says why it is universal, so the next reader never has to re-derive it.
//
// Sidebar IA v4 (keputusan pemilik 2026-12-23, `docs/CDPS_Sidebar_IA_v4.md`):
// grup disusun menurut PEKERJAAN DIVISI. Yang berubah di v4 HANYA grup, urutan,
// dan dua pintu baru (Jadwal Produksi, Antrean SMO & Content Strategist) —
// TIDAK ADA satu pun gerbang `access` yang berubah. Setiap baris yang pindah
// grup membawa gerbangnya apa adanya.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// BERANDA — apa yang dilihat setiap orang begitu masuk.
// ---------------------------------------------------------------------------
const BERANDA: NavNode[] = [
  // Universal: dashboard sendiri.
  // `/demo-tasks` (M12 demo harness) sengaja di luar menu (permintaan pemilik,
  // Nerissa, 2026-09-02) — halaman & API-nya tetap bisa dibuka lewat link.
  { href: '/', label: 'Dashboard' },
  // M15-C1 Rule 9 — landing pribadi: task terbuka saya (urut risiko SLA) + skor
  // performa bulan berjalan. Scope: diri sendiri, jadi universal.
  { href: '/portal', label: 'Kinerja Saya' },
  // M11 My Tasks — pandangan kerja lintas-Klien (§10: "Staff lihat punya
  // sendiri"). Universal: tiap divisi punya task-nya sendiri. BEDA dari kartu
  // task di "Kinerja Saya": di sini ada filter divisi dan "Lihat Tugas Staff
  // Lain" untuk atasan (keputusan pemilik 2026-09-04 — IA v3 §4 mengira
  // keduanya duplikat; kodenya membuktikan tidak).
  { href: '/board/my-tasks', label: 'Tugas Saya' },
  // F-6 (feedback lapangan 2026-09-14) — riwayat aktivitas harian (meeting
  // klien/internal, training, webinar, input data) yang nyambung ke M14 Team
  // Performance. Universal: setiap orang mencatat aktivitasnya sendiri; lead/
  // SPV melihat divisinya lewat RLS, bukan lewat menu terpisah.
  { href: '/aktivitas', label: 'Aktivitas Harian' },
  // "Perlu Persetujuan Saya" — setiap antrean persetujuan digabung: Sales
  // negotiation, Renewal/Cross-Sell, Finance TCR, Lead Delete, Hold Service,
  // M12 Block, KOL escalation, Strategi review (keputusan pemilik 2026-08-31).
  // Tiap seksi adalah read yang sudah ter-scope sendiri (RLS atau `canApprove*`)
  // — menu ini tampil untuk tiap divisi yang punya minimal satu antrean;
  // halaman kosong untuk yang lain adalah jawaban jujur, sikap yang sama dengan
  // `/leads/delete-requests` (catatan kepala berkas ini).
  { href: '/persetujuan', label: 'Persetujuan', access: ownedBy(SALES, ACCOUNT, FINANCE, KOL) },
];

// ---------------------------------------------------------------------------
// SALES & MARKETING — Wave 1 stream A (M0 Sales + M1 Leads) + Wave 3 (M2, M3).
//
// Di v3 grup ini bernama "Akuisisi". v4 membubarkan grup "Katalog & Penawaran":
// Kalkulator Penawaran pulang ke sini (alat closing Sales), Master Service List
// pindah ke "Alat & Referensi". Dua menu KINERJA-nya (Kinerja Sales, Performa
// Marketing) pindah ke "Tim & Kinerja" — di sinilah Finance dulu melihat judul
// grup "Akuisisi" hanya untuk satu menu.
// ---------------------------------------------------------------------------
const SALES_MARKETING: NavNode[] = [
  // Gerbang server keras: `leads.canReadPool` (Sales level apa pun) +
  // `leads.leadListScope` (Marketing level apa pun, Sales lead). Divisi lain
  // dapat 403, bukan daftar kosong. Apakah Sales STAFF juga boleh menjangkau
  // Database (M1 §9.1 "sees own attempts only") adalah DECISIONS **O40** —
  // terbuka, sengaja tidak diputuskan di sini; Pool sendiri sudah cukup jadi
  // alasan menu ini untuk Sales.
  { href: '/leads', label: 'Leads', access: ownedBy(SALES, MARKETING) },
  // Registrasi Toko Baru Klien Existing (ACC pemilik 2026-12-26, spek OD):
  // terbuka untuk seluruh tim Sales lintas Sales PIC (+ Director & OD).
  { href: '/sales/klien-existing', label: 'Registrasi Toko Baru Klien Existing', access: ownedBy(SALES) },
  // M0 §9: workspace attempt adalah milik Sales.
  { href: '/sales', label: 'Sales Workspace', access: ownedBy(SALES) },
  // Alat closing M0 (pratinjau penawaran memberi makan form Closing).
  // Milik Sales per PERMISSIONS.md "M0 Sales".
  { href: '/sales/kalkulator', label: 'Kalkulator Penawaran', access: ownedBy(SALES) },
  // Mirror gerbang yang sudah ada di dalam marketing/page.tsx.
  { href: '/marketing', label: 'Campaign Marketing', access: ownedBy(MARKETING) },
];

// ---------------------------------------------------------------------------
// KLIEN — data klien: siapa kliennya, sehat atau tidak, dan pintu portalnya.
// Alat LAPORAN-nya (PDT, Master Deck) punya grup sendiri di bawah.
// ---------------------------------------------------------------------------
const KLIEN: NavNode[] = [
  // Wave 1 — stream B (M4/M5). M4: Sales PIC + anggota alokasi, AM yang
  // ditugaskan (Account), dan PIC Komisi/Pembayaran (Finance). Barisnya sendiri
  // ter-scope RLS (`clients_select`).
  { href: '/clients', label: 'Direktori Klien', access: ownedBy(SALES, ACCOUNT, FINANCE) },
  // M13 `health.canScope`: Account (level apa pun) + OD/Director. BEDA dari
  // "Pantauan Risiko Klien" di bawah: halaman ini punya aksi **Pemindaian Skor**
  // (trigger scan M13), bukan sekadar membaca snapshot (keputusan pemilik
  // 2026-09-04 — keduanya dipertahankan).
  { href: '/health', label: 'Client Health', access: ownedBy(ACCOUNT) },
  // M15-C1 Rule 11 — semua klien × Client Health terakhir (band, tren, komponen
  // penarik, AM). Read-only, urut At Risk dulu. Sengaja BUKAN read-everywhere
  // biasa: gerbangnya persis seperti yang dikirim `portal.go`.
  {
    href: '/portal/management',
    label: 'Pantauan Risiko Klien',
    access: (role) => Boolean(role.director || role.od),
  },
  // Gelombang C — Showcase Klien Terbaik. Gerbangnya mencerminkan
  // `domain/showcase.canReadShowcase`, dan ia adalah pengecualian PERTAMA yang
  // memberi divisi Sales akses ke data klien di luar `/clients`
  // (keputusan pemilik C-1, 2026-09-07 — pengecualian terhadap Role Matrix
  // Fase 0 §4). Ditulis `ownedBy(ACCOUNT, SALES)` dan BUKAN dengan
  // menambahkan SALES ke baris lain di grup ini: pengecualiannya berlaku
  // untuk SATU halaman, dan bentuk penulisannya harus membuat itu terlihat.
  {
    href: '/showcase',
    label: 'Showcase Klien Terbaik',
    // Pemilik 2026-12-19: seluruh tim Sales harus bisa melihat Showcase.
    // Sales Admin ikut eksplisit (peran berlapis), dan SPV dengan divisi
    // tambahan Account/Sales juga — cermin `showcase.canReadShowcase`.
    access: (role) =>
      ownedBy(ACCOUNT, SALES)(role)
      || Boolean(role.sales_admin)
      || (role.level === 'spv'
        && (role.spv_divisi_tambahan ?? []).some((d) =>
          [ACCOUNT, SALES].some((n) => n.toLowerCase() === d.toLowerCase()))),
  },
  // M15-C2: menyediakan kontak Client Portal. Otoritas yang sama dengan
  // mengelola kontaknya sendiri (canManageOneClientContact) — Account
  // lead/Director untuk Klien mana pun, Account staff (AM) untuk miliknya —
  // plus OD read-only, mencerminkan pembagian yang sama dengan vendor-accounts.
  // v4: PINDAH dari "Admin". Ini pekerjaan AM atas kliennya, bukan pengaturan
  // sistem; di Admin ia membuat setiap AM melihat judul grup Admin.
  {
    href: '/admin/client-contacts',
    label: 'Akses Portal Klien',
    access: (role) => Boolean(role.director || role.od || role.division === 'Account'),
  },
];

// ---------------------------------------------------------------------------
// LAPORAN KLIEN — grup BARU di v4: data toko masuk, laporan dan deck keluar.
//
// Dipisah dari "Klien" karena pemakainya berbeda: divisi Ads memegang ketiga
// menu ini tanpa memegang Direktori Klien, dan di v3 ia melihat judul grup
// "Klien" untuk halaman yang sebenarnya alat laporan.
// ---------------------------------------------------------------------------
const LAPORAN_KLIEN: NavNode[] = [
  // G1-09 sub-langkah 3 — halaman upload batch PDT (Flow A langkah 2-6).
  // Gerbang baris sesungguhnya (`canUploadBatch`: AM pemilik toko, atau
  // lead/Director Account) ada di server; menu memakai `ownedBy(ACCOUNT)`,
  // pola SAMA "Laporan PDT" di bawah (AM pemilik adalah pemakai utama).
  // Sales TIDAK melihat menu ini (PDT-SALES-BACA hanya membuka Laporan).
  { href: '/account/pdt/upload', label: 'Upload Data Toko (PDT)', access: ownedBy(ACCOUNT, ADS) },
  // G2-01 — laporan PDT (Pusat Data Toko) per toko klien (Flow B langkah 1,
  // PDT-21 Rule 21). Gerbang baris sesungguhnya (`canKirimLaporan`: AM pemilik
  // toko, atau lead/Director Account) ada di server; menu ini memakai
  // `ownedBy(ACCOUNT)` — pola sama `/health` — karena memangkas lebih
  // sempit akan menyembunyikan halaman dari AM yang justru pemiliknya
  // (kepala berkas ini: "hiding something reachable = a silent regression").
  // PDT-ADS-BANTU-AM (keputusan pemilik 2026-10-01): divisi Ads ikut melihat
  // dua menu PDT supaya bisa membantu AM mengunggah data dan menyunting
  // laporan. Sejak PDT-ADS-SEMUA-KLIEN (2026-10-19) untuk SELURUH klien, sama
  // dengan Lead Account (arm Ads `clients_select`); Terbitkan/Cabut tetap
  // AM/Lead Account.
  // PDT-SALES-BACA (permintaan Cena/Sales, disetujui pemilik 2026-11-19):
  // Sales ikut melihat menu ini, READ-ONLY dan hanya untuk klien yang ia
  // pegang sebagai Sales PIC. Gerbang barisnya `pdt.canBacaLaporanPdt` di
  // server + arm RLS Sales PIC (migrasi 20261228010000); halaman menyembunyikan
  // Kirim/Terbitkan/Edit Narasi/Upload untuk Sales. Menu Upload di atas TETAP
  // tertutup bagi Sales.
  { href: '/account/pdt/laporan', label: 'Laporan PDT', access: ownedBy(ACCOUNT, ADS, SALES) },
  // M23 Master Deck AM — deck Onboarding / Weekly / Monthly per toko. Cermin
  // `masterdeck.canBacaMasterDeck` = pembaca Laporan PDT (Account, Ads, Sales
  // PIC read-only) ∪ OD/Director; baris sesungguhnya disaring server + RLS.
  { href: '/account/master-deck', label: 'Master Deck AM', access: ownedBy(ACCOUNT, ADS, SALES) },
  // Monitoring Laporan Klien (2026-12-29) — rekap baca-saja lintas toko. Cermin
  // `monitoringLaporan.bolehPantau`, turunan predikat Master Deck AM; server
  // menyaring baris: Lead Account = klien timnya, staf Ads = toko yang ditugaskan.
  { href: '/account/monitoring-laporan', label: 'Monitoring Laporan Klien', access: ownedBy(ACCOUNT, ADS, SALES) },
];

// ---------------------------------------------------------------------------
// DELIVERY — Wave 2 (M6, M12, M7, M8, M9, M10) + pekerjaan Account atas
// order masuk (Bridge MSDPS, Product Exchange).
// ---------------------------------------------------------------------------

/**
 * Papan Divisi — sub-grup (kedalaman 2): tujuh papan, satu per divisi delivery.
 *
 * IA v3 §5.6 "auto-scope": eksekutor kanal hanya melihat papan divisinya
 * sendiri, sementara SPV Account/Direktur melihat ketujuhnya. Itu **bukan
 * aturan baru** — ia jatuh langsung dari `divisionQueue` yang sudah
 * mencerminkan `account.listDivisionQueue`. Keanggotaan divisi datang dari
 * Role Mapping (`role.division`), tidak pernah dari daftar hardcoded.
 *
 * v4: sub-grup yang hanya menyisakan SATU papan untuk sebuah peran dirender
 * sebagai tautan biasa (lihat `visibleNav`) — staff KOL langsung melihat "KOL"
 * di grup Delivery, tanpa lipatan "Papan Divisi" berisi satu baris.
 */
const PAPAN_DIVISI: NavSubGroup = {
  label: 'Papan Divisi',
  items: [
    // M6: workspace AM. Account staff masuk lewat Strategi mereka sendiri
    // (`account.listStrategies` punya arm AM), Account lead lewat antrean
    // Intake yang belum ditugaskan (`account.canReadIntake`).
    { href: '/account', label: 'Account & Service', access: ownedBy(ACCOUNT) },
    // AI Optimizer (M17, DECISIONS.md 2026-09-01): gerbang baca yang sama
    // dengan papan di bawah, tapi belum punya halaman papan sendiri — ia
    // mendarat di antrean Task Execution generik, sudah terfilter lewat
    // `?division=`. Tukar href-nya kalau halaman khusus dibangun.
    { href: '/tasks?division=AI+Optimizer', label: 'AI Optimizer', access: divisionQueue(AI_OPTIMIZER) },
    // Papan antrean Brief yang punya halaman sendiri — lihat divisionQueue().
    { href: '/ads', label: 'Ads', access: divisionQueue(ADS) },
    { href: '/creative', label: 'Creative', access: divisionQueue(CREATIVE) },
    { href: '/kol', label: 'KOL', access: divisionQueue(KOL) },
    { href: '/livestream', label: 'Live Stream', access: divisionQueue(LIVE_STREAM) },
    // M18 — Store Operation dapat papannya sendiri: unit kerjanya adalah baris
    // SKU, dan antrean generik `/tasks` tidak punya tempat untuk itu (satu
    // Brief "optimasi 7 SKU" terbaca sebagai satu baris atom).
    { href: '/store-ops', label: 'Store Operation', access: divisionQueue(STORE_OPS) },
  ],
};

/**
 * Produksi Creative — sub-grup KEDUA (v4). Menu kerja di dalam divisi Creative:
 * jadwal, tiga halaman peran, antrean SMO & Content Strategist, dan overview
 * Leader. Di v3 empat di antaranya menumpang di "Papan Divisi", sehingga
 * sub-grup itu memuat sebelas baris dan tujuh papannya tidak lagi terbaca
 * sebagai tujuh papan.
 */
const PRODUKSI_CREATIVE: NavSubGroup = {
  label: 'Produksi Creative',
  items: [
    // M19 Creative Daily Ops — jadwal harian per studio. PINTU BARU di v4
    // (keputusan pemilik 2026-12-23): halamannya sudah ada sejak M19 tapi hanya
    // terjangkau lewat tombol di `/creative`. Cermin `dailyops.canReadSchedule`:
    // read-all, SPV Creative, atau orang divisi Creative. SPV ACCOUNT TIDAK
    // termasuk (beda dari papan `/creative`, yang memakai `divisionQueue`) —
    // server menjawab `MSG_BACA_JADWAL_FORBIDDEN` untuknya.
    { href: '/creative/schedule', label: 'Jadwal Produksi', access: ownedBy(CREATIVE) },
    // PR-B (OD 20 Nov 2026) — menu kerja per peran Creative. Peran (SMO /
    // Content Strategist / Content Creator) adalah data runtime
    // (`creative_peran_pic`), bukan role JWT, jadi menu dibuka untuk seluruh
    // papan Creative; isi tiap halaman di-scope server (listTahapTugas).
    // Menampilkan HANYA menu peran milik orangnya butuh `/me` mengirim peran
    // itu — tahap dua, belum dikerjakan (IA v4 §6).
    { href: '/creative/content-strategist', label: 'Content Strategist', access: divisionQueue(CREATIVE) },
    { href: '/creative/videographer', label: 'Videographer / Content Creator', access: divisionQueue(CREATIVE) },
    { href: '/creative/smo', label: 'Social Media Officer', access: divisionQueue(CREATIVE) },
    // M19 antrean SMO & Content Strategist (mesin #34). PINTU BARU di v4, sama
    // seperti Jadwal Produksi di atas. Cermin `scs.canReadQueue` — predikatnya
    // identik dengan `dailyops.canReadSchedule`, jadi SPV Account juga tidak.
    { href: '/creative/scs', label: 'Antrean SMO & Content Strategist', access: ownedBy(CREATIVE) },
    // Cermin `creativeTahap.canSeeOverview`: OD/Director, Leader Creative, Account lead.
    { href: '/creative/overview', label: 'Leader Overview Dashboard', access: (role) => canReadAll(role) || isLead(role, CREATIVE) || isLead(role, ACCOUNT) },
  ],
};

const DELIVERY: NavNode[] = [
  // M12: `/my-tasks` ber-scope diri sendiri, dan Task PIC adalah staff divisi
  // eksekusi (`account.ALLOWED_DIVISIONS` = `division.kuotaSatuanNames()`, yang
  // bertambah AI Optimizer di M17); AM melihat task klien yang ia pegang
  // (`task.canViewTask`, yang tidak punya allowlist divisi sama sekali).
  // Store Operation belum punya katalog kuota task (LT-2 terbuka) tapi Brief-nya
  // tetap mengalir lewat mesin brief_task yang sama dan antreannya sudah
  // terjangkau di sini (`DIVISI_KERJA`, lib/divisions.ts) — disertakan dengan
  // alasan "menyembunyikan yang terjangkau = regresi" yang sama.
  // Sales/Marketing/Finance tidak pernah jadi pemilik task.
  {
    href: '/tasks',
    label: 'Task Execution',
    access: ownedBy(ACCOUNT, CREATIVE, ADS, KOL, LIVE_STREAM, AI_OPTIMIZER, STORE_OPS),
  },
  // M6D Rekap Hasil Mingguan: worklist mingguan AM. Bisa dibaca Account (level
  // apa pun) + OD/Director (`recap.canReadRecap`). Lead divisi eksekusi yang
  // menyentuh klien minggu itu juga menjangkau rekapnya (arm baca lead-divisi
  // RLS D-09 + RM-D6 `canWriteDivisiNote`) supaya bisa mengisi catatan divisinya
  // tanpa menunggu deep-link notifikasi. Scope baris tetap urusan server.
  {
    href: '/account/rekap',
    label: 'Rekap Mingguan',
    access: (role) =>
      ownedBy(ACCOUNT)(role) ||
      isLead(role, CREATIVE) ||
      isLead(role, ADS) ||
      isLead(role, KOL) ||
      isLead(role, LIVE_STREAM) ||
      // AI Optimizer bergabung ke mesin catatan-divisi RM-D6 di M17
      // (CHECK `wrr_divisi`/`wrr_catatan_divisi`, migrasi 20260831060000).
      // Store Operation TETAP di luar CHECK itu (belum ada kuota task, LT-2
      // masih terbuka) jadi ia tidak dapat gerbang ini.
      isLead(role, AI_OPTIMIZER),
  },
  // Bridge MSDPS→CDPS Fase 1 — inbox order eksternal dari MEAGO!/MCN MEA.
  // Gerbang D10 (dibaca ulang, lihat DECISIONS.md 2026-09-10): lead Account
  // ATAU Director — sama persis `bridge.canDecideOrder`. OD melihat lewat
  // `canReadAll` (read-only everywhere, Fase 0 §4) tapi tidak bisa
  // Accept/Reject — itu digerbang lagi di halamannya sendiri.
  // v4: PINDAH dari "Keuangan". Inbox ini adalah pintu masuk order ke delivery
  // dan dikerjakan SPV Account; Finance tidak pernah melihatnya.
  { href: '/bridge/inbox', label: 'Bridge MSDPS (MEAGO!)', access: (role) => canReadAll(role) || isLead(role, ACCOUNT) },
  // M3-B — halaman Kandidat PX. AM (divisi Account, staff maupun lead) melihat
  // kliennya sendiri; Director menembus lintas-divisi. Cermin scope
  // `productexchange.listKandidat` (AM=miliknya, Lead Account/Director=semua) —
  // OD SENGAJA tidak di sini (beda dari `/px/katalog` di bawah): halaman ini
  // adalah alat kerja AM (konfirmasi kategori), bukan bacaan lintas-divisi.
  // v4: PINDAH dari "Admin" bersama Katalog PX — keduanya pekerjaan Account.
  {
    href: '/px/kandidat',
    label: 'Kandidat PX',
    access: (role) => Boolean(role.director) || role.division === 'Account',
  },
  // M3-B — Katalog PX + laporan kreator_kosong. Lead Account/Director/OD saja
  // (`productexchange.canLihatKatalogPx`) — AM staff TIDAK melihat halaman
  // ini (beda dari `/px/kandidat` di atas): katalog adalah bacaan agregat
  // lintas klien, bukan alat kerja per-klien.
  {
    href: '/px/katalog',
    label: 'Katalog PX',
    access: (role) => Boolean(role.director || role.od) || (role.level === 'spv' && role.division === 'Account'),
  },
  PAPAN_DIVISI,
  PRODUKSI_CREATIVE,
  // ANCHOR-NAV-DELIVERY (F-1/F-7) — titik sisip entri nav Jalur B (Delivery:
  // Creative/Ads/KOL/tasks). Tambahkan DI SINI; anchor Jalur A ada di ujung
  // `KEUANGAN` di bawah, hunk terpisah, supaya dua jalur paralel tidak pernah
  // menyunting baris yang sama di berkas kecil ini. Setiap entri baru wajib
  // punya barisnya sendiri di `nav.test.ts` — halaman yang bisa dijangkau tapi
  // tak punya entri nav adalah halaman yang tidak ada bagi penggunanya.
];

// ---------------------------------------------------------------------------
// KEUANGAN — Wave 1 stream B (M5). Sejak v4 isinya HANYA pekerjaan Finance:
// Bridge MSDPS pindah ke Delivery, Peta Layanan Kontrak ke Alat & Referensi.
// ---------------------------------------------------------------------------
const KEUANGAN: NavNode[] = [
  // M5 §8.1: hanya Finance yang menetapkan Payment Status otoritatif, dan
  // catatan pra-verifikasi "visible to Finance only".
  { href: '/finance', label: 'Finance', access: ownedBy(FINANCE) },
  // Refund layanan (Yulianti 2026-12-06, keputusan 2026-12-11): pengajuan dari
  // tombol Refund / Ajukan Refund di Delivery Klien. Gerbang = `refund.
  // canViewRefundQueue` (Finance semua level + OD/Director).
  { href: '/finance/refund', label: 'Antrean Refund', access: ownedBy(FINANCE) },
  { href: '/finance/reminders', label: 'Reminder Pembayaran', access: ownedBy(FINANCE) },
  // Rekap selisih pembayaran yang tidak ditagih ulang (Syifa, 2026-12-01).
  // Gerbang sama dengan antrean Finance (`finance.canReadFinanceQueue`).
  { href: '/finance/selisih-pembayaran', label: 'Rekap Selisih Pembayaran', access: ownedBy(FINANCE) },
  // D-3 tutup buku. Gerbangnya SENGAJA lebih sempit dari `ownedBy(FINANCE)`:
  // RLS `book_periods` hanya membuka bacaan untuk read-all atau LEAD, jadi
  // staf Finance yang melihat menunya akan mendarat di halaman kosong — menu
  // yang menjanjikan sesuatu yang tidak ada lebih buruk daripada tidak ada
  // menu. Wewenang MENULIS lebih sempit lagi lagi (lead Finance ATAU Director
  // untuk menutup, Director saja untuk membuka) dan ditegakkan di DB.
  {
    href: '/finance/tutup-buku',
    label: 'Tutup Buku',
    access: (role) => canReadAll(role) || isLead(role, FINANCE),
  },
  // ANCHOR-NAV-KEUANGAN (F-1/F-7) — titik sisip entri nav Jalur A (Uang &
  // Klien: finance/permintaan/contracts/sales, termasuk antrean Permintaan
  // Finance A-2). Anchor Jalur B ada di ujung `DELIVERY` di atas. Aturan yang
  // sama: satu baris `nav.test.ts` per entri baru.
];

// ---------------------------------------------------------------------------
// TIM & KINERJA — Wave 3 (M14, M15-C1) + semua menu "bagaimana tim saya".
//
// Di v3 grup ini bernama "Tim". v4 mengumpulkan ke sini menu kinerja yang dulu
// tersebar (Kinerja Sales, Performa Marketing dari "Akuisisi") dan dua menu
// atasan yang dulu membuat setiap Lead/SPV melihat grup "Admin" untuk satu-dua
// baris (Tim Lead, Adopsi Sistem). "Kinerja Saya" SENGAJA tinggal di Beranda:
// ia halaman kedua yang paling sering dibuka semua orang, dan memindahkannya ke
// grup yang terlipat menambah satu klik untuk seluruh perusahaan.
// ---------------------------------------------------------------------------
const TIM_KINERJA: NavNode[] = [
  // Penugasan Internal — atasan menugaskan anggota timnya, di luar rantai
  // Klien→Service→Brief. TANPA GERBANG dengan sengaja: setiap karyawan di setiap
  // divisi bisa diberi satu, dan scope bacanya murni per-baris (sendiri / divisi
  // sendiri / semua), ditegakkan `internal_tasks_select` + gerbang domain.
  // Memangkasnya per divisi justru menyembunyikannya dari orang-orang (Finance,
  // Sales, Marketing) yang M12 tak punya tempat untuknya — alasan halaman ini
  // ada. Form pembuatannya di dalam bergerbang peran; halamannya tidak.
  { href: '/penugasan', label: 'Penugasan Internal' },
  // M15-C1 Rule 10 — landing SPV/Lead: rollup skor divisi, daftar klien divisi,
  // antrean block-request. Gerbangnya mirror `portal.go` dan sengaja BUKAN
  // read-everywhere: Director + lead divisi, jadi OD berlapis tidak dapat.
  // + SEMUA Sales (keputusan 2026-11-27 `sales-pic-delivery-klien-baca`): Sales
  // staff hanya mendapat board Progres Layanan klien yang ia closing (server
  // memfilter `sales_pic_id`), bukan rollup skor tim.
  {
    href: '/portal/team',
    label: 'Kinerja Divisi',
    // 2026-12-15: SPV (rollup se-divisi) dan Lead (rollup timnya, disempitkan RLS).
    access: (role) => Boolean(role.director) || role.level === 'spv' || role.level === 'lead' || role.division === 'Sales',
  },
  // M14: setiap staff melihat skornya sendiri dengan rincian penuh. Universal.
  // BEDA dari "Kinerja Divisi" di atas: halaman ini universal (bukan hanya lead)
  // dan memuat halaman Konfigurasi bobot (keputusan pemilik 2026-09-04 —
  // keduanya dipertahankan).
  { href: '/performance', label: 'Team Performance' },
  // Kinerja Sales (M0 §7.1): dashboard closing rate/deal cycle/OKR. `ownedBy`
  // sudah mencakup OD/Director; scope per-baris (staff = sendiri, lead/SPV =
  // divisi) tugas `salesperf.scopeFor`, bukan tugas menu.
  //
  // FINANCE ikut sejak 2026-09-10 (permintaan pemilik, PR-3): halaman ini
  // memuat tab **Laporan Penjualan** yang gerbangnya `canViewSalesReport`, dan
  // Finance ada di dalamnya. Tab lain di halaman itu tetap 403 untuk Finance
  // dan memang tidak dirender untuknya — menyembunyikan seluruh menunya justru
  // membuat satu-satunya laporan yang diminta pemilik tak bisa dijangkau.
  { href: '/sales/kinerja', label: 'Kinerja Sales', access: ownedBy(SALES, FINANCE) },
  { href: '/marketing/performance', label: 'Performa Marketing', access: ownedBy(MARKETING) },
  // Tim Lead (keputusan 2026-12-15, 2026-12-26): Direktur, OD, HR & SPV sedivisi
  // mengatur anggota tim; Lead melihat timnya sendiri. Server menggerbang.
  // v4: PINDAH dari "Admin" — ini menu atasan atas timnya, bukan pengaturan
  // sistem. Alamatnya tetap `/admin/tim-lead`.
  {
    href: '/admin/tim-lead',
    label: 'Tim Lead',
    access: (role) =>
      canManageLeadershipRolesUi(role) || role.level === 'spv' || role.level === 'lead',
  },
  // Adopsi Sistem (pemilik 2026-09-10): jam pemakaian, sesi, page view, dan
  // cakupan fitur per anggota per bulan. Cermin `adopsi.canViewAdopsi` —
  // OD/Director seluruh agensi, lead divisi HANYA divisinya (ketokan pemilik
  // 2026-09-11, `PR4-SIAPA-BOLEH-LIHAT`). Menu ini cuma memutuskan apakah
  // pintunya terlihat; penyaringan barisnya ada di server (`adopsiScopeFor`),
  // dan itulah satu-satunya tempat cakupan diputuskan.
  // v4: PINDAH dari "Admin", alasan yang sama dengan Tim Lead di atas.
  {
    href: '/admin/adopsi',
    label: 'Adopsi Sistem',
    access: (role) => Boolean(role.director || role.od) || (role.level === 'spv' && role.division !== ''),
  },
];

// ---------------------------------------------------------------------------
// ALAT & REFERENSI — alat bantu kerja dan bahan rujukan.
//
// Riwayat nama: "Alat Bantu AM" → "MEA AI Tools" (permintaan pemilik
// 2026-09-04) → "Alat & Referensi" (keputusan pemilik 2026-12-23, IA v4). Nama
// lama tidak lagi cocok dengan isinya begitu dua bahan rujukan masuk: Master
// Service List dan Peta Layanan Kontrak bukan alat AI.
//
// Grup ini dulu berisi DUA alat HTML self-contained yang di-embed lewat iframe
// (`/tools/[slug]`): "AM - baseline riset" (MEA Video Factory) dan "AM Co-Pilot"
// (MEA AM Cockpit). Keduanya **dipensiunkan** 2026-09-21 (`docs/DECISIONS.md`
// "PENSIUN-AMTOOLS") berikut registry `embedded-tools.ts`, halaman
// `/tools/[slug]`, dan asetnya di `public/tools/`. Jangan menghidupkannya lagi
// tanpa ketokan baru — pensiunnya disengaja, bukan kelalaian.
//
// ⚠️ Aturan "setiap baris di grup ini WAJIB bergerbang" dari v3 SUDAH TIDAK
// BERLAKU: Master Service List universal, jadi judul grup ini memang tampil
// untuk semua orang. Itu disengaja — tujuannya justru memberi MSL rumah yang
// tidak menjadi grup-satu-menu di sidebar setiap divisi.
// ---------------------------------------------------------------------------
const ALAT_REFERENSI: NavNode[] = [
  // Baca MSL terbuka untuk aktor terautentikasi mana pun; hanya menyunting yang
  // bergerbang (`msl.canEditMasterServices`). v4: PINDAH dari grup "Katalog &
  // Penawaran" yang dibubarkan.
  { href: '/master-services', label: 'Master Service List' },
  // Draft Kontrak (SPK) Otomatis: laporan peta nama jasa → paket (follow-up 3,
  // 16 Des 2026) — READ-ONLY untuk semua (`kontrak.canBacaKatalog`); peta diisi
  // migrasi seed. Sales & Finance melihat nama jasa mana yang perlu pilih paket manual.
  // v4: PINDAH dari "Keuangan". Dibaca Sales DAN Finance, jadi di grup milik
  // salah satunya ia selalu jadi menu tunggal bagi yang lain.
  {
    href: '/kontrak/peta',
    label: 'Peta Layanan Kontrak',
    access: (role) => canReadAll(role) || !!role.sales_admin || ownedBy(SALES, FINANCE)(role),
  },
  // M21 Tugas Grok Bot (docs/decisions/2026-11-09-tugas-grok-bot.md). Bergerbang
  // `canUseGrokBot` — mati selama NEXT_PUBLIC_GROKBOT_ENABLED != '1'.
  { href: '/grok-bot', label: 'Tugas Grok Bot', access: canUseGrokBot },
  // Dua alat Ads, dipindah ke grup ini dari Delivery atas permintaan pemilik
  // 2026-09-06 (DECISIONS.md): pemilik mengelompokkan menurut CARA PAKAI, bukan
  // cara bangun — bagi penggunanya ini "alat bantu", bukan papan kerja.
  //
  // Predikatnya dicocokkan SECARA REFERENSI oleh `nav.test.ts` —
  // `canUseSkuScreener`/`canUseAdsScanner` adalah predikat yang sama yang
  // dipakai halamannya sendiri, bukan salinan.
  //
  // Href TIDAK berubah (`/ads/screening`, `/ads/scanner`): tautan sudah beredar
  // dan tes anti-regresi memakukannya.
  //
  // Dua baris terpisah dengan sengaja: keduanya menjawab pertanyaan berbeda di
  // titik funnel yang berbeda (SKU mana yang layak diiklankan sama sekali vs
  // bagaimana performa budget yang sudah dibelanjakan minggu ini), membaca
  // export yang berbeda, dan menyimpan ke tabel yang berbeda.
  { href: '/ads/screening', label: 'Shopee Screening SKU', access: canUseSkuScreener },
  { href: '/ads/scanner', label: 'TikTok Ads Scanner', access: canUseAdsScanner },
];

// ---------------------------------------------------------------------------
// ADMIN — pengaturan sistem dan kalibrasi. Sejak v4 tidak ada lagi alat kerja
// harian di sini, jadi grup ini hanya terlihat oleh HR, SPV Account, OD dan
// Director.
// ---------------------------------------------------------------------------
/**
 * Divisi CDPS yang memikul pekerjaan roster karyawan (mutasi, tambah karyawan,
 * resign, reset password sementara). Cermin `permission.HR_DIVISION` /
 * `permission.canManageHr` — bukan aturan baru, dan bukan nilai kedua: kalau
 * konstanta di sana berubah, baris ini ikut.
 *
 * Sejak 2026-09-14 cakupannya SELURUH orang divisi HR, bukan Lead-nya saja.
 */
const HR = 'HR';

const ADMIN: NavNode[] = [
  // Director/OD membaca; orang divisi HR juga, karena merekalah yang MENULIS
  // mutasi & resign (`admin.canManageEmployeeAssignment`, DECISIONS 2026-08-10 +
  // ketokan resign 2026-09-10 + pelebaran ke staff HR 2026-09-14).
  // Sebelumnya gerbang ini `director || od` saja,
  // sementara halamannya sudah menghitung `canMutate` dengan lengan HR —
  // artinya seorang Lead HR lolos gerbang server tapi tidak pernah melihat
  // menunya. Itu persis "hiding something reachable = a silent functional
  // regression" di kepala berkas ini.
  {
    href: '/admin/employees',
    label: 'Karyawan',
    access: (role) => Boolean(role.director || role.od) || role.division === HR,
  },
  {
    href: '/admin/role-mappings',
    label: 'Role Mapping',
    // 2026-12-26: HR juga membuka halaman ini untuk mengelola Layered Role
    // SPV/Lead per karyawan. Pemetaan jabatan global tetap khusus Direktur.
    access: (role) => canManageLeadershipRolesUi(role),
  },
  // Kalender hari libur di balik setiap hitungan "hari kerja" (SLA Kelola Klien).
  // Gerbang yang sama dengan sisa bidang admin: Director menulis, OD membaca.
  {
    href: '/admin/hari-libur',
    label: 'Hari Libur',
    access: (role) => Boolean(role.director || role.od),
  },
  // Template pertanyaan Interview per jenis jasa (2026-11-19). Tulis = Head of
  // Account / Director (`interviewTemplate.canManageTemplate`); OD membaca.
  // Server juga mengizinkan staf Account membaca (form interview butuh itu),
  // tapi pintu ADMIN-nya hanya untuk yang mengelola + OD.
  {
    href: '/admin/interview-template',
    label: 'Template Pertanyaan Interview',
    access: (role) => Boolean(role.director || role.od) || (role.level === 'spv' && role.division === 'Account'),
  },
  // Tindak lanjut LT-61: menyediakan login vendor sendiri. Otoritas yang sama
  // dengan vendor.canManageVendor (Account lead / Director) — yang mengelola
  // catatan vendor mengelola apakah ia bisa login — plus OD read-only.
  {
    href: '/admin/vendor-accounts',
    label: 'Akun Vendor',
    access: (role) =>
      Boolean(role.director || role.od || (role.level === 'spv' && role.division === 'Account')),
  },
  // PX-M2a — kalibrasi kelayakan SKU Product Exchange. Director-only untuk
  // MEMBACA dan MENULIS (`productexchange.canKelolaPolicy`), preseden
  // `adsscanner_benchmark` — BUKAN pola OD-baca/Director-tulis di atas: nilai
  // ini langsung menggerakkan gerbang uang Product Exchange M3.
  {
    href: '/px/eligibility-policy',
    label: 'Kebijakan Kelayakan SKU',
    access: (role) => Boolean(role.director),
  },
  // G2-02 — kalibrasi `pdt_benchmark` TikTok (PDT-21 Rule 25). Director-only,
  // preseden HURUF PER HURUF baris di atas: kalibrasi ini menggerakkan skor
  // performa klien yang dikirim ke klien, bukan bidang admin biasa.
  {
    href: '/pdt/benchmark',
    label: 'Benchmark Skor PDT',
    access: (role) => Boolean(role.director),
  },
];

/**
 * Model navigasi penuh, sebelum penyaringan peran — Sidebar IA v4 §2:
 * sembilan grup, semuanya berjudul.
 *
 * `Notifikasi`, `Ganti Password` dan `Keluar` sengaja TIDAK di sini: ketiganya
 * pindah ke header (IA v3 §2 "Avatar menu"), dan `Header.tsx` sudah memuatnya.
 */
export const NAV_SECTIONS: NavSection[] = [
  { title: 'Beranda', items: BERANDA },
  { title: 'Sales & Marketing', items: SALES_MARKETING },
  { title: 'Klien', items: KLIEN },
  { title: 'Laporan Klien', items: LAPORAN_KLIEN },
  { title: 'Delivery', items: DELIVERY },
  { title: 'Keuangan', items: KEUANGAN },
  { title: 'Tim & Kinerja', items: TIM_KINERJA },
  { title: 'Alat & Referensi', items: ALAT_REFERENSI },
  { title: 'Admin', items: ADMIN },
];

/** True untuk sub-grup (kedalaman 2), false untuk tautan biasa. */
export function isSubGroup(node: NavNode): node is NavSubGroup {
  return (node as NavSubGroup).items !== undefined;
}

/**
 * canAccess menyelesaikan satu simpul untuk satu peran. Peran `null` (`/me`
 * masih di jalan) hanya melihat item tanpa gerbang, jadi tak ada menu bergerbang
 * yang berkedip sebelum perannya mendarat.
 */
export function canAccess(role: Role | null, item: NavItem): boolean {
  if (!item.access) {
    return true;
  }
  if (!role) {
    return false;
  }
  return item.access(role);
}

/**
 * visibleNav mengembalikan seksi yang boleh dilihat peran ini, membuang item
 * yang bergerbang keluar, sub-grup yang jadi kosong, dan seksi yang tak
 * menyisakan apa pun (jadi tak ada judul kosong yang ter-render).
 *
 * IA v4: sub-grup yang hanya menyisakan SATU tautan untuk peran ini diratakan
 * menjadi tautan biasa. Lipatan "Papan Divisi" berisi satu papan adalah satu
 * klik tambahan tanpa isi — staff KOL cukup melihat "KOL". Yang melihat dua
 * papan atau lebih (SPV Account, OD, Director) tetap mendapat sub-grupnya.
 */
export function visibleNav(role: Role | null): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    title: section.title,
    items: section.items
      .map((node): NavNode | null => {
        if (!isSubGroup(node)) return canAccess(role, node) ? node : null;
        const items = node.items.filter((item) => canAccess(role, item));
        if (items.length === 0) return null;
        return items.length === 1 ? items[0] : { ...node, items };
      })
      .filter((node): node is NavNode => node !== null),
  })).filter((section) => section.items.length > 0);
}

/** Semua tautan yang terlihat peran ini, sub-grup diratakan. Dipakai pencarian & tes. */
export function visibleLinks(role: Role | null): NavItem[] {
  return visibleNav(role).flatMap((s) => s.items.flatMap((n) => (isSubGroup(n) ? n.items : [n])));
}

// ---------------------------------------------------------------------------
// Perilaku rail (Sidebar IA v3 §5) — bagian MURNI-nya tinggal di sini.
//
// `Sidebar.tsx` sengaja tetap jadi renderer tipis: pertanyaan "grup mana yang
// terbuka" dan "apa yang tersisa saat dicari" adalah logika biasa, dan menaruhnya
// di sini membuatnya bisa dites tanpa DOM — alasan yang sama kenapa tabel
// gerbang di atas framework-free.
// ---------------------------------------------------------------------------

/**
 * Cocokkan rute aktif. Beberapa item membawa query string
 * (`/tasks?division=…` — AI Optimizer / Store Operation, DECISIONS.md
 * 2026-09-01, diparkir di antrean Task Execution generik); item itu sengaja
 * tidak pernah ditandai aktif — membedakannya dari "Task Execution" polos butuh
 * `useSearchParams()` di rail, yang berarti Suspense boundary mengelilingi
 * setiap halaman yang shell render — lebih mahal daripada nilai sorotan menunya.
 * Navigasi & filternya sendiri tetap benar.
 */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href.includes('?')) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Adopsi Sistem (pemilik 2026-09-10, Bagian 1) — dua angka yang HANYA berkas
 * ini tahu, disediakan untuk pelapor page-view.
 *
 * Kenapa di sini dan bukan di server: gerbang visibilitas menu adalah FUNGSI
 * (`ownedBy(...)`, `divisionQueue(...)`, `canUseSkuScreener`), bukan data.
 * Menyalinnya ke tabel atau ke `packages/domain` akan menciptakan versi kedua
 * dari aturan yang sama — dan versi kedua itu akan menyimpang diam-diam,
 * kelas cacat yang sama yang dilarang kepala `CLAUDE.md` untuk stack Go yang
 * diarsipkan. Jadi pelapornya yang membawa kedua angka itu.
 *
 * `navFeatureOf` memakai `activeHrefOf`, penyorot rute yang sama dengan yang
 * dipakai rail — jadi "menu mana yang sedang dibuka" punya SATU jawaban di
 * seluruh aplikasi. Konsekuensi yang ikut: item ber-query-string
 * (`/tasks?division=…`) tidak pernah cocok, persis seperti ia tidak pernah
 * disorot; yang PALING SPESIFIK menang, supaya `/sales/kinerja` tidak
 * dilaporkan sebagai `/sales`.
 *
 * `null` berarti "rutenya memang bukan entri menu" (halaman detail, rute
 * dalam) — bukan "tidak diketahui".
 */
export function navFeatureOf(role: Role | null, pathname: string): string | null {
  return activeHrefOf(visibleNav(role), pathname);
}

/** Berapa entri menu yang terlihat peran ini — PENYEBUT cakupan fitur (lihat `navFeatureOf`). */
export function navTotalFor(role: Role | null): number {
  return visibleLinks(role).length;
}

/** Semua tautan di dalam satu simpul (satu tautan, atau isi sebuah sub-grup). */
export function linksOf(node: NavNode): NavItem[] {
  return isSubGroup(node) ? node.items : [node];
}

/**
 * Href entri menu yang PALING SPESIFIK untuk rute ini, atau null.
 *
 * `isActiveHref` mencocokkan awalan, jadi `/sales/kinerja` cocok dengan
 * `/sales/kinerja` DAN `/sales`. Selama keduanya satu grup itu hanya membuat dua
 * baris tersorot; sejak IA v4 keduanya beda grup (Sales & Marketing vs Tim &
 * Kinerja), dan "yang pertama cocok" akan membuka grup yang SALAH. Pasangan lain
 * yang sama: `/portal` vs `/portal/team` vs `/portal/management`, `/marketing`
 * vs `/marketing/performance`, `/account` vs `/account/pdt/*`, `/creative` vs
 * `/creative/*`. Yang terpanjang menang — satu aturan untuk sorotan menu, grup
 * yang terbuka, dan pelapor Adopsi (`navFeatureOf`).
 */
export function activeHrefOf(sections: NavSection[], pathname: string): string | null {
  let best: string | null = null;
  for (const s of sections) {
    for (const node of s.items) {
      for (const item of linksOf(node)) {
        if (!isActiveHref(pathname, item.href)) continue;
        if (best === null || item.href.length > best.length) best = item.href;
      }
    }
  }
  return best;
}

/**
 * Judul seksi yang memuat rute aktif, atau null — grup inilah yang terbuka saat
 * halaman dimuat (§5.1). Memakai `activeHrefOf`, jadi grup yang terbuka selalu
 * grup milik menu yang tersorot.
 */
export function sectionOfRoute(sections: NavSection[], pathname: string): string | null {
  const active = activeHrefOf(sections, pathname);
  if (active === null) return null;
  for (const s of sections) {
    if (s.items.some((node) => linksOf(node).some((i) => i.href === active))) return s.title;
  }
  return null;
}

const norm = (s: string): string => s.toLowerCase().trim();

/**
 * Saring model untuk kotak cari (§5.3): "grup yang cocok mengembang, yang tidak
 * cocok disembunyikan".
 *
 * Judul grup yang cocok mempertahankan SELURUH isinya — mencari "delivery" harus
 * memperlihatkan isi grup itu, bukan grup kosong. Hal yang sama berlaku untuk
 * judul sub-grup. Kueri kosong mengembalikan model apa adanya.
 */
export function filterNav(sections: NavSection[], query: string): NavSection[] {
  const q = norm(query);
  if (!q) return sections;
  return sections
    .map((s) => ({
      title: s.title,
      items: norm(s.title).includes(q)
        ? s.items
        : s.items
            .map((node): NavNode | null => {
              if (!isSubGroup(node)) return norm(node.label).includes(q) ? node : null;
              if (norm(node.label).includes(q)) return node;
              const items = node.items.filter((i) => norm(i.label).includes(q));
              return items.length ? { ...node, items } : null;
            })
            .filter((n): n is NavNode => n !== null),
    }))
    .filter((s) => s.items.length > 0);
}
