'use client';

/**
 * Instruksi + Due Date per PIC pada sebuah Brief Creative (permintaan Boy,
 * Creative — disetujui pemilik 2026-11-19).
 *
 * Siapa melihat apa diputuskan SERVER (`GET /briefs/{id}/pic-instruksi`, RLS
 * `brief_pic_instruksi_select`): Leader/AM/OD/Director menerima semua PIC,
 * staff hanya barisnya sendiri. Komponen ini hanya merender yang datang, dan
 * hanya menampilkan form tulis bila `canEdit` (Leader Creative / Director) —
 * server tetap menolak yang lain dengan 403.
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import {
  dueDatePicLabel,
  listPicInstruksi,
  setPicInstruksi,
  type PicInstruksi,
} from '@/lib/creative';
import type { AssignableEmployee } from '@/lib/types';
import EmployeePicker from '@/components/EmployeePicker';

/** Daftar murni — dipisah supaya bisa diuji tanpa DOM/fetch. */
export function PicInstruksiDaftar({
  rows,
  canEdit,
  onEdit,
}: {
  rows: PicInstruksi[];
  canEdit: boolean;
  onEdit?: (r: PicInstruksi) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="emptyState">
        {canEdit
          ? 'Belum ada instruksi khusus per PIC. Semua PIC memakai Instruksi & Due Date Brief.'
          : 'Tidak ada instruksi khusus untuk Anda — ikuti Instruksi & Due Date Brief di atas.'}
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>PIC</th>
            <th>Instruksi untuk PIC</th>
            <th>Due Date</th>
            {canEdit && <th></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.pic_employee_id} data-testid="pic-instruksi-row">
              <td>
                {r.pic_nama || r.pic_employee_id}
                {r.pic_nama && <div className="muted" style={{ fontSize: 11 }}>{r.pic_employee_id}</div>}
              </td>
              <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {r.instruksi || <span className="muted">— (ikut Instruksi Brief)</span>}
              </td>
              <td>{dueDatePicLabel(r)}</td>
              {canEdit && (
                <td>
                  <button type="button" className="btn btnSecondary btnSm" onClick={() => onEdit?.(r)}>
                    Ubah
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PicInstruksiPanel({
  briefId,
  canEdit,
  picCandidates,
  picLoading,
  picError,
  refreshKey,
}: {
  briefId: string;
  canEdit: boolean;
  picCandidates: AssignableEmployee[] | null;
  picLoading: boolean;
  picError: string | null;
  /** Naikkan untuk memuat ulang (mis. sesudah Assign Team menulis instruksi). */
  refreshKey: number;
}) {
  const [rows, setRows] = useState<PicInstruksi[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pic, setPic] = useState('');
  const [instruksi, setInstruksi] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await listPicInstruksi(briefId);
      setRows(res.data);
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [briefId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  function startEdit(r: PicInstruksi) {
    setPic(r.pic_employee_id);
    setInstruksi(r.instruksi ?? '');
    setDueDate(r.pic_due_date ?? '');
    setSaveError(null);
    setSaveMessage(null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    setSaveMessage(null);
    if (pic === '') {
      setSaveError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    setSaving(true);
    try {
      await setPicInstruksi(briefId, {
        pic_employee_id: pic,
        instruksi: instruksi.trim() === '' ? null : instruksi,
        due_date: dueDate === '' ? null : dueDate,
      });
      setSaveMessage('Instruksi PIC tersimpan.');
      setPic('');
      setInstruksi('');
      setDueDate('');
      await load();
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>{canEdit ? 'Instruksi & Due Date per PIC' : 'Instruksi & Due Date untuk Anda'}</h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Due date khusus PIC menggantikan Due Date Brief untuk PIC tersebut saja. Kosong ⇒ ikut Due Date Brief.
      </p>
      {loadError && <div className="alert alertError" role="alert">{loadError}</div>}
      {rows && <PicInstruksiDaftar rows={rows} canEdit={canEdit} onEdit={startEdit} />}

      {canEdit && (
        <form className="form" onSubmit={handleSave} style={{ marginTop: 12 }}>
          {saveError && <div className="alert alertError" role="alert">{saveError}</div>}
          {saveMessage && <div className="alert alertSuccess" role="status">{saveMessage}</div>}
          <div className="formRow">
            <div className="field" style={{ minWidth: 220 }}>
              <EmployeePicker
                id="pic-instruksi-pic"
                label="PIC"
                employees={picCandidates}
                loading={picLoading}
                error={picError}
                value={pic}
                onChange={setPic}
                emptyHint="Belum ada staff Creative aktif."
              />
            </div>
            <div className="field" style={{ maxWidth: 200 }}>
              <label htmlFor="pic-instruksi-due">Due Date PIC</label>
              <input id="pic-instruksi-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="pic-instruksi-teks">Brief / Instruksi untuk PIC</label>
            <textarea
              id="pic-instruksi-teks"
              rows={3}
              value={instruksi}
              onChange={(e) => setInstruksi(e.target.value)}
              placeholder="mis. Kerjakan hook A, 3 variasi opening, durasi 15 detik."
            />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btnPrimary" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Instruksi PIC'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
