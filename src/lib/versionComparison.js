// Read-only, local comparison of text versions. Section spans preserve the
// document order, including repeated section headings and the front matter.
import { docxXmlToText, sectionSpans } from './manuscript.js';
import { wordDiff } from './tracked.js';
import { cleanHeading } from './paperheadings.js';

const normal = (s) => String(s ?? '').replace(/\r\n?/g, '\n');
const words = (s) => (normal(s).match(/\S+/g) || []).length;
const ownSections = (text) => {
  const seen = new Map();
  return sectionSpans(normal(text)).filter(s => s.full.trim()).map((s, index) => {
    const heading = cleanHeading(s.heading || '');
    // Canonical ids match equivalent headings, with occurrence counters for
    // repeats. If a canonical id occurs more than once, pair by heading first.
    const base = JSON.stringify([s.id, heading]);
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    return { ...s, key: JSON.stringify([base, occurrence]), index, words: words(s.full) };
  });
};

/** Compare without writing any version to the project. Sections may move. */
export function compareVersions(before, after) {
  const old = ownSections(before), next = ownSections(after);
  const byKey = new Map(old.map(s => [s.key, s]));
  const matched = new Set();
  const result = [];
  const unmatchedNext = next.filter(s => !byKey.has(s.key));
  for (const s of next) {
    let prior = byKey.get(s.key);
    if (!prior) {
      const possible = old.filter(o => !matched.has(o.key) && !next.some(n => n.key === o.key) && o.id === s.id);
      // Pair a changed section heading with its canonical counterpart only
      // when it is unambiguous on both sides.
      if (possible.length === 1 && unmatchedNext.filter(n => n.id === s.id).length === 1) prior = possible[0];
    }
    if (prior) matched.add(prior.key);
    result.push({ key: s.key, title: s.heading || prior?.heading || '', before: prior?.full || '', after: s.full,
      beforeWords: prior?.words || 0, afterWords: s.words,
      status: !prior ? 'added' : prior.full === s.full ? 'same' : 'changed', oldIndex: prior?.index ?? -1, index: s.index });
  }
  for (const s of old) if (!matched.has(s.key)) result.push({ key: 'removed:' + s.key, title: s.heading, before: s.full, after: '', beforeWords: s.words, afterWords: 0, status: 'removed', oldIndex: s.index, index: -1 });
  const paired = result.filter(s => s.oldIndex >= 0 && s.index >= 0);
  // A previous/new rank difference on the common subsequence is a conservative
  // reorder signal, unaffected by new or deleted sections.
  const orderChanged = paired.some((s, i) => i && s.oldIndex < paired[i - 1].oldIndex);
  return { sections: result, beforeWords: words(before), afterWords: words(after), orderChanged,
    changed: result.filter(s => s.status !== 'same').length,
    beforeNormalized: normal(before), afterNormalized: normal(after) };
}

// Keep both versions losslessly reconstructable, even when a large change
// would exceed the existing word-diff LCS budget (400,000 tokens squared).
export function sectionWordDiff(before, after) {
  const old = normal(before), next = normal(after);
  const x = old.match(/\s+|\S+/g) || [], y = next.match(/\s+|\S+/g) || [];
  let start = 0, end = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  const a = x.slice(start, x.length - end), b = y.slice(start, y.length - end);
  const coarse = a.length * b.length > 400000;
  const middle = coarse ? [['-', a.join('')], ['+', b.join('')]] : wordDiff(a.join(''), b.join(''));
  const ops = [['=', x.slice(0, start).join('')], ...middle, ['=', end ? x.slice(x.length - end).join('') : '']].filter(([, text]) => text !== '');
  return { ops, coarse, added: ops.reduce((n, [op, t]) => n + (op === '+' ? words(t) : 0), 0), removed: ops.reduce((n, [op, t]) => n + (op === '-' ? words(t) : 0), 0) };
}

export const versionKey = (draft, index) => draft.id || `legacy:${draft.at}:${draft.hash || ''}:${index}`;

/** Never silently evict the author's named versions. */
export function appendVersion(list, draft, cap) {
  if (draft.stage === 'Automatic save' && list.at(-1)?.hash === draft.hash) return null;
  const next = [...list, draft];
  while (next.length > cap) {
    const k = next.findIndex((x, i) => i > 0 && i < next.length - 1 && x.stage === 'Automatic save');
    if (k < 0) {
      if (draft.stage === 'Automatic save') return null;
      throw new Error('Saved version limit reached. Export and remove an older draft before saving a new one.');
    }
    next.splice(k, 1);
  }
  return next;
}

/** Extract just the Word document XML. Never load pictures or transmit any content. */
export async function readVersionText(file) {
  if (!/\.(docx|txt|md)$/i.test(file.name || '')) throw new Error('Choose a DOCX, TXT or MD file.');
  if (!/\.docx$/i.test(file.name)) return file.text();
  const { unzipSync } = await import('fflate');
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (entry.name !== 'word/document.xml') return false;
      if (entry.originalSize > 20 * 1024 * 1024) throw new Error('The document text is too large for comparison.');
      return true;
    },
  });
  const xml = parts['word/document.xml'];
  if (!xml) throw new Error('The Word document has no readable text.');
  return docxXmlToText(new TextDecoder().decode(xml), []);
}
