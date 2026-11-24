'use client';

/**
 * Menu Content Strategist (PR-B, OD 20 Nov 2026):
 *   A. Assignment Content Guideline   B. Dashboard Content Guideline
 *   C. Antrean QC Script              D. Assignment Script Writing
 * Isi di-scope server: Content Strategist melihat tugas script & guideline,
 * Leader/OD/Director melihat semuanya.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import TahapTugasPanel from '@/components/TahapTugasPanel';
import TahapHandoverPanel from '@/components/TahapHandoverPanel';
import {
  listTahapTugas, persenSelesai, ST_BELUM, ST_MENUNGGU_QC, ST_REVISI, ST_SEDANG, ST_SELESAI, type TahapTugas,
} from '@/lib/creative-tahap';

export default function ContentStrategistPage() {
  const { role } = useAuth();
  const [reload, setReload] = useState(0);
  const [guideline, setGuideline] = useState<TahapTugas[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTahapTugas({ tahap: ['content_guideline'] }).then((r) => setGuideline(r.data)).catch((err) => setError(errorMessage(err)));
  }, [reload]);

  const n = (st: string) => (guideline ?? []).filter((t) => t.status_efektif === st).length;
  const total = guideline?.length ?? 0;
  const selesai = n(ST_SELESAI);

  return (
    <div className="stack">
      <div><Link href="/creative" className="muted">&larr; Kembali ke Creative</Link></div>
      <header className="pageHeader">
        <h1>Content Strategist</h1>
        <p className="muted">Content Guideline per Brief, QC script, dan penugasan penulisan script.</p>
      </header>

      <TahapHandoverPanel title="Brief yang belum punya Content Guideline" queue="perlu_guideline" tahap="content_guideline" role={role} onAssigned={() => setReload((x) => x + 1)} />
      <TahapTugasPanel title="A. Assignment Content Guideline" role={role} reloadKey={reload}
        filter={{ tahap: ['content_guideline'] }}
        description="Kerjakan guideline, tempel link dokumennya, lalu Submit Hasil. Leader menyetujui (Loloskan QC) atau mengembalikan dengan catatan."
        linkLabel="Link Guideline" emptyText="Belum ada tugas Content Guideline." />

      <section className="card">
        <div className="cardHeader"><h2>B. Dashboard Content Guideline</h2></div>
        {error && <div className="alert alertError" role="alert">{error}</div>}
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <span>Total: <strong>{total}</strong></span>
          <span>Belum dikerjakan: <strong>{n(ST_BELUM)}</strong></span>
          <span>Sedang dikerjakan: <strong>{n(ST_SEDANG)}</strong></span>
          <span>Menunggu approval Leader: <strong>{n(ST_MENUNGGU_QC)}</strong></span>
          <span>Revisi: <strong>{n(ST_REVISI)}</strong></span>
          <span>Selesai: <strong>{selesai}</strong> ({persenSelesai({ total, selesai })})</span>
          <span>Terlambat: <strong>{(guideline ?? []).filter((t) => t.overdue).length}</strong></span>
        </div>
      </section>

      <TahapTugasPanel title="C. Antrean QC Script" role={role} reloadKey={reload}
        filter={{ tahap: ['script'], status: [ST_MENUNGGU_QC] }}
        description="Script yang sudah disubmit dan menunggu QC. Anda tidak bisa meng-QC script tulisan sendiri. Loloskan → menunggu Approval AM; Revisi → kembali ke penulis (catatan wajib)."
        linkLabel="Link Script" emptyText="Tidak ada script yang menunggu QC." />

      <TahapHandoverPanel title="Output yang belum punya penulis Script" queue="perlu_script" tahap="script" role={role} onAssigned={() => setReload((x) => x + 1)} />
      <TahapTugasPanel title="D. Assignment Script Writing" role={role} reloadKey={reload}
        filter={{ tahap: ['script'] }}
        description="Semua tugas penulisan script per output beserta PIC dan statusnya."
        linkLabel="Link Script" emptyText="Belum ada tugas Script." />
    </div>
  );
}
