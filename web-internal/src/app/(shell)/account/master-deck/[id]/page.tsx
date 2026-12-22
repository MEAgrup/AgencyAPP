'use client';

/**
 * M23 Master Deck AM — penyunting satu deck (PRD M23 §3.2–§3.4).
 *
 * Deck tampil di dalam bingkai sebagai HTML yang SAMA dengan yang dicetak.
 * Dalam mode sunting, setiap teks di slide bisa diklik dan diubah; dokumen di
 * dalam bingkai tidak bisa memanggil jaringan (CSP `connect-src 'none'`), jadi
 * ia mengirim operasinya ke halaman ini lewat `postMessage` dan halaman inilah
 * yang menyimpan ke server. Operasi disimpan berurutan; server menolak simpan
 * atas revisi yang basi (409), dan saat itu layar dimuat ulang dari server
 * supaya yang terlihat selalu yang tersimpan.
 *
 * Warna garis bawah teks = asal-usulnya: hijau data sistem, ungu usulan mesin,
 * kuning masih contoh, merah `[perlu data]`, toska usulan AI yang belum ditinjau.
 *
 * "Isi narasi dengan AI" (PRD M23 §4.4): model mengusulkan teks HANYA untuk
 * bidang analisa & rekomendasi yang masih contoh. Hasilnya berstatus usulan AI
 * — pita DRAF tetap ada sampai AM menyunting atau menandainya benar.
 *
 * Deck Lite (PRD §2A) punya slot gambar dan catatan pembicara internal. Gambar
 * yang dipilih/ditarik/ditempel di bingkai datang ke sini sebagai berkas,
 * diperkecil di peramban, lalu diunggah lewat antrean yang sama dengan operasi
 * teks supaya revisinya tetap berurutan.
 */
import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import {
  bacaMasterDeck,
  isiAiMasterDeck,
  LABEL_MODE_MASTER_DECK,
  masterDeckHtmlUrl,
  segarkanMasterDeck,
  siapkanGambarMasterDeck,
  suntingMasterDeck,
  unggahGambarMasterDeck,
  type MasterDeckDetail,
  type MasterDeckAiRingkas,
  type MasterDeckSunting,
  type ModeMasterDeck,
  type OpMasterDeck,
} from '@/lib/masterdeck';

const SUMBER_BINGKAI = 'cdps-master-deck';
const SUMBER_INDUK = 'cdps-master-deck-induk';
/** Sama dengan `BATAS_OP_PER_SIMPAN` mesin. */
const MAKS_OP = 200;

/** Gambar dari bingkai — satu-satunya pekerjaan antrean yang bukan operasi sunting biasa. */
interface UnggahGambar { slot: string; berkas: Blob }
type Pekerjaan = OpMasterDeck | UnggahGambar;
const gambarkah = (p: Pekerjaan): p is UnggahGambar => 'berkas' in p && p.berkas instanceof Blob;

type StatusSimpan = 'tersimpan' | 'menyimpan' | 'gagal';

const titik = (warna: string) => ({
  display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: warna, marginRight: 6, verticalAlign: 'baseline',
} as const);

