/**
 * PDT — ekspor "Analitik toko" TikTok Shop / Tokopedia berbahasa INGGRIS
 * (`docs/decisions/2026-12-22-pdt-analitik-toko-inggris-dan-gerbang-mingguan.md`).
 *
 * KENAPA ADA. 12 dari 12 batch mingguan TikTok di produksi macet di `parsing`:
 * berkas "Analitik toko"-nya ber-header Inggris (`SKU orders`, `Visitors`,
 * `Gross revenue`), sementara berkas lain di ZIP yang SAMA berbahasa Indonesia.
 *
 * Nama kolom yang masuk `kolomDipanen` diterjemahkan lewat `PDT_KOLOM_ALIAS`
 * (Rule 9), seperti alias lain. Yang TIDAK bisa diwakili alias dikerjakan di
 * sini, SEBELUM `kanonkanHeaderAoa`:
 *   1. Blok harian dicari dari STRUKTUR (header yang baris berikutnya diawali
 *      tanggal), bukan dari teks penandanya, lalu diberi penanda `Data harian`
 *      + `Tanggal` yang dibaca `ekstrakBarisShopDaily*`.
 *   2. Tanggal ditulis ulang ke `DD/MM/YYYY`.
 *   3. Angka ber-pemisah ditulis ulang jadi number — `11,628,840` oleh
 *      `parsePdtAngka` (format Indonesia) akan terbaca 11,628.
 *
 * ⚠ Hanya NAMA KOLOM-nya yang terbukti dari produksi (`pdt_file.kolom_baru`
 * batch #102–#153). Bentuk tanggal dan angkanya BELUM pernah dilihat, jadi modul
 * ini menerima beberapa bentuk dan GAGAL BERNAMA (`hariTerbaca: 0`) bila tidak
 * satu pun cocok — tidak pernah menebak lalu diam.
 *
 * Berkas berbahasa Indonesia tidak pernah tersentuh (`inggris: false`, `aoa`
 * referensi yang sama).
 */
import { normHeaderLonggar } from './header';

const PENANDA_INGGRIS = ['sku orders', 'visitors', 'gross revenue', 'conversion rate'] as const;

/** Kolom yang dibaca ekstraktor harian tapi BUKAN anggota `kolomDipanen` modulnya — alias tidak boleh menunjuk ke sana. */
const KOLOM_DI_LUAR_ALIAS: Readonly<Record<string, string>> = {
  'items sold': 'Produk terjual',
  'product clicks': 'Klik produk',
};

export const PESAN_HARIAN_INGGRIS_TIDAK_TERBACA =
  '[baris data harian tidak terbaca di berkas Analitik toko berbahasa Inggris, ekspor ulang dalam bahasa Indonesia]';

const BULAN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const teks = (c: unknown): string => String(c ?? '').trim();
const terisi = (row: readonly unknown[] | undefined): boolean => (row ?? []).some((c) => teks(c) !== '');

function headerInggris(row: readonly unknown[] | undefined): boolean {
  if (!row) return false;
  const sel = new Set(row.map(normHeaderLonggar));
  return sel.has('gmv') && PENANDA_INGGRIS.filter((p) => sel.has(p)).length >= 2;
}

/** Hari sejak epoch, atau `null` bila bukan tanggal kalender yang sah. */
function hari(tahun: number, bulan: number, tgl: number): number | null {
  const d = new Date(Date.UTC(tahun, bulan - 1, tgl));
  if (d.getUTCFullYear() !== tahun || d.getUTCMonth() !== bulan - 1 || d.getUTCDate() !== tgl) return null;
  return d.getTime() / 86_400_000;
}

interface TanggalSel {
  /** Dibaca hari-bulan. */
  dmy: number | null;
  /** Dibaca bulan-hari; sama dengan `dmy` bila bentuknya tidak bermakna ganda (ISO, nama bulan). */
  mdy: number | null;
}

function bacaTanggal(c: unknown): TanggalSel | null {
  const s = teks(c);
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) return pasti(hari(Number(m[1]), Number(m[2]), Number(m[3])));
  m = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/i.exec(s);
  if (m) return pasti(hari(Number(m[3]), BULAN.indexOf(m[1].toLowerCase()) + 1, Number(m[2])));
  m = /^(\d{1,2}) ([a-z]{3})[a-z]*\.?,? (\d{4})$/i.exec(s);
  if (m) return pasti(hari(Number(m[3]), BULAN.indexOf(m[2].toLowerCase()) + 1, Number(m[1])));
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})$/.exec(s);
  if (!m) return null;
  const tahun = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const dmy = hari(tahun, Number(m[2]), Number(m[1]));
  const mdy = hari(tahun, Number(m[1]), Number(m[2]));
  return dmy == null && mdy == null ? null : { dmy, mdy };
}

const pasti = (h: number | null): TanggalSel | null => (h == null ? null : { dmy: h, mdy: h });

/**
 * `05/12/2026` bisa 5 Desember atau 12 Mei. Baris harian satu ekspor selalu
 * berurutan, jadi urutan yang benar adalah yang rentangnya paling rapat. Seri
 * dengan hasil berbeda (satu baris saja) ⇒ `null`: tidak ada dasar memilih.
 */
