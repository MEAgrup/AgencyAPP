'use client';

/**
 * M22 Brand Deck — daftar deck per klien + buat deck dari kontrak (PRD M22 §2.10, §6.6).
 *
 * Gerbang barisnya di server (`branddeck.canBacaDeck` + RLS); halaman ini
 * hanya memilih klien, menampilkan deck yang terbaca, dan membuat deck baru
 * dari satu kontrak klien (satu deck per kontrak — server yang menolak
 * duplikat). Semua angka deck dirakit dan dibekukan di server.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import StatusBadge from '@/components/StatusBadge';
import { errorMessage, MAX_PAGE_LIMIT } from '@/lib/api';
import { buatBrandDeck, daftarBrandDeck, type BrandDeckDaftarBaris } from '@/lib/branddeck';
import { listClients, type Client } from '@/lib/clients';
import { listContracts, type Contract } from '@/lib/contract';

export default function BrandDeckDaftarPage() {
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [clientsErr, setClientsErr] = useState<string | null>(null);
  const [clientId, setClientId] = useState('');

  const [baris, setBaris] = useState<BrandDeckDaftarBaris[] | null>(null);
  const [kontrak, setKontrak] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [kontrakId, setKontrakId] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [buatErr, setBuatErr] = useState<string | null>(null);

  useEffect(() => {
    listClients({ limit: MAX_PAGE_LIMIT })
      .then((r) => setClients(r.data))
      .catch((e) => setClientsErr(errorMessage(e)));
    const q = new URLSearchParams(window.location.search).get('client_id');
    if (q) setClientId(q);
  }, []);

  const muat = useCallback(async (cid: string) => {
    if (cid === '') {
      setBaris(null);
      setKontrak([]);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const [d, k] = await Promise.all([daftarBrandDeck(cid), listContracts(cid)]);
      setBaris(d);
      setKontrak(k);
    } catch (e) {
      setErr(errorMessage(e));
      setBaris(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setKontrakId('');
    setBuatErr(null);
    void muat(clientId);
  }, [clientId, muat]);

  // Kontrak yang belum punya deck — satu deck per kontrak.
  const kontrakBebas = useMemo(() => {
    const dipakai = new Set((baris ?? []).map((b) => b.deck.contract_id));
    return kontrak.filter((k) => !dipakai.has(k.id));
  }, [baris, kontrak]);

  async function buat() {
    if (kontrakId === '') return;
    setSibuk(true);
    setBuatErr(null);
    try {
      const d = await buatBrandDeck(kontrakId);
      router.push(`/account/brand-deck/${encodeURIComponent(d.deck.id)}`);
    } catch (e) {
      setBuatErr(errorMessage(e));
    } finally {
      setSibuk(false);
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>Brand Deck</h1>
          <Link className="btn btnSecondary btnSm" href="/account/brand-deck/kepatuhan">
            Kepatuhan Brand Analysis
          </Link>
        </div>
        <p className="muted">
          Brand Analysis &amp; Roadmap 90 Hari untuk klien premium. Angka dirakit dari Laporan PDT, Strategi, dan
          Plan lalu dibekukan per kiriman; deck klien hanya tampil di portal setelah [Terbit].
        </p>
        <div className="field">
          <label htmlFor="bd-klien">Klien</label>
          <select id="bd-klien" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">— pilih klien —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.toko} ({c.id})
              </option>
            ))}
          </select>
        </div>
        {clientsErr && <div className="alert alertError">{clientsErr}</div>}
      </div>

      {err && <div className="alert alertError">{err}</div>}
      {loading && <p className="muted">Memuat…</p>}

      {baris !== null && (
        <div className="card">
          <div className="cardHeader">
            <h2>Deck klien ini</h2>
          </div>
          {baris.length === 0 ? (
            <p className="muted">Belum ada deck untuk klien ini.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Toko</th>
                    <th>Periode kontrak</th>
                    <th>Kiriman terbaru</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {baris.map((b) => (
                    <tr key={b.deck.id}>
                      <td>
                        <Link href={`/account/brand-deck/${encodeURIComponent(b.deck.id)}`}>{b.deck.id}</Link>
                      </td>
                      <td>{b.deck.toko}</td>
                      <td>
                        {b.deck.periode_mulai} s.d. {b.deck.periode_akhir}
                      </td>
                      <td>
                        {b.kiriman_terbaru ? (
                          <Link href={`/account/brand-deck/kiriman/${b.kiriman_terbaru.id}`}>
                            #{b.kiriman_terbaru.id} · {b.kiriman_terbaru.jenis}
                          </Link>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {b.kiriman_terbaru ? <StatusBadge status={b.kiriman_terbaru.publikasi.status} /> : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Buat deck baru</h3>
          {kontrakBebas.length === 0 ? (
            <p className="muted">Semua kontrak klien ini sudah punya deck.</p>
          ) : (
            <div className="row">
              <select value={kontrakId} onChange={(e) => setKontrakId(e.target.value)} aria-label="Kontrak">
                <option value="">— pilih kontrak —</option>
                {kontrakBebas.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.id} · {k.jenis} · {k.tanggal_mulai} s.d. {k.tanggal_akhir}
                  </option>
                ))}
              </select>
              <button className="btn btnPrimary" disabled={sibuk || kontrakId === ''} onClick={() => void buat()}>
                {sibuk ? 'Membuat…' : 'Buat deck'}
              </button>
            </div>
          )}
          {buatErr && <div className="alert alertError">{buatErr}</div>}
        </div>
      )}
    </div>
  );
}
