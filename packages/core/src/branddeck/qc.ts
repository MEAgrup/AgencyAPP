/**
 * M22 — pemeriksaan mutu QC-1..QC-16 (PRD §2.9).
 *
 * Dijalankan saat merakit (hasilnya dibekukan di `payload.qc`) dan dijalankan
 * ULANG saat mengajukan atas payload beku + revisi narasi terbaru. Semua butir
 * dihitung dari payload, kecuali QC-10 (status batch PDT) yang tidak tersimpan
 * di payload: hasil QC-10 saat rakit dibawa apa adanya oleh `jalankanUlangQc`.
 */
import { jelajahNilai } from './nilai';
import { periksaAngkaNarasi, SLOT_TESIS } from './narasi';
import { hitungUlang } from './rumus';
import { BATAS_AKTIVITAS_B4, CATATAN_ROAS_TANPA_MARGIN } from './slide-channel';
import type { BrandDeckPayload, BrandDeckSlide, HasilQc, NarasiSlot, Nilai, QcHasil } from './types';

export const QC_IDS = Array.from({ length: 16 }, (_, i) => `QC-${i + 1}`);
const SLIDE_BERTANGGAL_POTONG = ['A2', 'A3', 'B1', 'B2', 'B5', 'B6'];

const angka = (n: Nilai | null | undefined): number | null => (n && typeof n.nilai === 'number' ? n.nilai : null);

function nilaiDi(data: unknown, ...path: (string | number)[]): Nilai | null {
  let x: unknown = data;
  for (const p of path) {
    if (x === null || typeof x !== 'object') return null;
    x = (x as Record<string | number, unknown>)[p];
  }
  return x !== null && typeof x === 'object' && 'nilai' in (x as object) ? (x as Nilai) : null;
}

function slidesOf(p: BrandDeckPayload, kode: string): BrandDeckSlide[] {
  return p.slides.filter((s) => s.kode === kode);
}

export interface OpsiQc {
  toleransi: number;
  /** Hasil QC-10 (dihitung dari input saat rakit). */
  qc10: QcHasil[];
}

