import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PageSheet } from '../lib/pagesheet.js';
import { marksFor } from '../lib/layoutdoc.js';
import { insertCitation } from '../lib/editorTools.js';
import { changed, editPara, insertAfter } from '../lib/tracked.js';
import { makeRow, rowCells } from '../lib/tables.js';
import '../styles/pages.css';

const nowOf = (p) => p.t ?? p.o;

/**
 * The uploaded Word file as its own pages, typed in where the words stand.
 * Every edit is a tracked change in the same paper the rest of the app works
 * on. On a phone a tap opens the paragraph in a box under the page instead,
 * because words this small cannot be typed in.
 */
const LayoutPages = forwardRef(function LayoutPages({ bytes, doc, view, figures, zoom, author, onSave, onPick, onOpen, onState, onFail, L }, ref) {
  const host = useRef(null);
  const frame = useRef(null);
  const sheet = useRef(null);
  const live = useRef(null); // { id, cell, ids, el }
  const last = useRef(null); // the paragraph or cell last worked in
  const props = useRef({});
  props.current = { doc, view, figures, author, onSave, onPick, onOpen, onState, L };
  const [ready, setReady] = useState(false);

  const draw = useCallback((next = null) => {
    const { doc: d, view: v, figures: f } = props.current;
    const e = live.current;
    return sheet.current?.apply(next || d, v, { figures: f, editing: e && { id: e.id, cell: e.cell } });
  }, []);

  useEffect(() => {
    let on = true;
    setReady(false);
    const s = new PageSheet(host.current);
    import('../lib/pagefonts.js').then((m) => m.loadPageFonts()).catch(() => {}).then(() => s.load(bytes, props.current.doc?.look || null)).then(() => {
      if (!on) return;
      sheet.current = s;
      if (!draw()) { onFail(); return; }
      setReady(true);
      tell();
    }).catch((e) => { console.warn('The uploaded file could not be drawn.', e); if (on) onFail(); });
    return () => { on = false; sheet.current = null; live.current = null; };
  }, [bytes, JSON.stringify(doc?.look || null)]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (ready && !draw()) onFail(); }, [doc, view, figures, ready, draw]); // eslint-disable-line react-hooks/exhaustive-deps

  // The page's width is fixed by the file; it is made to fit the space, or shown at the size asked for.
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    if (!ready) return undefined;
    const size = () => {
      const w = Math.max(...[...host.current.querySelectorAll('section')].map((s) => s.offsetWidth), 1);
      setFit(Math.min(1.25, (frame.current.clientWidth - 2) / w));
    };
    size();
    const o = new ResizeObserver(size);
    o.observe(frame.current);
    return () => o.disconnect();
  }, [ready]);
  const scale = zoom === 'fit' ? fit : zoom;

  const tell = () => {
    const e = live.current || last.current;
    const el = live.current?.el;
    let at = {};
    if (el) {
      const n = document.getSelection()?.anchorNode;
      const x = n && el.contains(n) ? (n.nodeType === 1 ? n : n.parentElement) : el;
      const c = getComputedStyle(x);
      let u = false;
      for (let y = x; y && y !== el.parentElement; y = y.parentElement) if (/underline/.test(getComputedStyle(y).textDecorationLine)) u = true;
      const fmt = props.current.doc.fmt?.[e.id];
      at = { b: Number(c.fontWeight) >= 600, i: c.fontStyle === 'italic', u, align: getComputedStyle(el.tagName === 'TD' ? el.querySelector('p') || el : el).textAlign, style: fmt?.style };
    }
    props.current.onState({ live: Boolean(el), target: e ? { id: e.id, cell: e.cell } : null, ...at, styles: sheet.current?.styleNames || {}, pages: sheet.current?.count || 0, heads: sheet.current?.heads() || [] });
  };

  /** The paper with what is typed now in it, or the same paper when nothing changed. */
  const typed = () => {
    const e = live.current;
    const { doc: d, author: by, L: T } = props.current;
    if (!e) return d;
    const lines = PageSheet.read(e.el);
    const meta = { by: by || 'You', why: T('Your edit', 'تعديلك') };
    const set = (x, id, text) => { const p = x.paras.find((q) => q.id === id); return !p || nowOf(p) === text ? x : editPara(x, id, text, meta); };
    if (e.cell !== undefined) return set(d, e.id, sheet.current.row(e.id, e.cell, lines.filter(Boolean).join(' ')));
    if (e.ids.length < 2) return set(d, e.id, lines.filter(Boolean).join(' '));
    const texts = lines.length === e.ids.length ? lines : [...lines.slice(0, e.ids.length - 1), lines.slice(e.ids.length - 1).join(' ').trim()];
    return e.ids.reduce((x, id, k) => set(x, id, texts[k] || ''), d);
  };

  /** What is being typed goes to the device with every key, before "Done" is ever pressed. */
  const keep = () => {
    if (!live.current) return;
    const { doc: d } = props.current;
    const next = typed();
    props.current.onTyping?.(live.current.ids.map((id) => ({ id, base: nowOf(d.paras.find((p) => p.id === id) || {}), text: nowOf(next.paras.find((p) => p.id === id) || {}) })).filter((x) => x.text !== x.base));
  };

  const release = () => {
    const e = live.current;
    if (!e) return;
    live.current = null;
    props.current.onTyping?.(null);
    last.current = { id: e.id, cell: e.cell, ids: e.ids };
    e.el.contentEditable = 'inherit';
    e.el.removeAttribute('contenteditable');
    sheet.current.keys.set(e.el, '\u0000');
    const f = sheet.current.fresh.get(e.id);
    if (f) f.key = null;
  };

  const commit = (label = '') => {
    if (!live.current) return props.current.doc;
    const { doc: d, onSave: save, L: T } = props.current;
    const e = live.current;
    let next = typed();
    const p = next.paras.find((x) => x.id === e.id);
    // A new paragraph left empty was never written.
    if (p && p.o === '' && !p.t) next = { ...next, paras: next.paras.filter((x) => x.id !== e.id) };
    release();
    if (next !== d) { props.current.doc = next; save(next, label || T('Your edit', 'تعديلك')); }
    draw(next);
    tell();
    return next;
  };

  const begin = (id, cell, caret = null) => {
    if (live.current) commit();
    const s = sheet.current;
    const seen = s.target(id, cell);
    const ids = cell === undefined && seen ? (s.owner.get(seen) || []).map((x) => x.id) : [id];
    live.current = { id, cell, ids: ids.length ? ids : [id], el: null };
    draw();
    const el = s.target(id, cell);
    if (!el) { live.current = null; return; }
    live.current.el = el;
    el.contentEditable = 'true';
    el.spellcheck = true;
    el.focus({ preventScroll: true });
    if (caret?.x !== undefined) {
      const r = document.caretRangeFromPoint?.(caret.x, caret.y);
      if (r && el.contains(r.startContainer)) { const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r); } else PageSheet.select(el, 1e9);
    } else if (caret) PageSheet.select(el, caret.s, caret.e ?? caret.s);
    else PageSheet.select(el, 1e9);
    const p = props.current.doc.paras.find((x) => x.id === id);
    props.current.onPick(p && changed(p) ? id : null);
    tell();
  };

  const onClick = (ev) => {
    if (!sheet.current || props.current.view === 'original') return;
    const hit = sheet.current.hit(ev.target);
    if (!hit) { commit(); return; }
    if (live.current && live.current.el.contains(ev.target)) { tell(); return; }
    if (!document.getSelection()?.isCollapsed) return;
    const { clientX: x, clientY: y } = ev;
    if (hit.figure || frame.current.clientWidth < 640) { commit(); last.current = hit; props.current.onOpen(hit.id, hit); return; }
    if (hit.el.dataset.era === 'cut' || hit.el.closest('[data-era="cut"]')) { commit(); props.current.onPick(hit.id); return; }
    begin(hit.id, hit.cell, { x, y });
  };

  const onKeyDown = (ev) => {
    const e = live.current;
    if (!e) return;
    const key = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && ['b', 'i', 'u'].includes(key)) { ev.preventDefault(); format(key); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); release(); draw(); tell(); return; }
    if (ev.key === 'Tab' && e.cell !== undefined) {
      ev.preventDefault();
      const p = props.current.doc.paras.find((x) => x.id === e.id);
      const k = e.cell + (ev.shiftKey ? -1 : 1);
      if (k >= 0 && k < rowCells(nowOf(p)).length) begin(e.id, k); else commit();
      return;
    }
    if (ev.key === 'Backspace' && !PageSheet.read(e.el).join('')) {
      const { doc: d } = props.current;
      const i = d.paras.findIndex((x) => x.id === e.id);
      if (d.paras[i]?.o === '' && i > 0 && e.cell === undefined) { ev.preventDefault(); const before = d.paras[i - 1]; commit(); if (sheet.current.target(before.id) && !/^\|/.test(nowOf(before))) begin(before.id, undefined); }
      return;
    }
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
    ev.preventDefault();
    if (e.cell !== undefined) { commit(); return; }
    const at = PageSheet.selection(e.el);
    if (e.ids.length > 1) { commit(); return; }
    // Enter: the words after the cursor become a paragraph of their own, as in Word.
    const text = PageSheet.read(e.el).join(' ').trim();
    const cut = at ? at.s : text.length;
    const { author: by, L: T, onSave: save } = props.current;
    const meta = { by: by || 'You', why: T('Your edit', 'تعديلك') };
    const base = typed();
    const p = base.paras.find((x) => x.id === e.id);
    const head = text.slice(0, cut).trim();
    if (!head) { commit(); return; }
    let next = head === nowOf(p) ? base : editPara(base, e.id, head, meta);
    const added = insertAfter(next, e.id, text.slice(cut).trim(), meta);
    next = added.doc;
    release();
    props.current.doc = next;
    save(next, T('New paragraph', 'فقرة جديدة'));
    begin(added.id, undefined, { s: 0 });
  };

  /** Bold, italic, underline, raised and lowered on the words selected, or on the word the cursor is in. */
  const format = (k, value) => {
    const e = live.current;
    const sel = e && PageSheet.selection(e.el);
    if (!sel) return;
    let { s, e: end } = sel;
    const lines = PageSheet.read(e.el).filter((x) => x || e.ids.length > 1);
    let line = 0;
    while (e.ids.length > 1 && line < lines.length - 1 && s >= lines[line].length) { s -= lines[line].length; end -= lines[line].length; line += 1; }
    const text = e.ids.length > 1 ? lines[line] : lines.join(' ');
    if (s === end) { while (s > 0 && !/\s/.test(text[s - 1])) s -= 1; while (end < text.length && !/\s/.test(text[end])) end += 1; }
    end = Math.min(end, text.length);
    if (s >= end) return;
    const x = sel.node.nodeType === 1 ? sel.node : sel.node.parentElement;
    const c = getComputedStyle(x);
    let f;
    if (k === 'b') f = { b: Number(c.fontWeight) >= 600 ? 0 : 1 };
    else if (k === 'i') f = { i: c.fontStyle === 'italic' ? 0 : 1 };
    else if (k === 'u') { let u = false; for (let y = x; y && y !== e.el.parentElement; y = y.parentElement) if (/underline/.test(getComputedStyle(y).textDecorationLine)) u = true; f = { u: u ? 0 : 1 }; } else f = { v: value };
    const next = typed();
    const id = e.ids[line];
    const old = next.fmt?.[id] || {};
    const slot = e.cell !== undefined ? old.cells?.[e.cell] || {} : old;
    const had = marksFor(slot, text);
    if (k === 'v' && had.some((m) => m.f.v === value && m.s <= s && m.e >= end)) f = { v: null };
    const put = { ...slot, txt: text, marks: [...had, { s, e: end, f }] };
    keepLook(next, id, e.cell !== undefined ? { ...old, cells: { ...old.cells, [e.cell]: put } } : put, { s: sel.s, e: sel.e });
  };

  const keepLook = (d, id, look, caret) => {
    const e = live.current || last.current;
    const was = Boolean(live.current);
    const next = { ...d, fmt: { ...d.fmt, [id]: look } };
    release();
    props.current.doc = next;
    props.current.onSave(next, props.current.L('Formatting', 'تنسيق'));
    if (was) begin(e.id, e.cell, caret); else { draw(next); tell(); }
  };

  /** Alignment and heading style of the whole paragraph. */
  const look = (change) => {
    const e = live.current || last.current;
    if (!e) return;
    const caret = live.current ? PageSheet.selection(live.current.el) : null;
    let d = typed();
    const ids = e.cell === undefined ? e.ids || [e.id] : [e.id];
    ids.slice(1).forEach((id) => { d = { ...d, fmt: { ...d.fmt, [id]: { ...d.fmt?.[id], ...change } } }; });
    const old = d.fmt?.[ids[0]] || {};
    keepLook(d, ids[0], e.cell !== undefined ? { ...old, cells: { ...old.cells, [e.cell]: { ...old.cells?.[e.cell], ...change } } } : { ...old, ...change }, caret);
  };

  const row = (what) => {
    const e = live.current || last.current;
    if (!e || e.cell === undefined) return;
    const d = commit();
    const p = d.paras.find((x) => x.id === e.id);
    if (!p) return;
    const { author: by, L: T, onSave: save } = props.current;
    const meta = { by: by || 'You', why: what === 'add' ? T('New table row', 'صف جديد') : T('Row deleted', 'حذف صف') };
    if (what === 'add') {
      const added = insertAfter(d, e.id, makeRow(rowCells(nowOf(p)).map(() => '')).replace(/\s+/g, ' '), meta);
      props.current.doc = added.doc;
      save(added.doc, meta.why);
      begin(added.id, 0);
      return;
    }
    const next = p.o === '' ? { ...d, paras: d.paras.filter((x) => x.id !== p.id) } : editPara(d, e.id, '', meta);
    props.current.doc = next;
    last.current = null;
    save(next, meta.why);
    draw(next);
    tell();
  };

  const cite = (n, options) => {
    const e = live.current;
    if (!e || e.ids.length > 1) return;
    const at = PageSheet.selection(e.el);
    const text = PageSheet.read(e.el).join(' ').trim();
    const out = insertCitation(text, at ? at.e : text.length, n, options);
    const { author: by, L: T, onSave: save } = props.current;
    const d = typed();
    const now = e.cell !== undefined ? sheet.current.row(e.id, e.cell, out.text) : out.text;
    const next = editPara(d, e.id, now, { by: by || 'You', why: T('Reference inserted', 'أُدرج مرجع') });
    release();
    props.current.doc = next;
    save(next, T('Reference inserted', 'أُدرج مرجع'));
    begin(e.id, e.cell, { s: out.at });
  };

  useImperativeHandle(ref, () => ({
    commit, format, look, row, cite,
    el: (id) => sheet.current?.elOf(id) || null,
    root: () => host.current,
    target: () => live.current || last.current,
  }));

  // Pasted text comes in as words only, in the look of the paragraph it lands in.
  const onPaste = (ev) => {
    if (!live.current) return;
    ev.preventDefault();
    document.execCommand('insertText', false, (ev.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' '));
  };

  return (
    <div ref={frame} className="min-w-0 flex-1" data-testid="layout-pages">
      {!ready && <p className="flex items-center justify-center gap-2 py-16 text-[14px] text-slate-600"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Opening your pages…', 'أفتح صفحاتك…')}</p>}
      <div className={`overflow-x-auto ${ready ? '' : 'invisible h-0 overflow-hidden'}`} dir="ltr">
        <div ref={host} style={{ zoom: scale }} data-view={view} data-numerals="latin" role="presentation"
          onClick={onClick} onKeyDown={onKeyDown} onPaste={onPaste} onInput={keep} onKeyUp={() => live.current && tell()}
          onBlur={(ev) => { if (live.current && ev.target === live.current.el && !ev.relatedTarget?.closest?.('[data-keep-edit]')) setTimeout(() => { if (live.current && document.activeElement !== live.current.el && document.hasFocus()) commit(); }, 0); }} />
      </div>
    </div>
  );
});

export default LayoutPages;
