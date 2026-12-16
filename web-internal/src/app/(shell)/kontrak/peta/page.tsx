'use client';

/**
 * Laporan Peta Jasa → Paket Kontrak (follow-up 3, 16 Des 2026; peta
 * 05-PETA-JASA-KE-SPK v2.2). READ-ONLY: peta diisi migrasi seed, dicocokkan
 * dengan nama jasa master service PERSIS (spasi dirapikan). Nama yang tidak
 * cocok tidak ditebak — tim memilih paket manual (atau MSA + SOW) di panel
 * Kontrak prospek.
 */
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { labelVarian, listPeta, type KontrakPeta } from '@/lib/kontrak';

const LABEL: Record<string, string> = {
  cocok: 'Cocok',
  berpilihan: 'Cocok — pilih paket (dropdown)',
  meago: 'MEAGO — kontrak Merchant',
  tidak_cocok: 'Tidak cocok — pilih paket manual',
};

export default function PetaKontrakPage() {
  const [peta, setPeta] = useState<KontrakPeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'semua' | 'tidak_cocok'>('tidak_cocok');

  const load = useCallback(async () => {
    setError(null);
    try {
      setPeta(await listPeta());
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tampil = (peta?.layanan ?? []).filter((r) => filter === 'semua' || r.status === 'tidak_cocok');

  return (
    <div className="stack">
      <div>
        <h1>Peta Jasa → Paket Kontrak</h1>
        <p className="muted">
          Satu SPK per keluarga jasa (kode template 2A–2T) dengan pilihan paket. Nama jasa dicocokkan persis dengan
          master service. Layanan yang tidak cocok tidak ditebak: Sales memilih paket manual atau MSA + SOW (KUNING) di
          tab Kontrak prospek. Peta diubah lewat migrasi, bukan dari halaman ini.
        </p>
      </div>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      <section className="card">
        <div className="row" style={{ gap: 6, marginBottom: 10 }}>
          <button type="button" className={`btn btnSm ${filter === 'tidak_cocok' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setFilter('tidak_cocok')}>Tidak cocok</button>
          <button type="button" className={`btn btnSm ${filter === 'semua' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setFilter('semua')}>Semua layanan</button>
        </div>
        {peta === null ? <p className="muted">Memuat…</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>ID</th><th>Layanan</th><th>Aktif</th><th>Status</th><th>Paket</th></tr></thead>
              <tbody>
                {tampil.map((r) => (
                  <tr key={r.master_service_id}>
                    <td>{r.master_service_id}</td>
                    <td>
                      {r.nama}
                      {r.mirip_nama && <div className="muted">Mirip (beda huruf besar/kecil): “{r.mirip_nama}” — tidak dicocokkan otomatis</div>}
                    </td>
                    <td>{r.aktif ? 'Ya' : 'Tidak'}</td>
                    <td>{LABEL[r.status] ?? r.status}</td>
                    <td>{r.kandidat.length === 0 ? '—' : r.kandidat.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {peta !== null && peta.peta_tanpa_layanan.length > 0 && (
        <section className="card">
          <h2>Nama di peta yang belum ada di master service</h2>
          <ul>
            {peta.peta_tanpa_layanan.map((x) => (
              <li key={x.nama_jasa}>{x.nama_jasa} → {x.kode_paket.map((k) => `${k} (${labelVarian(k.split('-')[0])})`).join(', ')}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
