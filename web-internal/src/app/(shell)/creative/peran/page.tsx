'use client';

/**
 * Peran Tim Creative (PR-A, Q9). HRIS menggabungkan Content Strategist & SMO
 * dalam SATU jabatan, jadi peran fungsi dipegang per orang: Leader Creative /
 * Director mencentang SMO / Content Strategist / Content Creator per anggota.
 * Anggota tanpa pengaturan memakai peran bawaan dari jabatannya ("bawaan").
 * Setiap perubahan tercatat di riwayat (audit).
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { isCreativeLead, isDirector, isODOnly } from '@/lib/creative';
import { listPeranPic, PERAN_CREATIVE, PERAN_LABEL, setPeranPic, type PeranCreative, type PeranPicRow } from '@/lib/creative-qc';

export default function PeranTimCreativePage() {
  const { role } = useAuth();
  const canEdit = !isODOnly(role) && (isDirector(role) || isCreativeLead(role));
  const [rows, setRows] = useState<PeranPicRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await listPeranPic()).data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(r: PeranPicRow, p: PeranCreative, on: boolean) {
    const next = on ? [...new Set([...r.peran, p])] : r.peran.filter((x) => x !== p);
    setBusy(r.employee_id);
    setError(null);
    try {
      const updated = await setPeranPic(r.employee_id, next);
      setRows((prev) => (prev ?? []).map((x) => (x.employee_id === updated.employee_id ? updated : x)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <div><Link href="/creative" className="muted">&larr; Kembali ke Creative</Link></div>
      <header className="pageHeader">
        <h1>Peran Tim Creative</h1>
        <p className="muted">
          Tentukan siapa yang bertugas sebagai <strong>SMO</strong> (QC aset, posting, content idea),
          <strong> Content Strategist</strong> (content guideline, QC script), dan <strong>Content Creator /
          Videographer</strong> (script, shooting, editing). Satu orang boleh lebih dari satu peran.
        </p>
      </header>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      <section className="card">
        {rows === null ? (
          <div className="pageLoading">Memuat...</div>
        ) : rows.length === 0 ? (
          <div className="emptyState">Belum ada anggota Creative aktif.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Nama</th><th>Jabatan</th>{PERAN_CREATIVE.map((p) => <th key={p}>{PERAN_LABEL[p]}</th>)}<th>Sumber</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.employee_id}>
                    <td>{r.nama}<div className="muted" style={{ fontSize: 11 }}>{r.employee_id}{r.level === 'lead' ? ' · Leader' : ''}</div></td>
                    <td>{r.jabatan}</td>
                    {PERAN_CREATIVE.map((p) => (
                      <td key={p}>
                        <input type="checkbox" aria-label={`${PERAN_LABEL[p]} ${r.nama}`} checked={r.peran.includes(p)}
                          disabled={!canEdit || busy !== null} onChange={(e) => toggle(r, p, e.target.checked)} />
                      </td>
                    ))}
                    <td className="muted" style={{ fontSize: 12 }}>{r.sumber === 'diatur' ? 'Diatur Leader' : 'Bawaan jabatan'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
