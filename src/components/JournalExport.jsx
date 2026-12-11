import { useEffect, useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import { FONTS, WIDTHS, exportFigure, prepareSvg } from '../lib/figureExport.js';
import { saveToDevice } from '../lib/saveFile.js';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';

// "Export for a journal" panel for any SVG figure. getSvg returns the live <svg>.
export function JournalExport({ getSvg, name = 'figure', defaultWidth = 'single', defaultFontPt = 8 }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [saved, setSaved] = useStore('figureExport', {});
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState('');
  // Settings are remembered per kind of figure (charts, drawn figures).
  const kind = defaultFontPt ? 'chart' : 'drawn';
  const mine = saved[kind] || {};
  const opts = {
    width: mine.width || defaultWidth,
    font: mine.font || FONTS[0].id,
    fontPt: mine.fontPt ?? defaultFontPt,
    colour: mine.colour || 'as-is',
    format: mine.format || 'png300',
  };
  const [letter, setLetter] = useState('');
  const set = (change) => setSaved({ ...saved, [kind]: { ...mine, ...change } });
  const widthMm = (WIDTHS.find((w) => w.id === opts.width) || WIDTHS[0]).mm;

  const prepare = () => {
    const svg = getSvg();
    if (!svg) throw new Error(L('There is no figure to export yet.', 'لا يوجد شكل للتصدير بعد.'));
    return prepareSvg(svg, { widthMm, font: opts.font, fontPt: Number(opts.fontPt), colour: opts.colour, letter });
  };

  useEffect(() => {
    if (!open) return undefined;
    let url = '';
    try {
      const prepared = prepare();
      url = URL.createObjectURL(new Blob([prepared.svg], { type: 'image/svg+xml' }));
      setPreview(url);
    } catch { setPreview(''); }
    return () => { if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, opts.width, opts.font, opts.fontPt, opts.colour, letter]);

  const save = async () => {
    setBusy(true); setNote('');
    try {
      const { blob, ext } = await exportFigure(prepare(), opts.format);
      const file = `${name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'figure'}${letter ? `-${letter}` : ''}.${ext}`;
      setNote(await saveToDevice(blob, file));
    } catch (e) {
      setNote(e.message);
    }
    setBusy(false);
  };

  const select = (label, value, onChange, options) => (
    <label className="block min-w-0 flex-1">
      <span className="muted text-[12px] font-bold">{label}</span>
      <select className="input mt-0.5" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );

  if (!open) {
    return (
      <button className="btn-soft px-3 text-sm" onClick={() => setOpen(true)}>
        <FileDown size={15} /> {L('Export for a journal', 'تصدير للمجلة')}
      </button>
    );
  }
  return (
    <div className="space-y-2.5 rounded-2xl border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-extrabold">{L('Export for a journal', 'تصدير للمجلة')}</p>
        <button className="text-[13px] font-bold text-brand-800" onClick={() => setOpen(false)}>{L('Close', 'إغلاق')}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {select(L('Width', 'العرض'), opts.width, (v) => set({ width: v }), WIDTHS.map((w) => [w.id, L(w.en, w.ar)]))}
        {select(L('File', 'الملف'), opts.format, (v) => set({ format: v }), [
          ['png300', 'PNG, 300 dpi'], ['png600', 'PNG, 600 dpi'], ['svg', L('SVG (vector)', 'SVG (متجه)')], ['pdf', 'PDF'],
        ])}
      </div>
      <div className="flex flex-wrap gap-2">
        {select(L('Font', 'الخط'), opts.font, (v) => set({ font: v }), FONTS.map((f) => [f.id, f.en]))}
        {select(L('Text size', 'حجم النص'), String(opts.fontPt), (v) => set({ fontPt: Number(v) }), [['0', L('As drawn', 'كما رُسم')], ...[6, 7, 8, 9, 10, 12].map((n) => [String(n), `${n} pt`])])}
      </div>
      <div className="flex flex-wrap gap-2">
        {select(L('Colour', 'الألوان'), opts.colour, (v) => set({ colour: v }), [
          ['as-is', L('As shown', 'كما هي')],
          ['safe', L('Colour-blind safe', 'آمنة لعمى الألوان')],
          ['grey', L('Greyscale (print check)', 'رمادي (لفحص الطباعة)')],
        ])}
        {select(L('Panel letter', 'حرف اللوحة'), letter, setLetter, [['', L('None', 'بدون')], ...['A', 'B', 'C', 'D', 'E', 'F'].map((l) => [l, l])])}
      </div>
      {preview && (
        <div className="rounded-xl border border-line bg-white p-2">
          <img src={preview} alt={L('Preview of the exported figure', 'معاينة الشكل المصدَّر')} className="mx-auto max-h-72 w-full object-contain" />
        </div>
      )}
      <p className="muted text-[12px] font-semibold">
        {L(`Prints ${widthMm} mm wide. Check the journal's own figure guide for its sizes.`, `يطبع بعرض ${widthMm} مم. راجع دليل الأشكال في المجلة لمعرفة مقاساتها.`)}
      </p>
      <button className="btn-primary w-full" disabled={busy} onClick={save}>
        {busy ? <Loader2 size={17} className="animate-spin" /> : <FileDown size={17} />} {L('Save figure', 'احفظ الشكل')}
      </button>
      {note && <p className="text-sm font-semibold text-brand-800">{note}</p>}
    </div>
  );
}
