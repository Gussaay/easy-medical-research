// The uploaded Word file drawn as its own pages, and kept in step with the
// editable paper. The file is drawn once by docx-preview; after that only the
// paragraphs, cells and figures that changed are touched, so typing in a
// hundred-page thesis stays quick. What is shown here and what the Word
// download holds come from the same rules (layoutdoc.js).
import { lookIntoParts } from './doclook.js';
import { isAppName } from './brand.js';
import { group, headingStyles, linkLines, markedXml, marksFor, overlay, stagesOf } from './layoutdoc.js';
import { readStyles, readyPart, readyStyles } from './drawready.js';
import { chartSvg, isFigure } from './figures.js';
import { isTableRow, makeRow, rowCells } from './tables.js';
import { isHeading, wordDiff } from './tracked.js';

const CLASS = 'erapage';
const PAGE = '\uE000';
const PAGES = '\uE001';
const MODES = { all: 'tracked', simple: 'clean', final: 'clean', original: 'original' };

const pageField = (xml) => xml
  .replace(/(<w:instrText[^>]*>\s*(NUMPAGES|SECTIONPAGES|PAGE)\b[^<]*<\/w:instrText>(?:(?!fldCharType="end")[\s\S])*?fldCharType="separate"(?:(?!fldCharType="end")[\s\S])*?<w:t[^>]*>)[^<]*(<\/w:t>)/g, (_, a, k, b) => a + (k === 'PAGE' ? PAGE : PAGES) + b)
  .replace(/(<w:fldSimple[^>]*w:instr="\s*(NUMPAGES|PAGE)\b[^>]*>[\s\S]*?<w:t[^>]*>)[^<]*(<\/w:t>)/g, (_, a, k, b) => a + (k === 'PAGE' ? PAGE : PAGES) + b);

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export function pageNumber(n, fmt) {
  if (/roman/i.test(fmt)) { let s = ''; let k = n; for (const [v, r] of ROMAN) while (k >= v) { s += r; k -= v; } return fmt === 'upperRoman' ? s.toUpperCase() : s; }
  if (/letter/i.test(fmt)) { const c = String.fromCharCode(97 + ((n - 1) % 26)); return fmt === 'upperLetter' ? c.toUpperCase() : c; }
  return String(n);
}

const textNodes = (root, skip = null) => {
  const out = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (!skip || !skip(n)) out.push(n);
  return out;
};
const sameChar = (a, b) => a === b || (/\s/.test(a) && /\s/.test(b));

/** The line's characters found among the text on the page, in order. Characters the page adds are left out. */
function matchChars(text, nodes, from) {
  let { n, i } = from;
  const chars = [];
  for (const c of text) {
    let hit = null;
    let a = n;
    let b = i;
    for (let look = 0; a < nodes.length && look < 400; look += 1) {
      if (b >= nodes[a].data.length) { a += 1; b = 0; look -= 1; continue; }
      if (sameChar(nodes[a].data[b], c)) { hit = [a, b]; break; }
      // A space the page does not have (a tab, a line's end) is no reason to skip a word.
      if (c === ' ') break;
      b += 1;
    }
    if (!hit) { chars.push(...[...c].map((x) => ({ c: x, refs: [] }))); continue; }
    if (c.length > 1) { chars.push(...[...Array(c.length)].map((_, k) => ({ c: c[k], refs: [[hit[0], hit[1] + k]] }))); n = hit[0]; i = hit[1] + c.length; continue; }
    const refs = [hit];
    n = hit[0]; i = hit[1] + 1;
    if (c === ' ') while (n < nodes.length && i < nodes[n].data.length && /\s/.test(nodes[n].data[i])) { refs.push([n, i]); i += 1; }
    chars.push({ c, refs });
  }
  return { chars, next: { n, i } };
}

const lookCss = (el, f) => {
  if (!f) return;
  if ('b' in f) el.style.fontWeight = f.b ? '700' : '400';
  if ('i' in f) el.style.fontStyle = f.i ? 'italic' : 'normal';
  if ('u' in f) el.style.textDecoration = f.u ? 'underline' : 'none';
  if (f.v) { el.style.verticalAlign = f.v === 'sup' ? 'super' : 'sub'; el.style.fontSize = '65%'; }
};
const drawAtoms = (atoms, by) => {
  const box = document.createDocumentFragment();
  for (const g of group(atoms)) {
    if (g.st === 'eq' && !g.f) { box.append(g.text); continue; }
    const el = document.createElement(g.st === 'ins' ? 'ins' : g.st === 'del' ? 'del' : 'span');
    if (g.st !== 'eq') el.dataset.by = isAppName(by || 'Easy Medical Research') ? 'app' : 'you';
    lookCss(el, g.f);
    el.append(g.text);
    box.append(el);
  }
  return box;
};
const freshAtoms = (base, now, marks) => {
  let k = 0;
  return wordDiff(base, now).flatMap(([op, text]) => [...Array(text.length)].map((_, i) => {
    const a = { c: text[i], st: op === '+' ? 'ins' : op === '-' ? 'del' : 'eq' };
    if (op !== '-') { for (const m of marks) if (k >= m.s && k < m.e) a.f = { ...a.f, ...m.f }; k += 1; }
    return a;
  }));
};

export class PageSheet {
  constructor(host) {
    this.host = host;
    this.styles = document.createElement('div');
    this.body = document.createElement('div');
    this.body.className = 'era-pages';
    host.replaceChildren(this.styles, this.body);
    this.pristine = new Map(); // element -> its content as drawn from the file
    this.keys = new Map(); // element -> what it shows now
    this.fresh = new Map(); // paragraph id -> { el, key } for paragraphs the file never had
    this.owner = new WeakMap(); // element -> [{ id, cell }]
  }

  /** Draw the file. bytes is the uploaded .docx, look the formatting chosen over it (doclook.js). */
  async load(bytes, look = null) {
    const [{ unzipSync, zipSync }, { renderAsync }] = await Promise.all([import('fflate'), import('docx-preview')]);
    let parts = unzipSync(bytes);
    if (look) try { parts = lookIntoParts({ ...parts }, look); } catch (e) { console.warn('The look could not be drawn.', e); }
    const dec = new TextDecoder();
    const enc = new TextEncoder();
    const { xml, lines, sections } = markedXml(dec.decode(parts['word/document.xml']));
    this.lines = lines;
    this.sections = sections;
    this.styleNames = headingStyles(parts['word/styles.xml'] ? dec.decode(parts['word/styles.xml']) : '');
    const styleXml = parts['word/styles.xml'] ? dec.decode(parts['word/styles.xml']) : '';
    const theme = Object.keys(parts).find((k) => /^word\/theme\/theme\d*\.xml$/.test(k));
    const styles = styleXml ? readStyles(styleXml, theme ? dec.decode(parts[theme]) : '') : null;
    const ready = (s) => (styles ? readyPart(s, styles) : s);
    const files = { ...parts, 'word/document.xml': enc.encode(ready(xml)) };
    if (styles) files['word/styles.xml'] = enc.encode(readyStyles(styleXml));
    for (const k of Object.keys(parts)) if (/^word\/(header|footer)\d*\.xml$/.test(k)) files[k] = enc.encode(ready(pageField(dec.decode(parts[k]))));
    await renderAsync(zipSync(files, { level: 1 }), this.body, this.styles, {
      className: CLASS, inWrapper: false, ignoreLastRenderedPageBreak: true, breakPages: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, useBase64URL: true, experimental: true,
    });
    // The library sets its tab stops half a second after drawing (a contents page's dotted lines).
    const tabs = [...this.body.querySelectorAll(`.${CLASS}-tab-stop`)];
    if (tabs.length) { await new Promise((done) => { setTimeout(done, 540); }); this.rightToLeftTabs(tabs); }
    const at = (name) => this.body.querySelector(`[id="${name}"]`);
    this.els = lines.map((l, i) => {
      if (l.kind === 'text') return at(`era-L-${i}`)?.closest('p') || null;
      if (l.kind === 'figure') return at(`era-F-${i}`)?.closest('p') || null;
      return l.cells.map((_, k) => at(`era-C-${i}-${k}`)?.closest('td') || null);
    });
    sections.forEach((_, k) => at(`era-S-${k}`)?.closest(`section.${CLASS}`)?.setAttribute('data-ends', k));
    this.body.querySelectorAll('[id^="era-"]').forEach((el) => el.remove());
    // A link in the paper is text to edit here, not a way out of the editor.
    this.body.querySelectorAll('a[href]').forEach((a) => a.removeAttribute('href'));
    this.linesOf = new Map();
    lines.forEach((l, i) => { if (l.kind === 'text' && this.els[i]) this.linesOf.set(this.els[i], [...(this.linesOf.get(this.els[i]) || []), i]); });
    await Promise.all([...this.body.querySelectorAll('img')].map((im) => (im.src ? im.decode().catch(() => {}) : null)));
    await document.fonts?.ready;
  }

  /** The paragraphs in the file's own first heading style: its chapters, in any language. */
  heads() {
    const name = this.styleNames?.[1] && `${CLASS}_${this.styleNames[1].replace(/[ .]+/g, '-').replace(/[&]+/g, 'and').toLowerCase()}`;
    if (!name || !this.link) return [];
    return this.lines.flatMap((l, i) => (l.kind === 'text' && this.link[i] && this.els[i]?.classList.contains(name) ? [this.link[i]] : []));
  }

  /** The library measures tabs from the left. In a right-to-left line the tab fills what the words leave. */
  rightToLeftTabs(tabs) {
    for (const span of tabs) {
      const p = span.closest('p');
      if (!p || getComputedStyle(p).direction !== 'rtl') continue;
      span.style.wordSpacing = '0px';
      if (p.querySelectorAll(`.${CLASS}-tab-stop`).length > 1) continue;
      const r = document.createRange();
      r.selectNodeContents(p);
      const c = getComputedStyle(p);
      const free = p.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - Math.abs(parseFloat(c.textIndent) || 0) - r.getBoundingClientRect().width;
      if (free > 8 && /underline/.test(span.style.textDecoration)) span.style.wordSpacing = `${Math.floor(free) - 4}px`;
      else span.textContent = '\u2003';
    }
  }

  /** Can this paper be shown on these pages? */
  fits(doc) { return Boolean(linkLines(doc, this.lines)); }

  restore(el) {
    if (!this.pristine.has(el)) this.pristine.set(el, [...el.childNodes].map((n) => n.cloneNode(true)));
    el.replaceChildren(...this.pristine.get(el).map((n) => n.cloneNode(true)));
  }

  /** One paragraph or cell drawn with its lines' texts. parts: [{ text, base, now, marks, by }]. */
  draw(el, parts, extras) {
    const plain = parts.every((x) => x.text === x.base && x.base === x.now && !x.marks.length);
    const key = plain && !extras ? '' : JSON.stringify([parts, extras]);
    if ((this.keys.get(el) || '') === key) return false;
    this.keys.set(el, key);
    this.restore(el);
    if (!key) return true;
    const nodes = textNodes(el);
    let from = { n: 0, i: 0 };
    const pieces = new Map();
    const used = nodes.map(() => new Set());
    const loose = [];
    parts.forEach((x) => {
      const { chars, next } = matchChars(x.text, nodes, from);
      from = next;
      chars.forEach((ch) => ch.refs.forEach(([a, b]) => used[a].add(b)));
      const out = overlay(chars, (id) => nodes[id].data, x.base, x.now, x.marks);
      out.pieces.forEach((atoms, id) => {
        // Two lines can share a piece only by its ends; keep each line's own part.
        pieces.set(id, { atoms, by: x.by });
      });
      if (out.loose.length) loose.push([out.loose, x.by]);
    });
    nodes.forEach((n, id) => {
      const p = pieces.get(id);
      if (p) n.replaceWith(drawAtoms(p.atoms, p.by));
      // Characters Word draws by itself (a footnote's number, a symbol) are shown but are not the paper's text.
      else if (extras && n.data.trim()) { const s = document.createElement('span'); s.contentEditable = 'false'; s.dataset.auto = ''; n.replaceWith(s); s.append(n); }
    });
    loose.forEach(([atoms, by]) => (el.querySelector('p') || el).append(drawAtoms(atoms, by)));
    return true;
  }

  /** Bring the pages in step with the paper. Returns false when the two are not the same document. */
  apply(doc, view, { figures = {}, editing = null } = {}) {
    const link = linkLines(doc, this.lines);
    if (!link) return false;
    this.doc = doc;
    this.link = link;
    const mode = MODES[view] || 'tracked';
    const byId = new Map(doc.paras.map((p) => [p.id, p]));
    const dirty = new Set();
    const touch = (el) => { const s = el?.closest(`section.${CLASS}`); if (s) dirty.add(s.dataset.of ?? s.dataset.page); };
    const stages = (p) => (!p ? ['', ''] : stagesOf(p, editing?.id === p.id ? 'clean' : mode));
    const show = (el, state) => { if ((el.dataset.era || '') !== state) { if (state) el.dataset.era = state; else delete el.dataset.era; touch(el); } };
    const lineEl = new Map();

    this.linesOf.forEach((list, el) => {
      const ids = list.map((i) => (i < link.length ? link[i] : undefined));
      const parts = list.map((i, k) => {
        const l = this.lines[i];
        if (ids[k] === undefined) return { text: l.text, base: l.text, now: l.text, marks: [] };
        const p = byId.get(ids[k]);
        const [base, now] = stages(p);
        return { text: l.text, base, now, by: p?.by, marks: p && mode !== 'original' ? marksFor(doc.fmt?.[p.id], now) : [] };
      });
      const live = editing && !editing.cell && ids.includes(editing.id);
      if (this.draw(el, parts, live)) touch(el);
      this.owner.set(el, ids.filter(Boolean).map((id) => ({ id })));
      ids.forEach((id) => { if (id) lineEl.set(id, el); });
      const f = mode === 'original' ? null : ids.map((id) => doc.fmt?.[id]).find((x) => x && (x.align || x.style !== undefined));
      el.style.textAlign = f?.align || (el.dataset.align0 ??= el.style.textAlign);
      this.setStyle(el, f?.style);
      const empty = parts.every((x) => !x.base && !x.now);
      show(el, empty && !live && !el.querySelector('img') ? 'gone' : '');
      this.flag(el, ids, byId, view);
    });

    this.lines.forEach((l, i) => {
      if (i >= link.length || l.kind === 'text') return;
      const p = byId.get(link[i]);
      const [base, now] = stages(p);
      if (l.kind === 'figure') {
        const el = this.els[i];
        if (!el) return;
        this.owner.set(el, p ? [{ id: p.id, figure: l.n }] : []);
        if (p) lineEl.set(p.id, el);
        this.drawFigure(el, l, mode === 'original' ? (figures[l.n]?.original || figures[l.n]) : figures[l.n], i, touch);
        show(el, !base && !now ? 'gone' : !now ? 'cut' : '');
        this.flag(el, [p?.id], byId, view);
        return;
      }
      const cells = this.els[i];
      const tr = cells.find(Boolean)?.closest('tr');
      if (!tr) return;
      if (p) lineEl.set(p.id, tr);
      show(tr, !base && !now ? 'gone' : !now ? 'cut' : '');
      this.flag(tr, [p?.id], byId, view);
      const a = isTableRow(base) ? rowCells(base) : null;
      const b = isTableRow(now) ? rowCells(now) : null;
      l.cells.forEach((c, k) => {
        const td = cells[k];
        if (!td) return;
        this.owner.set(td, p ? [{ id: p.id, cell: k }] : []);
        const cb = a ? a[k] ?? c.text : c.text;
        const cn = b ? b[k] ?? '' : cb;
        const fmt = mode === 'original' ? null : doc.fmt?.[p?.id]?.cells?.[k];
        const live = editing?.id === p?.id && editing?.cell === k;
        if (this.draw(td, [{ text: c.text, base: cb, now: cn, by: p?.by, marks: marksFor(fmt, cn) }], live)) touch(td);
        const first = td.querySelector('p');
        if (first) first.style.textAlign = fmt?.align || (first.dataset.align0 ??= first.style.textAlign);
      });
    });

    // Paragraphs and rows the file never had, each after the one before it.
    const alive = new Set();
    const known = new Set(link);
    let prev = null;
    for (const p of doc.paras) {
      if (lineEl.has(p.id)) { prev = lineEl.get(p.id); continue; }
      // A line the page cannot show (inside a drawing) is still in the file: it is not a new one.
      if (known.has(p.id)) continue;
      const [base, now] = stages(p);
      const live = editing?.id === p.id;
      if ((!base && !now && !live) || isFigure(now || base)) continue;
      alive.add(p.id);
      const el = this.drawFresh(p, base, now, prev, mode, live, touch);
      this.flag(el, [p.id], byId, view);
      prev = el;
    }
    this.fresh.forEach((x, id) => { if (!alive.has(id)) { touch(x.el); (x.el.closest('table[data-new]') && x.el.parentElement.children.length === 1 ? x.el.closest('table') : x.el).remove(); this.fresh.delete(id); } });
    this.lineEl = lineEl;
    this.paginate(dirty);
    return true;
  }

  flag(el, ids, byId, view) {
    const p = ids.map((id) => byId.get(id)).find((x) => x && x.t !== undefined && x.t !== x.o);
    const on = p && view !== 'final' && view !== 'original' ? p.id : '';
    if ((el.dataset.change || '') !== on) { if (on) el.dataset.change = on; else delete el.dataset.change; }
    if (el.tagName === 'TR') [...el.cells].forEach((c) => { c.dataset.find = ''; }); else el.dataset.find = '';
    const first = ids.find(Boolean);
    if (first) el.dataset.id = first;
  }

  setStyle(el, style) {
    if (el.dataset.class0 === undefined) el.dataset.class0 = el.className;
    if (style === undefined) { if (el.className !== el.dataset.class0) el.className = el.dataset.class0; return; }
    const name = this.styleNames?.[style];
    el.className = name ? `${CLASS}_${name.replace(/[ .]+/g, '-').replace(/[&]+/g, 'and').toLowerCase()}` : el.dataset.class0;
  }

  drawFigure(el, l, fig, i, touch) {
    const key = fig?.kind === 'chart' ? JSON.stringify(fig) : fig?.edited && fig.src ? `${fig.src.length}:${fig.src.slice(-40)}` : '';
    if ((this.keys.get(el) || '') === key) return;
    this.keys.set(el, key);
    this.restore(el);
    touch(el);
    if (!key) return;
    const src = fig.kind === 'chart' ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(chartSvg(fig))}` : fig.src;
    const old = el.querySelector('img');
    const box = old?.parentElement || [...el.querySelectorAll('div')].pop() || el;
    const img = new Image();
    img.src = src;
    img.alt = `Figure ${l.n}`;
    img.style.cssText = `width:${box.style.width && box.style.width !== '0px' ? box.style.width : '100%'};height:auto;max-width:100%`;
    if (box !== el) { box.style.height = 'auto'; box.replaceChildren(img); } else el.append(img);
  }

  /** The nearest paragraph of the same kind, whose look a new one takes. */
  like(prev, heading) {
    const list = [...this.linesOf].filter(([el, idx]) => el.isConnected && !el.dataset.era && this.lines[idx[0]].text.length > (heading ? 0 : 40) && isHeading(this.lines[idx[0]].text) === heading);
    if (!list.length) return [...this.linesOf.keys()][0] || null;
    if (!prev) return list[0][0];
    const before = list.filter(([el]) => el === prev || (el.compareDocumentPosition(prev) & Node.DOCUMENT_POSITION_FOLLOWING));
    return (before.pop() || list[0])[0];
  }

  drawFresh(p, base, now, prev, mode, live, touch) {
    const row = isTableRow(now || base);
    const fmt = mode === 'original' ? null : this.doc.fmt?.[p.id];
    const key = JSON.stringify([base, now, p.by, fmt, live]);
    let x = this.fresh.get(p.id);
    if (!x) { x = { el: null, key: null }; this.fresh.set(p.id, x); }
    if (x.key !== key || !x.el) {
      let el;
      if (row) {
        const from = prev?.tagName === 'TR' ? prev : null;
        const want = rowCells(now || base).length;
        const plainRow = (r) => r.cells.length === want && ![...r.cells].some((c) => c.rowSpan > 1 || c.colSpan > 1);
        const rows = from ? [...from.closest('table').rows] : [];
        const model = from && ((plainRow(from) && from) || rows.slice(0, from.rowIndex).reverse().find(plainRow) || rows.find(plainRow));
        el = document.createElement('tr');
        const a = base ? rowCells(base) : [];
        const b = now ? rowCells(now) : [];
        for (let k = 0; k < want; k += 1) {
          const td = model ? model.cells[k].cloneNode(true) : document.createElement('td');
          if (!model) td.style.cssText = 'border:1px solid #000;padding:2px 6px';
          this.fill(td, freshAtoms(a[k] || '', b[k] || '', marksFor(fmt?.cells?.[k], b[k] || '')), p.by);
          this.owner.set(td, [{ id: p.id, cell: k }]);
          el.append(td);
        }
      } else {
        const model = this.like(prev, isHeading(now || base));
        el = model ? model.cloneNode(true) : document.createElement('p');
        for (const k of ['id', 'change', 'era', 'align0', 'class0']) delete el.dataset[k];
        [...el.classList].filter((c) => /-num-/.test(c)).forEach((c) => el.classList.remove(c));
        this.fill(el, freshAtoms(base, now, marksFor(fmt, now)), p.by);
        if (fmt?.align) el.style.textAlign = fmt.align;
        this.setStyle(el, fmt?.style);
        this.owner.set(el, [{ id: p.id }]);
      }
      el.dataset.era = !now && !live ? 'cut' : '';
      if (!el.dataset.era) delete el.dataset.era;
      if (x.el) x.el.replaceWith(el);
      x.el = el;
      x.key = key;
      touch(el);
    }
    // Its place: after what comes before it, outside a table unless it is a row of it.
    let after = prev;
    let el = x.el;
    if (row && prev?.tagName !== 'TR') {
      let t = el.closest('table[data-new]');
      if (!t) { t = document.createElement('table'); t.dataset.new = '1'; t.style.cssText = 'width:100%;border-collapse:collapse;margin:6pt 0'; t.append(document.createElement('tbody')); t.tBodies[0].append(el); }
      el = t;
    }
    if (el.tagName !== 'TR' && prev) after = prev.closest('table') || prev;
    if (after) { if (after.nextSibling !== el) { after.after(el); touch(el); } } else { const art = this.body.querySelector('article'); if (art.firstChild !== el) { art.prepend(el); touch(el); } }
    return x.el;
  }

  /** New words in a copy of another paragraph: its main run's look is kept, its own words go. */
  fill(el, atoms, by) {
    const nodes = textNodes(el).filter((n) => n.data.trim());
    const main = nodes.sort((a, b) => b.data.length - a.data.length)[0];
    let holder = main?.parentElement;
    while (holder && holder !== el && /^(INS|DEL|SUP|SUB|A)$/.test(holder.tagName)) holder = holder.parentElement;
    const shell = holder && holder !== el && holder.tagName === 'SPAN' ? holder.cloneNode(false) : document.createElement('span');
    const inner = el.tagName === 'TD' ? el.querySelector('p') || el : el;
    if (inner !== el) [...el.children].forEach((k) => { if (k !== inner) k.remove(); });
    shell.append(drawAtoms(atoms, by));
    if (!shell.textContent) shell.append(document.createElement('br'));
    inner.replaceChildren(shell);
  }

  // ---------- pages ----------

  /** Long sections cut into pages, as Word would, and numbered. */
  paginate(dirty = null) {
    const all = [...this.body.querySelectorAll(`:scope > section.${CLASS}`)];
    if (!this.first) { this.first = true; dirty = null; all.forEach((s, i) => { s.dataset.page = String(i); }); }
    const heads = all.filter((s) => s.dataset.page !== undefined);
    for (const s of heads) {
      if (dirty && !dirty.has(s.dataset.page)) continue;
      this.join(s);
      this.split(s);
    }
    this.number();
  }

  join(s) {
    const art = s.querySelector(':scope > article:last-of-type');
    for (let n = s.nextElementSibling; n && n.dataset.of === s.dataset.page; n = s.nextElementSibling) {
      const from = n.querySelector(':scope > article');
      const part = from.firstElementChild;
      if (part?.dataset.rest) {
        const t = art.lastElementChild;
        t.tBodies[0] ? [...part.rows].forEach((r) => t.tBodies[0].append(r)) : [...part.rows].forEach((r) => t.append(r));
        part.remove();
      }
      art.append(...from.childNodes);
      if (n.dataset.notes) s.querySelector(':scope > article:last-of-type').after(...n.querySelectorAll(':scope > ol'));
      n.remove();
    }
  }

  split(s) {
    const zoom = s.getBoundingClientRect().width / s.offsetWidth || 1;
    const full = parseFloat(getComputedStyle(s).minHeight) || 0;
    if (!full) return;
    let page = s;
    for (let guard = 0; guard < 400; guard += 1) {
      const art = page.querySelector(':scope > article:last-of-type');
      if (!art || page.offsetHeight <= full + 2 || getComputedStyle(art).columnCount > 1) return;
      const over = page.offsetHeight - full;
      const box = art.getBoundingClientRect();
      const limit = box.top + (art.offsetHeight - over) * zoom;
      const kids = [...art.children];
      let k = kids.findIndex((c) => c.getBoundingClientRect().bottom > limit + 1);
      if (k < 0) return;
      // Only empty lines left (often the one that holds a page break): no page of its own for them.
      if (kids.slice(k).every((c) => c.tagName === 'P' && !c.textContent.trim() && !c.querySelector('img,svg'))) return;
      const rest = page.cloneNode(false);
      delete rest.dataset.page;
      rest.dataset.of = s.dataset.page;
      const art2 = art.cloneNode(false);
      const kid = kids[k];
      let moved = null;
      if (kid.tagName === 'TABLE') {
        const rows = [...kid.rows];
        let r = rows.findIndex((x) => x.getBoundingClientRect().bottom > limit + 1);
        // Never cut through cells joined down the rows.
        const crosses = (at) => rows.slice(0, at).some((x, i) => [...x.cells].some((c) => c.rowSpan > at - i));
        while (r > 0 && crosses(r)) r -= 1;
        if (r > 1 || (k === 0 && r > 0)) {
          moved = kid.cloneNode(false);
          moved.dataset.rest = '1';
          const cols = kid.querySelector(':scope > colgroup');
          if (cols) moved.append(cols.cloneNode(true));
          const tb = document.createElement('tbody');
          tb.append(...rows.slice(r));
          moved.append(tb);
          k += 1;
        }
      }
      if (!moved) {
        // A heading, or a caption over its table, is not left alone at the foot of a page.
        const lone = (c) => c && (/_heading/.test(c.className) || c.dataset.keep || (c.tagName === 'P' && c.textContent.trim() && c.textContent.length < 90 && isHeading(c.textContent.trim())));
        let back = k;
        while (back > 0 && k - back < 3 && lone(kids[back - 1])) back -= 1;
        k = back > 0 ? back : k;
        if (k === 0) { k = 1; if (!kids[1]) return; }
      }
      if (moved) art2.append(moved);
      art2.append(...kids.slice(k));
      if (!art2.childNodes.length) return;
      page.querySelectorAll(':scope > header').forEach((h) => rest.append(h.cloneNode(true)));
      rest.append(art2);
      const notes = page.querySelectorAll(':scope > ol');
      if (notes.length) { rest.append(...notes); rest.dataset.notes = '1'; delete page.dataset.notes; }
      page.querySelectorAll(':scope > footer').forEach((h) => rest.append(h.cloneNode(true)));
      page.after(rest);
      page = rest;
    }
  }

  number() {
    const pages = [...this.body.querySelectorAll(`:scope > section.${CLASS}`)];
    let sec = 0;
    let n = 0;
    let fresh = true;
    pages.forEach((s) => {
      const about = this.sections[sec] || { fmt: 'decimal' };
      this.frame(s, about.border && !(about.border.first && !fresh) ? about.border : null);
      n = fresh && about.start !== undefined ? Number(about.start) : n + 1;
      fresh = false;
      s.querySelectorAll('header, footer').forEach((h) => {
        if (!h.dataset.checked) { h.dataset.checked = '1'; textNodes(h).forEach((t) => { const m = t.data.match(/[\uE000\uE001]/); if (!m) return; const x = document.createElement('span'); x.dataset.no = m[0] === PAGE ? 'page' : 'all'; t.replaceWith(x); }); }
        h.querySelectorAll('[data-no]').forEach((x) => { x.textContent = x.dataset.no === 'page' ? pageNumber(n, about.fmt) : String(pages.length); });
      });
      const next = s.nextElementSibling;
      const ends = this.endOf(s);
      if (ends !== undefined && !(next && next.dataset.of !== undefined && next.dataset.of === (s.dataset.of ?? s.dataset.page))) { sec = Number(ends) + 1; fresh = true; }
    });
    this.count = pages.length;
  }

  /** The frame round a page, as the file sets it. */
  frame(s, border) {
    let el = s.querySelector(':scope > [data-frame]');
    if (!border) { el?.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.dataset.frame = '';
    const c = getComputedStyle(s);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const b = border.sides[side];
      const pad = c.getPropertyValue(`padding-${side}`);
      el.style[side] = border.page ? `${b?.gap || 0}pt` : `calc(${pad} - ${b?.gap || 0}pt)`;
      if (b) el.style.setProperty(`border-${side}`, b.css);
    }
    s.prepend(el);
  }

  endOf(s) {
    const head = s.dataset.page !== undefined ? s : this.body.querySelector(`section[data-page="${s.dataset.of}"]`);
    return head?.dataset.ends;
  }

  // ---------- editing in place ----------

  /** The paragraph or cell a click landed on: { id, cell, figure, el }. */
  hit(target) {
    for (let el = target; el && el !== this.host; el = el.parentElement) {
      const list = this.owner.get(el);
      if (list?.length) return { ...list[0], ids: list.map((x) => x.id), el };
    }
    return null;
  }

  elOf(id) { return this.fresh.get(id)?.el || this.lineEl?.get(id) || null; }

  target(id, cell) {
    const el = this.elOf(id);
    if (!el) return null;
    if (cell === undefined || cell === null) return el;
    const td = el.tagName === 'TR' ? [...el.cells].find((c) => this.owner.get(c)?.[0]?.cell === cell) : null;
    return td;
  }

  /** What is typed in an element now, one string for each line in it. */
  static read(el) {
    let s = '';
    const walk = (n) => {
      if (n.nodeType === 3) { s += n.data; return; }
      if (n.nodeType !== 1 || n.dataset.auto !== undefined || n.tagName === 'STYLE') return;
      if (n.tagName === 'BR') { s += '\n'; return; }
      if (n !== el && /^(P|DIV)$/.test(n.tagName) && s && !/\s$/.test(s) && !n.querySelector('img')) s += ' ';
      n.childNodes.forEach(walk);
    };
    walk(el);
    return s.split('\n').map((x) => x.replace(/\s+/g, ' ').trim());
  }

  /** The selection inside el as offsets in the text read() gives (one line), or null. */
  static selection(el) {
    const sel = document.getSelection();
    if (!sel?.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
    const upTo = (node, off) => {
      const x = document.createRange();
      x.setStart(el, 0);
      x.setEnd(node, off);
      const box = document.createElement('div');
      box.append(x.cloneContents());
      box.querySelectorAll('[data-auto]').forEach((n) => n.remove());
      return box.textContent.replace(/\s+/g, ' ').replace(/^ /, '').length;
    };
    return { s: upTo(r.startContainer, r.startOffset), e: upTo(r.endContainer, r.endOffset), node: r.startContainer };
  }

  static select(el, s, e = s) {
    const sel = document.getSelection();
    const r = document.createRange();
    const nodes = textNodes(el, (n) => n.parentElement.closest('[data-auto]'));
    let k = 0;
    let space = true;
    let from = null;
    let to = null;
    for (const n of nodes) {
      for (let i = 0; i <= n.data.length; i += 1) {
        if (!from && k >= s) from = [n, i];
        if (!to && k >= e) to = [n, i];
        if (to || i === n.data.length) break;
        const ws = /\s/.test(n.data[i]);
        if (!ws || !space) k += 1;
        space = ws;
      }
      if (to) break;
    }
    const last = nodes[nodes.length - 1];
    if (from) r.setStart(...from); else if (last) r.setStart(last, last.data.length); else r.selectNodeContents(el);
    if (to) r.setEnd(...to); else if (last) r.setEnd(last, last.data.length);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  row(id, cell, text) {
    const p = this.doc.paras.find((x) => x.id === id);
    const cells = rowCells(p.t ?? p.o);
    cells[cell] = text;
    return makeRow(cells).replace(/\s+/g, ' ');
  }
}

