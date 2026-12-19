/**
 * M23 — ringkasan Strategi untuk Master Deck. Masukannya bentuk yang sama yang
 * dipakai Brand Deck (`branddeck.InputStrategi`, dibangun domain dari Strategi
 * versi Aktif/terbaru), jadi kedua deck membaca Strategi lewat satu pemeta.
 *
 * Yang diambil hanya bidang yang punya tempat di Master Deck; bidang per channel
 * (rating toko, kompetitor, kata kunci) dibaca dari channel yang sama dengan toko
 * deck — tidak dipinjam dari channel lain.
 */
import type { ChannelStrategi, InputStrategi } from '../branddeck/types';
import type { StrategiRingkas } from './sumber';

const CHANNEL_TOKO: Record<'tiktok' | 'shopee', ChannelStrategi> = { tiktok: 'TikTok Shop', shopee: 'Shopee' };

const jumlah = (nilai: (number | null)[]): number | null => {
  const ada = nilai.filter((v): v is number => v !== null);
  return ada.length === 0 ? null : ada.reduce((a, b) => a + b, 0);
};

export function strategiRingkasDari(s: InputStrategi, platform: 'tiktok' | 'shopee'): StrategiRingkas {
  const ch = s.channel.find((c) => c.channel === CHANNEL_TOKO[platform]) ?? null;
  // Resource tanpa channel berlaku untuk semua toko; yang ber-channel hanya untuk channel-nya.
  const milikToko = <T extends { channel: ChannelStrategi | null }>(x: T): boolean => x.channel === null || x.channel === CHANNEL_TOKO[platform];
  const resource = s.resource.filter(milikToko);
  const teks = (x: string | null | undefined): x is string => typeof x === 'string' && x.trim() !== '';
  return {
    kategori: teks(s.kategoriUtama) ? s.kategoriUtama.trim() : null,
    usp: s.usp.filter(teks),
    pantangan: s.pantanganKlien.filter(teks),
    reviewFrekuensi: teks(s.reviewKlienFrekuensi) ? s.reviewKlienFrekuensi.trim() : null,
    ratingToko: ch?.ratingToko ?? null,
    kompetitor: (ch?.kompetitor ?? []).filter((k) => teks(k.nama)).map((k) => ({
      nama: k.nama.trim(), harga: k.hargaSebanding, rating: k.rating, terjualPerBulan: k.terjualPerBulan, aktivitas: k.aktivitas.filter(teks),
    })),
    kataKunci: (ch?.topKeyword ?? []).filter(teks),
    quickWin: s.quickWin.map((q) => q.aksi).filter(teks),
    pilar: [...s.pillar].filter(milikToko).sort((a, b) => a.urutan - b.urutan).map((p) => p.aksi).filter(teks),
    fase: [...s.fase].sort((a, b) => a.urutan - b.urutan).map((f) => f.nama).filter(teks),
    risiko: [...s.risk].filter(milikToko).sort((a, b) => a.urutan - b.urutan).filter((r) => teks(r.risiko))
      .map((r) => ({ risiko: r.risiko.trim(), mitigasi: teks(r.mitigasi) ? r.mitigasi.trim() : null, kemungkinan: Math.min(3, Math.max(1, Math.round(r.kemungkinan))) })),
    kontenPerBulan: jumlah(resource.filter((r) => r.jenis === 'konten').map((r) => r.jumlah)),
    kolPerBulan: jumlah(resource.filter((r) => r.jenis === 'kol').map((r) => r.jumlah)),
    budgetIklanPerBulan: jumlah(resource.filter((r) => r.jenis === 'budget_iklan').map((r) => r.nilai)),
    tanggalBesar: s.tanggalBesar.map((t) => ({ tanggal: t.tanggal, nama: t.nama })),
    skuMargin: (ch?.topSku ?? []).filter((k) => teks(k.nama)).map((k) => ({ nama: k.nama.trim(), margin: k.marginPersen })),
    marginKotor: s.marginKotorPersen,
  };
}
