'use client';

/**
 * Menu Videographer / Content Creator (PR-B, OD 20 Nov 2026):
 *   A. Antrean Script (baru & revisi)   B. Antrean Shooting   C. Antrean Editing
 * Staff melihat tugasnya sendiri; Leader/OD/Director melihat semua.
 * Editing dikerjakan lewat halaman Asset (submit → QC SMO → AM → Store Ops).
 */
import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import TahapTugasPanel from '@/components/TahapTugasPanel';
import TahapHandoverPanel from '@/components/TahapHandoverPanel';
import { ST_BELUM, ST_REVISI, ST_SEDANG } from '@/lib/creative-tahap';

export default function VideographerPage() {
  const { role } = useAuth();
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((x) => x + 1);
  return (
    <div className="stack">
      <div><Link href="/creative" className="muted">&larr; Kembali ke Creative</Link></div>
      <header className="pageHeader">
        <h1>Videographer / Content Creator</h1>
        <p className="muted">Script yang perlu ditulis, jadwal shooting, dan editing per output.</p>
      </header>

      <TahapTugasPanel title="A. Antrean Script (baru & revisi)" role={role} reloadKey={reload}
        filter={{ tahap: ['script'], status: [ST_BELUM, ST_SEDANG, ST_REVISI] }}
        description="Klik Mulai Kerjakan, tulis script, tempel link-nya, lalu Submit Hasil. Script yang dikembalikan muncul dengan catatan revisinya — klik Kerjakan Ulang."
        linkLabel="Link Script" emptyText="Tidak ada script yang perlu dikerjakan." />

      <TahapHandoverPanel title="Siap Shooting (script sudah disetujui)" queue="perlu_shooting" tahap="shooting" role={role} onAssigned={refresh} />
      <TahapTugasPanel title="B. Antrean Shooting" role={role} reloadKey={reload}
        filter={{ tahap: ['shooting'] }}
        description="Buka link script di kolom Rujukan. Sesudah shooting, tempel link footage dan klik Submit Hasil — tugas langsung selesai."
        linkLabel="Link Footage" emptyText="Tidak ada tugas shooting." />

      <TahapHandoverPanel title="Editing Baru (shooting sudah selesai)" queue="perlu_editing" tahap="editing" role={role} onAssigned={refresh} />
      <TahapTugasPanel title="C. Antrean Editing" role={role} reloadKey={reload}
        filter={{ tahap: ['editing'] }}
        description="Editing dikerjakan di halaman Asset: buka Asset-nya, tempel link hasil edit, Submit. Statusnya di sini mengikuti QC SMO → AM."
        linkLabel="Link Hasil Edit" emptyText="Tidak ada tugas editing." />
    </div>
  );
}
