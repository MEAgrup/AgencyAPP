/**
 * Grup tampilan tahapan Creative — 9 tahap internal → 3 grup yang dilihat user.
 *
 * Permintaan Boy (Creative), disetujui pemilik — `docs/decisions/2026-11-19-creative-tiga-grup-tahapan.md`.
 *
 * ## Yang TIDAK berubah (sengaja)
 *
 * Ini **lapisan tampilan murni**. Sembilan checkpoint `CREATIVE_CONTENT` tetap
 * di DB apa adanya (`stage_definition`, `sm_edges` `stage_creative`,
 * `briefs.production_stage`) — QC, lead time per tahap, Speed Score, overdue
 * tick dan laporan tetap membaca tahap internal. Nol migrasi. Memindahkan kartu
 * antar grup tetap lewat `POST /briefs/{id}/stage/advance` satu edge, jadi
 * `sm_transition` tetap satu-satunya penulis `production_stage` (aturan rumah #2)
 * dan setiap tahap tetap punya stempel masuk/keluar sendiri di audit log.
 *
 * ## Pemetaan (urutan = urutan grup di layar)
 *
 * | Grup                    | Tahap internal (stage_definition)                         |
 * |-------------------------|-----------------------------------------------------------|
 * | 1. Pra-produksi         | Cek Brief AM · Brief Dikembalikan ke AM · Script · QC internal |
 * | 2. Produksi             | Shooting · Edit                                           |
 * | 3. Pasca-produksi & QC  | Jadwal Posting · QC Account Service · Revisi              |
 *
 * `QC internal` adalah QC naskah SEBELUM shooting (edge `Script → QC internal →
 * Shooting`), jadi ia milik Pra-produksi, bukan grup QC. `QC Account Service`
 * dan `Revisi` ber-sumber `status_brief` — mereka tidak pernah muncul di
 * `production_stage`; Brief sampai di sana lewat status Brief (`[Submitted]` …
 * `[Approved]`) SESUDAH tahapannya mencapai `Jadwal Posting` (guard LT-26
 * `validateStageComplete`). Karena itu `groupOfBrief` juga membaca `status`.
 */

/** Kode pipeline Creative (seed 20260830020000). Grup hanya berlaku di sini. */
export const CREATIVE_PIPELINE_CODE = 'CREATIVE_CONTENT';

export type StageGroupKey = 'pra_produksi' | 'produksi' | 'pasca_produksi_qc';

export interface StageGroup {
  key: StageGroupKey;
  label: string;
  /** 1-based — dipakai indikator progres "2/3". */
  nomor: number;
  /** Tahap internal anggota grup, dalam urutan pengerjaan. */
  stages: readonly string[];
}

export const CREATIVE_STAGE_GROUPS: readonly StageGroup[] = [
  {
    key: 'pra_produksi',
    label: 'Pra-produksi',
    nomor: 1,
    stages: ['Cek Brief AM', 'Brief Dikembalikan ke AM', 'Script', 'QC internal'],
  },
  {
    key: 'produksi',
    label: 'Produksi',
    nomor: 2,
    stages: ['Shooting', 'Edit'],
  },
  {
    key: 'pasca_produksi_qc',
    label: 'Pasca-produksi & QC',
    nomor: 3,
    stages: ['Jadwal Posting', 'QC Account Service', 'Revisi'],
  },
];

export const TOTAL_GROUPS = CREATIVE_STAGE_GROUPS.length;

const BY_STAGE = new Map<string, StageGroup>(
  CREATIVE_STAGE_GROUPS.flatMap((g) => g.stages.map((s) => [s, g] as const)),
);

const BY_KEY = new Map<StageGroupKey, StageGroup>(CREATIVE_STAGE_GROUPS.map((g) => [g.key, g]));

export function getGroup(key: StageGroupKey): StageGroup {
  return BY_KEY.get(key)!;
}

/** Grup satu tahap internal Creative; null untuk tahap yang tidak dikenal. */
export function groupOfStage(stageCode: string | null | undefined): StageGroup | null {
  if (!stageCode) return null;
  return BY_STAGE.get(stageCode) ?? null;
}

/**
 * Status Brief yang hanya bisa dicapai sesudah tahapan selesai (LT-26) — Brief
 * di sini sedang di QC Account Service / Revisi / sudah disetujui.
 */
