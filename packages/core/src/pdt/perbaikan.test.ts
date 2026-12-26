/** PDT-UPLOAD-PERBAIKAN — kasus-kasusnya diambil dari kegagalan nyata di produksi per 2026-12-23. */
import { describe, expect, it } from 'vitest';
import { PDT_MODULES } from './modules';
import { kolomWajibHilang, perluNotifPerbaikan, susunPerbaikan, type PdtPerbaikanBerkasInput, type PdtPerbaikanInput } from './perbaikan';

const hilangkan = (kolom: readonly string[]): string => kolom.map((k) => `[kolom wajib '${k}' tidak ditemukan di berkas]`).join('; ');
const wajib = (kode: string): string[] => {
  const m = PDT_MODULES.find((x) => x.kode === kode)!;
  return m.kolomDipanen.filter((k) => !(m.kolomOpsional ?? []).includes(k));
};
const berkas = (b: Partial<PdtPerbaikanBerkasInput>): PdtPerbaikanBerkasInput => ({ nama: 'a.xlsx', modulKode: null, status: 'ok', pesan: null, ...b });
const susun = (i: Partial<PdtPerbaikanInput>) =>
  susunPerbaikan({ platform: 'tiktok', status: 'parsing', alasanDitolak: null, berkas: [], modulWajibKurang: [], ...i });

describe('susunPerbaikan — per berkas', () => {
  it('berkas ok dan sebagian tidak dilaporkan', () => {
    expect(susun({ status: 'verified', berkas: [berkas({ modulKode: 'tt_video' }), berkas({ modulKode: 'tt_video', status: 'sebagian', pesan: 'x' })] })).toEqual([]);
  });

  it('platform mengubah SATU judul kolom (Shopee LIVE) ⇒ kolom_kurang ke tim teknis, bukan salah pengunggah', () => {
    const [p, ...sisa] = susun({
      platform: 'shopee', status: 'verified',
      berkas: [berkas({ nama: 'Weekly/Live.xlsx', modulKode: 'shopee_live', status: 'gagal', pesan: hilangkan(['Informasi Streaming']) })],
    });
    expect(sisa).toEqual([]);
    expect(p).toMatchObject({ kode: 'kolom_kurang', pihak: 'tim_teknis', menghalangi: false, berkas: 'Weekly/Live.xlsx' });
    expect(p.masalah).toContain("'Live.xlsx'");
    expect(p.masalah).toContain('"Informasi Streaming"');
  });

  it('sebagian besar kolom hilang ⇒ modul_salah', () => {
    const [p] = susun({ status: 'verified', berkas: [berkas({ modulKode: 'tt_orders', status: 'gagal', pesan: hilangkan(wajib('tt_orders')) })] });
    expect(p).toMatchObject({ kode: 'modul_salah', pihak: 'pengunggah' });
    expect(p.masalah).toContain('TikTok — Semua Pesanan');
    expect(p.masalah).toContain('kolom lain');
  });

  it('modul ditimpa padahal deteksi otomatis mengenalinya sebagai modul lain ⇒ menyebut modul yang benar', () => {
    const [p] = susun({
      status: 'verified',
      berkas: [berkas({ modulKode: 'tt_orders', modulOtomatis: 'tt_video', status: 'gagal', pesan: hilangkan(['Order ID']) })],
    });
    expect(p.kode).toBe('modul_salah');
    expect(p.perbaikan).toContain('TikTok — Video Performance List');
  });

  it('tidak dikenali, ambigu, rusak, dan ditolak pagar dibedakan — sama untuk status pratinjau dan pdt_file', () => {
    const tak = "[berkas 'x.xlsx' tidak dikenali sebagai modul manapun, pilih modul secara manual]";
    const kode = (b: Partial<PdtPerbaikanBerkasInput>) => susun({ status: 'verified', berkas: [berkas(b)] })[0].kode;
    expect(kode({ status: 'perlu_pilih_modul', pesan: tak })).toBe('berkas_tidak_dikenali');
    expect(kode({ status: 'gagal', pesan: tak })).toBe('berkas_tidak_dikenali');
    expect(kode({ status: 'gagal', pesan: "[berkas 'x.xlsx' cocok lebih dari satu modul (a, b), pilih modul secara manual]" })).toBe('berkas_ambigu');
    expect(kode({ status: 'gagal', pesan: 'Corrupted zip' })).toBe('berkas_rusak');
    expect(kode({ status: 'ditolak_pagar', pesan: "[berkas 'x.pdf' ekstensi tidak didukung]" })).toBe('berkas_ditolak');
  });

  it('kolomWajibHilang membaca nama kolom yang memuat tanda kurung siku dan titik koma', () => {
    expect(kolomWajibHilang("[kolom wajib 'Omzet Penjualan(Rp)' tidak ditemukan di berkas]; [kolom wajib 'A; [B]' tidak ditemukan di berkas]"))
      .toEqual(['Omzet Penjualan(Rp)', 'A; [B]']);
    expect(kolomWajibHilang(null)).toEqual([]);
  });
});

