import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { studyOf } from '../lib/studies.js';
import { BookOpenCheck, ArrowUpRight, BookMarked, CheckCircle2, ChevronRight, ClipboardCheck, Pencil, ClipboardPaste, Download, ExternalLink, FilePenLine, FileText, FileUp, HeartPulse, Info, Loader2, MessageCircle, RefreshCw, ScanSearch, Search, ShieldCheck, Sparkles, TriangleAlert, Wand2 } from 'lucide-react';
import { CopyButton, ErrorNote, Sheet } from './ui.jsx';
import Panel, { PanelTools } from './Panel.jsx';
import GapFix, { AuditFix, fixKind } from './GapFix.jsx';
import SourcesPage from './SourcesPage.jsx';
import { OrderHere, RemoveRef, SimilarRefs } from './RefActions.jsx';
import DoneLine from './DoneLine.jsx';
import { citePapers } from '../lib/citedoc.js';
import { paperYear } from '../lib/sourcefinder.js';
import { citedIn, firstCited, outOfTurn, planRenumber, removeReference, renumberDoc } from '../lib/renumber.js';
import { carryChecks, referencesOf } from '../lib/refsync.js';
import { PAPER_ACCEPT } from '../lib/filetypes.js';
import ManuscriptEditor from './ManuscriptEditor.jsx';
import ReviewerReport from './ReviewerReport.jsx';
import ClaudeReview from './ClaudeReview.jsx';
import { ChapterTools } from './ChapterWalk.jsx';
import ExaminerPanel from './ExaminerPanel.jsx';
import ProjectData from './ProjectData.jsx';
import { VerdictProvenance } from './Provenance.jsx';
import PaperHealth from './PaperHealth.jsx';
import { ScopusNote, ScopusSource, scopusHit, useScopusIndex } from './ScopusWarning.jsx';
import FullReview, { FinalDocument, FreeAiAsk } from './FullReview.jsx';
import { MainOutcome } from './AnalysisView.jsx';
import { CHAPTERS } from '../lib/chapters.js';
import { markItem, markItems, pauseReview, startReview, tryNow, useReviewLive } from '../lib/reviewrunner.js';
import { dropDoc, ensureDoc, getDoc, getManuscriptText, saveDoc, saveSteps, undoByText, undoMany, useDoc, useEntry } from '../lib/manudoc.js';
import { projectDataset, readyDataset } from '../lib/projectdata.js';
import { perDoc } from '../lib/lastfew.js';
import { addRows, changeRow, dropRows, flatText, handledKey, readRows, recheck, reword, rowOf, rowsIn, rowsNow, takeBack } from '../lib/handled.js';
import { useRoles } from '../lib/useRoles.js';
import { applyFix, changeCount, docChanges, docText, previewFix } from '../lib/tracked.js';
import { ChangePreview, InsertedContext, PreviewContext } from './FixKit.jsx';
import { placeOf } from '../lib/cite.js';
import { captureReferences, PAPER_TAG, refDetails, refSuggestion, verifiedNote } from '../lib/refs.js';
import { ANALYSIS_VERSION, aiReviewFromNotes, aiReviewPartPrompt, analyseManuscript, aiReviewPrompt, paperWords, readManuscript, referencesToBibtex, referencesToRis, referencesToText, splitSections, suggestedStart, textWords } from '../lib/manuscript.js';
import { parseReferenceList, verifyReference, VERIFIER_VERSION } from '../lib/verifier.js';
import { ask, askLong, hasKey } from '../lib/ai.js';
import { getStore, setStore, useStore } from '../lib/store.js';
import { addAll, addOne, lookFirst, readyToAdd } from '../lib/addfinding.js';
import { originalityPlain } from '../lib/originalityverdict.js';
import { updateProject } from '../lib/projects.js';
import { track, trackStep } from '../lib/analytics.js';
import { pathwayById, routeFor } from '../lib/pathways.js';
import { saveToDevice } from '../lib/saveFile.js';
import { nextSteps } from '../lib/pathlist.js';
import { retryOriginality, useAnalysis } from '../lib/analysisrunner.js';
import { keepCheck } from '../lib/enhance.js';
import { openPanel, usePanelOpen } from '../lib/panels.js';
import { originalityKey } from '../lib/originalityrunner.js';
import AbbreviationList from './AbbreviationList.jsx';
import ArabicAbstract from './ArabicAbstract.jsx';
import GuideCard from './GuideCard.jsx';
import { guideOf } from '../lib/guide.js';
import DocumentCheck from './DocumentCheck.jsx';
import { LINES, chaptersOf, lineOfPage } from '../lib/chapterlines.js';
import { checkText } from '../lib/onecheck.js';
import { SyncNote } from './SyncStatus.jsx';
import SavedWork from './SavedWork.jsx';
import SubmitPapers from './SubmitPapers.jsx';
import JournalTest from './JournalTest.jsx';
import { AiStatementAdd } from './AiStatement.jsx';
import { writeItems } from '../lib/itemwrite.js';
import { addInOne, checkNow, layersKey, leaveFinding, leftKey, useOneCheck } from '../lib/useOneCheck.js';
import { chartSvg, figureNumber, figuresKey, isFigure, showable } from '../lib/figures.js';
import { allIds, mostlyArabic, outline } from '../lib/outline.js';
import { isTableRow } from '../lib/tables.js';
import { plural } from '../lib/coverage.js';
import { uploadError, withLimit } from '../lib/uploaderror.js';
import { keepHere, keepOriginal } from '../lib/originalfile.js';

// The first step of the Improve and Publish pathways: upload the paper,
// let the app read it, then show what it already answers, the gaps, and
// the references (to check and download). The text itself is kept on the
// device under its own key, so the project list stays small.
const textNow = (p) => (p.t === undefined ? p.o || '' : p.t);
export const textKey = (id) => `manuscriptText:${id}`;

const STATES = [
  ['verified', 'Verified', 'موثّق', 'text-emerald-700'],
  ['partially-verified', 'Partly verified', 'موثّق جزئيًا', 'text-amber-700'],
  ['mismatch', 'Details differ', 'تفاصيل مختلفة', 'text-red-600'],
  ['no-index-record', 'Not found', 'غير موجود', 'text-red-600'],
  ['could-not-check', 'Could not check', 'تعذّر الفحص', 'text-slate-500'],
];

export function needsUpload(project) {
  return ['enhance', 'publish'].includes(project.pathway) && !project.manuscript;
}

/**
 * Reads a paper into a project: keeps the text on the device, analyses it,
 * picks where the route starts, and starts the full review in the background.
 * Returns the analysis. Throws when the text is too short to review.
 */
export function takeManuscript(project, name, text, L, figures = {}) {
  const clean = String(text || '').trim();
  if (clean.split(/\s+/).length < 80) throw new Error(L('That is too short to review. Upload the whole document.', 'النص قصير جدًا للمراجعة. ارفع المستند كاملًا.'));
  const analysis = analyseManuscript(clean, { name });
  setStore(textKey(project.id), clean.slice(0, 400000));
  setStore(figuresKey(project.id), figures || {});
  dropDoc(project.id);
  const start = suggestedStart(project.pathway, analysis, Boolean(project.dataId));
  updateProject(project.id, {
    manuscript: { name, at: Date.now(), analysis, checks: null, ai: '' },
    // A draft of a study with its own data is asked for them next (StartFiles.jsx).
    asksData: project.pathway === 'enhance' && start !== 'proposal' && !project.dataId && !project.dataDeclined && studyOf({ ...project, manuscript: { analysis } }) === 'data',
    // A proposal with its data can be the start of a paper, not a paper to check: that is asked once its data are here.
    asksKind: project.pathway === 'enhance' && analysis.kind === 'proposal',
    guide: { ...(project.guide || {}), start, index: 0, log: [], help: [] },
  });
  track('paper_uploaded', { pathway: project.pathway, words: clean.split(/\s+/).length });
  const path = pathwayById(project.pathway);
  const route = path && start ? routeFor(path, start, studyOf({ ...project, manuscript: { analysis } })) : [];
  if (route[0]) {
    track('route_chosen', { pathway: project.pathway, start, steps: route.length, from: 'paper' });
    trackStep('step_reached', { pathway: project.pathway, start, step: route[0].id, index: 0, total: route.length });
  }
  // The full review starts at once, section by section, and carries on in the background.
  ensureDoc(project.id, name);
  if (hasKey()) startReview(project.id, { fresh: true, name });
  return analysis;
}

/** Upload step, shown before the guide's first question. */
export function ManuscriptUpload({ project, L, onOpen }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Where the copy of the file itself went, in the home the person chose.
  const [copy, setCopy] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const publish = project.pathway === 'publish';

  const take = (name, text, figures = {}) => takeManuscript(project, name, text, L, figures);

  const onFile = async (file) => {
    if (!file) return;
    setBusy(true); setError(''); setCopy('');
    try { const got = await withLimit(readManuscript(file)); await take(file.name, got.text, got.figures); } catch (e) { setError(uploadError(e, L)); setBusy(false); return; }
    // The file itself goes to the home this person chose, through the one gate
    // that knows where that is (lib/filehome.js). A failure here does not undo
    // the paper being read, and it does not get saved somewhere else instead: it
    // says the copy was not saved, and why.
    try {
      const saved = await keepOriginal(project.id, file);
      setCopy(saved.home === 'device'
        ? L('A copy of the file is kept on this device only.', 'نسخة من الملف محفوظة على هذا الجهاز فقط.')
        : L('A copy of the file is saved where your files live.', 'نسخة من الملف محفوظة حيث تحفظ ملفاتك.'));
    } catch (e) { setCopy(e.message || String(e)); }
    setBusy(false);
  };
  const onPaste = async () => {
    setBusy(true); setError('');
    try { await take(L('Pasted text', 'نص ملصوق'), pasted); await keepHere(project.id, '', null); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <GuideBubble>
        {publish
          ? L('First, upload the paper you want to publish. I will read it, answer what I can from it, and show you what to fix before you submit.', 'أولًا، ارفع الورقة التي تريد نشرها. سأقرؤها وأجيب عما أستطيع منها، وأريك ما يجب إصلاحه قبل الإرسال.')
          : L('First, upload your research: a proposal, a manuscript or a thesis. I will read it, answer what I can from it, and show you the gaps.', 'أولًا، ارفع بحثك: مقترحًا أو مخطوطة أو رسالة. سأقرؤه وأجيب عما أستطيع منه، وأريك الثغرات.')}
        {' '}{publish ? L('If you have the data behind it, add that too, below.', 'وإن كانت لديك بياناته، أضفها أيضًا في الأسفل.') : L('Its data file is needed too: add it below, or right after.', 'ملف بياناته مطلوب أيضًا: أضفه في الأسفل أو بعد ذلك مباشرة.')}
      </GuideBubble>
      <div className="rounded-[20px] border border-line bg-card p-4 shadow-card">
        <input ref={input} type="file" accept={PAPER_ACCEPT} className="hidden"
          onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="mod-solid flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[16px] font-semibold">
          {busy ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <FileUp size={20} aria-hidden="true" />}
          {busy ? L('Reading your document…', 'أقرأ المستند…') : L('Upload PDF or Word file', 'ارفع ملف PDF أو Word')}
        </button>
        <p className="muted mt-2 text-center text-[13px] leading-5">{L('It is read on this device. Only its reference list is sent out, to the public indexes (Crossref, PubMed, OpenAlex) to check each reference. The text goes nowhere unless you ask for an AI review.', 'يُقرأ على هذا الجهاز. لا تُرسل منه إلا قائمة المراجع، إلى الفهارس العامة (Crossref وPubMed وOpenAlex) لفحص كل مرجع. لا يُرسل النص إلا إذا طلبت مراجعة بالذكاء الاصطناعي.')}</p>
        {pasting ? (
          <div className="mt-3 space-y-2">
            <textarea className="input min-h-[160px] w-full" dir="auto" value={pasted} onChange={(e) => setPasted(e.target.value)}
              placeholder={L('Paste the whole document, including the reference list', 'الصق المستند كاملًا مع قائمة المراجع')} />
            <button type="button" disabled={busy || !pasted.trim()} onClick={onPaste} className="btn-primary min-h-[48px] w-full">{L('Read this text', 'اقرأ هذا النص')}</button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setPasting(true)} className="btn-ghost min-h-[44px] px-3 text-[14px]">
              <ClipboardPaste size={16} aria-hidden="true" /> {L('Paste text instead', 'الصق النص بدلًا من ذلك')}
            </button>
            <button type="button" onClick={() => updateProject(project.id, { manuscript: { skipped: true } })} className="btn-ghost min-h-[44px] px-3 text-[14px]">
              {L('Skip, I will answer the questions', 'تخطَّ، سأجيب عن الأسئلة')}
            </button>
          </div>
        )}
        <ErrorNote error={error} />
        {copy && <p className="muted mt-2 text-[13px] leading-5">{copy}</p>}
      </div>
      <ProjectData project={project} L={L} onOpen={onOpen} compact />
    </>
  );
}

/** Chapters the list never shows as their own card (they hold no suggestions of their own). */
/** The lines of the check that have a page of their own; the page of the document keeps which one is open in its address. */
const TOOL_WORDS = { checklist: ['Show them, with words to add', 'اعرضها مع كلمات لإضافتها'], search: ['Find newer papers', 'ابحث عن أوراق أحدث'], ci: ['Work it out here', 'احسبه هنا'], sample: ['Work it out here', 'احسبه هنا'], abstract: ['Shorten it here', 'اختصره هنا'], keywords: ['Choose them here', 'اخترها هنا'] };
export const CHECK_PAGES = [...LINES.map((l) => l.id), 'sources', 'writing'];
const HIDDEN = ['cover', 'contents', 'front', 'appendix'];


