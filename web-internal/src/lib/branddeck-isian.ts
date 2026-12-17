/**
 * M22 Brand Deck — formulir isian AM (tanpa JSON). Setiap kunci isian punya
 * formulir biasa: teks, daftar, baris berkolom, atau pilihan. Modul ini memegang
 * bentuk STATE formulir, pengisian awal dari nilai tersimpan, dan perakitan
 * nilai yang dikirim ke API. Bentuk nilai = bentuk kanonik mesin
 * (`packages/core/src/branddeck/isian.ts`); server tetap gerbang terakhir
 * (keputusan `docs/decisions/2026-12-17-brand-deck-isian-form-biasa.md`).
 *
 * Murni (tanpa React) supaya bisa diuji vitest.
 */
import type { BrandDeckKataKunci, BrandDeckKewajibanTanggal, BrandDeckSkuPilihan } from './branddeck';

export type TipeKolom = 'teks' | 'teksPanjang' | 'tanggal';
export interface KolomBaris { kunci: string; label: string; tipe: TipeKolom; contoh?: string }

export type DefinisiForm =
  | { jenis: 'teks'; contoh: string }
  | { jenis: 'daftarTeks'; labelItem: string; contoh: string }
  | { jenis: 'baris'; kolom: KolomBaris[]; maks: number; labelBaris: string }
  | { jenis: 'posisi' }
  | { jenis: 'kataKunci' }
  | { jenis: 'produk'; kolomId: 'sku_ids' | 'platform_product_ids'; maks: number | null; labelBaris: string }
  | { jenis: 'kewajiban' };

export const DEFINISI_FORM: Readonly<Record<string, DefinisiForm>> = {
  persona: {
    jenis: 'baris', maks: 2, labelBaris: 'kelompok pembeli',
    kolom: [
      { kunci: 'kelompok', label: 'Kelompok', tipe: 'teks', contoh: 'Muslimah muda' },
      { kunci: 'usia', label: 'Usia', tipe: 'teks', contoh: '20–28 tahun' },
      { kunci: 'kota', label: 'Kota', tipe: 'teks', contoh: 'Makassar, Surabaya' },
      { kunci: 'pemicu', label: 'Pemicu beli', tipe: 'teksPanjang', contoh: 'Ingin tampil syar’i tapi tetap stylish untuk pesta' },
    ],
  },
  kutipan_ulasan: {
    jenis: 'baris', maks: 3, labelBaris: 'kutipan',
    kolom: [
      { kunci: 'teks', label: 'Teks ulasan', tipe: 'teksPanjang', contoh: 'Bahannya adem, tidak menerawang' },
      { kunci: 'produk', label: 'Produk', tipe: 'teks', contoh: 'Gamis seri A' },
      { kunci: 'sumber', label: 'Sumber', tipe: 'teks', contoh: 'Ulasan TikTok Shop' },
    ],
  },
  langkah_berikutnya: {
    jenis: 'baris', maks: 3, labelBaris: 'langkah',
    kolom: [
      { kunci: 'langkah', label: 'Langkah', tipe: 'teks', contoh: 'Finalisasi strategi bersama klien' },
      { kunci: 'tanggal', label: 'Tanggal', tipe: 'tanggal' },
    ],
  },
  tindakan_b6: {
    jenis: 'baris', maks: 3, labelBaris: 'tindakan',
    kolom: [
      { kunci: 'aksi', label: 'Tindakan', tipe: 'teks', contoh: 'Buat 50 konten klip live' },
      { kunci: 'pic', label: 'PIC', tipe: 'teks', contoh: 'Creative' },
      { kunci: 'tanggal', label: 'Tanggal', tipe: 'tanggal' },
    ],
  },
  pesan_utama: { jenis: 'teks', contoh: 'Busana Muslimah yang nyaman, stylish, dan elegan.' },
  wawasan_penjualan_iklan: { jenis: 'teks', contoh: 'Penjualan dari iklan Shopee menyumbang sekitar 90% GMV bulan lalu.' },
  wawasan_affiliate: { jenis: 'teks', contoh: 'Penjualan Live & Video Affiliate naik dua kali lipat sejak Oktober.' },
  klaim_boleh: { jenis: 'daftarTeks', labelItem: 'klaim', contoh: 'Bahan tidak menerawang' },
  klaim_tidak_boleh: { jenis: 'daftarTeks', labelItem: 'klaim', contoh: 'Menyembuhkan penyakit' },
  posisi_gmv_kategori: { jenis: 'posisi' },
  volume_kata_kunci: { jenis: 'kataKunci' },
  lini_produk: { jenis: 'produk', kolomId: 'sku_ids', maks: 2, labelBaris: 'lini produk' },
  listing_grup: { jenis: 'produk', kolomId: 'platform_product_ids', maks: null, labelBaris: 'grup listing' },
  tanggal_kewajiban: { jenis: 'kewajiban' },
};

