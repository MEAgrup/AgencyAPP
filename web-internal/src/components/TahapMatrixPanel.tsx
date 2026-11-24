'use client';

/**
 * "Tugas per Tahap" di detail Brief (PR-B): matriks output × tahap. Tiap sel
 * menunjukkan PIC + status tugas tahap itu. Leader mencentang output, memilih
 * tahap, PIC (disaring per peran), deadline & instruksi → Tugaskan massal.
 * Memilih tahap yang sudah punya PIC = MENGALIHKAN PIC (riwayat tercatat).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { listPeranPic, type PeranPicRow } from '@/lib/creative-qc';
import {
  assignTahap, canAssignTahap, listBriefTahapTugas, PERAN_PIC_TAHAP, statusBadgeClass, TAHAP, TAHAP_LABEL,
  TAHAP_LEVEL_BRIEF, TAHAP_PER_ASET, type Tahap, type TahapTugas,
} from '@/lib/creative-tahap';
import type { Role } from '@/lib/types';

interface Props {
  briefId: string;
  assets: readonly { id: string; sequence_no: number }[];
  role: Role | null;
}

function sel(t: TahapTugas | undefined) {
  if (!t) return <span className="muted">—</span>;
  return (
    <>
      <div style={{ fontSize: 12 }}>{t.pic_nama || '—'}</div>
      <span className={statusBadgeClass(t.status_efektif)} style={{ fontSize: 11 }}>{t.status_efektif}</span>
      {t.overdue && <span className="badge badge-red" style={{ fontSize: 11, marginLeft: 4 }}>Terlambat</span>}
    </>
  );
}

export default function TahapMatrixPanel({ briefId, assets, role }: Props) {
  const [tugas, setTugas] = useState<TahapTugas[] | null>(null);
  const [pics, setPics] = useState<PeranPicRow[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [tahap, setTahap] = useState<Tahap>('script');
  const [pic, setPic] = useState('');
  const [due, setDue] = useState('');
  const [instruksi, setInstruksi] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canAssign = canAssignTahap(role);

  const load = useCallback(async () => {
    try {
      setTugas((await listBriefTahapTugas(briefId)).data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [briefId]);

  useEffect(() => {
    load();
    if (canAssign) listPeranPic().then((r) => setPics(r.data)).catch(() => setPics([]));
  }, [load, canAssign]);

  const byKey = useMemo(() => {
    const m = new Map<string, TahapTugas>();
    for (const t of tugas ?? []) m.set(`${t.asset_id ?? ''}|${t.tahap}`, t);
    return m;
  }, [tugas]);
  const picOptions = pics.filter((p) => p.peran.some((x) => PERAN_PIC_TAHAP[tahap].includes(x)));
  const levelBrief = TAHAP_LEVEL_BRIEF.includes(tahap);
  const picked = assets.filter((a) => checked[a.id]).map((a) => a.id);

  async function tugaskan() {
    if (pic === '') {
      setError('[pilih PIC terlebih dahulu]');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await assignTahap(briefId, {
        tahap, asset_ids: levelBrief ? [] : picked, pic_employee_id: pic,
        ...(due !== '' ? { due_date: due } : {}),
        ...(instruksi.trim() !== '' ? { instruksi: instruksi.trim() } : {}),
      });
      setOk(`${res.data.length} tugas ${TAHAP_LABEL[tahap]} disimpan.`);
      setChecked({});
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="cardHeader"><h2>Tugas per Tahap</h2></div>
      <p className="muted" style={{ fontSize: 13 }}>
        Satu Brief, banyak output, tiap tahap bisa dipegang PIC berbeda. Content Guideline &amp; Content Idea
        berlaku untuk seluruh Brief; Script, Shooting, Editing &amp; Posting per output.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {ok && <div className="alert alertSuccess" role="status">{ok}</div>}
      {canAssign && (
        <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label>Tahap{' '}
            <select aria-label="Tahap" value={tahap} onChange={(e) => { setTahap(e.target.value as Tahap); setPic(''); }}>
              {TAHAP.map((t) => <option key={t} value={t}>{TAHAP_LABEL[t]}</option>)}
            </select>
          </label>
          <label>PIC{' '}
            <select aria-label="PIC" value={pic} onChange={(e) => setPic(e.target.value)}>
              <option value="">— pilih PIC —</option>
              {picOptions.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.nama}</option>)}
            </select>
          </label>
          <label>Deadline{' '}<input type="date" aria-label="Deadline" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <label>Instruksi{' '}<input type="text" aria-label="Instruksi" value={instruksi} onChange={(e) => setInstruksi(e.target.value)} /></label>
          <button type="button" className="btn" disabled={busy || (!levelBrief && picked.length === 0)} onClick={tugaskan}>
            {levelBrief ? 'Tugaskan (level Brief)' : `Tugaskan ke ${picked.length} output`}
          </button>
        </div>
      )}
      {tugas === null && !error && <div className="pageLoading">Memuat...</div>}
      {tugas && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {canAssign && <th aria-label="Pilih" />}
                <th>Output</th>
                {TAHAP_PER_ASET.map((t) => <th key={t}>{TAHAP_LABEL[t]}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                {canAssign && <td />}
                <td><strong>Level Brief</strong></td>
                <td colSpan={TAHAP_PER_ASET.length}>
                  {TAHAP_LEVEL_BRIEF.map((t) => (
                    <span key={t} style={{ display: 'inline-block', marginRight: 24 }}>
                      <span className="muted" style={{ fontSize: 12 }}>{TAHAP_LABEL[t]}: </span>{sel(byKey.get(`|${t}`))}
                    </span>
                  ))}
                </td>
              </tr>
              {assets.map((a) => (
                <tr key={a.id}>
                  {canAssign && (
                    <td><input type="checkbox" aria-label={`Pilih ${a.id}`} disabled={levelBrief} checked={!!checked[a.id]}
                      onChange={(e) => setChecked((p) => ({ ...p, [a.id]: e.target.checked }))} /></td>
                  )}
                  <td>{a.id} <span className="muted">#{a.sequence_no}</span></td>
                  {TAHAP_PER_ASET.map((t) => <td key={t}>{sel(byKey.get(`${a.id}|${t}`))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