/** What the document already answers, the gaps, and the references. */
export function ManuscriptReview({ project, L, arabic, onOpen, page = 'enhance', send = false, onPage = null, onDone = null, menu = null }) {
  const ms = project.manuscript;
  const an = useAnalysis(project);
  const reviewLive = useReviewLive(project.id);
  // The analysis card counts down an AI wait second by second, so it never looks frozen.
  const [, tickNow] = useState(0);
  useEffect(() => {
    if (an.coverage?.complete) return undefined;
    const t = setInterval(() => tickNow((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [an.coverage?.complete]);
  // Each check has its own page. On the document's page the address keeps it, so the phone's Back works.
  const [own, setOwn] = useState('');
  const section = CHECK_PAGES.includes(page) ? page : own;
  const goTo = (id) => { if (onPage) onPage(id || 'enhance'); else setOwn(id || ''); };
  // Links made for the older panels (from the welcome screen or the assistant) open the matching page.
  usePanelOpen('references', () => goTo('references'));
  usePanelOpen('chapter-references', () => goTo('references'));
  usePanelOpen('results', () => goTo('results'));
  usePanelOpen('chapter-results', () => goTo('results'));
  usePanelOpen('methods', () => goTo('methods'));
  usePanelOpen('chapter-methods', () => goTo('methods'));
  usePanelOpen('review', () => goTo('language'));
  usePanelOpen('paper-menu', () => setSheet('menu'));
  usePanelOpen('originality', () => { if (page !== 'finish' && onPage) { onPage('finish'); setTimeout(() => openPanel('originality'), 700); } });
  // The list of findings is on the first page: asked for from the download page, go back to it.
  usePanelOpen('readiness', () => { if (page === 'finish') goTo(''); });
  const check = useOneCheck(project);
  const [layers, saveLayers] = useStore(layersKey(project.id), null);
  const a = ms.analysis;
  const [sheet, setSheet] = useState('');
  const [checking, setChecking] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiStep, setAiStep] = useState('');
  const [editor, setEditor] = useState(false);
  const [focus, setFocus] = useState('');
  const [rechecking, setRechecking] = useState(null);
  const [refMsg, setRefMsg] = useState('');
  const [refSaid, setRefSaid] = useState(null); // { at, said, undo }: what was done to the list, said where it was done
  const [editing, setEditing] = useState(null); // { idx, text }
  const [refFilter, setRefFilter] = useState('');
  const [batchMsg, setBatchMsg] = useState('');
  const [takeRefs, setTakeRefs] = useState(false);
  const [refShow, setRefShow] = useState(12);
  useEffect(() => { setRefShow(12); }, [refFilter]);
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmFresh, setConfirmFresh] = useState(false);
  const doc = useDoc(project.id);
  const lastPut = useRef({ steps: [] }); // what the check last put in ({ rows, steps, before, after }), so Undo takes back all of it
  // The editable copy is saved from the start, so every step can be undone.
  useEffect(() => { ensureDoc(project.id, ms.name || ''); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const edits = changeCount(doc);
  const currentText = doc ? docText(doc) : getManuscriptText(project.id);
  // The same word count as the editor, from the same paragraph rebuild whether or not the
  // editable copy exists yet, so the same uploaded text counts the same in every profile.
  const nowWords = doc ? paperWords(docText(doc)) : (currentText ? textWords(currentText, ms?.name) : (ms?.analysis?.words || 0));
  const save = (change) => updateProject(project.id, { manuscript: { ...ms, ...change } });
  // A review made by an older version is read again with the current one, from the saved text.
  useEffect(() => {
    if (a?.v === ANALYSIS_VERSION) return;
    const text = getStore(textKey(project.id), '');
    if (text) save({ analysis: analyseManuscript(text, { name: ms.name || '' }) });
  }, [project.id, a?.v]); // eslint-disable-line react-hooks/exhaustive-deps
  const checks = ms.checks || null;
  const refs = (a.references || []).map((r, i) => ({ ...r, ...(checks?.[i] || {}) }));
  // Every reference in the paper is kept in the library under this project, checked or not.
  const refKey = `${ms.at}|${refs.map((r) => r.raw.length).join('.')}|${(checks || []).map((c) => c.state).join(',')}`;
  useEffect(() => { if (refs.length) captureReferences(project.id, refs); }, [project.id, refKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const latestMs = () => getStore('projects', []).find((p) => p.id === project.id)?.manuscript || ms;
  const keepRecord = keepCheck;

  const noText = () => Object.assign(new Error(L('The text of your paper is not on this device. Upload it again.', 'نص ورقتك غير موجود على هذا الجهاز. ارفعه مجددًا.')), { kept: true });

  /** Keeps what was done with a suggestion as a folded row of its list (lib/handled.js). Returns the row's key. */
  const note = (f, how) => {
    if (!f) return [];
    const row = rowOf(f, { part: parts?.of(f) || '', ...how });
    addRows(project.id, ms.at, [row]);
    return [row.k];
  };

  /** Put one change in quietly, keeping the pop-up open, and say where it went. */
  const put = (change, f = null) => {
    const current = getDoc(project.id, ms.name);
    if (!current) throw noText();
    const out = applyFix(current, change);
    const steps = [saveDoc(project.id, out.doc, { label: change.why || '' })?.id || ''];
    lastPut.current = { steps, before: current, after: out.doc, keys: note(f, { words: change.text || '', fix: change, steps }) };
    setFocus(out.id);
    return out.where;
  };

  /** Put several changes in at once. Returns how many went in and how many did not fit. */
  const putMany = (changes, f = null) => {
    const before = getDoc(project.id, ms.name);
    if (!before) throw noText();
    let current = before;
    let ok = 0;
    let failed = 0;
    const placed = [];
    const made = [];
    changes.forEach((change, k) => {
      try { const out = applyFix(current, change); current = out.doc; ok += 1; placed.push(k); made.push({ doc: current, label: change.why || change.text?.slice(0, 80) || '' }); } catch { failed += 1; }
    });
    // Each change is its own step, so each can be undone alone.
    const steps = saveSteps(project.id, made);
    lastPut.current = { steps, before, after: current, keys: ok ? note(f, { words: ok === 1 ? changes[placed[0]].text || '' : '', fix: ok === 1 ? changes[placed[0]] : { kind: 'many' }, steps, said: ok > 1 ? L(`${ok} changes made.`, `أُجري ${ok} تعديلات.`) : '' }) : [] };
    return { ok, failed, placed, steps };
  };

  /**
   * Cite a paper in a sentence (or in a new sentence, or a reworded one),
   * and add it to the reference list, both as tracked changes.
   */
  const citeChange = (base, papers, sentence, opts = {}) => {
    const out = citePapers(base, papers, sentence, opts);
    return { ...out, where: out.where === 'replaced' ? L('your text', 'نصك') : out.where };
  };
  const citeIn = (papers, sentence, opts = {}, f = null) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    const list = [].concat(papers);
    const out = citeChange(base, list, sentence, opts);
    const step = saveDoc(project.id, out.doc, { label: `Cites ${list.length > 1 ? `${list.length} papers` : list[0].title || 'a new source'}`.slice(0, 90) });
    lastPut.current = { steps: [step?.id || ''], before: base, after: out.doc, keys: note(f, { fix: { kind: 'cite' }, steps: [step?.id], said: citedSaid(list) }) };
    keepList(out.doc, { paper: list[0] });
    return out.where;
  };
  const citedSaid = (list) => `${L('Cited:', 'استُشهد بـ:')} ${list.map((x) => x.title).filter(Boolean).join('; ')}`;
  /** A button's own Undo: takes back what was just put in, whatever came after it. */
  const undoer = () => { const put1 = lastPut.current; return () => undoPut(put1); };
  /** From the sources page: one tap cites every paper picked, adds them to the list and puts the numbers in order. */
  const citeNow = (papers, sentence, f = null) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    const out = citeChange(base, papers, sentence);
    const step = saveDoc(project.id, out.doc, { label: `Cites ${papers.length > 1 ? `${papers.length} papers` : papers[0].title || 'a new source'}`.slice(0, 90) });
    lastPut.current = { steps: [step?.id || ''], before: base, after: out.doc, keys: note(f, { fix: { kind: 'cite' }, steps: [step?.id], said: citedSaid(papers) }) };
    keepList(out.doc, { paper: papers[0] });
    const n = out.numbers;
    const as = n.length ? L(` as ${n.map((x) => `[${x}]`).join(' and ')}`, ` برقم ${n.map((x) => `[${x}]`).join(' و')}`) : '';
    return { said: L(`Cited in your text${as} and added to your reference list.${out.reordered ? ' All the citation numbers are in order.' : ''}`, `استُشهد به في نصك${as} وأُضيف إلى قائمة مراجعك.${out.reordered ? ' كل أرقام الاستشهاد مرتبة.' : ''}`), undo: undoer() };
  };
  /**
   * The saved reference list follows the document: read again from it, each check staying with
   * its own reference. A paper just cited came from an index, so it is not looked up again.
   */
  const keepList = (d, { paper = null } = {}) => {
    const now = latestMs();
    const list = referencesOf(d);
    if (!list.length) return;
    const kept = carryChecks(now.analysis.references, now.checks || [], list);
    const known = new Set(now.analysis.references.map((x) => x.raw));
    const checksNow = now.checks ? list.map((x, i) => kept[i] || (paper && !known.has(x.raw)
      ? { state: 'verified', fields: [], v: VERIFIER_VERSION, checkedAt: new Date().toISOString(), index: paper.source || 'Crossref' } : { state: 'could-not-check', fields: [], v: VERIFIER_VERSION })) : now.checks;
    updateProject(project.id, { manuscript: { ...now, analysis: { ...now.analysis, references: list, referenceStats: { ...now.analysis.referenceStats, total: list.length } }, checks: checksNow } });
  };
  /** The list and every citation numbered in the order they are first cited, as tracked changes. */
  /** A paper that was only in the list, cited at the sentence it supports; numbers that were in order stay in order. */
  const citeListed = (fix) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    const out = applyFix(base, fix);
    const again = orderProblem ? null : renumberDoc(out.doc);
    const doc = again?.ok ? again.doc : out.doc;
    const step = saveDoc(project.id, doc, { label: fix.why || '' });
    lastPut.current = { steps: [step?.id || ''], before: base, after: doc, keys: note({ id: `cite-listed:${fix.why || ''}`, line: 'references', kind: 'cite', en: fix.why || 'A listed paper cited', ar: 'استشهاد بورقة من القائمة', quote: fix.find || '' }, { fix: { kind: 'cite' }, steps: [step?.id] }) };
    keepList(doc);
    setRefSaid({ at: 'audit', said: L(`Cited at that sentence, as a tracked change.${again?.ok ? ' The numbers are in order.' : ''}`, `أُضيف الاستشهاد كتعديل متتبَّع.${again?.ok ? ' الأرقام مرتبة.' : ''}`), undo: undoer() });
    return out.where;
  };
  const orderRefs = () => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    const out = renumberDoc(base);
    if (!out.ok) throw new Error(L('I could not read a numbered list in your document, so the numbers stay as they are.', 'لم أتمكن من قراءة قائمة مرقمة في مستندك، فتبقى الأرقام كما هي.'));
    const step = saveDoc(project.id, out.doc, { label: 'References put in order' });
    const inOrder = L('Every reference number was put in order.', 'رُتّبت كل أرقام المراجع.');
    lastPut.current = { steps: [step?.id || ''], before: base, after: out.doc, keys: note({ id: 'refs-order', line: 'references', kind: 'order', en: 'The reference numbers are out of order', ar: 'أرقام المراجع غير مرتبة' }, { fix: { kind: 'many' }, steps: [step?.id], said: inOrder }) };
    keepList(out.doc);
    const lost = (out.missing || []).map((n) => out.map.get(n) ?? n);
    const more = [
      out.twins?.length ? L(`${out.twins.length === 1 ? `Number ${out.twins[0]} was` : `Numbers ${out.twins.join(', ')} were`} used by two references, so each now has its own number. Look at the citations to the second one.`, `كان الرقم ${out.twins.join('، ')} لمرجعين، فأصبح لكل منهما رقمه. راجع استشهادات الثاني.`) : '',
      lost.length ? L(`The text cites ${lost.length === 1 ? 'a number' : `${lost.length} numbers`} that the list does not have (${lost.join(', ')}).`, `يستشهد النص بأرقام ليست في القائمة (${lost.join('، ')}).`) : '',
    ].filter(Boolean).join(' ');
    const said = `${L(`Every reference number is in order now. ${out.paragraphs} ${out.paragraphs === 1 ? 'paragraph' : 'paragraphs'} and the list were changed, as tracked changes.`, `كل أرقام المراجع مرتبة الآن. تغيّرت ${out.paragraphs} فقرات والقائمة، كتعديلات متتبَّعة.`)}${more ? ` ${more}` : ''}`;
    return { said, undo: undoer(), row: lastPut.current.keys?.[0] };
  };
  /** One reference out of the list, or joined to the one it repeats. */
  const removeRef = (n, into = null) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    let out = removeReference(base, n, { into });
    if (!out.ok) {
      // A list without numbers: only the entry goes.
      const r0 = refs.find((x) => x.number === n);
      out = { ...applyFix(base, { kind: 'reference', number: n, raw: r0?.raw || '', text: '', remove: true, why: `Reference ${n} removed` }), cited: 0 };
    }
    const step = saveDoc(project.id, out.doc, { label: into != null ? `Reference ${n} joined to ${into}` : `Reference ${n} removed` });
    const label = into != null ? [`Reference ${n} joined to ${into}`, `ضُمّ المرجع ${n} إلى ${into}`] : [`Reference ${n} removed`, `حُذف المرجع ${n}`];
    lastPut.current = { steps: [step?.id || ''], before: base, after: out.doc, keys: note({ id: `ref-out:${n}:${step?.id}`, line: 'references', kind: 'reference', en: label[0], ar: label[1], quote: refs.find((x) => x.number === n)?.raw || '' }, { fix: { kind: 'many' }, steps: [step?.id], said: L('Taken out of your reference list.', 'أُزيل من قائمة مراجعك.') }) };
    keepList(out.doc);
    const said = into != null ? L(`Reference ${n} is gone, and its citations point to ${into}.`, `حُذف المرجع ${n} وتشير استشهاداته إلى ${into}.`) : L(`Reference ${n} is gone from the list and the text.`, `حُذف المرجع ${n} من القائمة والنص.`);
    return { said, undo: undoer(), row: lastPut.current.keys?.[0] };
  };
  // Drafted items put into the paper, by key, with the words that went in.
  // An item reads as added while those words are still in the document.
  // A synced delete can leave the saved record as null (live 1.0.56: opening the Result chapter stopped with an error).
  const [insertedRec, setInsertedRec] = useState(() => getStore(`inserted:${project.id}`, {}) || {});
  const flatNow = useMemo(() => String(currentText || '').replace(/\s+/g, ' ').toLowerCase(), [currentText]);
  const inserted = {
    has: (key) => {
      const t = insertedRec?.[key];
      if (!t) return false;
      const probe = String(t).replace(/\s+/g, ' ').toLowerCase().trim().slice(0, 60);
      return Boolean(probe) && flatNow.includes(probe);
    },
    words: (key) => insertedRec?.[key] || '',
    // Words changed again after they went in are taken back one wording at a time, to the text before the first.
    undo: (key) => {
      const done = undoByText(project.id, insertedRec?.[key]);
      if (done) for (const w of [...(insertedRec?.[`${key}:was`] || [])].reverse()) undoByText(project.id, w);
      return done;
    },
    mark: (pairs, was = '') => {
      setInsertedRec((rec) => {
        const next = { ...(rec || {}) };
        for (const [key, text] of pairs) { next[key] = String(text || '').slice(0, 4000); if (was) next[`${key}:was`] = [...(next[`${key}:was`] || []), was]; else delete next[`${key}:was`]; }
        setStore(`inserted:${project.id}`, next);
        return next;
      });
    },
  };

  /** What a fix or a citation would change, shown before it goes in. */
  const preview = {
    fix: (change) => {
      const base = getDoc(project.id, ms.name);
      if (!base) throw noText();
      return previewFix(base, change);
    },
    cite: (paper, sentence, opts) => {
      const base = getDoc(project.id, ms.name);
      if (!base) throw noText();
      const out = citeChange(base, paper, sentence, { ...opts, order: false });
      // Only what this step changes: a paragraph edited before is shown as it reads now.
      const now = new Map(base.paras.map((p) => [p.id, textNow(p)]));
      return { where: out.where, changes: out.doc.paras.filter((p) => textNow(p) !== (now.get(p.id) ?? '')).map((p) => ({ before: now.get(p.id) ?? '', after: textNow(p) })) };
    },
    many: (changes) => {
      const base = getDoc(project.id, ms.name);
      if (!base) throw noText();
      let d = base;
      for (const change of changes) { try { d = applyFix(d, change).doc; } catch { /* left out, as when they go in */ } }
      return { changes: docChanges(base, d) };
    },
  };

  /** What a reference is called in the list of what was done. */
  const refRow = (r) => ({ id: `ref-new:${r.number}:${r.raw.slice(0, 40)}`, line: 'references', kind: 'reference', en: `Reference ${r.number} corrected`, ar: `صُحّح المرجع ${r.number}`, quote: r.raw });

  /** After the published version is used, the reference reads as verified. */
  const markUsed = (pairs) => {
    const now = latestMs();
    const list = [...now.analysis.references];
    const checksNow = [...(now.checks || [])];
    for (const [idx, text, rec] of pairs) {
      list[idx] = { ...list[idx], raw: text.slice(0, 600) };
      if (checksNow[idx]) checksNow[idx] = { ...checksNow[idx], state: 'verified', fields: [], ...(rec ? { record: rec, index: rec.index || '', source: '' } : {}) };
    }
    updateProject(project.id, { manuscript: { ...now, analysis: { ...now.analysis, references: list }, checks: checksNow } });
  };

  /**
   * References that no service answered for are asked again in the background,
   * after a pause, up to three more rounds, so a busy moment does not leave them unchecked.
   */
  const alive = useRef(true);
  const bgRunning = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const retryUnanswered = async (first = []) => {
    if (bgRunning.current) return;
    bgRunning.current = true;
    try {
      let todo = first;
      for (const gap of [0, 4000, 15000, 45000]) {
        if (!alive.current) return;
        if (!todo.length) todo = (latestMs().checks || []).map((c, i) => (c?.state === 'could-not-check' ? i : -1)).filter((i) => i >= 0);
        if (!todo.length) return;
        if (gap) await pause(gap);
        for (let k = 0; k < todo.length; k += 1) {
          if (!alive.current) return;
          setChecking(L(`${k + 1} / ${todo.length} again`, `${k + 1} / ${todo.length} مجددًا`));
          await checkOne(todo[k], undefined, true);
        }
        todo = [];
      }
    } finally { bgRunning.current = false; if (alive.current) setChecking(''); }
  };

  const checkAll = async () => {
    setError('');
    const out = [];
    for (let i = 0; i < a.references.length; i += 1) {
      setChecking(`${i + 1} / ${a.references.length}`);
      const r = await verifyReference(a.references[i]);
      out.push(keepRecord(r));
    }
    setChecking('');
    updateProject(project.id, { manuscript: { ...latestMs(), checks: out } });
    retryUnanswered();
  };

  // Checks made with the older, Crossref-only method are run again with every source, once, in the background.
  const staleKey = (checks || []).map((c) => `${c?.state}:${c?.v || 1}`).join(',');
  useEffect(() => {
    const list = checks || [];
    const stale = list.map((c, i) => (c && (c.state === 'could-not-check' || (c.state !== 'verified' && (c.v || 1) < VERIFIER_VERSION)) ? i : -1)).filter((i) => i >= 0);
    if (stale.length && !checking) retryUnanswered(stale);
  }, [project.id, staleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** He opened the document himself: it counts as checked, marked as his own check. */
  const markChecked = (i) => {
    const now = latestMs();
    const list = [...(now.checks || a.references.map(() => ({})))];
    list[i] = { ...(list[i] || {}), state: 'verified', fields: [], source: 'you', v: VERIFIER_VERSION };
    updateProject(project.id, { manuscript: { ...now, checks: list } });
  };

  const checkOne = async (i, entry, quiet = false) => {
    if (!quiet) setRechecking(i);
    try {
      const r = await verifyReference(entry || a.references[i]);
      const now = latestMs();
      const list = [...(now.checks || a.references.map(() => ({})))];
      list[i] = keepRecord(r);
      updateProject(project.id, { manuscript: { ...now, checks: list } });
    } finally { if (!quiet) setRechecking(null); }
  };

  /** His own wording of one reference: into the paper as a tracked change, then checked again. */
  const saveRefEdit = async (idx, text) => {
    const r = a.references[idx];
    const clean = String(text || '').replace(/\s+/g, ' ').replace(/^\s*\[?\d{1,3}[\].)]\s*/, '').trim();
    if (!clean || clean === r.raw.trim()) { setEditing(null); return; }
    const current = getDoc(project.id, ms.name);
    if (!current) { setRefMsg(L('The text of your paper is not on this device. Upload it again.', 'نص ورقتك غير موجود على هذا الجهاز. ارفعه مجددًا.')); return; }
    let out;
    try { out = applyFix(current, { kind: 'reference', number: r.number, raw: r.raw, text: clean, why: `Reference ${r.number}: edited by you` }); }
    catch (e) { setRefMsg(L(`I could not find reference ${r.number} in your paper's text.`, `لم أجد المرجع ${r.number} في نص ورقتك.`)); return; }
    const step = saveDoc(project.id, out.doc);
    note(refRow(r), { words: clean, fix: { kind: 'reference' }, steps: [step?.id] });
    const parsed = parseReferenceList(`${r.number}. ${clean}`)[0] || {};
    const entry = { number: r.number, raw: clean.slice(0, 600), doi: parsed.doi || null, year: parsed.year || null, pages: parsed.pages || null };
    const now = latestMs();
    const list = [...now.analysis.references];
    list[idx] = entry;
    updateProject(project.id, { manuscript: { ...now, analysis: { ...now.analysis, references: list } } });
    setEditing(null);
    setRefMsg(L(`Reference ${r.number} is changed in your paper as a tracked change. Checking it again…`, `عُدّل المرجع ${r.number} في ورقتك كتعديل متتبَّع. أفحصه مجددًا…`));
    await checkOne(idx, entry);
    setRefMsg(L(`Reference ${r.number} is changed in your paper as a tracked change and checked again.`, `عُدّل المرجع ${r.number} في ورقتك كتعديل متتبَّع وفُحص مجددًا.`));
  };

  const aiReview = async () => {
    setAiBusy(true); setAiError(''); setAiStep(''); setSheet('ai');
    try {
      const text = getManuscriptText(project.id);
      const language = arabic ? 'Arabic' : 'English';
      const out = await askLong({
        text,
        whole: (t) => aiReviewPrompt(t, a, language),
        part: aiReviewPartPrompt,
        combine: (notes) => aiReviewFromNotes(notes, a, language),
        onProgress: (i, n, last) => setAiStep(last ? L('Writing the report…', 'أكتب التقرير…') : L(`Reading part ${i} of ${n}…`, `أقرأ الجزء ${i} من ${n}…`)),
      });
      const report = String(out).trim();
      updateProject(project.id, { manuscript: { ...latestMs(), ai: report, aiAt: Date.now() } });
    } catch (e) { setAiError(e.message || String(e)); } finally { setAiBusy(false); }
  };

  const download = (kind) => {
    const base = (a.facts.title || project.name).replace(/[^\w؀-ۿ -]/g, '').slice(0, 40).trim() || 'references';
    const files = {
      ris: [referencesToRis(refs), 'application/x-research-info-systems', 'ris'],
      bib: [referencesToBibtex(refs), 'application/x-bibtex', 'bib'],
      txt: [referencesToText(refs), 'text/plain', 'txt'],
    };
    const [body, type, ext] = files[kind];
    saveToDevice(new Blob([body], { type }), `${base} references.${ext}`);
  };

  const scopus = useScopusIndex();
  const dropped = refs.filter((r) => scopusHit(scopus, r));
  const counts = checks ? STATES.map(([id, en, ar, tone]) => ({ id, en, ar, tone, n: checks.filter((c) => c.state === id).length })).filter((c) => c.n) : [];
  // What the check says about each reference (repeated, wrong DOI, no year …) stands on its own card.
  const refFindings = new Map((check?.findings || []).filter((f) => f.kind === 'reference').map((f) => [f.number, f]));
  const saidOf = (r) => { const f = refFindings.get(r.number); return f && f.quote && r.raw.slice(0, 40) !== f.quote.slice(0, 40) ? null : f || null; };
  const problems = refs.filter((r) => { const f = saidOf(r); return f ? !f.left : Boolean(r.state && r.state !== 'verified' && r.state !== 'could-not-check' && !check); });
  const usable = refs.map((r, idx) => ({ r, idx, tip: r.state && r.state !== 'verified' ? refSuggestion(r) : null }))
    .filter((x) => x.tip?.action === 'use' && x.tip.corrected);
  const unclear = refs.map((r, idx) => ({ r, idx })).filter((x) => x.r.state === 'could-not-check');
  const openRefs = (filter) => { setRefFilter(filter); goTo('references'); };
  /** Every reference whose published version was found, corrected in one go. */
  const useAll = () => {
    setConfirmAll(false);
    let current = getDoc(project.id, ms.name);
    if (!current) { setBatchMsg(noText().message); return; }
    const done = [];
    for (const { r, idx, tip } of usable) {
      try { current = applyFix(current, { kind: 'reference', number: r.number, raw: r.raw, text: tip.corrected, why: `Reference ${r.number}: published details` }).doc; done.push([idx, tip.corrected]); } catch { /* not found in the text */ }
    }
    if (done.length) {
      const step = saveDoc(project.id, current);
      markUsed(done);
      note({ id: `refs-new:${step?.id}`, line: 'references', kind: 'reference', en: `${done.length} references corrected`, ar: `صُحّح ${done.length} مراجع` }, { fix: { kind: 'many' }, steps: [step?.id], said: L('They use the published details now.', 'تستخدم الآن التفاصيل المنشورة.') });
    }
    const missed = usable.length - done.length;
    setBatchMsg(missed
      ? L(`${done.length} references now use the published details, as tracked changes. ${missed} could not be found in your text, so edit those one by one.`, `${done.length} مراجع تستخدم الآن التفاصيل المنشورة. تعذّر العثور على ${missed} في نصك، فعدّلها واحدًا واحدًا.`)
      : L(`All ${done.length} now use the published details, as tracked changes.`, `كلها (${done.length}) تستخدم الآن التفاصيل المنشورة كتعديلات متتبَّعة.`));
  };
  const recheckUnclear = () => retryUnanswered(unclear.map((x) => x.idx));
  const shownRefs = /^only:/.test(refFilter) ? refs.filter((r) => String(r.number) === refFilter.slice(5))
    : refFilter === 'problems' || (!refFilter && problems.length) ? problems
    : refFilter === 'scopus' ? dropped
    : refFilter === 'all' || !refFilter ? [...problems, ...refs.filter((r) => !problems.includes(r))]
      : refs.filter((r) => r.state === refFilter);
  const refSummary = (
    <div className="space-y-2">
      <p className="font-semibold">
        {a.referenceStats.total
          ? L(`${a.referenceStats.total} references found.`, `عدد المراجع: ${a.referenceStats.total}.`)
          : L('I found no reference list.', 'لم أجد قائمة مراجع.')}
      </p>
      {a.referenceStats.total > 0 && (
        <p className="muted text-[14px] leading-5">
          {L(`With a DOI: ${a.referenceStats.withDoi}. From the last five years: ${a.referenceStats.recent} of ${a.referenceStats.dated}.`,
            `لها DOI: ${a.referenceStats.withDoi}. من آخر خمس سنوات: ${a.referenceStats.recent} من ${a.referenceStats.dated}.`)}
        </p>
      )}
      {counts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {counts.map((c) => (
            <button key={c.id} type="button" onClick={() => openRefs(c.id)} className={`min-h-[34px] rounded-full border border-line px-3 text-[13px] font-semibold ${c.tone}`}>
              {c.n} {L(c.en, c.ar)}
            </button>
          ))}
        </div>
      )}
      {dropped.length > 0 && (
        <button type="button" onClick={() => openRefs('scopus')} className="flex w-full items-start gap-2 rounded-[14px] border border-red-200 bg-red-50 p-3 text-start text-[13px] font-semibold leading-5 text-red-800">
          {L(`${dropped.length} of your references are from journals Scopus has stopped indexing. See which, and decide whether to keep or replace them.`,
            `${dropped.length} من مراجعك من مجلات أوقفت Scopus فهرستها. اعرضها وقرر أن تبقيها أو تستبدلها.`)}
        </button>
      )}
      {a.referenceStats.total > 0 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={Boolean(checking)} onClick={checkAll} className={`${checks ? 'btn-soft' : 'mod-solid'} inline-flex min-h-[44px] items-center whitespace-nowrap justify-center gap-2 rounded-full px-4 text-[14px] font-semibold`}>
            {checking ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
            {checking ? L(`Checking ${checking}`, `أفحص ${checking}`) : checks ? L('Check again', 'افحص مجددًا') : L('Check them all', 'افحصها كلها')}
          </button>
          <button type="button" aria-expanded={takeRefs} onClick={() => setTakeRefs((v) => !v)} className="btn-soft min-h-[44px] px-4 text-[14px]">
            <Download size={16} aria-hidden="true" /> {L('Download the list', 'نزّل القائمة')}
          </button>
        </div>
      )}
      {confirmAll && usable.length > 0 && (
        <div className="space-y-2">
          <ChangePreview changes={usable.map(({ r, tip }) => ({ before: r.raw, after: tip.corrected }))} where={L(`${usable.length} references`, `${usable.length} مراجع`)} L={L} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={useAll} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Wand2 size={14} aria-hidden="true" /> {L(`Make these ${usable.length} changes`, `نفّذ هذه التعديلات الـ${usable.length}`)}</button>
            <button type="button" onClick={() => setConfirmAll(false)} className="btn-ghost min-h-[40px] px-3 text-[14px]">{L('Cancel', 'إلغاء')}</button>
          </div>
        </div>
      )}
      {batchMsg && <p className="text-[13px] font-semibold text-emerald-700">{batchMsg}</p>}
    </div>
  );
  const publish = project.pathway === 'publish';
  const steps = nextSteps(project.pathway, a, a.gaps);
  const kindName = a.kind === 'proposal' ? L('Research proposal', 'مقترح بحثي') : L('Manuscript or thesis', 'مخطوطة أو رسالة');

  const reviewEntry = useEntry(project.id);
  const reviewUnits = (reviewEntry?.review?.units || []).filter((u) => u.state !== 'skipped');
  const cover = an.coverage;
  // The sentence above the chapters is the sum of the chapter badges, counted once
  // from the same rows (reviewchapters.js): it used to be a second count and the two
  // disagreed on screen (15 above, 22 below, 18 Dec 2026).
  // The chapter list below reports its own total (FullReview), so the sentence and the
  // badges are one number from one place. Until it does, the review's own count stands.
  const [chapterTotal, setChapterTotal] = useState(null);
  const reviewWaiting = chapterTotal ?? cover.waiting;
  const reviewRead = reviewUnits.filter((u) => u.state === 'done').length;
  // Parts the review leaves as they are, named so a different count after a new upload is explained.
  const LEFT = { cover: ['the cover page', 'صفحة الغلاف'], contents: ['contents and lists', 'الفهارس والقوائم'], front: ['acknowledgements and declarations', 'الشكر والإقرارات'],
    references: ['references (checked in their own panel)', 'المراجع (تُفحص في لوحتها)'], appendix: ['appendices', 'الملاحق'], arabic: ['the Arabic part', 'الجزء العربي'] };
  const leftKinds = [...new Set((reviewEntry?.review?.units || []).filter((u) => u.state === 'skipped' && LEFT[u.skip]).map((u) => u.skip))];
  const leftOut = leftKinds.map((k) => LEFT[k][0]);
  const leftOutAr = leftKinds.map((k) => LEFT[k][1]);
  const facts = [
    [L('Document', 'المستند'), kindName],
    [L('Title', 'العنوان'), a.facts.title],
    [L('Design', 'التصميم'), a.design ? `${L(a.design.en, a.design.ar)} · ${a.design.guideline}` : L('Not stated', 'غير مذكور')],
    [L('Sample', 'العينة'), a.facts.sample ? `${a.facts.sample.count} ${a.facts.sample.who}`.trim() : ''],
    [L('Setting', 'المكان'), a.facts.places.join(', ')],
    [L('Period', 'الفترة'), a.facts.period],
    [L('Keywords', 'الكلمات المفتاحية'), a.facts.keywords.join(', ')],
    [L('Read', 'قُرئ'), [cover.parts ? L(`${cover.read} of ${cover.parts} parts`, `${cover.read} من ${cover.parts} أجزاء`) : '', an.refsTotal ? L(`${an.refsDone} of ${an.refsTotal} references`, `${an.refsDone} من ${an.refsTotal} مرجعًا`) : ''].filter(Boolean).join(', ')],
    [L('Left as it is', 'يُترك كما هو'), L(leftOut.join(', '), leftOutAr.join('، '))],
    [L('Length', 'الطول'), L(`${nowWords.toLocaleString()} words without references, ${a.sections.length} sections`, `${nowWords.toLocaleString()} كلمة بدون المراجع، ${a.sections.length} أقسام`)],
  ].filter(([, v]) => v);
  const unread = reviewUnits.filter((u) => u.state === 'failed').length;
  const [dataSets] = useStore('datasets', []);
  const [library] = useStore('library', []);
  const [chapterOpen, setChapterOpen] = useState('');
  const showDoc = (id) => { setFocus(id || ''); setEditor(true); };
  const tool = (to, en, ar, Icon = ArrowUpRight) => (
    <button key={to} type="button" onClick={() => onOpen(to)} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px] font-semibold">
      <Icon size={15} aria-hidden="true" /> {L(en, ar)}
    </button>
  );
  const leftNow = useStore(leftKey(project.id), {})[0] || {};
  const dataNow = useMemo(() => readyDataset(projectDataset(project, dataSets)), [project, dataSets]);
  const outcomeNow = useRoles(dataNow, currentText)[0].outcome;
  const chapterProps = { project, analysis: a, text: currentText, L, onApply: put, onCite: citeIn, undoer, dataset: dataNow, outcome: outcomeNow, leave: (id, on) => leaveFinding(project.id, id, on), isLeft: (id) => Boolean(leftNow[id]) };
  const refStatus = !refs.length
    ? L('No reference list found', 'لم أجد قائمة مراجع')
    : checking
      ? L(`Checking ${checking}`, `أفحص ${checking}`)
      : !checks
        ? L(`${refs.length} references, not checked yet`, `${refs.length} مراجع، لم تُفحص بعد`)
        : problems.length
          ? L(`${refs.length - problems.length} of ${refs.length} verified`, `${refs.length - problems.length} من ${refs.length} موثّقة`)
          : L(`All ${refs.length} verified`, `كلها موثّقة (${refs.length})`);
  const reviewStatus = !reviewEntry?.review
    ? (hasKey() ? L('Not started yet', 'لم تبدأ بعد') : L('Needs an AI key in Settings', 'يحتاج مفتاح ذكاء اصطناعي في الإعدادات'))
    : reviewEntry.review.status === 'done'
      ? L(`All ${reviewUnits.length} parts read`, `قُرئت الأجزاء الـ${reviewUnits.length}`)
      : L(`${reviewRead} of ${reviewUnits.length} parts read`, `قُرئ ${reviewRead} من ${reviewUnits.length} أجزاء`);

  /** A new version of the paper: read again, and analysed again from the start. */
  // A new version shows its own progress and error right under its button, in the page and in the sheet,
  // so the upload never fails without a word.
  const [version, setVersion] = useState({ busy: false, error: '', done: '' });
  const newVersion = async (file) => {
    if (!file) return;
    setVersion({ busy: true, error: '', done: '' });
    try {
      const { text, figures } = await withLimit(readManuscript(file));
      const clean = String(text || '').trim();
      if (clean.split(/\s+/).length < 80) throw new Error(L('That file has almost no text, so your paper was not replaced. If it is a scanned PDF, upload the Word file instead.', 'الملف يكاد يخلو من النص، فلم تُستبدل ورقتك. إن كان PDF ممسوحًا ضوئيًا فارفع ملف Word بدلًا منه.'));
      setStore(textKey(project.id), clean.slice(0, 400000));
      setStore(figuresKey(project.id), figures || {});
      dropDoc(project.id);
      updateProject(project.id, { manuscript: { name: file.name, at: Date.now(), analysis: analyseManuscript(clean, { name: file.name }), checks: null, ai: '' } });
      ensureDoc(project.id, file.name);
      if (hasKey()) startReview(project.id, { fresh: true, name: file.name });
      // The new file's own pages replace the old ones. A copy that cannot be saved to the account is still here.
      await keepOriginal(project.id, file).catch(() => {});
      setVersion({ busy: false, error: '', done: L(`${file.name} is your paper now. The review starts again on it.`, `${file.name} هو ورقتك الآن، وتبدأ المراجعة عليه من جديد.`) });
      setSheet('');
    } catch (err) { setVersion({ busy: false, error: uploadError(err, L), done: '' }); }
  };
  const versionNote = (
    <>
      {version.busy && <p className="muted flex items-center gap-1.5 text-[13px]"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {L('Reading the new version…', 'أقرأ النسخة الجديدة…')}</p>}
      {version.done && <p className="text-[13px] font-semibold text-emerald-700">{version.done}</p>}
      <ErrorNote error={version.error} />
    </>
  );

  // The readiness panel: gaps, then the reviewer's view of the whole paper. On the finish page.
  // The one check of the paper (lib/onecheck.js): every screen shows this list and this count.
  /** Suggestions put into the document in one save, each its own step so each can be undone alone. */
  const putRows = (before, rows) => {
    const steps = saveSteps(project.id, rows.map((r) => ({ doc: r.doc, label: r.label })));
    markItems(project.id, rows.map((r, i) => ({ r, i })).filter(({ r }) => r.f.kind === 'review').map(({ r, i }) => ({ key: r.f.unitKey, id: r.f.itemId, change: { status: 'in', edited: r.words, paraId: r.id, step: steps[i] } })));
    const kept = rows.map((r, i) => rowOf(r.f, { words: r.words || '', fix: r.fix, steps: [steps[i]], part: parts?.of(r.f) || '' }));
    addRows(project.id, ms.at, kept);
    lastPut.current = { rows, steps, before, after: rows[rows.length - 1].doc, keys: kept.map((r) => r.k) };
  };
  const putFinding = (f, how = {}) => {
    const before = getDoc(project.id, ms.name);
    if (!before) throw noText();
    const out = addOne(before, f, how);
    putRows(before, [{ f, fix: how.fix, ...out }]);
    setFocus(out.id);
    return { at: out.where, undo: undoer() };
  };
  const putFindings = async (list, { whole = false, look = false } = {}) => {
    const before = getDoc(project.id, ms.name);
    if (!before) throw noText();
    const out = await addInOne(project.id, before, list, { whole, look });
    // Something was typed or added while they were being put in: they are put into the document as it is now.
    const now = getDoc(project.id, ms.name);
    const fits = now === before ? out : { ...addAll(now, list, look ? lookFirst : readyToAdd) };
    if (fits.done.length) putRows(now, fits.done);
    return { ok: fits.done.length, failed: fits.failed.length, ids: fits.done.map((r) => r.f.id), undo: fits.done.length ? undoer() : null };
  };
  const undoPut = (what = lastPut.current) => {
    const { rows = [], steps: ids, before, after, keys = [] } = what;
    try { undoMany(project.id, ids, { before, after }); } catch (e) {
      // One of them was undone or changed again since: the others are taken back one by one.
      const still = readRows(project.id).filter((r) => keys.includes(r.k));
      if (!still.length) throw e;
      still.reverse().forEach(undoRow);
      return;
    }
    dropRows(project.id, keys);
    markItems(project.id, rows.filter((r) => r.f.kind === 'review').map((r) => ({ key: r.f.unitKey, id: r.f.itemId, change: { status: 'open', edited: r.f.item.edited, paraId: '', step: '' } })));
    if (what === lastPut.current) lastPut.current = { steps: [] };
    keepList(getDoc(project.id, ms.name));
  };
  // What was added stays in its list as a folded row: opened, it can be changed, undone or checked again.
  const [handledRaw] = useStore(handledKey(project.id), null);
  const stepIds = useMemo(() => new Set((reviewEntry?.history || []).map((h) => h.id)), [reviewEntry?.history]);
  const handled = useMemo(() => rowsNow(rowsIn(handledRaw, ms.at), stepIds, flatNow), [handledRaw, ms.at, stepIds, flatNow]);
  const [undoneRow, setUndoneRow] = useState(''); // a line that says it was done goes when its row is undone
  const saidNow = refSaid && refSaid.row === undoneRow && undoneRow ? null : refSaid;
  const undoRow = (row) => {
    const byWords = () => {
      const base = getDoc(project.id, ms.name);
      if (!base) throw noText();
      saveDoc(project.id, takeBack(base, row), { label: `Undone: ${row.en}` });
    };
    // Another change in the same paragraph holds the step back: then only these words are put back.
    if (!row.steps.length) byWords(); else try { undoMany(project.id, row.steps); } catch (e) { if (!row.single) throw e; byWords(); }
    if (row.review) markItem(project.id, row.review.key, row.review.id, { status: 'open', edited: row.review.edited ?? undefined, paraId: '', step: '' });
    dropRows(project.id, [row.k]);
    setUndoneRow(row.k);
    keepList(getDoc(project.id, ms.name));
  };
  const rewordRow = (row, words) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    const step = saveDoc(project.id, reword(base, row, words), { label: `Changed again: ${row.en}` });
    changeRow(project.id, row.k, { words, steps: [...row.steps, step?.id].filter(Boolean) });
    if (row.review) markItem(project.id, row.review.key, row.review.id, { edited: words });
  };
  // The drafts of a chapter keep what went in by their own key, and answer the same way.
  const drafted = { ...inserted, text: flatNow, recheck: (row) => record.recheck(row), reword: (key, row, words) => {
    const base = getDoc(project.id, ms.name);
    if (!base) throw noText();
    saveDoc(project.id, reword(base, row, words), { label: `Changed again: ${row.en}` });
    inserted.mark([[key, words]], row.words);
  } };
  const record = { rows: handled, text: flatNow, undo: undoRow, change: rewordRow, recheck: async (row) => recheck(row, await checkNow(project.id), flatText(getManuscriptText(project.id))) };
  const leaveOne = (f, on) => {
    if (f.kind === 'review' && on) markItem(project.id, f.unitKey, f.itemId, { status: 'skipped' });
    leaveFinding(project.id, f.id, on, f.quote);
    if (f.kind === 'review' && !on) markItem(project.id, f.unitKey, f.itemId, { status: 'open' });
  };
  /** The small tools a finding needs, shown on the finding itself and never in a second window. */
  const toolFor = (f) => {
    if (f.kind === 'ai-statement') return { en: 'Write it here', ar: 'اكتبه هنا', body: () => <AiStatementAdd project={project} L={L} onAdd={(text) => put({ kind: 'statement', heading: 'Use of artificial intelligence', text, why: 'AI-use statement' }, f)} /> };
    if (!f.gap) return null;
    const gap = f.as ? { ...f.gap, id: f.as } : f.gap;
    const [en, ar] = TOOL_WORDS[fixKind(gap.id)] || ['Fix it here', 'أصلحه هنا'];
    return { en, ar, body: () => <GapFix bare gap={gap} analysis={a} text={currentText} L={L} project={project} onApply={(c) => put(c, f)} onApplyMany={(c) => putMany(c, f)} onCite={(x, sentence, opts) => citeIn(x, sentence, opts, f)} onOpen={onOpen} undoer={undoer} onLeave={() => leaveOne(f, true)} dataset={dataNow} outcome={outcomeNow} /> };
  };
  /** A missing part written from the paper: what the paper does not say stays in [brackets]. */
  const writeFor = async (f) => {
    const item = { key: '1', en: f.en, section: f.fix?.section || 'methods' };
    return (await writeItems([item], currentText, 'STROBE', L))['1'] || f.fix.text;
  };
  const actionFor = (f) => {
    if (f.kind === 'reference') return { en: 'Open this reference', ar: 'افتح هذا المرجع', run: () => openRefs(f.number != null ? `only:${f.number}` : 'problems') };
    if (f.check === 'results' && f.to !== '/data' && !f.quote) return { en: 'See the analysis', ar: 'اعرض التحليل', run: () => onOpen('/analysis') };
    if (f.to) return { en: 'Open it', ar: 'افتحه', run: () => onOpen(f.to) };
    return { en: 'Edit it in the text', ar: 'عدّله في النص', run: () => showDoc(f.quote ? paraWith(f.quote) : '') };
  };
  const paraWith = (quote) => {
    const q = String(quote).replace(/\s+/g, ' ').trim().slice(0, 80);
    return (doc?.paras || []).find((p) => String(p.t === undefined ? p.o : p.t).replace(/\s+/g, ' ').includes(q))?.id || '';
  };
  const wholeReviews = (
    <Panel id="whole-reviews" icon={ClipboardCheck} title={L('Reviews of the whole paper', 'مراجعات للورقة كلها')} status={L('How a reviewer or an examiner would see it', 'كيف يراها المراجع أو الممتحن')}>
      {hasKey() && (
        <button type="button" onClick={() => (ms.ai ? setSheet('ai') : aiReview())} className="btn-soft inline-flex min-h-[44px] w-full items-center justify-center gap-2 text-[14px]">
          <Sparkles size={16} aria-hidden="true" /> {ms.ai ? L('Open the reviewer\'s report', 'افتح تقرير المراجع') : L('Get a reviewer\'s report with AI', 'احصل على تقرير مراجع بالذكاء الاصطناعي')}
        </button>
      )}
      <ClaudeReview project={project} L={L} arabic={arabic} onShow={showDoc} />
      <ExaminerPanel project={project} L={L} ar={arabic} onShow={showDoc} />
    </Panel>
  );
  const publishSteps = publish && steps.length > 0 && (
    <Panel id="publish-steps" icon={ClipboardCheck} title={L('Then, to publish it', 'ثم، لنشره')} status={L(`${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`, `${steps.length} خطوات`)}>
      <ul className="divide-y divide-line">
        {steps.map((st) => (
          <li key={st.id}>
            <button type="button" onClick={() => onOpen(st.to)} className="flex min-h-[44px] w-full items-center gap-2 text-start text-[14px] leading-5">
              <span className="min-w-0 flex-1">{L(st.en, st.ar)}</span>
              <ChevronRight size={16} className="shrink-0 text-slate-400 rtl:rotate-180" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
  const submitPapers = <SubmitPapers project={project} body={check?.body || currentText} refText={check?.refText || ''} title={a.facts.title || project.name} scope={`project:${project.id}`} L={L} startOpen={send} />;

  // What each chapter of the paper holds besides its review: the app's own checks and tools for that part.
  const chapterMain = (node) => (
    <>
      <ChapterVisuals node={node} doc={doc} projectId={project.id} L={L} onShow={showDoc} />
      {chapterOwn(node)}
    </>
  );
  const projectPapers = (Array.isArray(library) ? library : []).filter((p) => p && p.projectId === project.id && !p.retracted);
  const yearOfPaper = useMemo(() => paperYear(currentText, refs), [ms.at, refs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const checkBody = check?.body || '';
  const outOfOrder = useMemo(() => (check && docOrder(doc) ? outOfTurn(checkBody) : []), [Boolean(check), doc, checkBody]); // eslint-disable-line react-hooks/exhaustive-deps
  const chapterOwn = (node) => {
    const kind = node.kind || '';
    const ch = CHAPTERS.find((c) => c.id === kind && !['references', 'originality'].includes(c.id));
    return ch ? <ChapterTools id={kind} chapter={ch} {...chapterProps} bare /> : null;
  };
  // The chapters of the paper: the language page can be narrowed to one, and each line shows the tools of its own.
  const parts = useMemo(() => {
    if (!doc) return null;
    const tree = outline(doc).filter((n) => !HIDDEN.includes(n.kind) && n.kind !== 'references' && !n.arabic && !mostlyArabic(n.title || ''));
    const home = new Map(tree.flatMap((n) => allIds(n).map((id) => [id, n.key])));
    const kept = new Map();
    const of = (f) => {
      if (!kept.has(f.id)) kept.set(f.id, home.get(f.paraId) || home.get(f.unitIds?.[0]) || home.get(f.quote ? paraWith(f.quote) : '') || '');
      return kept.get(f.id);
    };
    // The chapters of each line, for the drafts and tools under it.
    const { node } = chaptersOf(doc);
    const lines = {};
    const named = new Set();
    for (const n of tree) { (lines[node.get(n.key)] ||= []).push(n.key); if (n.kind) named.add(n.kind); }
    return { list: tree.map((n) => ({ key: n.key, title: n.title || L('Your text', 'نصك') })), of, lines, named };
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const bodyNow = check?.body || '';
  const citedBy = (n) => citedIn(bodyNow, n, refs.length);
  const citeProblem = (check?.findings || []).find((f) => f.id === 'gap:cite-audit' && !f.left);
  // Everything about the references on one page: the check, what does not match the text, and one list.
  const orderProblem = (check?.findings || []).find((f) => f.id === 'refs-order' && !f.left && f.byApp);
  const refsPage = (on) => (
    <div className="space-y-3">
      <OrderHere gone={undoneRow} show={Boolean(orderProblem && !on.gone(orderProblem))} met={firstCited(bodyNow)} L={L} onOrder={() => { const r = orderRefs(); on.hide(orderProblem.id); return r; }} />
      <section className="space-y-2 rounded-[18px] border border-line bg-card p-4 shadow-card">
        {refSummary}
        {takeRefs && (
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => download('ris')} className="btn-primary min-h-[44px] px-4 text-[14px]"><Download size={16} aria-hidden="true" /> RIS</button>
              <button type="button" onClick={() => download('bib')} className="btn-soft min-h-[44px] px-4 text-[14px]">BibTeX</button>
              <button type="button" onClick={() => download('txt')} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Text', 'نص')}</button>
              <CopyButton text={referencesToText(refs)} label={L('Copy', 'نسخ')} />
            </div>
            <p className="muted text-[13px] leading-5">{L('RIS opens in Zotero, Mendeley and EndNote. Checked references carry the details found in Crossref.', 'يُفتح RIS في Zotero وMendeley وEndNote. تحمل المراجع المفحوصة التفاصيل الموجودة في Crossref.')}</p>
            <p className="mod-soft flex items-start gap-2 rounded-[14px] p-3 text-[13px] leading-5">
              <BookMarked size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{L(`All ${refs.length} are saved in this project's library, tagged "${PAPER_TAG}", so you can reuse, check and cite them.`, `كل المراجع الـ${refs.length} محفوظة في مكتبة هذا المشروع بوسم "${PAPER_TAG}" لتعيد استخدامها وفحصها والاستشهاد بها.`)}</span>
            </p>
          </div>
        )}
      </section>
      {saidNow?.at === 'audit' && <DoneLine key={saidNow.said} text={saidNow.said} undo={saidNow.undo} L={L} />}
      {citeProblem && (
        <section className="space-y-2" data-cite-problems>
          <h3 className="px-1 text-[16px] font-bold leading-6">{L('Citations and the list', 'الاستشهادات والقائمة')}</h3>
          <AuditFix analysis={a} sections={splitSections(currentText)} text={currentText} L={L} onApply={put} onCiteListed={citeListed} noNumbers={Boolean(orderProblem)} onOrder={() => setRefSaid({ at: 'audit', ...orderRefs() })} onRemove={(n) => setRefSaid({ at: 'audit', ...removeRef(n) })}
            left={leftNow} leave={(id) => leaveFinding(project.id, id, true)} />
          <button type="button" onClick={() => leaveOne(citeProblem, true)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Leave these as they are', 'اتركها كما هي')}</button>
        </section>
      )}
      <section className="space-y-3">
        <h3 className="px-1 text-[16px] font-bold leading-6">{problems.length ? L(`${problems.length} ${problems.length === 1 ? 'reference needs' : 'references need'} a look`, `${problems.length} مراجع تحتاج مراجعة`) : L('Your reference list', 'قائمة مراجعك')}</h3>
        {!checks && <p className="text-[14px]">{L('Check them all to see which match the published record.', 'افحصها كلها لترى أيها يطابق السجل المنشور.')}</p>}
        {(checks || dropped.length > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {[['all', L('All', 'الكل'), refs.length], ['problems', L('Need a look', 'تحتاج مراجعة'), problems.length], ['scopus', L('Dropped by Scopus', 'أوقفتها Scopus'), dropped.length], ...counts.map((c) => [c.id, L(c.en, c.ar), c.n])].filter(([, , n]) => n).map(([id, label, n]) => (
              <button key={id || 'all'} type="button" onClick={() => setRefFilter(id)} aria-pressed={(refFilter || (problems.length ? 'problems' : 'all')) === id}
                className={`min-h-[34px] rounded-full border px-3 text-[13px] ${(refFilter || (problems.length ? 'problems' : 'all')) === id ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>{label} {n}</button>
            ))}
          </div>
        )}
        {(usable.length > 0 || unclear.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {usable.length > 1 && !confirmAll && <button type="button" onClick={() => setConfirmAll(true)} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Wand2 size={14} aria-hidden="true" /> {L(`Use the published version for all ${usable.length}`, `استخدم النسخة المنشورة للـ${usable.length}`)}</button>}
            {unclear.length > 0 && <button type="button" disabled={Boolean(checking)} onClick={recheckUnclear} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">{checking ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} {L(`Check the ${unclear.length} unchecked again`, `أعد فحص الـ${unclear.length}`)}</button>}
          </div>
        )}
        {confirmAll && usable.length > 0 && (
          <div className="space-y-2">
            <ChangePreview changes={usable.map(({ r, tip }) => ({ before: r.raw, after: tip.corrected }))} where={L(`${usable.length} references`, `${usable.length} مراجع`)} L={L} />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={useAll} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Wand2 size={14} aria-hidden="true" /> {L(`Make these ${usable.length} changes`, `نفّذ هذه التعديلات الـ${usable.length}`)}</button>
              <button type="button" onClick={() => setConfirmAll(false)} className="btn-ghost min-h-[40px] px-3 text-[14px]">{L('Cancel', 'إلغاء')}</button>
            </div>
          </div>
        )}
        {refFilter === 'scopus' && <ScopusSource index={scopus} ar={arabic} />}
        {batchMsg && <p className="text-[13px] font-semibold text-emerald-700">{batchMsg}</p>}
        {refMsg && <p className="text-[13px] font-semibold text-emerald-700">{refMsg}</p>}
        <ol className="space-y-2" data-numerals="latin">
          {shownRefs.slice(0, refShow).map((r, place) => {
            const idx = refs.indexOf(r);
            const st = STATES.find(([id]) => id === r.state);
            const tip = r.state ? refSuggestion(r) : null;
            const said = saidOf(r);
            const cited = citedBy(r.number);
            const ring = !tip ? 'border-line' : tip.tone === 'bad' ? 'border-red-200' : tip.tone === 'warn' ? 'border-amber-200' : 'border-line';
            const q = encodeURIComponent((r.record?.titleMatched && r.record.title) || r.raw.slice(0, 200));
            return (
              <Fragment key={`${r.number}:${idx}`}>
              {/* The reference that stood here is gone: that is said where it was. */}
              {saidNow?.at === place && <li><DoneLine key={saidNow.said} text={saidNow.said} undo={saidNow.undo} onBack={() => setRefSaid(null)} L={L} /></li>}
              <li data-ref-card={r.number} className={`space-y-2 rounded-[16px] border bg-card p-3 text-[13px] leading-5 ${ring}`}>
                <p className="flex items-start gap-2">
                  <span className="muted w-6 shrink-0 text-end font-semibold">{r.number}.</span>
                  <span className="min-w-0 flex-1 break-words" dir="auto">{r.raw}</span>
                  {st && (st[0] === 'verified'
                    ? <CheckCircle2 size={16} className="shrink-0 text-emerald-700" aria-label={L(st[1], st[2])} />
                    : <span className={`shrink-0 text-[12px] font-semibold ${st[3]}`}>{L(st[1], st[2])}</span>)}
                </p>
                {verifiedNote(r) && <p className="muted ms-8 text-[12px]">{L(verifiedNote(r).en, verifiedNote(r).ar)}</p>}
                {/* The date this verdict was made, and that it is kept from that check: the same
                    words as the Verify page and the Library (developer review, 17 Dec 2026). */}
                {r.state && r.checkedAt && (
                  <div className="ms-8">
                    <VerdictProvenance verdict={r} L={L} busy={rechecking === idx || Boolean(checking)} onAgain={() => checkOne(idx)} />
                  </div>
                )}
                {scopusHit(scopus, r) && <div className="ms-8"><ScopusNote hit={scopusHit(scopus, r)} ar={arabic} paperYear={Number(refDetails(r).year) || null} /></div>}
                {editing?.idx === idx ? (
                  <div className="ms-8 space-y-2">
                    <textarea dir="auto" className="input min-h-[110px] text-[13px] leading-5" value={editing.text}
                      onChange={(e) => setEditing({ idx, text: e.target.value })} aria-label={L(`Reference ${r.number}`, `المرجع ${r.number}`)} />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={!editing.text.trim() || rechecking !== null} onClick={() => saveRefEdit(idx, editing.text)}
                        className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                        <Wand2 size={14} aria-hidden="true" /> {L('Put it in my document', 'ضعه في مستندي')}
                      </button>
                      {tip?.corrected && (
                        <button type="button" onClick={() => setEditing({ idx, text: tip.corrected })} className="btn-soft inline-flex min-h-[38px] items-center px-3 text-[13px]">
                          {L('Start from the published version', 'ابدأ من النسخة المنشورة')}
                        </button>
                      )}
                      <button type="button" onClick={() => setEditing(null)} className="btn-ghost inline-flex min-h-[38px] items-center px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
                    </div>
                  </div>
                ) : r.state !== 'verified' && !tip && (
                  <div className="ms-8">
                    <button type="button" onClick={() => setEditing({ idx, text: r.raw })} className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]">
                      <Pencil size={14} aria-hidden="true" /> {L('Edit', 'عدّل')}
                    </button>
                  </div>
                )}
                {said?.moreEn && !said.left && <p className="ms-8 text-[13px] font-semibold leading-5 text-red-800">{L(said.moreEn, said.moreAr)}.</p>}
                {editing?.idx !== idx && !said?.sameAs && tip?.action === 'search' && !tip.corrected && (
                  <div className="ms-8"><SimilarRefs entry={r} L={L} onUse={(rec, text) => { put({ kind: 'reference', number: r.number, raw: r.raw, text, why: `Reference ${r.number}: published details` }, refRow(r)); markUsed([[idx, text, rec]]); setRefMsg(L(`Reference ${r.number} now uses the paper you chose, as a tracked change.`, `المرجع ${r.number} يستخدم الآن الورقة التي اخترتها، كتعديل متتبَّع.`)); }} /></div>
                )}
                {editing?.idx !== idx && said && !said.left && r.state === 'verified' && !said.sameAs && (
                  <div className="ms-8 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setEditing({ idx, text: r.raw })} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><Pencil size={14} aria-hidden="true" /> {L('Edit', 'عدّل')}</button>
                    <RemoveRef number={r.number} cited={cited} L={L} onRemove={(n, to) => setRefSaid({ at: place, ...removeRef(n, to) })} />
                    <button type="button" onClick={() => leaveOne(said, true)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Leave it', 'اتركه')}</button>
                  </div>
                )}
                {editing?.idx !== idx && said?.sameAs && !said.left && (
                  <div className="ms-8 flex flex-wrap gap-2">
                    <RemoveRef number={r.number} into={said.sameAs} cited={cited} L={L} onRemove={(n, to) => setRefSaid({ at: place, ...removeRef(n, to) })} />
                    <button type="button" onClick={() => leaveOne(said, true)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Leave it', 'اتركه')}</button>
                  </div>
                )}
                {editing?.idx !== idx && !said?.sameAs && tip && r.state !== 'verified' && (
                  <div className="ms-8 space-y-2">
                    <p className="text-[13px] leading-5">{L(tip.en, tip.ar)}</p>
                    {tip.lines.length > 0 && (
                      <ul className="space-y-0.5">
                        {tip.lines.map((line) => <li key={line} className="text-[12px] font-semibold text-red-700" dir="ltr">{line}</li>)}
                      </ul>
                    )}
                    {tip.corrected && <ChangePreview changes={[{ before: r.raw, after: tip.corrected }]} where={L(`reference ${r.number}`, `المرجع ${r.number}`)} L={L} />}
                    <div className="flex flex-wrap gap-2">
                      {tip.action === 'use' && tip.corrected && (
                        <button type="button" onClick={() => { try { put({ kind: 'reference', number: r.number, raw: r.raw, text: tip.corrected, why: `Reference ${r.number}: published details` }, refRow(r)); markUsed([[idx, tip.corrected]]); setRefMsg(L(`Reference ${r.number} now uses the published details, as a tracked change.`, `المرجع ${r.number} يستخدم الآن التفاصيل المنشورة كتعديل متتبَّع.`)); } catch (e) { setRefMsg(e.message || String(e)); } }}
                          className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                          <Wand2 size={14} aria-hidden="true" /> {L('Use it in my document', 'استخدمها في مستندي')}
                        </button>
                      )}
                      {['search', 'use', 'recheck'].includes(tip.action) && (
                        <a href={`https://pubmed.ncbi.nlm.nih.gov/?term=${q}`} target="_blank" rel="noopener noreferrer" className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]">
                          <Search size={14} aria-hidden="true" /> PubMed
                        </a>
                      )}
                      {(tip.action === 'search' || tip.action === 'recheck') && (
                        <a href={`https://scholar.google.com/scholar?q=${q}`} target="_blank" rel="noopener noreferrer" className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]">
                          <ExternalLink size={14} aria-hidden="true" /> Google Scholar
                        </a>
                      )}
                      <button type="button" onClick={() => setEditing({ idx, text: r.raw })} className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]">
                        <Pencil size={14} aria-hidden="true" /> {L('Edit', 'عدّل')}
                      </button>
                      {tip.mark && (
                        <button type="button" onClick={() => markChecked(idx)} className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]">
                          <CheckCircle2 size={14} aria-hidden="true" /> {L('I opened it, it is right', 'فتحته، وهو صحيح')}
                        </button>
                      )}
                      <RemoveRef number={r.number} cited={cited} L={L} onRemove={(n, to) => setRefSaid({ at: place, ...removeRef(n, to) })} />
                      {said && !said.left && <button type="button" onClick={() => leaveOne(said, true)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Leave it', 'اتركه')}</button>}
                    </div>
                  </div>
                )}
              </li>
              </Fragment>
            );
          })}
          {typeof saidNow?.at === 'number' && saidNow.at >= Math.min(shownRefs.length, refShow) && <li><DoneLine key={saidNow.said} text={saidNow.said} undo={saidNow.undo} onBack={() => setRefSaid(null)} L={L} /></li>}
        </ol>
        {shownRefs.length > refShow && <button type="button" onClick={() => setRefShow((n) => n + 25)} className="btn-soft min-h-[46px] w-full text-[14px]">{L(`Show more (${shownRefs.length - refShow} left)`, `اعرض المزيد (بقي ${shownRefs.length - refShow})`)}</button>}
      </section>
      <PanelTools title={L('More reference tools', 'أدوات أخرى للمراجع')}>
        {tool('/citation', 'Citation studio', 'الاستشهاد والمراجع')}
        {tool('/literature', 'Search newer evidence', 'ابحث عن أدلة أحدث', Search)}
      </PanelTools>
    </div>
  );
  // The list of abbreviations and the Arabic abstract are made ready on their own line and put in from there.
  const panelOf = (id) => {
    const f = (check?.findings || []).find((x) => x.id === id);
    return {
      doc, finding: f, L, onShow: showDoc, onLeave: (on) => leaveOne(f || { id, kind: 'panel', quote: '' }, on),
      onPut: (fn, label) => {
        const before = getDoc(project.id, ms.name);
        if (!before) throw noText();
        const out = fn(before);
        const steps = [saveDoc(project.id, out.doc, { label })?.id || ''];
        lastPut.current = { steps, before, after: out.doc, keys: [] };
        if (out.id) setFocus(out.id);
        return { undo: undoer() };
      },
    };
  };
  const asksFor = (id) => Boolean(guideOf(project, 'thesis')?.parts.some((x) => x.id === id));
  const documentCheck = (
    <DocumentCheck check={check} L={L} name={a.facts.title || project.name} doc={doc} paper={{ title: a.facts.title, design: a.design?.en }}
      scope={project.id} put={putFinding} putAll={putFindings} order={orderRefs} tool={toolFor} leave={leaveOne} action={actionFor} record={record}
      layers={layers} saveLayers={saveLayers} onOpen={onOpen}
      line={section} onLine={goTo} parts={parts}
      write={writeFor}
      lineExtra={{ front: <><ArabicAbstract projectId={project.id} {...panelOf('arabic-abstract')} wanted={asksFor('arabic')} /><JournalTest body={check?.body || currentText} L={L} /></>, results: <><ProjectData project={project} L={L} onOpen={onOpen} slim />{dataNow && <MainOutcome dataset={dataNow} text={currentText} L={L} onOpen={onOpen} />}</>, language: lineOfPage(section) === 'language' && <FullReview project={project} L={L} onShow={showDoc} clean only="" /> }}
      restOf={{ references: (f) => f.kind !== 'reference' && f.id !== 'gap:cite-audit' && !(f.id === 'refs-order' && f.byApp) }}
      lineBody={{
        abbreviations: () => <AbbreviationList {...panelOf('abbr-list')} asked={asksFor('abbreviations')} />,
        references: (l, on) => refsPage(on),
        sources: (l, on) => (
          <SourcesPage scope={project.id} text={currentText} title={a.facts.title || project.name} saved={projectPapers} year={yearOfPaper} L={L} onCite={citeNow} record={record}
            onEdit={(sentence, words, f) => putFinding({ ...f, id: f.id, check: 'sources', kind: 'claim', quote: placeOf((doc?.paras || []).map((p) => (p.t === undefined ? p.o : p.t)), sentence), en: 'Sentence changed', ar: 'عُدّلت الجملة' }, { words })}
            items={l.findings.filter((f) => !f.left).map((f) => ({ f, text: f.quote, need: f.need, leave: () => leaveOne(f, true) }))} left={l.findings.filter((f) => f.left)} on={on}
            order={<OrderHere gone={undoneRow} show={outOfOrder.length > 0} met={firstCited(check.body || '')} L={L} onOrder={orderRefs} />} />
        ),
      }}
      lineAfter={{
        [section]: section && parts?.lines[section] && [
          // A paper whose introduction is only its question and justification has no chapter of that name: what it should say is shown all the same.
          !parts.named.has(section) && CHAPTERS.some((c) => c.id === section) && <div key="line-tools">{chapterOwn({ kind: section })}</div>,
          ...parts.lines[section].map((key) => <FullReview key={key} project={project} L={L} onShow={showDoc} clean only={key} main={(node) => (node.kind === 'results' ? <ChapterVisuals node={node} doc={doc} projectId={project.id} L={L} onShow={showDoc} /> : chapterMain(node))} />)],
      }} copy={page === 'check'} />
  );
  const origSaved = ms.originality && ms.originality.at === ms.at ? ms.originality : null;
  const origThin = Boolean(origSaved && origSaved.refs != null && origSaved.judged === false);
  const origResult = getStore(originalityKey(project.id), null);
  const origPlain = origResult && origResult.at === ms.at ? originalityPlain(origResult) : null;

  const factList = (
    <dl className="mt-3 divide-y divide-line border-t border-line">
      {facts.map(([k, v]) => (
        <div key={k} className="flex gap-3 py-1.5 text-[13px] leading-5">
          <dt className="muted w-24 shrink-0">{k}</dt>
          <dd className="min-w-0 flex-1 break-words" dir="auto">{v}</dd>
        </div>
      ))}
    </dl>
  );
  const paperCard = (
    <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><FileText size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="muted text-[12px] font-semibold uppercase tracking-wide">{L('Your paper', 'ورقتك')}</p>
          <p className="text-[15px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{a.facts.title || ms.name}</p>
          <p className="muted text-[13px] leading-5">
            {[kindName, a.design ? L(a.design.en, a.design.ar) : '', L(`${nowWords.toLocaleString()} words without references`, `${nowWords.toLocaleString()} كلمة بدون المراجع`)].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => showDoc('')} className="mod-solid inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-semibold">
          <FilePenLine size={18} aria-hidden="true" /> {edits ? L(`${edits} tracked ${edits === 1 ? 'change' : 'changes'}`, `${edits} تعديلات متتبَّعة`) : L('Open and edit', 'افتح وعدّل')}
        </button>
          <button type="button" onClick={() => setSheet('files')} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-1.5 px-3 text-[14px]">
            <Download size={16} aria-hidden="true" /> {L('Download', 'نزّل')}
          </button>
      </div>
      <ErrorNote error={error} />
    </section>
  );

  const PART = {
    references: ['References', 'المراجع'],
    sections: ['Sections', 'الأقسام'],
    originality: ['Originality', 'الأصالة'],
  };
  const originalityStopped = an.originality === 'stopped' && an.originalityFailure ? (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status">
      <span className="min-w-0 flex-1">{L(an.originalityFailure.en, an.originalityFailure.ar)}</span>
      {!an.originalityFailure.limit && <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => retryOriginality(project.id)}>{L('Try again', 'حاول مجددًا')}</button>}
    </div>
  ) : null;
  // "Analysed" is every part read and every reference checked (reviewcoverage.js), never a
  // counter that reached its total because the unread parts were dropped from it.
  const refLine = an.refsTotal ? L(`${an.refsDone} of ${an.refsTotal} references checked`, `${an.refsDone} من ${an.refsTotal} مرجعًا مفحوصة`) : '';
  const notReadLine = cover.unreadTitles.length
    ? L(`Not read yet: ${cover.unreadTitles.join(', ')}.`, `لم يُقرأ بعد: ${cover.unreadTitles.join('، ')}.`)
    : '';
  const whyPartial = !cover.parts
    ? L('The review of your paper has not started, so nothing in it has been read.', 'لم تبدأ مراجعة بحثك، فلم يُقرأ منه شيء.')
    : an.needsKey
    ? L('The language and content review needs an AI key. Add it in Settings, then read the rest.', 'مراجعة اللغة والمحتوى تحتاج مفتاح ذكاء اصطناعي. أضفه في الإعدادات ثم اقرأ الباقي.')
    : an.review?.status === 'needs-key'
      ? L(`The review stopped: ${an.review.error || 'the AI key was refused'}. Read the rest when it is fixed.`, `توقفت المراجعة: ${an.review.error || 'رُفض مفتاح الذكاء الاصطناعي'}. اقرأ الباقي بعد إصلاحه.`)
      : an.review?.status === 'paused'
        ? L(`The review paused after ${cover.read} of ${cover.parts} parts. Read the rest to finish it.`, `توقفت المراجعة بعد ${cover.read} من ${cover.parts} أجزاء. اقرأ الباقي لتكتمل.`)
        : cover.failed
          ? L(`${cover.failed === 1 ? 'One part was' : `${cover.failed} parts were`} not read because the AI did not answer.`, `لم يُقرأ ${cover.failed === 1 ? 'جزء واحد' : `${cover.failed} أجزاء`} لأن الذكاء الاصطناعي لم يُجب.`)
          : L('The rest has not been read yet.', 'لم يُقرأ الباقي بعد.');
  // A partial reading says so, with what was read, what was not, and the action that finishes it.
  const partialCard = (
    <section data-testid="analysis-partial" className="rounded-[20px] border border-amber-300 bg-amber-50 p-4 shadow-card" role="status">
      <p className="flex items-start gap-2 text-[15px] font-bold leading-6 text-amber-900">
        <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{L('Not analysed yet: only part of your paper has been read.', 'لم يُحلَّل بعد: قُرئ جزء من بحثك فقط.')}</span>
      </p>
      <p className="mt-1 text-[13px] leading-5 text-amber-900" data-testid="analysis-partial-read">
        {cover.parts === 0
          ? L(`No part of your paper has been read yet${refLine ? `, and ${refLine}` : ''}.`, `لم يُقرأ أي جزء من بحثك بعد${refLine ? `، و${refLine}` : ''}.`)
          : L(`Read so far: ${cover.read} of ${cover.parts} ${cover.parts === 1 ? 'part' : 'parts'}${refLine ? `, and ${refLine}` : ''}.`,
            `قُرئ حتى الآن: ${cover.read} من ${cover.parts} أجزاء${refLine ? `، و${refLine}` : ''}.`)}
      </p>
      {notReadLine && <p className="mt-1 text-[13px] leading-5 text-amber-900" data-testid="analysis-partial-unread">{notReadLine}</p>}
      <p className="mt-1 text-[13px] leading-5 text-amber-900">{whyPartial}</p>
      <p className="muted mt-1 text-[12px] leading-5">
        {L('The list above fills in as each part is read. The count above is what the checks have found so far, and it can grow.', 'تمتلئ القائمة أعلاه مع قراءة كل جزء. العدد أعلاه هو ما وجدته الفحوص حتى الآن، وقد يزيد.')}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {an.needsKey ? (
          <button type="button" onClick={() => onOpen('/settings')} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
            {L('Add an AI key in Settings', 'أضف مفتاح ذكاء اصطناعي في الإعدادات')}
          </button>
        ) : (
          <button type="button" onClick={() => startReview(project.id, { name: ms?.name || '' })} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
            <Sparkles size={16} aria-hidden="true" /> {L('Read the rest', 'اقرأ الباقي')}
          </button>
        )}
        {hasKey() && (confirmFresh ? (
          <span className="flex flex-wrap items-center gap-2 text-[13px] text-amber-900">
            {L('Read the whole document again? What is already in your document stays.', 'أقرأ المستند كله مجددًا؟ ما أُضيف إلى مستندك يبقى.')}
            <button type="button" onClick={() => { setConfirmFresh(false); startReview(project.id, { fresh: true, name: ms?.name || '' }); }} className="btn-soft min-h-[38px] px-3 text-[13px]">{L('Yes, again', 'نعم، مجددًا')}</button>
            <button type="button" onClick={() => setConfirmFresh(false)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmFresh(true)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">
            <RefreshCw size={16} aria-hidden="true" /> {L('Read the whole document again', 'اقرأ المستند كله مجددًا')}
          </button>
        ))}
      </div>
    </section>
  );
  const analysisCard = cover.complete ? (
    <div className="space-y-2">
      <p className="flex items-center gap-2 px-1 text-[13px] font-semibold text-emerald-700">
        <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
        {cover.inDocument > 0 && cover.waiting === 0
            ? L(`Your research is analysed. All ${cover.inDocument} ${cover.inDocument === 1 ? 'suggestion is' : 'suggestions are'} in your document.`, `حُلّل بحثك. كل الاقتراحات (${cover.inDocument}) في مستندك.`)
            : cover.waiting === 0
              ? L(`Your research is analysed. Nothing needed changing: the review of all ${cover.parts} ${cover.parts === 1 ? 'part' : 'parts'} found no suggestion.`, `حُلّل بحثك. لم يحتج شيء إلى تغيير: مراجعة الأجزاء الـ${cover.parts} كلها لم تجد اقتراحًا.`)
              // The number of suggestions is stated by the chapter list itself, beside the chapters
              // it counts (FullReview), so this sentence never carries a second count.
              : L('Your research is analysed.', 'حُلّل بحثك.')}
      </p>
      {/* What was read, beside the claim that it was analysed: the reader can check the sentence. */}
      <p className="muted px-1 text-[12px] leading-5" data-testid="analysis-read">
        {L(`Read: all ${cover.parts} ${cover.parts === 1 ? 'part' : 'parts'} of your paper${refLine ? `, and ${refLine}` : ''}.`,
          `قُرئ: كل أجزاء بحثك (${cover.parts})${refLine ? `، و${refLine}` : ''}.`)}
      </p>
      {leftOut.length > 0 && (
        <p className="muted px-1 text-[12px] leading-5" data-testid="left-out">
          {L(`Counted in the word count, not reviewed: ${leftOut.join(', ')}. These are left as they are.`, `تُحسب في عدد الكلمات ولا تُراجع: ${leftOutAr.join('، ')}. تبقى كما هي.`)}
        </p>
      )}
      {/* Sections the AI gave up on count as finished so the bar reaches 100%; say so and offer to read them again (review 1.0.55). */}
      {unread > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status">
          <span className="min-w-0 flex-1">{L(`${unread === 1 ? 'One section was' : `${unread} sections were`} not read because the AI did not answer. Their suggestions are missing.`, `لم يُقرأ ${unread === 1 ? 'قسم واحد' : `${unread} أقسام`} لأن الذكاء الاصطناعي لم يُجب، فاقتراحاتها ناقصة.`)}</span>
          <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => startReview(project.id, { name: ms?.name || '' })}>{L('Try again', 'حاول مجددًا')}</button>
        </div>
      )}
    </div>
  ) : an.review?.status === 'running' ? (
    <section className="rounded-[20px] border border-line bg-card p-4 shadow-card" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2 text-[16px] font-bold">
          <Loader2 size={18} className="shrink-0 animate-spin text-brand-700" aria-hidden="true" />
          {L('Analysing your research', 'أحلّل بحثك')}
        </p>
        <p className="shrink-0 text-[22px] font-bold leading-none" dir="ltr">{an.pct}%</p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={an.pct}>
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${an.pct}%` }} />
      </div>
      <p className="muted mt-2 text-[13px] leading-5">
        {L(`${an.done} of ${an.total} checks`, `${an.done} من ${an.total} فحصًا`)}
        {' · '}
        {an.parts.filter((pt) => pt.id !== 'originality').map((pt) => (pt.stopped ? `${L(PART[pt.id][0], PART[pt.id][1])} ${L('stopped', 'توقف')}` : `${L(PART[pt.id][0], PART[pt.id][1])} ${pt.done}/${pt.total}`)).join(' · ')}
      </p>
      {(() => {
        // What it is doing now, a rough time left, and a way to pause (owner's test, 2026-12-16:
        // "stuck at 89% for minutes with no ETA or cancel").
        const parts = Object.fromEntries(an.parts.map((pt) => [pt.id, pt]));
        const wait = reviewLive?.wait && reviewLive.wait.until > Date.now() ? reviewLive.wait : null;
        const unit = reviewLive?.unit ? an.units.find((u) => u.key === reviewLive.unit) : null;
        let now;
        if (wait) now = L(`${wait.reason && /[.!?]$/.test(wait.reason.trim()) ? wait.reason.trim() : 'The AI is busy.'} Trying again in ${Math.ceil((wait.until - Date.now()) / 1000)} s.`, `الذكاء الاصطناعي مشغول. أحاول مجددًا بعد ${Math.ceil((wait.until - Date.now()) / 1000)} ث.`);
        else if (unit) now = L(`Now reading: ${unit.title || 'the opening pages'}`, `أقرأ الآن: ${unit.title || 'الصفحات الأولى'}`);
        else if (parts.references && parts.references.done < parts.references.total) now = L(`Now checking references: ${parts.references.done + 1} of ${parts.references.total}`, `أراجع المراجع الآن: ${parts.references.done + 1} من ${parts.references.total}`);
        // Only while the check really runs, with what it is reading (review 1.0.55: it said this for ever).
        else if (an.originality === 'running') now = an.originalityStep ? L(`Now comparing your wording with your references: ${an.originalityStep.en}`, `أقارن صياغتك بمراجعك الآن: ${an.originalityStep.ar}`) : L('Now comparing your wording with your references', 'أقارن صياغتك بمراجعك الآن');
        else if (an.review?.asking?.usedUp) now = `Paused: ${an.review.asking.reason}${an.review.asking.later ? ' The review finishes by itself then.' : ''}`;
        else if (an.review?.asking) now = an.review.asking.from ? L('Paused: your own AI key is not answering, and nothing else reads your paper without your yes.', 'متوقفة: مفتاحك لا يجيب، ولا يقرأ ورقتك شيء آخر من دون موافقتك.') : L('Waiting for your yes: the free AI reads your paper only if you agree.', 'بانتظار موافقتك: لا يقرأ الذكاء المجاني ورقتك إلا إذا وافقت.');
        else if (an.review?.status === 'paused') now = L('Paused. Nothing was lost.', 'متوقفة مؤقتًا. لم يضع شيء.');
        else if (an.review?.status === 'running' && !reviewLive) now = L('The section review is not moving. Try again to carry on from where it stopped.', 'مراجعة الأقسام متوقفة. اضغط حاول مجددًا لتتابع من حيث توقفت.');
        const stamps = an.units.map((u) => u.at).filter(Boolean).sort((a, b) => a - b);
        const left = an.units.filter((u) => u.state === 'waiting' || u.state === 'working').length;
        let eta = '';
        if (stamps.length >= 3 && left) {
          const each = (stamps[stamps.length - 1] - stamps[0]) / (stamps.length - 1);
          const mins = Math.max(1, Math.round((each * left) / 60000));
          eta = L(`About ${mins} min left for the sections.`, `بقي نحو ${mins} دقيقة للأقسام.`);
        }
        const running = an.review?.status === 'running';
        const paused = an.review?.status === 'paused';
        // Saved as running but nothing is reading in this app (it stopped, or the paper reached this
        // device after the app opened): offer to carry on instead of a spinner that never moves (review 1.0.55).
        const stalled = running && !reviewLive;
        // Stopped on an AI error although a key is set (the provider failed): try again without a trip to Settings.
        const keyStop = an.review?.status === 'needs-key' && !an.needsKey;
        return (
          <div className="mt-2 space-y-2">
            {now && <p className="text-[14px] font-semibold leading-5" dir="auto">{now}{eta && <span className="muted font-normal"> {eta}</span>}</p>}
            <div className="flex flex-wrap gap-2">
              {wait && <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => tryNow(project.id)}>{L('Try now', 'حاول الآن')}</button>}
              {running && !stalled && <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => pauseReview(project.id)}>{L('Pause the analysis', 'أوقف التحليل مؤقتًا')}</button>}
              {(stalled || keyStop) && <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => startReview(project.id, { name: ms?.name || '' })}>{L('Try again', 'حاول مجددًا')}</button>}
              {paused && !an.review?.asking && <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => startReview(project.id, { name: ms?.name || '' })}>{L('Carry on', 'تابع')}</button>}
            </div>
            {reviewLive?.note && <p className="text-[13px] leading-5" dir="auto">{reviewLive.note}</p>}
          </div>
        );
      })()}
      <p className="muted mt-1 text-[12px] leading-4">{L('References, language, citations and results, checked once in the background. Each chapter opens as soon as its review is done.', 'المراجع واللغة والاستشهادات والنتائج، تُفحص مرة واحدة في الخلفية. يُفتح كل فصل فور انتهاء مراجعته.')}</p>
      {an.needsKey && (
        <button type="button" onClick={() => onOpen('/settings')} className="mod-ink mt-2 text-[13px] font-semibold underline">
          {L('Add an AI key in Settings to include the language and content review', 'أضف مفتاح ذكاء اصطناعي في الإعدادات لتشمل مراجعة اللغة والمحتوى')}
        </button>
      )}
      {an.review?.status === 'needs-key' && !an.needsKey && (
        <p className="mt-2 text-[13px] leading-5 text-amber-700">{L(`The review stopped: ${an.review.error || 'the AI key was refused'}. Try again, or check the AI in Settings.`, `توقفت المراجعة: ${an.review.error || 'رُفض مفتاح الذكاء الاصطناعي'}. حاول مجددًا، أو راجع الذكاء الاصطناعي في الإعدادات.`)}</p>
      )}
    </section>
  ) : partialCard;

  // Whether the wording is close to published papers matters before it is sent, so it stands here and not among the faults (phone test, 25 Dec 2026).
  const originalityPanel = (
    <Panel id="originality" icon={ScanSearch} title={L('Before you submit: does your wording match other papers?', 'قبل الإرسال: هل تطابق صياغتك أوراقًا أخرى؟')}
      status={an.originality === 'running' ? L('Comparing now', 'تجري المقارنة الآن') : origPlain ? L(origPlain.en, origPlain.ar) : L('Not compared yet', 'لم تُقارن بعد')}>
      {/* Thin coverage is never shown as a finished originality check (testers on 1.0.68: 7 of 69 read, "analysis finished"). */}
      {origThin && (an.originality === 'running' ? (
        // The hundred seconds this takes are visible: what it is doing, the count it started from,
        // and a button that cannot be pressed again (tester on 1.0.174: the panel sat unchanged).
        <div className="rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status" aria-live="polite" data-testid="originality-running">
          <p className="flex items-start gap-2">
            <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-brand-700" aria-hidden="true" />
            <span className="min-w-0 flex-1">{L(`Reading the rest of your references now. This check started from ${origSaved.read} of ${origSaved.refs} ${plural(origSaved.refs, 'reference', 'references')} read.`,
              `أقرأ بقية مراجعك الآن. بدأ هذا الفحص وقد قُرئ ${origSaved.read} من ${origSaved.refs} مرجعًا.`)}</span>
          </p>
          {an.originalityStep && <p className="mt-1 ps-6 text-[12px] leading-5" data-testid="originality-step">{L(an.originalityStep.en, an.originalityStep.ar)}</p>}
          <div className="mt-2">
            <button type="button" disabled aria-busy="true" className="btn-soft inline-flex min-h-[40px] cursor-progress items-center gap-1.5 px-3 text-[14px] opacity-70">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {L('Reading…', 'أقرأ…')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status" data-testid="originality-thin">
          <span className="min-w-0 flex-1">{L(`Originality is not judged yet: ${origSaved.read} of ${origSaved.refs} ${plural(origSaved.refs, 'reference', 'references')} could be read. Reading again keeps these and adds the rest it can reach.`, `لم يُحكم على الأصالة بعد: قُرئ ${origSaved.read} من ${origSaved.refs} مرجعًا. القراءة مجددًا تحتفظ بهذه وتضيف ما يمكن الوصول إليه من الباقي.`)}</span>
          <button type="button" className="btn-soft min-h-[40px] px-3 text-[14px]" onClick={() => retryOriginality(project.id)}>{L('Read the rest', 'اقرأ الباقي')}</button>
        </div>
      ))}
      {originalityStopped}
      <ChapterTools id="originality" chapter={CHAPTERS.find((c) => c.id === 'originality')} {...chapterProps} />
    </Panel>
  );

  const finishButton = onPage && (
    <button type="button" onClick={() => onPage('finish')} className="flex min-h-[64px] w-full items-center gap-3 rounded-[18px] border border-line bg-card px-4 py-3 text-start shadow-card">
      <span className="mod-soft grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><Download size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{L('Download your paper', 'نزّل ورقتك')}</span>
        <span className="muted block text-[13px] leading-5">{L('The clean copy, the tracked changes, and the health report for your supervisor', 'النسخة النظيفة، والتعديلات المتتبَّعة، وتقرير صحة الورقة لمشرفك')}</span>
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </button>
  );

  const guide = guideOf(project, 'thesis');
  const guideButton = (
    <button type="button" onClick={() => setSheet('guide')} data-guide-open className="flex min-h-[64px] w-full items-center gap-3 rounded-[18px] border border-line bg-card px-4 py-3 text-start shadow-card">
      <span className="mod-soft grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><BookOpenCheck size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{guide ? L('Your thesis guideline', 'دليل رسالتك') : L('Upload your thesis guideline', 'ارفع دليل الرسالة')}</span>
        <span className="muted block text-[13px] leading-5 [overflow-wrap:anywhere]">{guide ? guide.name : L('PDF or Word from your faculty: the paper then follows it', 'PDF أو Word من كليتك: فتلتزم به الورقة')}</span>
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </button>
  );

  const menuRow = (Icon, name, more, run, extra = {}) => (
    <button type="button" onClick={run} className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash" {...extra}>
      <Icon size={20} className="mod-ink shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{name}</span>
        {more && <span className="muted block text-[13px] leading-5">{more}</span>}
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </button>
  );

  return (
    <PreviewContext.Provider value={preview}>
    <InsertedContext.Provider value={drafted}>
      {page === 'compact' && paperCard}

      {page === 'check' && !section && (
        <>
          {documentCheck}
          <FreeAiAsk project={project} asking={an.review?.asking} L={L} />
          {!cover.complete && analysisCard}
          {originalityPanel}
          {submitPapers}
          {wholeReviews}
        </>
      )}

      {page !== 'compact' && <ErrorNote error={error} />}
      {section && page !== 'finish' && page !== 'compact' && documentCheck}

      {page === 'enhance' && !section && (
        <>
          {documentCheck}
          <FreeAiAsk project={project} asking={an.review?.asking} L={L} />
          {/* A finished reading is said in the menu; here only what still waits for something. */}
          {(!cover.complete || unread > 0) && analysisCard}
          <FullReview project={project} L={L} onShow={showDoc} clean only="none" />
          {guideButton}
          {finishButton}
        </>
      )}

      {page === 'finish' && (
        <>
          <h2 className="px-1 text-[20px] font-bold leading-7">{L('Download your paper', 'نزّل ورقتك')}</h2>
          <section className="space-y-3 rounded-[20px] border border-line bg-card p-4 shadow-card">
            <FinalDocument project={project} L={L} onShow={(id) => showDoc(id)} />
            <label className="btn-soft flex min-h-[48px] cursor-pointer items-center justify-center gap-2 px-4 text-[14px]">
              <RefreshCw size={16} aria-hidden="true" /> {L('Upload a new version', 'ارفع نسخة جديدة')}
              <input type="file" accept={PAPER_ACCEPT} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; newVersion(file); }} />
            </label>
            {versionNote}
          </section>
          <Panel id="health" icon={HeartPulse} title={L('Paper health report for your supervisor', 'تقرير صحة الورقة لمشرفك')} status={L('One page, in English or Arabic, to share as an image or PDF', 'صفحة واحدة بالعربية أو الإنجليزية، تشاركها صورةً أو PDF')}>
            <PaperHealth project={project} text={currentText} L={L} arabic={arabic} />
          </Panel>
          {originalityPanel}
          {submitPapers}
          {wholeReviews}
          {publishSteps}
          {onDone && (
            <button type="button" onClick={onDone} className="mod-solid flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
              <CheckCircle2 size={18} aria-hidden="true" /> {L('I have finished improving it: show the next step', 'انتهيت من تحسينه: اعرض الخطوة التالية')}
            </button>
          )}
        </>
      )}

      <Sheet open={sheet === 'health'} onClose={() => setSheet('')} title={L('Paper health report', 'تقرير صحة الورقة')}>
        {sheet === 'health' && <PaperHealth project={project} text={currentText} L={L} arabic={arabic} />}
      </Sheet>

      {/* What the page needs now and then, behind one button at the top, so the page is only the check. */}
      <Sheet open={sheet === 'menu'} onClose={() => setSheet('')} title={L('Your paper', 'ورقتك')}>
        {sheet === 'menu' && (
          <div className="space-y-3" data-paper-menu>
            <div>
              <p className="text-[15px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{a.facts.title || ms.name}</p>
              <p className="muted text-[13px] leading-5">{L(`${nowWords.toLocaleString()} words without references`, `${nowWords.toLocaleString()} كلمة بدون المراجع`)}</p>
            </div>
            <div className="divide-y divide-line overflow-hidden rounded-[16px] border border-line bg-card">
              {menuRow(FilePenLine, L('Open and edit', 'افتح وعدّل'), edits ? L(`${edits} tracked ${edits === 1 ? 'change' : 'changes'}`, `${edits} تعديلات متتبَّعة`) : '', () => { setSheet(''); showDoc(''); })}
              {onPage && menuRow(Download, L('Download your paper', 'نزّل ورقتك'), L('With the changes, or clean', 'مع التعديلات أو نظيفة'), () => { setSheet(''); onPage('finish'); })}
              {menuRow(BookOpenCheck, L('Thesis guideline', 'دليل الرسالة'), guide?.name || L('Upload your faculty\'s rules', 'ارفع قواعد كليتك'), () => setSheet('guide'))}
              {menuRow(MessageCircle, L('Ask the assistant', 'اسأل المساعد'), '', () => { setSheet(''); openPanel('assistant'); })}
              <label className="flex min-h-[56px] cursor-pointer items-center gap-3 px-3.5 py-2 text-[15px] font-semibold hover:bg-surface-wash">
                <RefreshCw size={20} className="mod-ink shrink-0" aria-hidden="true" /> {L('Upload a new version', 'ارفع نسخة جديدة')}
                <input type="file" accept={PAPER_ACCEPT} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; newVersion(file); }} />
              </label>
              <details>
                <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-3.5 py-2 text-[15px] font-semibold">
                  <Info size={20} className="mod-ink shrink-0" aria-hidden="true" /> {L('What I read in your paper', 'ما قرأته في ورقتك')}
                </summary>
                <div className="px-3.5 pb-3">{factList}</div>
              </details>
            </div>
            {versionNote}
            {check && <CopyButton text={checkText(check, a.facts.title || project.name)} label={L('Copy the list of findings', 'انسخ قائمة الملاحظات')} />}
            {menu?.(() => setSheet(''))}
            <SavedWork />
            <SyncNote />
          </div>
        )}
      </Sheet>
      <Sheet open={sheet === 'guide'} onClose={() => setSheet('')} title={L('Thesis guideline', 'دليل الرسالة')}>
        {sheet === 'guide' && <GuideCard kind="thesis" project={project} doc={doc} L={L} text={() => currentText} words={nowWords} onPut={panelOf('guide').onPut} onLine={(id) => { setSheet(''); goTo(id); }} onShow={(id) => { setSheet(''); showDoc(id); }} />}
      </Sheet>
      <Sheet open={sheet === 'files'} onClose={() => setSheet('')} title={L('Your document', 'مستندك')}>
        <div className="space-y-3">
          <FinalDocument project={project} L={L} onShow={(id) => { setSheet(''); showDoc(id); }} />
          <label className="btn-soft flex min-h-[48px] cursor-pointer items-center justify-center gap-2 px-4 text-[14px]">
            <RefreshCw size={16} aria-hidden="true" /> {L('Upload a new version', 'ارفع نسخة جديدة')}
            <input type="file" accept={PAPER_ACCEPT} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; newVersion(file); }} />
          </label>
          {versionNote}
        </div>
      </Sheet>
      <Sheet open={sheet === 'ai'} onClose={() => setSheet('')} title={L('Reviewer\'s report', 'تقرير المراجع')}>
        <ReviewerReport report={ms.ai} at={ms.aiAt} title={a.facts.title || project.name} busy={aiBusy} step={aiStep} error={aiError} onAgain={aiReview} L={L} />
      </Sheet>

      <ManuscriptEditor open={editor} onClose={() => setEditor(false)} project={project} focusId={focus} L={L} />
    </InsertedContext.Provider>
    </PreviewContext.Provider>
  );
}

/** Whether the document has a numbered list whose numbers can be put in order. */
const docOrder = perDoc((doc) => { try { return Boolean(doc) && planRenumber(doc).ok; } catch { return false; } });

/** Which gaps belong to which guide step, so each step says what the paper needs there. */
const STEP_GAPS = {
  evidence: ['old-refs', 'few-refs', 'uncited'],
  strengthen: ['objectives', 'sample', 'analysis-plan', 'workplan', 'budget'],
  critique: ['design'],
  checklist: ['ready-ethics', 'ready-consent', 'guideline'],
  references: ['no-refs', 'cite-audit', 'few-refs', 'old-refs'],
  claims: ['uncited'],
  appraise: ['design', 'guideline', 'ci', 'ready-limitations'],
  originality: ['originality'],
  journal: [],
  checks: ['cite-audit', 'guideline', 'ready-ethics', 'ready-consent', 'ready-registration'],
  manuscript: ['abstract-long', 'ready-funding', 'ready-conflicts', 'ready-contributions', 'ready-data', 'ready-keywords', 'ready-acknowledgements'],
};

export function stepGaps(project, stepId) {
  const gaps = project.manuscript?.analysis?.gaps || [];
  const ids = STEP_GAPS[stepId] || [];
  return gaps.filter((g) => ids.includes(g.id));
}

export function StepFromPaper({ project, stepId, L }) {
  const ms = project.manuscript;
  if (!ms?.analysis) return null;
  const gaps = stepGaps(project, stepId);
  const checks = ms.checks;
  const lines = gaps.map((g) => L(g.en, g.ar));
  if (stepId === 'references' || stepId === 'checks') {
    if (checks) {
      const bad = checks.filter((c) => c.state !== 'verified').length;
      lines.unshift(bad ? L(`${bad} of ${checks.length} references need a look.`, `${bad} من ${checks.length} مراجع تحتاج مراجعة.`) : L(`All ${checks.length} references checked out.`, `كل المراجع الـ${checks.length} سليمة.`));
    } else if (ms.analysis.referenceStats.total) {
      lines.unshift(L('Your references are not checked yet. Use "Check them all" above.', 'لم تُفحص مراجعك بعد. استخدم "افحصها كلها" في الأعلى.'));
    }
  }
  if (stepId === 'journal' && ms.analysis.facts.keywords.length) {
    lines.push(L(`Search journals with your keywords: ${ms.analysis.facts.keywords.join(', ')}.`, `ابحث عن المجلات بكلماتك المفتاحية: ${ms.analysis.facts.keywords.join(', ')}.`));
  }
  if (!lines.length) return null;
  return (
    <div className="mod-soft mt-3 rounded-[14px] p-3">
      <p className="text-[13px] font-semibold">{L('From your paper', 'من ورقتك')}</p>
      <ul className="mt-1 space-y-1">
        {lines.slice(0, 4).map((line) => <li key={line} className="text-[14px] leading-5">{line}</li>)}
      </ul>
    </div>
  );
}

/**
 * The figures and tables of a chapter, small, each opening the editor at its
 * place, where it can be edited by hand or with the AI. The review reads them
 * with the chapter's text, so a number in a chart is checked against the text.
 */
function ChapterVisuals({ node, doc, projectId, L, onShow }) {
  const [figs] = useStore(figuresKey(projectId), {});
  if (!doc) return null;
  const ids = new Set(allIds(node));
  const paras = doc.paras.filter((p) => ids.has(p.id));
  const now = (p) => (p.t === undefined ? p.o : p.t);
  const items = [];
  let inTable = false;
  for (const p of paras) {
    const t = now(p);
    if (isFigure(t)) { items.push({ kind: 'figure', id: p.id, n: figureNumber(t) }); inTable = false; continue; }
    if (isTableRow(t)) { if (!inTable) items.push({ kind: 'table', id: p.id, n: items.filter((x) => x.kind === 'table').length + 1 }); inTable = true; continue; }
    inTable = false;
  }
  if (!items.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-[14px] font-semibold">{L('Figures and tables', 'الأشكال والجداول')}</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((it) => {
          const f = it.kind === 'figure' ? (figs || {})[it.n] : null;
          return (
            <button key={it.id} type="button" onClick={() => onShow(it.id)} className="w-[132px] shrink-0 overflow-hidden rounded-[12px] border border-line bg-white text-start">
              <span className="grid h-[84px] place-items-center overflow-hidden bg-white">
                {f?.kind === 'chart' ? <span className="block w-full [&>svg]:h-auto [&>svg]:w-full" aria-hidden="true" dangerouslySetInnerHTML={{ __html: chartSvg(f, { width: 320, height: 200 }) }} />
                  : f?.kind === 'image' && f.src && showable(f.mime) ? <img src={f.src} alt="" className="max-h-[84px] max-w-full object-contain" />
                    : <span className="text-[12px] text-slate-500">{it.kind === 'table' ? L('Table', 'جدول') : L('Figure', 'شكل')}</span>}
              </span>
              <span className="block border-t border-line px-2 py-1 text-[12px] font-semibold text-[#1b1b1b]">
                {it.kind === 'table' ? L(`Table ${it.n} · edit`, `جدول ${it.n} · عدّل`) : L(`Figure ${it.n} · edit`, `الشكل ${it.n} · عدّل`)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// The app's words on the upload card: a plain line, not a chat bubble.
function GuideBubble({ children }) {
  return <p className="px-1 text-[15px] leading-6">{children}</p>;
}
