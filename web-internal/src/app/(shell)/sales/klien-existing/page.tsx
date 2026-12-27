'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { SOURCES } from '@/lib/leads';
import {
  listExistingClientLeads,
  type ExistingClientLeadRow,
} from '@/lib/sales';

export default function RegistrasiTokoBaruKlienExistingPage() {
  const [rows, setRows] = useState<ExistingClientLeadRow[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [qInput, setQInput] = useState<string>('');
  const [sourceInput, setSourceInput] = useState<string>('');
  const [appliedQ, setAppliedQ] = useState<string>('');
  const [appliedSource, setAppliedSource] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listExistingClientLeads({
        q: appliedQ || undefined,
        source: appliedSource || undefined,
      });
      setRows(res.data);
      setTotalCount(res.total_count);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [appliedQ, appliedSource]);

  useEffect(() => {
    load();
  }, [load]);

  function onApply(e: FormEvent) {
    e.preventDefault();
    setAppliedQ(qInput.trim());
    setAppliedSource(sourceInput);
  }

  async function onLoadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await listExistingClientLeads({
        q: appliedQ || undefined,
        source: appliedSource || undefined,
        cursor: nextCursor,
      });
      setRows((prev) => [...prev, ...res.data]);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 26, fontWeight: 700 }}>
          Registrasi Toko Baru Klien Existing
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Klien yang sudah Closed-Success dan ingin transaksi untuk toko atau bisnis lain. Terbuka untuk semua Sales.
        </p>
      </div>

      <section className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Klien Existing</h2>
          <span className="muted" style={{ fontSize: 13 }}>
            {loading ? 'Memuat…' : `${totalCount} lead`}
          </span>
        </div>

        <form
          onSubmit={onApply}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(220px, 1.4fr) minmax(180px, 1fr) auto',
            gap: 12,
            alignItems: 'end',
            marginBottom: 16,
          }}
        >
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="ke-search">Cari (Nama/Telepon/Toko)</label>
            <input
              id="ke-search"
              type="text"
              placeholder="Nama lead, nomor HP, atau nama toko…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>

          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="ke-source">Source (aktivitas asal)</label>
            <select
              id="ke-source"
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
            >
              <option value="">Semua</option>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <button type="submit" className="btn btnPrimary" disabled={loading}>
            Terapkan
          </button>
        </form>

        {error && (
          <div className="alert alertError" style={{ marginBottom: 14 }}>
            {error}
          </div>
        )}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>LEAD ID</th>
                <th>NAMA LEAD</th>
                <th>NOMOR TELEPON</th>
                <th>SOURCE</th>
                <th>TOKO TERDAFTAR</th>
                <th>SALES PIC</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                    Memuat daftar klien existing…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                    Belum ada lead berstatus Closed-Success yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                      <Link
                        href={`/sales/klien-existing/${encodeURIComponent(r.id)}`}
                        style={{
                          fontWeight: 600,
                          color: 'var(--emerald, #1b6b46)',
                          textDecoration: 'underline',
                        }}
                      >
                        {r.id}
                      </Link>
                    </td>
                    <td style={{ verticalAlign: 'top' }}>{r.lead_name}</td>
                    <td style={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}>{r.phone_number}</td>
                    <td style={{ verticalAlign: 'top' }}>{r.source}</td>
                    <td style={{ verticalAlign: 'top' }}>
                      {r.stores.length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {r.stores.map((st) => (
                            <div key={st.client_id}>{st.toko}</div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ verticalAlign: 'top' }}>
                      {r.stores.length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {r.stores.map((st) => (
                            <div key={st.client_id}>{st.sales_pic_name}</div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 12,
            gap: 12,
          }}
        >
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            Klik Lead ID untuk registrasi dan closing toko baru.
          </p>
          {nextCursor && (
            <button
              type="button"
              className="btn btnGhost btnSm"
              onClick={onLoadMore}
              disabled={loadingMore}
            >
              {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
