/**
 * M22 — pembentuk `Nilai` (§3.2) dan penjelajah daun.
 *
 * Invariant ditegakkan di SATU tempat: `perlu_data` ⇔ `nilai === null` ⇔
 * `perluData` terisi. Turunan yang hasilnya null (pembagi nol, masukan kosong)
 * otomatis menjadi `perlu_data` dengan petunjuk dari pemanggil — mesin tidak
 * pernah menulis nol karangan.
 */
import type { Nilai, PeriodeNilai, Satuan, Sumber, Tanda, Vis } from './types';

export interface OpsiNilai {
  periode?: PeriodeNilai | null;
  vis?: Vis;
}

export interface PerluData { apa: string; dariMana: string }

function dasar(nilai: number | string | null, satuan: Satuan, status: Nilai['status'], sumber: Sumber[], o: OpsiNilai): Nilai {
  return { nilai, satuan, status, sumber: sumber.map((s) => ({ ...s })), periode: o.periode ?? null, vis: o.vis ?? 'klien' };
}

export function perlu(satuan: Satuan, pd: PerluData, sumber: Sumber[] = [], o: OpsiNilai = {}): Nilai {
  return { ...dasar(null, satuan, 'perlu_data', sumber, o), perluData: { ...pd } };
}

/** Nilai dibaca apa adanya. Kosong → `perlu_data`. */
export function terisi(nilai: number | string | null | undefined, satuan: Satuan, sumber: Sumber[], pd: PerluData, o: OpsiNilai = {}): Nilai {
  if (nilai === null || nilai === undefined || (typeof nilai === 'string' && nilai.trim() === '') || (typeof nilai === 'number' && !Number.isFinite(nilai))) {
    return perlu(satuan, pd, sumber, o);
  }
  return dasar(nilai, satuan, 'terisi', sumber, o);
}

/** Nilai rumus. Null → `perlu_data`. */
export function turunan(nilai: number | null, satuan: Satuan, komponen: Record<string, number | null>, sumber: Sumber[], pd: PerluData, o: OpsiNilai = {}): Nilai {
  if (nilai === null || !Number.isFinite(nilai)) return perlu(satuan, pd, sumber, o);
  const k: Record<string, number> = {};
  for (const [kk, v] of Object.entries(komponen)) if (typeof v === 'number' && Number.isFinite(v)) k[kk] = v;
  return { ...dasar(nilai, satuan, 'turunan', sumber, o), komponen: k };
}

/** Usulan mesin/AM. Kosong → `perlu_data`. */
export function usulan(nilai: number | string | null | undefined, satuan: Satuan, sumber: Sumber[], pd: PerluData, o: OpsiNilai = {}, komponen?: Record<string, number>): Nilai {
  const n = terisi(nilai, satuan, sumber, pd, o);
  if (n.status === 'perlu_data') return n;
  const out: Nilai = { ...n, status: 'usulan' };
  if (komponen) out.komponen = { ...komponen };
  return out;
}

export function teks(nilai: string | null | undefined, sumber: Sumber[], pd: PerluData, o: OpsiNilai = {}): Nilai {
  return terisi(nilai, 'teks', sumber, pd, o);
}

export function konstanta(nilai: string): Nilai {
  return dasar(nilai, 'teks', 'terisi', [{ jenis: 'konfig', ref: 'konstanta' }], {});
}

export function isNilai(x: unknown): x is Nilai {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  return 'nilai' in o && 'satuan' in o && 'status' in o && 'sumber' in o && 'vis' in o;
}

/** Jelajahi setiap daun `Nilai` dengan path bergaya `a.b[0].c`. */
export function jelajahNilai(data: unknown, fn: (n: Nilai, path: string) => void, path = ''): void {
  if (isNilai(data)) {
    fn(data, path);
    return;
  }
  if (Array.isArray(data)) {
    data.forEach((x, i) => jelajahNilai(x, fn, `${path}[${i}]`));
    return;
  }
  if (data !== null && typeof data === 'object') {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      jelajahNilai(v, fn, path === '' ? k : `${path}.${k}`);
    }
  }
}

/** §3.1 — satu tanda per Nilai berstatus usulan/perlu_data. */
export function kumpulkanTanda(data: Record<string, unknown>): Tanda[] {
  const out: Tanda[] = [];
  jelajahNilai(data, (n, path) => {
    if (n.status === 'perlu_data') {
      out.push({ path, status: 'perlu_data', pesan: `Perlu data: ${n.perluData?.apa ?? ''}`.trim() });
    } else if (n.status === 'usulan') {
      out.push({ path, status: 'usulan', pesan: 'usulan, belum dikunci bersama klien' });
    }
  });
  return out;
}

/** Gabungkan vis beberapa sumber: internal menang; overlay Strategi digabung `+`. */
export function visGabung(...vis: Vis[]): Vis {
  if (vis.includes('internal')) return 'internal';
  const ids = new Set<string>();
  for (const v of vis) {
    if (v.startsWith('strategi:')) for (const id of v.slice('strategi:'.length).split('+')) if (id) ids.add(id);
  }
  return ids.size === 0 ? 'klien' : (`strategi:${[...ids].sort().join('+')}` as Vis);
}
