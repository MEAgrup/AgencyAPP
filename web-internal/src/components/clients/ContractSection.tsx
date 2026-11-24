'use client';

/**
 * FS-5 (Feedback tim Sales 2026-09-08 #5) — jendela kontrak di Client Record.
 *
 * Keluhannya: "Buat supaya terlihat masa durasi kontraknya berapa lama. kita
 * kemarin ada perubahan sistem untuk durasi, ini untuk memastikan supaya tidak
 * salah." Perubahan yang dimaksud adalah A-4 / ketokan K-2: sejak itu
 * `sales.close()` yang mencetak baris `contracts`, dengan durasi diturunkan
 * `MAX(master_service_versions.durasi_bulan)` dan boleh di-override Sales
 * dengan alasan wajib. Tim Sales perlu membaca kembali angka yang mereka
 * tetapkan — dan sampai sekarang tidak ada satu layar pun yang menampilkannya.
 *
 * Self-fetching (pola `MilestonesSection` / `RenewalPanel`) supaya galat
 * kontrak tidak pernah mengosongkan seluruh Client Record.
 *
 * Sisa waktunya TURUNAN-SAAT-BACA (aturan rumah #4) — dihitung dari
 * `tanggal_akhir` setiap kali dirender, tidak pernah disimpan.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import {
  contractWindow,
  createContract,
  labelJenisKontrak,
  listContracts,
  updateContract,
  type Contract,
  type ContractBody,
  type ContractState,
} from '@/lib/contract';

function formatTanggal(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

const TONE: Record<ContractState, string> = {
  berjalan: 'badge-green',
  segera: 'badge-amber',
  berakhir: 'badge-red',
  belum_mulai: 'badge-amber',
};

/** Dipakai juga oleh roster `/clients` (FS-5b) — satu badge, satu definisi. */
export function SisaBadge({ mulai, akhir }: { mulai: string; akhir: string }) {
  const w = contractWindow(mulai, akhir);
  const teks =
    w.state === 'berakhir'
      ? `Berakhir ${Math.abs(w.hariTersisa)} hari lalu`
      : w.state === 'belum_mulai'
        ? 'Belum mulai'
        : w.hariTersisa === 0
          ? 'Berakhir hari ini'
          : `${w.hariTersisa} hari lagi`;
  return <span className={`badge ${TONE[w.state]}`}>{teks}</span>;
}

/**
 * Form tambah/ubah jendela kontrak (DECISIONS 2026-11-24, feedback Sales Admin
 * 2026-11-18). Validasi & pesan BI ada di server (`contract.normalizeInput`,
 * `MSG_WINDOW_LOCKED`); form ini hanya mengumpulkan empat field `ContractBody`.
 */
function ContractForm({
  awal,
  onSubmit,
  onCancel,
  label,
}: {
  awal: ContractBody;
  onSubmit: (b: ContractBody) => Promise<void>;
  onCancel: () => void;
  label: string;
}) {
  const [durasi, setDurasi] = useState(String(awal.durasi_bulan || ''));
  const [mulai, setMulai] = useState(awal.tanggal_mulai);
  const [akhir, setAkhir] = useState(awal.tanggal_akhir);
  const [catatan, setCatatan] = useState(awal.catatan ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await onSubmit({
        durasi_bulan: Number(durasi),
        tanggal_mulai: mulai,
        tanggal_akhir: akhir,
        catatan: catatan.trim() === '' ? null : catatan.trim(),
      });
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} style={{ marginTop: 12 }}>
      {err && <div className="alert alertError" role="alert">{err}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label>
          Durasi (bulan)
          <input className="input" type="number" min={1} max={36} required
            value={durasi} onChange={(e) => setDurasi(e.target.value)} />
        </label>
        <label>
          Mulai
          <input className="input" type="date" required value={mulai} onChange={(e) => setMulai(e.target.value)} />
        </label>
        <label>
          Berakhir
          <input className="input" type="date" required value={akhir} onChange={(e) => setAkhir(e.target.value)} />
        </label>
        <label style={{ flex: 1, minWidth: 200 }}>
          Catatan
          <input className="input" type="text" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        </label>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Menyimpan...' : label}</button>
        <button type="button" className="btn btnSecondary" onClick={onCancel} disabled={busy}>Batal</button>
      </div>
    </form>
  );
}

