/**
 * M22 — pemeriksaan mutu QC-1..QC-17 (PRD §2.9).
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
import { tampilKeKlien } from './visibilitas';
import type { BrandDeckPayload, BrandDeckSlide, HasilQc, NarasiSlot, Nilai, QcHasil } from './types';

export const QC_IDS = Array.from({ length: 17 }, (_, i) => `QC-${i + 1}`);

/**
 * QC-17 (keputusan 2026-11-26 m22-isian-wajib) — isian AM yang TIDAK wajib.
 * Selain ini, setiap nilai `perlu_data` yang petunjuknya menunjuk panel Isian
 * (`dariMana` diawali "isian ") dan tampil ke klien menahan pengajuan. Isian
 * `wawasan_*` tidak perlu dicantumkan: opsional dan hanya masuk payload bila
 * diisi (tidak pernah `perlu_data`), lalu tampil di versi klien (B1).
 */
export const ISIAN_OPSIONAL_DARI_MANA: readonly string[] = ['isian listing grup', 'isian klaim tidak boleh'];
const RE_PENDORONG_KANAL = /^pohon\[\d+\]\.kanal\.[a-z_]+\.(pengunjungPerlu|pesananPerlu)$/;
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

  // QC-1 — pohon target konsisten per kanal (keputusan 2026-11-26 m22-pohon-tiktok-per-kanal).
  for (const s of slidesOf(payload, 'B2')) {
    const pohon = Array.isArray(s.data.pohon) ? (s.data.pohon as Record<string, unknown>[]) : null;
    if (!pohon) continue;
    const pend = ((s.data.targetStrategiPendorong as { pengunjung?: Record<string, Record<string, unknown>[]> } | undefined)?.pengunjung) ?? {};
    // Kanal ber-GMV bulan dasar terbesar: dari porsi kanal; satu kanal = kanal itu sendiri.
    const porsi = ((s.data.keterangan as Record<string, unknown> | undefined)?.porsiKanal as Record<string, Nilai> | undefined) ?? {};
    const kanalTerbesar = Object.entries(porsi).sort((a, b) => (angka(b[1]) ?? -1) - (angka(a[1]) ?? -1))[0]?.[0] ?? null;
    pohon.forEach((row, i) => {
      const t = angka(nilaiDi(row, 'target'));
      const f = `B2.${s.channel}.pohon[${i}]`;
      if (t === null) return; // target kosong ditangani QC-8/QC-15
      const kanal = (row.kanal as Record<string, Record<string, unknown>> | undefined) ?? {};
      const kode = Object.keys(kanal);
      let sigma = 0;
      for (const k of kode) {
        const fk = `${f}.kanal.${k}`;
        const tk = angka(nilaiDi(kanal[k], 'target'));
        if (tk !== null) sigma += tk;
        const pp = nilaiDi(kanal[k], 'pengunjungPerlu');
        const ps = nilaiDi(kanal[k], 'pesananPerlu');
        if (angka(pp) === null || angka(ps) === null) {
          const utama = kode.length === 1 || k === kanalTerbesar;
          tambah('QC-1', utama ? 'gagal' : 'peringatan', [fk],
            `target ${k} tanpa pengunjung atau pesanan yang dibutuhkan: ${(pp?.perluData ?? ps?.perluData)?.dariMana ?? 'unggah data toko kanal ini'}`);
          continue;
        }
        const kk = pp?.komponen ?? {};
        const perUnit = kk.gmvBaseline / kk.pendorongBaseline;
        if (tk === null || !(Math.abs((angka(pp) as number) * perUnit - tk) / tk <= tol + perUnit / tk)) {
          tambah('QC-1', 'gagal', [fk], `pengunjung yang dibutuhkan ${k} tidak menghasilkan targetnya`);
        }
        const bulan = nilaiDi(row, 'bulan')?.nilai;
        const ts = (pend[k] ?? []).find((x) => nilaiDi(x, 'bulan')?.nilai === bulan);
        const tv = ts ? angka(nilaiDi(ts, 'pengunjung')) : null;
        if (tv !== null && Math.abs(tv - (angka(pp) as number)) / (angka(pp) as number) > tol) {
          tambah('QC-1', 'gagal', [fk, `B2.${s.channel}.targetStrategiPendorong.pengunjung.${k}`],
            `target pengunjung ${tv} tidak sesuai pengunjung yang dibutuhkan ${angka(pp)}`);
        }
      }
      if (kode.length > 1 && Math.abs(sigma - t) / t > tol) {
        tambah('QC-1', 'gagal', [`${f}.target`], `jumlah target kanal ${sigma} tidak sama dengan target gabungan ${t}`);
      }
    });
  }

  // QC-2 — tanggal potong bulan berjalan seragam per channel (keputusan 2026-11-26 m22-tanggal-potong-seragam).
  for (const v of payload.meta.strukturVarian) {
    const [kunci, ch] = v.split(':');
    if (kunci === 'toko_belum_dipotong') {
      tambah('QC-2', 'gagal', [`meta.tanggalPotong.${ch}`], 'data toko bulan berjalan belum dipotong ke tanggal potong bersama channel ini');
    } else if (kunci === 'iklan_berjalan_tidak_dipakai' || kunci === 'affiliate_berjalan_tidak_dipakai') {
      const s = kunci.split('_')[0];
      tambah('QC-2', 'peringatan', [`meta.tanggalPotong.${ch}.${s}`],
        `data ${s} bulan berjalan mencakup tanggal lebih panjang dari data toko dan tidak bisa dipotong per tanggal; bulan berjalan ${s} tidak dipakai. Unggah export ${s} dengan rentang tanggal yang sama`);
    }
  }

  // QC-2, QC-6 (sumber), QC-8, QC-9 — satu kali jelajah.
  for (const s of payload.slides) {
    const pre = s.channel ? `${s.kode}.${s.channel}` : s.kode;
    const perluWajib: string[] = [];
    const perluLain: string[] = [];
    const isianKosong: string[] = [];
    const isianApa = new Set<string>();
    jelajahNilai(s.data, (n, path) => {
      const f = `${pre}.${path}`;
      const k = n.komponen ?? {};
      if (k.basisTotal === 1 && (k.parsialBaru === 1 || k.parsialLama === 1) && !(k.hariBaru > 0 && k.hariLama > 0)) {
        tambah('QC-2', 'gagal', [f], 'bulan berjalan dibandingkan dengan total bulan penuh tanpa rata-rata harian');
      }
      if (n.status !== 'perlu_data' && n.sumber.length === 0) tambah('QC-6', 'gagal', [f], 'nilai tanpa sumber');
      // Pendorong per kanal dinilai QC-1 (gagal untuk kanal terbesar, peringatan untuk lainnya).
      if (n.status === 'perlu_data' && !RE_PENDORONG_KANAL.test(path)) (s.wajib ? perluWajib : perluLain).push(f);
      const dari = n.perluData?.dariMana ?? '';
      if (n.status === 'perlu_data' && dari.startsWith('isian ') && !ISIAN_OPSIONAL_DARI_MANA.includes(dari)
        && tampilKeKlien(n.vis, payload.meta.visibilitasStrategi)) {
        isianKosong.push(f);
        isianApa.add(n.perluData?.apa ?? dari);
      }
      if ((n.satuan === 'persen' || n.satuan === 'rasio') && n.status !== 'perlu_data') {
        // Persen terisi hanya boleh: masukan manusia (Strategi, isian), konfigurasi, atau
        // angka yang PERSIS ditampilkan Laporan PDT (`ref` menunjuk field-nya, `#kpi.cvr`,
        // `#produk.cvr`) — keputusan 2026-11-26 m22-cvr-ikuti-laporan-pdt.
        const sah = n.sumber.some((x) => x.jenis === 'strategi' || x.jenis === 'isian' || x.jenis === 'konfig'
          || ((x.jenis === 'pdt_kiriman' || x.jenis === 'pdt_fakta') && x.ref.includes('#')));
        if (n.status === 'terisi' && !sah) {
          tambah('QC-9', 'gagal', [f], 'persentase platform yang tidak ditampilkan Laporan PDT masuk payload');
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
    if (isianKosong.length > 0) {
      tambah('QC-17', 'gagal', isianKosong, `isian AM belum diisi di slide ${pre}: ${[...isianApa].join('; ')}`);
    }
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
        tambah('QC-3', 'peringatan', [`B2.${s.channel}.iklan.${bulan}`],
          `penjualan iklan melebihi GMV ${s.channel} bulan ${bulan} pada tanggal potong yang sama — selisih definisi: pendapatan iklan dihitung platform iklan dengan atribusinya sendiri`);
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

  // Butir tanpa temuan dicatat `lolos` agar panel QC selalu menampilkan 17 butir.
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
