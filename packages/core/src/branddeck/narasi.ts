/**
 * M22 — slot narasi (PRD §3.3), revisi 0 bertulisan mesin (§2.8, §4), dan
 * pemeriksa angka di narasi (QC-11, OA-4).
 *
 * Aturan angka: setiap literal angka di narasi wajib cocok dengan nilai payload
 * yang BOLEH TAMPIL KE KLIEN (sudah diformat), tanggal di payload, atau angka di
 * teks klien yang sudah ada di payload. Narasi dikirim ke klien apa adanya, jadi
 * angka yang hanya ada di nilai internal (margin, floor, anggaran yang tidak
 * dibagikan) ikut ditolak — itu kebocoran, bukan sekadar angka karangan.
 */
import { jelajahNilai } from './nilai';
import {
  angka,
  kanonis,
  perubahanPersen,
  persen,
  rasio,
  rupiahPendek,
  tokenAngka,
  variasiFormat,
  variasiTanggal,
  hitunganPendek,
} from './format';
import { MSG_NARASI_PANJANG, MSG_NARASI_SLOT } from './pesan';
import { tampilKeKlien } from './visibilitas';
import { CATATAN_ROAS_TANPA_MARGIN, CATATAN_TARGET, PEMBAGIAN_PORSI } from './slide-channel';
import { LABEL_KANAL, type Kanal } from './pohon';
import { CATATAN_USULAN_C1 } from './slide-kesepakatan';
import { JUDUL_TEMUAN, type JenisTemuan } from './slide-analisis';
import { LABEL_CHANNEL, type BrandDeckPayload, type BrandDeckSlide, type Channel, type NarasiSlot, type Nilai } from './types';

export const BATAS_SLOT = 280;
export const BATAS_SLOT_TESIS = 120;
export const SLOT_TESIS = 'T.arah';

/** §3.3 — nama slot milik satu slide. */
export function slotSlide(s: BrandDeckSlide): string[] {
  const ch = s.channel;
  switch (s.kode) {
    case 'A1':
      return ['A1.temuan1.kalimat', 'A1.temuan2.kalimat', 'A1.temuan3.kalimat', 'A1.prioritas.catatan'];
    case 'A2':
      return ['A2.ringkasan'];
    case 'A3':
      return ['A3.temuan', 'A3.perluKonfirmasi'];
    case 'A4':
      return ['A4.catatan'];
    case 'A5':
      return ['A5.kelompok1.kalimat', 'A5.kelompok2.kalimat'];
    case 'A6': {
      const hambatan = Object.keys((s.data.hambatan as Record<string, unknown>) ?? {}).map((c) => `A6.hambatan.${c}.judul`);
      const n = Array.isArray(s.data.peluang) ? s.data.peluang.length : 0;
      return [...hambatan, ...Array.from({ length: n }, (_, i) => `A6.peluang${i + 1}.dampakTeks`), 'A6.tidakDikerjakan'];
    }
    case 'T':
      return ['T.arah', 'T.bukti'];
    case 'B1':
      return [`B1.${ch}.temuan1`, `B1.${ch}.temuan2`, `B1.${ch}.temuan3`, `B1.${ch}.arahPrioritas`];
    case 'B2':
      return [`B2.${ch}.catatanPenyebab`, `B2.${ch}.keteranganSkenario`];
    case 'B3':
      return [`B3.${ch}.fase1.nama`, `B3.${ch}.fase2.nama`, `B3.${ch}.fase3.nama`, `B3.${ch}.prinsipEksekusi`];
    case 'B5':
      return [`B5.${ch}.catatanTarget`];
    case 'B6':
      return [`B6.${ch}.catatanLaju`];
    case 'C1':
      return ['C1.catatan'];
    case 'C2':
      return ['C2.penutup'];
    default:
      return [];
  }
}

export function batasSlot(slot: string): number {
  return slot === SLOT_TESIS ? BATAS_SLOT_TESIS : BATAS_SLOT;
}

