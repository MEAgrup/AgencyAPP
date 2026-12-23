/**
 * M23 §2A Master Deck Lite — pemuat sumber khusus deck Lite dan saran bentuk
 * deck dari paket klien. Dipanggil `masterdeck.ts`; izin diperiksa di sana.
 *
 * Semua angka toko tetap dari Laporan PDT (dirakit `muatSumber`); yang dibaca di
 * sini hanya fakta yang tidak dibawa payload laporan, dengan saringan batch dan
 * basis yang sama: TikTok basis `net`, Shopee `siap_dikirim`.
 */
import type { masterdeck as md } from '@cdps/core';
import { tz } from '@cdps/core';
import type { Queryable } from '@cdps/db';

const LAYANAN_BATAL = '[Cancelled — Service Voided]';

// ---------------------------------------------------------------------------
// Saran bentuk deck
// ---------------------------------------------------------------------------

export interface LayananKlien {
  nama: string;
  /** kode_paket dari `kontrak_paket_peta_jasa` (nama persis). Kosong = tidak ada di peta. */
  kodePaket: string[];
}

export interface SaranDeck {
  lite: boolean;
  /** Layanan aktif klien yang dibaca. */
  layanan: string[];
  /** Kalimat BI untuk layar. */
  alasan: string;
}

const RE_KODE_ATAS = /-(PREMIUM|PREMIUMPLUS|PRO|PROPLUS|GROWTH)$/;
const RE_NAMA_ATAS = /\b(premium|pro|growth)\b/i;
const RE_NAMA_BASIC = /\bbasic\b(?!\s*\+)/i;

/**
 * Aturan saran (keputusan pemilik 2026-12-22: "disarankan dari paket, bisa
 * diubah"): Lite bila klien punya paket Basic dan TIDAK punya paket tingkat atas
 * (Premium / Pro / Growth). Paket tanpa tingkatan (mis. pengajuan Mall) tidak
 * memengaruhi. Tingkat dibaca dari kode paket dan nama layanan (beberapa paket
 * Pro, mis. Meta Ads Pro, tidak membawa tingkatnya di kode). Hanya saran — penyusun bebas memilih.
 */
export function saranDariLayanan(layanan: readonly LayananKlien[]): SaranDeck {
  const nama = [...new Set(layanan.map((l) => l.nama))];
  const atas = layanan.filter((l) => l.kodePaket.some((k) => RE_KODE_ATAS.test(k)) || RE_NAMA_ATAS.test(l.nama));
  const basic = layanan.filter((l) => (l.kodePaket.length > 0 ? l.kodePaket.every((k) => k.endsWith('-BASIC')) : RE_NAMA_BASIC.test(l.nama) && !RE_NAMA_ATAS.test(l.nama)));
  if (nama.length === 0) return { lite: false, layanan: nama, alasan: 'Klien ini belum punya layanan aktif, jadi bentuk deck belum bisa disarankan dari paketnya.' };
  if (atas.length > 0) return { lite: false, layanan: nama, alasan: `Disarankan deck Lengkap: klien memakai ${atas[0].nama}.` };
  if (basic.length > 0) return { lite: true, layanan: nama, alasan: `Disarankan deck Lite: klien memakai ${basic[0].nama}.` };
  return { lite: false, layanan: nama, alasan: 'Disarankan deck Lengkap: tidak ada paket Basic di layanan klien ini.' };
}

export async function muatLayanan(q: Queryable, clientId: string): Promise<LayananKlien[]> {
  const rows = await q<{ nama: string; kode: string[] | null }[]>`
    select s.name as nama,
           (select array_agg(p.kode_paket order by p.kode_paket) from kontrak_paket_peta_jasa p
             where p.nama_jasa_norm = btrim(regexp_replace(s.name, '\\s+', ' ', 'g'))) as kode
      from services s
     where s.client_id = ${clientId} and s.status <> ${LAYANAN_BATAL}
     order by s.created_at, s.id`;
  return rows.map((r) => ({ nama: r.nama, kodePaket: r.kode ?? [] }));
}

/** Lama kontrak terbaru klien (bulan) — cadangan bila Strategi belum ada (pertemuan pertama). */
export async function durasiKontrakBulan(q: Queryable, clientId: string): Promise<number | null> {
  const [r] = await q<{ durasi_bulan: number }[]>`
    select durasi_bulan from contracts where client_id = ${clientId} order by tanggal_mulai desc, created_at desc limit 1`;
  return r?.durasi_bulan ?? null;
}

// ---------------------------------------------------------------------------
// Sumber deck Lite
// ---------------------------------------------------------------------------

const JUMLAH_PRODUK = 8;

