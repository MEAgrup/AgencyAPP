/**
 * Regresi LSEB-51 — setiap isian AM yang disimpan lewat formulir harus SAMPAI di
 * Brand Deck: form → validasi (`validasiIsian`) → perakit → renderer.
 *
 * Setiap kunci diberi kata penanda unik; tes gagal bila ada penanda yang hilang
 * dari hasil render (isian terbaca tapi tidak tampil, tertimpa, atau terputus).
 */
import { describe, expect, it } from 'vitest';
import { kewajibanPerluTanggal, validasiIsian } from './isian';
import { fixtureEvaluasiNovember, fixtureKlienWellness } from './klien-wellness.fixture';
import { rakitBrandDeck } from './rakit';
import { renderBrandDeckHtml } from './render';
import { KUNCI_ISIAN, type BrandDeckInput, type Channel, type KunciIsian } from './types';

interface Isi { kunci: KunciIsian; channel: Channel | null; nilai: unknown; tampil: string[] }

const ISI: Isi[] = [
  {
    kunci: 'persona', channel: null,
    nilai: [
      { kelompok: 'KELOMPOK-SATU', usia: 'USIA-SATU', kota: 'KOTA-SATU', pemicu: 'PEMICU-SATU' },
      { kelompok: 'KELOMPOK-DUA', usia: 'USIA-DUA', kota: 'KOTA-DUA', pemicu: 'PEMICU-DUA' },
    ],
    tampil: ['KELOMPOK-SATU', 'USIA-SATU', 'KOTA-SATU', 'PEMICU-SATU', 'KELOMPOK-DUA', 'USIA-DUA', 'KOTA-DUA', 'PEMICU-DUA'],
  },
  {
    kunci: 'lini_produk', channel: 'shopee',
    nilai: [{ nama: 'LINI-SATU', sku_ids: ['SKU-A'] }, { nama: 'LINI-DUA', sku_ids: ['SKU-B'] }],
    tampil: ['LINI-SATU', 'LINI-DUA'],
  },
  {
    kunci: 'kutipan_ulasan', channel: null,
    nilai: [1, 2, 3].map((i) => ({ teks: `ULASAN-${i}`, produk: `PRODUKULASAN-${i}`, sumber: `SUMBERULASAN-${i}` })),
    tampil: [1, 2, 3].flatMap((i) => [`ULASAN-${i}`, `PRODUKULASAN-${i}`, `SUMBERULASAN-${i}`]),
  },
  { kunci: 'pesan_utama', channel: null, nilai: 'PESAN-UTAMA-KLIEN', tampil: ['PESAN-UTAMA-KLIEN'] },
  { kunci: 'klaim_boleh', channel: null, nilai: ['KLAIM-BOLEH-1', 'KLAIM-BOLEH-2'], tampil: ['KLAIM-BOLEH-1', 'KLAIM-BOLEH-2'] },
  { kunci: 'klaim_tidak_boleh', channel: null, nilai: ['KLAIM-DILARANG-1'], tampil: ['KLAIM-DILARANG-1'] },
  {
    kunci: 'posisi_gmv_kategori', channel: 'tiktok',
    nilai: { tanggal: '2026-11-20', sumber: 'PANEL-SUMBER', peringkat: [{ toko: 'TOKO-PERINGKAT-1', posisi: '4' }, { toko: 'TOKO-PERINGKAT-2', posisi: '9' }] },
    tampil: ['TOKO-PERINGKAT-1', '#4', 'TOKO-PERINGKAT-2', '#9', 'PANEL-SUMBER', '20 November 2026'],
  },
  {
    kunci: 'volume_kata_kunci', channel: 'shopee',
    nilai: [{ keyword: 'patch tidur', volume: '12345' }, { keyword: 'koyo perut', volume: '6789' }],
    tampil: ['12.345', '6.789'],
  },
  {
    kunci: 'langkah_berikutnya', channel: null,
    nilai: [1, 2, 3].map((i) => ({ langkah: `LANGKAH-${i}`, tanggal: `2026-12-2${i}` })),
    tampil: [1, 2, 3].flatMap((i) => [`LANGKAH-${i}`, `2${i} Desember 2026`]),
  },
  { kunci: 'wawasan_penjualan_iklan', channel: 'shopee', nilai: 'WAWASAN-IKLAN-CATATAN', tampil: ['WAWASAN-IKLAN-CATATAN', 'Wawasan Bisnis', 'Penjualan dari iklan:'] },
  { kunci: 'wawasan_affiliate', channel: 'shopee', nilai: 'WAWASAN-AFFILIATE-CATATAN', tampil: ['WAWASAN-AFFILIATE-CATATAN', 'Affiliate:'] },
];

