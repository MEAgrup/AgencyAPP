'use client';

/**
 * Admin › Template Pertanyaan Interview — pertanyaan intake per jenis jasa
 * (permintaan Tim Account, disetujui pemilik 2026-11-19).
 *
 * Head of Account / Director menambah, mengubah label/petunjuk, mengurutkan, dan
 * menonaktifkan pertanyaan untuk setiap jenis jasa di Master Service List. Form
 * Interview (Kelola Klien) menampilkan pertanyaan AKTIF untuk setiap layanan
 * klien, dikelompokkan per layanan.
 *
 * Yang sengaja TIDAK bisa:
 *  - menghapus pertanyaan (nonaktifkan saja — jawaban lama tetap terbaca);
 *  - menonaktifkan field skor ★ (Blok C butuh semuanya);
 *  - mengganti kunci/bagian/tipe pertanyaan yang sudah ada (jawaban tersimpan
 *    berkunci pada keduanya).
 *
 * OD membaca. Server memegang gerbangnya; tombol nonaktif di sini hanya sopan
 * santun, bukan keamanan.
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  createInterviewPertanyaan,
  listInterviewTemplate,
  reorderInterviewTemplate,
  updateInterviewPertanyaan,
  type InterviewPertanyaan,
} from '@/lib/interview';
import { INTERVIEW_SECTIONS } from '@/lib/interview-fields';
import { TIPE_KUSTOM_LABELS, geserUrutan } from '@/lib/interview-form-template';
import { todayISO } from '@/lib/msl';
import type { MasterService } from '@/lib/types';

const TIPE_LABEL: Record<string, string> = {
  enum: 'Pilihan',
  teks: 'Teks bebas',
  angka: 'Angka',
  persen: 'Persen (%)',
  money: 'Rupiah',
};

const SECTION_LABEL = new Map(INTERVIEW_SECTIONS.map((s) => [s.key, s.label]));

export default function InterviewTemplatePage() {
  const { role } = useAuth();
  const canWrite = !!role?.director || (role?.division === 'Account' && role?.level === 'lead');

  const [services, setServices] = useState<MasterService[] | null>(null);
  const [serviceId, setServiceId] = useState('');
  const [rows, setRows] = useState<InterviewPertanyaan[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editId, setEditId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editHint, setEditHint] = useState('');

  const [baru, setBaru] = useState({ section: 'B5', label: '', tipe: 'teks', hint: '' });

  useEffect(() => {
    api
      .get<{ data: MasterService[] }>(`/master-services?effective_at=${todayISO()}`)
      .then((res) => {
        setServices(res.data);
        setServiceId((cur) => cur || (res.data[0]?.id ?? ''));
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const load = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setRows(await listInterviewTemplate(id));
    } catch (err) {
      setError(errorMessage(err));
      setRows(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setEditId(null);
    load(serviceId);
  }, [serviceId, load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load(serviceId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const ids = useMemo(() => (rows ?? []).map((r) => r.id), [rows]);
  const jumlahAktif = (rows ?? []).filter((r) => r.aktif).length;

  const geser = (id: number, arah: -1 | 1) =>
    run(() => reorderInterviewTemplate(serviceId, geserUrutan(ids, id, arah)));

  const mulaiEdit = (r: InterviewPertanyaan) => {
    setEditId(r.id);
    setEditLabel(r.label);
    setEditHint(r.hint ?? '');
  };

  const simpanEdit = () =>
    run(async () => {
      if (editId === null) return;
      await updateInterviewPertanyaan(editId, { label: editLabel, hint: editHint });
      setEditId(null);
    });

  const tambah = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await createInterviewPertanyaan({
        master_service_id: serviceId,
        section: baru.section,
        label: baru.label,
        tipe: baru.tipe,
        hint: baru.hint.trim() === '' ? null : baru.hint,
      });
      setBaru((b) => ({ ...b, label: '', hint: '' }));
    });
  };

  const namaJasa = services?.find((s) => s.id === serviceId)?.name ?? serviceId;

  return (
    <div className="stack">
      <div>
        <h1 style={{ marginBottom: 4 }}>Template Pertanyaan Interview</h1>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          Pertanyaan interview/intake klien diatur <strong>per jenis jasa</strong>. Form Interview menampilkan
          pertanyaan aktif untuk setiap layanan klien, dikelompokkan per layanan. Field bertanda ★ adalah input
          skor kualifikasi — label dan urutannya boleh diubah, tapi tidak bisa dinonaktifkan. Pertanyaan tidak
          pernah dihapus: menonaktifkan pertanyaan hanya menghentikan penanyaannya, jawaban yang sudah tersimpan
          tetap terbaca di form.
        </p>
        {!canWrite && (
          <div className="alert alertInfo" style={{ fontSize: 13 }}>
            Mode baca — hanya Head of Account atau Director yang bisa mengubah template.
          </div>
        )}
      </div>

      {error && (
        <div className="alert alertError" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <div className="field" style={{ maxWidth: 480 }}>
          <label htmlFor="tpl-jasa">Jenis jasa</label>
          <select id="tpl-jasa" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {services === null && <option value="">Memuat…</option>}
            {services?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? '' : ' (arsip)'} — {s.id}
              </option>
            ))}
          </select>
        </div>
      </section>

      {canWrite && serviceId && (
        <section className="card">
          <div className="cardHeader">Tambah pertanyaan untuk {namaJasa}</div>
          <form onSubmit={tambah}>
            <div className="grid2">
              <div className="field">
                <label htmlFor="tpl-label">Pertanyaan</label>
                <input
                  id="tpl-label"
                  required
                  maxLength={500}
                  value={baru.label}
                  placeholder="mis. Siapa kompetitor utama di TikTok Shop?"
                  onChange={(e) => setBaru({ ...baru, label: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="tpl-hint">Petunjuk (opsional)</label>
                <input id="tpl-hint" value={baru.hint} onChange={(e) => setBaru({ ...baru, hint: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="tpl-section">Bagian (Blok B)</label>
                <select id="tpl-section" value={baru.section} onChange={(e) => setBaru({ ...baru, section: e.target.value })}>
                  {INTERVIEW_SECTIONS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.key} · {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="tpl-tipe">Tipe jawaban</label>
                <select id="tpl-tipe" value={baru.tipe} onChange={(e) => setBaru({ ...baru, tipe: e.target.value })}>
                  {TIPE_KUSTOM_LABELS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Bagian dan tipe tidak bisa diubah setelah pertanyaan dibuat (jawaban tersimpan berkunci padanya).
            </p>
            <button type="submit" className="btn btnPrimary btnSm" disabled={busy || baru.label.trim() === ''}>
              {busy ? 'Menyimpan…' : 'Tambah pertanyaan'}
            </button>
          </form>
        </section>
      )}

      <section className="card">
        <div className="cardHeader">
          Pertanyaan {namaJasa}{' '}
          {rows !== null && (
            <span className="muted">
              ({jumlahAktif} aktif dari {rows.length})
            </span>
          )}
        </div>
        {loading && rows === null ? (
          <p className="pageLoading">Memuat…</p>
        ) : rows === null || rows.length === 0 ? (
          <p className="muted" style={{ fontSize: 13 }}>
            Belum ada pertanyaan.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Kunci</th>
                  <th>Pertanyaan</th>
                  <th>Bagian</th>
                  <th>Tipe</th>
                  <th>Status</th>
                  {canWrite && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} style={r.aktif ? undefined : { opacity: 0.55 }}>
                    <td>{i + 1}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.field_key}
                      {r.terkunci && <span title="Field skor kualifikasi — tidak bisa dinonaktifkan"> ★</span>}
                    </td>
                    <td>
                      {editId === r.id ? (
                        <div className="stack" style={{ gap: 4 }}>
                          <input
                            aria-label="Label pertanyaan"
                            maxLength={500}
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                          />
                          <input
                            aria-label="Petunjuk"
                            placeholder="Petunjuk (opsional)"
                            value={editHint}
                            onChange={(e) => setEditHint(e.target.value)}
                          />
                        </div>
                      ) : (
                        <>
                          {r.label}
                          {r.hint && (
                            <div className="muted" style={{ fontSize: 12 }}>
                              {r.hint}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }} title={SECTION_LABEL.get(r.section)}>
                      {r.section}
                    </td>
                    <td>{TIPE_LABEL[r.tipe] ?? r.tipe}</td>
                    <td>{r.aktif ? 'Aktif' : 'Nonaktif'}</td>
                    {canWrite && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button
                            type="button"
                            className="btn btnGhost btnSm"
                            title="Naikkan"
                            disabled={busy || i === 0}
                            onClick={() => geser(r.id, -1)}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            className="btn btnGhost btnSm"
                            title="Turunkan"
                            disabled={busy || i === rows.length - 1}
                            onClick={() => geser(r.id, 1)}
                          >
                            ▼
                          </button>
                          {editId === r.id ? (
                            <>
                              <button
                                type="button"
                                className="btn btnPrimary btnSm"
                                disabled={busy || editLabel.trim() === ''}
                                onClick={simpanEdit}
                              >
                                Simpan
                              </button>
                              <button type="button" className="btn btnSecondary btnSm" onClick={() => setEditId(null)}>
                                Batal
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btnSecondary btnSm"
                              disabled={busy}
                              onClick={() => mulaiEdit(r)}
                            >
                              Ubah
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btnSm ${r.aktif ? 'btnDanger' : 'btnSecondary'}`}
                            disabled={busy || r.terkunci}
                            title={r.terkunci ? 'Field skor tidak bisa dinonaktifkan' : undefined}
                            onClick={() => run(() => updateInterviewPertanyaan(r.id, { aktif: !r.aktif }))}
                          >
                            {r.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
