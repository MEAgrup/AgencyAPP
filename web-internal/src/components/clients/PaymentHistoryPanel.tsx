'use client';

/**
 * Payment History per klien (Yulianti 2026-11-25) — pengganti panel "Payment
 * Intent". Ringkasan (Total Pembayaran / Total Refund / Total Bersih, hanya yang
 * terverifikasi) + daftar 7 jenis transaksi. Finance/Director mencatat refund /
 * alih jasa lewat form di sini; Finance/Director LAIN memverifikasi/menolaknya.
 * Server tetap otoritasnya — gerbang di sini hanya menyembunyikan tombol yang
 * pasti ditolak.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import type { Role } from '@/lib/types';
import {
  JENIS_LABEL,
  STATUS_LABEL,
  canVerifikasi,
  canWritePenyesuaian,
  createPenyesuaian,
  getPaymentHistory,
  verifikasiPenyesuaian,
  type PaymentHistory,
  type PaymentHistoryRow,
  type StatusVerifikasi,
} from '@/lib/payment-history';

const STATUS_BADGE: Record<StatusVerifikasi, string> = {
  menunggu: 'badge badge-amber',
  terverifikasi: 'badge badge-green',
  ditolak: 'badge badge-red',
};

function todayWIB(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

interface Props {
  clientId: string;
  role: Role | null | undefined;
  employeeId: string | undefined;
}

export default function PaymentHistoryPanel({ clientId, role, employeeId }: Props) {
  const [data, setData] = useState<PaymentHistory | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [jenis, setJenis] = useState<'refund' | 'alih_jasa'>('refund');
  const [tanggal, setTanggal] = useState(todayWIB());
  const [nominal, setNominal] = useState('');
  const [catatan, setCatatan] = useState('');
  const [bukti, setBukti] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await getPaymentHistory(clientId));
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const bolehInput = canWritePenyesuaian(role);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const p = await createPenyesuaian(clientId, { jenis, tanggal, nominal: nominal.trim(), catatan, bukti: bukti.trim() || null });
      setActionMessage(`${JENIS_LABEL[jenis]} ${p.id} dicatat — menunggu verifikasi Finance lain.`);
      setNominal('');
      setCatatan('');
      setBukti('');
      setShowForm(false);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleKeputusan(row: PaymentHistoryRow, keputusan: 'terverifikasi' | 'ditolak') {
    if (!row.penyesuaian_id) return;
    let alasan = '';
    if (keputusan === 'ditolak') {
      alasan = window.prompt(`Alasan menolak ${row.penyesuaian_id}? (wajib)`) ?? '';
      if (alasan.trim() === '') return;
    }
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await verifikasiPenyesuaian(row.penyesuaian_id, keputusan, alasan);
      setActionMessage(`${row.penyesuaian_id} ${keputusan === 'terverifikasi' ? 'diverifikasi' : 'ditolak'}.`);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--color-border)' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, margin: 0 }}>Payment History</h3>
        {bolehInput && !showForm && (
          <button type="button" className="btn btnSecondary btnSm" onClick={() => setShowForm(true)}>
            + Catat Refund / Alih Jasa
          </button>
        )}
      </div>

      {loading && <p className="muted">Memuat...</p>}
      {loadError && <div className="alert alertError" role="alert">{loadError}</div>}
      {actionError && <div className="alert alertError" role="alert">{actionError}</div>}
      {actionMessage && <div className="alert alertSuccess" role="status">{actionMessage}</div>}

      {data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginBottom: 12 }}>
          <div className="card" style={{ padding: 12 }}>
            <div className="muted" style={{ fontSize: 12 }}>Total Pembayaran</div>
            <div style={{ fontWeight: 600 }}>{formatIDR(data.ringkasan.total_pembayaran)}</div>
          </div>
          <div className="card" style={{ padding: 12 }}>
            <div className="muted" style={{ fontSize: 12 }}>Total Refund</div>
            <div style={{ fontWeight: 600 }}>{formatIDR(data.ringkasan.total_refund)}</div>
          </div>
          <div className="card" style={{ padding: 12 }}>
            <div className="muted" style={{ fontSize: 12 }}>Total Bersih</div>
            <div style={{ fontWeight: 600 }}>{formatIDR(data.ringkasan.total_bersih)}</div>
          </div>
        </div>
      )}
      {data && (
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
          Total hanya menghitung yang sudah terverifikasi Finance CDPS. Alih jasa dan baris Bridge MSDPS dicatat sebagai riwayat dan tidak mengubah total.
        </p>
      )}

      {showForm && bolehInput && (
        <form className="form card" style={{ padding: 12, marginBottom: 12 }} onSubmit={handleSubmit}>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="field">
              <label htmlFor="ph-jenis">Jenis</label>
              <select id="ph-jenis" value={jenis} onChange={(e) => setJenis(e.target.value as 'refund' | 'alih_jasa')}>
                <option value="refund">Refund</option>
                <option value="alih_jasa">Alih Jasa</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ph-tanggal">Tanggal</label>
              <input id="ph-tanggal" type="date" required value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ph-nominal">Nominal (Rp)</label>
              <input id="ph-nominal" inputMode="decimal" required placeholder="1500000" value={nominal} onChange={(e) => setNominal(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ph-catatan">Keterangan</label>
            <input id="ph-catatan" required maxLength={500} placeholder="Alasan refund / layanan asal → tujuan" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ph-bukti">Link bukti (opsional)</label>
            <input id="ph-bukti" placeholder="https://..." value={bukti} onChange={(e) => setBukti(e.target.value)} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="submit" className="btn btnPrimary btnSm" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
            <button type="button" className="btn btnSecondary btnSm" disabled={busy} onClick={() => setShowForm(false)}>Batal</button>
          </div>
        </form>
      )}

      {data && data.rows.length === 0 && <div className="emptyState">Belum ada riwayat pembayaran.</div>}
      {data && data.rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Jenis</th>
                <th>Sales PIC</th>
                <th style={{ textAlign: 'right' }}>Nominal</th>
                <th>Status Finance</th>
                <th>Rujukan</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.tanggal}</td>
                  <td>{r.jenis === 'refund' ? <strong>{JENIS_LABEL[r.jenis]}</strong> : (JENIS_LABEL[r.jenis] ?? r.jenis)}</td>
                  <td>{r.sales_pic_nama ?? r.sales_pic_id ?? '—'}</td>
                  {/* Refund = uang keluar: tampil bertanda minus, merah (Yulianti 2026-12-06). */}
                  <td style={{ textAlign: 'right', ...(r.jenis === 'refund' ? { color: '#b91c1c', fontWeight: 600 } : {}) }}>
                    {r.jenis === 'refund' && r.nominal !== null ? `– ${formatIDR(r.nominal)}` : formatIDR(r.nominal)}
                  </td>
                  <td>
                    <span className={STATUS_BADGE[r.status]}>
                      {r.jenis === 'refund' && r.status === 'terverifikasi' ? 'Refund Diproses' : STATUS_LABEL[r.status]}
                    </span>
                    {r.sumber === 'msdps' && (
                      <div className="muted" style={{ fontSize: 11 }} title="Diverifikasi di MSDPS (Bridge MEAGO), bukan Finance CDPS — tidak dihitung di total">
                        oleh MSDPS
                      </div>
                    )}
                    {r.status === 'ditolak' && r.alasan_tolak && (
                      <div className="muted" style={{ fontSize: 11 }}>{r.alasan_tolak}</div>
                    )}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {r.refund_id ?? r.transaction_id ?? r.penyesuaian_id ?? '—'}
                    {r.refund_service_id && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        {r.refund_service_id}{r.refund_service_nama ? ` · ${r.refund_service_nama}` : ''}
                      </div>
                    )}
                    {r.skema && <div className="muted" style={{ fontSize: 11 }}>{r.skema}</div>}
                    {r.catatan && <div className="muted" style={{ fontSize: 11 }}>{r.catatan}</div>}
                    {r.bukti && (
                      <div style={{ fontSize: 11 }}>
                        <a href={r.bukti} target="_blank" rel="noreferrer">bukti</a>
                      </div>
                    )}
                  </td>
                  <td>
                    {canVerifikasi(role, employeeId, r) && (
                      <div className="row" style={{ gap: 4 }}>
                        <button type="button" className="btn btnPrimary btnSm" disabled={busy} onClick={() => void handleKeputusan(r, 'terverifikasi')}>
                          Verifikasi
                        </button>
                        <button type="button" className="btn btnSecondary btnSm" disabled={busy} onClick={() => void handleKeputusan(r, 'ditolak')}>
                          Tolak
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
