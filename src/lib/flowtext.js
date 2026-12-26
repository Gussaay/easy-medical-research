// Typing straight on the page, as in Word: what the page reads as after typing, turned into
// tracked changes of the document. No page needed here, so it is tested (flowtext.test.js).
import { uid } from './store.js';
import { isTableRow, makeRow } from './tables.js';
import { isHeading, wordDiff } from './tracked.js';
import { marksFor } from './layoutdoc.js';

/** How big a line is drawn: a heading by its words, but never the keywords line. */
export const levelOf = (text) => (isHeading(text) && !/^(key\s?words?|الكلمات المفتاحية)\s*[:：]/i.test(String(text).trim()) ? 2 : 0);

export const nowOf = (p) => p.t ?? p.o;

/** A paragraph as pieces to draw: [{ st: 'eq' | 'ins' | 'del', f, text }]. */
export function pieces(base, now, marks = [], track = true) {
  const ops = track && base !== now ? wordDiff(base, now) : [['=', now]];
  const out = [];
  let k = 0;
  const put = (st, f, c) => {
    const last = out[out.length - 1];
    if (last && last.st === st && last.key === f) last.text += c; else out.push({ st, key: f, f: f ? JSON.parse(f) : null, text: c });
  };
  for (const [op, text] of ops) {
    if (op === '-') { put('del', '', text); continue; }
    const st = op === '+' ? 'ins' : 'eq';
    if (!marks.length) { put(st, '', text); k += text.length; continue; }
    for (let i = 0; i < text.length; i += 1, k += 1) {
      const f = marks.reduce((acc, m) => (k >= m.s && k < m.e ? { ...acc, ...m.f } : acc), null);
      put(st, f ? JSON.stringify(f) : '', text[i]);
    }
  }
  return out.map(({ st, f, text }) => ({ st, f, text }));
}

/** Pieces of text with a look, [{ text, f }], as marks on that text. */
export function marksOf(runs) {
  const out = [];
  let at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    const keys = r.f ? Object.keys(r.f) : [];
    if (keys.length && end > at) {
      const last = out[out.length - 1];
      if (last && last.e === at && JSON.stringify(last.f) === JSON.stringify(r.f)) last.e = end; else out.push({ s: at, e: end, f: r.f });
    }
    at = end;
  }
  return out;
}

const plainMarks = (list) => JSON.stringify((list || []).map((m) => [m.s, m.e, Object.entries(m.f).sort()]));

/** The look of a paragraph after typing: moved with its words, and only written when it says something. */
function lookAfter(old, text, marks) {
  const before = marksFor(old, text);
  if (plainMarks(marksOf(flat(before, text))) === plainMarks(marks)) return old;
  const next = { ...old, txt: text, marks };
  if (!marks.length) { delete next.marks; delete next.txt; }
  return next;
}
// Marks laid over each other, as one list without overlaps.
function flat(marks, text) {
  return pieces('', text, marks, false).map((r) => ({ text: r.text, f: r.f }));
}

/**
 * The document after typing. drawn: Map of id to the text the page last showed for it, for every
 * paragraph on the page. blocks: what the page holds now, in order: [{ id, text, marks }] or
 * [{ id, cells: [{ text, marks }] }] for a table row, [{ id, figure: true }] for a figure.
 * An id seen twice is a paragraph that was split; one that is missing was deleted.
 * Returns { doc, ids, touched }: ids[i] is the id of blocks[i] ('' for a new empty line, not saved yet).
 */
export function foldTyping(doc, drawn, blocks, meta = {}) {
  const by = meta.by || 'You';
  const why = meta.why || 'Your edit';
  const at = Date.now();
  const paras = new Map(doc.paras.map((p) => [p.id, p]));
  const fmt = { ...(doc.fmt || {}) };
  // A paragraph split in two: the first part with words in it keeps its place in the document.
  const owner = new Map();
  blocks.forEach((b, i) => {
    if (!b.id || !paras.has(b.id)) return;
    const had = owner.get(b.id);
    if (had === undefined || (!blocks[had].text && b.text && !b.cells)) owner.set(b.id, i);
  });
  let touched = 0;
  const setLook = (id, look) => { if (look !== fmt[id]) { if (look && Object.keys(look).length) fmt[id] = look; else delete fmt[id]; touched += 1; } };
  const edited = new Map();
  const ids = [];
  const fresh = new Map(); // id of the paragraph before -> new paragraphs after it
  let prev = null;
  blocks.forEach((b, i) => {
    const own = b.id && owner.get(b.id) === i;
    if (own) {
      const p = paras.get(b.id);
      const text = b.cells ? makeRow(b.cells.map((c) => c.text)) : b.text;
      if (!b.figure) {
        const was = drawn.get(b.id);
        // Only what was typed: a change made elsewhere to a paragraph nobody touched here stays.
        const moved = b.cells ? !sameCells(was, text) : was !== text;
        if (moved && nowOf(p) !== text) {
          const next = text === p.o ? { id: p.id, o: p.o } : { ...p, t: text, by, why, at };
          delete next.chain;
          edited.set(p.id, next);
          touched += 1;
        }
        const now = moved ? text : nowOf(p);
        if (b.cells) {
          const old = fmt[p.id];
          const cells = { ...(old?.cells || {}) };
          let diff = false;
          b.cells.forEach((c, k) => { const next = lookAfter(cells[k], c.text, c.marks || []); if (next !== cells[k]) { if (next && Object.keys(next).length) cells[k] = next; else delete cells[k]; diff = true; } });
          if (diff) setLook(p.id, { ...old, cells });
        } else if (now === b.text) setLook(p.id, lookAfter(fmt[p.id], b.text, b.marks || []));
      }
      ids.push(p.id);
      prev = p.id;
      return;
    }
    if (b.figure || b.cells || !String(b.text || '').trim()) { ids.push(''); return; }
    const id = uid();
    const list = fresh.get(prev) || [];
    list.push({ id, o: '', t: b.text, by, why, at });
    fresh.set(prev, list);
    if (b.marks?.length) fmt[id] = { txt: b.text, marks: b.marks };
    touched += 1;
    ids.push(id);
  });
  const out = [...(fresh.get(null) || [])];
  // New lines at the very top go before the first paragraph on the page, not before a hidden first page.
  let held = null;
  if (out.length) { held = out.splice(0); }
  const firstShown = doc.paras.find((p) => drawn.has(p.id))?.id;
  for (const p of doc.paras) {
    if (held && (p.id === firstShown || !firstShown)) { out.push(...held); held = null; }
    const gone = drawn.has(p.id) && !owner.has(p.id) && nowOf(p) !== '';
    if (gone) {
      touched += 1;
      // Words that were only ever added here go without a trace; the author's own are a tracked deletion.
      if (p.o !== '') out.push({ id: p.id, o: p.o, t: '', by, why, at });
    } else out.push(edited.get(p.id) || p);
    const more = fresh.get(p.id);
    if (more) out.push(...more);
  }
  if (held) out.push(...held);
  if (!touched) return { doc, ids, touched };
  return { doc: { ...doc, paras: out, ...(Object.keys(fmt).length || doc.fmt ? { fmt } : {}), at }, ids, touched };
}

const sameCells = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
export const rowLike = (p) => isTableRow(nowOf(p) || p.o);