const KOSONG: ContractBody = { durasi_bulan: 0, tanggal_mulai: '', tanggal_akhir: '', catatan: null };

export default function ContractSection({
  clientId,
  canManage = false,
}: {
  clientId: string;
  /** `canManageContractWindow(role)` — tombol Tambah/Ubah. Server tetap dindingnya. */
  canManage?: boolean;
}) {
  const [rows, setRows] = useState<Contract[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null = tidak ada form terbuka; 'baru' = form tambah; selain itu id CTR- yang diubah.
  const [mode, setMode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await listContracts(clientId));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="card" id="kontrak">
      <div className="cardHeader">
        <h2>Kontrak</h2>
        {canManage && mode === null && (
          <button type="button" className="btn" onClick={() => setMode('baru')}>Tambah Kontrak</button>
        )}
      </div>

      {canManage && mode === 'baru' && (
        <ContractForm
          awal={KOSONG}
          label="Simpan Kontrak"
          onCancel={() => setMode(null)}
          onSubmit={async (b) => {
            await createContract(clientId, b);
            setMode(null);
            await load();
          }}
        />
      )}

      {error && <div className="alert alertError" role="alert">{error}</div>}

      {rows === null && !error && <p className="muted">Memuat...</p>}

      {rows !== null && rows.length === 0 && (
        <div className="emptyState">
          Belum ada kontrak untuk klien ini.
          {/*
            Bukan '—' diam-diam: `sales.deriveDuration` memang TIDAK mencetak
            kontrak sama sekali bila seluruh layanan yang ditutup berdurasi
            NULL (layanan sekali jadi). "Belum ada" dan "hilang" terlihat sama
            di layar kalau alasannya tidak ditulis.
          */}
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Kontrak lahir saat closing dari layanan yang punya durasi. Klien yang
            hanya membeli layanan sekali jadi memang tidak punya jendela kontrak.
          </div>
        </div>
      )}

      {rows !== null && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Kontrak</th>
                <th>Jenis</th>
                <th>Durasi</th>
                <th>Mulai</th>
                <th>Berakhir</th>
                <th>Sisa</th>
                <th>Catatan</th>
                {canManage && <th aria-label="Aksi" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>
                    {labelJenisKontrak(c.jenis)}
                    {c.contract_sebelumnya_id && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        lanjutan {c.contract_sebelumnya_id}
                      </div>
                    )}
                  </td>
                  <td>{c.durasi_bulan} bulan</td>
                  <td>{formatTanggal(c.tanggal_mulai)}</td>
                  <td>{formatTanggal(c.tanggal_akhir)}</td>
                  <td><SisaBadge mulai={c.tanggal_mulai} akhir={c.tanggal_akhir} /></td>
                  <td>{c.catatan || '—'}</td>
                  {canManage && (
                    <td>
                      {mode === null && (
                        <button type="button" className="btn btnSecondary" onClick={() => setMode(c.id)}>Ubah</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canManage && mode !== null && mode !== 'baru' && rows !== null && (() => {
        const c = rows.find((r) => r.id === mode);
        if (!c) return null;
        return (
          <>
            <h3 style={{ marginTop: 12 }}>Ubah {c.id}</h3>
            <ContractForm
              awal={{
                durasi_bulan: c.durasi_bulan,
                tanggal_mulai: c.tanggal_mulai.slice(0, 10),
                tanggal_akhir: c.tanggal_akhir.slice(0, 10),
                catatan: c.catatan,
              }}
              label="Simpan Perubahan"
              onCancel={() => setMode(null)}
              onSubmit={async (b) => {
                await updateContract(c.id, b);
                setMode(null);
                await load();
              }}
            />
          </>
        );
      })()}
    </section>
  );
}