describe('susunPerbaikan — batch', () => {
  it('berkas wajib tidak ada ⇒ disebut namanya, dan mengarahkan ke berkas yang belum dikenali bila ada', () => {
    const [tanpa] = susun({ modulWajibKurang: ['tt_shop_analytics'] });
    expect(tanpa).toMatchObject({ kode: 'berkas_wajib_kurang', menghalangi: true, modulKode: 'tt_shop_analytics' });
    expect(tanpa.judul).toContain('Shop Analytics (Key Metrics)');
    const daftar = susun({
      modulWajibKurang: ['tt_shop_analytics'],
      berkas: [berkas({ status: 'gagal', pesan: "[berkas 'x' tidak dikenali sebagai modul manapun, pilih modul secara manual]" })],
    });
    expect(daftar.map((p) => p.kode)).toEqual(['berkas_wajib_kurang', 'berkas_tidak_dikenali']);
    expect(daftar[0].perbaikan).toContain('1 berkas yang belum dikenali');
  });

  it('berkas wajib ada tapi gagal ⇒ ditandai menghalangi di berkasnya sendiri, tidak dobel, dan di urutan depan', () => {
    const daftar = susun({
      modulWajibKurang: ['tt_shop_analytics'],
      berkas: [
        berkas({ nama: 'tokped.xlsx', modulKode: 'tt_product_analytics_tokopedia', status: 'gagal', pesan: hilangkan(['GMV tab Toko']) }),
        berkas({ nama: 'shop.xlsx', modulKode: 'tt_shop_analytics', status: 'gagal', pesan: hilangkan(wajib('tt_shop_analytics')) }),
      ],
    });
    expect(daftar.map((p) => [p.berkas, p.menghalangi])).toEqual([['shop.xlsx', true], ['tokped.xlsx', false]]);
  });

  it('alasan tolak dipetakan ke langkah perbaikannya', () => {
    const kode = (alasanDitolak: string) => susun({ status: 'ditolak', alasanDitolak })[0];
    expect(kode('[ID Toko di berkas (1) tidak sama dengan shop_id tersimpan (2)]')).toMatchObject({ kode: 'salah_toko', menghalangi: true });
    expect(kode('[paket ZIP yang sama persis sudah pernah diunggah untuk toko lain: CLI-1 (toko #1, batch #1) — kemungkinan salah toko, periksa kembali paket ZIP]').kode).toBe('salah_toko');
    expect(kode('[ID produk di berkas Product Analytics (1) sudah terdaftar milik toko lain: X — kemungkinan salah toko, periksa kembali paket ZIP]').kode).toBe('salah_toko');
    expect(kode('[ID Kreator di berkas (a) tidak terdaftar di akun_konten_toko klien (b)]')).toMatchObject({ kode: 'akun_konten_belum_terdaftar', pihak: 'lead_account' });
    expect(kode('[ID Toko tidak ditemukan di preamble berkas Shopee, periksa kelengkapan export]').kode).toBe('identitas_tidak_terbaca');
    expect(kode('[selisih rekonsiliasi GMV 3.10% melebihi ambang 0.5%]').kode).toBe('selisih_angka');
    expect(kode('[alasan baru]')).toMatchObject({ kode: 'ditolak_lain', masalah: 'alasan baru' });
  });

  it('identitas belum terikat ⇒ cukup konfirmasi, tanpa unggah ulang', () => {
    expect(susun({ status: 'identitas_belum_terikat' })[0].perbaikan).toContain('Konfirmasi Identitas');
  });

  it('parsing tanpa sebab lain tidak pernah kosong; digantikan selalu kosong', () => {
    expect(susun({ status: 'parsing' }).map((p) => p.kode)).toEqual(['total_toko_tidak_terbaca']);
    expect(susun({ status: 'digantikan', alasanDitolak: '[x]', modulWajibKurang: ['tt_shop_analytics'] })).toEqual([]);
  });

  it('pratinjau: periode kosong / beda bulan', () => {
    expect(susun({ status: null, periode: null })[0].kode).toBe('periode_tidak_terbaca');
    expect(susun({ status: null, periode: { status: 'tolak', pesan: '[berkas dalam batch berasal dari bulan kalender berbeda — a: 1]' } })[0].kode).toBe('periode_berbeda');
    expect(susun({ status: null, periode: { status: 'ok' } })).toEqual([]);
  });
});

describe('perluNotifPerbaikan', () => {
  const kolomBerubah = susun({ status: 'verified', berkas: [berkas({ modulKode: 'shopee_live', status: 'gagal', pesan: hilangkan(['Informasi Streaming']) })] });
  const takDikenali = susun({ status: 'verified', berkas: [berkas({ status: 'perlu_pilih_modul' })] });
  it('batch terverifikasi hanya memicu bila pengunggah bisa membetulkannya', () => {
    expect(perluNotifPerbaikan('verified', kolomBerubah)).toBe(false);
    expect(perluNotifPerbaikan('verified', takDikenali)).toBe(true);
    expect(perluNotifPerbaikan('verified', [])).toBe(false);
  });
  it('batch yang berhenti selalu memicu', () => {
    for (const s of ['parsing', 'ditolak', 'identitas_belum_terikat']) expect(perluNotifPerbaikan(s, kolomBerubah)).toBe(true);
    expect(perluNotifPerbaikan('digantikan', kolomBerubah)).toBe(false);
  });
});
