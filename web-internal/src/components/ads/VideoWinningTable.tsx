import { urlAman, type RisetVideo } from '@/lib/ads-riset';
import { fmtRupiah } from '@/lib/adsscanner-ui';

interface Props {
  videos: RisetVideo[];
  /** Nama SKU per kode, untuk kolom SKU. */
  namaSku: ReadonlyMap<string, string>;
  /** Bila diisi, tiap baris mendapat centang (dipakai form Buat Kampanye). */
  pilih?: { dipilih: ReadonlySet<string>; onToggle: (url: string) => void };
}

/** Daftar video winning: kreator, link video, SKU, GPM, GMV. Tampilan saja. */
export default function VideoWinningTable({ videos, namaSku, pilih }: Props) {
  return (
    <div className="table-wrap">
      <table className="table" style={{ fontSize: 13 }}>
        <thead>
          <tr>
            {pilih && <th>Pakai</th>}
            <th>Kreator</th>
            <th>Video</th>
            <th>SKU</th>
            <th style={{ textAlign: 'right' }} title="GMV per 1.000 tayangan">GPM</th>
            <th style={{ textAlign: 'right' }}>GMV</th>
          </tr>
        </thead>
        <tbody>
          {videos.map((v, i) => {
            const url = urlAman(v.url);
            return (
              <tr key={`${v.sku}:${v.url || i}`}>
                {pilih && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Pakai video ${v.kreator || v.url}`}
                      checked={pilih.dipilih.has(v.url)}
                      onChange={() => pilih.onToggle(v.url)}
                    />
                  </td>
                )}
                <td>{v.kreator ? `@${v.kreator}` : '—'}</td>
                <td style={{ maxWidth: 320 }}>
                  <div>{v.caption.length > 90 ? `${v.caption.slice(0, 90)}…` : v.caption || '—'}</div>
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer">Buka video</a>
                  ) : (
                    <span className="muted" style={{ fontSize: 12 }}>Link tidak tersedia</span>
                  )}
                </td>
                <td>{namaSku.get(v.sku) || v.sku}</td>
                <td style={{ textAlign: 'right' }}>{fmtRupiah(v.gpm)}</td>
                <td style={{ textAlign: 'right' }}>{fmtRupiah(v.gmv)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
