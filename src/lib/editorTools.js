// Editor tools taken from the Docteris study (23 Dec 2026): superscript and subscript,
// replace as tracked changes, inserting a citation, live citation alerts, and a readiness
// list before the Word file is made. They work on the same tracked document as the rest
// of the editor (tracked.js), so every change stays a change he can accept or reject.
// Pure functions, tested.
import { editPara } from './tracked.js';
import { matchCitations, scanCitations } from './citationEngine.js';
import { existingReferenceMarker } from './cite.js';
import { needOf, wholeSentences, sentencesNeedingSource } from './claimneeds.js';

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' };

/** The text as superscript (m², 10⁹) or subscript (CO₂, HbA₁c); characters with no such form stay as they are. */
export const toSuper = (s) => [...String(s || '')].map((c) => SUP[c] || c).join('');
export const toSub = (s) => [...String(s || '')].map((c) => SUB[c] || c).join('');

const cur = (p) => (p.t === undefined ? p.o : p.t);
const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** How many times `find` is in the document's current text. */
export function countMatches(doc, find, { caseSensitive = false } = {}) {
  if (!doc || !find) return 0;
  const re = new RegExp(escape(find), caseSensitive ? 'g' : 'gi');
  return doc.paras.reduce((n, p) => n + (String(cur(p)).match(re) || []).length, 0);
}

/**
 * Replaces every `find` with `replace`, each paragraph as a tracked change.
 * Table rows keep their | marks. Returns { doc, count, paras }.
 */
export function replaceAll(doc, find, replace, { caseSensitive = false, by = 'You', why = '' } = {}) {
  if (!doc || !find) return { doc, count: 0, paras: 0 };
  const re = new RegExp(escape(find), caseSensitive ? 'g' : 'gi');
  let out = doc;
  let count = 0;
  let paras = 0;
  for (const p of doc.paras) {
    const now = String(cur(p));
    const hits = now.match(re);
    if (!hits) continue;
    const next = now.replace(re, () => replace);
    if (now.includes('|') && (now.match(/\|/g) || []).length !== (next.match(/\|/g) || []).length) continue;
    count += hits.length;
    paras += 1;
    out = editPara(out, p.id, next, { by, why: why || `Replaced "${find}" with "${replace}"` });
  }
  return { doc: out, count, paras };
}

/** A citation marker put in at the cursor, joined to the one just before it: "[3]" then 4 gives "[3,4]". */
export function insertCitation(text, at, n, { style = 'bracket', ref = { number: n } } = {}) {
  const s = String(text || '');
  const before = s.slice(0, at);
  const after = s.slice(at);
  const marker = existingReferenceMarker(ref, style);
  if (!marker) return { text: s, at };
  const groups = scanCitations(before, { parenMode: style === 'paren' }).groups;
  const last = groups.at(-1);
  if (last && !before.slice(last.end).trim()) {
    if (last.raw === marker || last.nums?.includes(Number(n)) && last.kind === style) return { text: s, at };
    if (last.kind === style && last.nums && style !== 'author-year') {
      const mark = `${last.raw.slice(0, -1)},${n}${last.raw.at(-1)}`;
      return { text: before.slice(0, last.start) + mark + after, at: last.start + mark.length };
    }
  }
  const space = before && !/\s$/.test(before) ? ' ' : '';
  const mark = `${space}${marker}`;
  return { text: before + mark + after, at: before.length + mark.length };
}

/** Alerts use the same match and claim engines as the full paper review.
 * Single-paragraph editors can borrow the document's detected style. */
export function citationAlerts(text, references = 0, documentText = '') {
  const s = String(text || '');
  const list = Array.isArray(references) ? references : Array.from({ length: references }, (_, i) => ({ number: i + 1 }));
  const count = list.length;
  const alerts = [];
  const parenMode = scanCitations(documentText || s, { maxListed: Math.max(0, ...list.map((r) => r.number)) }).paren;
  const match = matchCitations(s, list, { parenMode });
  const over = [...match.missingNumbers, ...match.missingAuthors.map((a) => `${a.author} ${a.year}${a.suffix}`)];
  if (count > 0 && over.length) alerts.push({ kind: 'past', en: `Citation ${over.join(', ')} is not in your reference list of ${count}.`, ar: `الإحالة ${over.join('، ')} ليست في قائمة مراجعك (${count}).` });
  if (match.ambiguous.length || match.ambiguousAuthors.length) alerts.push({ kind: 'ambiguous', en: 'Confirm the meaning or source of the uncertain citation before editing.', ar: 'تحقق من معنى الإحالة غير المؤكدة أو مصدرها قبل التعديل.' });
  const bare = sentencesNeedingSource(s, { parenMode }).map((x) => x.text);
  // A nearby citation that does not identify any listed source cannot
  // substantiate the preceding factual claim. Keep that claim visible.
  if (over.length) for (const sentence of wholeSentences(s)) {
    if (!bare.includes(sentence) && needOf(sentence, '', parenMode)) bare.push(sentence);
  }
  if (bare.length) alerts.push({ kind: 'uncited', en: `${bare.length === 1 ? 'A sentence reports' : `${bare.length} sentences report`} what others found with no citation.`, ar: `${bare.length === 1 ? 'جملة تذكر' : `${bare.length} جمل تذكر`} ما وجده غيرك دون إحالة.`, quote: bare[0] });
  return alerts;
}

/** What still needs him before the Word file goes out: [{ key, n, en, ar }], only the ones with something in them. */
export function readiness(doc, { across = 0 } = {}) {
  if (!doc) return [];
  const paras = doc.paras.map(cur);
  const text = paras.join('\n');
  const changes = doc.paras.filter((p) => p.t !== undefined && p.t !== p.o).length;
  const holes = (text.match(/\[(?:number|name(?: of [^\]]{1,40})?|ADD:[^\]]{0,80}|STATE:[^\]]{0,80}|citation needed|insert [^\]]{1,40}|cite)\]/gi) || []).length;
  const out = [
    { key: 'changes', n: changes, en: `${changes} tracked ${changes === 1 ? 'change waits' : 'changes wait'} for your accept or reject`, ar: `${changes} تعديلات متتبَّعة تنتظر قبولك أو رفضك` },
    { key: 'holes', n: holes, en: `${holes} ${holes === 1 ? 'gap is' : 'gaps are'} still to fill, such as [citation needed]`, ar: `${holes} فراغات ما زالت تنتظر الملء مثل [citation needed]` },
    { key: 'across', n: across, en: `${across} ${across === 1 ? 'difference' : 'differences'} between the parts, in the writing check`, ar: `${across} اختلافات بين الأجزاء في فحص الكتابة` },
  ];
  return out.filter((x) => x.n > 0);
}
