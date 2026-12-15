'use client';

/**
 * HrisEmployeePicker — replaces the Nama + Email inputs of "Tambah karyawan"
 * (Modul 3, keputusan 2026-12-15). The employee is picked from Jarvis's ACTIVE
 * HRIS list, searched by name, with department/division shown so people with
 * similar names are not mixed up. People who already have a CDPS account are
 * listed but disabled. Only the Jarvis id goes to the server, which re-reads
 * the person from HRIS.
 */
import { useMemo, useState } from 'react';
import type { HrisEmployee } from '@/lib/admin-employees';

export default function HrisEmployeePicker({
  options,
  value,
  onChange,
  disabled,
}: {
  options: HrisEmployee[];
  value: HrisEmployee | null;
  onChange: (picked: HrisEmployee | null) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length
      ? options.filter((o) => words.every((w) => o.name.toLowerCase().includes(w)))
      : options;
    return list.slice(0, 50);
  }, [options, query]);

  if (value) {
    return (
      <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span>
          <strong>{value.name}</strong>{' '}
          <span className="muted">
            · {value.department ?? '—'} / {value.division ?? '—'} · {value.email}
          </span>
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onChange(null);
            setOpen(true);
          }}
        >
          Ganti
        </button>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative' }}>
      <input
        className="input"
        type="search"
        autoComplete="off"
        placeholder="Ketik nama karyawan…"
        value={query}
        disabled={disabled}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && !disabled && (
        <div
          role="listbox"
          className="card"
          style={{
            position: 'absolute', zIndex: 20, left: 0, right: 0, marginTop: 4, padding: 0,
            maxHeight: 280, overflowY: 'auto',
          }}
        >
          {matches.length === 0 && <div className="muted" style={{ padding: '8px 10px' }}>Tidak ada nama yang cocok.</div>}
          {matches.map((o) => (
            <button
              key={o.jarvis_id}
              type="button"
              role="option"
              aria-selected={false}
              disabled={o.taken}
              onClick={() => {
                onChange(o);
                setOpen(false);
              }}
              style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px',
                background: 'none', border: 'none', borderBottom: '1px solid var(--border, #eee)',
                cursor: o.taken ? 'not-allowed' : 'pointer', opacity: o.taken ? 0.5 : 1,
                color: 'inherit', font: 'inherit',
              }}
            >
              <strong>{o.name}</strong>
              {o.taken && <span className="pill" style={{ marginLeft: 6 }}>sudah punya akun</span>}
              <span className="muted" style={{ display: 'block', fontSize: 12 }}>
                {o.department ?? '—'} / {o.division ?? '—'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
