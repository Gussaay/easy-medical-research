import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, Bold, Copy, Image as ImageIcon, Search, Square, Trash2, Type,
} from 'lucide-react';
import { wrapText } from '../lib/diagrams.js';
import { ICON_CREDIT, searchIcons, useIcons } from '../lib/iconLibrary.js';
import { JournalExport } from './JournalExport.jsx';

const SWATCHES = ['#ffffff', '#eef3f2', '#fbf1e4', '#0f6e6a', '#b8752a', '#0072B2', '#D55E00', '#009E73', '#5b6b70', '#1f2a2e'];
let counter = 0;
const newId = () => `n${Date.now().toString(36)}${(counter += 1).toString(36)}`;

function ArrowShape({ item }) {
  const { x1, y1, x2, y2, color, width } = item;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = Math.max(10, width * 4);
  const p = (a) => `${x2 - head * Math.cos(angle - a)},${y2 - head * Math.sin(angle - a)}`;
  const len = Math.hypot(x2 - x1, y2 - y1);
  const showHead = len > head * 1.5 && !item.noHead;
  const ex = showHead ? x2 - head * 0.8 * Math.cos(angle) : x2;
  const ey = showHead ? y2 - head * 0.8 * Math.sin(angle) : y2;
  return (
    <g>
      <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={color} strokeWidth={width} strokeLinecap="round" />
      {showHead && <polygon points={`${x2},${y2} ${p(0.45)} ${p(-0.45)}`} fill={color} />}
    </g>
  );
}

function BoxText({ item }) {
  const lines = wrapText(item.text, item.w - 20, item.size);
  const lineH = item.size * 1.25;
  const top = item.y + item.h / 2 - ((lines.length - 1) * lineH) / 2 + item.size * 0.35;
  return (
    <text x={item.x + item.w / 2} y={top} fontSize={item.size} fill={item.color} textAnchor="middle" fontWeight={item.bold ? 700 : 400} fontFamily="Arial, Helvetica, sans-serif">
      {lines.map((line, i) => <tspan key={i} x={item.x + item.w / 2} dy={i ? lineH : 0}>{line}</tspan>)}
    </text>
  );
}

function FreeText({ item }) {
  const lines = wrapText(item.text, item.w || 600, item.size);
  const lineH = item.size * 1.25;
  const anchor = item.align || 'middle';
  return (
    <text x={item.x} y={item.y} fontSize={item.size} fill={item.color} textAnchor={anchor} fontWeight={item.bold ? 700 : 400} fontFamily="Arial, Helvetica, sans-serif">
      {lines.map((line, i) => <tspan key={i} x={item.x} dy={i ? lineH : 0}>{line}</tspan>)}
    </text>
  );
}

// An icon is the Health Icons path data, coloured through currentColor.
function IconShape({ item, icons }) {
  const icon = icons?.byKey.get(item.icon);
  const scale = item.size / 48;
  if (!icon) return <rect x={item.x} y={item.y} width={item.size} height={item.size} fill="none" stroke={item.color} strokeDasharray="6 4" />;
  return <g transform={`translate(${item.x} ${item.y}) scale(${scale})`} color={item.color} fill={item.color} dangerouslySetInnerHTML={{ __html: icon.svg }} />;
}

function bounds(item) {
  if (item.type === 'arrow') return { x: Math.min(item.x1, item.x2), y: Math.min(item.y1, item.y2), w: Math.abs(item.x2 - item.x1), h: Math.abs(item.y2 - item.y1) };
  if (item.type === 'icon') return { x: item.x, y: item.y, w: item.size, h: item.size };
  if (item.type === 'text') {
    const lines = wrapText(item.text, item.w || 600, item.size);
    const w = item.w || 600;
    const x = item.align === 'start' ? item.x : item.align === 'end' ? item.x - w : item.x - w / 2;
    return { x, y: item.y - item.size, w, h: lines.length * item.size * 1.25 };
  }
  return { x: item.x, y: item.y, w: item.w, h: item.h };
}

