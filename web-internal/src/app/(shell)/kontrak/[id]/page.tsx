'use client';

/**
 * Detail Draft Kontrak (SPK) — keputusan 2026-12-15 (Draft Kontrak Otomatis).
 * Ringkasan untuk Sales, pratinjau, unduh .docx per versi, status
 * [Draft] → [Direview] → [Final], penyimpangan manual (HIJAU/KUNING), dan
 * banner bila Data Kontrak berubah sejak versi terakhir.
 */
import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import PaketDraft from '@/components/kontrak/PaketDraft';
import {
  AKSI_LABEL,
  buatUlangDraft,
  cabutPenyimpangan,
  getDraftKontrak,
  kelasStatus,
  labelVarian,
  setujuiPenyimpangan,
  tambahPenyimpangan,
  ubahStatusDraft,
  unduhDraft,
  type KontrakDraftDetail,
} from '@/lib/kontrak';

const waktu = (v: string | null): string => (v ? new Date(v).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '—');

export default function KontrakDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<KontrakDraftDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [kategori, setKategori] = useState('HIJAU');
  const [teks, setTeks] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      setD(await getDraftKontrak(id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function jalan(fn: () => Promise<KontrakDraftDetail>, ok: string) {
    setSibuk(true);
    setError(null);
    setPesan(null);
    try {
      setD(await fn());
      setPesan(ok);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSibuk(false);
    }
  }

  async function unduh(versi?: number) {
    setError(null);
    try {
      const r = await unduhDraft(id, versi);
      window.open(r.url, '_blank', 'noopener');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function aksi(a: string) {
    if (a === 'finalkan' && !window.confirm('Finalkan draft ini? Nomor SPK akan dialokasikan dan tidak bisa diubah.')) return;
    if (a === 'batalkan' && !window.confirm('Batalkan draft ini?')) return;
    jalan(() => ubahStatusDraft(id, a), `Status diperbarui: ${AKSI_LABEL[a] ?? a}.`);
  }

  function catat(e: FormEvent) {
    e.preventDefault();
    jalan(() => tambahPenyimpangan(id, kategori, teks), 'Penyimpangan dicatat — klik Buat Ulang Draft agar masuk dokumen.')
      .then(() => setTeks(''));
  }

  if (d === null) {
    return (
      <div className="stack">
        <h1>Draft Kontrak</h1>
        {error ? <div className="alert alertError" role="alert">{error}</div> : <p className="muted">Memuat…</p>}
      </div>
    );
  }

  const r = d.ringkasan;
  const aktif = d.status === '[Draft]' || d.status === '[Direview]';

  return (
    <div className="stack">
      <div>
        <p className="muted"><Link href={`/sales/${encodeURIComponent(d.attempt_id)}`}>← Prospek {d.attempt_id}</Link>
          {d.client_id && <> · <Link href={`/clients/${encodeURIComponent(d.client_id)}`}>Client {d.client_id}</Link></>}</p>
        <h1>Draft Kontrak {d.id}</h1>
        <p>
          <span className={kelasStatus(d.status)}>{d.status}</span>{' '}
          {labelVarian(d.varian)}{d.kode_paket && <> · Paket {d.kode_paket}</>} · Nomor SPK: <strong>{d.nomor_spk ?? 'dialokasikan saat Final'}</strong>
          {d.nilai_biaya_jasa && <> · Biaya Jasa {formatIDR(d.nilai_biaya_jasa)}</>}
          {d.sumber === 'cadangan_closing' && <> · <span className="badge badge-amber">dibuat saat closing</span></>}
        </p>
      </div>

      {error && <div className="alert alertError" role="alert">{error}</div>}
      {pesan && <div className="alert alertSuccess" role="status">{pesan}</div>}
      {d.gagal_pesan && (
        <div className="alert alertError" role="alert">
          Dokumen gagal dibuat: {d.gagal_pesan}{' '}
          {d.boleh_tulis && aktif && (
            <button type="button" className="btn btnSm btnSecondary" disabled={sibuk} onClick={() => jalan(() => buatUlangDraft(id), 'Dokumen berhasil dibuat.')}>Coba Lagi</button>
          )}
        </div>
      )}
      {d.data_berubah && aktif && (
        <div className="alert alertWarning" role="status">
          Data Kontrak berubah sejak versi ini — buat ulang?{' '}
          {d.boleh_tulis && (
            <button type="button" className="btn btnSm btnPrimary" disabled={sibuk} onClick={() => jalan(() => buatUlangDraft(id), 'Versi baru dibuat.')}>Buat Ulang Draft</button>
          )}
        </div>
      )}
      {!d.sales_head_diatur && aktif && (
        <div className="alert alertWarning" role="status">Sales Head untuk kontrak belum diatur — draft belum bisa difinalkan, hubungi Director.</div>
      )}
      {d.template_berubah && aktif && (
        <div className="alert alertWarning" role="status">Template Legal sudah diperbarui sejak versi ini. Buat ulang draft agar memakai teks terbaru.</div>
      )}

      <PaketDraft d={d} onDetail={setD} />

      <section className="card">
        <div className="cardHeader"><h2>Aksi</h2></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {d.versi_aktif > 0 && <button type="button" className="btn btnPrimary" onClick={() => unduh()}>Unduh .docx (v{d.versi_aktif})</button>}
          {d.boleh_tulis && aktif && (
            <button type="button" className="btn btnSecondary" disabled={sibuk} onClick={() => jalan(() => buatUlangDraft(id), 'Versi baru dibuat.')}>Buat Ulang Draft</button>
          )}
          {d.aksi.filter((a) => a in AKSI_LABEL).map((a) => (
            <button key={a} type="button" className={`btn ${a === 'finalkan' ? 'btnPrimary' : a === 'batalkan' ? 'btnDanger' : 'btnSecondary'}`} disabled={sibuk} onClick={() => aksi(a)}>
              {AKSI_LABEL[a] ?? a}
            </button>
          ))}
        </div>
        {r?.kuning_belum_disetujui && (
          <p className="muted" style={{ fontSize: 13 }}>Ada penyimpangan KUNING yang belum diparaf Director — draft belum bisa difinalkan.</p>
        )}
      </section>

      {r && (
        <section className="card">
          <div className="cardHeader"><h2>Ringkasan untuk Sales</h2></div>
          <p><strong>{r.dokumen}</strong> — {r.nama_layanan}. {r.modul}</p>
          {r.masih_kosong.length > 0 && (
            <>
              <h3>Masih kosong (kurung siku kuning) — {r.masih_kosong.length}</h3>
              <ul>{r.masih_kosong.map((m, i) => <li key={i}><strong>{m.bagian}</strong> · {m.label}: <code>{m.teks}</code></li>)}</ul>
            </>
          )}
          {r.non_standar.length > 0 && (<><h3>Non-standar</h3><ul>{r.non_standar.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
          {r.peringatan.length > 0 && (<><h3>Peringatan</h3><ul>{r.peringatan.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
          <h3>Penyimpangan (Lembar Data F)</h3>
          <p>{r.penyimpangan_f}</p>
          {r.sebelum_kirim.length > 0 && (<><h3>Sebelum dikirim ke klien</h3><ul>{r.sebelum_kirim.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
          {r.sudah_diisi.length > 0 && (<details><summary>Sudah diisi otomatis ({r.sudah_diisi.length})</summary><ul>{r.sudah_diisi.map((x, i) => <li key={i}>{x}</li>)}</ul></details>)}
          {r.kartu_varian.length > 0 && (<details><summary>Kartu varian (internal)</summary><ul>{r.kartu_varian.map((x, i) => <li key={i}>{x}</li>)}</ul></details>)}
          {r.petunjuk_internal.length > 0 && (<details><summary>Petunjuk internal (tidak masuk dokumen)</summary><ul>{r.petunjuk_internal.map((x, i) => <li key={i}>{x}</li>)}</ul></details>)}
        </section>
      )}

      <section className="card">
        <div className="cardHeader"><h2>Penyimpangan manual</h2></div>
        {d.penyimpangan.length === 0 ? <p className="muted">Tidak ada.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Kategori</th><th>Teks</th><th>Dicatat</th><th>Persetujuan Director</th><th></th></tr></thead>
              <tbody>
                {d.penyimpangan.map((p) => (
                  <tr key={p.id}>
                    <td><span className={p.kategori === 'KUNING' ? 'badge badge-amber' : 'badge badge-green'}>{p.kategori}</span></td>
                    <td>{p.teks}</td>
                    <td>{p.dibuat_nama ?? p.dibuat_oleh}<br /><span className="muted">{waktu(p.dibuat_pada)}</span></td>
                    <td>{p.kategori !== 'KUNING' ? 'tidak diperlukan' : p.disetujui_oleh ? `${p.disetujui_nama ?? p.disetujui_oleh} · ${waktu(p.disetujui_pada)}` : 'MENUNGGU PARAF DIREKSI'}</td>
                    <td>
                      {p.kategori === 'KUNING' && !p.disetujui_oleh && d.boleh_setujui_kuning && aktif && (
                        <button type="button" className="btn btnSm btnPrimary" disabled={sibuk} onClick={() => jalan(() => setujuiPenyimpangan(id, p.id), 'Penyimpangan disetujui.')}>Setujui</button>
                      )}{' '}
                      {d.boleh_tulis && aktif && p.jenis === 'manual' && (
                        <button type="button" className="btn btnSm btnSecondary" disabled={sibuk} onClick={() => jalan(() => cabutPenyimpangan(id, p.id), 'Penyimpangan dicabut.')}>Cabut</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.boleh_tulis && aktif && (
          <form className="form" onSubmit={catat} style={{ marginTop: 10 }}>
            <div className="formRow">
              <div className="field">
                <label htmlFor="ps-kat">Kategori (Playbook)</label>
                <select id="ps-kat" value={kategori} onChange={(e) => setKategori(e.target.value)}>
                  <option value="HIJAU">HIJAU — boleh disetujui Sales</option>
                  <option value="KUNING">KUNING — perlu paraf Director</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="ps-teks">Teks perubahan (pasal/ayat + teks pengganti)</label>
              <textarea id="ps-teks" rows={3} maxLength={2000} value={teks} onChange={(e) => setTeks(e.target.value)} required />
            </div>
            <p className="muted" style={{ fontSize: 12 }}>Permintaan kategori MERAH tidak dapat dicatat — tolak atau eskalasi ke Direksi.</p>
            <button type="submit" className="btn btnSecondary" disabled={sibuk}>Catat Penyimpangan</button>
          </form>
        )}
      </section>

      <section className="card">
        <div className="cardHeader"><h2>Riwayat versi</h2></div>
        {d.versi.length === 0 ? <p className="muted">Belum ada dokumen.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Versi</th><th>Alasan</th><th>Kurung siku</th><th>Dibuat</th><th></th></tr></thead>
              <tbody>
                {[...d.versi].reverse().map((v) => (
                  <tr key={v.no_versi}>
                    <td>v{v.no_versi}{v.final && <span className="badge badge-green" style={{ marginLeft: 4 }}>FINAL</span>}</td>
                    <td>{v.alasan === 'otomatis' ? 'Dibuat otomatis' : v.alasan === 'buat_ulang' ? 'Buat ulang' : 'Final'}</td>
                    <td>{v.jumlah_kurung_siku}</td>
                    <td>{v.dibuat_oleh} · {waktu(v.dibuat_pada)}</td>
                    <td><button type="button" className="btn btnSm btnSecondary" onClick={() => unduh(v.no_versi)}>Unduh</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {d.pratinjau_html && (
        <section className="card">
          <div className="cardHeader"><h2>Pratinjau</h2></div>
          <p className="muted" style={{ fontSize: 12 }}>Pratinjau teks; format resmi ada di berkas .docx. Kurung siku kuning = masih harus diisi.</p>
          {/* HTML dari `kontrak.keHtml` di server: setiap teks di-escape, satu-satunya
              tag yang dipancarkan <p>/<h*>/<mark> — tidak ada isian pengguna mentah. */}
          <div className="kontrakPratinjau" style={{ maxHeight: 600, overflow: 'auto', fontSize: 13, lineHeight: 1.5 }}
            dangerouslySetInnerHTML={{ __html: d.pratinjau_html }} />
        </section>
      )}
    </div>
  );
}
