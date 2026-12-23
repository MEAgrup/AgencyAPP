'use client';

import { useCallback, useEffect, useState } from 'react';
import { ADS_DIVISION, assignIntakeAdvertisers } from '@/lib/account';
import { listPenugasanAdvertiser, type PenugasanAdvertiser } from '@/lib/ads-riset';
import { cocokCari } from '@/lib/ads-queue';
import { errorMessage } from '@/lib/api';
import { employeeLabel } from '@/lib/employee-picker';
import { LEVEL_STAFF, useAssignableEmployees } from '@/lib/directory';

/**
 * Assign Advertiser untuk klien yang SUDAH ber-AM. Antrean Intake hanya memuat
 * klien tanpa AM, jadi tanpa panel ini penugasan hilang begitu AM dipilih.
 * Pemanggil yang memutuskan siapa melihatnya (`canAssignIntakeAdvertiser`);
 * server memeriksa ulang.
 */
export default function PenugasanAdvertiserPanel({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<PenugasanAdvertiser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cari, setCari] = useState('');
  const [hanyaKosong, setHanyaKosong] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const { employees, loading, error: empError } = useAssignableEmployees(ADS_DIVISION, LEVEL_STAFF);

  const load = useCallback(async () => {
    try {
      setRows((await listPenugasanAdvertiser()).data);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function tugaskan(k: PenugasanAdvertiser, serviceId: string, advertiserId: string) {
    if (!advertiserId) return;
    setError(null);
    setMessage(null);
    setPending(serviceId);
    try {
      const res = await assignIntakeAdvertisers(k.client_id, [{ service_id: serviceId, advertiser_id: advertiserId }]);
      const nama = employees?.find((e) => e.employee_id === advertiserId)?.nama ?? advertiserId;
      setMessage(
        `${k.toko || k.client_id}: ditugaskan ke ${nama}. Notifikasi terkirim.` +
          (res.briefs_filled > 0 ? ` ${res.briefs_filled} Brief Ads ikut diteruskan.` : ''),
      );
      await load();
      onChanged?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(null);
    }
  }

  // Klien dianggap kosong bila TIDAK SATU PUN layanannya ber-advertiser: layanan
  // video/KOL memang tidak punya, jadi `some` akan menandai hampir semua klien.
  const kosong = (k: PenugasanAdvertiser) => k.services.every((s) => s.assigned_advertiser_id === '');
  const tampil = (rows ?? []).filter((k) => (!hanyaKosong || kosong(k)) && cocokCari(cari, k.toko, k.nama_pic, k.client_id));

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Assign Advertiser</h2>
        {rows && <span className="muted" style={{ fontSize: 12 }}>{rows.filter(kosong).length} klien belum punya advertiser</span>}
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Klien yang sudah punya AM. Pilih advertiser per layanan; yang dipilih langsung mendapat notifikasi.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {empError && <div className="alert alertError" role="alert">{empError}</div>}
      {message && <div className="alert alertSuccess" role="status">{message}</div>}
      <div className="row" style={{ gap: 12, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="field" style={{ minWidth: 260 }}>
          <input
            type="search"
            aria-label="Cari klien untuk Assign Advertiser"
            placeholder="Cari klien"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
          />
        </div>
        <label className="row" style={{ gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={hanyaKosong} onChange={(e) => setHanyaKosong(e.target.checked)} />
          Hanya yang belum punya advertiser
        </label>
      </div>
      {!rows && !error && <p className="muted">Memuat...</p>}
      {rows && tampil.length === 0 && (
        <div className="emptyState">{cari ? 'Tidak ada klien yang cocok.' : 'Semua klien sudah punya advertiser.'}</div>
      )}
      {tampil.length > 0 && (
        <div className="table-wrap" style={{ maxHeight: 480, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Klien</th>
                <th>AM</th>
                <th>Layanan</th>
                <th>Advertiser</th>
              </tr>
            </thead>
            <tbody>
              {tampil.flatMap((k) =>
                k.services.map((s, i) => (
                  <tr key={s.service_id}>
                    <td>
                      {i === 0 && (
                        <>
                          {k.toko || k.nama_pic || '—'}
                          <div className="muted" style={{ fontSize: 11 }}>{k.client_id}</div>
                        </>
                      )}
                    </td>
                    <td>{i === 0 ? k.am_nama || '—' : ''}</td>
                    <td>{s.name || s.service_id}</td>
                    <td>
                      <div className="field">
                      <select
                        aria-label={`Advertiser ${k.toko} ${s.name}`}
                        style={{ minWidth: 220 }}
                        value={s.assigned_advertiser_id}
                        disabled={loading || pending !== null}
                        onChange={(e) => tugaskan(k, s.service_id, e.target.value)}
                      >
                        <option value="">{pending === s.service_id ? 'Menyimpan...' : 'Pilih advertiser'}</option>
                        {/* Pemegang yang sudah nonaktif tetap terbaca namanya. */}
                        {s.assigned_advertiser_id && !employees?.some((e) => e.employee_id === s.assigned_advertiser_id) && (
                          <option value={s.assigned_advertiser_id}>{s.assigned_advertiser_nama || s.assigned_advertiser_id}</option>
                        )}
                        {(employees ?? []).map((e) => (
                          <option key={e.employee_id} value={e.employee_id}>{employeeLabel(e)}</option>
                        ))}
                      </select>
                      </div>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
