'use client';

/**
 * Auto-handover Leader (PR-B): output yang SIAP ditugaskan ke tahap ini
 * (script selesai ⇒ shooting, shooting selesai ⇒ editing, aset Approved ⇒
 * posting, …). Sistem TIDAK memilih PIC — Leader mencentang output, memilih
 * PIC (disaring per peran tahap), deadline & instruksi, lalu menugaskan.
 * Hanya tampil untuk Leader Creative / Director (OD melihat tanpa tombol).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { isHttpUrl } from '@/lib/url';
import { listPeranPic, type PeranPicRow } from '@/lib/creative-qc';
import {
  asalLabel, assignTahap, canAssignTahap, canSeeHandover, listHandover, PERAN_PIC_TAHAP, TAHAP_LABEL,
  type HandoverQueues, type Tahap, type TahapHandoverItem,
} from '@/lib/creative-tahap';
import type { Role } from '@/lib/types';
import { creativeNeedLabel } from '@/lib/brief';

interface Props {
  title: string;
  queue: keyof HandoverQueues;
  tahap: Tahap;
  role: Role | null;
  /** Dipanggil sesudah assign sukses (muat ulang daftar tugas). */
  onAssigned?: () => void;
}

const keyOf = (i: TahapHandoverItem): string => i.asset_id ?? `brief:${i.brief_id}`;

export default function TahapHandoverPanel({ title, queue, tahap, role, onAssigned }: Props) {
  const [items, setItems] = useState<TahapHandoverItem[] | null>(null);
  const [pics, setPics] = useState<PeranPicRow[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [pic, setPic] = useState('');
  const [due, setDue] = useState('');
  const [instruksi, setInstruksi] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const visible = canSeeHandover(role);
  const canAssign = canAssignTahap(role);

  const load = useCallback(async () => {
    try {
      setItems((await listHandover())[queue]);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [queue]);

  useEffect(() => {
    if (!visible) return;
    load();
    if (canAssign) listPeranPic().then((r) => setPics(r.data)).catch(() => setPics([]));
  }, [visible, canAssign, load]);

  const picOptions = useMemo(
    () => pics.filter((p) => p.peran.some((x) => PERAN_PIC_TAHAP[tahap].includes(x))),
    [pics, tahap],
  );
  const selected = (items ?? []).filter((i) => checked[keyOf(i)]);

  async function tugaskan() {
    if (pic === '') {
      setError('[pilih PIC terlebih dahulu]');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const perBrief = new Map<string, string[]>();
      for (const i of selected) perBrief.set(i.brief_id, [...(perBrief.get(i.brief_id) ?? []), ...(i.asset_id ? [i.asset_id] : [])]);
      let n = 0;
      for (const [briefId, assetIds] of perBrief) {
        const res = await assignTahap(briefId, {
          tahap, asset_ids: assetIds, pic_employee_id: pic,
          ...(due !== '' ? { due_date: due } : {}),
          ...(instruksi.trim() !== '' ? { instruksi: instruksi.trim() } : {}),
        });
        n += res.data.length;
      }
      setOk(`${n} tugas ${TAHAP_LABEL[tahap]} ditugaskan.`);
      setChecked({});
      await load();
      onAssigned?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;
  return (
    <section className="card">
      <div className="cardHeader"><h2>{title}</h2></div>
      <p className="muted" style={{ fontSize: 13 }}>
        Daftar ini terisi otomatis saat tahap sebelumnya selesai. PIC tetap dipilih Leader.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {ok && <div className="alert alertSuccess" role="status">{ok}</div>}
      {items === null && !error && <div className="pageLoading">Memuat...</div>}
      {items && items.length === 0 && <div className="emptyState">Tidak ada yang menunggu penugasan {TAHAP_LABEL[tahap]}.</div>}
      {items && items.length > 0 && (
        <>
          {canAssign && (
            <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label>PIC{' '}
                <select aria-label="PIC" value={pic} onChange={(e) => setPic(e.target.value)}>
                  <option value="">— pilih PIC —</option>
                  {picOptions.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.nama}</option>)}
                </select>
              </label>
              <label>Deadline{' '}<input type="date" aria-label="Deadline" value={due} onChange={(e) => setDue(e.target.value)} /></label>
              <label>Instruksi{' '}<input type="text" aria-label="Instruksi" value={instruksi} onChange={(e) => setInstruksi(e.target.value)} /></label>
              <button type="button" className="btn" disabled={busy || selected.length === 0} onClick={tugaskan}>
                Tugaskan {selected.length > 0 ? `(${selected.length})` : ''}
              </button>
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {canAssign && <th aria-label="Pilih" />}<th>Brief</th><th>Klien</th><th>Output</th>
                  <th>Asal</th><th>Divisi / Jenis Kebutuhan</th><th>Rujukan</th><th>Deadline Brief</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={keyOf(i)}>
                    {canAssign && (
                      <td><input type="checkbox" aria-label={`Pilih ${keyOf(i)}`} checked={!!checked[keyOf(i)]}
                        onChange={(e) => setChecked((p) => ({ ...p, [keyOf(i)]: e.target.checked }))} /></td>
                    )}
                    <td>
                      <Link href={`/creative/briefs/${i.brief_id}`}>{i.brief_title}</Link>
                      <div className="muted" style={{ fontSize: 11 }}>{i.brief_id}</div>
                    </td>
                    <td>{i.client_nama}</td>
                    <td>{i.asset_id ? <>{i.asset_id} <span className="muted">#{i.asset_sequence_no}</span></> : <span className="muted">Level Brief</span>}</td>
                    {/* LSEB-28 poin 3 — asal baris supaya mudah ditelusuri. */}
                    <td style={{ fontSize: 12 }}>
                      {asalLabel(i)}
                      <div className="muted" style={{ fontSize: 11 }}>
                        CG: {i.status_guideline ?? '—'} · Content Idea: {i.status_idea ?? '—'}
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {i.divisi_tujuan}
                      <div className="muted" style={{ fontSize: 11 }}>{creativeNeedLabel(i.jenis_kebutuhan, i.divisi_tujuan)}</div>
                    </td>
                    <td>{i.link_referensi ? (isHttpUrl(i.link_referensi) ? <a href={i.link_referensi} target="_blank" rel="noreferrer">Lihat</a> : i.link_referensi) : '—'}</td>
                    <td>{i.due_brief ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
