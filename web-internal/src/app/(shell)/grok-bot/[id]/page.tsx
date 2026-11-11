'use client';

/**
 * Detail Tugas Grok Bot (M21 PRD §6): header + aksi, referensi, percakapan per
 * `seq`, kotak balasan satu langkah (keputusan 2026-11-11: balasan langsung
 * terkirim saat Bot menunggu; saat Bot bekerja disimpan sebagai catatan dan
 * dikirim otomatis begitu Bot bertanya), kartu hasil per versi, riwayat run.
 *
 * Keamanan tampilan: teks dari bot (pesan & markdown hasil) TIDAK pernah
 * dirender sebagai HTML — React meng-escape semuanya, dan markdown ditampilkan
 * apa adanya (pre-wrap). Link hanya bisa dibuka bila http(s) dan selalu lewat
 * konfirmasi, karena isinya datang dari luar CDPS.
 *
 * Polling 5 detik hanya saat tab terlihat dan tugas belum terminal.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import EmployeePicker from '@/components/EmployeePicker';
import StatusBadge from '@/components/StatusBadge';
import { useAssignableEmployees } from '@/lib/directory';
import {
  balasGrok,
  batalGrokTask,
  canUseGrokBot,
  deleteGrokDraft,
  feedbackDisabledReason,
  getGrokTask,
  isOpenableUrl,
  kirimGrokFeedback,
  listGrokDrafts,
  listGrokMessages,
  newClientKey,
  peranLabel,
  replyButtonLabel,
  replyHint,
  replyMode,
  setGrokMembers,
  shouldPoll,
  terimaGrokHasil,
  updateGrokDraft,
  type GrokDraft,
  type GrokMessage,
  type GrokTaskDetail,
} from '@/lib/grokbot';

const POLL_MS = 5000;

function waktu(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '—';
}

function ExternalLink({ url, label }: { url: string; label?: string }) {
  if (!isOpenableUrl(url)) return <code>{url}</code>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={(e) => {
        if (!window.confirm(`Buka link eksternal?\n${url}`)) e.preventDefault();
      }}
    >
      {label || url}
    </a>
  );
}

export default function GrokBotDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const { role } = useAuth();
  const allowed = canUseGrokBot(role);

  const [detail, setDetail] = useState<GrokTaskDetail | null>(null);
  const [messages, setMessages] = useState<GrokMessage[]>([]);
  const [drafts, setDrafts] = useState<GrokDraft[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [replyText, setReplyText] = useState('');
  // Satu kunci per balasan; diganti HANYA setelah server menerima balasan,
  // jadi klik ulang / retry jaringan memakai kunci yang sama (idempoten).
  const [replyKey, setReplyKey] = useState(() => newClientKey());
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [editing, setEditing] = useState<{ id: number; isi: string } | null>(null);
  const [alasanBatal, setAlasanBatal] = useState('');
  const [pick, setPick] = useState('');

  const load = useCallback(async () => {
    if (!allowed || id === '') return;
    try {
      const [d, m, dr] = await Promise.all([getGrokTask(id), listGrokMessages(id), listGrokDrafts(id)]);
      setDetail(d);
      setMessages(m.data);
      setDrafts(dr.data);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [allowed, id]);

  useEffect(() => { load(); }, [load]);

  const status = detail?.task.status ?? '';
  useEffect(() => {
    if (!detail || !shouldPoll(status)) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [detail, status, load]);

  const izin = detail?.izin;
  const { employees, loading: dirLoading, error: dirError } = useAssignableEmployees(
    undefined,
    undefined,
    Boolean(izin?.kelola_kolaborator),
  );

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setActionError(null);
    setActionOk(null);
    try {
      await fn();
      setActionOk(ok);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReply(e: FormEvent) {
    e.preventDefault();
    if (sendingRef.current) return; // cegah double-submit sebelum render berikutnya
    const isi = replyText.trim();
    if (isi === '') return;
    sendingRef.current = true;
    setSending(true);
    setActionError(null);
    setActionOk(null);
    try {
      const r = await balasGrok(id, isi, replyKey);
      setReplyText('');
      setReplyKey(newClientKey());
      setActionOk(r.mode === 'terkirim'
        ? `Balasan terkirim ke Grok Bot (batch #${r.batch_no}, ${r.jumlah_catatan} catatan).`
        : 'Bot sedang bekerja — balasan disimpan sebagai catatan dan akan dikirim otomatis saat Bot bertanya.');
      await load();
    } catch (err) {
      setActionError(errorMessage(err)); // kunci dipertahankan: kirim ulang tetap idempoten
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  if (!allowed) {
    return (
      <div className="stack">
        <h1>Tugas Grok Bot</h1>
        <div className="alert alertError" role="status">Fitur Tugas Grok Bot belum diaktifkan untuk akun Anda.</div>
      </div>
    );
  }
  if (loadError && !detail) {
    return (
      <div className="stack">
        <p><Link href="/grok-bot">&larr; Kembali ke daftar</Link></p>
        <div className="alert alertError" role="alert">{loadError}</div>
      </div>
    );
  }
  if (!detail) return <p className="muted">Memuat…</p>;

  const t = detail.task;
  const alasanNonaktif = feedbackDisabledReason(t.status, drafts.length);
  const mode = replyMode(t.status);
  // Tombol "kirim catatan tertunda" hanya relevan saat Bot TIDAK bekerja dan ada
  // yang bisa dikirim (atau [Gagal]: coba ulang tanpa catatan).
  const tampilKirimTertunda = mode === 'kirim' && (drafts.length > 0 || t.status === '[Gagal]');
  // API mengurutkan hasil versi terbaru dulu (domain `get`: order by versi desc).
  const terakhir = detail.results.length > 0 ? detail.results[0] : null;

  return (
    <div className="stack">
      <p><Link href="/grok-bot">&larr; Kembali ke daftar</Link></p>

      <section className="card">
        <div className="cardHeader">
          <h1>{t.judul}</h1>
          <StatusBadge status={t.status} />
        </div>
        <p className="muted">
          {t.id} &middot; dibuat {t.pembuat_nama ?? t.created_by} &middot; {waktu(t.created_at)}
          {t.revisi_ke > 0 && <> &middot; revisi ke-{t.revisi_ke}</>}
        </p>
        {t.status === '[Gagal]' && t.alasan_gagal !== '' && (
          <div className="alert alertError" role="status">Gagal: {t.alasan_gagal}</div>
        )}
        {t.status === '[Dibatalkan]' && t.alasan_pembatalan !== '' && (
          <p className="muted">Alasan pembatalan: {t.alasan_pembatalan}</p>
        )}
        {actionError && <div className="alert alertError" role="alert">{actionError}</div>}
        {actionOk && <div className="alert alertSuccess" role="status">{actionOk}</div>}
        <h3>Instruksi</h3>
        <p style={{ whiteSpace: 'pre-wrap' }}>{t.instruksi}</p>
        {detail.links.length > 0 && (
          <>
            <h3>Referensi</h3>
            <ul>
              {detail.links.map((l) => (
                <li key={l.urutan}><ExternalLink url={l.url} label={l.label} /></li>
              ))}
            </ul>
          </>
        )}
        {izin?.batal && (
          <div className="formRow">
            <div className="field">
              <label htmlFor="g-batal">Alasan pembatalan</label>
              <input id="g-batal" value={alasanBatal} onChange={(e) => setAlasanBatal(e.target.value)} />
            </div>
            <div className="field">
              <button
                type="button"
                disabled={busy || alasanBatal.trim() === ''}
                onClick={() => {
                  if (!window.confirm('Batalkan tugas ini? Tindakan ini tidak bisa dibatalkan.')) return;
                  run(() => batalGrokTask(id, alasanBatal), 'Tugas dibatalkan.');
                }}
              >
                Batalkan Tugas
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="cardHeader"><h2>Percakapan</h2></div>
        {messages.length === 0 ? (
          <p className="muted">Belum ada pesan.</p>
        ) : (
          <ol className="stack" style={{ listStyle: 'none', padding: 0 }}>
            {messages.map((m) => (
              <li key={m.seq}>
                <strong>{peranLabel(m.peran)}</strong>{' '}
                <span className="muted">
                  [{m.jenis}]{m.batch_no !== null && <> &middot; batch #{m.batch_no}</>} &middot; {waktu(m.created_at)}
                </span>
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.isi}</div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {izin?.tulis_catatan && mode !== 'tutup' && (
        <section className="card">
          <div className="cardHeader"><h2>Balas ke Grok Bot</h2></div>
          <div className={mode === 'catatan' ? 'alert alertWarning' : 'alert alertInfo'} role="status">
            {replyHint(t.status, drafts.length)}
          </div>
          <form className="form" onSubmit={handleReply}>
            <div className="field">
              <label htmlFor="g-balas">Balasan</label>
              <textarea id="g-balas" rows={4} maxLength={8000} required value={replyText}
                disabled={sending}
                onChange={(e) => setReplyText(e.target.value)} />
            </div>
            <div>
              <button type="submit" disabled={sending || busy || replyText.trim() === '' || (mode === 'kirim' && !izin.kirim_feedback)}>
                {sending ? 'Mengirim…' : replyButtonLabel(t.status)}
              </button>
            </div>
          </form>

          {drafts.length > 0 && (
            <>
              <h3>Catatan menunggu dikirim ({drafts.length})</h3>
              <p className="muted">
                {mode === 'catatan'
                  ? 'Dikirim otomatis begitu Bot bertanya.'
                  : 'Ikut terkirim bersama balasan Anda berikutnya, atau kirim sekarang.'}
              </p>
              <ul>
                {drafts.map((d) => (
                  <li key={d.id}>
                    {editing?.id === d.id ? (
                      <>
                        <textarea rows={3} maxLength={8000} value={editing.isi}
                          onChange={(e) => setEditing({ id: d.id, isi: e.target.value })} />
                        <button type="button" disabled={busy}
                          onClick={() => run(async () => { await updateGrokDraft(id, d.id, editing.isi); setEditing(null); }, 'Catatan diperbarui.')}>
                          Simpan
                        </button>
                        <button type="button" onClick={() => setEditing(null)}>Batal</button>
                      </>
                    ) : (
                      <>
                        <span style={{ whiteSpace: 'pre-wrap' }}>{d.isi}</span>{' '}
                        <button type="button" onClick={() => setEditing({ id: d.id, isi: d.isi })}>Ubah</button>
                        <button type="button" disabled={busy}
                          onClick={() => run(() => deleteGrokDraft(id, d.id), 'Catatan dihapus.')}>Hapus</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          {tampilKirimTertunda && (
            <div>
              <button
                type="button"
                disabled={busy || sending || !izin.kirim_feedback || alasanNonaktif !== null}
                onClick={() => run(() => kirimGrokFeedback(id), 'Feedback terkirim ke Grok Bot.')}
              >
                {drafts.length === 0
                  ? 'Coba ulang tanpa catatan'
                  : `${t.status === '[Gagal]' ? 'Coba ulang + kirim' : 'Kirim'} ${drafts.length} catatan tertunda sekarang`}
              </button>
              {alasanNonaktif && <p className="muted">{alasanNonaktif}</p>}
            </div>
          )}
        </section>
      )}

      <section className="card">
        <div className="cardHeader"><h2>Hasil</h2></div>
        {detail.results.length === 0 ? (
          <p className="muted">Belum ada hasil.</p>
        ) : (
          detail.results.map((r) => (
            <article key={r.versi} className="card">
              <h3>
                Versi {r.versi}
                {t.hasil_diterima_versi === r.versi && <> &middot; <StatusBadge status="[Selesai]" /></>}
              </h3>
              <p><strong>{r.ringkasan}</strong></p>
              <pre style={{ whiteSpace: 'pre-wrap' }}>{r.markdown}</pre>
              {r.link_artefak && <p>Artefak: <ExternalLink url={r.link_artefak} /></p>}
              <p className="muted">{waktu(r.created_at)}</p>
            </article>
          ))
        )}
        {izin?.terima && terakhir && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => terimaGrokHasil(id), `Hasil versi ${terakhir.versi} diterima.`)}
          >
            Terima hasil versi {terakhir.versi}
          </button>
        )}
      </section>

      <section className="card">
        <div className="cardHeader"><h2>Kolaborator</h2></div>
        {detail.members.length === 0 ? <p className="muted">Belum ada kolaborator.</p> : (
          <ul>
            {detail.members.map((m) => (
              <li key={m.employee_id}>
                {m.nama ?? m.employee_id}{' '}
                {izin?.kelola_kolaborator && (
                  <button type="button" disabled={busy}
                    onClick={() => run(() => setGrokMembers(id, detail.members.map((x) => x.employee_id).filter((x) => x !== m.employee_id)), 'Kolaborator diperbarui.')}>
                    Hapus
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {izin?.kelola_kolaborator && (
          <div className="formRow">
            <div className="field">
              <EmployeePicker id="g-member" employees={employees} loading={dirLoading} error={dirError}
                value={pick} onChange={setPick} label="Tambah kolaborator" />
            </div>
            <div className="field">
              <button type="button" disabled={busy || pick === ''}
                onClick={() => run(async () => {
                  await setGrokMembers(id, [...detail.members.map((x) => x.employee_id), pick]);
                  setPick('');
                }, 'Kolaborator diperbarui.')}>
                Tambah
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="cardHeader"><h2>Riwayat Run</h2></div>
        {detail.runs.length === 0 ? <p className="muted">Belum ada run.</p> : (
          <table>
            <thead>
              <tr><th>#</th><th>Event</th><th>Batch</th><th>Status</th><th>Tool call</th><th>Dikirim</th><th>Selesai</th><th>Keterangan</th></tr>
            </thead>
            <tbody>
              {detail.runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.run_no}</td>
                  <td>{r.event}</td>
                  <td>{r.batch_no ?? '—'}</td>
                  <td>{r.status}</td>
                  <td>{r.tool_calls}</td>
                  <td>{waktu(r.dispatched_at)}</td>
                  <td>{waktu(r.finished_at)}</td>
                  <td>{r.finish_reason ?? r.dispatch_error ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
