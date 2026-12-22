'use client';

/**
 * M23 Master Deck AM — daftar deck per klien + buat deck baru (PRD M23 §3.1, §6).
 *
 * Deck "3 in 1" tim Client Operation: Onboarding, Weekly, Monthly. Satu deck per
 * (toko, mode, periode). Gerbang baris ada di server (`masterdeck.canBacaMasterDeck`
 * / `canTulisMasterDeck` + RLS); halaman ini hanya memilih klien & toko,
 * menampilkan deck yang terbaca, dan membuat deck baru. Isi awal deck dirakit
 * server dari Laporan PDT + Strategi.
 *
 * Deck Lite (PRD §2A): 24 slide riset awal untuk klien kecil. Bentuknya
 * disarankan server dari paket klien (`saranMasterDeck`); penyusun bebas
 * mengganti, dan pilihan yang sudah diganti tidak ditimpa saran.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { errorMessage, MAX_PAGE_LIMIT } from '@/lib/api';
import KlienPicker from '@/components/KlienPicker';
import { listClients, type Client, type Platform } from '@/lib/clients';
import {
  awalPeriodeMasterDeck,
  buatMasterDeck,
  daftarMasterDeck,
  LABEL_MODE_MASTER_DECK,
  saranMasterDeck,
  type MasterDeck,
  type MasterDeckSaran,
  type ModeMasterDeck,
} from '@/lib/masterdeck';
import { listPlatformPdtKlien } from '@/lib/pdt';

const MODE: ModeMasterDeck[] = ['onboarding', 'weekly', 'monthly'];

type Bentuk = 'lengkap' | 'lite';

const KETERANGAN_MODE: Record<ModeMasterDeck, string> = {
  onboarding: 'Klien baru: slide 2–17 + lampiran. Periode = bulan data acuan (baseline).',
  weekly: 'Review mingguan: slide 2, 6, 7, 13, 14, 16, 17 + lampiran data per channel.',
  monthly: 'Review bulanan: slide 2 dan 5–17 + semua lampiran.',
  lite: 'Riset awal klien kecil untuk pertemuan pertama: 24 slide + catatan internal. Periode = bulan data terakhir; review berikutnya cukup dengan Laporan PDT.',
};

/** Bulan lalu `YYYY-MM` dan Senin minggu lalu `YYYY-MM-DD` — periode yang datanya sudah lengkap. */
function bawaanPeriode(): { bulan: string; minggu: string } {
  const kini = new Date();
  const b = new Date(Date.UTC(kini.getFullYear(), kini.getMonth() - 1, 1));
  const m = new Date(Date.UTC(kini.getFullYear(), kini.getMonth(), kini.getDate() - 7));
  return { bulan: b.toISOString().slice(0, 7), minggu: awalPeriodeMasterDeck('weekly', m.toISOString().slice(0, 10)) ?? '' };
}

