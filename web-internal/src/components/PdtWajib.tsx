'use client';

/**
 * Kewajiban Laporan PDT (PDT-WAJIB-STRG, keputusan pemilik 2026-12-23):
 * layanan ber-STRG wajib Laporan PDT bulanan terbit ke klien, layanan tanpa
 * STRG tidak. Semua status dan tenggat dihitung server — komponen ini hanya
 * menampilkannya.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import {
  kewajibanLaporanLayanan,
  listTagihanLaporanPdt,
  PDT_STATUS_WAJIB_LABEL,
  type PdtAlasanKebutuhan,
  type PdtKewajibanLayanan,
  type PdtLaporanWajib,
  type PdtTagihanLaporan,
} from '@/lib/pdt';
import { pdtLaporanHref } from '@/lib/pdt-deeplink';

const ALASAN: Record<PdtAlasanKebutuhan, string> = {
  pakai_strg: 'Layanan ini memakai Strategi (STRG), jadi Laporan PDT bulanan wajib terbit ke klien paling lambat tanggal 5 bulan berikutnya. Layanan tidak bisa ditutup selama ada laporan wajib yang belum terbit.',
  jenis_strg: 'Layanan lama ini dijual sebelum jenisnya diwajibkan memakai Strategi (STRG), dan ikut aturan yang sama: Laporan PDT bulanan mulai Desember 2026 wajib terbit ke klien paling lambat tanggal 5 bulan berikutnya. Layanan tidak bisa ditutup selama ada laporan wajib yang belum terbit.',
  tanpa_strg: 'Layanan ini tidak memakai Strategi (STRG), jadi Laporan PDT tidak perlu dibuat.',
  belum_ditentukan: 'Menunggu Penentuan Kebutuhan Plan. Laporan PDT menjadi wajib bila layanan ini memakai Strategi (STRG).',
  platform_lain: 'Layanan ini dijual untuk platform di luar Shopee/TikTok Shop, jadi tidak ada data toko untuk Laporan PDT.',
  tagihan_komisi: 'Baris ini tagihan komisi, bukan pekerjaan, jadi Laporan PDT tidak perlu dibuat.',
  dibatalkan: 'Layanan ini sudah dibatalkan, jadi Laporan PDT tidak ditagih lagi.',
};

function labelBulan(periode: string): string {
  return new Date(`${periode}T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function labelTanggal(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function StatusLaporan({ l }: { l: PdtLaporanWajib }) {
  const kelas = l.status === 'terbit' ? 'badge-green' : l.terlambat ? 'badge-red' : 'badge-amber';
  if (l.berjalan && l.status === 'belum_dibuat') return <span className="badge badge-gray">Bulan berjalan</span>;
  return (
    <span className={`badge ${kelas}`}>
      {PDT_STATUS_WAJIB_LABEL[l.status]}{l.terlambat ? ' · Terlambat' : ''}
    </span>
  );
}

/** Kartu di halaman layanan: wajib atau tidak, lalu status tiap bulan. */
export function KewajibanLaporanPdt({ serviceId }: { serviceId: string }) {
  const [data, setData] = useState<PdtKewajibanLayanan | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let batal = false;
    kewajibanLaporanLayanan(serviceId)
      .then((d) => { if (!batal) setData(d); })
      .catch((e) => { if (!batal) setErr(errorMessage(e)); });
    return () => { batal = true; };
  }, [serviceId]);

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>Laporan PDT</h2>
        {data && (
          <span className={`badge ${data.wajib ? 'badge-amber' : 'badge-gray'}`}>
            {data.wajib ? 'Wajib' : data.alasan === 'belum_ditentukan' ? 'Belum ditentukan' : 'Tidak perlu'}
          </span>
        )}
      </div>
      {err && <div className="alert alertError" role="alert">{err}</div>}
      {!data && !err && <p className="muted">Memuat…</p>}
      {data && <p className="muted" style={{ fontSize: 13 }}>{ALASAN[data.alasan]}</p>}
      {data && data.toko_kurang.length > 0 && (
        <div className="alert alertError" role="alert">
          Toko {data.toko_kurang.join(' dan ')} klien ini belum terdaftar aktif, padahal layanan ini membutuhkannya.
          Laporannya tetap ditagih. Daftarkan tokonya di{' '}
          <Link href={`/clients/${encodeURIComponent(data.client_id)}`}>Detail Klien</Link>.
        </div>
      )}
      {data?.wajib && data.laporan.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>Laporan mulai dihitung sejak bulan pertama layanan dikerjakan.</p>
      )}
      {data && data.laporan.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Bulan</th><th>Toko</th><th>Tenggat terbit</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.laporan.map((l) => (
                <tr key={`${l.platform}-${l.client_platform_id}-${l.periode}`}>
                  <td>{labelBulan(l.periode)}</td>
                  <td>{l.platform}</td>
                  <td>{labelTanggal(l.tenggat)}</td>
                  <td><StatusLaporan l={l} /></td>
                  <td>
                    {l.client_platform_id === null
                      ? <Link href={`/clients/${encodeURIComponent(data.client_id)}`}>Daftarkan toko</Link>
                      : <Link href={pdtLaporanHref(data.client_id, l.client_platform_id, l.periode)}>Buka laporan</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Panel di halaman Laporan PDT: laporan wajib yang belum terbit, lintas klien. Tersembunyi bila kosong. */
export function TagihanLaporanPdt({ versi, onPilih }: { versi: number; onPilih: (t: PdtTagihanLaporan) => void }) {
  const [rows, setRows] = useState<PdtTagihanLaporan[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let batal = false;
    listTagihanLaporanPdt()
      .then((d) => { if (!batal) { setRows(d); setErr(null); } })
      .catch((e) => { if (!batal) setErr(errorMessage(e)); });
    return () => { batal = true; };
  }, [versi]);

  if (err) return <div className="alert alertError" role="alert">Daftar laporan wajib gagal dimuat: {err}</div>;
  if (rows.length === 0) return null;
  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <h2>Laporan wajib yang belum terbit ({rows.length})</h2>
          <p className="muted">Dari layanan yang memakai Strategi (STRG) atau yang jenisnya sekarang wajib STRG. Tenggat terbit: tanggal 5 bulan berikutnya.</p>
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Klien</th><th>Toko</th><th>Bulan</th><th>Layanan</th><th>AM</th><th>Tenggat terbit</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={`${t.client_id}-${t.platform}-${t.client_platform_id}-${t.periode}`}>
                <td>{t.toko}</td>
                <td>{t.platform}</td>
                <td>{labelBulan(t.periode)}</td>
                <td>{t.layanan.join(', ')}</td>
                <td>{t.owner_am_nama || 'Belum ditugaskan'}</td>
                <td>{labelTanggal(t.tenggat)}</td>
                <td><StatusLaporan l={t} /></td>
                <td>
                  {t.client_platform_id === null
                    ? <Link href={`/clients/${encodeURIComponent(t.client_id)}`}>Daftarkan toko</Link>
                    : <button type="button" className="btn btnSecondary btnSm" onClick={() => onPilih(t)}>Buka</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
