'use client';

/**
 * M22 — Kepatuhan Brand Analysis: AM & klien yang belum/terlambat membuat
 * (keputusan pemilik 2026-11-26 m22-kepatuhan-brand-analysis).
 *
 * Satu baris = satu kewajiban (kontrak × siklus 90 hari, Strategi pernah Aktif).
 * Tenggat = 14 hari setelah yang lebih akhir dari mulai siklus dan Strategi
 * Aktif. Status dihitung server dari transisi `[Terbit]` pertama kiriman
 * `penuh`; kewajiban yang tenggatnya sudah lewat ikut skor AM (Team
 * Performance, komponen "Disiplin Brand Analysis", bobot 10%).
 *
 * Gerbang baris di server (`canLihatKepatuhan`): Director/OD dan Lead Account
 * melihat semua, AM melihat klien yang ia pegang.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { daftarKepatuhanBrandDeck, LABEL_KEPATUHAN, type BrandDeckKewajiban } from '@/lib/branddeck';

const NADA: Record<string, string> = {
  tepat_waktu: 'badge-green',
  terlambat: 'badge-amber',
  lewat_tenggat: 'badge-red',
  berjalan: 'badge-gray',
};

export default function BrandDeckKepatuhanPage() {
  const [rows, setRows] = useState<BrandDeckKewajiban[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [am, setAm] = useState('');

  useEffect(() => {
    daftarKepatuhanBrandDeck().then(setRows).catch((e) => setErr(errorMessage(e)));
  }, []);

  const daftarAm = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows ?? []) if (r.am_id) m.set(r.am_id, r.am_nama ?? r.am_id);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const tampil = (rows ?? []).filter((r) => (status === '' || r.status === status) && (am === '' || r.am_id === am));

  // Sama dengan komponen skor AM (`private.am_brand_deck_discipline`): hanya
  // kewajiban yang tenggatnya SUDAH lewat (tanggal WIB hari ini).
  const hariIni = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const rekapAm = useMemo(() => {
    const m = new Map<string, { nama: string; total: number; tepat: number; lewat: number }>();
    for (const r of rows ?? []) {
      if (!(r.tenggat < hariIni)) continue;
      const k = r.am_id ?? '—';
      const x = m.get(k) ?? { nama: r.am_nama ?? r.am_id ?? '(tanpa AM)', total: 0, tepat: 0, lewat: 0 };
      x.total += 1;
      if (r.status === 'tepat_waktu') x.tepat += 1;
      if (r.status === 'lewat_tenggat') x.lewat += 1;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.lewat - a.lewat || a.nama.localeCompare(b.nama));
  }, [rows, hariIni]);

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>Kepatuhan Brand Analysis</h1>
          <Link className="btn btnGhost btnSm" href="/account/brand-deck">
            Brand Deck
          </Link>
        </div>
        <p className="muted">
          Setiap siklus 90 hari klien dengan Strategi Aktif wajib punya Brand Analysis &amp; Roadmap (deck penuh) yang
          sudah [Terbit] paling lambat 14 hari setelah siklus mulai atau Strategi Aktif (mana yang lebih akhir).
          Kewajiban yang tenggatnya sudah lewat dihitung dalam skor AM (Disiplin Brand Analysis, 10%).
        </p>
        <div className="row">
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">Semua status</option>
            {Object.entries(LABEL_KEPATUHAN).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={am} onChange={(e) => setAm(e.target.value)} aria-label="AM">
            <option value="">Semua AM</option>
            {daftarAm.map(([id, nama]) => (
              <option key={id} value={id}>
                {nama}
              </option>
            ))}
          </select>
        </div>
      </div>

      {err && <div className="alert alertError">{err}</div>}
      {rows === null && !err && <p className="muted">Memuat…</p>}

      {rows !== null && rekapAm.length > 0 && (
        <div className="card">
          <div className="cardHeader">
            <h2>Rekap per AM — dasar skor (tenggat sudah lewat)</h2>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>AM</th>
                  <th>Kewajiban</th>
                  <th>Tepat waktu</th>
                  <th>Belum dibuat</th>
                  <th>Kepatuhan</th>
                </tr>
              </thead>
              <tbody>
                {rekapAm.map((x) => (
                  <tr key={x.nama}>
                    <td>{x.nama}</td>
                    <td>{x.total}</td>
                    <td>{x.tepat}</td>
                    <td>{x.lewat}</td>
                    <td>{x.total === 0 ? '—' : `${Math.round((x.tepat / x.total) * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rows !== null && (
        <div className="card">
          <div className="cardHeader">
            <h2>Kewajiban per klien</h2>
          </div>
          {tampil.length === 0 ? (
            <p className="muted">Tidak ada kewajiban yang cocok.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Klien</th>
                    <th>AM</th>
                    <th>Siklus</th>
                    <th>Tenggat</th>
                    <th>Terbit</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tampil.map((r) => (
                    <tr key={`${r.contract_id}-${r.siklus_ke}`}>
                      <td>
                        {r.toko}
                        <div className="muted">
                          {r.client_id} · {r.contract_id}
                        </div>
                      </td>
                      <td>{r.am_nama ?? r.am_id ?? '—'}</td>
                      <td>
                        #{r.siklus_ke} · {r.siklus_mulai} s.d. {r.siklus_akhir}
                        <div className="muted">Strategi Aktif {r.strategi_aktif_pada}</div>
                      </td>
                      <td>{r.tenggat}</td>
                      <td>
                        {r.terbit_pertama ? r.terbit_pertama.slice(0, 10) : '—'}
                        {r.deck_id && (
                          <div>
                            <Link href={`/account/brand-deck/${encodeURIComponent(r.deck_id)}`}>{r.deck_id}</Link>
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${NADA[r.status] ?? 'badge-gray'}`}>
                          {LABEL_KEPATUHAN[r.status] ?? r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
