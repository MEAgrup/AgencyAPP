'use client';

/**
 * Tampilan 3 grup tahapan Creative (lihat `@/lib/stage-groups`). Murni
 * presentasi — tidak ada fetch, tidak ada tulisan.
 */

import { CREATIVE_STAGE_GROUPS, TOTAL_GROUPS, type StageGroup } from '@/lib/stage-groups';

const GROUP_BADGE: Record<string, string> = {
  pra_produksi: 'badge-gray',
  produksi: 'badge-blue',
  pasca_produksi_qc: 'badge-green',
};

/** Badge grup + progres "n/3". `internal` (opsional) ditampilkan kecil di bawahnya — untuk Leader/QC. */
export function StageGroupBadge({ group, internal }: { group: StageGroup | null; internal?: string | null }) {
  if (!group) return <span className="muted">—</span>;
  return (
    <span data-testid="stage-group" title={internal ? `Tahap internal: ${internal}` : undefined}>
      <span className={`badge ${GROUP_BADGE[group.key] ?? 'badge-gray'}`}>
        {group.nomor}/{TOTAL_GROUPS} · {group.label}
      </span>
      {internal && (
        <div className="muted" style={{ fontSize: 11 }}>{internal}</div>
      )}
    </span>
  );
}

/** Indikator progres 3 langkah; grup sekarang tebal, grup yang sudah lewat bertanda ✓. */
export function StageGroupStepper({ current }: { current: StageGroup | null }) {
  return (
    <ol
      aria-label="Progres tahapan"
      className="row"
      style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', gap: 8, flexWrap: 'wrap' }}
    >
      {CREATIVE_STAGE_GROUPS.map((g) => {
        const done = current !== null && g.nomor < current.nomor;
        const active = current !== null && g.nomor === current.nomor;
        return (
          <li
            key={g.key}
            aria-current={active ? 'step' : undefined}
            className={`badge ${active ? GROUP_BADGE[g.key] : done ? 'badge-green' : 'badge-gray'}`}
            style={{ fontWeight: active ? 700 : 400, opacity: active || done ? 1 : 0.6 }}
          >
            {done ? '✓ ' : `${g.nomor}. `}{g.label}
          </li>
        );
      })}
    </ol>
  );
}
