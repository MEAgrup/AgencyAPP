'use client';

/**
 * M22 Brand Deck — satu kiriman (PRD M22 §2.7 narasi, §2.9 QC, §2.10 publikasi, §2.11 render).
 *
 * - Angka kiriman BEKU; yang bisa disunting hanya slot narasi, dan hanya saat
 *   `[Draf]` (setiap simpan = revisi baru, append-only).
 * - Transisi lewat mesin #39 (`STATE_MACHINES.md` §28): Ajukan (QC ulang tanpa
 *   butir gagal), Terbitkan/Kembalikan (Lead Account/Director), Cabut, Buka kembali.
 * - Pratinjau: HTML yang sama dengan yang dicetak/diunduh. Mode klien sebelum
 *   `[Terbit]` membawa pita "PRATINJAU — BELUM TERBIT"; mode internal membawa
 *   pita "VERSI INTERNAL", halaman QC, dan anotasi per slide.
 */
import Link from 'next/link';
import { use, useCallback, useEffect, useMemo, useState } from 'react';
import StatusBadge from '@/components/StatusBadge';
import { errorMessage } from '@/lib/api';
import {
  ajukanBrandDeck,
  bacaKirimanBrandDeck,
  brandDeckHtmlUrl,
  bukaKembaliBrandDeck,
  cabutBrandDeck,
  kembalikanBrandDeck,
  ringkasPayload,
  STATUS_DECK,
  suntingNarasiBrandDeck,
  terbitkanBrandDeck,
  type BrandDeckKirimanDetail,
  type ModeRenderDeck,
} from '@/lib/branddeck';

