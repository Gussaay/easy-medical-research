// The paper as an editable document with tracked changes.
//
// Each paragraph keeps its accepted text (o) and, when it has a change that
// has not been accepted or rejected yet, its new text (t). The tracked view
// is a word-level comparison of the two, so any edit, by the person or by a
// fix the app suggests, shows as insertions and deletions until accepted.
//   { id, o, t?, by?, why?, at? }
// A new paragraph has o = ''. A deleted paragraph has t = ''.

import { uid } from './store.js';
import { isTableRow, isTableRule } from './tables.js';
import { isFigure } from './figures.js';
import { closestPassage } from './closest.js';
import { perDoc } from './lastfew.js';

const SENTENCE_END = /[.!?:;)\]"”]$/;
const LIST_START = /^(\[?\d{1,3}[.)\]]\s|[-•▪●]\s)/;

/** Is this line a heading (short, no full stop)? */
export function isHeading(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 90) return false;
  const words = s.split(/\s+/).length;
  return words <= 10 && !/[.,;]$/.test(s) && /^[\p{Lu}\d؀-ۿ]/u.test(s);
}

/**
 * Split the read text into paragraphs. Word files already come one paragraph
 * a line. PDF text comes one printed line a line, so lines are joined until a
 * sentence ends, a heading or a numbered item starts.
 */
const KEYWORDS_LINE = /^key\s?words?\s*[:：]/i;

export function toParagraphs(text, { lines = false } = {}) {
  const raw = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim())
    // The dashes that draw a line under the heading of a Markdown table are not a row of it.
    .filter((l) => !isTableRule(l));
  if (lines) return raw.filter(Boolean);
  const out = [];
  let cur = '';
  let curHeading = false;
  raw.forEach((line, i) => {
    if (!line) { if (cur) { out.push(cur); cur = ''; curHeading = false; } return; }
    // A table row is its own paragraph.
    if (isTableRow(line) || isFigure(line)) { if (cur) out.push(cur); out.push(line); cur = ''; curHeading = false; return; }
    const next = raw[i + 1] || '';
    const heading = isHeading(line) && !/:\s+\S/.test(line) && !/^[a-z]/.test(next)
      && (!cur || SENTENCE_END.test(cur) || curHeading || KEYWORDS_LINE.test(cur));
    // A keywords line ends without a full stop, but it ends its paragraph.
    const starts = heading || LIST_START.test(line) || curHeading || !cur || SENTENCE_END.test(cur) || KEYWORDS_LINE.test(cur);
    if (starts) {
      if (cur) out.push(cur);
      cur = line;
      curHeading = heading;
    } else {
      cur = /-$/.test(cur) && /^[a-z]/.test(line) ? cur.slice(0, -1) + line : `${cur} ${line}`;
    }
  });
  if (cur) out.push(cur);
  return out;
}

/** Text copied out of a PDF has one printed line a line: most long lines stop in the middle of a sentence. */
export function printedLines(text) {
  const raw = String(text || '').split(/\r?\n/).map((l) => l.trim());
  const long = raw.map((l, i) => [l, raw[i + 1] || '']).filter(([l]) => l.length >= 40 && !isTableRow(l));
  return long.length >= 20 && long.filter(([l, next]) => !/[.!?:;؟۔]["”)\]]?$/.test(l) && /^[\p{Ll}(]/u.test(next)).length / long.length > 0.3;
}

export function newDoc(text, opts = {}) {
  const paras = toParagraphs(text, opts).map((o) => ({ id: uid(), o }));
  // src: the paragraphs in the order the Word file gave them, so an edit can be written back
  // into the author's own file (layoutdoc.js). It outlives accepting, rejecting and undoing.
  return { v: 1, paras, at: Date.now(), ...(opts.lines ? { src: paras.map((p) => p.id) } : {}) };
}

const current = (p) => (p.t === undefined ? p.o : p.t);
export const changed = (p) => p.t !== undefined && p.t !== p.o;

/** The text as it reads now, with every change in place. */
const textOnce = perDoc((doc) => (doc?.paras || []).map((p) => current(p)).filter((s) => s !== '').join('\n'));
export function docText(doc, { accepted = false } = {}) {
  if (!accepted) return textOnce(doc);
  return (doc?.paras || []).map((p) => p.o).filter((s) => s !== '').join('\n');
}

export function changeCount(doc) {
  return (doc?.paras || []).filter(changed).length;
}

// ---------- word-level comparison ----------

const tokens = (s) => String(s || '').match(/\s+|[^\s]+/g) || [];

/** [['=', text] | ['+', text] | ['-', text]] turning a into b, word by word. */
export function wordDiff(a, b) {
  const x = tokens(a);
  const y = tokens(b);
  if (x.length * y.length > 400000) return [...(a ? [['-', a]] : []), ...(b ? [['+', b]] : [])];
  // Trim the shared start and end, then a longest-common-subsequence table for the middle.
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s += 1;
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e += 1;
  const xm = x.slice(s, x.length - e);
  const ym = y.slice(s, y.length - e);
  const n = xm.length;
  const m = ym.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      t[i][j] = xm[i] === ym[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    }
  }
  const ops = [];
  const push = (op, text) => {
    const last = ops[ops.length - 1];
    if (last && last[0] === op) last[1] += text; else ops.push([op, text]);
  };
  if (s) push('=', x.slice(0, s).join(''));
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (xm[i] === ym[j]) { push('=', xm[i]); i += 1; j += 1; } else if (t[i + 1][j] >= t[i][j + 1]) { push('-', xm[i]); i += 1; } else { push('+', ym[j]); j += 1; }
  }
  while (i < n) { push('-', xm[i]); i += 1; }
  while (j < m) { push('+', ym[j]); j += 1; }
  if (e) push('=', x.slice(x.length - e).join(''));
  // A lone space kept between a deletion and an insertion reads better inside them.
  return ops.filter(([, text]) => text !== '');
}

