'use client';

import Link from 'next/link';
import VideoWinningTable from '@/components/ads/VideoWinningTable';
import { fmtRupiah } from '@/lib/adsscanner-ui';
import { linkRiset, saranBudgetHarian, type HasilRiset } from '@/lib/ads-riset';

interface Props {
  clientId: string;
  platform: string;
  /** `null` = masih dimuat. */
  riset: HasilRiset[] | null;
  error: string | null;
  skuDipilih: ReadonlySet<string>;
  videoDipilih: ReadonlySet<string>;
  onToggleSku: (kode: string) => void;
  onToggleVideo: (url: string) => void;
  onPakaiBudget: (nominal: number) => void;
}

/**
 * Bagian "Hasil riset" di form Buat Kampanye: SKU layak, video winning, dan
 * saran budget dari riset TERBARU klien itu untuk platform yang dipilih. Yang
 * dikirim ke server hanya pilihannya; isinya disusun ulang di sana.
 */
export default function HasilRisetPicker({
  clientId, platform, riset, error, skuDipilih, videoDipilih, onToggleSku, onToggleVideo, onPakaiBudget,
}: Props) {
  const link = linkRiset(clientId);
  const hasil = riset?.find((r) => r.platform === platform) ?? null;
  const saran = hasil ? saranBudgetHarian(hasil.sku, skuDipilih) : null;
  const tujuan = platform === 'Shopee Ads' ? { href: link.shopee, nama: 'Riset SKU Shopee' }
    : platform === 'TikTok Shop Ads' ? { href: link.tiktok, nama: 'Riset SKU & video TikTok' } : null;

  if (!tujuan) return null; // Social Ads: belum ada alat risetnya
  return (
    <div className="card" style={{ padding: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <strong>Hasil riset {platform}</strong>
        <Link href={tujuan.href} className="btn btnSecondary btnSm">{tujuan.nama}</Link>
      </div>
      {error && <div className="alert alertError" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      {!error && riset === null && <p className="muted" style={{ fontSize: 13 }}>Memuat hasil riset...</p>}
      {!error && riset !== null && !hasil && (
        <p className="muted" style={{ fontSize: 13 }}>
          Belum ada riset {platform} yang bisa Anda lihat untuk klien ini. Riset dulu supaya SKU dan budgetnya terisi dari data.
        </p>
      )}
      {hasil && hasil.sku.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>
          Riset terakhir ({hasil.run_id}) tidak menemukan SKU yang layak diiklankan.
        </p>
      )}
      {hasil && hasil.sku.length > 0 && (
        <>
          <p className="muted" style={{ fontSize: 13 }}>
            Dari {hasil.run_id}, {new Date(hasil.dibuat_pada).toLocaleDateString('id-ID')}. Centang yang dipakai kampanye ini.
          </p>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="table" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Pakai</th>
                  <th>SKU layak</th>
                  <th>Hasil</th>
                  <th style={{ textAlign: 'right' }}>{platform === 'Shopee Ads' ? 'CPC maksimum' : 'Saran budget/hari'}</th>
                </tr>
              </thead>
              <tbody>
                {hasil.sku.map((s) => (
                  <tr key={s.kode}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Pakai SKU ${s.nama}`}
                        checked={skuDipilih.has(s.kode)}
                        onChange={() => onToggleSku(s.kode)}
                      />
                    </td>
                    <td>
                      {s.nama}
                      {s.kode !== s.nama && <div className="muted" style={{ fontSize: 11 }}>{s.kode}</div>}
                    </td>
                    <td>{s.label}</td>
                    <td style={{ textAlign: 'right' }}>{fmtRupiah(platform === 'Shopee Ads' ? s.cpc_maks : s.budget_harian)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {saran !== null && (
            <button type="button" className="btn btnSecondary btnSm" style={{ marginTop: 8 }} onClick={() => onPakaiBudget(saran)}>
              Pakai saran budget {fmtRupiah(saran)}/hari
            </button>
          )}
          {hasil.video.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <strong style={{ fontSize: 13 }}>Video winning</strong>
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                <VideoWinningTable
                  videos={hasil.video}
                  namaSku={new Map(hasil.sku.map((s) => [s.kode, s.nama]))}
                  pilih={{ dipilih: videoDipilih, onToggle: onToggleVideo }}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