export default function BrandDeckKirimanPage({ params }: { params: Promise<{ kid: string }> }) {
  const { kid: kidParam } = use(params);
  const kid = Number(kidParam);

  const [detail, setDetail] = useState<BrandDeckKirimanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [draf, setDraf] = useState<Record<string, string>>({});
  const [alasan, setAlasan] = useState('');
  const [mode, setMode] = useState<ModeRenderDeck>('klien');
  const [versiIframe, setVersiIframe] = useState(0);

  const [sibuk, setSibuk] = useState(false);
  const [aksiErr, setAksiErr] = useState<string | null>(null);
  const [aksiPesan, setAksiPesan] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setLoading(true);
    setLoadErr(null);
    try {
      const d = await bacaKirimanBrandDeck(kid);
      setDetail(d);
      setDraf(d.narasi_terbaru.slot);
      setVersiIframe((v) => v + 1);
    } catch (e) {
      setLoadErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [kid]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const slot = useMemo(() => (detail ? ringkasPayload(detail.payload).slotNarasi : []), [detail]);

  async function jalankan(fn: () => Promise<unknown>, ok: string) {
    setSibuk(true);
    setAksiErr(null);
    setAksiPesan(null);
    try {
      await fn();
      setAksiPesan(ok);
      setAlasan('');
      await muat();
    } catch (e) {
      setAksiErr(errorMessage(e));
    } finally {
      setSibuk(false);
    }
  }

  if (!Number.isInteger(kid) || kid <= 0) return <div className="alert alertError">[kiriman brand deck tidak ditemukan]</div>;
  if (loading && !detail) return <p className="muted">Memuat…</p>;
  if (loadErr) return <div className="alert alertError">{loadErr}</div>;
  if (!detail) return null;

  const { kiriman, narasi_terbaru, narasi_terpaku, qc_ulang, boleh_tulis, boleh_terbitkan } = detail;
  const status = kiriman.publikasi.status;
  const isDraf = status === STATUS_DECK.draf;
  const qcGagal = qc_ulang.filter((q) => q.hasil === 'gagal');
  const narasiBerubah = slot.some((s) => (draf[s] ?? '') !== (narasi_terbaru.slot[s] ?? ''));

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>
            Kiriman #{kiriman.id} · {kiriman.jenis}
          </h1>
          <StatusBadge status={status} />
        </div>
        <p>
          Deck <Link href={`/account/brand-deck/${encodeURIComponent(kiriman.deck_id)}`}>{kiriman.deck_id}</Link> ·
          Strategi {kiriman.strategi_id} v{kiriman.strategi_versi_no} · mesin {kiriman.mesin_versi}
        </p>
        <p className="muted">
          Dirakit {kiriman.dirakit_oleh} pada {kiriman.dirakit_pada}
          {kiriman.menggantikan_kiriman_id !== null && <> · menggantikan #{kiriman.menggantikan_kiriman_id}</>}
        </p>
        {kiriman.publikasi.alasan_kembali && status === STATUS_DECK.draf && (
          <div className="alert alertError">Dikembalikan: {kiriman.publikasi.alasan_kembali}</div>
        )}
        {kiriman.publikasi.alasan_cabut && status === STATUS_DECK.dicabut && (
          <div className="alert alertError">Dicabut: {kiriman.publikasi.alasan_cabut}</div>
        )}
        {kiriman.publikasi.diterbitkan_pada && (
          <p className="muted">
            Diterbitkan {kiriman.publikasi.diterbitkan_oleh} pada {kiriman.publikasi.diterbitkan_pada}
          </p>
        )}
        {kiriman.jenis === 'penuh' && (status === STATUS_DECK.terbit || detail.dibuka_klien) && (
          <p>
            {detail.dibuka_klien ? (
              <>
                <strong>Dibuka klien</strong> pertama {new Date(detail.dibuka_klien.pertama).toLocaleString('id-ID')}, terakhir{' '}
                {new Date(detail.dibuka_klien.terakhir).toLocaleString('id-ID')} · {detail.dibuka_klien.jumlah}× oleh{' '}
                {detail.dibuka_klien.jumlah_kontak} kontak
              </>
            ) : (
              <strong>Belum dibuka klien di portal.</strong>
            )}
          </p>
        )}
      </div>

      {aksiErr && <div className="alert alertError">{aksiErr}</div>}
      {aksiPesan && <p className="muted">{aksiPesan}</p>}

      <div className="card">
        <div className="cardHeader">
          <h2>Publikasi</h2>
        </div>
        <div className="row">
          {isDraf && boleh_tulis && (
            <button
              className="btn btnPrimary"
              disabled={sibuk || narasiBerubah || qcGagal.length > 0}
              title={
                narasiBerubah ? 'Simpan narasi dulu' : qcGagal.length > 0 ? 'Perbaiki butir QC yang gagal dulu' : undefined
              }
              onClick={() => void jalankan(() => ajukanBrandDeck(kid), 'Deck diajukan.')}
            >
              Ajukan
            </button>
          )}
          {status === STATUS_DECK.diajukan && boleh_terbitkan && (
            <button
              className="btn btnPrimary"
              disabled={sibuk}
              onClick={() => void jalankan(() => terbitkanBrandDeck(kid), 'Deck diterbitkan.')}
            >
              Terbitkan
            </button>
          )}
          {status === STATUS_DECK.dicabut && boleh_tulis && (
            <button
              className="btn btnSecondary"
              disabled={sibuk}
              onClick={() => void jalankan(() => bukaKembaliBrandDeck(kid), 'Deck dibuka kembali ke [Draf].')}
            >
              Buka kembali
            </button>
          )}
        </div>
        {((status === STATUS_DECK.diajukan && boleh_terbitkan) || (status === STATUS_DECK.terbit && boleh_tulis)) && (
          <div className="stack">
            <div className="field">
              <label htmlFor="bd-alasan">Alasan</label>
              <input id="bd-alasan" value={alasan} onChange={(e) => setAlasan(e.target.value)} />
            </div>
            <div className="row">
              {status === STATUS_DECK.diajukan && (
                <button
                  className="btn btnSecondary"
                  disabled={sibuk}
                  onClick={() => void jalankan(() => kembalikanBrandDeck(kid, alasan), 'Deck dikembalikan ke [Draf].')}
                >
                  Kembalikan
                </button>
              )}
              {status === STATUS_DECK.terbit && (
                <button
                  className="btn btnSecondary"
                  disabled={sibuk}
                  onClick={() => void jalankan(() => cabutBrandDeck(kid, alasan), 'Deck dicabut.')}
                >
                  Cabut
                </button>
              )}
            </div>
          </div>
        )}
        {isDraf && (
          <>
            <h3>QC ulang (payload beku + narasi terbaru)</h3>
            {qcGagal.length === 0 ? (
              <p className="muted">Tidak ada butir gagal.</p>
            ) : (
              <ul>
                {qcGagal.map((q, i) => (
                  <li key={`${q.id}-${i}`}>
                    <strong>{q.id}</strong> — {q.pesan}
                  </li>
                ))}
              </ul>
            )}
            {qc_ulang.some((q) => q.hasil === 'peringatan') && (
              <ul className="muted">
                {qc_ulang
                  .filter((q) => q.hasil === 'peringatan')
                  .map((q, i) => (
                    <li key={`${q.id}-${i}`}>
                      {q.id} (peringatan) — {q.pesan}
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="card">
        <div className="cardHeader">
          <h2>Narasi</h2>
          <span className="muted">
            revisi {narasi_terbaru.revisi} ({narasi_terbaru.sumber}) · {narasi_terbaru.ditulis_oleh}
            {narasi_terpaku && <> · terpaku revisi {narasi_terpaku.revisi}</>}
          </span>
        </div>
        {!isDraf && <p className="muted">[narasi hanya bisa disunting saat status Draf]</p>}
        {slot.map((s) => (
          <div className="field" key={s}>
            <label htmlFor={`bd-slot-${s}`}>
              <code>{s}</code>
            </label>
            <textarea
              id={`bd-slot-${s}`}
              rows={3}
              value={draf[s] ?? ''}
              disabled={!isDraf || !boleh_tulis}
              onChange={(e) => setDraf((d) => ({ ...d, [s]: e.target.value }))}
            />
          </div>
        ))}
        {isDraf && boleh_tulis && (
          <div className="row">
            <button
              className="btn btnPrimary"
              disabled={sibuk || !narasiBerubah}
              onClick={() => void jalankan(() => suntingNarasiBrandDeck(kid, draf), 'Narasi disimpan sebagai revisi baru.')}
            >
              Simpan narasi
            </button>
            <button className="btn btnGhost" disabled={sibuk || !narasiBerubah} onClick={() => setDraf(narasi_terbaru.slot)}>
              Batalkan perubahan
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <div className="cardHeader">
          <h2>Pratinjau deck</h2>
          <div className="row">
            <select value={mode} onChange={(e) => setMode(e.target.value as ModeRenderDeck)} aria-label="Mode">
              <option value="klien">Klien</option>
              <option value="internal">Internal</option>
            </select>
            <a className="btn btnSecondary btnSm" href={brandDeckHtmlUrl(kid, mode)} target="_blank" rel="noreferrer">
              Buka / Cetak PDF
            </a>
            <a className="btn btnGhost btnSm" href={brandDeckHtmlUrl(kid, mode, true)}>
              Unduh HTML
            </a>
          </div>
        </div>
        <iframe
          key={`${mode}-${versiIframe}`}
          title="Pratinjau Brand Deck"
          src={brandDeckHtmlUrl(kid, mode)}
          style={{ width: '100%', height: '75vh', border: '1px solid #E4E4E7', borderRadius: 8 }}
        />
      </div>
    </div>
  );
}
