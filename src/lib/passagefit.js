// What a suggestion really changes, said in words, and kept to the sentences it is about.
// (Phone test, 26 Dec 2026: "why red crossed text … while the title says just corrects the
// percentage", on a suggestion that also threw away three sentences of the part before.) Pure.
import { wholeSentences } from './claimneeds.js';

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const wordsIn = (s) => String(s || '').toLowerCase().match(/[a-z\u0600-\u06ff][a-z\u0600-\u06ff'-]{2,}/g) || [];
const LITTLE = new Set('the and for with was were are has have had that this these those from their its not but which who than then also been our into per all any may can there where when while each other such only both more most some one two three'.split(' '));
const big = (s) => [...new Set(wordsIn(s).filter((w) => !LITTLE.has(w)).map((w) => w.slice(0, 6)))];
const MEANT = /\b(?:remov|delet|cut|shorten|redundan|repeat|duplicat|condens|concise|trim|merge|combin|unnecessar|take out|wordy)/i;

/**
 * The passage and its new words without the sentences at either end that the new words say nothing of.
 * Those sentences stay in the paper as they are. why: when it says it takes something out, all is kept.
 */
export function onlyItsOwn(find, replace, why = '') {
  if (MEANT.test(why) || !flat(replace)) return find;
  const said = new Set(big(replace));
  let text = String(find);
  // A sentence belongs when a good part of its words are in the new text.
  const belongs = (s) => { const w = big(s); return w.length < 3 ? null : w.filter((x) => said.has(x)).length / w.length >= 0.34; };
  const list = wholeSentences(text);
  if (list.length > 1) {
    let a = 0;
    let b = list.length;
    while (a < b - 1 && belongs(list[a]) === false) a += 1;
    while (b > a + 1 && belongs(list[b - 1]) === false) b -= 1;
    if (a || b < list.length) {
      const from = text.indexOf(list[a]);
      const to = text.lastIndexOf(list[b - 1]) + list[b - 1].length;
      if (from >= 0 && to > from) text = text.slice(from, to);
    }
  }
  // A numbered heading run into the end of another sentence: the new text starts at the heading.
  const head = flat(replace).match(/^\d+(?:\.\d+)+\.?\s+[A-Z][a-z]+/);
  if (head) { const at = text.indexOf(head[0]); if (at > 0) text = text.slice(at); }
  return text;
}

const NUM = /\d+(?:[.,]\d+)*\s?%?/g;
const bare = (s) => String(s).replace(/\[\s*\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\s*\]/g, ' ');
const COUNTED = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
/** A text with its numbers written one way: 1,663 is 1663, "seven" is 7, and a raised citation ("infants.7") is no number. */
export const plainNumbers = (s) => String(s || '').replace(/(?<=\d)[,\u00A0\u202F ](?=\d{3}(?!\d))/g, '').replace(/(?<=[a-z)][.,;])\d{1,3}(?:[,–-]\d{1,3})*(?=\s|$)/g, '')
  .replace(new RegExp(`\\b(${COUNTED.slice(2).join('|')})\\b`, 'gi'), (w) => String(COUNTED.indexOf(w.toLowerCase())));
const numbers = (s) => (plainNumbers(bare(s)).match(NUM) || []).map((n) => { const x = n.replace(/\s/g, ''); return /^\d+\.\d+%?$/.test(x) ? `${Number(x.replace('%', ''))}${x.endsWith('%') ? '%' : ''}` : x; });
/** What stands before a number, so "Table 5" is told from "5". */
const named = (s) => [...bare(s).matchAll(/\b(Table|Figure|Fig\.)\s*\(?(\d+)/gi)].map((m) => `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}`);

/**
 * The change in numbers: { gone, fresh, tables } where gone are numbers taken out and fresh are
 * numbers put in, each once.
 */
export function numbersChanged(before, after) {
  const t1 = named(before);
  const t2 = named(after);
  const strip = (s) => bare(s).replace(/\b(?:Table|Figure|Fig\.)\s*\(?\d+/gi, ' ');
  const a = numbers(strip(before));
  const b = numbers(strip(after));
  // As values, not as words: a number said twice and now once is still there.
  const less = (x, y) => { const has = new Set(y); return [...new Set(x.filter((n) => !has.has(n)))]; };
  return { gone: less(a, b), fresh: less(b, a), tables: { gone: less(t1, t2), fresh: less(t2, t1) } };
}

/** The share of the words of a passage that a change touches, 0 to 1. */
export function shareChanged(before, after) {
  const a = flat(before).split(' ').filter(Boolean);
  const left = flat(after).split(' ').filter(Boolean);
  if (!a.length) return 1;
  let kept = 0;
  for (const w of a) { const k = left.indexOf(w); if (k >= 0) { kept += 1; left.splice(k, 1); } }
  return 1 - kept / a.length;
}

/** What a change does beyond its wording, as [en, ar] lines for the author: numbers, tables, sentences taken out. */
export function whatChanges(before, after) {
  const out = [];
  if (!flat(before) || !flat(after)) return out;
  const n = numbersChanged(before, after);
  const pair = (g, f) => {
    if (g.length === 1 && f.length === 1) { out.push([`${g[0]} becomes ${f[0]}`, `${g[0]} يصبح ${f[0]}`]); return; }
    if (g.length) out.push([`${g.join(', ')} ${g.length === 1 ? 'is' : 'are'} taken out`, `يُحذف ${g.join('، ')}`]);
    if (f.length) out.push([`${f.join(', ')} ${f.length === 1 ? 'is' : 'are'} new`, `جديد: ${f.join('، ')}`]);
  };
  // A percentage that takes the place of a percentage is one change; other new numbers are named apart.
  const pct = (l) => l.filter((x) => /%/.test(x));
  const rest = (l) => l.filter((x) => !/%/.test(x));
  pair(pct(n.gone), pct(n.fresh));
  pair(rest(n.gone), rest(n.fresh));
  for (const kind of ['Table', 'Figure', 'Fig.']) pair(n.tables.gone.filter((x) => x.startsWith(kind)), n.tables.fresh.filter((x) => x.startsWith(kind)));
  const lost = wholeSentences(before).length - wholeSentences(after).length;
  const wa = flat(before).split(' ').length;
  const wb = flat(after).split(' ').length;
  if (lost > 0 && wb < wa * 0.75) out.push([`${lost} ${lost === 1 ? 'sentence is' : 'sentences are'} joined or taken out`, `دُمجت أو حُذفت ${lost} جمل`]);
  return out;
}
