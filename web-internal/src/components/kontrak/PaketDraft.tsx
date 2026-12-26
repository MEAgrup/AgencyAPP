'use client';

/**
 * Paket & isian draft kontrak (follow-up 3, 16 Des 2026). Qty di SEMUA kontrak
 * diisi manual per kontrak — angka peta hanya nilai awal. Melonggarkan
 * pelindung MEA / memendekkan jangka waktu ⇒ server mencatat baris KUNING (paraf
 * Direksi). Server otoritas validasinya; form ini hanya membantu.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import {
  LABEL_STATUS_PAKET,
  petunjukArah,
  setPaketDraft,
  type KontrakDraftDetail,
  type KontrakIsianDef,
} from '@/lib/kontrak';

const kosong = (v: string | null | undefined): string => v ?? '';

function Masukan({ d, v, on, disabled }: { d: KontrakIsianDef; v: string; on: (v: string) => void; disabled: boolean }) {
  const id = `isian-${d.key}`;
  if (d.tipe === 'pilihan' && d.opsi && d.opsi.length > 0) {
    return (
      <select id={id} value={v} disabled={disabled} onChange={(e) => on(e.target.value)}>
        <option value="">— pilih —</option>
        {d.opsi.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (d.tipe === 'ya_tidak') {
    return (
      <select id={id} value={v} disabled={disabled} onChange={(e) => on(e.target.value)}>
        <option value="">—</option>
        <option value="ya">Ya</option>
        <option value="tidak">Tidak</option>
      </select>
    );
  }
  const angka = ['angka', 'uang_idr', 'uang_usd', 'persen'].includes(d.tipe);
  return <input id={id} type="text" inputMode={angka ? 'decimal' : 'text'} value={v} disabled={disabled} onChange={(e) => on(e.target.value)} />;
}

export default function PaketDraft({ d, onDetail }: { d: KontrakDraftDetail; onDetail: (x: KontrakDraftDetail) => void }) {
  const boleh = d.aksi.includes('atur_paket');
  const [nilai, setNilai] = useState<Record<string, string>>({});
  const [sibuk, setSibuk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);

  useEffect(() => {
    setNilai(Object.fromEntries(d.isian_def.map((x) => [x.key, kosong(d.isian_paket[x.key])])));
  }, [d]);

  async function kirim(body: Parameters<typeof setPaketDraft>[1], ok: string) {
    setSibuk(true);
    setError(null);
    setPesan(null);
    try {
      onDetail(await setPaketDraft(d.id, body));
      setPesan(ok);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSibuk(false);
    }
  }

  function simpan(e: FormEvent) {
    e.preventDefault();
    const isian = Object.fromEntries(d.isian_def.map((x) => [x.key, nilai[x.key]?.trim() ? nilai[x.key].trim() : null]));
    kirim({ isian }, 'Isian paket disimpan — versi dokumen baru dibuat.');
  }

  if (d.template_beku && d.paket === null) {
    return (
      <section className="card">
        <div className="cardHeader"><h2>Paket</h2></div>
        <p className="muted">{d.template_beku}. Draft lama ini tetap memakai template aslinya.</p>
      </section>
    );
  }

  const kuningIsian = d.penyimpangan.filter((p) => p.jenis === 'isian_paket');

  return (
    <section className="card">
      <div className="cardHeader"><h2>Paket &amp; Isian</h2></div>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {pesan && <div className="alert alertSuccess" role="status">{pesan}</div>}
      <div className="field">
        <label htmlFor="pilih-paket">Paket kontrak</label>
        {boleh ? (
          <select
            id="pilih-paket"
            value={d.kode_paket ?? ''}
            disabled={sibuk}
            onChange={(e) => {
              if (e.target.value === '') return;
              if (d.kode_paket && !window.confirm('Ganti paket? Isian akan diisi ulang dengan nilai awal paket baru.')) return;
              kirim({ kode_paket: e.target.value }, 'Paket dipilih — versi dokumen dibuat.');
            }}
          >
            <option value="">— pilih paket —</option>
            {d.pilihan_paket.map((p) => (
              <option key={p.kode_paket} value={p.kode_paket}>
                {p.kode_paket} · {p.nama_paket}{d.paket_disarankan.includes(p.kode_paket) ? ' (sesuai layanan)' : ''}
              </option>
            ))}
          </select>
        ) : <strong>{d.paket ? `${d.paket.kode_paket} · ${d.paket.nama_paket}` : 'belum dipilih'}</strong>}
      </div>
      {d.paket === null ? (
        <p className="muted">Pilih paket lebih dulu — dokumen dibuat setelah paket dipilih.</p>
      ) : (
        <>
          <p style={{ fontSize: 13 }}>
            {d.paket.status !== 'siap' && <span className="badge badge-blue">{LABEL_STATUS_PAKET[d.paket.status] ?? d.paket.status}</span>}{' '}
            Modul A (komisi): {d.paket.modul_a} · Modul B (binding): {d.paket.modul_b} · Modul C (kreator): {d.paket.modul_c}
            {d.paket.durasi_default_hari && <> · jangka standar {d.paket.durasi_default_hari} hari</>}
          </p>
          <p className="muted" style={{ fontSize: 12 }}>
            Angka di bawah adalah nilai awal paket dan boleh diubah per kontrak (promo/bonus). Menaikkan jumlah keluaran
            bebas; melonggarkan pelindung MEA atau memendekkan jangka waktu menjadi KUNING (perlu paraf Direksi).
          </p>
          {d.isian_wajib_kosong.length > 0 && (
            <div className="alert alertWarning" role="status">Isian wajib belum diisi (memblokir Final): {d.isian_wajib_kosong.join(', ')}.</div>
          )}
          {kuningIsian.length > 0 && (
            <ul style={{ fontSize: 13 }}>
              {kuningIsian.map((p) => (
                <li key={p.id}><span className="badge badge-amber">KUNING</span> {p.teks} {p.disetujui_oleh ? `— disetujui ${p.disetujui_nama ?? p.disetujui_oleh}` : '— menunggu paraf Direksi'}</li>
              ))}
            </ul>
          )}
          <form className="form" onSubmit={simpan}>
            <fieldset disabled={!boleh || sibuk} style={{ border: 0, padding: 0 }}>
              {d.isian_def.map((x) => {
                const arah = petunjukArah(x.arah_pelindung);
                return (
                  <div className="field" key={x.key}>
                    <label htmlFor={`isian-${x.key}`}>
                      {x.label}{x.satuan ? ` (${x.satuan})` : ''}{x.nilai_default === null && x.key !== 'batas_free_ads' ? ' *' : ''}
                    </label>
                    <Masukan d={x} v={nilai[x.key] ?? ''} on={(v) => setNilai((n) => ({ ...n, [x.key]: v }))} disabled={!boleh || sibuk} />
                    <div className="muted" style={{ fontSize: 12 }}>
                      {x.nilai_default !== null ? `Nilai awal: ${x.nilai_default}` : 'Tanpa standar — isi manual'}
                      {arah && <> · {arah}</>}
                      {x.key === 'batas_free_ads' && <> · kosong = klausul Free Ads tidak dicetak</>}
                      {x.petunjuk && <> · {x.petunjuk}</>}
                    </div>
                  </div>
                );
              })}
              {boleh && <button type="submit" className="btn btnPrimary">Simpan Isian Paket</button>}
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
