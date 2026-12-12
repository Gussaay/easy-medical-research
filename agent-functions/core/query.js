import { AR_EN, EN_SYN } from './synonyms.js';
import { foldArabic, terms, words } from './text.js';

const AR_KEYS = Object.keys(AR_EN).sort((a, b) => b.length - a.length);

export const isArabic = (s) => /[؀-ۿ]/.test(String(s || ''));

/**
 * English keyword terms for a question in either language. Arabic phrases are
 * looked up longest first in AR_EN; Latin words already in the question
 * (drug names, acronyms) are kept; English synonyms are added once.
 */
export function keywordTerms(question) {
  let rest = ` ${foldArabic(String(question || '')).replace(/[؟?،,.:;!()]/g, ' ').replace(/\s+/g, ' ')} `;
  const english = [];
  if (isArabic(rest)) {
    for (const k of AR_KEYS) {
      const re = new RegExp(`(^|\\s|و|ب|ال|لل|ل)${k}(?=\\s)`, 'g');
      if (re.test(rest)) { english.push(AR_EN[k]); rest = rest.replace(re, ' '); }
    }
  }
  const base = [...english.join(' ').split(/\s+/), ...words(rest).filter((w) => /[a-z0-9]/.test(w))].join(' ');
  const out = terms(base);
  const extra = [];
  for (const w of words(base)) if (EN_SYN[w]) extra.push(...terms(EN_SYN[w]));
  return [...new Set([...out, ...extra])];
}
