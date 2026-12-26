// What was done with each suggestion, kept with the project: every one that was added stays in the list as
// one folded row with its badge, on every visit, so its author can open it, change it, undo it or check it
// again (Dr Qusay, 26 Dec 2026: "list that collapsed after added or left with badge so user can return and
// change it or recheck it").
import { getStore, setStore, uid } from './store.js';
import { applyFix } from './tracked.js';

export const handledKey = (id) => `handled:${id}`;
const MOST = 400;
const MOST_CHARS = 300000;
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const flatText = flat;
export const inWords = flat;
const cut = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) : t; };

/** One row. f: the suggestion; words: what went in; steps: the undo steps it made; part: the chapter it stands in. */
export function rowOf(f, { words: given = '', fix = null, steps = [], part = '', said = '', at = Date.now() } = {}) {
  const asked = fix || f.fix || null;
  // The same change in one place only is one sentence for another.
  const change = asked?.kind === 'many' && asked.list?.length === 1 ? asked.list[0] : asked;
  const words = given || (change !== asked ? change.text : '') || '';
  const before = f.quote || (change?.kind === 'replace' ? change.find : '') || '';
  // Only one sentence for another, or one new text, can be put back by its words when its step is not there any more.
  const review = f.kind === 'review';
  const single = Boolean(String(words).trim()) && before.length <= 1500 && words.length <= 4000 && (review || !change || (['replace', 'append', 'statement', 'section'].includes(change.kind) && !change.also?.length));
  return {
    k: uid(), id: f.id, line: f.line || '', check: f.check || f.line || '', kind: f.kind || '', at, part, en: cut(f.en, 200), ar: cut(f.ar || f.en, 200),
    ...(f.placeEn ? { placeEn: f.placeEn, placeAr: f.placeAr } : {}), ...(f.whyEn ? { whyEn: cut(f.whyEn, 300), whyAr: cut(f.whyAr || f.whyEn, 300) } : {}),
    before: cut(before, 1500), words: cut(words, 4000), steps: steps.filter(Boolean), single, ...(f.optional ? { optional: true } : {}), ...(said ? { said: cut(said, 300) } : {}),
    ...(review ? { review: { key: f.unitKey, id: f.itemId, edited: f.item?.edited ?? null } } : {}),
  };
}

/** The rows with new ones in front of them; the oldest go first when there are too many to keep. */
export function withRows(rows, more) {
  let out = [...more, ...rows].slice(0, MOST);
  while (out.length > 1 && JSON.stringify(out).length > MOST_CHARS) out = out.slice(0, Math.ceil(out.length * 0.8));
  return out;
}

export const readRows = (id) => read(id).rows;
const read = (id) => { const v = getStore(handledKey(id), null); return v && Array.isArray(v.rows) ? v : { rows: [] }; };
/** The rows of this paper; a new paper uploaded over it (another `paperAt`) starts with none. */
export const rowsIn = (value, paperAt) => (value && Array.isArray(value.rows) && (value.paperAt || 0) === (paperAt || 0) ? value.rows : []);
export function addRows(id, paperAt, more) {
  if (more.length) setStore(handledKey(id), { paperAt: paperAt || 0, rows: withRows(rowsIn(read(id), paperAt), more) });
}
export function dropRows(id, keys) {
  const now = read(id);
  const gone = new Set(keys);
  if (now.rows.some((r) => gone.has(r.k))) setStore(handledKey(id), { ...now, rows: now.rows.filter((r) => !gone.has(r.k)) });
}
export function changeRow(id, k, change) {
  const now = read(id);
  setStore(handledKey(id), { ...now, rows: now.rows.map((r) => (r.k === k ? { ...r, ...change } : r)) });
}

/** Whether what a row put in is still in the text (its opening words are looked for). text: flatText() of the document. */
export const stands = (row, text) => (flat(row.words) ? text.includes(flat(row.words).slice(0, 80)) : Boolean(row.steps.length));

/** The rows still worth showing: one undone in the editor is an ordinary suggestion again. steps: the ids of the undo steps kept. */
export function rowsNow(rows, steps, text) {
  return rows.filter((r) => r.steps.some((s) => steps.has(s)) || (r.words && stands(r, text)) || (r.single && r.before && !text.includes(flat(r.before).slice(0, 80))));
}

/** The document without what a row put in, found by its words. Throws when they are not there any more. */
export function takeBack(doc, row) {
  if (!row.single) throw new Error('The document has changed since. Undo it in the editor.');
  const want = flat(row.words);
  const now = (p) => (p.t === undefined ? p.o : p.t);
  if (!row.before) {
    const own = doc.paras.find((p) => !p.o && flat(now(p)) === want);
    if (own) return { ...doc, paras: doc.paras.filter((p) => p !== own), at: Date.now() };
  }
  if (!doc.paras.some((p) => flat(now(p)).includes(want))) throw new Error('Those words have been changed since, so there is nothing to put back.');
  return applyFix(doc, { kind: 'replace', find: row.words, text: row.before, exact: true, why: `Undone: ${row.en}` }).doc;
}

/** Other words in place of what a row put in, as a tracked change. */
export function reword(doc, row, words) {
  const want = flat(row.words);
  if (!doc.paras.some((p) => flat(p.t === undefined ? p.o : p.t).includes(want))) throw new Error('Those words have been changed since. Change them in the document.');
  return applyFix(doc, { kind: 'replace', find: row.words, text: words, exact: true, why: `Changed again: ${row.en}` }).doc;
}

/** What a fresh check says about a row: { stands, found } where found are the open findings in its words. */
export function recheck(row, check, text) {
  const own = flat(row.words);
  const open = (check?.findings || []).filter((f) => !f.left && !f.optional);
  const touch = (q) => { const x = flat(q); return x.length > 12 && own.length > 12 && (own.includes(x) || x.includes(own)); };
  return { stands: stands(row, text), found: open.filter((f) => f.id === row.id || touch(f.quote) || (f.fix?.kind === 'replace' && touch(f.fix.find))) };
}
