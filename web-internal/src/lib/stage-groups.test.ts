import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CREATIVE_PIPELINE_CODE,
  CREATIVE_STAGE_GROUPS,
  groupOfBrief,
  groupOfOverview,
  groupOfSlotTask,
  groupOfStage,
  progressLabel,
  resolveGroupMove,
} from './stage-groups';

const MIGRATIONS = join(__dirname, '..', '..', '..', 'supabase', 'migrations');

/** Semua stage_code CREATIVE_CONTENT yang di-seed lewat migrasi (sumber kebenaran DB). */
function creativeStagesFromMigrations(): string[] {
  const out = new Set<string>();
  const re = /\('CREATIVE_CONTENT',\s*'([^']+)'\s*,\s*'[^']+'\s*,\s*\d+\s*,\s*'(?:stage|status_brief)'/g;
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql'))) {
    const src = readFileSync(join(MIGRATIONS, f), 'utf8');
    for (const m of src.matchAll(re)) out.add(m[1]);
  }
  return [...out];
}

describe('pemetaan 9 tahap Creative → 3 grup', () => {
  it('migrasi memang punya 9 tahap internal Creative', () => {
    expect(creativeStagesFromMigrations()).toHaveLength(9);
  });

  it('setiap tahap internal di DB masuk TEPAT satu grup (tidak ada yang hilang/ganda)', () => {
    const dbStages = creativeStagesFromMigrations().sort();
    const mapped = CREATIVE_STAGE_GROUPS.flatMap((g) => g.stages);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual(dbStages);
  });

  it('tiga grup, urutan dan label sesuai keputusan', () => {
    expect(CREATIVE_STAGE_GROUPS.map((g) => [g.nomor, g.label])).toEqual([
      [1, 'Pra-produksi'],
      [2, 'Produksi'],
      [3, 'Pasca-produksi & QC'],
    ]);
  });

  it.each([
    ['Cek Brief AM', 'pra_produksi'],
    ['Brief Dikembalikan ke AM', 'pra_produksi'],
    ['Script', 'pra_produksi'],
    ['QC internal', 'pra_produksi'],
    ['Shooting', 'produksi'],
    ['Edit', 'produksi'],
    ['Jadwal Posting', 'pasca_produksi_qc'],
    ['QC Account Service', 'pasca_produksi_qc'],
    ['Revisi', 'pasca_produksi_qc'],
  ])('%s → %s', (stage, key) => {
    expect(groupOfStage(stage)?.key).toBe(key);
  });

  it('tahap tak dikenal / kosong → null', () => {
    expect(groupOfStage('Buat Campaign')).toBeNull();
    expect(groupOfStage(null)).toBeNull();
    expect(groupOfStage('')).toBeNull();
  });

  it('progressLabel', () => {
    expect(progressLabel(groupOfStage('Edit')!)).toBe('2/3 · Produksi');
  });
});

describe('groupOfBrief', () => {
  const base = { stage_pipeline_code: CREATIVE_PIPELINE_CODE, production_stage: 'Shooting', status: '[In Progress]' };

  it('membaca production_stage selama Brief dikerjakan', () => {
    expect(groupOfBrief(base)?.key).toBe('produksi');
  });

  it.each(['[Submitted]', '[In Review]', '[Revision Requested]', '[Approved]'])(
    'status %s → Pasca-produksi & QC (QC Account Service / Revisi bukan production_stage)',
    (status) => {
      expect(groupOfBrief({ ...base, production_stage: 'Jadwal Posting', status })?.key).toBe('pasca_produksi_qc');
    },
  );

  it('pipeline non-Creative tidak dikelompokkan', () => {
    expect(groupOfBrief({ ...base, stage_pipeline_code: 'AI_OPT_VIDEO', production_stage: 'Edit' })).toBeNull();
    expect(groupOfBrief({ ...base, stage_pipeline_code: null, production_stage: null })).toBeNull();
  });
});

