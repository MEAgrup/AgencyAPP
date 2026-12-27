/**
 * Pemanggil model untuk isian narasi Master Deck (M23 §4.4, keputusan
 * `docs/decisions/2026-12-22-m23-isian-narasi-ai.md`).
 *
 * Satu-satunya tempat CDPS memanggil API model bahasa. Mati secara bawaan
 * (fail-closed): butuh `MASTERDECK_LLM_ENABLED=1` DAN `ANTHROPIC_API_KEY`.
 * Aturan isi, daftar bidang, dan saringan keluaran ada di mesin murni
 * `@cdps/core` `masterdeck/llm.ts` — berkas ini hanya mengirim prompt yang
 * sudah jadi dan mengembalikan teks JSON + pemakaian token.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { masterdeck as md } from '@cdps/core';
import { masterdeck } from '@cdps/domain';

/** Model bawaan (arahan pemilik 2026-12-22: Sonnet). Bisa diganti lewat env tanpa rilis. */
export const MODEL_MASTERDECK_LLM = 'claude-sonnet-5-6';

/** `maxDuration` rute pemanggil (detik) — narasi satu deck selesai jauh di bawah ini. */
export const MASTERDECK_LLM_MAX_DURASI_DETIK = 300;

const terisi = (x: string | undefined): boolean => typeof x === 'string' && x.trim() !== '';

export function masterDeckLlmAktif(): boolean {
  return process.env.MASTERDECK_LLM_ENABLED === '1' && terisi(process.env.ANTHROPIC_API_KEY);
}

export function modelMasterDeckLlm(): string {
  return terisi(process.env.MASTERDECK_LLM_MODEL) ? (process.env.MASTERDECK_LLM_MODEL as string).trim() : MODEL_MASTERDECK_LLM;
}

/** Fitur belum diaktifkan di environment ini → 503 berpesan BI (`lib/http.ts`). */
export class MasterDeckAiMatiError extends Error {
  constructor() {
    super(md.MSG_MD.aiMati);
    this.name = 'MasterDeckAiMatiError';
  }
}

/** Folder KB relatif terhadap akar repo — satu-satunya sumber isi KB (teks TIDAK ditanam di kode). */
const DIR_KB = ['docs', 'masterdeck-kb'] as const;

/**
 * Direktori KB: `MASTERDECK_KB_DIR` bila di-set, selain itu dicari naik dari cwd
 * (akar repo / `apps/api`) — pola yang sama dengan template kontrak. Di Vercel
 * berkasnya ikut bundle lewat `outputFileTracingIncludes` (`next.config.ts`).
 */
function cariDirKb(): string {
  const env = process.env.MASTERDECK_KB_DIR;
  if (terisi(env)) return (env as string).trim();
  let d = resolve(process.cwd());
  for (let i = 0; i < 6; i++) {
    const c = join(d, ...DIR_KB);
    if (existsSync(join(c, md.BERKAS_KB_UMUM))) return c;
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  throw new Error('direktori basis pengetahuan Master Deck (docs/masterdeck-kb) tidak ditemukan');
}

/** Berkas KB tidak berubah selama satu deployment — dibaca sekali per platform per proses. */
const cacheKb = new Map<string, readonly md.PotonganKb[]>();

/**
 * Basis pengetahuan untuk rekomendasi (keputusan
 * `docs/decisions/2026-12-27-m23-kb-master-deck.md`): sari KB-Ecommerce di
 * `docs/masterdeck-kb/` — berkas umum + berkas platform toko deck itu saja.
 *
 * Berkas tidak terbaca ⇒ dicatat ke log server dan pengisian jalan TANPA KB
 * (perilaku sebelum KB disambungkan), bukan gagal: narasi dari data toko tetap
 * sah, dan `jumlah_kb: 0` di audit `master_deck.diisi_ai` menandai kejadiannya.
 * Kegagalan tidak di-cache, supaya panggilan berikutnya mencoba lagi.
 */
export function muatKbMasterDeck(platform: md.PlatformDeck): readonly md.PotonganKb[] {
  const dir = terisi(process.env.MASTERDECK_KB_DIR) ? (process.env.MASTERDECK_KB_DIR as string).trim() : '';
  const kunci = `${dir}|${platform}`;
  const ada = cacheKb.get(kunci);
  if (ada) return ada;
  try {
    const akar = cariDirKb();
    const kb = md.rakitKb(platform, (nama) => readFileSync(join(akar, nama), 'utf8'));
    if (kb.length === 0) throw new Error(`berkas KB untuk platform ${platform} tidak memuat satu potongan pun`);
    cacheKb.set(kunci, kb);
    return kb;
  } catch (e) {
    console.error('[masterdeck-llm] basis pengetahuan tidak terbaca — narasi disusun tanpa KB:', e instanceof Error ? e.message : e);
    return [];
  }
}

export const panggilModelMasterDeck: masterdeck.PemanggilLlm = async ({ system, user, skema }) => {
  const client = new Anthropic();
  const model = modelMasterDeckLlm();
  try {
    // Streaming + finalMessage: keluaran + penalaran bisa panjang; menghindari batas waktu HTTP.
    const pesan = await client.beta.messages
      .stream({
        model,
        max_tokens: 32000,
        // Penolakan pengaman dialihkan server ke model cadangan, bukan menggagalkan permintaan.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: skema as Record<string, unknown> } },
        // Aturan + basis pengetahuan sama untuk semua klien di platform yang sama → kandidat cache prompt.
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
      })
      .finalMessage();
    if (pesan.stop_reason !== 'end_turn') {
      console.error('[masterdeck-llm] keluaran tidak terpakai, stop_reason =', pesan.stop_reason);
      throw new masterdeck.GalatLlm(md.MSG_MD.aiGagal, String(pesan.stop_reason));
    }
    const teks = pesan.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return {
      teks,
      pemakaian: {
        // `pesan.model` = model yang benar-benar melayani (bisa model cadangan).
        model: pesan.model,
        tokenMasuk: pesan.usage.input_tokens,
        tokenKeluar: pesan.usage.output_tokens,
        tokenCacheBaca: pesan.usage.cache_read_input_tokens ?? 0,
        tokenCacheTulis: pesan.usage.cache_creation_input_tokens ?? 0,
      },
    };
  } catch (e) {
    if (e instanceof masterdeck.GalatLlm) throw e;
    if (e instanceof Anthropic.APIError) {
      // Rincian penyedia hanya ke log server; klien menerima pesan BI generik.
      console.error('[masterdeck-llm] galat API model:', e.status, e.message);
      throw new masterdeck.GalatLlm(md.MSG_MD.aiGagal, `http_${e.status ?? 'x'}`);
    }
    throw e;
  }
};
