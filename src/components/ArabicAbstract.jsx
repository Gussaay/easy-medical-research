import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import DoneLine from './DoneLine.jsx';
import { abstracts, arabicState, numberGap, putArabic } from '../lib/arabicabstract.js';
import { arabicAbstractPrompt } from '../lib/arabicWriting.js';
import { ask } from '../lib/ai.js';
import { getStore, setStore } from '../lib/store.js';

const KEY = 'arabicAbstracts';
const sign = (s) => { let h = 5381; for (const c of String(s)) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };

/**
 * The Arabic abstract beside the English one: written from it when it is missing, and compared with it
 * number by number when it is there. The suggestion is made by itself once and kept, then added,
 * edited first, or left. onPut(fn, label) as for the list of abbreviations.
 */
export default function ArabicAbstract({ projectId, doc, finding, wanted = false, onPut, onLeave, onShow, L }) {
  const both = useMemo(() => { const x = abstracts(doc); return x && wanted ? { ...x, wanted: true } : x; }, [doc, wanted]);
  const state = arabicState(both);
  const id = both ? `${projectId}:${sign(both.en.text)}` : '';
  const [text, setText] = useState(() => (getStore(KEY, {}) || {})[id]?.text || '');
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const alive = useRef(true);
  const asked = useRef('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const make = async () => {
    if (!both) return;
    setBusy(true); setError('');
    try {
      const out = String(await ask(arabicAbstractPrompt(both.en.text.slice(0, 6000)))).trim();
      const kept = { ...(getStore(KEY, {}) || {}), [id]: { text: out, at: Date.now() } };
      Object.keys(kept).sort((a, b) => kept[b].at - kept[a].at).slice(10).forEach((k) => delete kept[k]);
      setStore(KEY, kept);
      if (alive.current) setText(out);
    } catch (e) { if (alive.current) setError(e.message || String(e)); }
    if (alive.current) setBusy(false);
  };
  useEffect(() => { if (state && !finding?.left && !text && asked.current !== id) { asked.current = id; make(); } }, [state, id, finding?.left]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!both || (!state && !both.ar)) return null;
  const gap = text ? numberGap(both.en.text, text) : null;
  const bad = gap && (gap.lost.length || gap.extra.length);
  const say = (g) => [g.lost.length ? L(`In the English only: ${g.lost.slice(0, 12).join(', ')}.`, `في الإنجليزي فقط: ${g.lost.slice(0, 12).join('، ')}.`) : '', g.extra.length ? L(`In the Arabic only: ${g.extra.slice(0, 12).join(', ')}.`, `في العربي فقط: ${g.extra.slice(0, 12).join('، ')}.`) : ''].filter(Boolean).join(' ');
  const add = () => {
    const r = onPut((d) => putArabic(d, text, { why: L('Arabic abstract', 'الملخص العربي') }), L('Arabic abstract', 'الملخص العربي'));
    setDone({ text: L('Added after your English abstract, as a tracked change.', 'أُضيف بعد الملخص الإنجليزي كتعديل متتبَّع.'), undo: r?.undo ? () => { r.undo(); setDone(null); } : null });
    setEdit(false);
  };
  return (
    <section className="space-y-2 rounded-[18px] border border-line bg-card p-4" data-arabic-abstract={state || 'same'}>
      <h3 className="text-[15px] font-semibold">{L('Arabic abstract', 'الملخص العربي')}</h3>
      {done && <DoneLine key={done.text} text={done.text} undo={done.undo} L={L} />}
      {!state && !done && <p className="text-[14px] leading-5"><b className="text-emerald-700">{L('It gives the same numbers as the English one.', 'يذكر الأرقام نفسها التي في الإنجليزي.')}</b> <button type="button" className="font-semibold text-brand-700 underline" onClick={() => onShow(both.ar.key)}>{L('Show it', 'أرني إياه')}</button></p>}
      {state && finding?.left && <p className="flex items-center gap-2 text-[14px]">{L('Left as it is.', 'تُرك كما هو.')} <button type="button" className="min-h-[40px] font-bold text-brand-700" onClick={() => onLeave(false)}>{L('Bring it back', 'أعده')}</button></p>}
      {state && !finding?.left && (
        <>
          <p className="text-[14px] leading-5">{state === 'missing' ? L('Your thesis has an English abstract and no Arabic one. This one says the same.', 'في رسالتك ملخص إنجليزي ولا يوجد ملخص عربي. هذا يقول الشيء نفسه.') : <>{L('Your two abstracts do not give the same numbers.', 'لا يذكر الملخصان الأرقام نفسها.')} <b>{say(both.gap)}</b> {L('Below is the Arabic written again from the English.', 'أدناه العربي مكتوبًا من جديد من الإنجليزي.')}</>}</p>
          {busy && <p role="status" className="flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin text-brand-700" aria-hidden="true" /> {L('Writing it from your English abstract…', 'أكتبه من ملخصك الإنجليزي…')}</p>}
          <ErrorNote error={error} />
          {!busy && !text && !edit && <div className="flex flex-wrap gap-2"><button type="button" onClick={make} className="btn-primary min-h-[44px] px-4 text-[14px]"><RefreshCw size={15} aria-hidden="true" /> {L('Write it again', 'اكتبه مجددًا')}</button><button type="button" onClick={() => setEdit(true)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Type it myself', 'أكتبه بنفسي')}</button><button type="button" onClick={() => onLeave(true)} className="btn-ghost min-h-[44px] px-4 text-[14px]">{L('Leave it', 'اتركه')}</button></div>}
          {!busy && (text || edit) && (
            <>
              {edit ? <textarea dir="rtl" rows={10} value={text} onChange={(e) => setText(e.target.value)} aria-label={L('Arabic abstract', 'الملخص العربي')} className="w-full rounded-[12px] border border-slate-300 bg-white p-3 text-[15px] leading-7 text-slate-800" />
                : <div dir="rtl" data-numerals="latin" className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-[12px] bg-surface-wash p-3 text-[15px] leading-7">{text}</div>}
              {bad ? <p className="rounded-[10px] bg-amber-50 p-2 text-[13px] leading-5 text-amber-900">{L('Check the numbers before you add it.', 'راجع الأرقام قبل إضافته.')} {say(gap)}</p> : text && <p className="text-[13px] font-semibold text-emerald-700">{L('Same numbers as the English one.', 'الأرقام نفسها التي في الإنجليزي.')}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!text.trim()} onClick={add} className="btn-primary min-h-[44px] px-5 text-[14px] disabled:opacity-50">{L('Add', 'أضف')}</button>
                {!edit && <button type="button" onClick={() => setEdit(true)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Edit, then add', 'عدّل ثم أضف')}</button>}
                <button type="button" onClick={() => { setEdit(false); onLeave(true); }} className="btn-ghost min-h-[44px] px-4 text-[14px]">{L('Leave it', 'اتركه')}</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
