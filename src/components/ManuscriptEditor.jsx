import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, ChevronDown, ChevronUp, Download, Eye, EyeOff, FileText, History, List, Loader2, Quote, Search, Sparkles, Type, Undo2, X, XCircle } from 'lucide-react';
import { Sheet } from './ui.jsx';
import LayoutPages from './LayoutPages.jsx';
import FlowPage from './FlowPage.jsx';
import FormatPanel from './FormatPanel.jsx';
import FrontPage from './FrontPage.jsx';
import { getOriginal, keepHere, onOriginal } from '../lib/originalfile.js';
import { isAppName } from '../lib/brand.js';
import { getStore, useStore } from '../lib/store.js';
import { accept, changeCount, changed, docText, editPara, isHeading, reject } from '../lib/tracked.js';
import { paperWords, splitSections } from '../lib/manuscript.js';
import { documentCiteStyle, existingReferenceMarker } from '../lib/cite.js';
import { parseReferenceList } from '../lib/thesisWriting.js';
import { getDoc, getEntry, recoverTyping, repairArabic, saveDoc, textKey, undoById, undoLast, useDoc } from '../lib/manudoc.js';
import { keepTyping, typingInDoc } from '../lib/typing.js';
import { isTableRow } from '../lib/tables.js';
import { docFile } from '../lib/figurefiles.js';
import { findRanges, paintMatches, stepMatch } from '../lib/findtext.js';
import { figuresKey } from '../lib/figures.js';
import { exportDocument } from '../lib/saveFile.js';
import DownloadActivity from './DownloadActivity.jsx';
import { ManuscriptReviewLinks } from './review/ReviewLinks.jsx';
import { hasKey } from '../lib/ai.js';
import { BeforeAfter, lostTokens, safeParaphrase } from './SafeParaphrase.jsx';
import WritingHistory from './WritingHistory.jsx';
import { SyncNote } from './SyncStatus.jsx';
import { citationAlerts, countMatches, readiness, replaceAll } from '../lib/editorTools.js';
import { crossPartChecks } from '../lib/paperBrief.js';
import { allIds, nodeTitle, outline, sectionKind } from '../lib/outline.js';
import { frontIds } from '../lib/front.js';
import { cleanLook } from '../lib/doclook.js';
import { readVersionText } from '../lib/versionComparison.js';
import { intakeScope, checkIntakeScope } from '../lib/manuscriptIntake.js';

// One colour per author, as Word does: the app's changes in teal, yours in red.
const tone = (by) => (isAppName(by || 'Easy Medical Research')
  ? { ins: 'text-brand-700 underline decoration-brand-700', del: 'text-brand-700 line-through decoration-brand-700', bar: 'bg-brand-600', name: 'text-brand-700' }
  : { ins: 'text-red-700 underline decoration-red-700', del: 'text-red-700 line-through decoration-red-700', bar: 'bg-red-600', name: 'text-red-700' });

const kindOf = (p) => (p.o === '' ? 'inserted' : p.t === '' ? 'deleted' : 'changed');

/** A phone's width: the document flows to the screen there instead of showing a whole A4 page made small. */
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 639px)');
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/**
 * The paper as a page that is typed on directly, as in Word, with tracked changes. Every fix the
 * app puts in and every edit typed here is marked in place until it is accepted or rejected. Accept keeps the
 * new wording; Reject brings back the paper's own wording and removes only
 * what was added. Saved on the device and, when signed in, in the account.
 */