export function IconPicker({ L, onPick, limit = 96 }) {
  const icons = useIcons();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');
  if (!icons) return <p className="muted text-sm font-semibold">{L('Loading the icons…', 'جارٍ تحميل الأيقونات…')}</p>;
  const cats = [...new Set(icons.list.map((i) => i.cat))];
  const found = searchIcons(icons.list, query, cat);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input ps-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L('Search: baby, malaria, vaccine…', 'ابحث بالإنجليزية: baby, malaria…')} aria-label={L('Search icons', 'ابحث في الأيقونات')} />
        </label>
        <select className="input w-36" value={cat} onChange={(e) => setCat(e.target.value)} aria-label={L('Icon group', 'مجموعة الأيقونات')}>
          <option value="">{L('All groups', 'كل المجموعات')}</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <p className="muted text-[12px] font-semibold">
        {L(`${found.length} of ${icons.list.length} icons`, `${found.length} من ${icons.list.length} أيقونة`)}
        {found.length > limit ? L(`, first ${limit} shown`, `، تظهر أول ${limit}`) : ''}
      </p>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
        {found.slice(0, limit).map((icon) => (
          <button
            key={icon.key}
            type="button"
            title={icon.label}
            aria-label={icon.label}
            onClick={() => onPick(icon)}
            className="flex aspect-square items-center justify-center rounded-xl border border-line bg-white p-1.5 text-brand-800 hover:border-brand-600"
          >
            <svg viewBox="0 0 48 48" className="h-full w-full" color="currentColor" fill="currentColor" dangerouslySetInnerHTML={{ __html: icon.svg }} />
          </button>
        ))}
      </div>
      <p className="muted text-[12px]">{L('Icons from Health Icons (healthicons.org), free for any use (CC0 public domain).', 'الأيقونات من Health Icons (healthicons.org)، مجانية لأي استخدام (ملكية عامة CC0).')}</p>
    </div>
  );
}

