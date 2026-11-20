'use client';

// M16 — Tahapan Produksi Brief + lead time (LT-28). Shared by the AM view
// (account/briefs/[id]) and the execution-division views (creative/kol
// briefs/[id]) so there is ONE rendering of the timeline, not three.
//
// Read-only timeline (PRD §7 Success Metric 1: "AM bisa menyebutkan tanpa
// bertanya ke divisi tahap mana yang sedang berjalan dan sudah berapa hari
// kerja") + the Cek Brief AM intake decision (PRD §2 Rule 10) when the
// caller says the viewer may act on it, + advancing to the next tahap
// (LT-60 — `advanceStage` reads its valid destinations off `next_stages`,
// which the server derives straight from `sm_edges`; never guessed from
// `stages` ordering, so a pipeline that later grows a real branch beyond
// `Cek Brief AM` still renders correctly here). `next_stages` never
// includes the `Brief Dikembalikan ke AM` edge — that one is `reviewBrief`'s,
// shown only in the Cek Brief AM block below, never both at once.
//
// LT-4 (pemilik 2026-08-29): the returned Brief is no longer a dead-end — the
// edge BACK to `Cek Brief AM` is gate_pihak='AM', so it is the owning AM who
// drives it, not the division. `canReview`/`canAdvance` are both division
// gates and never cover an AM, hence `isAmOwner` below.
//
// BRIEF-KEMBALI-SIKLUS (pemilik 2026-09-30): the resend now goes through
// `POST /briefs/{id}/kirim-ulang` (revisi isi + catatan) — the form lives in
// `BriefRevisiPanel`, rendered by the AM's page. This panel only shows the
// HOLD state + the full putaran history, and re-opens the Terima/Kembalikan
// decision for the division once the AM has resent (`intake_state='menunggu'`).

import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { advanceBriefStage, getBriefStage, reviewBriefStage, type StageOverview } from '@/lib/stage';
import { groupOfOverview, groupOfStage, resolveGroupMove } from '@/lib/stage-groups';
import { StageGroupBadge, StageGroupStepper } from '@/components/StageGroup';

/** briefs.production_stage value the division parks a rejected Brief at (M16 LT-22). */
const STAGE_RETURNED = 'Brief Dikembalikan ke AM';

const STATUS_BADGE: Record<string, string> = {
  belum_mulai: 'badge-gray',
  tepat_waktu: 'badge-green',
  mendekati_batas: 'badge-amber',
  terlambat: 'badge-red',
  tidak_berlaku: 'badge-darkgray',
};

const STATUS_LABEL: Record<string, string> = {
  belum_mulai: 'Belum Mulai',
  tepat_waktu: 'Tepat Waktu',
  mendekati_batas: 'Mendekati Batas',
  terlambat: 'Terlambat',
  tidak_berlaku: 'N/A',
};

function StatusPill({ status }: { status: string }) {
  return <span className={`badge ${STATUS_BADGE[status] ?? 'badge-gray'}`}>{STATUS_LABEL[status] ?? status}</span>;
}

function fmtHari(n: number | null): string {
  if (n === null) return '—';
  return `${n} hk`;
}

const REASON_CODES: Record<string, string[]> = {
  Creative: ['Brief kurang jelas', 'Sampel belum diterima', 'Talent tidak tersedia', 'Properti tidak tersedia', 'Lokasi butuh approval'],
  KOL: ['Brief kurang jelas', 'Data tidak lengkap'],
};

