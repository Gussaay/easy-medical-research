import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Check, CheckCheck, ChevronDown, ChevronUp, Download, FileText, History, Italic, Loader2, Quote, Search, Sparkles, Subscript, Superscript, TableRowsSplit, Trash2, Underline, Undo2, X, XCircle } from 'lucide-react';
import { Sheet } from './ui.jsx';
import LayoutPages from './LayoutPages.jsx';
import { getOriginal, keepHere, onOriginal } from '../lib/originalfile.js';
import { isAppName } from '../lib/brand.js';
import { useStore } from '../lib/store.js';
import { accept, acceptExcept, changeCount, changed, docText, editPara, isHeading, paraDiff, reject, wordDiff } from '../lib/tracked.js';
import { needsOwnCheck } from '../lib/fullreview.js';
import { guardContext } from '../lib/suggestguard.js';
import { paperWords } from '../lib/manuscript.js';
import { getDoc, recoverTyping, saveDoc, undoLast, useDoc } from '../lib/manudoc.js';
import { keepTyping, typingInDoc } from '../lib/typing.js';
import { isTableRow, makeRow, rowCells, tableRuns } from '../lib/tables.js';
import { docFile } from '../lib/figurefiles.js';
import { findRanges, paintMatches, stepMatch } from '../lib/findtext.js';
import FigureBlock from './FigureBlock.jsx';
import { figuresKey, isFigure } from '../lib/figures.js';
import { saveToDevice } from '../lib/saveFile.js';
import { hasKey } from '../lib/ai.js';
import { BeforeAfter, lostTokens, safeParaphrase } from './SafeParaphrase.jsx';
import WritingHistory from './WritingHistory.jsx';
import { SyncNote } from './SyncStatus.jsx';
import { citationAlerts, countMatches, insertCitation, readiness, replaceAll, toSub, toSuper } from '../lib/editorTools.js';
import { crossPartChecks } from '../lib/paperBrief.js';
import { allIds, nodeTitle, outline, sectionKind } from '../lib/outline.js';

// What the page shows, as in Word's Review tab.
const VIEWS = [
  ['all', 'All markup', 'كل التعديلات'],
  ['simple', 'Simple markup', 'تعديلات مبسّطة'],
  ['final', 'No markup', 'بلا تعديلات'],
  ['original', 'Original', 'الأصل'],
];

// One colour per author, as Word does: the app's changes in teal, yours in red.
const tone = (by) => (isAppName(by || 'Easy Medical Research')
  ? { ins: 'text-brand-700 underline decoration-brand-700', del: 'text-brand-700 line-through decoration-brand-700', bar: 'bg-brand-600', name: 'text-brand-700' }
  : { ins: 'text-red-700 underline decoration-red-700', del: 'text-red-700 line-through decoration-red-700', bar: 'bg-red-600', name: 'text-red-700' });

