'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import StatusBadge from '@/components/StatusBadge';
import { PLATFORM_OPTIONS, type AdsBrief } from '@/lib/ads';
import { isiTopUp } from '@/lib/ads-riset';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import { createPermintaan, listPermintaanForClient, type Permintaan } from '@/lib/permintaan';

const JENIS = 'Top-up Saldo';

/**
 * Pengajuan Top-up Saldo iklan ke Finance (Permintaan `REQ-`, M16 §5.5). Mesin
 * dan antrean Finance-nya sudah ada; yang belum ada hanyalah pintu Ads ini.
 */
export default function TopUpSaldoPanel({ briefs }: { briefs: AdsBrief[] }) {
  const [briefId, setBriefId] = useState('');
  const [platform, setPlatform] = useState<string>(PLATFORM_OPTIONS[0]);
  const [nominal, setNominal] = useState('');
  const [catatan, setCatatan] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [riwayat, setRiwayat] = useState<Permintaan[]>([]);

  const brief = briefs.find((b) => b.id === briefId) ?? null;
  const clientId = brief?.client_id ?? '';

  const loadRiwayat = useCallback(async () => {
    if (!clientId) {
      setRiwayat([]);
      return;
    }
    try {
      setRiwayat((await listPermintaanForClient(clientId)).filter((p) => p.jenis === JENIS));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [clientId]);
  useEffect(() => {
    loadRiwayat();
  }, [loadRiwayat]);

  async function kirim(e: FormEvent) {
    e.preventDefault();
    if (!brief || !(Number(nominal) > 0)) return;
    setError(null);
    setMessage(null);
    setSending(true);
    try {
      const p = await createPermintaan({
        jenis: JENIS,
        ...isiTopUp(brief.client_nama || brief.client_id, platform, formatIDR(nominal), catatan),
        brief_id: brief.id,
      });
      setMessage(`${p.id} terkirim ke antrean Finance, target selesai ${p.due_date}.`);
      setNominal('');
      setCatatan('');
      await loadRiwayat();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Ajukan Top-up Saldo Iklan</h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>Pengajuan langsung masuk ke antrean Finance.</p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {message && <div className="alert alertSuccess" role="status">{message}</div>}
      <form className="form" onSubmit={kirim}>
        <div className="formRow">
          <div className="field">
            <label htmlFor="topup-brief">Klien (Brief Ads)</label>
            <select id="topup-brief" required value={briefId} onChange={(e) => setBriefId(e.target.value)}>
              <option value="">{briefs.length === 0 ? 'Belum ada brief Ads' : 'Pilih klien...'}</option>
              {briefs.map((b) => (
                <option key={b.id} value={b.id}>{b.client_nama || b.client_id} — {b.title}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="topup-platform">Platform</label>
            <select id="topup-platform" value={platform} onChange={(e) => setPlatform(e.target.value)}>
              {PLATFORM_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div className="formRow">
          <div className="field">
            <label htmlFor="topup-nominal">Nominal (Rp)</label>
            <input
              id="topup-nominal" type="number" min="1" step="1" required
              value={nominal} onChange={(e) => setNominal(e.target.value)}
            />
            {Number(nominal) > 0 && <span className="muted" style={{ fontSize: 12 }}>{formatIDR(nominal)}</span>}
          </div>
          <div className="field">
            <label htmlFor="topup-catatan">Catatan (opsional)</label>
            <input id="topup-catatan" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. nama akun iklan" />
          </div>
        </div>
        <div>
          <button type="submit" className="btn btnPrimary" disabled={sending || !brief || !(Number(nominal) > 0)}>
            {sending ? 'Mengirim...' : 'Ajukan ke Finance'}
          </button>
        </div>
      </form>
      {riwayat.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="table" style={{ fontSize: 13 }}>
            <thead>
              <tr><th>Permintaan</th><th>Isi</th><th>Target</th><th>Status</th></tr>
            </thead>
            <tbody>
              {riwayat.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>
                    {p.judul}
                    {p.alasan_ditolak && <div className="muted" style={{ fontSize: 12 }}>Ditolak: {p.alasan_ditolak}</div>}
                  </td>
                  <td>{p.due_date}</td>
                  <td><StatusBadge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
