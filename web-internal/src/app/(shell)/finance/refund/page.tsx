'use client';

import AntreanRefundPanel from '@/components/refund/AntreanRefundPanel';

/** Antrean Refund (keputusan 2026-12-11 `refund-layanan`) — Finance / OD / Director. */
export default function AntreanRefundPage() {
  return (
    <div className="stack">
      <div>
        <h1>Antrean Refund</h1>
        <p className="muted">
          Pengajuan refund layanan dari Delivery Klien. Finance memverifikasi pengajuan lebih dulu; dana baru
          dikembalikan ke klien setelah disetujui.
        </p>
      </div>
      <AntreanRefundPanel />
    </div>
  );
}
