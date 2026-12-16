'use client';

/**
 * Panel "Kontrak" — Draft Kontrak (SPK) Otomatis (keputusan 2026-12-15).
 *
 * Dipakai di halaman prospek (`/sales/{id}`) dan Client Record (`/clients/{id}`).
 * Isinya: Data Kontrak (Lembar Data), kelengkapan per varian, dan daftar draft
 * SPK. Draft dibuat OTOMATIS oleh server saat negosiasi Approved / Auto
 * Approved dan Data Kontrak lengkap — panel ini tidak pernah membuatnya sendiri.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage, isForbidden } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import {
  BENTUK_USAHA,
  LABEL_STATUS_LAYANAN,
  SKEMA_KOMISI,
  VARIAN_BERKOMISI,
  getPanelAttempt,
  getPanelClient,
  kelasStatus,
  labelSkemaBayar,
  labelVarian,
  pilihPaketLayanan,
  simpanDataKontrak,
  type KontrakData,
  type KontrakDataBody,
  type KontrakPanel as Panel,
  type KontrakTermin,
} from '@/lib/kontrak';

type Sumber = { attemptId: string } | { clientId: string };

type Form = Required<Omit<KontrakDataBody, 'termin' | 'durasi_paket_hari'>> & {
  termin: KontrakTermin[];
  durasi_paket_hari: string;
};

const s = (v: string | null | undefined): string => v ?? '';

function keForm(d: KontrakData | null): Form {
  return {
    nama_klien_legal: s(d?.nama_klien_legal), bentuk_usaha: s(d?.bentuk_usaha), nama_usaha: s(d?.nama_usaha),
    alamat: s(d?.alamat), nib: s(d?.nib), npwp: s(d?.npwp), nik: s(d?.nik), wakil_nama: s(d?.wakil_nama),
    wakil_jabatan: s(d?.wakil_jabatan), kanal_email: s(d?.kanal_email), kanal_whatsapp: s(d?.kanal_whatsapp),
    narahubung_nama: s(d?.narahubung_nama), narahubung_jabatan: s(d?.narahubung_jabatan),
    skema_bayar: s(d?.skema_bayar), termin: d?.termin ?? [], skema_komisi: s(d?.skema_komisi),
    komisi_persen: s(d?.komisi_persen), baseline_nominal: s(d?.baseline_nominal),
    baseline_periode: s(d?.baseline_periode), tanpa_binding: d?.tanpa_binding ?? false,
    durasi_paket_hari: d?.durasi_paket_hari ? String(d.durasi_paket_hari) : '',
    talangan_persen: s(d?.talangan_persen), penanda_tangan_direksi: d?.penanda_tangan_direksi ?? true,
    penanda_tangan_nama: d?.penanda_tangan_nama ?? 'Yohan Agustian',
    penanda_tangan_jabatan: d?.penanda_tangan_jabatan ?? 'Direktur Utama',
    surat_kuasa_nomor: s(d?.surat_kuasa_nomor), surat_kuasa_tanggal: s(d?.surat_kuasa_tanggal),
    tanggal_ttd: s(d?.tanggal_ttd),
  } as Form;
}

function keBody(f: Form): KontrakDataBody {
  const n = (v: string | null | undefined): string | null => (v === null || v === undefined || v.trim() === '' ? null : v.trim());
  return {
    ...Object.fromEntries(
      Object.entries(f).filter(([k]) => !['termin', 'tanpa_binding', 'penanda_tangan_direksi', 'durasi_paket_hari'].includes(k))
        .map(([k, v]) => [k, n(v as string)]),
    ),
    termin: f.termin.filter((t) => n(t.nominal) !== null || n(t.persen) !== null)
      .map((t) => ({ nominal: n(t.nominal), persen: n(t.persen), jatuh_tempo: n(t.jatuh_tempo) })),
    tanpa_binding: f.tanpa_binding,
    penanda_tangan_direksi: f.penanda_tangan_direksi,
    durasi_paket_hari: f.durasi_paket_hari === '' ? null : Number(f.durasi_paket_hari),
  } as KontrakDataBody;
}

export default function KontrakPanel(props: Sumber & { onPanel?: (p: Panel | null) => void }) {
  const attemptId = 'attemptId' in props ? props.attemptId : null;
  const clientId = 'clientId' in props ? props.clientId : null;
  const { onPanel } = props;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [kosong, setKosong] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(keForm(null));
  const [buka, setBuka] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);

  const terapkan = useCallback((p: Panel | null) => {
    setPanel(p);
    setKosong(p === null);
    setForm(keForm(p?.data ?? null));
    onPanel?.(p);
  }, [onPanel]);

  const load = useCallback(async () => {
    setError(null);
    try {
      if (attemptId !== null) terapkan(await getPanelAttempt(attemptId));
      else if (clientId !== null) terapkan((await getPanelClient(clientId)).data);
    } catch (err) {
      // Peran tanpa akses kontrak (mis. Creative) — panel disembunyikan, bukan error.
      if (isForbidden(err)) terapkan(null);
      else setError(errorMessage(err));
    }
  }, [attemptId, clientId, terapkan]);

  useEffect(() => {
    load();
  }, [load]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function simpan(e: FormEvent) {
    e.preventDefault();
    if (panel === null) return;
    setMenyimpan(true);
    setError(null);
    setPesan(null);
    try {
      const sebelum = panel.draft.length;
      const p = await simpanDataKontrak(panel.attempt_id, keBody(form));
      terapkan(p);
      setPesan(p.draft.length > sebelum
        ? 'Data Kontrak tersimpan — draft SPK otomatis sudah dibuat.'
        : 'Data Kontrak tersimpan.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setMenyimpan(false);
    }
  }

  async function pilihPaket(masterServiceId: string, nilai: string) {
    if (panel === null) return;
    setMenyimpan(true);
    setError(null);
    setPesan(null);
    try {
      const body = nilai === '__msa'
        ? { master_service_id: masterServiceId, kode_paket: null, msa_sow: true }
        : { master_service_id: masterServiceId, kode_paket: nilai === '' ? null : nilai, msa_sow: false };
      terapkan(await pilihPaketLayanan(panel.attempt_id, body));
      setPesan('Pilihan paket layanan disimpan.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setMenyimpan(false);
    }
  }

  function isiDariSaran() {
    const sr = panel?.saran;
    if (!sr) return;
    setForm((f) => ({
      ...f,
      nama_usaha: f.nama_usaha || s(sr.nama_toko),
      kanal_email: f.kanal_email || s(sr.email),
      kanal_whatsapp: f.kanal_whatsapp || s(sr.whatsapp),
      narahubung_nama: f.narahubung_nama || s(sr.nama_pic),
      skema_bayar: f.skema_bayar || s(sr.skema_bayar_closing),
      termin: f.termin.length > 0 ? f.termin : (sr.termin_dari_closing ?? []),
    }));
  }

  if (kosong) return null;

  const varianAda = new Set(panel?.kelengkapan.map((k) => k.varian) ?? []);
  // Modul paket (follow-up 3): A = komisi (ya/opsional), B = binding. Pembaca tanpa
  // katalog (paket_tersedia kosong) jatuh ke aturan varian lama.
  const modulPaket = new Map((panel?.paket_tersedia ?? []).map((p) => [p.kode_paket, p]));
  const kodeKelengkapan = (panel?.kelengkapan ?? []).flatMap((k) => (k.kode_paket ? [k.kode_paket] : k.kandidat));
  const adaKatalog = modulPaket.size > 0;
  const berkomisi = adaKatalog
    ? kodeKelengkapan.some((x) => ['ya', 'opsional'].includes(modulPaket.get(x)?.modul_a ?? ''))
    : [...varianAda].some((v) => VARIAN_BERKOMISI.has(v));
  const adaBinding = adaKatalog
    ? kodeKelengkapan.some((x) => modulPaket.get(x)?.modul_b === 'ya')
    : varianAda.has('2F');
  const perluPilih = (panel?.layanan ?? []).filter((l) => l.status === 'tanpa_peta' || l.status === 'msa_sow' || l.pilihan !== null);
  const bisaTulis = panel?.boleh_tulis ?? false;

  return (
    <section className="card" id="kontrak">
      <div className="cardHeader">
        <h2>Kontrak (SPK)</h2>
      </div>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {pesan && <div className="alert alertSuccess" role="status">{pesan}</div>}
      {panel === null ? (
        <p className="muted">Memuat…</p>
      ) : (
        <>
          <p className="muted" style={{ fontSize: 13 }}>
            Draft SPK dibuat <strong>otomatis</strong> dari template Legal begitu negosiasi
            <strong> Approved / Auto Approved</strong> dan Data Kontrak di bawah sudah lengkap — satu draft per
            jenis layanan. Bagian yang masih kosong ditandai kurung siku kuning di dokumen.
          </p>

          {!panel.sales_head_diatur && panel.draft.length > 0 && (
            <div className="alert alertWarning" role="status">Sales Head untuk kontrak belum diatur — draft belum bisa difinalkan, hubungi Director.</div>
          )}
          {panel.pesan_tanpa_peta && (
            <div className="alert alertWarning" role="status">
              {panel.pesan_tanpa_peta}
              {panel.layanan_tanpa_peta.length > 0 && <> Layanan: {panel.layanan_tanpa_peta.join(', ')}.</>}
            </div>
          )}

          {panel.pesan_meago && (
            <div className="alert alertInfo" role="status">
              {panel.pesan_meago}: {panel.layanan.filter((l) => l.status === 'meago').map((l) => l.nama).join(', ')}.
            </div>
          )}
          {panel.pesan_msa_sow && <div className="alert alertWarning" role="status">{panel.pesan_msa_sow}.</div>}

          {/* Layanan yang perlu pilih paket manual (nama tidak cocok peta) */}
          {perluPilih.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table className="table">
                <thead><tr><th>Layanan</th><th>Status</th><th>Paket kontrak</th></tr></thead>
                <tbody>
                  {perluPilih.map((l) => (
                    <tr key={l.master_service_id}>
                      <td>{l.nama}</td>
                      <td>{LABEL_STATUS_LAYANAN[l.status] ?? l.status}</td>
                      <td>
                        {bisaTulis ? (
                          <select
                            aria-label={`Paket kontrak untuk ${l.nama}`}
                            disabled={menyimpan}
                            value={l.pilihan?.msa_sow ? '__msa' : (l.pilihan?.kode_paket ?? '')}
                            onChange={(e) => pilihPaket(l.master_service_id, e.target.value)}
                          >
                            <option value="">{l.kandidat.length > 0 ? '— ikuti peta —' : '— pilih paket —'}</option>
                            {panel.paket_tersedia.map((p) => (
                              <option key={p.kode_paket} value={p.kode_paket}>{p.kode_paket} · {p.nama_paket}</option>
                            ))}
                            <option value="__msa">MSA + SOW (KUNING, dibuat manual)</option>
                          </select>
                        ) : (l.pilihan?.msa_sow ? 'MSA + SOW' : (l.pilihan?.kode_paket ?? '—'))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Daftar draft */}
          {panel.draft.length === 0 ? (
            <p className="muted">Belum ada draft kontrak.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th><th>Varian · Paket</th><th>Status</th><th>Nomor SPK</th><th>Biaya Jasa</th><th>Versi</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {panel.draft.map((d) => (
                    <tr key={d.id}>
                      <td>{d.id}</td>
                      <td>
                        {labelVarian(d.varian)}
                        <div className="muted" style={{ fontSize: 12 }}>{d.kode_paket ?? 'paket belum dipilih'}</div>
                      </td>
                      <td>
                        <span className={kelasStatus(d.status)}>{d.status}</span>
                        {d.flag_kuning && <span className="badge badge-amber" style={{ marginLeft: 4 }}>KUNING</span>}
                      </td>
                      <td>{d.nomor_spk ?? '—'}</td>
                      <td>{d.nilai_biaya_jasa ? formatIDR(d.nilai_biaya_jasa) : '—'}</td>
                      <td>
                        {d.versi_aktif > 0 ? `v${d.versi_aktif}` : '—'}
                        {d.gagal_pesan && <div className="muted" style={{ fontSize: 12, color: 'var(--red, #b91c1c)' }}>Dokumen gagal dibuat — buka untuk Coba Lagi</div>}
                      </td>
                      <td><Link href={`/kontrak/${encodeURIComponent(d.id)}`}>Buka</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Kelengkapan per varian */}
          {panel.kelengkapan.length > 0 && panel.boleh_baca_data && (
            <ul style={{ fontSize: 13 }}>
              {panel.kelengkapan.map((k) => (
                <li key={k.varian}>
                  {labelVarian(k.varian)}{k.kode_paket ? ` (${k.kode_paket})` : k.kandidat.length > 1 ? ` (pilih: ${k.kandidat.join(' / ')})` : ''}:{' '}
                  {k.lengkap ? <strong>Data lengkap</strong> : <>belum lengkap — {k.kurang.join(', ')}</>}
                </li>
              ))}
            </ul>
          )}

          {panel.boleh_baca_data && (
            <div style={{ marginTop: 8 }}>
              <button type="button" className="btn btnSm btnSecondary" onClick={() => setBuka((b) => !b)}>
                {buka ? 'Tutup Data Kontrak' : bisaTulis ? 'Isi / Ubah Data Kontrak' : 'Lihat Data Kontrak'}
              </button>
            </div>
          )}

          {buka && panel.boleh_baca_data && (
            <form className="form" onSubmit={simpan} style={{ marginTop: 12 }}>
              <fieldset disabled={!bisaTulis || menyimpan} style={{ border: 0, padding: 0 }}>
                {bisaTulis && panel.saran && (
                  <p>
                    <button type="button" className="btn btnSm btnSecondary" onClick={isiDariSaran}>
                      Isi otomatis dari data prospek
                    </button>{' '}
                    <span className="muted" style={{ fontSize: 12 }}>
                      (hanya mengisi kolom yang masih kosong — periksa lagi sebelum simpan)
                    </span>
                  </p>
                )}

                <h3>Klien (Lembar Data B)</h3>
                <div className="formRow">
                  <Teks label="Nama klien sesuai dokumen legal *" v={form.nama_klien_legal} on={(v) => set('nama_klien_legal', v)} />
                  <div className="field">
                    <label htmlFor="kd-bentuk">Bentuk usaha *</label>
                    <select id="kd-bentuk" value={s(form.bentuk_usaha)} onChange={(e) => set('bentuk_usaha', e.target.value)}>
                      <option value="">— pilih —</option>
                      {BENTUK_USAHA.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                    </select>
                  </div>
                </div>
                <Teks label="Alamat lengkap *" v={form.alamat} on={(v) => set('alamat', v)} />
                {form.bentuk_usaha === 'perorangan' ? (
                  <div className="formRow">
                    <Teks label="Nama usaha *" v={form.nama_usaha} on={(v) => set('nama_usaha', v)} />
                    <Teks label="NIK *" v={form.nik} on={(v) => set('nik', v)} />
                  </div>
                ) : (
                  <div className="formRow">
                    <Teks label="NIB *" v={form.nib} on={(v) => set('nib', v)} />
                    <Teks label="NPWP *" v={form.npwp} on={(v) => set('npwp', v)} />
                    <Teks label="Nama usaha/merek (opsional)" v={form.nama_usaha} on={(v) => set('nama_usaha', v)} />
                  </div>
                )}
                <div className="formRow">
                  <Teks label="Diwakili oleh (nama) *" v={form.wakil_nama} on={(v) => set('wakil_nama', v)} />
                  <Teks label="Jabatan *" v={form.wakil_jabatan} on={(v) => set('wakil_jabatan', v)} />
                </div>

                <h3>Kanal resmi klien (Lembar Data D)</h3>
                <div className="formRow">
                  <Teks label="Surel resmi *" v={form.kanal_email} on={(v) => set('kanal_email', v)} />
                  <Teks label="WhatsApp resmi *" v={form.kanal_whatsapp} on={(v) => set('kanal_whatsapp', v)} />
                </div>
                <div className="formRow">
                  <Teks label="Narahubung (nama)" v={form.narahubung_nama} on={(v) => set('narahubung_nama', v)} />
                  <Teks label="Narahubung (jabatan)" v={form.narahubung_jabatan} on={(v) => set('narahubung_jabatan', v)} />
                </div>

                <h3>Pembayaran (Lembar Data C)</h3>
                <div className="field">
                  <label htmlFor="kd-skema">Skema bayar *</label>
                  <select id="kd-skema" value={s(form.skema_bayar)} onChange={(e) => set('skema_bayar', e.target.value)}>
                    <option value="">— pilih —</option>
                    <option value="lunas">{labelSkemaBayar('lunas')}</option>
                    <option value="termin">{labelSkemaBayar('termin')}</option>
                  </select>
                </div>
                {form.skema_bayar === 'termin' && (
                  <div>
                    {form.termin.map((t, i) => (
                      <div className="formRow" key={i}>
                        <Teks label={`Termin ${i + 1} — nominal (Rp)`} v={t.nominal} on={(v) => set('termin', form.termin.map((x, j) => (j === i ? { ...x, nominal: v } : x)))} />
                        <Teks label="atau persen (%)" v={t.persen} on={(v) => set('termin', form.termin.map((x, j) => (j === i ? { ...x, persen: v } : x)))} />
                        <div className="field">
                          <label>Jatuh tempo</label>
                          <input type="date" value={s(t.jatuh_tempo)} onChange={(e) => set('termin', form.termin.map((x, j) => (j === i ? { ...x, jatuh_tempo: e.target.value } : x)))} />
                        </div>
                        <button type="button" className="btn btnSm btnSecondary" onClick={() => set('termin', form.termin.filter((_, j) => j !== i))}>Hapus</button>
                      </div>
                    ))}
                    <button type="button" className="btn btnSm btnSecondary" onClick={() => set('termin', [...form.termin, { nominal: null, persen: null, jatuh_tempo: null }])}>
                      + Termin
                    </button>
                    <p className="muted" style={{ fontSize: 12 }}>Template standar: 2 termin (mis. 60% / 40%). Lebih dari 2 ditandai non-standar.</p>
                  </div>
                )}

                {berkomisi && (
                  <>
                    <h3>Komisi atas omzet (Lampiran 3)</h3>
                    <div className="formRow">
                      <div className="field">
                        <label htmlFor="kd-komisi">Skema komisi *</label>
                        <select id="kd-komisi" value={s(form.skema_komisi)} onChange={(e) => set('skema_komisi', e.target.value)}>
                          <option value="">— pilih —</option>
                          {SKEMA_KOMISI.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                        </select>
                      </div>
                      {form.skema_komisi !== 'tanpa_komisi' && form.skema_komisi !== '' && (
                        <Teks label="Persen komisi (%) *" v={form.komisi_persen} on={(v) => set('komisi_persen', v)} />
                      )}
                    </div>
                    {form.skema_komisi === 'skema2' && (
                      <div className="formRow">
                        <Teks label="Baseline (Rp, dari dasbor) *" v={form.baseline_nominal} on={(v) => set('baseline_nominal', v)} />
                        <Teks label="Periode Baseline" v={form.baseline_periode} on={(v) => set('baseline_periode', v)} />
                      </div>
                    )}
                    {form.skema_komisi === 'skema2' && panel.saran?.gmv_baseline_qualified && (
                      <p className="muted" style={{ fontSize: 12 }}>
                        Petunjuk: GMV baseline di Qualified Form {formatIDR(panel.saran.gmv_baseline_qualified)} — Baseline kontrak
                        wajib diambil dari dasbor, bukan dari angka ini.
                      </p>
                    )}
                  </>
                )}

                {adaBinding && (
                  <label style={{ display: 'block', marginTop: 8 }}>
                    <input type="checkbox" checked={!!form.tanpa_binding} onChange={(e) => set('tanpa_binding', e.target.checked)} />{' '}
                    Tanpa binding akun (Modul B tidak dipakai — penyimpangan KUNING, perlu persetujuan Director)
                  </label>
                )}
                {varianAda.has('2E') && (
                  <div className="field">
                    <label htmlFor="kd-durasi">Durasi paket KOL (hari)</label>
                    <select id="kd-durasi" value={form.durasi_paket_hari} onChange={(e) => set('durasi_paket_hari', e.target.value)}>
                      <option value="">— pilih —</option>
                      <option value="30">30 hari</option>
                      <option value="45">45 hari</option>
                      <option value="60">60 hari</option>
                    </select>
                  </div>
                )}
                <Teks label="Biaya pengelolaan dana talangan (%) — kosong = tidak ada" v={form.talangan_persen} on={(v) => set('talangan_persen', v)} />

                <h3>Penanda tangan MEA</h3>
                <label style={{ display: 'block' }}>
                  <input type="checkbox" checked={!!form.penanda_tangan_direksi} onChange={(e) => set('penanda_tangan_direksi', e.target.checked)} />{' '}
                  Ditandatangani Direksi (tanpa surat kuasa)
                </label>
                <div className="formRow">
                  <Teks label="Nama" v={form.penanda_tangan_nama} on={(v) => set('penanda_tangan_nama', v)} />
                  <Teks label="Jabatan" v={form.penanda_tangan_jabatan} on={(v) => set('penanda_tangan_jabatan', v)} />
                </div>
                {!form.penanda_tangan_direksi && (
                  <div className="formRow">
                    <Teks label="Nomor surat kuasa" v={form.surat_kuasa_nomor} on={(v) => set('surat_kuasa_nomor', v)} />
                    <div className="field">
                      <label>Tanggal surat kuasa</label>
                      <input type="date" value={s(form.surat_kuasa_tanggal)} onChange={(e) => set('surat_kuasa_tanggal', e.target.value)} />
                    </div>
                  </div>
                )}
                <div className="field">
                  <label>Tanggal tanda tangan (opsional)</label>
                  <input type="date" value={s(form.tanggal_ttd)} onChange={(e) => set('tanggal_ttd', e.target.value)} />
                </div>

                {bisaTulis && (
                  <button type="submit" className="btn btnPrimary" style={{ marginTop: 12 }}>
                    {menyimpan ? 'Menyimpan…' : 'Simpan Data Kontrak'}
                  </button>
                )}
              </fieldset>
            </form>
          )}
        </>
      )}
    </section>
  );
}

function Teks({ label, v, on }: { label: string; v: string | null | undefined; on: (v: string) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <input type="text" value={v ?? ''} onChange={(e) => on(e.target.value)} />
    </div>
  );
}