/** The tracked view of one paragraph. */
export function paraDiff(p) {
  if (!changed(p)) return [['=', p.o]];
  return wordDiff(p.o, p.t);
}

// ---------- changing the document ----------

const stamp = (doc) => ({ ...doc, at: Date.now() });

/** Set a paragraph's new text as a tracked change. */
export function editPara(doc, id, text, meta = {}, extra = {}) {
  return stamp({
    ...doc,
    paras: doc.paras.map((p) => (p.id === id ? { ...p, t: text, by: meta.by || 'You', why: meta.why || p.why || '', at: Date.now(), ...extra } : p)),
  });
}

/** What turns `base` into `next`, as cuts of the base: [{ from, to, put }]. */
function cuts(base, next) {
  const out = [];
  let at = 0;
  let open = null;
  for (const [op, text] of wordDiff(base, next)) {
    if (op === '=') { at += text.length; open = null; continue; }
    if (!open) { open = { from: at, to: at, put: '' }; out.push(open); }
    if (op === '-') { at += text.length; open.to = at; } else open.put += text;
  }
  return out;
}

/** Two changes made to the same words, as one text; null when they touch the same place. */
export function mergeWords(base, mine, theirs) {
  const a = cuts(base, mine);
  const b = cuts(base, theirs).filter((x) => !a.some((y) => y.from === x.from && y.to === x.to && y.put === x.put));
  if (b.some((x) => a.some((y) => x.from < y.to && y.from < x.to || x.from === y.from))) return null;
  let out = base;
  for (const c of [...a, ...b].sort((x, y) => y.from - x.from || y.to - x.to)) out = out.slice(0, c.from) + c.put + out.slice(c.to);
  return out;
}

