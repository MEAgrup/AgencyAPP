/**
 * Daftar "apa yang salah dan apa yang harus diperbaiki" satu unggahan PDT
 * (PDT-UPLOAD-PERBAIKAN). Isinya seluruhnya dari server (`pdt.susunPerbaikan`) —
 * komponen ini hanya menampilkannya, dipakai pratinjau, hasil simpan, riwayat,
 * dan kartu yang dibuka dari notifikasi.
 */
import type { PdtPerbaikan } from '@/lib/pdt';

const PIHAK_LABEL: Record<string, string> = {
  lead_account: 'Perlu Lead Account',
  tim_teknis: 'Bila berulang: tim teknis',
};

export default function PdtPerbaikanList({ daftar }: { daftar: readonly PdtPerbaikan[] }) {
  return (
    // Latar + warna teks sendiri: daftar ini sering berada di dalam `.alert` berwarna, dan paragraf merah/kuning sulit dibaca.
    <ol style={{ margin: '8px 0 0', padding: '10px 12px 10px 30px', display: 'grid', gap: 10, background: 'var(--color-surface)', color: 'var(--color-text)', borderRadius: 6 }}>
      {daftar.map((p, i) => (
        <li key={`${p.kode}-${p.berkas ?? p.modul_kode ?? ''}-${i}`} style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
          <strong>{p.judul}</strong>{' '}
          <span className={`badge ${p.menghalangi ? 'badge-red' : 'badge-amber'}`}>
            {p.menghalangi ? 'Wajib diperbaiki' : 'Data ini tidak masuk laporan'}
          </span>
          {PIHAK_LABEL[p.pihak] && <span className="badge badge-gray" style={{ marginLeft: 4 }}>{PIHAK_LABEL[p.pihak]}</span>}
          <div style={{ marginTop: 2 }}>{p.masalah}</div>
          <div style={{ marginTop: 2 }}><strong>Perbaikan:</strong> {p.perbaikan}</div>
        </li>
      ))}
    </ol>
  );
}
