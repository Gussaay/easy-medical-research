// The document drawn as one page that is typed on directly, as in Word: no box opens, the cursor
// goes where it is put, Enter makes a paragraph, Backspace joins two. The browser does the typing;
// this reads the page back into the document (flowtext.js) when the cursor leaves a paragraph,
// after a short pause, and before anything else is done. Tables keep their cells and figures their
// own tools. React only owns the box around it.
import { BRAND, isAppName } from './brand.js';
import { figureNumber, isFigure } from './figures.js';
import { rowCells, tableRuns } from './tables.js';
import { marksFor } from './layoutdoc.js';
import { foldTyping, levelOf, marksOf, nowOf, pieces } from './flowtext.js';

const AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g;
/** The side a paragraph starts from: the script most of its letters are written in. */
export const sideOf = (text) => {
  const ar = (String(text || '').match(AR) || []).length;
  const la = (String(text || '').match(/[A-Za-z]/g) || []).length;
  return !ar && !la ? 'auto' : ar >= la ? 'rtl' : 'ltr';
};
const IDLE = 2500;
const isApp = (by) => isAppName(by || BRAND.latinName);

function styled(text, f) {
  let node = document.createTextNode(text);
  const wrap = (tag, css) => { const el = document.createElement(tag); if (css) el.style.cssText = css; el.append(node); node = el; };
  if (!f) return node;
  if (f.v) wrap(f.v === 'sup' ? 'sup' : 'sub');
  if (f.u) wrap('u');
  if (f.i) wrap('i'); else if (f.i === 0 || f.i === false) wrap('span', 'font-style:normal');
  if (f.b) wrap('b'); else if (f.b === 0 || f.b === false) wrap('span', 'font-weight:normal');
  return node;
}

const BOLD = /^(B|STRONG)$/;
const ITALIC = /^(I|EM)$/;
/** The words of a block and how each run looks, change marks left out. */
export function readRuns(el, keepHard = false) {
  const runs = [];
  const walk = (node, f) => {
    for (const k of node.childNodes) {
      if (k.nodeType === 3) {
        const text = k.nodeValue.replace(/[\r\n\t]+/g, ' ').replace(/\u200b/g, '');
        if (text) runs.push({ text: keepHard ? text : text.replace(/\u00a0/g, ' '), f });
        continue;
      }
      if (k.nodeType !== 1 || k.tagName === 'DEL' || k.dataset.skip !== undefined) continue;
      if (k.tagName === 'BR') { if (runs.length && k.nextSibling) runs.push({ text: ' ', f }); continue; }
      let g = f;
      const set = (x) => { g = { ...g, ...x }; };
      const w = k.style?.fontWeight;
      if (BOLD.test(k.tagName)) set({ b: 1 });
      if (w) set({ b: w === 'normal' || Number(w) < 600 ? 0 : 1 });
      if (ITALIC.test(k.tagName)) set({ i: 1 });
      if (k.style?.fontStyle) set({ i: k.style.fontStyle === 'italic' ? 1 : 0 });
      if (k.tagName === 'U' || /underline/.test(k.style?.textDecorationLine || '')) set({ u: 1 });
      if (k.tagName === 'SUP') set({ v: 'sup' });
      if (k.tagName === 'SUB') set({ v: 'sub' });
      walk(k, g);
    }
  };
  walk(el, null);
  return runs;
}
const textOf = (el) => readRuns(el, true).map((r) => r.text).join('');