export interface BarisKewajiban { kunci: string; label: string; sumber: string; tanggal: string }
export interface BarisProduk { nama: string; ids: string[] }

export type FormIsian =
  | { jenis: 'teks'; teks: string }
  | { jenis: 'daftarTeks'; item: string[] }
  | { jenis: 'baris'; baris: Record<string, string>[] }
  | { jenis: 'posisi'; tanggal: string; sumber: string; peringkat: { toko: string; posisi: string }[] }
  | { jenis: 'kataKunci'; baris: { keyword: string; volume: string }[] }
  | { jenis: 'produk'; baris: BarisProduk[] }
  | { jenis: 'kewajiban'; baris: BarisKewajiban[] };

/** Data pendukung formulir dari detail deck. */
export interface KonteksForm {
  channel: 'shopee' | 'tiktok' | null;
  kewajiban: BrandDeckKewajibanTanggal[];
  kataKunci: BrandDeckKataKunci[];
  sku: BrandDeckSkuPilihan[];
}

const obj = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
const teks = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : '');
const RE_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

export function definisiForm(kunci: string): DefinisiForm {
  return DEFINISI_FORM[kunci] ?? { jenis: 'teks', contoh: '' };
}

function barisKosong(def: DefinisiForm & { jenis: 'baris' }): Record<string, string> {
  return Object.fromEntries(def.kolom.map((k) => [k.kunci, '']));
}

/** Formulir kosong untuk satu kunci (satu baris awal agar langsung bisa diketik). */
export function formKosong(kunci: string, ctx: KonteksForm): FormIsian {
  const def = definisiForm(kunci);
  switch (def.jenis) {
    case 'teks': return { jenis: 'teks', teks: '' };
    case 'daftarTeks': return { jenis: 'daftarTeks', item: [''] };
    case 'baris': return { jenis: 'baris', baris: [barisKosong(def)] };
    case 'posisi': return { jenis: 'posisi', tanggal: '', sumber: '', peringkat: [{ toko: '', posisi: '' }] };
    case 'kataKunci': {
      const kk = ctx.kataKunci.filter((k) => k.channel === ctx.channel).map((k) => ({ keyword: k.keyword, volume: '' }));
      return { jenis: 'kataKunci', baris: kk.length > 0 ? kk : [{ keyword: '', volume: '' }] };
    }
    case 'produk': return { jenis: 'produk', baris: [{ nama: '', ids: [] }] };
    case 'kewajiban':
      return { jenis: 'kewajiban', baris: ctx.kewajiban.map((k) => ({ kunci: k.kunci, label: k.label, sumber: k.sumber, tanggal: '' })) };
  }
}

