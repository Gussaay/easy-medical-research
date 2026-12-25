import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpenCheck, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, FlaskConical, ListChecks, ListOrdered, Loader2, PenLine, Plus, Quote, TriangleAlert, Wand2, BarChart3 } from 'lucide-react';
import { BusyButton, CalmNote, CopyButton, ErrorNote } from './ui.jsx';
import { ChangePreview } from './FixKit.jsx';
import { LAYERS, checkText, countWords, layerParagraphs } from '../lib/onecheck.js';
import { newBlanks, readyToAdd, wordsOf, writeOut } from '../lib/addfinding.js';
import { fillBlanks } from '../lib/quickfix.js';
import { keepTyping, typedWords } from '../lib/typing.js';
import { readLayers } from '../lib/layerrun.js';
import { waitingWords } from '../lib/writingCall.js';
import { usePanelOpen } from '../lib/panels.js';

// "Check my document": one list and one count, on six lines (lib/onecheck.js), each with a page of its own. The same
// screen serves a project's document and a pasted text; where a change goes is the page's.

const ICON = { references: Quote, sources: BookOpenCheck, writing: PenLine, results: BarChart3, methods: FlaskConical };
const FIRST = 8;
// The longer tools of a line stay folded under its findings.
const TOOLS = { methods: ['What this part should say, with drafts', 'ما ينبغي أن يقوله هذا الجزء، مع مسودات'], writing: ['What this chapter should say, with drafts', 'ما ينبغي أن يقوله هذا الفصل، مع مسودات'] };

