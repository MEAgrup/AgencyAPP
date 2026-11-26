'use client';

/**
 * Brand Analysis & Roadmap 90 Hari — daftar yang sudah diterbitkan tim (M22).
 *
 * Satu kartu per siklus 90 hari: deck penuh yang terbit paling akhir. Draf,
 * deck yang dicabut, dan review bulanan (deck evaluasi) tidak tampil di sini —
 * server menyaring status dan jenisnya, jadi menebak id pun tidak membukanya.
 * Halaman ini terpisah dari "Laporan" (M20 R11: satu permukaan laporan).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { getBrandDecks, labelPeriode } from '@/lib/portal-data';
import { type PortalBrandDeckRow } from '@/lib/types';

export default function BrandDeckPage() {
  const [rows, setRows] = useState<PortalBrandDeckRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    getBrandDecks().then(setRows).catch((e) => setErr(errorMessage(e)));
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>Brand Analysis &amp; Roadmap</h1>
        <p className="muted">Analisis brand dan rencana kerja 90 hari yang disusun tim MEA untuk akun Anda.</p>
      </div>

      {err && <div className="alert alertError">{err}</div>}
      {rows === null && !err && <p className="muted">Memuat…</p>}

      {rows !== null && rows.length === 0 && (
        <div className="card">
          <p>Belum ada Brand Analysis &amp; Roadmap yang diterbitkan.</p>
          <p className="muted">Dokumen akan muncul di sini begitu tim menerbitkannya di awal siklus kerja.</p>
        </div>
      )}

      {rows !== null && rows.length > 0 && (
        <div className="stack">
          {rows.map((r) => (
            <Link
              key={r.kiriman_id}
              href={`/brand-deck/${r.kiriman_id}`}
              className="card"
              style={{ display: 'block', textDecoration: 'none' }}
            >
              <strong>Roadmap 90 Hari</strong>
              <div className="muted" style={{ marginTop: 4 }}>
                {labelPeriode(r.periode_mulai, r.periode_akhir)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