/** Teks tampil untuk nilai lama yang tidak berbentuk formulir. */
export function teksNilaiLama(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Formulir terisi dari nilai tersimpan. `lama` terisi bila nilai tersimpan ada
 * tetapi bentuknya tidak bisa dibaca formulir (mis. teks bebas) — layar
 * menampilkannya sebagai rujukan dan AM menyimpan ulang lewat formulir.
 */
export function formDariNilai(kunci: string, nilai: unknown, ctx: KonteksForm): { form: FormIsian; lama: string | null } {
  const kosong = formKosong(kunci, ctx);
  if (nilai === undefined || nilai === null) return { form: kosong, lama: null };
  const def = definisiForm(kunci);
  const gagal = { form: kosong, lama: teksNilaiLama(nilai) };
  switch (def.jenis) {
    case 'teks':
      return typeof nilai === 'string' ? { form: { jenis: 'teks', teks: nilai }, lama: null } : gagal;
    case 'daftarTeks':
      return Array.isArray(nilai) && nilai.every((x) => typeof x === 'string') && nilai.length > 0
        ? { form: { jenis: 'daftarTeks', item: nilai as string[] }, lama: null } : gagal;
    case 'baris': {
      if (!Array.isArray(nilai) || nilai.length === 0 || !nilai.every((x) => obj(x))) return gagal;
      return { form: { jenis: 'baris', baris: nilai.map((x) => Object.fromEntries(def.kolom.map((k) => [k.kunci, teks((x as Record<string, unknown>)[k.kunci])]))) }, lama: null };
    }
    case 'posisi': {
      const o = obj(nilai);
      if (!o || !Array.isArray(o.peringkat)) return gagal;
      const peringkat = o.peringkat.map((r) => ({ toko: teks(obj(r)?.toko), posisi: teks(obj(r)?.posisi) }));
      return { form: { jenis: 'posisi', tanggal: teks(o.tanggal), sumber: teks(o.sumber), peringkat: peringkat.length > 0 ? peringkat : [{ toko: '', posisi: '' }] }, lama: null };
    }
    case 'kataKunci': {
      if (!Array.isArray(nilai) || !nilai.every((x) => obj(x))) return gagal;
      const tersimpan = nilai.map((x) => ({ keyword: teks((x as Record<string, unknown>).keyword), volume: teks((x as Record<string, unknown>).volume) }));
      // Kata kunci Strategi yang belum punya volume ikut ditampilkan sebagai baris kosong.
      const ada = new Set(tersimpan.map((b) => b.keyword.trim().toLowerCase()));
      const tambahan = kosong.jenis === 'kataKunci' ? kosong.baris.filter((b) => b.keyword !== '' && !ada.has(b.keyword.trim().toLowerCase())) : [];
      return { form: { jenis: 'kataKunci', baris: [...tersimpan, ...tambahan] }, lama: null };
    }
    case 'produk': {
      if (!Array.isArray(nilai) || !nilai.every((x) => obj(x))) return gagal;
      return {
        form: { jenis: 'produk', baris: nilai.map((x) => {
          const o = x as Record<string, unknown>;
          const ids = Array.isArray(o[def.kolomId]) ? (o[def.kolomId] as unknown[]).filter((i): i is string => typeof i === 'string') : [];
          return { nama: teks(o.nama), ids };
        }) },
        lama: null,
      };
    }
    case 'kewajiban': {
      if (!Array.isArray(nilai) || !nilai.every((x) => obj(x))) return gagal;
      const tgl = new Map<string, string>();
      for (const x of nilai) {
        const o = x as Record<string, unknown>;
        const k = typeof o.kunci === 'string' ? o.kunci : o.ketergantungan_id != null ? `e12:${String(o.ketergantungan_id)}` : '';
        if (k !== '' && typeof o.tanggal === 'string') tgl.set(k, o.tanggal);
      }
      if (kosong.jenis !== 'kewajiban') return gagal;
      return { form: { jenis: 'kewajiban', baris: kosong.baris.map((b) => ({ ...b, tanggal: tgl.get(b.kunci) ?? '' })) }, lama: null };
    }
  }
}

export type HasilForm = { ok: true; nilai: unknown } | { ok: false; pesan: string };

const kosongSemua = (o: Record<string, string>): boolean => Object.values(o).every((v) => v.trim() === '');

/**
 * Nilai yang dikirim ke API dari formulir. Baris kosong dibuang; kolom wajib
 * diperiksa di sini supaya AM langsung tahu, server memeriksa ulang.
 */
export function nilaiDariForm(kunci: string, form: FormIsian): HasilForm {
  const def = definisiForm(kunci);
  switch (form.jenis) {
    case 'teks': {
      const t = form.teks.trim();
      return t === '' ? { ok: false, pesan: 'Teks wajib diisi.' } : { ok: true, nilai: t };
    }
    case 'daftarTeks': {
      const item = form.item.map((x) => x.trim()).filter((x) => x !== '');
      return item.length === 0 ? { ok: false, pesan: 'Isi minimal satu baris.' } : { ok: true, nilai: item };
    }
    case 'baris': {
      if (def.jenis !== 'baris') return { ok: false, pesan: 'Formulir tidak dikenal.' };
      const rows = form.baris.filter((b) => !kosongSemua(b));
      if (rows.length === 0) return { ok: false, pesan: 'Isi minimal satu baris.' };
      if (rows.length > def.maks) return { ok: false, pesan: `Maksimal ${def.maks} baris.` };
      for (const [i, r] of rows.entries()) {
        for (const k of def.kolom) {
          const v = (r[k.kunci] ?? '').trim();
          if (v === '') return { ok: false, pesan: `Baris ${i + 1}: kolom ${k.label} wajib diisi.` };
          if (k.tipe === 'tanggal' && !RE_TANGGAL.test(v)) return { ok: false, pesan: `Baris ${i + 1}: kolom ${k.label} harus tanggal.` };
        }
      }
      return { ok: true, nilai: rows.map((r) => Object.fromEntries(def.kolom.map((k) => [k.kunci, (r[k.kunci] ?? '').trim()]))) };
    }
    case 'posisi': {
      if (!RE_TANGGAL.test(form.tanggal)) return { ok: false, pesan: 'Tanggal panel wajib diisi.' };
      if (form.sumber.trim() === '') return { ok: false, pesan: 'Sumber panel wajib diisi.' };
      const rows = form.peringkat.filter((r) => r.toko.trim() !== '' || r.posisi.trim() !== '');
      if (rows.length === 0) return { ok: false, pesan: 'Isi minimal satu baris peringkat.' };
      const peringkat: { toko: string; posisi: number }[] = [];
      for (const [i, r] of rows.entries()) {
        const p = Number(r.posisi);
        if (r.toko.trim() === '') return { ok: false, pesan: `Baris ${i + 1}: nama toko wajib diisi.` };
        if (!Number.isInteger(p) || p < 1) return { ok: false, pesan: `Baris ${i + 1}: posisi harus angka bulat mulai 1.` };
        peringkat.push({ toko: r.toko.trim(), posisi: p });
      }
      return { ok: true, nilai: { tanggal: form.tanggal, sumber: form.sumber.trim(), peringkat } };
    }
    case 'kataKunci': {
      const rows = form.baris.filter((r) => r.volume.trim() !== '');
      if (rows.length === 0) return { ok: false, pesan: 'Isi volume minimal satu kata kunci.' };
      const out: { keyword: string; volume: number }[] = [];
      for (const [i, r] of rows.entries()) {
        const v = Number(r.volume.replace(/[.,\s]/g, ''));
        if (r.keyword.trim() === '') return { ok: false, pesan: `Baris ${i + 1}: kata kunci wajib diisi.` };
        if (!Number.isFinite(v) || v < 0) return { ok: false, pesan: `Baris ${i + 1}: volume harus angka.` };
        out.push({ keyword: r.keyword.trim(), volume: v });
      }
      return { ok: true, nilai: out };
    }
    case 'produk': {
      if (def.jenis !== 'produk') return { ok: false, pesan: 'Formulir tidak dikenal.' };
      const rows = form.baris.filter((r) => r.nama.trim() !== '' || r.ids.length > 0);
      if (rows.length === 0) return { ok: false, pesan: 'Isi minimal satu baris.' };
      if (def.maks !== null && rows.length > def.maks) return { ok: false, pesan: `Maksimal ${def.maks} baris.` };
      for (const [i, r] of rows.entries()) {
        if (r.nama.trim() === '') return { ok: false, pesan: `Baris ${i + 1}: nama wajib diisi.` };
        if (r.ids.length === 0) return { ok: false, pesan: `Baris ${i + 1}: centang minimal satu produk.` };
      }
      return { ok: true, nilai: rows.map((r) => ({ nama: r.nama.trim(), [def.kolomId]: [...new Set(r.ids)] })) };
    }
    case 'kewajiban': {
      if (form.baris.length === 0) return { ok: false, pesan: 'Strategi belum punya kewajiban klien yang perlu tanggal.' };
      const rows = form.baris.filter((b) => b.tanggal !== '');
      if (rows.length === 0) return { ok: false, pesan: 'Isi minimal satu tanggal.' };
      return { ok: true, nilai: rows.map((b) => ({ kunci: b.kunci, tanggal: b.tanggal })) };
    }
  }
}

/** Nilai tersimpan sudah berbentuk formulir (bukan teks lama)? Dipakai status "terisi" di daftar isian wajib. */
export function nilaiBerbentukForm(kunci: string, nilai: unknown, ctx: KonteksForm): boolean {
  if (nilai === undefined || nilai === null) return false;
  if (formDariNilai(kunci, nilai, ctx).lama !== null) return false;
  return nilaiDariForm(kunci, formDariNilai(kunci, nilai, ctx).form).ok;
}

/** Ringkasan satu isian untuk tabel riwayat — kalimat biasa, bukan JSON. */
export function ringkasIsian(kunci: string, nilai: unknown, ctx: KonteksForm): string[] {
  const { form, lama } = formDariNilai(kunci, nilai, ctx);
  if (lama !== null) return [`(format lama) ${lama}`];
  const def = definisiForm(kunci);
  switch (form.jenis) {
    case 'teks': return [form.teks];
    case 'daftarTeks': return form.item.map((x) => `• ${x}`);
    case 'baris':
      return def.jenis === 'baris' ? form.baris.map((b) => def.kolom.map((k) => `${k.label}: ${b[k.kunci] ?? ''}`).join(' · ')) : [];
    case 'posisi': return [`Tanggal: ${form.tanggal} · Sumber: ${form.sumber}`, ...form.peringkat.map((r) => `#${r.posisi} ${r.toko}`)];
    case 'kataKunci': return form.baris.filter((r) => r.volume !== '').map((r) => `${r.keyword}: ${r.volume}`);
    case 'produk': {
      const nama = new Map(ctx.sku.map((s) => [s.id, s.nama]));
      return form.baris.map((r) => `${r.nama}: ${r.ids.map((i) => nama.get(i) ?? i).join(', ')}`);
    }
    case 'kewajiban': {
      if (!Array.isArray(nilai)) return [];
      const label = new Map(ctx.kewajiban.map((k) => [k.kunci, k.label]));
      return nilai.map((x) => {
        const o = obj(x) ?? {};
        const k = typeof o.kunci === 'string' ? o.kunci : '';
        return `${label.get(k) ?? 'Kewajiban yang sudah tidak ada di Strategi'}: ${teks(o.tanggal)}`;
      });
    }
  }
}
