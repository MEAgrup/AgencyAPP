/**
 * Master Deck AM — basis pengetahuan (KB) untuk isian narasi oleh model bahasa
 * (M23 §4.4, keputusan `docs/decisions/2026-12-27-m23-kb-master-deck.md`).
 *
 * Mesin MURNI: memotong berkas markdown KB menjadi `PotonganKb` yang dipakai
 * `rakitPromptLlm` (isi prompt) dan `saringIsianLlm` (pagar angka). Tidak
 * menyentuh disk — pembaca berkas disuntikkan lapisan `apps/api`.
 *
 * Sumber kebenaran isi KB = berkas di `docs/masterdeck-kb/` (lihat README di
 * sana). Teks KB TIDAK ditanam di kode: memperbarui KB cukup lewat PR dokumen.
 *
 * Bentuk berkas: judul `## ` membuka satu potongan; isinya butir `- ` satu baris
 * yang diakhiri `(sumber: <id entry>)`. Apa pun sebelum `## ` pertama (judul `# `,
 * pengantar) dan komentar HTML tidak dikirim ke model.
 *
 * PENTING — pagar angka: setiap angka rupiah/persen/kelipatan (×) yang tertulis
 * di KB otomatis SAH dikutip model ke slide klien (`angkaBersumber`). Karena itu
 * daftar angka KB dikunci tes `apps/api/src/lib/masterdeck-kb.test.ts`; menambah
 * angka = keputusan sadar, bukan efek samping menyunting kalimat.
 */
import type { PlatformDeck } from './lite/templat';
import type { PotonganKb } from './llm';

/** Berkas KB yang berlaku untuk semua platform (prinsip jualan lintas marketplace). */
export const BERKAS_KB_UMUM = 'fundamental.md';

/** Berkas KB per platform toko. */
export const BERKAS_KB_PLATFORM: Readonly<Record<PlatformDeck, string>> = {
  tiktok: 'tiktok-shop.md',
  shopee: 'shopee.md',
};

const AWALAN_KB: Readonly<Record<string, string>> = {
  [BERKAS_KB_UMUM]: 'Umum',
  [BERKAS_KB_PLATFORM.tiktok]: 'TikTok Shop',
  [BERKAS_KB_PLATFORM.shopee]: 'Shopee',
};

/**
 * Berkas KB untuk satu deck, berurutan: umum dulu, lalu platform toko itu.
 * KB platform lain TIDAK ikut — rekomendasi khas TikTok Shop tidak boleh
 * bocor ke deck toko Shopee, dan sebaliknya.
 */
export function berkasKbUntuk(platform: PlatformDeck): readonly string[] {
  return [BERKAS_KB_UMUM, BERKAS_KB_PLATFORM[platform]];
}

/**
 * Potong satu berkas KB per judul `## `. `awalan` (mis. "TikTok Shop") ditaruh di
 * depan judul supaya model tahu lingkup tiap potongan. Potongan tanpa isi dibuang.
 */
export function potongKb(teks: string, awalan: string): PotonganKb[] {
  const bersih = teks.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const keluar: PotonganKb[] = [];
  let judul: string | null = null;
  let baris: string[] = [];
  const tutup = (): void => {
    if (judul === null) return;
    const isi = baris.join('\n').trim();
    if (isi !== '') keluar.push({ judul: `${awalan} — ${judul}`, isi });
  };
  for (const b of bersih.split('\n')) {
    const m = /^## +(.+?)\s*$/.exec(b);
    if (m) {
      tutup();
      judul = m[1];
      baris = [];
    } else if (judul !== null) {
      baris.push(b.trimEnd());
    }
  }
  tutup();
  return keluar;
}

/**
 * Rakit KB untuk satu platform dari pembaca berkas. Urutan tetap (berkas, lalu
 * urutan judul di berkas) — prasyarat prompt deterministik dan cache prompt.
 */
export function rakitKb(platform: PlatformDeck, baca: (namaBerkas: string) => string): PotonganKb[] {
  return berkasKbUntuk(platform).flatMap((nama) => potongKb(baca(nama), AWALAN_KB[nama] ?? nama));
}
