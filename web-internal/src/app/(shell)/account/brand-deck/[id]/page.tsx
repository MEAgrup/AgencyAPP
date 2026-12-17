'use client';

/**
 * M22 Brand Deck — detail deck (PRD M22 §2.8 isian, §2.9 QC, §2.10 kiriman, §6.6).
 *
 * - Pratinjau: rakitan SEMENTARA (tidak dibekukan, tidak bernomor) + hasil QC
 *   + daftar nilai yang masih "perlu data", supaya AM tahu apa yang harus
 *   diisi sebelum membekukan.
 * - Rakit & bekukan: membuat kiriman baru (snapshot beku); angka tidak pernah
 *   disunting sesudahnya — koreksi angka = kiriman baru.
 * - Isian AM: append-only (isian baru per kunci menggantikan yang lama di
 *   rakitan berikutnya; riwayatnya tetap).
 *
 * Tombol tulis hanya tampil bila server menyatakan `boleh_tulis`; server tetap
 * gerbang terakhir.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useState } from 'react';
import StatusBadge from '@/components/StatusBadge';
import { errorMessage } from '@/lib/api';
import {
  bacaBrandDeck,
  CHANNEL_DECK,
  KUNCI_ISIAN,
  pratinjauBrandDeck,
  rakitKirimanBrandDeck,
  ringkasPayload,
  tulisIsianBrandDeck,
  type BrandDeckDetail,
  type BrandDeckPratinjau,
  type JenisKirimanDeck,
} from '@/lib/branddeck';
import { nilaiBerbentukForm, ringkasIsian, type KonteksForm } from '@/lib/branddeck-isian';
import IsianForm from '@/components/branddeck/IsianForm';

export default function BrandDeckDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [detail, setDetail] = useState<BrandDeckDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [jenis, setJenis] = useState<JenisKirimanDeck>('penuh');
  const [pratinjau, setPratinjau] = useState<BrandDeckPratinjau | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [aksiErr, setAksiErr] = useState<string | null>(null);
  const [aksiPesan, setAksiPesan] = useState<string | null>(null);

  const [kunci, setKunci] = useState(KUNCI_ISIAN[0].kunci);
  const [channel, setChannel] = useState<'shopee' | 'tiktok' | ''>('');

  const muat = useCallback(async () => {
    setLoading(true);
    setLoadErr(null);
    try {
      setDetail(await bacaBrandDeck(id));
    } catch (e) {
      setLoadErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const defKunci = KUNCI_ISIAN.find((k) => k.kunci === kunci) ?? KUNCI_ISIAN[0];
  const ringkas = useMemo(() => (pratinjau ? ringkasPayload(pratinjau.payload) : null), [pratinjau]);

  async function jalankan(fn: () => Promise<unknown>, ok: string): Promise<boolean> {
    setSibuk(true);
    setAksiErr(null);
    setAksiPesan(null);
    try {
      await fn();
      setAksiPesan(ok);
      return true;
    } catch (e) {
      setAksiErr(errorMessage(e));
      return false;
    } finally {
      setSibuk(false);
    }
  }

  async function lihatPratinjau() {
    await jalankan(async () => setPratinjau(await pratinjauBrandDeck(id, jenis)), 'Pratinjau dirakit (belum dibekukan).');
  }

  async function rakit() {
    let kid: number | null = null;
    const ok = await jalankan(async () => {
      const k = await rakitKirimanBrandDeck(id, jenis);
      kid = k.kiriman.id;
    }, 'Kiriman dirakit dan dibekukan.');
    if (ok && kid !== null) router.push(`/account/brand-deck/kiriman/${kid}`);
  }

  async function simpanIsian(nilai: unknown) {
    const ch = defKunci.perChannel ? (channel === '' ? null : channel) : null;
    const ok = await jalankan(
      () => tulisIsianBrandDeck(id, { kunci, channel: ch, nilai }),
      'Isian disimpan. Rakit ulang kiriman supaya deck memakai isian terbaru.',
    );
    if (ok) await muat();
  }

  if (loading && !detail) return <p className="muted">Memuat…</p>;
  if (loadErr) return <div className="alert alertError">{loadErr}</div>;
  if (!detail) return null;

  const { deck, kiriman, isian, boleh_tulis } = detail;
  const ctxUntuk = (ch: 'shopee' | 'tiktok' | null): KonteksForm => ({
    channel: ch,
    kewajiban: detail.kewajiban_tanggal,
    kataKunci: detail.kata_kunci_strategi,
    sku: detail.sku_pilihan,
  });
  const chAktif = defKunci.perChannel ? (channel === '' ? null : channel) : null;
  const tersimpan = isian.find((i) => i.kunci === kunci && (i.channel ?? null) === chAktif);

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>Brand Deck {deck.id}</h1>
          <Link className="btn btnGhost btnSm" href={`/account/brand-deck?client_id=${encodeURIComponent(deck.client_id)}`}>
            Kembali ke daftar
          </Link>
        </div>
        <p>
          <strong>{deck.toko}</strong> · kontrak {deck.contract_id} · periode {deck.periode_mulai} s.d.{' '}
          {deck.periode_akhir}
        </p>
        <p className="muted">
          Dibuat {deck.created_by} pada {deck.created_at}
        </p>
      </div>

      {aksiErr && <div className="alert alertError">{aksiErr}</div>}
      {aksiPesan && <p className="muted">{aksiPesan}</p>}

      <div className="card">
        <div className="cardHeader">
          <h2>Rakit</h2>
        </div>
        <div className="row">
          <select value={jenis} onChange={(e) => setJenis(e.target.value as JenisKirimanDeck)} aria-label="Jenis kiriman">
            <option value="penuh">Penuh (Brand Analysis + Roadmap)</option>
            <option value="evaluasi">Evaluasi (pembaruan berkala)</option>
          </select>
          <button className="btn btnSecondary" disabled={sibuk} onClick={() => void lihatPratinjau()}>
            Pratinjau &amp; QC
          </button>
          {boleh_tulis && (
            <button className="btn btnPrimary" disabled={sibuk} onClick={() => void rakit()}>
              Rakit &amp; bekukan
            </button>
          )}
        </div>

        {pratinjau && ringkas && (
          <div className="stack">
            <p className="muted">
              {ringkas.jumlahSlide} slide · {pratinjau.qc.filter((q) => q.hasil === 'gagal').length} QC gagal ·{' '}
              {pratinjau.qc.filter((q) => q.hasil === 'lolos').length} QC lolos (tidak ditampilkan) ·{' '}
              {ringkas.perluData.length} nilai perlu data
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>QC</th>
                    <th>Hasil</th>
                    <th>Pesan</th>
                  </tr>
                </thead>
                <tbody>
                  {pratinjau.qc
                    .filter((q) => q.hasil !== 'lolos')
                    .map((q, i) => (
                    <tr key={`${q.id}-${i}`}>
                      <td>{q.id}</td>
                      <td>
                        <StatusBadge status={q.hasil} />
                      </td>
                      <td>
                        {q.pesan}
                        {q.field.length > 0 && <div className="muted">{q.field.join(', ')}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ringkas.perluData.length > 0 && (
              <>
                <h3>Perlu data</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Slide</th>
                        <th>Nilai</th>
                        <th>Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ringkas.perluData.map((p, i) => (
                        <tr key={`${p.slide}-${p.path}-${i}`}>
                          <td>{p.slide}</td>
                          <td>
                            <code>{p.path}</code>
                          </td>
                          <td>{p.pesan}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <div className="cardHeader">
          <h2>Kiriman</h2>
        </div>
        {kiriman.length === 0 ? (
          <p className="muted">Belum ada kiriman. Rakit &amp; bekukan untuk membuat kiriman pertama.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Jenis</th>
                  <th>Dirakit</th>
                  <th>QC gagal</th>
                  <th>Menggantikan</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {kiriman.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <Link href={`/account/brand-deck/kiriman/${k.id}`}>#{k.id}</Link>
                    </td>
                    <td>{k.jenis}</td>
                    <td>
                      {k.dirakit_pada}
                      <div className="muted">{k.dirakit_oleh}</div>
                    </td>
                    <td>{k.qc_gagal}</td>
                    <td>{k.menggantikan_kiriman_id !== null ? `#${k.menggantikan_kiriman_id}` : '—'}</td>
                    <td>
                      <StatusBadge status={k.publikasi.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="cardHeader">
          <h2>Isian AM</h2>
        </div>
        <p className="muted">
          Data yang tidak ada di PDT/Strategi/Plan. Isian terbaru per kunci dipakai saat rakit; kiriman yang sudah
          beku tidak berubah.
        </p>
        <p>
          <strong>Isian wajib</strong> (tampil ke klien): bila masih kosong, QC-17 gagal dan deck tidak bisa diajukan
          maupun tampil di portal klien. Setelah mengisi, rakit ulang kiriman.
        </p>
        <ul className="muted">
          {KUNCI_ISIAN.filter((k) => k.wajib).map((k) => {
            const terisi = isian.filter((i) => i.kunci === k.kunci);
            const sah = terisi.filter((i) => nilaiBerbentukForm(k.kunci, i.nilai, ctxUntuk((i.channel as 'shopee' | 'tiktok' | null) ?? null)));
            const ket = terisi.length === 0
              ? 'belum diisi'
              : sah.length === 0
                ? 'perlu diisi ulang lewat formulir'
                : k.perChannel
                  ? `terisi: ${[...new Set(sah.map((i) => i.channel ?? '—'))].join(', ')}`
                  : 'terisi';
            return (
              <li key={k.kunci}>
                {k.label} — {sah.length === 0 ? <strong>{ket}</strong> : ket}
              </li>
            );
          })}
        </ul>
        {boleh_tulis && (
          <div className="stack">
            <div className="row">
              <select value={kunci} onChange={(e) => setKunci(e.target.value)} aria-label="Kunci isian">
                {KUNCI_ISIAN.map((k) => (
                  <option key={k.kunci} value={k.kunci}>
                    {k.label}
                    {k.wajib ? ' — wajib' : ''}
                  </option>
                ))}
              </select>
              {defKunci.perChannel && (
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'shopee' | 'tiktok' | '')}
                  aria-label="Channel"
                >
                  <option value="">— pilih channel —</option>
                  {CHANNEL_DECK.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {defKunci.perChannel && channel === '' ? (
              <p className="muted">Pilih channel dulu untuk mengisi {defKunci.label}.</p>
            ) : (
              <IsianForm
                key={`${kunci}|${chAktif ?? ''}|${tersimpan?.id ?? 0}`}
                kunci={kunci}
                label={defKunci.label}
                nilaiTersimpan={tersimpan?.nilai}
                ctx={ctxUntuk(chAktif)}
                sibuk={sibuk}
                onSimpan={simpanIsian}
              />
            )}
          </div>
        )}
        {isian.length === 0 ? (
          <p className="muted">Belum ada isian.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Kunci</th>
                  <th>Channel</th>
                  <th>Nilai</th>
                  <th>Diisi</th>
                </tr>
              </thead>
              <tbody>
                {isian.map((i) => (
                  <tr key={i.id}>
                    <td>{KUNCI_ISIAN.find((k) => k.kunci === i.kunci)?.label ?? i.kunci}</td>
                    <td>{CHANNEL_DECK.find((c) => c.value === i.channel)?.label ?? '—'}</td>
                    <td>
                      {ringkasIsian(i.kunci, i.nilai, ctxUntuk((i.channel as 'shopee' | 'tiktok' | null) ?? null)).map((baris, j) => (
                        <div key={j} style={{ whiteSpace: 'pre-wrap' }}>{baris}</div>
                      ))}
                    </td>
                    <td>
                      {i.diisi_pada}
                      <div className="muted">{i.diisi_oleh}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
