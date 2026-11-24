'use client';

/**
 * Menu Social Media Officer (PR-B, OD 20 Nov 2026):
 *   A. Antrean QC Aset (rantai PR-A)   B. Assignment Posting   C. Assignment Content Idea
 */
import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import SmoQcQueuePanel from '@/components/SmoQcQueuePanel';
import TahapTugasPanel from '@/components/TahapTugasPanel';
import TahapHandoverPanel from '@/components/TahapHandoverPanel';

export default function SmoPage() {
  const { role } = useAuth();
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((x) => x + 1);
  return (
    <div className="stack">
      <div><Link href="/creative" className="muted">&larr; Kembali ke Creative</Link></div>
      <header className="pageHeader">
        <h1>Social Media Officer</h1>
        <p className="muted">QC aset sebelum ke AM, posting konten yang sudah disetujui, dan content idea per Brief.</p>
      </header>

      <SmoQcQueuePanel />

      <TahapHandoverPanel title="Siap Posting (aset sudah Approved)" queue="perlu_posting" tahap="posting" role={role} onAssigned={refresh} />
      <TahapTugasPanel title="B. Assignment Posting" role={role} reloadKey={reload}
        filter={{ tahap: ['posting'] }}
        description="Buka aset final di kolom Rujukan, posting ke akun klien, lalu tempel LINK PUBLIKASI dan klik Submit Hasil."
        linkLabel="Link Publikasi" emptyText="Tidak ada tugas posting." />

      <TahapHandoverPanel title="Brief yang belum punya Content Idea" queue="perlu_idea" tahap="content_idea" role={role} onAssigned={refresh} />
      <TahapTugasPanel title="C. Assignment Content Idea" role={role} reloadKey={reload}
        filter={{ tahap: ['content_idea'] }}
        description="Tulis ide konten untuk Brief ini (boleh dokumen/link), tempel link-nya, lalu Submit Hasil."
        linkLabel="Link Ide" emptyText="Tidak ada tugas content idea." />
    </div>
  );
}
