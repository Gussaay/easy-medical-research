// The Arabic abstract of an English thesis or paper: found beside the English one, compared with it
// number by number, and put in after it. Pure functions, tested.
import { allIds, outline } from './outline.js';
import { editPara, insertAfter } from './tracked.js';
import { frontIds } from './front.js';

const cur = (p) => p.t ?? p.o;
const KEYWORDS = /^(key\s?words?|الكلمات المفتاحية|كلمات مفتاحية)\s*[:：]/i;

/** The numbers a text gives, written one way: Arabic digits, decimal marks and percent signs as in English. */
export function numbersOf(text) {
  const s = String(text || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/٬/g, ',').replace(/(\d),(?=\d{3}\b)/g, '$1');
  return [...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => String(Number(m[0])));
}

/** Numbers of one text that the other does not have: { lost: in English only, extra: in Arabic only }. */
export function numberGap(english, arabic) {
  const count = (list) => { const m = new Map(); list.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return m; };
  const en = count(numbersOf(english));
  const ar = count(numbersOf(arabic));
  return { lost: [...en.keys()].filter((x) => !ar.has(x)), extra: [...ar.keys()].filter((x) => !en.has(x)) };
}

/** { en: { key, ids, text }, ar: { key, ids, text } | null, wanted, gap } or null when there is no English abstract. */
export function abstracts(doc) {
  if (!doc) return null;
  const byId = new Map(doc.paras.map((p) => [p.id, cur(p)]));
  const tree = outline(doc);
  const read = (n) => { const ids = allIds(n).filter((id) => id !== n.key); return { key: n.key, ids, text: ids.map((id) => byId.get(id)).filter((t) => t && !KEYWORDS.test(t)).join('\n') }; };
  const en = tree.find((n) => n.kind === 'abstract' && !n.arabic && !/[\u0600-\u06FF]/.test(n.title || ''));
  if (!en) return null;
  const E = read(en);
  if (E.text.split(/\s+/).length < 25) return null;
  const node = tree.find((n) => n.arabic && (n.kind === 'abstract' || /ملخص|مستخلص|خلاصة/.test(n.title || '')));
  const ar = node ? read(node) : null;
  // A thesis carries both; a paper is asked for the Arabic one only when it already has it.
  const cover = frontIds(doc).cover.map((id) => byId.get(id)).join('\n');
  const thesis = /universit|thesis|dissertation|جامعة|رسالة/i.test(cover) || tree.filter((n) => /^chapter\b/i.test(n.title || '')).length >= 3;
  return { en: E, ar: ar?.text ? ar : null, wanted: thesis || Boolean(ar), gap: ar?.text ? numberGap(E.text, ar.text) : null };
}

/** What is left to do about it: 'missing', 'differs' or ''. */
export function arabicState(a) {
  if (!a || !a.wanted) return '';
  if (!a.ar) return 'missing';
  return a.gap.lost.length || a.gap.extra.length ? 'differs' : '';
}

/** The Arabic abstract put in after the English one, or over the one that is there, as tracked changes. */
export function putArabic(doc, text, meta = {}) {
  const a = abstracts(doc);
  const lines = String(text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean).filter((l) => !/^(الملخص|المستخلص|ملخص الدراسة)\s*:?$/.test(l));
  if (!a || !lines.length) return { doc, id: null };
  const m = { by: meta.by || 'Easy Medical Research', why: meta.why || 'Arabic abstract' };
  let d = doc;
  if (!a.ar) {
    const last = a.en.ids[a.en.ids.length - 1] || a.en.key;
    const h = insertAfter(d, last, 'الملخص', m);
    d = h.doc;
    let after = h.id;
    for (const l of lines) { const r = insertAfter(d, after, l, m); d = r.doc; after = r.id; }
    return { doc: d, id: h.id };
  }
  const byId = new Map(d.paras.map((p) => [p.id, cur(p)]));
  const ids = a.ar.ids.filter((id) => byId.get(id) && !KEYWORDS.test(byId.get(id)));
  ids.forEach((id, i) => { const next = lines[i] || ''; if (byId.get(id) !== next) d = editPara(d, id, next, m); });
  let after = ids[ids.length - 1] || a.ar.key;
  for (const l of lines.slice(ids.length)) { const r = insertAfter(d, after, l, m); d = r.doc; after = r.id; }
  return { doc: d, id: a.ar.key };
}
