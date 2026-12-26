// The words around a sentence: one sentence out of its paragraph is hard to judge, and may already be
// answered by the one beside it (phone test, 26 Dec 2026). Pure.
import { citationsInside } from './claimStrength.js';
import { joinLines, wholeSentences } from './claimneeds.js';

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Every paragraph of a paper as its sentences, read once for many questions. */
export const paragraphsRead = (text) => joinLines(citationsInside(text)).map(wholeSentences).filter((l) => l.length);

/** { before, after, all }: up to `span` sentences on each side of it in its own paragraph, and the paragraph; null when it is not there. */
export function around(paras, sentence, span = 2) {
  const want = flat(sentence);
  if (!want) return null;
  for (const list of paras) {
    const at = list.findIndex((s) => flat(s) === want || (want.length > 40 && flat(s).includes(want)));
    if (at < 0) continue;
    return { before: list.slice(Math.max(0, at - span), at).join(' '), after: list.slice(at + 1, at + 1 + span).join(' '), more: at > span || at + 1 + span < list.length, all: list.join(' ') };
  }
  return null;
}
