'use client';

/**
 * Dropdown klien dengan kotak cari. Pola sama dengan `EmployeePicker`: input
 * cari di atas `<select>` native, penyaringan murni di `lib/klien-picker`, dan
 * pemilik halaman yang memuat daftar serta memegang `value`.
 */

import { useMemo, useState } from 'react';
import { cariKlien, opsiKlienCari, type KlienCari } from '@/lib/klien-picker';

interface Props {
  id: string;
  clients: readonly KlienCari[];
  loading: boolean;
  /** `''` = belum ada yang dipilih. */
  value: string;
  onChange: (clientId: string) => void;
}

export default function KlienPicker({ id, clients, loading, value, onChange }: Props) {
  const [query, setQuery] = useState('');
  const opsi = useMemo(() => opsiKlienCari(value, clients, query, { loading }), [value, clients, query, loading]);

  return (
    <div className="field" style={{ minWidth: 280 }}>
      <label htmlFor={id}>Klien</label>
      <input
        id={`${id}-search`}
        type="search"
        placeholder="Cari klien — nama toko, PIC, atau ID"
        aria-label="Cari klien"
        value={query}
        disabled={loading || clients.length === 0}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          // Enter hanya memilih kalau hasilnya tidak ambigu.
          const cocok = cariKlien(clients, query);
          if (cocok.length === 1 && cocok[0].id !== value) onChange(cocok[0].id);
        }}
      />
      <select id={id} className="input" value={value} disabled={loading} onChange={(e) => onChange(e.target.value)}>
        {opsi.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