const kindOf = (p) => (p.o === '' ? 'inserted' : p.t === '' ? 'deleted' : 'changed');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Text with the words being searched for marked. */
// Browsers that can paint matches themselves (src/lib/findtext.js) need no marks in the text.
const PAINTS = typeof CSS !== 'undefined' && Boolean(CSS.highlights) && typeof Highlight !== 'undefined';
function Marked({ text, q }) {
  if (!q || PAINTS) return text;
  const parts = String(text).split(new RegExp(`(${esc(q)})`, 'ig'));
  return parts.map((s, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-yellow-200 text-inherit">{s}</mark> : <Fragment key={i}>{s}</Fragment>));
}

/**
 * The paper laid out like a Word page, editable, with tracked changes. The
 * whole document always shows; every fix the app puts in and every edit typed
 * here is marked in place until it is accepted or rejected. Accept keeps the
 * new wording; Reject brings back the paper's own wording and removes only
 * what was added. Saved on the device and, when signed in, in the account.
 */
export default function ManuscriptEditor(props) {
  const { open, project } = props;
  // A phone that went off in the middle of a sentence: those words go in now, as a tracked change.
  useEffect(() => { try { recoverTyping(project.id); } catch { /* the paper as it was saved stands */ } }, [project.id]);
  // Nothing of the editor is made before it is first opened: every page with an "open" button paid for it.
  const [was, setWas] = useState(open);
  if (open && !was) setWas(true);
  return open || was ? <Editor {...props} /> : null;
}

function Editor({ open, onClose, project, focusId, L }) {
  const live = useDoc(project.id);
  // While it is closed it keeps the document it last showed, so a change made on the page costs it nothing.
  const held = useRef(live);
  if (open) held.current = live;
  const stored = held.current;
  const [account] = useStore('account', null);
  const doc = useMemo(() => stored || (open ? getDoc(project.id, project.manuscript?.name) : null), [stored, open, project.id, project.manuscript?.name]);
  const [view, setView] = useState('all');
  const [find, setFind] = useState('');
  const [hit, setHit] = useState(-1);
  const [hitCount, setHitCount] = useState(0);
  const ranges = useRef([]);
  const lastQ = useRef('');
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const [cellDraft, setCellDraft] = useState([]);
  const [picked, setPicked] = useState(null);
  // Words being typed are kept on the device with every key press, before Done.
  const typing = useRef(false);
  useEffect(() => {
    if (!editing) { if (typing.current) keepTyping(typingInDoc(project.id), undefined); typing.current = false; return; }
    const p = doc?.paras.find((x) => x.id === editing);
    if (!p) return;
    const base = p.t ?? p.o;
    const text = isTableRow(base) ? makeRow(cellDraft) : draft;
    typing.current = true;
    keepTyping(typingInDoc(project.id), text === base ? undefined : [{ id: p.id, base, text }]);
  }, [editing, draft, cellDraft]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reworded, setReworded] = useState(null);
  const [rewordBusy, setRewordBusy] = useState(false);
  const [rewordError, setRewordError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [heldNote, setHeldNote] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [replaceNote, setReplaceNote] = useState('');
  const [refPick, setRefPick] = useState(false);
  const box = useRef(null);
  // Where he last put the cursor in the paragraph; until he clicks, a citation goes at the end.
  const caret = useRef(null);
  const page = useRef(null);
  const refs = project.manuscript?.analysis?.references || [];
  // The uploaded Word file's own pages: undefined while looking, null when there is none to show.
  const [own, setOwn] = useState(undefined);
  const [plainView, setPlainView] = useState(false);
  const [zoom, setZoom] = useState('fit');
  const [at, setAt] = useState({});
  const [figures] = useStore(figuresKey(project.id), {});
  const pages = useRef(null);
  const again = useRef(null);
  const [addNote, setAddNote] = useState('');
  const fileName = project.manuscript?.name || '';
  const wordFile = /\.docx$/i.test(fileName);
  useEffect(() => {
    if (!open) return undefined;
    let on = true;
    const look = () => getOriginal(project.id, fileName).then((b) => { if (on) setOwn(b || null); }).catch(() => { if (on) setOwn(null); });
    setOwn(undefined);
    look();
    const off = onOriginal((id) => { if (id === project.id) look(); });
    return () => { on = false; off(); };
  }, [open, project.id, fileName]);
  const paged = Boolean(own) && !plainView;
  // Another device may hold the paper but not its file: adding the same file again brings its pages back.
  const addFile = async (file) => {
    if (!file) return;
    setAddNote('');
    const bytes = new Uint8Array(await file.arrayBuffer());
    await keepHere(project.id, fileName, bytes);
  };
  const noPages = () => { setOwn(null); setAddNote(L('That Word file does not match this paper, so its pages cannot be shown here.', 'ملف Word هذا لا يطابق هذه الورقة، فلا يمكن عرض صفحاته هنا.')); };
  const n = doc && open ? changeCount(doc) : 0;
  const q = find.trim();

  const save = (next, label = '') => saveDoc(project.id, next, { label });
  // Accept all never takes a change to the numbers (their order included) or one that brings in a
  // name: those stay for the author to accept one by one (review 1.0.55).
  const acceptAll = () => {
    const out = acceptExcept(doc, (p) => needsOwnCheck(p.o, p.t, guardContext(docText(doc), doc).abbrs));
    if (out.held < changeCount(doc)) save(out.doc, L('Accepted all', 'قبول الكل'));
    setPicked(null);
    setHeldNote(out.held ? L(`${out.held} ${out.held === 1 ? 'change that changes a number or adds a name was' : 'changes that change a number or add a name were'} left for you to accept or reject one by one.`,
      `تُرك ${out.held} تعديل يغيّر رقمًا أو يضيف اسمًا لتقبله أو ترفضه واحدًا واحدًا.`) : '');
  };

  const goTo = (id, flash = true) => {
    const el = (paged && pages.current?.el(id)) || page.current?.querySelector(`[data-id="${id}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (flash) el?.animate?.([{ backgroundColor: 'rgb(254 243 199)' }, { backgroundColor: 'rgba(254, 243, 199, 0)' }], { duration: 1400 });
  };

  useEffect(() => {
    if (!open || !focusId) return undefined;
    setPicked(focusId);
    const t = setTimeout(() => goTo(focusId), 150);
    return () => clearTimeout(t);
  }, [open, focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const changes = useMemo(() => (doc ? doc.paras.filter(changed).map((p) => p.id) : []), [doc]);
  // Every match on the page, painted, with "3 of 22" and next / previous.
  const showHit = (k, list = ranges.current) => {
    setHit(k);
    paintMatches(list, k);
    const el = list[k]?.startContainer?.parentElement;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (!(typeof CSS !== 'undefined' && CSS.highlights)) el.closest('[data-id]')?.animate?.([{ backgroundColor: 'rgb(254 243 199)' }, { backgroundColor: 'rgba(254, 243, 199, 0)' }], { duration: 1400 });
    }
  };
  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => {
      const list = findRanges(page.current, q);
      ranges.current = list;
      setHitCount(list.length);
      const fresh = q !== lastQ.current;
      lastQ.current = q;
      if (fresh && list.length) showHit(0, list);
      else { const k = hit < list.length ? hit : -1; setHit(k); paintMatches(list, k); }
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, doc, view, editing, paged]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => paintMatches([], -1), []);
  useEffect(() => { if (!open) { paintMatches([], -1); lastQ.current = ''; } }, [open]);

  const step = (dir) => {
    if (!changes.length) return;
    const k = changes.indexOf(picked);
    const next = changes[k < 0 ? (dir > 0 ? 0 : changes.length - 1) : (k + dir + changes.length) % changes.length];
    setPicked(next);
    if (view !== 'all') setView('all');
    setTimeout(() => goTo(next), 30);
  };
  const nextHit = (dir = 1) => {
    const k = stepMatch(hit, dir, ranges.current.length);
    if (k >= 0) showHit(k);
  };
  const decide = (fn, id) => {
    if (!id) return;
    const k = changes.indexOf(id);
    save(fn(doc, id), fn === accept ? L('Accepted', 'قُبل') : L('Rejected', 'رُفض'));
    // Move on to the next change, as Word does.
    const rest = changes.filter((x) => x !== id);
    setPicked(rest.length ? rest[Math.min(Math.max(k, 0), rest.length - 1)] : null);
  };

  const download = (clean) => {
    const doc = pages.current?.commit() || stored; // eslint-disable-line no-shadow
    const name = (project.manuscript?.name || project.name || 'paper').replace(/\.(pdf|docx|txt|md)$/i, '');
    docFile(project.id, doc || getDoc(project.id, project.manuscript?.name), { clean, title: name }).then((blob) => saveToDevice(blob, `${name} ${clean ? 'clean' : 'tracked changes'}.docx`));
  };

  const startEdit = (p) => { if (view === 'original') return; caret.current = null; setRefPick(false); setEditing(p.id); setDraft(p.t ?? p.o); setCellDraft(rowCells(p.t ?? p.o)); setReworded(null); setRewordError(''); setPicked(changed(p) ? p.id : null); };
  const finishEdit = (p, text = draft) => {
    if (text !== (p.t ?? p.o)) {
      // An AI rewording is marked as the app's change, so the record shows who wrote what.
      const meta = reworded
        ? { by: 'Easy Medical Research', why: draft === reworded.text ? L('Reworded, citations and numbers kept', 'أُعيدت صياغته مع حفظ الاستشهادات والأرقام') : L('Reworded, then edited by you', 'أُعيدت صياغته ثم عدّلته أنت') }
        : { by: account?.name || 'You', why: L('Your edit', 'تعديلك') };
      save(editPara(doc, p.id, text, meta), meta.why);
    }
    setEditing(null);
    setReworded(null);
  };
  const reword = async (p) => {
    setRewordBusy(true); setRewordError('');
    try {
      const out = await safeParaphrase(p.t ?? p.o, L);
      setReworded({ from: p.t ?? p.o, text: out.text });
      setDraft(out.text);
    } catch (e) { setRewordError(e.message || String(e)); } finally { setRewordBusy(false); }
  };

  // The same count as the paper's card: the words before the reference list.
  const words = doc && open ? paperWords(docText(doc)) : 0;
  // What still needs him before the Word file goes out (Docteris study, 23 Dec 2026).
  const across = useMemo(() => {
    if (!doc || !open) return 0;
    const byId = new Map(doc.paras.map((x) => [x.id, x]));
    const parts = outline(doc).filter((x) => !x.arabic && !/reference|bibliograph|appendi|content/i.test(x.title || ''))
      .map((x) => ({ name: x.title || '', kind: sectionKind(x.title || ''), text: allIds(x).map((id) => { const y = byId.get(id); return y ? (y.t ?? y.o) : ''; }).join('\n') }));
    return crossPartChecks(parts, { references: refs.length }).length;
  }, [doc, open, refs.length]);
  const ready = doc && open ? readiness(doc, { across }) : [];
  // The document's own parts, for the list beside the pages.
  const chapters = useMemo(() => {
    if (!paged || !doc) return [];
    const waiting = new Set(doc.paras.filter(changed).map((p) => p.id));
    const byId = new Map(doc.paras.map((p) => [p.id, p]));
    const tree = outline(doc);
    // The cover's own lines (university, title, names) are one entry.
    const out = [];
    tree.forEach((c) => {
      const ids = allIds(c);
      const last = out[out.length - 1];
      const count = ids.filter((id) => waiting.has(id)).length;
      if (c.kind === 'cover' && last?.cover) { last.waiting += count; return; }
      const first = ids.find((id) => (byId.get(id)?.t ?? byId.get(id)?.o));
      if (first) out.push({ key: c.key, cover: c.kind === 'cover', title: c.kind === 'cover' ? L('Cover page', 'صفحة الغلاف') : nodeTitle(c, tree), first, waiting: count });
    });
    // Chapters set in Word's own heading style, when the words alone show fewer ("الفصل الأول").
    const heads = (at.heads || []).filter((id) => byId.get(id)?.t ?? byId.get(id)?.o);
    if (heads.length <= out.filter((c) => !c.cover).length) return out;
    const marks = new Set(heads);
    const list = [{ key: 'front', title: L('Cover page', 'صفحة الغلاف'), first: doc.paras[0]?.id, waiting: 0, n: 0 }];
    doc.paras.forEach((p) => {
      if (marks.has(p.id)) list.push({ key: p.id, title: p.t ?? p.o, first: p.id, waiting: 0, n: 0 });
      const c = list[list.length - 1];
      c.n += 1;
      if (waiting.has(p.id)) c.waiting += 1;
    });
    return list.filter((c) => c.n);
  }, [paged, doc, at.heads?.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const underPage = paged && editing ? doc?.paras.find((p) => p.id === editing) : null;
  const footer = doc && (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-full rounded-[10px] bg-surface-wash px-2.5 py-1.5 text-[12px] leading-4" data-testid="editor-readiness">
        {ready.length && paged ? (
          <details>
            <summary className="cursor-pointer font-semibold">{L(`Before you download: ${ready.length} to look at`, `قبل التنزيل: ${ready.length} للمراجعة`)}</summary>
            <ul className="ms-4 list-disc">{ready.map((r) => <li key={r.key}>{L(r.en, r.ar)}</li>)}</ul>
          </details>
        ) : ready.length
          ? <><p className="font-semibold">{L('Before you download:', 'قبل التنزيل:')}</p><ul className="ms-4 list-disc">{ready.map((r) => <li key={r.key}>{L(r.en, r.ar)}</li>)}</ul></>
          : <p className="font-semibold text-emerald-700">{L('Nothing waits for you: no tracked changes, gaps or differences between the parts.', 'لا شيء ينتظرك: لا تعديلات متتبَّعة ولا فراغات ولا اختلافات بين الأجزاء.')}</p>}
      </div>
      <p className={`muted min-w-0 text-[12px] leading-4 ${paged ? 'w-full sm:w-auto sm:flex-1' : 'flex-1'}`}>
        {L(`${words.toLocaleString()} words without references · ${n} tracked ${n === 1 ? 'change' : 'changes'}`, `${words.toLocaleString()} كلمة بدون المراجع · ${n} تعديلات`)}
      </p>
      <SyncNote className={paged ? 'sm:w-auto' : 'w-full'} />
      <button type="button" onClick={() => download(false)} className="btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
        <Download size={16} aria-hidden="true" /> {L('Word with tracked changes', 'Word مع التعديلات المتتبَّعة')}
      </button>
      <button type="button" onClick={() => download(true)} className="btn-soft min-h-[44px] px-3 text-[14px]">
        <FileText size={16} aria-hidden="true" /> {L('Clean copy', 'نسخة نظيفة')}
      </button>
      <button type="button" onClick={() => setHistoryOpen(true)} className="btn-soft min-h-[44px] px-3 text-[14px]">
        <History size={16} aria-hidden="true" /> {L('Writing history', 'سجل الكتابة')}
      </button>
      {historyOpen && <WritingHistory open={historyOpen} onClose={() => setHistoryOpen(false)} project={project} L={L} />}
    </div>
  );

  const tool = 'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium hover:bg-slate-200/70 disabled:opacity-40 dark:hover:bg-slate-700';
  const current = picked && changes.includes(picked) ? picked : null;
  // Word's Home tab. Pressing a button must not take the cursor out of the paragraph.
  const hold = { onMouseDown: (e) => e.preventDefault(), 'data-keep-edit': '' };
  const mark = (Icon, tip, on, fn, off = !at.live) => (
    <button key={tip} type="button" {...hold} disabled={off} onClick={fn} title={tip} aria-label={tip} aria-pressed={Boolean(on)}
      className={`grid min-h-[36px] w-9 shrink-0 place-items-center rounded-[7px] hover:bg-slate-200/70 disabled:opacity-40 ${on && !off ? 'bg-slate-300/80' : ''}`}><Icon size={16} aria-hidden="true" /></button>
  );
  const bar = <span className="mx-1 h-6 w-px shrink-0 bg-slate-300" />;
  const inCell = at.target?.cell !== undefined;
  const writeBar = (
    <div className="mb-1 hidden flex-wrap items-center gap-0.5 border-b border-slate-300 pb-1 sm:flex" role="toolbar" aria-label={L('Writing tools', 'أدوات الكتابة')} data-testid="write-bar">
      {mark(Undo2, L('Undo the last step', 'تراجع عن آخر خطوة'), false, () => { pages.current?.commit(); try { undoLast(project.id); } catch { /* changed since: nothing to undo safely */ } }, false)}
      {bar}
      <select data-keep-edit="" aria-label={L('Paragraph style', 'نمط الفقرة')} disabled={!at.target || inCell} value={at.style ?? ''} onChange={(e) => pages.current?.look({ style: e.target.value === '' ? undefined : Number(e.target.value) })}
        className="min-h-[36px] rounded-[6px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800 disabled:opacity-40">
        <option value="">{L('As in your file', 'كما في ملفك')}</option>
        {[[0, L('Normal text', 'نص عادي')], [1, L('Heading 1', 'عنوان 1')], [2, L('Heading 2', 'عنوان 2')], [3, L('Heading 3', 'عنوان 3')]].filter(([k]) => at.styles?.[k]).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      {bar}
      {mark(Bold, L('Bold', 'غامق'), at.b, () => pages.current?.format('b'))}
      {mark(Italic, L('Italic', 'مائل'), at.i, () => pages.current?.format('i'))}
      {mark(Underline, L('Underline', 'تحته خط'), at.u, () => pages.current?.format('u'))}
      {mark(Superscript, L('Superscript', 'مرتفع'), false, () => pages.current?.format('v', 'sup'))}
      {mark(Subscript, L('Subscript', 'منخفض'), false, () => pages.current?.format('v', 'sub'))}
      {bar}
      {[['left', AlignLeft, L('Align left', 'محاذاة لليسار')], ['center', AlignCenter, L('Centre', 'توسيط')], ['right', AlignRight, L('Align right', 'محاذاة لليمين')], ['justify', AlignJustify, L('Justify', 'ضبط')]]
        .map(([k, Icon, tip]) => mark(Icon, tip, at.align === k, () => pages.current?.look({ align: k }), !at.target))}
      {bar}
      {mark(TableRowsSplit, L('Add a row under this one', 'أضف صفًا تحت هذا'), false, () => pages.current?.row('add'), !inCell)}
      {mark(Trash2, L('Delete this row', 'احذف هذا الصف'), false, () => pages.current?.row('delete'), !inCell)}
      {bar}
      {refs.length > 0 && (
        <span className="relative">
          <button type="button" {...hold} disabled={!at.live} onClick={() => setRefPick((v) => !v)} aria-expanded={refPick} className={tool}><Quote size={15} aria-hidden="true" /> {L('Insert reference', 'أدرج مرجعًا')}</button>
          {refPick && at.live && (
            <ul className="absolute start-0 z-30 mt-1 max-h-64 w-[min(420px,80vw)] overflow-auto rounded-[8px] border border-slate-300 bg-white p-1 text-slate-800 shadow-lg">
              {refs.map((r, i) => { const num = r.number || i + 1; return <li key={num}><button type="button" {...hold} onClick={() => { setRefPick(false); pages.current?.cite(num); }} className="w-full rounded-[6px] px-2 py-1 text-start text-[12px] leading-4 hover:bg-slate-100"><b>[{num}]</b> {String(r.raw || r.title || '').slice(0, 110)}</button></li>; })}
            </ul>
          )}
        </span>
      )}
      {hasKey() && !inCell && (
        <button type="button" {...hold} disabled={!at.target} className={tool} onClick={() => { const next = pages.current?.commit(); const p = next?.paras.find((x) => x.id === at.target?.id); if (p && !isHeading(p.t ?? p.o)) startEdit(p); }}><Sparkles size={15} aria-hidden="true" /> {L('Reword', 'أعد الصياغة')}</button>
      )}
      <span className="flex-1" />
      {at.pages > 0 && <span className="px-2 text-[12px] text-slate-500">{L(`${at.pages} pages`, `${at.pages} صفحات`)}</span>}
    </div>
  );
  const pane = view === 'all' && n > 0;

  const body = (p) => {
    const now = p.t ?? p.o;
    if (view === 'original') return <Marked text={p.o} q={q} />;
    if (view !== 'all' || !changed(p)) return <Marked text={now} q={q} />;
    const c = tone(p.by);
    return paraDiff(p).map(([op, text], i) => (
      op === '+' ? <ins key={i} className={c.ins}><Marked text={text} q={q} /></ins>
        : op === '-' ? <del key={i} className={c.del}><Marked text={text} q={q} /></del>
          : <span key={i}><Marked text={text} q={q} /></span>
    ));
  };

  const balloon = (p) => {
    const c = tone(p.by);
    const kind = kindOf(p);
    const label = kind === 'inserted' ? L('Inserted', 'إضافة') : kind === 'deleted' ? L('Deleted', 'حذف') : L('Replaced', 'استبدال');
    const rejectTip = kind === 'inserted' ? L('Remove the added text', 'احذف النص المضاف') : L('Bring back your original wording', 'أعد صياغتك الأصلية');
    return (
      <div onClick={() => setPicked(p.id)} role="presentation"
        className={`rounded-[6px] border bg-white px-2.5 py-2 text-[12px] leading-4 text-slate-800 shadow-sm ${current === p.id ? 'border-slate-500 ring-1 ring-slate-400' : 'border-slate-300'}`}>
        <p><span className={`font-semibold ${c.name}`}>{p.by || 'Easy Medical Research'}</span> <span className="text-slate-500">· {label}</span></p>
        {p.why && <p className="mt-0.5 line-clamp-2 text-slate-600">{p.why}</p>}
        <div className="mt-1.5 flex gap-1.5">
          <button type="button" onClick={(e) => { e.stopPropagation(); decide(accept, p.id); }} title={L('Keep the new wording', 'احتفظ بالصياغة الجديدة')}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-[6px] border border-slate-300 px-2 font-semibold hover:bg-slate-100"><Check size={13} aria-hidden="true" /> {L('Accept', 'اقبل')}</button>
          <button type="button" onClick={(e) => { e.stopPropagation(); decide(reject, p.id); }} title={rejectTip}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-[6px] border border-slate-300 px-2 font-semibold hover:bg-slate-100"><X size={13} aria-hidden="true" /> {L('Reject', 'ارفض')}</button>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          {kind === 'inserted' ? L('New text. Reject removes only what was added.', 'نص جديد. الرفض يحذف المضاف فقط.') : L('Reject brings back your original wording.', 'الرفض يعيد صياغتك الأصلية.')}
        </p>
      </div>
    );
  };

  // The boxes a row or a paragraph is edited in, on the plain view and under the page on a phone.
  const rowBox = (p) => (
    <>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(cellDraft.length, 1), 3)}, minmax(0, 1fr))` }}>
        {cellDraft.map((c, i) => (
          <input key={i} value={c} dir="auto" aria-label={L(`Cell ${i + 1}`, `الخلية ${i + 1}`)}
            onChange={(e) => setCellDraft((old) => old.map((x, k) => (k === i ? e.target.value : x)))}
            className="min-h-[38px] min-w-0 rounded-[4px] border border-sky-500 bg-white px-2 text-[14px] text-[#1b1b1b] outline-none" />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => finishEdit(p, makeRow(cellDraft))} className="btn-primary min-h-[38px] px-4 text-[14px]"><Check size={15} aria-hidden="true" /> {L('Done', 'تم')}</button>
        <button type="button" onClick={() => setEditing(null)} className="min-h-[38px] rounded-full px-3 text-[14px] text-slate-700 hover:bg-slate-100">{L('Cancel', 'إلغاء')}</button>
      </div>
    </>
  );
  const textBox = (p) => (
    <>
      <div className="flex flex-wrap items-center gap-1 text-[13px] text-slate-700" role="toolbar" aria-label={L('Text tools', 'أدوات النص')}>
        {[['sup', 'x²', L('Superscript the selected text', 'اجعل المحدد مرتفعًا'), toSuper], ['sub', 'x₂', L('Subscript the selected text', 'اجعل المحدد منخفضًا'), toSub]].map(([k, label, tip, fn]) => (
          <button key={k} type="button" title={tip} aria-label={tip} className="min-h-[32px] min-w-[36px] rounded-[6px] border border-slate-300 px-2 hover:bg-slate-100"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { const el = box.current; if (!el) return; const a = el.selectionStart; const b = el.selectionEnd; if (a === b) return; const next = draft.slice(0, a) + fn(draft.slice(a, b)) + draft.slice(b); setDraft(next); setTimeout(() => { el.focus(); el.setSelectionRange(a, b); }, 0); }}>{label}</button>
        ))}
        {refs.length > 0 && (
          <span className="relative">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setRefPick((v) => !v)} aria-expanded={refPick} className="min-h-[32px] rounded-[6px] border border-slate-300 px-2 hover:bg-slate-100">{L('Insert reference', 'أدرج مرجعًا')}</button>
            {refPick && (
              <ul className="absolute start-0 z-20 mt-1 max-h-64 w-[min(420px,80vw)] overflow-auto rounded-[8px] border border-slate-300 bg-white p-1 shadow-lg">
                {refs.map((r, i) => {
                  const num = r.number || i + 1;
                  return (
                    <li key={num}><button type="button" onMouseDown={(e) => e.preventDefault()} className="w-full rounded-[6px] px-2 py-1 text-start text-[12px] leading-4 hover:bg-slate-100"
                      onClick={() => { const el = box.current; const at = caret.current ?? draft.length; const out = insertCitation(draft, at, num); setDraft(out.text); caret.current = out.at; setRefPick(false); setTimeout(() => { el?.focus(); el?.setSelectionRange(out.at, out.at); }, 0); }}>
                      <b>[{num}]</b> {String(r.raw || r.title || '').slice(0, 110)}
                    </button></li>
                  );
                })}
              </ul>
            )}
          </span>
        )}
      </div>
      <textarea ref={box} autoFocus value={draft} onChange={(e) => { setDraft(e.target.value); caret.current = e.target.selectionEnd; }} onSelect={(e) => { if (e.target.selectionEnd > 0 || caret.current !== null) caret.current = e.target.selectionEnd; }} onClick={(e) => { caret.current = e.target.selectionEnd; }} dir="auto"
        rows={Math.min(14, Math.max(3, Math.ceil(draft.length / 80)))}
        className="w-full rounded-[4px] border border-sky-500 bg-white p-2 text-[15px] leading-[1.6] text-[#1b1b1b] outline-none" style={{ fontFamily: 'inherit' }} />
      {citationAlerts(draft, refs.length).map((a) => (
        <p key={a.kind} className="rounded-[6px] bg-amber-50 px-2 py-1 text-[12px] leading-4 text-amber-900" role="status" data-testid="citation-alert">{L(a.en, a.ar)}{a.quote ? ` "${a.quote.slice(0, 120)}"` : ''}</p>
      ))}
      {reworded && <BeforeAfter before={reworded.from} after={draft} L={L} />}
      {rewordError && <p className="text-[12px] leading-4 text-red-700">{rewordError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(reworded) && lostTokens(reworded.from, draft).length > 0} onClick={() => finishEdit(p)} className="btn-primary min-h-[38px] px-4 text-[14px] disabled:opacity-50"><Check size={15} aria-hidden="true" /> {L('Done', 'تم')}</button>
        <button type="button" onClick={() => { setEditing(null); setReworded(null); }} className="min-h-[38px] rounded-full px-3 text-[14px] text-slate-700 hover:bg-slate-100">{L('Cancel', 'إلغاء')}</button>
        {hasKey() && !isHeading(p.t ?? p.o) && (p.t ?? p.o).split(/\s+/).length > 6 && (
          <button type="button" disabled={rewordBusy} onClick={() => reword(p)} className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[14px] text-brand-800 hover:bg-brand-50">
            {rewordBusy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} {L('Reword it, keeping citations and numbers', 'أعد صياغتها مع حفظ الاستشهادات والأرقام')}
          </button>
        )}
      </div>
    </>
  );

  // A table: its rows are drawn as a real table; a row with a change shows the change across the row.
  const cellCls = 'border border-slate-400 px-2 py-1 align-top';
  const sameCells = (p) => p.o !== '' && p.t !== '' && isTableRow(p.o) && isTableRow(p.t) && rowCells(p.o).length === rowCells(p.t).length;
  const renderTable = (rows) => {
    const textOf = (p) => (view === 'original' ? p.o : (p.t ?? p.o)) || p.o;
    const cols = Math.max(...rows.map((p) => rowCells(textOf(p)).length));
    return (
      <div key={`t-${rows[0].id}`} className="my-4 overflow-x-auto">
        <table className="w-full border-collapse text-[14px] leading-5">
          <tbody>
            {rows.map((p, r) => {
              if (view === 'original' && p.o === '') return null;
              if ((view === 'final' || view === 'simple') && (p.t ?? p.o) === '') return null;
              const marked = changed(p) && (view === 'all' || view === 'simple');
              if (editing === p.id) {
                return (
                  <tr key={p.id} data-id={p.id}>
                    <td colSpan={cols} className={`${cellCls} bg-sky-50 p-2`}>
                      {rowBox(p)}
                    </td>
                  </tr>
                );
              }
              const cells = rowCells(textOf(p));
              const look = `cursor-text ${r === 0 ? 'font-semibold' : ''} ${current === p.id ? 'bg-sky-50' : 'hover:bg-slate-50'}`;
              return (
                <Fragment key={p.id}>
                <tr data-id={p.id} onClick={() => startEdit(p)} className={look} title={view === 'original' ? undefined : L('Click to edit', 'اضغط للتعديل')}>
                  {marked && sameCells(p) ? rowCells(p.o).map((before, i, all) => {
                    const after = rowCells(p.t)[i];
                    const c = tone(p.by);
                    return (
                      <td data-find="" key={i} colSpan={i === all.length - 1 ? cols - all.length + 1 : 1} className={cellCls} dir="auto">
                        {view === 'simple' ? <Marked text={after} q={q} /> : wordDiff(before, after).map(([op, text], k) => (
                          op === '+' ? <ins key={k} className={c.ins}><Marked text={text} q={q} /></ins>
                            : op === '-' ? <del key={k} className={c.del}><Marked text={text} q={q} /></del>
                              : <span key={k}><Marked text={text} q={q} /></span>
                        ))}
                      </td>
                    );
                  }) : marked ? (
                    <td data-find="" colSpan={cols} className={cellCls} dir="auto"><div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{body(p)}</div></td>
                  ) : cells.map((c, i) => (
                    <td data-find="" key={i} colSpan={i === cells.length - 1 ? cols - cells.length + 1 : 1} className={cellCls} dir="auto"><Marked text={c} q={q} /></td>
                  ))}
                </tr>
                {marked && view === 'all' && (
                  <tr><td colSpan={cols} className="border-x border-slate-400 px-2 py-2 font-normal"><div className="max-w-[260px]">{balloon(p)}</div></td></tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <Sheet open={open} onClose={() => { pages.current?.commit(); onClose(); }} size={paged ? 'wide' : 'full'} title={L('Your document', 'مستندك')} footer={footer}>
      {!doc ? (
        <p className="text-[14px]">{L('Upload the paper again to edit it here. The text was not kept on this device.', 'ارفع الورقة مرة أخرى لتعدّلها هنا. لم يُحفظ النص على هذا الجهاز.')}</p>
      ) : (
        <div className="-mx-4 -mb-6 -mt-4 min-h-full [overflow-x:clip] bg-[#e9ebee] dark:bg-slate-900">
          {/* The Review ribbon */}
          <div className="sticky -top-4 z-10 border-b border-slate-300 bg-[#f3f3f3] px-2 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
            {paged && view !== 'original' && writeBar}
            <div className="mb-1 flex items-center gap-2 sm:hidden">
              <span className="min-w-0 flex-1 truncate px-1.5 text-[12px] text-slate-500">{L('Saved as you go', 'يُحفظ أولًا بأول')}</span>
              <button type="button" data-close-editor onClick={() => { pages.current?.commit(); onClose(); }} className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-brand-800 px-4 text-[14px] font-semibold text-white"><Check size={16} aria-hidden="true" /> {L('Done, close', 'تم، أغلق')}</button>
            </div>
            <div className={`flex items-center gap-1 ${paged ? 'overflow-x-auto sm:flex-wrap' : 'flex-wrap'}`}>
              <span className="shrink-0 px-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{L('Review', 'مراجعة')}</span>
              <span className="mx-1 h-6 w-px shrink-0 bg-slate-300" />
              <button type="button" className={tool} disabled={!n} onClick={() => step(-1)}><ChevronUp size={16} aria-hidden="true" /> {L('Previous change', 'التعديل السابق')}</button>
              <button type="button" className={tool} disabled={!n} onClick={() => step(1)}><ChevronDown size={16} aria-hidden="true" /> {L('Next change', 'التعديل التالي')}</button>
              <span className="mx-1 h-6 w-px shrink-0 bg-slate-300" />
              <button type="button" className={tool} disabled={!current} onClick={() => decide(accept, current)}><Check size={16} className="text-emerald-700" aria-hidden="true" /> {L('Accept', 'اقبل')}</button>
              <button type="button" className={tool} disabled={!current} onClick={() => decide(reject, current)}><X size={16} className="text-red-700" aria-hidden="true" /> {L('Reject', 'ارفض')}</button>
              <button type="button" className={tool} disabled={!n} onClick={acceptAll}><CheckCheck size={16} className="text-emerald-700" aria-hidden="true" /> {L('Accept all', 'اقبل الكل')}</button>
              <button type="button" className={tool} disabled={!n} onClick={() => { save(reject(doc), L('Rejected all', 'رفض الكل')); setPicked(null); }}><XCircle size={16} className="text-red-700" aria-hidden="true" /> {L('Reject all', 'ارفض الكل')}</button>
              <span className="mx-1 h-6 w-px shrink-0 bg-slate-300" />
              <label className="inline-flex shrink-0 items-center gap-1.5 text-[13px]">
                <span className="sr-only">{L('Show', 'اعرض')}</span>
                <select value={view} onChange={(e) => setView(e.target.value)} className="min-h-[36px] rounded-[6px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800">
                  {VIEWS.map(([v, en, ar]) => <option key={v} value={v}>{L(en, ar)}</option>)}
                </select>
              </label>
              <span className="mx-1 h-6 w-px shrink-0 bg-slate-300" />
              <label className="relative shrink-0">
                <Search size={14} className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input value={find} onChange={(e) => { setFind(e.target.value); setHit(-1); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nextHit(e.shiftKey ? -1 : 1); } }}
                  placeholder={L('Find', 'بحث')} dir="auto" aria-label={L('Find in the paper', 'ابحث في الورقة')} className="min-h-[36px] w-40 rounded-[6px] border border-slate-300 bg-white pe-2 ps-7 text-[13px] text-slate-800" />
              </label>
              {/* Find has its own labelled Previous match / Next match, apart from the change buttons (review 1.0.55). */}
              {q && (
                <span className="inline-flex shrink-0 items-center gap-0.5">
                  <span className="min-w-[64px] px-1 text-center text-[12px] text-slate-600" aria-live="polite">{hitCount ? L(`${hit < 0 ? 0 : hit + 1} of ${hitCount}`, `${hit < 0 ? 0 : hit + 1} من ${hitCount}`) : L('No matches', 'لا نتائج')}</span>
                  <button type="button" className={tool} disabled={!hitCount} onClick={() => nextHit(-1)} aria-label={L('Previous match', 'النتيجة السابقة')} title={L('Previous match (Shift+Enter)', 'النتيجة السابقة')}><ChevronUp size={16} aria-hidden="true" /> {L('Previous match', 'السابقة')}</button>
                  <button type="button" className={tool} disabled={!hitCount} onClick={() => nextHit(1)} aria-label={L('Next match', 'النتيجة التالية')} title={L('Next match (Enter)', 'النتيجة التالية')}><ChevronDown size={16} aria-hidden="true" /> {L('Next match', 'التالية')}</button>
                </span>
              )}
              {q && view !== 'original' && (
                <span className="inline-flex shrink-0 items-center gap-1">
                  <input value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder={L('Replace with', 'استبدل بـ')} dir="auto" aria-label={L('Replace with', 'استبدل بـ')}
                    className="min-h-[36px] w-32 rounded-[6px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800" />
                  <button type="button" className={tool} disabled={!countMatches(doc, q) || replaceWith === q} data-testid="replace-all"
                    onClick={() => {
                      const out = replaceAll(doc, q, replaceWith, { by: account?.name || 'You', why: L(`Replaced "${q}" with "${replaceWith}"`, `استُبدل "${q}" بـ"${replaceWith}"`) });
                      if (out.count) save(out.doc, L('Replaced', 'استبدال'));
                      setReplaceNote(L(`${out.count} replaced in ${out.paras} ${out.paras === 1 ? 'paragraph' : 'paragraphs'}, as tracked changes.`, `استُبدل ${out.count} في ${out.paras} فقرات كتعديلات متتبَّعة.`));
                    }}>{L('Replace all', 'استبدل الكل')}</button>
                </span>
              )}
              <span className="flex-1" />
              {own && (
                <select value={paged ? String(zoom) : 'plain'} aria-label={L('Page size on screen', 'حجم الصفحة على الشاشة')} className="min-h-[36px] rounded-[6px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800"
                  onChange={(e) => { const v = e.target.value; pages.current?.commit(); setPicked(null); setEditing(null); setPlainView(v === 'plain'); if (v !== 'plain') setZoom(v === 'fit' ? 'fit' : Number(v)); }}>
                  <option value="fit">{L('Fit width', 'ملء العرض')}</option>
                  {[0.75, 1, 1.25, 1.5].map((z) => <option key={z} value={z}>{z * 100}%</option>)}
                  <option value="plain">{L('Plain text view', 'عرض النص فقط')}</option>
                </select>
              )}
              <span className="shrink-0 px-2 text-[12px] text-slate-500">{n ? L(`${n} ${n === 1 ? 'change' : 'changes'}`, `${n} تعديلات`) : L('No changes', 'لا تعديلات')}</span>
            </div>
            {replaceNote && <p className="mt-1 rounded-[6px] bg-brand-50 px-2 py-1 text-[12px] leading-4 text-brand-900" role="status">{replaceNote}</p>}
            {heldNote && n > 0 && <p className="mt-1 rounded-[6px] bg-amber-50 px-2 py-1 text-[12px] leading-4 text-amber-900" role="status">{heldNote}</p>}
          </div>

          {paged && (
            <div ref={page} className="flex items-start gap-4 px-1 py-3 sm:px-4">
              <nav aria-label={L('Chapters', 'الفصول')} className="sticky top-[110px] hidden max-h-[60vh] w-[200px] shrink-0 overflow-auto rounded-[10px] bg-white p-2 text-[13px] leading-5 text-slate-800 lg:block">
                <p className="px-2 pb-1 font-semibold">{L('Chapters', 'الفصول')}</p>
                {chapters.map((c) => (
                  <button key={c.key} type="button" onClick={() => goTo(c.first)} className="flex w-full items-start gap-2 rounded-[8px] px-2 py-1.5 text-start hover:bg-slate-100">
                    <span className="min-w-0 flex-1" dir="auto">{c.title}</span>
                    {c.waiting > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900" title={L('Changes waiting for you', 'تعديلات تنتظرك')}>{c.waiting}</span>}
                  </button>
                ))}
              </nav>
              <LayoutPages ref={pages} bytes={own} doc={doc} view={view} figures={figures || {}} zoom={zoom} author={account?.name} L={L}
                onSave={save} onTyping={(list) => keepTyping(typingInDoc(project.id), list?.length ? list : undefined)} onPick={setPicked} onState={setAt} onFail={noPages}
                onOpen={(id) => { const p = doc.paras.find((x) => x.id === id); if (p) { startEdit(p); if (changed(p)) setPicked(id); } }} />
              {n > 0 && view === 'all' && (
                <aside aria-label={L('Changes', 'التعديلات')} className="sticky top-[110px] hidden max-h-[62vh] w-[250px] shrink-0 space-y-2 overflow-auto xl:block">
                  {doc.paras.filter(changed).map((p) => (
                    <div key={p.id} role="presentation" onClick={() => goTo(p.id)} className="cursor-pointer">{balloon(p)}</div>
                  ))}
                </aside>
              )}
            </div>
          )}
          {paged && underPage && (
            <div className="sticky -bottom-6 z-20 mx-auto max-h-[60vh] max-w-[720px] overflow-auto rounded-t-[14px] border border-slate-300 bg-white p-3 text-[#1b1b1b] shadow-[0_-4px_16px_rgba(0,0,0,.18)]" data-testid="under-page">
              {isFigure(underPage.t || underPage.o) ? <><FigureBlock p={underPage} doc={doc} project={project} view={view} L={L} onSave={save} /><button type="button" onClick={() => setEditing(null)} className="btn-soft mt-2 min-h-[40px] px-4 text-[14px]">{L('Close', 'إغلاق')}</button></>
                : isTableRow(underPage.t || underPage.o) ? rowBox(underPage) : <div className="space-y-2">{textBox(underPage)}</div>}
            </div>
          )}
          {paged && !underPage && current && view === 'all' && <div className="sticky bottom-0 z-10 mx-auto max-w-[420px] p-2 xl:hidden">{balloon(doc.paras.find((p) => p.id === current))}</div>}
          {own === undefined && wordFile && <p className="flex items-center justify-center gap-2 py-10 text-[14px] text-slate-600"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Opening your pages…', 'أفتح صفحاتك…')}</p>}
          {own === null && (wordFile || addNote) && (
            <div className="mx-auto mt-4 max-w-[816px] rounded-[10px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900" data-testid="no-pages">
              {addNote && <p className="font-semibold">{addNote}</p>}
              <p>{L('Your Word file is not on this device, so the plain text shows, and a download would not keep your cover page, fonts and tables. Add the same file again to bring them back. Your edits stay.', 'ملف Word الخاص بك ليس على هذا الجهاز، فيظهر النص فقط، ولن يحفظ التنزيل صفحة الغلاف والخطوط والجداول. أضف الملف نفسه مرة أخرى لاستعادتها. تعديلاتك محفوظة.')}</p>
              <input ref={again} type="file" accept=".docx" className="hidden" onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" onClick={() => again.current?.click()} className="btn-soft mt-1.5 min-h-[40px] px-4 text-[13px]">{L('Add my Word file', 'أضف ملف Word')}</button>
            </div>
          )}

          {/* The page, with the markup pane on the side on wide screens */}
          {!paged && (own !== undefined || !wordFile) && <div className="px-2 py-4 sm:px-6 sm:py-8">
            <div ref={page} className={`mx-auto flex bg-white text-[#1b1b1b] shadow-[0_1px_4px_rgba(0,0,0,.18)] ${pane ? 'max-w-[816px] lg:max-w-[1040px]' : 'max-w-[816px]'}`}
              style={{ fontFamily: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif" }}>
              <div className="min-w-0 flex-1 px-5 py-8 sm:px-[72px] sm:py-[72px]">
                {tableRuns(doc.paras, (p) => (view === 'original' ? p.o : (p.t ?? p.o)) || p.o).map((run) => (run.table ? renderTable(run.items) : run.items.map((p) => {
                  if (view === 'original' && p.o === '') return null;
                  if ((view === 'final' || view === 'simple') && (p.t ?? p.o) === '') return null;
                  const now = view === 'original' ? p.o : (p.t ?? p.o);
                  // A figure or chart: drawn in place, with its own tools.
                  if (isFigure(now || p.o)) return <FigureBlock key={p.id} p={p} doc={doc} project={project} view={view} L={L} onSave={save} />;
                  const heading = isHeading(now || p.o);
                  const marked = changed(p) && (view === 'all' || view === 'simple');
                  if (editing === p.id) {
                    return (
                      <div key={p.id} data-id={p.id} className="my-2 space-y-2">
                        {textBox(p)}
                      </div>
                    );
                  }
                  return (
                    <div key={p.id} data-id={p.id} className="relative rounded-[2px] lg:flex">
                      {marked && <span aria-hidden="true" className={`absolute bottom-1 top-1 w-[2px] -start-3 sm:-start-9 ${view === 'simple' ? 'bg-red-600' : tone(p.by).bar}`} />}
                      <div data-find="" onClick={() => startEdit(p)} role="presentation" dir="auto" title={view === 'original' ? undefined : L('Click to edit', 'اضغط للتعديل')}
                        className={`min-w-0 flex-1 cursor-text whitespace-pre-wrap [overflow-wrap:anywhere] ${heading ? 'mb-2 mt-5 text-[17px] font-bold' : 'mb-3 text-justify text-[15px] leading-[1.6]'} ${current === p.id ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>
                        {body(p)}
                        {!now && !p.o && <span className="text-slate-400">…</span>}
                      </div>
                      {marked && view === 'all' && (
                        <>
                          {/* Wide screens: a balloon in the side pane, level with its paragraph. */}
                          <div className="hidden w-[232px] shrink-0 lg:-me-[316px] lg:ms-[84px] lg:block">{balloon(p)}</div>
                          <div className="mb-3 lg:hidden">{balloon(p)}</div>
                        </>
                      )}
                    </div>
                  );
                })))}
              </div>
              {pane && <div className="hidden w-[256px] shrink-0 border-s border-slate-200 bg-[#f4f4f4] lg:block" aria-hidden="true" />}
            </div>
            <p className="pt-3 text-center text-[12px] text-slate-500">{L('Click any paragraph to edit it. Your edits are tracked too.', 'اضغط على أي فقرة لتعديلها. تعديلاتك تُتتبَّع أيضًا.')}</p>
          </div>}
        </div>
      )}
    </Sheet>
  );
}
