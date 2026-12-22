/**
 * Pemeta Strategi → masukan Master Deck (M23). Dipindah dari modul Brand Deck
 * (M22, pensiun 2026-12-22 — `docs/decisions/2026-12-22-pensiun-brand-deck.md`);
 * aturannya tidak berubah.
 */
import type { masterdeck as md } from '@cdps/core';
import type { StrategiDetail } from './strategi';

const CHANNEL_STRATEGI: readonly md.ChannelStrategi[] = ['Shopee', 'TikTok Shop', 'Tokopedia'];
const keChannelStrategi = (c: string | null | undefined): md.ChannelStrategi | null =>
  c != null && (CHANNEL_STRATEGI as readonly string[]).includes(c) ? (c as md.ChannelStrategi) : null;

/** Angka dari teks Strategi (`"125000"`, `"125.000"`) — gagal parse = null, tidak pernah mengarang. */
function angka(s: string | number | null | undefined): number | null {
  if (s == null) return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const t = s.trim();
  if (t === '') return null;
  const n = Number(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
const pecahan = (p: number | null | undefined): number | null => (p == null ? null : p / 100);
const TINGKAT_RISIKO: Record<string, number> = { rendah: 1, sedang: 2, tinggi: 3 };

export function inputStrategiDari(d: StrategiDetail): md.InputStrategi {
  const overlay: Record<string, 'Bagikan ke Klien' | 'Internal Saja'> = {};
  for (const v of d.visibilitas) {
    if (v.visibilitas === 'Bagikan ke Klien' || v.visibilitas === 'Internal Saja') overlay[v.fieldId] = v.visibilitas;
  }
  const channel: md.InputStrategiChannel[] = [];
  for (const c of d.channels) {
    const ch = keChannelStrategi(c.channel);
    if (!ch) continue;
    channel.push({
      channel: ch,
      status: c.statusChannel,
      topSku: c.topSku.map((s) => ({ nama: s.nama, marginPersen: pecahan(s.marginPersen) })),
      kompetitor: c.kompetitor.map((k) => ({
        nama: k.nama,
        hargaSebanding: angka(k.hargaSebanding),
        isiKemasan: angka(k.isiKemasan ?? null),
        satuan: k.satuan ?? null,
        rating: angka(k.rating ?? null),
        terjualPerBulan: angka(k.estimasiPenjualanBulan),
        aktivitas: [...(k.aktivitas ?? [])],
        tanggalPengamatan: k.tanggalPengamatan ?? null,
      })),
      ratingToko: c.ratingToko,
      topKeyword: c.topKeyword.map((k) => k.keyword),
      celahKompetitor: c.celahKompetitor,
    });
  }
  const target: md.InputStrategi['target'] = [];
  for (const t of d.targets) {
    const ch = keChannelStrategi(t.channel);
    const nilai = angka(t.nilaiStretch);
    if (!ch || nilai === null) continue;
    target.push({ channel: ch, monthIndex: t.monthIndex, metrik: t.metric as md.MetrikTarget, nilaiStretch: nilai, nilaiFloor: angka(t.nilaiFloor) });
  }
  return {
    id: d.id,
    versiNo: d.versiNo,
    status: d.status,
    disetujuiPada: d.disetujuiPada,
    namaBrand: d.namaBrand,
    kategoriUtama: d.kategoriUtama,
    marginKotorPersen: pecahan(d.marginKotorPersen),
    usp: [...d.usp],
    pantanganKlien: [...d.pantanganKlien],
    slaKlienJam: d.slaKlienJam,
    asetDariKlien: d.asetDariKlien.map(String),
    definisiBerhasil: { d30: d.definisiBerhasil30, d60: d.definisiBerhasil60, d90: d.definisiBerhasil90 },
    growthThesis: d.growthThesis,
    urutanEksekusiAlasan: d.urutanEksekusiAlasan,
    reviewKlienFrekuensi: d.reviewKlienFrekuensi,
    reviewKlienFormat: d.reviewKlienFormat,
    visibilitas: overlay,
    channel,
    diagnosa: d.diagnosa.flatMap((x) => {
      const ch = keChannelStrategi(x.channel);
      return ch ? [{ channel: ch, bottleneck: x.bottleneck, alasan: x.alasan }] : [];
    }),
    quickWin: d.quickWins.map((q) => ({ aksi: q.aksi, picDivisi: q.picDivisi, dampak: q.dampakDiharapkan })),
    prasyarat: d.prasyaratKlien.map((p) => ({ item: p.item, deadline: p.deadline, picKlien: p.picKlien })),
    target,
    assumption: d.assumptions.map((a) => ({ teks: a.asumsi })),
    pillar: d.pillars.map((p) => ({ channel: keChannelStrategi(p.channel), jenis: p.jenis, aksi: p.aksi, target: p.target, urutan: p.urutan })),
    ketergantungan: d.ketergantungan.map((k) => ({ id: String(k.id), item: k.item, kapan: k.kapan })),
    resource: d.resources.flatMap((r) => (
      r.jenis === 'budget_iklan' || r.jenis === 'konten' || r.jenis === 'kol' || r.jenis === 'live_vendor'
        ? [{ channel: keChannelStrategi(r.channel), jenis: r.jenis, jumlah: r.jumlah, satuan: r.satuan, nilai: angka(r.nilai) }]
        : [])),
    fase: d.fase.map((f) => ({ urutan: f.urutan, nama: f.nama, kriteriaLulus: f.kriteriaLulus })),
    tanggalBesar: d.tanggalBesar.map((t) => ({ tanggal: t.tanggal, nama: t.nama })),
    risk: d.risks.map((r) => ({
      channel: null, risiko: r.risiko, pic: r.pic, mitigasi: r.mitigasi,
      kemungkinan: TINGKAT_RISIKO[r.kemungkinan] ?? 0, urutan: r.urutan,
    })),
  };
}
