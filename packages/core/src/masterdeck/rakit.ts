/** M23 — rakit dokumen baru dari sumber: templat sesuai mode, lalu pengisi datanya. */
import { dokTemplat } from './dok';
import { isiDariSumber } from './isi-data';
import { isiLiteDariSumber } from './lite/isi-data';
import type { SumberDeck } from './sumber';
import type { DokDeck, ModeDeck } from './types';

export function rakitDok(mode: ModeDeck, s: SumberDeck): DokDeck {
  return mode === 'lite' ? isiLiteDariSumber(dokTemplat('lite', s.platform), s) : isiDariSumber(dokTemplat(mode), s);
}
