/**
 * M22 Brand Deck — tipe respons API (`/api/v1/account/brand-deck/**`), cermin
 * `apps/api/src/lib/wire.ts` `BrandDeck*Wire`. Dijaga `shape-parity.test.ts`.
 *
 * Fase 3 hanya menetapkan kontrak bentuk; layar (daftar, detail, isian, narasi,
 * QC, pratinjau, cetak) dibangun di Fase 4.
 *
 * `payload` adalah dokumen beku berversi `cdps.branddeck.v1` milik mesin
 * `@cdps/core` branddeck — opak di lapisan ini.
 */

export interface BrandDeck {
  id: string;
  client_id: string;
  contract_id: string;
  toko: string;
  periode_mulai: string;
  periode_akhir: string;
  created_by: string;
  created_at: string;
}

export interface BrandDeckPublikasi {
  kiriman_id: number;
  status: string;
  narasi_revisi: number | null;
  diajukan_oleh: string | null;
  diajukan_pada: string | null;
  diterbitkan_oleh: string | null;
  diterbitkan_pada: string | null;
  alasan_kembali: string | null;
  alasan_cabut: string | null;
}

export interface BrandDeckKiriman {
  id: number;
  deck_id: string;
  jenis: string;
  strategi_id: string;
  strategi_versi_no: number;
  mesin_versi: string;
  konfig_versi: number;
  tanggal_potong: Record<string, unknown>;
  qc_gagal: number;
  dirakit_oleh: string;
  dirakit_pada: string;
  menggantikan_kiriman_id: number | null;
  publikasi: BrandDeckPublikasi;
}

export interface BrandDeckIsian {
  id: number;
  kunci: string;
  channel: string | null;
  nilai: unknown;
  diisi_oleh: string;
  diisi_pada: string;
}

export interface BrandDeckDetail {
  deck: BrandDeck;
  kiriman: BrandDeckKiriman[];
  isian: BrandDeckIsian[];
  boleh_tulis: boolean;
  boleh_terbitkan: boolean;
}

export interface BrandDeckDaftarBaris {
  deck: BrandDeck;
  kiriman_terbaru: BrandDeckKiriman | null;
}

export interface BrandDeckQc {
  id: string;
  hasil: string;
  field: string[];
  pesan: string;
}

export interface BrandDeckNarasi {
  revisi: number;
  sumber: string;
  slot: Record<string, string>;
  ditulis_oleh: string;
  ditulis_pada: string;
}

export interface BrandDeckKirimanDetail {
  kiriman: BrandDeckKiriman;
  payload: Record<string, unknown>;
  narasi_terbaru: BrandDeckNarasi;
  narasi_terpaku: BrandDeckNarasi | null;
  qc_ulang: BrandDeckQc[];
  boleh_tulis: boolean;
  boleh_terbitkan: boolean;
}

export interface BrandDeckPratinjau {
  payload: Record<string, unknown>;
  narasi: Record<string, string>;
  qc: BrandDeckQc[];
}