describe('groupOfOverview', () => {
  it('mendahulukan tahap_aktif (checkpoint status_brief yang sedang terbuka)', () => {
    expect(
      groupOfOverview({ stage_pipeline_code: CREATIVE_PIPELINE_CODE, production_stage: 'Jadwal Posting', tahap_aktif: 'Revisi' })?.key,
    ).toBe('pasca_produksi_qc');
    expect(
      groupOfOverview({ stage_pipeline_code: CREATIVE_PIPELINE_CODE, production_stage: 'Script', tahap_aktif: null })?.key,
    ).toBe('pra_produksi');
  });
  it('null untuk pipeline lain', () => {
    expect(groupOfOverview({ stage_pipeline_code: 'KOL_DEFAULT', production_stage: 'Cek Brief AM', tahap_aktif: null })).toBeNull();
  });
});

describe('groupOfSlotTask (kartu slot M19)', () => {
  it('setiap jenis pekerjaan di ck_slot_task_type tertangani', () => {
    const src = readFileSync(join(MIGRATIONS, '20260927010000_m19_creative_daily_ops.sql'), 'utf8');
    const m = src.match(/ck_slot_task_type CHECK \(task_type IN\s*\(([^)]*)\)/);
    expect(m).not.toBeNull();
    const types = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    expect(types).toEqual(['Shoot', 'Edit', 'Script', 'Voice Over', 'Other']);
    expect(groupOfSlotTask('Script')?.key).toBe('pra_produksi');
    expect(groupOfSlotTask('Shoot')?.key).toBe('produksi');
    expect(groupOfSlotTask('Edit')?.key).toBe('produksi');
    expect(groupOfSlotTask('Voice Over')?.key).toBe('produksi');
    expect(groupOfSlotTask('Other')).toBeNull();
  });
});

describe('resolveGroupMove — pindah grup tetap lewat edge sah', () => {
  const ns = (code: string) => ({ stage_code: code, label: code });

  it('QC internal → Produksi memilih Shooting (tahap pertama grup)', () => {
    expect(resolveGroupMove('QC internal', [ns('Shooting')], 'produksi')).toEqual({ ok: true, to: 'Shooting', label: 'Shooting' });
  });

  it('Edit → Pasca-produksi & QC memilih Jadwal Posting', () => {
    expect(resolveGroupMove('Edit', [ns('Jadwal Posting')], 'pasca_produksi_qc')).toMatchObject({ ok: true, to: 'Jadwal Posting' });
  });

  it('Script → Produksi DITOLAK: QC internal tidak boleh dilompati', () => {
    const r = resolveGroupMove('Script', [ns('QC internal')], 'produksi');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.pesan).toBe('[selesaikan tahap Script dulu (lanjut ke QC internal) sebelum pindah ke Produksi]');
    }
  });

  it('mundur grup ditolak (mesin tidak punya edge balik)', () => {
    const r = resolveGroupMove('Shooting', [ns('Edit')], 'pra_produksi');
    expect(r.ok).toBe(false);
  });

  it('target = grup sekarang ditolak dengan pesan BI', () => {
    expect(resolveGroupMove('Shooting', [ns('Edit')], 'produksi')).toEqual({
      ok: false,
      pesan: '[kartu sudah berada di grup Produksi]',
    });
  });

  it('tahap terakhir (tanpa next_stages) tidak bisa dipindah', () => {
    expect(resolveGroupMove('Jadwal Posting', [], 'produksi').ok).toBe(false);
  });

  it('kalau ada >1 tujuan sah di grup target, dipilih yang paling awal di urutan grup', () => {
    expect(resolveGroupMove('Cek Brief AM', [ns('QC internal'), ns('Script')], 'pra_produksi').ok).toBe(false);
    expect(resolveGroupMove('X', [ns('Edit'), ns('Shooting')], 'produksi')).toMatchObject({ ok: true, to: 'Shooting' });
  });
});
