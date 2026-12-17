'use client';

/**
 * M22 Brand Deck — formulir isian AM per kunci (tanpa JSON). Bentuk state dan
 * perakitan nilai ada di `lib/branddeck-isian.ts`; komponen ini hanya merender
 * kontrol dan meneruskan nilai ke `onSimpan`. Server tetap gerbang terakhir.
 */
import { useState } from 'react';
import {
  definisiForm,
  formDariNilai,
  nilaiDariForm,
  type FormIsian,
  type KonteksForm,
} from '@/lib/branddeck-isian';

export interface IsianFormProps {
  kunci: string;
  label: string;
  /** Nilai tersimpan terbaru untuk (kunci, channel) ini; undefined = belum pernah diisi. */
  nilaiTersimpan: unknown;
  ctx: KonteksForm;
  sibuk: boolean;
  onSimpan: (nilai: unknown) => void | Promise<void>;
}

const gayaTabel = { width: '100%' } as const;

export default function IsianForm({ kunci, label, nilaiTersimpan, ctx, sibuk, onSimpan }: IsianFormProps) {
  const awal = formDariNilai(kunci, nilaiTersimpan, ctx);
  const [form, setForm] = useState<FormIsian>(awal.form);
  const [galat, setGalat] = useState<string | null>(null);
  const def = definisiForm(kunci);

  function simpan() {
    const h = nilaiDariForm(kunci, form);
    if (!h.ok) {
      setGalat(h.pesan);
      return;
    }
    setGalat(null);
    void onSimpan(h.nilai);
  }

  return (
    <div className="stack" data-isian-form={kunci}>
      {awal.lama !== null && (
        <div className="alert alertWarning" role="status">
          <strong>Isian {label} yang tersimpan sebelumnya belum terbaca oleh deck.</strong> Isi ulang lewat formulir di
          bawah lalu simpan. Teks sebelumnya untuk rujukan:
          <pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{awal.lama}</pre>
        </div>
      )}

      {form.jenis === 'teks' && def.jenis === 'teks' && (
        <div className="field">
          <label htmlFor={`isian-${kunci}`}>{label}</label>
          <textarea id={`isian-${kunci}`} rows={3} value={form.teks} placeholder={def.contoh}
            onChange={(e) => setForm({ jenis: 'teks', teks: e.target.value })} />
        </div>
      )}

      {form.jenis === 'daftarTeks' && def.jenis === 'daftarTeks' && (
        <div className="stack">
          {form.item.map((x, i) => (
            <div className="row" key={i}>
              <input aria-label={`${def.labelItem} ${i + 1}`} value={x} placeholder={def.contoh} style={{ flex: 1 }}
                onChange={(e) => setForm({ jenis: 'daftarTeks', item: form.item.map((y, j) => (j === i ? e.target.value : y)) })} />
              <button type="button" className="btn btnGhost btnSm" disabled={form.item.length === 1}
                onClick={() => setForm({ jenis: 'daftarTeks', item: form.item.filter((_, j) => j !== i) })}>Hapus</button>
            </div>
          ))}
          <div>
            <button type="button" className="btn btnSecondary btnSm" onClick={() => setForm({ jenis: 'daftarTeks', item: [...form.item, ''] })}>
              + Tambah {def.labelItem}
            </button>
          </div>
        </div>
      )}

      {form.jenis === 'baris' && def.jenis === 'baris' && (
        <div className="stack">
          {form.baris.map((b, i) => (
            <fieldset key={i} className="card" style={{ padding: 12 }}>
              <legend className="muted">{def.labelBaris} {i + 1}</legend>
              <div className="grid2">
                {def.kolom.map((k) => (
                  <div className="field" key={k.kunci}>
                    <label htmlFor={`isian-${kunci}-${i}-${k.kunci}`}>{k.label}</label>
                    {k.tipe === 'teksPanjang' ? (
                      <textarea id={`isian-${kunci}-${i}-${k.kunci}`} rows={2} value={b[k.kunci] ?? ''} placeholder={k.contoh}
                        onChange={(e) => setForm({ jenis: 'baris', baris: form.baris.map((x, j) => (j === i ? { ...x, [k.kunci]: e.target.value } : x)) })} />
                    ) : (
                      <input id={`isian-${kunci}-${i}-${k.kunci}`} type={k.tipe === 'tanggal' ? 'date' : 'text'} value={b[k.kunci] ?? ''} placeholder={k.contoh}
                        onChange={(e) => setForm({ jenis: 'baris', baris: form.baris.map((x, j) => (j === i ? { ...x, [k.kunci]: e.target.value } : x)) })} />
                    )}
                  </div>
                ))}
              </div>
              <div>
                <button type="button" className="btn btnGhost btnSm" disabled={form.baris.length === 1}
                  onClick={() => setForm({ jenis: 'baris', baris: form.baris.filter((_, j) => j !== i) })}>Hapus baris</button>
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button type="button" className="btn btnSecondary btnSm" disabled={form.baris.length >= def.maks}
              onClick={() => setForm({ jenis: 'baris', baris: [...form.baris, Object.fromEntries(def.kolom.map((k) => [k.kunci, '']))] })}>
              + Tambah {def.labelBaris}
            </button>
            <span className="muted">Maksimal {def.maks} {def.labelBaris} (sesuai yang tampil di deck).</span>
          </div>
        </div>
      )}

      {form.jenis === 'posisi' && (
        <div className="stack">
          <div className="grid2">
            <div className="field">
              <label htmlFor="isian-posisi-tanggal">Tanggal panel</label>
              <input id="isian-posisi-tanggal" type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="isian-posisi-sumber">Sumber panel</label>
              <input id="isian-posisi-sumber" value={form.sumber} placeholder="Analitik Toko TikTok Shop › Peringkat kategori"
                onChange={(e) => setForm({ ...form, sumber: e.target.value })} />
            </div>
          </div>
          <table className="table" style={gayaTabel}>
            <thead><tr><th>Posisi</th><th>Nama toko</th><th /></tr></thead>
            <tbody>
              {form.peringkat.map((r, i) => (
                <tr key={i}>
                  <td style={{ width: 110 }}>
                    <input aria-label={`Posisi baris ${i + 1}`} type="number" min={1} step={1} value={r.posisi}
                      onChange={(e) => setForm({ ...form, peringkat: form.peringkat.map((x, j) => (j === i ? { ...x, posisi: e.target.value } : x)) })} />
                  </td>
                  <td>
                    <input aria-label={`Nama toko baris ${i + 1}`} value={r.toko} placeholder="Nama toko di panel"
                      onChange={(e) => setForm({ ...form, peringkat: form.peringkat.map((x, j) => (j === i ? { ...x, toko: e.target.value } : x)) })} />
                  </td>
                  <td>
                    <button type="button" className="btn btnGhost btnSm" disabled={form.peringkat.length === 1}
                      onClick={() => setForm({ ...form, peringkat: form.peringkat.filter((_, j) => j !== i) })}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <button type="button" className="btn btnSecondary btnSm" onClick={() => setForm({ ...form, peringkat: [...form.peringkat, { toko: '', posisi: '' }] })}>
              + Tambah peringkat
            </button>
          </div>
        </div>
      )}

      {form.jenis === 'kataKunci' && (
        <div className="stack">
          <p className="muted">Kata kunci diambil dari Strategi (B-5.4). Isi volume pencarian per bulan; baris tanpa volume tidak disimpan.</p>
          <table className="table" style={gayaTabel}>
            <thead><tr><th>Kata kunci</th><th>Volume per bulan</th><th /></tr></thead>
            <tbody>
              {form.baris.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input aria-label={`Kata kunci baris ${i + 1}`} value={r.keyword}
                      onChange={(e) => setForm({ jenis: 'kataKunci', baris: form.baris.map((x, j) => (j === i ? { ...x, keyword: e.target.value } : x)) })} />
                  </td>
                  <td style={{ width: 180 }}>
                    <input aria-label={`Volume baris ${i + 1}`} inputMode="numeric" value={r.volume} placeholder="25000"
                      onChange={(e) => setForm({ jenis: 'kataKunci', baris: form.baris.map((x, j) => (j === i ? { ...x, volume: e.target.value } : x)) })} />
                  </td>
                  <td>
                    <button type="button" className="btn btnGhost btnSm" disabled={form.baris.length === 1}
                      onClick={() => setForm({ jenis: 'kataKunci', baris: form.baris.filter((_, j) => j !== i) })}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <button type="button" className="btn btnSecondary btnSm" onClick={() => setForm({ jenis: 'kataKunci', baris: [...form.baris, { keyword: '', volume: '' }] })}>
              + Tambah kata kunci
            </button>
          </div>
        </div>
      )}

      {form.jenis === 'produk' && def.jenis === 'produk' && (() => {
        const pilihan = ctx.sku.filter((s) => s.channel === ctx.channel && (def.kolomId === 'sku_ids' || s.punya_id_platform));
        return (
          <div className="stack">
            {pilihan.length === 0 && (
              <div className="alert alertInfo">Belum ada data produk PDT untuk channel ini. Unggah data PDT dulu, lalu buka lagi halaman ini.</div>
            )}
            {form.baris.map((b, i) => (
              <fieldset key={i} className="card" style={{ padding: 12 }}>
                <legend className="muted">{def.labelBaris} {i + 1}</legend>
                <div className="field">
                  <label htmlFor={`isian-${kunci}-${i}-nama`}>Nama {def.labelBaris}</label>
                  <input id={`isian-${kunci}-${i}-nama`} value={b.nama} placeholder="Gamis basic"
                    onChange={(e) => setForm({ jenis: 'produk', baris: form.baris.map((x, j) => (j === i ? { ...x, nama: e.target.value } : x)) })} />
                </div>
                <div className="stack" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {pilihan.map((s) => (
                    <label key={s.id} className="row" style={{ gap: 8 }}>
                      <input type="checkbox" checked={b.ids.includes(s.id)}
                        onChange={(e) => setForm({
                          jenis: 'produk',
                          baris: form.baris.map((x, j) => (j === i
                            ? { ...x, ids: e.target.checked ? [...x.ids, s.id] : x.ids.filter((id) => id !== s.id) }
                            : x)),
                        })} />
                      <span>{s.nama}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <button type="button" className="btn btnGhost btnSm" disabled={form.baris.length === 1}
                    onClick={() => setForm({ jenis: 'produk', baris: form.baris.filter((_, j) => j !== i) })}>Hapus baris</button>
                </div>
              </fieldset>
            ))}
            <div>
              <button type="button" className="btn btnSecondary btnSm" disabled={def.maks !== null && form.baris.length >= def.maks}
                onClick={() => setForm({ jenis: 'produk', baris: [...form.baris, { nama: '', ids: [] }] })}>
                + Tambah {def.labelBaris}
              </button>
            </div>
          </div>
        );
      })()}

      {form.jenis === 'kewajiban' && (
        form.baris.length === 0 ? (
          <div className="alert alertInfo">
            Strategi aktif belum punya kewajiban klien yang perlu tanggal (Aset dari klien di A-14 atau ketergantungan di E-12 tanpa tanggal).
          </div>
        ) : (
          <table className="table" style={gayaTabel}>
            <thead><tr><th>Kewajiban klien</th><th>Dari Strategi</th><th>Tanggal</th></tr></thead>
            <tbody>
              {form.baris.map((b, i) => (
                <tr key={b.kunci}>
                  <td>{b.label}</td>
                  <td className="muted">{b.sumber === 'A-14' ? 'Aset dari klien (A-14)' : 'Ketergantungan klien (E-12)'}</td>
                  <td style={{ width: 190 }}>
                    <input aria-label={`Tanggal ${b.label}`} type="date" value={b.tanggal}
                      onChange={(e) => setForm({ jenis: 'kewajiban', baris: form.baris.map((x, j) => (j === i ? { ...x, tanggal: e.target.value } : x)) })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {galat && <div className="alert alertError">{galat}</div>}
      <div>
        <button type="button" className="btn btnPrimary" disabled={sibuk} onClick={simpan}>Simpan isian</button>
      </div>
    </div>
  );
}
