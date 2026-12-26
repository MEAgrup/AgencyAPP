/**
 * PDT (Pusat Data Toko) — predikat izin domain (G1-01, PRD §6.6).
 *
 * K-3: `requirePermission` TIDAK ADA di repo ini (nol hasil grep; PX-M2a
 * 2026-09-12 menolak sistem permission-key). Pola rumah = predikat bernama,
 * ditegakkan RLS di DB. Lingkupnya disalin dari
 * `showcase.canKelolaIzinPitch` (PDT_BACKLOG.md §0 pagar #7): AM pemilik
 * klien yang berbicara langsung dengan kliennya boleh menulis data PDT
 * kliennya sendiri; Director membawa lead di mana pun.
 *
 * Predikat-predikat ini BERDIRI SENDIRI — tidak menumpang predikat modul
 * lain — konsisten dengan ketokan PX-M2a (`docs/DECISIONS.md` 2026-09-12).
 */
import { randomUUID } from 'node:crypto';
import { money, notification, pdt, permission, pilarkatalog, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { ACCOUNT_DIVISION, type Actor } from './account';
import * as ads from './ads';
import { withLeadTeam } from './leadteam';
import * as pdtVerdict from './pdt-verdict';

/**
 * Lingkup sebuah klien yang dibutuhkan gerbang PDT: AM pemiliknya. Dibaca di
 * `loadClientPlatformUntukPdt`, satu-satunya lookup baris toko untuk gerbang.
 */
export interface PdtLingkupKlien {
  ownerAm: string | null;
  /**
   * PDT-SALES-BACA (permintaan Cena/Sales, disetujui pemilik 2026-11-19):
   * Sales PIC klien (`clients.sales_pic_id`). Hanya dipakai gerbang BACA
   * (`canBacaLaporanPdt`) — tidak pernah membuka unggah/sunting/kirim/terbit.
   * Opsional supaya pemanggil lama yang hanya membawa `ownerAm` tetap sah
   * (absen = tidak ada Sales PIC = arm Sales tertutup).
   */
  salesPic?: string | null;
}

/**
 * PDT-ADS-BANTU-AM (keputusan pemilik 2026-10-01): divisi Ads — staff maupun
 * lead — boleh membantu AM mengunggah data toko dan menyunting laporan PDT.
 *
 * PDT-ADS-SEMUA-KLIEN (keputusan pemilik 2026-10-19): batas "hanya klien yang
 * punya brief Ads" DICABUT — divisi Ads melihat dan membantu SELURUH klien,
 * sama dengan Lead Account. Pemicunya klien yang tercatat dua kali (brief Ads
 * di satu record, toko Shopee aktif di record lain), sehingga Ads tidak bisa
 * memilih toko yang benar. Cermin arm `jwt_division() = 'Ads'` di
 * `clients_select`/`client_platforms_select` (migrasi 20261218010000).
 */
function bantuanAds(actor: Actor): boolean {
  return permission.inDivision(actor, ads.ADS_DIVISION);
}

/**
 * canUploadBatch — siapa yang boleh mengunggah batch PDT untuk sebuah toko
 * klien (Flow A langkah 1-2). AM pemilik klien, lead/Director Account, atau
 * divisi Ads (PDT-ADS-BANTU-AM, PDT-ADS-SEMUA-KLIEN).
 */
export function canUploadBatch(actor: Actor, lingkup: PdtLingkupKlien): boolean {
  if (permission.isSpv(actor, ACCOUNT_DIVISION)) return true; // Director membawa lead di mana pun
  if (lingkup.ownerAm !== null && lingkup.ownerAm === actor.employeeId) return true;
  return bantuanAds(actor);
}

/**
 * canBacaRiwayatUpload — siapa yang boleh MEMBACA Riwayat Batch: semua yang
 * boleh mengunggah, ditambah Lead Account untuk klien AM anggota timnya
 * (keputusan pemilik 2026-12-23: Lead Account menerima notifikasi salah
 * unggah, jadi tautannya harus bisa dibuka). Hak mengunggah TIDAK ikut terbuka.
 * `teamMemberIds` wajib dimuat pemanggil (`withLeadTeam`); belum = fail-closed.
 */
export function canBacaRiwayatUpload(actor: Actor, lingkup: PdtLingkupKlien): boolean {
  if (canUploadBatch(actor, lingkup)) return true;
  return permission.inDivision(actor, ACCOUNT_DIVISION) && permission.isTeamLeadOf(actor, lingkup.ownerAm);
}

/**
 * canKelolaBenchmark — Director SAJA (bukan OD murni). Preseden
 * `adsscanner_benchmark`/`px_eligibility_policy`: kalibrasi ini langsung
 * menggerakkan skor performa klien yang dikirim ke klien, bukan sekadar
 * bidang admin biasa (mayoritas bidang admin CDPS = OD baca, Director tulis).
 */
export function canKelolaBenchmark(actor: Actor): boolean {
  return actor.role.director;
}

/**
 * canKirimLaporan — siapa yang boleh membaca laporan PDT, menekan "Kirim ke
 * klien" (Flow B langkah 4, membekukan snapshot ke `pdt_laporan_kiriman`) dan
 * menyunting narasinya. Lingkup sama seperti `canUploadBatch`, termasuk
 * divisi Ads (PDT-ADS-BANTU-AM).
 *
 * "Kirim" BUKAN publikasi: kiriman lahir `[Draf]` dan klien belum melihat apa
 * pun sampai `canTerbitkanLaporan` di bawah dipenuhi.
 */
export function canKirimLaporan(actor: Actor, lingkup: PdtLingkupKlien): boolean {
  return canUploadBatch(actor, lingkup);
}

/** Divisi Sales — literal yang sama `sales.SALES_DIVISION` (tidak diimpor supaya PDT tetap berdiri sendiri, PX-M2a). */
const SALES_DIVISION_PDT = 'Sales';

/**
 * canBacaLaporanPdt — siapa yang boleh MEMBACA laporan PDT (render langsung,
 * riwayat kiriman, render HTML snapshot, narasi + status publikasi) TANPA hak
 * mengubah apa pun. Semua yang lolos `canKirimLaporan`, DITAMBAH staf divisi
 * Sales yang tercatat sebagai Sales PIC klien itu (PDT-SALES-BACA, keputusan
 * pemilik 2026-11-19 atas permintaan Cena). Sales TIDAK pernah lolos
 * `canUploadBatch`/`canKirimLaporan`/`canTerbitkanLaporan` — unggah, sunting
 * narasi, kirim, terbitkan dan cabut tetap tertutup bagi Sales.
 *
 * Cermin arm RLS `jwt_is_sales_pic_client_platform` (migrasi 20261228010000)
 * di `pdt_laporan_kiriman_sel`/`pdt_laporan_insight_sel`/`pdt_laporan_publikasi_sel`.
 *
 * Sejak 2026-12-17: SPV Sales (se-divisi, termasuk SPV multi-divisi) dan Sales
 * Admin membaca SEMUA klien (migrasi 20270101120000); staf Sales biasa tetap
 * hanya klien yang ia pegang sebagai Sales PIC.
 *
 * Sejak 2026-12-18 (PDT-LEAD-TIM-BACA): Lead Account (level `lead`, cakupan
 * TIM `lead_team_members`) MEMBACA laporan klien yang AM pemiliknya
 * (`clients.assigned_am_id`) anggota timnya — cermin lengan tim
 * `clients_select`/`client_platforms_select` yang sudah menampilkan klien itu
 * di dropdown. `teamMemberIds` wajib dimuat pemanggil (`withLeadTeam`);
 * belum dimuat = fail-closed. Unggah/kirim/sunting/terbit/cabut TIDAK ikut
 * terbuka: `canUploadBatch`/`canKirimLaporan`/`canTerbitkanLaporan` tetap
 * hanya AM pemilik (dirinya sendiri), SPV Account/Director, atau Ads.
 */
export function canBacaLaporanPdt(actor: Actor, lingkup: PdtLingkupKlien): boolean {
  if (canKirimLaporan(actor, lingkup)) return true;
  // PDT-LEAD-TIM-BACA (2026-12-18) — Lead Account, klien milik AM anggota timnya. Read-only.
  if (
    permission.inDivision(actor, ACCOUNT_DIVISION)
    && permission.isTeamLeadOf(actor, lingkup.ownerAm)
  ) return true;
  // PDT-SALES-BACA-SPV (keputusan pemilik 2026-12-17, feedback Cucu & tim Sales):
  // SPV Sales dan Sales Admin membaca laporan SEMUA klien — cermin policy
  // clients_select, yang sudah menampilkan seluruh klien kepada keduanya, jadi
  // memilih klien di halaman tidak lagi berujung 403. Tetap hanya BACA.
  if (permission.isSpv(actor, SALES_DIVISION_PDT) || permission.isSalesAdmin(actor)) return true;
  return (
    permission.inDivision(actor, SALES_DIVISION_PDT)
    && lingkup.salesPic != null
    && lingkup.salesPic === actor.employeeId
  );
}

/**
 * canTerbitkanLaporan — siapa yang boleh Terbitkan / Terbitkan Ulang / Cabut
 * (mesin `pdt_laporan`), yaitu memindahkan apa yang KLIEN lihat di portal.
 * AM pemilik klien, atau lead/Director Account — TANPA divisi Ads: keputusan
 * pemilik 2026-10-01 memberi Ads hak unggah + sunting laporan untuk membantu
 * AM, sedangkan keputusan menayangkan ke klien tetap di tangan pemilik akun
 * klien (PDT-ADS-BANTU-AM).
 */
export function canTerbitkanLaporan(actor: Actor, ownerAm: string | null): boolean {
  if (permission.isSpv(actor, ACCOUNT_DIVISION)) return true;
  return ownerAm !== null && ownerAm === actor.employeeId;
}

// ===========================================================================
// G1-09 — pratinjau deteksi batch (Flow A langkah 2-5, SEBELUM disimpan).
//
// Ini PEMANGGIL NYATA PERTAMA yang menyambungkan seluruh mesin G1-02..08 ke
// baris `client_platforms`/`clients` sungguhan — sampai G1-08 mesin-mesin itu
// hanya dipanggil dari tes. Sengaja DIBATASI ke pratinjau (nol tulis DB, nol
// upload storage): sub-langkah berikutnya (commit — menulis `pdt_upload_batch`/
// `pdt_file`, mengunggah paket ke bucket `pdt-raw`, rekonsiliasi PDT-16) BELUM
// dibangun di sini — lihat `docs/backlog/PDT_BACKLOG.md` G1-09 dan handoff
// sesi ini untuk batasnya. Pembaca ZIP sungguhan (`apps/api/src/lib/pdt-zip.ts`
// G1-04 + `pdt-parse.ts` G1-05) TIDAK dipanggil dari sini — package ini tidak
// boleh bergantung pada Node fs/yauzl (arah dependensi apps/api → domain,
// bukan sebaliknya) — pemanggil (route handler) yang menjalankannya lebih
// dulu dan menerjemahkan hasilnya ke `PdtPreviewBerkasInput` di bawah.
// ===========================================================================

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdtValidationError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = '[Anda tidak berwenang mengunggah data toko ini]') {
    super(message);
    this.name = 'PdtForbiddenError';
  }
}

export class NotFoundError extends Error {
  constructor(message = 'toko klien (client_platform) tidak ditemukan') {
    super(message);
    this.name = 'PdtNotFoundError';
  }
}

/** M20 Gelombang C — status publikasi salah (sudah/belum terbit) atau revisi tidak ada. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdtConflictError';
  }
}

/** Satu entri ZIP, APA ADANYA setelah pagar (G1-04) + dekode/deteksi (G1-05). */
export interface PdtPreviewBerkasInput {
  /** Nama entri DI DALAM ZIP (Rule 39 — tidak dipercaya sebagai path, hanya label). */
  nama: string;
  /** `null` untuk entri yang pagar tolak SEBELUM sempat diekstrak (nol bytes sungguhan dibaca). */
  sha256: string | null;
  bytes: number | null;
  /** Terisi bila `evaluatePdtZipPagar` (Rule 41) menolak entri ini SEBELUM ekstraksi — beda dari kegagalan decode. */
  ditolakPagar: { pesan: string } | null;
  /** Terisi bila entri lolos pagar tapi GAGAL diekstrak/didekode (G1-04 `gagalEkstrak` / G1-05 `gagal`). */
  decodeGagal: string | null;
  /**
   * `null` bila `ditolakPagar`/`decodeGagal` terisi. AoA milik modul yang
   * terdeteksi (sheet `namaSheet`-nya, G1-09-SHEET-BUKAN-PERTAMA) — atau
   * sheet pertama bila nol/lebih dari satu modul cocok.
   */
  aoa: readonly (readonly unknown[])[] | null;
  /**
   * SELURUH sheet workbook yang relevan (sheet pertama ∪ tiap `namaSheet`
   * ∪ tiap `sheetTambahan`, sesi 34, modul di registry) yang ADA di berkas
   * ini, nama→AoA. `null` sama seperti `aoa`. Dipakai untuk me-remap `aoa`
   * ke sheet yang BENAR saat AM meng-override modul (lihat
   * `commitUploadBatch`/`reparsePdtBatch`) ke modul ber-`namaSheet` yang
   * berbeda dari yang otomatis terdeteksi — DAN untuk fungsi ekstraksi yang
   * butuh LEBIH dari satu sheet sekaligus dari SATU modul yang sama (mis.
   * `ekstrakBarisShopDailyShopee` membaca ketiga sheet basis `shopee_shop_stats`
   * lewat `input.sheets.get('Pesanan Dibuat' | 'Pesanan Siap Dikirim' | 'Pesanan Dibayar')`,
   * bukan cuma `input.aoa` yang terkunci ke SATU basis).
   */
  sheets: ReadonlyMap<string, readonly (readonly unknown[])[]> | null;
  /** Hasil `detectPdtModuleAntarSheet` (G1-02/G1-09) — `null` bila nol/lebih dari satu tanda tangan cocok. */
  modulTerdeteksi: string | null;
  ambiguous: boolean;
  matches: readonly string[];
}

/**
 * `input.aoa`, dikoreksi ke sheet `namaSheet` modul `kodeEfektif` bila
 * `input.sheets` punya sheet itu (G1-09-SHEET-BUKAN-PERTAMA) — dipakai TIAP
 * kali modul EFEKTIF suatu berkas bisa berbeda dari yang `detectPdtModuleAntarSheet`
 * otomatis pilih (override AM, `commitUploadBatch`/`reparsePdtBatch`).
 * `input.aoa` apa adanya bila sheet yang diminta tidak ada di `input.sheets`
 * (mis. override ke modul yang `namaSheet`-nya memang tidak ada di berkas
 * ini — tidak ada sheet lain yang bisa dipakai sebagai gantinya).
 */
function aoaUntukModulEfektif(input: PdtPreviewBerkasInput, kodeEfektif: string): readonly (readonly unknown[])[] | null {
  const modul = modulPlatform(kodeEfektif);
  if (!modul?.namaSheet) return input.aoa;
  return input.sheets?.get(modul.namaSheet) ?? input.aoa;
}

/** Status TAMPILAN pratinjau per berkas — beda dari `pdt_file.parse_status` (DB, hanya lahir saat commit): di sini ada dua status TAMBAHAN (`ditolak_pagar`/`perlu_pilih_modul`) yang belum berhak jadi baris DB sama sekali. */
export type PdtPreviewBerkasStatus = 'ok' | 'sebagian' | 'perlu_pilih_modul' | 'gagal' | 'ditolak_pagar';

export interface PdtPreviewBerkasHasil {
  nama: string;
  modulKode: string | null;
  modulNama: string | null;
  ambiguous: boolean;
  matches: readonly string[];
  /** 1-terindeks, hasil `temukanBarisHeader` (Rule 7) — `null` bila modul belum diketahui/berkas gagal. */
  barisHeader: number | null;
  /** Rule 8 — jumlah kolom whitelist modul yang ditemukan di header ini. */
  kolomDipanen: number;
  /** Rule 8 — NAMA saja, kolom di header yang bukan whitelist/alias modul ini. */
  kolomBaru: readonly string[];
  status: PdtPreviewBerkasStatus;
  /** BI `[...]` (aturan rumah #5) — `null` hanya bila `status === 'ok'`. */
  pesan: string | null;
  sha256: string | null;
  bytes: number | null;
}

export type PdtPreviewIdentitas =
  /** `peringatan` = catatan NON-blocking (TikTok: kreator terbanyak bukan akun toko / akun toko belum diisi, 2026-12-11). */
  | { status: 'cocok'; peringatan?: string }
  | { status: 'usulkan_ikat'; usulan: string }
  | { status: 'tolak'; pesan: string }
  /** Belum ada berkas ber-status 'ok' yang membawa sinyal identitas platform ini (preamble Shopee / ID Kreator TikTok). */
  | { status: 'tidak_dapat_divalidasi'; pesan: string };

export interface PdtPreviewBatchHasil {
  clientPlatformId: number;
  platform: pdt.PdtPlatform;
  berkas: readonly PdtPreviewBerkasHasil[];
  identitas: PdtPreviewIdentitas;
  /** Rule 5 — `null` HANYA bila nol berkas ber-status 'ok' sama sekali (tidak ada dasar apa pun untuk resolusi). */
  periode: pdt.PdtPeriodeBatchHasil | null;
  /** Seluruh modul platform ini — bahan dropdown override AM (Rule G1-09 bullet 3, PRD Flow A langkah 4). Sub-langkah berikutnya yang menegakkan overridenya; di sini hanya daftarnya. */
  moduleOptions: readonly { kode: string; namaTampilan: string }[];
  /** Pasangan berkas rekonsiliasi yang belum ikut/gagal diparse (2026-12-11) — kosong bila lengkap. */
  berkasKurang: readonly PdtBerkasKurang[];
  /** PDT-UPLOAD-PERBAIKAN — apa yang salah + apa yang harus diperbaiki (`pdt.susunPerbaikan`). */
  perbaikan: readonly pdt.PdtPerbaikan[];
}

/** `pdt_kolom_alias` dikelompokkan per modul → per kolom kanonik (bentuk yang `validasiKolomWajib`/`hitungKolomDipanenBaru` terima). Dihitung sekali — `PDT_KOLOM_ALIAS` statis. */
const ALIAS_PER_MODUL: ReadonlyMap<string, Record<string, readonly string[]>> = (() => {
  const map = new Map<string, Record<string, string[]>>();
  for (const a of pdt.PDT_KOLOM_ALIAS) {
    const perKolom = map.get(a.modulKode) ?? {};
    (perKolom[a.kolomKanonik] ??= []).push(a.alias);
    map.set(a.modulKode, perKolom);
  }
  return map;
})();

/**
 * Modul Shopee yang membawa preamble `Username`/`Nama Toko`/`ID Toko`/`Periode`
 * (Rule 2: "Ketiga export iklan Shopee membawa preamble") — TIGA modul iklan
 * Shopee (`modules.ts`: satu-satunya modul Shopee ber-`barisHeaderHint` 7/8,
 * menyisakan baris 1-6 untuk preamble). Modul Shopee LAIN (`shopee_shop_stats`
 * dst.) tidak membawa preamble ini sama sekali — bukan lupa dicoba, memang
 * tidak ada sinyalnya (Rule 5 ayat 2: berkas begini mewarisi periode batch).
 */
const MODUL_PREAMBLE_SHOPEE: readonly string[] = ['shopee_ads_cpc', 'shopee_ads_search', 'shopee_ads_live'];

/**
 * TT-ADS-GMVMAX-KAMPANYE (2026-09-30, `docs/DECISIONS.md`) — modul yang menulis
 * `pdt_fact_ads` `sumber='tt_ads_product'`/`'tt_ads_live'`. Format lama (per
 * materi iklan / per sesi LIVE) dan format baru GMV Max (ringkasan per kampanye,
 * `*_kampanye`) adalah BENTUK BERKAS yang berbeda untuk JENIS iklan yang sama,
 * jadi keduanya jatuh ke `sumber` yang sama dan seluruh konsumen hilir
 * (laporan, skor, strategi, ads metric entries) tidak perlu tahu bedanya.
 */
const MODUL_TT_ADS_PRODUCT: ReadonlySet<string> = new Set(['tt_ads_product', 'tt_ads_product_kampanye']);
const MODUL_TT_ADS_LIVE: ReadonlySet<string> = new Set(['tt_ads_live', 'tt_ads_live_kampanye']);

/**
 * Format ringkasan per kampanye membawa TEPAT satu baris per `ID Campaign` per
 * periode — `ID Campaign` yang sama muncul dua kali dalam satu batch berarti
 * berkas yang sama terunggah dua kali (mis. ZIP berisi berkas asli "Product
 * campaign data …" DAN salinan yang sudah diganti nama tim), bukan dua
 * kampanye. Baris kedua dilewati supaya belanja/GMV tidak terhitung ganda.
 * Dedup ini bekerja ANTAR-BERKAS, bukan antar-baris: berkas ringkasan yang
 * diunduh dengan rincian "Per Hari" membawa satu baris per kampanye PER
 * TANGGAL, jadi baris-baris itu lebih dulu DIJUMLAH jadi satu baris per
 * kampanye per berkas (`pdt.gabungBarisAdsPerKampanye`, lihat
 * `barisTtAdsUntukDitulis`) sebelum fungsi ini dipanggil. Sebelum
 * TT-ADS-KAMPANYE-PER-HARI (2026-11-10) dedup dijalankan per baris, sehingga
 * hanya hari PERTAMA tiap kampanye yang tersimpan.
 * Format lama per materi/per sesi TIDAK pernah dilewati (di sana satu kampanye
 * memang banyak baris dan dijumlahkan di hilir) tapi ID-nya ikut dicatat:
 * kampanye yang sudah masuk lewat format lama tidak ditulis ULANG oleh
 * ringkasan format baru di batch yang sama. Pemanggil mengurutkan berkas
 * format lama lebih dulu (`formatLamaDulu`) supaya hasilnya tidak bergantung
 * urutan berkas di ZIP.
 */
function lewatiKampanyeGanda(modulKode: string, kampanyeId: string, tertulis: Set<string>): boolean {
  const ringkasan = modulKode.endsWith('_kampanye');
  if (ringkasan && tertulis.has(kampanyeId)) return true;
  tertulis.add(kampanyeId);
  return false;
}

/**
 * Baris satu berkas iklan GMV Max yang siap ditulis: berkas ringkasan
 * (`*_kampanye`) digabung dulu jadi satu baris per kampanye (rincian "Per
 * Hari" dijumlah), lalu kampanye yang sudah ditulis berkas sebelumnya dalam
 * batch yang sama dilewati (`lewatiKampanyeGanda`). Berkas format lama keluar
 * per baris apa adanya (ID-nya tetap dicatat).
 */
function barisTtAdsUntukDitulis<T extends pdt.PdtBarisAdsPerKampanye>(
  modulKode: string,
  baris: readonly T[],
  tertulis: Set<string>,
): T[] {
  const sumber = modulKode.endsWith('_kampanye') ? pdt.gabungBarisAdsPerKampanye(baris) : baris;
  return sumber.filter((b) => !lewatiKampanyeGanda(modulKode, b.kampanyeId, tertulis));
}

const formatLamaDulu = (berkas: readonly BerkasTerparse[]): BerkasTerparse[] =>
  [...berkas].sort((a, b) => Number(a.modul.kode.endsWith('_kampanye')) - Number(b.modul.kode.endsWith('_kampanye')));

/** Kolom kanonik `pdt_parser_modul` yang membawa `ID Kreator` (Rule 3) — dicari LEWAT DEFINISI modul, bukan kode modul hardcode, supaya tetap benar kalau whitelist modul TikTok lain kelak menambah kolom ini. */
const KOLOM_ID_KREATOR = 'ID Kreator';

function modulPlatform(kode: string): pdt.PdtModuleDef | undefined {
  return pdt.PDT_MODULES.find((m) => m.kode === kode);
}

/** PDT-22: `client_platforms.platform` (Title Case) → kosakata `pdt` (Rule vokab berbeda, migrasi G1-01 §catatan). `null` = Tokopedia/Lazada/Others, PDT tidak berlaku (manual, PDT-22). */
export function platformKeVokabPdt(platform: string): pdt.PdtPlatform | null {
  if (platform === 'Shopee') return 'shopee';
  if (platform === 'TikTok Shop') return 'tiktok';
  return null;
}

/** Satu berkas 'ok' + modul + barisHeader — dipakai bersama oleh resolusi identitas dan periode di bawah, supaya keduanya tidak menghitung ulang `temukanBarisHeader` untuk berkas yang sama. */
interface BerkasTerparse {
  nama: string;
  aoa: readonly (readonly unknown[])[];
  /** `input.sheets` apa adanya (sesi 34) — dipakai fungsi ekstraksi yang butuh LEBIH dari satu sheet dari modul yang sama (mis. `ekstrakBarisShopDailyShopee`, `PdtModuleDef.sheetTambahan`). `null` bila berkas ini hanya satu sheet/tak relevan. */
  sheets: ReadonlyMap<string, readonly (readonly unknown[])[]> | null;
  modul: pdt.PdtModuleDef;
  barisHeader: number;
}

function bangunSatuPreviewBerkas(input: PdtPreviewBerkasInput): { hasil: PdtPreviewBerkasHasil; terparse: BerkasTerparse | null } {
  const dasar = { nama: input.nama, sha256: input.sha256, bytes: input.bytes };

  if (input.ditolakPagar) {
    return {
      terparse: null,
      hasil: { ...dasar, modulKode: null, modulNama: null, ambiguous: false, matches: [], barisHeader: null, kolomDipanen: 0, kolomBaru: [], status: 'ditolak_pagar', pesan: input.ditolakPagar.pesan },
    };
  }
  if (input.decodeGagal != null || input.aoa == null) {
    return {
      terparse: null,
      hasil: { ...dasar, modulKode: null, modulNama: null, ambiguous: input.ambiguous, matches: input.matches, barisHeader: null, kolomDipanen: 0, kolomBaru: [], status: 'gagal', pesan: input.decodeGagal ?? 'berkas gagal didekode' },
    };
  }
  if (input.modulTerdeteksi == null) {
    const pesan = input.ambiguous
      ? `[berkas '${input.nama}' cocok lebih dari satu modul (${input.matches.join(', ')}), pilih modul secara manual]`
      : `[berkas '${input.nama}' tidak dikenali sebagai modul manapun, pilih modul secara manual]`;
    return {
      terparse: null,
      hasil: { ...dasar, modulKode: null, modulNama: null, ambiguous: input.ambiguous, matches: input.matches, barisHeader: null, kolomDipanen: 0, kolomBaru: [], status: 'perlu_pilih_modul', pesan },
    };
  }

  const modul = modulPlatform(input.modulTerdeteksi);
  if (!modul) {
    // Struktural TIDAK seharusnya terjadi (detectPdtModule hanya mengembalikan kode dari daftar yang sama
    // yang dikirim ke sana) — dijaga di sini supaya kegagalan senyap tidak pernah lolos ke pemanggil.
    throw new ValidationError(`[modul '${input.modulTerdeteksi}' terdeteksi tapi tidak ada di registry PDT_MODULES]`);
  }

  const aliasPerKolom = ALIAS_PER_MODUL.get(modul.kode) ?? {};
  // 2026-12-11 — header dikanonkan SEKALI di sini (spasi/NBSP/kurung longgar + alias Rule 9),
  // supaya validasi, rekonsiliasi DAN ekstraktor fakta yang memakai ejaan kanonik persis
  // melihat berkas ekspor versi baru sama seperti versi lama (docblock `kanonkanHeaderAoa`).
  const namaKanonik = [...modul.kolomDipanen, ...(modul.tandaTanganKolom.must ?? [])];
  const aoa = pdt.kanonkanHeaderAoa(input.aoa, namaKanonik, aliasPerKolom);
  const sheets = input.sheets == null
    ? null
    : new Map([...input.sheets].map(([nama, isi]) => [nama, pdt.kanonkanHeaderAoa(isi, namaKanonik, aliasPerKolom)] as const));
  const barisHeader = pdt.temukanBarisHeader(aoa, modul.kolomDipanen, modul.barisHeaderHint);
  const header = aoa[barisHeader - 1] ?? [];
  const { jumlahDipanen, kolomBaru } = pdt.hitungKolomDipanenBaru(header, modul.kolomDipanen, aliasPerKolom);
  // G1-08-SEBAGIAN: kolomOpsional (bila ada) DIKELUARKAN dari daftar wajib — kehilangannya
  // menurunkan status ke 'sebagian', bukan 'gagal' (docs/DECISIONS.md, opsi (a) diketok pemilik).
  const kolomOpsional = modul.kolomOpsional ?? [];
  const kolomWajib = modul.kolomDipanen.filter((k) => !kolomOpsional.includes(k));
  const kolomWajibGagal = pdt.validasiKolomWajib(header, kolomWajib, aliasPerKolom);
  const kolomOpsionalGagal = pdt.validasiKolomOpsional(header, kolomOpsional, aliasPerKolom);
  const parseStatus = pdt.turunkanParseStatus({ decodeGagal: null, kolomWajibGagal, kolomOpsionalGagal });

  return {
    // 'sebagian' TETAP dipakai untuk ekstraksi/rekonsiliasi (kolom wajibnya lengkap) — hanya
    // 'gagal'/status pra-deteksi yang mengeluarkan berkas dari `terparse`.
    terparse:
      parseStatus.status === 'ok' || parseStatus.status === 'sebagian'
        ? { nama: input.nama, aoa, sheets, modul, barisHeader }
        : null,
    hasil: {
      ...dasar,
      modulKode: modul.kode,
      modulNama: modul.namaTampilan,
      ambiguous: false,
      matches: input.matches,
      barisHeader,
      kolomDipanen: jumlahDipanen,
      kolomBaru,
      status: parseStatus.status,
      pesan: parseStatus.error,
    },
  };
}

/**
 * Rule 2/4 — identitas dari berkas yang membawa sinyalnya (bukan diketik AM;
 * Shopee: berkas Ads pertama, TikTok: `ID Kreator` terbanyak lintas berkas).
 * `sumber` (bentuk `pdt_upload_batch.identitas_sumber`) terisi untuk verdict
 * `cocok`/`usulkan_ikat` — bukti apa yang divalidasi/diusulkan — dan untuk
 * `tolak` TikTok (usulan koreksi Lead Account); `null` untuk `tolak` Shopee/
 * `tidak_dapat_divalidasi`.
 */
function resolveIdentitasDanSumber(
  platform: pdt.PdtPlatform,
  terparse: readonly BerkasTerparse[],
  shopId: string | null,
  akunKontenToko: readonly string[] | null,
): { verdict: PdtPreviewIdentitas; sumber: Record<string, unknown> | null } {
  if (platform === 'shopee') {
    const berkas = terparse.find((b) => MODUL_PREAMBLE_SHOPEE.includes(b.modul.kode));
    if (!berkas) {
      return { verdict: { status: 'tidak_dapat_divalidasi', pesan: '[tidak ada berkas Shopee Ads (CPC/Search/Live) yang terparse untuk validasi identitas toko]' }, sumber: null };
    }
    const preamble = pdt.ekstrakPreambleShopee(berkas.aoa, berkas.barisHeader);
    const verdict = pdt.validasiIdentitasShopee(preamble, shopId);
    return { verdict, sumber: verdict.status === 'tolak' ? null : pdt.bangunIdentitasSumberShopee(preamble) };
  }
  // tiktok — kandidat = SEMUA berkas yang modulnya benar-benar membawa kolom 'ID Kreator' (Rule 3),
  // bukan kode modul hardcode — modul TikTok baru yang membawa kolom ini otomatis ikut; berkas
  // afiliasi (`tt_affiliate_video`, kreator lain) tidak memanennya jadi tidak pernah ikut dihitung.
  // Nilai terbanyak dihitung LINTAS berkas, bukan berkas pertama (keputusan Yohan 2026-10-20,
  // `docs/decisions/2026-10-20-pdt-identitas-tiktok-koreksi.md`).
  const kandidat = terparse.filter((b) => b.modul.kolomDipanen.some((k) => k.toLowerCase() === KOLOM_ID_KREATOR.toLowerCase()));
  const terbanyak = pdt.kolomTerbanyakLintasBerkas(kandidat, KOLOM_ID_KREATOR);
  if (terbanyak) {
    const verdict = pdt.validasiIdentitasTiktok(terbanyak.nilai, akunKontenToko);
    // Disimpan juga untuk `tolak` — usulan yang dipakai Lead Account/Director untuk koreksi
    // `akun_konten_toko` dari batch yang ditolak (`konfirmasiIdentitasBatch` mode tambah/ganti).
    return {
      verdict,
      sumber: {
        id_kreator: terbanyak.nilai, jumlah_baris: terbanyak.jumlahBaris, jumlah_berkas: terbanyak.jumlahBerkas,
        ...(verdict.status === 'cocok' && verdict.peringatan ? { peringatan: verdict.peringatan } : {}),
        atribusi_resmi: atribusiResmiTiktok(terparse),
      },
    };
  }
  const atribusi = atribusiResmiTiktok(terparse);
  return {
    verdict: { status: 'tidak_dapat_divalidasi', pesan: "[tidak ada berkas TikTok yang membawa kolom 'ID Kreator' terparse untuk validasi identitas toko]" },
    sumber: atribusi == null ? null : { atribusi_resmi: atribusi },
  };
}

/**
 * Official vs Afiliasi LEVEL TOKO dari kolom atribusi `tt_shop_analytics` (2026-12-11) —
 * disimpan di `identitas_sumber.atribusi_resmi` (snake_case, jsonb) supaya angka resmi tidak
 * bergantung penuh pada pendaftaran manual `akun_konten_toko`. `null` bila berkas
 * `tt_shop_analytics` tidak ikut/tidak membawa kolom atribusi.
 */
function atribusiResmiTiktok(terparse: readonly BerkasTerparse[]): Record<string, number | null> | null {
  const b = terparse.find((x) => x.modul.kode === 'tt_shop_analytics');
  if (!b) return null;
  const a = pdt.ekstrakAtribusiResmiTiktok(b.aoa, b.barisHeader);
  if (!a) return null;
  return {
    gmv_live_resmi: a.gmvLiveResmi, gmv_video_resmi: a.gmvVideoResmi,
    gmv_live_afiliasi: a.gmvLiveAfiliasi, gmv_video_afiliasi: a.gmvVideoAfiliasi,
    gmv_resmi: a.gmvResmi, gmv_afiliasi: a.gmvAfiliasi,
  };
}

/** Pasangan berkas yang WAJIB ada bersama agar rekonsiliasi (Rule 13-16) bisa jalan — tanpa salah satunya batch berhenti di `parsing`. */
const PASANGAN_REKONSILIASI: Record<pdt.PdtPlatform, readonly string[]> = {
  shopee: ['shopee_shop_stats', 'shopee_parent_sku'],
  tiktok: ['tt_shop_analytics', 'tt_product_analytics'],
  meta: [],
};

/**
 * Berkas pasangan rekonsiliasi yang BELUM ikut/gagal diparse (2026-12-11) — ditampilkan di
 * preview/commit supaya AM tahu kenapa batch akan berhenti di `parsing`, bukan diam-diam macet.
 */
export function berkasKurangUntukRekonsiliasi(
  platform: pdt.PdtPlatform,
  hasilBerkas: readonly Pick<PdtPreviewBerkasHasil, 'nama' | 'modulKode' | 'status' | 'pesan'>[],
): PdtBerkasKurang[] {
  const siap = new Set(hasilBerkas.filter((b) => b.modulKode != null && (b.status === 'ok' || b.status === 'sebagian')).map((b) => b.modulKode as string));
  const adaTapiGagal = new Map(hasilBerkas.filter((b) => b.modulKode != null && !siap.has(b.modulKode)).map((b) => [b.modulKode as string, b] as const));
  return (PASANGAN_REKONSILIASI[platform] ?? []).filter((k) => !siap.has(k)).map((kode) => {
    const nama = modulPlatform(kode)?.namaTampilan ?? kode;
    const gagal = adaTapiGagal.get(kode);
    return {
      modulKode: kode,
      modulNama: nama,
      pesan: gagal
        ? `[berkas '${gagal.nama}' (${nama}) ada tapi gagal diparse — ${gagal.pesan ?? 'periksa kolom wajib'}; batch akan berhenti di status Parsing sampai berkas ini benar]`
        : `[berkas ${nama} belum ikut diunggah — dibutuhkan untuk rekonsiliasi; tanpa berkas ini batch berhenti di status Parsing (tidak bisa verified)]`,
    };
  });
}

export interface PdtBerkasKurang {
  modulKode: string;
  modulNama: string;
  pesan: string;
}

/**
 * PDT-UPLOAD-PERBAIKAN — satu jembatan dari hasil baca berkas ke
 * `pdt.susunPerbaikan`, dipakai pratinjau, commit, reparse, dan riwayat.
 * `modulOtomatis` (nama berkas → modul hasil deteksi sebelum ditimpa) hanya
 * tersedia saat berkasnya benar-benar dibaca, jadi opsional untuk batch lama.
 */
function susunPerbaikanBatch(
  platform: pdt.PdtPlatform,
  status: PdtCommitStatus | null,
  alasanDitolak: string | null,
  berkas: readonly Pick<PdtPreviewBerkasHasil, 'nama' | 'modulKode' | 'status' | 'pesan'>[],
  opsi: { modulOtomatis?: ReadonlyMap<string, string | null>; periode?: pdt.PdtPeriodeBatchHasil | null } = {},
): pdt.PdtPerbaikan[] {
  return pdt.susunPerbaikan({
    platform,
    status,
    alasanDitolak,
    berkas: berkas.map((b) => ({
      nama: b.nama, modulKode: b.modulKode, status: b.status, pesan: b.pesan, modulOtomatis: opsi.modulOtomatis?.get(b.nama) ?? null,
    })),
    modulWajibKurang: berkasKurangUntukRekonsiliasi(platform, berkas).map((k) => k.modulKode),
    ...('periode' in opsi ? { periode: opsi.periode } : {}),
  });
}

/**
 * Pengaman salah-toko TikTok (2026-12-11, pengganti tolak "ID Kreator terbanyak"). Batch
 * DITOLAK bila (a) `platform_product_id` di `tt_product_analytics` sudah tercatat di
 * `pdt_sku_master` milik `client_platform` aktif LAIN, atau (b) hash paket ZIP (`sha256`)
 * yang sama persis sudah pernah diunggah untuk `client_platform` aktif LAIN (batch yang
 * sendirinya `ditolak` tidak dihitung — kalau tidak, salah unggah pertama akan memblokir
 * unggahan yang benar ke toko yang benar). `null` = aman.
 */
async function periksaPengamanSalahTokoTiktok(
  sql: Queryable,
  clientPlatformId: number,
  terparse: readonly BerkasTerparse[],
  rawSha256: string | null,
  kecualiBatchId: number | null = null,
): Promise<string | null> {
  const idProduk = new Set<string>();
  for (const b of terparse) {
    if (b.modul.kode !== 'tt_product_analytics') continue;
    for (const r of pdt.ekstrakBarisTtProductAnalytics(b.aoa, b.barisHeader)) idProduk.add(r.platformProductId);
  }
  if (idProduk.size > 0) {
    const bentrok = await sql<{ platform_product_id: string; client_id: string; client_platform_id: number }[]>`
      select distinct m.platform_product_id, cp.client_id, cp.id::int as client_platform_id
        from pdt_sku_master m
        join client_platforms cp on cp.id = m.client_platform_id
       where m.platform_product_id = any(${[...idProduk]})
         and m.client_platform_id <> ${clientPlatformId}
         and cp.active
         and cp.platform = 'TikTok Shop'
       order by m.platform_product_id
       limit 5`;
    if (bentrok.length > 0) {
      const ids = bentrok.map((r) => r.platform_product_id).join(', ');
      const pemilik = [...new Set(bentrok.map((r) => `${r.client_id} (toko #${r.client_platform_id})`))].join(', ');
      return `[ID produk di berkas Product Analytics (${ids}) sudah terdaftar milik toko lain: ${pemilik} — kemungkinan salah toko, periksa kembali paket ZIP]`;
    }
  }
  if (rawSha256 != null) {
    const [dup] = await sql<{ id: number; client_id: string; client_platform_id: number }[]>`
      select b.id::int as id, cp.client_id, cp.id::int as client_platform_id
        from pdt_upload_batch b
        join client_platforms cp on cp.id = b.client_platform_id
       where b.raw_sha256 = ${rawSha256}
         and b.client_platform_id <> ${clientPlatformId}
         and b.status <> 'ditolak'
         and cp.active
         and (${kecualiBatchId}::bigint is null or b.id <> ${kecualiBatchId}::bigint)
       order by b.id
       limit 1`;
    if (dup) {
      return `[paket ZIP yang sama persis sudah pernah diunggah untuk toko lain: ${dup.client_id} (toko #${dup.client_platform_id}, batch #${dup.id}) — kemungkinan salah toko, periksa kembali paket ZIP]`;
    }
  }
  return null;
}

/** Wrapper preview — hanya verdict, `pdt_upload_batch` belum ada untuk ditulisi `identitas_sumber` di sub-langkah ini. */
function resolveIdentitasPreview(
  platform: pdt.PdtPlatform,
  terparse: readonly BerkasTerparse[],
  shopId: string | null,
  akunKontenToko: readonly string[] | null,
): PdtPreviewIdentitas {
  return resolveIdentitasDanSumber(platform, terparse, shopId, akunKontenToko).verdict;
}

/** Rule 5 — periode batch dari SELURUH berkas 'ok' (berkas yang modulnya tidak membawa tanggal terbaca ikut disertakan dengan `periode: null`, supaya efek "mewarisi" ayat 2 berlaku). */
function resolvePeriodePreview(platform: pdt.PdtPlatform, terparse: readonly BerkasTerparse[]): pdt.PdtPeriodeBatchHasil | null {
  if (terparse.length === 0) return null;
  const daftar: pdt.PdtPeriodeBerkas[] = terparse.map((b) => {
    if (platform === 'shopee') {
      if (!MODUL_PREAMBLE_SHOPEE.includes(b.modul.kode)) return { nama: b.nama, periode: null };
      return { nama: b.nama, periode: pdt.ekstrakPreambleShopee(b.aoa, b.barisHeader).periode };
    }
    // Preamble DULU (aturan umum PDT), kolom data hanya sebagai cadangan
    // ber-nama untuk modul yang mendaftarkan `kolomPeriode` — lihat docblock
    // `PdtModuleDef.kolomPeriode` (`@cdps/core` `pdt/types.ts`).
    const dariPreamble = pdt.ekstrakPeriodePreambleTiktok(b.aoa, b.barisHeader);
    if (dariPreamble != null || b.modul.kolomPeriode == null) return { nama: b.nama, periode: dariPreamble };
    return { nama: b.nama, periode: pdt.ekstrakPeriodeKolomTiktok(b.aoa, b.barisHeader, b.modul.kolomPeriode) };
  });
  return pdt.resolvePeriodeBatch(daftar);
}

interface ClientPlatformRow {
  id: number;
  client_id: string;
  platform: string;
  shop_id: string | null;
  akun_konten_toko: string[] | null;
  assigned_am_id: string | null;
  sales_pic_id: string | null;
}

function lingkupDari(row: ClientPlatformRow): PdtLingkupKlien {
  return { ownerAm: row.assigned_am_id, salesPic: row.sales_pic_id };
}

/**
 * Dipakai bersama oleh `previewUploadBatch`/`siapkanUploadBatch`/`konfirmasiIdentitasBatch`
 * — satu-satunya lookup+gerbang izin baris `client_platforms`. `Queryable` (bukan `Sql`
 * saja) supaya `konfirmasiIdentitasBatch` bisa memanggilnya DI DALAM transaksinya sendiri
 * (baris `client_platforms` dibaca konsisten dengan baris batch yang sudah dikunci `for update`).
 */
async function loadClientPlatformUntukPdt(sql: Queryable, clientPlatformId: number): Promise<ClientPlatformRow> {
  const rows = await sql<ClientPlatformRow[]>`
    select cp.id, cp.client_id, cp.platform, cp.shop_id, cp.akun_konten_toko, c.assigned_am_id, c.sales_pic_id
      from client_platforms cp
      join clients c on c.id = cp.client_id
     where cp.id = ${clientPlatformId}`;
  const row = rows[0];
  if (!row) throw new NotFoundError();
  return row;
}

/**
 * previewUploadBatch — Flow A langkah 2-5 SEBELUM disimpan: nol tulis DB, nol
 * upload storage (lihat catatan di kepala §G1-09 di atas untuk batas
 * sub-langkah ini). Membaca `client_platforms`/`clients` HANYA untuk gerbang
 * izin (`canUploadBatch`) dan nilai identitas tersimpan (`shop_id`/
 * `akun_konten_toko`) yang divalidasi TERHADAP berkas — bukan sumber
 * kebenaran identitas itu sendiri (Rule 2).
 */
export async function previewUploadBatch(
  sql: Sql,
  actor: Actor,
  clientPlatformId: number,
  berkas: readonly PdtPreviewBerkasInput[],
): Promise<PdtPreviewBatchHasil> {
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);

  if (!canUploadBatch(actor, lingkupDari(row))) throw new ForbiddenError();

  const platform = platformKeVokabPdt(row.platform);
  if (!platform) {
    throw new ValidationError(`[platform toko '${row.platform}' tidak didukung PDT — Tokopedia/Lazada/Others tetap manual (PDT-22)]`);
  }

  const moduleOptions = pdt.PDT_MODULES.filter((m) => m.platform === platform).map((m) => ({ kode: m.kode, namaTampilan: m.namaTampilan }));

  const hasilBerkas: PdtPreviewBerkasHasil[] = [];
  const terparse: BerkasTerparse[] = [];
  for (const b of berkas) {
    const { hasil, terparse: t } = bangunSatuPreviewBerkas(b);
    hasilBerkas.push(hasil);
    if (t) terparse.push(t);
  }

  let identitas = resolveIdentitasPreview(platform, terparse, row.shop_id, row.akun_konten_toko);
  // Pengaman salah-toko TikTok (ID produk) ikut dinilai di preview supaya AM tahu SEBELUM menyimpan.
  // Hash ZIP baru dinilai saat commit (preview tidak membawa hash paket).
  if (platform === 'tiktok' && identitas.status !== 'tolak') {
    const pesan = await periksaPengamanSalahTokoTiktok(sql, clientPlatformId, terparse, null);
    if (pesan) identitas = { status: 'tolak', pesan };
  }

  const periode = resolvePeriodePreview(platform, terparse);
  return {
    clientPlatformId,
    platform,
    berkas: hasilBerkas,
    identitas,
    periode,
    moduleOptions,
    berkasKurang: berkasKurangUntukRekonsiliasi(platform, hasilBerkas),
    perbaikan: susunPerbaikanBatch(platform, null, identitas.status === 'tolak' ? identitas.pesan : null, hasilBerkas, { periode }),
  };
}

// ===========================================================================
// G1-09 — siapkan unggah (penutup `G1-09-BODY-BESAR`, `docs/DECISIONS.md`
// 2026-09-13). ZIP TIDAK PERNAH lewat badan request route Next.js — limit
// keras platform deploy (Vercel Serverless Functions) untuk badan request
// adalah 4,5 MB, jauh di bawah Rule 42 (paket ZIP boleh sampai 50 MB).
// Browser mengunggah LANGSUNG ke bucket privat `pdt-raw` lewat signed upload
// URL (route pemanggil yang meminta URL-nya ke Storage — lihat
// `apps/api/src/lib/pdt-storage.ts` `buatPdtRawSignedUploadUrl`); fungsi di
// sini HANYA menegakkan gerbang izin (sama seperti `previewUploadBatch`) dan
// menentukan PATH staging-nya — nol panggilan Storage/fetch (paket ini tidak
// boleh bergantung pada jaringan, arah dependensi sama seperti larangan
// fs/yauzl di kepala berkas).
//
// Path staging BUKAN path final Rule 44
// (`{client_id}/{client_platform_id}/{periode_selesai}/{batch_id}.zip`) —
// `periode_selesai`/`batch_id` belum diketahui sebelum paket diparse (batch
// belum dibuat). Objek staging yang tidak pernah dipakai (AM batal upload,
// preview berulang, commit gagal sebelum sempat memindahkan objek) adalah
// PERSIS objek "yatim" yang Rule 49 sudah antisipasi (purge otomatis > 7
// hari, nol baris `pdt_upload_batch`) — nol aturan retensi baru dibutuhkan.
// ===========================================================================

export interface PdtSiapkanUploadHasil {
  clientPlatformId: number;
  /** Path OBJEK di bucket privat `pdt-raw` (Rule 44) — staging, BUKAN path final Rule 44. */
  stagingPath: string;
}

/**
 * siapkanUploadBatch — gerbang izin + path staging SEBELUM AM mengunggah
 * apa pun (mendahului Flow A langkah 2). Sama sekali tidak membaca isi
 * berkas — itu baru terjadi setelah AM selesai PUT ke Storage dan memanggil
 * `previewUploadBatch` dengan hasilnya.
 */
export async function siapkanUploadBatch(
  sql: Sql,
  actor: Actor,
  clientPlatformId: number,
): Promise<PdtSiapkanUploadHasil> {
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  if (!canUploadBatch(actor, lingkupDari(row))) throw new ForbiddenError();
  if (!platformKeVokabPdt(row.platform)) {
    throw new ValidationError(`[platform toko '${row.platform}' tidak didukung PDT — Tokopedia/Lazada/Others tetap manual (PDT-22)]`);
  }

  const stagingPath = `_staging/${row.client_id}/${clientPlatformId}/${randomUUID()}.zip`;
  return { clientPlatformId, stagingPath };
}

// ===========================================================================
// G1-09 sub-langkah 2a+2b-i+2b-ii(sebagian) — commit (Flow A langkah 6 sisi
// batch/berkas + baris fakta + langkah 7 rekonsiliasi shop-level Shopee +
// langkah 9 error path). PRD Flow A langkah 6 (BUKAN langkah 8 — langkah 8
// adalah skor/kuadran/usulan/prefill DI ATAS baris fakta, konsumen hilir yang
// belum dibangun, koreksi catatan sebelumnya di sini/HANDOFF_PDT_SESI13.md
// §1 butir 1) yang menulis "baris fakta sesuai whitelist (Rule 8)" —
// `shopee_ads_live` → `pdt_fact_ads` (modul pertama), `tt_video` →
// `pdt_fact_content` (modul kedua), `shopee_parent_sku`/`tt_orders` →
// `pdt_sku_master` (modul ketiga — lihat docblock `fakta.ts` untuk kenapa
// `pdt_sku_master`, bukan `shopee_live`/`shopee_video` seperti rekomendasi
// sesi lalu, yang keduanya ternyata BLOCKED begitu diinvestigasi), dan
// `tt_transaction_creator` → `pdt_fact_creator_period` (modul keempat —
// dipilih karena grain barisnya SUDAH per-kreator, nol ambiguitas kelas
// `shopee_ads_cpc`, yang investigasi sesi ini JUSTRU menemukan blocker BARU,
// lihat docblock `fakta.ts`), dan `shopee_ams_afiliasi` → `pdt_fact_creator_period`
// (modul KELIMA — sisi Shopee untuk tabel yang modul keempat baru mengisi
// sisi TikTok-nya; `shopee_ams_produk`, saudaranya di modul yang sama, TIDAK
// dipetakan KE SINI karena grainnya PER PRODUK, bukan per-kreator — TIDAK
// berarti tidak dipetakan sama sekali, lihat modul KEDELAPAN di bawah), dan
// `shopee_ads_search`/modul KETUJUH → `pdt_fact_ads`, dan `shopee_ams_produk`/
// modul KEDELAPAN (sesi 23) → `pdt_fact_sku_period` (lihat docblock
// `ekstrakBarisShopeeAmsProduk`, `fakta.ts` — `sku_id` NULL, `platform_product_id`
// diisi langsung dari `Kode Item`; blocker lama `sku_id NOT NULL` dibuka
// bersamaan dengan `G1-09-2BII-ADS-CPC-SKU`, migrasi
// `20261025010000_g1_09_2bii_ads_cpc_sku_platform_product_id.sql`), dan
// `shopee_live`/modul KESEMBILAN (sesi 24) → `pdt_fact_content` (lihat
// docblock `ekstrakBarisShopeeLive`, `fakta.ts` — identitas dari digit
// mentah `Waktu Mulai`, BUKAN `Informasi Streaming`, `G1-09-2BII-SHOPEELIVE`
// DITUTUP)
// adalah baris/tabel fakta yang benar-benar ditulis (sub-langkah 2b-ii, di
// bawah); modul-modul lain BELUM (peta kolomDipanen→tabel fakta untuk
// sisanya belum ada, pekerjaan besar tersendiri, lihat
// `docs/handoff/HANDOFF_PDT_SESI12.md`/`HANDOFF_PDT_SESI13.md`/
// `HANDOFF_PDT_SESI14.md`/`HANDOFF_PDT_SESI15.md`/`HANDOFF_PDT_SESI16.md`/
// `HANDOFF_PDT_SESI17.md`).
//
// **Keputusan: PIPELINE DIJALANKAN ULANG dari `storage_path` yang sama**
// (bukan menerima cache hasil `previewUploadBatch` dari klien) — pemanggil
// (route) mengunduh+mengekstrak+memparse ulang ZIP staging yang sama persis
// yang dipakai `/preview`, lalu memanggil fungsi di bawah dengan hasilnya.
// Alasan: (1) konsisten dengan seluruh pipeline G1-02..08 yang selalu
// menghitung ulang dari sumber, tidak pernah mempercayai angka yang
// dikirim balik klien (aturan rumah #4); (2) preview bisa dilakukan berkali-
// kali/beda sesi sebelum AM menekan submit final — cache di server/klien
// untuk itu adalah state tambahan yang tidak ada hari ini; (3) biaya parse
// ulang nol-berarti pada ukuran paket Rule 42 (≤50 MB, ≤40 entri, XLSX/CSV
// kecil). Didokumentasikan `docs/DECISIONS.md` 2026-09-14.
// ===========================================================================

/** AM menimpa deteksi satu berkas dari dropdown (PRD Flow A langkah 4, `moduleOptions` pratinjau). */
export interface PdtCommitOverride {
  nama: string;
  modulKode: string;
}

/**
 * Metadata paket ZIP yang SUDAH diketahui pemanggil (route) sebelum memanggil
 * fungsi ini — `packages/domain` tidak boleh membuka zip/Storage sendiri
 * (arah dependensi, lihat catatan G1-09 di kepala berkas). `entri` = entri
 * 'diproses' + 'ditolak' pagar (Rule 41) — seluruh entri NYATA dalam paket,
 * DI LUAR junk macOS (`entriDilewati`, dilewati tanpa peringatan) yang punya
 * kolomnya sendiri di `pdt_upload_batch.raw_entri_dilewati`.
 */
export interface PdtCommitRawMeta {
  sha256: string;
  bytes: number;
  entri: number;
  entriDilewati: number;
}

/**
 * Status `pdt_upload_batch` yang boleh ditulis commit ini. `'verified'`
 * (BARU sub-langkah 2b-i) lahir HANYA dari rekonsiliasi Shopee
 * shop-level-vs-per-SKU (Rule 13-14) yang lolos ambang — lihat catatan
 * rekonsiliasi di kepala `commitUploadBatch`. Batch yang identitasnya
 * cocok/tidak bisa divalidasi TAPI rekonsiliasinya tidak bisa/belum
 * dijalankan (TikTok — belum ada mesin shop-level-vs-per-SKU-nya; Shopee
 * tanpa `shopee_shop_stats`+`shopee_parent_sku` ber-status `ok` berdua)
 * berhenti di `'parsing'`, BUKAN otomatis `'verified'` — menunggu batch
 * berikutnya yang membawa berkas lengkap, atau sub-langkah 2b-ii (baris
 * fakta) menambah jalur lain.
 *
 * `'digantikan'` (G1-12, Rule 36, `docs/DECISIONS.md` 2026-09-18) — ditulis
 * HANYA oleh `commitUploadBatch` sendiri (jalur supersede otomatis di bawah),
 * tidak pernah oleh `resolveStatusIdentitasRekonsiliasi`/`reparsePdtBatch`
 * (keduanya tidak tahu apa-apa soal batch LAIN, murni menilai berkas yang
 * sedang diproses).
 */
export type PdtCommitStatus = 'parsing' | 'identitas_belum_terikat' | 'verified' | 'ditolak' | 'digantikan';

export interface PdtCommitBerkasHasil extends PdtPreviewBerkasHasil {
  /** `pdt_file.deteksi_oleh` — METODE yang dipakai (signature vs override AM), terisi apa pun hasilnya (termasuk yang berakhir `modulKode: null`). */
  deteksiOleh: 'tanda_tangan' | 'override_am';
}

export interface PdtCommitPersiapan {
  batchId: number;
  clientPlatformId: number;
  platform: pdt.PdtPlatform;
  status: PdtCommitStatus;
  alasanDitolak: string | null;
  /** `pdt_upload_batch.reconcile_delta_pct` — `null` bila rekonsiliasi tidak/belum dijalankan (lihat `PdtCommitStatus`), bukan berarti 0%. */
  reconcileDeltaPct: number | null;
  periodeMulai: string;
  periodeSelesai: string;
  berkas: readonly PdtCommitBerkasHasil[];
  identitas: PdtPreviewIdentitas;
  /** `pdt_upload_batch.menggantikan_batch_id` (G1-12, Rule 36) — batch `verified` LAMA yang baru saja digantikan ditandai `digantikan` (lihat docblock `commitUploadBatch`), `null` bila commit ini bukan penggantian (batch pertama untuk periode ini, atau hasilnya bukan `verified`). */
  menggantikanBatchId: number | null;
  /** Pasangan berkas rekonsiliasi yang belum ikut/gagal diparse — alasan batch berhenti di `parsing` (2026-12-11). */
  berkasKurang: readonly PdtBerkasKurang[];
  /** PDT-UPLOAD-PERBAIKAN — kosong bila tidak ada yang perlu diperbaiki. */
  perbaikan: readonly pdt.PdtPerbaikan[];
  /**
   * Path final Rule 44 (`{client_id}/{client_platform_id}/{periode_selesai}/{batch_id}.zip`).
   * Domain TIDAK mengunggah byte ke sini (tidak boleh menyentuh Storage) —
   * pemanggil (route) yang mengunggahnya (`unggahPdtRawObjek`, byte yang
   * sama sudah ada di memori dari mengunduh path staging), lalu memanggil
   * `markRawStored` dengan path yang SAMA ini.
   */
  rawPath: string;
}

/**
 * commitUploadBatch — Flow A langkah 6 (sisi batch/berkas) + langkah 9 (error
 * path identitas/periode). Menulis `pdt_upload_batch` + `pdt_file` dalam SATU
 * transaksi + satu baris `audit_log` (aturan rumah #3) — `pdt_upload_batch`
 * TIDAK memakai `sm_transition` (dicatat migrasi G1-01: "status ditulis
 * LANGSUNG oleh domain, preseden M19 dailyops"), jadi audit ditulis manual
 * di sini, bukan oleh mesin transisi.
 *
 * **Batas periode (Rule 5):** bila nol berkas berhasil diproses ATAU
 * berkas-berkas yang ada berasal dari bulan kalender berbeda, TIDAK ADA
 * baris `pdt_upload_batch` yang bisa ditulis sama sekali —
 * `periode_mulai`/`periode_selesai` NOT NULL di skema dan kedua kasus ini
 * tidak punya nilai yang sah untuk keduanya. Pemanggil menerima
 * `ValidationError` (400); paket ZIP yang sudah di-staging tetap ada di
 * bucket sebagai objek yatim yang dipurge otomatis Rule 49 (>7 hari) — AM
 * mengunggah ulang paket yang benar, bukan me-retry commit yang sama.
 *
 * **Identitas (Rule 2-4) TIDAK memblokir seperti periode** — `tolak` masih
 * menghasilkan baris batch (`status='ditolak'`, Flow A langkah 9: "tetap
 * tersimpan agar dapat didiagnosis TANPA UPLOAD ULANG"), karena periode
 * sudah diketahui sah di titik itu.
 *
 * **Rekonsiliasi (Rule 13-16, sub-langkah 2b-i) — Shopee (basis Siap Dikirim)
 * DAN TikTok, keduanya berdiri sendiri.** Berjalan HANYA ketika identitas
 * `cocok`/`tidak_dapat_divalidasi` (identitas `tolak`/`usulkan_ikat` tidak
 * masuk akal direkonsiliasi — batch belum tentu punya toko yang benar).
 * **Shopee**: butuh `shopee_shop_stats` + `shopee_parent_sku` KEDUANYA
 * `status='ok'`. Basis dipilih Rule 16 (default laporan klien = **Pesanan
 * Siap Dikirim** — basis Dibayar/PDT-19 adalah gerbang Product Exchange
 * TERPISAH, di luar cakupan gerbang Flow A ini). **Perbandingan pesanan
 * (separuh Rule 13) DILEWATI PERMANEN** — `G1-07-PERSKU-PESANAN` DITUTUP
 * `docs/DECISIONS.md` 2026-09-18 dengan jawaban NEGATIF DEFINITIF, bukan
 * kolom belum ditemukan: kolom `'Pesanan Dibuat'`/`'Pesanan Siap Dikirim'`
 * ADA di sample asli Fim Motor, tapi Σ-nya (baris parent saja) menyimpang
 * ≈12,8% dari shop-level — STRUKTURAL (satu order multi-produk dihitung
 * sekali di shop-level, sekali PER PRODUK di per-SKU), bukan sesuatu yang
 * bisa diperbaiki dengan sample lain atau filter baris tambahan. Mengaktifkan
 * perbandingan ini (seperti cabang TikTok di bawah) akan menolak KELIRU
 * setiap batch Shopee dengan order multi-produk (mayoritas toko nyata).
 * `rekonsiliasiGmvPesanan` menerima `perSkuPesanan`/`shopLevelPesanan`
 * opsional dan menilai HANYA dari GMV — dipanggil TANPA keduanya di sini,
 * sengaja, bukan sementara.
 * **TikTok**: butuh `tt_shop_analytics` + `tt_product_analytics` KEDUANYA
 * `status='ok'` — `G1-07-TIKTOK-REKONSILIASI` DITUTUP lewat sample asli
 * ("Tiktok - Avitaskin.zip"): BEDA dari Shopee, perbandingan pesanan TIDAK
 * dilewati — Σ `'Pesanan SKU'` per-SKU (`tt_product_analytics`) TERBUKTI
 * SAMA PERSIS dengan shop-level (`tt_shop_analytics`), sama seperti GMV
 * (lihat docblock `parseTiktokShopAnalytics`, `@cdps/core`
 * `pdt/rekonsiliasi.ts`, untuk bukti aritmetika lengkap). Lolos ambang ⇒
 * `status='verified'` — **`uq_pdt_upload_batch_verified`**
 * (partial unique index, Rule 36) menolak batch verified KEDUA untuk
 * `(client_platform_id, periode_mulai, periode_selesai)` yang sama; commit
 * ini menerjemahkan pelanggaran itu jadi `ValidationError` BI, bukan 500
 * mentah (lihat `catch` di bawah) — sisa (bukan mencegah) satu-satunya jalur
 * ini, karena jalur normalnya sekarang supersede otomatis (di bawah).
 *
 * **Jalur koreksi/supersede (G1-12, Rule 36 separuh kedua, `docs/DECISIONS.md`
 * 2026-09-18) — "submit kedua membuat batch baru dengan `menggantikan_batch_id`;
 * batch lama ditandai `digantikan`, bukan dihapus."** Bila hasil commit INI
 * (`status` di atas) adalah `'verified'` DAN sudah ada batch `'verified'` LAIN
 * untuk `(client_platform_id, periode_mulai, periode_selesai)` yang SAMA (satu
 * SELECT ... FOR UPDATE di dalam transaksi, mengunci baris itu sepanjang
 * transaksi ini — cegah race dua commit verified bersamaan untuk periode yang
 * sama, pola sama `konfirmasiIdentitasBatch`), batch lama itu ditandai
 * `status='digantikan'` (SATU baris `audit_log` tersendiri untuknya,
 * `action='pdt_batch_digantikan'`) dan batch baru ini ditulis dengan
 * `menggantikan_batch_id` menunjuk batch lama. Ini BUKAN opsi terpisah yang
 * AM pilih — endpoint upload sama sekali tidak menerima "batch mana yang
 * digantikan" (Flow A tidak berubah: AM cukup unggah ulang paket yang benar
 * untuk toko+periode yang sama). Bila hasil commit BUKAN `'verified'`
 * (`parsing`/`identitas_belum_terikat`/`ditolak`), TIDAK ADA supersede yang
 * terjadi sama sekali — batch verified lama (bila ada) dibiarkan berdiri APA
 * ADANYA, karena `uq_pdt_upload_batch_verified` hanya melarang DUA baris
 * verified sekaligus, dan upload yang gagal/belum lolos gerbang tidak berhak
 * menggantikan satu yang sudah terbukti benar. Pembaca fakta (`bacaFakta*`,
 * G3-01/G3-07/G3-08) SUDAH menyaring `status='verified'` secara eksplisit di
 * query masing-masing (diverifikasi `docs/backlog/PDT_BACKLOG.md` G3-08) —
 * batch `digantikan` otomatis tidak pernah terbaca sebagai sumber tanpa
 * perubahan apa pun di sisi baca; baris fakta (`pdt_fact_*`) sendiri
 * ber-scope `(client_platform_id, periode)`, BUKAN `batch_id` (delete-then-
 * insert/`ON CONFLICT DO UPDATE`, `tulisFaktaModulTerparse`), jadi menulis
 * fakta batch baru otomatis MENIMPA fakta batch lama untuk periode yang sama
 * — pola yang SAMA persis dengan reparse (G1-11), tidak ada mekanisme baru
 * yang diperlukan di sana. `retensi_sampai`/`retensi_alasan`/`legal_hold`
 * batch lama TIDAK disentuh (Rule 45 di luar cakupan Rule 36 — tidak ada
 * dasar PRD untuk mengubah retensi batch yang digantikan).
 */
interface PdtStatusRekonsiliasiHasil {
  status: PdtCommitStatus;
  alasanDitolak: string | null;
  reconcileDeltaPct: number | null;
  identitas: PdtPreviewIdentitas;
  identitasSumber: Record<string, unknown> | null;
}

/**
 * Identitas (Rule 2-4) + rekonsiliasi (Rule 13-16/PDT-16, "D-16") — diekstrak
 * dari `commitUploadBatch` (keputusan pemilik G1-11-REPARSE-RECOMPUTE-STATUS,
 * `docs/DECISIONS.md`: "reparse WAJIB ulang rekonsiliasi (D-16) + validasi
 * identity, status batch di-recompute dari hasil parse baru") supaya
 * `reparsePdtBatch` (Flow D) di bawah bisa memakai PERSIS logika yang sama
 * TANPA duplikasi — pola sama `tulisFaktaModulTerparse` (sesi 29, baris fakta).
 * Murni fungsi keputusan (nol tulis DB, nol pembacaan periode — periode
 * BUKAN bagian dari keputusan status/identitas/rekonsiliasi ini, lihat
 * `periode` terpisah di `commitUploadBatch`/docblock seksi G1-11).
 */
function resolveStatusIdentitasRekonsiliasi(
  platform: pdt.PdtPlatform,
  terparse: readonly BerkasTerparse[],
  hasilBerkas: readonly PdtPreviewBerkasHasil[],
  shopId: string | null,
  akunKontenToko: readonly string[] | null,
  pesanSalahToko: string | null = null,
): PdtStatusRekonsiliasiHasil {
  const resolusi = resolveIdentitasDanSumber(platform, terparse, shopId, akunKontenToko);
  const identitasSumber = resolusi.sumber;
  // Pengaman salah-toko TikTok (ID produk/hash ZIP, 2026-12-11) mengalahkan verdict identitas
  // non-blocking — ini satu-satunya jalan TikTok `ditolak` karena identitas sekarang.
  const identitas: PdtPreviewIdentitas = pesanSalahToko != null && resolusi.verdict.status !== 'tolak'
    ? { status: 'tolak', pesan: pesanSalahToko }
    : resolusi.verdict;

  let status: PdtCommitStatus = 'parsing';
  let alasanDitolak: string | null = null;
  let reconcileDeltaPct: number | null = null;
  if (identitas.status === 'tolak') {
    status = 'ditolak';
    alasanDitolak = identitas.pesan;
  } else if (identitas.status === 'usulkan_ikat') {
    status = 'identitas_belum_terikat';
  } else {
    // identitas.status 'cocok'/'tidak_dapat_divalidasi' — satu-satunya jalur yang boleh
    // mencoba rekonsiliasi (Rule 13-16, sub-langkah 2b-i). Lihat docblock fungsi ini untuk
    // cakupan (Shopee saja, basis Siap Dikirim, pesanan dilewati — G1-07-PERSKU-PESANAN).
    if (platform === 'shopee') {
      const shopStatsBerkas = terparse.find((b) => b.modul.kode === 'shopee_shop_stats');
      const parentSkuBerkas = terparse.find((b) => b.modul.kode === 'shopee_parent_sku');
      if (shopStatsBerkas && parentSkuBerkas) {
        const shopLevel = pdt.parseShopeeShopStatsBasisTerisolasi(shopStatsBerkas.aoa);
        if (shopLevel) {
          const perSkuGmv = pdt.sumShopeeParentSkuGmv(
            parentSkuBerkas.aoa, 'Penjualan (Pesanan Siap Dikirim) (IDR)', parentSkuBerkas.barisHeader,
          );
          const modulTerlibat = hasilBerkas
            .filter((b) => b.modulKode != null)
            // G1-08-SEBAGIAN: 'sebagian' punya kolom wajib lengkap (hanya kolom opsional/laporan
            // yang hilang) — sama layaknya 'ok' untuk keperluan rekonsiliasi Rule 13-16.
            .map((b) => ({ kode: b.modulKode as string, parseStatusOk: b.status === 'ok' || b.status === 'sebagian' }));
          const hasilRekon = pdt.rekonsiliasiGmvPesanan({ perSkuGmv, shopLevelGmv: shopLevel.gmv, modulTerlibat });
          if (hasilRekon.status === 'verified') {
            status = 'verified';
            reconcileDeltaPct = hasilRekon.deltaGmvPct;
          } else {
            status = 'ditolak';
            alasanDitolak = hasilRekon.pesan;
            reconcileDeltaPct = hasilRekon.deltaPct;
          }
        }
        // shopLevel absen (section 'Pesanan Siap Dikirim' tidak ada di berkas ini) — berhenti
        // di 'parsing', sama seperti pasangan berkas yang tidak lengkap (di bawah).
      }
      // Salah satu/keduanya absen atau bukan 'ok' — nol dasar untuk rekonsiliasi, berhenti di
      // 'parsing' menunggu batch berikutnya yang membawa keduanya lengkap.
    } else if (platform === 'tiktok') {
      // G1-07-TIKTOK-REKONSILIASI DITUTUP — `tt_shop_analytics` (shop-level) vs
      // `tt_product_analytics` (Σ per-SKU), KEDUA metrik (GMV DAN Pesanan SKU) TERVERIFIKASI
      // sample asli (lihat docblock `parseTiktokShopAnalytics`, `@cdps/core` `pdt/rekonsiliasi.ts`)
      // — beda dari Shopee yang harus melewati pesanan (G1-07-PERSKU-PESANAN).
      const shopStatsBerkas = terparse.find((b) => b.modul.kode === 'tt_shop_analytics');
      const productAnalyticsBerkas = terparse.find((b) => b.modul.kode === 'tt_product_analytics');
      if (shopStatsBerkas && productAnalyticsBerkas) {
        const shopLevel = pdt.parseTiktokShopAnalytics(shopStatsBerkas.aoa, shopStatsBerkas.barisHeader);
        if (shopLevel) {
          const perSku = pdt.sumTiktokProductAnalyticsGmv(productAnalyticsBerkas.aoa, productAnalyticsBerkas.barisHeader);
          const modulTerlibat = hasilBerkas
            .filter((b) => b.modulKode != null)
            // G1-08-SEBAGIAN: 'sebagian' punya kolom wajib lengkap (hanya kolom opsional/laporan
            // yang hilang) — sama layaknya 'ok' untuk keperluan rekonsiliasi Rule 13-16.
            .map((b) => ({ kode: b.modulKode as string, parseStatusOk: b.status === 'ok' || b.status === 'sebagian' }));
          const hasilRekon = pdt.rekonsiliasiGmvPesanan({
            perSkuGmv: perSku.gmv, shopLevelGmv: shopLevel.gmv,
            perSkuPesanan: perSku.pesanan, shopLevelPesanan: shopLevel.pesanan,
            modulTerlibat,
          });
          if (hasilRekon.status === 'verified') {
            status = 'verified';
            reconcileDeltaPct = hasilRekon.deltaGmvPct;
          } else {
            status = 'ditolak';
            alasanDitolak = hasilRekon.pesan;
            reconcileDeltaPct = hasilRekon.deltaPct;
          }
        }
        // shopLevel absen (kolom 'GMV'/'Pesanan SKU' tidak ditemukan di berkas ini) — berhenti
        // di 'parsing', sama seperti pasangan berkas yang tidak lengkap (di bawah).
      }
      // Salah satu/keduanya absen atau bukan 'ok' — nol dasar untuk rekonsiliasi, berhenti di
      // 'parsing' menunggu batch berikutnya yang membawa keduanya lengkap.
    }
  }

  return { status, alasanDitolak, reconcileDeltaPct, identitas, identitasSumber };
}

export async function commitUploadBatch(
  sql: Sql,
  actor: Actor,
  clientPlatformId: number,
  berkasInput: readonly PdtPreviewBerkasInput[],
  overrides: readonly PdtCommitOverride[],
  now: Date = new Date(),
  opsi: { rawSha256?: string | null } = {},
): Promise<PdtCommitPersiapan> {
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  if (!canUploadBatch(actor, lingkupDari(row))) throw new ForbiddenError();

  const platform = platformKeVokabPdt(row.platform);
  if (!platform) {
    throw new ValidationError(`[platform toko '${row.platform}' tidak didukung PDT — Tokopedia/Lazada/Others tetap manual (PDT-22)]`);
  }

  const modulValidUntukPlatform = new Set(pdt.PDT_MODULES.filter((m) => m.platform === platform).map((m) => m.kode));
  const overrideByNama = new Map<string, string>();
  for (const o of overrides) {
    if (!modulValidUntukPlatform.has(o.modulKode)) {
      throw new ValidationError(`[modul '${o.modulKode}' bukan modul platform toko ini, pilih dari daftar modul yang tersedia]`);
    }
    overrideByNama.set(o.nama, o.modulKode);
  }

  const hasilBerkas: PdtCommitBerkasHasil[] = [];
  const terparse: BerkasTerparse[] = [];
  for (const b of berkasInput) {
    const overrideKode = overrideByNama.get(b.nama);
    // Override hanya berlaku untuk berkas yang benar-benar terekstrak (b.aoa != null) — berkas
    // ditolakPagar/decodeGagal tidak punya sheet untuk diparse ulang dengan modul apa pun.
    const berlakuOverride = overrideKode != null && b.aoa != null;
    // `aoa` DIKOREKSI ke sheet `namaSheet` modul override (G1-09-SHEET-BUKAN-PERTAMA) —
    // tanpa ini, AM yang meng-override ke modul ber-sheet-spesifik (mis. `shopee_live`)
    // akan tetap membaca sheet yang deteksi OTOMATIS pilih (biasanya sheet pertama),
    // BUKAN sheet yang modul override itu sungguhan minta.
    const efektif: PdtPreviewBerkasInput = berlakuOverride
      ? { ...b, aoa: aoaUntukModulEfektif(b, overrideKode), modulTerdeteksi: overrideKode, ambiguous: false, matches: [overrideKode] }
      : b;
    const { hasil, terparse: t } = bangunSatuPreviewBerkas(efektif);
    hasilBerkas.push({ ...hasil, deteksiOleh: berlakuOverride ? 'override_am' : 'tanda_tangan' });
    if (t) terparse.push(t);
  }

  const periode = resolvePeriodePreview(platform, terparse);

  if (periode == null) {
    throw new ValidationError('[tidak ada satu pun berkas dalam paket yang berhasil diproses — periksa kembali paket ZIP sebelum mengunggah ulang]');
  }
  if (periode.status === 'tolak') {
    throw new ValidationError(periode.pesan);
  }

  const pesanSalahToko = platform === 'tiktok'
    ? await periksaPengamanSalahTokoTiktok(sql, clientPlatformId, terparse, opsi.rawSha256 ?? null)
    : null;
  const { status, alasanDitolak, reconcileDeltaPct, identitas, identitasSumber } =
    resolveStatusIdentitasRekonsiliasi(platform, terparse, hasilBerkas, row.shop_id, row.akun_konten_toko, pesanSalahToko);
  const perbaikan = susunPerbaikanBatch(platform, status, alasanDitolak, hasilBerkas, {
    modulOtomatis: new Map(berkasInput.map((b) => [b.nama, b.modulTerdeteksi])),
  });

  // 2026-12-11 — batch `ditolak` (identitas/pengaman salah-toko ATAU rekonsiliasi gagal) TIDAK
  // PERNAH menulis baris fakta. Baris `pdt_fact_*` ber-kunci (toko, periode) dan di-upsert —
  // sebelumnya batch yang ditolak rekonsiliasi tetap menulis fakta dan bisa MENIMPA fakta batch
  // verified untuk periode yang sama, lalu terbaca laporan/Master Deck.
  const terparseFakta = status === 'ditolak' ? [] : terparse;

  // Q-3 (docs/DECISIONS.md 2026-09-13): pdt_fact_ads.periode adalah AWAL BULAN, bukan
  // periode.mulai apa adanya (yang bisa jatuh di tengah bulan bila berkas tidak membawa
  // preamble tanggal presisi) — supaya partisi bulanan nanti (bila diperlukan) = DDL murni.
  const periodeAwalBulan = `${periode.mulai.slice(0, 7)}-01`;

  const berkasAdsLive = terparseFakta.filter((b) => b.modul.kode === 'shopee_ads_live');
  // G1-09 sub-langkah 2b-ii — modul KEENAM, `shopee_ads_cpc` → `pdt_fact_ads`
  // (lihat docblock `ekstrakBarisShopeeAdsCpc`, `@cdps/core` `pdt/fakta.ts`, untuk
  // kenapa blocker grain `G1-09-2BII-ADS-CPC` — terbuka sejak sesi 13 — akhirnya
  // terjawab sesi ini: sample asli Fim Motor).
  const berkasAdsCpc = terparseFakta.filter((b) => b.modul.kode === 'shopee_ads_cpc');
  // G1-09 sub-langkah 2b-ii — modul KETUJUH (sesi 22), `shopee_ads_search` → `pdt_fact_ads`
  // (lihat docblock `ekstrakBarisShopeeAdsSearch`, `@cdps/core` `pdt/fakta.ts`, untuk kenapa
  // blocker `G1-09-2BII-ADS-SEARCH` — "nol kolom biaya/identitas" — ditutup sesi ini).
  const berkasAdsSearch = terparseFakta.filter((b) => b.modul.kode === 'shopee_ads_search');
  const berkasTtVideo = terparseFakta.filter((b) => b.modul.kode === 'tt_video');
  // M9-OA-4 (`docs/DECISIONS.md` 2026-09-17) — `tt_affiliate_video` → `pdt_fact_content`
  // (lihat docblock `ekstrakBarisTtAffiliateVideo`, `@cdps/core` `pdt/fakta.ts`).
  const berkasTtAffiliateVideo = terparseFakta.filter((b) => b.modul.kode === 'tt_affiliate_video');
  // G1-09 sub-langkah 2b-ii — modul KETIGA, `shopee_parent_sku`/`tt_orders` → `pdt_sku_master`
  // (lihat docblock `ekstrakBarisSkuMasterShopeeParentSku`/`ekstrakBarisSkuMasterTtOrders`,
  // `@cdps/core` `pdt/fakta.ts`, untuk kenapa modul ini — bukan `shopee_live`/`shopee_video`
  // seperti rekomendasi sesi lalu — dan kenapa `tt_orders` SENDIRIAN, bukan digabung
  // `tt_transaction_product` seperti Rule 18 harfiah).
  const berkasParentSkuUntukMaster = terparseFakta.filter((b) => b.modul.kode === 'shopee_parent_sku');
  const berkasTtOrders = terparseFakta.filter((b) => b.modul.kode === 'tt_orders');
  // G1-09 sub-langkah 2b-ii — modul KEEMPAT, `tt_transaction_creator` → `pdt_fact_creator_period`
  // (lihat docblock `ekstrakBarisKreatorTtTransactionCreator`, `@cdps/core` `pdt/fakta.ts`).
  const berkasTtTransactionCreator = terparseFakta.filter((b) => b.modul.kode === 'tt_transaction_creator');
  // G1-09 sub-langkah 2b-ii — modul KELIMA, `shopee_ams_afiliasi` → `pdt_fact_creator_period`
  // (lihat docblock `ekstrakBarisKreatorShopeeAmsAfiliasi`, `@cdps/core` `pdt/fakta.ts`) — sisi
  // Shopee untuk tabel yang modul KEEMPAT (TikTok) baru mengisi.
  const berkasShopeeAmsAfiliasi = terparseFakta.filter((b) => b.modul.kode === 'shopee_ams_afiliasi');
  // G1-09 sub-langkah 2b-ii — modul KEDELAPAN (sesi 23), `shopee_ams_produk` → `pdt_fact_sku_period`
  // (lihat docblock `ekstrakBarisShopeeAmsProduk`, `@cdps/core` `pdt/fakta.ts`) — `G1-09-2BII-
  // ADS-CPC-SKU` DITUTUP sesi ini membuka blocker `sku_id NOT NULL` yang menahan modul ini sejak
  // lahir (HANDOFF_PDT_SESI21.md §1: "BLOCKED TOTAL").
  const berkasShopeeAmsProduk = terparseFakta.filter((b) => b.modul.kode === 'shopee_ams_produk');
  // G1-09 sub-langkah 2b-ii — modul KESEMBILAN (sesi 24), `shopee_live` → `pdt_fact_content`
  // (lihat docblock `ekstrakBarisShopeeLive`, `@cdps/core` `pdt/fakta.ts`) — `G1-09-2BII-
  // SHOPEELIVE` DITUTUP sesi ini (`Waktu Mulai` sebagai identitas, bukan `Informasi Streaming`).
  const berkasShopeeLive = terparseFakta.filter((b) => b.modul.kode === 'shopee_live');
  // G1-09 sub-langkah 2b-ii — modul KESEPULUH, `tt_live` → `pdt_fact_content` (lihat
  // docblock `ekstrakBarisTtLive`, `@cdps/core` `pdt/fakta.ts`) — `G1-09-2BII-TTLIVE`
  // DITUTUP (sample asli "Tiktok - Avitaskin.zip": `ID Kreator` + `Waktu Live` menit
  // presisi TERBUKTI 100% unik, pola sama `shopee_live`/`Waktu Mulai`).
  const berkasTtLive = terparseFakta.filter((b) => b.modul.kode === 'tt_live');
  // Sesi 34 (riset G2-01) — `tt_shop_analytics` → `pdt_fact_shop_daily` (lihat docblock
  // `ekstrakBarisShopDailyTiktok`, `@cdps/core` `pdt/fakta.ts`).
  const berkasShopStatsTiktok = terparseFakta.filter((b) => b.modul.kode === 'tt_shop_analytics');
  // F-01 (M20 R8) — `tt_shop_analytics_tokopedia` → `pdt_fact_shop_daily`, `kanal = 'tokopedia'`
  // (lihat docblock `ekstrakBarisShopDailyTokopedia`, `@cdps/core` `pdt/fakta.ts`). Berkas ini
  // menumpang batch TikTok Shop yang sama (`identitas.status`/gerbang penerimaan TIDAK
  // memeriksanya — nol reconciliation Tokopedia, R8 tidak memintanya), jadi filter di sini
  // SAMA gerbang `identitas.status === 'tolak'` yang dipakai seluruh modul lain.
  const berkasShopStatsTokopedia = terparseFakta.filter((b) => b.modul.kode === 'tt_shop_analytics_tokopedia');
  // Sesi 34 lanjutan (G1-09-2BII-SHOPDAILY-SHOPEE) — `shopee_shop_stats` → `pdt_fact_shop_daily`,
  // TIGA basis sekaligus lewat `b.sheets` (lihat docblock `ekstrakBarisShopDailyShopee`).
  const berkasShopStatsShopee = terparseFakta.filter((b) => b.modul.kode === 'shopee_shop_stats');
  // 2026-09-16 — `tt_ads_product`/`tt_ads_live` → `pdt_fact_ads` (lihat docblock
  // `ekstrakBarisTtAdsProduct`/`ekstrakBarisTtAdsLive`, `@cdps/core` `pdt/fakta.ts`,
  // untuk kenapa dibangun KONSERVATIF tanpa sample asli — keputusan pemilik via
  // `AskUserQuestion`, docs/DECISIONS.md).
  // TT-ADS-GMVMAX-KAMPANYE (2026-09-30): format ringkasan per kampanye ikut jalur yang sama.
  const berkasTtAdsProduct = terparseFakta.filter((b) => MODUL_TT_ADS_PRODUCT.has(b.modul.kode));
  const berkasTtAdsLive = terparseFakta.filter((b) => MODUL_TT_ADS_LIVE.has(b.modul.kode));
  // F-03 (M20 R9) — empat modul TTAM → `pdt_fact_ads` (lihat docblock
  // `ekstrakBarisTtamVideoViews`/`ekstrakBarisTtamConsideration`/`_Follows`/
  // `_Showcase`, `@cdps/core` `pdt/fakta.ts`).
  const berkasTtamVideoViews = terparseFakta.filter((b) => b.modul.kode === 'tt_ads_manager_videoviews');
  const berkasTtamConsideration = terparseFakta.filter((b) => b.modul.kode === 'tt_ads_manager_consideration');
  const berkasTtamFollows = terparseFakta.filter((b) => b.modul.kode === 'tt_ads_manager_follows');
  const berkasTtamShowcase = terparseFakta.filter((b) => b.modul.kode === 'tt_ads_manager_showcase');
  // G2-01-KUADRAN-SKU langkah 1 — `tt_product_analytics` → `pdt_fact_sku_period` (lihat
  // docblock `ekstrakBarisTtProductAnalytics`, `@cdps/core` `pdt/fakta.ts`) — sisi TikTok
  // untuk tabel yang sebelumnya hanya diisi Shopee (`shopee_ams_produk`, modul KEDELAPAN).
  const berkasTtProductAnalytics = terparseFakta.filter((b) => b.modul.kode === 'tt_product_analytics');
  // G2-01-SHOPEE-KESEHATAN-WRITER — `shopee_kesehatan` → `pdt_fact_kesehatan_penalti`
  // (lihat docblock `ekstrakBarisKesehatanShopee`, `@cdps/core` `pdt/fakta.ts`) — modul
  // ini terdaftar+terdeteksi sejak awal, tapi belum pernah punya penulis fakta sama sekali.
  const berkasShopeeKesehatan = terparseFakta.filter((b) => b.modul.kode === 'shopee_kesehatan');
  // G3-02a — `shopee_chat` → `pdt_fact_layanan_chat` (lihat docblock
  // `ekstrakBarisLayananChatShopee`, `@cdps/core` `pdt/fakta.ts`) — modul ini
  // terdaftar+terdeteksi sejak G1-09 sub-2b-ii, tapi belum pernah punya
  // penulis fakta sama sekali sampai tiket ini.
  const berkasShopeeChat = terparseFakta.filter((b) => b.modul.kode === 'shopee_chat');
  // G4-03 aksi 4 — `shopee_diskon`/`shopee_flash_sale` → `pdt_fact_promo` (lihat
  // docblock `ekstrakBarisPromoDiskonShopee`/`ekstrakBarisPromoFlashSaleShopee`,
  // `@cdps/core` `pdt/fakta.ts`). Dua modul terakhir yang terdaftar+terdeteksi sejak
  // G1-02 tapi nol penulis fakta — pola sama `shopee_kesehatan` (G2-01) dan
  // `shopee_chat` (G3-02a) sebelumnya.
  const berkasShopeeDiskon = terparseFakta.filter((b) => b.modul.kode === 'shopee_diskon');
  const berkasShopeeFlashSale = terparseFakta.filter((b) => b.modul.kode === 'shopee_flash_sale');
  // 2026-11-12 (`docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md`) —
  // `meta_ads` → `pdt_fact_ads` sumber `meta_ads`; `shopee_video_ringkasan` →
  // `pdt_fact_video_periode`. Gerbang identitas SAMA modul lain.
  const berkasMetaAds = terparseFakta.filter((b) => b.modul.kode === 'meta_ads');
  const berkasShopeeVideoRingkasan = terparseFakta.filter((b) => b.modul.kode === 'shopee_video_ringkasan');

  // Rule 45 — 120 hari untuk SEMUA status (2026-12-11: batch `ditolak` dulu 30 hari; disamakan supaya
  // batch yang ditolak masih bisa diproses ulang sesudah perbaikan). `retensi_alasan` tetap
  // membedakan 'ditolak'. Diperpanjang belakangan (G1-10/2b-ii), tidak pernah diperpendek.
  const retensiHari = 120;
  const retensiSampai = tz.addDaysToDate(tz.dateString(now), retensiHari);
  const retensiAlasan = status === 'ditolak' ? 'ditolak' : 'default';

  let batchId: number;
  let menggantikanBatchId: number | null = null;
  try {
    batchId = await withTransaction(sql, async (tx) => {
      // G1-12 (Rule 36 separuh kedua, docs/DECISIONS.md 2026-09-18) — supersede
      // otomatis: HANYA saat commit INI menghasilkan 'verified' (jalur satu-satunya
      // yang bisa membentur uq_pdt_upload_batch_verified). `for update` mengunci
      // baris batch lama sepanjang transaksi ini — pola sama `konfirmasiIdentitasBatch`
      // — mencegah dua commit 'verified' bersamaan untuk periode yang sama saling
      // lolos gerbang ini lalu berdua membentur unique index.
      if (status === 'verified') {
        const existing = await tx<{ id: number }[]>`
          select id from pdt_upload_batch
           where client_platform_id = ${clientPlatformId}
             and periode_mulai = ${periode.mulai}::date and periode_selesai = ${periode.selesai}::date
             and status = 'verified'
           for update`;
        if (existing[0]) menggantikanBatchId = existing[0].id;
      }

      // Baris lama ditandai 'digantikan' SEBELUM baris baru disisipkan sebagai 'verified' — bukan
      // sebaliknya. `uq_pdt_upload_batch_verified` diperiksa PER PERNYATAAN (bukan deferred), jadi
      // menyisipkan baris 'verified' baru SELAGI baris lama masih 'verified' membentur index itu
      // sendiri walau baris lama akan segera diturunkan sesudahnya — urutan ini menghindarinya sama
      // sekali alih-alih bergantung pada backstop `catch` di bawah.
      if (menggantikanBatchId != null) {
        await tx`update pdt_upload_batch set status = 'digantikan' where id = ${menggantikanBatchId}`;
      }

      const rows = await tx<{ id: number }[]>`
        insert into pdt_upload_batch
          (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
           alasan_ditolak, reconcile_delta_pct, parser_versi, identitas_sumber, retensi_sampai,
           retensi_alasan, menggantikan_batch_id, dibuat_oleh)
        values
          (${row.client_id}, ${clientPlatformId}, ${platform}, ${periode.mulai}::date, ${periode.selesai}::date,
           ${status}, ${alasanDitolak}, ${reconcileDeltaPct}, ${pdt.PDT_PARSER_VERSI}, ${tx.json(identitasSumber as never)},
           ${retensiSampai}::date, ${retensiAlasan}, ${menggantikanBatchId}, ${actor.employeeId})
        returning id`;
      const id = rows[0].id;

      if (menggantikanBatchId != null) {
        await executors(tx).audit.insertAudit({
          entityType: 'pdt_upload_batch',
          entityId: String(menggantikanBatchId),
          actorEmployeeId: actor.employeeId,
          action: 'pdt_batch_digantikan',
          beforeJson: { status: 'verified' },
          afterJson: { status: 'digantikan', menggantikan_batch_id: id },
          createdBy: actor.employeeId,
        });
      }

      for (const b of hasilBerkas) {
        // ditolakPagar/gagalEkstrak — nol bytes sungguhan dibaca (sha256/bytes null di sumbernya),
        // TIDAK dipersist sebagai pdt_file (sha256/bytes NOT NULL di skema, dan genuinely tidak
        // diketahui) — tetap terlihat di respons commit ini untuk request yang sama, didiagnosis
        // dari pesan sha256=null/bytes=null di sana; docs/DECISIONS.md 2026-09-14.
        if (b.sha256 == null || b.bytes == null) continue;
        // G1-08-SEBAGIAN (docs/DECISIONS.md, opsi (a) diketok pemilik): 'sebagian' sekarang
        // punya pemicu (kolom opsional hilang, kolom wajib lengkap) — dipetakan apa adanya,
        // bukan diturunkan paksa ke 'gagal' seperti sebelumnya.
        const parseStatusDb = b.status === 'ok' || b.status === 'sebagian' ? b.status : 'gagal';
        await tx`
          insert into pdt_file
            (batch_id, modul_kode, nama_entri, sha256, bytes, baris_header, deteksi_oleh,
             kolom_dipanen, kolom_baru, parse_status, parse_error)
          values
            (${id}, ${b.modulKode}, ${b.nama}, ${b.sha256}, ${b.bytes}, ${b.barisHeader ?? 0}, ${b.deteksiOleh},
             ${b.kolomDipanen}, ${[...b.kolomBaru]}, ${parseStatusDb}, ${parseStatusDb === 'ok' ? null : b.pesan})`;
      }

      // G1-09 sub-langkah 2b-ii / G1-11 (reparse) — baris fakta tertipe, SEMBILAN modul,
      // diekstrak ke `tulisFaktaModulTerparse` (di bawah `commitUploadBatch`) supaya
      // `reparsePdtBatch` (Flow D) bisa memakai PERSIS SQL yang sama tanpa duplikasi —
      // lihat docblock fungsi itu untuk rincian per modul (delete-then-insert vs
      // ON CONFLICT DO UPDATE, kenapa masing-masing).
      await tulisFaktaModulTerparse(tx, {
        id, clientPlatformId, periodeAwalBulan, akunKontenToko: row.akun_konten_toko, now,
        berkasAdsLive, berkasAdsCpc, berkasAdsSearch, berkasTtVideo, berkasShopeeLive, berkasTtLive,
        berkasTtAffiliateVideo, shopIdTersimpan: row.shop_id,
        berkasShopStatsTiktok, berkasShopStatsTokopedia, berkasShopStatsShopee, berkasParentSkuUntukMaster, berkasTtOrders, berkasTtTransactionCreator,
        berkasShopeeAmsAfiliasi, berkasShopeeAmsProduk, berkasTtAdsProduct, berkasTtAdsLive,
        berkasTtamVideoViews, berkasTtamConsideration, berkasTtamFollows, berkasTtamShowcase, berkasTtProductAnalytics,
        berkasShopeeKesehatan, berkasShopeeChat, berkasShopeeDiskon, berkasShopeeFlashSale,
        berkasMetaAds, berkasShopeeVideoRingkasan,
        hanyaFaktaHarian: batchHanyaFaktaHarian(periode.mulai, periode.selesai),
      });

      // G4-03 Tahap 1 (Flow C langkah 1) — mesin verdict Shopee, HANYA saat batch
      // ini benar-benar verified. Di dalam transaksi yang sama: gagal ⇒ ikut rollback
      // bersama penulisan batch, bukan status setengah-jadi.
      if (platform === 'shopee' && status === 'verified') {
        await pdtVerdict.evaluasiVerdictShopee(tx, id, clientPlatformId, periodeAwalBulan);
      }

      await executors(tx).audit.insertAudit({
        entityType: 'pdt_upload_batch',
        entityId: String(id),
        actorEmployeeId: actor.employeeId,
        action: 'pdt_batch_committed',
        beforeJson: null,
        afterJson: {
          status, platform, periode_mulai: periode.mulai, periode_selesai: periode.selesai,
          jumlah_berkas: hasilBerkas.length, identitas_status: identitas.status, reconcile_delta_pct: reconcileDeltaPct,
          menggantikan_batch_id: menggantikanBatchId, perbaikan,
        },
        createdBy: actor.employeeId,
      });

      return id;
    });
  } catch (e) {
    // uq_pdt_upload_batch_verified (Rule 36) — SISA jalur ini sekarang murni backstop race:
    // jalur NORMAL (G1-12, di atas) sudah menyupersede batch verified lama SEBELUM insert,
    // di bawah `for update` yang sama, jadi konflik ini seharusnya nyaris tidak pernah
    // tersentuh lagi — hanya bisa terjadi bila DUA commit 'verified' untuk periode yang SAMA
    // benar-benar bersamaan dan salah satu commit terjadi TEPAT di antara SELECT ... FOR UPDATE
    // pemenang dan baris lama itu benar-benar ditandai 'digantikan'. BI, bukan 500 mentah.
    if (isUniqueViolation(e)) {
      throw new ValidationError(
        `[batch verified untuk toko dan periode ${periode.mulai} s.d. ${periode.selesai} ini sudah ada — coba unggah ulang]`,
      );
    }
    if (isNumericOutOfRange(e)) throw new ValidationError(PESAN_ANGKA_DI_LUAR_JANGKAUAN);
    throw e;
  }

  await beritahuPerbaikanUpload(sql, {
    batchId, status, perbaikan, actor: actor.employeeId, pengunggah: actor.employeeId,
  });

  return {
    batchId,
    clientPlatformId,
    platform,
    status,
    alasanDitolak,
    reconcileDeltaPct,
    menggantikanBatchId,
    periodeMulai: periode.mulai,
    periodeSelesai: periode.selesai,
    berkas: hasilBerkas,
    identitas,
    berkasKurang: berkasKurangUntukRekonsiliasi(platform, hasilBerkas),
    perbaikan,
    rawPath: `${row.client_id}/${clientPlatformId}/${periode.selesai}/${batchId}.zip`,
  };
}

/**
 * Tautan notifikasi `pdt.upload.perlu_perbaikan`: halaman Upload PDT dengan toko
 * dan batch-nya sudah terpilih. `nama`/`periode`/`hal`/`jumlah` hanya ditampilkan
 * inbox — `hal` lalu `nama` dibuang bila tautan melewati varchar(255).
 */
export function deepLinkUploadPdt(input: {
  clientId: string; clientPlatformId: number; batchId: number; namaKlien: string;
  periodeMulai: string; periodeSelesai: string; hal: string; jumlah: number;
}): string {
  const q = new URLSearchParams({
    client: input.clientId, platform: String(input.clientPlatformId), batch: String(input.batchId),
    periode: `${input.periodeMulai}_${input.periodeSelesai}`, jumlah: String(input.jumlah),
    nama: input.namaKlien, hal: input.hal,
  });
  const tautan = () => `/account/pdt/upload?${q.toString()}`;
  for (const k of ['hal', 'nama']) {
    if (tautan().length <= 255) break;
    q.delete(k);
  }
  return tautan();
}

/**
 * beritahuPerbaikanUpload (PDT-UPLOAD-PERBAIKAN, katalog v35) — memberi tahu
 * pengunggah, AM pemilik klien, dan Lead Account (Lead yang timnya memuat AM
 * itu) bahwa batch ini harus diperbaiki.
 *
 * Notifikasi lama yang belum dibaca untuk toko + periode yang SAMA ditandai
 * terbaca lebih dulu: unggahan terbaru yang berlaku, jadi inbox memuat paling
 * banyak satu notifikasi per toko + periode, dan hilang sendiri begitu unggahan
 * pengganti beres.
 *
 * Dijalankan SESUDAH transaksi batch, dan kegagalannya hanya dicatat di log:
 * unggahan yang sudah tersimpan tidak boleh gagal karena notifikasi (preseden
 * evaluasi Product Exchange di route commit). Alasan lengkapnya tetap terbaca
 * di Riwayat Batch.
 */
async function beritahuPerbaikanUpload(
  sql: Sql,
  input: { batchId: number; status: PdtCommitStatus; perbaikan: readonly pdt.PdtPerbaikan[]; actor: string; pengunggah: string },
): Promise<void> {
  try {
    await withTransaction(sql, async (tx) => {
      const [b] = await tx<{ client_id: string; client_platform_id: string; toko: string; assigned_am_id: string | null; mulai: string; selesai: string }[]>`
        select b.client_id, b.client_platform_id, c.toko, c.assigned_am_id,
               to_char(b.periode_mulai, 'YYYY-MM-DD') as mulai, to_char(b.periode_selesai, 'YYYY-MM-DD') as selesai
          from pdt_upload_batch b
          join clients c on c.id = b.client_id
         where b.id = ${input.batchId}`;
      await tx`
        select mark_notification_read(n.id, n.recipient_employee_id)
          from pdt_upload_batch b
          join notifications n on n.entity_type = 'pdt_upload_batch' and n.entity_id = b.id::text
         where b.client_platform_id = ${b.client_platform_id}
           and b.periode_mulai = ${b.mulai}::date and b.periode_selesai = ${b.selesai}::date
           and n.event_type = ${notification.EVENTS.PdtUploadPerluPerbaikan}
           and n.read_at is null`;
      if (!pdt.perluNotifPerbaikan(input.status, input.perbaikan)) return;
      const leads = await leadAccountDari(tx, b.assigned_am_id);
      await notification.emit(executors(tx).notify, {
        event: notification.EVENTS.PdtUploadPerluPerbaikan,
        entityType: 'pdt_upload_batch',
        entityId: String(input.batchId),
        actor: input.actor,
        // Pengunggah justru penerima utamanya, jadi aktor TIDAK dikecualikan.
        notifyActor: true,
        explicitRecipients: [input.pengunggah, ...(b.assigned_am_id ? [b.assigned_am_id] : []), ...leads],
        deepLink: deepLinkUploadPdt({
          clientId: b.client_id, clientPlatformId: Number(b.client_platform_id), batchId: Number(input.batchId), namaKlien: b.toko,
          periodeMulai: b.mulai, periodeSelesai: b.selesai, hal: input.perbaikan[0].judul, jumlah: input.perbaikan.length,
        }),
      });
    });
  } catch (e) {
    console.error(`[pdt] notifikasi perbaikan batch ${input.batchId} gagal dikirim`, e);
  }
}

/**
 * Lead Account aktif yang tim aktifnya memuat AM ini — cakupan yang sama dengan
 * `permission.isTeamLeadOf`. Level dibaca dari `employee_claims()` karena Lead
 * bisa berasal dari layered role, bukan jabatan. AM tanpa Lead ⇒ kosong.
 */
async function leadAccountDari(sql: Queryable, ownerAm: string | null): Promise<string[]> {
  if (!ownerAm) return [];
  const rows = await sql<{ lead: string }[]>`
    select t.lead_employee_id as lead
      from lead_team_members t
      join employees e on e.employee_id = t.lead_employee_id and e.status_aktif
     where t.member_employee_id = ${ownerAm} and t.aktif
       and public.employee_claims(t.lead_employee_id)->>'level' = ${permission.LevelLead}
       and public.employee_claims(t.lead_employee_id)->>'division' = ${ACCOUNT_DIVISION}
     order by 1`;
  return rows.map((r) => r.lead);
}

/** True untuk Postgres unique-violation (SQLSTATE 23505) — pola sama `report.ts`/`vendor.ts`/`client-portal-auth.ts`. */
function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505';
}

/**
 * True untuk Postgres numeric-value-out-of-range (SQLSTATE 22003) — satu sel
 * yang tidak muat di kolom fakta membatalkan SELURUH transaksi commit/reparse.
 *
 * Insiden 2026-09-21 (`docs/DECISIONS.md`): `pdt_fact_ads.roas numeric(8,3)`
 * tumpah pada baris iklan berbiaya nyaris nol, dan AM hanya melihat "internal
 * server error" — nol petunjuk berkas/kolom mana. Kolomnya sudah dilebarkan
 * (migrasi `20261127010000`) dan `@cdps/core` `roasTersimpan` memagari ROAS di
 * sisi kode, jadi jalur ini kini backstop: kalau kolom fakta LAIN kelak tumpah,
 * yang muncul pesan BI yang bisa dilaporkan, bukan 500 buta.
 */
function isNumericOutOfRange(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === '22003';
}

/** Pesan BI bersama `commitUploadBatch`/`reparsePdtBatch` untuk SQLSTATE 22003 (lihat `isNumericOutOfRange`). */
const PESAN_ANGKA_DI_LUAR_JANGKAUAN =
  '[ada angka di paket ini yang di luar jangkauan kolom fakta, batch tidak disimpan — laporkan nama toko dan periodenya ke tim teknis]';

interface TulisFaktaModulTerparseInput {
  id: number;
  clientPlatformId: number;
  periodeAwalBulan: string;
  akunKontenToko: readonly string[] | null;
  now: Date;
  berkasAdsLive: readonly BerkasTerparse[];
  berkasAdsCpc: readonly BerkasTerparse[];
  berkasAdsSearch: readonly BerkasTerparse[];
  berkasTtVideo: readonly BerkasTerparse[];
  berkasTtAffiliateVideo: readonly BerkasTerparse[];
  /** Gerbang "satu berkas = satu toko" untuk `tt_affiliate_video` (keputusan pemilik (b), `docs/DECISIONS.md` 2026-09-17) — `null` bila toko belum terikat, yang berarti gerbangnya tidak menyaring apa pun (pola sama `usulkan_ikat`). */
  shopIdTersimpan: string | null;
  berkasShopeeLive: readonly BerkasTerparse[];
  berkasTtLive: readonly BerkasTerparse[];
  berkasShopStatsTiktok: readonly BerkasTerparse[];
  berkasShopStatsTokopedia: readonly BerkasTerparse[];
  berkasShopStatsShopee: readonly BerkasTerparse[];
  berkasParentSkuUntukMaster: readonly BerkasTerparse[];
  berkasTtOrders: readonly BerkasTerparse[];
  berkasTtTransactionCreator: readonly BerkasTerparse[];
  berkasShopeeAmsAfiliasi: readonly BerkasTerparse[];
  berkasShopeeAmsProduk: readonly BerkasTerparse[];
  berkasTtAdsProduct: readonly BerkasTerparse[];
  berkasTtAdsLive: readonly BerkasTerparse[];
  berkasTtamVideoViews: readonly BerkasTerparse[];
  berkasTtamConsideration: readonly BerkasTerparse[];
  berkasTtamFollows: readonly BerkasTerparse[];
  berkasTtamShowcase: readonly BerkasTerparse[];
  berkasTtProductAnalytics: readonly BerkasTerparse[];
  berkasShopeeKesehatan: readonly BerkasTerparse[];
  berkasShopeeChat: readonly BerkasTerparse[];
  berkasShopeeDiskon: readonly BerkasTerparse[];
  berkasShopeeFlashSale: readonly BerkasTerparse[];
  /** 2026-11-12 — `meta_ads` (Meta CPAS) → `pdt_fact_ads` sumber `meta_ads`. */
  berkasMetaAds: readonly BerkasTerparse[];
  /** 2026-11-12 — `shopee_video_ringkasan` → `pdt_fact_video_periode`. */
  berkasShopeeVideoRingkasan: readonly BerkasTerparse[];
  /** PDT-MINGGUAN — lihat `batchHanyaFaktaHarian`. `true` ⇒ hanya fakta harian (+ SKU master) yang ditulis. */
  hanyaFaktaHarian: boolean;
}

/**
 * PDT-MINGGUAN (pemilik 2026-10-01) — batch "parsial" hanya menulis fakta HARIAN.
 *
 * Fakta agregat (`pdt_fact_ads`, `_sku_period`, `_creator_period`, `_content`,
 * `_promo`, `_layanan_chat`, `_kesehatan_penalti`) disimpan SATU slot per bulan
 * (`periode` = awal bulan, Q-3) dan ditulis ulang per toko+bulan+sumber. Batch
 * satu minggu di tengah bulan (mis. 8–14) akan MENIMPA slot itu dengan angka
 * seminggu — laporan bulanan lalu diam-diam memuat iklan/produk/afiliasi satu
 * minggu saja. Laporan mingguan (ringkas) hanya membaca fakta harian, jadi
 * batch seperti itu cukup menulis fakta harian.
 *
 * "Parsial" = TIDAK mulai tanggal 1 DAN rentangnya ≤ `BATAS_HARI_BATCH_MINGGUAN`
 * hari — bentuk export mingguan (7 hari, sedikit kelonggaran). Batch yang mulai
 * tanggal 1 (bulan-berjalan 1–7, 1–15, sebulan penuh) tetap menulis agregat
 * seperti biasa — angkanya memang bulan-berjalan dan akan diganti unggahan
 * sebulan penuh. Rentang panjang yang tidak mulai tanggal 1 (mis. 5–31 Jul, atau
 * export "28 hari terakhir" 29 Jul–26 Agu yang ada di data live) juga tetap
 * menulis agregat: perilaku lama untuk bentuk-bentuk itu tidak berubah.
 */
export const BATAS_HARI_BATCH_MINGGUAN = 10;

export function batchHanyaFaktaHarian(periodeMulai: string, periodeSelesai: string): boolean {
  if (periodeMulai.slice(8, 10) === '01') return false;
  const hari = (Date.parse(`${periodeSelesai}T00:00:00Z`) - Date.parse(`${periodeMulai}T00:00:00Z`)) / 86_400_000 + 1;
  return hari <= BATAS_HARI_BATCH_MINGGUAN;
}

const TANPA_BERKAS: readonly BerkasTerparse[] = [];

/**
 * PDT-SIMPAN-BATCH-MASSAL (feedback trial tim Ads 2026-10-19 butir 3: "Simpan
 * Batch ±5 menit per klien, makin lama kalau tim Ads lain ikut mengunggah").
 *
 * Dulu setiap baris fakta adalah SATU `INSERT` sendiri. Dengan `prepare: false`
 * (wajib di pooler transaction-mode, `@cdps/db` `createClient`) postgres.js
 * mengirim setiap query berparameter sebagai Parse/Describe lalu Bind/Execute —
 * DUA round trip, dan tidak pernah di-pipeline. Ribuan baris (`tt_orders`,
 * `tt_video`) × dua round trip ke pooler = menit, semuanya di dalam SATU
 * transaksi yang menahan koneksi pooler dan kunci batch sepanjang itu.
 *
 * Sekarang baris dikumpulkan per blok lalu ditulis dengan `INSERT` multi-baris,
 * `BARIS_PER_INSERT` per statement (20 kolom × 500 = 10.000 parameter, jauh di
 * bawah batas 65.535 protokol). Urutan antar-blok TIDAK berubah — setiap blok
 * menulis seluruh barisnya sebelum blok berikutnya mulai, jadi DELETE scope,
 * penulis kedua tabel yang sama, dan `UPDATE` batal-harian tetap melihat
 * keadaan yang sama seperti sebelumnya.
 */
const BARIS_PER_INSERT = 500;

/** Satu baris `INSERT`: nama kolom → nilai. Kunci objek = daftar kolom. */
type BarisInsert = Record<string, string | number | boolean | Date | null>;

async function insertMassal(baris: readonly BarisInsert[], tulis: (potongan: BarisInsert[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < baris.length; i += BARIS_PER_INSERT) {
    await tulis(baris.slice(i, i + BARIS_PER_INSERT));
  }
}

/**
 * Satu baris per kunci konflik, untuk blok `ON CONFLICT ... DO UPDATE`.
 *
 * Postgres menolak satu `INSERT ... ON CONFLICT DO UPDATE` yang menyentuh baris
 * yang sama dua kali ("command cannot affect row a second time"). Versi per-
 * baris dulu MENERIMA kunci ganda dalam satu batch dan hasilnya "yang terakhir
 * menang" — itu yang direproduksi `gabung` default di sini. Aman karena di
 * setiap blok pemakainya, kolom yang TIDAK ada di `DO UPDATE SET` adalah kunci
 * atau konstanta blok, jadi baris terakhir = hasil rangkaian upsert per-baris.
 * `pdt_sku_master` (SET ber-`coalesce`) memakai `gabungSkuMaster`.
 */
function satuPerKunci(
  baris: readonly BarisInsert[],
  kunci: (r: BarisInsert) => readonly unknown[],
  gabung: (lama: BarisInsert, baru: BarisInsert) => BarisInsert = (_lama, baru) => baru,
): BarisInsert[] {
  const per = new Map<string, BarisInsert>();
  for (const r of baris) {
    const k = JSON.stringify(kunci(r));
    const lama = per.get(k);
    per.set(k, lama === undefined ? r : gabung(lama, r));
  }
  return [...per.values()];
}

/** Kolom `pdt_sku_master` yang di-upsert `coalesce(excluded.x, lama.x)`. */
const KOLOM_COALESCE_SKU_MASTER = ['seller_sku', 'nama_produk', 'nama_variasi', 'kategori_platform', 'harga_satuan_terakhir'] as const;

/**
 * Lipatan rangkaian upsert `pdt_sku_master` per-baris: tiap kolom opsional =
 * nilai non-null TERAKHIR (`coalesce(baru, lama)` berturut-turut); bila semua
 * null, tetap null sehingga `coalesce` di DB menjaga nilai yang sudah tersimpan.
 */
function gabungSkuMaster(lama: BarisInsert, baru: BarisInsert): BarisInsert {
  const hasil: BarisInsert = { ...baru };
  for (const k of KOLOM_COALESCE_SKU_MASTER) hasil[k] = baru[k] ?? lama[k];
  return hasil;
}

/**
 * tulisFaktaModulTerparse — SEMBILAN blok penulis baris fakta tertipe (G1-09
 * sub-langkah 2b-ii), diekstrak dari `commitUploadBatch` sesi G1-11 supaya
 * `reparsePdtBatch` (Flow D, di bawah) bisa memakai SQL yang PERSIS SAMA
 * tanpa duplikasi — reparse dan commit-baru sama-sama berakhir di "tulis
 * baris fakta untuk (client_platform_id, periode) ini dari `terparse` yang
 * diberikan", beda HANYA pada `id` (batch baru vs batch lama yang sama) dan
 * pada langkah SEBELUM ini (insert `pdt_upload_batch` baru vs baca batch
 * lama) — nol perbedaan logika penulisan fakta itu sendiri.
 *
 * `id`/`clientPlatformId`/`periodeAwalBulan` dipakai APA ADANYA dari
 * pemanggil (bukan diturunkan ulang di sini) — untuk reparse ini SENGAJA
 * bukan re-derive dari isi berkas yang diparse ulang (Rule 5 periode adalah
 * gerbang UPLOAD BARU, reparse menyasar SATU slot (toko, periode) yang
 * sudah ada, bukan menciptakan slot baru).
 *
 * Setiap blok delete-then-insert ("replace-on-recommit") menghapus
 * SCOPE (toko+periode+sumber/basis) sebelum menulis ulang — dipanggil
 * ulang untuk toko+periode yang SAMA (baik commit-ulang maupun reparse)
 * otomatis mengganti baris lama, TIDAK menduplikasi. Blok `ON CONFLICT ...
 * DO UPDATE` sama-sama aman dipanggil ulang untuk alasan yang sama
 * (kunci unik toko+identitas persisten, bukan toko+periode+batch).
 * `pdt_sku_master` UPSERT murni (bukan per-periode) — reparse SKU master
 * sama amannya dengan commit pertama.
 */
async function tulisFaktaModulTerparse(tx: Queryable, inputAsli: TulisFaktaModulTerparseInput): Promise<void> {
  // PDT-MINGGUAN — batch parsial: semua sumber agregat dikosongkan (blok-bloknya
  // dijaga `length > 0`, jadi delete-nya pun tidak jalan). `tt_orders` dan
  // `shopee_parent_sku` TETAP diteruskan karena juga menulis SKU master dan
  // (tt_orders) kolom batal harian; blok `sku_period` keduanya dijaga terpisah.
  const hanyaHarian = inputAsli.hanyaFaktaHarian;
  const input: TulisFaktaModulTerparseInput = !hanyaHarian ? inputAsli : {
    ...inputAsli,
    berkasAdsLive: TANPA_BERKAS, berkasAdsCpc: TANPA_BERKAS, berkasAdsSearch: TANPA_BERKAS,
    berkasTtVideo: TANPA_BERKAS, berkasTtAffiliateVideo: TANPA_BERKAS, berkasShopeeLive: TANPA_BERKAS, berkasTtLive: TANPA_BERKAS,
    berkasTtTransactionCreator: TANPA_BERKAS, berkasShopeeAmsAfiliasi: TANPA_BERKAS, berkasShopeeAmsProduk: TANPA_BERKAS,
    berkasTtAdsProduct: TANPA_BERKAS, berkasTtAdsLive: TANPA_BERKAS,
    berkasTtamVideoViews: TANPA_BERKAS, berkasTtamConsideration: TANPA_BERKAS, berkasTtamFollows: TANPA_BERKAS, berkasTtamShowcase: TANPA_BERKAS,
    berkasTtProductAnalytics: TANPA_BERKAS, berkasShopeeKesehatan: TANPA_BERKAS, berkasShopeeChat: TANPA_BERKAS,
    berkasShopeeDiskon: TANPA_BERKAS, berkasShopeeFlashSale: TANPA_BERKAS,
    berkasMetaAds: TANPA_BERKAS, berkasShopeeVideoRingkasan: TANPA_BERKAS,
  };
  const {
    id, clientPlatformId, periodeAwalBulan, akunKontenToko, now,
    berkasAdsLive, berkasAdsCpc, berkasAdsSearch, berkasTtVideo, berkasShopeeLive, berkasTtLive,
    berkasTtAffiliateVideo, shopIdTersimpan,
    berkasShopStatsTiktok, berkasShopStatsTokopedia, berkasShopStatsShopee, berkasParentSkuUntukMaster, berkasTtOrders, berkasTtTransactionCreator,
    berkasShopeeAmsAfiliasi, berkasShopeeAmsProduk, berkasTtAdsProduct, berkasTtAdsLive,
    berkasTtamVideoViews, berkasTtamConsideration, berkasTtamFollows, berkasTtamShowcase, berkasTtProductAnalytics,
    berkasShopeeKesehatan, berkasShopeeChat, berkasShopeeDiskon, berkasShopeeFlashSale,
    berkasMetaAds, berkasShopeeVideoRingkasan,
  } = input;

  // G1-09 sub-langkah 2b-ii — baris fakta tertipe, `shopee_ads_live` → `pdt_fact_ads`
  // (modul PERTAMA dipetakan, lihat docblock `ekstrakBarisShopeeAdsLive`, `@cdps/core`
  // `pdt/fakta.ts`, untuk kenapa modul ini dan bukan `shopee_ads_cpc`/`shopee_ads_search`).
  // `uq_pdt_fact_ads` TIDAK AMAN dipakai lewat `ON CONFLICT` di sini — `sku_id`/`content_id`
  // SELALU NULL untuk modul ini (dua kolom itu bagian kunci unik), dan Postgres tidak
  // pernah menganggap NULL=NULL saat memeriksa keunikan, jadi commit ULANG periode yang
  // sama tidak akan pernah "conflict" — ia akan menambah baris duplikat, bukan menimpa.
  // Jalan aman: HAPUS baris toko+periode+sumber ini lebih dulu, lalu tulis ulang dari
  // batch yang sedang di-commit (replace-on-recommit) — sah karena baris fakta adalah
  // data TURUNAN yang selalu bisa dihitung ulang (aturan rumah #4), bukan riwayat
  // immutable (itu tanggung jawab `audit_log`, di pemanggil).
  const barisAdsLive: BarisInsert[] = [];
  if (berkasAdsLive.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'shopee_ads_live' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasAdsLive) {
      for (const baris of pdt.ekstrakBarisShopeeAdsLive(b.aoa, b.barisHeader)) {
        barisAdsLive.push({
          client_platform_id: clientPlatformId, sumber: 'shopee_ads_live', kampanye_id: baris.kampanyeId, sku_id: null,
          content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: null, pesanan_sku: baris.pesananSku, gmv: baris.gmv,
          roas: baris.roas, tipe_kampanye_sumber: baris.tipeKampanyeSumber, tujuan: 'lower',
        });
      }
    }
  }
  await insertMassal(barisAdsLive, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // G1-09 sub-langkah 2b-ii — modul KEENAM, `shopee_ads_cpc` → `pdt_fact_ads`
  // (lihat docblock `ekstrakBarisShopeeAdsCpc`, `@cdps/core` `pdt/fakta.ts`).
  // Sama pola replace-on-recommit `shopee_ads_live` di atas — `sku_id`/
  // `content_id` SELALU NULL di sini juga (lihat docblock kepala berkas
  // `fakta.ts` untuk kenapa `sku_id` TIDAK diisi walau `pdt_sku_master`
  // sudah ada: `Kode Produk` level induk, `pdt_sku_master` berkunci per
  // varian — lookup langsung akan mengarang varian mana yang dipilih).
  // `platform_product_id` DIISI sesi 23 (`G1-09-2BII-ADS-CPC-SKU` DITUTUP
  // — pemilik: "kebutuhan hanya GMV per produk bukan sampai varian") —
  // salinan identitas `Kode Produk`, bukan lookup.
  const barisAdsCpc: BarisInsert[] = [];
  if (berkasAdsCpc.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'shopee_ads_cpc' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasAdsCpc) {
      for (const baris of pdt.ekstrakBarisShopeeAdsCpc(b.aoa, b.barisHeader)) {
        barisAdsCpc.push({
          client_platform_id: clientPlatformId, sumber: 'shopee_ads_cpc', kampanye_id: baris.kampanyeId,
          platform_product_id: baris.platformProductId, sku_id: null, content_id: null, periode: periodeAwalBulan,
          batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, biaya: baris.biaya, tayangan: baris.tayangan,
          klik: baris.klik, pesanan_sku: baris.pesananSku, gmv: baris.gmv, roas: baris.roas,
          tipe_kampanye_sumber: baris.tipeKampanyeSumber, tujuan: 'lower',
        });
      }
    }
  }
  await insertMassal(barisAdsCpc, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // G1-09 sub-langkah 2b-ii — modul KETUJUH (sesi 22), `shopee_ads_search` → `pdt_fact_ads`
  // (lihat docblock `ekstrakBarisShopeeAdsSearch`, `@cdps/core` `pdt/fakta.ts`). Sama pola
  // replace-on-recommit `shopee_ads_cpc`/`shopee_ads_live` di atas — `sku_id`/`content_id`
  // SELALU NULL di sini juga (modul ini tidak punya identitas produk sama sekali di
  // whitelist). `kampanye_id` KOMPOSIT (`nama iklan :: kata pencarian`, bukan nama iklan
  // polos) — lihat docblock kepala berkas `fakta.ts` untuk alasan (satu iklan search bisa
  // punya banyak baris keyword per periode, belum terbukti aman disamakan ke `shopee_ads_cpc`).
  const barisAdsSearch: BarisInsert[] = [];
  if (berkasAdsSearch.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'shopee_ads_search' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasAdsSearch) {
      for (const baris of pdt.ekstrakBarisShopeeAdsSearch(b.aoa, b.barisHeader)) {
        barisAdsSearch.push({
          client_platform_id: clientPlatformId, sumber: 'shopee_ads_search', kampanye_id: baris.kampanyeId,
          sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik, pesanan_sku: baris.pesananSku,
          gmv: baris.gmv, roas: baris.roas, tipe_kampanye_sumber: baris.tipeKampanyeSumber, tujuan: 'lower',
        });
      }
    }
  }
  await insertMassal(barisAdsSearch, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // G1-09 sub-langkah 2b-ii — modul KEDUA, `tt_video` → `pdt_fact_content` (lihat
  // docblock `ekstrakBarisTtVideo`, `@cdps/core` `pdt/fakta.ts`). Beda dari
  // `shopee_ads_live`/`pdt_fact_ads`: kunci unik `pdt_fact_content`
  // (`client_platform_id, platform_content_id, periode`) TIDAK punya komponen NULL (`ID
  // Video` selalu ada untuk baris yang ditulis — baris kosong sudah dilewati di
  // `ekstrakBarisTtVideo`), jadi `ON CONFLICT ... DO UPDATE` sungguhan AMAN dipakai di
  // sini (beda dari alasan replace-on-recommit `pdt_fact_ads` di atas). `sku_id`/
  // `waktu_posting` SELALU NULL (SKU master belum ada; nol parser terverifikasi untuk
  // format kolom `Waktu` — lihat docblock `ekstrakBarisTtVideo`). `periode` — AWAL BULAN
  // batch (Q-3, migrasi sesi 34) — video yang GMV-nya masih berjalan di bulan berikutnya
  // menulis baris BARU untuk periode itu, TIDAK menimpa baris bulan sebelumnya.
  const barisTtVideo: BarisInsert[] = [];
  if (berkasTtVideo.length > 0) {
    for (const b of berkasTtVideo) {
      for (const baris of pdt.ekstrakBarisTtVideo(b.aoa, b.barisHeader, akunKontenToko)) {
        barisTtVideo.push({
          client_platform_id: clientPlatformId, platform_content_id: baris.platformContentId,
          periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'video',
          creator_platform_id: baris.creatorPlatformId, creator_handle: baris.creatorHandle,
          is_akun_toko: baris.isAkunToko, waktu_posting: null, sku_id: null, vv: baris.vv, likes: baris.likes,
          komentar: null, dibagikan: baris.dibagikan, pengikut_baru: null, produk_dilihat: null,
          klik_produk: baris.klikProduk, gmv: baris.gmv, durasi_detik: null, judul: baris.judul, pesanan: null,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisTtVideo, (r) => [r.client_platform_id, r.platform_content_id, r.periode]), (p) => tx`
    insert into pdt_fact_content ${tx(p)}
    on conflict (client_platform_id, platform_content_id, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      creator_platform_id = excluded.creator_platform_id, creator_handle = excluded.creator_handle,
      is_akun_toko = excluded.is_akun_toko, vv = excluded.vv, likes = excluded.likes,
      dibagikan = excluded.dibagikan, klik_produk = excluded.klik_produk, gmv = excluded.gmv,
      judul = excluded.judul`);

  // M9-OA-4 (`docs/DECISIONS.md` 2026-09-17) — `tt_affiliate_video` → `pdt_fact_content`
  // (lihat docblock `ekstrakBarisTtAffiliateVideo`, `@cdps/core` `pdt/fakta.ts`): sumber
  // `Attributed GMV` KOL, dicocokkan ke `creator_bookings` lewat `Video ID` di langkah
  // berikutnya. Pola `ON CONFLICT ... DO UPDATE` sama seperti `tt_video` di atas —
  // `platform_content_id` (`Video ID`) selalu ada untuk baris yang ditulis, dan baris
  // ganda per video sudah dikerucutkan jadi satu di ekstraktor (TIDAK dijumlah, lihat
  // docblock-nya). `creator_platform_id` SELALU NULL dan `is_akun_toko` SELALU false —
  // ekspor sisi partner tidak membawa ID kreator sama sekali. `jenis` = 'video'.
  //
  // Gerbang toko (keputusan pemilik (b)): ekspor diambil PER TOKO, jadi `Shop ID` di
  // berkas wajib sama dengan `client_platforms.shop_id`. Baris yang tokonya lain
  // DILEWATI, bukan menggagalkan batch — satu berkas salah-tempel tidak boleh menulis
  // GMV toko lain ke toko ini. Bila `shop_id` klien belum terikat (NULL), gerbangnya
  // tidak menyaring apa pun (pola sama `usulkan_ikat` Rule 2).
  const barisTtAffiliateVideo: BarisInsert[] = [];
  if (berkasTtAffiliateVideo.length > 0) {
    for (const b of berkasTtAffiliateVideo) {
      for (const baris of pdt.ekstrakBarisTtAffiliateVideo(b.aoa, b.barisHeader)) {
        if (shopIdTersimpan != null && baris.shopId != null && baris.shopId !== shopIdTersimpan) continue;
        barisTtAffiliateVideo.push({
          client_platform_id: clientPlatformId, platform_content_id: baris.platformContentId,
          periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'video',
          creator_platform_id: null, creator_handle: baris.creatorHandle, is_akun_toko: false, waktu_posting: null,
          sku_id: null, vv: baris.vv, likes: baris.likes, komentar: null, dibagikan: null, pengikut_baru: null,
          produk_dilihat: null, klik_produk: null, gmv: baris.gmv, durasi_detik: baris.durasiDetik,
          judul: baris.judul, pesanan: null,
        });
      }
    }
  }
  // `judul`: `Video name` hanya MENGISI yang kosong — bila video yang sama juga ada di
  // `tt_video` (ditulis lebih dulu di atas), caption dari Seller Center yang dipertahankan.
  await insertMassal(satuPerKunci(barisTtAffiliateVideo, (r) => [r.client_platform_id, r.platform_content_id, r.periode]), (p) => tx`
    insert into pdt_fact_content ${tx(p)}
    on conflict (client_platform_id, platform_content_id, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      creator_handle = excluded.creator_handle, vv = excluded.vv, likes = excluded.likes,
      gmv = excluded.gmv, durasi_detik = excluded.durasi_detik,
      judul = coalesce(pdt_fact_content.judul, excluded.judul)`);

  // G1-09 sub-langkah 2b-ii — modul KESEMBILAN (sesi 24), `shopee_live` → `pdt_fact_content`
  // (lihat docblock `ekstrakBarisShopeeLive`, `@cdps/core` `pdt/fakta.ts`). Sama pola
  // `ON CONFLICT ... DO UPDATE` seperti `tt_video` di atas — `platform_content_id` (digit
  // mentah `Waktu Mulai`) SELALU ada untuk baris yang ditulis (baris tanpa `Waktu Mulai`
  // yang valid sudah dilewati di `ekstrakBarisShopeeLive`), jadi unique index tidak punya
  // komponen NULL. `sku_id`/`creator_platform_id`/`creator_handle` SELALU NULL (modul ini
  // tidak punya identitas produk maupun kreator terpisah); `is_akun_toko` SELALU `true`
  // (sesi live Shopee secara struktural HANYA akun toko sendiri, bukan afiliasi). `periode`
  // — AWAL BULAN batch (sama pola `tt_video` di atas, migrasi sesi 34).
  const barisShopeeLive: BarisInsert[] = [];
  if (berkasShopeeLive.length > 0) {
    for (const b of berkasShopeeLive) {
      for (const baris of pdt.ekstrakBarisShopeeLive(b.aoa, b.barisHeader)) {
        barisShopeeLive.push({
          client_platform_id: clientPlatformId, platform_content_id: baris.platformContentId,
          periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'live',
          creator_platform_id: null, creator_handle: null, is_akun_toko: true, waktu_posting: baris.waktuPosting,
          sku_id: null, vv: baris.vv, likes: null, komentar: null, dibagikan: null, pengikut_baru: null,
          produk_dilihat: null, klik_produk: null, gmv: baris.gmv, durasi_detik: null,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisShopeeLive, (r) => [r.client_platform_id, r.platform_content_id, r.periode]), (p) => tx`
    insert into pdt_fact_content ${tx(p)}
    on conflict (client_platform_id, platform_content_id, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      waktu_posting = excluded.waktu_posting, vv = excluded.vv, gmv = excluded.gmv`);

  // G1-09 sub-langkah 2b-ii — modul KESEPULUH, `tt_live` → `pdt_fact_content` (lihat
  // docblock `ekstrakBarisTtLive`, `@cdps/core` `pdt/fakta.ts`) — `G1-09-2BII-TTLIVE`
  // DITUTUP (sample asli "Tiktok - Avitaskin.zip": `ID Kreator` + `Waktu Live` menit
  // presisi TERBUKTI 100% unik, sama pola `shopee_live`). BEDA dari `shopee_live`:
  // `creator_platform_id`/`creator_handle` TERISI (laporan ini campuran toko+afiliasi,
  // `is_akun_toko` per baris membedakannya — pola sama `tt_video`), `waktu_posting`
  // TERISI sejak parser versi 11 (`Waktu Live` dianggap WIB — disetujui pemilik
  // 2026-12-19, lihat docblock `ekstrakBarisTtLive`), `klik_produk` + `pesanan` TERISI
  // (dua penyusun CTOR), `durasi_detik` TERISI (`Durasi` "Xh Ymin" → detik). `periode`
  // — AWAL BULAN batch (sama pola dua modul di atas, migrasi sesi 34).
  const barisTtLive: BarisInsert[] = [];
  if (berkasTtLive.length > 0) {
    for (const b of berkasTtLive) {
      for (const baris of pdt.ekstrakBarisTtLive(b.aoa, b.barisHeader, akunKontenToko)) {
        barisTtLive.push({
          client_platform_id: clientPlatformId, platform_content_id: baris.platformContentId,
          periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'live',
          creator_platform_id: baris.creatorPlatformId, creator_handle: baris.creatorHandle,
          is_akun_toko: baris.isAkunToko, waktu_posting: baris.waktuPosting, sku_id: null, vv: baris.vv, likes: null,
          komentar: null, dibagikan: null, pengikut_baru: null, produk_dilihat: null, klik_produk: baris.klikProduk,
          gmv: baris.gmv, durasi_detik: baris.durasiDetik, judul: null, pesanan: baris.pesanan,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisTtLive, (r) => [r.client_platform_id, r.platform_content_id, r.periode]), (p) => tx`
    insert into pdt_fact_content ${tx(p)}
    on conflict (client_platform_id, platform_content_id, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      creator_platform_id = excluded.creator_platform_id, creator_handle = excluded.creator_handle,
      is_akun_toko = excluded.is_akun_toko, vv = excluded.vv, gmv = excluded.gmv,
      durasi_detik = excluded.durasi_detik, waktu_posting = excluded.waktu_posting,
      klik_produk = excluded.klik_produk, pesanan = excluded.pesanan`);

  // Sesi 34 (riset G2-01) — `tt_shop_analytics` → `pdt_fact_shop_daily`, basis 'net'
  // (lihat docblock `ekstrakBarisShopDailyTiktok`, `@cdps/core` `pdt/fakta.ts`, untuk
  // penemuan celah: keenam tabel fakta G1-01 sudah punya penulis KECUALI tabel ini —
  // nol pemanggil sejak lahir, luput dari seluruh sesi G1-09 sub-langkah 2b-ii).
  // Kunci unik (`client_platform_id, tanggal, basis`) nol komponen NULL — `ON CONFLICT
  // DO UPDATE` sungguhan, pola sama `pdt_fact_content`.
  const barisShopStatsTiktok: BarisInsert[] = [];
  if (berkasShopStatsTiktok.length > 0) {
    for (const b of berkasShopStatsTiktok) {
      for (const baris of pdt.ekstrakBarisShopDailyTiktok(b.aoa)) {
        barisShopStatsTiktok.push({
          client_platform_id: clientPlatformId, tanggal: baris.tanggal, basis: 'net', kanal: 'tiktok', batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, pesanan: baris.pesanan,
          produk_terjual: baris.produkTerjual, pengunjung: baris.pengunjung, produk_diklik: baris.produkDiklik,
          cr: baris.cr, pembeli: baris.pembeli, refund: baris.refund,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisShopStatsTiktok, (r) => [r.client_platform_id, r.tanggal, r.basis, r.kanal]), (p) => tx`
    insert into pdt_fact_shop_daily ${tx(p)}
    on conflict (client_platform_id, tanggal, basis, kanal) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      gmv = excluded.gmv, pesanan = excluded.pesanan, produk_terjual = excluded.produk_terjual,
      pengunjung = excluded.pengunjung, produk_diklik = excluded.produk_diklik, cr = excluded.cr,
      pembeli = excluded.pembeli, refund = excluded.refund`);

  // F-01 (M20 R8) — `tt_shop_analytics_tokopedia` → `pdt_fact_shop_daily`, `kanal = 'tokopedia'`,
  // basis `'net'` (docblock `ekstrakBarisShopDailyTokopedia`, `@cdps/core` `pdt/fakta.ts`, dan
  // migrasi `20261203010000` untuk kenapa `kanal` ada di kunci unik: berkas ini berbagi
  // `client_platform_id`+`tanggal`+`basis` yang SAMA dengan `tt_shop_analytics` di atas —
  // tanpa `kanal`, ON CONFLICT keduanya akan saling menimpa).
  const barisShopStatsTokopedia: BarisInsert[] = [];
  if (berkasShopStatsTokopedia.length > 0) {
    for (const b of berkasShopStatsTokopedia) {
      for (const baris of pdt.ekstrakBarisShopDailyTokopedia(b.aoa)) {
        barisShopStatsTokopedia.push({
          client_platform_id: clientPlatformId, tanggal: baris.tanggal, basis: 'net', kanal: 'tokopedia', batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, pesanan: baris.pesanan,
          produk_terjual: baris.produkTerjual, pengunjung: baris.pengunjung, produk_diklik: baris.produkDiklik,
          cr: baris.cr, pembeli: baris.pembeli, refund: baris.refund,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisShopStatsTokopedia, (r) => [r.client_platform_id, r.tanggal, r.basis, r.kanal]), (p) => tx`
    insert into pdt_fact_shop_daily ${tx(p)}
    on conflict (client_platform_id, tanggal, basis, kanal) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      gmv = excluded.gmv, pesanan = excluded.pesanan, produk_terjual = excluded.produk_terjual,
      pengunjung = excluded.pengunjung, produk_diklik = excluded.produk_diklik, cr = excluded.cr,
      pembeli = excluded.pembeli, refund = excluded.refund`);

  // Sesi 34 lanjutan (G1-09-2BII-SHOPDAILY-SHOPEE) — `shopee_shop_stats` → `pdt_fact_shop_daily`,
  // TIGA basis Rule 16 sekaligus dari SATU berkas (lihat docblock `ekstrakBarisShopDailyShopee`,
  // `@cdps/core` `pdt/fakta.ts`, untuk kenapa `b.sheets` bukan `b.aoa` yang terkunci ke satu
  // basis). `produk_terjual`/`pembeli_baru` dipetakan sama seperti TikTok. `pesanan_dibatalkan`
  // (G2-01-SHOPEE-CANCEL-REPEAT-RATE, separuh — cancelRate saja, migrasi `20261105010000`)
  // ditulis untuk KETIGA basis (fungsi generik, sama pola kolom lain) — konsumen sesungguhnya
  // (`rakitInputSkorShopee`) hanya membaca basis 'dibuat'. `repeat rate` TETAP tidak ada
  // kolomnya (ditunda sengaja, lihat docblock migrasi yang sama).
  const BASIS_SHEET_SHOPEE: ReadonlyMap<string, string> = new Map([
    ['Pesanan Dibuat', 'dibuat'],
    ['Pesanan Siap Dikirim', 'siap_dikirim'],
    ['Pesanan Dibayar', 'dibayar'],
  ]);
  const barisShopStatsShopee: BarisInsert[] = [];
  if (berkasShopStatsShopee.length > 0) {
    for (const b of berkasShopStatsShopee) {
      for (const [namaSheet, basis] of BASIS_SHEET_SHOPEE) {
        const aoaBasis = b.sheets?.get(namaSheet);
        if (!aoaBasis) continue;
        for (const baris of pdt.ekstrakBarisShopDailyShopee(aoaBasis)) {
          barisShopStatsShopee.push({
            client_platform_id: clientPlatformId, tanggal: baris.tanggal, basis: basis, kanal: 'shopee', batch_id: id,
            parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, pesanan: baris.pesanan, pengunjung: baris.pengunjung,
            produk_diklik: baris.produkDiklik, cr: baris.cr, pembeli: baris.pembeli, pembeli_baru: baris.pembeliBaru,
            refund: baris.refund, pesanan_dibatalkan: baris.pesananDibatalkan,
          });
        }
      }
    }
  }
  await insertMassal(satuPerKunci(barisShopStatsShopee, (r) => [r.client_platform_id, r.tanggal, r.basis, r.kanal]), (p) => tx`
    insert into pdt_fact_shop_daily ${tx(p)}
    on conflict (client_platform_id, tanggal, basis, kanal) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      gmv = excluded.gmv, pesanan = excluded.pesanan,
      pengunjung = excluded.pengunjung, produk_diklik = excluded.produk_diklik, cr = excluded.cr,
      pembeli = excluded.pembeli, pembeli_baru = excluded.pembeli_baru, refund = excluded.refund,
      pesanan_dibatalkan = excluded.pesanan_dibatalkan`);

  // G1-09 sub-langkah 2b-ii — modul KETIGA, `pdt_sku_master` (lihat docblock
  // `ekstrakBarisSkuMasterShopeeParentSku`/`ekstrakBarisSkuMasterTtOrders`,
  // `@cdps/core` `pdt/fakta.ts`). BEDA dari `pdt_fact_ads`/`pdt_fact_content` di atas:
  // ini tabel MASTER, bukan fakta per-periode — Rule 19 (`docs/PRD` §3.4) SKU tidak
  // pernah dihapus, hanya `status_listing`/`last_seen_at` yang berubah. UPSERT sungguhan
  // (`ON CONFLICT (client_platform_id, platform_product_id, platform_variation_id) DO
  // UPDATE`, kunci = `uq_pdt_sku_master`), field opsional (`seller_sku`/`nama_produk`/
  // `nama_variasi`/`kategori_platform`/`harga_satuan_terakhir`) di-COALESCE dengan nilai
  // lama supaya sumber yang tidak membawa field itu (mis. `shopee_parent_sku` untuk
  // nama/kategori/harga) tidak menimpanya jadi NULL. `status_listing` selalu diset
  // 'aktif' di sini — SKU yang muncul di batch berarti masih terlihat; transisi ke
  // 'nonaktif'/'dihapus_platform' (SKU yang BERHENTI muncul) butuh perbandingan lintas
  // batch yang belum ada mesinnya (`G1-09-2BII-SKU-STATUS-TRANSISI`, Open baru).
  const barisSkuMaster: BarisInsert[] = [];
  for (const b of [...berkasParentSkuUntukMaster, ...berkasTtOrders]) {
    const ekstrak = b.modul.kode === 'shopee_parent_sku'
      ? pdt.ekstrakBarisSkuMasterShopeeParentSku(b.aoa, b.barisHeader)
      : pdt.ekstrakBarisSkuMasterTtOrders(b.aoa, b.barisHeader);
    for (const baris of ekstrak) {
      barisSkuMaster.push({
        client_platform_id: clientPlatformId, platform_product_id: baris.platformProductId,
        platform_variation_id: baris.platformVariationId, seller_sku: baris.sellerSku, nama_produk: baris.namaProduk,
        nama_variasi: baris.namaVariasi, kategori_platform: baris.kategoriPlatform,
        harga_satuan_terakhir: baris.hargaSatuanTerakhir, status_listing: 'aktif', first_seen_at: now.toISOString(),
        last_seen_at: now.toISOString(),
      });
    }
  }
  await insertMassal(satuPerKunci(barisSkuMaster, (r) => [r.client_platform_id, r.platform_product_id, r.platform_variation_id], gabungSkuMaster), (p) => tx`
    insert into pdt_sku_master ${tx(p)}
    on conflict (client_platform_id, platform_product_id, platform_variation_id) do update set
      seller_sku = coalesce(excluded.seller_sku, pdt_sku_master.seller_sku),
      nama_produk = coalesce(excluded.nama_produk, pdt_sku_master.nama_produk),
      nama_variasi = coalesce(excluded.nama_variasi, pdt_sku_master.nama_variasi),
      kategori_platform = coalesce(excluded.kategori_platform, pdt_sku_master.kategori_platform),
      harga_satuan_terakhir = coalesce(excluded.harga_satuan_terakhir, pdt_sku_master.harga_satuan_terakhir),
      status_listing = 'aktif',
      last_seen_at = excluded.last_seen_at`);

  // G1-09 sub-langkah 2b-ii — modul KEEMPAT, `tt_transaction_creator` → `pdt_fact_creator_period`
  // (lihat docblock `ekstrakBarisKreatorTtTransactionCreator`, `@cdps/core` `pdt/fakta.ts`).
  // Kunci unik `pdt_fact_creator_period` (`client_platform_id, creator_handle, periode`)
  // TIDAK pernah punya komponen NULL (baris ber-`Creator name` kosong sudah dilewati di
  // ekstraksi) — `ON CONFLICT ... DO UPDATE` sungguhan AMAN, sama pola `pdt_fact_content`
  // (bukan delete-then-insert seperti `pdt_fact_ads`).
  const barisTtTransactionCreator: BarisInsert[] = [];
  if (berkasTtTransactionCreator.length > 0) {
    for (const b of berkasTtTransactionCreator) {
      for (const baris of pdt.ekstrakBarisKreatorTtTransactionCreator(b.aoa, b.barisHeader)) {
        barisTtTransactionCreator.push({
          client_platform_id: clientPlatformId, creator_handle: baris.creatorHandle, periode: periodeAwalBulan,
          batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, gmv_live: null, gmv_video: null,
          pesanan_teratribusi: baris.pesananTeratribusi, aov: baris.aov, ctor: baris.ctor,
          jumlah_live: baris.jumlahLive, jumlah_video: baris.jumlahVideo, sampel_terkirim: null,
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisTtTransactionCreator, (r) => [r.client_platform_id, r.creator_handle, r.periode]), (p) => tx`
    insert into pdt_fact_creator_period ${tx(p)}
    on conflict (client_platform_id, creator_handle, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      gmv = excluded.gmv, pesanan_teratribusi = excluded.pesanan_teratribusi,
      aov = excluded.aov, ctor = excluded.ctor, jumlah_live = excluded.jumlah_live, jumlah_video = excluded.jumlah_video`);

  // G1-09 sub-langkah 2b-ii — modul KELIMA, `shopee_ams_afiliasi` → `pdt_fact_creator_period`
  // (lihat docblock `ekstrakBarisKreatorShopeeAmsAfiliasi`, `@cdps/core` `pdt/fakta.ts`) —
  // sisi Shopee, sama pola `ON CONFLICT DO UPDATE` seperti modul KEEMPAT (TikTok) di atas.
  // `gmv_live`/`gmv_video`/`aov`/`ctor`/`jumlah_live`/`jumlah_video`/`sampel_terkirim` TIDAK
  // disentuh (COALESCE tidak dipakai di sini — modul ini tidak membawanya sama sekali, dan
  // beda dari `pdt_sku_master`, tabel fakta ini tidak butuh field opsional dijaga dari
  // penimpaan lintas-platform karena Shopee/TikTok selalu punya `client_platform_id` berbeda).
  const barisShopeeAmsAfiliasi: BarisInsert[] = [];
  if (berkasShopeeAmsAfiliasi.length > 0) {
    for (const b of berkasShopeeAmsAfiliasi) {
      for (const baris of pdt.ekstrakBarisKreatorShopeeAmsAfiliasi(b.aoa, b.barisHeader)) {
        barisShopeeAmsAfiliasi.push({
          client_platform_id: clientPlatformId, creator_handle: baris.creatorHandle, periode: periodeAwalBulan,
          batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, gmv_live: null, gmv_video: null,
          pesanan_teratribusi: baris.pesananTeratribusi, aov: null, ctor: null, jumlah_live: null, jumlah_video: null,
          sampel_terkirim: null, komisi: baris.komisi, // komisi: 2026-11-12, Affiliate Performance
        });
      }
    }
  }
  await insertMassal(satuPerKunci(barisShopeeAmsAfiliasi, (r) => [r.client_platform_id, r.creator_handle, r.periode]), (p) => tx`
    insert into pdt_fact_creator_period ${tx(p)}
    on conflict (client_platform_id, creator_handle, periode) do update set
      batch_id = excluded.batch_id, parser_versi = excluded.parser_versi,
      gmv = excluded.gmv, pesanan_teratribusi = excluded.pesanan_teratribusi, komisi = excluded.komisi`);

  // B33-PARENT-SKU (`docs/DECISIONS.md` 2026-09-20) — `shopee_parent_sku` →
  // `pdt_fact_sku_period` (lihat docblock `ekstrakBarisFaktaSkuShopeeParentSku`,
  // `@cdps/core` `pdt/fakta.ts`). Berkas yang SAMA yang sudah lama memberi makan
  // `pdt_sku_master` di atas ternyata juga membawa performa per produk — nama,
  // GMV, unit terjual, pesanan, dilihat, klik — dan selama ini semuanya dibuang
  // begitu identitasnya selesai dibaca.
  //
  // SATU baris berkas ⇒ DUA baris fakta: berkasnya berkolom ganda (`Pesanan
  // Dibuat` dan `Pesanan Siap Dikirim`), jadi kedua basis ditulis apa adanya
  // alih-alih memilih salah satu di sini. Yang MEMBACA yang memilih — dan itu
  // `getBaselinePrefill`, yang mengambil `siap_dikirim` supaya B-3.3 memakai
  // basis yang SAMA dengan B-1 (`basisShopDaily` Shopee juga `siap_dikirim`),
  // sehingga Σ Top SKU menggulung ke angka GMV bulanan yang sama persis —
  // kesetaraan yang sudah dibuktikan G1-07-SHOPEE-DOBEL-HITUNG ke sample asli
  // (Σ baris parent Siap Dikirim = Rp1.515.002.476 = shop-level PERSIS).
  //
  // `impresi`/`klik`/`pengunjung` (dan empat kolom funnel versi 11: `impresi_unik`/
  // `klik_unik`/`pengunjung_atc`/`atc`) ditulis pada KEDUA basis: ketiganya trafik per produk yang
  // memang tidak berbasis pesanan, jadi ia sama untuk kedua pandangan. Basis
  // adalah pandangan ALTERNATIF atas periode yang sama, tidak pernah dijumlah
  // silang — jadi ini bukan dobel hitung.
  //
  // Replace-on-recommit (DELETE scope lalu INSERT), pola SAMA `shopee_ams_produk`
  // di bawah dan alasan yang sama: produk yang berhenti muncul di ekspor baru
  // harus ikut hilang, bukan tertinggal sebagai baris hantu. Nol tabrakan dengan
  // `shopee_ams_produk` — ia menulis basis `dibayar`, dua basis di sini tidak
  // pernah disentuhnya.
  const barisSkuParentSku: BarisInsert[] = [];
  if (berkasParentSkuUntukMaster.length > 0 && !hanyaHarian) {
    await tx`
      delete from pdt_fact_sku_period
       where client_platform_id = ${clientPlatformId} and sku_id is null
         and basis in ('dibuat', 'siap_dikirim')
         and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasParentSkuUntukMaster) {
      for (const baris of pdt.ekstrakBarisFaktaSkuShopeeParentSku(b.aoa, b.barisHeader)) {
        for (const [basis, gmv, produkTerjual, pesanan] of [
          ['dibuat', baris.gmvDibuat, baris.produkTerjualDibuat, baris.pesananDibuat],
          ['siap_dikirim', baris.gmvSiapDikirim, baris.produkTerjualSiapDikirim, baris.pesananSiapDikirim],
        ] as const) {
          barisSkuParentSku.push({
            sku_id: null, client_platform_id: clientPlatformId, platform_product_id: baris.platformProductId,
            nama_produk: baris.namaProduk, periode: periodeAwalBulan, basis: basis, batch_id: id,
            parser_versi: pdt.PDT_PARSER_VERSI, gmv: gmv, produk_terjual: produkTerjual, pesanan: pesanan,
            impresi: baris.dilihat, klik: baris.klik, pengunjung: baris.pengunjung,
            impresi_unik: baris.impresiUnik, klik_unik: baris.klikUnik,
            pengunjung_atc: baris.pengunjungAtc, atc: baris.atc,
          });
        }
      }
    }
  }
  await insertMassal(barisSkuParentSku, (p) => tx`insert into pdt_fact_sku_period ${tx(p)}`);

  // G1-09 sub-langkah 2b-ii — modul KEDELAPAN (sesi 23), `shopee_ams_produk` →
  // `pdt_fact_sku_period` (lihat docblock `ekstrakBarisShopeeAmsProduk`, `@cdps/core`
  // `pdt/fakta.ts`). `sku_id` SELALU NULL (level produk-induk, `G1-09-2BII-ADS-CPC-SKU`
  // DITUTUP sesi ini) — replace-on-recommit (DELETE scope lalu INSERT), sama alasan
  // `pdt_fact_ads` di atas: baris LAMA yang `platform_product_id`-nya sudah tidak muncul di
  // batch baru (produk delisting dari laporan AMS) harus ikut hilang, bukan cuma di-upsert
  // per baris — `ON CONFLICT` pada unique index PARSIAL `uq_pdt_fact_sku_period_produk`
  // tidak menutupi kasus itu. `basis = 'dibayar'` LITERAL (bukan dari kolom manapun di
  // berkas — keputusan pemilik, lihat docblock `ekstrakBarisShopeeAmsProduk`).
  const barisShopeeAmsProduk: BarisInsert[] = [];
  if (berkasShopeeAmsProduk.length > 0) {
    await tx`
      delete from pdt_fact_sku_period
       where client_platform_id = ${clientPlatformId} and sku_id is null and basis = 'dibayar'
         and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasShopeeAmsProduk) {
      for (const baris of pdt.ekstrakBarisShopeeAmsProduk(b.aoa, b.barisHeader)) {
        barisShopeeAmsProduk.push({
          sku_id: null, client_platform_id: clientPlatformId, platform_product_id: baris.platformProductId,
          periode: periodeAwalBulan, basis: 'dibayar', batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          gmv: baris.gmv, produk_terjual: baris.produkTerjual, pesanan: baris.pesanan, harga_satuan: baris.hargaSatuan,
        });
      }
    }
  }
  await insertMassal(barisShopeeAmsProduk, (p) => tx`insert into pdt_fact_sku_period ${tx(p)}`);

  // PDT-TIKET-TT-ORDERS-FAKTA-DIBAYAR (`docs/backlog/PX_M3_BACKLOG.md`) — `tt_orders` →
  // `pdt_fact_sku_period` (lihat docblock `ekstrakBarisFaktaSkuTtOrders`, `@cdps/core`
  // `pdt/fakta.ts`). `sku_id` SELALU NULL, `basis = 'dibayar'` LITERAL — pola SAMA
  // `shopee_ams_produk` di atas (delete-then-insert per scope, bukan `ON CONFLICT` per
  // baris: SKU yang berhenti muncul di export baru harus ikut hilang). Nol tabrakan
  // dengan blok `shopee_ams_produk`: `client_platform_id` sudah per-platform, jadi satu
  // baris `pdt_fact_sku_period` untuk toko TikTok tertentu hanya pernah berasal dari SATU
  // penulis (`tt_orders` di sini) untuk (sku_id null, basis 'dibayar').
  const barisSkuTtOrders: BarisInsert[] = [];
  if (berkasTtOrders.length > 0 && !hanyaHarian) {
    await tx`
      delete from pdt_fact_sku_period
       where client_platform_id = ${clientPlatformId} and sku_id is null and basis = 'dibayar'
         and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtOrders) {
      for (const baris of pdt.ekstrakBarisFaktaSkuTtOrders(b.aoa, b.barisHeader)) {
        barisSkuTtOrders.push({
          sku_id: null, client_platform_id: clientPlatformId, platform_product_id: baris.platformProductId,
          periode: periodeAwalBulan, basis: 'dibayar', batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          gmv: baris.gmv, gmv_dari_kreator: baris.gmvDariKreator, pesanan_sku: baris.pesananSku,
          produk_terjual: baris.produkTerjual,
        });
      }
    }
  }
  await insertMassal(barisSkuTtOrders, (p) => tx`insert into pdt_fact_sku_period ${tx(p)}`);

  // B1-BATAL-TIKTOK (`docs/DECISIONS.md` 2026-09-20, ketokan pemilik) — `tt_orders` →
  // `pdt_fact_shop_daily`, PENULIS KEDUA ke tabel yang sama. Sampai sekarang setiap
  // baris `pdt_fact_shop_daily` lahir dari SATU berkas; di sini satu berkas menambal
  // dua kolom pada baris yang sudah ditulis berkas LAIN (`tt_shop_analytics`), dan
  // itulah keputusan arsitektur yang ditunda sehari dan diketok pemilik hari ini.
  //
  // Tiga hal yang membuatnya tetap aman:
  //
  //  1. `UPDATE`, BUKAN `INSERT ... ON CONFLICT`. Hari yang tidak punya baris `'net'`
  //     dari batch ini dibiarkan apa adanya. Meng-`insert` baris baru berarti mengarang
  //     `gmv = 0, pesanan = 0` (dua kolom NOT NULL) untuk hari yang `tt_shop_analytics`
  //     sendiri tidak laporkan — kebohongan yang jauh lebih mahal daripada satu sel
  //     `% batal` yang kosong.
  //  2. `batch_id` mengunci sasarannya ke baris yang BARU SAJA ditulis blok
  //     `tt_shop_analytics` di transaksi yang sama, jadi pembilang dan barisnya selalu
  //     satu periode — bukan menyentuh baris tetangga dari batch bulan lain.
  //  3. Ia menulis `pesanan_penyebut_batal`, TIDAK PERNAH `pesanan`. Kolom `pesanan`
  //     milik `tt_shop_analytics` dan dibaca B-1 (`jumlahPesanan`) serta rekonsiliasi
  //     Rule 13-14; menimpanya akan melahirkan sumber kebenaran kedua untuk kolom yang
  //     sama. Kenapa penyebutnya perlu kolom sendiri — dan bukan `pesanan` — ada di
  //     docblock `ekstrakBarisBatalHarianTtOrders` (`@cdps/core` `pdt/fakta.ts`):
  //     143 vs 169 vs 119 di berkas asli yang sama.
  //
  // URUTAN PENTING: blok ini WAJIB berada sesudah blok `berkasShopStatsTiktok` di atas,
  // yang melahirkan baris basis `'net'` yang di-`UPDATE` di sini. Dipindah ke atasnya,
  // ia akan meng-`UPDATE` nol baris tanpa error apa pun — gagal diam-diam, kelas bug
  // yang sama dengan `Order Status === 'completed'` yang baru saja dibereskan.
  if (berkasTtOrders.length > 0) {
    for (const b of berkasTtOrders) {
      for (const baris of pdt.ekstrakBarisBatalHarianTtOrders(b.aoa, b.barisHeader)) {
        await tx`
          update pdt_fact_shop_daily
             set pesanan_dibatalkan = ${baris.pesananDibatalkan},
                 pesanan_penyebut_batal = ${baris.pesanan}
           where client_platform_id = ${clientPlatformId}
             and tanggal = ${baris.tanggal}::date
             and basis = 'net'
             and kanal = 'tiktok'
             and batch_id = ${id}`;
      }
    }
  }

  // G2-01-KUADRAN-SKU langkah 1 — `tt_product_analytics` → `pdt_fact_sku_period` (lihat
  // docblock `ekstrakBarisTtProductAnalytics`, `@cdps/core` `pdt/fakta.ts`). `sku_id` SELALU
  // NULL (level produk-induk, sama keputusan pemilik `G1-09-2BII-ADS-CPC-SKU` dipakai
  // `shopee_ams_produk` di atas) — replace-on-recommit, sama alasan persis. `basis = 'net'`
  // LITERAL — TERVERIFIKASI (bukan ditebak): `G1-07-TIKTOK-REKONSILIASI` (`docs/DECISIONS.md`)
  // membuktikan Σ GMV/Pesanan SKU per-SKU berkas ini SAMA PERSIS dengan `tt_shop_analytics`
  // shop-level, dan `tt_shop_analytics` → `pdt_fact_shop_daily` sudah memakai `basis = 'net'`
  // (lihat docblock `ekstrakBarisShopDailyTiktok`) — kesetaraan angka yang sudah dibuktikan
  // sample asli, bukan basis baru yang diasumsikan.
  const barisTtProductAnalytics: BarisInsert[] = [];
  if (berkasTtProductAnalytics.length > 0) {
    await tx`
      delete from pdt_fact_sku_period
       where client_platform_id = ${clientPlatformId} and sku_id is null and basis = 'net'
         and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtProductAnalytics) {
      for (const baris of pdt.ekstrakBarisTtProductAnalytics(b.aoa, b.barisHeader)) {
        barisTtProductAnalytics.push({
          sku_id: null, client_platform_id: clientPlatformId, platform_product_id: baris.platformProductId,
          nama_produk: baris.namaProduk, periode: periodeAwalBulan, basis: 'net', batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, gmv: baris.gmv, gmv_dari_kreator: baris.gmvDariKreator,
          gmv_video_penjual: baris.gmvVideoPenjual, gmv_live_penjual: baris.gmvLivePenjual,
          pesanan_sku: baris.pesananSku, produk_terjual: baris.produkTerjual, impresi: baris.impresi, klik: baris.klik,
          ctr: baris.ctr, ctor: baris.ctor,
        });
      }
    }
  }
  await insertMassal(barisTtProductAnalytics, (p) => tx`insert into pdt_fact_sku_period ${tx(p)}`);

  // G2-01-SHOPEE-KESEHATAN-WRITER — `shopee_kesehatan` → `pdt_fact_kesehatan_penalti`
  // (lihat docblock `ekstrakBarisKesehatanShopee`, `@cdps/core` `pdt/fakta.ts`). Nol
  // identitas natural per-baris di sumber (sama alasan `pdt_fact_ads`) — replace-on-
  // recommit: DELETE scope (client_platform_id+periode) lalu INSERT ulang seluruh
  // baris dari batch yang sedang di-commit.
  const barisShopeeKesehatan: BarisInsert[] = [];
  if (berkasShopeeKesehatan.length > 0) {
    await tx`
      delete from pdt_fact_kesehatan_penalti
       where client_platform_id = ${clientPlatformId} and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasShopeeKesehatan) {
      for (const baris of pdt.ekstrakBarisKesehatanShopee(b.aoa, b.barisHeader)) {
        barisShopeeKesehatan.push({
          client_platform_id: clientPlatformId, periode: periodeAwalBulan, batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, poin: baris.poin, deskripsi: baris.deskripsi, durasi: baris.durasi,
        });
      }
    }
  }
  await insertMassal(barisShopeeKesehatan, (p) => tx`insert into pdt_fact_kesehatan_penalti ${tx(p)}`);

  // G3-02a — `shopee_chat` → `pdt_fact_layanan_chat` (lihat docblock
  // `ekstrakBarisLayananChatShopee`, `@cdps/core` `pdt/fakta.ts`). Nol
  // identitas natural per-baris di sumber (satu baris ringkasan per
  // unggahan) — replace-on-recommit, pola sama `pdt_fact_kesehatan_penalti`.
  const barisShopeeChat: BarisInsert[] = [];
  if (berkasShopeeChat.length > 0) {
    await tx`
      delete from pdt_fact_layanan_chat
       where client_platform_id = ${clientPlatformId} and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasShopeeChat) {
      for (const baris of pdt.ekstrakBarisLayananChatShopee(b.aoa, b.barisHeader)) {
        barisShopeeChat.push({
          client_platform_id: clientPlatformId, periode: periodeAwalBulan, batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, pengunjung: baris.pengunjung, chat_masuk: baris.chatMasuk,
          chat_dibalas: baris.chatDibalas, waktu_respon_detik: baris.waktuResponDetik, csat_persen: baris.csatPersen,
          total_pesanan: baris.totalPesanan, penjualan: baris.penjualan,
          tingkat_konversi_chat_dibalas: baris.tingkatKonversiChatDibalas,
        });
      }
    }
  }
  await insertMassal(barisShopeeChat, (p) => tx`insert into pdt_fact_layanan_chat ${tx(p)}`);

  // G4-03 aksi 4 — `shopee_diskon`/`shopee_flash_sale` → `pdt_fact_promo`.
  // Replace-on-recommit per (toko, jenis, periode), pola sama blok-blok di atas.
  //
  // Baris ditulis APA ADANYA, termasuk `Tipe Promosi='Semua'`. Pembacanya yang
  // WAJIB memilih: `'Semua'` adalah total periode yang sudah di-dedup Shopee,
  // baris lain adalah komponen yang boleh saling tumpang tindih (satu pesanan
  // bisa membawa beberapa tipe promosi). Menjumlahkan seluruh baris = bug kelas
  // `G1-07-SHOPEE-DOBEL-HITUNG`; lihat docblock ekstraktornya untuk angka nyata
  // yang membuktikannya (Σ komponen 25% di atas baris 'Semua' pada satu klien).
  const barisShopeeDiskon: BarisInsert[] = [];
  if (berkasShopeeDiskon.length > 0) {
    await tx`
      delete from pdt_fact_promo
       where client_platform_id = ${clientPlatformId} and jenis = 'diskon' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasShopeeDiskon) {
      for (const baris of pdt.ekstrakBarisPromoDiskonShopee(b.aoa, b.barisHeader)) {
        barisShopeeDiskon.push({
          client_platform_id: clientPlatformId, periode: periodeAwalBulan, batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'diskon', tipe_promosi: baris.tipePromosi,
          penjualan_dibuat: baris.penjualanDibuat, penjualan_siap_dikirim: baris.penjualanSiapDikirim,
          pesanan_dibuat: baris.pesananDibuat, pesanan_siap_dikirim: baris.pesananSiapDikirim,
        });
      }
    }
  }
  await insertMassal(barisShopeeDiskon, (p) => tx`insert into pdt_fact_promo ${tx(p)}`);

  const barisShopeeFlashSale: BarisInsert[] = [];
  if (berkasShopeeFlashSale.length > 0) {
    await tx`
      delete from pdt_fact_promo
       where client_platform_id = ${clientPlatformId} and jenis = 'flash_sale' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasShopeeFlashSale) {
      for (const baris of pdt.ekstrakBarisPromoFlashSaleShopee(b.aoa, b.barisHeader)) {
        barisShopeeFlashSale.push({
          client_platform_id: clientPlatformId, periode: periodeAwalBulan, batch_id: id,
          parser_versi: pdt.PDT_PARSER_VERSI, jenis: 'flash_sale', tipe_promosi: null,
          penjualan_dibuat: baris.penjualanDibuat, penjualan_siap_dikirim: baris.penjualanSiapDikirim,
          pesanan_dibuat: baris.pesananDibuat, pesanan_siap_dikirim: baris.pesananSiapDikirim,
          produk_dilihat: baris.produkDilihat, produk_diklik: baris.produkDiklik,
        });
      }
    }
  }
  await insertMassal(barisShopeeFlashSale, (p) => tx`insert into pdt_fact_promo ${tx(p)}`);

  // 2026-11-12 (`docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md`) —
  // `meta_ads` (Meta CPAS) → `pdt_fact_ads` sumber `meta_ads`. Replace-on-recommit per
  // (toko, sumber, periode), sama alasan `shopee_ads_cpc` (`sku_id`/`content_id` NULL ⇒
  // `ON CONFLICT` tidak aman). `tujuan = 'lower'` (CPAS = kampanye konversi pembelian) —
  // TAPI baris ini SENGAJA dikecualikan dari pembaca agregat iklan Shopee yang sudah ada
  // (`bacaKampanye`, E-03 ROAS Attainment, `pdt-prefill.bacaFaktaAds`): biaya Meta bukan
  // saldo iklan Shopee dan atribusinya milik Meta. Bacaan Meta hanya lewat `bacaMetaCpas`.
  const barisMetaAds: BarisInsert[] = [];
  if (berkasMetaAds.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'meta_ads' and periode = ${periodeAwalBulan}::date`;
    // Dua berkas Meta dalam satu paket digabung per kampanye (bukan menimpa) — kampanye yang
    // sama di dua berkas berarti dua potong periode yang sama-sama sah.
    const semua = berkasMetaAds.flatMap((b) => pdt.ekstrakBarisMetaAds(b.aoa, b.barisHeader));
    for (const baris of pdt.gabungBarisAdsPerKampanye(semua)) {
      barisMetaAds.push({
        client_platform_id: clientPlatformId, sumber: 'meta_ads', kampanye_id: baris.kampanyeId,
        sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
        biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik ?? null, pesanan_sku: null,
        gmv: baris.gmv, roas: baris.roas, tipe_kampanye_sumber: null, tujuan: 'lower',
      });
    }
  }
  await insertMassal(barisMetaAds, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // 2026-11-12 — `shopee_video_ringkasan` → `pdt_fact_video_periode` (SATU baris per toko+bulan;
  // lihat docblock `ekstrakVideoPeriodeShopee`). Replace-on-recommit. Bila paket membawa lebih
  // dari satu berkas Video Overview, berkas PERTAMA yang terbaca dipakai — satu periode hanya
  // punya satu ringkasan akun; menjumlahkan dua salinan berkas yang sama = hitung dobel.
  if (berkasShopeeVideoRingkasan.length > 0) {
    const v = berkasShopeeVideoRingkasan.map((b) => pdt.ekstrakVideoPeriodeShopee(b.aoa)).find((x) => x != null) ?? null;
    if (v) {
      await tx`
        delete from pdt_fact_video_periode
         where client_platform_id = ${clientPlatformId} and periode = ${periodeAwalBulan}::date`;
      await tx`insert into pdt_fact_video_periode ${tx({
        client_platform_id: clientPlatformId, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
        gmv_dibuat: v.gmvDibuat, gmv_siap_dikirim: v.gmvSiapDikirim, pesanan_dibuat: v.pesananDibuat,
        pesanan_siap_dikirim: v.pesananSiapDikirim, produk_terjual: v.produkTerjual, pembeli: v.pembeli,
        penonton: v.penonton, ditonton: v.ditonton, penonton_efektif: v.penontonEfektif, ctr: v.ctr, atc: v.atc,
        klik_produk: v.klikProduk, suka: v.suka, dibagikan: v.dibagikan, komentar: v.komentar,
        pengikut_baru: v.pengikutBaru, tingkat_selesai: v.tingkatSelesai,
        sumber_penonton: tx.json(v.sumberPenonton.map((x) => ({
          label: x.label, ditonton: x.ditonton, penonton: x.penonton, penonton_efektif: x.penontonEfektif,
        })) as never),
      } as never)}`;
    }
  }

  // 2026-09-16 — `tt_ads_product` → `pdt_fact_ads` (lihat docblock
  // `ekstrakBarisTtAdsProduct`, `@cdps/core` `pdt/fakta.ts`, untuk kenapa `roas`
  // DITURUNKAN dan `sku_id`/`content_id` SELALU null). Replace-on-recommit,
  // sama alasan `shopee_ads_live` di atas (`sku_id`/`content_id` NULL ⇒ `ON CONFLICT`
  // tidak aman dipakai lewat `uq_pdt_fact_ads`). `tayangan`/`klik` diisi 2026-09-16
  // (`G1-09-2BII-TTADS-SAMPLE` DITUTUP — sample asli mengonfirmasi `Impresi iklan
  // produk`/`Jumlah klik iklan produk` sebagai kolom nyata).
  const barisTtAdsProduct: BarisInsert[] = [];
  if (berkasTtAdsProduct.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_product' and periode = ${periodeAwalBulan}::date`;
    const kampanyeTertulis = new Set<string>();
    for (const b of formatLamaDulu(berkasTtAdsProduct)) {
      for (const baris of barisTtAdsUntukDitulis(b.modul.kode, pdt.ekstrakBarisTtAdsProduct(b.aoa, b.barisHeader), kampanyeTertulis)) {
        barisTtAdsProduct.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_product', kampanye_id: baris.kampanyeId, sku_id: null,
          content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik, pesanan_sku: baris.pesananSku,
          gmv: baris.gmv, roas: baris.roas, tipe_kampanye_sumber: baris.tipeKampanyeSumber, tujuan: 'lower',
        });
      }
    }
  }
  await insertMassal(barisTtAdsProduct, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // 2026-09-16 — `tt_ads_live` → `pdt_fact_ads` (lihat docblock `ekstrakBarisTtAdsLive`,
  // `@cdps/core` `pdt/fakta.ts` — sama alasan `tt_ads_product` di atas untuk `roas`
  // diturunkan/`sku_id`/`content_id` null/replace-on-recommit). `tayangan` diisi
  // 2026-09-16 (`G1-09-2BII-TTADS-SAMPLE` DITUTUP, dari `Tayangan LIVE`) — `klik`
  // TETAP null, modul ini tidak punya kolom klik (sama pola `shopee_ads_live`).
  // G3-06: `tipe_kampanye_sumber` SELALU null untuk modul ini — berkas "livestream data
  // for live campaigns" nol kolom konfigurasi kampanye, jadi tidak ada yang bisa dipanen.
  // `strategi.petakanTipeKampanye` mengembalikan 'live_ads' dari `sumber` saja untuk
  // `tt_ads_live`; kolomnya sengaja dibiarkan NULL supaya tidak ada nilai yang TAMPAK
  // dipanen dari berkas padahal berasal dari identitas modul. Satu rumah untuk asumsi itu.
  const barisTtAdsLive: BarisInsert[] = [];
  if (berkasTtAdsLive.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_live' and periode = ${periodeAwalBulan}::date`;
    const kampanyeTertulis = new Set<string>();
    for (const b of formatLamaDulu(berkasTtAdsLive)) {
      for (const baris of barisTtAdsUntukDitulis(b.modul.kode, pdt.ekstrakBarisTtAdsLive(b.aoa, b.barisHeader), kampanyeTertulis)) {
        barisTtAdsLive.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_live', kampanye_id: baris.kampanyeId, sku_id: null,
          content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: null, pesanan_sku: baris.pesananSku, gmv: baris.gmv,
          roas: baris.roas, tipe_kampanye_sumber: null, tujuan: 'lower',
        });
      }
    }
  }
  await insertMassal(barisTtAdsLive, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  // F-03 (M20 R9) — EMPAT modul TTAM → `pdt_fact_ads`, `tujuan = 'upper'`
  // LITERAL untuk keempatnya (lihat docblock `ekstrakBarisTtamVideoViews`/
  // `ekstrakBarisTtamConsideration`/`_Follows`/`_Showcase`, `@cdps/core`
  // `pdt/fakta.ts`, dan F-02 guardrail `docs/DECISIONS.md`
  // M20-F02-PDT-FACT-ADS-TUJUAN — baris ini otomatis dikeluarkan dari
  // `recomputeAdsMetricEntriesPdt`/ROAS Attainment GMV Max tanpa kode
  // tambahan di sini, gerbang itu sudah generik terhadap `tujuan`).
  // `gmv`/`pesanan_sku`/`roas` SELALU null — keempatnya upper-funnel, nol
  // kolom atribusi penjualan. `sku_id`/`content_id` SELALU null (sama alasan
  // `tt_ads_product`/`tt_ads_live` — delete-then-insert, bukan `ON
  // CONFLICT`, karena keduanya bagian kunci unik `uq_pdt_fact_ads`).
  // `tipe_kampanye_sumber` SELALU null — nol kolom konfigurasi kampanye
  // (sama pola `tt_ads_live`). `videoviews` nol kolom klik (lihat
  // `PdtBarisAdsTtamVideoViews`, `fakta.ts`) — `klik` literal `null` di
  // writer-nya; tiga modul lain (`Clicks (destination)`, sama skema kolom)
  // MENULIS `baris.klik`.
  //
  // `bacaIklanTiktok` (bagian "iklan"/GMV Max) TIDAK membaca EMPAT sumber
  // ini — query itu `sumber in ('tt_ads_product', 'tt_ads_live')` eksplisit
  // (allow-list, bukan deny-list), jadi baris TTAM terstruktur aman dari
  // section itu tanpa guardrail tambahan (diverifikasi sebelum menulis blok
  // ini). `bacaKampanye` ("Per Kampanye") SENGAJA tidak difilter sumber sama
  // sekali (docblock fungsi itu) — kampanye TTAM akan tampil di sana dengan
  // biaya+tayangan(+klik) terisi, gmv/roas '—' (jujur: kampanye awareness
  // memang tidak punya GMV terpaut), bukan bug.
  //
  // `hasil` (F-04, M20-R9-F-04-TAHAP-FUNNEL) — metrik OPTIMASI per modul:
  // `videoviews` → `baris.videoViews`, `consideration` → `baris.hasil`
  // (PERMANEN null, nol konsumen report), `follows`/`showcase` →
  // `baris.hasil` (Paid follows / Adds to cart (Shop)). Konsumen tunggal:
  // `bacaTahapTiktok` di bawah.
  const barisTtamVideoViews: BarisInsert[] = [];
  if (berkasTtamVideoViews.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_manager_videoviews' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtamVideoViews) {
      for (const baris of pdt.ekstrakBarisTtamVideoViews(b.aoa, b.barisHeader)) {
        barisTtamVideoViews.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_manager_videoviews', kampanye_id: baris.kampanyeId,
          sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: null, pesanan_sku: null, gmv: null, roas: null,
          tipe_kampanye_sumber: null, tujuan: 'upper', hasil: baris.videoViews,
        });
      }
    }
  }
  await insertMassal(barisTtamVideoViews, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  const barisTtamConsideration: BarisInsert[] = [];
  if (berkasTtamConsideration.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_manager_consideration' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtamConsideration) {
      for (const baris of pdt.ekstrakBarisTtamConsideration(b.aoa, b.barisHeader)) {
        barisTtamConsideration.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_manager_consideration', kampanye_id: baris.kampanyeId,
          sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik, pesanan_sku: null, gmv: null, roas: null,
          tipe_kampanye_sumber: null, tujuan: 'upper', hasil: baris.hasil,
        });
      }
    }
  }
  await insertMassal(barisTtamConsideration, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  const barisTtamFollows: BarisInsert[] = [];
  if (berkasTtamFollows.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_manager_follows' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtamFollows) {
      for (const baris of pdt.ekstrakBarisTtamFollows(b.aoa, b.barisHeader)) {
        barisTtamFollows.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_manager_follows', kampanye_id: baris.kampanyeId,
          sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik, pesanan_sku: null, gmv: null, roas: null,
          tipe_kampanye_sumber: null, tujuan: 'upper', hasil: baris.hasil,
        });
      }
    }
  }
  await insertMassal(barisTtamFollows, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);

  const barisTtamShowcase: BarisInsert[] = [];
  if (berkasTtamShowcase.length > 0) {
    await tx`
      delete from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and sumber = 'tt_ads_manager_showcase' and periode = ${periodeAwalBulan}::date`;
    for (const b of berkasTtamShowcase) {
      for (const baris of pdt.ekstrakBarisTtamShowcase(b.aoa, b.barisHeader)) {
        barisTtamShowcase.push({
          client_platform_id: clientPlatformId, sumber: 'tt_ads_manager_showcase', kampanye_id: baris.kampanyeId,
          sku_id: null, content_id: null, periode: periodeAwalBulan, batch_id: id, parser_versi: pdt.PDT_PARSER_VERSI,
          biaya: baris.biaya, tayangan: baris.tayangan, klik: baris.klik, pesanan_sku: null, gmv: null, roas: null,
          tipe_kampanye_sumber: null, tujuan: 'upper', hasil: baris.hasil,
        });
      }
    }
  }
  await insertMassal(barisTtamShowcase, (p) => tx`insert into pdt_fact_ads ${tx(p)}`);
}

/**
 * markRawStored — dipanggil route commit SEGERA setelah `commitUploadBatch`
 * berhasil DAN byte paket ZIP sudah diunggah ke `rawPath` (`unggahPdtRawObjek`,
 * `apps/api/src/lib/pdt-storage.ts`). Tidak mengulang gerbang izin — batch
 * `batchId` baru saja lahir dari `commitUploadBatch` yang SUDAH menegakkannya
 * dalam request yang sama; ini bukan endpoint publik terpisah.
 *
 * `raw_path` NULL sampai fungsi ini berhasil (komentar migrasi G1-01: "NULL
 * hanya sebelum upload selesai") — bila panggilan Storage gagal SETELAH
 * `commitUploadBatch` sukses, baris batch tetap ada (didiagnosis lewat
 * `pdt_file` yang sudah tertulis) tapi `raw_path` tertunda; belum ada jalur
 * retry otomatis untuk kasus ini (dicatat sebagai keterbatasan, bukan
 * kegagalan senyap — pemanggil menerima error dari langkah unggah Storage).
 */
export async function markRawStored(sql: Sql, batchId: number, rawPath: string, raw: PdtCommitRawMeta): Promise<void> {
  await sql`
    update pdt_upload_batch
       set raw_path = ${rawPath}, raw_sha256 = ${raw.sha256}, raw_bytes = ${raw.bytes},
           raw_entri = ${raw.entri}, raw_entri_dilewati = ${raw.entriDilewati}
     where id = ${batchId}`;
}

/** Hasil `konfirmasiIdentitasBatch` — `rawPath`/`rawDihapusPada` dibawa balik supaya pemanggil (route) tahu apakah reparse langsung mungkin (domain tidak pernah menyentuh Storage sendiri). */
export interface PdtKonfirmasiIdentitasHasil {
  batchId: number;
  clientPlatformId: number;
  platform: pdt.PdtPlatform;
  /** `shop_id` (Shopee) atau satu nilai `akun_konten_toko` (TikTok) yang baru terikat. */
  nilaiDiikat: string;
  rawPath: string | null;
  rawDihapusPada: string | null;
}

/**
 * konfirmasiIdentitasBatch — Rule 2 (Shopee)/Rule 4 (TikTok): AM mengonfirmasi
 * SEKALI usulan identitas yang sistem baca dari berkas
 * (`pdt_upload_batch.identitas_sumber`, ditulis `commitUploadBatch`/`reparsePdtBatch`
 * untuk verdict `usulkan_ikat`) — nilainya terikat PERMANEN ke
 * `client_platforms.shop_id` (Shopee) atau di-APPEND ke `akun_konten_toko` (TikTok,
 * array — toko yang sama boleh punya lebih dari satu akun konten yang sah).
 * `G1-09-KONFIRMASI-IDENTITAS` (`docs/backlog/PDT_BACKLOG.md`) — terbuka sejak
 * sub-langkah 2a, ditutup sesi ini.
 *
 * TIDAK PERNAH menimpa nilai yang sudah terikat (guard eksplisit — cermin
 * `validasiIdentitasShopee`/`validasiIdentitasTiktok`, `@cdps/core`: keduanya HANYA
 * mengembalikan `usulkan_ikat` saat kolom tujuan kosong, jadi guard ini seharusnya
 * tidak pernah tersentuh di jalur normal; tetap ditulis untuk race dua klik/dua batch
 * bersamaan — `for update` mengunci baris batch sepanjang transaksi).
 *
 * Domain TIDAK memicu reparse batch ini sendiri (arah dependensi tetap: domain tidak
 * pernah menyentuh Storage/ZIP, pola sama `commitUploadBatch`) — pemanggil (route)
 * yang menjalankan ulang pipeline reparse (G1-11) SEGERA setelah ini sukses, supaya
 * batch pindah dari `identitas_belum_terikat` tanpa menunggu tick harian.
 *
 * `koreksi` diisi ⇒ jalur koreksi Lead Account/Director untuk batch TikTok yang
 * DITOLAK karena identitas (`koreksiAkunKontenToko`, keputusan Yohan 2026-10-20);
 * tanpa `koreksi` perilakunya persis seperti di atas.
 */
export async function konfirmasiIdentitasBatch(
  sql: Sql,
  actor: Actor,
  batchId: number,
  koreksi?: PdtKoreksiAkunKontenInput,
): Promise<PdtKonfirmasiIdentitasHasil> {
  return withTransaction(sql, async (tx) => {
    const rows = await tx<{
      id: number;
      client_platform_id: number;
      platform: string;
      status: PdtCommitStatus;
      alasan_ditolak: string | null;
      identitas_sumber: Record<string, unknown> | null;
      raw_path: string | null;
      raw_dihapus_pada: string | null;
    }[]>`
      select id, client_platform_id, platform, status, alasan_ditolak, identitas_sumber, raw_path, raw_dihapus_pada
        from pdt_upload_batch
       where id = ${batchId}
       for update`;
    const batch = rows[0];
    if (!batch) throw new NotFoundError('[batch PDT tidak ditemukan]');

    const cpRow = await loadClientPlatformUntukPdt(tx, batch.client_platform_id);
    if (koreksi !== undefined) return koreksiAkunKontenToko(tx, actor, batch, cpRow, koreksi);
    if (!canUploadBatch(actor, lingkupDari(cpRow))) throw new ForbiddenError();

    if (batch.status !== 'identitas_belum_terikat') {
      throw new ValidationError('[batch ini tidak sedang menunggu konfirmasi identitas]');
    }
    if (!batch.identitas_sumber) {
      throw new ValidationError('[batch ini tidak membawa usulan identitas untuk dikonfirmasi]');
    }

    const platform = batch.platform as pdt.PdtPlatform;
    let nilai: string;
    let beforeJson: Record<string, unknown>;
    let afterJson: Record<string, unknown>;
    if (platform === 'shopee') {
      if (cpRow.shop_id != null) {
        throw new ValidationError('[shop_id toko ini sudah terikat sebelumnya — konfirmasi ini tidak berlaku lagi]');
      }
      nilai = String(batch.identitas_sumber.shop_id);
      await tx`update client_platforms set shop_id = ${nilai} where id = ${cpRow.id}`;
      beforeJson = { shop_id: null };
      afterJson = { shop_id: nilai };
    } else {
      const existing = cpRow.akun_konten_toko ?? [];
      nilai = String(batch.identitas_sumber.id_kreator);
      if (existing.includes(nilai)) {
        throw new ValidationError('[akun konten ini sudah terikat sebelumnya — konfirmasi ini tidak berlaku lagi]');
      }
      const setelah = [...existing, nilai];
      await tx`update client_platforms set akun_konten_toko = ${tx.json(setelah as never)} where id = ${cpRow.id}`;
      beforeJson = { akun_konten_toko: existing };
      afterJson = { akun_konten_toko: setelah };
    }

    await executors(tx).audit.insertAudit({
      entityType: 'client_platforms',
      entityId: String(cpRow.id),
      actorEmployeeId: actor.employeeId,
      action: 'pdt_identitas_dikonfirmasi',
      beforeJson,
      afterJson,
      createdBy: actor.employeeId,
    });

    return {
      batchId,
      clientPlatformId: Number(batch.client_platform_id),
      platform,
      nilaiDiikat: nilai,
      rawPath: batch.raw_path,
      rawDihapusPada: batch.raw_dihapus_pada,
    };
  });
}

export type PdtModeKoreksiAkunKonten = 'tambah' | 'ganti';

/** Koreksi `akun_konten_toko` dari batch TikTok yang DITOLAK karena identitas (keputusan Yohan 2026-10-20). */
export interface PdtKoreksiAkunKontenInput {
  mode: PdtModeKoreksiAkunKonten;
  alasan: string;
}

/**
 * Usulan `ID Kreator` batch TikTok yang ditolak KARENA identitas (Rule 3: nilai
 * berkas tidak terdaftar di `akun_konten_toko`) — `null` untuk penolakan lain
 * (rekonsiliasi, kolom hilang, Shopee). Satu definisi dipakai gerbang koreksi
 * dan riwayat batch, supaya tombol UI muncul persis di batch yang diterima server.
 */
function usulanKoreksiAkunKonten(b: {
  platform: string;
  status: PdtCommitStatus;
  alasan_ditolak: string | null;
  identitas_sumber: Record<string, unknown> | null;
}): string | null {
  if (b.platform !== 'tiktok' || b.status !== 'ditolak') return null;
  if (!b.alasan_ditolak?.startsWith('[ID Kreator di berkas (')) return null;
  const usulan = b.identitas_sumber?.id_kreator;
  return typeof usulan === 'string' && usulan !== '' ? usulan : null;
}

/**
 * Jalur koreksi `konfirmasiIdentitasBatch` (dipanggil di dalam transaksinya,
 * baris batch sudah terkunci `for update`). PDT Rule 3-4 dilonggarkan Yohan
 * 2026-10-20 (`docs/decisions/2026-10-20-pdt-identitas-tiktok-koreksi.md`):
 * Lead Account/Director boleh MENAMBAH (`tambah`) atau MENGGANTI (`ganti`)
 * `akun_konten_toko` memakai usulan batch yang ditolak, dengan alasan wajib dan
 * satu baris audit. Batch-nya diproses ulang oleh pemanggil (route), sama
 * persis seperti sesudah konfirmasi `identitas_belum_terikat`.
 */
async function koreksiAkunKontenToko(
  tx: TransactionSql,
  actor: Actor,
  batch: {
    id: number;
    client_platform_id: number;
    platform: string;
    status: PdtCommitStatus;
    alasan_ditolak: string | null;
    identitas_sumber: Record<string, unknown> | null;
    raw_path: string | null;
    raw_dihapus_pada: string | null;
  },
  cpRow: ClientPlatformRow,
  koreksi: PdtKoreksiAkunKontenInput,
): Promise<PdtKonfirmasiIdentitasHasil> {
  if (!permission.isSpv(actor, ACCOUNT_DIVISION)) throw new ForbiddenError();
  if (koreksi.mode !== 'tambah' && koreksi.mode !== 'ganti') {
    throw new ValidationError("[mode koreksi harus 'tambah' atau 'ganti']");
  }
  const alasan = koreksi.alasan.trim();
  if (alasan === '') throw new ValidationError('[alasan koreksi akun konten toko wajib diisi]');

  const nilai = usulanKoreksiAkunKonten(batch);
  if (nilai == null) {
    throw new ValidationError('[batch ini tidak ditolak karena ID Kreator TikTok — koreksi akun konten toko tidak berlaku]');
  }

  const sebelum = cpRow.akun_konten_toko ?? [];
  const setelah = koreksi.mode === 'ganti' ? [nilai] : sebelum.includes(nilai) ? sebelum : [...sebelum, nilai];
  await tx`update client_platforms set akun_konten_toko = ${tx.json(setelah as never)} where id = ${cpRow.id}`;
  await executors(tx).audit.insertAudit({
    entityType: 'client_platform',
    entityId: String(cpRow.id),
    actorEmployeeId: actor.employeeId,
    action: 'akun_konten_toko_koreksi',
    beforeJson: { akun_konten_toko: sebelum },
    afterJson: { akun_konten_toko: setelah, mode: koreksi.mode, batch_id: Number(batch.id), alasan },
    createdBy: actor.employeeId,
  });

  return {
    batchId: Number(batch.id),
    clientPlatformId: Number(batch.client_platform_id),
    platform: 'tiktok',
    nilaiDiikat: nilai,
    rawPath: batch.raw_path,
    rawDihapusPada: batch.raw_dihapus_pada,
  };
}

/** Status paket TAMPILAN (G1-09 bullet 4) — turunan dari tiga kolom DB, bukan kolom baru. */
export type PdtPaketStatus = 'tersedia' | 'kedaluwarsa' | 'legal_hold';

/** Satu baris riwayat batch — dipakai halaman upload untuk daftar "batch toko ini", termasuk yang `ditolak` (Rule 10: diagnosis tanpa upload ulang). */
export interface PdtBatchRingkas {
  id: number;
  clientPlatformId: number;
  platform: pdt.PdtPlatform;
  status: PdtCommitStatus;
  alasanDitolak: string | null;
  reconcileDeltaPct: number | null;
  periodeMulai: string;
  periodeSelesai: string;
  dibuatPada: string;
  dibuatOleh: string;
  paketStatus: PdtPaketStatus;
  /** `null` hanya bila `paketStatus==='kedaluwarsa'` (paket sudah dipurge, Rule 45) — selain itu selalu tanggal, termasuk `legal_hold`. */
  retensiSampai: string | null;
  /** `pdt_upload_batch.menggantikan_batch_id` (G1-12, Rule 36) — batch LAMA yang baris ini gantikan, `null` bila baris ini bukan hasil supersede. */
  menggantikanBatchId: number | null;
  /** Usulan koreksi `akun_konten_toko` (batch TikTok ditolak karena identitas) + nilai tersimpan sekarang; `null` bila batch ini tidak bisa dikoreksi. */
  koreksiIdentitas: { usulan: string; akunKontenToko: string[] } | null;
  /** Tanggal pertama/terakhir `pdt_fact_shop_daily` yang MASIH milik batch ini; `null` = nol fakta harian (gagal diparse, atau sudah ditimpa batch lain). */
  faktaHarianMulai: string | null;
  faktaHarianSelesai: string | null;
  /** PDT-UPLOAD-PERBAIKAN — kosong untuk batch tanpa masalah dan batch `digantikan`. */
  perbaikan: readonly pdt.PdtPerbaikan[];
}

/**
 * listRiwayatBatchPdt — G1-09 bullet 4 ("UI batch wajib menampilkan status
 * paket: tersedia/kedaluwarsa/legal hold"), sub-langkah 3. Seluruh baris
 * `pdt_upload_batch` satu toko klien, terbaru dulu — TERMASUK batch
 * `ditolak`/`digantikan` (Rule 10 error path: batch gagal tetap tersimpan
 * beserta alasannya, "agar bisa didiagnosis tanpa upload ulang" — daftar ini
 * adalah permukaan diagnosis itu, sebelum ini hanya bisa dibaca lewat SQL
 * langsung). `paketStatus` diturunkan dari tiga kolom yang SUDAH ada
 * (`legal_hold`/`raw_dihapus_pada`/`retensi_sampai`, migrasi G1-01) — bukan
 * kolom/state machine baru (pagar #5 PDT_BACKLOG.md §0, PDT tetap nol
 * lifecycle). Gerbang izin: `canBacaRiwayatUpload` (pengunggah yang sah, plus
 * Lead Account untuk klien anggota timnya).
 */
export async function listRiwayatBatchPdt(sql: Sql, actor0: Actor, clientPlatformId: number): Promise<PdtBatchRingkas[]> {
  const actor = await withLeadTeam(sql, actor0);
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  if (!canBacaRiwayatUpload(actor, lingkupDari(row))) throw new ForbiddenError();

  const rows = await sql<{
    // `bigint` (int8, OID 20) — driver mengembalikan STRING (pencegahan
    // presisi, sama pola px/produkexchange `Number(r.gmv_30d)`), BUKAN JS
    // number apa adanya. Nol konversi di sini pernah menghasilkan wire
    // `client_platform_id: "626"` (string) alih-alih `626` (number) — ditemukan
    // lewat tes route (JSON round-trip mengungkap yang test domain langsung
    // tidak, karena `toEqual` di sana membandingkan objek TS, bukan JSON).
    id: string;
    client_platform_id: string;
    platform: string;
    status: PdtCommitStatus;
    alasan_ditolak: string | null;
    reconcile_delta_pct: string | null;
    periode_mulai: string;
    periode_selesai: string;
    dibuat_pada: string;
    dibuat_oleh: string;
    legal_hold: boolean;
    raw_dihapus_pada: string | null;
    retensi_sampai: string | null;
    menggantikan_batch_id: string | null;
    identitas_sumber: Record<string, unknown> | null;
    fakta_harian_mulai: string | null;
    fakta_harian_selesai: string | null;
    perbaikan: pdt.PdtPerbaikan[] | null;
  }[]>`
    select id, client_platform_id, platform, status, alasan_ditolak, reconcile_delta_pct, identitas_sumber,
           to_char(periode_mulai, 'YYYY-MM-DD') as periode_mulai,
           to_char(periode_selesai, 'YYYY-MM-DD') as periode_selesai,
           dibuat_pada::text as dibuat_pada, dibuat_oleh, legal_hold, raw_dihapus_pada,
           to_char(retensi_sampai, 'YYYY-MM-DD') as retensi_sampai, menggantikan_batch_id,
           h.fakta_harian_mulai, h.fakta_harian_selesai,
           -- PDT-UPLOAD-PERBAIKAN: hasil baca TERAKHIR (commit atau reparse) dari log-nya.
           (select a.after_json -> 'perbaikan' from audit_log a
             where a.entity_type = 'pdt_upload_batch' and a.entity_id = pdt_upload_batch.id::text
               and a.action in ('pdt_batch_committed', 'pdt_reparse')
             order by a.id desc limit 1) as perbaikan
      from pdt_upload_batch
      left join (
        select batch_id, to_char(min(tanggal), 'YYYY-MM-DD') as fakta_harian_mulai,
               to_char(max(tanggal), 'YYYY-MM-DD') as fakta_harian_selesai
          from pdt_fact_shop_daily
         where client_platform_id = ${clientPlatformId}
         group by batch_id
      ) h on h.batch_id = pdt_upload_batch.id
     where client_platform_id = ${clientPlatformId}
     order by id desc`;

  // Batch dari sebelum PDT-UPLOAD-PERBAIKAN belum menyimpan daftarnya — diturunkan
  // dari `pdt_file` (hasil baca saat diunggah) lewat fungsi yang sama.
  const lama = rows.filter((r) => r.perbaikan == null && r.status !== 'digantikan').map((r) => r.id);
  const berkasLama = lama.length === 0 ? [] : await sql<{
    batch_id: string; nama: string; modulKode: string | null; status: 'ok' | 'sebagian' | 'gagal'; pesan: string | null;
  }[]>`
    select batch_id::text as batch_id, nama_entri as nama, modul_kode as "modulKode", parse_status as status, parse_error as pesan
      from pdt_file
     where batch_id = any(${lama}::bigint[])
     order by id`;

  return rows.map((r) => {
    const usulan = usulanKoreksiAkunKonten(r);
    return {
      id: Number(r.id),
      clientPlatformId: Number(r.client_platform_id),
      platform: r.platform as pdt.PdtPlatform,
      status: r.status,
      alasanDitolak: r.alasan_ditolak,
      reconcileDeltaPct: r.reconcile_delta_pct == null ? null : Number(r.reconcile_delta_pct),
      periodeMulai: r.periode_mulai,
      periodeSelesai: r.periode_selesai,
      dibuatPada: r.dibuat_pada,
      dibuatOleh: r.dibuat_oleh,
      paketStatus: r.legal_hold ? 'legal_hold' : r.raw_dihapus_pada != null ? 'kedaluwarsa' : 'tersedia',
      retensiSampai: r.raw_dihapus_pada != null ? null : r.retensi_sampai,
      menggantikanBatchId: r.menggantikan_batch_id == null ? null : Number(r.menggantikan_batch_id),
      koreksiIdentitas: usulan == null ? null : { usulan, akunKontenToko: row.akun_konten_toko ?? [] },
      faktaHarianMulai: r.fakta_harian_mulai,
      faktaHarianSelesai: r.fakta_harian_selesai,
      perbaikan: r.status === 'digantikan' ? [] : r.perbaikan ?? susunPerbaikanBatch(
        r.platform as pdt.PdtPlatform, r.status, r.alasan_ditolak, berkasLama.filter((b) => b.batch_id === String(r.id)),
      ),
    };
  });
}

// ===========================================================================
// G1-10 — Job purge harian (Flow E, Rule 45-49; `docs/backlog/PDT_BACKLOG.md`
// G1-10, `docs/prd/CDPS_PDT_Pusat_Data_Toko.md` §3/§4).
//
// Domain hanya memutuskan APA yang dihapus (baca+tulis DB) — penghapusan
// OBJEK STORAGE sungguhan ada di lapisan route (`apps/api/src/lib/pdt-storage.ts`
// `hapusPdtRawObjek`), pola sama `commitUploadBatch`/`unggahPdtRawObjek`: domain
// tidak pernah memanggil Storage REST langsung. Urutan dua fungsi di bawah
// cermin Flow E: `planPdtPurgeTick` (langkah 1-3, baca + pagar) dijalankan
// route LEBIH DULU; untuk tiap kandidat route memanggil `hapusPdtRawObjek`
// sendiri-sendiri (Rule 46 error path — satu objek gagal tidak menghentikan
// sisanya); hasilnya dikumpulkan lalu diserahkan ke `finalizePdtPurgeTick`
// (langkah 4/6, tulis).
//
// Cakupan SENGAJA dipersempit dari Rule 45 penuh sesi 26 (dicatat
// `docs/DECISIONS.md` — Open, BELUM ditutup sesi 28):
//   recompute perpanjangan retensi (Rule 45 langkah 2) HARI INI hanya
//   membaca `retensi_sampai`/`legal_hold` yang sudah tersimpan (default
//   120 hari verified / 30 hari ditolak, migrasi G1-01) — DUA dari EMPAT
//   pemicu perpanjangan ("menopang laporan yang sudah dikirim" →
//   `pdt_laporan_kiriman`, "SKU di katalog PX" → `px_sku_volume`)
//   menunjuk tabel yang BELUM ADA (G2-01/G5 belum dibangun). Purge hari
//   ini tidak bisa salah memperpanjang retensi yang seharusnya
//   diperpanjang oleh dua pemicu itu — karena tidak ada baris yang bisa
//   dibaca untuk memutuskannya — tapi juga tidak bisa BENAR
//   melakukannya. Menutup gap ini adalah pekerjaan lanjutan G2-01/G5.
//
// Pass KEDUA Flow E (Rule 49 — objek yatim > 7 hari) dibangun sesi 28
// (`G1-10-ORPHAN-PASS`, `docs/DECISIONS.md`): `planPdtOrphanPurgeTick` di
// bawah menerima daftar SELURUH objek bucket sebagai parameter (bukan
// memanggil Storage sendiri — domain tidak pernah bicara Storage REST
// langsung, pola sama pass pertama) hasil `listPdtRawObjekRekursif`
// (`apps/api/src/lib/pdt-storage.ts`, baru), lalu memutuskan mana yang
// "yatim": path yang TIDAK muncul di `pdt_upload_batch.raw_path` MANA PUN
// (bukan hanya yang aktif — batch yang sudah `raw_dihapus_pada` pun raw_path-nya
// tetap "dikenal", objek fisiknya harusnya sudah tidak ada; kalaupun ada sisa
// karena kegagalan hapus lampau, itu tanggung jawab pass PERTAMA mencoba lagi,
// bukan pass ini) DAN umurnya (`createdAt` Storage) > 7 hari. Objek yang
// umurnya TIDAK diketahui (Storage tidak mengembalikan `created_at`) SENGAJA
// tidak pernah jadi kandidat — pagar konservatif yang sama semangatnya dengan
// Rule 48: tidak bisa membuktikan umur berarti tidak boleh menghapus.
// ===========================================================================

/** Rule 48 — pagar harian: tidak boleh menghapus > 5% objek aktif per hari tanpa ACC Director. */
export const PDT_PURGE_GUARD_PCT = 5;

/** Actor sistem untuk audit/notifikasi tick — pola sama `plan.ts` `PLAN_JOB_ACTOR_ID`. */
const PDT_PURGE_ACTOR = 'SISTEM';

const MSG_PDT_PURGE_TANGGAL_INVALID = '[tanggal tick tidak valid]';

/** Satu batch yang lolos gerbang Rule 45/48 dan siap dihapus objek storage-nya. */
export interface PdtPurgeCandidate {
  batchId: number;
  rawPath: string;
  rawBytes: number | null;
}

/** Rencana tick hari ini — hasil `planPdtPurgeTick` (Flow E langkah 1-3). */
export interface PdtPurgeTickPlan {
  today: string;
  totalObjekAktif: number;
  ambangObjek: number;
  kandidat: readonly PdtPurgeCandidate[];
  pagarTerlampaui: boolean;
}

/** Hasil mencoba menghapus SATU kandidat — dilaporkan balik route setelah memanggil Storage. */
export interface PdtPurgeOutcome {
  batchId: number;
  bytes: number | null;
  berhasil: boolean;
}

/** Rekap akhir tick — hasil `finalizePdtPurgeTick` (Flow E langkah 4/6). */
export interface PdtPurgeTickResult {
  today: string;
  dihapus: number;
  bytesDihapus: number;
  gagal: number;
  pagarTerlampaui: boolean;
}

/** Directors' employee ids (peran berlapis) — pola sama `finance.ts` `directorIds` (tidak diekspor di sana). */
async function pdtDirectorIds(sql: Sql): Promise<string[]> {
  const rows = await sql<{ employee_id: string }[]>`
    select e.employee_id
      from employee_layered_roles r
      join employees e on e.employee_id = r.employee_id
     where r.role = 'director' and r.enabled = true and e.status_aktif = true
     order by e.employee_id`;
  return rows.map((r) => r.employee_id);
}

/**
 * planPdtPurgeTick — Flow E langkah 1-3. Memilih batch `retensi_sampai < today`,
 * `legal_hold = false`, `raw_dihapus_pada IS NULL`, `raw_path IS NOT NULL`
 * (langkah 1; langkah 2 recompute — lihat catatan cakupan di atas). Langkah 3:
 * kandidat melebihi `PDT_PURGE_GUARD_PCT`% dari objek aktif ⇒ PAGAR (Rule 48)
 * — kandidat dikosongkan, notifikasi ke Directors dikirim, NOL baris disentuh.
 * Murni baca, ditambah (hanya bila pagar tersentuh) SATU tulis notifikasi —
 * TIDAK menghapus objek storage maupun mengisi `raw_dihapus_pada` (itu
 * `finalizePdtPurgeTick`, dipanggil route SETELAH penghapusan storage
 * sungguhan). Idempoten dalam satu hari: batch yang sudah `raw_dihapus_pada`
 * tidak pernah lagi jadi kandidat.
 */
export async function planPdtPurgeTick(sql: Sql, today: string): Promise<PdtPurgeTickPlan> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    throw new ValidationError(MSG_PDT_PURGE_TANGGAL_INVALID);
  }

  const [{ n: totalObjekAktif }] = await sql<{ n: number }[]>`
    select count(*)::int as n
      from pdt_upload_batch
     where raw_path is not null and raw_dihapus_pada is null`;

  const kandidatRows = await sql<{ id: number; raw_path: string; raw_bytes: number | null }[]>`
    select id, raw_path, raw_bytes
      from pdt_upload_batch
     where raw_path is not null and raw_dihapus_pada is null
       and legal_hold = false and retensi_sampai < ${today}::date
     order by id`;
  const semuaKandidat: PdtPurgeCandidate[] = kandidatRows.map((r) => ({
    batchId: r.id,
    rawPath: r.raw_path,
    rawBytes: r.raw_bytes,
  }));

  const ambangObjek = Math.floor((totalObjekAktif * PDT_PURGE_GUARD_PCT) / 100);
  const pagarTerlampaui = semuaKandidat.length > ambangObjek;

  if (pagarTerlampaui) {
    const directors = await pdtDirectorIds(sql);
    if (directors.length > 0) {
      await notification.emit(executors(sql).notify, {
        event: notification.EVENTS.PdtPurgeGuardExceeded,
        entityType: 'pdt_upload_batch',
        entityId: today,
        actor: PDT_PURGE_ACTOR,
        explicitRecipients: directors,
        notifyActor: false,
        deepLink: '/pdt/batches',
      });
    }
    return { today, totalObjekAktif, ambangObjek, kandidat: [], pagarTerlampaui: true };
  }

  return { today, totalObjekAktif, ambangObjek, kandidat: semuaKandidat, pagarTerlampaui: false };
}

/**
 * finalizePdtPurgeTick — Flow E langkah 4/6. Dipanggil route SETELAH mencoba
 * menghapus objek storage tiap kandidat (`hapusPdtRawObjek`, framework-free,
 * lapisan `apps/api`) — `hasil` membawa sukses/gagal per batch. Hanya batch
 * `berhasil` yang `raw_dihapus_pada` diisi (Rule 46: "hanya diisi setelah
 * penghapusan objek benar-benar berhasil"); yang gagal dibiarkan NULL untuk
 * dicoba lagi tick besok (Rule 46 error path) — TIDAK menghentikan batch lain
 * dalam tick yang sama (pemanggil sudah mengiterasi semuanya sebelum sampai
 * di sini). Rule 47: SATU entri `audit_log` per tick (bukan per objek)
 * merekap jumlah objek + total byte — nol entri ditulis bila nol objek
 * berhasil dihapus (mis. seluruh kandidat gagal, atau kandidat memang kosong).
 */
export async function finalizePdtPurgeTick(
  sql: Sql,
  today: string,
  hasil: readonly PdtPurgeOutcome[],
): Promise<PdtPurgeTickResult> {
  const berhasil = hasil.filter((h) => h.berhasil);
  const gagal = hasil.length - berhasil.length;
  const bytesDihapus = berhasil.reduce((n, h) => n + (h.bytes ?? 0), 0);

  for (const h of berhasil) {
    await sql`
      update pdt_upload_batch set raw_dihapus_pada = now()
       where id = ${h.batchId} and raw_dihapus_pada is null`;
  }

  if (berhasil.length > 0) {
    await executors(sql).audit.insertAudit({
      entityType: 'pdt_purge_tick',
      entityId: today,
      actorEmployeeId: PDT_PURGE_ACTOR,
      action: 'pdt_raw_purged',
      beforeJson: null,
      afterJson: {
        jumlah_objek: berhasil.length,
        total_bytes: bytesDihapus,
        batch_ids: berhasil.map((h) => h.batchId),
      },
      createdBy: PDT_PURGE_ACTOR,
    });
  }

  return { today, dihapus: berhasil.length, bytesDihapus, gagal, pagarTerlampaui: false };
}

/** Umur minimum (hari) sebelum objek yatim boleh dipurge (Rule 49). */
export const PDT_ORPHAN_UMUR_HARI = 7;

/** Satu objek storage sungguhan — hasil `listPdtRawObjekRekursif` (lapisan `apps/api`). */
export interface PdtRawObjekStorage {
  path: string;
  createdAt: string | null;
}

/** Satu objek yatim yang lolos gerbang Rule 49 dan siap dihapus. */
export interface PdtOrphanCandidate {
  path: string;
}

/** Rencana pass kedua tick hari ini — hasil `planPdtOrphanPurgeTick`. */
export interface PdtOrphanPurgeTickPlan {
  today: string;
  kandidat: readonly PdtOrphanCandidate[];
}

/** Hasil mencoba menghapus SATU objek yatim — dilaporkan balik route setelah memanggil Storage. */
export interface PdtOrphanPurgeOutcome {
  path: string;
  berhasil: boolean;
}

/** Rekap akhir pass kedua tick — hasil `finalizePdtOrphanPurgeTick`. */
export interface PdtOrphanPurgeTickResult {
  today: string;
  dihapus: number;
  gagal: number;
}

/**
 * planPdtOrphanPurgeTick — Flow E langkah 5 (Rule 49). Menerima `semuaObjek`
 * (SUDAH dilisting rekursif oleh pemanggil, `listPdtRawObjekRekursif` —
 * fungsi ini murni membandingkan, nol panggilan Storage) dan menandai yang
 * TIDAK punya baris `pdt_upload_batch.raw_path` MANA PUN (verified, ditolak,
 * sudah dihapus — semuanya "dikenal", hanya path yang benar-benar nol baris
 * yang yatim) DAN `createdAt`-nya lebih tua dari `PDT_ORPHAN_UMUR_HARI` hari.
 * Objek ber-`createdAt` null (umur tidak diketahui) TIDAK PERNAH jadi
 * kandidat — pagar konservatif, bukan bug. Nol pagar 5% di sini: Rule 48
 * ("tidak boleh menghapus objek yang retensi_sampai-nya belum lewat")
 * bicara tentang batch yang retensinya belum lewat, dan objek yatim
 * (Rule 49) tidak punya `retensi_sampai` sama sekali — tidak dikenakan
 * Rule 48.
 */
export async function planPdtOrphanPurgeTick(
  sql: Sql,
  today: string,
  semuaObjek: readonly PdtRawObjekStorage[],
): Promise<PdtOrphanPurgeTickPlan> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    throw new ValidationError(MSG_PDT_PURGE_TANGGAL_INVALID);
  }

  const dikenalRows = await sql<{ raw_path: string }[]>`
    select raw_path from pdt_upload_batch where raw_path is not null`;
  const dikenal = new Set(dikenalRows.map((r) => r.raw_path));

  const ambangWaktu = new Date(`${today}T00:00:00.000Z`).getTime() - PDT_ORPHAN_UMUR_HARI * 24 * 60 * 60 * 1000;
  const kandidat: PdtOrphanCandidate[] = semuaObjek
    .filter((o) => !dikenal.has(o.path))
    .filter((o) => o.createdAt !== null && new Date(o.createdAt).getTime() < ambangWaktu)
    .map((o) => ({ path: o.path }));

  return { today, kandidat };
}

/**
 * finalizePdtOrphanPurgeTick — rekap pass kedua. Objek yatim tidak punya
 * baris `pdt_upload_batch` untuk ditandai (beda dari pass pertama) — hanya
 * SATU entri `audit_log` (`action='pdt_raw_orphan_purged'`) per tick yang
 * berhasil menghapus ≥1 objek (Rule 47, pola sama pass pertama).
 */
export async function finalizePdtOrphanPurgeTick(
  sql: Sql,
  today: string,
  hasil: readonly PdtOrphanPurgeOutcome[],
): Promise<PdtOrphanPurgeTickResult> {
  const berhasil = hasil.filter((h) => h.berhasil);
  const gagal = hasil.length - berhasil.length;

  if (berhasil.length > 0) {
    await executors(sql).audit.insertAudit({
      entityType: 'pdt_purge_tick',
      entityId: today,
      actorEmployeeId: PDT_PURGE_ACTOR,
      action: 'pdt_raw_orphan_purged',
      beforeJson: null,
      afterJson: { jumlah_objek: berhasil.length, paths: berhasil.map((h) => h.path) },
      createdBy: PDT_PURGE_ACTOR,
    });
  }

  return { today, dihapus: berhasil.length, gagal };
}

// ===========================================================================
// G1-11 — Job reparse dari paket ZIP (Flow D; `docs/backlog/PDT_BACKLOG.md`
// G1-11, `docs/prd/CDPS_PDT_Pusat_Data_Toko.md` §3/§4).
//
// **G1-11-REPARSE-RECOMPUTE-STATUS DITUTUP (keputusan pemilik, `docs/DECISIONS.md`
// 2026-09-16): "reparse WAJIB ulang rekonsiliasi (D-16/PDT-16) + validasi
// identity. Status batch di-recompute dari hasil parse baru; snapshot laporan
// terkirim tidak berubah (Flow D)."** Ini MELEBARKAN cakupan sesi 28/29 (yang
// sengaja dipersempit ke bacaan literal Flow D langkah 2 — "memparse ulang",
// "menaikkan parser_versi", "mencatat audit_logs" saja — karena PRD sendiri
// diam soal status/identitas/rekonsiliasi) — pemilik sekarang menjawab
// pertanyaan yang sengaja dibiarkan terbuka sesi itu: YA, reparse harus
// menjalankan ULANG `resolveStatusIdentitasRekonsiliasi` (fungsi yang SAMA
// dipakai `commitUploadBatch`, diekstrak justru supaya ini bisa dipakai
// ulang tanpa duplikasi) atas hasil parse BARU, dan menulis ulang
// `status`/`alasan_ditolak`/`reconcile_delta_pct`/`identitas_sumber` batch
// bila hasilnya berbeda dari sebelumnya (mis. bug parser yang diperbaiki
// mengubah hasil rekonsiliasi Rule 13-16 — batch yang tadinya `ditolak`
// karena selisih GMV, dengan parser baru sebenarnya `verified`).
//
// **`retensi_sampai`/`retensi_alasan` TETAP TIDAK disentuh** — keputusan
// pemilik hanya menyebut "status batch", bukan retensi; Rule 45 (baseline
// 120/30 hari) berjalan HANYA saat batch dibuat (`commitUploadBatch`), dan
// perpanjangan (G1-10-RETENSI-RECOMPUTE/G1-10-ORPHAN-PASS) sudah dipicu jalur
// lain (kirim laporan/katalog PX) — menebak aturan retensi tambahan di sini
// berarti mengarang scope yang tidak diminta.
//
// **`uq_pdt_upload_batch_verified` (Rule 36)** — kasus yang membuat sesi 28
// awalnya ragu: bila reparse membuat batch INI jadi `verified` padahal SUDAH
// ADA batch verified LAIN untuk `(client_platform_id, periode_mulai,
// periode_selesai)` yang sama (mis. batch pengganti yang diunggah manual
// SETELAH batch lama gagal rekonsiliasi), UPDATE-nya akan membentur unique
// index itu. Ditangkap sama seperti `commitUploadBatch` (`isUniqueViolation`)
// dan diterjemahkan jadi `ValidationError` BI — AM diberi tahu ada konflik
// verified ganda untuk didiagnosis manual, bukan 500 mentah atau silently
// overwrite salah satu batch.
//
// **Snapshot laporan terkirim TIDAK berubah** (Flow D langkah 3, PRD §4) —
// invarian ini SUDAH terjamin struktural tanpa kode tambahan: `kirimLaporanPdt`
// menulis `pdt_laporan_kiriman` sebagai salinan BEKU sekali saat kirim
// (`trg_pdt_laporan_kiriman_frozen`), reparse tidak pernah menyentuh tabel
// itu — hanya laporan yang BELUM dikirim (dibaca `bacaLaporanPdt` langsung
// dari `pdt_fact_*`/`pdt_upload_batch` TERKINI) yang otomatis ikut status
// baru.
//
// `reparsePdtBatch` di bawah menulis ulang baris fakta (lewat
// `tulisFaktaModulTerparse`, SAMA fungsi yang dipakai `commitUploadBatch`)
// untuk (client_platform_id, periode) batch yang SUDAH ADA, memakai `id`
// batch itu APA ADANYA — TIDAK PERNAH membuat baris `pdt_upload_batch` baru
// (Rule 5, periode batch tidak di-re-derive dari berkas yang diparse ulang),
// dan TIDAK menulis ulang `pdt_file` (metadata deteksi batch ASLI tetap
// sebagai riwayat apa adanya, override AM dibaca ulang dari sana — lihat di
// bawah).
//
// **Identitas `tolak` pada reparse** mengosongkan seluruh array berkas
// sebelum ditulis ke `tulisFaktaModulTerparse` — pola SAMA `commitUploadBatch`
// (Rule 2-4: batch yang identitasnya tidak valid tidak boleh menyumbang baris
// fakta BARU). **Baris fakta LAMA batch ini (ditulis sebelum reparse, saat
// identitas masih valid) TIDAK ikut terhapus** — tiap blok
// `tulisFaktaModulTerparse` membungkus delete-then-insert-nya dengan
// `if (berkasXxx.length > 0)` (dicek langsung ke kode, bukan diasumsikan):
// array kosong ⇒ delete-nya TIDAK PERNAH dijalankan sama sekali. Ini
// batasan yang SUDAH ada, bukan yang reparse ciptakan — `commitUploadBatch`
// sendiri punya batasan yang SAMA untuk batch baru yang lahir `tolak` (delete
// itu berkunci `client_platform_id`+`sumber`+`periode`, BUKAN `batch_id`,
// justru supaya upload baru yang gagal identitas tidak menghapus fakta batch
// LAIN yang sedang menopang periode yang sama). Konsekuensinya: bila reparse
// menemukan identitas yang TERNYATA salah, batch ditandai `ditolak` (Rule
// 2-4, laporan berhenti memakai batch ini lewat status), tapi baris fakta
// lama tetap ada di `pdt_fact_*` sampai batch PENGGANTI (baru, identitas
// benar) commit ke periode yang sama dan menimpanya lewat replace-on-recommit
// — sengaja TIDAK diperluas menjadi delete ber-`batch_id` di sini karena itu
// mengubah kontrak `tulisFaktaModulTerparse` yang dipakai BERSAMA
// `commitUploadBatch`, di luar cakupan keputusan pemilik ("status batch
// di-recompute").
//
// AM override (`pdt_file.deteksi_oleh = 'override_am'`) dari commit ASLI
// dipertahankan otomatis (dibaca ulang dari `pdt_file`, bukan parameter
// terpisah) — modul lain di-deteksi ULANG dengan `tandaTanganKolom`
// TERKINI, supaya bug deteksi yang sudah diperbaiki (mis. PR #387 ambiguitas
// `shopee_ams_afiliasi`) ikut membetulkan batch lama, bukan hanya batch
// baru. Route (`internal/pdt/reparse/tick`) menjalankan pipeline
// unduh-ekstrak-deteksi YANG SAMA dengan commit (Flow A) — domain tidak
// pernah menyentuh Storage/ZIP.
//
// Trigger: TICK HARIAN (pola sama G1-10 purge) memindai
// `parser_versi < PDT_PARSER_VERSI` — nol biaya pada hari biasa (predikat
// itu kosong sampai `PDT_PARSER_VERSI` dinaikkan), otomatis memproses
// backlog begitu ia naik. PRD tidak menyebut mekanisme trigger secara
// eksplisit ("job reparse" saja) — cron harian dipilih karena Flow D
// terstruktur SEJAJAR Flow E ("Purge harian (otomatis)") di PRD §4, bukan
// sebagai aksi manual AM/engineer yang PRD juga tidak sebutkan aktornya.
// ===========================================================================

const PDT_REPARSE_ACTOR = 'SISTEM';

/** Satu batch yang layak direparse — `parser_versi` ketinggalan DAN paketnya masih ada. */
export interface PdtReparseCandidate {
  batchId: number;
  clientPlatformId: number;
  rawPath: string;
}

/** Satu batch yang TIDAK bisa direparse — paketnya sudah dipurge (Rule 46 error path, Flow D langkah 4). */
export interface PdtReparseSkipped {
  batchId: number;
  rawDihapusPada: string;
}

/** Rencana tick — hasil `planPdtReparseTick`. */
export interface PdtReparseTickPlan {
  kandidat: readonly PdtReparseCandidate[];
  perluUploadUlang: readonly PdtReparseSkipped[];
}

/**
 * planPdtReparseTick — memilih batch `parser_versi < PDT_PARSER_VERSI` DAN
 * `raw_path IS NOT NULL` (batch yang belum pernah menyelesaikan upload tidak
 * relevan). Dipisah dua daftar: `kandidat` (paket masih ada, `raw_dihapus_pada
 * IS NULL`) untuk route proses lewat `reparsePdtBatch`, dan
 * `perluUploadUlang` (paket sudah dipurge) — Flow D langkah 4: "dilewati dan
 * dilaporkan sebagai daftar, bukan digagalkan diam-diam". Murni baca — nol
 * tulis, nol keputusan (beda dari `planPdtPurgeTick` yang punya pagar 5%;
 * Flow D tidak menyebut pagar volume untuk reparse).
 *
 * URUTAN (PDT-REPARSE-ANGGARAN, `docs/decisions/2026-12-22-*.md`): tick punya
 * anggaran waktu, jadi yang di depan antrean yang selesai malam itu. Batch
 * yang angkanya DIPAKAI laporan lebih dulu, periode terbaru dulu; batch
 * `ditolak`/`digantikan` (tidak dibaca laporan mana pun, dan sering gagal
 * direparse karena terbentur `uq_pdt_upload_batch_verified`) paling belakang.
 * Urut `id` naik — bentuk aslinya — membuat batch gagal yang sama dicoba ulang
 * PALING DULU tiap malam dan menghabiskan jatah batch yang sehat.
 */
export async function planPdtReparseTick(sql: Sql): Promise<PdtReparseTickPlan> {
  const rows = await sql<{ id: number; client_platform_id: number; raw_path: string; raw_dihapus_pada: Date | string | null }[]>`
    select id, client_platform_id, raw_path, raw_dihapus_pada
      from pdt_upload_batch
     where parser_versi < ${pdt.PDT_PARSER_VERSI} and raw_path is not null
     order by (status in ('ditolak', 'digantikan')), periode_mulai desc, id desc`;

  const kandidat: PdtReparseCandidate[] = [];
  const perluUploadUlang: PdtReparseSkipped[] = [];
  for (const r of rows) {
    if (r.raw_dihapus_pada != null) {
      perluUploadUlang.push({ batchId: r.id, rawDihapusPada: new Date(r.raw_dihapus_pada).toISOString() });
    } else {
      kandidat.push({ batchId: r.id, clientPlatformId: r.client_platform_id, rawPath: r.raw_path });
    }
  }
  return { kandidat, perluUploadUlang };
}

/** Hasil `reparsePdtBatch` untuk SATU batch. */
export interface PdtReparseHasil {
  batchId: number;
  direparse: boolean;
  /** `'paket_terpurge'` bila `raw_dihapus_pada` sudah terisi — nol tulis terjadi. */
  alasanDilewati: 'paket_terpurge' | null;
  rawDihapusPada: string | null;
  /** Status batch SETELAH reparse (recompute identitas+rekonsiliasi) — `null` bila `direparse=false`. */
  status: PdtCommitStatus | null;
  /** `true` bila status hasil recompute BERBEDA dari status sebelum reparse (mis. `ditolak` → `verified`). */
  statusBerubah: boolean;
}

/**
 * reparsePdtBatch — Flow D langkah 2-3. Menerima `berkasInput` (SUDAH
 * diunduh+diekstrak+dideteksi ULANG oleh pemanggil dari `pdt_upload_batch.raw_path`
 * SAAT INI, pola sama `commitUploadBatch`: domain tidak pernah menyentuh
 * Storage/ZIP). AM override dari commit ASLI dibaca ulang dari `pdt_file`
 * (`deteksi_oleh = 'override_am'`) — berkas lain di-deteksi ulang dari
 * `modulTerdeteksi` yang pemanggil kirim (hasil `detectPdtModule` TERKINI).
 *
 * Batch dengan `raw_dihapus_pada` terisi (paket sudah dipurge) mengembalikan
 * `direparse: false` TANPA melempar dan TANPA menulis apa pun — pemanggil
 * (tick) mengumpulkan ini ke daftar `perlu_upload_ulang`, bukan menggagalkan
 * seluruh tick. Batch tidak ditemukan ⇒ `NotFoundError` (beda kasus: ini
 * SALAH PEMANGGILAN, bukan kondisi normal Flow D).
 *
 * `id`/`clientPlatformId`/`periodeAwalBulan` dipakai APA ADANYA dari batch
 * yang SUDAH ADA (Rule 5 — periode TIDAK di-re-derive dari isi berkas yang
 * diparse ulang) — `tulisFaktaModulTerparse` yang SAMA dipakai
 * `commitUploadBatch` menulis ulang baris fakta (dikosongkan bila identitas
 * hasil recompute `tolak`, lihat docblock seksi G1-11 di atas), lalu
 * `resolveStatusIdentitasRekonsiliasi` (SAMA dipakai `commitUploadBatch`)
 * menjalankan ULANG Rule 2-4 (identitas) + Rule 13-16/PDT-16 (rekonsiliasi)
 * atas hasil parse baru — keputusan pemilik G1-11-REPARSE-RECOMPUTE-STATUS.
 * `pdt_upload_batch.status`/`alasan_ditolak`/`reconcile_delta_pct`/
 * `identitas_sumber`/`parser_versi` ditulis ulang ke hasil TERBARU, dan SATU
 * `audit_log` (`action = 'pdt_reparse'`) mencatat status+parser_versi
 * lama→baru. `uq_pdt_upload_batch_verified` (Rule 36) yang terbentur oleh
 * UPDATE ini (batch verified LAIN sudah berdiri untuk periode yang sama)
 * diterjemahkan jadi `ValidationError` BI, bukan 500 mentah — pola sama
 * `commitUploadBatch`.
 */
export async function reparsePdtBatch(
  sql: Sql,
  batchId: number,
  berkasInput: readonly PdtPreviewBerkasInput[],
  now: Date = new Date(),
): Promise<PdtReparseHasil> {
  const rows = await sql<{
    id: number;
    client_platform_id: number;
    platform: string;
    status: PdtCommitStatus;
    raw_dihapus_pada: Date | string | null;
    periode_mulai: string;
    periode_selesai: string;
    periode_awal_bulan: string;
    parser_versi: number;
    raw_sha256: string | null;
    dibuat_oleh: string;
  }[]>`
    select id, client_platform_id, platform, status, raw_dihapus_pada, parser_versi, raw_sha256, dibuat_oleh,
           to_char(periode_mulai, 'YYYY-MM-DD') as periode_mulai,
           to_char(periode_selesai, 'YYYY-MM-DD') as periode_selesai,
           to_char(date_trunc('month', periode_mulai), 'YYYY-MM-DD') as periode_awal_bulan
      from pdt_upload_batch
     where id = ${batchId}`;
  const batch = rows[0];
  if (!batch) throw new NotFoundError('[batch PDT tidak ditemukan]');

  if (batch.raw_dihapus_pada != null) {
    return {
      batchId,
      direparse: false,
      alasanDilewati: 'paket_terpurge',
      rawDihapusPada: new Date(batch.raw_dihapus_pada).toISOString(),
      status: null,
      statusBerubah: false,
    };
  }

  const clientPlatformId = batch.client_platform_id;
  const platform = batch.platform as pdt.PdtPlatform;
  const cpRow = await loadClientPlatformUntukPdt(sql, clientPlatformId);

  const overrideRows = await sql<{ nama_entri: string; modul_kode: string | null }[]>`
    select nama_entri, modul_kode from pdt_file
     where batch_id = ${batchId} and deteksi_oleh = 'override_am' and modul_kode is not null`;
  const overrideByNama = new Map(overrideRows.map((r) => [r.nama_entri, r.modul_kode as string]));

  const terparse: BerkasTerparse[] = [];
  const hasilBerkas: PdtPreviewBerkasHasil[] = [];
  for (const b of berkasInput) {
    const overrideKode = overrideByNama.get(b.nama);
    const berlakuOverride = overrideKode != null && b.aoa != null;
    // `aoa` DIKOREKSI ke sheet `namaSheet` modul override, sama alasan `commitUploadBatch`
    // (G1-09-SHEET-BUKAN-PERTAMA) — reparse membaca ULANG dari ZIP mentah, jadi
    // `b.sheets` yang dibawa `parsePdtZipEntries` TERKINI selalu tersedia untuk ini.
    const efektif: PdtPreviewBerkasInput = berlakuOverride
      ? { ...b, aoa: aoaUntukModulEfektif(b, overrideKode), modulTerdeteksi: overrideKode, ambiguous: false, matches: [overrideKode] }
      : b;
    const { hasil, terparse: t } = bangunSatuPreviewBerkas(efektif);
    hasilBerkas.push(hasil);
    if (t) terparse.push(t);
  }

  const pesanSalahToko = platform === 'tiktok'
    ? await periksaPengamanSalahTokoTiktok(sql, clientPlatformId, terparse, batch.raw_sha256, batchId)
    : null;
  const { status, alasanDitolak, reconcileDeltaPct, identitas, identitasSumber } =
    resolveStatusIdentitasRekonsiliasi(platform, terparse, hasilBerkas, cpRow.shop_id, cpRow.akun_konten_toko, pesanSalahToko);
  const perbaikan = susunPerbaikanBatch(platform, status, alasanDitolak, hasilBerkas, {
    modulOtomatis: new Map(berkasInput.map((b) => [b.nama, b.modulTerdeteksi])),
  });

  // Identitas `tolak` ⇒ nol berkas menyumbang baris fakta BARU (Rule 2-4, pola
  // sama `commitUploadBatch`) — baris fakta LAMA batch ini (ditulis sebelum
  // reparse) TIDAK ikut terhapus, lihat docblock seksi G1-11 di atas untuk
  // kenapa (delete `tulisFaktaModulTerparse` dijaga `if (arr.length > 0)`,
  // jadi array kosong = delete-nya tidak pernah berjalan).
  // 2026-12-11 — sama `commitUploadBatch`: batch hasil recompute `ditolak` (identitas, pengaman
  // salah-toko, ATAU rekonsiliasi) tidak menulis fakta baru.
  const terparseUntukFakta = status === 'ditolak' ? [] : terparse;

  let hasilUpdate: { statusBerubah: boolean };
  try {
    hasilUpdate = await withTransaction(sql, async (tx) => {
      await tulisFaktaModulTerparse(tx, {
        id: batchId,
        clientPlatformId,
        periodeAwalBulan: batch.periode_awal_bulan,
        akunKontenToko: cpRow.akun_konten_toko,
        now,
        berkasAdsLive: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_ads_live'),
        berkasAdsCpc: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_ads_cpc'),
        berkasAdsSearch: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_ads_search'),
        berkasTtVideo: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_video'),
        berkasTtAffiliateVideo: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_affiliate_video'),
        shopIdTersimpan: cpRow.shop_id,
        berkasShopeeLive: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_live'),
        berkasTtLive: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_live'),
        berkasShopStatsTiktok: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_shop_analytics'),
        berkasShopStatsTokopedia: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_shop_analytics_tokopedia'),
        berkasShopStatsShopee: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_shop_stats'),
        berkasParentSkuUntukMaster: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_parent_sku'),
        berkasTtOrders: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_orders'),
        berkasTtTransactionCreator: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_transaction_creator'),
        berkasShopeeAmsAfiliasi: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_ams_afiliasi'),
        berkasShopeeAmsProduk: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_ams_produk'),
        berkasTtAdsProduct: terparseUntukFakta.filter((b) => MODUL_TT_ADS_PRODUCT.has(b.modul.kode)),
        berkasTtAdsLive: terparseUntukFakta.filter((b) => MODUL_TT_ADS_LIVE.has(b.modul.kode)),
        berkasTtamVideoViews: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_ads_manager_videoviews'),
        berkasTtamConsideration: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_ads_manager_consideration'),
        berkasTtamFollows: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_ads_manager_follows'),
        berkasTtamShowcase: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_ads_manager_showcase'),
        berkasTtProductAnalytics: terparseUntukFakta.filter((b) => b.modul.kode === 'tt_product_analytics'),
        berkasShopeeKesehatan: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_kesehatan'),
        berkasShopeeChat: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_chat'),
        berkasShopeeDiskon: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_diskon'),
        berkasShopeeFlashSale: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_flash_sale'),
        berkasMetaAds: terparseUntukFakta.filter((b) => b.modul.kode === 'meta_ads'),
        berkasShopeeVideoRingkasan: terparseUntukFakta.filter((b) => b.modul.kode === 'shopee_video_ringkasan'),
        hanyaFaktaHarian: batchHanyaFaktaHarian(batch.periode_mulai, batch.periode_selesai),
      });

      await tx`
        update pdt_upload_batch
           set parser_versi = ${pdt.PDT_PARSER_VERSI}, status = ${status}, alasan_ditolak = ${alasanDitolak},
               reconcile_delta_pct = ${reconcileDeltaPct}, identitas_sumber = ${tx.json(identitasSumber as never)}
         where id = ${batchId}`;

      // G4-03 Tahap 1 (Flow D — reparse) — pola sama commitUploadBatch: baris fakta
      // bisa berubah setelah parser diperbaiki, jadi verdict dihitung ULANG setiap
      // reparse yang berakhir verified, bukan hanya saat status baru berubah.
      if (platform === 'shopee' && status === 'verified') {
        await pdtVerdict.evaluasiVerdictShopee(tx, batchId, clientPlatformId, batch.periode_awal_bulan);
      }

      const statusBerubah = status !== batch.status;
      await executors(tx).audit.insertAudit({
        entityType: 'pdt_upload_batch',
        entityId: String(batchId),
        actorEmployeeId: PDT_REPARSE_ACTOR,
        action: 'pdt_reparse',
        beforeJson: { parser_versi: batch.parser_versi, status: batch.status },
        afterJson: {
          parser_versi: pdt.PDT_PARSER_VERSI, jumlah_berkas_terparse: terparseUntukFakta.length,
          status, identitas_status: identitas.status, reconcile_delta_pct: reconcileDeltaPct, perbaikan,
        },
        createdBy: PDT_REPARSE_ACTOR,
      });

      return { statusBerubah };
    });
  } catch (e) {
    // uq_pdt_upload_batch_verified (Rule 36) — lihat docblock seksi G1-11 di atas: reparse bisa
    // menaikkan batch ini jadi 'verified' sementara batch verified LAIN sudah berdiri untuk
    // periode yang sama. BI, bukan 500 mentah — pola sama `commitUploadBatch`.
    if (isUniqueViolation(e)) {
      throw new ValidationError(
        `[reparse menghasilkan batch verified untuk toko dan periode ${batch.periode_mulai} s.d. ${batch.periode_selesai} ini, tapi batch verified lain untuk periode yang sama sudah ada — periksa batch lain sebelum reparse ulang]`,
      );
    }
    if (isNumericOutOfRange(e)) throw new ValidationError(PESAN_ANGKA_DI_LUAR_JANGKAUAN);
    throw e;
  }

  // Hanya saat statusnya BERUBAH: kenaikan `PDT_PARSER_VERSI` mereparse semua batch
  // sekaligus, dan batch yang keadaannya sama tidak perlu dikabarkan ulang.
  if (hasilUpdate.statusBerubah) {
    await beritahuPerbaikanUpload(sql, {
      batchId, status, perbaikan, actor: PDT_REPARSE_ACTOR, pengunggah: batch.dibuat_oleh,
    });
  }

  return { batchId, direparse: true, alasanDilewati: null, rawDihapusPada: null, status, statusBerubah: hasilUpdate.statusBerubah };
}

// ===========================================================================
// G2-01 lanjutan — rakit `PdtSkorInputTiktok` dari fakta tersimpan (PDT-21).
// Query MURNI-BACA (nol tulis): satu client_platform_id + satu periode (awal
// bulan). Pemanggil (route/G2-02, belum ada) yang menyambungkan hasilnya ke
// `computeSkorTiktok` (`@cdps/core` pdt/skor.ts) beserta benchmark aktif —
// bentuk JSON `pdt_benchmark.nilai` SENGAJA belum diputuskan di sini (milik
// G2-02, dicatat COMMENT ON TABLE pdt_benchmark, migrasi G1-01).
//
// Portfolio Produk (G2-01-KUADRAN-SKU langkah 2, DITUTUP) — `kuadran` sekarang
// diklasifikasi+ditulis oleh `klasifikasiUlangKuadranSkuTiktok` (dipanggil
// `hitungSkorTiktok` sebelum fungsi ini) lalu dibaca di sini via GROUP BY;
// `null` HANYA bila nol baris `kuadran IS NOT NULL` (belum pernah diunggah/
// diklasifikasi periode ini) — `computeSkorTiktok` mengeluarkannya dari
// pembobotan (Rule 12) untuk kasus itu, sama seperti dimensi lain.
//
// Sumber tiap dimensi lain diverifikasi dari mesin LAMA yang SEDANG PRODUKSI
// (`report/metrik.ts`/`report/skor.ts`, docs/DECISIONS.md), bukan ditebak:
//  - LIVE Streaming: HANYA baris `is_akun_toko = true` — mesin lama memisahkan
//    `slots.live_toko` (dimensi skor) dari `slots.live_aff` (masuk dimensi
//    Affiliate, bukan LIVE). Menyamakan keduanya akan mencampur kesehatan
//    siaran toko sendiri dengan performa afiliasi yang go-live — dua sinyal
//    berbeda yang mesin lama sengaja pisah.
//  - Video/Konten: SELURUH baris (toko + afiliasi) — `videoReport` mesin lama
//    menerima `vid_toko` DAN `vid_aff` sekaligus (`toko`/`afiliasi` cuma count
//    tampilan, bukan filter skor).
//  - Kartu Produk & Shop Tab: `gmvKartu = max(0, gmvTotalToko − Σ gmv SELURUH
//    baris pdt_fact_content jenis live+video, toko MAUPUN afiliasi)` — cermin
//    persis `baseline/metrik.ts` `other = gmv − liveAff − liveToko − vidAff −
//    vidToko` (dijumlah dulu SEMUA kontribusi konten, baru dikurangkan dari
//    GMV toko, bukan hanya baris `is_akun_toko`).
//  - Affiliate: `produktif` = jumlah baris `pdt_fact_creator_period` ber-
//    `gmv > 0` — cermin persis `produktif: gmv > 0` per-kreator mesin lama.
//    `gmvKotorToko` sumber SAMA dengan `PdtSkorInputKartuTiktok.gmvTotal`.
// ===========================================================================

const MSG_PDT_PERIODE_INVALID = '[periode tidak valid]';

function validasiPeriodeAwalBulan(periodeAwalBulan: string): void {
  if (!/^\d{4}-\d{2}-01$/.test(periodeAwalBulan)) {
    throw new ValidationError(MSG_PDT_PERIODE_INVALID);
  }
}

/**
 * Tulis kolom `kuadran` untuk BANYAK baris `pdt_fact_sku_period` dalam SATU
 * pernyataan. Dipakai kedua klasifikator (Shopee dan TikTok).
 *
 * **Kenapa ini bukan sekadar rapi-rapi.** Versi sebelumnya mengirim satu
 * `UPDATE` per produk di dalam `for … await` — artinya satu perjalanan
 * bolak-balik jaringan per baris. Di serverless Vercel dengan Postgres di
 * region lain, satu round-trip ~250 ms, jadi katalog Shopee 521 produk
 * (TEST PDT Store 2, Agustus 2026) memakan >130 detik HANYA untuk menulis
 * kuadran, dan laporan itu mati di batas 300 detik Vercel dengan 504 —
 * halaman Laporan PDT berhenti selamanya di "Memuat laporan...".
 * Biayanya tumbuh linear terhadap ukuran katalog, jadi toko sungguhan yang
 * lebih besar dari klien tes akan lebih parah, bukan lebih ringan.
 *
 * `unnest` dua array sejajar menjadikannya SATU round-trip berapa pun jumlah
 * barisnya. Nol perubahan semantik: baris yang sama menerima nilai yang sama,
 * dan fungsinya tetap idempotent.
 */
async function tulisKuadranSkuMassal(sql: Queryable, hasil: readonly pdt.PdtKuadranSkuHasil[]): Promise<void> {
  if (hasil.length === 0) return;
  await sql`
    update pdt_fact_sku_period f
       set kuadran = v.kuadran
      from unnest(${hasil.map((h) => h.id)}::bigint[], ${hasil.map((h) => h.kuadran)}::text[]) as v(id, kuadran)
     where f.id = v.id`;
}

/**
 * KUADRAN-SHOPEE — klasifikasi ULANG kuadran seluruh baris
 * `pdt_fact_sku_period` Shopee (`sku_id is null`, `basis='siap_dikirim'`) untuk
 * SATU client_platform_id + SATU periode, lalu TULIS kolom `kuadran`. Kembaran
 * `klasifikasiUlangKuadranSkuTiktok`, dengan tiga perbedaan yang seluruhnya
 * berasal dari mesin lama, bukan dari selera:
 *
 *  1. **Basis `siap_dikirim`, bukan `net`.** Itu basis laporan klien Shopee
 *     (Rule 16) dan basis yang `bacaProdukShopee` baca — kalau kuadran ditulis
 *     ke basis `dibuat`, laporan tidak akan pernah melihatnya. Kedua basis
 *     lahir dari berkas yang sama dengan `pengunjung` yang IDENTIK (trafik
 *     produk tidak berbasis pesanan), jadi pilihan ini tidak mengubah sumbu-X;
 *     yang berubah hanya `pesanan` di penyebut CR, dan `siap_dikirim` adalah
 *     yang klien lihat.
 *  2. **Nol parameter benchmark.** Ambang kuadran Shopee adalah konstanta
 *     (`PDT_KUADRAN_SHOPEE`, `@cdps/core`) — asimetri yang SUDAH dicatat
 *     migrasi `20261031010000`: mesin skor Shopee memang tidak membaca
 *     `pdt_benchmark` sama sekali.
 *  3. **Membaca `pengunjung`, bukan `klik`/`ctor`.** Lihat komentar migrasi
 *     `20261128010000` untuk kenapa dua kolom trafik itu tidak bisa saling
 *     menggantikan.
 *
 * Idempotent, sama seperti kembarannya: hasilnya fungsi murni dari baris fakta
 * + ambang konstanta, jadi memanggilnya dua kali menulis nilai yang sama.
 */
export async function klasifikasiUlangKuadranSkuShopee(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
): Promise<void> {
  const rows = await sql<{ id: number; pengunjung: number | null; pesanan: number | null }[]>`
    select id, pengunjung, pesanan from pdt_fact_sku_period
     where client_platform_id = ${clientPlatformId} and sku_id is null and basis = 'siap_dikirim'
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return;
  const hasil = pdt.klasifikasikanKuadranSkuShopee(
    rows.map((r) => ({ id: r.id, pengunjung: r.pengunjung, pesananDibuat: r.pesanan })),
  );
  await tulisKuadranSkuMassal(sql, hasil);
}

/**
 * Rakit `PdtSkorInputTiktok` dari `pdt_fact_*` untuk SATU client_platform_id +
 * SATU periode (awal bulan, format `YYYY-MM-01`). Dimensi tanpa baris fakta
 * sama sekali ⇒ `null` (Rule 12 ditegakkan di `computeSkorTiktok` yang
 * menerima hasil ini — bukan ditebak angka netral di sini).
 */
// 2026-12-11 (`docs/decisions/2026-12-11-pdt-identitas-tiktok-non-blocking.md` §4) — SETIAP
// pembaca `pdt_fact_*` di bawah (skor, laporan, verdict, kampanye) mengecualikan baris yang
// `batch_id`-nya menunjuk batch `ditolak`: `and batch_id not in (... status = 'ditolak')`.
// Penulis (`commitUploadBatch`/`reparsePdtBatch`) sudah tidak menulis fakta untuk batch ditolak;
// saringan ini menutup baris LAMA yang ditulis sebelum perbaikan (batch ditolak rekonsiliasi).
// Prefill Strategi lebih ketat lagi: hanya batch `verified` (pdt-prefill.ts).
export async function rakitInputSkorTiktok(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
): Promise<pdt.PdtSkorInputTiktok> {
  validasiPeriodeAwalBulan(periodeAwalBulan);

  const [adsRow] = await sql<{
    n: number; biaya: string; gmv: string; pesanan: string; burn_spend: string; biaya_produk: string;
  }[]>`
    select count(*)::int as n,
           coalesce(sum(biaya), 0) as biaya,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan_sku), 0) as pesanan,
           coalesce(sum(case when sumber = 'tt_ads_product' and biaya > 0 and coalesce(gmv, 0) <= 0 then biaya else 0 end), 0) as burn_spend,
           coalesce(sum(case when sumber = 'tt_ads_product' then biaya else 0 end), 0) as biaya_produk
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber in ('tt_ads_product', 'tt_ads_live')`;
  const ads: pdt.PdtSkorInputAdsTiktok | null = adsRow.n === 0 ? null : {
    biaya: Number(adsRow.biaya),
    gmv: Number(adsRow.gmv),
    pesanan: Number(adsRow.pesanan),
    burnSpend: Number(adsRow.burn_spend),
    biayaProduk: Number(adsRow.biaya_produk),
  };

  const [liveRow] = await sql<{ sesi: number; durasi_detik: string; gmv: string; sesi_nol: number }[]>`
    select count(*)::int as sesi,
           coalesce(sum(durasi_detik), 0) as durasi_detik,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(case when coalesce(gmv, 0) <= 0 then 1 else 0 end), 0)::int as sesi_nol
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'live'
       and is_akun_toko = true`;
  const live: pdt.PdtSkorInputLiveTiktok | null = liveRow.sesi === 0 ? null : {
    gmv: Number(liveRow.gmv),
    jamTotal: Number(liveRow.durasi_detik) / 3600,
    sesi: liveRow.sesi,
    sesiNol: liveRow.sesi_nol,
  };

  const [videoRow] = await sql<{ total: number; ada_penjualan: number; gmv: string; vv: string }[]>`
    select count(*)::int as total,
           coalesce(sum(case when coalesce(gmv, 0) > 0 then 1 else 0 end), 0)::int as ada_penjualan,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(vv), 0) as vv
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'video'`;
  const video: pdt.PdtSkorInputVideoTiktok | null = videoRow.total === 0 ? null : {
    total: videoRow.total,
    adaPenjualan: videoRow.ada_penjualan,
    gmv: Number(videoRow.gmv),
    vv: Number(videoRow.vv),
  };

  const [contentGmvRow] = await sql<{ gmv: string }[]>`
    select coalesce(sum(gmv), 0) as gmv
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis in ('live', 'video')`;
  const gmvKontenTotal = Number(contentGmvRow.gmv);

  const [shopRow] = await sql<{ n: number; gmv: string; pesanan: string; pengunjung: string }[]>`
    select count(*)::int as n,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'net'
       and kanal = 'tiktok'
       and tanggal >= ${periodeAwalBulan}::date
       and tanggal < (${periodeAwalBulan}::date + interval '1 month')`;
  const gmvTotalToko = Number(shopRow.gmv);
  const pengunjungTotal = Number(shopRow.pengunjung);
  const pesananTotal = Number(shopRow.pesanan);
  const kartu: pdt.PdtSkorInputKartuTiktok | null = shopRow.n === 0 ? null : {
    gmvKartu: Math.max(0, gmvTotalToko - gmvKontenTotal),
    gmvTotal: gmvTotalToko,
    cvr: pengunjungTotal === 0 ? 0 : pesananTotal / pengunjungTotal,
  };

  const [affRow] = await sql<{ total: number; produktif: number; gmv: string }[]>`
    select count(*)::int as total,
           coalesce(sum(case when coalesce(gmv, 0) > 0 then 1 else 0 end), 0)::int as produktif,
           coalesce(sum(gmv), 0) as gmv
      from pdt_fact_creator_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  const affiliate: pdt.PdtSkorInputAffiliateTiktok | null = affRow.total === 0 ? null : {
    produktif: affRow.produktif,
    total: affRow.total,
    gmv: Number(affRow.gmv),
    gmvKotorToko: gmvTotalToko,
  };

  // Portfolio Produk (G2-01-KUADRAN-SKU langkah 2) — kolom `kuadran` dibaca
  // APA ADANYA (pemanggil, `hitungSkorTiktok`, sudah menjalankan
  // `klasifikasiUlangKuadranSkuTiktok` lebih dulu di transaksi/pemanggilan
  // yang sama). `n=0` (nol baris `kuadran IS NOT NULL` — tt_product_analytics
  // belum pernah diunggah periode ini, ATAU diunggah tapi belum diklasifikasi)
  // ⇒ `null`, sama konvensi dimensi lain.
  const [produkRow] = await sql<{ n: number; gmv_bintang_hg: string; gmv_bocor: string; gmv_aktif: string }[]>`
    select
      count(*) filter (where kuadran is not null)::int as n,
      coalesce(sum(gmv) filter (where kuadran in ('bintang', 'hidden_gem')), 0) as gmv_bintang_hg,
      coalesce(sum(gmv) filter (where kuadran = 'bocor_traffic'), 0) as gmv_bocor,
      coalesce(sum(gmv) filter (where kuadran in ('bintang', 'hidden_gem', 'bocor_traffic', 'evaluasi')), 0) as gmv_aktif
      from pdt_fact_sku_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak') and sku_id is null and basis = 'net'
       and periode = ${periodeAwalBulan}::date`;
  const produk: pdt.PdtSkorInputProdukTiktok | null = produkRow.n === 0 ? null : {
    gmvBintangHiddenGem: Number(produkRow.gmv_bintang_hg),
    gmvBocorTraffic: Number(produkRow.gmv_bocor),
    gmvAktifTotal: Number(produkRow.gmv_aktif),
  };

  return { ads, live, video, kartu, affiliate, produk };
}

// ===========================================================================
// G2-02 — benchmark TikTok aktif (PDT-21 Rule 23). `pdt_benchmark` berversi
// PER PLATFORM (PK majemuk `platform, versi`; keputusan pemilik lewat
// `AskUserQuestion` sesi ini — lihat migrasi `20261030010000` untuk alasan
// lengkap: TikTok/Shopee dikalibrasi ulang di waktu berbeda, satu versi
// global akan memaksa rekalibrasi Shopee membump nomor versi TikTok juga).
// Pola baca IDENTIK `report.ts` (`report_benchmark where aktif = true order
// by versi desc limit 1`) — nol validasi bentuk `nilai` di sini, sama
// seperti preseden itu: tabel `pdt_benchmark` default-deny (nol RLS policy),
// hanya bisa ditulis lewat domain yang sudah menjamin bentuknya benar.
// ===========================================================================

const MSG_PDT_BENCHMARK_KOSONG = '[benchmark PDT belum dikonfigurasi]';

export interface PdtBenchmarkAktifTiktok {
  versi: number;
  bench: pdt.PdtBenchmarkTiktok;
  // G2-01-KUADRAN-SKU langkah 2 — dua kunci TAMBAHAN (migrasi `20261104010000`,
  // versi 2) yang TIDAK dipakai `computeSkorTiktok` (lihat docblock `skor.ts`
  // untuk kenapa `PdtBenchmarkTiktok` sengaja tidak memuatnya) — dibaca dari
  // baris `pdt_benchmark` YANG SAMA (satu versi aktif per platform, bukan dua
  // tabel terpisah), diekspos sebagai slice terpisah untuk konsumen berbeda
  // (`klasifikasiUlangKuadranSkuTiktok`, bukan `computeSkorTiktok`).
  kuadran: pdt.PdtBenchmarkKuadranTiktok;
}

/** Baca versi `pdt_benchmark` TikTok aktif TERTINGGI. Melempar `ValidationError` bila belum ada satu pun (G2-02 belum menyeed). */
export async function bacaBenchmarkAktifTiktok(sql: Queryable): Promise<PdtBenchmarkAktifTiktok> {
  const rows = await sql<{ versi: number; nilai: pdt.PdtBenchmarkTiktok & pdt.PdtBenchmarkKuadranTiktok }[]>`
    select versi, nilai from pdt_benchmark
     where platform = 'tiktok' and aktif = true
     order by versi desc limit 1`;
  if (rows.length === 0) throw new ValidationError(MSG_PDT_BENCHMARK_KOSONG);
  const { versi, nilai } = rows[0];
  return { versi, bench: nilai, kuadran: { quad_klik: nilai.quad_klik, quad_cvr: nilai.quad_cvr } };
}

/**
 * G2-01-KUADRAN-SKU langkah 2 — klasifikasi ULANG kuadran seluruh baris
 * `pdt_fact_sku_period` (`sku_id is null`, `basis='net'` — baris TikTok
 * `tt_product_analytics`, satu-satunya sumber hari ini) untuk SATU
 * client_platform_id + SATU periode, lalu TULIS kolom `kuadran`. Idempotent
 * (aman dipanggil berulang — hasil klasifikasi murni fungsi dari baris fakta
 * + benchmark aktif SAAT INI, bukan riwayat). Dipanggil dari `hitungSkorTiktok`
 * SEBELUM `rakitInputSkorTiktok` membaca kolom ini (Rule 4 — field turunan,
 * selalu recomputable, tidak pernah ditulis tangan).
 *
 * `quad_klik`/`quad_cvr` bench diverifikasi belum ada versi aktif untuk
 * `versi=1` (migrasi `20261030010000` SENGAJA mengecualikan dua kunci ini —
 * lihat `PdtBenchmarkAktifTiktok`) — pemanggil pasti mendapat `versi>=2`
 * (migrasi `20261104010000`) begitu benchmark diseed, atau `ValidationError`
 * `MSG_PDT_BENCHMARK_KOSONG` bila `pdt_benchmark` masih kosong sama sekali
 * (sama pola `bacaBenchmarkAktifTiktok`, ditangani pemanggil bersama).
 */
export async function klasifikasiUlangKuadranSkuTiktok(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
  bench: pdt.PdtBenchmarkKuadranTiktok,
): Promise<void> {
  const rows = await sql<{ id: number; klik: number | null; ctor: string | null; pesanan_sku: number | null }[]>`
    select id, klik, ctor, pesanan_sku from pdt_fact_sku_period
     where client_platform_id = ${clientPlatformId} and sku_id is null and basis = 'net'
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return;
  const hasil = pdt.klasifikasikanKuadranSkuTiktok(
    rows.map((r) => ({ id: r.id, klik: r.klik, ctor: r.ctor == null ? null : Number(r.ctor), pesananSku: r.pesanan_sku })),
    bench,
  );
  await tulisKuadranSkuMassal(sql, hasil);
}

/**
 * Rakit fakta (`rakitInputSkorTiktok`) + baca benchmark aktif
 * (`bacaBenchmarkAktifTiktok`) + hitung (`computeSkorTiktok`, `@cdps/core`)
 * dalam satu pemanggilan — jalur LENGKAP pertama dari `pdt_fact_*` sampai
 * skor TikTok siap ditampilkan/dikirim. `benchmarkVersi` dikembalikan
 * terpisah supaya pemanggil (Flow B langkah 4, belum ada) bisa menyimpannya
 * ke `pdt_laporan_kiriman.benchmark_versi` saat mengirim laporan (Rule 23).
 *
 * **G2-01-KUADRAN-SKU langkah 2** — benchmark dibaca LEBIH DULU (bukan
 * `Promise.all` dengan `rakitInputSkorTiktok` lagi seperti sebelumnya):
 * `klasifikasiUlangKuadranSkuTiktok` harus SELESAI menulis kolom `kuadran`
 * SEBELUM `rakitInputSkorTiktok` membacanya untuk dimensi Portfolio Produk —
 * dependensi berurutan, bukan lagi murni-baca paralel.
 */
export async function hitungSkorTiktok(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
  opsi: OpsiRakitLaporanPdt = {},
): Promise<{ hasil: pdt.PdtSkorHasilTiktok; benchmarkVersi: number; bench: pdt.PdtBenchmarkTiktok }> {
  const { versi: benchmarkVersi, bench, kuadran } = await bacaBenchmarkAktifTiktok(sql);
  if (opsi.tulisKuadran !== false) await klasifikasiUlangKuadranSkuTiktok(sql, clientPlatformId, periodeAwalBulan, kuadran);
  const input = await rakitInputSkorTiktok(sql, clientPlatformId, periodeAwalBulan);
  return { hasil: pdt.computeSkorTiktok(input, bench), benchmarkVersi, bench };
}

// ===========================================================================
// G2-02 · admin tulis `pdt_benchmark` (Rule 25 — "mengubah ambang tidak boleh
// lagi butuh migrasi+deploy"). Preseden HURUF PER HURUF
// `productexchange.createEligibilityPolicy`/`listEligibilityPolicy`: append-
// only (nol UPDATE — `trg_pdt_benchmark_frozen` menolaknya di DB), versi baru
// = counter GLOBAL (`uq_pdt_benchmark_versi`, lintas platform — lihat migrasi
// `20261030010000`), `aktif` TIDAK PERNAH dibalik (`bacaBenchmarkAktifTiktok`
// selalu mengambil versi TERTINGGI ber-`aktif=true`, jadi versi baru yang
// lahir aktif otomatis "menang" tanpa menyentuh baris lama).
//
// TikTok SAJA didukung di sini. `platform` punya CHECK DB
// ('tiktok'/'shopee'/'meta') tapi `computeSkorShopee` TIDAK menerima
// parameter benchmark sama sekali (asimetri sengaja, docblock `skor.ts`) —
// menulis baris 'shopee'/'meta' hari ini hanya melahirkan baris yatim tanpa
// pembaca. Ditolak eksplisit sampai ada konsumen sungguhan.
// ===========================================================================

const KUNCI_BENCHMARK_TIKTOK = [
  'roi_gmvmax',
  'cpa_ratio',
  'gmv_per_jam_live',
  'sesi_live',
  'gpm_video',
  'pct_video_sales',
  'cvr_toko',
  'pct_kreator_produktif',
  'quad_klik',
  'quad_cvr',
] as const;

export interface PdtBenchmarkVersi {
  platform: string;
  versi: number;
  nilai: Record<string, { good: number; warn: number }>;
  aktif: boolean;
  catatan: string | null;
  dibuatPada: Date;
  dibuatOleh: string;
}

function rowToBenchmarkVersi(r: {
  platform: string;
  versi: number;
  nilai: Record<string, unknown>;
  aktif: boolean;
  catatan: string | null;
  dibuat_pada: Date;
  dibuat_oleh: string;
}): PdtBenchmarkVersi {
  return {
    platform: r.platform,
    versi: r.versi,
    nilai: r.nilai as Record<string, { good: number; warn: number }>,
    aktif: r.aktif,
    catatan: r.catatan,
    dibuatPada: r.dibuat_pada,
    dibuatOleh: r.dibuat_oleh,
  };
}

/** listBenchmarkVersi — seluruh versi SATU platform, terbaru dulu. Director-only. */
export async function listBenchmarkVersi(sql: Queryable, actor: Actor, platform: string): Promise<PdtBenchmarkVersi[]> {
  if (!canKelolaBenchmark(actor)) throw new ForbiddenError();
  const rows = await sql<
    { platform: string; versi: number; nilai: Record<string, unknown>; aktif: boolean; catatan: string | null; dibuat_pada: Date; dibuat_oleh: string }[]
  >`
    select platform, versi, nilai, aktif, catatan, dibuat_pada, dibuat_oleh
      from pdt_benchmark where platform = ${platform} order by versi desc`;
  return rows.map(rowToBenchmarkVersi);
}

const MSG_PDT_BENCHMARK_NILAI_INVALID =
  '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';

function validasiNilaiBenchmarkTiktok(nilai: unknown): Record<string, { good: number; warn: number }> {
  if (typeof nilai !== 'object' || nilai === null || Array.isArray(nilai)) {
    throw new ValidationError(MSG_PDT_BENCHMARK_NILAI_INVALID);
  }
  const n = nilai as Record<string, unknown>;
  const keys = Object.keys(n);
  if (keys.length !== KUNCI_BENCHMARK_TIKTOK.length || !KUNCI_BENCHMARK_TIKTOK.every((k) => keys.includes(k))) {
    throw new ValidationError(`[nilai benchmark harus memuat persis kunci: ${KUNCI_BENCHMARK_TIKTOK.join(', ')}]`);
  }
  const hasil: Record<string, { good: number; warn: number }> = {};
  for (const kunci of KUNCI_BENCHMARK_TIKTOK) {
    const band = n[kunci];
    if (typeof band !== 'object' || band === null || Array.isArray(band)) {
      throw new ValidationError(MSG_PDT_BENCHMARK_NILAI_INVALID);
    }
    const b = band as Record<string, unknown>;
    if (typeof b.good !== 'number' || !Number.isFinite(b.good) || b.good < 0) {
      throw new ValidationError(MSG_PDT_BENCHMARK_NILAI_INVALID);
    }
    if (typeof b.warn !== 'number' || !Number.isFinite(b.warn) || b.warn < 0) {
      throw new ValidationError(MSG_PDT_BENCHMARK_NILAI_INVALID);
    }
    hasil[kunci] = { good: b.good, warn: b.warn };
  }
  return hasil;
}

/** Input for a new calibration version. `catatan` wajib (form FE), sama pola `EligibilityPolicyInput`. */
export interface PdtBenchmarkVersiInput {
  platform: string;
  nilai: unknown;
  catatan: string;
  /** Lahir non-aktif (draft/rollback) bila eksplisit `false`. Default `true`. */
  aktif?: boolean;
}

/**
 * tambahVersiBenchmark — mint versi kalibrasi berikutnya. Director-only.
 * Append-only: TIDAK PERNAH menyentuh baris yang sudah ada (nol langkah
 * "matikan aktif versi lama" — `bacaBenchmarkAktifTiktok` sudah menangani ini
 * lewat `order by versi desc limit 1`, persis `createEligibilityPolicy`).
 */
export async function tambahVersiBenchmark(sql: Sql, actor: Actor, input: PdtBenchmarkVersiInput): Promise<PdtBenchmarkVersi> {
  if (!canKelolaBenchmark(actor)) throw new ForbiddenError();
  if (input.platform !== 'tiktok') {
    // Shopee SEKARANG membaca pdt_benchmark (G4-03 Tahap 1, mesin verdict roas/acos) — tapi
    // hanya lewat migrasi seed (20261114010000), bentuk `nilai`-nya beda total dari
    // `validasiNilaiBenchmarkTiktok` (dua kunci flat, bukan sebelas band good/warn). Kalibrasi
    // admin-tunable untuk Shopee (Rule 25) BELUM dibangun — tetap ValidationError di sini,
    // pesannya dikoreksi supaya tidak lagi mengklaim Shopee nol pemakai pdt_benchmark.
    throw new ValidationError(
      `[platform '${input.platform}' belum didukung kalibrasi benchmark lewat admin — hanya TikTok yang punya form kalibrasi hari ini]`,
    );
  }
  const catatan = (input.catatan ?? '').trim();
  if (catatan === '') throw new ValidationError(MSG_PDT_BENCHMARK_NILAI_INVALID);
  const nilai = validasiNilaiBenchmarkTiktok(input.nilai);
  const aktif = input.aktif ?? true;

  return withTransaction(sql, async (tx) => {
    const rows = await tx<{ versi: number }[]>`select coalesce(max(versi), 0) as versi from pdt_benchmark`;
    const versiBaru = rows[0].versi + 1;
    const inserted = await tx<
      { platform: string; versi: number; nilai: Record<string, unknown>; aktif: boolean; catatan: string | null; dibuat_pada: Date; dibuat_oleh: string }[]
    >`
      insert into pdt_benchmark (platform, versi, nilai, aktif, catatan, dibuat_oleh)
      values (${input.platform}, ${versiBaru}, ${tx.json(nilai as never)}, ${aktif}, ${catatan}, ${actor.employeeId})
      returning platform, versi, nilai, aktif, catatan, dibuat_pada, dibuat_oleh`;
    await executors(tx).audit.insertAudit({
      entityType: 'pdt_benchmark',
      entityId: String(versiBaru),
      actorEmployeeId: actor.employeeId,
      action: 'create',
      beforeJson: null,
      afterJson: { platform: input.platform, versi: versiBaru, nilai, aktif, catatan },
      createdBy: actor.employeeId,
    });
    return rowToBenchmarkVersi(inserted[0]);
  });
}

// ===========================================================================
// G2-01 Shopee lanjutan — rakit `PdtSkorInputShopee` dari fakta tersimpan.
// Query MURNI-BACA (nol tulis), pola sama `rakitInputSkorTiktok` di atas.
//
// **Pemetaan `sumber` `pdt_fact_ads` ↔ kategori mesin lama — DIVERIFIKASI dari
// `report/shopee/detect.ts` (kode PRODUKSI, docblock eksplisit), bukan
// ditebak** (menutup penundaan yang dicatat sengaja di PR `computeSkorShopee`
// dan `docs/DECISIONS.md`):
//  - `shopee_ads_cpc` ↔ `ads_toko` lama ("Data+Keseluruhan+Iklan+Shopee" —
//    `detect.ts` baris "keseluruhan" → `ads_toko`).
//  - `shopee_ads_search` ↔ `ads_produk` lama ("Search-Ads-Overall-Data" —
//    `detect.ts` baris "search-ads" → `ads_produk`).
//  - `shopee_ads_live` ↔ `ads_live` lama (docblock modul `shopee_ads_live`,
//    `pdt/modules.ts`, sudah menyatakan ini eksplisit).
//  - ⚠️ 2026-11-19 (bug Ibnu): nama slot lama di atas BUKAN kategori dasbor.
//    Untuk TAMPILAN dan total, baris dipilah `pdt.pilahIklanShopee` ke Shop
//    GMV Max / Iklan Produk (berkas Keseluruhan) / Iklan Toko (Search Ads) /
//    Iklan Live, dengan pagar anti dobel hitung — lihat
//    `docs/decisions/2026-11-19-pdt-kategori-iklan-shopee.md`.
//  - `ads_banner` lama TIDAK punya padanan modul PDT sama sekali — bukan gap
//    baru, catatan `detect.ts` sendiri sudah bilang trio `ads_toko`/
//    `ads_produk`/`ads_banner` "diparse SATU parser dan DIJUMLAH bersama
//    untuk SETIAP angka terhitung (spend, omzet, ROAS, ACOS, health flags) —
//    tertukar posisi memindahkan satu kampanye antar daftar tampil dan TIDAK
//    mengubah satu angka pun". Karena itu spend/omzet Shopee di sini adalah
//    Σ seluruh TIGA sumber PDT yang ADA (`shopee_ads_cpc`+`shopee_ads_search`+
//    `shopee_ads_live`) — persis padanan Σ empat kategori lama dikurangi satu
//    kategori (`ads_banner`) yang memang belum punya modul, bukan salah hitung.
//  - CTR (`Σklik/Σtayangan`) mesin lama HANYA dari `ads_toko`+`ads_produk`+
//    `ads_banner` — `computeHealth` menyetel `dilihat: null, klik: null`
//    eksplisit untuk baris `ads_live` sebelum menjumlahkannya (lihat
//    `report/shopee/metrik.ts` `computeHealth`), jadi `shopee_ads_live`
//    DIKECUALIKAN dari agregat CTR di sini juga (meski TETAP masuk agregat
//    spend/omzet di atas).
//
// **Live Streaming** butuh status TERUNGGAH-atau-TIDAK yang TIDAK bisa
// dibaca dari `pdt_fact_content` semata (nol baris di sana ambigu — lihat
// docblock `PdtSkorInputLiveShopee`, `@cdps/core` `pdt/skor.ts`) — dibaca dari
// `pdt_file`/`pdt_upload_batch` (modul `shopee_live` PERNAH terdeteksi untuk
// batch mana pun yang periodenya mencakup periode ini, batch TIDAK ditolak).
//
// **DUA dimensi TETAP `null`** (Open belum ditutup, TIDAK ditebak di sini):
// `dibuat.repeatRate` (`G2-01-SHOPEE-CANCEL-REPEAT-RATE`, separuh — ditunda
// sengaja, `cancelRate` sudah hidup) dan `produk` (`G2-01-KUADRAN-SKU`, methodology
// Shopee beda total dari TikTok, belum ada modul sumber data). `kesehatan`
// SEKARANG hidup (`G2-01-SHOPEE-KESEHATAN-WRITER`, DITUTUP) — lihat query
// `kesehatanDiunggahRow`/`kesehatanPoinRow` di bawah.
// ===========================================================================

/** Dimensi pesanan-dibuat Shopee (CR + cancel rate) atas rentang tanggal mana pun — dipakai skor bulanan dan laporan mingguan. */
async function bacaPesananDibuatShopee(
  sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal,
): Promise<pdt.PdtSkorInputPesananDibuatShopee | null> {
  const [dibuatRow] = await sql<{ n: number; pesanan: string; pengunjung: string; pesanan_dibatalkan: number | null; n_batal: number }[]>`
    select count(*)::int as n,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung,
           sum(pesanan_dibatalkan) as pesanan_dibatalkan,
           count(*) filter (where pesanan_dibatalkan is not null)::int as n_batal
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'dibuat'
       and tanggal >= ${rentang.mulai}::date
       and tanggal <= ${rentang.selesai}::date`;
  const pengunjungTotal = Number(dibuatRow.pengunjung);
  const pesananTotal = Number(dibuatRow.pesanan);
  return dibuatRow.n === 0 ? null : {
    cr: pengunjungTotal === 0 ? 0 : pesananTotal / pengunjungTotal,
    // G2-01-SHOPEE-CANCEL-REPEAT-RATE (separuh, langkah lanjutan) — cancelRate =
    // Σ pesanan_dibatalkan / Σ pesanan (ratio-of-sums, sama pola `cr`). `null`
    // bila NOL baris basis ini membawa kolom sumbernya (`n_batal=0` — berkas lama
    // sebelum kolom ini dipanen, BUKAN nol pembatalan sungguhan, G1-03).
    repeatRate: null, // TETAP null — ditunda sengaja, lihat migrasi 20261105010000/docs/DECISIONS.md
    cancelRate: dibuatRow.n_batal === 0 ? null : pesananTotal === 0 ? 0 : Number(dibuatRow.pesanan_dibatalkan) / pesananTotal,
  };
}

/**
 * Rakit `PdtSkorInputShopee` dari `pdt_fact_*` untuk SATU client_platform_id +
 * SATU periode (awal bulan, format `YYYY-MM-01`). Dimensi tanpa baris fakta
 * sama sekali ⇒ `null` (Rule 12 ditegakkan di `computeSkorShopee`).
 */
export async function rakitInputSkorShopee(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
): Promise<pdt.PdtSkorInputShopee> {
  validasiPeriodeAwalBulan(periodeAwalBulan);

  // Bug Ibnu 2026-11-16 — dibaca per kampanye lalu dipilah `pilahIklanShopee`
  // (anti dobel hitung berkas Keseluruhan vs per-jenis), bukan SUM tiga sumber
  // mentah. CTR tetap tanpa baris berkas `shopee_ads_live` (aturan lama).
  const adsBaris = pdt.pilahIklanShopee(await bacaBarisIklanShopee(sql, clientPlatformId, periodeAwalBulan));
  const jumlahDiketahui = (vals: (number | null)[]): number | null =>
    vals.some((v) => v != null) ? vals.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
  const adsNonLive = adsBaris.filter((r) => r.sumber !== 'shopee_ads_live');
  const klik = jumlahDiketahui(adsNonLive.map((r) => r.klik));
  const tayangan = jumlahDiketahui(adsNonLive.map((r) => r.tayangan));
  const ads: pdt.PdtSkorInputAdsShopee | null = adsBaris.length === 0 ? null : {
    spend: adsBaris.reduce((a, r) => a + r.biaya, 0),
    omzet: jumlahDiketahui(adsBaris.map((r) => r.gmv)),
    ctr: klik == null || tayangan == null || tayangan <= 0 ? null : klik / tayangan,
  };

  const dibuat = await bacaPesananDibuatShopee(sql, clientPlatformId, rentangBulan(periodeAwalBulan));

  // Product Performance: SELALU null sampai G2-01-KUADRAN-SKU membangun
  // penulis `pdt_fact_sku_period.kuadran` (sama gap TikTok).
  const produk: pdt.PdtSkorInputProdukShopee | null = null;

  const [liveDiunggahRow] = await sql<{ diunggah: boolean }[]>`
    select exists (
      select 1
        from pdt_file f
        join pdt_upload_batch b on b.id = f.batch_id
       where b.client_platform_id = ${clientPlatformId}
         and b.status <> 'ditolak'
         and f.modul_kode = 'shopee_live'
         and b.periode_mulai <= (${periodeAwalBulan}::date + interval '1 month' - interval '1 day')::date
         and b.periode_selesai >= ${periodeAwalBulan}::date
    ) as diunggah`;
  const [liveSesiRow] = await sql<{ sesi: number }[]>`
    select count(*)::int as sesi
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'live'`;
  const live: pdt.PdtSkorInputLiveShopee | null = liveDiunggahRow.diunggah
    ? { diunggah: true, sesi: liveSesiRow.sesi }
    : null;

  // Kesehatan Toko (G2-01-SHOPEE-KESEHATAN-WRITER) — `diunggah` dibaca dari
  // `pdt_file`/`pdt_upload_batch` (pola SAMA `live` di atas): nol baris
  // `pdt_fact_kesehatan_penalti` ambigu antara "modul tidak pernah diunggah"
  // dan "diunggah, toko genuinely bersih" — dua kondisi yang `scoreKesehatanToko`
  // (mesin lama) sengaja beda skornya (5 netral vs 10 bersih).
  const [kesehatanDiunggahRow] = await sql<{ diunggah: boolean }[]>`
    select exists (
      select 1
        from pdt_file f
        join pdt_upload_batch b on b.id = f.batch_id
       where b.client_platform_id = ${clientPlatformId}
         and b.status <> 'ditolak'
         and f.modul_kode = 'shopee_kesehatan'
         and b.periode_mulai <= (${periodeAwalBulan}::date + interval '1 month' - interval '1 day')::date
         and b.periode_selesai >= ${periodeAwalBulan}::date
    ) as diunggah`;
  const [kesehatanPoinRow] = await sql<{ poin_total: string }[]>`
    select coalesce(sum(poin), 0) as poin_total
      from pdt_fact_kesehatan_penalti
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  const kesehatan: pdt.PdtSkorInputKesehatanShopee | null = kesehatanDiunggahRow.diunggah
    ? { poinTotal: Number(kesehatanPoinRow.poin_total) }
    : null;

  return { ads, dibuat, produk, live, kesehatan };
}

/**
 * Rakit fakta (`rakitInputSkorShopee`) + hitung (`computeSkorShopee`,
 * `@cdps/core`) dalam satu pemanggilan. BEDA dari `hitungSkorTiktok`: Shopee
 * tidak punya benchmark (asimetri asli mesin produksi, lihat docblock
 * `computeSkorShopee`) — nol `benchmarkVersi` dikembalikan.
 *
 * **`input` diikutsertakan di hasil** (G4-03 aksi 1) supaya `rakitLaporanShopee`
 * bisa meneruskan `input.dibuat?.cancelRate` ke bagian "layanan" laporan
 * TANPA query kedua — angka yang sama persis yang dipakai dimensi skor
 * Conversion & Retention, satu sumber kebenaran.
 */
export async function hitungSkorShopee(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
  opsi: OpsiRakitLaporanPdt = {},
): Promise<{ hasil: pdt.PdtSkorHasilShopee; input: pdt.PdtSkorInputShopee }> {
  // KUADRAN-SHOPEE — kolom `kuadran` ditulis SEBELUM apa pun membacanya, pola
  // dan alasan yang sama dengan `hitungSkorTiktok` (Rule 4: field turunan,
  // selalu recomputable, tidak pernah ditulis tangan). `rakitInputSkorShopee`
  // sendiri belum membacanya — `computeSkorShopee` tidak punya dimensi
  // Portfolio Produk seperti TikTok — tapi `bacaProdukShopee` (laporan) iya,
  // dan ia dipanggil SETELAH fungsi ini.
  if (opsi.tulisKuadran !== false) await klasifikasiUlangKuadranSkuShopee(sql, clientPlatformId, periodeAwalBulan);
  const input = await rakitInputSkorShopee(sql, clientPlatformId, periodeAwalBulan);
  return { hasil: pdt.computeSkorShopee(input), input };
}

// ===========================================================================
// G2-01 lanjutan — payload "laporan" v1 (PDT-21 Rule 21). Query MURNI-BACA
// (nol tulis) + panggilan `hitungSkorTiktok`/`hitungSkorShopee` yang SUDAH
// ada, dirakit lewat `pdt.bangunLaporanTiktok`/`pdt.bangunLaporanShopee`
// (`@cdps/core`, keputusan scope v1 lewat `AskUserQuestion` — lihat docblock
// `laporan.ts` untuk sebelas bagian mesin lama yang SENGAJA belum dikerjakan).
//
// Basis KPI ringkas per platform: TikTok = GMV KOTOR baris basis `'net'`
// `pdt_fact_shop_daily` (gmv/refund disimpan MENTAH) — TIDAK dikurangi
// refund, dan CVR = pembeli ÷ pengunjung, keputusan pemilik 2026-11-11
// (`docs/decisions/2026-11-11-pdt-gmv-cvr-ikut-dasbor-tiktok.md`, menyimpang
// dari PRD Rule 15 "TikTok = GMV−refund") supaya laporan sama dengan dasbor
// TikTok; Shopee = basis
// `'siap_dikirim'` ("Basis default untuk laporan klien Shopee = Pesanan
// Siap Dikirim", Rule 16) — BEDA dari basis `'dibuat'` yang dipakai
// `rakitInputSkorShopee` untuk dimensi Conversion & Retention (dua tujuan
// berbeda, PRD memisahkan keduanya secara eksplisit).
//
// Nol pemeriksaan `canKirimLaporan`/permission di sini — sama pola
// `hitungSkorTiktok`/`hitungSkorShopee`/`rakitInputSkorTiktok` di atas:
// pemanggil (route, belum ada) yang menegakkan gerbang peran.
// ===========================================================================

/**
 * PDT-MINGGUAN — rentang tanggal INKLUSIF untuk pembaca fakta HARIAN
 * (`pdt_fact_shop_daily`). Laporan bulanan memakai `rentangBulan`; laporan
 * mingguan memakai Senin–Minggu. Pembaca fakta agregat (slot `periode` awal
 * bulan) TIDAK menerima rentang — faktanya memang tidak bisa dipotong.
 */
export interface PdtRentangTanggal {
  mulai: string;
  selesai: string;
}

function rentangBulan(periodeAwalBulan: string): PdtRentangTanggal {
  return { mulai: periodeAwalBulan, selesai: tz.addDaysToDate(tz.addMonthsToDate(periodeAwalBulan, 1), -1) };
}

async function bacaKpiShopDaily(sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal, basis: string): Promise<pdt.PdtLaporanKpiInput | null> {
  // `produk_diklik` dan `pembeli` dihitung TERPISAH (`count(...)`) dari
  // `sum(...)`-nya: keduanya opsional di sumbernya, dan `sum()` atas nol baris
  // non-null tetap 0 — 0 berarti "nol" sementara yang benar "tidak diketahui"
  // (Rule 12). Konsumennya `kpi.barangPerPengunjung` (kedalaman jelajah) dan
  // `kpi.cvr` (pembeli ÷ pengunjung, keputusan pemilik 2026-11-11 — sama TikTok).
  const [row] = await sql<{ n: number; gmv: string; pesanan: string; pengunjung: string; pembeli_n: number; pembeli: string; diklik_n: number; diklik: string }[]>`
    select count(*)::int as n,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung,
           count(pembeli)::int as pembeli_n, coalesce(sum(pembeli), 0) as pembeli,
           count(produk_diklik)::int as diklik_n, coalesce(sum(produk_diklik), 0) as diklik
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = ${basis}
       and tanggal >= ${rentang.mulai}::date
       and tanggal <= ${rentang.selesai}::date`;
  return row.n === 0 ? null : {
    gmv: Number(row.gmv), pesanan: Number(row.pesanan), pengunjung: Number(row.pengunjung),
    pembeli: row.pembeli_n === 0 ? null : Number(row.pembeli),
    produkDiklik: row.diklik_n === 0 ? null : Number(row.diklik),
  };
}

/**
 * KPI ringkas TikTok — GMV KOTOR (tanpa dikurangi refund) + Σ `pembeli`
 * sebagai pembilang CVR, keduanya mengikuti dasbor TikTok (keputusan pemilik
 * 2026-11-11). `pembeli` dihitung TERPISAH (`count()`) dari `sum()`-nya:
 * nol baris terisi = "tidak diketahui" (CVR `null`), bukan 0 (Rule 12).
 */
async function bacaKpiTiktok(sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal): Promise<pdt.PdtLaporanKpiInput | null> {
  const [row] = await sql<{ n: number; gmv: string; pesanan: string; pengunjung: string; pembeli_n: number; pembeli: string; diklik_n: number; diklik: string }[]>`
    select count(*)::int as n,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung,
           count(pembeli)::int as pembeli_n, coalesce(sum(pembeli), 0) as pembeli,
           count(produk_diklik)::int as diklik_n, coalesce(sum(produk_diklik), 0) as diklik
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'net'
       and kanal = 'tiktok'
       and tanggal >= ${rentang.mulai}::date
       and tanggal <= ${rentang.selesai}::date`;
  if (row.n === 0) return null;
  // `produk_diklik` TERPANEN di kedua platform (`tt_shop_analytics` kolom
  // 'Klik produk', `shopee_shop_stats` kolom 'Produk Diklik'), jadi kedalaman
  // jelajah muncul untuk dua-duanya. `count()` terpisah dari `sum()` supaya
  // nol baris terisi terbaca 'tidak diketahui', bukan 0 palsu (Rule 12).
  return {
    gmv: Number(row.gmv), pesanan: Number(row.pesanan), pengunjung: Number(row.pengunjung),
    pembeli: row.pembeli_n === 0 ? null : Number(row.pembeli),
    produkDiklik: row.diklik_n === 0 ? null : Number(row.diklik),
  };
}

/**
 * Bagian "harian" (tren GMV per hari) — baris `pdt_fact_shop_daily` APA
 * ADANYA, tabel yang sama yang `bacaKpiShopDaily`/`bacaKpiTiktok` di atas
 * langsung `sum()` jadi satu angka bulanan. Nol query ke tabel baru.
 *
 * `basis` mengikuti bagian "kpi" platform yang sama (Shopee `'siap_dikirim'`
 * Rule 16; TikTok `'net'`), dan GMV-nya KOTOR untuk keduanya (TikTok tidak
 * lagi dikurangi refund sejak keputusan pemilik 2026-11-11), supaya Σ titik
 * harian SELALU sama dengan
 * `kpi.gmv` — kalau keduanya berbeda basis, laporan memuat dua angka GMV
 * yang sama-sama benar tapi tidak cocok, dan pembacanya tidak punya cara
 * tahu yang mana yang dimaksud.
 *
 * Hari tanpa baris TIDAK diisi nol di sini maupun di `bangunLaporanHarian` —
 * lihat docblock bagian itu (`@cdps/core` `pdt/laporan.ts`) untuk alasannya.
 */
async function bacaHarian(
  sql: Queryable,
  clientPlatformId: number,
  rentang: PdtRentangTanggal,
  basis: string,
  kanal: 'tiktok' | 'shopee',
): Promise<pdt.PdtLaporanHarianInput> {
  const rows = await sql<{ tanggal: string; gmv: string | null; pesanan: number | null; pengunjung: number | null; pembeli: number | null }[]>`
    select to_char(tanggal, 'YYYY-MM-DD') as tanggal, gmv, pesanan, pengunjung, pembeli
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = ${basis}
       -- Toko TikTok juga menyimpan baris kanal 'tokopedia' basis 'net' (F-01). Tanpa
       -- filter ini tren harian TikTok mencampur Tokopedia (dua titik per tanggal) dan
       -- Σ titik tidak lagi sama dengan kpi.gmv — ditemukan saat PDT-MINGGUAN.
       and kanal = ${kanal}
       and tanggal >= ${rentang.mulai}::date
       and tanggal <= ${rentang.selesai}::date
     order by tanggal`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    tanggal: r.tanggal,
    // `gmv` null = kolomnya memang tidak diketahui hari itu.
    gmv: r.gmv == null ? null : Number(r.gmv),
    pesanan: r.pesanan == null ? null : Number(r.pesanan),
    pengunjung: r.pengunjung == null ? null : Number(r.pengunjung),
    // Pembilang CVR harian, kedua platform (pembeli ÷ pengunjung).
    pembeli: r.pembeli == null ? null : Number(r.pembeli),
  }));
}

/**
 * Bagian "kanal" TikTok (keputusan pemilik via `AskUserQuestion`, 2026-09-16
 * — lihat docblock `pdt.PdtLaporanKanal`, `@cdps/core`, untuk penjelasan
 * lengkap). GMV total dari `pdt_fact_shop_daily` basis `'net'` (SAMA query
 * `bacaKpiTiktok` — GMV kotor, penyebut persen "kanal"). `live`/`video` dari `pdt_fact_content` — `live` TANPA
 * filter `is_akun_toko` (beda dimensi skor LIVE yang sengaja memisah toko
 * vs afiliasi, "kanal" menjumlah keduanya jadi satu bucket, cermin
 * `T.liveToko + T.liveAff` mesin lama). `null` = nol baris jenis terkait
 * (tidak diketahui, BUKAN nol GMV) — `bangunKanalTiktok` yang menegakkan
 * null-aware `kartu`.
 */
async function bacaKanalTiktok(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanKanalInputTiktok | null> {
  const [shopRow] = await sql<{ n: number; gmv: string }[]>`
    select count(*)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'net'
       and kanal = 'tiktok'
       and tanggal >= ${periodeAwalBulan}::date
       and tanggal < (${periodeAwalBulan}::date + interval '1 month')`;
  if (shopRow.n === 0) return null;

  const [liveRow] = await sql<{ n: number; gmv: string }[]>`
    select count(*)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'live'`;
  const [videoRow] = await sql<{ n: number; gmv: string }[]>`
    select count(*)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'video'`;

  return {
    gmvTotal: Number(shopRow.gmv),
    live: liveRow.n === 0 ? null : Number(liveRow.gmv),
    video: videoRow.n === 0 ? null : Number(videoRow.gmv),
  };
}

/**
 * Bagian "kanal" Shopee (lihat docblock `pdt.PdtLaporanKanal`/
 * `bangunKanalShopee`, `@cdps/core` — SELALU `lengkap: false`, dua dari enam
 * sumber legacy). GMV total dari `pdt_fact_shop_daily` basis `'dibuat'`
 * (cermin `computeChannels`'s Pesanan Dibuat — BEDA dari basis
 * `'siap_dikirim'` yang dipakai KPI ringkas laporan, Rule 16; pola sama
 * asimetri basis `rakitInputSkorShopee` Conversion & Retention). `shopeeAds`
 * dari `pdt_fact_ads` (sumber sama `rakitInputSkorShopee`: shopee_ads_cpc/
 * search/live), `affiliate` dari `pdt_fact_creator_period` — `null` = nol
 * baris sumber terkait (tidak diketahui, BUKAN nol).
 */
async function bacaKanalShopee(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanKanalInputShopee | null> {
  const [shopRow] = await sql<{ n: number; gmv: string }[]>`
    select count(*)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'dibuat'
       and tanggal >= ${periodeAwalBulan}::date
       and tanggal < (${periodeAwalBulan}::date + interval '1 month')`;
  if (shopRow.n === 0) return null;

  // Bug Ibnu 2026-11-16 — pemilahan anti dobel hitung yang sama dengan bagian "iklan".
  const adsBaris = pdt.pilahIklanShopee(await bacaBarisIklanShopee(sql, clientPlatformId, periodeAwalBulan));
  const adsRow = { n: adsBaris.length, gmv: adsBaris.reduce((a, r) => a + (r.gmv ?? 0), 0) };
  const [affRow] = await sql<{ n: number; gmv: string }[]>`
    select count(*)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_creator_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  // 2026-11-12 — Meta CPAS (nilai konversi pembelian) + Shopee Video (penjualan pesanan
  // dibuat, basis SAMA penyebut kanal ini). `count(gmv)` — kolom null ⇒ tidak diketahui.
  const [metaRow] = await sql<{ n: number; gmv: string }[]>`
    select count(gmv)::int as n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber = 'meta_ads'`;
  const [videoRow] = await sql<{ n: number; gmv: string }[]>`
    select count(gmv_dibuat)::int as n, coalesce(sum(gmv_dibuat), 0) as gmv
      from pdt_fact_video_periode
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;

  return {
    gmvTotal: Number(shopRow.gmv),
    shopeeAds: adsRow.n === 0 ? null : Number(adsRow.gmv),
    affiliate: affRow.n === 0 ? null : Number(affRow.gmv),
    metaCpas: metaRow.n === 0 ? null : Number(metaRow.gmv),
    video: videoRow.n === 0 ? null : Number(videoRow.gmv),
  };
}

/**
 * Bagian "live" — SATU query dipakai KEDUA platform (keputusan pemilik via
 * `AskUserQuestion`, 2026-09-16 — lihat docblock `pdt.PdtLaporanLive`,
 * `@cdps/core`): `pdt_fact_content` jenis `'live'` membawa kolom yang sama
 * persis untuk `tt_live`/`shopee_live`, nol query terpisah per platform
 * dibutuhkan (beda dari kanal/kpi yang basis-nya berbeda per platform).
 * `count(kolom)` per kolom (bukan cuma `count(*)`) — null-aware: `durasi_
 * detik` SELALU nol-terisi untuk Shopee (kolom sumbernya kosong permanen,
 * lihat docblock core), `count(durasi_detik) = 0` menegakkan itu jadi
 * `jam: null`, BUKAN 0 jam yang mengarang durasi.
 */
async function bacaLive(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanLiveInput | null> {
  const [row] = await sql<{
    sesi: number;
    gmv_n: number; gmv: string;
    vv_n: number; vv: string;
    jam_n: number; durasi_detik: string;
  }[]>`
    select count(*)::int as sesi,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(vv)::int as vv_n, coalesce(sum(vv), 0) as vv,
           count(durasi_detik)::int as jam_n, coalesce(sum(durasi_detik), 0) as durasi_detik
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'live'`;
  if (row.sesi === 0) return null;

  return {
    sesi: row.sesi,
    gmv: row.gmv_n === 0 ? null : Number(row.gmv),
    vv: row.vv_n === 0 ? null : Number(row.vv),
    jam: row.jam_n === 0 ? null : Number(row.durasi_detik) / 3600,
  };
}

/**
 * Bagian "video" — SATU query dipakai KEDUA platform (keputusan pemilik via
 * `AskUserQuestion`, 2026-09-16 — lihat docblock `pdt.PdtLaporanVideo`,
 * `@cdps/core`): platform-agnostic di sini, `client_platform_id` Shopee
 * SELALU dapat `total: 0` (⇒ `bangunLaporanVideo` mengembalikan `null`)
 * karena `shopee_video` nol penulis fakta ke `pdt_fact_content` — BUKAN
 * filter platform eksplisit di query ini. SELURUH baris (toko+afiliasi)
 * diikutkan, TANPA filter `is_akun_toko` (cermin dimensi skor Video,
 * `rakitInputSkorTiktok`). `count(kolom)` per kolom — null-aware: `likes`/
 * `dibagikan`/`klik_produk` TERISI untuk `tt_video`, `komentar`/
 * `pengikut_baru`/`produk_dilihat` TIDAK PERNAH (sengaja tidak diikutkan,
 * lihat docblock core).
 */
async function bacaVideo(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanVideoInput | null> {
  const [row] = await sql<{
    total: number;
    gmv_n: number; gmv: string;
    vv_n: number; vv: string;
    likes_n: number; likes: string;
    dibagikan_n: number; dibagikan: string;
    klik_produk_n: number; klik_produk: string;
  }[]>`
    select count(*)::int as total,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(vv)::int as vv_n, coalesce(sum(vv), 0) as vv,
           count(likes)::int as likes_n, coalesce(sum(likes), 0) as likes,
           count(dibagikan)::int as dibagikan_n, coalesce(sum(dibagikan), 0) as dibagikan,
           count(klik_produk)::int as klik_produk_n, coalesce(sum(klik_produk), 0) as klik_produk
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and jenis = 'video'`;
  if (row.total === 0) return null;

  return {
    total: row.total,
    gmv: row.gmv_n === 0 ? null : Number(row.gmv),
    vv: row.vv_n === 0 ? null : Number(row.vv),
    likes: row.likes_n === 0 ? null : Number(row.likes),
    dibagikan: row.dibagikan_n === 0 ? null : Number(row.dibagikan),
    klikProduk: row.klik_produk_n === 0 ? null : Number(row.klik_produk),
  };
}

/**
 * Bagian "iklan" TikTok (keputusan pemilik via `AskUserQuestion`, 2026-09-16,
 * KELIMA — lihat docblock `pdt.PdtLaporanIklan`, `@cdps/core`). `pdt_fact_ads`
 * sumber `tt_ads_product`/`tt_ads_live`, DIPISAH per sumber (`group by
 * sumber`, beda dari `rakitInputSkorTiktok`'s dimensi `ads` yang menjumlah
 * keduanya jadi satu — "iklan" laporan butuh breakdown per item, skor cuma
 * butuh total). `null` per sumber = nol baris sumber itu di periode ini
 * (tidak diketahui, BUKAN nol) — `bangunIklanTiktok` yang menegakkan
 * null-aware total.
 */
async function bacaIklanTiktok(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanIklanInputTiktok | null> {
  const rows = await sql<{ sumber: string; n: number; biaya: string; gmv_n: number; gmv: string }[]>`
    select sumber, count(*)::int as n,
           coalesce(sum(biaya), 0) as biaya,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber in ('tt_ads_product', 'tt_ads_live')
     group by sumber`;
  if (rows.length === 0) return null;
  const bySumber = new Map(rows.map((r) => [r.sumber, r]));
  const pick = (sumber: string): { biaya: number; gmv: number | null } | null => {
    const r = bySumber.get(sumber);
    if (!r || r.n === 0) return null;
    return { biaya: Number(r.biaya), gmv: r.gmv_n === 0 ? null : Number(r.gmv) };
  };
  return { product: pick('tt_ads_product'), live: pick('tt_ads_live') };
}

/**
 * Bagian "iklan" Shopee (lihat docblock `pdt.PdtLaporanIklan`/
 * `bangunIklanShopee`, `@cdps/core` — SELALU `lengkap: false`, `ads_banner`
 * legacy tidak pernah punya modul PDT). `pdt_fact_ads` sumber
 * `shopee_ads_cpc`/`search`/`live`, DIPISAH per sumber — beda dari
 * `rakitInputSkorShopee`'s dimensi `ads` yang menjumlah ketiganya.
 */
async function bacaIklanShopee(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanIklanInputShopee | null> {
  const rows = await bacaBarisIklanShopee(sql, clientPlatformId, periodeAwalBulan);
  return rows.length === 0 ? null : rows;
}

/** Satu baris per (sumber, kampanye) `pdt_fact_ads` Shopee — bahan `pdt.pilahIklanShopee`. `null` per kolom = nol nilai diketahui. */
interface BarisIklanShopee extends pdt.PdtLaporanIklanShopeeBaris {
  klik: number | null;
  tayangan: number | null;
}

/**
 * Baris iklan Shopee per (sumber, kampanye) untuk satu periode — SATU
 * pembaca untuk semua agregat iklan Shopee (bagian "iklan", skor dimensi
 * `ads`, kanal "Shopee Ads"), supaya ketiganya memakai pemilahan anti dobel
 * hitung yang sama (`pdt.pilahIklanShopee`, bug Ibnu 2026-11-16).
 */
async function bacaBarisIklanShopee(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<BarisIklanShopee[]> {
  const rows = await sql<{
    sumber: string; kampanye_id: string; tipe: string | null; biaya: string;
    gmv_n: number; gmv: string; klik_n: number; klik: string; tayangan_n: number; tayangan: string;
  }[]>`
    select sumber, kampanye_id, max(tipe_kampanye_sumber) as tipe,
           coalesce(sum(biaya), 0) as biaya,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(klik)::int as klik_n, coalesce(sum(klik), 0) as klik,
           count(tayangan)::int as tayangan_n, coalesce(sum(tayangan), 0) as tayangan
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber in ('shopee_ads_cpc', 'shopee_ads_search', 'shopee_ads_live')
     group by sumber, kampanye_id`;
  return rows.map((r) => ({
    sumber: r.sumber,
    kampanyeId: r.kampanye_id,
    tipeKampanyeSumber: r.tipe,
    biaya: Number(r.biaya),
    gmv: r.gmv_n === 0 ? null : Number(r.gmv),
    klik: r.klik_n === 0 ? null : Number(r.klik),
    tayangan: r.tayangan_n === 0 ? null : Number(r.tayangan),
  }));
}

/**
 * Bagian "afiliasi" (ringkasan) — keputusan pemilik via `AskUserQuestion`,
 * 2026-09-16, KEENAM (lihat docblock `pdt.PdtLaporanAfiliasi`, `@cdps/core`).
 * SATU query platform-agnostic dipakai KEDUA platform (pola sama `bacaLive`/
 * `bacaVideo`) — `pdt_fact_creator_period` punya kolom yang sama persis
 * untuk TikTok/Shopee, `count(kolom)` per kolom (bukan cuma `count(*)`)
 * menegakkan null-aware: `jumlah_live`/`jumlah_video` SELALU nol-terisi untuk
 * Shopee (`shopee_ams_afiliasi` tidak pernah menulisnya), `count(...) = 0`
 * menegakkan itu jadi `null`, BUKAN 0 sesi/video yang mengarang. `produktif`
 * cermin PERSIS `rakitInputSkorTiktok`'s dimensi Affiliate
 * (`coalesce(gmv, 0) > 0`).
 */
async function bacaAfiliasi(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanAfiliasiInput | null> {
  const [row] = await sql<{
    total: number; produktif: number;
    gmv_n: number; gmv: string;
    pesanan_n: number; pesanan: string;
    live_n: number; live: string;
    video_n: number; video: string;
    komisi_n: number; komisi: string;
  }[]>`
    select count(*)::int as total,
           coalesce(sum(case when coalesce(gmv, 0) > 0 then 1 else 0 end), 0)::int as produktif,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(pesanan_teratribusi)::int as pesanan_n, coalesce(sum(pesanan_teratribusi), 0) as pesanan,
           count(jumlah_live)::int as live_n, coalesce(sum(jumlah_live), 0) as live,
           count(jumlah_video)::int as video_n, coalesce(sum(jumlah_video), 0) as video,
           count(komisi)::int as komisi_n, coalesce(sum(komisi), 0) as komisi
      from pdt_fact_creator_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  if (row.total === 0) return null;

  return {
    totalKreator: row.total,
    produktif: row.produktif,
    gmv: row.gmv_n === 0 ? null : Number(row.gmv),
    pesanan: row.pesanan_n === 0 ? null : Number(row.pesanan),
    jumlahLive: row.live_n === 0 ? null : Number(row.live),
    jumlahVideo: row.video_n === 0 ? null : Number(row.video),
    komisi: row.komisi_n === 0 ? null : Number(row.komisi),
  };
}

/**
 * Bagian "tahap" TikTok (keputusan pemilik via `AskUserQuestion`, 2026-09-16,
 * KETUJUH — lihat docblock `pdt.PdtLaporanTahap`, `@cdps/core`). ENAM
 * sub-query BARU (bukan reuse murni bagian lain — `pdt.bangunLaporanTahap`
 * yang menerima kpi/iklan/afiliasi/video yang SUDAH dibangun untuk sisanya):
 *  - `tahap_fokus` dari `client_platforms` — kolom SAMA yang sudah dipakai
 *    mesin lama (`report.ts`), nol migrasi baru.
 *  - `klik` — `pdt_fact_shop_daily.produk_diklik` basis `'net'` (SAMA basis
 *    KPI TikTok) — sudah ditulis writer sejak G1-09, belum pernah
 *    dibaca laporan manapun.
 *  - `cpaInput` — `pdt_fact_ads.pesanan_sku` sumber `tt_ads_product`/
 *    `tt_ads_live`, TERPISAH dari `bacaIklanTiktok` (kolom itu tidak
 *    pernah dibaca "iklan", menambahkannya di sini menghindari mengubah
 *    bentuk "iklan" yang sudah merge).
 *  - `affPosting` — hitungan BARU `pdt_fact_creator_period` ber-`jumlah_
 *    live>0 OR jumlah_video>0`, `null` bila nol baris kreator sama sekali
 *    (cermin konvensi `bacaAfiliasi`).
 *  - `videoViews`/`follows`/`showcase` (F-04, M20-R9-F-04-TAHAP-FUNNEL) —
 *    masing-masing SATU query per `sumber` TTAM (`tt_ads_manager_
 *    videoviews`/`_follows`/`_showcase`) — TIDAK lagi dicampur ke query
 *    `cpaInput` di atas (bug F-03: `adsRow` DULU juga memberi `ttamFunnel`
 *    dari `tt_ads_product`/`tt_ads_live`, GMV Max produk/live, BUKAN Ads
 *    Manager sama sekali — keliru, ditutup di sini). `consideration`
 *    SENGAJA tidak dibaca — nol konsumen report (lihat `PdtBarisAdsTtamUpperFunnel`
 *    docblock, `fakta.ts`).
 */
async function bacaTahapTiktok(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanTahapInput> {
  const [[cp], [klikRow], [adsRow], [affRow], [vvRow], [folRow], [scRow]] = await Promise.all([
    sql<{ tahap_fokus: string | null }[]>`select tahap_fokus from client_platforms where id = ${clientPlatformId}`,
    sql<{ n: number; klik: string }[]>`
      select count(produk_diklik)::int as n, coalesce(sum(produk_diklik), 0) as klik
        from pdt_fact_shop_daily
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and basis = 'net'
         and kanal = 'tiktok'
         and tanggal >= ${periodeAwalBulan}::date
         and tanggal < (${periodeAwalBulan}::date + interval '1 month')`,
    sql<{ n: number; biaya: string; pesanan_n: number; pesanan: string }[]>`
      select count(*)::int as n, coalesce(sum(biaya), 0) as biaya,
             count(pesanan_sku)::int as pesanan_n, coalesce(sum(pesanan_sku), 0) as pesanan
        from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date
         and sumber in ('tt_ads_product', 'tt_ads_live')`,
    sql<{ total: number; posting: number }[]>`
      select count(*)::int as total,
             coalesce(sum(case when coalesce(jumlah_live, 0) > 0 or coalesce(jumlah_video, 0) > 0 then 1 else 0 end), 0)::int as posting
        from pdt_fact_creator_period
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date`,
    // `count(...)` per kolom karena `sum()` atas nol baris non-null tetap 0,
    // dan 0 di funnel berarti "nol tayangan/hasil" sementara yang benar
    // "tidak diketahui" (Rule 12) — pola sama `adsRow`/`klikRow` di atas.
    sql<{ n: number; biaya: string; tayangan_n: number; tayangan: string; hasil_n: number; hasil: string }[]>`
      select count(*)::int as n, coalesce(sum(biaya), 0) as biaya,
             count(tayangan)::int as tayangan_n, coalesce(sum(tayangan), 0) as tayangan,
             count(hasil)::int as hasil_n, coalesce(sum(hasil), 0) as hasil
        from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date
         and sumber = 'tt_ads_manager_videoviews'`,
    sql<{ n: number; biaya: string; hasil_n: number; hasil: string }[]>`
      select count(*)::int as n, coalesce(sum(biaya), 0) as biaya,
             count(hasil)::int as hasil_n, coalesce(sum(hasil), 0) as hasil
        from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date
         and sumber = 'tt_ads_manager_follows'`,
    sql<{ n: number; biaya: string; tayangan_n: number; tayangan: string; klik_n: number; klik: string; hasil_n: number; hasil: string }[]>`
      select count(*)::int as n, coalesce(sum(biaya), 0) as biaya,
             count(tayangan)::int as tayangan_n, coalesce(sum(tayangan), 0) as tayangan,
             count(klik)::int as klik_n, coalesce(sum(klik), 0) as klik,
             count(hasil)::int as hasil_n, coalesce(sum(hasil), 0) as hasil
        from pdt_fact_ads
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date
         and sumber = 'tt_ads_manager_showcase'`,
  ]);

  return {
    tahapFokus: cp?.tahap_fokus ?? null,
    klik: klikRow.n === 0 ? null : Number(klikRow.klik),
    cpaInput: adsRow.n === 0 ? null : { biaya: Number(adsRow.biaya), pesanan: adsRow.pesanan_n === 0 ? null : Number(adsRow.pesanan) },
    affPosting: affRow.total === 0 ? null : affRow.posting,
    videoViews: vvRow.n === 0 ? null : {
      biaya: Number(vvRow.biaya),
      tayangan: vvRow.tayangan_n === 0 ? null : Number(vvRow.tayangan),
      hasil: vvRow.hasil_n === 0 ? null : Number(vvRow.hasil),
    },
    follows: folRow.n === 0 ? null : {
      biaya: Number(folRow.biaya),
      hasil: folRow.hasil_n === 0 ? null : Number(folRow.hasil),
    },
    showcase: scRow.n === 0 ? null : {
      biaya: Number(scRow.biaya),
      tayangan: scRow.tayangan_n === 0 ? null : Number(scRow.tayangan),
      klik: scRow.klik_n === 0 ? null : Number(scRow.klik),
      hasil: scRow.hasil_n === 0 ? null : Number(scRow.hasil),
    },
  };
}

/**
 * Bagian "Tokopedia" (F-01, M20 R8) — Σ `pdt_fact_shop_daily` (`kanal =
 * 'tokopedia'`, basis `'net'`) untuk periode ini DAN periode sebelumnya
 * (bulan kalender −1, `make_interval(months => -1)`), dua query paralel.
 * `null` (whole result) = nol baris periode INI (berkas belum pernah
 * diunggah toko ini) — `sebelumnya` boleh `null` independen (lihat docblock
 * `pdt.PdtLaporanTokopediaInput`, `@cdps/core`).
 */
async function bacaAgregatTokopedia(
  sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal,
): Promise<pdt.PdtLaporanTokopediaAgregat | null> {
  const [row] = await sql<{ n: number; gmv: string; pesanan: string; pengunjung: string; terjual_n: number; terjual: string; pembeli_n: number; pembeli: string }[]>`
    select count(*)::int as n,
           coalesce(sum(gmv), 0) as gmv,
           coalesce(sum(pesanan), 0) as pesanan,
           coalesce(sum(pengunjung), 0) as pengunjung,
           count(produk_terjual)::int as terjual_n, coalesce(sum(produk_terjual), 0) as terjual,
           count(pembeli)::int as pembeli_n, coalesce(sum(pembeli), 0) as pembeli
      from pdt_fact_shop_daily
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and basis = 'net'
       and kanal = 'tokopedia'
       and tanggal >= ${rentang.mulai}::date
       and tanggal <= ${rentang.selesai}::date`;
  if (row.n === 0) return null;
  return {
    gmv: Number(row.gmv), pesanan: Number(row.pesanan), pengunjung: Number(row.pengunjung),
    produkTerjual: row.terjual_n === 0 ? null : Number(row.terjual),
    pembeli: row.pembeli_n === 0 ? null : Number(row.pembeli),
  };
}

/** `rentangSebelumnya` = bulan lalu (laporan bulanan) atau minggu lalu (laporan mingguan). */
async function bacaTokopedia(
  sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal, rentangSebelumnya: PdtRentangTanggal,
): Promise<pdt.PdtLaporanTokopediaInput | null> {
  const [kini, sebelumnya] = await Promise.all([
    bacaAgregatTokopedia(sql, clientPlatformId, rentang),
    bacaAgregatTokopedia(sql, clientPlatformId, rentangSebelumnya),
  ]);
  return kini == null ? null : { kini, sebelumnya };
}

/**
 * Bagian "produk" (Portfolio Produk/kuadran) TikTok — keputusan pemilik via
 * `AskUserQuestion` ("G2-01-KUADRAN-SKU (produk)"), lihat docblock
 * `pdt.bangunLaporanProduk`, `@cdps/core`. **HARUS dipanggil SETELAH
 * `hitungSkorTiktok` selesai** (`rakitLaporanTiktok` di bawah menjamin
 * urutan ini) — kolom `kuadran` baru ditulis `klasifikasiUlangKuadranSkuTiktok`
 * di dalam `hitungSkorTiktok`, membaca sebelum itu akan melihat `kuadran`
 * basi/`null` dari klasifikasi periode lain atau belum pernah sama sekali.
 */
async function bacaProdukTiktok(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanProdukInput> {
  const rows = await sql<{ kuadran: string | null; nama_produk: string | null; platform_product_id: string | null; gmv: string | null; klik: number | null; ctor: string | null; pesanan_sku: number | null; impresi: number | null }[]>`
    select kuadran, nama_produk, platform_product_id, gmv, klik, ctor, pesanan_sku, impresi
      from pdt_fact_sku_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak') and sku_id is null and basis = 'net'
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return null;
  return rows.map((r) => {
    const klik = r.klik;
    const ctor = r.ctor == null ? null : Number(r.ctor);
    const cvr = ctor ?? (r.pesanan_sku == null || klik == null || klik === 0 ? null : r.pesanan_sku / klik);
    return {
      kuadran: r.kuadran as pdt.PdtKuadranSku | null,
      namaProduk: r.nama_produk,
      platformProductId: r.platform_product_id,
      gmv: r.gmv == null ? null : Number(r.gmv),
      klik,
      // Sumbu-X kuadran TikTok = klik (Shopee memakai `pengunjung`) — dua
      // platform, satu field, karena mode relatif memerlukannya seragam.
      traffic: klik,
      impresi: r.impresi,
      cvr,
    };
  });
}

/**
 * Bagian "promo" Shopee (§8 mesin lama) — `pdt_fact_promo`, G4-03 aksi 4.
 *
 * Baris dibaca APA ADANYA termasuk `tipe_promosi='Semua'`; yang MEMISAHKAN
 * total dari komponen adalah `pdt.bangunLaporanPromo` (satu tempat, bisa
 * diuji tanpa DB). Query ini sengaja tidak `sum()` apa pun — menjumlah
 * baris diskon di SQL adalah persis dobel-hitung yang constraint tabelnya
 * dibuat untuk mencegah.
 */
async function bacaPromo(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanPromoInput> {
  const rows = await sql<{
    jenis: string; tipe_promosi: string | null;
    penjualan_dibuat: string | null; penjualan_siap_dikirim: string | null;
    pesanan_dibuat: number | null; pesanan_siap_dikirim: number | null;
    produk_dilihat: number | null; produk_diklik: number | null;
  }[]>`
    select jenis, tipe_promosi, penjualan_dibuat, penjualan_siap_dikirim,
           pesanan_dibuat, pesanan_siap_dikirim, produk_dilihat, produk_diklik
      from pdt_fact_promo
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    jenis: r.jenis as 'diskon' | 'flash_sale',
    tipePromosi: r.tipe_promosi,
    penjualanDibuat: r.penjualan_dibuat == null ? null : Number(r.penjualan_dibuat),
    penjualanSiapDikirim: r.penjualan_siap_dikirim == null ? null : Number(r.penjualan_siap_dikirim),
    pesananDibuat: r.pesanan_dibuat,
    pesananSiapDikirim: r.pesanan_siap_dikirim,
    produkDilihat: r.produk_dilihat,
    produkDiklik: r.produk_diklik,
  }));
}

/**
 * Bagian "layanan" Shopee (§9 mesin lama) — `pdt_fact_layanan_chat` (G3-02a)
 * + `pdt_fact_kesehatan_penalti` (G2-01), dua tabel yang sampai hari ini
 * hanya dibaca `pdt-prefill.ts`/dimensi skor, tidak pernah oleh laporan.
 *
 * Hitungan chat DIJUMLAH di SQL; tiga kolom yang di sumbernya sudah berupa
 * rata-rata (`waktu_respon_detik`, `csat_persen`,
 * `tingkat_konversi_chat_dibalas`) dirata-rata `avg()` antar baris yang
 * mengisinya — `avg()` Postgres sudah mengabaikan NULL, jadi baris yang
 * tidak membawa kolom itu tidak menarik rata-ratanya ke bawah.
 */
/** Chat + penalti saja — `cancelRate`/`gmvPesananSelesai` (G4-03 aksi 1/7) datang dari promise SAUDARA di `rakitLaporanShopee`, digabung di sana ke bentuk penuh `pdt.PdtLaporanLayananInput`. */
async function bacaLayanan(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<Pick<pdt.PdtLaporanLayananInput, 'chat' | 'penalti'> | null> {
  const [[chatRow], penaltiRows] = await Promise.all([
    sql<{
      baris: number;
      pengunjung_n: number; pengunjung: string;
      masuk_n: number; masuk: string;
      dibalas_n: number; dibalas: string;
      pesanan_n: number; pesanan: string;
      penjualan_n: number; penjualan: string;
      respon: string | null; csat: string | null; konversi: string | null;
    }[]>`
      select count(*)::int as baris,
             count(pengunjung)::int as pengunjung_n, coalesce(sum(pengunjung), 0) as pengunjung,
             count(chat_masuk)::int as masuk_n, coalesce(sum(chat_masuk), 0) as masuk,
             count(chat_dibalas)::int as dibalas_n, coalesce(sum(chat_dibalas), 0) as dibalas,
             count(total_pesanan)::int as pesanan_n, coalesce(sum(total_pesanan), 0) as pesanan,
             count(penjualan)::int as penjualan_n, coalesce(sum(penjualan), 0) as penjualan,
             avg(waktu_respon_detik) as respon,
             avg(csat_persen) as csat,
             avg(tingkat_konversi_chat_dibalas) as konversi
        from pdt_fact_layanan_chat
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date`,
    sql<{ poin: string; deskripsi: string; durasi: string }[]>`
      select poin, deskripsi, durasi
        from pdt_fact_kesehatan_penalti
       where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
         and periode = ${periodeAwalBulan}::date`,
  ]);

  const adaChat = (chatRow?.baris ?? 0) > 0;
  if (!adaChat && penaltiRows.length === 0) return null;

  return {
    chat: !adaChat ? null : {
      barisSumber: chatRow.baris,
      pengunjung: chatRow.pengunjung_n === 0 ? null : Number(chatRow.pengunjung),
      chatMasuk: chatRow.masuk_n === 0 ? null : Number(chatRow.masuk),
      chatDibalas: chatRow.dibalas_n === 0 ? null : Number(chatRow.dibalas),
      waktuResponDetik: chatRow.respon == null ? null : Number(chatRow.respon),
      csatPersen: chatRow.csat == null ? null : Number(chatRow.csat),
      totalPesanan: chatRow.pesanan_n === 0 ? null : Number(chatRow.pesanan),
      penjualan: chatRow.penjualan_n === 0 ? null : Number(chatRow.penjualan),
      tingkatKonversiChatDibalasPersen: chatRow.konversi == null ? null : Number(chatRow.konversi),
    },
    penalti: penaltiRows.map((r) => ({ poin: Number(r.poin), deskripsi: r.deskripsi, durasi: r.durasi })),
  };
}

/**
 * Bagian "kreator" (Top 10 Creator) — `pdt_fact_creator_period`, baris yang
 * SAMA yang sudah di-`count()`/`sum()` `bacaAfiliasi`. Di sini dibaca
 * per-baris: ringkasan menjawab "seberapa besar", daftar menjawab "siapa".
 *
 * Platform-agnostic seperti `bacaAfiliasi` — Shopee otomatis dapat
 * `jumlah_live`/`jumlah_video` `null` karena writer-nya tidak mengisi kolom
 * itu, bukan karena filter platform.
 *
 * `order by gmv desc nulls last` + `limit` DI SQL sengaja TIDAK dipakai:
 * `pdt.bangunLaporanKreator` butuh SELURUH baris untuk menghitung
 * `kontribusiTop` (Σ top ÷ Σ semua) dan `totalKreator`. Jumlah kreator per
 * toko per bulan berorde puluhan, bukan puluhan ribu.
 */
async function bacaKreator(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanKreatorInput> {
  const rows = await sql<{
    creator_handle: string; gmv: string | null; gmv_live: string | null; gmv_video: string | null;
    pesanan_teratribusi: number | null; jumlah_live: number | null; jumlah_video: number | null;
    komisi: string | null;
  }[]>`
    select creator_handle, gmv, gmv_live, gmv_video, pesanan_teratribusi, jumlah_live, jumlah_video, komisi
      from pdt_fact_creator_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    handle: r.creator_handle,
    gmv: r.gmv == null ? null : Number(r.gmv),
    gmvLive: r.gmv_live == null ? null : Number(r.gmv_live),
    gmvVideo: r.gmv_video == null ? null : Number(r.gmv_video),
    pesanan: r.pesanan_teratribusi,
    jumlahLive: r.jumlah_live,
    jumlahVideo: r.jumlah_video,
    komisi: r.komisi == null ? null : Number(r.komisi),
  }));
}

/**
 * Bagian "sesiLive" (Top 10 Sesi) — `pdt_fact_content` `jenis='live'`,
 * baris yang SAMA yang sudah di-`sum()` `bacaLive`.
 *
 * Periodenya disaring lewat `waktu_posting` (kolom waktu satu-satunya yang
 * tabel ini punya — ia ber-key konten, bukan ber-key periode seperti
 * `pdt_fact_creator_period`), memakai batas bulan yang SAMA dengan
 * `bacaLive` supaya kedua bagian tidak pernah menghitung sesi yang berbeda.
 *
 * Batas bulannya batas bulan WIB (`at time zone 'Asia/Jakarta'`), bukan batas
 * bulan zona sesi DB: `waktu_posting` adalah instant dari jam WIB, jadi sesi
 * tanggal 1 pukul 00.00–06.59 WIB tersimpan sebagai tanggal terakhir bulan
 * sebelumnya dalam UTC dan akan jatuh ke bulan yang salah. Sejak parser versi 11
 * sesi LIVE TikTok ikut membawa `waktu_posting`, dan sesi dini hari umum di sana.
 */
async function bacaSesiLive(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanSesiLiveInput> {
  const rows = await sql<{
    platform_content_id: string; creator_handle: string | null; is_akun_toko: boolean;
    waktu_posting: Date | string | null; durasi_detik: number | null; vv: number | null;
    gmv: string | null; pengikut_baru: number | null; klik_produk: number | null;
  }[]>`
    select platform_content_id, creator_handle, is_akun_toko, waktu_posting,
           durasi_detik, vv, gmv, pengikut_baru, klik_produk
      from pdt_fact_content
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and jenis = 'live'
       and waktu_posting >= (${periodeAwalBulan}::date)::timestamp at time zone 'Asia/Jakarta'
       and waktu_posting < (${periodeAwalBulan}::date + interval '1 month') at time zone 'Asia/Jakarta'`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    platformContentId: r.platform_content_id,
    creatorHandle: r.creator_handle,
    akunToko: r.is_akun_toko,
    waktuPosting: r.waktu_posting == null ? null : new Date(r.waktu_posting).toISOString(),
    durasiDetik: r.durasi_detik,
    vv: r.vv,
    gmv: r.gmv == null ? null : Number(r.gmv),
    pengikutBaru: r.pengikut_baru,
    klikProduk: r.klik_produk,
  }));
}

/**
 * Bagian "kampanye" (Per Kampanye) — `pdt_fact_ads` di-`group by` SUMBER +
 * KAMPANYE, bukan sumber saja seperti `bacaIklanTiktok`/`bacaIklanShopee`.
 *
 * Satu kampanye bisa punya BANYAK baris fakta (unique key-nya sampai
 * `sku_id`/`content_id`), jadi group-by di sini bukan kosmetik — tanpanya
 * satu kampanye dengan 40 SKU akan tampil 40 kali dan memenuhi seluruh
 * tabel dengan satu kampanye.
 *
 * `roas` kolom TIDAK dibaca — ia diturunkan ulang `Σgmv ÷ Σbiaya` oleh
 * `pdt.bangunLaporanKampanye` (aturan rumah #4, dan satu-satunya cara yang
 * benar setelah baris digabung: rata-rata dari rasio bukan rasio dari
 * jumlah).
 */
async function bacaKampanye(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanKampanyeInput> {
  const rows = await sql<{
    sumber: string; kampanye_id: string; tipe: string | null; biaya: string;
    gmv_n: number; gmv: string;
    tayangan_n: number; tayangan: string;
    klik_n: number; klik: string;
    pesanan_n: number; pesanan: string;
  }[]>`
    select sumber, kampanye_id, max(tipe_kampanye_sumber) as tipe, coalesce(sum(biaya), 0) as biaya,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(tayangan)::int as tayangan_n, coalesce(sum(tayangan), 0) as tayangan,
           count(klik)::int as klik_n, coalesce(sum(klik), 0) as klik,
           count(pesanan_sku)::int as pesanan_n, coalesce(sum(pesanan_sku), 0) as pesanan
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber <> 'meta_ads' -- 2026-11-12: Meta CPAS punya bagian sendiri (bacaMetaCpas)
     group by sumber, kampanye_id`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    sumber: r.sumber,
    kampanyeId: r.kampanye_id,
    tipeKampanyeSumber: r.tipe,
    biaya: Number(r.biaya),
    gmv: r.gmv_n === 0 ? null : Number(r.gmv),
    tayangan: r.tayangan_n === 0 ? null : Number(r.tayangan),
    klik: r.klik_n === 0 ? null : Number(r.klik),
    pesanan: r.pesanan_n === 0 ? null : Number(r.pesanan),
  }));
}

/**
 * Bagian "produk" sisi SHOPEE — `pdt_fact_sku_period` basis
 * `'siap_dikirim'`, basis yang SAMA dengan KPI Shopee (Rule 16) sehingga
 * Σ Top Produk menggulung ke angka GMV bulanan yang sama (kesetaraan yang
 * sudah dibuktikan G1-07-SHOPEE-DOBEL-HITUNG ke sample asli).
 *
 * **`kuadran` sekarang TERISI** (KUADRAN-SHOPEE, `docs/DECISIONS.md`).
 * Sebelumnya `null` permanen dengan catatan "Shopee tidak punya klasifikator
 * kuadran sama sekali"; sekarang `klasifikasiUlangKuadranSkuShopee` menulisnya
 * SEBELUM fungsi ini dipanggil (`hitungSkorShopee` di dalam `Promise.all`
 * `rakitLaporanShopee`; fungsi ini dipanggil SESUDAH Promise.all itu, sama
 * seperti sisi TikTok).
 *
 * **`cvr` = `pesanan ÷ pengunjung`, bukan `pesanan ÷ impresi`.** Versi
 * sebelumnya memakai `impresi` dengan alasan tertulis "`impresi` di baris
 * Shopee memuat pengunjung produk" — itu KELIRU, dan berkas aslinya
 * membuktikannya: `impresi` diisi `'Jumlah Produk Dilihat'`
 * (`ekstrakBarisFaktaSkuShopeeParentSku`), yang pada Fim Motor Juli 2026
 * bernilai 1.383.429 untuk produk yang `'Pengunjung Produk (Kunjungan)'`-nya
 * 32.949 — 42× lebih besar. Rasio lama karena itu bukan CR yang mesin lama
 * cetak melainkan angka ~42× lebih kecil, dan setiap produk terlihat nyaris
 * tidak closing. `pengunjung` (kolom baru, migrasi `20261128010000`) adalah
 * penyebut yang benar — `cr_basis = 'pesanan_per_pengunjung'` mesin lama.
 *
 * `traffic` = `pengunjung` (sumbu-X kuadran Shopee), sementara `klik` tetap
 * `'Produk Diklik'` untuk kolom tabel. Dua angka berbeda, dua konsumen
 * berbeda — mode relatif memakai `traffic`, tampilan memakai `klik`.
 */
async function bacaProdukShopee(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanProdukInput> {
  const rows = await sql<{
    nama_produk: string | null; platform_product_id: string | null; kuadran: string | null;
    gmv: string | null; pengunjung: number | null; klik: number | null; pesanan: number | null; impresi: number | null;
  }[]>`
    select nama_produk, platform_product_id, kuadran, gmv, pengunjung, klik, pesanan, impresi
      from pdt_fact_sku_period
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak') and sku_id is null and basis = 'siap_dikirim'
       and periode = ${periodeAwalBulan}::date`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    kuadran: r.kuadran as pdt.PdtKuadranSku | null,
    namaProduk: r.nama_produk,
    platformProductId: r.platform_product_id,
    gmv: r.gmv == null ? null : Number(r.gmv),
    klik: r.klik,
    traffic: r.pengunjung,
    impresi: r.impresi,
    cvr: pdt.crKuadranShopee({ id: 0, pengunjung: r.pengunjung, pesananDibuat: r.pesanan }),
  }));
}

/**
 * Bagian "metaCpas" (2026-11-12, `docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md`)
 * — `pdt_fact_ads` sumber `meta_ads`, di-`group by` kampanye. Rasio TIDAK dibaca dari kolom
 * (diturunkan `pdt.bangunLaporanMetaCpas`). `count(kolom)` per kolom — null-aware (Rule 12).
 */
async function bacaMetaCpas(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanMetaCpasInput> {
  const rows = await sql<{
    kampanye_id: string; biaya: string;
    gmv_n: number; gmv: string;
    tayangan_n: number; tayangan: string;
    klik_n: number; klik: string;
  }[]>`
    select kampanye_id, coalesce(sum(biaya), 0) as biaya,
           count(gmv)::int as gmv_n, coalesce(sum(gmv), 0) as gmv,
           count(tayangan)::int as tayangan_n, coalesce(sum(tayangan), 0) as tayangan,
           count(klik)::int as klik_n, coalesce(sum(klik), 0) as klik
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date
       and sumber = 'meta_ads'
     group by kampanye_id`;
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    kampanye: r.kampanye_id,
    biaya: Number(r.biaya),
    gmv: r.gmv_n === 0 ? null : Number(r.gmv),
    tayangan: r.tayangan_n === 0 ? null : Number(r.tayangan),
    klik: r.klik_n === 0 ? null : Number(r.klik),
  }));
}

/**
 * Bagian "videoShopee" (2026-11-12) — SATU baris `pdt_fact_video_periode` per toko+bulan
 * (berkas "Video Overview" adalah agregat akun, bukan per video). `null` = nol baris.
 */
async function bacaVideoShopee(sql: Queryable, clientPlatformId: number, periodeAwalBulan: string): Promise<pdt.PdtLaporanVideoShopeeInput> {
  const [r] = await sql<{
    gmv_dibuat: string | null; gmv_siap_dikirim: string | null; pesanan_dibuat: number | null;
    pesanan_siap_dikirim: number | null; produk_terjual: number | null; pembeli: number | null;
    penonton: string | null; ditonton: string | null; penonton_efektif: string | null; ctr: string | null;
    atc: number | null; klik_produk: number | null; suka: number | null; dibagikan: number | null;
    komentar: number | null; pengikut_baru: number | null; tingkat_selesai: string | null;
    sumber_penonton: { label: string; ditonton: number | null; penonton: number | null; penonton_efektif: number | null }[];
  }[]>`
    select gmv_dibuat, gmv_siap_dikirim, pesanan_dibuat, pesanan_siap_dikirim, produk_terjual, pembeli,
           penonton, ditonton, penonton_efektif, ctr, atc, klik_produk, suka, dibagikan, komentar,
           pengikut_baru, tingkat_selesai, sumber_penonton
      from pdt_fact_video_periode
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and periode = ${periodeAwalBulan}::date`;
  if (!r) return null;
  const n = (v: string | number | null): number | null => (v == null ? null : Number(v));
  return {
    gmvDibuat: n(r.gmv_dibuat), gmvSiapDikirim: n(r.gmv_siap_dikirim), pesananDibuat: r.pesanan_dibuat,
    pesananSiapDikirim: r.pesanan_siap_dikirim, produkTerjual: r.produk_terjual, pembeli: r.pembeli,
    penonton: n(r.penonton), ditonton: n(r.ditonton), penontonEfektif: n(r.penonton_efektif), ctr: n(r.ctr),
    atc: r.atc, klikProduk: r.klik_produk, suka: r.suka, dibagikan: r.dibagikan, komentar: r.komentar,
    pengikutBaru: r.pengikut_baru, tingkatSelesai: n(r.tingkat_selesai),
    sumberPenonton: (r.sumber_penonton ?? []).map((x) => ({
      label: x.label, ditonton: x.ditonton, penonton: x.penonton, penontonEfektif: x.penonton_efektif,
    })),
  };
}

/**
 * M22 K13 — opsi perakit Laporan PDT. `tulisKuadran: false` =
 * baca `pdt_fact_sku_period.kuadran` yang TERSIMPAN, tanpa `UPDATE` (dipakai
 * Master Deck, yang hanya membaca). Bawaan `true`: perilaku Laporan PDT tidak
 * berubah. Skor tetap dihitung.
 */
export interface OpsiRakitLaporanPdt {
  tulisKuadran?: boolean;
}

/** Rakit payload laporan TikTok v1: KPI ringkas basis `'net'` (GMV kotor + CVR pembeli, keputusan pemilik 2026-11-11) + harian + kanal + iklan + live + video + produk + afiliasi + tahap + `hitungSkorTiktok`. */
export async function rakitLaporanTiktok(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
  now: Date = new Date(),
  opsi: OpsiRakitLaporanPdt = {},
): Promise<pdt.PdtLaporanTiktok> {
  validasiPeriodeAwalBulan(periodeAwalBulan);
  const [kpi, harian, kanal, iklan, live, video, afiliasi, kreator, sesiLive, kampanye, tahap, tokopedia, { hasil: skor, benchmarkVersi, bench }] = await Promise.all([
    bacaKpiTiktok(sql, clientPlatformId, rentangBulan(periodeAwalBulan)),
    bacaHarian(sql, clientPlatformId, rentangBulan(periodeAwalBulan), 'net', 'tiktok'),
    bacaKanalTiktok(sql, clientPlatformId, periodeAwalBulan),
    bacaIklanTiktok(sql, clientPlatformId, periodeAwalBulan),
    bacaLive(sql, clientPlatformId, periodeAwalBulan),
    bacaVideo(sql, clientPlatformId, periodeAwalBulan),
    bacaAfiliasi(sql, clientPlatformId, periodeAwalBulan),
    bacaKreator(sql, clientPlatformId, periodeAwalBulan),
    bacaSesiLive(sql, clientPlatformId, periodeAwalBulan),
    bacaKampanye(sql, clientPlatformId, periodeAwalBulan),
    bacaTahapTiktok(sql, clientPlatformId, periodeAwalBulan),
    bacaTokopedia(sql, clientPlatformId, rentangBulan(periodeAwalBulan), rentangBulan(tz.addMonthsToDate(periodeAwalBulan, -1))),
    hitungSkorTiktok(sql, clientPlatformId, periodeAwalBulan, opsi),
  ]);
  // `produk` DIBACA SETELAH Promise.all di atas — hitungSkorTiktok (bagian dari
  // Promise.all) sudah menulis kolom kuadran periode ini, membacanya SEBELUM itu
  // akan lomba (race) dengan tulisan yang belum selesai.
  const produk = await bacaProdukTiktok(sql, clientPlatformId, periodeAwalBulan);
  return pdt.bangunLaporanTiktok({
    clientPlatformId, periodeAwalBulan, generatedAt: now.toISOString(), kpi, harian, kanal, iklan, live, video, produk, afiliasi,
    kreator, sesiLive, kampanye, tahap, tokopedia, skor, benchmarkVersi,
    benchTiktok: bench,
  });
}

/** Rakit payload laporan Shopee v1: KPI ringkas basis `'siap_dikirim'` (Rule 16, CVR = pembeli ÷ pengunjung) + harian + kanal + iklan + live + video + afiliasi + `hitungSkorShopee`. */
export async function rakitLaporanShopee(
  sql: Queryable,
  clientPlatformId: number,
  periodeAwalBulan: string,
  now: Date = new Date(),
  opsi: OpsiRakitLaporanPdt = {},
): Promise<pdt.PdtLaporanShopee> {
  validasiPeriodeAwalBulan(periodeAwalBulan);
  const [kpi, harian, kanal, iklan, live, video, afiliasi, kreator, sesiLive, kampanye, promo, layananBaca, kpiDibayar, { hasil: skor, input: skorInput }, videoShopee, metaCpas] = await Promise.all([
    bacaKpiShopDaily(sql, clientPlatformId, rentangBulan(periodeAwalBulan), 'siap_dikirim'),
    bacaHarian(sql, clientPlatformId, rentangBulan(periodeAwalBulan), 'siap_dikirim', 'shopee'),
    bacaKanalShopee(sql, clientPlatformId, periodeAwalBulan),
    bacaIklanShopee(sql, clientPlatformId, periodeAwalBulan),
    bacaLive(sql, clientPlatformId, periodeAwalBulan),
    bacaVideo(sql, clientPlatformId, periodeAwalBulan),
    bacaAfiliasi(sql, clientPlatformId, periodeAwalBulan),
    bacaKreator(sql, clientPlatformId, periodeAwalBulan),
    bacaSesiLive(sql, clientPlatformId, periodeAwalBulan),
    bacaKampanye(sql, clientPlatformId, periodeAwalBulan),
    bacaPromo(sql, clientPlatformId, periodeAwalBulan),
    bacaLayanan(sql, clientPlatformId, periodeAwalBulan),
    // G4-03 aksi 7 — basis 'dibayar' TIDAK dipakai bagian "kpi" mana pun di atas
    // (itu 'siap_dikirim', Rule 16); `bacaKpiShopDaily` dipakai ulang apa adanya,
    // hanya `.gmv`-nya yang dipakai `layanan.gmvPesananSelesai` di bawah.
    bacaKpiShopDaily(sql, clientPlatformId, rentangBulan(periodeAwalBulan), 'dibayar'),
    hitungSkorShopee(sql, clientPlatformId, periodeAwalBulan, opsi),
    bacaVideoShopee(sql, clientPlatformId, periodeAwalBulan),
    bacaMetaCpas(sql, clientPlatformId, periodeAwalBulan),
  ]);
  // `produk` DIBACA SETELAH Promise.all di atas — cermin `rakitLaporanTiktok`.
  // `hitungSkorShopee` (bagian dari Promise.all) menulis kolom kuadran periode
  // ini; membaca produk di Promise.all yang sama berlomba dengan tulisan itu
  // sehingga rakitan pertama sebulan bisa menampilkan kuadran null/lama.
  const produk = await bacaProdukShopee(sql, clientPlatformId, periodeAwalBulan);
  // G4-03 aksi 1/7 — cancelRate diteruskan dari `rakitInputSkorShopee` (via
  // `hitungSkorShopee`), bukan query kedua; gmvPesananSelesai dari `kpiDibayar`
  // di atas. Digabung ke `layanan` di sini (bukan di dalam `bacaLayanan`) karena
  // kedua sumbernya adalah promise SAUDARA, bukan bagian query layanan itu sendiri.
  const layanan: pdt.PdtLaporanLayananInput = {
    chat: layananBaca?.chat ?? null,
    penalti: layananBaca?.penalti ?? [],
    cancelRate: skorInput.dibuat?.cancelRate ?? null,
    gmvPesananSelesai: kpiDibayar?.gmv ?? null,
  };
  return pdt.bangunLaporanShopee({
    clientPlatformId, periodeAwalBulan, generatedAt: now.toISOString(), kpi, harian, kanal, iklan, live, video, produk, afiliasi,
    kreator, sesiLive, kampanye, promo, layanan, videoShopee, metaCpas, skor,
  });
}

// ===========================================================================
// PDT-MINGGUAN (pemilik 2026-10-01, `docs/DECISIONS.md`) — laporan mingguan
// RINGKAS. Isi = bagian yang bisa dipotong per tanggal dari
// `pdt_fact_shop_daily`: KPI, tren harian, Tokopedia (vs minggu lalu), dan —
// Shopee — cancel rate + skor dimensi pesanan-dibuat (ambang RASIO, tidak
// perlu pro-rata). Bagian agregat (iklan, kampanye, live, video, produk,
// afiliasi, kreator, promo, chat/kesehatan, tahap, rincian kanal) SELALU
// `null`: faktanya disimpan satu slot per bulan dan tidak bisa dipotong.
// Skor TikTok mingguan tidak dihitung (kartu produk butuh GMV konten bulanan).
// ===========================================================================

export type PdtJenisPeriode = pdt.PdtJenisPeriode;

export const MSG_JENIS_PERIODE = "[jenis periode laporan harus 'bulanan' atau 'mingguan']";
export const MSG_PERIODE_MINGGUAN = '[periode mingguan harus berupa tanggal hari Senin (YYYY-MM-DD)]';

/** Validasi + normalisasi jenis periode dari query/body. Kosong ⇒ `bulanan` (perilaku lama). */
export function parseJenisPeriode(raw: unknown): PdtJenisPeriode {
  if (raw == null || raw === '') return 'bulanan';
  if (raw === 'bulanan' || raw === 'mingguan') return raw;
  throw new ValidationError(MSG_JENIS_PERIODE);
}

function validasiPeriodeMingguan(mulai: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(mulai)) throw new ValidationError(MSG_PERIODE_MINGGUAN);
  const t = Date.parse(`${mulai}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== mulai) throw new ValidationError(MSG_PERIODE_MINGGUAN);
  if (new Date(t).getUTCDay() !== 1) throw new ValidationError(MSG_PERIODE_MINGGUAN);
}

/** Senin–Minggu yang diawali `mulai`. */
export function rentangMinggu(mulai: string): PdtRentangTanggal {
  return { mulai, selesai: tz.addDaysToDate(mulai, 6) };
}

/** Rentang yang dicakup sebuah laporan — satu definisi untuk kiriman, gerbang batch, dan perakit. */
export function rentangLaporan(jenis: PdtJenisPeriode, periodeMulai: string): PdtRentangTanggal {
  return jenis === 'mingguan' ? rentangMinggu(periodeMulai) : rentangBulan(periodeMulai);
}

const SKOR_INPUT_TIKTOK_KOSONG: pdt.PdtSkorInputTiktok = {
  ads: null, live: null, video: null, kartu: null, affiliate: null, produk: null,
};

export async function rakitLaporanTiktokMingguan(
  sql: Queryable,
  clientPlatformId: number,
  periodeMulai: string,
  now: Date = new Date(),
): Promise<pdt.PdtLaporanTiktok> {
  validasiPeriodeMingguan(periodeMulai);
  const r = rentangMinggu(periodeMulai);
  const [kpi, harian, tokopedia, { versi, bench }] = await Promise.all([
    bacaKpiTiktok(sql, clientPlatformId, r),
    bacaHarian(sql, clientPlatformId, r, 'net', 'tiktok'),
    bacaTokopedia(sql, clientPlatformId, r, rentangMinggu(tz.addDaysToDate(periodeMulai, -7))),
    bacaBenchmarkAktifTiktok(sql),
  ]);
  return pdt.bangunLaporanTiktok({
    clientPlatformId, periodeAwalBulan: periodeMulai, jenisPeriode: 'mingguan', periodeSelesai: r.selesai,
    generatedAt: now.toISOString(), kpi, harian, kanal: null, iklan: null, live: null, video: null, produk: null,
    afiliasi: null, kreator: null, sesiLive: null, kampanye: null, tahap: null, tokopedia,
    skor: pdt.computeSkorTiktok(SKOR_INPUT_TIKTOK_KOSONG, bench), benchmarkVersi: versi, benchTiktok: bench,
  });
}

export async function rakitLaporanShopeeMingguan(
  sql: Queryable,
  clientPlatformId: number,
  periodeMulai: string,
  now: Date = new Date(),
): Promise<pdt.PdtLaporanShopee> {
  validasiPeriodeMingguan(periodeMulai);
  const r = rentangMinggu(periodeMulai);
  const [kpi, harian, kpiDibayar, dibuat] = await Promise.all([
    bacaKpiShopDaily(sql, clientPlatformId, r, 'siap_dikirim'),
    bacaHarian(sql, clientPlatformId, r, 'siap_dikirim', 'shopee'),
    bacaKpiShopDaily(sql, clientPlatformId, r, 'dibayar'),
    bacaPesananDibuatShopee(sql, clientPlatformId, r),
  ]);
  const layanan: pdt.PdtLaporanLayananInput = {
    chat: null, penalti: [], cancelRate: dibuat?.cancelRate ?? null, gmvPesananSelesai: kpiDibayar?.gmv ?? null,
  };
  return pdt.bangunLaporanShopee({
    clientPlatformId, periodeAwalBulan: periodeMulai, jenisPeriode: 'mingguan', periodeSelesai: r.selesai,
    generatedAt: now.toISOString(), kpi, harian, kanal: null, iklan: null, live: null, video: null, produk: null,
    afiliasi: null, kreator: null, sesiLive: null, kampanye: null, promo: null, layanan,
    skor: pdt.computeSkorShopee({ ads: null, dibuat, produk: null, live: null, kesehatan: null }),
  });
}

/**
 * Flow B langkah 1: "AM membuka laporan periode X → laporan dirender dari
 * view atas fakta". Gerbang izin `canKirimLaporan` (Flow B satu-satunya
 * predikat bernama — melihat sebelum memutuskan kirim adalah bagian dari
 * flow yang sama, bukan gerbang terpisah). Platform toko dibaca dari
 * `client_platforms.platform` (bukan parameter caller) — pola sama
 * `previewUploadBatch`/`commitUploadBatch`.
 */
export async function bacaLaporanPdt(
  sql: Sql,
  actor0: Actor,
  clientPlatformId: number,
  periodeAwalBulan: string,
  now: Date = new Date(),
  jenis: PdtJenisPeriode = 'bulanan',
): Promise<pdt.PdtLaporanTiktok | pdt.PdtLaporanShopee> {
  const actor = await withLeadTeam(sql, actor0); // PDT-LEAD-TIM-BACA
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  // PDT-SALES-BACA — membaca terbuka juga untuk Sales PIC klien (read-only).
  if (!canBacaLaporanPdt(actor, lingkupDari(row))) throw new ForbiddenError(MSG_LAPORAN_FORBIDDEN);

  const platform = platformKeVokabPdt(row.platform);
  if (!platform) {
    throw new ValidationError(`[platform toko '${row.platform}' tidak didukung PDT — Tokopedia/Lazada/Others tetap manual (PDT-22)]`);
  }

  // PDT-LAPORAN-HANG (2026-10-19) — perakitan berjalan di SATU transaksi, jadi
  // ±15 query paralelnya antre di SATU koneksi ter-reserve, bukan menyebar ke
  // seluruh pool. Lewat `db()` langsung, `Promise.all` perakit menghabiskan
  // kelima koneksi (`CDPS_PG_MAX`) dan postgres.js lalu mem-pipeline query
  // autocommit ke koneksi yang masih menunggu balasan; di pooler Supavisor mode
  // transaksi backend dilepas begitu satu pernyataan autocommit selesai, dan
  // balasan query yang menumpang hilang — request menggantung sampai batas 300
  // detik Vercel (log Supavisor: "Client socket closed while state was idle",
  // berpasangan 1:1 dengan setiap timeout). Di dalam transaksi backend tetap
  // dipegang sampai COMMIT, jadi pipelining di sana aman. `UPDATE` kuadran oleh
  // `hitungSkor*` ikut transaksi yang sama dan terbaca oleh `bacaProduk*` sesudahnya.
  return withTransaction(sql, (tx): Promise<pdt.PdtLaporanTiktok | pdt.PdtLaporanShopee> => {
    if (jenis === 'mingguan') {
      return platform === 'tiktok'
        ? rakitLaporanTiktokMingguan(tx, clientPlatformId, periodeAwalBulan, now)
        : rakitLaporanShopeeMingguan(tx, clientPlatformId, periodeAwalBulan, now);
    }
    return platform === 'tiktok'
      ? rakitLaporanTiktok(tx, clientPlatformId, periodeAwalBulan, now)
      : rakitLaporanShopee(tx, clientPlatformId, periodeAwalBulan, now);
  });
}

type PdtJsonParam = Parameters<TransactionSql['json']>[0];

/** Label status batch sama persis dengan layar Riwayat Batch (`/account/pdt/upload`). */
const LABEL_STATUS_BATCH: Readonly<Record<string, string>> = {
  parsing: 'Diproses (menunggu berkas lengkap)',
  identitas_belum_terikat: 'Menunggu Konfirmasi Identitas',
  ditolak: 'Ditolak',
};

export const msgKirimBatchBelumTerverifikasi = (status: string): string =>
  `[laporan belum bisa dikirim — batch data toko periode ini berstatus "${LABEL_STATUS_BATCH[status] ?? status}"; ` +
  'perbaiki berkas dan unggah ulang sampai Terverifikasi]';

/**
 * PDT-KIRIM-BATCH-VERIFIED (pemilik, 2026-10-01: "Laporan bisa dikirim walau
 * batch Ditolak"). Fakta ditulis `tulisFaktaModulTerparse` bahkan untuk batch
 * yang akhirnya `ditolak` karena rekonsiliasi (identitas dicek lebih dulu), jadi
 * angka batch yang ditolak IKUT muncul di laporan. Gerbangnya: batch TERBARU
 * yang beririsan dengan bulan itu (selain `digantikan`, yang memang sudah
 * diganti batch verified lain) harus `verified`. Batch terbaru = yang angkanya
 * sedang ada di tabel fakta (tulis ulang per toko+periode+sumber), jadi batch
 * verified LAMA tidak menolong bila unggahan sesudahnya ditolak.
 *
 * Nol batch sama sekali TIDAK diblokir di sini — perilaku lama dipertahankan
 * (laporan kosong + bagian "Kelengkapan Data" internal yang menyebutnya).
 *
 * Laporan BULANAN mengabaikan batch mingguan yang tidak menyumbang satu pun
 * fakta harian ke bulan itu (2026-12-22): batch 30 Nov–6 Des yang gagal diparse
 * dulu mengunci laporan November yang batch bulanannya sudah Terverifikasi,
 * padahal nol angkanya ada di sana. Batch mingguan yang fakta hariannya MEMANG
 * masuk bulan itu tetap menentukan. Bila hanya batch mingguan semacam itu yang
 * ada, yang terbaru tetap dipakai — bulan tanpa data sah tidak jadi terbuka.
 * Cermin FE: `batchPenentuKirim` (`web-internal/src/lib/pdt.ts`).
 */
async function requireBatchTerverifikasiUntukKirim(
  sql: Queryable, clientPlatformId: number, rentang: PdtRentangTanggal, jenis: PdtJenisPeriode,
): Promise<void> {
  const kandidat = await sql<{ status: string; periode_mulai: string; periode_selesai: string; punya_fakta_harian: boolean }[]>`
    select b.status,
           to_char(b.periode_mulai, 'YYYY-MM-DD') as periode_mulai,
           to_char(b.periode_selesai, 'YYYY-MM-DD') as periode_selesai,
           exists (select 1 from pdt_fact_shop_daily f
                    where f.client_platform_id = b.client_platform_id and f.batch_id = b.id
                      and f.tanggal between ${rentang.mulai}::date and ${rentang.selesai}::date) as punya_fakta_harian
      from pdt_upload_batch b
     where b.client_platform_id = ${clientPlatformId}
       and b.status <> 'digantikan'
       and b.periode_mulai <= ${rentang.selesai}::date
       and b.periode_selesai >= ${rentang.mulai}::date
     order by b.dibuat_pada desc, b.id desc`;
  const penentu = kandidat.find(
    (b) => jenis !== 'bulanan' || b.punya_fakta_harian || !batchHanyaFaktaHarian(b.periode_mulai, b.periode_selesai),
  ) ?? kandidat[0];
  if (penentu && penentu.status !== 'verified') {
    throw new ValidationError(msgKirimBatchBelumTerverifikasi(penentu.status));
  }
}

/** Baris `pdt_laporan_kiriman` yang baru ditulis, plus laporan yang dibekukan ke dalamnya. */
export interface PdtLaporanKirimanHasil {
  id: number;
  clientPlatformId: number;
  /** PDT-MINGGUAN — kiriman lama (sebelum kolom ada) bernilai `bulanan` lewat default kolom. */
  jenisPeriode: PdtJenisPeriode;
  periodeMulai: string;
  periodeSelesai: string;
  parserVersi: number;
  /** Rule 23 — versi `pdt_benchmark` dipakai saat pengiriman. `null` untuk Shopee: mesin skornya memakai ambang hardcode, nol `pdt_benchmark` dibaca (lihat migrasi `20261031010000`). */
  benchmarkVersi: number | null;
  dikirimPada: string;
  dikirimOleh: string;
  /** Flow B langkah 5 — id kiriman SEBELUMNYA untuk toko+periode yang sama, kalau ini kiriman ulang/revisi. `null` = kiriman pertama. */
  menggantikanKirimanId: number | null;
  laporan: pdt.PdtLaporanTiktok | pdt.PdtLaporanShopee;
}

/**
 * deepLinkLaporanPdt — tautan notifikasi `pdt.laporan.siap_terbit` ke halaman
 * Laporan PDT, membuka toko+periode kiriman itu. `nama` (nama toko klien) hanya
 * untuk ditampilkan inbox; dibuang bila tautan melewati `notifications.deep_link`
 * varchar(255) — `klien`/`platform`/`jenis`/`periode` sudah cukup untuk membuka laporan.
 */
export function deepLinkLaporanPdt(
  clientId: string,
  clientPlatformId: number,
  jenis: PdtJenisPeriode,
  periodeMulai: string,
  namaKlien: string,
): string {
  const q = new URLSearchParams({ klien: clientId, platform: String(clientPlatformId), jenis, periode: periodeMulai });
  const tanpaNama = `/account/pdt/laporan?${q.toString()}`;
  q.set('nama', namaKlien);
  const lengkap = `/account/pdt/laporan?${q.toString()}`;
  return lengkap.length <= 255 ? lengkap : tanpaNama;
}

/**
 * Flow B langkah 4: "AM menekan Kirim ke klien ⇒ snapshot beku ditulis ke
 * `pdt_laporan_kiriman`" (Rule 22). Menghitung ULANG laporan lewat
 * `bacaLaporanPdt` (gerbang `canKirimLaporan` + pemilihan platform sudah
 * ditegakkan di sana — nol duplikasi) lalu membekukan HASIL PERSIS itu ke
 * `payload` (bentuk domain camelCase — konversi ke wire adalah tugas
 * pembaca, `packages/domain` tidak boleh bergantung pada `apps/api`).
 *
 * Setiap panggilan menulis baris BARU (tabel append-only, `_frozen()`
 * memblokir UPDATE) — memanggil ini dua kali untuk toko+periode yang sama
 * adalah kirim-ulang/revisi (Flow B langkah 5, Rule 23 "nol permintaan
 * upload ulang ke AM"), BUKAN idempotensi: baris kedua `menggantikan_kiriman_id`
 * menunjuk baris pertama secara otomatis (kiriman TERAKHIR untuk toko+periode
 * yang sama, urut `dikirim_pada`).
 *
 * `benchmarkVersi` NULL untuk Shopee (keputusan pemilik via `AskUserQuestion`,
 * migrasi `20261031010000` — lihat docblock migrasi untuk penjelasan lengkap
 * + opsi yang ditolak): `pdt.PdtLaporanShopee` tidak punya field itu sama
 * sekali, cermin `rakitLaporanShopee`/`hitungSkorShopee` yang tidak pernah
 * membaca `pdt_benchmark` untuk Shopee.
 *
 * Rule 24 (pencabutan ⇒ hitung ulang `total_sales`/Health Score/baseline Ads)
 * SENGAJA di luar cakupan fungsi ini — itu operasi TERPISAH ("cabut", bukan
 * "kirim"), belum ada mekanismenya sama sekali (`pdt_laporan_kiriman` nol
 * kolom status, Flow B tidak menyebutnya), dicatat di `PDT_BACKLOG.md` §2
 * sebagai tiket sendiri.
 *
 * `insightDraft` (G2-01-INSIGHT-EDIT, opsional) — AM menyunting narasi
 * "insight" di layar pratinjau sebelum menekan Kirim; kalau diisi,
 * `pdt.normalizePdtInsightDraft` (`@cdps/core`) memvalidasi + menggantikan
 * `laporan.insight` mesin SEBELUM dibekukan. `PdtInsightDraftError`
 * diterjemahkan ke `ValidationError` (pesan BI `[...]` sama persis) supaya
 * `apps/api` tidak perlu tahu error itu lahir di core, bukan domain — pola
 * sama semua gerbang validasi lain di modul ini. Diabaikan (`undefined`) ⇒
 * insight mesin apa adanya, perilaku SAMA sebelum parameter ini ada.
 */
export async function kirimLaporanPdt(
  sql: Sql,
  actor: Actor,
  clientPlatformId: number,
  periodeAwalBulan: string,
  now: Date = new Date(),
  insightDraft?: pdt.PdtInsightDraft,
  jenis: PdtJenisPeriode = 'bulanan',
): Promise<PdtLaporanKirimanHasil> {
  // Gerbang TULIS eksplisit — `bacaLaporanPdt` di bawah hanya menegakkan
  // gerbang BACA (`canBacaLaporanPdt`), yang sejak PDT-SALES-BACA juga
  // meloloskan Sales PIC. Kirim (membekukan snapshot) tetap `canKirimLaporan`.
  const cpGerbang = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  if (!canKirimLaporan(actor, lingkupDari(cpGerbang))) throw new ForbiddenError(MSG_LAPORAN_FORBIDDEN);
  const laporan = await bacaLaporanPdt(sql, actor, clientPlatformId, periodeAwalBulan, now, jenis);
  const rentang = rentangLaporan(jenis, periodeAwalBulan);
  await requireBatchTerverifikasiUntukKirim(sql, clientPlatformId, rentang, jenis);
  if (insightDraft !== undefined) {
    try {
      laporan.insight = pdt.normalizePdtInsightDraft(insightDraft);
    } catch (err) {
      if (err instanceof pdt.PdtInsightDraftError) throw new ValidationError(err.message);
      throw err;
    }
  }
  const benchmarkVersi = laporan.platform === 'tiktok' ? laporan.benchmarkVersi : null;

  return withTransaction(sql, async (tx) => {
    const [prev] = await tx<{ id: number; status_publikasi: string | null }[]>`
      select k.id, pub.status as status_publikasi
        from pdt_laporan_kiriman k
        left join pdt_laporan_publikasi pub on pub.kiriman_id = k.id
       where k.client_platform_id = ${clientPlatformId}
         and k.jenis_periode = ${jenis}
         and k.periode_mulai = ${periodeAwalBulan}::date
       order by k.dikirim_pada desc
       limit 1`;

    // PDT-ADS-BANTU-AM: kiriman baru untuk periode yang SEDANG `[Terbit]` membuat
    // periode itu hilang dari portal sampai diterbitkan ulang (`client-portal.ts`
    // `listReports`, aturan "kiriman terbaru saja"). Itu sama dengan mencabut, jadi
    // hanya yang boleh Terbitkan/Cabut yang boleh melakukannya — divisi Ads tidak.
    if (prev?.status_publikasi === PDT_LAPORAN_STATES.terbit) {
      const cp = await loadClientPlatformUntukPdt(tx, clientPlatformId);
      if (!canTerbitkanLaporan(actor, cp.assigned_am_id)) throw new ForbiddenError(MSG_KIRIM_ULANG_TERBIT);
    }

    const [row] = await tx<{
      id: number;
      jenis_periode: PdtJenisPeriode;
      periode_mulai: string;
      periode_selesai: string;
      parser_versi: number;
      benchmark_versi: number | null;
      dikirim_pada: string;
      dikirim_oleh: string;
      menggantikan_kiriman_id: number | null;
    }[]>`
      insert into pdt_laporan_kiriman
        (client_platform_id, jenis_periode, periode_mulai, periode_selesai, payload, parser_versi, benchmark_versi,
         dikirim_pada, dikirim_oleh, menggantikan_kiriman_id)
      values
        (${clientPlatformId}, ${jenis}, ${rentang.mulai}::date, ${rentang.selesai}::date,
         ${tx.json(laporan as unknown as PdtJsonParam)}, ${pdt.PDT_PARSER_VERSI}, ${benchmarkVersi},
         ${now.toISOString()}, ${actor.employeeId}, ${prev?.id ?? null})
      returning id, jenis_periode, periode_mulai::text, periode_selesai::text, parser_versi, benchmark_versi,
                dikirim_pada::text, dikirim_oleh, menggantikan_kiriman_id`;

    // G1-10-RETENSI-RECOMPUTE — Rule 45 baris ketiga: paket ZIP yang menopang laporan yang
    // SUDAH DIKIRIM ke klien diperpanjang retensinya +12 bulan sejak pengiriman, tidak pernah
    // diperpendek. Pola SAMA `productexchange-m3.ts` PX-M3-08 ("SKU di katalog PX" — pemicu
    // KEEMPAT Rule 45, sudah tertutup): perpanjangan ditulis LANGSUNG oleh domain yang memicunya
    // (di sini) saat kejadian terjadi, BUKAN oleh `planPdtPurgeTick` (yang hanya membaca kolom
    // ini apa adanya). Beda dari PX-M3-08 (yang punya `batch_ids` eksplisit dari `px_sku_volume`):
    // `pdt_fact_*` tidak menyimpan daftar batch sumber per laporan, jadi batch yang "menopang"
    // dipilih lewat overlap rentang tanggal `client_platform_id` yang sama dengan periode laporan
    // (`periode_mulai`/`periode_selesai` KIRIMAN, bukan batch) — TANPA memfilter `status`: baris
    // fakta ditulis `tulisFaktaModulTerparse` bahkan untuk batch yang akhirnya `ditolak` karena
    // rekonsiliasi (identitas tetap dicek lebih dulu), jadi status batch TIDAK bisa dipakai untuk
    // menyingkirkan kandidat — semangat sama Rule 48 ("tidak bisa membuktikan ⇒ tidak boleh
    // menghapus"). `legal_hold` dikecualikan (sudah tidak pernah dipurge, memperpanjang kolomnya
    // tidak berguna).
    await tx`
      update pdt_upload_batch
         set retensi_sampai = greatest(retensi_sampai, ${tz.addMonthsToDate(tz.dateString(now), 12)}::date),
             retensi_alasan = 'laporan_terkirim'
       where client_platform_id = ${clientPlatformId}
         and legal_hold = false
         and periode_mulai <= ${row.periode_selesai}::date
         and periode_selesai >= ${row.periode_mulai}::date`;

    await executors(tx).audit.insertAudit({
      entityType: 'pdt_laporan_kiriman',
      entityId: String(row.id),
      actorEmployeeId: actor.employeeId,
      action: 'pdt_laporan_dikirim',
      beforeJson: null,
      afterJson: {
        client_platform_id: clientPlatformId,
        jenis_periode: row.jenis_periode,
        periode_mulai: row.periode_mulai,
        periode_selesai: row.periode_selesai,
        parser_versi: row.parser_versi,
        benchmark_versi: row.benchmark_versi,
        menggantikan_kiriman_id: row.menggantikan_kiriman_id,
      },
      createdBy: actor.employeeId,
    });

    // P7 (katalog v22): kiriman lahir `[Draf]` — beri tahu dua pihak yang boleh
    // Terbitkan (`canTerbitkanLaporan`): AM pemilik (explicit) + lead Account
    // (resolver). `notify_emit` mengecualikan aktor dan men-dedup penerima.
    const [klien] = await tx<{ client_id: string; toko: string; assigned_am_id: string | null }[]>`
      select c.id as client_id, c.toko, c.assigned_am_id
        from client_platforms cp
        join clients c on c.id = cp.client_id
       where cp.id = ${clientPlatformId}`;
    await notification.emit(executors(tx).notify, {
      event: notification.EVENTS.PdtLaporanSiapTerbit,
      entityType: 'pdt_laporan_kiriman',
      entityId: String(row.id),
      actor: actor.employeeId,
      division: ACCOUNT_DIVISION,
      explicitRecipients: klien.assigned_am_id ? [klien.assigned_am_id] : [],
      deepLink: deepLinkLaporanPdt(klien.client_id, clientPlatformId, row.jenis_periode, row.periode_mulai, klien.toko),
    });

    return {
      id: row.id,
      clientPlatformId,
      jenisPeriode: row.jenis_periode,
      periodeMulai: row.periode_mulai,
      periodeSelesai: row.periode_selesai,
      parserVersi: row.parser_versi,
      benchmarkVersi: row.benchmark_versi,
      dikirimPada: row.dikirim_pada,
      dikirimOleh: row.dikirim_oleh,
      menggantikanKirimanId: row.menggantikan_kiriman_id,
      laporan,
    };
  });
}

/** Satu baris riwayat kiriman — bentuk sama `PdtLaporanKirimanHasil` MINUS `laporan` (payload beku, sengaja tidak diikutkan daftar — lihat docblock `riwayatKirimanPdt`). */
export type PdtKirimanRingkas = Omit<PdtLaporanKirimanHasil, 'laporan'>;

/**
 * riwayatKirimanPdt — seluruh baris `pdt_laporan_kiriman` satu toko klien,
 * terbaru dulu (preseden `showcase.riwayatIzin`: ledger append-only, scope
 * baca sama dengan gerbang tulisnya). Dipakai halaman laporan untuk tahu
 * toko+periode yang sedang dilihat SUDAH pernah dikirim (label tombol
 * "Kirim Ulang" vs "Kirim ke Klien", Flow B langkah 5) — dicatat sebagai
 * kekurangan sengaja di sesi "Kirim ke klien" (`PDT_BACKLOG.md` §2,
 * `docs/DECISIONS.md` 2026-09-16), sekarang ditutup.
 *
 * `payload` (snapshot laporan beku) SENGAJA TIDAK diikutkan di sini — daftar
 * ini menjawab "kapan/oleh siapa/revisi dari yang mana", bukan "seperti apa
 * isinya persis" (JSONB itu bisa besar dan tidak dibutuhkan tampilan daftar).
 * Melihat isi snapshot yang sudah dibekukan adalah kebutuhan TERPISAH — belum
 * ada endpoint/fungsi untuk itu, di luar cakupan di sini.
 */
export async function riwayatKirimanPdt(sql: Sql, actor0: Actor, clientPlatformId: number): Promise<PdtKirimanRingkas[]> {
  const actor = await withLeadTeam(sql, actor0); // PDT-LEAD-TIM-BACA
  const row = await loadClientPlatformUntukPdt(sql, clientPlatformId);
  if (!canBacaLaporanPdt(actor, lingkupDari(row))) throw new ForbiddenError(MSG_LAPORAN_FORBIDDEN);

  const rows = await sql<{
    id: number;
    jenis_periode: PdtJenisPeriode;
    periode_mulai: string;
    periode_selesai: string;
    parser_versi: number;
    benchmark_versi: number | null;
    dikirim_pada: string;
    dikirim_oleh: string;
    menggantikan_kiriman_id: number | null;
  }[]>`
    select id, jenis_periode, periode_mulai::text, periode_selesai::text, parser_versi, benchmark_versi,
           dikirim_pada::text, dikirim_oleh, menggantikan_kiriman_id
      from pdt_laporan_kiriman
     where client_platform_id = ${clientPlatformId}
     order by dikirim_pada desc, id desc`;

  return rows.map((r) => ({
    id: r.id,
    clientPlatformId,
    jenisPeriode: r.jenis_periode,
    periodeMulai: r.periode_mulai,
    periodeSelesai: r.periode_selesai,
    parserVersi: r.parser_versi,
    benchmarkVersi: r.benchmark_versi,
    dikirimPada: r.dikirim_pada,
    dikirimOleh: r.dikirim_oleh,
    menggantikanKirimanId: r.menggantikan_kiriman_id,
  }));
}

/** M20 §6 — string persis, dipakai ulang dari M14 (`report.ts`), bukan diparafrase. */
export const MSG_KIRIMAN_NOT_FOUND = '[laporan tidak ditemukan]';
/** PDT-ADS-BANTU-AM — kirim ulang periode yang sedang tayang di portal = mencabutnya; hanya AM/Lead Account/Director. */
export const MSG_KIRIM_ULANG_TERBIT =
  '[laporan periode ini sedang terbit di portal klien — kirim ulang hanya oleh AM pemilik klien atau Lead Account]';
/** M20 §6 — string persis, dipakai ulang dari M14 (`report.ts`), bukan diparafrase. */
export const MSG_LAPORAN_FORBIDDEN = '[anda tidak memiliki akses ke data ini]';

/** Satu kiriman beku, siap dirender (B-03). */
export interface PdtKirimanUntukRender {
  id: number;
  clientPlatformId: number;
  laporan: pdt.PdtLaporanTiktok | pdt.PdtLaporanShopee;
}

/**
 * bacaKirimanLaporanPdt — snapshot BEKU satu kiriman by id (M20 B-03, dasar
 * rute render HTML dua mode). `riwayatKirimanPdt` di atas sengaja TIDAK
 * mengikutkan `payload` (daftar menjawab "kapan/oleh siapa", bukan "isinya
 * persis") — inilah fungsi "kebutuhan terpisah" yang disebut docblock itu.
 *
 * Permission: `canKirimLaporan` (AM pemilik toko/Lead divisi Account/
 * Director) DITAMBAH OD read-only (PRD M20 §5 "Baca render `internal`" —
 * OD hanya baca, tidak pernah kirim/cabut). Ini jalur AM (`web-internal`):
 * mode `klien` di sini dibaca dengan gerbang YANG SAMA dengan `internal`
 * (AM boleh mengintip pratinjau klien). Pembatasan mode `klien` yang
 * SESUNGGUHNYA — klien hanya boleh baca laporan TOKONYA SENDIRI — hidup di
 * jalur portal terpisah (R10, Gelombang D), bukan di sini.
 */
export async function bacaKirimanLaporanPdt(sql: Sql, actor0: Actor, kirimanId: number): Promise<PdtKirimanUntukRender> {
  const actor = await withLeadTeam(sql, actor0); // PDT-LEAD-TIM-BACA
  const [row] = await sql<{ id: number; client_platform_id: number; payload: unknown }[]>`
    select id, client_platform_id, payload
      from pdt_laporan_kiriman
     where id = ${kirimanId}`;
  if (!row) throw new NotFoundError(MSG_KIRIMAN_NOT_FOUND);

  const cp = await loadClientPlatformUntukPdt(sql, row.client_platform_id);
  if (!canBacaLaporanPdt(actor, lingkupDari(cp)) && !actor.role.od) {
    throw new ForbiddenError(MSG_LAPORAN_FORBIDDEN);
  }

  return {
    id: row.id,
    clientPlatformId: row.client_platform_id,
    laporan: row.payload as pdt.PdtLaporanTiktok | pdt.PdtLaporanShopee,
  };
}

// ===========================================================================
// M20 Gelombang C (C-02) — revisi insight + publikasi (PRD R3-R5). Dua objek
// TERPISAH dari `pdt_laporan_kiriman` (yang tetap beku total, R5): revisi
// narasi (`pdt_laporan_insight`, append-only) dan status publikasi
// (`pdt_laporan_publikasi`, satu baris per kiriman, status EKSKLUSIF lewat
// `sm_transition` mesin `pdt_laporan`). Menggantikan keputusan 2026-09-16
// yang menolak desain ini untuk G2-01-INSIGHT-EDIT — lihat `DECISIONS.md`
// 2026-09-22 "M20-INSIGHT-REVISI-GANTI-2026-09-16" untuk alasan lengkap.
//
// `kirimLaporanPdt(insightDraft)` (G2-01-INSIGHT-EDIT, di atas) TETAP HIDUP —
// itu jalur mengisi narasi MESIN revisi 0 di saat kirim. Verba-verba di bawah
// ini adalah jalur BARU: menyunting narasi SETELAH kiriman beku (PDT Rule 23,
// nol permintaan upload ulang), yang jalur lama tidak bisa menjawab.
// ===========================================================================

export const MSG_SUDAH_TERBIT = '[laporan sudah diterbitkan — cabut dulu sebelum menerbitkan ulang]';
export const MSG_BELUM_TERBIT = '[laporan belum diterbitkan]';
export const MSG_TAK_ADA_REVISI = '[tidak ada revisi insight baru untuk diterbitkan]';
export const MSG_ALASAN_CABUT_WAJIB = '[alasan pencabutan wajib diisi]';
export const MSG_INSIGHT_NOT_FOUND = '[insight laporan tidak ditemukan]';
/** M20 §6 — sama pesan `MSG_LAPORAN_FORBIDDEN`, konstanta terpisah karena PRD §6 mendaftarnya sebagai baris sendiri. */
export const MSG_FORBIDDEN = MSG_LAPORAN_FORBIDDEN;

const PDT_LAPORAN_MACHINE = 'pdt_laporan';
const PDT_LAPORAN_STATES = { draf: '[Draf]', terbit: '[Terbit]', dicabut: '[Dicabut]' } as const;

/** Satu revisi narasi (`pdt_laporan_insight`) — bentuk domain camelCase. */
export interface PdtLaporanInsightRow {
  kirimanId: number;
  revisi: number;
  sumber: 'mesin' | 'am';
  ringkasan: string;
  poin: string[];
  rekomendasiTinggi: pdt.PdtLaporanRekomendasi[];
  rekomendasiSedang: pdt.PdtLaporanRekomendasi[];
  outlook: string;
  indikator: { nama: string; target: string }[];
  tahapNarasi: string | null;
  ditulisOleh: string;
  ditulisPada: string;
}

/** Status publikasi (`pdt_laporan_publikasi`) — satu baris per kiriman. */
export interface PdtLaporanPublikasiRow {
  kirimanId: number;
  status: '[Draf]' | '[Terbit]' | '[Dicabut]';
  insightRevisi: number;
  diterbitkanPada: string | null;
  diterbitkanOleh: string | null;
  alasanCabut: string | null;
}

interface InsightDbRow {
  kiriman_id: number;
  revisi: number;
  sumber: 'mesin' | 'am';
  ringkasan: string;
  poin: unknown;
  rekomendasi_tinggi: unknown;
  rekomendasi_sedang: unknown;
  outlook: string;
  indikator: unknown;
  tahap_narasi: string | null;
  ditulis_oleh: string;
  ditulis_pada: string;
}

function insightRowFromDb(r: InsightDbRow): PdtLaporanInsightRow {
  return {
    kirimanId: r.kiriman_id,
    revisi: r.revisi,
    sumber: r.sumber,
    ringkasan: r.ringkasan,
    poin: r.poin as string[],
    rekomendasiTinggi: r.rekomendasi_tinggi as pdt.PdtLaporanRekomendasi[],
    rekomendasiSedang: r.rekomendasi_sedang as pdt.PdtLaporanRekomendasi[],
    outlook: r.outlook,
    indikator: r.indikator as { nama: string; target: string }[],
    tahapNarasi: r.tahap_narasi,
    ditulisOleh: r.ditulis_oleh,
    ditulisPada: r.ditulis_pada,
  };
}

interface PublikasiDbRow {
  kiriman_id: number;
  status: '[Draf]' | '[Terbit]' | '[Dicabut]';
  insight_revisi: number;
  diterbitkan_pada: string | null;
  diterbitkan_oleh: string | null;
  alasan_cabut: string | null;
}

function publikasiRowFromDb(r: PublikasiDbRow): PdtLaporanPublikasiRow {
  return {
    kirimanId: r.kiriman_id,
    status: r.status,
    insightRevisi: r.insight_revisi,
    diterbitkanPada: r.diterbitkan_pada,
    diterbitkanOleh: r.diterbitkan_oleh,
    alasanCabut: r.alasan_cabut,
  };
}

/**
 * ensureInsightSeed — idempotent: menjamin revisi 0 (mesin, dari
 * `payload.insight` kiriman beku) dan baris `pdt_laporan_publikasi` `[Draf]`
 * ada untuk `kirimanId`, TANPA menyentuh `kirimLaporanPdt` yang sudah ship
 * (kiriman lama, dikirim sebelum Gelombang C, belum pernah punya baris ini).
 * `ON CONFLICT DO NOTHING` + unique constraint membuatnya aman dipanggil
 * bersamaan. HARUS dipanggil di dalam transaksi PEMANGGIL, sebelum baris
 * publikasi dikunci `FOR UPDATE`.
 */
async function ensureInsightSeed(tx: TransactionSql, kirimanId: number): Promise<void> {
  const [kiriman] = await tx<{ payload: { insight?: pdt.PdtLaporanInsight }; dikirim_oleh: string }[]>`
    select payload, dikirim_oleh from pdt_laporan_kiriman where id = ${kirimanId}`;
  if (!kiriman) throw new NotFoundError(MSG_KIRIMAN_NOT_FOUND);
  const insight = kiriman.payload.insight;

  // `ditulis_oleh` ber-FK ke employees — revisi 0 (mesin) tidak punya "penulis"
  // manusia, jadi dipakai `dikirim_oleh` KIRIMAN (aktor yang menekan Kirim dan
  // membekukan narasi mesin ini ke payload), bukan literal 'SYSTEM' (yang tidak
  // pernah ada sebagai baris `employees`, beda dari kolom `created_by` generik
  // yang tidak ber-FK di tabel lain).
  await tx`
    insert into pdt_laporan_insight
      (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
    values
      (${kirimanId}, 0, 'mesin', ${insight?.ringkasan ?? ''},
       ${tx.json((insight?.poin ?? []) as unknown as PdtJsonParam)},
       ${tx.json((insight?.rekomendasiTinggi ?? []) as unknown as PdtJsonParam)},
       ${tx.json((insight?.rekomendasiSedang ?? []) as unknown as PdtJsonParam)},
       ${insight?.outlook ?? ''},
       ${tx.json((insight?.indikator ?? []) as unknown as PdtJsonParam)},
       null, ${kiriman.dikirim_oleh})
    on conflict (kiriman_id, revisi) do nothing`;

  await tx`
    insert into pdt_laporan_publikasi (kiriman_id, status, insight_revisi)
    values (${kirimanId}, ${PDT_LAPORAN_STATES.draf}, 0)
    on conflict (kiriman_id) do nothing`;
}

async function loadKirimanScope(
  sql: Queryable, kirimanId: number,
): Promise<{
  clientPlatformId: number; clientId: string; platform: string; periodeMulai: string; jenisPeriode: PdtJenisPeriode; lingkup: PdtLingkupKlien;
}> {
  const [row] = await sql<{ client_platform_id: number; periode_mulai: string; jenis_periode: PdtJenisPeriode }[]>`
    select client_platform_id, periode_mulai::text as periode_mulai, jenis_periode
      from pdt_laporan_kiriman where id = ${kirimanId}`;
  if (!row) throw new NotFoundError(MSG_KIRIMAN_NOT_FOUND);
  const cp = await loadClientPlatformUntukPdt(sql, row.client_platform_id);
  return {
    clientPlatformId: row.client_platform_id, clientId: cp.client_id, platform: cp.platform,
    periodeMulai: row.periode_mulai, jenisPeriode: row.jenis_periode, lingkup: lingkupDari(cp),
  };
}

async function requireCanTulisInsight(sql: Queryable, actor: Actor, kirimanId: number): Promise<void> {
  const { lingkup } = await loadKirimanScope(sql, kirimanId);
  if (!canKirimLaporan(actor, lingkup)) throw new ForbiddenError(MSG_FORBIDDEN);
}

/** Terbitkan / Terbitkan Ulang / Cabut — gerbang lebih sempit dari menyunting (PDT-ADS-BANTU-AM). */
async function requireCanTerbitkan(sql: Queryable, actor: Actor, kirimanId: number): Promise<void> {
  const { lingkup } = await loadKirimanScope(sql, kirimanId);
  if (!canTerbitkanLaporan(actor, lingkup.ownerAm)) throw new ForbiddenError(MSG_FORBIDDEN);
}

/** Gabungan state yang dibutuhkan editor FE (C-04) sekaligus: revisi terbaru + status publikasi. */
export interface PdtInsightState {
  kirimanId: number;
  terbaru: PdtLaporanInsightRow;
  publikasi: PdtLaporanPublikasiRow;
  /**
   * Boleh-tidaknya PEMBACA ini Terbitkan/Cabut (`canTerbitkanLaporan`). Dihitung
   * server supaya editor tidak menampilkan tombol yang pasti 403 — divisi Ads
   * boleh menyunting tapi tidak menerbitkan (PDT-ADS-BANTU-AM).
   */
  bolehTerbitkan: boolean;
}

/**
 * bacaInsightKiriman — revisi TERBARU + status publikasi (C-04 layar editor).
 * Permission sama `bacaKirimanLaporanPdt`: `canKirimLaporan` DITAMBAH OD
 * read-only. Lazy-seed (revisi 0 + publikasi `[Draf]`) kalau kiriman ini
 * belum pernah disentuh Gelombang C — jadi berlaku untuk kiriman LAMA sekalipun.
 */
export async function bacaInsightKiriman(sql: Sql, actor0: Actor, kirimanId: number): Promise<PdtInsightState> {
  const actor = await withLeadTeam(sql, actor0); // PDT-LEAD-TIM-BACA
  const { lingkup } = await loadKirimanScope(sql, kirimanId);
  if (!canBacaLaporanPdt(actor, lingkup) && !actor.role.od) throw new ForbiddenError(MSG_FORBIDDEN);
  const bolehTerbitkan = canTerbitkanLaporan(actor, lingkup.ownerAm);

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    const [terbaru] = await tx<InsightDbRow[]>`
      select * from pdt_laporan_insight where kiriman_id = ${kirimanId} order by revisi desc limit 1`;
    const [publikasi] = await tx<PublikasiDbRow[]>`
      select * from pdt_laporan_publikasi where kiriman_id = ${kirimanId}`;
    return { kirimanId, terbaru: insightRowFromDb(terbaru), publikasi: publikasiRowFromDb(publikasi), bolehTerbitkan };
  });
}

/** Bentuk wire/UI draf suntingan C-04 — field longgar tipenya, gerbangnya fungsi ini (pola sama `PdtInsightDraft`). */
export interface PdtInsightEditDraft {
  ringkasan?: unknown;
  poin?: unknown;
  rekomendasi_tinggi?: unknown;
  rekomendasi_sedang?: unknown;
  outlook?: unknown;
  indikator?: unknown;
  tahap_narasi?: unknown;
}

const MSG_TAHAP_NARASI_MARKUP =
  '[teks narasi tahap tidak boleh memuat tag HTML seperti <b> atau <script> — tanda pembanding < dan > boleh dipakai]';
const TAHAP_NARASI_MAX = pdt.PDT_INSIGHT_MAX.outlook;

/**
 * Cocok `<tag`, `</tag`, `<!--`/`<!DOCTYPE`, `<?xml` — bukan bare `<`/`>` polos.
 * Sama alasan+pola `TAG_LIKE` di `pdt/insight-edit.ts`/`report/insight-edit.ts`
 * (`docs/DECISIONS.md` 2026-09-25 "PDT-INSIGHT-BANDING-VS-TAG") — disalin di
 * sini karena `tahap_narasi` divalidasi terpisah (bidang KETUJUH, khusus C-02).
 */
const TAG_LIKE = /<\/?[a-zA-Z!?]/;

function normTahapNarasi(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return null;
  if (TAG_LIKE.test(s)) throw new pdt.PdtInsightDraftError(MSG_TAHAP_NARASI_MARKUP);
  if (s.length > TAHAP_NARASI_MAX) throw new pdt.PdtInsightDraftError(pdt.msgPdtInsightTerlaluPanjang('narasi tahap', TAHAP_NARASI_MAX));
  return s;
}

/**
 * simpanInsightKiriman — AM menyunting narasi SETELAH kirim (R3): menulis
 * revisi BARU (append-only), `sumber='am'`. Enam bidang bersama
 * `normalizePdtInsightDraft` yang SUDAH ada (`pdt/insight-edit.ts`,
 * G2-01-INSIGHT-EDIT — nol duplikasi validasi); `tahap_narasi` (bidang
 * KETUJUH, khusus C-02, tidak ada di jalur pra-kirim) divalidasi di sini.
 * TIDAK menyentuh `pdt_laporan_publikasi` — menyimpan aman, hanya
 * Terbitkan/Terbitkan Ulang yang memindahkan apa yang klien lihat (R4).
 */
export async function simpanInsightKiriman(sql: Sql, actor: Actor, kirimanId: number, draft: PdtInsightEditDraft): Promise<PdtLaporanInsightRow> {
  await requireCanTulisInsight(sql, actor, kirimanId);

  let isi: pdt.PdtLaporanInsight;
  let tahapNarasi: string | null;
  try {
    isi = pdt.normalizePdtInsightDraft(draft);
    tahapNarasi = normTahapNarasi(draft.tahap_narasi);
  } catch (err) {
    if (err instanceof pdt.PdtInsightDraftError) throw new ValidationError(err.message);
    throw err;
  }

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    // Postgres menolak FOR UPDATE bersama fungsi agregat (MAX) — kunci baris kiriman
    // sebagai titik serialisasi (semua penulis insight kiriman yang sama berebut kunci
    // yang SAMA), baru hitung revisi berikutnya.
    await tx`select id from pdt_laporan_kiriman where id = ${kirimanId} for update`;
    const [{ next }] = await tx<{ next: number }[]>`
      select coalesce(max(revisi), 0) + 1 as next from pdt_laporan_insight where kiriman_id = ${kirimanId}`;

    const [row] = await tx<InsightDbRow[]>`
      insert into pdt_laporan_insight
        (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
      values
        (${kirimanId}, ${next}, 'am', ${isi.ringkasan},
         ${tx.json(isi.poin as unknown as PdtJsonParam)},
         ${tx.json(isi.rekomendasiTinggi as unknown as PdtJsonParam)},
         ${tx.json(isi.rekomendasiSedang as unknown as PdtJsonParam)},
         ${isi.outlook}, ${tx.json(isi.indikator as unknown as PdtJsonParam)}, ${tahapNarasi}, ${actor.employeeId})
      returning *`;

    await executors(tx).audit.insertAudit({
      entityType: 'pdt_laporan_insight',
      entityId: `${kirimanId}:${next}`,
      actorEmployeeId: actor.employeeId,
      action: 'pdt_insight_disunting',
      beforeJson: null,
      afterJson: { kiriman_id: kirimanId, revisi: next, sumber: 'am' },
      createdBy: actor.employeeId,
    });

    return insightRowFromDb(row);
  });
}

/**
 * resetInsightKiriman — tombol "Reset ke narasi mesin" (C-04): menulis revisi
 * BARU yang isinya SALINAN revisi 0 (`sumber` tetap `'am'` — `ck_..._revisi_sumber`
 * menegakkan revisi 0 SELALU `sumber='mesin'`, jadi reset tidak bisa memalsukan
 * revisi 0 baru). Bukan menghapus suntingan AM — riwayat revisi tetap utuh.
 */
export async function resetInsightKiriman(sql: Sql, actor: Actor, kirimanId: number): Promise<PdtLaporanInsightRow> {
  await requireCanTulisInsight(sql, actor, kirimanId);

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    const [mesin] = await tx<InsightDbRow[]>`
      select * from pdt_laporan_insight where kiriman_id = ${kirimanId} and revisi = 0`;
    // Postgres menolak FOR UPDATE bersama fungsi agregat (MAX) — lihat catatan sama di `simpanInsightKiriman`.
    await tx`select id from pdt_laporan_kiriman where id = ${kirimanId} for update`;
    const [{ next }] = await tx<{ next: number }[]>`
      select coalesce(max(revisi), 0) + 1 as next from pdt_laporan_insight where kiriman_id = ${kirimanId}`;

    const [row] = await tx<InsightDbRow[]>`
      insert into pdt_laporan_insight
        (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
      values
        (${kirimanId}, ${next}, 'am', ${mesin.ringkasan},
         ${tx.json(mesin.poin as unknown as PdtJsonParam)},
         ${tx.json(mesin.rekomendasi_tinggi as unknown as PdtJsonParam)},
         ${tx.json(mesin.rekomendasi_sedang as unknown as PdtJsonParam)},
         ${mesin.outlook}, ${tx.json(mesin.indikator as unknown as PdtJsonParam)}, null, ${actor.employeeId})
      returning *`;

    await executors(tx).audit.insertAudit({
      entityType: 'pdt_laporan_insight',
      entityId: `${kirimanId}:${next}`,
      actorEmployeeId: actor.employeeId,
      action: 'pdt_insight_direset',
      beforeJson: null,
      afterJson: { kiriman_id: kirimanId, revisi: next, sumber: 'am', salin_dari_revisi: 0 },
      createdBy: actor.employeeId,
    });

    return insightRowFromDb(row);
  });
}

/**
 * runPdtLaporanTransition — `sm_transition` mesin `pdt_laporan` di dalam
 * transaksi pemanggil (pola sama `runTransition` di `interview.ts`). Edge
 * mesin ini NOL `require_lead` (lihat docblock migrasi C-01) — gerbang
 * siapa-boleh sudah dievaluasi pemanggil (`requireCanTerbitkan`) SEBELUM
 * fungsi ini dipanggil, jadi `role_denied` seharusnya tidak pernah terjadi
 * di sini; tetap dipetakan untuk kelengkapan pola.
 */
async function runPdtLaporanTransition(tx: TransactionSql, actor: Actor, kirimanId: number, to: string): Promise<void> {
  const res = await statemachine.transition(executors(tx).sm, {
    machine: PDT_LAPORAN_MACHINE,
    entityType: 'pdt_laporan_publikasi',
    table: 'pdt_laporan_publikasi',
    idColumn: 'kiriman_id',
    entityId: String(kirimanId),
    to,
    actor,
  });
  if (!res.ok) {
    throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
  }
}

/**
 * recomputeTotalSalesPdt — M20 R7: PDT sekarang SATU-SATUNYA penulis
 * `clients.total_sales` = Σ run-rate bulanan kiriman `[Terbit]` TERAKHIR per
 * platform aktif. "Dua penulis untuk satu kolom adalah bug, bukan
 * redundansi" — M14's `report.ts::recomputeTotalSales` dimatikan (E-04) di
 * saat yang sama ini mendarat, bukan dibiarkan hidup berdampingan.
 *
 * Kiriman PDT SELALU `bulanan` (periode_selesai = periode_mulai + 1 bulan −
 * 1 hari, Gelombang D) — beda dari M14 yang menyetarakan laporan mingguan
 * ×30/hari (`report.gmvRunRateBulanan`); `kpi.gmv` periode itu sendiri SUDAH
 * run-rate bulanan, nol skala tambahan (cermin cabang `bulanan` fungsi itu,
 * yang juga mengembalikan `gmv` apa adanya).
 *
 * "Terakhir" = periode TERBARU yang `[Terbit]` per `client_platform_id` —
 * beda dari kandidat R11.3 (daftar portal klien): DI SINI status non-Terbit
 * pada periode terbaru memang dimaksud JATUH ke periode `[Terbit]`
 * sebelumnya (angka uang harus mencerminkan kebenaran terbit terbaik yang
 * tersedia), bukan membuat kontribusi toko itu hilang — beda kebutuhan dari
 * daftar laporan klien yang sengaja tidak pernah jatuh balik (kepercayaan/UX,
 * R11.3), bukan agregat uang.
 *
 * Dipanggil DALAM transaksi pemanggil setiap kali himpunan kiriman
 * `[Terbit]` toko berubah: `terbitkanKiriman`, `terbitkanUlangKiriman`,
 * `cabutKiriman` (R6 — pencabutan WAJIB memicu ini, nol jalan keluar lewat
 * SQL manual). Health Score dan "baseline Ads" (`ads.effectiveGmvBaseline`)
 * TIDAK butuh penulis terpisah: keduanya membaca `clients.total_sales`
 * LANGSUNG saat dihitung (pratinjau bulan berjalan, snapshot bulan tertutup
 * BERIKUTNYA), jadi begitu kolom ini benar, keduanya otomatis benar di
 * bacaan berikutnya. Snapshot Health Score bulan tertutup yang SUDAH terbit
 * TIDAK ditulis ulang — `client_health_snapshots` append-only, fire-once per
 * periode (house rule #3); keputusan pemilik `docs/DECISIONS.md`
 * `M20-R6-HEALTH-SCORE-SNAPSHOT-LAMA`.
 */
/**
 * PDT-MINGGUAN — keputusan pemilik 2026-10-01: Total Sales, Health Score dan
 * ROAS tetap HANYA dari laporan BULANAN. Laporan mingguan tampil di portal
 * klien, tapi menerbitkan/mencabutnya tidak menyentuh angka turunan apa pun
 * (kedua recompute di bawah juga menyaring `jenis_periode = 'bulanan'`, jadi
 * kiriman mingguan yang terbit tidak pernah ikut terhitung).
 */
async function recomputeTurunanPdt(
  tx: TransactionSql, actor: Actor,
  k: { clientId: string; clientPlatformId: number; platform: string; periodeMulai: string; jenisPeriode: PdtJenisPeriode },
): Promise<void> {
  if (k.jenisPeriode !== 'bulanan') return;
  await recomputeTotalSalesPdt(tx, actor, k.clientId);
  await recomputeAdsMetricEntriesPdt(tx, actor, k.clientPlatformId, k.clientId, k.platform, k.periodeMulai);
}

async function recomputeTotalSalesPdt(tx: TransactionSql, actor: Actor, clientId: string): Promise<void> {
  const before = await tx<{ total_sales: string }[]>`select total_sales from clients where id = ${clientId}`;
  const prev = before[0]?.total_sales ?? '0';
  const agg = await tx<{ total: string }[]>`
    select coalesce(sum(rr), 0)::numeric(15,2) as total from (
      select distinct on (k.client_platform_id) coalesce((k.payload -> 'kpi' ->> 'gmv')::numeric, 0) as rr
        from pdt_laporan_kiriman k
        join client_platforms cp on cp.id = k.client_platform_id
        join pdt_laporan_publikasi pub on pub.kiriman_id = k.id
       where cp.client_id = ${clientId} and cp.active = true and pub.status = ${PDT_LAPORAN_STATES.terbit}
         and k.jenis_periode = 'bulanan'
       order by k.client_platform_id, k.periode_mulai desc, k.dikirim_pada desc, k.id desc
    ) t`;
  const total = agg[0].total;
  await tx`update clients set total_sales = ${total} where id = ${clientId}`;
  await executors(tx).audit.insertAudit({
    entityType: 'client',
    entityId: clientId,
    actorEmployeeId: actor.employeeId,
    action: 'total_sales_recomputed',
    beforeJson: { total_sales: prev },
    afterJson: { total_sales: total, source: 'pdt' },
    createdBy: actor.employeeId,
  });
}

/**
 * recomputeAdsMetricEntriesPdt — M20 E-03: PDT's engine write of Metric
 * Entries (`ads.insertAdsMetricEntryFromPdt`) so ROAS Attainment has a
 * source for clients whose ad-spend now lives in `pdt_fact_ads` instead of
 * an uploaded Shopee report. Same mechanism M14's SH-06 already uses
 * (`report.ts::attributeShopeeAdsMetricEntries`, owner-approved
 * 2026-09-03): Σ every PDT ads source for this toko+bulan into ONE combined
 * spend/GMV figure (`pdt_fact_ads.kampanye_id` is often free-text, not a
 * stable id — no reliable 1:1 crosswalk to `ad_campaigns.id` exists), then
 * flat EVEN-SPLIT across every `ad_campaigns` row of this client on that
 * platform (crosswalk `ads.pdtPlatformKeAdsPlatform`) that really ran during
 * this calendar month (`ads.findOverlappingAdCampaignsPdt`). Owner decision + the "why not per-kampanye
 * matching" reasoning: `docs/DECISIONS.md` M20-E03-ADS-METRIC-ENTRIES.
 *
 * Scoped to ONE (client_platform_id, periode) — unlike `recomputeTotalSalesPdt`
 * (a rolling total across periods), ROAS Attainment is read PER calendar
 * month (`health.ts::currentPeriodROAS` filters `period_start between
 * per.startDate and per.endDate`), so "the truth for period P" is exactly
 * what this writes, nothing about any other period.
 *
 * `pdt_laporan_kiriman` is NOT append-only-per-period like M14's
 * `client_reports` (AM may Cabut then Terbitkan-Ulang the SAME period
 * repeatedly, R4/R5) and `metric_entries` has zero uniqueness constraint of
 * its own — so this ALWAYS starts by deleting whatever PDT previously wrote
 * for this exact scope (`ads.deletePdtAdsMetricEntries`, owner-approved
 * hapus-tulis-ulang) and, only if the period has ANY currently-`[Terbit]`
 * kiriman, writes a fresh generation from today's `pdt_fact_ads` numbers. No
 * kiriman for this period is currently `[Terbit]` (never sent, or every
 * candidate is Draf/Dicabut) leaves zero PDT rows for the period — mirrors
 * `recomputeTotalSalesPdt`'s "R6: zero manual SQL escape hatch".
 *
 * Deliberately "ANY terbit", not R11.3's stricter "latest KIRIMAN, no
 * fallback" — ROAS Attainment is a money/business metric in the SAME
 * category as `total_sales` (which also doesn't require its winning kiriman
 * to be the single latest revision overall), not a client-trust/UX concern
 * like the portal listing. The distinction is load-bearing: with R11.3's
 * rule, creating a brand-new Draf revision `v2` for a period whose `v1` is
 * still `[Terbit]` would leave `v1`'s (now-stale, since a plain "kirim"
 * never calls this function) ad-spend entries stuck in place until SOME
 * later transition finally recomputes them — a staleness window R7's own
 * rule never has, since `pdt_fact_ads` itself is shared across every
 * revision of a period regardless of which kiriman "wins".
 *
 * F-02: aggregate query filters `tujuan = 'lower'` — R9's guardrail
 * ("belanja Ads Manager tidak masuk ROI GMV Max") enforced here at read time
 * so a future Gelombang F `tujuan = 'upper'` row (TikTok Ads Manager) never
 * inflates ROAS Attainment, without this function needing to know the TTAM
 * `sumber` values by name.
 */
async function recomputeAdsMetricEntriesPdt(
  tx: TransactionSql, actor: Actor, clientPlatformId: number, clientId: string, platform: string, periodeMulai: string,
): Promise<void> {
  // Satu toko satu penulis: hapus-tulis-ulang ini kini juga dipanggil cron
  // (`rekonsiliasiMetrikAdsPdt`), dan dua putaran bersamaan sama-sama akan
  // "menghapus nol, lalu menulis" = angka dobel.
  await tx`select 1 from client_platforms where id = ${clientPlatformId} for update`;
  await ads.deletePdtAdsMetricEntries(tx, clientPlatformId, periodeMulai);

  const rencana = await rencanaMetrikAdsPdt(tx, clientPlatformId, clientId, platform, periodeMulai);
  if (!rencana) return;
  const { candidates, spendVal, gmvVal, periodeAkhir } = rencana;

  const n = BigInt(candidates.length);
  const spendShare = money.decimal(money.parse(spendVal.toFixed(2)) / n);
  const gmvShare = money.decimal(money.parse(gmvVal.toFixed(2)) / n);

  for (const target of candidates) {
    await ads.insertAdsMetricEntryFromPdt(
      tx, actor.employeeId, target.id,
      { periodStart: periodeMulai, periodEnd: periodeAkhir, spend: spendShare, gmv: gmvShare },
      {
        source: 'pdt', client_platform_id: clientPlatformId, periode: periodeMulai,
        split_of: candidates.length, split_campaign_ids: candidates.map((c) => c.id),
      },
      { clientPlatformId, periode: periodeMulai },
    );
  }
}

/** Apa yang SEHARUSNYA ditulis untuk satu (toko, bulan); `null` = tidak ada. */
async function rencanaMetrikAdsPdt(
  tx: Queryable, clientPlatformId: number, clientId: string, platform: string, periodeMulai: string,
): Promise<{ candidates: { id: string }[]; spendVal: number; gmvVal: number; periodeAkhir: string } | null> {
  const adsPlatform = ads.pdtPlatformKeAdsPlatform(platform);
  if (!adsPlatform) return null; // nol padanan platform Ads (Tokopedia/Lazada/Others) — secara struktur tidak berlaku, bukan pertanyaan terbuka

  const [current] = await tx<{ ada: boolean }[]>`
    select exists (
      select 1 from pdt_laporan_kiriman k
        join pdt_laporan_publikasi pub on pub.kiriman_id = k.id
       where k.client_platform_id = ${clientPlatformId} and k.periode_mulai = ${periodeMulai}::date
         and k.jenis_periode = 'bulanan'
         and pub.status = ${PDT_LAPORAN_STATES.terbit}
    ) as ada`;
  if (!current.ada) return null; // nol kiriman terbit untuk periode ini — nol entri PDT

  const [agg] = await tx<{ spend: string; gmv: string; periode_akhir: string }[]>`
    select coalesce(sum(biaya), 0) as spend, coalesce(sum(gmv), 0) as gmv,
           (${periodeMulai}::date + interval '1 month' - interval '1 day')::date::text as periode_akhir
      from pdt_fact_ads
     where client_platform_id = ${clientPlatformId} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak') and periode = ${periodeMulai}::date
       and tujuan = 'lower'
       and sumber <> 'meta_ads'`; // 2026-11-12: biaya Meta CPAS bukan belanja iklan marketplace (ad_campaigns)
  const spendVal = Number(agg.spend);
  const gmvVal = Number(agg.gmv);
  if (!(spendVal > 0 || gmvVal > 0)) return null; // pola sama gerbang SH-06 — nol yang bisa diatribusikan

  const candidates = await ads.findOverlappingAdCampaignsPdt(tx, clientId, adsPlatform, periodeMulai);
  if (candidates.length === 0) return null;
  return { candidates, spendVal, gmvVal, periodeAkhir: agg.periode_akhir };
}

/** Pelaku cron (preseden `finance.SYSTEM_ACTOR`). */
const SYSTEM_ACTOR_METRIK_ADS: Actor = { employeeId: 'SYSTEM', role: permission.makeRole({ director: true }) };

/** Hasil satu putaran `rekonsiliasiMetrikAdsPdt`. */
export interface RekonsiliasiMetrikAdsResult {
  diperiksa: number;
  ditulisUlang: { clientPlatformId: number; periode: string }[];
  gagal: { clientPlatformId: number; periode: string; alasan: string }[];
}

/**
 * rekonsiliasiMetrikAdsPdt (ADS-ROAS-BULAN-TAYANG, 2026-12-23) — menyamakan entri
 * metrik Ads dari PDT dengan kampanye yang benar-benar tayang di tiap bulan yang
 * laporannya terbit.
 *
 * Perlu karena penulisan aslinya hanya terjadi saat laporan DITERBITKAN: kampanye
 * yang baru tercatat jalan sesudah itu (mulai otomatis dengan tanggal mundur,
 * atau yang sudah selesai) tidak pernah mendapat ROAS bulan tayangnya. Menulis
 * ulang HANYA bila himpunan kampanyenya berbeda, jadi putaran biasa nol tulis.
 */
export async function rekonsiliasiMetrikAdsPdt(sql: Sql): Promise<RekonsiliasiMetrikAdsResult> {
  const out: RekonsiliasiMetrikAdsResult = { diperiksa: 0, ditulisUlang: [], gagal: [] };
  const scope = await sql<{ cp_id: number; client_id: string; platform: string; periode: string }[]>`
    select distinct cp.id as cp_id, cp.client_id, cp.platform, k.periode_mulai::text as periode
      from pdt_laporan_kiriman k
      join pdt_laporan_publikasi pub on pub.kiriman_id = k.id
      join client_platforms cp on cp.id = k.client_platform_id
     where k.jenis_periode = 'bulanan' and pub.status = ${PDT_LAPORAN_STATES.terbit}
     order by 1, 4`;
  for (const s of scope) {
    const cpId = Number(s.cp_id);
    out.diperiksa += 1;
    try {
      const rencana = await rencanaMetrikAdsPdt(sql, cpId, s.client_id, s.platform, s.periode);
      const ada = await sql<{ campaign_id: string }[]>`
        select campaign_id from metric_entries
         where source = 'pdt' and pdt_client_platform_id = ${cpId} and pdt_periode = ${s.periode}::date
         order by campaign_id`;
      const harus = (rencana?.candidates ?? []).map((c) => c.id).sort();
      if (harus.join(',') === ada.map((a) => a.campaign_id).sort().join(',')) continue;
      await withTransaction(sql, (tx) =>
        recomputeAdsMetricEntriesPdt(tx, SYSTEM_ACTOR_METRIK_ADS, cpId, s.client_id, s.platform, s.periode));
      out.ditulisUlang.push({ clientPlatformId: cpId, periode: s.periode });
    } catch (e) {
      out.gagal.push({ clientPlatformId: cpId, periode: s.periode, alasan: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/**
 * terbitkanKiriman — publikasi PERTAMA (Flow C, R4/R5): `[Draf]` → `[Terbit]`,
 * paku `insight_revisi` ke revisi TERBARU saat ini. Dipanggil saat status
 * BUKAN `[Draf]` ⇒ `MSG_SUDAH_TERBIT` (arahkan ke `terbitkanUlangKiriman`,
 * bukan pesan generik `sm_transition` — pengecekan status di sini MENDAHULUI
 * panggilan `sm_transition` supaya pesannya persis PRD §6, bukan
 * `block_message` mesin yang genderik untuk seluruh edge). Menutup dengan
 * `recomputeTotalSalesPdt` (R7) — himpunan kiriman `[Terbit]` toko baru
 * bertambah satu — lalu `recomputeAdsMetricEntriesPdt` (E-03, ROAS
 * Attainment) untuk periode kiriman ini.
 */
export async function terbitkanKiriman(sql: Sql, actor: Actor, kirimanId: number): Promise<PdtLaporanPublikasiRow> {
  await requireCanTerbitkan(sql, actor, kirimanId);

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    const [pub] = await tx<PublikasiDbRow[]>`
      select * from pdt_laporan_publikasi where kiriman_id = ${kirimanId} for update`;
    if (pub.status !== PDT_LAPORAN_STATES.draf) throw new ConflictError(MSG_SUDAH_TERBIT);

    const [{ revisi: terbaru }] = await tx<{ revisi: number }[]>`
      select max(revisi) as revisi from pdt_laporan_insight where kiriman_id = ${kirimanId}`;

    await runPdtLaporanTransition(tx, actor, kirimanId, PDT_LAPORAN_STATES.terbit);
    const [row] = await tx<PublikasiDbRow[]>`
      update pdt_laporan_publikasi
         set insight_revisi = ${terbaru}, diterbitkan_pada = now(), diterbitkan_oleh = ${actor.employeeId}, alasan_cabut = null
       where kiriman_id = ${kirimanId}
      returning *`;
    const { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode } = await loadKirimanScope(tx, kirimanId);
    await recomputeTurunanPdt(tx, actor, { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode });
    return publikasiRowFromDb(row);
  });
}

/**
 * terbitkanUlangKiriman — "Terbitkan pembaruan" (R4) SETELAH laporan pernah
 * dicabut: `[Dicabut]` → `[Terbit]`, paku pindah ke revisi TERBARU. Dipanggil
 * saat status `[Draf]` (belum pernah terbit sama sekali) ⇒ `MSG_BELUM_TERBIT`;
 * saat masih `[Terbit]` ⇒ `MSG_SUDAH_TERBIT` (harus Cabut dulu — R4/R5: satu-
 * satunya jalan memindahkan paku sementara status TETAP `[Terbit]` bukan
 * bagian mesin ini; PRD menyatakan "cabut dulu sebelum menerbitkan ulang").
 * Menutup dengan `recomputeTotalSalesPdt` (R7) + `recomputeAdsMetricEntriesPdt`
 * (E-03), sama alasan `terbitkanKiriman`.
 */
export async function terbitkanUlangKiriman(sql: Sql, actor: Actor, kirimanId: number): Promise<PdtLaporanPublikasiRow> {
  await requireCanTerbitkan(sql, actor, kirimanId);

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    const [pub] = await tx<PublikasiDbRow[]>`
      select * from pdt_laporan_publikasi where kiriman_id = ${kirimanId} for update`;
    if (pub.status === PDT_LAPORAN_STATES.draf) throw new ConflictError(MSG_BELUM_TERBIT);
    if (pub.status === PDT_LAPORAN_STATES.terbit) throw new ConflictError(MSG_SUDAH_TERBIT);

    const [{ revisi: terbaru }] = await tx<{ revisi: number }[]>`
      select max(revisi) as revisi from pdt_laporan_insight where kiriman_id = ${kirimanId}`;
    if (terbaru === pub.insight_revisi) throw new ConflictError(MSG_TAK_ADA_REVISI);

    await runPdtLaporanTransition(tx, actor, kirimanId, PDT_LAPORAN_STATES.terbit);
    const [row] = await tx<PublikasiDbRow[]>`
      update pdt_laporan_publikasi
         set insight_revisi = ${terbaru}, diterbitkan_pada = now(), diterbitkan_oleh = ${actor.employeeId}, alasan_cabut = null
       where kiriman_id = ${kirimanId}
      returning *`;
    const { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode } = await loadKirimanScope(tx, kirimanId);
    await recomputeTurunanPdt(tx, actor, { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode });
    return publikasiRowFromDb(row);
  });
}

/**
 * cabutKiriman — `[Terbit]` → `[Dicabut]` (R5), alasan WAJIB. R6/E-02: DALAM
 * transaksi yang sama, menutup dengan `recomputeTotalSalesPdt` — himpunan
 * kiriman `[Terbit]` toko baru kehilangan satu, jadi `clients.total_sales`
 * mungkin jatuh ke periode `[Terbit]` sebelumnya toko itu (atau ke 0 kalau
 * tidak ada) — lalu `recomputeAdsMetricEntriesPdt` (E-03): periode kiriman
 * ini kehilangan sumber ROAS Attainment-nya (dihapus, nol ditulis ulang,
 * kiriman ini sudah bukan `[Terbit]` lagi). "Nol jalan keluar lewat SQL
 * manual" (R6): tidak ada jalur lain yang menulis status `[Dicabut]` selain
 * fungsi ini.
 *
 * Health Score dan baseline Ads TIDAK ditulis di sini — keduanya membaca
 * `clients.total_sales` live saat dihitung (lihat docblock
 * `recomputeTotalSalesPdt`); snapshot Health Score bulan tertutup yang sudah
 * terbit sebelum cabut ini TETAP seperti yang sudah dipublikasikan (keputusan
 * pemilik, `docs/DECISIONS.md` `M20-R6-HEALTH-SCORE-SNAPSHOT-LAMA`).
 */
export async function cabutKiriman(sql: Sql, actor: Actor, kirimanId: number, alasan: string): Promise<PdtLaporanPublikasiRow> {
  await requireCanTerbitkan(sql, actor, kirimanId);
  const alasanTrim = typeof alasan === 'string' ? alasan.trim() : '';
  if (!alasanTrim) throw new ValidationError(MSG_ALASAN_CABUT_WAJIB);

  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    const [pub] = await tx<PublikasiDbRow[]>`
      select * from pdt_laporan_publikasi where kiriman_id = ${kirimanId} for update`;
    if (pub.status !== PDT_LAPORAN_STATES.terbit) throw new ConflictError(MSG_BELUM_TERBIT);

    // `alasan_cabut` ditulis SEBELUM transisi: `ck_pdt_laporan_publikasi_alasan_cabut`
    // menolak status='[Dicabut]' dengan alasan_cabut NULL, dan itu diperiksa PER STATEMENT
    // (bukan hanya saat commit) — `sm_transition` sendiri hanya meng-UPDATE kolom status,
    // jadi alasan_cabut harus sudah terisi SEBELUM statement itu berjalan.
    await tx`update pdt_laporan_publikasi set alasan_cabut = ${alasanTrim} where kiriman_id = ${kirimanId}`;
    await runPdtLaporanTransition(tx, actor, kirimanId, PDT_LAPORAN_STATES.dicabut);
    const [row] = await tx<PublikasiDbRow[]>`select * from pdt_laporan_publikasi where kiriman_id = ${kirimanId}`;
    const { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode } = await loadKirimanScope(tx, kirimanId);
    await recomputeTurunanPdt(tx, actor, { clientId, clientPlatformId, platform, periodeMulai, jenisPeriode });
    return publikasiRowFromDb(row);
  });
}

/**
 * insightUntukMode — narasi mana yang dilihat SETIAP mode saat render (R4):
 * `internal` = revisi TERBARU (pratinjau); `klien` = revisi TERPAKU di
 * `pdt_laporan_publikasi.insight_revisi` (default 0/mesin sebelum AM
 * menerbitkan apa pun — bukan gerbang akses, jalur AM B-03 ini tetap
 * pratinjau; gerbang klien SESUNGGUHNYA ada di portal, R10/Gelombang D).
 * Nol pemeriksaan permission di sini — pemanggil (`laporanUntukRenderPdt`)
 * sudah lewat gerbang `bacaKirimanLaporanPdt`.
 */
export async function insightUntukMode(sql: Sql, kirimanId: number, mode: pdt.RenderMode): Promise<PdtLaporanInsightRow> {
  return withTransaction(sql, async (tx) => {
    await ensureInsightSeed(tx, kirimanId);
    if (mode === 'internal') {
      const [row] = await tx<InsightDbRow[]>`
        select * from pdt_laporan_insight where kiriman_id = ${kirimanId} order by revisi desc limit 1`;
      return insightRowFromDb(row);
    }
    const [pub] = await tx<PublikasiDbRow[]>`select insight_revisi from pdt_laporan_publikasi where kiriman_id = ${kirimanId}`;
    const [row] = await tx<InsightDbRow[]>`
      select * from pdt_laporan_insight where kiriman_id = ${kirimanId} and revisi = ${pub.insight_revisi}`;
    if (!row) throw new NotFoundError(MSG_INSIGHT_NOT_FOUND);
    return insightRowFromDb(row);
  });
}

/**
 * laporanUntukRenderPdt — komposisi B-03 (`bacaKirimanLaporanPdt`, snapshot
 * beku APA ADANYA) + C-02 (`insightUntukMode`, narasi per mode): overlay
 * `laporan.insight` dengan revisi yang tepat SEBELUM `renderLaporanHtml`
 * dipanggil, supaya poin manual AM terbaca (PRD §8 langkah 5) tanpa
 * mengubah `bacaKirimanLaporanPdt` yang sudah ship (route B-03 tinggal
 * mengganti pemanggilan). `tahapNarasi` TIDAK di-overlay — `render.ts` belum
 * punya slot untuk itu (di luar cakupan C-01..C-05, dicatat di PDT_BACKLOG).
 */
export async function laporanUntukRenderPdt(sql: Sql, actor: Actor, kirimanId: number, mode: pdt.RenderMode): Promise<PdtKirimanUntukRender> {
  const hasil = await bacaKirimanLaporanPdt(sql, actor, kirimanId);
  const insight = await insightUntukMode(sql, kirimanId, mode);
  return {
    ...hasil,
    laporan: {
      ...hasil.laporan,
      insight: {
        ringkasan: insight.ringkasan,
        poin: insight.poin,
        rekomendasiTinggi: insight.rekomendasiTinggi,
        rekomendasiSedang: insight.rekomendasiSedang,
        outlook: insight.outlook,
        indikator: insight.indikator,
      },
    },
  };
}

// ===========================================================================
// G4-01 — katalog aksi usulan (`pdt_usulan_katalog`, migrasi `20261109010000`,
// docs/backlog/PDT_BACKLOG.md G4-01). Murni baca — nol keputusan di sini;
// `pilarkatalog.gabungKatalogDb` (`@cdps/core`) yang menggabungkan baris ini dengan
// metadata kode (nama/deskripsi/dst., TETAP di kode — lihat docblock fungsi
// itu) dan menyaring `platform_berlaku`/`aktif`. Nol gerbang actor di sini
// (pola sama `pdt_benchmark` yang dibaca `hitungSkorTiktok` tanpa re-cek
// permission) — pemanggil (`strategi.listKatalogPilar`) sudah menggerbang
// aksesnya sebelum sampai sini; `pdt_usulan_katalog` sendiri RLS
// variant A (nol policy, service-role only), jadi `sql` di sini HARUS `db()`.
// ===========================================================================

/** Satu baris `pdt_usulan_katalog` — hanya kolom yang dikonsumsi `pilarkatalog.gabungKatalogDb` (Rule 26/29/32). */
export async function listAksiKatalogAktif(sql: Queryable): Promise<pilarkatalog.AksiKatalogDbRow[]> {
  const rows = await sql<{ kode: string; platform_berlaku: string[]; kondisi: pilarkatalog.KondisiKatalogDb; aktif: boolean }[]>`
    select kode, platform_berlaku, kondisi, aktif from pdt_usulan_katalog order by kode`;
  return rows.map((r) => ({ kode: r.kode, platformBerlaku: r.platform_berlaku, kondisi: r.kondisi, aktif: r.aktif }));
}