const STATUS_PASCA = new Set(['[Submitted]', '[In Review]', '[Revision Requested]', '[Approved]']);

/**
 * Grup sebuah Brief di antrean. null = bukan pipeline Creative (KOL, Live, AI,
 * Store Ops) atau tahapnya belum terisi — pemanggil merender `—`.
 */
export function groupOfBrief(b: {
  stage_pipeline_code: string | null;
  production_stage: string | null;
  status: string;
}): StageGroup | null {
  if (b.stage_pipeline_code !== CREATIVE_PIPELINE_CODE) return null;
  if (STATUS_PASCA.has(b.status)) return getGroup('pasca_produksi_qc');
  return groupOfStage(b.production_stage);
}

/**
 * Grup untuk panel tahapan. `tahap_aktif` (server, lead time) sudah memilih
 * checkpoint `status_brief` yang sedang terbuka (QC Account Service / Revisi),
 * jadi ia didahulukan; `production_stage` jadi cadangan.
 */
export function groupOfOverview(o: {
  stage_pipeline_code: string | null;
  production_stage: string | null;
  tahap_aktif: string | null;
}): StageGroup | null {
  if (o.stage_pipeline_code !== CREATIVE_PIPELINE_CODE) return null;
  return groupOfStage(o.tahap_aktif) ?? groupOfStage(o.production_stage);
}

/** Label progres, mis. "2/3 · Produksi". */
export function progressLabel(g: StageGroup): string {
  return `${g.nomor}/${TOTAL_GROUPS} · ${g.label}`;
}

/**
 * Jenis pekerjaan slot Jadwal Produksi (M19, `ck_slot_task_type`) → grup.
 * `Other` sengaja null: isinya bebas, tidak bisa dipetakan jujur.
 */
const SLOT_TASK_GROUP: Record<string, StageGroupKey> = {
  Script: 'pra_produksi',
  Shoot: 'produksi',
  Edit: 'produksi',
  'Voice Over': 'produksi',
};

export function groupOfSlotTask(taskType: string): StageGroup | null {
  const k = SLOT_TASK_GROUP[taskType];
  return k ? getGroup(k) : null;
}

/** Satu tujuan sah dari `next_stages` (server, langsung dari `sm_edges`). */
export interface NextStageLike {
  stage_code: string;
  label: string;
}

export type GroupMove =
  | { ok: true; to: string; label: string }
  | { ok: false; pesan: string };

/**
 * Memindahkan kartu ke grup lain = memilih tahap internal tujuan.
 *
 * Aturan transisi TIDAK dilonggarkan: hanya tujuan yang ada di `next_stages`
 * (edge sah dari tahap sekarang) yang boleh dipilih. Di antara tujuan sah yang
 * jatuh di grup target, dipilih yang paling awal dalam urutan grup (= "tahap
 * pertama grup itu yang bisa dicapai"). Kalau tidak ada — mis. kartu masih di
 * `Script` dan diminta ke Produksi — ditolak, dan pesannya menyebut tahap yang
 * harus diselesaikan dulu. Tidak ada lompatan beruntun: melompati `QC internal`
 * akan memalsukan stempel lead time tahap itu.
 */
export function resolveGroupMove(
  currentStage: string | null,
  nextStages: readonly NextStageLike[],
  target: StageGroupKey,
): GroupMove {
  const tg = getGroup(target);
  const cur = groupOfStage(currentStage);
  if (cur && cur.key === target) {
    return { ok: false, pesan: `[kartu sudah berada di grup ${tg.label}]` };
  }
  const candidates = nextStages
    .filter((n) => groupOfStage(n.stage_code)?.key === target)
    .sort((a, b) => tg.stages.indexOf(a.stage_code) - tg.stages.indexOf(b.stage_code));
  if (candidates.length > 0) {
    return { ok: true, to: candidates[0].stage_code, label: candidates[0].label };
  }
  if (nextStages.length > 0 && currentStage) {
    return {
      ok: false,
      pesan: `[selesaikan tahap ${currentStage} dulu (lanjut ke ${nextStages[0].label}) sebelum pindah ke ${tg.label}]`,
    };
  }
  return { ok: false, pesan: `[kartu tidak bisa dipindah ke ${tg.label} dari tahap ini]` };
}
