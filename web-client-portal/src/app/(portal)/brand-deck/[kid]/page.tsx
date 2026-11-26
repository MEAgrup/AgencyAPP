'use client';

/**
 * Satu Brand Analysis & Roadmap, dirender penuh di dalam portal.
 *
 * Iframe SAME-ORIGIN seperti halaman laporan: dokumen deck membawa CSS, font
 * tertanam, dan skrip skalanya sendiri, jadi diisolasi dari shell portal.
 * Server selalu merender mode klien (tanpa angka internal) dan mencatat setiap
 * pembukaan. Tombol "Unduh PDF" ada di dalam dokumen (cetak 16:9).
 */
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { brandDeckHtmlUrl, getBrandDecks, labelPeriode } from '@/lib/portal-data';
import { type PortalBrandDeckRow } from '@/lib/types';

const TIDAK_DITEMUKAN = '[kiriman brand deck tidak ditemukan]';

export default function BrandDeckDetailPage({ params }: { params: Promise<{ kid: string }> }) {
  const { kid } = use(params);
  const kirimanId = Number(kid);
  const [meta, setMeta] = useState<PortalBrandDeckRow | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isInteger(kirimanId) || kirimanId <= 0) {
      setErr(TIDAK_DITEMUKAN);
      return;
    }
    getBrandDecks()
      .then((rows) => {
        const found = rows.find((r) => r.kiriman_id === kirimanId);
        if (!found) setErr(TIDAK_DITEMUKAN);
        else setMeta(found);
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [kirimanId]);

  return (
    <div className="stack">
      <div>
        <Link href="/brand-deck">&larr; Semua Brand Analysis &amp; Roadmap</Link>
        <h1 style={{ marginTop: 8 }}>Brand Analysis &amp; Roadmap 90 Hari</h1>
        {meta && <p className="muted">{labelPeriode(meta.periode_mulai, meta.periode_akhir)}</p>}
      </div>

      {err && <div className="alert alertError">{err}</div>}

      {!err && meta && (
        <>
          <iframe
            title="Brand Analysis & Roadmap"
            src={brandDeckHtmlUrl(kirimanId)}
            style={{
              width: '100%',
              height: 'calc(100vh - 220px)',
              minHeight: 600,
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              background: '#fff',
            }}
          />
          <p className="muted" style={{ fontSize: 12 }}>
            Dokumen tidak muncul?{' '}
            <a href={brandDeckHtmlUrl(kirimanId)} target="_blank" rel="noreferrer">
              Buka di tab baru
            </a>
            . Untuk menyimpan sebagai PDF, buka di tab baru lalu tekan tombol &quot;Unduh PDF&quot;.
          </p>
        </>
      )}
    </div>
  );
}
