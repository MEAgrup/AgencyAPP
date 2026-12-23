import Link from 'next/link';
import { linkRiset, type KlienAdvertiser } from '@/lib/ads-riset';

const tanggal = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString('id-ID') : 'belum pernah');

/**
 * "Klien yang ditugaskan ke saya" — tampil begitu Assign Advertiser disimpan,
 * walau AM belum mengirim Brief, supaya riset bisa langsung dimulai.
 */
export default function KlienDitugaskanPanel({ rows, milikSendiri }: { rows: KlienAdvertiser[]; milikSendiri: boolean }) {
  return (
    <section className="card">
      <div className="cardHeader">
        <h2>{milikSendiri ? 'Klien yang Ditugaskan ke Saya' : 'Klien per Advertiser'}</h2>
        <span className="muted" style={{ fontSize: 12 }}>{rows.length} klien</span>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Mulai dari riset SKU dan video, lalu buat kampanye begitu Brief dari AM masuk.
      </p>
      {rows.length === 0 ? (
        <div className="emptyState">
          {milikSendiri ? 'Belum ada klien yang ditugaskan ke Anda.' : 'Belum ada klien yang punya advertiser.'}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Klien</th>
                <th>Layanan</th>
                <th>AM</th>
                {!milikSendiri && <th>Advertiser</th>}
                <th>Brief Ads</th>
                <th>Riset terakhir</th>
                <th>Riset</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => {
                const link = linkRiset(k.client_id);
                return (
                  <tr key={k.client_id}>
                    <td>
                      {k.toko || '—'}
                      <div className="muted" style={{ fontSize: 11 }}>{k.client_id}</div>
                    </td>
                    <td>{k.layanan.join(', ')}</td>
                    <td>{k.am_nama || 'Belum ada AM'}</td>
                    {!milikSendiri && <td>{k.advertiser_nama.join(', ')}</td>}
                    <td>{k.jumlah_brief > 0 ? `${k.jumlah_brief} brief` : 'Menunggu Brief dari AM'}</td>
                    <td style={{ fontSize: 12 }}>
                      <div>Shopee: {tanggal(k.riset_shopee_terakhir)}</div>
                      <div>TikTok: {tanggal(k.riset_tiktok_terakhir)}</div>
                    </td>
                    <td>
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <Link href={link.shopee} className="btn btnSecondary btnSm">Riset Shopee</Link>
                        <Link href={link.tiktok} className="btn btnSecondary btnSm">Riset TikTok</Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
