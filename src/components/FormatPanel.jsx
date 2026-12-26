import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, Minus, Plus, Subscript, Superscript, TableRowsSplit, Trash2, Underline } from 'lucide-react';
import { cleanLook, FONTS, lookOf, NUMBER_PLACES, SPACINGS } from '../lib/doclook.js';

/** Word's Home tab for the editor: the words chosen, the paragraph, and the whole document. */
export default function FormatPanel({ at, page, doc, own, onLook, L }) {
  const look = lookOf(doc);
  const kept = cleanLook(doc.look || {});
  // Pressing a button must not take the cursor out of the paragraph.
  const hold = { onMouseDown: (e) => e.preventDefault(), 'data-keep-edit': '' };
  const mark = (Icon, tip, on, fn, off = !at.live) => (
    <button key={tip} type="button" {...hold} disabled={off} onClick={fn} title={tip} aria-label={tip} aria-pressed={Boolean(on)}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] hover:bg-slate-200/70 disabled:opacity-40 ${on && !off ? 'bg-slate-300/80' : ''}`}><Icon size={17} aria-hidden="true" /></button>
  );
  const pick = 'min-h-[40px] rounded-[8px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800 disabled:opacity-40';
  const inCell = at.target?.cell !== undefined;
  const steps = (label, key, value, lo, hi, step = 1) => (
    <span className="inline-flex items-center gap-1 text-[13px]"><span>{label}</span>
      <button type="button" className="grid h-9 w-9 place-items-center rounded-[8px] border border-slate-300 bg-white text-slate-800" aria-label={`${label} −`} disabled={value <= lo} onClick={() => onLook({ [key]: value - step })}><Minus size={14} /></button>
      <b className="min-w-[26px] text-center tabular-nums">{own && kept[key] === undefined ? '–' : value}</b>
      <button type="button" className="grid h-9 w-9 place-items-center rounded-[8px] border border-slate-300 bg-white text-slate-800" aria-label={`${label} +`} disabled={value >= hi} onClick={() => onLook({ [key]: value + step })}><Plus size={14} /></button>
    </span>
  );
  const same = own ? <option value="">{L('As in your file', 'كما في ملفك')}</option> : null;
  return (
    <div className="max-h-[46vh] space-y-2 overflow-auto border-t border-slate-300 py-2" data-testid="format-panel">
      <div>
        <p className="px-1 text-[12px] font-semibold text-slate-500">{L('Selected words or paragraph', 'الكلمات أو الفقرة المحددة')}{!at.live && <span className="font-normal"> · {L('tap in the text first', 'اضغط داخل النص أولًا')}</span>}</p>
        <div className="flex flex-wrap items-center">
          <select data-keep-edit="" aria-label={L('Paragraph style', 'نمط الفقرة')} disabled={!at.target || inCell} value={at.style ?? ''} onChange={(e) => page()?.look({ style: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${pick} me-1`}>
            {at.styles && <option value="">{L('As in your file', 'كما في ملفك')}</option>}
            {[[0, L('Normal text', 'نص عادي')], [1, L('Heading 1', 'عنوان 1')], [2, L('Heading 2', 'عنوان 2')], [3, L('Heading 3', 'عنوان 3')]].filter(([k]) => !at.styles || at.styles[k]).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          {mark(Bold, L('Bold', 'غامق'), at.b, () => page()?.format('b'))}
          {mark(Italic, L('Italic', 'مائل'), at.i, () => page()?.format('i'))}
          {mark(Underline, L('Underline', 'تحته خط'), at.u, () => page()?.format('u'))}
          {mark(Superscript, L('Superscript', 'مرتفع'), false, () => page()?.format('v', 'sup'))}
          {mark(Subscript, L('Subscript', 'منخفض'), false, () => page()?.format('v', 'sub'))}
          {[['left', AlignLeft, L('Align left', 'محاذاة لليسار')], ['center', AlignCenter, L('Centre', 'توسيط')], ['right', AlignRight, L('Align right', 'محاذاة لليمين')], ['justify', AlignJustify, L('Justify', 'ضبط')]]
            .map(([k, Icon, tip]) => mark(Icon, tip, at.align === k, () => page()?.look({ align: k }), !at.target))}
          {inCell && mark(TableRowsSplit, L('Add a row under this one', 'أضف صفًا تحت هذا'), false, () => page()?.row('add'), false)}
          {inCell && mark(Trash2, L('Delete this row', 'احذف هذا الصف'), false, () => page()?.row('delete'), false)}
        </div>
      </div>
      <div className="border-t border-slate-200 pt-2">
        <p className="px-1 pb-1 text-[12px] font-semibold text-slate-500">{L('Whole document', 'المستند كله')}{own && <span className="font-normal"> · {L('goes into your Word file on download', 'يُكتب في ملف Word عند التنزيل')}</span>}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
          <select aria-label={L('Font', 'الخط')} value={own ? kept.font || '' : look.font} onChange={(e) => onLook({ font: e.target.value || undefined })} className={pick}>{same}{[...new Set([...FONTS, look.font])].map((f) => <option key={f} value={f}>{f}</option>)}</select>
          {steps(L('Size', 'الحجم'), 'size', look.size, 8, 24)}
          <label className="inline-flex items-center gap-1 text-[13px]">{L('Line space', 'تباعد الأسطر')}
            <select value={own ? kept.line || '' : look.line} onChange={(e) => onLook({ line: Number(e.target.value) || undefined })} className={pick}>{same}{[...new Set([...SPACINGS, look.line])].sort((a, b) => a - b).map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
          {steps(L('Heading size', 'حجم العناوين'), 'heading', look.heading, 8, 36)}
          {steps(L('Space after paragraph', 'مسافة بعد الفقرة'), 'after', look.after, 0, 24, 2)}
          <select aria-label={L('Alignment of the text', 'محاذاة النص')} value={own ? kept.align || '' : look.align} onChange={(e) => onLook({ align: e.target.value || undefined })} className={pick}>{same}{[['justify', L('Justified', 'مضبوط')], ['left', L('Left', 'يسار')], ['right', L('Right', 'يمين')]].map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        </div>
        {own ? <p className="px-1 pt-2 text-[12px] leading-4 text-slate-500">{L('Your Word file keeps its own page header and page numbers.', 'يحتفظ ملف Word برأس صفحاته وأرقامها.')}</p> : (
          <div className="mt-2 flex flex-wrap items-center gap-2 px-1">
            <label className="flex min-w-[220px] flex-1 items-center gap-1 text-[13px]">{L('Page header', 'رأس الصفحة')}<input dir="auto" defaultValue={look.header} key={look.header} onBlur={(e) => { if (e.target.value.trim() !== look.header) onLook({ header: e.target.value.trim() }); }} placeholder={L('A short title on every page', 'عنوان قصير في كل صفحة')} className={`${pick} min-w-0 flex-1`} /></label>
            <select aria-label={L('Page numbers', 'أرقام الصفحات')} value={look.numbers} onChange={(e) => onLook({ numbers: e.target.value })} className={pick}>{NUMBER_PLACES.map(([k, en, ar]) => <option key={k} value={k}>{L(en, ar)}</option>)}</select>
          </div>
        )}
      </div>
    </div>
  );
}
