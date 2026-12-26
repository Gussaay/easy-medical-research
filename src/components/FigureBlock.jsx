import { ErrorReport } from './ui.jsx';
import { useRef, useState } from 'react';
import { BarChart3, Check, ImageUp, Loader2, Pencil, RotateCcw, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { getStore, setStore, useStore } from '../lib/store.js';
import { chartAdvice, chartFromRows, chartPrompt, chartRows, chartSvg, figureNumber, figuresKey, showable } from '../lib/figures.js';
import { editPara, insertAfter, reject } from '../lib/tracked.js';
import { ask, hasKey } from '../lib/ai.js';
import { parseJsonReply } from '../lib/fixes.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const CAPTION = (n) => new RegExp(`^(figure|fig\\.?|graph|chart)\\s*${n}\\b`, 'i');

/**
 * One figure in the editor: the picture or the chart where it stands in the
 * paper. A chart's numbers, title and type can be edited by hand; the AI can
 * suggest a clearer type, a title and a caption from the data and the text
 * around it, without changing a number. Removing a figure, or a new caption,
 * is a tracked change like any other.
 */
export default function FigureBlock({ p, doc, project, view, L, onSave }) {
  const now = view === 'original' ? p.o : cur(p);
  const n = figureNumber(now || p.o);
  const [all] = useStore(figuresKey(project.id), {});
  const fig = (all || {})[n] || null;
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [advice, setAdvice] = useState(null);
  const [error, setError] = useState('');
  const file = useRef(null);
  const removed = cur(p) === '';
  const at = doc.paras.findIndex((x) => x.id === p.id);
  const next = doc.paras[at + 1];
  const caption = next && CAPTION(n).test(cur(next)) ? next : null;

  const put = (change) => {
    const figs = { ...(getStore(figuresKey(project.id), {}) || {}) };
    const old = figs[n] || {};
    // The figure as it came is kept once, so every change to it can be undone.
    figs[n] = { ...old, ...change, original: old.original || { ...old, original: undefined }, edited: true };
    setStore(figuresKey(project.id), figs);
  };
  const undoFigure = () => {
    const figs = { ...(getStore(figuresKey(project.id), {}) || {}) };
    if (figs[n]?.original) figs[n] = { ...figs[n].original };
    delete figs[n].original;
    delete figs[n].edited;
    setStore(figuresKey(project.id), figs);
  };

  const replacePicture = (f) => {
    if (!f) return;
    if (f.size > 2.5 * 1024 * 1024) { setError(L('Pick a picture under 2.5 MB.', 'اختر صورة أصغر من 2.5 ميغابايت.')); return; }
    const reader = new FileReader();
    reader.onload = () => put({ kind: 'image', mime: f.type, src: String(reader.result) });
    reader.readAsDataURL(f);
  };

  const nearby = () => doc.paras.slice(Math.max(0, at - 4), at + 4).map(cur).filter((t) => t && t !== now).join('\n');
  const improve = async () => {
    setBusy(true); setError(''); setAdvice(null);
    try {
      if (fig?.kind === 'chart') {
        const out = chartAdvice(parseJsonReply(await ask(chartPrompt(fig, n, nearby()))), fig, doc.paras.map(cur).join('\n'));
        if (!out) throw new Error(L('The AI answer could not be read. Try again.', 'تعذّرت قراءة رد الذكاء الاصطناعي. حاول مجددًا.'));
        setAdvice(out);
      } else {
        const reply = parseJsonReply(await ask(`You are an editor of medical research papers. Write the caption for Figure ${n}, a picture in this paper, in the journal style "Figure ${n}. ...", using only facts in the text around it. Do not add numbers that are not in the text.\nText around it:\n<<<\n${nearby().slice(0, 2500)}\n>>>\nReply with JSON only: {"caption":"Figure ${n}. ...","why":"under 15 words"}`));
        const text = String(reply?.caption || '').replace(/\s+/g, ' ').trim();
        const known = new Set((doc.paras.map(cur).join('\n').match(/\d+(?:\.\d+)?/g) || []));
        const invented = (text.replace(CAPTION(n), '').match(/\d+(?:\.\d+)?/g) || []).filter((x) => !known.has(x));
        if (!text || invented.length) throw new Error(L('The AI could not write a caption from your text alone. Write it yourself under the figure.', 'تعذّر على الذكاء الاصطناعي كتابة تعليق من نصك وحده. اكتبه بنفسك تحت الشكل.'));
        setAdvice({ caption: text, why: String(reply?.why || '') });
      }
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const useCaption = (text) => {
    const meta = { by: 'Easy Medical Research', why: L(`Caption for figure ${n}`, `تعليق الشكل ${n}`) };
    onSave(caption ? editPara(doc, caption.id, text, meta) : insertAfter(doc, p.id, text, meta), meta.why);
    setAdvice((a) => (a ? { ...a, caption: '' } : a));
  };

  if (view === 'original' && !p.o) return null;
  if ((view === 'final' || view === 'simple') && removed) return null;

  const btn = 'inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] text-slate-700 hover:bg-slate-100';
  return (
    <figure data-id={p.id} className={`my-4 rounded-[6px] border ${removed ? 'border-red-300 opacity-60' : p.o === '' ? 'border-brand-500' : 'border-slate-200'} p-3`}>
      <div className="flex justify-center">
        {!fig || fig.kind === 'missing' ? (
          <p className="py-6 text-center text-[13px] text-slate-500">{L(`Figure ${n}: it could not be read from the file. It stays here so its place is kept.`, `الشكل ${n}: تعذّرت قراءته من الملف. يبقى مكانه محفوظًا.`)}</p>
        ) : fig.kind === 'chart' ? (
          // eslint-disable-next-line react/no-danger
          <div className="w-full max-w-[560px] [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label={fig.title || L(`Chart ${n}`, `الرسم ${n}`)} dangerouslySetInnerHTML={{ __html: chartSvg(fig) }} />
        ) : fig.src && showable(fig.mime) ? (
          <img src={fig.src} alt={caption ? cur(caption) : L(`Figure ${n}`, `الشكل ${n}`)} className="max-h-[420px] max-w-full object-contain" />
        ) : (
          <p className="py-6 text-center text-[13px] text-slate-500">{fig.big ? L(`Figure ${n} is a large picture, kept in your original file only.`, `الشكل ${n} صورة كبيرة، محفوظة في ملفك الأصلي فقط.`) : L(`Figure ${n} is a Word drawing that cannot be shown here. Replace it with a picture to keep it in the download.`, `الشكل ${n} رسم من Word لا يمكن عرضه هنا. استبدله بصورة ليبقى في الملف المنزَّل.`)}</p>
        )}
      </div>
      {view !== 'original' && (
        <figcaption className="mt-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="px-1 text-[12px] font-semibold text-slate-500">{fig?.kind === 'chart' ? L(`Chart ${n}`, `الرسم ${n}`) : L(`Figure ${n}`, `الشكل ${n}`)}</span>
            {fig?.edited && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800">{L('Edited', 'معدَّل')}</span>}
            <span className="flex-1" />
            {fig?.kind === 'chart' && !removed && (
              <button type="button" className={btn} onClick={() => { setRows(chartRows(fig)); setEditing((v) => !v); }}><Pencil size={14} aria-hidden="true" /> {L('Edit data', 'عدّل البيانات')}</button>
            )}
            {!removed && (
              <>
                <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { replacePicture(e.target.files?.[0]); e.target.value = ''; }} />
                <button type="button" className={btn} onClick={() => file.current?.click()}><ImageUp size={14} aria-hidden="true" /> {L('Replace', 'استبدل')}</button>
              </>
            )}
            {hasKey() && !removed && fig && fig.kind !== 'missing' && (
              <button type="button" className={`${btn} text-brand-800`} disabled={busy} onClick={improve}>
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Improve with AI', 'حسّنه بالذكاء الاصطناعي')}
              </button>
            )}
            {fig?.edited && <button type="button" className={btn} onClick={undoFigure}><Undo2 size={14} aria-hidden="true" /> {L('Undo my changes', 'تراجع عن تعديلاتي')}</button>}
            {removed
              ? <button type="button" className={btn} onClick={() => onSave(reject(doc, p.id), L('Figure kept', 'أُبقي الشكل'))}><RotateCcw size={14} aria-hidden="true" /> {L('Keep it', 'أبقِه')}</button>
              : <button type="button" className={`${btn} text-red-700`} onClick={() => onSave(editPara(doc, p.id, ''), L(`Figure ${n} removed`, `حُذف الشكل ${n}`))}><Trash2 size={14} aria-hidden="true" /> {L('Remove', 'احذف')}</button>}
          </div>

          {editing && fig?.kind === 'chart' && (
            <div className="mt-2 space-y-2 rounded-[6px] bg-slate-50 p-2">
              <div className="flex flex-wrap gap-2">
                <label className="flex min-w-0 flex-1 flex-col text-[12px] text-slate-600">{L('Title', 'العنوان')}
                  <input defaultValue={fig.title} onBlur={(e) => put({ title: e.target.value.trim() })} className="min-h-[36px] rounded-[4px] border border-slate-300 bg-white px-2 text-[14px] text-[#1b1b1b]" dir="auto" />
                </label>
                <label className="flex flex-col text-[12px] text-slate-600">{L('Type', 'النوع')}
                  <select value={fig.type} onChange={(e) => put({ type: e.target.value })} className="min-h-[36px] rounded-[4px] border border-slate-300 bg-white px-2 text-[14px] text-[#1b1b1b]">
                    <option value="bar">{L('Bars', 'أعمدة')}</option>
                    <option value="line">{L('Line', 'خط')}</option>
                    <option value="pie" disabled={fig.series.length > 1}>{L('Pie', 'دائري')}</option>
                  </select>
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="border-collapse text-[13px]">
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        {r.map((c, k) => (
                          <td key={k} className="border border-slate-300 p-0">
                            <input value={c} dir="auto" aria-label={L(`Row ${i + 1}, column ${k + 1}`, `الصف ${i + 1}، العمود ${k + 1}`)}
                              onChange={(e) => setRows((old) => old.map((row, a) => (a === i ? row.map((x, b) => (b === k ? e.target.value : x)) : row)))}
                              className={`min-h-[34px] w-24 bg-white px-1.5 text-[#1b1b1b] outline-none ${i === 0 || k === 0 ? 'font-semibold' : ''}`} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-[36px] px-3 text-[13px]" onClick={() => { put(chartFromRows(fig, rows)); setEditing(false); }}><Check size={14} aria-hidden="true" /> {L('Save the chart', 'احفظ الرسم')}</button>
                <button type="button" className={btn} onClick={() => setRows((old) => [...old, old[0].map((_, k) => (k ? '' : L('New', 'جديد')))])}>{L('Add a row', 'أضف صفًا')}</button>
                <button type="button" className={btn} onClick={() => setRows((old) => old.map((row, i) => [...row, i ? '' : L('New series', 'سلسلة جديدة')]))}><BarChart3 size={14} aria-hidden="true" /> {L('Add a series', 'أضف سلسلة')}</button>
                <button type="button" className={btn} onClick={() => setEditing(false)}>{L('Cancel', 'إلغاء')}</button>
              </div>
            </div>
          )}

          {advice && (
            <div className="mt-2 space-y-2 rounded-[6px] border border-brand-200 bg-brand-50/60 p-2 text-[13px] leading-5">
              {advice.why && <p className="text-slate-600">{advice.why}</p>}
              {fig?.kind === 'chart' && (advice.title !== fig.title || advice.type !== fig.type) && (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{L(`Title: "${advice.title}" · type: ${advice.type}`, `العنوان: «${advice.title}» · النوع: ${advice.type}`)}</span>
                  <button type="button" className="btn-soft min-h-[34px] px-3 text-[12px]" onClick={() => { put({ title: advice.title, type: advice.type }); setAdvice((a) => ({ ...a, title: fig.title, type: fig.type })); }}>{L('Use them', 'استخدمهما')}</button>
                </div>
              )}
              {advice.caption && (
                <div className="space-y-1">
                  <p className="italic">{advice.caption}</p>
                  <button type="button" className="btn-soft min-h-[34px] px-3 text-[12px]" onClick={() => useCaption(advice.caption)}>
                    {caption ? L('Replace the caption, tracked', 'استبدل التعليق كتعديل متتبَّع') : L('Put the caption under it, tracked', 'ضع التعليق تحته كتعديل متتبَّع')}
                  </button>
                </div>
              )}
            </div>
          )}
          <ErrorReport error={error} />
          {error && <p className="mt-1 text-[12px] text-red-700">{error}</p>}
        </figcaption>
      )}
    </figure>
  );
}