export class FlowPage {
  /** on: { save(doc, label), typing(list), pick(id), state(at), figures([{ id, el }]), undo() } */
  constructor(host, on) {
    this.host = host;
    this.on = on;
    this.drawn = new Map(); // id -> text the page shows
    this.keys = new Map(); // element -> what it was drawn from
    this.els = new Map(); // id -> element
    this.dirty = false;
    this.timer = 0;
    host.contentEditable = 'true';
    host.spellcheck = false;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, 'false'); } catch { /* older webview */ }
    this.off = [];
    const listen = (t, name, fn) => { t.addEventListener(name, fn); this.off.push(() => t.removeEventListener(name, fn)); };
    listen(host, 'beforeinput', (e) => this.before(e));
    listen(host, 'input', (e) => { if (!this.foreign(e.target)) this.typed(); });
    listen(host, 'compositionend', () => setTimeout(() => this.typed(), 0));
    listen(host, 'paste', (e) => this.paste(e));
    listen(host, 'drop', (e) => { if (!this.foreign(e.target)) e.preventDefault(); });
    listen(host, 'keydown', (e) => this.key(e));
    listen(host, 'focusout', (e) => { if (!host.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('[data-keep-edit]')) { this.commit(); this.redraw = true; this.refresh(); this.redraw = false; } });
    listen(document, 'selectionchange', () => this.moved());
    listen(host, 'click', (e) => { const el = e.target.closest?.('[data-id]'); if (el && el.dataset.change) this.on.pick(el.dataset.id); });
  }

  destroy() { clearTimeout(this.timer); this.off.forEach((f) => f()); }

  foreign(t) { return Boolean(t?.closest?.('[data-fig]')); }

  // ---------- drawing ----------

  set(doc, { track = true, hidden = new Set(), author = 'You' } = {}) {
    // Typing that is not saved yet goes in first, on top of the newer document.
    if (this.dirty && this.doc && doc !== this.doc) { this.doc = doc; doc = this.commit(); } // eslint-disable-line no-param-reassign
    this.doc = doc;
    this.track = track;
    this.hidden = hidden;
    this.author = author;
    const caret = this.caret();
    const show = doc.paras.filter((p) => !hidden.has(p.id) && (track ? p.o || nowOf(p) : nowOf(p)));
    const wanted = [];
    const figs = [];
    const drawn = new Map();
    const els = new Map();
    for (const run of tableRuns(show, (p) => nowOf(p) || p.o)) {
      if (run.table) { wanted.push(this.table(run.items, drawn, els)); continue; }
      for (const p of run.items) {
        const text = nowOf(p);
        drawn.set(p.id, text);
        if (isFigure(text || p.o)) {
          let el = this.els.get(p.id);
          if (!el?.dataset.fig) { el = document.createElement('div'); el.dataset.id = p.id; el.dataset.fig = figureNumber(text || p.o); el.contentEditable = 'false'; el.dataset.numerals = 'latin'; }
          els.set(p.id, el); wanted.push(el); figs.push({ id: p.id, el });
          continue;
        }
        let el = this.els.get(p.id);
        if (!el || el.tagName !== 'P') { el = document.createElement('p'); el.dataset.find = ''; el.dataset.numerals = 'latin'; }
        el.dataset.id = p.id;
        this.fill(el, p, caret);
        els.set(p.id, el);
        wanted.push(el);
      }
    }
    // The line the cursor stands on, new and still empty, stays.
    const here = this.block();
    this.drawn = drawn;
    this.els = els;
    const keep = here && here.parentElement === this.host && !here.dataset.id && here.tagName === 'P' ? here : null;
    const want = new Set(wanted);
    [...this.host.childNodes].forEach((k) => { if (!want.has(k) && k !== keep) k.remove(); });
    let at = this.host.firstChild;
    for (const el of wanted) {
      while (at && at === keep) at = at.nextSibling;
      if (at === el) at = el.nextSibling; else this.host.insertBefore(el, at);
    }
    if (!this.host.firstChild) { const p = document.createElement('p'); p.append(document.createElement('br')); this.host.append(p); }
    this.count = this.host.childElementCount;
    if (caret && !this.host.contains(document.getSelection()?.anchorNode)) this.putCaret(caret);
    const sig = figs.map((f) => f.id).join();
    if (sig !== this.figSig || figs.some((f, i) => this.figs?.[i]?.el !== f.el)) { this.figSig = sig; this.figs = figs; this.on.figures(figs); }
  }

  /** Whether the document is the one typing itself just saved, so the words on the page are already right. */
  still() { return !this.redraw && this.doc.at === this.ownAt; }

  fill(el, p, caret) {
    const now = nowOf(p);
    const f = this.doc.fmt?.[p.id];
    const change = this.track && p.t !== undefined && p.t !== p.o;
    const key = JSON.stringify([change ? p.o : 0, now, change ? p.by : 0, f || 0]);
    if (this.keys.get(el) === key) return;
    // The paragraph being typed in is left alone while it already reads right: redrawing it would
    // close the phone's keyboard suggestions. It is drawn again when the cursor leaves.
    if (caret?.id === p.id && caret.cell === undefined && textOf(el) === now && this.still()) { this.keys.delete(el); return; }
    this.keys.set(el, key);
    const level = f?.style ?? levelOf(now || p.o);
    if (level) el.dataset.h = level; else delete el.dataset.h;
    el.style.textAlign = f?.align || '';
    const side = sideOf(now || p.o);
    if (el.dir !== side) el.dir = side;
    if (change) { el.dataset.change = isApp(p.by) ? 'app' : 'you'; el.dataset.kind = !p.o ? 'new' : !now ? 'gone' : 'edit'; } else { delete el.dataset.change; delete el.dataset.kind; }
    this.draw(el, change ? p.o : now, now, marksFor(f, now), p.by, change);
    if (caret?.id === p.id && caret.cell === undefined) this.putCaret(caret);
  }

  draw(el, base, now, marks, by, change) {
    const nodes = pieces(base, now, marks, change).map((r) => {
      const inner = styled(r.text, r.f);
      if (r.st === 'eq') return inner;
      const m = document.createElement(r.st);
      if (isApp(by)) m.dataset.by = 'app';
      if (r.st === 'del') m.contentEditable = 'false';
      m.append(inner);
      return m;
    });
    if (!now) nodes.push(document.createElement('br'));
    el.replaceChildren(...nodes);
  }

  table(rows, drawn, els) {
    const first = this.els.get(rows[0].id);
    let box = first?.closest?.('[data-table]') || rows.map((p) => this.els.get(p.id)?.closest?.('[data-table]')).find(Boolean);
    if (!box || this.taken?.has(box)) { box = document.createElement('div'); box.dataset.table = ''; box.contentEditable = 'false'; box.dataset.numerals = 'latin'; box.append(document.createElement('table')); box.firstChild.append(document.createElement('tbody')); }
    const body = box.querySelector('tbody');
    const cols = Math.max(...rows.map((p) => rowCells(nowOf(p) || p.o).length));
    const arabic = sideOf(rows.map((p) => nowOf(p) || p.o).join(' ')) === 'rtl';
    box.dir = arabic ? 'rtl' : 'ltr';
    const list = rows.map((p) => {
      const now = nowOf(p);
      drawn.set(p.id, now);
      let tr = this.els.get(p.id);
      if (tr?.tagName !== 'TR') tr = document.createElement('tr');
      tr.dataset.id = p.id;
      els.set(p.id, tr);
      const f = this.doc.fmt?.[p.id];
      const change = this.track && p.t !== undefined && p.t !== p.o;
      const key = JSON.stringify([change ? p.o : 0, now, change ? p.by : 0, f || 0, cols]);
      if (this.keys.get(tr) === key) return tr;
      if (tr.contains(document.activeElement) && this.still() && now && [...tr.cells].map((c) => textOf(c).trim()).join('|') === rowCells(now).join('|')) { this.keys.delete(tr); return tr; }
      this.keys.set(tr, key);
      if (change) { tr.dataset.change = isApp(p.by) ? 'app' : 'you'; tr.dataset.kind = !p.o ? 'new' : !now ? 'gone' : 'edit'; } else { delete tr.dataset.change; delete tr.dataset.kind; }
      const after = rowCells(now || p.o);
      const before = rowCells(p.o || now);
      const pair = change && p.o && now && before.length === after.length;
      tr.replaceChildren(...after.map((c, k) => {
        const td = document.createElement('td');
        td.dataset.find = '';
        td.dir = sideOf(c) === 'auto' ? box.dir : sideOf(c);
        if (k === after.length - 1 && cols > after.length) td.colSpan = cols - after.length + 1;
        const cf = f?.cells?.[k];
        if (cf?.align) td.style.textAlign = cf.align;
        const was = !change ? c : !p.o ? '' : !now ? c : pair ? before[k] : c;
        this.draw(td, was, now ? c : '', marksFor(cf, c), p.by, change);
        td.contentEditable = now ? 'true' : 'false';
        return td;
      }));
      return tr;
    });
    if (body.childNodes.length !== list.length || list.some((tr, i) => body.childNodes[i] !== tr)) body.replaceChildren(...list);
    return box;
  }

  // ---------- the cursor ----------

  /** The paragraph or row the cursor is in: an element right under the page, or a table cell's row. */
  block(node = document.getSelection()?.anchorNode) {
    if (!node || !this.host.contains(node) || node === this.host) return null;
    let el = node.nodeType === 1 ? node : node.parentElement;
    const td = el.closest('td');
    if (td && this.host.contains(td)) return td;
    while (el && el.parentElement !== this.host) el = el.parentElement;
    return el;
  }

  offset(el, node, at) {
    const r = document.createRange();
    r.selectNodeContents(el);
    try { r.setEnd(node, at); } catch { return 0; }
    const box = document.createElement('div');
    box.append(r.cloneContents());
    return textOf(box).length;
  }

  caret() {
    const s = document.getSelection();
    const el = this.block(s?.anchorNode);
    if (!el || this.foreign(el)) return null;
    const row = el.tagName === 'TD' ? el.parentElement : null;
    const id = (row || el).dataset.id;
    if (!id) return null;
    const a = this.offset(el, s.anchorNode, s.anchorOffset);
    const end = this.block(s.focusNode);
    const b = end === el ? this.offset(el, s.focusNode, s.focusOffset) : a;
    return { id, el, s: Math.min(a, b), e: Math.max(a, b), ...(row ? { cell: el.cellIndex } : {}) };
  }

  spot(el, n) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let last = null;
    let left = n;
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (t.parentElement.closest('del')) continue;
      if (left <= t.length) return [t, left];
      left -= t.length;
      last = t;
    }
    return last ? [last, last.length] : [el, 0];
  }

  putCaret({ id, cell, s, e = s }) {
    let el = this.els.get(id);
    if (cell !== undefined) el = el?.cells?.[cell];
    if (!el) return;
    const sel = document.getSelection();
    const [a, ao] = this.spot(el, s);
    const [b, bo] = this.spot(el, e);
    try { sel.setBaseAndExtent(a, ao, b, bo); } catch { /* the words went */ }
  }

  moved() {
    const el = this.block();
    if (this.foreign(el)) return;
    if (el !== this.was) {
      const old = this.was;
      this.was = el;
      if (old && this.dirty) this.commit();
      else if (old) this.refresh();
    }
    if (!el) return;
    clearTimeout(this.tellTimer);
    this.tellTimer = setTimeout(() => this.tell(), 60);
  }

  tell() {
    const c = this.caret();
    if (!c) { const el = this.block(); if (el) this.on.state({ live: true, style: 0 }); return; }
    const node = document.getSelection().anchorNode;
    const x = node.nodeType === 1 ? node : node.parentElement;
    const css = getComputedStyle(x);
    let u = false;
    for (let y = x; y && y !== c.el; y = y.parentElement) if (y.tagName === 'U') u = true;
    const f = this.doc.fmt?.[c.id];
    this.on.state({
      live: true, target: { id: c.id, cell: c.cell }, b: Number(css.fontWeight) >= 600, i: css.fontStyle === 'italic', u,
      align: getComputedStyle(c.el).textAlign.replace('start', 'left'), style: f?.style ?? Number(c.el.dataset.h || 0),
    });
  }

  // ---------- typing ----------

  before(e) {
    if (this.foreign(e.target)) return;
    const td = this.block();
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); if (e.inputType === 'historyUndo') { this.commit(); this.on.undo(); } return; }
    if (e.inputType === 'insertLineBreak' || (td?.tagName === 'TD' && e.inputType === 'insertParagraph')) {
      e.preventDefault();
      if (td?.tagName === 'TD') this.nextCell(td, 1); else document.execCommand('insertParagraph');
    }
  }

  key(e) {
    if (this.foreign(e.target)) return;
    const td = this.block();
    if (e.key === 'Tab' && td?.tagName === 'TD') { e.preventDefault(); this.nextCell(td, e.shiftKey ? -1 : 1); }
  }

  nextCell(td, dir) {
    const cells = [...td.closest('table').querySelectorAll('td')];
    const to = cells[cells.indexOf(td) + dir];
    if (!to) return;
    const r = document.createRange();
    r.selectNodeContents(to);
    r.collapse(false);
    to.focus?.({ preventScroll: true });
    const s = document.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  paste(e) {
    if (this.foreign(e.target)) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') || '';
    const cell = this.block()?.tagName === 'TD';
    const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ')).filter((l) => l.trim());
    this.pasting = true;
    if (cell) document.execCommand('insertText', false, lines.join(' '));
    else lines.forEach((l, i) => { if (i) document.execCommand('insertParagraph'); document.execCommand('insertText', false, l); });
    this.pasting = false;
    this.typed();
  }

  typed() {
    if (this.pasting) return;
    // A line split by Enter is copied with its number and its look: the new empty one starts plain.
    const seen = new Set();
    let split = false;
    for (const el of this.host.children) {
      const id = el.dataset.id;
      if (!id) continue;
      if (!seen.has(id)) { seen.add(id); continue; }
      split = true;
      this.keys.delete(el);
      if (!textOf(el).trim()) { delete el.dataset.id; delete el.dataset.h; delete el.dataset.change; delete el.dataset.kind; el.style.textAlign = ''; if (!el.firstChild) el.append(document.createElement('br')); }
    }
    this.dirty = true;
    const el = this.block();
    const own = el && (el.tagName === 'TD' ? el.parentElement : el);
    if (own) this.keys.delete(own);
    if (el && el.tagName === 'P') { const side = sideOf(textOf(el)); if (el.dir !== side) el.dir = side; }
    this.keepWords();
    clearTimeout(this.timer);
    const shape = split || this.host.childElementCount !== this.count;
    this.count = this.host.childElementCount;
    this.timer = setTimeout(() => this.commit(), shape ? 400 : IDLE);
  }

  /** What was typed and is not saved yet goes on the device with every key. */
  keepWords() {
    const c = this.block();
    const el = c && (c.tagName === 'TD' ? c.parentElement : c);
    const p = el?.dataset.id && this.doc.paras.find((x) => x.id === el.dataset.id);
    if (!p) return;
    const base = nowOf(p);
    const text = el.tagName === 'TR' ? `| ${[...el.cells].map((x) => textOf(x).trim()).join(' | ')} |` : textOf(el);
    this.waiting = { ...(this.waiting || {}), [p.id]: { id: p.id, base, text } };
    this.on.typing(Object.values(this.waiting).filter((x) => x.text !== x.base));
  }

  blocks() {
    const out = [];
    for (const el of [...this.host.childNodes]) {
      if (el.nodeType === 3) {
        // Words typed right on an empty page, outside any paragraph.
        if (!el.nodeValue.trim()) continue;
        const p = document.createElement('p'); el.replaceWith(p); p.append(el);
        out.push({ el: p, id: '', text: el.nodeValue, marks: [] });
        continue;
      }
      if (el.nodeType !== 1) continue;
      if (el.dataset.fig) { out.push({ el, id: el.dataset.id, figure: true }); continue; }
      if (el.dataset.table !== undefined) {
        for (const tr of el.querySelectorAll('tr')) {
          // A row being deleted holds only struck words.
          if (tr.dataset.kind === 'gone') { out.push({ el: tr, id: tr.dataset.id, figure: true }); continue; }
          out.push({ el: tr, id: tr.dataset.id, cells: [...tr.cells].map((c) => { const r = readRuns(c, /\u00a0/.test(this.drawn.get(tr.dataset.id) || '')); return { text: r.map((x) => x.text).join('').trim(), marks: marksOf(r) }; }) });
        }
        continue;
      }
      const r = readRuns(el, /\u00a0/.test(this.drawn.get(el.dataset.id) || ''));
      out.push({ el, id: el.dataset.id || '', text: r.map((x) => x.text).join(''), marks: marksOf(r) });
    }
    return out;
  }

  /** Read the page back into the document and save it. Returns the document as it is now. */
  commit() {
    clearTimeout(this.timer);
    if (!this.dirty || !this.doc) return this.doc;
    this.dirty = false;
    const list = this.blocks();
    const { doc, ids, touched } = foldTyping(this.doc, this.drawn, list, { by: this.author, why: this.on.why });
    this.waiting = null;
    if (!touched) { this.on.typing([]); return this.doc; }
    list.forEach((b, i) => {
      if (b.el.dataset.fig || b.el.tagName === 'TR') return;
      if (ids[i]) { b.el.dataset.id = ids[i]; b.el.dataset.find = ''; b.el.dataset.numerals = 'latin'; this.els.set(ids[i], b.el); } else delete b.el.dataset.id;
      this.keys.delete(b.el);
    });
    this.doc = doc;
    this.ownAt = doc.at;
    this.on.save(doc);
    this.on.typing([]);
    return doc;
  }

  /** Draw again what was left as typed, once the cursor is elsewhere. */
  refresh() {
    if (this.doc && !this.dirty) this.set(this.doc, { track: this.track, hidden: this.hidden, author: this.author });
  }

  // ---------- the tools ----------

  format(name, value) {
    const cmd = name === 'v' ? (value === 'sup' ? 'superscript' : 'subscript') : { b: 'bold', i: 'italic', u: 'underline' }[name];
    document.execCommand(cmd);
    this.dirty = true;
    this.touchSelection();
    this.commit();
    this.tell();
  }

  // Bold over several paragraphs: every one of them is read again.
  touchSelection() {
    const s = document.getSelection();
    for (const el of this.host.children) if (s.containsNode(el, true)) this.keys.delete(el);
  }

  /** Every paragraph the selection touches. */
  chosen() {
    const s = document.getSelection();
    if (!s?.rangeCount || !this.host.contains(s.anchorNode)) return [];
    return [...this.host.children].filter((el) => el.tagName === 'P' && el.dataset.id && s.containsNode(el, true)).map((el) => el.dataset.id);
  }

  look(change) {
    this.commit();
    const c = this.caret() || this.lastCaret;
    if (!c) return;
    const fmt = { ...(this.doc.fmt || {}) };
    if (c.cell !== undefined) {
      const old = fmt[c.id] || {};
      fmt[c.id] = { ...old, cells: { ...old.cells, [c.cell]: { ...old.cells?.[c.cell], ...change } } };
    } else (this.chosen().length ? this.chosen() : [c.id]).forEach((id) => { fmt[id] = { ...fmt[id], ...change }; });
    this.put({ ...this.doc, fmt, at: Date.now() }, c);
  }

  /** Save a document made by a tool, and keep the cursor. */
  put(doc, caret, label) {
    this.doc = doc;
    this.redraw = true;
    this.set(doc, { track: this.track, hidden: this.hidden, author: this.author });
    this.redraw = false;
    if (caret) this.putCaret(caret);
    this.on.save(doc, label);
    this.tell();
  }

  /** Change the words of the paragraph the cursor is in: fn(text, at) returns { text, at }. */
  rewrite(fn, label) {
    this.commit();
    const c = this.caret();
    const p = c && c.cell === undefined && this.doc.paras.find((x) => x.id === c.id);
    if (!p) return false;
    const out = fn(nowOf(p), c.e);
    const next = { ...p, t: out.text, by: this.author, why: label, at: Date.now() };
    delete next.chain;
    this.put({ ...this.doc, paras: this.doc.paras.map((x) => (x.id === p.id ? next : x)), at: Date.now() }, { id: p.id, s: out.at }, label);
    return true;
  }

  el(id) { return this.els.get(id); }
}