export default function MasterDeckPenyuntingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: idParam } = use(params);
  const id = decodeURIComponent(idParam);

  const [deck, setDeck] = useState<MasterDeckDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [versi, setVersi] = useState(0);
  const [status, setStatus] = useState<StatusSimpan>('tersimpan');
  const [aksiErr, setAksiErr] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [rincian, setRincian] = useState(false);
  const [mengisiAi, setMengisiAi] = useState(false);
  const [hasilAi, setHasilAi] = useState<MasterDeckAiRingkas | null>(null);

  const bingkai = useRef<HTMLIFrameElement>(null);
  const revisi = useRef(0);
  const antre = useRef<Pekerjaan[]>([]);
  const berjalan = useRef(false);

  const muat = useCallback(async () => {
    const d = await bacaMasterDeck(id);
    revisi.current = d.revisi;
    setDeck(d);
    setVersi((v) => v + 1);
  }, [id]);

  useEffect(() => {
    setLoading(true);
    muat()
      .catch((e) => setLoadErr(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [muat]);

  const kuras = useCallback(async () => {
    if (berjalan.current) return;
    berjalan.current = true;
    setStatus('menyimpan');
    try {
      while (antre.current.length > 0) {
        const depan = antre.current[0];
        let h: MasterDeckSunting;
        if (gambarkah(depan)) {
          antre.current.shift();
          h = await unggahGambarMasterDeck(id, revisi.current, depan.slot, await siapkanGambarMasterDeck(depan.berkas));
        } else {
          const batas = antre.current.findIndex(gambarkah);
          const ops = antre.current.splice(0, Math.min(MAKS_OP, batas === -1 ? MAKS_OP : batas)) as OpMasterDeck[];
          h = await suntingMasterDeck(id, revisi.current, ops);
        }
        revisi.current = h.deck.revisi;
        setDeck(h.deck);
        if (h.muat_ulang) {
          setVersi((v) => v + 1);
        } else {
          for (const s of h.slide_html) {
            bingkai.current?.contentWindow?.postMessage({ sumber: SUMBER_INDUK, jenis: 'slide', kunci: s.kunci, html: s.html }, window.location.origin);
          }
        }
      }
      setStatus('tersimpan');
      setAksiErr(null);
    } catch (e) {
      // Perubahan yang gagal tidak boleh tetap terlihat seolah tersimpan:
      // buang antrean, tampilkan pesannya, lalu muat ulang dari server.
      antre.current = [];
      setStatus('gagal');
      setAksiErr(errorMessage(e));
      await muat().catch(() => undefined);
    } finally {
      berjalan.current = false;
    }
  }, [id, muat]);

  const bolehSunting = deck?.boleh_sunting === true;

  useEffect(() => {
    if (!bolehSunting) return undefined;
    function terima(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== bingkai.current?.contentWindow) return;
      const d = e.data as { sumber?: unknown; op?: unknown } | null;
      if (!d || d.sumber !== SUMBER_BINGKAI || d.op === null || typeof d.op !== 'object') return;
      const op = d.op as OpMasterDeck;
      if (typeof op.op !== 'string' || op.op === 'siap') return;
      if (op.op === 'unggah') {
        if (typeof op.path !== 'string' || !(op.berkas instanceof Blob)) return;
        antre.current.push({ slot: op.path, berkas: op.berkas });
      } else {
        antre.current.push(op);
      }
      void kuras();
    }
    window.addEventListener('message', terima);
    return () => window.removeEventListener('message', terima);
  }, [bolehSunting, kuras]);

  // Jangan biarkan tab ditutup saat masih ada perubahan yang belum sampai ke server.
  useEffect(() => {
    function sebelumPergi(e: BeforeUnloadEvent) {
      if (antre.current.length > 0 || berjalan.current) e.preventDefault();
    }
    window.addEventListener('beforeunload', sebelumPergi);
    return () => window.removeEventListener('beforeunload', sebelumPergi);
  }, []);

  function konfirmasiSemua() {
    if (!window.confirm('Tandai SEMUA teks contoh dan usulan AI di deck ini sebagai sudah benar? Lakukan hanya bila setiap slide sudah Anda periksa.')) return;
    antre.current.push({ op: 'konfirmasi', slide: null });
    void kuras();
  }

  async function segarkan() {
    if (antre.current.length > 0 || berjalan.current) return;
    setSibuk(true);
    setAksiErr(null);
    try {
      const h = await segarkanMasterDeck(id, revisi.current);
      revisi.current = h.deck.revisi;
      setDeck(h.deck);
      setVersi((v) => v + 1);
      setStatus('tersimpan');
    } catch (e) {
      setAksiErr(errorMessage(e));
      await muat().catch(() => undefined);
    } finally {
      setSibuk(false);
    }
  }

  async function isiAi() {
    if (antre.current.length > 0 || berjalan.current) return;
    if (!window.confirm('Minta AI mengusulkan narasi untuk bidang analisa & rekomendasi yang masih contoh? Prosesnya bisa sekitar 1 menit. Hasilnya berstatus "usulan AI" dan WAJIB Anda tinjau sebelum deck dipakai ke klien.')) return;
    setMengisiAi(true);
    setAksiErr(null);
    setHasilAi(null);
    try {
      const h = await isiAiMasterDeck(id, revisi.current);
      revisi.current = h.deck.revisi;
      setDeck(h.deck);
      setHasilAi(h.ai);
      setVersi((v) => v + 1);
      setStatus('tersimpan');
    } catch (e) {
      setAksiErr(errorMessage(e));
      await muat().catch(() => undefined);
    } finally {
      setMengisiAi(false);
    }
  }

  /** Bingkai se-origin: gulir langsung ke slide yang dipilih di tabel. */
  function keSlide(kunci: string) {
    bingkai.current?.contentDocument?.querySelector(`.blok[data-kunci="${kunci}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (loading && !deck) return <p className="muted">Memuat…</p>;
  if (loadErr) return <div className="alert alertError">{loadErr}</div>;
  if (!deck) return null;

  const t = deck.total;
  const belum = t.contoh + t.perlu_data + t.usulan_ai;
  const lite = deck.mode === 'lite';
  const slideTampil = deck.slide.filter((s) => s.tampil);

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>
            {deck.klien_nama} · {LABEL_MODE_MASTER_DECK[deck.mode as ModeMasterDeck] ?? deck.mode}
          </h1>
          <span className={`badge ${status === 'gagal' ? 'badge-red' : status === 'menyimpan' ? 'badge-amber' : 'badge-green'}`}>
            {status === 'gagal' ? 'Gagal menyimpan' : status === 'menyimpan' ? 'Menyimpan…' : `Tersimpan · revisi ${deck.revisi}`}
          </span>
        </div>
        <p>
          <Link href={`/account/master-deck?client_id=${encodeURIComponent(deck.client_id)}`}>← Daftar deck</Link> · {deck.id} ·{' '}
          {deck.platform} · {deck.periode_mulai} s.d. {deck.periode_selesai}
        </p>
        <p className="muted">
          Data ditarik {deck.data_disegarkan_pada.slice(0, 16).replace('T', ' ')} · terakhir diubah {deck.updated_by}{' '}
          {deck.updated_at.slice(0, 16).replace('T', ' ')}
        </p>

        <p>
          <span style={titik('#1F8A4C')} />
          Data sistem <strong>{t.data}</strong> &nbsp;·&nbsp; <span style={titik('#7C3AED')} />
          Usulan mesin <strong>{t.usulan}</strong> &nbsp;·&nbsp; <span style={titik('#D97706')} />
          Masih contoh <strong>{t.contoh}</strong> &nbsp;·&nbsp; <span style={titik('#DC2626')} />
          Perlu data <strong>{t.perlu_data}</strong> &nbsp;·&nbsp; <span style={titik('#0D9488')} />
          Usulan AI <strong>{t.usulan_ai}</strong> &nbsp;·&nbsp; Diisi AM <strong>{t.isian}</strong>
        </p>
        {belum > 0 ? (
          <div className="alert alertError">
            {belum} teks di {slideTampil.filter((s) => s.contoh + s.perlu_data + s.usulan_ai > 0).length} slide masih contoh,{' '}
            <strong>[perlu data]</strong>, atau usulan AI yang belum ditinjau. Selama masih ada teks contoh atau usulan AI,
            tampilan cetak membawa pita &quot;DRAF&quot;.
          </div>
        ) : (
          <div className="alert alertSuccess">Semua teks sudah berasal dari data sistem atau isian AM.</div>
        )}
        {aksiErr && <div className="alert alertError">{aksiErr}</div>}

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <a className="btn btnPrimary" href={masterDeckHtmlUrl(deck.id)} target="_blank" rel="noreferrer">
            {lite ? 'PDF untuk klien' : 'Tampilan cetak / Simpan PDF'}
          </a>
          {lite && (
            <a className="btn btnSecondary" href={masterDeckHtmlUrl(deck.id, { catatan: true })} target="_blank" rel="noreferrer">
              Cetak catatan internal
            </a>
          )}
          {bolehSunting && (
            <>
              <button className="btn btnSecondary" disabled={sibuk || mengisiAi || status === 'menyimpan'} onClick={() => void segarkan()}>
                {sibuk ? 'Menarik data…' : 'Segarkan data dari PDT'}
              </button>
              {!lite && (
                <button className="btn btnSecondary" disabled={sibuk || mengisiAi || status === 'menyimpan'} onClick={() => void isiAi()}>
                  {mengisiAi ? 'AI sedang menyusun narasi…' : 'Isi narasi dengan AI'}
                </button>
              )}
              <button className="btn btnSecondary" disabled={sibuk || mengisiAi || t.contoh + t.usulan_ai === 0} onClick={konfirmasiSemua}>
                Tandai semua contoh sudah benar
              </button>
            </>
          )}
          <button className="btn btnSecondary" onClick={() => setRincian((v) => !v)}>
            {rincian ? 'Sembunyikan status per slide' : 'Status per slide'}
          </button>
        </div>
        {bolehSunting ? (
          <p className="muted">
            Klik teks mana pun di slide untuk mengubahnya (Enter = simpan, Esc = batal). Judul, label, isi tabel, dan
            angka grafik semuanya bisa disunting; grafik mengikuti angka yang Anda tulis. Tombol di bilah atas tiap slide:
            tambah/hapus baris, tandai contoh sudah benar, sembunyikan slide dari cetakan.
          </p>
        ) : (
          <p className="muted">Anda membuka deck ini sebagai pembaca — tampilan di bawah sama dengan versi cetak.</p>
        )}

        {lite && bolehSunting && (
          <p className="muted">
            Gambar: klik slot gambar untuk memilih berkas, tarik berkasnya ke slot, atau klik slot lalu Ctrl+V untuk
            menempel screenshot. Angka penanda di screenshot toko bisa digeser. Panel kuning di samping slide adalah catatan
            internal: bisa disunting, dicetak lewat &quot;Cetak catatan internal&quot;, dan tidak pernah ikut di PDF klien.
          </p>
        )}

        {hasilAi && (
          <div className="alert alertSuccess">
            <p>
              AI mengusulkan <strong>{hasilAi.diisi}</strong> dari {hasilAi.ditawarkan} bidang
              {hasilAi.ditolak > 0 ? ` · ${hasilAi.ditolak} usulan dibuang saringan (mis. angka tanpa sumber atau kepanjangan)` : ''}. Teks
              bergaris toska di slide adalah usulan AI — sunting atau tandai benar setelah Anda periksa.
            </p>
            {hasilAi.usulan.length > 0 && (
              <details>
                <summary>Lihat usulan beserta dasarnya</summary>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Slide</th>
                        <th>Usulan AI</th>
                        <th>Dasar (data yang dipakai)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hasilAi.usulan.map((u) => (
                        <tr key={u.path}>
                          <td>{deck.slide.find((s) => s.kunci === u.slide)?.nomor || u.slide}</td>
                          <td>{u.teks}</td>
                          <td>{u.dasar || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            <p className="muted">
              {hasilAi.model} · {hasilAi.token_masuk + hasilAi.token_cache_baca + hasilAi.token_cache_tulis} token masuk · {hasilAi.token_keluar} token keluar
            </p>
          </div>
        )}

        {rincian && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Slide</th>
                  <th>Data sistem</th>
                  <th>Usulan</th>
                  <th>Contoh</th>
                  <th>Perlu data</th>
                  <th>Usulan AI</th>
                  <th>Diisi AM</th>
                  <th>Dicetak</th>
                </tr>
              </thead>
              <tbody>
                {deck.slide.map((s) => (
                  <tr key={s.kunci} title={s.panduan}>
                    <td>{s.nomor || '—'}</td>
                    <td>
                      {bolehSunting || s.tampil ? (
                        <button type="button" style={{ background: 'none', border: 0, padding: 0, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left' }} onClick={() => keSlide(s.kunci)}>
                          {s.judul}
                        </button>
                      ) : (
                        s.judul
                      )}
                    </td>
                    <td>{s.data}</td>
                    <td>{s.usulan}</td>
                    <td>{s.contoh > 0 ? <strong>{s.contoh}</strong> : 0}</td>
                    <td>{s.perlu_data > 0 ? <strong>{s.perlu_data}</strong> : 0}</td>
                    <td>{s.usulan_ai > 0 ? <strong>{s.usulan_ai}</strong> : 0}</td>
                    <td>{s.isian}</td>
                    <td>{s.tampil ? 'Ya' : s.dalam_mode ? 'Disembunyikan' : 'Di luar mode'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <iframe
        key={versi}
        ref={bingkai}
        title={`Master Deck ${deck.id}`}
        src={masterDeckHtmlUrl(deck.id, { sunting: bolehSunting, versi })}
        style={{ width: '100%', height: 'calc(100vh - 120px)', minHeight: 560, border: '1px solid var(--border, #e5e7eb)', borderRadius: 8, background: '#f3f4f6' }}
      />
    </div>
  );
}
