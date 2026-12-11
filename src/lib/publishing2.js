// Second wave of publishing ideas, from the same research:
// JANE-style abstract matching, EndNote-style reference-based journal
// suggestions, double-blind anonymising, and statcheck-style
// p-value sanity checks. Pure functions — tested.

const STOP = new Set(('the and for with from this that were was are has have had not but all can '
  + 'between among during after before into than then such other more most also using used use '
  + 'study studies patients children results methods background objective conclusion conclusions').split(' '));

export function topTerms(text, limit = 8) {
  const counts = new Map();
  for (const word of text.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/)) {
    if (word.length < 4 || STOP.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
}

/** Match score 0–100: abstract terms vs journal title/subjects. */
export function matchScore(abstract, journal) {
  const terms = topTerms(abstract, 12);
  if (!terms.length) return 0;
  const haystack = `${journal.title} ${(journal.subjects || []).join(' ')}`.toLowerCase();
  const hits = terms.filter((term) => haystack.includes(term)).length;
  return Math.round((hits / terms.length) * 100);
}

/** EndNote Manuscript Matcher idea: journals your own references
 *  (here: saved library) publish in most — where your field lives. */
export function fieldJournals(library) {
  const counts = new Map();
  for (const paper of library) {
    const journal = (paper.journal || '').trim();
    if (journal) counts.set(journal, (counts.get(journal) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([journal, count]) => ({ journal, count }));
}

/** Double-blind anonymiser: strip emails, ORCID, affiliations lines,
 *  acknowledgements and self-identifying phrases. */
export function anonymize(text, names = []) {
  let out = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email removed]')
    .replace(/\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g, '[ORCID removed]')
    .replace(/^.*\b(university|hospital|institute|faculty|department of|ministry of)\b.*$/gim,
      '[affiliation removed]')
    .replace(/acknowledgements?[\s\S]*?(?=\n\s*\n|\breferences\b|$)/i, '[acknowledgements removed for blind review]')
    .replace(/\b(our previous (study|work)|we previously (reported|published|showed))\b/gi,
      'a previous study');
  for (const name of names.filter(Boolean)) {
    out = out.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[author]');
  }
  return out;
}

/** statcheck-lite: flag p-values whose wording contradicts them. */
export function statCheck(text) {
  const flags = [];
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const pMatch = sentence.match(/\bp\s*[=<]\s*(0?\.\d+)/i);
    if (!pMatch) continue;
    const p = Number(pMatch[1]);
    const saysSignificant = /\bsignificant(ly)?\b/i.test(sentence)
      && !/\bnot significant|non-?significant|no significant/i.test(sentence);
    const saysNot = /\bnot significant|non-?significant|no significant|did not (reach|achieve) significance/i.test(sentence);
    if (p >= 0.05 && saysSignificant) {
      flags.push({ sentence: sentence.trim(), problem: `Called significant but p = ${pMatch[1]} (≥ 0.05)` });
    }
    if (p < 0.05 && saysNot) {
      flags.push({ sentence: sentence.trim(), problem: `Called not significant but p = ${pMatch[1]} (< 0.05)` });
    }
    if (/p\s*=\s*0\.000/i.test(sentence)) {
      flags.push({ sentence: sentence.trim(), problem: 'p = 0.000 is impossible — report p < 0.001' });
    }
  }
  return flags.slice(0, 10);
}
