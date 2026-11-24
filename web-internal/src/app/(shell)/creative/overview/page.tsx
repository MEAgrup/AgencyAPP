'use client';

/**
 * Leader Overview Dashboard (PR-B, OD 20 Nov 2026):
 *   A. Ringkasan produksi   B. Progres per peran   C. Workload per PIC   D. Bottleneck
 * Semua angka dihitung server dari tugas & aset saat dibuka (tidak diketik).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  BOTTLENECK_LABEL, bottleneckTerbesar, canSeeOverview, getCreativeOverview, persenSelesai,
  type CreativeOverview, type HitungStatus, type OverviewBottleneck,
} from '@/lib/creative-tahap';

function barisHitung(label: string, h: HitungStatus) {
  return (
    <tr key={label}>
      <td>{label}</td><td>{h.total}</td><td>{h.belum}</td><td>{h.berjalan}</td><td>{h.menunggu_qc}</td>
      <td>{h.menunggu_approval}</td><td>{h.revisi}</td><td>{h.selesai}</td><td>{persenSelesai(h)}</td><td>{h.overdue}</td>
    </tr>
  );
}

export default function CreativeOverviewPage() {
  const { role } = useAuth();
  const [o, setO] = useState<CreativeOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const boleh = canSeeOverview(role);

  useEffect(() => {
    if (!boleh) return;
    getCreativeOverview().then(setO).catch((err) => setError(errorMessage(err)));
  }, [boleh]);

  const top = o ? bottleneckTerbesar(o.bottleneck) : null;

  return (
    <div className="stack">
      <div><Link href="/creative" className="muted">&larr; Kembali ke Creative</Link></div>
      <header className="pageHeader">
        <h1>Leader Overview Dashboard</h1>
        <p className="muted">Posisi produksi Creative hari ini{o ? ` (${o.hari_ini})` : ''}.</p>
      </header>
      {!boleh && <div className="alert alertError" role="alert">[anda tidak memiliki akses ke tugas tahap ini]</div>}
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {boleh && !o && !error && <div className="pageLoading">Memuat...</div>}
      {o && (
        <>
          <section className="card">
            <div className="cardHeader"><h2>A. Ringkasan</h2></div>
            <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
              <span>Brief diproses: <strong>{o.brief_diproses}</strong></span>
              <span>Total tugas: <strong>{o.ringkasan.total}</strong></span>
              <span>Selesai: <strong>{o.ringkasan.selesai}</strong> ({persenSelesai(o.ringkasan)})</span>
              <span>Menunggu QC/Approval: <strong>{o.ringkasan.menunggu_qc + o.ringkasan.menunggu_approval}</strong></span>
              <span>Revisi: <strong>{o.ringkasan.revisi}</strong></span>
              <span>Terlambat: <strong>{o.ringkasan.overdue}</strong></span>
            </div>
          </section>

          <section className="card">
            <div className="cardHeader"><h2>B. Progres per Peran</h2></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Peran</th><th>Total</th><th>Belum</th><th>Berjalan</th><th>Menunggu QC</th><th>Menunggu Approval</th><th>Revisi</th><th>Selesai</th><th>% Selesai</th><th>Terlambat</th></tr></thead>
                <tbody>
                  {barisHitung('Content Strategist (guideline)', o.per_peran.content_strategist)}
                  {barisHitung('Content Creator (script, shooting, editing)', o.per_peran.content_creator)}
                  {barisHitung('SMO (posting, content idea)', o.per_peran.smo)}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="cardHeader"><h2>C. Workload per PIC</h2></div>
            {o.workload.length === 0 ? <div className="emptyState">Belum ada tugas yang ditugaskan.</div> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>PIC</th><th>Belum Mulai</th><th>Sedang / Revisi</th><th>Menunggu QC/Approval</th><th>Selesai</th><th>Terlambat</th></tr></thead>
                  <tbody>
                    {o.workload.map((w) => (
                      <tr key={w.pic_employee_id}>
                        <td>{w.pic_nama || w.pic_employee_id}</td><td>{w.belum}</td><td>{w.aktif}</td><td>{w.menunggu_qc}</td><td>{w.selesai}</td>
                        <td>{w.overdue > 0 ? <span className="badge badge-red">{w.overdue}</span> : 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="cardHeader"><h2>D. Bottleneck</h2></div>
            {top
              ? <p>Antrean terpanjang: <strong>{BOTTLENECK_LABEL[top.key]}</strong> ({top.n}).</p>
              : <p className="muted">Tidak ada antrean yang menumpuk.</p>}
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Antrean</th><th>Jumlah</th></tr></thead>
                <tbody>
                  {(Object.keys(BOTTLENECK_LABEL) as (keyof OverviewBottleneck)[]).map((k) => (
                    <tr key={k}><td>{BOTTLENECK_LABEL[k]}</td><td>{o.bottleneck[k]}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
