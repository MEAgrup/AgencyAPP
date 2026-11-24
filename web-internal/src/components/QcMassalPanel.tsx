'use client';

/**
 * Panel "QC Internal & Approve Massal" (PR-A — rantai QC Creative SMO → AM →
 * Store Ops, keputusan 2026-11-24-qc-creative-rantai-smo-storeops).
 *
 * Dua tabel, masing-masing milik peran berbeda:
 *   - "Perlu QC Internal" ([Submitted]) — SMO (Leader/Director cadangan):
 *       Loloskan QC → Review AM · Revisi → Kembalikan Aset ke Content Creator
 *   - "Perlu Approve AM" ([In Review]) — AM pemilik / Director:
 *       Approve · Revisi (ke Leader Video) · Teruskan ke Administrative
 *       Assistant (Store Ops) untuk QC. Baris "Di QC Store Ops" tidak bisa dicentang.
 *
 * Setiap baris punya kolom Notes. Opsional saat lolos/teruskan, WAJIB saat
 * revisi. Server memvalidasi semua baris (all-or-nothing) dan menjawab laporan
 * per baris; tombol di sini hanya menyembunyikan yang jelas tidak bisa dipakai.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { isHttpUrl } from '@/lib/url';
import { useAssignableEmployees } from '@/lib/directory';
import type { Role } from '@/lib/types';
import {
  ASSET_IN_REVIEW,
  ASSET_SUBMITTED,
  type Asset,
  type AssetExecBatchReport,
} from '@/lib/creative';
import {
  amApproveBatch,
  amRevisiBatch,
  canAmDecide,
  canQcInternal,
  fmtTanggalWib,
  KEPUTUSAN_LABEL,
  LANGKAH_LABEL,
  listBriefQcStatus,
  MSG_CATATAN_REVISI_WAJIB,
  POSISI_LABEL,
  qcLolosBatch,
  qcRevisiBatch,
  revisiTanpaCatatan,
  STORE_OPS_DIVISION,
  teruskanStoreOpsBatch,
  toQcRows,
  type AssetQcStatus,
  type QcBarisInput,
  type QcPosisi,
} from '@/lib/creative-qc';

const MSG_PILIH = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';

interface Props {
  briefId: string;
  assets: Asset[];
  role: Role | null;
  peran: readonly string[];
  onChanged: () => Promise<void> | void;
}

type Aksi = 'qc_lolos' | 'qc_revisi' | 'am_approve' | 'am_revisi' | 'teruskan';

export default function QcMassalPanel({ briefId, assets, role, peran, onChanged }: Props) {
  const showQc = canQcInternal(role, peran);
  const showAm = canAmDecide(role);

  const [qc, setQc] = useState<Record<string, AssetQcStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [qcChecked, setQcChecked] = useState<Record<string, boolean>>({});
  const [amChecked, setAmChecked] = useState<Record<string, boolean>>({});
  const [bulkNoteQc, setBulkNoteQc] = useState('');
  const [bulkNoteAm, setBulkNoteAm] = useState('');
  const [ditugaskanKe, setDitugaskanKe] = useState('');
  const [busy, setBusy] = useState<Aksi | null>(null);
  const [error, setError] = useState<{ where: 'qc' | 'am'; msg: string } | null>(null);
  const [report, setReport] = useState<{ where: 'qc' | 'am'; aksi: Aksi; r: AssetExecBatchReport } | null>(null);
  const [openRiwayat, setOpenRiwayat] = useState<Record<string, boolean>>({});

  const { employees: storeOps } = useAssignableEmployees(STORE_OPS_DIVISION, undefined, showAm);

  const loadQc = useCallback(async () => {
    try {
      const res = await listBriefQcStatus(briefId);
      setQc(Object.fromEntries(res.data.map((s) => [s.asset_id, s])));
    } catch {
      setQc({}); // posisi tak terbaca → semua dianggap "Menunggu Review AM"; server tetap menjaga
    }
  }, [briefId]);

  useEffect(() => {
    loadQc();
  }, [loadQc, assets]);

  const qcRows = assets.filter((a) => a.status === ASSET_SUBMITTED).sort((a, b) => a.sequence_no - b.sequence_no);
  const amRows = assets.filter((a) => a.status === ASSET_IN_REVIEW).sort((a, b) => a.sequence_no - b.sequence_no);
  const posisiOf = (id: string): QcPosisi => qc[id]?.posisi ?? 'am_review';
  const amSelectable = amRows.filter((a) => posisiOf(a.id) !== 'store_ops_qc');

  if (!((showQc && qcRows.length > 0) || (showAm && amRows.length > 0))) {
    return null;
  }

  const picked = (checked: Record<string, boolean>, rows: Asset[]) => rows.filter((a) => checked[a.id]).map((a) => a.id);

  function applyBulkNote(ids: string[], text: string) {
    setNotes((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = text;
      return next;
    });
  }

  async function run(where: 'qc' | 'am', aksi: Aksi, ids: string[]) {
    setError(null);
    setReport(null);
    if (ids.length === 0) {
      setError({ where, msg: MSG_PILIH });
      return;
    }
    const isRevisi = aksi === 'qc_revisi' || aksi === 'am_revisi';
    if (isRevisi && revisiTanpaCatatan(ids, notes).length > 0) {
      setError({ where, msg: `${MSG_CATATAN_REVISI_WAJIB} — kosong pada: ${revisiTanpaCatatan(ids, notes).join(', ')}` });
      return;
    }
    const rows: QcBarisInput[] = toQcRows(ids, notes);
    setBusy(aksi);
    try {
      let r: AssetExecBatchReport;
      switch (aksi) {
        case 'qc_lolos': r = await qcLolosBatch(briefId, rows); break;
        case 'qc_revisi': r = await qcRevisiBatch(briefId, rows); break;
        case 'am_approve': r = await amApproveBatch(briefId, rows); break;
        case 'am_revisi': r = await amRevisiBatch(briefId, rows); break;
        case 'teruskan': r = await teruskanStoreOpsBatch(briefId, rows, ditugaskanKe); break;
      }
      setReport({ where, aksi, r });
      if (r.rejected === 0) {
        if (where === 'qc') setQcChecked({});
        else setAmChecked({});
        setNotes((prev) => {
          const next = { ...prev };
          for (const id of ids) delete next[id];
          return next;
        });
        await onChanged();
        await loadQc();
      }
    } catch (err) {
      setError({ where, msg: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  const SUKSES: Record<Aksi, string> = {
    qc_lolos: 'Asset lolos QC dan diteruskan ke Review AM.',
    qc_revisi: 'Asset dikembalikan ke Content Creator untuk revisi.',
    am_approve: 'Asset disetujui.',
    am_revisi: 'Asset dikembalikan ke Leader Video untuk revisi.',
    teruskan: 'Asset diteruskan ke Store Operation untuk QC.',
  };

  function feedback(where: 'qc' | 'am') {
    return (
      <>
        {error?.where === where && <div className="alert alertError" role="alert">{error.msg}</div>}
        {report?.where === where && report.r.rejected > 0 && (
          <div className="alert alertError" role="alert">
            <div>{report.r.rejected} baris ditolak — tidak ada yang tersimpan, perbaiki lalu coba lagi:</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {report.r.rejections.map((x) => (
                <li key={x.asset_id}>Baris {x.row_number} ({x.asset_id}): {x.reason}</li>
              ))}
            </ul>
          </div>
        )}
        {report?.where === where && report.r.rejected === 0 && (
          <div className="alert alertSuccess" role="status">{report.r.applied} {SUKSES[report.aksi]}</div>
        )}
      </>
    );
  }

  function riwayat(id: string) {
    const list = qc[id]?.riwayat ?? [];
    if (list.length === 0) return <div className="muted" style={{ fontSize: 12 }}>Belum ada riwayat QC.</div>;
    return (
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
        {list.map((l) => (
          <li key={l.id}>
            <strong>{LANGKAH_LABEL[l.langkah] ?? l.langkah}: {KEPUTUSAN_LABEL[l.keputusan] ?? l.keputusan}</strong>
            {' — '}{l.actor_nama || l.actor_id}, {fmtTanggalWib(l.created_at)}
            {l.catatan && <> · &ldquo;{l.catatan}&rdquo;</>}
            {l.output_link_snapshot && isHttpUrl(l.output_link_snapshot) && (
              <> · <a href={l.output_link_snapshot} target="_blank" rel="noreferrer">versi diperiksa</a></>
            )}
          </li>
        ))}
      </ul>
    );
  }

  function linkCell(a: Asset) {
    return a.output_link && isHttpUrl(a.output_link)
      ? <a href={a.output_link} target="_blank" rel="noreferrer">Lihat</a>
      : <>{a.output_link || '—'}</>;
  }

  function notesCell(a: Asset, disabled = false) {
    return (
      <input
        aria-label={`Notes ${a.id}`}
        type="text"
        value={notes[a.id] ?? ''}
        disabled={disabled}
        onChange={(e) => setNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
        placeholder="Catatan (wajib bila Revisi)"
      />
    );
  }

  const qcPicked = picked(qcChecked, qcRows);
  const amPicked = picked(amChecked, amSelectable);

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>QC Internal &amp; Approve Massal</h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Centang Asset, isi <strong>Notes</strong> (opsional saat meloloskan, <strong>wajib saat Revisi</strong>),
        lalu klik tombol. <strong>QC internal</strong> dipegang <strong>Social Media Officer (SMO)</strong>;
        Leader Video tetap bisa sebagai cadangan. <strong>Approve</strong> hanya AM/CRO pemilik klien — AM juga
        bisa mengembalikan (Revisi ke Leader Video) atau meneruskan Asset ke <strong>Administrative Assistant
        (Store Ops)</strong> untuk QC. Satu baris gagal &rArr; tidak ada yang tersimpan.
      </p>

      {showQc && qcRows.length > 0 && (
        <div className="stack" style={{ marginBottom: 20 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Perlu QC Internal ({qcRows.length})</h3>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btnSecondary btnSm" onClick={() => setQcChecked(Object.fromEntries(qcRows.map((a) => [a.id, true])))}>Pilih semua</button>
              <button type="button" className="btn btnSecondary btnSm" onClick={() => setQcChecked({})}>Kosongkan</button>
            </div>
          </div>
          {feedback('qc')}
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input aria-label="Catatan untuk semua yang dicentang (QC)" type="text" style={{ flex: 1, minWidth: 220 }}
              value={bulkNoteQc} onChange={(e) => setBulkNoteQc(e.target.value)} placeholder="Catatan yang sama untuk semua yang dicentang" />
            <button type="button" className="btn btnSecondary btnSm" disabled={qcPicked.length === 0 || bulkNoteQc.trim() === ''}
              onClick={() => applyBulkNote(qcPicked, bulkNoteQc.trim())}>Isi ke {qcPicked.length} baris</button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th style={{ width: '4%' }}></th><th>Urutan</th><th>ID</th><th>PIC</th><th>Link Output</th><th>Notes</th><th></th></tr>
              </thead>
              <tbody>
                {qcRows.map((a) => (
                  <Fragment key={a.id}>
                    <tr>
                      <td><input type="checkbox" aria-label={`Pilih ${a.id} untuk QC`} checked={!!qcChecked[a.id]}
                        onChange={(e) => setQcChecked((p) => ({ ...p, [a.id]: e.target.checked }))} /></td>
                      <td>{a.sequence_no}</td>
                      <td><Link href={`/creative/assets/${a.id}`}>{a.id}</Link></td>
                      <td>{a.assigned_pic || '—'}</td>
                      <td>{linkCell(a)}</td>
                      <td>{notesCell(a)}</td>
                      <td><button type="button" className="btn btnSecondary btnSm" onClick={() => setOpenRiwayat((p) => ({ ...p, [a.id]: !p[a.id] }))}>Riwayat</button></td>
                    </tr>
                    {openRiwayat[a.id] && <tr><td></td><td colSpan={6}>{riwayat(a.id)}</td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btnSecondary" disabled={busy !== null} onClick={() => run('qc', 'qc_revisi', qcPicked)}>
              {busy === 'qc_revisi' ? 'Memproses...' : `Revisi → Kembalikan Aset ke Content Creator (${qcPicked.length})`}
            </button>
            <button type="button" className="btn btnPrimary" disabled={busy !== null} onClick={() => run('qc', 'qc_lolos', qcPicked)}>
              {busy === 'qc_lolos' ? 'Memproses...' : `Loloskan QC → Review AM (${qcPicked.length} dipilih)`}
            </button>
          </div>
        </div>
      )}

      {showAm && amRows.length > 0 && (
        <div className="stack">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Perlu Approve AM ({amRows.length})</h3>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btnSecondary btnSm" onClick={() => setAmChecked(Object.fromEntries(amSelectable.map((a) => [a.id, true])))}>Pilih semua</button>
              <button type="button" className="btn btnSecondary btnSm" onClick={() => setAmChecked({})}>Kosongkan</button>
            </div>
          </div>
          {feedback('am')}
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input aria-label="Catatan untuk semua yang dicentang (AM)" type="text" style={{ flex: 1, minWidth: 220 }}
              value={bulkNoteAm} onChange={(e) => setBulkNoteAm(e.target.value)} placeholder="Catatan yang sama untuk semua yang dicentang" />
            <button type="button" className="btn btnSecondary btnSm" disabled={amPicked.length === 0 || bulkNoteAm.trim() === ''}
              onClick={() => applyBulkNote(amPicked, bulkNoteAm.trim())}>Isi ke {amPicked.length} baris</button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th style={{ width: '4%' }}></th><th>Urutan</th><th>ID</th><th>PIC</th><th>Link Output</th><th>Posisi</th><th>Notes</th><th></th></tr>
              </thead>
              <tbody>
                {amRows.map((a) => {
                  const pos = posisiOf(a.id);
                  const locked = pos === 'store_ops_qc';
                  return (
                    <Fragment key={a.id}>
                      <tr>
                        <td><input type="checkbox" aria-label={`Pilih ${a.id} untuk keputusan AM`} disabled={locked}
                          checked={!locked && !!amChecked[a.id]} onChange={(e) => setAmChecked((p) => ({ ...p, [a.id]: e.target.checked }))} /></td>
                        <td>{a.sequence_no}</td>
                        <td><Link href={`/creative/assets/${a.id}`}>{a.id}</Link></td>
                        <td>{a.assigned_pic || '—'}</td>
                        <td>{linkCell(a)}</td>
                        <td>
                          <span className={`badge ${pos === 'store_ops_qc' ? 'badge-purple' : pos === 'am_final' ? 'badge-green' : 'badge-blue'}`}>
                            {POSISI_LABEL[pos]}
                          </span>
                        </td>
                        <td>{notesCell(a, locked)}</td>
                        <td><button type="button" className="btn btnSecondary btnSm" onClick={() => setOpenRiwayat((p) => ({ ...p, [a.id]: !p[a.id] }))}>Riwayat</button></td>
                      </tr>
                      {openRiwayat[a.id] && <tr><td></td><td colSpan={7}>{riwayat(a.id)}</td></tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
            <label htmlFor="qc-ditugaskan" className="muted" style={{ fontSize: 12 }}>PIC Store Ops (opsional)</label>
            <select id="qc-ditugaskan" value={ditugaskanKe} onChange={(e) => setDitugaskanKe(e.target.value)}>
              <option value="">Semua Store Operation</option>
              {(storeOps ?? []).filter((e) => e.division === STORE_OPS_DIVISION).map((e) => (
                <option key={e.employee_id} value={e.employee_id}>{e.nama}</option>
              ))}
            </select>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btnSecondary" disabled={busy !== null} onClick={() => run('am', 'teruskan', amPicked)}>
              {busy === 'teruskan' ? 'Memproses...' : `Teruskan ke Administrative Assistant (Store Ops) untuk QC (${amPicked.length})`}
            </button>
            <button type="button" className="btn btnSecondary" disabled={busy !== null} onClick={() => run('am', 'am_revisi', amPicked)}>
              {busy === 'am_revisi' ? 'Memproses...' : `Revisi (ke Leader Video) (${amPicked.length})`}
            </button>
            <button type="button" className="btn btnPrimary" disabled={busy !== null} onClick={() => run('am', 'am_approve', amPicked)}>
              {busy === 'am_approve' ? 'Memproses...' : `Approve (${amPicked.length} dipilih)`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