/** `awal` = awal tiap bulan, lama → baru; `laporan[i]` = laporan bulan itu (`null` bila kosong). */
export async function muatSumberLite(
  tx: Queryable, toko: { id: number; client_id: string }, platform: 'tiktok' | 'shopee',
  awal: readonly string[], laporan: readonly (md.LaporanPdt | null)[],
): Promise<md.SumberLite> {
  const tiktok = platform === 'tiktok';
  const basisKpi = tiktok ? 'net' : 'siap_dikirim';
  // Pesanan dibatalkan: Shopee hidup di basis `dibuat`; TikTok di `net` dengan penyebut sendiri
  // (`pesanan_penyebut_batal`) — sama dengan pembaca rasio batal di pdt-prefill.
  const basisBatal = tiktok ? 'net' : 'dibuat';
  const akhir = tz.addDaysToDate(tz.addMonthsToDate(awal[awal.length - 1], 1), -1);

  const harian = await tx<{ bulan: string; n_refund: number; refund: string; n_batal: number; batal: string; penyebut: string }[]>`
    select to_char(date_trunc('month', tanggal), 'YYYY-MM-DD') as bulan,
           count(refund) filter (where basis = ${basisKpi})::int as n_refund,
           coalesce(sum(refund) filter (where basis = ${basisKpi}), 0) as refund,
           count(pesanan_dibatalkan) filter (where basis = ${basisBatal})::int as n_batal,
           coalesce(sum(pesanan_dibatalkan) filter (where basis = ${basisBatal}), 0) as batal,
           coalesce(sum(coalesce(pesanan_penyebut_batal, pesanan)) filter (where basis = ${basisBatal} and pesanan_dibatalkan is not null), 0) as penyebut
      from pdt_fact_shop_daily
     where client_platform_id = ${toko.id} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and kanal = ${platform} and tanggal >= ${awal[0]}::date and tanggal <= ${akhir}::date
     group by 1`;
  // `meta_ads` bukan iklan marketplace (keputusan 2026-11-12) — sama dengan pembaca kampanye Laporan PDT.
  const iklan = await tx<{ bulan: string; n_klik: number; klik: string; n_tayangan: number; tayangan: string; produk: number }[]>`
    select periode::text as bulan, count(klik)::int as n_klik, coalesce(sum(klik), 0) as klik,
           count(tayangan)::int as n_tayangan, coalesce(sum(tayangan), 0) as tayangan,
           count(distinct platform_product_id)::int as produk
      from pdt_fact_ads
     where client_platform_id = ${toko.id} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and sumber <> 'meta_ads' and periode >= ${awal[0]}::date and periode <= ${akhir}::date
     group by 1`;
  const perHarian = new Map(harian.map((r) => [r.bulan, r]));
  const perIklan = new Map(iklan.map((r) => [r.bulan, r]));
  const bulan = awal.map((a, i): md.BulanLite => {
    const h = perHarian.get(a);
    const k = perIklan.get(a);
    return {
      awal: a,
      laporan: laporan[i],
      refund: h && h.n_refund > 0 ? Number(h.refund) : null,
      batal: h && h.n_batal > 0 ? Number(h.batal) : null,
      penyebutBatal: h && h.n_batal > 0 ? Number(h.penyebut) : null,
      klikIklan: k && k.n_klik > 0 ? Number(k.klik) : null,
      tayanganIklan: k && k.n_tayangan > 0 ? Number(k.tayangan) : null,
      produkIklan: k && k.produk > 0 ? k.produk : null,
    };
  });

  const tiga = awal.slice(-3);
  const sku = await tx<{ id: string; bulan: string; nama: string | null; gmv: string | null; unit: number | null; pesanan: number | null; pengunjung: number | null }[]>`
    select platform_product_id as id, periode::text as bulan, max(nama_produk) as nama, sum(gmv) as gmv,
           sum(produk_terjual)::int as unit, sum(${tiktok ? tx`pesanan_sku` : tx`pesanan`})::int as pesanan,
           sum(${tiktok ? tx`klik` : tx`pengunjung`})::int as pengunjung
      from pdt_fact_sku_period
     where client_platform_id = ${toko.id} and batch_id not in (select id from pdt_upload_batch where status = 'ditolak')
       and sku_id is null and platform_product_id is not null and basis = ${basisKpi}
       and periode >= ${tiga[0]}::date and periode <= ${akhir}::date
     group by 1, 2`;
  const perProduk = new Map<string, { nama: string; total: number; bulan: Map<string, (typeof sku)[number]> }>();
  for (const r of sku) {
    const p = perProduk.get(r.id) ?? { nama: r.id, total: 0, bulan: new Map() };
    if (r.nama) p.nama = r.nama;
    p.total += r.gmv === null ? 0 : Number(r.gmv);
    p.bulan.set(r.bulan, r);
    perProduk.set(r.id, p);
  }
  const angka = (v: string | null | undefined): number | null => (v == null ? null : Number(v));
  const kini = tiga[tiga.length - 1];
  const produk = [...perProduk.entries()]
    .filter(([, p]) => p.total > 0)
    .sort(([ia, a], [ib, b]) => b.total - a.total || ia.localeCompare(ib))
    .slice(0, JUMLAH_PRODUK)
    .map(([, p]): md.ProdukLite => ({
      nama: p.nama,
      unit: tiga.map((b) => p.bulan.get(b)?.unit ?? null),
      gmv: angka(p.bulan.get(kini)?.gmv),
      gmvLalu: tiga.length > 1 ? angka(p.bulan.get(tiga[tiga.length - 2])?.gmv) : null,
      pengunjung: p.bulan.get(kini)?.pengunjung ?? null,
      pesanan: p.bulan.get(kini)?.pesanan ?? null,
    }));

  const layanan = await muatLayanan(tx, toko.client_id);
  // Hanya draft [Final]: itulah yang boleh dibaca AM klien (kontrak.canReadKontrak).
  const [spk] = await tx<{ nomor_spk: string | null }[]>`
    select nomor_spk from kontrak_draft where client_id = ${toko.client_id} and status = '[Final]' and nomor_spk is not null
     order by final_pada desc nulls last limit 1`;
  return { bulan, produk, spk: { layanan: [...new Set(layanan.map((l) => l.nama))], nomorSpk: spk?.nomor_spk ?? null } };
}