/** One replacement on its own, used to rebuild a paragraph from its original text. */
function applyOp(text, op) {
  if (op.whole) return op.text;
  if (text.includes(op.find)) return text.replace(op.find, op.text);
  // The same words, with line breaks or double spaces in between.
  const loose = new RegExp(String(op.find).trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
  if (!loose.test(text)) throw new Error('That passage was not found in the document.');
  return text.replace(loose, op.text);
}

/** Insert a new paragraph (tracked) after the paragraph with this id, or at the end. */
export function insertAfter(doc, afterId, text, meta = {}) {
  const para = { id: uid(), o: '', t: text, by: meta.by || 'Easy Medical Research', why: meta.why || '', at: Date.now() };
  const paras = [...doc.paras];
  const i = afterId ? paras.findIndex((p) => p.id === afterId) : -1;
  paras.splice(i < 0 ? paras.length : i + 1, 0, para);
  return { doc: stamp({ ...doc, paras }), id: para.id };
}

export function accept(doc, id) {
  return stamp({
    ...doc,
    paras: doc.paras.flatMap((p) => {
      if (id && p.id !== id) return [p];
      if (!changed(p)) return [{ id: p.id, o: p.o }];
      return p.t === '' ? [] : [{ id: p.id, o: p.t }];
    }),
  });
}

/**
 * Accept every change except those hold(p) keeps for the author to check one
 * by one. Returns { doc, held: number of changes left waiting }.
 */
export function acceptExcept(doc, hold) {
  let held = 0;
  const next = stamp({
    ...doc,
    paras: doc.paras.flatMap((p) => {
      if (!changed(p)) return [{ id: p.id, o: p.o }];
      if (hold(p)) { held += 1; return [p]; }
      return p.t === '' ? [] : [{ id: p.id, o: p.t }];
    }),
  });
  return { doc: next, held };
}

export function reject(doc, id) {
  return stamp({
    ...doc,
    paras: doc.paras.flatMap((p) => {
      if (id && p.id !== id) return [p];
      return p.o === '' ? [] : [{ id: p.id, o: p.o }];
    }),
  });
}

// ---------- finding the right place ----------

const PRE = '^(chapter\\s*\\(?\\s*([\\divx]+|one|two|three|four|five|six|seven|eight|nine|ten)\\s*\\)?\\s*[:.\\-–]?\\s*|\\d+(\\.\\d+)*[.)]?\\s*)?';
const SECTION = {
  abstract: /^(abstract|summary|الملخص|المستخلص)\b/i,
  keywords: /^(key\s?words|مفتاحية|الكلمات المفتاحية)/i,
  introduction: new RegExp(`${PRE}(introduction|background|المقدمة)\\b`, 'i'),
  methods: new RegExp(`${PRE}(methods?|methodology|materials and methods|patients and methods|subjects and methods|المنهجية|طرق البحث)\\b`, 'i'),
  results: new RegExp(`${PRE}(results?|findings|النتائج)\\b`, 'i'),
  discussion: new RegExp(`${PRE}(discussion|المناقشة)\\b`, 'i'),
  conclusion: new RegExp(`${PRE}(conclusions?|recommendations|الخلاصة|التوصيات)\\b`, 'i'),
  references: new RegExp(`${PRE}(references|bibliography|literature cited|المراجع)\\b`, 'i'),
};

const isSectionHead = (p) => isHeading(current(p)) && Object.values(SECTION).some((re) => re.test(current(p).trim()));
const ABSTRACT_SUB = /^(background|introduction|objectives?|aims?|methods?|materials and methods|patients and methods|results?|findings|conclusions?)\s*:?$/i;

/** The last paragraph of the section whose heading is at `start`. */
function endFrom(doc, start, name) {
  let i = start + 1;
  if (name === 'abstract') {
    // A structured abstract keeps its own Background, Methods, Results and
    // Conclusion lines; it ends at Keywords, at a numbered or chapter heading,
    // at a part used twice, or at any heading after its conclusion.
    const seen = new Set();
    let words = 0;
    for (; i < doc.paras.length; i += 1) {
      const t = current(doc.paras[i]).trim();
      if (SECTION.keywords.test(t)) break;
      if (isHeading(t) && !/:\s+\S/.test(t)) {
        const part = t.match(ABSTRACT_SUB)?.[1].toLowerCase().replace(/s$/, '').replace(/^(aim|objective)$/, 'objective');
        const first = !seen.size && i === start + 1;
        if (!part || /^(chapter\b|\d)/i.test(t) || seen.has(part) || seen.has('conclusion') || (!seen.size && !first) || words > 700) break;
        seen.add(part);
        continue;
      }
      words += (t.match(/\S+/g) || []).length;
    }
    return i - 1;
  }
  while (i < doc.paras.length && !isSectionHead(doc.paras[i])) i += 1;
  return i - 1;
}

/** The paragraphs from the one holding the first words of `text` to the one holding its last words. */
function findRange(doc, text) {
  const w = norm(text).split(' ').filter(Boolean);
  if (w.length < 6) return null;
  const head = w.slice(0, 6).join(' ');
  const tail = w.slice(-6).join(' ');
  const a = doc.paras.findIndex((p) => norm(current(p)).includes(head));
  if (a < 0) return null;
  for (let b = a; b < doc.paras.length; b += 1) if (norm(current(doc.paras[b])).includes(tail)) return [a, b];
  return null;
}

// A line of a table of contents: a heading that ends in a page number
// ("Chapter (4) Result 30", "3.1 Objectives ..... 25") next to another such
// line, or anywhere under a Contents heading before the text starts.
const PAGE_END = /(\.{3,}|\s)\s*\d{1,3}$/;
const pageLine = (t) => PAGE_END.test(t) && /[A-Za-z\u0600-\u06FF]{3,}/.test(t.replace(/^chapter\b/i, '')) && t.length <= 120;
export function isContentsLine(doc, k) {
  const t = current(doc.paras[k]).trim();
  if (/\.{4,}\s*\d+$/.test(t)) return true;
  if (!pageLine(t)) return false;
  for (let d = -3; d <= 3; d += 1) {
    const q = doc.paras[k + d];
    if (d && q && pageLine(current(q).trim())) return true;
  }
  return false;
}

const wordsIn = (doc, a, b) => doc.paras.slice(a + 1, b + 1).reduce((n, p) => n + (current(p).match(/\S+/g) || []).length, 0);

/**
 * Index of the heading paragraph of a section, or -1. When the heading shows
 * up more than once (a table of contents, an abstract's own Methods line),
 * the one with the most text under it wins.
 */
export function findSection(doc, name) {
  const re = SECTION[name];
  if (!re) return -1;
  let best = -1;
  let most = -1;
  doc.paras.forEach((p, k) => {
    if (!isHeading(current(p)) || !re.test(current(p).trim()) || isContentsLine(doc, k)) return;
    const n = wordsIn(doc, k, endFrom(doc, k, name));
    if (n > most) { best = k; most = n; }
  });
  return best;
}

/** The last paragraph of a section (before the next heading). */
export function sectionEnd(doc, name) {
  const start = findSection(doc, name);
  if (start < 0) return -1;
  return endFrom(doc, start, name);
}

/**
 * Put a fix into the document as a tracked change. kind:
 *  - 'statement': a heading and a paragraph before the references (or at the end)
 *  - 'keywords':  a Keywords line after the abstract (replacing one if present)
 *  - 'methods':   a sentence at the start of the methods
 *  - 'replace':   replace the paragraph that contains `find`
 *  - 'append':    a paragraph at the end of a section
 *  - 'result':    a sentence, its table (caption, rows, note) at the end of the results, and a sentence for the discussion
 * Returns { doc, id, where } or throws with a reason a person can act on.
 */
export function applyFix(doc, fix) {
  const meta = { by: fix.by || 'Easy Medical Research', why: fix.why || '' };
  const at = (i) => (i >= 0 ? doc.paras[i].id : null);
  // Several changes that make one fix (one spelling in every place): all of them, or none.
  if (fix.kind === 'many') {
    let d = doc;
    let first = null;
    for (const f of fix.list) { const out = applyFix(d, { ...f, why: f.why || fix.why, by: fix.by }); d = out.doc; first = first || out.id; }
    return { doc: d, id: first, where: 'replaced' };
  }
  // What goes with the change (the same number in the table under it): put in too where it still fits.
  if (fix.also?.length) {
    const { also, ...rest } = fix;
    const out = applyFix(doc, rest);
    let d = out.doc;
    for (const f of also) { try { d = applyFix(d, { ...f, why: f.why || fix.why, by: fix.by }).doc; } catch { /* that place has changed since */ } }
    return { ...out, doc: d };
  }
  // A result from the data file: its sentence, its table under it, and what it means in the discussion.
  if (fix.kind === 'result') {
    const n = Math.max(0, ...doc.paras.flatMap((p) => [...current(p).matchAll(/\btable\s*\(?\s*(\d{1,2})\b/gi)].map((m) => Number(m[1])))) + 1;
    const named = (s) => String(s || '').replace(new RegExp(`\\bTable ${fix.table}\\b`, 'g'), `Table ${n}`);
    let out = applyFix(doc, { kind: 'append', section: 'results', text: named(fix.text), why: fix.why, by: fix.by });
    const { id, where } = out;
    for (const line of [named(fix.caption), ...(fix.rows || []), named(fix.note)].filter(Boolean)) { const r = insertAfter(out.doc, out.last || out.id, line, meta); out = { doc: r.doc, last: r.id }; }
    if (!fix.discuss) return { doc: out.doc, id, where };
    const last = findSection(out.doc, 'discussion') >= 0 ? 'discussion' : findSection(out.doc, 'conclusion') >= 0 ? 'conclusion' : '';
    if (!last) return { doc: out.doc, id, where };
    return { doc: applyFix(out.doc, { kind: 'append', section: last, text: named(fix.discuss), why: fix.why, by: fix.by }).doc, id, where: `your results and your ${last}` };
  }
  if (fix.kind === 'replace') {
    const needle = norm(fix.find);
    // A review of one section names its paragraphs, so the same words elsewhere are left alone.
    // The words are looked for in the text as it reads now and in the text as it came in, so a
    // second fix to the same paragraph still finds the sentence it was written about.
    const hit = (x) => norm(current(x)).includes(needle.slice(0, 120)) || norm(x.o).includes(needle.slice(0, 120));
    const pool = fix.ids?.length ? doc.paras.filter((x) => fix.ids.includes(x.id)) : doc.paras;
    // The place that reads this way now comes before one that only did once: a caption stands in the list of figures too.
    const reads = (x) => norm(current(x)).includes(needle.slice(0, 120));
    const best = (list) => (fix.whole && list.find((x) => norm(current(x)) === needle)) || list.find(reads) || list.find(hit);
    const p = best(pool) || (fix.ids?.length ? best(doc.paras) : null);
    const say = () => { throw new Error('That passage was not found in the document.'); };
    const nearest = () => {
      // Something else in the sentence was changed since: put the fix into the sentence as it reads now.
      if (!fix.exact && !fix.whole) {
        for (const x of p ? [p, ...pool.filter((y) => y !== p)] : pool) {
          const now = closestPassage(current(x), fix.find, 0.85);
          if (now) return applyFix(doc, { ...fix, find: now, ids: [x.id], exact: true });
        }
      }
      return say();
    };
    if (!p) return nearest();
    // Every fix waiting on this paragraph, rebuilt from the text as it came in: two fixes to
    // the same paragraph become one change the author accepts or rejects once, and rejecting
    // it puts the paragraph back exactly as it was.
    // A change made another way (typed in the editor, the numbers put in order) is not in that list:
    // the paragraph as it reads now is then what the fix is put into, so nothing of it is lost.
    const replay = () => { try { return (p.chain || []).reduce((acc, op) => applyOp(acc, op), p.o); } catch { return null; } };
    const held = p.t === undefined || replay() === p.t ? p.chain || [] : [{ find: '', text: p.t, whole: true }];
    // A whole paragraph put in after another change to it: both changes stay, or the fix is refused.
    let words = fix.text;
    if (fix.whole && norm(current(p)) !== needle) {
      words = mergeWords(String(fix.find), current(p), fix.text);
      if (words === null) return say();
    }
    const ops = [...held, { find: fix.find, text: words, whole: Boolean(fix.whole) }];
    let text;
    try { text = ops.reduce((acc, op) => applyOp(acc, op), p.o); } catch { return nearest(); }
    return { doc: editPara(doc, p.id, text, meta, { chain: ops }), id: p.id, where: 'replaced', merged: ops.length > 1 };
  }
  if (fix.kind === 'reference') {
    // One entry of the reference list, which a PDF may have split over several paragraphs.
    const start = Math.max(findSection(doc, 'references'), 0);
    const want = norm(fix.raw);
    const head = want.slice(0, 60);
    let i = doc.paras.findIndex((x, k) => k >= start && head && norm(current(x)).includes(head));
    if (i < 0 && fix.number) i = doc.paras.findIndex((x, k) => k >= start && new RegExp(`^\\s*\\[?${fix.number}[\\].)]\\s`).test(current(x)));
    if (i < 0) throw new Error('That reference was not found in the document.');
    const first = current(doc.paras[i]);
    const prefix = (first.match(/^\s*\[?\d{1,3}[\].)]\s*/) || [''])[0];
    const ids = [doc.paras[i].id];
    let seen = norm(first);
    for (let k = i + 1; k < doc.paras.length && seen.length < want.length; k += 1) {
      const next = norm(current(doc.paras[k]));
      if (!next || !want.includes(next.slice(0, 40))) break;
      ids.push(doc.paras[k].id);
      seen += next;
    }
    let d = doc;
    ids.forEach((id, n) => { d = editPara(d, id, n === 0 && !fix.remove ? `${prefix}${fix.text}` : '', meta); });
    return { doc: d, id: ids[0], where: `reference ${fix.number || ''}`.trim() };
  }
  if (fix.kind === 'add-reference') {
    // A new entry after the last numbered entry of the reference list.
    const start = findSection(doc, 'references');
    let last = -1;
    for (let k = Math.max(start, 0); k < doc.paras.length; k += 1) {
      const m = current(doc.paras[k]).match(/^\s*\[?(\d{1,3})[\].)]\s/);
      // With a number, it goes after the entry just below it; otherwise at the end.
      if (m && (!fix.number || Number(m[1]) < fix.number)) last = k;
      if (m && fix.number && Number(m[1]) > fix.number) { last = k - 1; break; }
    }
    if (last < 0) last = start >= 0 ? sectionEnd(doc, 'references') : doc.paras.length - 1;
    const r = insertAfter(doc, at(last), fix.text, meta);
    return { ...r, where: 'the reference list' };
  }
  if (fix.kind === 'keywords') {
    const kw = doc.paras.find((p) => SECTION.keywords.test(current(p).trim()));
    if (kw) return { doc: editPara(doc, kw.id, fix.text, meta), id: kw.id, where: 'keywords' };
    const end = sectionEnd(doc, 'abstract');
    const r = insertAfter(doc, at(end >= 0 ? end : 0), fix.text, meta);
    return { ...r, where: end >= 0 ? 'after the abstract' : 'after the title' };
  }
  if (fix.kind === 'methods') {
    const start = findSection(doc, 'methods');
    if (start >= 0 && doc.paras[start + 1]) {
      const p = doc.paras[start + 1];
      return { doc: editPara(doc, p.id, `${fix.text} ${current(p)}`.trim(), meta), id: p.id, where: 'methods' };
    }
    const r = insertAfter(doc, null, fix.text, meta);
    return { ...r, where: 'the end' };
  }
  if (fix.kind === 'section') {
    let first = findSection(doc, fix.section) + 1;
    let last = sectionEnd(doc, fix.section);
    if (first < 1 || last < first) {
      // No heading found: find the section by its own first and last words.
      const range = findRange(doc, fix.old);
      if (!range) throw new Error(`I could not find the ${fix.section} in the document. Open the editor and paste it there.`);
      [first, last] = range;
    }
    const ids = doc.paras.slice(first, last + 1).map((p) => p.id);
    const lines = String(fix.text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
    let d = doc;
    ids.forEach((id, i) => { d = editPara(d, id, i < lines.length ? lines[i] : '', meta); });
    let after = ids[ids.length - 1];
    for (const line of lines.slice(ids.length)) { const r = insertAfter(d, after, line, meta); d = r.doc; after = r.id; }
    return { doc: d, id: ids[0], where: fix.section };
  }
  if (fix.kind === 'append') {
    const end = sectionEnd(doc, fix.section);
    if (end >= 0) return { ...insertAfter(doc, at(end), fix.text, meta), where: fix.section };
    // No heading for that section: put it just before the next section the paper has.
    const order = ['introduction', 'methods', 'results', 'discussion', 'conclusion', 'references'];
    for (const next of order.slice(order.indexOf(fix.section) + 1)) {
      const k = findSection(doc, next);
      if (k > 0) return { ...insertAfter(doc, at(k - 1), fix.text, meta), where: `before the ${next}` };
    }
    throw new Error(`I could not find the ${fix.section} in the document. Open Your document and paste it where it belongs.`);
  }
  // statement: heading + text before the references
  const refs = findSection(doc, 'references');
  let d = doc;
  let after = refs > 0 ? doc.paras[refs - 1].id : null;
  if (fix.heading) {
    const h = insertAfter(d, after, fix.heading, meta);
    d = h.doc; after = h.id;
  }
  const r = insertAfter(d, after, fix.text, meta);
  return { ...r, where: refs > 0 ? 'before the references' : 'the end' };
}

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The paragraphs that differ between two versions of a document: [{ before, after }], in order. */
export function docChanges(from, to) {
  const was = new Map((from?.paras || []).map((p) => [p.id, current(p)]));
  const changes = [];
  for (const p of to?.paras || []) {
    const before = was.has(p.id) ? was.get(p.id) : '';
    const after = current(p);
    if (before !== after) changes.push({ before, after });
  }
  return changes;
}

/**
 * What a fix would change, without saving it: { where, changes: [{ before, after }] }
 * with one entry per paragraph changed, added or removed, in document order.
 */
export function previewFix(doc, fix) {
  const out = applyFix(doc, fix);
  return { where: out.where, changes: docChanges(doc, out.doc) };
}
