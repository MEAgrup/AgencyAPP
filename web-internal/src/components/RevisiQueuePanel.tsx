'use client';

/**
 * Antrean Leader "Revisi — tentukan PIC" (PR-A, OD 20 & 22 Nov). Aset Creative
 * [Revision Requested] dari mana pun (QC SMO, AM/CRO, QC Store Ops) dengan
 * catatan & link versi sebelumnya. PIC lama tetap terpasang (revisi SMO kembali
 * ke PIC yang sama); Leader boleh mengganti PIC — mis. ke yang bebannya paling
 * ringan. Penggantian memakai pintu assign-pic yang ada (riwayat di audit).
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { isHttpUrl } from '@/lib/url';
import { LEVEL_STAFF, useAssignableEmployees } from '@/lib/directory';
import { assignAssetPic, CREATIVE_DIVISION } from '@/lib/creative';
import { ASAL_REVISI_LABEL, fmtTanggalWib, listRevisiQueue, type RevisiItem } from '@/lib/creative-qc';

export default function RevisiQueuePanel({ canAssign }: { canAssign: boolean }) {
  const [items, setItems] = useState<RevisiItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pilih, setPilih] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { employees } = useAssignableEmployees(CREATIVE_DIVISION, LEVEL_STAFF, canAssign);

  const load = useCallback(async () => {
    try {
      const r = await listRevisiQueue();
      setItems(r.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function tetapkan(assetId: string) {
    const pic = pilih[assetId] ?? '';
    if (pic === '') return;
    setBusy(assetId);
    setError(null);
    setMsg(null);
    try {
      await assignAssetPic(assetId, pic);
      setMsg(`PIC revisi ${assetId} ditetapkan.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Revisi — tentukan PIC</h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Aset yang dikembalikan (QC SMO, AM/CRO, atau QC Store Ops). PIC lama tetap terpasang; ganti PIC bila
        perlu (mis. ke yang bebannya paling ringan). PIC melihat catatan revisi di halaman asetnya.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {msg && <div className="alert alertSuccess" role="status">{msg}</div>}
      {items && items.length === 0 && <div className="emptyState">Tidak ada aset yang menunggu revisi.</div>}
      {items && items.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Aset</th><th>Brief / Klien</th><th>Asal</th><th>Catatan</th><th>Versi sebelumnya</th><th>PIC sekarang</th>{canAssign && <th>Tetapkan PIC</th>}</tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.asset_id}>
                  <td><Link href={`/creative/assets/${i.asset_id}`}>{i.asset_id}</Link> <span className="muted">#{i.sequence_no}</span></td>
                  <td><Link href={`/creative/briefs/${i.brief_id}`}>{i.brief_title}</Link><div className="muted" style={{ fontSize: 11 }}>{i.client_nama}</div></td>
                  <td>
                    <span className="badge badge-amber">{ASAL_REVISI_LABEL[i.asal] ?? i.asal}</span>
                    <div className="muted" style={{ fontSize: 11 }}>{i.dikembalikan_oleh_nama || i.dikembalikan_oleh} · {fmtTanggalWib(i.dikembalikan_at)}</div>
                  </td>
                  <td style={{ whiteSpace: 'pre-wrap', maxWidth: 280 }}>{i.catatan || '—'}</td>
                  <td>{i.output_link_sebelumnya && isHttpUrl(i.output_link_sebelumnya) ? <a href={i.output_link_sebelumnya} target="_blank" rel="noreferrer">Lihat</a> : (i.output_link_sebelumnya || '—')}</td>
                  <td>{i.pic_nama || i.assigned_pic || '—'}</td>
                  {canAssign && (
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <select aria-label={`PIC revisi ${i.asset_id}`} value={pilih[i.asset_id] ?? ''}
                          onChange={(e) => setPilih((p) => ({ ...p, [i.asset_id]: e.target.value }))}>
                          <option value="">Pilih PIC…</option>
                          {(employees ?? []).map((e) => <option key={e.employee_id} value={e.employee_id}>{e.nama}</option>)}
                        </select>
                        <button type="button" className="btn btnSecondary btnSm" disabled={busy !== null || !(pilih[i.asset_id] ?? '')}
                          onClick={() => tetapkan(i.asset_id)}>{busy === i.asset_id ? '...' : 'Tetapkan PIC'}</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