export function jalankanQc(payload: BrandDeckPayload, narasi: NarasiSlot, opsi: OpsiQc): QcHasil[] {
  const out: QcHasil[] = [];
  const tambah = (id: string, hasil: HasilQc, field: string[], pesan: string): void => {
    out.push({ id, hasil, field, pesan });
  };
  const tol = opsi.toleransi;

  // QC-1 — pohon target konsisten dan sesuai target pendorong Strategi.
  for (const s of slidesOf(payload, 'B2')) {
    const pohon = Array.isArray(s.data.pohon) ? (s.data.pohon as Record<string, unknown>[]) : null;
    if (!pohon) continue;
    const pend = (s.data.targetStrategiPendorong as { pengunjung?: Record<string, unknown>[] } | undefined)?.pengunjung ?? [];
    pohon.forEach((row, i) => {
      const t = angka(nilaiDi(row, 'target'));
      const pp = nilaiDi(row, 'pengunjungPerlu');
      const ps = nilaiDi(row, 'pesananPerlu');
      const f = `B2.${s.channel}.pohon[${i}]`;
      if (t === null) return; // target kosong ditangani QC-8/QC-15
      if (angka(pp) === null || angka(ps) === null) {
        tambah('QC-1', 'gagal', [f], 'target tanpa pengunjung atau pesanan yang dibutuhkan');
        return;
      }
      const k = pp?.komponen ?? {};
      const perUnit = k.gmvBaseline / k.pendorongBaseline;
      if (!(Math.abs((angka(pp) as number) * perUnit - t) / t <= tol + perUnit / t)) {
        tambah('QC-1', 'gagal', [f], 'pengunjung yang dibutuhkan tidak menghasilkan target');
      }
      const bulan = nilaiDi(row, 'bulan')?.nilai;
      const ts = pend.find((x) => nilaiDi(x, 'bulan')?.nilai === bulan);
      const tv = ts ? angka(nilaiDi(ts, 'pengunjung')) : null;
      if (tv !== null && Math.abs(tv - (angka(pp) as number)) / (angka(pp) as number) > tol) {
        tambah('QC-1', 'gagal', [f, `B2.${s.channel}.targetStrategiPendorong`],
          `target pengunjung ${tv} tidak sesuai pengunjung yang dibutuhkan ${angka(pp)}`);
      }
    });
  }

  // QC-2, QC-6 (sumber), QC-8, QC-9 — satu kali jelajah.
  for (const s of payload.slides) {
    const pre = s.channel ? `${s.kode}.${s.channel}` : s.kode;
    const perluWajib: string[] = [];
    const perluLain: string[] = [];
    jelajahNilai(s.data, (n, path) => {
      const f = `${pre}.${path}`;
      const k = n.komponen ?? {};
      if (k.basisTotal === 1 && (k.parsialBaru === 1 || k.parsialLama === 1) && !(k.hariBaru > 0 && k.hariLama > 0)) {
        tambah('QC-2', 'gagal', [f], 'bulan berjalan dibandingkan dengan total bulan penuh tanpa rata-rata harian');
      }
      if (n.status !== 'perlu_data' && n.sumber.length === 0) tambah('QC-6', 'gagal', [f], 'nilai tanpa sumber');
      if (n.status === 'perlu_data') (s.wajib ? perluWajib : perluLain).push(f);
      if ((n.satuan === 'persen' || n.satuan === 'rasio') && n.status !== 'perlu_data') {
        // Persen masukan manusia (margin Strategi, isian) dan konfigurasi bukan persentase platform.
        const dariKlien = n.sumber.some((x) => x.jenis === 'strategi' || x.jenis === 'isian' || x.jenis === 'konfig');
        if (n.status === 'terisi' && !dariKlien) {
          tambah('QC-9', 'gagal', [f], 'persentase platform masuk payload');
        } else if (n.status !== 'terisi') {
          const r = hitungUlang(k);
          const v = n.nilai as number;
          if (r === undefined || r === null || Math.abs(r - v) > 1e-9 * Math.max(1, Math.abs(v))) {
            tambah('QC-9', 'gagal', [f], 'persentase tidak dapat dihitung ulang dari komponen');
          }
        }
      }
    });
    if (perluWajib.length > 0) tambah('QC-8', 'gagal', perluWajib, `data kosong di slide wajib ${pre}`);
    if (perluLain.length > 0) tambah('QC-8', 'peringatan', perluLain, `data kosong di slide ${pre}`);
    if (SLIDE_BERTANGGAL_POTONG.includes(s.kode) && !('tanggalPotong' in s.data)) {
      tambah('QC-6', 'gagal', [`${pre}.tanggalPotong`], 'tabel tanpa tanggal potong');
    }
  }

  // QC-3 — penjualan iklan > GMV kanal yang sama (TikTok: GMV TikTok Shop saja).
  for (const s of slidesOf(payload, 'B2')) {
    const iklan = s.data.iklan as Record<string, Record<string, unknown>> | undefined;
    const b1 = payload.slides.find((x) => x.kode === 'B1' && x.channel === s.channel);
    if (!iklan || !b1) continue;
    for (const [bulan, row] of Object.entries(iklan)) {
      const p = angka(nilaiDi(row, s.channel === 'shopee' ? 'penjualan' : 'pendapatanKotor'));
      const g = angka(nilaiDi(b1.data, 'tabel', bulan, 'gmv'));
      if (p !== null && g !== null && p > g) {
        tambah('QC-3', 'peringatan', [`B2.${s.channel}.iklan.${bulan}`], `penjualan iklan melebihi GMV ${s.channel} bulan ${bulan}`);
      }
    }
  }

  // QC-4 — kuota C1 = B4 rutinitas bulanan.
  const c1 = slidesOf(payload, 'C1')[0];
  if (c1) {
    const kuota = (c1.data.kuotaMea as Record<string, Record<string, Nilai>>) ?? {};
    for (const b4 of slidesOf(payload, 'B4')) {
      const r = (b4.data.rutinitasBulanan as Record<string, Nilai>) ?? {};
      const q = kuota[b4.channel as string] ?? {};
      for (const key of new Set([...Object.keys(r), ...Object.keys(q)])) {
        if (r[key]?.nilai !== q[key]?.nilai) {
          tambah('QC-4', 'gagal', [`C1.kuotaMea.${b4.channel}.${key}`, `B4.${b4.channel}.rutinitasBulanan.${key}`], 'kuota C1 berbeda dengan timeline');
        }
      }
    }
  }

  // QC-5 — sasaran ROAS tanpa margin.
  for (const s of slidesOf(payload, 'B5')) {
    const c = Array.isArray(s.data.catatanTarget) ? (s.data.catatanTarget as Nilai[]) : [];
    if (c.some((x) => x.nilai === CATATAN_ROAS_TANPA_MARGIN)) {
      tambah('QC-5', 'peringatan', [`B5.${s.channel}.papan`], 'sasaran ROAS tanpa margin');
    }
  }

  // QC-7 — konfirmasi stok.
  for (const s of slidesOf(payload, 'A3')) {
    const pk = Array.isArray(s.data.perluKonfirmasi) ? (s.data.perluKonfirmasi as Record<string, unknown>[]) : [];
    pk.forEach((x, i) => tambah('QC-7', 'peringatan', [`A3.perluKonfirmasi[${i}]`], `konfirmasi stok ${String(nilaiDi(x, 'nama')?.nilai ?? '')}`));
  }

  // QC-10 — dibawa dari rakit.
  out.push(...opsi.qc10.map((q) => ({ ...q, field: [...q.field] })));

  // QC-11 — angka di narasi.
  for (const [slot, tok] of Object.entries(periksaAngkaNarasi(payload, narasi))) {
    tambah('QC-11', 'gagal', [slot], `angka di narasi tidak ada di data deck: ${tok.join(', ')}`);
  }

  // QC-12 — tesis lebih dari 12 kata.
  const tesis = narasi[SLOT_TESIS] ?? '';
  if (tesis.trim().split(/\s+/).filter(Boolean).length > 12) tambah('QC-12', 'peringatan', [SLOT_TESIS], 'tesis lebih dari 12 kata');

  // QC-13 — aktivitas B4 terpotong.
  for (const s of slidesOf(payload, 'B4')) {
    const m = Array.isArray(s.data.minggu) ? (s.data.minggu as Record<string, unknown>[]) : [];
    m.forEach((w, i) => {
      const a = nilaiDi(w, 'aktivitas')?.nilai;
      if (typeof a === 'string' && a.length === BATAS_AKTIVITAS_B4 + 1 && a.endsWith('…')) {
        tambah('QC-13', 'peringatan', [`B4.${s.channel}.minggu[${i}].aktivitas`], 'aktivitas terpotong 40 karakter');
      }
    });
  }

  // QC-14 — Strategi Aktif.
  if (payload.meta.strategi.status !== 'Aktif') tambah('QC-14', 'gagal', ['meta.strategi.status'], `Strategi berstatus ${payload.meta.strategi.status}`);

  // QC-15 — target usulan.
  for (const s of slidesOf(payload, 'B2')) {
    const pohon = Array.isArray(s.data.pohon) ? (s.data.pohon as Record<string, unknown>[]) : [];
    pohon.forEach((row, i) => {
      if (nilaiDi(row, 'target')?.status === 'usulan') tambah('QC-15', 'gagal', [`B2.${s.channel}.pohon[${i}].target`], 'target GMV belum ada di Strategi');
    });
  }

  // QC-16 — kiriman penuh tanpa channel lengkap dan tanpa asumsi.
  if (payload.meta.kirimanJenis === 'penuh' && payload.meta.mode === 'brand_baru') {
    const adaAsumsi = slidesOf(payload, 'B2').some((s) => Array.isArray(s.data.asumsi) && (s.data.asumsi as Nilai[]).some((a) => a.status !== 'perlu_data'));
    if (!adaAsumsi) tambah('QC-16', 'gagal', ['B2.asumsi'], 'tidak ada channel berdata dan tidak ada asumsi target');
  }

  // Butir tanpa temuan dicatat `lolos` agar panel QC selalu menampilkan 16 butir.
  for (const id of QC_IDS) if (!out.some((q) => q.id === id)) out.push({ id, hasil: 'lolos', field: [], pesan: '' });
  return out.sort((a, b) => Number(a.id.slice(3)) - Number(b.id.slice(3)));
}

/** Jalankan ulang saat mengajukan: payload beku + narasi terbaru, QC-10 dari hasil rakit. */
export function jalankanUlangQc(payload: BrandDeckPayload, narasi: NarasiSlot, toleransi: number): QcHasil[] {
  return jalankanQc(payload, narasi, { toleransi, qc10: payload.qc.filter((q) => q.id === 'QC-10' && q.hasil !== 'lolos') });
}

export function jumlahGagal(qc: QcHasil[]): number {
  return qc.filter((q) => q.hasil === 'gagal').length;
}
