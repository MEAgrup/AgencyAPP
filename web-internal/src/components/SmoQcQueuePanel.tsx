'use client';

/**
 * Antrean QC Aset SMO lintas Brief (PR-A, Boy 18 Nov): semua aset [Submitted]
 * Brief Creative + ringkasan menunggu / lolos & revisi hari ini. Keputusannya
 * diambil di panel QC massal halaman Brief (centang + Notes + tombol) —
 * antrean ini menunjukkan Brief mana yang menunggu.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { isHttpUrl } from '@/lib/url';
import { fmtTanggalWib, listSmoQcQueue, type SmoQcQueue } from '@/lib/creative-qc';

export default function SmoQcQueuePanel() {
  const [q, setQ] = useState<SmoQcQueue | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listSmoQcQueue().then(setQ).catch((err) => setError(errorMessage(err)));
  }, []);

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Antrean QC Aset (SMO)</h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Aset yang sudah disubmit Content Creator dan menunggu QC internal. Buka Brief-nya untuk
        meloloskan (&rarr; Review AM) atau mengembalikan dengan catatan, banyak sekaligus.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {q && (
        <div className="row" style={{ gap: 16, marginBottom: 8 }}>
          <span>Menunggu: <strong>{q.menunggu}</strong></span>
          <span>Lolos hari ini: <strong>{q.lolos_hari_ini}</strong></span>
          <span>Revisi hari ini: <strong>{q.revisi_hari_ini}</strong></span>
        </div>
      )}
      {q && q.data.length === 0 && <div className="emptyState">Tidak ada aset yang menunggu QC.</div>}
      {q && q.data.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Brief</th><th>Klien</th><th>Aset</th><th>PIC</th><th>Link</th><th>Disubmit</th></tr>
            </thead>
            <tbody>
              {q.data.map((i) => (
                <tr key={i.asset_id}>
                  <td><Link href={`/creative/briefs/${i.brief_id}`}>{i.brief_title}</Link><div className="muted" style={{ fontSize: 11 }}>{i.brief_id}</div></td>
                  <td>{i.client_nama}</td>
                  <td>
                    <Link href={`/creative/assets/${i.asset_id}`}>{i.asset_id}</Link> <span className="muted">#{i.sequence_no}</span>
                    {i.pernah_dikembalikan > 0 && <span className="badge badge-amber" style={{ marginLeft: 6 }}>revisi ke-{i.pernah_dikembalikan}</span>}
                  </td>
                  <td>{i.pic_nama || i.assigned_pic || '—'}</td>
                  <td>{isHttpUrl(i.output_link) ? <a href={i.output_link} target="_blank" rel="noreferrer">Lihat</a> : (i.output_link || '—')}</td>
                  <td>{fmtTanggalWib(i.submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