function potong(t: string, batas: number): string {
  return t.length <= batas ? t : `${t.slice(0, batas - 1).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// Format nilai sesuai satuan (sama dengan penyaji)
// ---------------------------------------------------------------------------

export function formatNilai(n: Nilai): string | null {
  if (typeof n.nilai !== 'number') return typeof n.nilai === 'string' ? n.nilai : null;
  switch (n.satuan) {
    case 'rupiah':
      return rupiahPendek(n.nilai);
    case 'persen':
      return n.komponen && 'baru' in n.komponen ? perubahanPersen(n.nilai) : persen(n.nilai);
    case 'rasio':
      return rasio(n.nilai);
    case 'hitungan':
    case 'hari':
      return hitunganPendek(n.nilai);
    default:
      return angka(n.nilai, 0);
  }
}

export const LABEL_HAMBATAN: Readonly<Record<string, string>> = {
  trafik: 'trafik',
  konversi: 'konversi',
  aov: 'nilai per pesanan',
  efisiensi_iklan: 'efisiensi iklan',
  creator: 'jumlah creator aktif',
  repeat_order: 'pembelian ulang',
  margin: 'margin',
  operasional: 'operasional',
  konten: 'konten',
  harga: 'harga',
  listing: 'listing produk',
};

// ---------------------------------------------------------------------------
// Revisi 0
// ---------------------------------------------------------------------------

/** Ambil Nilai di path data slide; null bila tidak ada. */
function ambilNilai(data: unknown, ...path: (string | number)[]): Nilai | null {
  let x: unknown = data;
  for (const p of path) {
    if (x === null || typeof x !== 'object') return null;
    x = (x as Record<string | number, unknown>)[p];
  }
  return x !== null && typeof x === 'object' && 'nilai' in (x as object) ? (x as Nilai) : null;
}

/**
 * Narasi revisi 0 (`sumber='mesin'`). Setiap angka diformat dari nilai payload
 * yang boleh tampil ke klien, sehingga revisi 0 selalu lolos QC-11.
 */
export function narasiRevisi0(payload: BrandDeckPayload, temuanJenis: JenisTemuan[] = []): NarasiSlot {
  const overlay = payload.meta.visibilitasStrategi;
  const fk = (n: Nilai | null): string | null => (n && n.status !== 'perlu_data' && tampilKeKlien(n.vis, overlay) ? formatNilai(n) : null);
  const out: NarasiSlot = {};
  const set = (slot: string, t: string): void => {
    out[slot] = potong(t, batasSlot(slot));
  };
  const label = (c: Channel | null): string => (c ? LABEL_CHANNEL[c] : '');

  for (const s of payload.slides) {
    const d = s.data;
    const ch = s.channel;
    switch (s.kode) {
      case 'A1': {
        const temuan = Array.isArray(d.temuan) ? (d.temuan as Record<string, unknown>[]) : [];
        for (let i = 0; i < 3; i++) {
          const t = temuan[i];
          const a = t ? fk(ambilNilai(t, 'angka')) : null;
          const jenis = temuanJenis[i];
          const nama = t ? String(ambilNilai(t, 'channel')?.nilai ?? '') : '';
          let kalimat = '';
          if (a !== null && jenis) {
            kalimat = {
              ketergantungan: `${nama} menyumbang ${a} GMV bulan dasar; ketergantungan ini menjadi risiko bila satu channel terganggu.`,
              creator: `Jumlah creator yang menghasilkan penjualan di ${nama} berubah ${a} dibanding awal periode.`,
              gmv_harian: `Rata-rata GMV per hari ${nama} bulan ini berubah ${a} dibanding bulan dasar.`,
              video_harian: `GMV video per hari di ${nama} berubah ${a} dibanding bulan dasar.`,
              roas: `ROAS iklan ${nama} bulan ini berubah ${a} dibanding rata-rata tiga bulan.`,
            }[jenis];
          } else if (t && jenis) {
            kalimat = `${JUDUL_TEMUAN[jenis]}.`;
          }
          set(`A1.temuan${i + 1}.kalimat`, kalimat);
        }
        set('A1.prioritas.catatan', 'Prioritas di bawah mengikuti urutan fase kerja siklus ini.');
        break;
      }
      case 'A2': {
        const porsi = (d.porsiChannel as Record<string, Nilai>) ?? {};
        const terbesar = Object.entries(porsi).filter(([, n]) => typeof n.nilai === 'number').sort((a, b) => (b[1].nilai as number) - (a[1].nilai as number))[0];
        const f = terbesar ? fk(terbesar[1]) : null;
        set('A2.ringkasan', terbesar && f ? `${LABEL_CHANNEL[terbesar[0] as Channel]} menyumbang ${f} GMV bulan dasar.` : '');
        break;
      }
      case 'A3': {
        const pg = fk(ambilNilai(d, 'temuan', 'porsiGmvPahlawan'));
        const pb = fk(ambilNilai(d, 'temuan', 'porsiBiayaIklanPahlawan'));
        const bagian = [pg ? `SKU utama menyumbang ${pg} GMV` : null, pb ? `menyerap ${pb} biaya iklan` : null].filter(Boolean);
        set('A3.temuan', bagian.length > 0 ? `${bagian.join(' dan ')}.` : '');
        const pk = Array.isArray(d.perluKonfirmasi) ? (d.perluKonfirmasi as Record<string, unknown>[]) : [];
        const nama = pk.map((x) => ambilNilai(x, 'nama')?.nilai).filter((x): x is string => typeof x === 'string');
        set('A3.perluKonfirmasi', nama.length > 0 ? `Mohon konfirmasi stok: ${nama.join(', ')}.` : '');
        break;
      }
      case 'A4':
        set('A4.catatan', 'Posisi kompetitor di bawah dipakai untuk menentukan pesan dan harga.');
        break;
      case 'A5': {
        const kel = Array.isArray(d.kelompokPembeli) ? (d.kelompokPembeli as Record<string, unknown>[]) : [];
        for (let i = 0; i < 2; i++) {
          const k = kel[i];
          const nama = k ? ambilNilai(k, 'nama')?.nilai : null;
          const p = k ? fk(ambilNilai(k, 'porsiGmv')) : null;
          // Deck lama belum punya 'kelompok' (nama = lini produk atau kelompok): tetap tampil sebagai satu kalimat.
          const lama = k !== undefined && ambilNilai(k, 'kelompok') === null;
          set(`A5.kelompok${i + 1}.kalimat`, typeof nama === 'string' ? (p ? `${nama} menyumbang ${p} GMV bulan dasar.` : lama ? `${nama}.` : '') : '');
        }
        break;
      }
      case 'A6': {
        const h = (d.hambatan as Record<string, Record<string, unknown>>) ?? {};
        for (const [c, v] of Object.entries(h)) {
          const j = ambilNilai(v, 'jenis');
          const lbl = typeof j?.nilai === 'string' ? LABEL_HAMBATAN[j.nilai] ?? j.nilai : null;
          set(`A6.hambatan.${c}.judul`, lbl && tampilKeKlien(j?.vis ?? 'internal', overlay) ? `Hambatan utama ${LABEL_CHANNEL[c as Channel]}: ${lbl}.` : '');
        }
        const pel = Array.isArray(d.peluang) ? (d.peluang as Record<string, unknown>[]) : [];
        pel.forEach((p, i) => set(`A6.peluang${i + 1}.dampakTeks`, ambilNilai(p, 'dampak') ? '' : 'diisi setelah uji'));
        set('A6.tidakDikerjakan', 'Butir di bawah sengaja tidak dikerjakan pada siklus ini agar fokus tetap terjaga.');
        break;
      }
      case 'T': {
        const arah = ambilNilai(d, 'arah');
        set('T.arah', typeof arah?.nilai === 'string' && tampilKeKlien(arah.vis, overlay) ? arah.nilai : '');
        const roasJalan = fk(ambilNilai(d, 'bukti', 'roasBerjalan'));
        const biaya = fk(ambilNilai(d, 'bukti', 'biayaDitahan'));
        const ef = [0, 1, 2].map((i) => fk(ambilNilai(d, 'bukti', 'efisiensi', i)));
        // Keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1: biaya ditahan = realisasi
        // iklan, efisiensi ikut D-2. D-2 tidak dibagikan → tidak ada kalimat bukti.
        const bukti = roasJalan && biaya && ef.every((x) => x !== null)
          ? `Bila GMV mencapai target dengan biaya iklan sekitar ${biaya} per bulan, ROAS bergerak dari ${roasJalan} ke ${ef[0]}, ${ef[1]}, dan ${ef[2]}.`
          : '';
        set('T.bukti', bukti);
        break;
      }
      case 'B1': {
        const gb = fk(ambilNilai(d, 'kartu', 'gmvBaseline'));
        const ph = fk(ambilNilai(d, 'kartu', 'perubahanGmvHarian'));
        const am = fk(ambilNilai(d, 'kartu', 'angkaMasalah'));
        set(`B1.${ch}.temuan1`, gb ? `GMV bulan dasar ${label(ch)} ${gb}.` : '');
        set(`B1.${ch}.temuan2`, ph ? `Rata-rata GMV per hari bulan ini berubah ${ph} dibanding bulan dasar.` : '');
        set(`B1.${ch}.temuan3`, am ? `Angka hambatan utama: ${am}.` : '');
        set(`B1.${ch}.arahPrioritas`, 'Prioritas channel ini mengikuti hambatan utama di halaman diagnosa.');
        break;
      }
      case 'B2': {
        const cpc = fk(ambilNilai(d, 'kandidatPenyebab', 'perubahanCpc'));
        const bt = fk(ambilNilai(d, 'kandidatPenyebab', 'biayaBilaEfisiensiTetap'));
        const pb = fk(ambilNilai(d, 'kandidatPenyebab', 'porsiBiayaIklanPahlawan'));
        const bagian = [
          cpc ? `Biaya per klik berubah ${cpc} sejak awal periode` : null,
          pb ? `SKU utama menyerap ${pb} biaya iklan` : null,
          bt ? `bila efisiensi iklan tetap, biaya iklan bulan pertama sekitar ${bt}` : null,
        ].filter(Boolean);
        set(`B2.${ch}.catatanPenyebab`, bagian.length > 0 ? `${bagian.join('; ')}.` : '');
        const g = fk(ambilNilai(d, 'keterangan', 'pertumbuhanDasar'));
        const pembagian = ambilNilai(d, 'keterangan', 'pembagianTarget');
        const porsi = (d.keterangan as { porsiKanal?: Record<string, Nilai> } | undefined)?.porsiKanal ?? {};
        const porsiTeks = pembagian?.nilai === PEMBAGIAN_PORSI
          ? Object.entries(porsi).map(([k, n]) => { const f = fk(n); return f ? `${LABEL_KANAL[k as Kanal] ?? k} ${f}` : null; }).filter(Boolean).join(', ')
          : '';
        const kanalTeks = typeof pembagian?.nilai === 'string'
          ? ` ${pembagian.nilai}${porsiTeks ? ` (${porsiTeks})` : ''} Pengunjung dan pesanan yang dibutuhkan dihitung per kanal dari GMV per pengunjung dan per pesanan kanal itu sendiri pada bulan dasar.`
          : ' Pengunjung dan pesanan yang dibutuhkan dihitung dari GMV per pengunjung dan per pesanan bulan dasar.';
        set(`B2.${ch}.keteranganSkenario`, Array.isArray(d.pohon)
          ? `Dasar = proyeksi bulan ini${g ? ` dengan pertumbuhan ${g} per bulan` : ''}. Target adalah sasaran yang disepakati.${kanalTeks}`
          : 'Channel ini baru dibuka; target peluncuran mengikuti asumsi di bawah.');
        break;
      }
      case 'B3': {
        const fase = Array.isArray(d.fase) ? (d.fase as Record<string, unknown>[]) : [];
        for (let i = 0; i < 3; i++) {
          const n = fase[i] ? ambilNilai(fase[i], 'nama') : null;
          set(`B3.${ch}.fase${i + 1}.nama`, typeof n?.nilai === 'string' && tampilKeKlien(n.vis, overlay) ? n.nilai : '');
        }
        const pe = ambilNilai(d, 'prinsipEksekusi');
        set(`B3.${ch}.prinsipEksekusi`, typeof pe?.nilai === 'string' && tampilKeKlien(pe.vis, overlay) ? pe.nilai : '');
        break;
      }
      case 'B5': {
        const c = Array.isArray(d.catatanTarget) ? (d.catatanTarget as Nilai[]) : [];
        const tanpaMargin = c.some((x) => x.nilai === CATATAN_ROAS_TANPA_MARGIN);
        set(`B5.${ch}.catatanTarget`, tanpaMargin ? `${CATATAN_TARGET} ${CATATAN_ROAS_TANPA_MARGIN}` : CATATAN_TARGET);
        break;
      }
      case 'B6': {
        const pr = fk(ambilNilai(d, 'kartu', 'proyeksi'));
        const pt = fk(ambilNilai(d, 'kartu', 'persenTarget'));
        const lj = fk(ambilNilai(d, 'laju', 'perHari'));
        const kl = fk(ambilNilai(d, 'laju', 'kelipatan'));
        const bagian = [
          pr ? `Proyeksi bulan ini ${pr}${pt ? ` atau ${pt} dari target` : ''}` : null,
          lj ? `laju yang dibutuhkan ${lj} per hari${kl ? `, ${kl}× laju sekarang` : ''}` : null,
        ].filter(Boolean);
        set(`B6.${ch}.catatanLaju`, bagian.length > 0 ? `${bagian.join('; ')}.` : '');
        break;
      }
      case 'C1':
        set('C1.catatan', CATATAN_USULAN_C1);
        break;
      case 'C2':
        set('C2.penutup', 'Terima kasih. Kami siap menjalankan siklus ini bersama Anda.');
        break;
      default:
        break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// QC-11 — angka di narasi
// ---------------------------------------------------------------------------

const RE_ISO = /^\d{4}-\d{2}-\d{2}/;

/** Token angka sah: nilai payload yang tampil ke klien (diformat), tanggal payload, angka di teks klien payload. */
export function angkaSah(payload: BrandDeckPayload): Set<string> {
  const overlay = payload.meta.visibilitasStrategi;
  const sah = new Set<string>();
  const tanggal = (t: string | null | undefined): void => {
    if (t && RE_ISO.test(t)) for (const v of variasiTanggal(t)) sah.add(v);
  };
  tanggal(payload.meta.periode.mulai);
  tanggal(payload.meta.periode.akhir);
  for (const s of payload.slides) {
    jelajahNilai(s.data, (n) => {
      if (!tampilKeKlien(n.vis, overlay) || n.status === 'perlu_data') return;
      if (n.periode) {
        tanggal(n.periode.mulai);
        tanggal(n.periode.selesai);
      }
      if (typeof n.nilai === 'number') {
        for (const v of variasiFormat(n.nilai, n.satuan)) sah.add(v);
      } else if (typeof n.nilai === 'string') {
        if (n.satuan === 'tanggal') tanggal(n.nilai);
        else for (const t of tokenAngka(n.nilai)) sah.add(kanonis(t));
      }
    });
  }
  return sah;
}

/** Slot → token angka yang tidak berasal dari data deck. Kosong = lolos. */
export function periksaAngkaNarasi(payload: BrandDeckPayload, narasi: NarasiSlot): Record<string, string[]> {
  const sah = angkaSah(payload);
  const out: Record<string, string[]> = {};
  for (const [slot, t] of Object.entries(narasi)) {
    const salah = tokenAngka(t).filter((tok) => !sah.has(kanonis(tok)));
    if (salah.length > 0) out[slot] = salah;
  }
  return out;
}

/** Semua slot sah untuk payload ini. */
export function semuaSlot(payload: BrandDeckPayload): string[] {
  return payload.slides.flatMap((s) => s.narasiSlot);
}

/**
 * Validasi revisi narasi AM (§2.8.2–4): slot dikenal dan panjang dalam batas.
 * Mengembalikan pesan BI persis atau `null`. Angka diperiksa QC-11 terpisah
 * (gagal QC tidak menolak penyimpanan revisi; ia menahan pengajuan).
 */
export function validasiNarasi(payload: BrandDeckPayload, slot: NarasiSlot): string | null {
  const dikenal = new Set(semuaSlot(payload));
  for (const [k, v] of Object.entries(slot)) {
    if (!dikenal.has(k) || typeof v !== 'string') return MSG_NARASI_SLOT;
    if (v.length > batasSlot(k)) return MSG_NARASI_PANJANG;
  }
  return null;
}