// The editable figure: drag to move, tap to select and edit, export for a journal.
// doc: { id, name, w, h, items, credit }. onChange receives the whole new doc.
export function FigureCanvas({ doc, onChange, L, exportName }) {
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const icons = useIcons();
  const [items, setItems] = useState(doc.items);
  const [selected, setSelected] = useState(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => { setItems(doc.items); setSelected(null); }, [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next) => { setItems(next); onChange({ ...doc, items: next, updated: Date.now() }); };
  const item = items.find((i) => i.id === selected) || null;
  const patch = (change) => commit(items.map((i) => (i.id === selected ? { ...i, ...change } : i)));
  const usesIcons = items.some((i) => i.type === 'icon');

  const toSvg = (e) => {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  };
  const start = (e, target, handle = 'move') => {
    e.stopPropagation();
    setSelected(target.id);
    dragRef.current = { id: target.id, handle, from: toSvg(e), orig: { ...target } };
    svgRef.current.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toSvg(e);
    const dx = Math.round(p.x - drag.from.x);
    const dy = Math.round(p.y - drag.from.y);
    const o = drag.orig;
    setItems((list) => { const next = list.map((i) => {
      if (i.id !== drag.id) return i;
      if (drag.handle === 'p1') return { ...i, x1: o.x1 + dx, y1: o.y1 + dy };
      if (drag.handle === 'p2') return { ...i, x2: o.x2 + dx, y2: o.y2 + dy };
      if (drag.handle === 'size') {
        if (i.type === 'icon') return { ...i, size: Math.max(16, o.size + Math.max(dx, dy)) };
        return { ...i, w: Math.max(40, o.w + dx), h: Math.max(30, o.h + dy) };
      }
      if (i.type === 'arrow') return { ...i, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
      return { ...i, x: o.x + dx, y: o.y + dy };
    }); drag.next = next; return next; });
  };
  const end = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.next) onChange({ ...doc, items: drag.next, updated: Date.now() });
  };

  const centre = { x: doc.w / 2, y: doc.h / 2 };
  const add = (newItem) => { const next = [...items, { id: newId(), ...newItem }]; commit(next); setSelected(next[next.length - 1].id); };
  const addBox = () => add({ type: 'box', x: centre.x - 120, y: centre.y - 50, w: 240, h: 100, text: L('New box', 'مربع جديد'), fill: '#ffffff', stroke: '#5b6b70', color: '#1f2a2e', size: 18, bold: false, round: 10 });
  const addText = () => add({ type: 'text', x: centre.x, y: centre.y, w: 500, text: L('New text', 'نص جديد'), size: 22, color: '#1f2a2e', bold: false, align: 'middle' });
  const addArrow = () => add({ type: 'arrow', x1: centre.x - 80, y1: centre.y, x2: centre.x + 80, y2: centre.y, color: '#5b6b70', width: 3 });
  const addIcon = (icon) => { add({ type: 'icon', x: centre.x - 60, y: centre.y - 60, size: 120, icon: icon.key, color: '#0f6e6a' }); setPicking(false); };

  const remove = () => { commit(items.filter((i) => i.id !== selected)); setSelected(null); };
  const duplicate = () => {
    const copy = { ...item, id: newId() };
    if (copy.type === 'arrow') Object.assign(copy, { x1: copy.x1 + 20, y1: copy.y1 + 20, x2: copy.x2 + 20, y2: copy.y2 + 20 });
    else Object.assign(copy, { x: copy.x + 20, y: copy.y + 20 });
    commit([...items, copy]); setSelected(copy.id);
  };
  const reorder = (up) => {
    const at = items.findIndex((i) => i.id === selected);
    const next = [...items];
    const [it] = next.splice(at, 1);
    next.splice(up ? next.length : 0, 0, it);
    commit(next);
  };

  const swatch = (prop, label) => (
    <div>
      <p className="muted text-[12px] font-bold">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {SWATCHES.map((c) => (
          <button key={c} type="button" aria-label={c} onClick={() => patch({ [prop]: c })}
            className={`h-7 w-7 rounded-full border ${item[prop] === c ? 'ring-2 ring-brand-600 ring-offset-1' : 'border-line'}`} style={{ background: c }} />
        ))}
        {prop === 'stroke' && (
          <button type="button" onClick={() => patch({ stroke: 'none' })} className={`chip ${item.stroke === 'none' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{L('No line', 'بلا حد')}</button>
        )}
        <input type="color" aria-label={L('Any colour', 'أي لون')} value={/^#[0-9a-f]{6}$/i.test(item[prop]) ? item[prop] : '#000000'} onChange={(e) => patch({ [prop]: e.target.value })} className="h-7 w-9 cursor-pointer rounded border border-line bg-white" />
      </div>
    </div>
  );

  const sel = item ? bounds(item) : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        <button className="btn-soft px-3 text-sm" onClick={addBox}><Square size={15} /> {L('Box', 'مربع')}</button>
        <button className="btn-soft px-3 text-sm" onClick={addText}><Type size={15} /> {L('Text', 'نص')}</button>
        <button className="btn-soft px-3 text-sm" onClick={addArrow}><ArrowRight size={15} className="flip-rtl" /> {L('Arrow', 'سهم')}</button>
        <button className={`px-3 text-sm ${picking ? 'btn-primary' : 'btn-soft'}`} onClick={() => setPicking(!picking)}><ImageIcon size={15} /> {L('Icon', 'أيقونة')}</button>
      </div>
      {picking && <div className="rounded-2xl border border-line bg-paper p-3"><IconPicker L={L} onPick={addIcon} limit={48} /></div>}

      <div className="overflow-hidden rounded-2xl border border-line bg-white" dir="ltr">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${doc.w} ${doc.h}`}
          className="block w-full select-none"
          style={{ touchAction: 'none' }}
          role="img"
          aria-label={doc.name}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerDown={() => setSelected(null)}
        >
          <rect x="0" y="0" width={doc.w} height={doc.h} fill="#ffffff" />
          {items.map((it) => (
            <g key={it.id} onPointerDown={(e) => start(e, it)} style={{ cursor: 'move' }}>
              {it.type === 'box' && (
                <>
                  <rect x={it.x} y={it.y} width={it.w} height={it.h} rx={it.round} fill={it.fill} stroke={it.stroke === 'none' ? 'none' : it.stroke} strokeWidth={2} />
                  {it.text && <BoxText item={it} />}
                </>
              )}
              {it.type === 'text' && <FreeText item={it} />}
              {it.type === 'arrow' && (
                <>
                  <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke="transparent" strokeWidth={24} data-export-skip="" />
                  <ArrowShape item={it} />
                </>
              )}
              {it.type === 'icon' && <IconShape item={it} icons={icons} />}
            </g>
          ))}
          {doc.credit !== false && usesIcons && (
            <text x={doc.w - 10} y={doc.h - 10} fontSize={Math.max(10, doc.w / 110)} fill="#7a878b" textAnchor="end" fontFamily="Arial, Helvetica, sans-serif">{ICON_CREDIT}</text>
          )}
          {sel && (
            <g data-export-skip="">
              {item.type !== 'arrow' && <rect x={sel.x - 6} y={sel.y - 6} width={sel.w + 12} height={sel.h + 12} fill="none" stroke="#0072B2" strokeWidth={2} strokeDasharray="8 5" pointerEvents="none" />}
              {(item.type === 'box' || item.type === 'icon') && (
                <circle cx={sel.x + sel.w + 6} cy={sel.y + sel.h + 6} r={14} fill="#0072B2" onPointerDown={(e) => start(e, item, 'size')} style={{ cursor: 'nwse-resize' }} />
              )}
              {item.type === 'arrow' && (
                <>
                  <circle cx={item.x1} cy={item.y1} r={14} fill="#0072B2" opacity="0.8" onPointerDown={(e) => start(e, item, 'p1')} />
                  <circle cx={item.x2} cy={item.y2} r={14} fill="#0072B2" opacity="0.8" onPointerDown={(e) => start(e, item, 'p2')} />
                </>
              )}
            </g>
          )}
        </svg>
      </div>
      <p className="muted text-[12px] font-semibold">{L('Drag to move. Tap a part to change it. The blue dot resizes.', 'اسحب للتحريك. المس أي جزء لتغييره. النقطة الزرقاء تغير الحجم.')}</p>

      {item && (
        <div className="space-y-2.5 rounded-2xl border border-line bg-paper p-3">
          {(item.type === 'box' || item.type === 'text') && (
            <textarea className="input min-h-[76px]" value={item.text} onChange={(e) => patch({ text: e.target.value })} aria-label={L('Text', 'النص')} />
          )}
          <div className="flex flex-wrap items-end gap-2">
            {(item.type === 'box' || item.type === 'text') && (
              <>
                <label className="w-24">
                  <span className="muted text-[12px] font-bold">{L('Text size', 'حجم النص')}</span>
                  <input type="number" min="8" max="120" className="input mt-0.5" value={item.size} onChange={(e) => patch({ size: Math.max(6, Number(e.target.value) || 12) })} />
                </label>
                <button className={`chip ${item.bold ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => patch({ bold: !item.bold })}><Bold size={14} /> {L('Bold', 'عريض')}</button>
              </>
            )}
            {item.type === 'arrow' && (
              <>
                <label className="w-24">
                  <span className="muted text-[12px] font-bold">{L('Thickness', 'السماكة')}</span>
                  <input type="number" min="1" max="20" className="input mt-0.5" value={item.width} onChange={(e) => patch({ width: Math.max(1, Number(e.target.value) || 1) })} />
                </label>
                <button className={`chip ${item.noHead ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => patch({ noHead: !item.noHead })}>{L('Plain line', 'خط بلا رأس')}</button>
              </>
            )}
            {item.type === 'icon' && (
              <label className="w-24">
                <span className="muted text-[12px] font-bold">{L('Size', 'الحجم')}</span>
                <input type="number" min="16" max="600" className="input mt-0.5" value={item.size} onChange={(e) => patch({ size: Math.max(16, Number(e.target.value) || 48) })} />
              </label>
            )}
          </div>
          {item.type === 'box' && swatch('fill', L('Fill', 'التعبئة'))}
          {item.type === 'box' && swatch('stroke', L('Border', 'الحد'))}
          {(item.type === 'box' || item.type === 'text') && swatch('color', L('Text colour', 'لون النص'))}
          {(item.type === 'arrow' || item.type === 'icon') && swatch('color', L('Colour', 'اللون'))}
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-soft px-3 text-sm" onClick={duplicate}><Copy size={15} /> {L('Duplicate', 'تكرار')}</button>
            <button className="btn-soft px-3 text-sm" onClick={() => reorder(true)}>{L('To front', 'إلى الأمام')}</button>
            <button className="btn-soft px-3 text-sm" onClick={() => reorder(false)}>{L('To back', 'إلى الخلف')}</button>
            <button className="btn-soft px-3 text-sm text-red-700" onClick={remove}><Trash2 size={15} /> {L('Delete', 'حذف')}</button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <JournalExport getSvg={() => svgRef.current} name={exportName || doc.name} defaultWidth="double" defaultFontPt={0} />
        {usesIcons && (
          <label className="flex items-center gap-1.5 text-[13px] font-semibold">
            <input type="checkbox" checked={doc.credit !== false} onChange={(e) => onChange({ ...doc, items, credit: e.target.checked })} />
            {L('Show the icon credit on the figure', 'أظهر مصدر الأيقونات على الشكل')}
          </label>
        )}
      </div>
    </div>
  );
}