/** tanggal_kewajiban dibangun dari kewajiban yang benar-benar ada di Strategi (kunci stabil). */
function isiKewajiban(f: BrandDeckInput): Isi {
  const kunci = kewajibanPerluTanggal(f.strategi).map((k) => k.kunci);
  return {
    kunci: 'tanggal_kewajiban', channel: null,
    nilai: kunci.map((k, i) => ({ kunci: k, tanggal: `2026-12-1${i + 1}` })),
    tampil: kunci.map((_, i) => `1${i + 1} Desember 2026`),
  };
}

const B6: Isi = {
  kunci: 'tindakan_b6', channel: 'shopee',
  nilai: [1, 2, 3].map((i) => ({ aksi: `AKSI-B6-${i}`, pic: `PIC-B6-${i}`, tanggal: `2026-12-1${i}` })),
  tampil: [1, 2, 3].flatMap((i) => [`AKSI-B6-${i}`, `PIC-B6-${i}`]),
};

function isikan(f: BrandDeckInput, daftar: Isi[]): BrandDeckInput {
  const kunciKewajiban = kewajibanPerluTanggal(f.strategi).map((k) => k.kunci);
  f.isian = daftar.map((x, i) => {
    // Lewat gerbang validasi yang sama dengan penyimpanan dari formulir.
    const v = validasiIsian(x.kunci, x.nilai, { kunciKewajiban });
    if (!v.ok) throw new Error(v.pesan);
    return { id: 100 + i, kunci: x.kunci, channel: x.channel, nilai: v.nilai };
  });
  return f;
}

function teksTampak(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
}

describe('semua isian AM tampil di Brand Deck', () => {
  it('setiap kunci isian punya penanda di tes ini (kunci baru tanpa tampilan akan gagal di sini)', () => {
    const ada = new Set<string>([...ISI.map((x) => x.kunci), 'tanggal_kewajiban', 'tindakan_b6', 'listing_grup']);
    expect(KUNCI_ISIAN.filter((k) => !ada.has(k))).toEqual([]);
  });

  it('deck penuh: mode internal DAN mode klien menampilkan semua isian', () => {
    const f = isikan(fixtureKlienWellness(), [...ISI, isiKewajiban(fixtureKlienWellness())]);
    const { payload, narasi } = rakitBrandDeck(f);
    const internal = teksTampak(renderBrandDeckHtml(payload, narasi, 'internal'));
    const klien = teksTampak(renderBrandDeckHtml(payload, narasi, 'klien'));
    const semua = [...ISI, isiKewajiban(f)];
    expect(semua.flatMap((x) => x.tampil.filter((t) => !internal.includes(t)).map((t) => `internal: ${x.kunci}: ${t}`))).toEqual([]);
    expect(semua.flatMap((x) => x.tampil.filter((t) => !klien.includes(t)).map((t) => `klien: ${x.kunci}: ${t}`))).toEqual([]);
  });

  // Arahan pemilik 2026-12-17 (t269u): empat isian ini WAJIB tampil di versi klien
  // (pratinjau/PDF dan portal klien memakai render mode 'klien' yang sama).
  it.each([
    ['Demografi (persona)', ['KELOMPOK-SATU', 'Usia USIA-SATU', 'Kota KOTA-SATU', 'Pemicu beli PEMICU-SATU', 'KELOMPOK-DUA', 'Usia USIA-DUA', 'Kota KOTA-DUA', 'Pemicu beli PEMICU-DUA']],
    ['Kutipan ulasan', ['Kata pembeli', '“ULASAN-1”', 'PRODUKULASAN-1 · SUMBERULASAN-1', '“ULASAN-3”']],
    ['Posisi GMV kategori', ['Posisi GMV kategori', 'TOKO-PERINGKAT-1 (#4)', 'TOKO-PERINGKAT-2 (#9)', 'PANEL-SUMBER, 20 November 2026']],
    ['Catatan Wawasan Bisnis', ['Wawasan Bisnis Penjualan dari iklan: WAWASAN-IKLAN-CATATAN Affiliate: WAWASAN-AFFILIATE-CATATAN']],
  ] as const)('mode klien: %s tampil', (_, penanda) => {
    const f = isikan(fixtureKlienWellness(), [...ISI, isiKewajiban(fixtureKlienWellness())]);
    const { payload, narasi } = rakitBrandDeck(f);
    for (const opsi of [{}, { pratinjau: true }]) {
      const klien = teksTampak(renderBrandDeckHtml(payload, narasi, 'klien', opsi));
      expect(penanda.filter((t) => !klien.includes(t))).toEqual([]);
    }
  });

  it('deck evaluasi: tindakan B6 tampil', () => {
    const f = isikan(fixtureEvaluasiNovember(), [B6]);
    const { payload, narasi } = rakitBrandDeck(f);
    const klien = teksTampak(renderBrandDeckHtml(payload, narasi, 'klien'));
    expect(B6.tampil.filter((t) => !klien.includes(t))).toEqual([]);
  });

  it('listing grup terbaca perakit: SKU anggota grup membawa nama grupnya di A3', () => {
    const f = fixtureKlienWellness();
    const a3 = rakitBrandDeck(f).payload.slides.find((s) => s.kode === 'A3');
    const sku = (a3?.data as { sku: Record<string, { nilai?: unknown }>[] }).sku;
    expect(sku.some((r) => (r.listingGrup as { nilai?: unknown } | undefined)?.nilai === 'Grup Produk A')).toBe(true);
  });
});

