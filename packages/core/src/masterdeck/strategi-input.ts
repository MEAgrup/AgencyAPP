/**
 * M23 — bentuk Strategi yang dibaca Master Deck. Dibangun domain
 * (`packages/domain/src/strategi-deck.ts` `inputStrategiDari`) dari Strategi versi
 * Aktif/terbaru. Berasal dari mesin Brand Deck (M22, pensiun 2026-12-22 —
 * `docs/decisions/2026-12-22-pensiun-brand-deck.md`).
 *
 * Field Strategi hard-internal (A-10, D-7, F-5, F-7, H-4, J-2, J-3, I-4) sengaja
 * TIDAK punya tempat di sini, jadi tidak bisa ikut masuk deck.
 */
/** Label channel Strategi (`ck_strch_channel`) yang dipakai deck. */
export type ChannelStrategi = 'Shopee' | 'TikTok Shop' | 'Tokopedia';

export interface InputStrategiChannel {
  channel: ChannelStrategi;
  status: 'Eksisting' | 'Belum Aktif';
  /** B-3.3 — margin per SKU; dicocokkan nama (OA-9). Selalu `vis='internal'` (K2). */
  topSku: { nama: string; marginPersen: number | null }[];
  /** B-9.1 diperluas K6. */
  kompetitor: {
    nama: string;
    hargaSebanding: number | null;
    isiKemasan: number | null;
    satuan: string | null;
    rating: number | null;
    terjualPerBulan: number | null;
    aktivitas: string[];
    tanggalPengamatan: string | null;
  }[];
  ratingToko: number | null;
  /** B-5.4 */
  topKeyword: string[];
  /** B-9.3 */
  celahKompetitor: string | null;
}

export type MetrikTarget =
  | 'gmv' | 'pengunjung' | 'cr' | 'aov' | 'roas_min' | 'acos_maks'
  | 'sku_winner' | 'affiliate_aktif' | 'jam_live' | 'jumlah_video';

export interface InputStrategi {
  id: string;
  versiNo: number;
  status: string;
  disetujuiPada: string | null;
  namaBrand: string | null; // A-1
  kategoriUtama: string | null; // A-1
  marginKotorPersen: number | null; // A-3 (pecahan)
  usp: string[]; // A-5
  pantanganKlien: string[]; // A-11
  slaKlienJam: number | null; // A-13
  asetDariKlien: string[]; // A-14
  definisiBerhasil: { d30: string | null; d60: string | null; d90: string | null }; // D-5
  growthThesis: string | null; // E-1
  urutanEksekusiAlasan: string | null; // E-13
  reviewKlienFrekuensi: string | null; // G-3
  reviewKlienFormat: string | null; // G-3
  /** Overlay `STRG_FIELD_VISIBILITY` saat merakit — dibekukan ke `meta.visibilitasStrategi`. */
  visibilitas: Record<string, 'Bagikan ke Klien' | 'Internal Saja'>;
  channel: InputStrategiChannel[];
  diagnosa: { channel: ChannelStrategi; bottleneck: string; alasan: string | null }[]; // C-1
  quickWin: { aksi: string; picDivisi: string | null; dampak: string | null }[]; // C-5
  prasyarat: { item: string; deadline: string | null; picKlien: string | null }[]; // C-7
  /** D-2; `nilaiFloor` (D-1) ikut dimuat tapi selalu internal (K3). */
  target: { channel: ChannelStrategi; monthIndex: number; metrik: MetrikTarget; nilaiStretch: number; nilaiFloor: number | null }[];
  assumption: { teks: string }[]; // D-8
  pillar: { channel: ChannelStrategi | null; jenis: string; aksi: string; target: string | null; urutan: number }[]; // E-3 / E-11
  ketergantungan: { id: string; item: string; kapan: string | null }[]; // E-12
  resource: { channel: ChannelStrategi | null; jenis: 'budget_iklan' | 'konten' | 'kol' | 'live_vendor'; jumlah: number | null; satuan: string | null; nilai: number | null }[]; // F-1..F-4
  fase: { urutan: number; nama: string; kriteriaLulus: string | null }[]; // G-1
  tanggalBesar: { tanggal: string; nama: string }[]; // G-2
  risk: { channel: ChannelStrategi | null; risiko: string; pic: string | null; mitigasi: string | null; kemungkinan: number; urutan: number }[]; // H-1
}