export default function ManuscriptEditor(props) {
  const { open, project } = props;
  // A phone that went off in the middle of a sentence: those words go in now, as a tracked change.
  useEffect(() => { try { recoverTyping(project.id); } catch { /* the paper as it was saved stands */ } }, [project.id]);
  // Read from a PDF before its Arabic was repaired on the way in: put right once, when it is opened.
  useEffect(() => { if (open) try { repairArabic(project.id, project.manuscript?.name); } catch { /* as it was */ } }, [open, project.id]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // Changes shown in the text, or the text as it will read once they are accepted.
  const [view, setView] = useState('all');
  const narrow = useNarrow();
  const [panel, setPanel] = useState(''); // 'chapters' | 'find' | 'format'
  const [out, setOut] = useState(false); // the download pop-up
  const [exportError, setExportError] = useState('');
  const [exportStatus, setExportStatus] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [allowRebuild, setAllowRebuild] = useState(false);
  const [showFront, setShowFront] = useState(false);
  const [note, setNote] = useState(null); // { text, step }
  const [find, setFind] = useState('');
  const [hit, setHit] = useState(-1);
  const [hitCount, setHitCount] = useState(0);
  const ranges = useRef([]);
  const lastQ = useRef('');
  const [editing, setEditing] = useState(null); // the paragraph being reworded
  const [draft, setDraft] = useState('');
  const [picked, setPicked] = useState(null);
  const [reworded, setReworded] = useState(null);
  const [rewordBusy, setRewordBusy] = useState(false);
  const [rewordError, setRewordError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [replaceWith, setReplaceWith] = useState('');
  const [refPick, setRefPick] = useState(false);
  const page = useRef(null);
  const refs = doc ? parseReferenceList(splitSections(docText(doc)).references || '') : project.manuscript?.analysis?.references || [];
  const citationStyle = documentCiteStyle(doc ? docText(doc) : '', refs);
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
  const paged = Boolean(own) && !plainView && !narrow;
  // Another device may hold the paper but not its file: adding the same file again brings its pages back.
  const addFile = async (file) => {
    if (!file) return;
    setAddNote('');
    try {
      const scope = intakeScope(project.id);
      if (!/\.docx$/i.test(file.name || '')) throw new Error(L('Choose the original DOCX file.','اختر ملف DOCX الأصلي.'));
      const text = await readVersionText(file);
      const baseline = getStore(textKey(project.id), '');
      if (!baseline || text.trim() !== baseline.trim()) throw new Error(L('That file is not the original uploaded document. Use Versions to compare a revision instead. Your manuscript is unchanged.', 'هذا ليس الملف الأصلي المرفوع. استخدم النسخ لمقارنة نسخة معدّلة. لم تتغير المخطوطة.'));
      const bytes = new Uint8Array(await file.arrayBuffer());
      checkIntakeScope(scope);
      await keepHere(project.id, fileName, bytes);
      setExportError(''); setAllowRebuild(false);
    } catch (e) { setAddNote(e.message || String(e)); }
  };
  const noPages = () => { setOwn(null); setAddNote(L('That Word file does not match this paper, so its pages cannot be shown here.', 'ملف Word هذا لا يطابق هذه الورقة، فلا يمكن عرض صفحاته هنا.')); };
  const n = doc && open ? changeCount(doc) : 0;
  const q = find.trim();

  const save = (next, label = '') => saveDoc(project.id, next, { label });
  const settle = () => pages.current?.commit() || doc;
  // Accept all and Reject all take every change, and one tap brings them back.
  const all = (fn, label, words) => {
    const now = settle();
    const count = changeCount(now);
    if (!count) return;
    const step = save(fn(now), label);
    setPicked(null);
    setNote({ text: words(count), step: step?.id });
  };
  const acceptAll = () => all(accept, L('Accepted all', 'قبول الكل'), (k) => L(`${k} ${k === 1 ? 'change' : 'changes'} accepted.`, `قُبل ${k} من التعديلات.`));
  const rejectAll = () => all(reject, L('Rejected all', 'رفض الكل'), (k) => L(`${k} ${k === 1 ? 'change' : 'changes'} rejected. Your wording is back.`, `رُفض ${k} من التعديلات وعادت صياغتك.`));
  const undo = (id) => {
    settle();
    try { if (id) undoById(project.id, id); else undoLast(project.id); } catch { /* changed since: nothing to undo safely */ }
    setNote(null);
  };
  const setLook = (change) => { const d = settle(); save({ ...d, look: cleanLook({ ...(d.look || {}), ...change }), at: Date.now() }, L('Formatting', 'تنسيق')); };

  // The first page and the acknowledgement have their own place (the download pop-up), so the page starts with the paper itself.
  const front = useMemo(() => { if (!doc || !open) return new Set(); const f = frontIds(doc); return new Set([...f.cover, ...f.ack]); }, [doc, open]);
  const hidden = useMemo(() => (showFront ? new Set() : front), [showFront, [...front].join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (id, flash = true) => {
    if (!paged && hidden.has(id)) { setShowFront(true); setTimeout(() => goTo(id, flash), 80); return; }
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

  const changes = useMemo(() => (doc ? doc.paras.filter((p) => changed(p) && (paged || !hidden.has(p.id))).map((p) => p.id) : []), [doc, paged, hidden]);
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
  }, [open, q, doc, view, paged]); // eslint-disable-line react-hooks/exhaustive-deps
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
    save(fn(settle(), id), fn === accept ? L('Accepted', 'قُبل') : L('Rejected', 'رُفض'));
    // Move on to the next change, as Word does.
    const rest = changes.filter((x) => x !== id);
    setPicked(rest.length ? rest[Math.min(Math.max(k, 0), rest.length - 1)] : null);
  };

  const download = async (clean, reconstruct = false) => {
    setExportBusy(true); setExportError(''); setExportStatus('');
    try {
      const current = settle() || getDoc(project.id, project.manuscript?.name);
      const name = (project.manuscript?.name || project.name || 'paper').replace(/\.(pdf|docx|txt|md)$/i, '').replace(/[\\/:*?"<>|]/g, '_');
      const scope = intakeScope(project.id);
      setExportStatus(await exportDocument(`${name} ${clean ? 'clean' : 'tracked changes'}${reconstruct ? ' (rebuilt)' : ''}.docx`, async () => {
        checkIntakeScope(scope);
        const blob = await docFile(project.id, current, { clean, title: name, requireOriginal: wordFile && !reconstruct, reconstruct });
        checkIntakeScope(scope);
        return blob;
      }, { projectId: project.id, artifact: clean ? 'manuscript' : 'manuscript tracked changes', version: String(current.at || scope.uploadedAt || ''), retain: true }));
    } catch (e) {
      setExportError(e.message || String(e));
      if (wordFile && !reconstruct) setAllowRebuild(true);
    } finally { setExportBusy(false); }
  };

  // An AI rewording of the paragraph the cursor is in, shown beside the wording it replaces.
  const reword = async () => {
    const id = pages.current?.target?.() || at.target?.id;
    const p = settle()?.paras.find((x) => x.id === id);
    const now = p && (p.t ?? p.o);
    if (!p || isHeading(now) || isTableRow(now) || now.split(/\s+/).length < 7) { setNote({ text: L('Put the cursor in a paragraph first.', 'ضع المؤشر داخل فقرة أولًا.') }); return; }
    setEditing(p.id); setReworded(null); setDraft(''); setRewordBusy(true); setRewordError('');
    try { const res = await safeParaphrase(now, L); setReworded({ from: now, text: res.text }); setDraft(res.text); } catch (e) { setRewordError(e.message || String(e)); } finally { setRewordBusy(false); }
  };
  const takeReword = () => {
    const now = getDoc(project.id, project.manuscript?.name);
    const p = now?.paras.find((x) => x.id === editing);
    if (!p || (p.t ?? p.o) !== reworded?.from) {
      setRewordError(L('This paragraph changed while the suggestion was prepared. Close it and ask for a new suggestion so no later edit is overwritten.', 'تغيرت الفقرة أثناء إعداد الاقتراح. أغلقه واطلب اقتراحاً جديداً حتى لا يُستبدل تعديل أحدث.'));
      return;
    }
    if (draft.trim()) {
      const why = draft === reworded.text ? L('Reworded, citations and numbers kept', 'أُعيدت صياغته مع حفظ الاستشهادات والأرقام') : L('Reworded, then edited by you', 'أُعيدت صياغته ثم عدّلته أنت');
      save(editPara(now, p.id, draft, { by: 'Easy Medical Research', why }), why);
    }
    setEditing(null); setReworded(null);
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
    if (!doc || !open) return [];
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
      if (!paged && first && hidden.has(first)) return;
      if (first) out.push({ key: c.key, cover: c.kind === 'cover', title: c.kind === 'cover' ? L('Cover page', 'صفحة الغلاف') : nodeTitle(c, tree), first, waiting: count, parts: c.children.map((x) => ({ key: x.key, title: x.title, first: x.ids[0] })).filter((x) => x.title && x.first) });
    });
    if (!paged) return out;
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
  }, [paged, doc, open, hidden, at.heads?.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const tool = 'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium hover:bg-slate-200/70 disabled:opacity-40 dark:hover:bg-slate-700';
  const current = picked && changes.includes(picked) ? picked : null;
  const hold = { onMouseDown: (e) => e.preventDefault(), 'data-keep-edit': '' };
  const close = () => { settle(); onClose(); };
  const icon = (key, Icon, label) => (
    <button type="button" {...hold} aria-expanded={panel === key} aria-label={label} title={label} onClick={() => { settle(); setPanel(panel === key ? '' : key); if (key === 'find' && panel === 'find') setFind(''); }}
      className={`${tool} ${panel === key ? 'bg-slate-300/80 dark:bg-slate-600' : ''}`}><Icon size={18} aria-hidden="true" /> <span className="max-[430px]:sr-only">{label}</span></button>
  );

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

  const chapterList = (
    <ul className="text-[14px] leading-5">
      {chapters.map((c) => (
        <li key={c.key}>
          <button type="button" onClick={() => { setPanel(''); goTo(c.first); }} className="flex min-h-[40px] w-full items-center gap-2 rounded-[8px] px-2 py-1 text-start font-semibold hover:bg-slate-100">
            <span className="min-w-0 flex-1" dir="auto">{c.title}</span>
            {c.waiting > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900" title={L('Changes waiting for you', 'تعديلات تنتظرك')}>{c.waiting}</span>}
          </button>
          {(c.parts || []).map((x) => <button key={x.key} type="button" onClick={() => { setPanel(''); goTo(x.first); }} dir="auto" className="block min-h-[34px] w-full rounded-[8px] px-2 py-1 ps-6 text-start text-[13px] hover:bg-slate-100">{x.title}</button>)}
        </li>
      ))}
      {!chapters.length && <li className="p-2 text-slate-600">{L('No headings were found.', 'لم توجد عناوين.')}</li>}
    </ul>
  );
  const pagesSame = {
    onSave: save, onTyping: (list) => keepTyping(typingInDoc(project.id), list?.length ? list : undefined), onPick: setPicked, onState: setAt,
  };

  return (
    <Sheet open={open} onClose={close} size={paged ? 'wide' : 'full'} title={L('Your document', 'مستندك')}
      note={doc && <span className="ms-1 inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-emerald-700" title={L('Every change is saved as you make it', 'كل تعديل يُحفظ فور كتابته')}><Check size={13} aria-hidden="true" /> {L('Saved', 'محفوظ')}</span>}
      actions={doc && (
        <>
          <button type="button" onClick={() => { settle(); setExportError(''); setExportStatus(''); setOut(true); }} aria-label={L('Download', 'تنزيل')} title={L('Download', 'تنزيل')} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[14px] font-semibold text-brand-800 hover:bg-surface-wash"><Download size={19} aria-hidden="true" /> <span className="max-[430px]:sr-only">{L('Download', 'تنزيل')}</span></button>
          <ManuscriptReviewLinks project={project} L={L} getCurrent={settle}/>
          <button type="button" data-close-editor onClick={close} className="inline-flex h-9 shrink-0 items-center rounded-full bg-brand-800 px-4 text-[14px] font-semibold text-white">{L('Done', 'تم')}</button>
        </>
      )}>
      {!doc ? (
        <p className="text-[14px]">{L('Upload the paper again to edit it here. The text was not kept on this device.', 'ارفع الورقة مرة أخرى لتعدّلها هنا. لم يُحفظ النص على هذا الجهاز.')}</p>
      ) : (
        <div className="-mx-4 -mb-6 -mt-4 min-h-full [overflow-x:clip] bg-[#e9ebee] dark:bg-slate-900">
          <div className="sticky -top-4 z-10 border-b border-slate-300 bg-[#f3f3f3] px-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100" data-testid="editor-tools">
            <div className="flex h-11 items-center gap-0.5">
              {icon('chapters', List, L('Chapters', 'الفصول'))}
              {icon('find', Search, L('Search', 'بحث'))}
              {icon('format', Type, L('Format', 'تنسيق'))}
              <button type="button" className={tool} aria-label={L('Versions and writing history','النسخ وسجل الكتابة')} title={L('Versions and writing history','النسخ وسجل الكتابة')} onClick={()=>{settle();setHistoryOpen(true);}}><History size={18} aria-hidden="true"/><span className="max-[430px]:sr-only">{L('Versions','النسخ')}</span></button>
              {refs.length > 0 && <button type="button" {...hold} disabled={!at.live} aria-expanded={refPick} aria-label={L('Insert reference', 'أدرج مرجعًا')} title={L('Insert reference', 'أدرج مرجعًا')} onClick={() => setRefPick((v) => !v)} className={tool}><Quote size={18} aria-hidden="true" /></button>}
              {hasKey() && <button type="button" {...hold} disabled={!at.live || rewordBusy} aria-label={L('Reword this paragraph', 'أعد صياغة هذه الفقرة')} title={L('Reword this paragraph', 'أعد صياغة هذه الفقرة')} onClick={reword} className={tool}><Sparkles size={18} aria-hidden="true" /></button>}
              <button type="button" {...hold} aria-label={L('Undo', 'تراجع')} title={L('Undo the last step', 'تراجع عن آخر خطوة')} disabled={!getEntry(project.id)?.history?.length} onClick={() => undo()} className={tool}><Undo2 size={18} aria-hidden="true" /></button>
              <span className="flex-1" />
              {own && !narrow && (
                <select value={paged ? String(zoom) : 'plain'} aria-label={L('Page size on screen', 'حجم الصفحة على الشاشة')} className="h-9 rounded-[8px] border border-slate-300 bg-white px-2 text-[13px] text-slate-800"
                  onChange={(e) => { const v = e.target.value; settle(); setPicked(null); setPlainView(v === 'plain'); if (v !== 'plain') setZoom(v === 'fit' ? 'fit' : Number(v)); }}>
                  <option value="fit">{L('Fit width', 'ملء العرض')}</option>
                  {[0.75, 1, 1.25, 1.5].map((z) => <option key={z} value={z}>{z * 100}%</option>)}
                  <option value="plain">{L('One long page', 'صفحة واحدة متصلة')}</option>
                </select>
              )}
            </div>
            {n > 0 && (
              <div className="flex h-10 items-center gap-0.5 border-t border-slate-300/70" data-testid="review-row">
                <button type="button" className={tool} disabled={!changes.length} aria-label={L('Previous change', 'التعديل السابق')} onClick={() => step(-1)}><ChevronUp size={19} aria-hidden="true" /></button>
                <span className="min-w-[58px] text-center text-[12px] tabular-nums" aria-live="polite">{current ? L(`${changes.indexOf(current) + 1} of ${changes.length}`, `${changes.indexOf(current) + 1} من ${changes.length}`) : L(`${n} ${n === 1 ? 'change' : 'changes'}`, `${n} تعديلات`)}</span>
                <button type="button" className={tool} disabled={!changes.length} aria-label={L('Next change', 'التعديل التالي')} onClick={() => step(1)}><ChevronDown size={19} aria-hidden="true" /></button>
                <button type="button" className={tool} aria-pressed={view === 'all'} aria-label={view === 'all' ? L('Hide the change marks', 'أخفِ علامات التعديل') : L('Show the change marks', 'أظهر علامات التعديل')} title={view === 'all' ? L('Hide the change marks', 'أخفِ علامات التعديل') : L('Show the change marks', 'أظهر علامات التعديل')} onClick={() => { settle(); setView(view === 'all' ? 'final' : 'all'); }}>{view === 'all' ? <Eye size={18} aria-hidden="true" /> : <EyeOff size={18} aria-hidden="true" />}</button>
                <span className="flex-1" />
                <button type="button" className={tool} onClick={acceptAll}><CheckCheck size={16} className="text-emerald-700 max-[360px]:hidden" aria-hidden="true" /> {L('Accept all', 'اقبل الكل')}</button>
                <button type="button" className={tool} onClick={rejectAll}><XCircle size={16} className="text-red-700 max-[360px]:hidden" aria-hidden="true" /> {L('Reject all', 'ارفض الكل')}</button>
              </div>
            )}
            {note && (
              <p className="flex items-center gap-2 border-t border-slate-300/70 px-1.5 py-1 text-[13px] font-medium text-emerald-800 dark:text-emerald-300" role="status">
                <span className="flex-1">{note.text}</span>
                {note.step && <button type="button" className="min-h-[34px] rounded-full px-3 font-bold text-brand-800 underline dark:text-brand-200" onClick={() => undo(note.step)}>{L('Undo', 'تراجع')}</button>}
                <button type="button" className="grid h-8 w-8 place-items-center" aria-label={L('Close this note', 'أغلق الملاحظة')} onClick={() => setNote(null)}><X size={15} /></button>
              </p>
            )}
            {panel === 'chapters' && <nav aria-label={L('Chapters', 'الفصول')} className="max-h-[60vh] overflow-auto border-t border-slate-300 bg-white py-1 text-slate-800">{chapterList}</nav>}
            {panel === 'find' && (
              <div className="space-y-1.5 border-t border-slate-300 py-1.5">
                <div className="flex items-center gap-1">
                  <input value={find} autoFocus onChange={(e) => { setFind(e.target.value); setHit(-1); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nextHit(e.shiftKey ? -1 : 1); } }}
                    placeholder={L('Find', 'بحث')} dir="auto" aria-label={L('Find in the paper', 'ابحث في الورقة')} className="h-9 min-w-0 flex-1 rounded-[8px] border border-slate-300 bg-white px-2 text-[14px] text-slate-800" />
                  {q && <span className="min-w-[56px] text-center text-[12px]" aria-live="polite">{hitCount ? L(`${hit < 0 ? 0 : hit + 1} of ${hitCount}`, `${hit < 0 ? 0 : hit + 1} من ${hitCount}`) : L('No matches', 'لا نتائج')}</span>}
                  <button type="button" className={tool} disabled={!hitCount} onClick={() => nextHit(-1)} aria-label={L('Previous match', 'النتيجة السابقة')}><ChevronUp size={18} aria-hidden="true" /></button>
                  <button type="button" className={tool} disabled={!hitCount} onClick={() => nextHit(1)} aria-label={L('Next match', 'النتيجة التالية')}><ChevronDown size={18} aria-hidden="true" /></button>
                </div>
                {q && (
                  <div className="flex items-center gap-1">
                    <input value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder={L('Replace with', 'استبدل بـ')} dir="auto" aria-label={L('Replace with', 'استبدل بـ')} className="h-9 min-w-0 flex-1 rounded-[8px] border border-slate-300 bg-white px-2 text-[14px] text-slate-800" />
                    <button type="button" className={tool} disabled={!countMatches(doc, q) || replaceWith === q} data-testid="replace-all"
                      onClick={() => {
                        const res = replaceAll(settle(), q, replaceWith, { by: account?.name || 'You', why: L(`Replaced "${q}" with "${replaceWith}"`, `استُبدل "${q}" بـ"${replaceWith}"`) });
                        const saved = res.count ? save(res.doc, L('Replaced', 'استبدال')) : null;
                        setNote({ text: L(`${res.count} replaced in ${res.paras} ${res.paras === 1 ? 'paragraph' : 'paragraphs'}, as tracked changes.`, `استُبدل ${res.count} في ${res.paras} فقرات كتعديلات متتبَّعة.`), step: saved?.id });
                      }}>{L('Replace all', 'استبدل الكل')}</button>
                  </div>
                )}
              </div>
            )}
            {panel === 'format' && <FormatPanel at={at} page={() => pages.current} doc={doc} own={Boolean(own)} onLook={setLook} L={L} />}
            {refPick && (
              <ul className="max-h-[40vh] overflow-auto border-t border-slate-300 bg-white p-1 text-slate-800">
                {refs.map((r, i) => { const num = r.number || i + 1; const marker = existingReferenceMarker(r, citationStyle); return <li key={`${num}:${i}`}><button type="button" {...hold} disabled={!marker} onClick={() => { setRefPick(false); pages.current?.cite(num, { style: citationStyle, ref: r }); }} className="min-h-[38px] w-full rounded-[6px] px-2 py-1 text-start text-[12px] leading-4 hover:bg-slate-100"><b>{marker || L('Needs author/year', 'يحتاج المؤلف والسنة')}</b> {String(r.raw || r.title || '').slice(0, 110)}</button></li>; })}
              </ul>
            )}
          </div>

          {paged ? (
            <div ref={page} className="flex items-start gap-4 px-1 py-3 sm:px-4">
              <nav aria-label={L('Chapters', 'الفصول')} className="sticky top-[90px] hidden max-h-[70vh] w-[220px] shrink-0 overflow-auto rounded-[10px] bg-white p-2 text-slate-800 lg:block">{chapterList}</nav>
              <LayoutPages ref={pages} bytes={own} doc={doc} view={view} figures={figures || {}} zoom={zoom} author={account?.name} L={L} {...pagesSame} onFail={noPages} onOpen={(id) => { setPicked(id); }} />
              {n > 0 && view === 'all' && (
                <aside aria-label={L('Changes', 'التعديلات')} className="sticky top-[90px] hidden max-h-[70vh] w-[250px] shrink-0 space-y-2 overflow-auto xl:block">
                  {doc.paras.filter(changed).map((p) => (
                    <div key={p.id} role="presentation" onClick={() => goTo(p.id)} className="cursor-pointer">{balloon(p)}</div>
                  ))}
                </aside>
              )}
            </div>
          ) : own === undefined && wordFile && !narrow ? (
            <p className="flex items-center justify-center gap-2 py-10 text-[14px] text-slate-600"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Opening your pages…', 'أفتح صفحاتك…')}</p>
          ) : (
            <div className="flex items-start justify-center gap-4 sm:px-6 sm:py-6">
              <nav aria-label={L('Chapters', 'الفصول')} className="sticky top-[90px] hidden max-h-[70vh] w-[220px] shrink-0 overflow-auto rounded-[10px] bg-white p-2 text-slate-800 lg:block">{chapterList}</nav>
              <div ref={page} data-numerals="latin" className="min-w-0 max-w-[816px] flex-1 bg-white px-4 pb-24 pt-3 text-[#1b1b1b] sm:px-[72px] sm:py-[60px] sm:shadow-[0_1px_4px_rgba(0,0,0,.18)]">
                {front.size > 0 && (
                  <p className="mb-3 text-[12px] leading-4 text-slate-500" data-testid="front-line">{showFront ? '' : L('The first page and acknowledgement are kept in Download. ', 'الصفحة الأولى والشكر محفوظان في التنزيل. ')}
                    <button type="button" className="font-semibold text-brand-700 underline" onClick={() => (showFront ? setShowFront(false) : setOut(true))}>{showFront ? L('Hide the first page and acknowledgement', 'أخفِ الصفحة الأولى والشكر') : L('Open', 'افتح')}</button></p>
                )}
                <FlowPage ref={pages} doc={doc} project={project} track={view === 'all'} hidden={hidden} picked={current} author={account?.name} L={L} {...pagesSame} onUndo={() => undo()} />
              </div>
            </div>
          )}

          {editing && (
            <div className="sticky -bottom-6 z-20 mx-auto max-h-[60vh] max-w-[720px] space-y-2 overflow-auto rounded-t-[14px] border border-slate-300 bg-white p-3 text-[#1b1b1b] shadow-[0_-4px_16px_rgba(0,0,0,.18)]" data-testid="reword">
              {rewordBusy && <p className="flex items-center gap-2 text-[14px]"><Loader2 size={15} className="animate-spin" aria-hidden="true" /> {L('Rewording it, keeping citations and numbers…', 'أعيد الصياغة مع حفظ الاستشهادات والأرقام…')}</p>}
              {rewordError && <p className="text-[13px] leading-4 text-red-700">{rewordError}</p>}
              {reworded && <BeforeAfter before={reworded.from} after={draft} L={L} />}
              {reworded && <textarea value={draft} onChange={(e) => setDraft(e.target.value)} dir="auto" rows={5} aria-label={L('The new wording', 'الصياغة الجديدة')} className="w-full rounded-[8px] border border-slate-300 bg-white p-2 text-[15px] leading-[1.5]" />}
              {reworded && citationAlerts(draft, refs, doc ? docText(doc) : '').map((a) => <p key={a.kind} className="rounded-[6px] bg-amber-50 px-2 py-1 text-[12px] leading-4 text-amber-900" role="status" data-testid="citation-alert">{L(a.en, a.ar)}</p>)}
              <div className="flex flex-wrap gap-2">
                {reworded && <button type="button" disabled={lostTokens(reworded.from, draft).length > 0} onClick={takeReword} className="btn-primary min-h-[40px] px-4 text-[14px] disabled:opacity-50"><Check size={15} aria-hidden="true" /> {L('Use it', 'استخدمها')}</button>}
                <button type="button" onClick={() => { setEditing(null); setReworded(null); }} className="btn-soft min-h-[40px] px-4 text-[14px]">{L('Leave it', 'اتركها')}</button>
              </div>
            </div>
          )}
          {!editing && current && view === 'all' && <div className={`sticky bottom-0 z-10 mx-auto max-w-[460px] p-2 ${paged ? 'xl:hidden' : ''}`} data-testid="change-card">{balloon(doc.paras.find((p) => p.id === current))}</div>}
        </div>
      )}

      {doc && out && (
        <Sheet open={out} onClose={() => setOut(false)} title={L('Download', 'تنزيل')}>
          <div className="space-y-3" data-testid="download-panel">
            <FrontPage project={project} doc={doc} own={Boolean(own)} author={account?.name} L={L} />
            {own === null && (wordFile || addNote) && (
              <div className="rounded-[10px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900" data-testid="no-pages">
                {addNote && <p className="font-semibold">{addNote}</p>}
                <p>{L('Your Word file is not on this device, so a download would not keep your fonts and tables. Add the same file again to bring them back. Your edits stay.', 'ملف Word ليس على هذا الجهاز، فلن يحفظ التنزيل الخطوط والجداول. أضف الملف نفسه مرة أخرى لاستعادتها. تعديلاتك محفوظة.')}</p>
                <input ref={again} type="file" accept=".docx" className="hidden" onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} />
                <button type="button" onClick={() => again.current?.click()} className="btn-soft mt-1.5 min-h-[40px] px-4 text-[13px]">{L('Add my Word file', 'أضف ملف Word')}</button>
              </div>
            )}
            <div className="rounded-[10px] bg-surface-wash px-3 py-2 text-[13px] leading-5" data-testid="editor-readiness">
              {ready.length ? <><p className="font-semibold">{L('Before you download:', 'قبل التنزيل:')}</p><ul className="ms-4 list-disc">{ready.map((r) => <li key={r.key}>{L(r.en, r.ar)}</li>)}</ul></>
                : <p className="font-semibold text-emerald-700">{L('Nothing waits for you.', 'لا شيء ينتظرك.')}</p>}
              <p className="muted mt-1">{L(`${words.toLocaleString()} words without references`, `${words.toLocaleString()} كلمة بدون المراجع`)}</p>
            </div>
            {exportError && <p role="alert" className="rounded-lg bg-red-50 text-red-900 p-2 text-[13px]">{exportError}</p>}
            {exportStatus && <p role="status" className="rounded-lg bg-emerald-50 text-emerald-900 p-2 text-[13px]">{exportStatus}</p>}
            <button type="button" disabled={exportBusy} onClick={() => download(true)} className="btn-primary min-h-[46px] w-full justify-center px-4 text-[15px]"><FileText size={17} aria-hidden="true" /> {L('Word file, clean', 'ملف Word نظيف')}</button>
            {n > 0 && <button type="button" disabled={exportBusy} onClick={() => download(false)} className="btn-soft min-h-[46px] w-full justify-center px-4 text-[14px]"><Download size={16} aria-hidden="true" /> {L(`Word file showing the ${n} ${n === 1 ? 'change' : 'changes'}`, `ملف Word يُظهر ${n} من التعديلات`)}</button>}
            {wordFile && (allowRebuild || own === null) && <div className="rounded-[10px] border border-amber-200 p-2 space-y-1 text-[13px]"><p>{L('A rebuilt Word file uses the app’s layout, not the original styles, tables or embedded objects. Use this only if you cannot recover the original file.','ملف Word المعاد بناؤه يستخدم تنسيق التطبيق وليس الأنماط والجداول أو العناصر الأصلية المضمنة.')}</p><button type="button" disabled={exportBusy} className="btn-soft min-h-[42px] px-3" onClick={()=>download(true,true)}>{L('Rebuild clean Word','أعد بناء ملف Word')}</button>{n>0 && <button type="button" disabled={exportBusy} className="btn-soft min-h-[42px] px-3 ms-1" onClick={()=>download(false,true)}>{L('Rebuild with tracked changes','أعد البناء مع التعديلات')}</button>}</div>}
            <button type="button" onClick={() => { settle(); setHistoryOpen(true); }} className="btn-soft min-h-[44px] w-full justify-center px-3 text-[14px]"><History size={16} aria-hidden="true" /> {L('Writing history', 'سجل الكتابة')}</button>
            <DownloadActivity projectId={project.id} L={L} compact />
            <SyncNote />
          </div>
        </Sheet>
      )}
      {historyOpen && <WritingHistory open={historyOpen} onClose={() => setHistoryOpen(false)} project={project} L={L} />}
    </Sheet>
  );
}
