import { startTransition, useEffect, useRef, useState } from 'react';
import { ArrowRight, BarChart3, BookOpen, BookOpenCheck, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, FileText, Flag, FlaskConical, Library, ListOrdered, Loader2, MessagesSquare, PenLine, TriangleAlert, Wand2 } from 'lucide-react';
import { BusyButton, CopyButton, ErrorNote } from './ui.jsx';
import Finding from './Finding.jsx';
import { AddedRow, Handled, LeftRow } from './HandledRow.jsx';
import DoneLine from './DoneLine.jsx';
import { inPlace } from '../lib/inplace.js';
import { LAYERS, checkText, countWords, layerParagraphs } from '../lib/onecheck.js';
import { lookFirst, readyToAdd } from '../lib/addfinding.js';
import { readLayers } from '../lib/layerrun.js';
import { waitingWords } from '../lib/writingCall.js';
import { lineOfPage } from '../lib/chapterlines.js';
import { usePanelOpen } from '../lib/panels.js';
import { getStore, setStore } from '../lib/store.js';

// "Check my document": one list and one count, a line for each chapter, then the language, then the references
// (lib/chapterlines.js), each with a page of its own. The same
// screen serves a project's document and a pasted text; where a change goes is the page's.

const ICON = { introduction: BookOpen, literature: Library, methods: FlaskConical, results: BarChart3, discussion: MessagesSquare, conclusion: Flag, front: FileText, language: PenLine, abbreviations: ListOrdered, references: BookOpenCheck };
const FIRST = 8;
// The longer tools of a line stay folded under its findings.
const TOOLS = ['What this part should say, with drafts', 'ما ينبغي أن يقوله هذا الجزء، مع مسودات'];
// The references page has two parts, each on its own: citing a sentence adds to the list, so it comes first.
const REF_PARTS = [['sources', 'Sentences without a source', 'جمل بلا مصدر'], ['references', 'Reference list', 'قائمة المراجع']];
/** The part of the references line that is open, as a line of its own. */
const partOfLine = (l, check) => { const mine = l.findings.filter((f) => (f.check === 'sources') === (check === 'sources')); return { ...l, check, findings: mine, open: mine.filter((f) => !f.left && !f.optional).length }; };

/**
 * One button that adds every suggestion of the list that is ready, and a second for those that also
 * change a number, a date or a name, so none is left without one. What it did is said right here.
 */
function AddAll({ list, L, on, whole }) {
  const [did, setDid] = useState(null);
  const ready = on.putAll ? list.filter(readyToAdd) : [];
  const look = on.putAll ? list.filter(lookFirst) : [];
  const rest = list.length - ready.length - look.length;
  if (!did && !ready.length && !look.length) return null;
  const run = async (these, how) => {
    try {
      const r = await on.putAll(these, { whole, ...how });
      setDid({ n: Date.now(), undo: r.undo, text: [
        L(`${r.ok} added to your document as tracked changes.`, `أُضيف ${r.ok} إلى مستندك كتعديلات متتبَّعة.`),
        r.failed ? L(r.failed === 1 ? 'One touches the same words as another, so it is still here.' : `${r.failed} touch the same words as others, so they are still here.`, `${r.failed} تمس كلمات اقتراحات أخرى فبقيت هنا.`) : '',
      ].filter(Boolean).join(' ') });
    } catch (e) { setDid({ undo: null, tone: 'note', text: e.message || String(e) }); }
  };
  return (
    <div className="space-y-2" data-add-all={ready.length} data-look-all={look.length}>
      {did && <DoneLine key={did.n || did.text} text={did.text} undo={did.undo} tone={did.tone} L={L} />}
      {ready.length > 0 && (
        <BusyButton onClick={() => run(ready)} icon={Wand2} size={17} busyLabel={L(`Adding ${ready.length}…`, `أضيف ${ready.length}…`)} className="mod-solid flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
          {ready.length === 1 ? L('Add the suggestion that is ready', 'أضف الاقتراح الجاهز') : (rest + look.length ? L(`Add the ${ready.length} ready ones, of ${list.length}`, `أضف الجاهز: ${ready.length} من ${list.length}`) : L(`Add all ${ready.length} suggestions`, `أضف كل الاقتراحات (${ready.length})`))}
        </BusyButton>
      )}
      {look.length > 0 && (
        <BusyButton onClick={() => run(look, { look: true })} icon={Wand2} size={16} busyLabel={L(`Adding ${look.length}…`, `أضيف ${look.length}…`)} className="btn-soft flex min-h-[48px] w-full items-center justify-center gap-2 px-4 text-[14px] font-semibold">
          {look.length === 1 ? L('Add the one that changes a number or a name', 'أضف ما يغيّر رقمًا أو اسمًا') : L(`Add the ${look.length} that change a number or a name`, `أضف ما يغيّر رقمًا أو اسمًا (${look.length})`)}
        </BusyButton>
      )}
      {ready.length + look.length > 0 && <p className="muted px-1 text-[13px] leading-5">{[
        L('Each is a tracked change you can undo.', 'كل منها تعديل متتبَّع يمكنك التراجع عنه.'),
        look.length ? L('Read the ones that change a number or a name below before you add them.', 'اقرأ أدناه ما يغيّر رقمًا أو اسمًا قبل إضافته.') : '',
        rest ? L(`${rest} ${rest === 1 ? 'needs a word or a choice' : 'need a word or a choice'} from you, so ${rest === 1 ? 'it stays' : 'they stay'} below.`, `${rest} تحتاج كلمة أو اختيارًا منك فتبقى أدناه.`) : '',
      ].filter(Boolean).join(' ')}</p>}
    </div>
  );
}

