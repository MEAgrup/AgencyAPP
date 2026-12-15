'use client';

/**
 * Peta Layanan → Varian SPK (Draft Kontrak Otomatis, keputusan 2026-12-15).
 * Setiap layanan Master Service List dipetakan ke satu varian template Legal
 * (2A–2I). Layanan tanpa peta tidak dibuatkan draft otomatis. Ubah: Director &
 * Sales Admin; Sales/Finance/OD hanya melihat.
 */
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { VARIAN, canKelolaPeta, labelVarian, listPeta, setPeta, type KontrakPeta } from '@/lib/kontrak';

export default function PetaKontrakPage() {
  const { role } = useAuth();
  const boleh = canKelolaPeta(role);
  const [rows, setRows] = useState<KontrakPeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [filter, setFilter] = useState<'semua' | 'kosong'>('semua');

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows((await listPeta()).data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function ubah(id: string, varian: string) {
    setSibuk(id);
    setError(null);
    setPesan(null);
    try {
      setRows((await setPeta(id, varian === '' ? null : varian)).data);
      setPesan(`Peta ${id} disimpan.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSibuk(null);
    }
  }

  const tampil = (rows ?? []).filter((r) => filter === 'semua' || r.varian === null);

  return (
    <div className="stack">
      <div>
        <h1>Peta Layanan → Varian Kontrak</h1>
        <p className="muted">
          Menentukan template SPK mana yang dipakai untuk setiap layanan. Layanan yang belum dipetakan tidak dibuatkan
          draft kontrak otomatis — tim Sales akan melihat pesan bahwa layanan itu belum punya template SPK.
        </p>
      </div>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {pesan && <div className="alert alertSuccess" role="status">{pesan}</div>}
      <section className="card">
        <div className="row" style={{ gap: 6, marginBottom: 10 }}>
          <button type="button" className={`btn btnSm ${filter === 'semua' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setFilter('semua')}>Semua</button>
          <button type="button" className={`btn btnSm ${filter === 'kosong' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setFilter('kosong')}>Belum dipetakan</button>
        </div>
        {rows === null ? <p className="muted">Memuat…</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>ID</th><th>Layanan</th><th>Aktif</th><th>Varian SPK</th></tr></thead>
              <tbody>
                {tampil.map((r) => (
                  <tr key={r.master_service_id}>
                    <td>{r.master_service_id}</td>
                    <td>{r.nama}</td>
                    <td>{r.aktif ? 'Ya' : 'Tidak'}</td>
                    <td>
                      {boleh ? (
                        <select value={r.varian ?? ''} disabled={sibuk === r.master_service_id} onChange={(e) => ubah(r.master_service_id, e.target.value)}>
                          <option value="">— belum dipetakan —</option>
                          {VARIAN.map((v) => <option key={v} value={v}>{labelVarian(v)}</option>)}
                        </select>
                      ) : (r.varian ? labelVarian(r.varian) : '—')}
                    </td>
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