function pilihUrutan(sel: readonly TanggalSel[]): number[] | null {
  const calon = (['dmy', 'mdy'] as const)
    .map((k) => sel.map((t) => t[k]))
    .filter((t): t is number[] => t.every((h) => h != null))
    .map((t) => ({ t, rentang: Math.max(...t) - Math.min(...t) }))
    .sort((a, b) => a.rentang - b.rentang);
  if (calon.length === 0) return null;
  if (calon.length === 2 && calon[0].rentang === calon[1].rentang && calon[0].t.some((h, i) => h !== calon[1].t[i])) return null;
  return calon[0].t;
}

function formatId(h: number): string {
  const [y, m, d] = new Date(h * 86_400_000).toISOString().slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Sel angka ber-pemisah → number, menerima konvensi Inggris DAN Indonesia.
 * Pemisah TERAKHIR adalah desimal bila keduanya ada; satu jenis pemisah yang
 * membelah tepat per tiga digit adalah ribuan (`1,234`, `11.628.840`) — kecuali
 * persentase dan pecahan berawalan nol (`0.005`). Selain bentuk angka
 * (`-`, `N/A`, teks) dikembalikan apa adanya supaya `parsePdtAngka` tetap
 * menilainya NaN.
 */
export function angkaShopAnalyticsInggris(c: unknown): unknown {
  if (typeof c !== 'string') return c;
  const m = /^(\(?)(-?)(?:rp\.?|idr)?(-?)([\d.,]*\d)(%?)\)?$/i.exec(c.replace(/\s/g, ''));
  if (!m) return c;
  const persen = m[5] === '%';
  let s = m[4];
  const titik = s.lastIndexOf('.');
  const koma = s.lastIndexOf(',');
  if (titik !== -1 && koma !== -1) {
    const [ribuan, desimal] = titik > koma ? [',', '.'] : ['.', ','];
    s = s.split(ribuan).join('').replace(desimal, '.');
  } else if (titik !== -1 || koma !== -1) {
    const pecah = s.split(titik !== -1 ? '.' : ',');
    const perTiga = /^[1-9]\d{0,2}$/.test(pecah[0]) && pecah.slice(1).every((p) => p.length === 3);
    if (pecah.length > 2 || (perTiga && !persen)) s = pecah.join('');
    else s = pecah.join('.');
  }
  const f = Number(s);
  if (!Number.isFinite(f)) return c;
  const bertanda = m[1] === '(' || m[2] === '-' || m[3] === '-' ? -f : f;
  return persen ? bertanda / 100 : bertanda;
}

export interface PdtShopAnalyticsInggrisHasil {
  aoa: readonly (readonly unknown[])[];
  /** Berkas ini memang ekspor Inggris (header dikenali). */
  inggris: boolean;
  /** Jumlah baris harian yang tanggalnya terbaca. `0` pada berkas Inggris ⇒ pemanggil WAJIB menggagalkan berkas. */
  hariTerbaca: number;
}

export function terjemahkanShopAnalyticsInggris(aoa: readonly (readonly unknown[])[]): PdtShopAnalyticsInggrisHasil {
  if (!aoa.some(headerInggris)) return { aoa, inggris: false, hariTerbaca: 0 };

  const hasil: (readonly unknown[])[] = [];
  let hariTerbaca = 0;
  let i = 0;
  while (i < aoa.length) {
    const row = aoa[i];
    if (!headerInggris(row)) {
      hasil.push(row);
      i++;
      continue;
    }
    const header: unknown[] = row.map((c) => KOLOM_DI_LUAR_ALIAS[normHeaderLonggar(c)] ?? c);
    // Isi blok = baris terisi tepat di bawah header, sampai baris kosong/header berikutnya.
    let akhir = i + 1;
    while (akhir < aoa.length && terisi(aoa[akhir]) && !headerInggris(aoa[akhir])) akhir++;
    const isi = aoa.slice(i + 1, akhir);

    const iTanggal = (isi[0] ?? []).findIndex((c) => bacaTanggal(c) != null);
    const sel: TanggalSel[] = [];
    if (iTanggal !== -1) {
      for (const r of isi) {
        const t = bacaTanggal(r[iTanggal]);
        if (t == null) break; // catatan kaki / baris total sesudah hari terakhir
        sel.push(t);
      }
    }
    const tanggal = sel.length > 0 ? pilihUrutan(sel) : null;
    if (tanggal) {
      header[iTanggal] = 'Tanggal';
      hariTerbaca += tanggal.length;
      if (normHeaderLonggar(hasil[hasil.length - 1]?.[0]) !== 'data harian') hasil.push(['Data harian']);
    }
    hasil.push(header);
    isi.forEach((r, n) => hasil.push(r.map((c, k) => {
      if (tanggal && k === iTanggal) return n < tanggal.length ? formatId(tanggal[n]) : c;
      return angkaShopAnalyticsInggris(c);
    })));
    i = akhir;
  }
  return { aoa: hasil, inggris: true, hariTerbaca };
}