/** One line of the check: its name, what was read and what is left. A tap opens its own page. */
function Line({ l, n, L, onOpen }) {
  const Icon = ICON[l.id];
  const ran = l.state === 'done';
  return (
    <button type="button" onClick={onOpen} data-line={l.id} data-open={l.open} className="flex min-h-[64px] w-full items-center gap-3 border-t border-line py-2 text-start first:border-t-0">
      <Icon size={18} className="shrink-0 text-brand-800" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{L(l.en, l.ar)}</span>
        <span className="muted block text-[13px] leading-5">{L(l.noteEn, l.noteAr)}{n > 0 ? L(` \u00b7 ${n} added`, ` \u00b7 أُضيف ${n}`) : ''}</span>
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

const PICKS = [['', 'All', 'الكل'], ['open', 'To do', 'المتبقي'], ['added', 'Added', 'أُضيف'], ['left', 'Left', 'تُرك']];
const NO_ROWS = [];

/**
 * The findings of one line, in one list, a page of them at a time; parts narrows them to a chapter. One that is
 * added or left folds to a row with its badge where it stood, and is under the others on the next visit.
 */
function Findings({ l, L, on, parts, part, onPart, only = null, extra = false }) {
  const [many, setMany] = useState(FIRST);
  const [layer, setLayer] = useState('');
  const [pick, setPick] = useState(''); // '', 'open', 'added' or 'left'
  useEffect(() => { setMany(FIRST); }, [l.id, layer, part, pick]);
  const since = useState(() => Date.now())[0]; // what was dealt with after this stays in its place until the page is left
  const [now, setNow] = useState({}); // { finding id: { left: finding, text }, { open: true } or { back: true } }: done on this page
  const [last, setLast] = useState(''); // the one just dealt with, kept in sight
  const seq = useRef([]);
  const all = (only ? l.findings.filter(only) : l.findings).filter((f) => f.kind !== 'panel' && !on.gone(f)); // a panel stands above the list
  // A tap counts at once, before the whole paper has been read again.
  const isLeft = (f) => (now[f.id] ? Boolean(now[f.id].left) : Boolean(f.left));
  const wait = all.filter((f) => !isLeft(f) && Boolean(f.optional) === extra);
  const inPart = (f) => !part || parts.of(f) === part;
  // Every one that was left, also of a kind that has a page body of its own (the references).
  const leftAll = extra ? NO_ROWS : l.findings.filter((f) => f.kind !== 'panel' && isLeft(f) && !on.gone(f) && inPart(f));
  const more = extra ? 0 : all.filter((f) => !isLeft(f) && f.optional).length;
  const record = on.record;
  const added = (record?.rows || NO_ROWS).filter((r) => r.line === l.id && (!l.check || (r.check === 'sources') === (l.check === 'sources')) && (!part || r.part === part) && (extra ? r.optional && r.at >= since : !(r.optional && r.at >= since && more > 0)));
  const here = part ? wait.filter(inPart) : wait;
  const shown = pick === 'added' || pick === 'left' ? NO_ROWS : layer ? here.filter((f) => f.layer === layer) : here;
  const ran = l.state === 'done';
  const layers = Object.keys(LAYERS).map((id) => [id, here.filter((f) => f.layer === id).length]).filter(([, n]) => n);
  const byId = new Map(shown.map((f) => [f.id, f]));
  // What was done on this page, by the suggestion it was: the newest row of each.
  const fresh = new Map();
  if (!pick) for (const r of added) if (r.at >= since && !byId.has(r.id) && !fresh.has(r.id)) fresh.set(r.id, r);
  const freshLeft = new Map(pick ? [] : leftAll.filter((f) => now[f.id]?.left).map((f) => [f.id, f]));
  // Left by itself: its sentence is not in the text any more, so the check does not list it.
  if (!pick) for (const [id, x] of Object.entries(now)) if (x.text && !byId.has(id) && !fresh.has(id) && !freshLeft.has(id)) freshLeft.set(id, x.left);
  const back = pick ? [] : Object.keys(now).filter((id) => now[id].back && !byId.has(id) && !fresh.has(id));
  const rows = inPlace(seq.current, shown.slice(0, many).map((f) => f.id), [...fresh.keys(), ...freshLeft.keys(), ...back]);
  useEffect(() => { seq.current = rows; });
  const older = pick === 'open' || pick === 'left' ? NO_ROWS : added.filter((r) => fresh.get(r.id) !== r);
  const olderLeft = pick === 'open' || pick === 'added' ? NO_ROWS : leftAll.filter((f) => !freshLeft.has(f.id));
  const forget = (id) => setNow(({ [id]: _, ...d }) => d);
  const mine = { ...on, leave: (f, x) => { setLast(f.id); if (x) setNow((d) => ({ ...d, [f.id]: { left: f } })); else setNow((d) => ({ ...d, [f.id]: { open: true } })); on.leave(f, x); } };
  const onDone = (f, text, tone) => { setLast(f.id); if (tone === 'gone') setNow((d) => ({ ...d, [f.id]: { left: f, text } })); else forget(f.id); };
  const count = { '': here.length + added.length + leftAll.length, open: here.length, added: added.length, left: leftAll.length };
  const undone = (r) => { on.show(r.id); setNow((d) => ({ ...d, [r.id]: { back: true } })); };
  if (only && !all.length && !added.length && !leftAll.length) return null;
  const chip = (id, label, n, was, onPick, more2 = {}) => (
    <button key={id || 'all'} type="button" aria-pressed={was === id} onClick={() => onPick(id)} {...more2}
      className={`min-h-[36px] rounded-full border px-3 text-[13px] ${was === id ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>{label} {n}</button>
  );
  return (
    <div className="space-y-3">
      {parts && parts.list.length > 1 && (
        <label className="block text-[13px] font-semibold">
          {L('Show', 'اعرض')}
          <select value={part} onChange={(e) => { const v = e.target.value; startTransition(() => onPart(v)); }} data-part-pick className="input mt-1 min-h-[46px] text-[15px]">
            <option value="">{L(`The whole document (${wait.length})`, `المستند كله (${wait.length})`)}</option>
            {parts.list.map((p, i) => <option key={p.key} value={p.key}>{`${i + 1}. ${p.title} (${wait.filter((f) => parts.of(f) === p.key).length})`}</option>)}
          </select>
        </label>
      )}
      {!extra && added.length + leftAll.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-state-pick>
          {PICKS.filter(([id]) => count[id] || id === 'open' || id === pick).map(([id, en, ar]) => chip(id, L(en, ar), count[id], pick, setPick, { 'data-pick': id || 'all' }))}
        </div>
      )}
      {layers.length > 1 && pick !== 'added' && pick !== 'left' && (
        <div className="flex flex-wrap gap-1.5">
          {[['', here.length], ...layers].map(([id, n]) => chip(id, id ? L(LAYERS[id].en, LAYERS[id].ar) : L('Every kind', 'كل الأنواع'), n, layer, setLayer))}
        </div>
      )}
      {!extra && <AddAll list={shown} L={L} on={on} whole={!part && !layer && !only} />}
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((id) => {
            if (byId.has(id)) return <Finding key={id} f={byId.get(id)} L={L} on={mine} onDone={(text, undo, tone) => onDone(byId.get(id), text, tone)} />;
            if (fresh.has(id)) return <AddedRow key={fresh.get(id).k} row={fresh.get(id)} record={record} L={L} fresh sight={last === id} onUndone={undone} />;
            if (freshLeft.has(id)) return <LeftRow key={id} f={freshLeft.get(id)} on={mine} L={L} fresh sight={last === id} said={now[id]?.text} onDone={(text, undo, tone) => onDone(freshLeft.get(id), text, tone)} />;
            return <li key={id} role="status" data-undone={id} className="rounded-[14px] border border-line bg-surface-wash px-3 py-2.5 text-[13px] font-semibold leading-5">{L('Undone. Your words are as they were.', 'تم التراجع. كلماتك كما كانت.')}</li>;
          })}
        </ul>
      )}
      {shown.length > many && <button type="button" onClick={() => setMany((n) => n + 20)} className="btn-soft min-h-[46px] w-full text-[14px]">{L(`Show more (${shown.length - many} left)`, `اعرض المزيد (بقي ${shown.length - many})`)}</button>}
      {!here.length && !only && !extra && !rows.length && pick !== 'added' && pick !== 'left' && <p className="rounded-[16px] border border-line bg-card p-4 text-[14px] leading-6">{ran ? L('Nothing left to do here.', 'لا شيء متبقٍّ هنا.') : L('Nothing found so far. This check is not finished.', 'لم يُعثر على شيء حتى الآن. هذا الفحص لم يكتمل.')}</p>}
      {more > 0 && pick !== 'added' && pick !== 'left' && (
        <details className="rounded-[18px] border border-line bg-card px-3.5 py-2.5" data-optional={more}>
          <summary className="min-h-[36px] cursor-pointer text-[15px] font-semibold leading-9">{L(`${more} more you could add (optional)`, `${more} أخرى يمكنك إضافتها (اختياري)`)}</summary>
          <p className="muted pb-2 text-[13px] leading-5">{L('Your title and objectives do not ask for these, so they are not counted as left to do.', 'لا يطلبها عنوانك ولا أهدافك، فلا تُحسب ضمن المتبقي.')}</p>
          <Findings l={l} L={L} on={on} extra />
        </details>
      )}
      <Handled rows={older} left={olderLeft} record={record} on={mine} L={L} title={!pick} onDone={(f, text, undo, tone) => onDone(f, text, tone)} />
    </div>
  );
}

/**
 * check: what oneCheck() made, or null while it is worked out.
 * put(finding, { words, fix }): puts one change in -> { at, undo }, or throws. putAll(findings, { whole, look }) -> a promise of { ok, failed, ids, undo }.
 * order(): numbers the references in the order they are cited -> { said, undo }. tool(finding) -> { en, ar, body } shown on the finding itself.
 * Every undo is a function that takes back that one thing, and stands beside it. leave(finding, on), action(finding) -> { en, ar, run }.
 * layers, saveLayers, doc, paper: for the sentence-by-sentence reading.
 * lineExtra, lineAfter: { lineId: node } shown above and below a line's findings; the two parts of the references are named sources and references.
 * lineBody: { lineId: fn(line, on) } shown in place of its findings; restOf: { lineId: test } the findings still listed above it.
 * line, onLine: the line whose page is open, when the page itself keeps it (so the phone's Back works).
 * record: { rows, text, undo(row), change(row, words), recheck(row) }: what was added, kept with the project (lib/handled.js).
 * copy: whether the list can be copied from here; a project has that in its menu.
 * parts: { list: [{ key, title }], of(finding) } groups the writing by chapter.
 */
export default function DocumentCheck({ check, L, name = '', scope = '', put, putAll, order = null, tool = () => null, leave, action = () => null, doc = null, paper = {}, layers = null, saveLayers = null, lineExtra = {}, lineAfter = {}, lineBody = {}, restOf = {}, write = null, parts = null, record = null, copy = true, line, onLine, onOpen = () => {} }) {
  const [mine, setMine] = useState('');
  const page = line === undefined ? mine : line;
  const open = lineOfPage(page);
  // The chapter that was picked is still picked when the page is opened again.
  const [picked, setPicked] = useState(() => (getStore('checkPart', {}) || {})[scope] || '');
  const part = parts?.list.some((p) => p.key === picked) ? picked : '';
  const setPart = (key) => { setPicked(key); if (scope) setStore('checkPart', { ...(getStore('checkPart', {}) || {}), [scope]: key }); };
  const [msg, setMsg] = useState(''); // what the reading of every sentence found
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const stopped = useRef(false);
  const top = useRef(null);
  useEffect(() => () => { stopped.current = true; }, []);
  const show5 = (id) => startTransition(() => (onLine || setMine)(id));
  // A page opens at its top, and what the last page said stays behind.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; if (!open) return; }
    setMsg(''); setError('');
    top.current?.scrollIntoView?.({ block: 'start' });
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  usePanelOpen('readiness', () => show5(''));
  usePanelOpen('writing', () => show5('language'));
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
  // The references open on what is left to do there: the sentences first, then the list.
  const startOf = (l) => (l.id === 'references' && l.findings.some((f) => f.check === 'sources' && !f.left) ? 'sources' : l.id);
  const pending = check.lines.filter((l) => check.notRun.includes(l.id));
  const on = { scope, order, write,
    // One that was left and is added after all is no longer left.
    put: put && ((f, how) => { const r = put(f, how); if (f.left) leave(f, false); added([f.id]); return r; }),
    putAll: putAll && (async (list, how) => { const r = await putAll(list, how); added(r.ids); return r; }),
    hide: (id) => added([id]),
    show: (id) => setJust((j) => ({ check: j.check, ids: new Set([...j.ids].filter((x) => x !== id)) })),
    gone: (f) => just.check === check && just.ids.has(f.id),
    tool, leave, action, record };
  const readCloser = async () => {
    setError(''); setMsg(''); stopped.current = false;
    const paras = layerParagraphs(doc);
    setBusy(L('Starting…', 'أبدأ…'));
    try {
      const r = await readLayers(paras, { paper, stop: () => stopped.current, onPart: (p) => { saveLayers({ ...p, at: Date.now() }); setBusy(L(`${p.done} of ${p.total} paragraphs read`, `قُرئت ${p.done} من ${p.total} فقرة`)); } });
      const n = r.sentences.length;
      setMsg(n ? L(`${n} ${n === 1 ? 'sentence' : 'sentences'} with a suggestion.`, `${n} جمل لها اقتراح.`) : r.waiting.b || r.waiting.c ? '' : L('No sentence needed a change.', 'لم تحتج أي جملة إلى تغيير.'));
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
      {msg && <DoneLine text={msg} L={L} />}
      <ErrorNote error={error} />
      {why && !busy && (
        <p className="rounded-[12px] bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900">
          {L(why[0], why[1])} {layers.why === 'own-key-needed' && <button type="button" onClick={() => onOpen('/settings')} className="font-semibold underline">{L('Open Settings', 'افتح الإعدادات')}</button>}
        </p>
      )}
    </div>
  );
  const at = check.lines.findIndex((l) => l.id === open);
  if (at >= 0) {
    const whole = check.lines[at];
    const isRefs = whole.id === 'references';
    const tab = page === 'sources' ? 'sources' : 'references';
    const l = isRefs ? partOfLine(whole, tab) : whole;
    const body = isRefs ? tab : whole.id;
    const Icon = ICON[l.id];
    // Forward only: a page already passed is not opened again as if it were new. After the last one, back to the overview.
    const after = check.lines.slice(at + 1).find((x) => x.open);
    const tail = lineAfter[l.id];
    return (
      <section ref={top} data-check-page={l.id} className="scroll-mt-24 space-y-3">
        {/* A page with an address of its own goes back with the arrow at the top of the screen. */}
        {!onLine && (
          <button type="button" onClick={() => show5('')} className="btn-ghost inline-flex min-h-[44px] items-center gap-1 px-1 text-[14px] font-semibold">
            <ChevronLeft size={18} className="flip-rtl" aria-hidden="true" /> {L('Check my document', 'افحص مستندي')}
          </button>
        )}
        <div className="flex items-start gap-3 px-1">
          <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><Icon size={22} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[20px] font-bold leading-7">{L(l.en, l.ar)}</h2>
            <p className="text-[14px] leading-5" aria-live="polite"><b className={whole.fix ? 'text-red-700' : whole.open || whole.state !== 'done' ? 'text-amber-800' : 'text-emerald-700'}>{whole.open ? L(`${whole.open} left`, `بقي ${whole.open}`) : whole.state === 'done' ? L('Nothing left', 'لا شيء متبقٍّ') : L('Not finished.', 'لم يكتمل.')}</b> <span className="muted">{L(whole.noteEn, whole.noteAr)}</span></p>
          </div>
        </div>
        {isRefs && (
          <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-surface-wash p-1" role="tablist" aria-label={L('References check', 'فحص المراجع')}>
            {REF_PARTS.map(([id, en, ar]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} data-ref-part={id} onClick={() => show5(id)}
                className={`min-h-[48px] rounded-[11px] px-2 text-[13px] font-semibold leading-4 ${tab === id ? 'bg-card text-brand-800 shadow-card' : 'text-slate-600'}`}>{L(en, ar)} ({partOfLine(whole, id).open})</button>
            ))}
          </div>
        )}
        {lineExtra[body]}
        {l.id === 'language' && writingTools}
        {lineBody[body]
          ? <>{lineBody[body](l, on)}{restOf[body] && <Findings key={body} l={l} L={L} on={on} only={restOf[body]} />}</>
          : <Findings key={body} l={l} L={L} on={on} parts={l.id === 'language' ? parts : null} part={l.id === 'language' ? part : ''} onPart={setPart} />}
        {tail && (
          <details key={`tools:${l.id}`} id="line-tools" className="scroll-mt-24 rounded-[18px] border border-line bg-card px-3.5 py-2.5">
            <summary className="min-h-[36px] cursor-pointer text-[15px] font-semibold leading-9">{L(...TOOLS)}</summary>
            <div className="space-y-3 pb-2 pt-2">{tail}</div>
          </details>
        )}
        {after && (
          <button type="button" onClick={() => show5(startOf(after))} className="mod-solid flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
            {L(`Next: ${after.en} (${after.open})`, `التالي: ${after.ar} (${after.open})`)} <ArrowRight size={17} className="flip-rtl" aria-hidden="true" />
          </button>
        )}
        {!after && (
          <button type="button" data-back-to-check onClick={() => show5('')} className="btn-soft flex min-h-[52px] w-full items-center justify-center gap-2 px-4 text-[15px] font-semibold">
            {L('Back to all the checks', 'العودة إلى كل الفحوص')}
          </button>
        )}
      </section>
    );
  }
  return (
    <section ref={top} id="panel-readiness" className="scroll-mt-24 rounded-[20px] border border-line bg-card p-4 shadow-card" data-one-check={check.open}>
      <h2 className="text-[17px] font-bold leading-6">{L('Check my document', 'افحص مستندي')}</h2>
      <p className="text-[15px] font-semibold leading-6" data-check-count={check.open} aria-live="polite">{L(count.en, count.ar)}</p>
      {(check.running || pending.length > 0) && (
        <p className="muted flex items-start gap-1.5 text-[13px] leading-5">
          {!check.running && <TriangleAlert size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />}
          {check.running ? L('Still checking. The count can grow.', 'ما زال الفحص جاريًا. قد يزيد العدد.')
            : L(`Not finished: ${pending.map((l) => l.en.toLowerCase()).join(', ')}.`, `لم يكتمل: ${pending.map((l) => l.ar).join('، ')}.`)}
        </p>
      )}
      <div className="mt-3">
        {check.lines.map((l) => (
          <Line key={l.id} l={l} n={(record?.rows || NO_ROWS).filter((r) => r.line === l.id).length} L={L} onOpen={() => show5(startOf(l))} />
        ))}
      </div>
      {copy && <div className="mt-2 flex justify-end border-t border-line pt-2"><CopyButton text={checkText(check, name)} label={L('Copy the list', 'انسخ القائمة')} className="btn-ghost" /></div>}
    </section>
  );
}