export default function StageTimelinePanel({
  briefId,
  assignedDivision,
  canReview,
  canAdvance = canReview,
  isAmOwner = false,
  refreshKey = 0,
  revisiHref,
  tampilkanTahapInternal = true,
}: {
  briefId: string;
  /** brief.assigned_division — picks the alasan_kode list for "Dikembalikan". */
  assignedDivision: string;
  /** true when the viewer is division staff/lead (or Director) for this Brief — shows the Cek Brief AM actions. */
  canReview: boolean;
  /**
   * true when the viewer may drive `advanceStage` (LT-60) — shown once the
   * intake decision is out of the way. Separate from `canReview` because the
   * two backend gates differ once a PIC is assigned (`canExecuteStage`
   * restricts to that PIC or the lead; `canReviewBrief` does not) — most
   * callers pass the same boolean today, so this defaults to `canReview`
   * rather than making every existing page pass it explicitly.
   */
  canAdvance?: boolean;
  /**
   * LT-4 — true when the viewer is an Account-side reviewer (the Brief's AM, or
   * Director). Used ONLY to surface the "kirim ulang" action while the Brief
   * sits at `Brief Dikembalikan ke AM`, whose out-edge is gate_pihak='AM'. The
   * server checks actual ownership (`stage.advanceStage`), so a non-owning
   * Account viewer gets the verbatim BI 403 rather than a hidden button.
   */
  isAmOwner?: boolean;
  /** Bump to force a reload (e.g. after the AM resent the Brief elsewhere on the page). */
  refreshKey?: number;
  /** Where the AM revises & resends a held Brief, when that form is NOT on this page. */
  revisiHref?: string;
  /**
   * Pipeline Creative saja (3 grup, permintaan Boy 2026-11-19): false = staff —
   * header & tombol berbicara dalam grup, tabel 9 tahap internal dilipat.
   * true (default) = Leader/QC/AM — tahap internal tetap tampil terbuka.
   * Pipeline lain tidak terpengaruh prop ini sama sekali.
   */
  tampilkanTahapInternal?: boolean;
}) {
  const [overview, setOverview] = useState<StageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [catatan, setCatatan] = useState('');
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setOverview(await getBriefStage(briefId));
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [briefId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function handleAccept() {
    setActionError(null);
    setSubmitting(true);
    try {
      await reviewBriefStage(briefId, { keputusan: 'Diterima' });
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdvance(to: string) {
    setActionError(null);
    setSubmitting(true);
    try {
      await advanceBriefStage(briefId, to);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReturn() {
    if (!reasonCode) {
      setActionError('[alasan pengembalian wajib diisi]');
      return;
    }
    setActionError(null);
    setSubmitting(true);
    try {
      await reviewBriefStage(briefId, { keputusan: 'Dikembalikan', alasan_kode: reasonCode, catatan });
      setShowReturnForm(false);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section className="card">
        <div className="cardHeader"><h2>Tahapan Produksi</h2></div>
        <div className="muted">Memuat...</div>
      </section>
    );
  }

  if (loadError || !overview) {
    return (
      <section className="card">
        <div className="cardHeader"><h2>Tahapan Produksi</h2></div>
        <div className="alert alertError" role="alert">{loadError ?? 'Data tahapan tidak ditemukan.'}</div>
      </section>
    );
  }

  const reasons = REASON_CODES[assignedDivision] ?? ['Brief kurang jelas'];
  // Gerbang intake M16 Rule 10 — "wajib di SEMUA divisi", termasuk yang belum
  // punya pipeline tahapan (Rule 12; hari ini Store Operation, LT-2).
  //
  // Menguncinya pada `production_stage === 'Cek Brief AM'` SAJA membuatnya mati
  // untuk divisi tanpa pipeline: kolom itu NULL bagi mereka, jadi tombolnya
  // tidak pernah muncul dan "wajib di semua divisi" tidak berlaku justru di
  // divisi yang paling butuh. Sisi server sudah lebih dulu benar —
  // `stage.reviewBrief` mencatat baris `brief_review` (keputusan + alasan) lalu
  // MELEWATI transisi tahapan ketika `stagePipelineCode` null. Yang tertinggal
  // hanya kondisi di sini.
  //
  // BRIEF-KEMBALI-SIKLUS: `intake_state` (server, `private.brief_intake_state`)
  // menggantikan `review === null` — sesudah AM mengirim ulang, putaran baru
  // terbuka dan keputusan divisi dibutuhkan LAGI walaupun `review` terisi.
  const pendingReview =
    overview.intake_state === 'menunggu'
    && (overview.production_stage === 'Cek Brief AM' || overview.stage_pipeline_code === null);
  const onHold = overview.intake_state === 'dikembalikan';
  // LT-4: the only stage an AM drives out of. Everything else stays on the
  // division gate the caller passed.
  const mayAdvance = canAdvance || (isAmOwner && overview.production_stage === STAGE_RETURNED);
  // 3 grup tampilan — null untuk pipeline selain Creative (render lama apa adanya).
  const grup = groupOfOverview(overview);
  const lipatTabel = grup !== null && !tampilkanTahapInternal;

  // Tombol maju: tetap SATU edge `next_stages` (sm_edges) per tombol. Kalau
  // tujuannya jatuh di grup lain, tombolnya berbunyi "Pindah ke <grup>" dan
  // tujuannya dipilih `resolveGroupMove` — tidak ada lompatan tahap.
  function labelMaju(ns: { stage_code: string; label: string }): string {
    if (grup === null) return `Lanjutkan ke ${ns.label}`;
    const tg = groupOfStage(ns.stage_code);
    if (tg && tg.key !== grup.key) {
      const mv = resolveGroupMove(overview!.production_stage, overview!.next_stages, tg.key);
      if (mv.ok && mv.to === ns.stage_code) return `Pindah ke ${tg.label} (${ns.label})`;
    }
    return `Lanjutkan ke ${ns.label}`;
  }

  const tabelTahap = (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Tahap</th>
            <th>Masuk</th>
            <th>Keluar</th>
            <th>Hari Kerja</th>
            <th>Target</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {overview.stages.map((s) => (
            <tr key={s.stage_code} style={s.stage_code === overview.tahap_aktif ? { fontWeight: 600 } : undefined}>
              <td>
                {s.label}
                {s.gate_pihak && <span className="muted" style={{ fontSize: 11 }}> ({s.gate_pihak === 'KLIEN' ? 'gate klien' : 'gate AM'})</span>}
              </td>
              <td>{s.masuk_pada ? new Date(s.masuk_pada).toLocaleDateString('id-ID') : '—'}</td>
              <td>{s.keluar_pada ? new Date(s.keluar_pada).toLocaleDateString('id-ID') : '—'}</td>
              <td>{fmtHari(s.hari_kerja)}</td>
              <td>{s.target_hari_kerja === null ? 'N/A' : `${s.target_hari_kerja} hk`}</td>
              <td><StatusPill status={s.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Tahapan Produksi</h2>
        {grup !== null ? (
          <StageGroupBadge group={grup} internal={tampilkanTahapInternal ? (overview.tahap_aktif ?? overview.production_stage) : null} />
        ) : (
          overview.production_stage && <span className="badge badge-blue">{overview.production_stage}</span>
        )}
        {overview.stage_pipeline_code === null && <span className="muted">Divisi ini belum punya pipeline tahapan.</span>}
      </div>

      {grup !== null && <StageGroupStepper current={grup} />}

      <div className="grid2">
        <div>
          <div className="muted" style={{ fontSize: 12 }}>AM kirim &rarr; divisi merespons</div>
          <div>{fmtHari(overview.intake.hari_kerja)}{overview.intake.keluar_pada ? '' : ' (berjalan)'}</div>
        </div>
        {overview.total_hari_kerja !== null && (
          <div>
            <div className="muted" style={{ fontSize: 12 }}>
              Total Lead Time &middot; <span title="Sum hari kerja seluruh tahap, gate KLIEN dikeluarkan">🔒 read-only</span>
            </div>
            <div>{fmtHari(overview.total_hari_kerja)}</div>
          </div>
        )}
      </div>

      {onHold && (
        <div className="alert alertError" role="status">
          <strong>Status: Hold</strong> — brief dikembalikan ke AM
          {overview.review?.alasan_kode && ` (${overview.review.alasan_kode})`}.
          {' '}Menunggu AM merevisi &amp; mengirim ulang brief; divisi belum bisa memprosesnya.
          {overview.review?.catatan && <div className="muted">Catatan divisi: {overview.review.catatan}</div>}
          {isAmOwner && revisiHref && (
            <div style={{ marginTop: 6 }}>
              <a href={revisiHref}>Revisi &amp; Kirim Ulang Brief &rarr;</a>
            </div>
          )}
        </div>
      )}

      {!onHold && overview.review && (
        <div className={`alert ${overview.review.keputusan === 'Diterima' ? 'alertSuccess' : 'alertInfo'}`}>
          Cek Brief AM{overview.review.putaran > 1 ? ` (putaran ${overview.review.putaran})` : ''}:{' '}
          <strong>{overview.review.keputusan}</strong>
          {overview.review.alasan_kode && ` — ${overview.review.alasan_kode}`}
          {overview.intake_state === 'menunggu' && ' — brief sudah direvisi & dikirim ulang AM, menunggu keputusan divisi.'}
          {overview.review.catatan && <div className="muted">{overview.review.catatan}</div>}
        </div>
      )}

      {(overview.reviews.length > 1 || overview.kirim_ulang.length > 0) && (
        <details>
          <summary className="muted">Riwayat pengembalian &amp; kiriman ulang ({overview.reviews.length} putaran)</summary>
          <ul style={{ marginTop: 6 }}>
            {overview.reviews.map((rv) => {
              const k = overview.kirim_ulang.find((x) => x.putaran === rv.putaran);
              return (
                <li key={rv.putaran} style={{ marginBottom: 6 }}>
                  <strong>Putaran {rv.putaran}</strong> — divisi: {rv.keputusan}
                  {rv.alasan_kode && ` (${rv.alasan_kode})`} · {new Date(rv.created_at).toLocaleString('id-ID')}
                  {rv.catatan && <div className="muted">{rv.catatan}</div>}
                  {k && (
                    <div>
                      AM kirim ulang · {new Date(k.created_at).toLocaleString('id-ID')}
                      <div className="muted">Catatan revisi: {k.catatan}</div>
                      {Object.keys(k.perubahan).length > 0 && (
                        <div className="muted" style={{ fontSize: 12 }}>
                          Diubah: {Object.keys(k.perubahan).join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {canReview && pendingReview && (
        <div className="stack" style={{ gap: 10 }}>
          {actionError && <div className="alert alertError" role="alert">{actionError}</div>}
          {!showReturnForm ? (
            <div className="row" style={{ gap: 10 }}>
              <button type="button" className="btn btnPrimary" disabled={submitting} onClick={handleAccept}>
                {submitting ? 'Memproses...' : 'Terima & Proses'}
              </button>
              <button type="button" className="btn btnSecondary" disabled={submitting} onClick={() => setShowReturnForm(true)}>
                Brief Dikembalikan ke AM
              </button>
            </div>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              <select className="input" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
                <option value="">Pilih alasan pengembalian…</option>
                {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <textarea className="input" placeholder="Catatan (opsional)" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
              <div className="row" style={{ gap: 10 }}>
                <button type="button" className="btn btnPrimary" disabled={submitting} onClick={handleReturn}>
                  {submitting ? 'Memproses...' : 'Kirim Pengembalian'}
                </button>
                <button type="button" className="btn btnSecondary" disabled={submitting} onClick={() => setShowReturnForm(false)}>
                  Batal
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {mayAdvance && !pendingReview && overview.next_stages.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          {actionError && <div className="alert alertError" role="alert">{actionError}</div>}
          <div className="row" style={{ gap: 10 }}>
            {overview.next_stages.map((ns) => (
              <button
                key={ns.stage_code}
                type="button"
                className="btn btnPrimary"
                disabled={submitting}
                onClick={() => handleAdvance(ns.stage_code)}
              >
                {submitting ? 'Memproses...' : labelMaju(ns)}
              </button>
            ))}
          </div>
        </div>
      )}

      {overview.stages.length > 0 && (lipatTabel ? (
        <details>
          <summary className="muted">Detail tahap internal ({overview.stages.length})</summary>
          {tabelTahap}
        </details>
      ) : tabelTahap)}
    </section>
  );
}
