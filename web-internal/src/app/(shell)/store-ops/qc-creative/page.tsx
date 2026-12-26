'use client';

/**
 * Antrean QC Creative — Store Operation ("Administrative Assistant" dalam email
 * OD 22 Nov 2026). PR-A rantai QC Creative.
 *
 * Isi: aset yang DITERUSKAN AM/CRO untuk QC, lintas Brief, lengkap dengan info
 * klien, Brief (bisa dibuka read-only di baris ini — Store Ops tidak punya akses
 * ke halaman Brief Creative), jenis output + link, tanggal diteruskan, AM
 * pengirim, catatan AM. Centang → Notes → Loloskan (kembali ke AM untuk Approve
 * final) / Revisi (ke Leader Video, catatan wajib). Semua Store Operation
 * melihat antrean yang sama; AM boleh memilih PIC tertentu (kolom "Untuk").
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { isHttpUrl } from '@/lib/url';
import TahapTugasPanel from '@/components/TahapTugasPanel';
import { AKSI_REVIEW_STORE_OPS } from '@/lib/creative-tahap';
import type { AssetExecBatchReport } from '@/lib/creative';
import {
  canSeeStoreOpsQc,
  canStoreOpsDecide,
  fmtTanggalWib,
  listStoreOpsQcQueue,
  MSG_CATATAN_REVISI_WAJIB,
  revisiTanpaCatatan,
  storeOpsLolosBatch,
  storeOpsRevisiBatch,
  toQcRows,
  type StoreOpsQcItem,
} from '@/lib/creative-qc';

const MSG_PILIH = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';

export default function StoreOpsQcCreativePage() {
  const { role } = useAuth();
  const canSee = canSeeStoreOpsQc(role);
  const canDecide = canStoreOpsDecide(role);

  const [items, setItems] = useState<StoreOpsQcItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [bulkNote, setBulkNote] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<'lolos' | 'revisi' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{ aksi: 'lolos' | 'revisi'; r: AssetExecBatchReport } | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await listStoreOpsQcQueue();
      setItems(res.data);
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    if (canSee) load();
  }, [canSee, load]);

  if (!canSee) {
    return (
      <div className="stack">
        <h1>Antrean QC Creative</h1>
        <div className="alert alertInfo" role="status">Halaman ini untuk divisi Store Operation.</div>
      </div>
    );
  }

  const list = items ?? [];
  const picked = list.filter((i) => checked[i.asset_id]);

  async function run(aksi: 'lolos' | 'revisi') {
    setError(null);
    setReport(null);
    if (picked.length === 0) {
      setError(MSG_PILIH);
      return;
    }
    const ids = picked.map((i) => i.asset_id);
    if (aksi === 'revisi' && revisiTanpaCatatan(ids, notes).length > 0) {
      setError(`${MSG_CATATAN_REVISI_WAJIB} — kosong pada: ${revisiTanpaCatatan(ids, notes).join(', ')}`);
      return;
    }
    // Endpoint batch per Brief: kelompokkan, kirim satu per Brief. Satu Brief yang
    // gagal tidak menulis apa pun untuk Brief itu (all-or-nothing per Brief).
    const perBrief = new Map<string, string[]>();
    for (const i of picked) perBrief.set(i.brief_id, [...(perBrief.get(i.brief_id) ?? []), i.asset_id]);
    setBusy(aksi);
    const gabung: AssetExecBatchReport = { applied: 0, rejected: 0, brief_id: '', brief_status: '', rows: [], rejections: [] };
    try {
      for (const [briefId, assetIds] of perBrief) {
        const rows = toQcRows(assetIds, notes);
        const r = aksi === 'lolos' ? await storeOpsLolosBatch(briefId, rows) : await storeOpsRevisiBatch(briefId, rows);
        gabung.applied += r.applied;
        gabung.rejected += r.rejected;
        gabung.rows.push(...r.rows);
        gabung.rejections.push(...r.rejections);
      }
      setReport({ aksi, r: gabung });
      setChecked({});
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <div><Link href="/store-ops" className="muted">&larr; Kembali ke Store Operation</Link></div>
      <header className="pageHeader">
        <h1>Antrean QC Creative</h1>
        <p className="muted">
          Aset dari tim Creative yang diteruskan AM/CRO untuk dicek. <strong>Loloskan</strong> mengembalikan aset
          ke AM untuk Approve final. <strong>Revisi</strong> mengirim aset ke Leader Video untuk ditentukan PIC
          revisinya — <strong>catatan wajib</strong>. Bisa banyak sekaligus.
        </p>
      </header>

      {loadError && <div className="alert alertError" role="alert">{loadError}</div>}
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {report && report.r.rejected > 0 && (
        <div className="alert alertError" role="alert">
          <div>{report.r.rejected} baris ditolak (Brief yang bersangkutan tidak tersimpan):</div>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {report.r.rejections.map((x) => <li key={x.asset_id}>{x.asset_id}: {x.reason}</li>)}
          </ul>
        </div>
      )}
      {report && report.r.applied > 0 && (
        <div className="alert alertSuccess" role="status">
          {report.r.applied} aset {report.aksi === 'lolos' ? 'diloloskan dan dikembalikan ke AM' : 'dikembalikan ke Leader Video untuk revisi'}.
        </div>
      )}

      <section className="card">
        <div className="cardHeader">
          <h2>Menunggu QC ({list.length})</h2>
        </div>
        {items === null && !loadError ? (
          <div className="pageLoading">Memuat...</div>
        ) : list.length === 0 ? (
          <div className="emptyState">Tidak ada aset yang menunggu QC Store Operation.</div>
        ) : (
          <>
            {canDecide && (
              <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <button type="button" className="btn btnSecondary btnSm" onClick={() => setChecked(Object.fromEntries(list.map((i) => [i.asset_id, true])))}>Pilih semua</button>
                <button type="button" className="btn btnSecondary btnSm" onClick={() => setChecked({})}>Kosongkan</button>
                <input aria-label="Catatan untuk semua yang dicentang" type="text" style={{ flex: 1, minWidth: 220 }}
                  value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} placeholder="Catatan yang sama untuk semua yang dicentang" />
                <button type="button" className="btn btnSecondary btnSm" disabled={picked.length === 0 || bulkNote.trim() === ''}
                  onClick={() => setNotes((p) => ({ ...p, ...Object.fromEntries(picked.map((i) => [i.asset_id, bulkNote.trim()])) }))}>
                  Isi ke {picked.length} baris
                </button>
              </div>
            )}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    {canDecide && <th style={{ width: '4%' }}></th>}
                    <th>Klien</th>
                    <th>Brief</th>
                    <th>Output</th>
                    <th>Diteruskan</th>
                    <th>AM pengirim</th>
                    <th>Catatan AM</th>
                    {canDecide && <th>Notes</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.map((i) => (
                    <Fragment key={i.asset_id}>
                      <tr>
                        {canDecide && (
                          <td><input type="checkbox" aria-label={`Pilih ${i.asset_id}`} checked={!!checked[i.asset_id]}
                            onChange={(e) => setChecked((p) => ({ ...p, [i.asset_id]: e.target.checked }))} /></td>
                        )}
                        <td>{i.client_nama}<div className="muted" style={{ fontSize: 11 }}>{i.client_id}</div></td>
                        <td>
                          {i.brief_title}
                          <div className="muted" style={{ fontSize: 11 }}>{i.brief_id} · {i.deliverable_type} ({i.quantity_target})</div>
                          <button type="button" className="btn btnSecondary btnSm" style={{ marginTop: 4 }}
                            onClick={() => setOpen((p) => ({ ...p, [i.asset_id]: !p[i.asset_id] }))}>
                            {open[i.asset_id] ? 'Tutup detail Brief' : 'Detail Brief'}
                          </button>
                        </td>
                        <td>
                          {i.asset_type} #{i.sequence_no}
                          <div style={{ fontSize: 12 }}>
                            {isHttpUrl(i.output_link) ? <a href={i.output_link} target="_blank" rel="noreferrer">Buka link</a> : (i.output_link || '—')}
                          </div>
                          <div className="muted" style={{ fontSize: 11 }}>{i.asset_id}</div>
                        </td>
                        <td>{fmtTanggalWib(i.diteruskan_at)}</td>
                        <td>
                          {i.am_nama || i.am_id}
                          {i.ditugaskan_nama && <div className="muted" style={{ fontSize: 11 }}>Untuk: {i.ditugaskan_nama}</div>}
                        </td>
                        <td style={{ whiteSpace: 'pre-wrap' }}>{i.catatan_am || '—'}</td>
                        {canDecide && (
                          <td><input aria-label={`Notes ${i.asset_id}`} type="text" value={notes[i.asset_id] ?? ''}
                            onChange={(e) => setNotes((p) => ({ ...p, [i.asset_id]: e.target.value }))} placeholder="Wajib bila Revisi" /></td>
                        )}
                      </tr>
                      {open[i.asset_id] && (
                        <tr>
                          {canDecide && <td></td>}
                          <td colSpan={canDecide ? 7 : 6}>
                            <div className="grid2" style={{ fontSize: 13 }}>
                              <div><div className="muted" style={{ fontSize: 12 }}>Instruksi Brief</div><div style={{ whiteSpace: 'pre-wrap' }}>{i.brief_instruksi || '—'}</div></div>
                              <div><div className="muted" style={{ fontSize: 12 }}>Referensi</div>
                                {isHttpUrl(i.brief_referensi) ? <a href={i.brief_referensi} target="_blank" rel="noreferrer">Lihat</a> : (i.brief_referensi || '—')}</div>
                              <div><div className="muted" style={{ fontSize: 12 }}>Due Date Brief</div><div>{i.brief_due_date || '—'}</div></div>
                              <div><div className="muted" style={{ fontSize: 12 }}>Status aset</div><div>{i.status} · Di QC Store Ops</div></div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {canDecide && (
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button type="button" className="btn btnSecondary" disabled={busy !== null} onClick={() => run('revisi')}>
                  {busy === 'revisi' ? 'Memproses...' : `Revisi (${picked.length})`}
                </button>
                <button type="button" className="btn btnPrimary" disabled={busy !== null} onClick={() => run('lolos')}>
                  {busy === 'lolos' ? 'Memproses...' : `Loloskan (${picked.length} dipilih)`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* LSEB-28 — script yang DITERUSKAN AM/CRO untuk ditinjau Store Ops.
          Loloskan → kembali ke AM/CRO untuk putusan akhir; Revisi → langsung
          kembali ke Leader Video/penulis (catatan wajib). */}
      <TahapTugasPanel
        title="Antrean QC Script (diteruskan AM/CRO)"
        role={role}
        filter={{ tahap: ['script'], review_posisi: ['store_ops_qc'] }}
        aksiHanya={canDecide ? AKSI_REVIEW_STORE_OPS : []}
        description="Buka script di kolom Link Script. Loloskan → kembali ke AM/CRO pemilik klien untuk ditindaklanjuti; Revisi → kembali ke Leader Video (catatan wajib)."
        linkLabel="Link Script"
        emptyText="Tidak ada script yang menunggu QC Store Ops."
      />
    </div>
  );
}
