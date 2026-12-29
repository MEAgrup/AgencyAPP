'use client';

/**
 * Monitoring Laporan Klien (keputusan pemilik 2026-12-29): rekap Laporan PDT
 * yang sudah terbit dan Master Deck AM yang sudah dibuat, satu baris per toko.
 * Isi dan cakupan ditentukan server; halaman ini hanya mencari dan menampilkan.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import {
  hrefDetail, KOLOM, labelPeriode, labelToko, labelWaktuWib, saringKlien,
  type BarisMonitoring, type KolomMonitoring,
} from '@/lib/monitoring-laporan';

type Pilihan = { baris: BarisMonitoring; kolom: KolomMonitoring };

const daftar = (xs: string[]) => (xs.length > 0 ? xs.join(', ') : '—');

function PopUp({ baris, kolom, onClose }: Pilihan & { onClose: () => void }) {
  const def = KOLOM[kolom];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="monitoring-judul"
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'nowrap' }}>
          <div>
            <h2 id="monitoring-judul" style={{ margin: 0 }}>{baris.klien_nama} – {def.judul}</h2>
            <p className="muted" style={{ margin: 0 }}>{labelToko(baris)}</p>
          </div>
          <button type="button" className="btn btnSecondary btnSm" onClick={onClose} autoFocus>Tutup</button>
        </div>
        {def.pdt && !baris.boleh_buka_laporan && (
          <p className="muted">Peran Anda bisa memantau status, tetapi tidak bisa membuka isi Laporan PDT.</p>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>{def.periode}</th><th>{def.pdt ? 'Terakhir terbit' : 'Terakhir diubah'}</th><th>Aksi</th></tr>
            </thead>
            <tbody>
              {baris[kolom].map((d) => {
                const href = hrefDetail(baris, kolom, d);
                return (
                  <tr key={d.id}>
                    <td>
                      {labelPeriode(d, def.mingguan)}
                      {d.lite && <>{' '}<span className="badge badge-gray">Lite</span></>}
                    </td>
                    <td>{labelWaktuWib(d.selesai_pada)}</td>
                    <td>{href ? <Link className="btn btnSecondary btnSm" href={href}>Lihat detail</Link> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Bagian({ judul, catatan, satuan, kolom, rows, onPilih }: {
  judul: string; catatan: string; satuan: string; kolom: KolomMonitoring[];
  rows: BarisMonitoring[]; onPilih: (p: Pilihan) => void;
}) {
  // State pencarian ada di sini supaya kedua bagian saling lepas.
  const [cari, setCari] = useState('');
  const tampil = saringKlien(rows, cari);
  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <h2>{judul}</h2>
          <p className="muted">{catatan}</p>
        </div>
      </div>
      <div className="field" style={{ maxWidth: 360, marginBottom: 12 }}>
        <input
          type="search"
          placeholder="Cari nama klien"
          aria-label={`Cari nama klien di ${judul}`}
          value={cari}
          onChange={(e) => setCari(e.target.value)}
        />
      </div>
      {tampil.length === 0 ? (
        <p className="muted">{rows.length === 0 ? 'Belum ada toko klien untuk dipantau.' : 'Tidak ada klien yang cocok.'}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nama klien</th><th>Jasa yang diambil</th><th>Toko / Platform</th>
                <th>CRO/AM</th><th>Sales</th><th>Advertiser</th>
                {kolom.map((k) => <th key={k}>{KOLOM[k].kolom}</th>)}
              </tr>
            </thead>
            <tbody>
              {tampil.map((r) => (
                <tr key={r.client_platform_id}>
                  <td>{r.klien_nama}</td>
                  <td>{daftar(r.layanan)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{labelToko(r)}</td>
                  <td>{r.am_nama ?? '—'}</td>
                  <td>{r.sales_nama ?? '—'}</td>
                  <td>{daftar(r.advertiser_nama)}</td>
                  {kolom.map((k) => (
                    <td key={k}>
                      {r[k].length === 0 ? (
                        <span className="muted" title="Belum ada yang selesai">—</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btnSecondary btnSm"
                          style={{ whiteSpace: 'nowrap' }}
                          aria-label={`${KOLOM[k].judul} ${r.klien_nama} ${labelToko(r)}: ${r[k].length} ${satuan}`}
                          onClick={() => onPilih({ baris: r, kolom: k })}
                        >
                          {r[k].length} {satuan}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function MonitoringLaporanPage() {
  const [rows, setRows] = useState<BarisMonitoring[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pilih, setPilih] = useState<Pilihan | null>(null);

  useEffect(() => {
    let batal = false;
    api.get<{ data: BarisMonitoring[] }>('/account/monitoring-laporan')
      .then((r) => { if (!batal) setRows(r.data); })
      .catch((e) => { if (!batal) setErr(errorMessage(e)); });
    return () => { batal = true; };
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>Monitoring Laporan Klien</h1>
        <p className="muted">
          Hanya laporan dan deck yang sudah selesai yang tampil. Tanda — berarti belum ada yang selesai.
        </p>
      </div>
      {err && <div className="alert alertError" role="alert">{err}</div>}
      {!rows && !err && <p className="muted">Memuat…</p>}
      {rows && (
        <>
          <Bagian
            judul="Monitoring Laporan PDT"
            catatan="Dihitung setelah laporan diterbitkan ke klien. Data yang baru diunggah atau laporan yang masih draf belum dihitung."
            satuan="laporan" kolom={['weekly_report', 'monthly_report']} rows={rows} onPilih={setPilih}
          />
          <Bagian
            judul="Monitoring Master Deck AM"
            catatan="Dihitung setelah deck dibuat di Master Deck AM. Deck Lite tampil di kolom Onboarding Deck."
            satuan="deck" kolom={['onboarding_deck', 'weekly_deck', 'monthly_deck']} rows={rows} onPilih={setPilih}
          />
        </>
      )}
      {pilih && <PopUp {...pilih} onClose={() => setPilih(null)} />}
    </div>
  );
}
