import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FlowPage as Page } from '../lib/flowpage.js';
import { insertCitation } from '../lib/editorTools.js';
import { insertAfter, editPara } from '../lib/tracked.js';
import { isTableRow, makeRow, rowCells } from '../lib/tables.js';
import { lookStyle } from '../lib/doclook.js';
import FigureBlock from './FigureBlock.jsx';

/**
 * The document as one page that is typed on directly (lib/flowpage.js). Changes show in the text
 * when "Show changes" is on. Works with the same handle as LayoutPages, so the tools above the
 * page do not need to know which of the two is open.
 */
const FlowPage = forwardRef(function FlowPage({ doc, project, track, hidden, picked, author, L, onSave, onTyping, onPick, onState, onUndo }, handle) {
  const host = useRef(null);
  const page = useRef(null);
  const props = useRef({});
  props.current = { onSave, onTyping, onPick, onState, onUndo, L };
  const [figs, setFigs] = useState([]);

  useEffect(() => {
    const p = new Page(host.current, {
      why: '',
      save: (d, label) => props.current.onSave(d, label || props.current.L('Your edit', 'تعديلك')),
      typing: (list) => props.current.onTyping(list),
      pick: (id) => props.current.onPick(id),
      state: (at) => props.current.onState(at),
      undo: () => props.current.onUndo(),
      figures: setFigs,
    });
    p.on.why = props.current.L('Your edit', 'تعديلك');
    page.current = p;
    return () => { p.commit(); p.destroy(); page.current = null; };
  }, []);

  useEffect(() => { page.current?.set(doc, { track, hidden, author: author || 'You' }); }, [doc, track, hidden, author]);
  useEffect(() => {
    host.current?.querySelectorAll('[data-picked]').forEach((el) => delete el.dataset.picked);
    const el = picked && page.current?.el(picked);
    if (el) el.dataset.picked = '';
  }, [picked, doc]);

  const row = (what) => {
    const p = page.current;
    const c = p?.caret();
    if (!c || c.cell === undefined) return;
    const d = p.commit();
    const at = d.paras.find((x) => x.id === c.id);
    const text = at && (at.t ?? at.o);
    if (!text || !isTableRow(text)) return;
    const meta = { by: author || 'You', why: what === 'add' ? L('New table row', 'صف جديد') : L('Row deleted', 'حذف صف') };
    if (what === 'add') {
      // A new row needs something in it to be a row; its first cell shows a dash to write over.
      const next = insertAfter(d, c.id, makeRow(rowCells(text).map((_, i) => (i ? '' : '-'))), meta);
      p.put(next.doc, { id: next.id, cell: 0, s: 0, e: 1 }, meta.why);
    } else p.put(at.o === '' ? { ...d, paras: d.paras.filter((x) => x.id !== at.id), at: Date.now() } : editPara(d, at.id, '', meta), null, meta.why);
  };

  useImperativeHandle(handle, () => ({
    commit: () => page.current?.commit(),
    el: (id) => page.current?.el(id),
    format: (k, v) => page.current?.format(k, v),
    look: (change) => page.current?.look(change),
    row,
    cite: (n, options) => page.current?.rewrite((text, at) => insertCitation(text, at, n, options), L('Reference added', 'أُضيف مرجع')),
    target: () => page.current?.caret()?.id,
  }));

  return (
    <>
      <div ref={host} className="era-flow" role="textbox" aria-multiline="true" aria-label={L('Your document. Tap anywhere and type.', 'مستندك. اضغط في أي مكان واكتب.')} data-numerals="latin" style={lookStyle(doc?.look)} />
      {figs.map((f) => { const p = doc.paras.find((x) => x.id === f.id); return p ? createPortal(<FigureBlock p={p} doc={doc} project={project} view={track ? 'all' : 'final'} L={L} onSave={onSave} />, f.el, f.id) : null; })}
    </>
  );
});
export default FlowPage;