describe('A5 — kelompok pembeli dan lini produk tidak saling menimpa', () => {
  const persona = { kunci: 'persona' as const, channel: null, nilai: [{ kelompok: 'Wanita dewasa area timur', usia: '25-45', kota: 'Seluruh Indonesia', pemicu: 'Ingin koleksi gamis terbaru' }] };
  const lini = { kunci: 'lini_produk' as const, channel: 'shopee' as const, nilai: [{ nama: 'Gamis Syari printing', sku_ids: ['SKU-A'] }] };

  it('assembler: kelompok dari persona, nama dari lini produk, usia/kota/pemicu utuh', () => {
    const f = isikan(fixtureKlienWellness(), [{ ...persona, tampil: [] }, { ...lini, tampil: [] }]);
    const a5 = rakitBrandDeck(f).payload.slides.find((s) => s.kode === 'A5')!.data as { kelompokPembeli: Record<string, { nilai: unknown }>[] };
    const k = a5.kelompokPembeli[0];
    expect(k.kelompok.nilai).toBe('Wanita dewasa area timur');
    expect(k.nama.nilai).toBe('Gamis Syari printing');
    expect([k.usia.nilai, k.kota.nilai, k.pemicu.nilai]).toEqual(['25-45', 'Seluruh Indonesia', 'Ingin koleksi gamis terbaru']);
  });

  it('renderer: kartu memuat judul kelompok, kalimat porsi GMV lini produk, usia, kota, pemicu beli', () => {
    const f = isikan(fixtureKlienWellness(), [{ ...persona, tampil: [] }, { ...lini, tampil: [] }]);
    const { payload, narasi } = rakitBrandDeck(f);
    const t = teksTampak(renderBrandDeckHtml(payload, narasi, 'internal'));
    const i = t.indexOf('Audiens dan pesan');
    const a5 = t.slice(i, i + 900);
    expect(a5).toMatch(/Wanita dewasa area timur Gamis Syari printing menyumbang [\d,]+% GMV bulan dasar\. Usia 25-45 Kota Seluruh Indonesia Pemicu beli Ingin koleksi gamis terbaru/);
  });

  it('persona kosong di mode internal: tetap bertanda "Perlu data", bukan hilang', () => {
    const f = fixtureKlienWellness();
    const { payload, narasi } = rakitBrandDeck(f);
    const t = teksTampak(renderBrandDeckHtml(payload, narasi, 'internal'));
    expect(t).toMatch(/Audiens dan pesan.*—.*perlu data/);
  });

  it('deck lama tanpa "kelompok" (nama + usia + kota + pemicu) tetap tampil rincian demografinya', () => {
    const f = isikan(fixtureKlienWellness(), [{ ...persona, tampil: [] }, { ...lini, tampil: [] }]);
    const { payload, narasi } = rakitBrandDeck(f);
    const lama = JSON.parse(JSON.stringify(payload)) as typeof payload;
    const a5 = lama.slides.find((s) => s.kode === 'A5')!.data as { kelompokPembeli: Record<string, unknown>[] };
    delete a5.kelompokPembeli[0].kelompok;
    const t = teksTampak(renderBrandDeckHtml(lama, narasi, 'internal'));
    expect(t).toContain('Usia 25-45');
    expect(t).toContain('Kota Seluruh Indonesia');
    expect(t).toContain('Pemicu beli Ingin koleksi gamis terbaru');
    expect(t).toContain('Gamis Syari printing menyumbang');
  });
});
