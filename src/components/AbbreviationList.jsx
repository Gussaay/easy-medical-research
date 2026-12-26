import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BusyButton } from './ui.jsx';
import DoneLine from './DoneLine.jsx';
import { abbreviationsOf, listInDoc, listNeeded, putList } from '../lib/abbrlist.js';

const box = 'min-h-[40px] w-full rounded-[10px] border border-slate-300 bg-white px-2 text-[14px] text-slate-800';

/**
 * The list of abbreviations, made from the paper: added as it is, edited first, or left.
 * onPut(fn, label): fn(doc) returns { doc, id }; gives back { undo }.
 */
export default function AbbreviationList({ doc, finding, asked = false, onPut, onLeave, onShow, L }) {
  const made = useMemo(() => abbreviationsOf(doc), [doc]);
  const have = useMemo(() => listInDoc(doc), [doc]);
  const need = useMemo(() => listNeeded(doc, made), [doc, made]);
  const [rows, setRows] = useState(null); // while it is being edited
  const [done, setDone] = useState(null);
  const [again, setAgain] = useState(false);
  const list = rows || made;
  const empty = list.filter((r) => !r.term.trim()).length;
  const look = made.filter((r) => r.from === 'usual').length;
  const change = (i, x) => setRows(list.map((r, k) => (k === i ? { ...r, ...x, from: 'you' } : r)));
  const add = async () => {
    const r = onPut((d) => putList(d, list, { why: L('List of abbreviations', 'قائمة الاختصارات') }), L('List of abbreviations', 'قائمة الاختصارات'));
    setDone({ text: L(`Added to your document: ${list.length - empty} abbreviations.${empty ? ` ${empty} without a meaning left out.` : ''}`, `أُضيفت إلى مستندك: ${list.length - empty} اختصارات.${empty ? ` وتُرك ${empty} بلا معنى.` : ''}`), undo: r?.undo ? () => { r.undo(); setDone(null); } : null });
    setRows(null); setAgain(false);
  };
  if (!made.length) return <p className="rounded-[16px] border border-line bg-card p-4 text-[14px] leading-6">{L('Your paper uses no abbreviations that need a list.', 'لا تستخدم ورقتك اختصارات تحتاج إلى قائمة.')}</p>;
  const ready = need || again || (asked && !have); // a guideline that asks for the list gets it, however short
  return (
    <section className="space-y-3 rounded-[18px] border border-line bg-card p-4" data-abbr-list={made.length}>
      {done && <DoneLine key={done.text} text={done.text} undo={done.undo} L={L} />}
      {!ready && !done && <p className="text-[14px] font-semibold text-emerald-700">{have ? L('Your list has every abbreviation you use.', 'قائمتك فيها كل اختصار تستخدمه.') : L('Too few abbreviations to need a list.', 'الاختصارات أقل من أن تحتاج قائمة.')}</p>}
      {ready && !finding?.left && <p className="text-[14px] leading-5">{have ? L('Your list, brought up to date from your text. It takes the place of the one in your document.', 'قائمتك محدّثة من نصك. تحل محل القائمة الموجودة في مستندك.') : L('Made from your text. It goes before your first chapter.', 'من نصك. توضع قبل الفصل الأول.')}
        {look > 0 && ` ${L(`${look} with the usual medical meaning are marked, so please look at them.`, `${look} بالمعنى الطبي المعتاد وهي معلَّمة، فراجعها من فضلك.`)}`}</p>}
      <ul className="divide-y divide-line">
        {list.map((r, i) => (
          <li key={rows ? i : r.abbr} className="flex items-center gap-2 py-1.5 text-[14px] leading-5" data-abbr={r.abbr}>
            {rows ? (
              <>
                <input value={r.abbr} aria-label={L('Abbreviation', 'الاختصار')} onChange={(e) => change(i, { abbr: e.target.value })} className={`${box} !w-24 shrink-0 font-semibold`} />
                <input value={r.term} aria-label={L(`Meaning of ${r.abbr}`, `معنى ${r.abbr}`)} placeholder={L('What it stands for', 'معناه')} onChange={(e) => change(i, { term: e.target.value })} className={box} />
                <button type="button" aria-label={L(`Take ${r.abbr} out`, `احذف ${r.abbr}`)} onClick={() => setRows(list.filter((_, k) => k !== i))} className="grid h-10 w-9 shrink-0 place-items-center rounded-full hover:bg-surface-wash"><Trash2 size={15} /></button>
              </>
            ) : (
              <>
                <b className="w-20 shrink-0" dir="ltr">{r.abbr}</b>
                <span className="min-w-0 flex-1">{r.term || <span className="font-semibold text-amber-800">{L('Meaning not found in your text', 'المعنى غير موجود في نصك')}</span>}{r.from === 'usual' && <span className="ms-1 text-[12px] font-semibold text-amber-800">{L('please check', 'راجعه')}</span>}</span>
              </>
            )}
          </li>
        ))}
      </ul>
      {rows && <button type="button" onClick={() => setRows([...list, { abbr: '', term: '', from: 'you', n: 1 }])} className="btn-soft min-h-[40px] px-3 text-[13px]"><Plus size={15} aria-hidden="true" /> {L('One more', 'واحد آخر')}</button>}
      {finding?.left && !rows ? (
        <p className="flex items-center gap-2 text-[14px]">{L('Left as it is.', 'تُركت كما هي.')} <button type="button" className="min-h-[40px] font-bold text-brand-700" onClick={() => onLeave(false)}>{L('Bring it back', 'أعدها')}</button></p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(ready || rows) && <BusyButton onClick={add} className="btn-primary min-h-[44px] px-5 text-[14px]">{L('Add', 'أضف')}</BusyButton>}
          {!rows && <button type="button" onClick={() => { setRows(made); setDone(null); setAgain(true); }} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Edit, then add', 'عدّل ثم أضف')}</button>}
          {ready && <button type="button" onClick={() => { setRows(null); setAgain(false); if (need) onLeave(true); }} className="btn-ghost min-h-[44px] px-4 text-[14px]">{L('Leave it', 'اتركها')}</button>}
          {!ready && have && <button type="button" onClick={() => onShow(have.key)} className="btn-ghost min-h-[44px] px-4 text-[14px]">{L('Show it in my document', 'أرني إياها في مستندي')}</button>}
        </div>
      )}
    </section>
  );
}
