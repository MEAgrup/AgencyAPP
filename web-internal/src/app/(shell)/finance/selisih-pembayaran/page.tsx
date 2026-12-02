'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { getRekapSelisihPembayaran, type RekapSelisihPembayaran } from '@/lib/finance';

/**
 * Bulan berjalan + sebelas bulan sebelumnya, terbaru dulu. Berbeda dengan Tutup
 * Buku, bulan berjalan IKUT: selisih yang baru diputuskan hari ini justru yang
 * paling sering ingin dicek Finance.
 */
function bulanTerpilihkan(): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < 12; i += 1) {
    const t = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function labelBulan(periode: string): string {
  const [y, m] = periode.split('-');
  return `${NAMA_BULAN[Number(m) - 1] ?? m} ${y}`;
}

function formatTanggal(value: string): string {
  return new Date(value).toLocaleDateString('id-ID');
}

function formatWaktu(value: string): string {
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Rekap Selisih Pembayaran (permintaan Syifa, Finance, 2026-12-01) — transaksi
 * yang selisih pembayarannya diputuskan TIDAK ditagih ulang saat verifikasi,
 * per bulan tanggal diterima, dengan total selisih bulan itu. Read-only: koreksi
 * keputusannya bukan di sini.
 */
export default function RekapSelisihPembayaranPage() {
  const [periode, setPeriode] = useState<string>(() => bulanTerpilihkan()[0]);
  const [data, setData] = useState<RekapSelisihPembayaran | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getRekapSelisihPembayaran(periode);
      setData(res.data);
    } catch (err) {
      setError(errorMessage(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [periode]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="stack">
      <div>
        <h1>Rekap Selisih Pembayaran</h1>
        <p className="muted">
          Pembayaran yang nominalnya kurang dari tagihan dan diputuskan Finance <strong>tidak ditagih
          ulang</strong> saat verifikasi. Transaksinya sudah keluar dari antrean belum lunas; selisihnya
          tercatat di sini. Bulan = tanggal uang diterima.
        </p>
      </div>

      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <label htmlFor="periode">Bulan</label>
        <select id="periode" value={periode} onChange={(e) => setPeriode(e.target.value)}>
          {bulanTerpilihkan().map((b) => (
            <option key={b} value={b}>
              {labelBulan(b)}
            </option>
          ))}
        </select>
      </div>

      {error && <div className="alert alertError" role="alert">{error}</div>}

      {data && (
        <section className="card">
          <div className="grid2">
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Total Selisih {labelBulan(data.periode)}</div>
              <div style={{ fontSize: 20, fontWeight: 600 }}>{data.total_selisih}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Jumlah Transaksi</div>
              <div style={{ fontSize: 20, fontWeight: 600 }}>{data.jumlah}</div>
            </div>
          </div>
        </section>
      )}

      <section className="card">
        {loading && <p className="muted">Memuat...</p>}
        {!loading && data && data.rows.length === 0 && (
          <div className="emptyState">Tidak ada selisih pembayaran yang tidak ditagih di {labelBulan(data.periode)}.</div>
        )}
        {!loading && data && data.rows.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Tanggal Diterima</th>
                  <th>Transaksi</th>
                  <th>Klien</th>
                  <th>Tagihan</th>
                  <th>Diterima</th>
                  <th>Selisih</th>
                  <th>Diputuskan oleh</th>
                  <th>Diputuskan pada</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.verification_id}>
                    <td>{formatTanggal(r.received_date)}</td>
                    <td>
                      <Link href={`/finance/transactions/${r.transaction_id}`}>{r.transaction_id}</Link>
                      {r.installment_no !== null && (
                        <div className="muted" style={{ fontSize: 12 }}>Termin #{r.installment_no}</div>
                      )}
                    </td>
                    <td>
                      <Link href={`/clients/${r.client_id}`}>{r.toko || '—'}</Link>
                      <div className="muted" style={{ fontSize: 12 }}>{r.client_id}</div>
                    </td>
                    <td>{r.tagihan}</td>
                    <td>{r.diterima}</td>
                    <td><strong>{r.selisih}</strong></td>
                    <td>{r.diputuskan_oleh_nama || r.diputuskan_oleh}</td>
                    <td>{formatWaktu(r.diputuskan_pada)}</td>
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
