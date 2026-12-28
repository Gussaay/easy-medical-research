// Editor tools taken from the Docteris study (23 Dec 2026): superscript and subscript,
// replace as tracked changes, inserting a citation, live citation alerts, and a readiness
// list before the Word file is made. They work on the same tracked document as the rest
// of the editor (tracked.js), so every change stays a change he can accept or reject.
// Pure functions, tested.
import { editPara } from './tracked.js';
import { citedNumbers, groupNumbers } from './verifier.js';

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
export function insertCitation(text, at, n) {
  const s = String(text || '');
  const before = s.slice(0, at);
  const after = s.slice(at);
  const join = before.match(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]\s*$/);
  if (join) {
    const start = before.length - join[0].length;
    if (groupNumbers(join[1]).includes(Number(n))) return { text: s, at };
    const mark = `[${join[1]},${n}]`;
    return { text: before.slice(0, start) + mark + after, at: start + mark.length };
  }
  const space = before && !/\s$/.test(before) ? ' ' : '';
  const mark = `${space}[${n}]`;
  return { text: before + mark + after, at: before.length + mark.length };
}

const CLAIM = /\b(studies|previous (?:studies|research)|reported|has been shown|is known|evidence|according to|prevalence (?:of|in)|worldwide|globally|leading cause)\b/i;

/**
 * Alerts for one paragraph as it is written: a citation past the reference list,
 * and a sentence that reports what others found with no citation.
 */
export function citationAlerts(text, references = 0) {
  const alerts = [];
  const s = String(text || '');
  const count = Array.isArray(references) ? references.length : references;
  if (count > 0) {
    const numbers = new Set(Array.isArray(references)
      ? references.map((r) => r.number) : Array.from({ length: count }, (_, i) => i + 1));
    const { order } = citedNumbers(s, Math.max(...numbers));
    const over = [...new Set(order.filter((n) => !numbers.has(n)))];
    if (over.length) alerts.push({ kind: 'past', en: `Citation ${over.join(', ')} is not in your reference list of ${count}.`, ar: `الإحالة ${over.join('، ')} ليست في قائمة مراجعك (${count}).` });
  }
  const sentences = s.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const bare = sentences.filter((x) => CLAIM.test(x) && !/\[\d|\([A-Z][^()]*\d{4}/.test(x) && !/\b(this study|our study|we found|in this study)\b/i.test(x));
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
