'use client';

/**
 * Tugas Grok Bot (M21) — daftar + buat tugas baru.
 *
 * Spesifikasi: docs/prd/CDPS_Module21_Tugas_Grok_Bot.md §6 (UI). Halaman ini
 * hanya shell tampilan: siapa boleh melihat baris mana dipegang RLS 4-arm di DB,
 * dan validasi ada di domain `grokbot.create`. Flag FE mati ⇒ halaman memberi
 * keterangan, bukan error (server juga menjawab 404 selama GROKBOT_ENABLED mati).
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import EmployeePicker from '@/components/EmployeePicker';
import StatusBadge from '@/components/StatusBadge';
import { useAssignableEmployees } from '@/lib/directory';
import {
  GROK_STATUSES,
  canCreateGrokTask,
  canUseGrokBot,
  createGrokTask,
  isNonGoogleLink,
  listGrokTasks,
  parseLinkLines,
  type GrokTask,
} from '@/lib/grokbot';

function waktu(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '—';
}

export default function GrokBotListPage() {
  const { role, employee } = useAuth();
  const allowed = canUseGrokBot(role);
  const canCreate = canCreateGrokTask(role);

  // --- Form buat tugas -------------------------------------------------------
  const [judul, setJudul] = useState('');
  const [instruksi, setInstruksi] = useState('');
  const [linkText, setLinkText] = useState('');
  const [kolaborator, setKolaborator] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { employees, loading: dirLoading, error: dirError } = useAssignableEmployees(
    undefined,
    undefined,
    canCreate,
  );
  const links = parseLinkLines(linkText);
  const nonGoogle = links.filter((l) => isNonGoogleLink(l.url));
  const me = employee?.employee_id ?? '';

  // --- Daftar ----------------------------------------------------------------
  const [statusFilter, setStatusFilter] = useState('');
  const [mine, setMine] = useState(false);
  const [rows, setRows] = useState<GrokTask[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setListError(null);
    try {
      const res = await listGrokTasks({ status: statusFilter || undefined, mine });
      setRows(res.data);
      setCursor(res.next_cursor);
    } catch (err) {
      setListError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [allowed, statusFilter, mine]);

  useEffect(() => { load(); }, [load]);

  async function loadMore() {
    if (!cursor) return;
    try {
      const res = await listGrokTasks({ status: statusFilter || undefined, mine, cursor });
      setRows((prev) => [...(prev ?? []), ...res.data]);
      setCursor(res.next_cursor);
    } catch (err) {
      setListError(errorMessage(err));
    }
  }

  function addKolaborator() {
    if (pick === '' || pick === me || kolaborator.includes(pick)) return;
    setKolaborator((k) => [...k, pick]);
    setPick('');
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormOk(null);
    setSubmitting(true);
    try {
      const t = await createGrokTask({
        judul,
        instruksi,
        links: links.map((l) => ({ url: l.url, label: l.label || undefined })),
        kolaborator,
      });
      setFormOk(`Tugas ${t.id} dibuat dan masuk antrean Grok Bot.`);
      setJudul(''); setInstruksi(''); setLinkText(''); setKolaborator([]);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (!allowed) {
    return (
      <div className="stack">
        <h1>Tugas Grok Bot</h1>
        <div className="alert alertError" role="status">
          Fitur Tugas Grok Bot belum diaktifkan untuk akun Anda.
        </div>
      </div>
    );
  }

  const namaOf = (id: string) => employees?.find((x) => x.employee_id === id)?.nama ?? id;

  return (
    <div className="stack">
      <div>
        <h1>Tugas Grok Bot</h1>
        <p className="muted">
          Serahkan pekerjaan riset/penulisan ke Grok Bot. Bot bisa bertanya balik; jawab lewat
          catatan, lalu tekan <strong>Kirim feedback</strong> &mdash; semua catatan dikirim sekaligus.
        </p>
      </div>

      {canCreate && (
        <section className="card">
          <div className="cardHeader"><h2>Buat Tugas</h2></div>
          <form className="form" onSubmit={handleCreate}>
            {formError && <div className="alert alertError" role="alert">{formError}</div>}
            {formOk && <div className="alert alertSuccess" role="status">{formOk}</div>}
            <div className="field">
              <label htmlFor="g-judul">Judul</label>
              <input id="g-judul" required maxLength={200} value={judul}
                onChange={(e) => setJudul(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="g-instruksi">Instruksi</label>
              <textarea id="g-instruksi" required rows={6} maxLength={8000} value={instruksi}
                onChange={(e) => setInstruksi(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="g-links">Link referensi (opsional, satu per baris: URL lalu label)</label>
              <textarea id="g-links" rows={3} value={linkText}
                placeholder="https://docs.google.com/document/d/... Brief klien"
                onChange={(e) => setLinkText(e.target.value)} />
              {nonGoogle.length > 0 && (
                <p className="muted" role="note">
                  Perhatian: {nonGoogle.length} link bukan Google Workspace &mdash; Grok Bot mungkin
                  tidak bisa membukanya.
                </p>
              )}
            </div>
            <div className="formRow">
              <div className="field">
                <EmployeePicker
                  id="g-kolaborator"
                  employees={employees}
                  loading={dirLoading}
                  error={dirError}
                  value={pick}
                  onChange={setPick}
                  label="Kolaborator (opsional)"
                  note="Kolaborator boleh menulis catatan dan mengirim feedback."
                />
              </div>
              <div className="field">
                <button type="button" onClick={addKolaborator} disabled={pick === ''}>Tambah</button>
              </div>
            </div>
            {kolaborator.length > 0 && (
              <ul>
                {kolaborator.map((k) => (
                  <li key={k}>
                    {namaOf(k)}{' '}
                    <button type="button" onClick={() => setKolaborator((x) => x.filter((y) => y !== k))}>
                      Hapus
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <button type="submit" disabled={submitting}>{submitting ? 'Menyimpan…' : 'Buat Tugas'}</button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <div className="cardHeader"><h2>Daftar Tugas</h2></div>
        <div className="formRow">
          <div className="field">
            <label htmlFor="g-status">Status</label>
            <select id="g-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Semua</option>
              {GROK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label>
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />{' '}
              Hanya tugas saya
            </label>
          </div>
        </div>
        {listError && <div className="alert alertError" role="alert">{listError}</div>}
        {loading && rows === null ? (
          <p className="muted">Memuat…</p>
        ) : rows && rows.length === 0 ? (
          <p className="muted">Belum ada tugas.</p>
        ) : (
          <table>
            <thead>
              <tr><th>ID</th><th>Judul</th><th>Status</th><th>Pembuat</th><th>Draft</th><th>Diperbarui</th></tr>
            </thead>
            <tbody>
              {(rows ?? []).map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/grok-bot/${t.id}`}>{t.id}</Link></td>
                  <td>{t.judul}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td>{t.pembuat_nama ?? t.created_by}</td>
                  <td>{t.jumlah_draft}</td>
                  <td>{waktu(t.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {cursor && <button type="button" onClick={loadMore}>Muat lebih banyak</button>}
      </section>
    </div>
  );
}