/** The boxes for what only the author knows: one for each [blank] of the words. */
function Blanks({ names, answers, onAnswer, L }) {
  if (!names.length) return null;
  return (
    <div className="space-y-2" data-blanks={names.length}>
      <p className="text-[13px] font-semibold leading-5">{L(names.length === 1 ? 'Only you know this:' : 'Only you know these:', 'أنت وحدك تعرف هذا:')}</p>
      {names.map((n) => (
        <label key={n} className="block text-[13px] leading-5">{n[0].toUpperCase() + n.slice(1)}
          <input className="input mt-1 min-h-[44px] text-[15px]" dir="auto" value={answers[n] || ''} onChange={(e) => onAnswer(n, e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** One suggestion: "Add", or "Edit, then add" with a box right here (phone test, 25 Dec 2026). */
function Finding({ f, L, on, onDone }) {
  // Words typed here are kept on the phone with every key press, until they are added.
  const key = `add:${on.scope || ''}:${f.id}`;
  const kept = useState(() => typedWords(key))[0];
  const [text, setText] = useState(kept?.text ?? null); // null: the suggestion's own words
  const [answers, setAnswers] = useState(kept?.answers || {});
  // One answer needs no picking: its words are shown, and it goes in when the author adds it.
  const only = f.options?.length === 1;
  const [pick, setPick] = useState(kept?.pick ?? (only ? 0 : -1));
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const keep = (change) => {
    const next = { text, answers, pick, ...change };
    if ('text' in change) setText(change.text);
    if ('answers' in change) setAnswers(change.answers);
    if ('pick' in change) setPick(change.pick);
    keepTyping(key, next.text === null && (next.pick < 0 || only) && !Object.values(next.answers).some(Boolean) ? undefined : next);
  };
  const asked = f.options ? f.options[pick]?.fix || null : f.fix || null;
  // The same change in one place only is a sentence like any other, and can be edited.
  const fix = asked?.kind === 'many' && asked.list.length === 1 ? { ...asked.list[0], why: asked.list[0].why || asked.why } : asked;
  const list = fix?.kind === 'many' ? fix.list : null;
  // Something the paper does not say, offered in brackets: its plain words go in when the author adds them.
  const plain = f.item?.ifTrue && !f.item.edited && f.item.plainText && !newBlanks(f.item.plainText).length ? f.item.plainText : null;
  const written = f.blank && String(answers[f.blank.abbr] || '').trim();
  const own = plain ?? (f.kind === 'review' ? wordsOf(f) : f.blank ? (written ? writeOut(f, written).text : null) : list ? null : fix?.text ?? null);
  const names = list || f.blank || own === null ? [] : newBlanks(own, `${f.quote || ''} ${fix?.find || ''}`);
  const words = text ?? (own === null ? null : fillBlanks(own, answers));
  const editing = text !== null;
  const left = editing ? newBlanks(text, `${f.quote || ''} ${fix?.find || ''}`).length : names.filter((n) => !String(answers[n] || '').trim()).length;
  const can = on.put && (list || (words !== null && (words.trim() || own === '') && !left));
  const canEdit = on.put && !list && (own !== null || (f.quote && !f.blank && !f.options && !f.to && !f.tool && f.kind !== 'order'));
  const care = !editing && f.kind === 'review' && (f.item?.flag === 'numbers' || f.item?.flag === 'name' || f.care);
  const tool = f.tool || f.kind === 'ai-statement' ? on.tool?.(f) : null;
  const other = words === null && !canEdit && !list && !tool && !f.options && !f.blank && f.kind !== 'order' ? on.action(f) : null;
  const go = () => {
    setNote('');
    try {
      const at = on.put(f, { ...(list ? {} : { words }), ...(f.blank ? { fix: { ...writeOut(f, written || f.blank.abbr) } } : fix ? { fix } : {}) });
      keepTyping(key, undefined);
      onDone(at && at !== 'replaced' && at !== 'your document' ? L(`Added ${/^(before|after|at|in|under)\b/.test(at) ? '' : 'to '}${at}, as a tracked change.`, `أُضيف إلى ${at} كتعديل متتبَّع.`) : L('Added to your document, as a tracked change.', 'أُضيف إلى مستندك كتعديل متتبَّع.'));
    } catch (e) {
      if (e.kept) { setNote(e.message); return; }
      // The sentence it was about is not there any more: it leaves the list, and nothing is shown as a fault.
      keepTyping(key, undefined);
      on.leave(f, true);
      onDone(L('That sentence has been rewritten since, so this suggestion was taken off the list.', 'أُعيدت كتابة هذه الجملة، فحُذف هذا الاقتراح من القائمة.'), false);
    }
  };
  return (
    <li className="space-y-2 rounded-[14px] border border-line p-3" data-finding={f.id} data-level={f.level}>
      <p className="flex items-start gap-2 text-[14px] font-semibold leading-5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${f.level === 'fix' ? 'bg-red-600' : 'bg-amber-500'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words" dir="auto">
          {L(f.en, f.ar)}
          {f.level === 'fix' && <span className="ms-1.5 text-[12px] text-red-700">{L('important', 'مهم')}</span>}
        </span>
        {f.layer && <span className="shrink-0 rounded-full bg-slate-100 px-2 text-[11px] font-semibold leading-5 text-slate-700">{L(LAYERS[f.layer].en, LAYERS[f.layer].ar)}</span>}
      </p>
      {f.whyEn && <p className="text-[13px] leading-5" dir="auto">{L(f.whyEn, f.whyAr)}</p>}
      {f.options && !only && (
        <fieldset className="space-y-1.5">
          <legend className="text-[13px] font-semibold leading-5">{L(...(f.ask || ['Which one is true?', 'أيها الصحيح؟']))}</legend>
          {f.options.map((o, i) => (
            <label key={o.label} className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-1.5 text-[14px] leading-5 ${i === pick ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
              <input type="radio" name={f.id} checked={i === pick} onChange={() => keep({ pick: i, text: null, answers: {} })} className="h-4 w-4 shrink-0" /> <span dir="auto">{o.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {f.blank && !editing && (
        <label className="block text-[13px] font-semibold leading-5">{L(f.blank.en, f.blank.ar)}
          <input className="input mt-1 min-h-[44px] text-[15px] font-normal" dir="auto" value={answers[f.blank.abbr] || ''} onChange={(e) => keep({ answers: { ...answers, [f.blank.abbr]: e.target.value } })} />
        </label>
      )}
      {!editing && <Blanks names={names} answers={answers} onAnswer={(n, v) => keep({ answers: { ...answers, [n]: v } })} L={L} />}
      {editing ? (
        <textarea dir="auto" autoFocus={!kept} onFocus={(e) => { if (e.target.selectionEnd === 0) e.target.setSelectionRange(e.target.value.length, e.target.value.length); }} rows={Math.min(12, Math.max(4, Math.ceil(text.length / 38)))} className="input min-h-[110px] text-[15px] leading-6" value={text} onChange={(e) => keep({ text: e.target.value })} aria-label={L('The words to add', 'الكلمات التي ستُضاف')} />
      ) : list ? <ChangePreview changes={list.slice(0, 3).map((x) => ({ before: x.find, after: x.text }))} L={L} />
        : words !== null ? <ChangePreview changes={[{ before: f.quote || (fix?.kind === 'replace' ? fix.find : ''), after: words }]} L={L} />
          : f.quote && <p className="break-words rounded-[10px] bg-surface-wash p-2 text-[13px] leading-5" dir="auto">{f.quote}</p>}
      {list?.length > 3 && !editing && <p className="muted text-[13px] leading-5">{L(`And the same in ${list.length - 3} more places.`, `ومثل ذلك في ${list.length - 3} مواضع أخرى.`)}</p>}
      {f.rows?.length > 0 && (
        <details className="text-[13px] leading-5">
          <summary className="min-h-[32px] cursor-pointer font-semibold">{L(`Show all ${f.rows.length}`, `اعرض الكل (${f.rows.length})`)}</summary>
          <ul className="mt-1 list-disc space-y-1 ps-5">{f.rows.map((r, i) => <li key={i} dir="auto">{r}</li>)}</ul>
        </details>
      )}
      {((f.item?.ifTrue && !f.item.edited) || only) && !editing && <p className="text-[13px] leading-5 text-amber-800">{L('Your paper does not say this. Add it only if it is true.', 'ورقتك لا تقول هذا. أضفه فقط إن كان صحيحًا.')}</p>}
      {editing && left > 0 && <p className="text-[13px] leading-5 text-amber-800">{L('Put your own words in place of what stands in [brackets].', 'ضع كلماتك مكان ما بين [الأقواس].')}</p>}
      {f.item?.renumbers && !left && <p className="text-[13px] leading-5 text-amber-800">{L(`This gives a table or figure another number (${f.item.renumbers}). Look at its caption, the list of tables and every place that names it first.`, `هذا يغيّر رقم جدول أو شكل (${f.item.renumbers}). راجع عنوانه وقائمة الجداول وكل موضع يذكره أولًا.`)}</p>}
      {care && !left && !f.item?.renumbers && <p className="text-[13px] leading-5 text-amber-800">{L('It changes a number, a date or a name. Check it against your own records first.', 'يغيّر رقمًا أو تاريخًا أو اسمًا. راجعه مع سجلاتك أولًا.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {f.kind === 'order' && f.byApp && on.order && (
          <BusyButton onClick={() => { try { onDone(on.order()); } catch (e) { setNote(e.message || String(e)); } }} icon={ListOrdered} busyLabel={L('Putting them in order…', 'أرتّبها…')} data-add className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{L('Put all the numbers in order', 'رتّب كل الأرقام')}</BusyButton>
        )}
        {on.put && (list || own !== null || editing || f.options || f.blank) && (
          <BusyButton onClick={go} disabled={!can} icon={own === '' && !editing ? null : Plus} busyLabel={L('Adding…', 'أضيف…')} data-add className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50">
            {own === '' && !editing ? L('Take it out', 'احذفه') : L('Add', 'أضف')}
          </BusyButton>
        )}
        {canEdit && !editing && <button type="button" data-edit onClick={() => keep({ text: words ?? f.quote })} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Edit, then add', 'عدّل ثم أضف')}</button>}
        {editing && <button type="button" onClick={() => keep({ text: null })} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Cancel', 'إلغاء')}</button>}
        {tool && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${open ? 'btn-soft' : 'mod-solid rounded-full font-semibold'} inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]`}>{open ? L('Close', 'أغلق') : L(tool.en, tool.ar)}</button>}
        {other && <button type="button" onClick={other.run} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{L(other.en, other.ar)}</button>}
        <button type="button" onClick={() => { keepTyping(key, undefined); on.leave(f, true); }} className="btn-ghost ms-auto min-h-[44px] px-2 text-[13px] text-slate-600">{L('Leave it', 'اتركه')}</button>
      </div>
      {open && tool && <div className="border-t border-line pt-3" data-tool>{tool.body()}</div>}
      <CalmNote>{note}</CalmNote>
    </li>
  );
}

/** One button that adds every suggestion of the list that needs nothing from its author. */
function AddAll({ list, L, on, whole }) {
  const ready = list.filter(readyToAdd);
  const rest = list.length - ready.length;
  if (ready.length < 2 || !on.putAll) return null;
  const run = () => {
    try {
      const r = on.putAll(ready, whole);
      on.said([
        L(`${r.ok} added to your document as tracked changes.`, `أُضيف ${r.ok} إلى مستندك كتعديلات متتبَّعة.`),
        r.failed ? L(r.failed === 1 ? 'One touches the same words as another, so it is still here.' : `${r.failed} touch the same words as others, so they are still here.`, `${r.failed} تمس كلمات اقتراحات أخرى فبقيت هنا.`) : '',
      ].filter(Boolean).join(' '));
    } catch (e) { on.failed(e); }
  };
  return (
    <div className="space-y-1.5" data-add-all={ready.length}>
      <BusyButton onClick={run} icon={Wand2} size={17} busyLabel={L(`Adding ${ready.length}…`, `أضيف ${ready.length}…`)} className="mod-solid flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
        {L(`Add all ${ready.length} suggestions`, `أضف كل الاقتراحات (${ready.length})`)}
      </BusyButton>
      <p className="muted px-1 text-[13px] leading-5">{rest
        ? L(`Each is a tracked change you can undo. The other ${rest} ${rest === 1 ? 'needs' : 'need'} your words or your eye first, so ${rest === 1 ? 'it stays' : 'they stay'} below.`, `كل منها تعديل متتبَّع يمكنك التراجع عنه. الباقي (${rest}) يحتاج كلماتك أو نظرتك أولًا، فيبقى أدناه.`)
        : L('Each is a tracked change you can undo.', 'كل منها تعديل متتبَّع يمكنك التراجع عنه.')}</p>
    </div>
  );
}

/** One line of the check: its name, what was read and what is left. A tap opens its own page. */
function Line({ l, L, onOpen }) {
  const Icon = ICON[l.id];
  const ran = l.state === 'done';
  return (
    <button type="button" onClick={onOpen} data-line={l.id} data-open={l.open} className="flex min-h-[64px] w-full items-center gap-3 border-t border-line py-2 text-start first:border-t-0">
      <Icon size={18} className="shrink-0 text-brand-800" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{L(l.en, l.ar)}</span>
        <span className="muted block text-[13px] leading-5">{L(l.noteEn, l.noteAr)}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold">
        {l.state === 'running' && <Loader2 size={15} className="animate-spin text-brand-700" aria-hidden="true" />}
        {l.open > 0 ? <span className={l.fix ? 'text-red-700' : 'text-amber-800'}>{L(`${l.open} left`, `بقي ${l.open}`)}</span>
          : ran ? <CheckCircle2 size={18} className="text-emerald-700" aria-label={L('Nothing left', 'لا شيء متبقٍّ')} />
            : l.state !== 'running' && <CircleDashed size={18} className="text-slate-400" aria-label={L('Not finished', 'لم يكتمل')} />}
        <ChevronRight size={18} className="flip-rtl text-slate-400" aria-hidden="true" />
      </span>
    </button>
  );
}

/** The findings of one line, in one list, a page of them at a time; parts narrows them to a chapter. */
function Findings({ l, L, on, parts, part, onPart, only = null }) {
  const [many, setMany] = useState(FIRST);
  const [layer, setLayer] = useState('');
  useEffect(() => { setMany(FIRST); }, [l.id, layer, part]);
  const all = (only ? l.findings.filter(only) : l.findings).filter((f) => !on.gone(f));
  const wait = all.filter((f) => !f.left);
  const kept = all.filter((f) => f.left);
  const here = part ? wait.filter((f) => parts.of(f) === part) : wait;
  const shown = layer ? here.filter((f) => f.layer === layer) : here;
  const ran = l.state === 'done';
  const layers = Object.keys(LAYERS).map((id) => [id, here.filter((f) => f.layer === id).length]).filter(([, n]) => n);
  if (only && !all.length) return null;
  return (
    <div className="space-y-3">
      {parts && parts.list.length > 1 && (
        <label className="block text-[13px] font-semibold">
          {L('Show', 'اعرض')}
          <select value={part} onChange={(e) => onPart(e.target.value)} data-part-pick className="input mt-1 min-h-[46px] text-[15px]">
            <option value="">{L(`The whole document (${wait.length})`, `المستند كله (${wait.length})`)}</option>
            {parts.list.map((p, i) => <option key={p.key} value={p.key}>{`${i + 1}. ${p.title} (${wait.filter((f) => parts.of(f) === p.key).length})`}</option>)}
          </select>
        </label>
      )}
      {layers.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {[['', here.length], ...layers].map(([id, n]) => (
            <button key={id || 'all'} type="button" aria-pressed={layer === id} onClick={() => setLayer(id)}
              className={`min-h-[36px] rounded-full border px-3 text-[13px] ${layer === id ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
              {id ? L(LAYERS[id].en, LAYERS[id].ar) : L('All', 'الكل')} {n}
            </button>
          ))}
        </div>
      )}
      <AddAll list={shown} L={L} on={on} whole={!part && !layer && !only} />
      {shown.length > 0 && <ul className="space-y-2">{shown.slice(0, many).map((f) => <Finding key={f.id} f={f} L={L} on={on} onDone={on.said} />)}</ul>}
      {shown.length > many && <button type="button" onClick={() => setMany((n) => n + 20)} className="btn-soft min-h-[46px] w-full text-[14px]">{L(`Show more (${shown.length - many} left)`, `اعرض المزيد (بقي ${shown.length - many})`)}</button>}
      {!here.length && !only && <p className="rounded-[16px] border border-line bg-card p-4 text-[14px] leading-6">{ran ? L('Nothing left here.', 'لا شيء متبقٍّ هنا.') : L('Nothing found so far. This check is not finished.', 'لم يُعثر على شيء حتى الآن. هذا الفحص لم يكتمل.')}</p>}
      {kept.length > 0 && (
        <details className="text-[13px] leading-5">
          <summary className="min-h-[32px] cursor-pointer font-semibold">{L(`${kept.length} you left as they are`, `${kept.length} تركتها كما هي`)}</summary>
          <ul className="mt-1 space-y-1.5">
            {kept.map((f) => (
              <li key={f.id} className="flex items-start gap-2">
                <span className="min-w-0 flex-1 break-words" dir="auto">{L(f.en, f.ar)}{f.quote ? `: ${f.quote.slice(0, 90)}` : ''}</span>
                <button type="button" onClick={() => on.leave(f, false)} className="btn-ghost min-h-[32px] shrink-0 px-2 text-[12px]">{L('Bring it back', 'أعده')}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * check: what oneCheck() made, or null while it is worked out.
 * put(finding, { words, fix }): puts one change in, or throws. putAll(findings) -> { ok, failed }.
 * order(): numbers the references in the order they are cited. tool(finding) -> { en, ar, body } shown on the finding itself.
 * leave(finding, on), undo(), action(finding) -> { en, ar, run }.
 * layers, saveLayers, doc, paper: for the sentence-by-sentence reading.
 * lineExtra, lineAfter: { lineId: node } shown above and below a line's findings (lineAfter may take the picked chapter).
 * lineBody: { lineId: fn(line, on) } shown in place of its findings; restOf: { lineId: test } the findings still listed above it.
 * line, onLine: the line whose page is open, when the page itself keeps it (so the phone's Back works).
 * parts: { list: [{ key, title }], of(finding) } groups the writing by chapter.
 */
export default function DocumentCheck({ check, L, name = '', scope = '', put, putAll, order = null, tool = () => null, leave, undo, action = () => null, doc = null, paper = {}, layers = null, saveLayers = null, lineExtra = {}, lineAfter = {}, lineBody = {}, restOf = {}, parts = null, line, onLine, onOpen = () => {} }) {
  const [mine, setMine] = useState('');
  const open = line === undefined ? mine : line;
  const [part, setPart] = useState('');
  const [msg, setMsg] = useState('');
  const [back, setBack] = useState(true); // whether what was just said can be undone
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const stopped = useRef(false);
  const top = useRef(null);
  useEffect(() => () => { stopped.current = true; }, []);
  const show5 = (id) => { (onLine || setMine)(id); };
  // A page opens at its top, and what the last page said stays behind.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; if (!open) return; }
    setMsg(''); setError('');
    top.current?.scrollIntoView?.({ block: 'start' });
  }, [open]);
  usePanelOpen('readiness', () => show5(''));
  usePanelOpen('writing', () => show5('writing'));
  usePanelOpen('sources', () => show5('sources'));
  // What was just added is off the list at once, before the whole paper has been read again.
  const [just, setJust] = useState({ check: null, ids: new Set() });
  const added = (ids) => setJust((j) => ({ check, ids: new Set([...(j.check === check ? j.ids : []), ...ids]) }));
  if (!check) {
    return (
      <section className="flex items-center gap-2 rounded-[20px] border border-line bg-card p-4 text-[14px] shadow-card" role="status" data-one-check="reading">
        <Loader2 size={18} className="animate-spin text-brand-700" aria-hidden="true" /> {L('Checking your document…', 'أفحص مستندك…')}
      </section>
    );
  }
  const count = countWords(check);
  const next = check.lines.find((l) => l.fix) || check.lines.find((l) => l.open);
  const pending = check.lines.filter((l) => check.notRun.includes(l.id));
  const on = { scope, order,
    put: put && ((f, how) => { const at = put(f, how); added([f.id]); return at; }),
    putAll: putAll && ((list, whole) => { const r = putAll(list, whole); added(r.ids); return r; }),
    hide: (id) => added([id]),
    gone: (f) => just.check === check && just.ids.has(f.id),
    tool, leave, action, said: (m, canUndo = true) => { setMsg(m); setBack(canUndo); setError(''); }, failed: (e) => { if (e.kept) on.said(e.message, false); else { setMsg(''); setError(e.message || String(e)); } } };
  const readCloser = async () => {
    setError(''); setMsg(''); stopped.current = false;
    const paras = layerParagraphs(doc);
    setBusy(L('Starting…', 'أبدأ…'));
    try {
      const r = await readLayers(paras, { paper, stop: () => stopped.current, onPart: (p) => { saveLayers({ ...p, at: Date.now() }); setBusy(L(`${p.done} of ${p.total} paragraphs read`, `قُرئت ${p.done} من ${p.total} فقرة`)); } });
      const n = r.sentences.length;
      on.said(n ? L(`${n} ${n === 1 ? 'sentence' : 'sentences'} with a suggestion.`, `${n} جمل لها اقتراح.`) : r.waiting.b || r.waiting.c ? '' : L('No sentence needed a change.', 'لم تحتج أي جملة إلى تغيير.'), false);
    } catch (e) { setError(e.message || String(e)); }
    setBusy('');
  };
  const why = layers?.why ? waitingWords[layers.why] || [`${layers.waiting?.c || 0} sentences were not judged because the AI did not answer.`, `لم تُقيَّم ${layers.waiting?.c || 0} جمل لأن الذكاء الاصطناعي لم يُجب.`] : null;
  const writingTools = (
    <div className="space-y-2">
      {saveLayers && doc && (busy ? (
        <p className="flex flex-wrap items-center gap-2 text-[14px]" role="status"><Loader2 size={16} className="animate-spin text-brand-700" aria-hidden="true" /> {busy}
          <button type="button" onClick={() => { stopped.current = true; }} className="btn-ghost min-h-[36px] px-2 text-[13px]">{L('Stop', 'أوقف')}</button></p>
      ) : (
        <button type="button" onClick={readCloser} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">
          <PenLine size={15} aria-hidden="true" /> {layers ? L('Read every sentence again', 'اقرأ كل جملة مجددًا') : L('Read every sentence for language and study design', 'اقرأ كل جملة للغة وتصميم الدراسة')}
        </button>
      ))}
      {why && !busy && (
        <p className="rounded-[12px] bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900">
          {L(why[0], why[1])} {layers.why === 'own-key-needed' && <button type="button" onClick={() => onOpen('/settings')} className="font-semibold underline">{L('Open Settings', 'افتح الإعدادات')}</button>}
        </p>
      )}
    </div>
  );
  const said = (
    <>
      {msg && (
        <p className="sticky top-[calc(4.5rem+env(safe-area-inset-top))] z-20 flex flex-wrap items-center gap-2 rounded-[14px] border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-800 shadow-card" role="status">{msg}
          {undo && back && <BusyButton onClick={() => { try { undo(); setJust({ check: null, ids: new Set() }); on.said(L('Undone.', 'تم التراجع.'), false); } catch (e) { on.said(e.message || String(e), false); } }} className="btn-ghost inline-flex min-h-[40px] items-center gap-1 px-2 text-[13px] underline">{L('Undo', 'تراجع')}</BusyButton>}</p>
      )}
      <ErrorNote error={error} />
    </>
  );
  const at = check.lines.findIndex((l) => l.id === open);
  if (at >= 0) {
    const l = check.lines[at];
    const Icon = ICON[l.id];
    const after = [...check.lines.slice(at + 1), ...check.lines.slice(0, at)].find((x) => x.open);
    const tail = typeof lineAfter[l.id] === 'function' ? lineAfter[l.id](part) : lineAfter[l.id];
    return (
      <section ref={top} data-check-page={l.id} className="scroll-mt-24 space-y-3">
        <button type="button" onClick={() => show5('')} className="btn-ghost inline-flex min-h-[44px] items-center gap-1 px-1 text-[14px] font-semibold">
          <ChevronLeft size={18} className="flip-rtl" aria-hidden="true" /> {L('Check my document', 'افحص مستندي')}
        </button>
        <div className="flex items-start gap-3 px-1">
          <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><Icon size={22} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[20px] font-bold leading-7">{L(l.en, l.ar)}</h2>
            <p className="text-[14px] leading-5" aria-live="polite"><b className={l.fix ? 'text-red-700' : l.open || l.state !== 'done' ? 'text-amber-800' : 'text-emerald-700'}>{l.open ? L(`${l.open} left`, `بقي ${l.open}`) : l.state === 'done' ? L('Nothing left', 'لا شيء متبقٍّ') : L('Not finished.', 'لم يكتمل.')}</b> <span className="muted">{L(l.noteEn, l.noteAr)}</span></p>
          </div>
        </div>
        {said}
        {lineExtra[l.id]}
        {l.id === 'writing' && writingTools}
        {lineBody[l.id]
          ? <>{lineBody[l.id](l, on)}{restOf[l.id] && <Findings l={l} L={L} on={on} only={restOf[l.id]} />}</>
          : <Findings l={l} L={L} on={on} parts={l.id === 'writing' ? parts : null} part={l.id === 'writing' ? part : ''} onPart={setPart} />}
        {tail && (TOOLS[l.id] ? (
          <details key={`${l.id}${part}`} id="line-tools" className="scroll-mt-24 rounded-[18px] border border-line bg-card px-3.5 py-2.5">
            <summary className="min-h-[36px] cursor-pointer text-[15px] font-semibold leading-9">{L(...TOOLS[l.id])}</summary>
            <div className="space-y-3 pb-2 pt-2">{tail}</div>
          </details>
        ) : <div id="line-tools" className="scroll-mt-24 space-y-3">{tail}</div>)}
        {after && (
          <button type="button" onClick={() => show5(after.id)} className="mod-solid flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
            {L(`Next: ${after.en} (${after.open})`, `التالي: ${after.ar} (${after.open})`)} <ArrowRight size={17} className="flip-rtl" aria-hidden="true" />
          </button>
        )}
      </section>
    );
  }
  return (
    <section ref={top} id="panel-readiness" className="scroll-mt-24 rounded-[20px] border border-line bg-card p-4 shadow-card" data-one-check={check.open}>
      <div className="flex items-start gap-3">
        <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><ListChecks size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-bold leading-6">{L('Check my document', 'افحص مستندي')}</h2>
          <p className="text-[15px] font-semibold leading-6" data-check-count={check.open} aria-live="polite">{L(count.en, count.ar)}</p>
          {(check.running || pending.length > 0) && (
            <p className="muted flex items-start gap-1.5 text-[13px] leading-5">
              {!check.running && <TriangleAlert size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />}
              {check.running ? L('Still checking. The count can grow.', 'ما زال الفحص جاريًا. قد يزيد العدد.')
                : L(`Not finished: ${pending.map((l) => l.en.toLowerCase()).join(', ')}.`, `لم يكتمل: ${pending.map((l) => l.ar).join('، ')}.`)}
            </p>
          )}
        </div>
      </div>
      {next && <button type="button" onClick={() => show5(next.id)} className="mod-solid mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-semibold">{L('Fix the next one', 'أصلح التالي')}</button>}
      {said}
      <div className="mt-3">
        {check.lines.map((l) => (
          <Line key={l.id} l={l} L={L} onOpen={() => show5(l.id)} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <p className="muted text-[12px] leading-5">{L('A check that has not run is never shown as passed.', 'الفحص الذي لم يُجرَ لا يظهر أبدًا كناجح.')}</p>
        <CopyButton text={checkText(check, name)} label={L('Copy the list', 'انسخ القائمة')} className="btn-ghost" />
      </div>
    </section>
  );
}
