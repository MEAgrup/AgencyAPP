'use client';

/**
 * Verifikasi Refund · RFD-… (keputusan 2026-12-11 `refund-layanan`).
 *
 * Stepper 3 langkah, Detail Pengajuan (read-only), dan form Verifikasi &
 * Persetujuan Finance. "Setujui & Proses Refund" menjalankan efeknya di server
 * dalam SATU transaksi (Payment History, status layanan, Kinerja Sales);
 * "Tolak Pengajuan" wajib Catatan Finance. Server otoritasnya (peran, empat
 * mata, batas nilai, idempotensi) — tombol hanya disembunyikan bila
 * `boleh_diputus` false.
 */
import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import StatusBadge from '@/components/StatusBadge';
import { RefundStatusBadge } from '@/components/refund/AntreanRefundPanel';
import {
  STATUS_RFD_DISETUJUI,
  STATUS_RFD_DITOLAK,
  STATUS_RFD_MENUNGGU,
  approveRefund,
  getRefund,
  rejectRefund,
  tanggalDmy,
  type RefundDetail,
} from '@/lib/refund';

const MSG_WAJIB = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
const MSG_CATATAN_TOLAK = '[catatan Finance wajib diisi saat menolak pengajuan]';

function todayWIB(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** "8000000.00" → "8000000" untuk input angka. */
function toInput(v: string): string {
  return v.replace(/\.00$/, '');
}

function Step({ no, label, aktif, selesai }: { no: number; label: string; aktif: boolean; selesai: boolean }) {
  const warna = selesai ? '#15803d' : aktif ? '#b45309' : '#9ca3af';
  return (
    <div className="row" style={{ gap: 8, alignItems: 'center', flex: '1 1 0' }}>
      <span
        style={{
          width: 26, height: 26, borderRadius: 13, display: 'inline-flex', alignItems: 'center',
          justifyContent: 'center', background: warna, color: '#fff', fontWeight: 700, fontSize: 13,
        }}
      >
        {selesai ? '✓' : no}
      </span>
      <span style={{ fontSize: 13, fontWeight: aktif ? 700 : 400 }}>{label}</span>
    </div>
  );
}

export default function VerifikasiRefundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [rfd, setRfd] = useState<RefundDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [nilai, setNilai] = useState('');
  const [tanggal, setTanggal] = useState(todayWIB());
  const [rekening, setRekening] = useState('');
  const [bukti, setBukti] = useState('');
  const [catatan, setCatatan] = useState('');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await getRefund(id);
      setRfd(r);
      setNilai((prev) => (prev === '' ? toInput(r.requested_amount) : prev));
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSetujui(e: FormEvent) {
    e.preventDefault();
    if (!rfd) return;
    if (nilai.trim() === '' || tanggal === '' || rekening.trim() === '') {
      setError(MSG_WAJIB);
      return;
    }
    if (!window.confirm(`Setujui & proses refund ${rfd.id} sebesar ${formatIDR(nilai)}?`)) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await approveRefund(rfd.id, {
        nilai_disetujui: nilai.trim(), tanggal_pengembalian: tanggal, rekening_tujuan: rekening.trim(),
        bukti_transfer: bukti.trim() || null, catatan_finance: catatan.trim() || null,
      });
      setMessage(
        `Refund ${res.id} disetujui dan diproses Finance. Status layanan ${res.service_id} berubah menjadi ${res.service_status}.`,
      );
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTolak() {
    if (!rfd) return;
    if (catatan.trim() === '') {
      setError(MSG_CATATAN_TOLAK);
      return;
    }
    if (!window.confirm(`Tolak pengajuan refund ${rfd.id}?`)) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await rejectRefund(rfd.id, catatan.trim());
      setMessage(`Pengajuan ${rfd.id} ditolak. Layanan kembali normal dan pengaju diberi tahu.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const disetujui = rfd?.status === STATUS_RFD_DISETUJUI;
  const ditolak = rfd?.status === STATUS_RFD_DITOLAK;
  const menunggu = rfd?.status === STATUS_RFD_MENUNGGU;

  return (
    <div className="stack">
      <div>
        <Link href="/finance/refund" className="muted">&larr; Antrean Refund</Link>
        <h1>Verifikasi Refund · {id}</h1>
      </div>
      {loadError && <div className="alert alertError" role="alert">{loadError}</div>}
      {message && <div className="alert alertSuccess" role="status">{message}</div>}
      {rfd && (
        <>
          <div className="card">
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <Step no={1} label="Diajukan dari Delivery Klien" aktif={false} selesai />
              <Step no={2} label="Menunggu Verifikasi" aktif={menunggu} selesai={!menunggu} />
              <Step
                no={3}
                label={ditolak ? 'Ditolak Finance' : 'Disetujui & dana dikembalikan'}
                aktif={disetujui || ditolak}
                selesai={disetujui}
              />
            </div>
          </div>

          <section className="card">
            <div className="cardHeader"><h2>Detail Pengajuan</h2></div>
            <dl className="kv" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div><dt className="muted">KLIEN</dt><dd>{rfd.client_toko ?? '—'} · <Link href={`/clients/${encodeURIComponent(rfd.client_id)}`}>{rfd.client_id}</Link></dd></div>
              <div><dt className="muted">LAYANAN</dt><dd>{rfd.service_id} · {rfd.service_nama}</dd></div>
              <div><dt className="muted">STATUS LAYANAN</dt><dd><StatusBadge status={rfd.service_status} /></dd></div>
              <div><dt className="muted">STATUS REFUND</dt><dd><RefundStatusBadge status={rfd.status} /></dd></div>
              <div><dt className="muted">NILAI LAYANAN</dt><dd>{formatIDR(rfd.nilai_layanan)}</dd></div>
              <div><dt className="muted">NILAI DIAJUKAN</dt><dd>{formatIDR(rfd.requested_amount)}</dd></div>
              <div><dt className="muted">DIAJUKAN OLEH</dt><dd>{rfd.requested_by_nama ?? rfd.requested_by}</dd></div>
              <div><dt className="muted">TANGGAL PENGAJUAN</dt><dd>{tanggalDmy(rfd.requested_at)}</dd></div>
              <div><dt className="muted">SALES PIC</dt><dd>{rfd.sales_pic_nama ?? rfd.sales_pic_id ?? '—'}</dd></div>
              <div style={{ gridColumn: '1 / -1' }}><dt className="muted">ALASAN REFUND</dt><dd>{rfd.alasan}</dd></div>
            </dl>
          </section>

          <section className="card">
            <div className="cardHeader"><h2>Verifikasi &amp; Persetujuan Finance</h2></div>
            {!menunggu ? (
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                {disetujui && (
                  <>
                    <div><dt className="muted">NILAI REFUND DISETUJUI</dt><dd>{formatIDR(rfd.approved_amount)}</dd></div>
                    <div><dt className="muted">TANGGAL PENGEMBALIAN DANA</dt><dd>{tanggalDmy(rfd.refund_date)}</dd></div>
                    <div><dt className="muted">REKENING TUJUAN KLIEN</dt><dd>{rfd.client_bank_account ?? '—'}</dd></div>
                    <div>
                      <dt className="muted">BUKTI TRANSFER</dt>
                      <dd>{rfd.transfer_proof_url ? <a href={rfd.transfer_proof_url} target="_blank" rel="noreferrer">buka</a> : '—'}</dd>
                    </div>
                    <div><dt className="muted">PAYMENT HISTORY</dt><dd>{rfd.payment_adjustment_id ?? '—'}</dd></div>
                  </>
                )}
                <div><dt className="muted">CATATAN FINANCE</dt><dd>{rfd.finance_note ?? '—'}</dd></div>
                <div><dt className="muted">DIPUTUS OLEH</dt><dd>{rfd.decided_by_nama ?? rfd.decided_by ?? '—'} · {tanggalDmy(rfd.decided_at)}</dd></div>
              </dl>
            ) : !rfd.boleh_diputus ? (
              <p className="muted">
                Pengajuan ini menunggu verifikasi Finance. Hanya Finance atau Director yang <strong>bukan</strong> pengaju
                yang dapat memutusnya.
              </p>
            ) : (
              <form onSubmit={handleSetujui} className="stack" style={{ maxWidth: 560 }}>
                {error && <div className="alert alertError" role="alert">{error}</div>}
                <div className="field">
                  <label htmlFor="rf-nilai">Nilai Refund Disetujui (Rp) *</label>
                  <input id="rf-nilai" inputMode="numeric" value={nilai} onChange={(e) => setNilai(e.target.value)} />
                  <div className="muted" style={{ fontSize: 12 }}>
                    Maksimal {formatIDR(rfd.maksimal_refund)} — nominal terverifikasi dibayar atas transaksi asal
                    dikurangi refund yang sudah disetujui.
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="rf-tanggal">Tanggal Pengembalian Dana *</label>
                  <input id="rf-tanggal" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="rf-rekening">Rekening Tujuan Klien *</label>
                  <input id="rf-rekening" placeholder="Bank · No. rekening · a.n." value={rekening} onChange={(e) => setRekening(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="rf-bukti">Bukti Transfer (link, opsional)</label>
                  <input id="rf-bukti" placeholder="https://..." value={bukti} onChange={(e) => setBukti(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="rf-catatan">Catatan Finance (wajib saat tolak)</label>
                  <textarea id="rf-catatan" rows={3} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="submit" className="btn btnPrimary" disabled={busy}>
                    {busy ? 'Memproses...' : 'Setujui & Proses Refund'}
                  </button>
                  <button type="button" className="btn btnDanger" disabled={busy} onClick={() => void handleTolak()}>
                    Tolak Pengajuan
                  </button>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>
                  Finance memverifikasi pengajuan lebih dulu; dana baru dikembalikan ke klien setelah disetujui.
                </p>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
