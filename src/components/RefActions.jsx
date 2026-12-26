import { useEffect, useState } from 'react';
import { ListOrdered, Loader2, Search, Trash2, Wand2 } from 'lucide-react';
import { BusyButton, ErrorNote } from './ui.jsx';
import DoneLine from './DoneLine.jsx';
import { ChangePreview } from './FixKit.jsx';
import { similarReferences } from '../lib/verifier.js';
import { formatReference } from '../lib/citations.js';

/** Published papers that may be the one meant, looked for by itself when the reference is shown. */
export function SimilarRefs({ entry, L, onUse }) {
  const [state, setState] = useState({ busy: true, list: null, error: '' });
  const [seen, setSeen] = useState(-1);
  const look = async (live = () => true) => {
    setState({ busy: true, list: null, error: '' });
    try { const list = await similarReferences(entry); if (live()) setState({ busy: false, list, error: '' }); } catch (e) { if (live()) setState({ busy: false, list: null, error: e.message || String(e) }); }
  };
  useEffect(() => { let on = true; look(() => on); return () => { on = false; }; }, [entry.raw]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.busy) return <p className="muted flex items-center gap-2 text-[13px]" role="status"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {L('Looking for the paper you meant…', 'أبحث عن الورقة المقصودة…')}</p>;
  if (state.error) return <div className="space-y-1"><ErrorNote error={state.error} /><button type="button" onClick={() => look()} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><Search size={14} aria-hidden="true" /> {L('Search again', 'ابحث مجددًا')}</button></div>;
  if (!state.list?.length) return <p className="muted text-[13px]">{L('No published paper has a title like this one.', 'لا توجد ورقة منشورة بعنوان مشابه.')}</p>;
  return (
    <div className="space-y-1.5" data-similar-refs={state.list.length}>
      <p className="text-[13px] font-semibold">{L('Is it one of these?', 'هل هي إحدى هذه؟')}</p>
      <ul className="divide-y divide-line rounded-[14px] border border-line">
        {state.list.map((r, i) => {
          const text = formatReference(r, 'vancouver');
          return (
            <li key={r.doi || r.title} className="space-y-1.5 p-2.5">
              <p className="break-words text-[13px] leading-5" dir="ltr">{text}</p>
              {seen === i && <ChangePreview changes={[{ before: entry.raw, after: text }]} where={L(`reference ${entry.number}`, `المرجع ${entry.number}`)} L={L} />}
              <button type="button" onClick={() => (seen === i ? onUse(r, text) : setSeen(i))} className={`${seen === i ? 'mod-solid rounded-full' : 'btn-soft'} inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px] font-semibold`}>
                <Wand2 size={14} aria-hidden="true" /> {seen === i ? L('Yes, put it in', 'نعم، أضفها') : L('Use this one', 'استخدم هذه')}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Take a reference out, or join it to the one it repeats. It says what happens to its citations, then asks once. */
export function RemoveRef({ number, into = null, cited = 0, L, onRemove }) {
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const run = () => { setError(''); try { onRemove(number, into); } catch (e) { setError(e.message || String(e)); setSure(false); } };
  const name = into != null ? L(`Keep ${into}, remove ${number}`, `أبقِ ${into} واحذف ${number}`) : L('Remove it', 'احذفه');
  if (!sure) return <><button type="button" onClick={() => setSure(true)} className={`${into != null ? 'mod-solid rounded-full font-semibold' : 'btn-soft'} inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]`}><Trash2 size={14} aria-hidden="true" /> {name}</button><ErrorNote error={error} /></>;
  return (
    <div className="w-full space-y-2 rounded-[14px] bg-amber-50 p-3 text-[13px] leading-5 text-amber-950">
      <p>{into != null
        ? L(`Reference ${number} leaves the list${cited ? `, and its ${cited === 1 ? 'citation' : `citations in ${cited} paragraphs`} will point to ${into}` : ''}. The numbers after it move up by one. Every change is tracked.`, `يُحذف المرجع ${number} من القائمة${cited ? ` وتشير استشهاداته (${cited}) إلى ${into}` : ''}. تنقص الأرقام بعده واحدًا. كل تعديل متتبَّع.`)
        : L(`Reference ${number} leaves the list${cited ? `, and its number leaves the text in ${cited} ${cited === 1 ? 'paragraph' : 'paragraphs'}, so look at those sentences for another source` : ''}. The numbers after it move up by one. Every change is tracked.`, `يُحذف المرجع ${number} من القائمة${cited ? ` ويُزال رقمه من ${cited} فقرات، فراجع مصادرها` : ''}. تنقص الأرقام بعده واحدًا. كل تعديل متتبَّع.`)}</p>
      <div className="flex flex-wrap gap-2">
        <BusyButton onClick={run} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold">{L('Yes, do it', 'نعم، نفّذ')}</BusyButton>
        <button type="button" onClick={() => setSure(false)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
      </div>
    </div>
  );
}

/** The same box while it is needed; once pressed, what was done stands in its place with its Undo. onOrder() -> { said, undo }. */
export function OrderHere({ gone = '', show, met, L, onOrder }) {
  const [did, setDid] = useState(null);
  if (did && !(gone && did.row === gone)) return <DoneLine key={did.said} text={did.said} undo={did.undo} onBack={() => setDid(null)} L={L} />;
  return show ? <FixOrder met={met} L={L} onOrder={() => setDid(onOrder())} /> : null;
}

/** Which numbers are cited out of turn, and one button that puts the whole list in order. */
export function FixOrder({ met, L, onOrder }) {
  const [error, setError] = useState('');
  return (
    <div className="space-y-2 rounded-[16px] border border-amber-300 bg-amber-50 p-3.5 text-[14px] leading-6 text-amber-950" data-fix-order>
      <p className="font-semibold">{L('The reference numbers are out of order', 'أرقام المراجع غير مرتبة')}</p>
      {met.length > 0 && <p className="text-[13px] leading-5">{L('A reader meets them in this order:', 'يلقاها القارئ بهذا الترتيب:')} <b dir="ltr">{met.slice(0, 12).join(', ')}{met.length > 12 ? ' …' : ''}</b></p>}
      <BusyButton onClick={() => { setError(''); try { onOrder(); } catch (e) { setError(e.message || String(e)); } }} icon={ListOrdered} size={16} busyLabel={L('Putting them in order…', 'أرتّبها…')} className="mod-solid inline-flex min-h-[46px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">{L('Put the numbers in order', 'رتّب الأرقام')}</BusyButton>
      <ErrorNote error={error} />
    </div>
  );
}