export default function MasterDeckDaftarPage() {
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [clientsErr, setClientsErr] = useState<string | null>(null);
  const [clientId, setClientId] = useState('');

  const [toko, setToko] = useState<Platform[]>([]);
  const [baris, setBaris] = useState<MasterDeck[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [tokoId, setTokoId] = useState<number | ''>('');
  const [modeLengkap, setModeLengkap] = useState<ModeMasterDeck>('monthly');
  const [bentuk, setBentuk] = useState<Bentuk>('lengkap');
  const [saran, setSaran] = useState<MasterDeckSaran | null>(null);
  const [bulan, setBulan] = useState('');
  const [minggu, setMinggu] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [buatErr, setBuatErr] = useState<string | null>(null);

  useEffect(() => {
    listClients({ limit: MAX_PAGE_LIMIT })
      .then((r) => setClients(r.data))
      .catch((e) => setClientsErr(errorMessage(e)))
      .finally(() => setClientsLoading(false));
    const b = bawaanPeriode();
    setBulan(b.bulan);
    setMinggu(b.minggu);
    const q = new URLSearchParams(window.location.search).get('client_id');
    if (q) setClientId(q);
  }, []);

  const muat = useCallback(async (cid: string) => {
    if (cid === '') {
      setBaris(null);
      setToko([]);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const [d, t] = await Promise.all([daftarMasterDeck({ clientId: cid }), listPlatformPdtKlien(cid)]);
      setBaris(d);
      setToko(t);
      setTokoId(t.length === 1 ? t[0].client_platform_id : '');
    } catch (e) {
      setErr(errorMessage(e));
      setBaris(null);
      setToko([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setTokoId('');
    setBuatErr(null);
    void muat(clientId);
  }, [clientId, muat]);

  // Saran bentuk mengikuti toko yang dipilih. Gagal memuat saran tidak menghalangi pembuatan deck.
  useEffect(() => {
    setSaran(null);
    setBentuk('lengkap');
    if (tokoId === '') return undefined;
    let batal = false;
    saranMasterDeck(tokoId)
      .then((s) => {
        if (batal) return;
        setSaran(s);
        setBentuk(s.lite ? 'lite' : 'lengkap');
      })
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [tokoId]);

  const mode: ModeMasterDeck = bentuk === 'lite' ? 'lite' : modeLengkap;
  const periodeMulai = awalPeriodeMasterDeck(mode, mode === 'weekly' ? minggu : bulan);

  async function buat() {
    if (tokoId === '' || periodeMulai === null) return;
    setSibuk(true);
    setBuatErr(null);
    try {
      const d = await buatMasterDeck({ client_platform_id: tokoId, mode, periode_mulai: periodeMulai });
      router.push(`/account/master-deck/${encodeURIComponent(d.id)}`);
    } catch (e) {
      setBuatErr(errorMessage(e));
    } finally {
      setSibuk(false);
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="cardHeader">
          <h1>Master Deck AM</h1>
        </div>
        <p className="muted">
          Deck presentasi klien &quot;3 in 1&quot; (Onboarding, Weekly, Monthly) dengan bentuk baku tim Client
          Operation. Angka diisi otomatis dari Laporan PDT dan Strategi; semua teks bisa disunting langsung di slide.
          Bidang yang datanya belum ada di sistem ditandai <strong>[perlu data]</strong>. Untuk klien kecil tersedia
          bentuk <strong>Lite</strong>: 24 slide riset awal untuk pertemuan pertama.
        </p>
        <KlienPicker id="md-klien" clients={clients} loading={clientsLoading} value={clientId} onChange={setClientId} />
        {clientsErr && <div className="alert alertError">{clientsErr}</div>}
      </div>

      {err && <div className="alert alertError">{err}</div>}
      {loading && <p className="muted">Memuat…</p>}

      {baris !== null && (
        <div className="card">
          <div className="cardHeader">
            <h2>Deck klien ini</h2>
          </div>
          {baris.length === 0 ? (
            <p className="muted">Belum ada Master Deck untuk klien ini.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Toko</th>
                    <th>Mode</th>
                    <th>Periode</th>
                    <th>Terakhir diubah</th>
                  </tr>
                </thead>
                <tbody>
                  {baris.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <Link href={`/account/master-deck/${encodeURIComponent(b.id)}`}>{b.id}</Link>
                      </td>
                      <td>{b.platform}</td>
                      <td>{LABEL_MODE_MASTER_DECK[b.mode as ModeMasterDeck] ?? b.mode}</td>
                      <td>
                        {b.periode_mulai} s.d. {b.periode_selesai}
                      </td>
                      <td>
                        {b.updated_at.slice(0, 16).replace('T', ' ')} · {b.updated_by}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Buat deck baru</h3>
          {toko.length === 0 ? (
            <p className="muted">
              Klien ini belum punya toko TikTok Shop atau Shopee yang aktif. Master Deck dirakit dari Laporan PDT,
              jadi hanya tersedia untuk kedua platform itu.
            </p>
          ) : (
            <>
              <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div className="field" style={{ minWidth: 180 }}>
                  <label htmlFor="md-toko">Toko / Platform</label>
                  <select id="md-toko" value={tokoId} onChange={(e) => setTokoId(e.target.value === '' ? '' : Number(e.target.value))}>
                    <option value="">— pilih toko —</option>
                    {toko.map((t) => (
                      <option key={t.client_platform_id} value={t.client_platform_id}>
                        {t.platform}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ minWidth: 160 }}>
                  <label htmlFor="md-bentuk">Bentuk deck</label>
                  <select id="md-bentuk" value={bentuk} onChange={(e) => setBentuk(e.target.value as Bentuk)}>
                    <option value="lengkap">Lengkap{saran && !saran.lite ? ' (disarankan)' : ''}</option>
                    <option value="lite">Lite{saran?.lite ? ' (disarankan)' : ''}</option>
                  </select>
                </div>
                {bentuk === 'lengkap' && (
                  <div className="field" style={{ minWidth: 160 }}>
                    <label htmlFor="md-mode">Mode</label>
                    <select id="md-mode" value={modeLengkap} onChange={(e) => setModeLengkap(e.target.value as ModeMasterDeck)}>
                      {MODE.map((m) => (
                        <option key={m} value={m}>
                          {LABEL_MODE_MASTER_DECK[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {mode === 'weekly' ? (
                  <div className="field" style={{ minWidth: 180 }}>
                    <label htmlFor="md-minggu">Minggu (pilih tanggal mana pun)</label>
                    <input
                      id="md-minggu"
                      type="date"
                      className="input"
                      value={minggu}
                      onChange={(e) => setMinggu(awalPeriodeMasterDeck('weekly', e.target.value) ?? '')}
                    />
                  </div>
                ) : (
                  <div className="field" style={{ minWidth: 180 }}>
                    <label htmlFor="md-bulan">{mode === 'onboarding' || mode === 'lite' ? 'Bulan data acuan' : 'Bulan'}</label>
                    <input id="md-bulan" type="month" className="input" value={bulan} onChange={(e) => setBulan(e.target.value)} />
                  </div>
                )}
                <button className="btn btnPrimary" disabled={sibuk || tokoId === '' || periodeMulai === null} onClick={() => void buat()}>
                  {sibuk ? 'Merakit deck…' : 'Buat deck'}
                </button>
              </div>
              {saran && <p className="muted">{saran.alasan} Anda tetap boleh memilih bentuk lain.</p>}
              <p className="muted">
                {KETERANGAN_MODE[mode]}
                {mode === 'weekly' && periodeMulai && <> Minggu dimulai Senin {periodeMulai}.</>}
              </p>
            </>
          )}
          {buatErr && <div className="alert alertError">{buatErr}</div>}
        </div>
      )}
    </div>
  );
}
