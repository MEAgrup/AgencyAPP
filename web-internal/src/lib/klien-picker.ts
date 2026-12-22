// Aturan sisi-klien untuk kotak cari dropdown klien (`KlienPicker`). Murni —
// tanpa fetch — supaya bisa diuji tanpa merender apa pun (pola `employee-picker`).

import { opsiKlienPdt } from '@/lib/pdt-deeplink';

/** Baris klien seminimal yang pencarian butuhkan. */
export interface KlienCari {
  id: string;
  toko: string;
  nama_pic: string;
}

/**
 * Klien yang cocok dengan `query`: SEMUA kata harus ada di nama toko, nama PIC,
 * atau ID — urutan kata bebas. Query kosong = semua klien.
 */
export function cariKlien<T extends KlienCari>(list: readonly T[], query: string): T[] {
  const kata = query.toLowerCase().split(/\s+/).filter((k) => k !== '');
  return list.filter((c) => {
    const teks = `${c.toko} ${c.nama_pic} ${c.id}`.toLowerCase();
    return kata.every((k) => teks.includes(k));
  });
}

/**
 * Opsi dropdown setelah disaring. Klien yang SEDANG dipilih selalu ikut walau
 * tidak cocok: kalau opsinya hilang, `<select>` diam-diam menampilkan opsi lain
 * sementara laporan yang tampil masih milik klien lama. Baris pertama memuat
 * hasil pencarian, jadi "tidak ketemu" terbaca tanpa membuka dropdown.
 */
export function opsiKlienCari(
  value: string,
  list: readonly KlienCari[],
  query: string,
  opts: { loading: boolean },
): { value: string; label: string }[] {
  const cocok = cariKlien(list, query);
  const idCocok = new Set(cocok.map((c) => c.id));
  const opsi = opsiKlienPdt(value, list, opts).filter(
    (o) => o.value === '' || o.value === value || idCocok.has(o.value),
  );
  if (opts.loading || query.trim() === '') return opsi;
  const judul = cocok.length === 0 ? 'Tidak ada klien yang cocok' : `— pilih klien (${cocok.length} cocok) —`;
  return opsi.map((o) => (o.value === '' ? { ...o, label: judul } : o));
}
