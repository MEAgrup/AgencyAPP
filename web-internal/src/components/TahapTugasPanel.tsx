'use client';

/**
 * Daftar tugas tahap + aksi massal (PR-B). Centang baris → isi Catatan / Link
 * per baris → klik tombol. Server memvalidasi SEMUA baris (all-or-nothing) dan
 * memutuskan siapa boleh menekan apa; tombol di sini hanya yang relevan dengan
 * status baris tercentang. Tugas Editing dikerjakan lewat halaman Asset.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { isHttpUrl } from '@/lib/url';
import {
  AKSI_CREATIVE, AKSI_LABEL, aksiTahapBatch, aksiTersedia, canActTahap, cekBarisAksi, listTahapTugas,
  REVIEW_POSISI_LABEL, statusBadgeClass, TAHAP_LABEL, toAksiRows, type TahapAksi, type TahapAksiReport, type TahapFilter, type TahapTugas,
} from '@/lib/creative-tahap';
import type { Role } from '@/lib/types';

interface Props {
  title: string;
  description?: string;
  filter: TahapFilter;
  role: Role | null;
  emptyText?: string;
  /** Label kolom link hasil (mis. "Link Publikasi" untuk posting). */
  linkLabel?: string;
  /** Naikkan untuk memuat ulang dari luar (mis. sesudah assign). */
  reloadKey?: number;
  /**
   * LSEB-28 — aksi yang ditawarkan panel ini. Bawaan: aksi sisi Creative saja;
   * panel review Account/Store Ops mengirim subset-nya sendiri.
   */
  aksiHanya?: readonly TahapAksi[];
  /** Dipanggil sesudah aksi sukses (mis. muat ulang data halaman). */
  onChanged?: () => void;
}

function linkCell(url: string | null) {
  if (!url) return '—';
  return isHttpUrl(url) ? <a href={url} target="_blank" rel="noreferrer">Lihat</a> : url;
}

export default function TahapTugasPanel({
  title, description, filter, role, emptyText, linkLabel, reloadKey, aksiHanya, onChanged,
}: Props) {
  const izin = aksiHanya ?? AKSI_CREATIVE;
  const [rows, setRows] = useState<TahapTugas[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<TahapAksiReport | null>(null);
  const filterKey = JSON.stringify(filter);

  const load = useCallback(async () => {
    try {
      setRows((await listTahapTugas(JSON.parse(filterKey) as TahapFilter)).data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filterKey]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const selected = useMemo(() => (rows ?? []).filter((r) => checked[r.id]), [rows, checked]);
  const aksiPilihan = useMemo(() => {
    const s = new Set<TahapAksi>();
    for (const r of selected) for (const a of aksiTersedia(r, izin)) s.add(a);
    return [...s];
  }, [selected, izin]);
  const bisaAksi = canActTahap(role);

  async function jalankan(aksi: TahapAksi) {
    const target = selected.filter((r) => aksiTersedia(r, izin).includes(aksi));
    const pesan = cekBarisAksi(aksi, target, notes, links);
    if (pesan) {
      setError(pesan);
      return;
    }
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const rep = await aksiTahapBatch(aksi, toAksiRows(target.map((r) => r.id), notes, links));
      setReport(rep);
      if (rep.rejected === 0) {
        setChecked({});
        setNotes({});
        setLinks({});
        onChanged?.();
      }
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="cardHeader"><h2>{title}</h2></div>
      {description && <p className="muted" style={{ fontSize: 13 }}>{description}</p>}
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {report && report.rejected > 0 && (
        <div className="alert alertError" role="alert">
          Tidak ada yang diproses — {report.rejected} baris ditolak:
          <ul>{report.rejections.map((r) => <li key={r.tugas_id}>{r.tugas_id}: {r.reason}</li>)}</ul>
        </div>
      )}
      {report && report.rejected === 0 && report.applied > 0 && (
        <div className="alert alertSuccess" role="status">{report.applied} tugas berhasil diproses.</div>
      )}
      {rows === null && !error && <div className="pageLoading">Memuat...</div>}
      {rows && rows.length === 0 && <div className="emptyState">{emptyText ?? 'Tidak ada tugas.'}</div>}
      {rows && rows.length > 0 && (
        <>
          {bisaAksi && selected.length > 0 && (
            <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <span className="muted">{selected.length} dipilih:</span>
              {aksiPilihan.length === 0 && <span className="muted">tidak ada aksi untuk baris terpilih</span>}
              {aksiPilihan.map((a) => (
                <button key={a} type="button" className="btn" disabled={busy} onClick={() => jalankan(a)}>{AKSI_LABEL[a]}</button>
              ))}
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {bisaAksi && <th aria-label="Pilih" />}
                  <th>Tugas</th><th>Brief / Klien</th><th>Output</th><th>PIC</th><th>Deadline</th><th>Status</th>
                  <th>Rujukan</th><th>{linkLabel ?? 'Link Hasil'}</th><th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const editing = r.tahap === 'editing';
                  return (
                    <tr key={r.id}>
                      {bisaAksi && (
                        <td>
                          <input type="checkbox" aria-label={`Pilih ${r.id}`} disabled={editing}
                            checked={!!checked[r.id]} onChange={(e) => setChecked((p) => ({ ...p, [r.id]: e.target.checked }))} />
                        </td>
                      )}
                      <td>{TAHAP_LABEL[r.tahap]}<div className="muted" style={{ fontSize: 11 }}>{r.id}</div></td>
                      <td>
                        <Link href={`/creative/briefs/${r.brief_id}`}>{r.brief_title}</Link>
                        <div className="muted" style={{ fontSize: 11 }}>{r.client_nama}</div>
                      </td>
                      <td>
                        {r.asset_id
                          ? <><Link href={`/creative/assets/${r.asset_id}`}>{r.asset_id}</Link> <span className="muted">#{r.asset_sequence_no}</span></>
                          : <span className="muted">Level Brief</span>}
                      </td>
                      <td>{r.pic_nama || '—'}</td>
                      <td>
                        {r.due_efektif ?? '—'}
                        {r.overdue && <span className="badge badge-red" style={{ marginLeft: 6 }}>Terlambat</span>}
                      </td>
                      <td>
                        <span className={statusBadgeClass(r.status_efektif)}>{r.status_efektif}</span>
                        {r.review_posisi && (
                          <div className="muted" style={{ fontSize: 11 }}>{REVIEW_POSISI_LABEL[r.review_posisi]}</div>
                        )}
                      </td>
                      <td>
                        {linkCell(r.referensi_link)}
                        {r.instruksi && <div className="muted" style={{ fontSize: 11 }}>{r.instruksi}</div>}
                      </td>
                      <td>
                        {editing ? linkCell(r.asset_output_link) : bisaAksi && checked[r.id] ? (
                          <input type="url" aria-label={`Link ${r.id}`} placeholder={r.output_link ?? 'https://'}
                            value={links[r.id] ?? ''} onChange={(e) => setLinks((p) => ({ ...p, [r.id]: e.target.value }))} />
                        ) : linkCell(r.output_link)}
                      </td>
                      <td>
                        {editing ? <span className="muted" style={{ fontSize: 11 }}>dikerjakan &amp; di-QC lewat halaman Asset</span>
                          : bisaAksi && checked[r.id] ? (
                            <input type="text" aria-label={`Catatan ${r.id}`} placeholder="Catatan (wajib untuk revisi)"
                              value={notes[r.id] ?? ''} onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))} />
                          ) : <span style={{ fontSize: 12 }}>{r.catatan_terakhir ?? '—'}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
