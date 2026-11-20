'use client';

/**
 * Kartu slot + detail slot untuk Jadwal Produksi Harian (M19 §5.1).
 *
 * Bug Boy (Creative), 17 Nov 2026: "Catatan Leader" yang diisi saat menyusun
 * jadwal tersimpan, tapi tidak tampil di slot dan slot tidak bisa diklik.
 *
 * ⚠️ TIDAK ADA JALUR DATA BARU. Detail dirender dari baris `SlotRow` yang
 * SUDAH datang lewat `GET /creative/schedule/{tanggal}` — jadi siapa melihat
 * apa tetap diputuskan server/RLS yang sama (`canReadSchedule` +
 * `ownRowsOnly`): Leader melihat semua slot, staff hanya slot miliknya.
 * Komponen ini tidak memperluas apa pun.
 */

import { useEffect, type ReactNode } from 'react';
import { fmtPersen, fmtQty, ringkasCatatan, type SlotRow } from '@/lib/dailyops';
import { groupOfSlotTask, TOTAL_GROUPS } from '@/lib/stage-groups';

export const LABEL_CATATAN_LEADER = 'Catatan Leader';
/** Instruksi per PIC dari Brief Creative aktif (M7, permintaan Creative 2026-11-19). */
export const LABEL_INSTRUKSI_PIC = 'Instruksi Brief untuk PIC';

/** Isi kartu yang bisa diklik. Tombol aksi (mis. "Tutup slot") dirender
 *  pemanggil DI LUAR tombol ini — tombol bersarang di dalam tombol tidak sah. */
export function SlotKartuIsi({ slot, bentrok }: { slot: SlotRow; bentrok: boolean }) {
  const pratinjau = ringkasCatatan(slot.notes);
  // 3 grup tahapan Creative (permintaan Boy 2026-11-19) — dari jenis pekerjaan slot.
  const grup = groupOfSlotTask(slot.task_type);
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
        <strong style={{ fontSize: 13 }}>{slot.waktu_mulai}&ndash;{slot.waktu_selesai}</strong>
        <span className="badge badge-blue">{slot.task_type}</span>
      </div>
      {grup && (
        <div data-testid="slot-grup" className="muted" style={{ fontSize: 11, marginTop: 2 }}>
          {grup.nomor}/{TOTAL_GROUPS} · {grup.label}
        </div>
      )}
      <div style={{ fontSize: 13, marginTop: 4 }}>{slot.client_name || slot.client_id}</div>
      <div className="muted" style={{ fontSize: 12 }}>
        {slot.assigned_pic_nama || slot.assigned_pic}
        {slot.jenis_paket ? ` · ${slot.jenis_paket}` : ''}
      </div>
      <div style={{ fontSize: 12, marginTop: 6 }}>
        target <strong>{slot.target_qty}</strong>
        {' · '}aktual <strong>{fmtQty(slot.actual_qty)}</strong>
        {' · '}sisa <strong>{fmtQty(slot.sisa_qty)}</strong>
        {' · '}{fmtPersen(slot.penyelesaian_pct)}
      </div>
      {pratinjau && (
        <div
          data-testid="slot-catatan"
          title={`${LABEL_CATATAN_LEADER}: ${slot.notes ?? ''}`}
          style={{
            fontSize: 12, marginTop: 6, padding: '4px 6px', borderRadius: 4,
            background: '#fff7e6', borderLeft: '3px solid #e0a800', overflowWrap: 'anywhere',
          }}
        >
          <span aria-hidden="true">📝 </span>
          <strong>{LABEL_CATATAN_LEADER}:</strong> {pratinjau}
        </div>
      )}
      {slot.instruksi_pic.length > 0 && (
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }} data-testid="slot-instruksi-badge">
          📋 {slot.instruksi_pic.length} instruksi brief untuk PIC
        </div>
      )}
      {bentrok && (
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
          bertumpang dengan slot lain di studio ini
        </div>
      )}
    </>
  );
}

function Baris({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '4px 0' }}>
      <dt className="muted" style={{ fontSize: 13 }}>{label}</dt>
      <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{children}</dd>
    </div>
  );
}

/** Isi detail slot — dipisah dari overlay supaya bisa diuji tanpa DOM. */
export function SlotDetailIsi({ slot }: { slot: SlotRow }) {
  const catatan = (slot.notes ?? '').trim();
  return (
    <div className="stack" style={{ gap: 12 }}>
      <section>
        <h3 style={{ margin: '0 0 6px' }}>{LABEL_CATATAN_LEADER}</h3>
        {catatan === '' ? (
          <p className="muted" style={{ margin: 0 }}>Tidak ada catatan dari Leader.</p>
        ) : (
          <p data-testid="slot-catatan-lengkap" style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {catatan}
          </p>
        )}
      </section>
      {slot.instruksi_pic.length > 0 && (
        <section data-testid="slot-instruksi-pic">
          <h3 style={{ margin: '0 0 6px' }}>{LABEL_INSTRUKSI_PIC}</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {slot.instruksi_pic.map((x) => (
              <li key={x.brief_id} style={{ marginBottom: 6 }}>
                <strong>{x.brief_title}</strong>{' '}
                <span className="muted" style={{ fontSize: 12 }}>
                  ({x.brief_id}) · due {x.due_date ?? '—'}{x.due_date ? (x.due_date_khusus_pic ? ' (khusus PIC)' : ' (Due Date Brief)') : ''}
                </span>
                {x.instruksi && (
                  <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{x.instruksi}</div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <dl style={{ margin: 0 }}>
        <Baris label="Klien">{slot.client_name ? `${slot.client_name} (${slot.client_id})` : slot.client_id}</Baris>
        <Baris label="PIC">{slot.assigned_pic_nama ? `${slot.assigned_pic_nama} (${slot.assigned_pic})` : slot.assigned_pic}</Baris>
        <Baris label="Tanggal">{slot.tanggal}</Baris>
        <Baris label="Waktu">{slot.waktu_mulai}&ndash;{slot.waktu_selesai} WIB</Baris>
        <Baris label="Studio">{slot.studio_nama || slot.studio_code}</Baris>
        <Baris label="Jenis pekerjaan">
          {slot.task_type}
          {groupOfSlotTask(slot.task_type) && ` · ${groupOfSlotTask(slot.task_type)!.label}`}
        </Baris>
        <Baris label="Jenis paket">{slot.jenis_paket || '—'}</Baris>
        <Baris label="Status">{slot.actual_qty === null ? 'Belum ditutup' : 'Sudah ditutup'}</Baris>
        <Baris label="Target / aktual / sisa">
          {slot.target_qty} / {fmtQty(slot.actual_qty)} / {fmtQty(slot.sisa_qty)} &middot; {fmtPersen(slot.penyelesaian_pct)}
        </Baris>
        <Baris label="ID slot">{slot.id}</Baris>
      </dl>
    </div>
  );
}

/** Modal detail slot. Tutup lewat tombol, klik latar, atau Escape. */
export function SlotDetailModal({ slot, onClose }: { slot: SlotRow; onClose: () => void }) {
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
        aria-labelledby="slot-detail-judul"
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 id="slot-detail-judul" style={{ margin: 0 }}>Detail slot</h2>
          <button type="button" className="btn btnSecondary btnSm" onClick={onClose} autoFocus>
            Tutup
          </button>
        </div>
        <SlotDetailIsi slot={slot} />
      </div>
    </div>
  );
}
