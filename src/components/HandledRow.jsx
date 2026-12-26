import { useRef, useState } from 'react';
import { Check, ChevronDown, Minus, PenLine, RefreshCw, Undo2 } from 'lucide-react';
import { BusyButton, CalmNote } from './ui.jsx';
import Finding, { Change, titled } from './Finding.jsx';
import { useInSight } from './DoneLine.jsx';
import { stands } from '../lib/handled.js';

// A suggestion that was dealt with, folded to one row with its badge: "Added" or "Left". A tap opens it, so its
// author can read it again, change it, undo it or have it checked again (Dr Qusay, 26 Dec 2026).

const BADGE = {
  added: ['Added', 'أُضيف', 'bg-emerald-100 text-emerald-900'],
  changed: ['Changed since', 'تغيّر بعدها', 'bg-amber-100 text-amber-900'],
  left: ['Left', 'تُرك', 'bg-slate-200 text-slate-800'],
};

function Row({ state, title, line, L, fresh, sight = false, onUndo = null, children }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useInSight(box, sight);
  const [en, ar, look] = BADGE[state];
  const quick = fresh && !open && onUndo; // just done: its Undo stands on the row itself
  return (
    <li ref={box} data-handled={state} data-open={open || undefined} className={`rounded-[14px] border ${open ? 'border-line-strong bg-card' : 'border-line bg-surface-wash'}`}>
      <div className="flex items-stretch">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 px-3 py-1.5 text-start">
          {state === 'left' ? <Minus size={16} className="shrink-0 text-slate-600" aria-hidden="true" /> : <Check size={16} className="shrink-0 text-emerald-700" aria-hidden="true" />}
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[14px] font-semibold leading-5" dir="auto">{title}</span>
            {line && !open && <span className="muted block truncate text-[13px] leading-5" dir="auto">{line}</span>}
          </span>
          <span data-badge={state} className={`shrink-0 rounded-full px-2 text-[12px] font-semibold leading-6 ${look}`}>{L(en, ar)}</span>
          {!quick && <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
        </button>
        {quick && <BusyButton onClick={onUndo} icon={Undo2} size={14} busyLabel="" className="btn-ghost inline-flex min-h-[44px] shrink-0 items-center gap-1 self-center px-2.5 text-[13px] underline">{L('Undo', 'تراجع')}</BusyButton>}
      </div>
      {open && <div className="space-y-2.5 border-t border-line p-3">{children(() => setOpen(false))}</div>}
    </li>
  );
}

/** One that was added. row: lib/handled.js; record: { text, undo(row), change(row, words), recheck(row) }; onUndone: told once it is back. */
export function AddedRow({ row, record, L, fresh = false, sight = false, onUndone = () => {} }) {
  const [words, setWords] = useState(null);
  const [note, setNote] = useState('');
  const [said, setSaid] = useState(null);
  const there = stands(row, record.text);
  const act = async (fn) => { setNote(''); try { await fn(); } catch (e) { setNote(e.message || String(e)); } };
  const undo = () => act(async () => { await record.undo(row); onUndone(row); });
  const why = row.whyEn ? L(row.whyEn, row.whyAr) : '';
  const line = row.said || (row.words.length > 160 && why) || row.words || why || row.before;
  return (
    <>
      <Row state={there ? 'added' : 'changed'} title={titled(row, L)} line={line} L={L} fresh={fresh} sight={sight} onUndo={undo}>
        {(close) => (
          <>
            {row.whyEn && <p className="text-[13px] leading-5" dir="auto">{L(row.whyEn, row.whyAr)}</p>}
            {row.said && <p className="text-[13px] leading-5" dir="auto">{row.said}</p>}
            {words !== null
              ? <textarea dir="auto" autoFocus rows={Math.min(12, Math.max(4, Math.ceil(words.length / 38)))} className="input min-h-[110px] text-[15px] leading-6" value={words} onChange={(e) => setWords(e.target.value)} aria-label={L('The words in your document', 'الكلمات في مستندك')} />
              : row.words ? <Change before={row.before} after={row.words} L={L} /> : row.before && <p className="break-words rounded-[10px] bg-card p-2 text-[13px] leading-5" dir="auto">{row.before}</p>}
            {!there && <p className="text-[13px] leading-5 text-amber-800">{L('These words were changed or taken out of your document after they were added.', 'غُيّرت هذه الكلمات أو أُزيلت من مستندك بعد إضافتها.')}</p>}
            {said && (
              <div role="status" data-checked={said.found.length} className={`rounded-[12px] px-3 py-2 text-[13px] leading-5 ${said.found.length || !said.stands ? 'bg-amber-50 text-amber-950' : 'bg-emerald-50 text-emerald-900'}`}>
                <p className="font-semibold">{said.found.length
                  ? L(`Checked again: ${said.found.length} ${said.found.length === 1 ? 'thing' : 'things'} to look at in it now. ${said.found.length === 1 ? 'It is' : 'They are'} in the list.`, `فُحص مجددًا: ${said.found.length} للمراجعة فيه الآن، وهي في القائمة.`)
                  : said.stands ? L('Checked again: nothing to correct in it.', 'فُحص مجددًا: لا شيء يحتاج تصحيحًا فيه.')
                    : L('Checked again: these words are not in your document now.', 'فُحص مجددًا: هذه الكلمات ليست في مستندك الآن.')}</p>
                {said.found.length > 0 && <ul className="list-disc ps-5">{said.found.slice(0, 5).map((f) => <li key={f.id} dir="auto">{titled(f, L)}{f.whyEn ? `: ${L(f.whyEn, f.whyAr)}` : ''}</li>)}</ul>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {words !== null ? (
                <>
                  <BusyButton disabled={!words.trim() || words.trim() === row.words.trim()} icon={Check} busyLabel={L('Saving…', 'أحفظ…')} onClick={() => act(async () => { await record.change(row, words.trim()); setWords(null); setSaid(null); })} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50">{L('Save the change', 'احفظ التغيير')}</BusyButton>
                  <button type="button" onClick={() => setWords(null)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Cancel', 'إلغاء')}</button>
                </>
              ) : (
                <>
                  {row.single && there && <button type="button" data-reword onClick={() => { setWords(row.words); setSaid(null); }} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><PenLine size={14} aria-hidden="true" /> {L('Change it', 'غيّره')}</button>}
                  <BusyButton data-recheck icon={RefreshCw} size={14} busyLabel={L('Checking…', 'أفحص…')} onClick={() => act(async () => setSaid(await record.recheck(row)))} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">{L('Check it again', 'افحصه مجددًا')}</BusyButton>
                  <BusyButton data-undo icon={Undo2} size={14} busyLabel={L('Undoing…', 'أتراجع…')} onClick={undo} className="btn-ghost inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[14px]">{L('Undo', 'تراجع')}</BusyButton>
                  <button type="button" onClick={close} className="btn-ghost ms-auto min-h-[44px] px-2 text-[13px] text-slate-600">{L('Close', 'أغلق')}</button>
                </>
              )}
            </div>
          </>
        )}
      </Row>
      {note && <li className="px-1"><CalmNote>{note}</CalmNote></li>}
    </>
  );
}

/** One that was left as it is: opened, it is the same suggestion again, with the same buttons. said: why it left the list by itself. */
export function LeftRow({ f, on, L, fresh = false, sight = false, said = '', onDone = () => {} }) {
  return (
    <Row state="left" title={titled(f, L)} line={said || (String(f.quote || '').length > 160 && f.whyEn ? L(f.whyEn, f.whyAr) : f.quote || (f.whyEn ? L(f.whyEn, f.whyAr) : ''))} L={L} fresh={fresh} sight={sight} onUndo={() => on.leave(f, false)}>
      {() => <>{said && <p className="text-[13px] leading-5">{said}</p>}<ul><Finding f={f} L={L} on={on} onDone={onDone} left /></ul></>}
    </Row>
  );
}

/** Those dealt with on an earlier visit, under the ones still to do: added first, then left. */
export function Handled({ rows = [], left = [], record, on, L, title = true, onDone }) {
  const [many, setMany] = useState(MANY);
  const n = rows.length + left.length;
  if (!n) return null;
  return (
    <section className="space-y-2" data-handled-list={n}>
      {title && <h3 className="px-1 pt-1 text-[14px] font-semibold leading-5">{[rows.length ? L(`${rows.length} added`, `${rows.length} مضافة`) : '', left.length ? L(`${left.length} left as ${left.length === 1 ? 'it was' : 'they were'}`, `${left.length} متروكة`) : ''].filter(Boolean).join(' \u00b7 ')}</h3>}
      <ul className="space-y-1.5">
        {rows.slice(0, many).map((r) => <AddedRow key={r.k} row={r} record={record} L={L} />)}
        {left.slice(0, Math.max(0, many - rows.length)).map((f) => <LeftRow key={f.id} f={f} on={on} L={L} onDone={(text, undo, tone) => onDone?.(f, text, undo, tone)} />)}
      </ul>
      {n > many && <button type="button" onClick={() => setMany((x) => x + 30)} className="btn-soft min-h-[46px] w-full text-[14px]">{L(`Show more (${n - many})`, `اعرض المزيد (${n - many})`)}</button>}
    </section>
  );
}
const MANY = 12;
