import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, ChevronRight, CircleDashed, Download, FilePenLine, Loader2, Lock, Pause, Pencil, Play, RefreshCw, Share2, Sparkles, Undo2, Wand2, X } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import ResultsCheck from './ResultsCheck.jsx';
import { SyncNote } from './SyncStatus.jsx';
import WritingCheck from './WritingCheck.jsx';
import { useStore } from '../lib/store.js';
import { AI_NAMES, ask, hasKey, hasOwnKey } from '../lib/ai.js';
import { dayLabel, replayWords } from '../lib/shared.js';
import { ReadingProvenance } from './Provenance.jsx';
import { parseJsonReply } from '../lib/fixes.js';
import { docBlob, ensureDoc, getEntry, saveDoc, sectionSteps, undoById, undoByText, undoLast, useEntry } from '../lib/manudoc.js';
import { changeCount, docText, wordDiff } from '../lib/tracked.js';
import { allIds, flatten, outline, shownChapters } from '../lib/outline.js';
import { WAITS, reviewCoverage } from '../lib/reviewcoverage.js';
import { chapterTally, placeReview } from '../lib/reviewchapters.js';
import { SKIP, applySuggestion, changesName, fillFromReply, fillPrompt, needsOwnCheck, numbersIn, paperFacts } from '../lib/fullreview.js';

/** A suggestion that changes a number, a date or a name: checked one by one, never put in with the rest. */
// Also a change of order (45 of 70 -> 70 of 45) and a name brought in, and a new sentence with either (review 1.0.55).
// A claim the paper does not make waits for the author too. abbrs: the abbreviations the paper defines.
// Words with a [blank] in them never go into the paper: the author fills it first.
const blankLeft = (item) => putsBlankIn(item?.edited ?? (item?.kind === 'add' ? item?.text : item?.replace), item?.kind === 'add' ? '' : item?.find);
const needsCheck = (item, abbrs = null) => item?.flag === 'numbers' || Boolean(item?.ifTrue) || blankLeft(item)
  || (item?.kind === 'replace' && (changesName(item.find, item.replace, abbrs) || needsOwnCheck(item.find, item.replace, abbrs)))
  || (item?.kind === 'add' && item?.flag === 'name')
  || (item?.kind === 'add' && numbersIn(item.text).length > 0);
/** The ones a bulk button can take: the others need the researcher first. */
const canTake = (rows, abbrs) => rows.filter((r) => !needsCheck(r.item, abbrs));
import { filesFor, openFirst, withDataFacts } from '../lib/projectdata.js';
import DataFiles from './DataFiles.jsx';
import { guardContext, honestSummary, offered, putsBlankIn } from '../lib/suggestguard.js';
import { dayAndTime } from '../lib/whybusy.js';
import { useCorrections } from '../lib/useOneCheck.js';
import { PRIORITIES } from '../lib/reviewPlan.js';
import { REVIEW_VERSION, againUnit, answerFreeAi, discardReading, factsOf, finishLater, itemsIn, keepReading, markItem, midSentence, pauseReview, readingState, restartReading, setReviewPriority, startReview, tryNow, undoKeep, useReviewLive } from '../lib/reviewrunner.js';
import { normalizeDataset } from '../lib/datacollection.js';
import { suggestPlan } from '../lib/quality.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';
import { usePanelOpen } from '../lib/panels.js';
import { pastel } from '../lib/pastel.js';
import { docFile } from '../lib/figurefiles.js';
import UsageMeter from './UsageMeter.jsx';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-');

const TYPE = {
  accuracy: ['Accuracy', 'الدقة', 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200'],
  content: ['Missing content', 'محتوى ناقص', 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200'],
  claim: ['Claim', 'ادعاء', 'bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-200'],
  clarity: ['Clarity', 'الوضوح', 'bg-sky-50 text-sky-800 dark:bg-sky-900/30 dark:text-sky-200'],
  language: ['Language', 'اللغة', 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200'],
};
const SKIP_AR = {
  contents: 'المحتويات والقوائم تبقى كما هي.',
  front: 'الشكر والإقرارات تبقى كما هي.',
  references: 'المراجع تُفحص واحدًا واحدًا في لوحة المراجع والاستشهادات.',
  appendix: 'الملاحق مثل الاستبيانات تبقى كما هي.',
};

/** Undo the newest step of a section (or of the document), and let the suggestions it put in wait again. */
function undoAndReopen(projectId, top = '') {
  const step = undoLast(projectId, top);
  if (!step) return null;
  for (const u of getEntry(projectId)?.review?.units || []) {
    for (const it of u.items || []) if (it.step === step.id) markItem(projectId, u.key, it.id, { status: 'open', paraId: '', step: '' });
  }
  return step;
}

/**
 * The review a taken reading replaced. It is kept with the project, on this device and in
 * his account, and it does not expire: he can go back to it days later (owner, 18 Dec 2026).
 */
function EarlierReview({ project, before, review, L }) {
  if (!before || !review?.adoptedAt) return null;
  const n = itemsIn(before);
  return (
    <section className="rounded-[16px] border border-slate-200 bg-surface-wash p-3" data-testid="earlier-review">
      <p className="text-[13px] leading-5">
        {L(`You took a new reading on ${dayLabel(review.adoptedAt)}. The review it replaced is kept, with its ${n} suggestions, and you can go back to it.`,
          `أخذت قراءة جديدة في ${dayLabel(review.adoptedAt)}. المراجعة التي استبدلتها محفوظة، ومعها ${n} اقتراحًا، ويمكنك الرجوع إليها.`)}
      </p>
      <button type="button" onClick={() => undoKeep(project.id)} className="btn-soft mt-2 inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[14px]" data-testid="back-to-earlier">
        {L('Go back to my earlier review', 'ارجع إلى مراجعتي السابقة')}
      </button>
    </section>
  );
}

/**
 * A new reading made beside his review. It never replaces what he has: the counts here
 * are the new reading's own, his review keeps its number, and he chooses between them
 * (owner, 18 Dec 2026: a re-read must not overwrite a finished review).
 */
function ReadingBeside({ project, reading, L, onRetry }) {
  if (!reading) return null;
  const st = readingState(reading);
  const had = reading.beside?.items ?? 0;
  const hadRead = reading.beside?.read ?? 0;
  const hadParts = reading.beside?.parts ?? 0;
  const title = st.state === 'reading'
    ? L('A new reading is being made beside your review', 'قراءة جديدة تُعدّ بجانب مراجعتك')
    : st.state === 'ready'
      ? L('A new reading is ready beside your review', 'قراءة جديدة جاهزة بجانب مراجعتك')
      : L('The new reading stopped beside your review', 'توقفت القراءة الجديدة بجانب مراجعتك');
  const line = st.state === 'reading'
    ? L(`Read so far: ${st.done} of ${st.parts} parts, ${st.items} suggestions. Your review is unchanged: ${had} suggestions from ${hadRead} of ${hadParts} parts.`,
      `قُرئ حتى الآن: ${st.done} من ${st.parts} أجزاء، و${st.items} اقتراحًا. مراجعتك كما هي: ${had} اقتراحًا من ${hadRead} من ${hadParts} أجزاء.`)
    : st.state === 'ready'
      ? L(`It read all ${st.parts} parts and has ${st.items} suggestions. Your review has ${had} from ${hadRead} of ${hadParts} parts, and it stays as it is unless you take the new one.`,
        `قُرئت الأجزاء الـ${st.parts} كلها، وفيها ${st.items} اقتراحًا. مراجعتك فيها ${had} من ${hadRead} من ${hadParts} أجزاء، وتبقى كما هي إن لم تأخذ الجديدة.`)
      : L(`It read ${st.done} of ${st.parts} parts before it stopped${st.reason ? `: ${st.reason}` : '.'} Your review is unchanged: ${had} suggestions from ${hadRead} of ${hadParts} parts.`,
        `قُرئ ${st.done} من ${st.parts} أجزاء قبل أن تتوقف${st.reason ? `: ${st.reason}` : '.'} مراجعتك كما هي: ${had} اقتراحًا من ${hadRead} من ${hadParts} أجزاء.`);
  return (
    <section className="rounded-[16px] border border-brand-200 bg-surface-wash p-3" data-testid="new-reading" data-state={st.state}>
      <p className="text-[14px] font-bold">{title}</p>
      <p className="mt-1 text-[13px] leading-5" data-testid="new-reading-line">{line}</p>
      {st.state !== 'reading' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {st.state === 'ready' && (
            <button type="button" onClick={() => keepReading(project.id)} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold" data-testid="take-new-reading">
              {L('Take the new reading', 'خذ القراءة الجديدة')}
            </button>
          )}
          {st.state === 'stopped' && onRetry && (
            <button type="button" onClick={onRetry} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[14px]" data-testid="retry-reading">
              {L('Try the new reading again', 'أعد القراءة الجديدة')}
            </button>
          )}
          <button type="button" onClick={() => discardReading(project.id)} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[14px]" data-testid="keep-my-review">
            {L('Keep my review', 'أبقِ مراجعتي')}
          </button>
        </div>
      )}
    </section>
  );
}

/** Before the app's free AI reads an unpublished paper, its author is asked. */
export function FreeAiAsk({ project, asking, L }) {
  if (!asking) return null;
  if (!asking.from) {
    // No key of their own: the review has not begun, and nothing has been sent.
    return (
      <section className="rounded-[18px] border-2 border-amber-400 bg-card p-4" role="alert" data-testid="free-ai-ask" data-free-ai-ask="start">
        <h3 className="text-[16px] font-semibold leading-6">{L('May the free AI read this paper?', 'هل يقرأ الذكاء المجاني هذه الورقة؟')}</h3>
        <p className="mt-1 text-[14px] leading-6">{L('You have no AI key of your own here, so the app would use its free AI. Your paper is not published, and nothing has been sent yet. Free AI services may keep what they are sent. Continue only with authorised, de-identified material; never send identifiable patient data.', 'لا يوجد لديك مفتاح خاص هنا، فسيستخدم التطبيق ذكاءه المجاني. ورقتك غير منشورة، ولم يُرسل شيء بعد. قد تحتفظ خدمات الذكاء المجانية بما يُرسل إليها. لا ترسل بيانات تعريف المرضى، وتابع فقط للمواد المصرح بها والمنزوعة الهوية.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => answerFreeAi(project.id, true)} className="mod-solid inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] font-semibold">{L('Yes, let the free AI read it', 'نعم، ليقرأها الذكاء المجاني')}</button>
          {hasOwnKey()
            ? <button type="button" onClick={() => answerFreeAi(project.id, false)} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">{L('Use my own key', 'استخدم مفتاحي')}</button>
            : <Link to="/settings" className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">{L('Add my own key first', 'أضف مفتاحي أولًا')}</Link>}
        </div>
      </section>
    );
  }
  if (asking.usedUp) {
    // The day's requests are used up: when they are back, and the review can finish then by itself.
    const at = asking.until ? dayAndTime(asking.until) : '';
    return (
      <section className="rounded-[18px] border-2 border-amber-400 bg-card p-4" role="alert" data-testid="free-ai-ask" data-free-ai-ask="used-up">
        <h3 className="text-[16px] font-semibold leading-6">{asking.later ? `The review finishes by itself ${at}` : "Today's requests on your key are used up"}</h3>
        <p className="mt-1 text-[14px] leading-6" dir="auto">{asking.reason}</p>
        <p className="mt-1 text-[14px] leading-6">{asking.later
          ? 'It carries on with the same key from where it stopped. The app has to be open then. If it is closed, the review carries on the next time you open it.'
          : `What was read is kept${asking.part ? `, and ${asking.part} is next` : ''}.${asking.only ? '' : ' Nothing goes to the free AI unless you say yes. Free AI services may keep what they are sent. Continue only with authorised, de-identified material; never send identifiable patient data.'}`}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {at && !asking.later && <button type="button" onClick={() => finishLater(project.id)} data-testid="finish-later" className="mod-solid inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] font-semibold">{`Finish by itself ${at}`}</button>}
          {asking.later ? <button type="button" onClick={() => finishLater(project.id, false)} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">Do not finish by itself</button> : null}
          <button type="button" onClick={() => answerFreeAi(project.id, false)} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">Try my key now</button>
          {!asking.only && <button type="button" onClick={() => answerFreeAi(project.id, true)} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">Let the free AI read the rest</button>}
        </div>
      </section>
    );
  }
  return (
    <section className="rounded-[16px] border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-100" role="alert" data-testid="free-ai-ask">
      <p className="text-[14px] font-bold leading-6">{L("May the app's free AI read the rest of your paper?", 'هل يقرأ ذكاء التطبيق المجاني بقية ورقتك؟')}</p>
      <p className="mt-1 text-[13px] leading-5">
        {L(`${asking.from} did not answer${asking.part ? ` at ${asking.part}` : ''}, even after I asked it again. Your paper is not published, so nothing goes to the free AI unless you say yes. Free AI services may keep what they are sent. Continue only with authorised, de-identified material; never send identifiable patient data.`,
          `${asking.from} لم يُجب${asking.part ? ` عند ${asking.part}` : ''} حتى بعد أن سألته مجددًا. ورقتك غير منشورة، فلن يُرسل شيء إلى الذكاء المجاني إلا بموافقتك. قد تحتفظ خدمات الذكاء المجانية بما يُرسل إليها. لا ترسل بيانات تعريف المرضى، وتابع فقط للمواد المصرح بها والمنزوعة الهوية.`)}
      </p>
      {asking.reason && <p className="muted mt-1 text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{L(`It said: ${asking.reason}`, `قال: ${asking.reason}`)}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => answerFreeAi(project.id, false)} className="mod-solid inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] font-semibold">{L('Try my key again', 'أعد المحاولة بمفتاحي')}</button>
        <button type="button" onClick={() => answerFreeAi(project.id, true)} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">{L('Yes, let the free AI read it', 'نعم، ليقرأها الذكاء المجاني')}</button>
      </div>
    </section>
  );
}

/**
 * The full review, section by section, in the document's own sections and
 * subsections. Every suggestion goes in as a tracked change with one tap,
 * and the last 10 steps of each section can be undone.
 */
export default function FullReview(props) {
  return props.only === 'none' ? <ReviewRuns project={props.project} /> : <ReviewPage {...props} />;
}

/** The reading runs, and shows elsewhere: nothing is laid out here, so the page that holds it opens at once. */
function ReviewRuns({ project }) {
  const review = useEntry(project.id)?.review || null;
  const live = useReviewLive(project.id);
  useStartReview(project, review, live);
  return null;
}

/** A paper uploaded before this review existed is reviewed the first time it is opened. */
function useStartReview(project, review, live) {
  useEffect(() => {
    // A review planned with the older chapter split is planned again, so every chapter is read whole.
    if ((!review || review.v !== REVIEW_VERSION) && hasKey()) startReview(project.id, { name: project.manuscript?.name || '' });
    else if (review?.status === 'running' && !live) startReview(project.id, { name: project.manuscript?.name || '' });
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

function ReviewPage({ project, L, onShow, tools, clean = false, ready = null, main = null, hide = null, onTally = null, only = null }) {
  const entry = useEntry(project.id);
  const doc = entry?.doc || null;
  const review = entry?.review || null;
  // A new reading made beside this review, if one is being made or is waiting for his answer.
  const reading = entry?.reading || null;
  const live = useReviewLive(project.id);
  const [open, setOpen] = useState(() => new Set());
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [confirmAgain, setConfirmAgain] = useState(false);
  useEffect(() => {
    if (!live?.wait) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live?.wait]);

  useStartReview(project, review, live);

  const tree = useMemo(() => (doc ? outline(doc) : []), [doc]);
  const units = review?.units || [];
  const text = useMemo(() => (doc ? docText(doc) : ''), [doc]);
  // What the project's data no longer support once corrected, and the abbreviations the paper defines.
  const corrections = useCorrections(project, text);
  const abbrs = useMemo(() => (doc ? guardContext(text, doc).abbrs : null), [doc, text]);
  // Every suggestion, under the chapter that holds it. Subsections are not
  // shown on their own: each chapter is one card, reviewed whole.
  const placed = useMemo(() => placeReview(doc, units, tree, { corrections }), [doc, units, tree, corrections]);

  // "N suggested edits wait in the full review" (assistant, reminders): open every
  // chapter that holds one and go to the first (owner's test on 1.0.65: it opened nothing).
  const latest = useRef({});
  latest.current = { tree: clean ? shownChapters(tree, placed, hide) : tree, placed };
  usePanelOpen('review', () => {
    const { tree: t, placed: p } = latest.current;
    const withEdits = t.filter((n) => flatten([n]).some((x) => (p.get(x.key) || []).some((y) => WAITS.has(y.state))));
    const keys = (withEdits.length ? withEdits : t.slice(0, 1)).map((n) => n.key);
    if (!keys.length) return;
    setOpen((s) => new Set([...s, ...keys]));
    setTimeout(() => document.querySelector(`[data-review-key="${keys[0]}"]`)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 120);
  });

  if (!doc) return null;
  const reviewable = units.filter((u) => u.state !== 'skipped');
  // How much of the paper was actually read, so "done" is never passed off as "all parts read".
  const cover = reviewCoverage({ units, hasKey: hasKey() });
  const finished = reviewable.filter((u) => u.state === 'done').length;
  const all = [...placed.values()].flat();
  const waiting = all.filter((x) => WAITS.has(x.state));
  const inDoc = all.filter((x) => x.state === 'in').length;
  const working = units.find((u) => u.key === live?.unit) || units.find((u) => u.state === 'working');
  const secs = live?.wait ? Math.max(0, Math.ceil((live.wait.until - now) / 1000)) : 0;
  const status = review?.status;
  // The readings this panel is showing, as the panel's own line. A section read now is
  // not a replay and says nothing here; a section shown from a kept record says when it
  // was read and by which model, so the panel itself never passes a replay for a fresh
  // read (developer review, 17 Dec 2026: the label was only inside the section cards).
  const readUnits = units.filter((u) => u.state === 'done' && u.run);
  const replayUnits = readUnits.filter((u) => u.reused);
  const newestReplay = replayUnits.map((u) => u.run).sort((a, b) => (Number(b?.at) || 0) - (Number(a?.at) || 0))[0] || null;
  const replayModels = [...new Set(replayUnits.map((u) => u.run?.model || u.run?.provider || '').filter(Boolean))];
  // Any saved reading, replayed or made in this sitting, gets the control that asks for a fresh
  // one: forcing a new read is what a researcher does when they doubt what is on screen. It used
  // to appear only for a replay, so a profile with a fresh reading had no way to read it again
  // from this page (tester, 18 Dec 2026).
  const newestReading = readUnits.map((u) => u.run).sort((a, b) => (Number(b?.at) || 0) - (Number(a?.at) || 0))[0] || null;
  const readingModels = [...new Set(readUnits.map((u) => u.run?.model || u.run?.provider || '').filter(Boolean))];
  const readingRecord = newestReading ? { at: newestReading.at, model: readingModels.join(', ') } : null;
  // "Shown" is provenance, not coverage: these sections were read (some in an earlier sitting,
  // kept in the account), and the rest were read now. Said plainly, so "6 of 10 sections shown"
  // cannot be read as "only 6 of 10 were read" under a finished analysis (main, 18 Dec 2026).
  // Which models actually answered, part by part. More than one means this is not one
  // model's reading, and the panel says so instead of promising sameness: the same text
  // gave 80, 84 and 0 suggestions on the same build, by which model answered (18 Dec 2026).
  const modelParts = new Map();
  for (const u of readUnits) {
    const m = u.run?.model || u.run?.provider || '';
    if (m) modelParts.set(m, (modelParts.get(m) || 0) + 1);
  }
  const mixed = modelParts.size > 1;
  const modelList = [...modelParts.entries()].map(([m, n]) => `${m} (${n})`).join(', ');
  const replayNote = mixed
    ? L(`More than one model read this review: ${modelList} parts each. A different model can read the same text differently, so another account may get other suggestions.`,
      `قرأ هذه المراجعة أكثر من نموذج: ${modelList} جزءًا لكل منها. النموذج المختلف قد يقرأ النص نفسه بشكل مختلف، فقد يحصل حساب آخر على اقتراحات أخرى.`)
    : replayUnits.length
      ? L(`${replayUnits.length} of the ${readUnits.length} sections read here come from the reading kept in your account; the other ${readUnits.length - replayUnits.length} were read in this sitting. All ${cover.parts} parts of your paper are read. The reading kept in your account shows the same review on every device you sign in on.`,
        `${replayUnits.length} من الأقسام الـ${readUnits.length} المقروءة هنا مأخوذة من القراءة المحفوظة في حسابك، والباقي (${readUnits.length - replayUnits.length}) قُرئ الآن. كل أجزاء بحثك (${cover.parts}) مقروءة. القراءة المحفوظة في حسابك تُظهر المراجعة نفسها على كل جهاز تسجّل الدخول منه.`)
      : '';

  const toggle = (key) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const reveal = (key) => setOpen((s) => (s.has(key) ? s : new Set([...s, key])));
  const typeName = (t) => L((TYPE[t] || TYPE.language)[0], (TYPE[t] || TYPE.language)[1]);

  /** Put suggestions in, each as its own step, so each can be undone alone. */
  const putIn = (rows, { bulk = false } = {}) => {
    setError(''); setMsg('');
    // "Put all in" never takes a suggestion that changes a number, a date or a name:
    // those wait to be checked one by one (owner's test, 2026-12-16).
    const held = bulk ? rows.filter((r) => needsCheck(r.item, abbrs)) : [];
    if (held.length) rows = rows.filter((r) => !needsCheck(r.item, abbrs));
    const heldNote = held.length ? ` ${L(`${held.length} that change a number, date or name, or say something your paper does not, were left for you to check one by one.`, `تُرك ${held.length} يغيّر رقمًا أو تاريخًا أو اسمًا، أو يقول ما لا تقوله ورقتك، لتراجعه واحدًا واحدًا.`)}` : '';
    if (!rows.length) { setMsg(heldNote.trim()); return; }
    let d = getEntry(project.id)?.doc || ensureDoc(project.id, project.manuscript?.name || '');
    const done = [];
    let failed = 0;
    for (const r of rows) {
      if (blankLeft(r.item)) { setMsg(L('Fill in what stands in [brackets] first.', 'املأ ما بين [الأقواس] أولًا.')); return; }
      try {
        const out = applySuggestion(d, r.item, r.unit.ids);
        d = out.doc;
        const step = saveDoc(project.id, d, { label: `${typeName(r.item.type)}: ${r.item.why}` });
        done.push(r);
        markItem(project.id, r.unit.key, r.item.id, { status: 'in', edited: r.item.edited ?? (r.item.kind === 'add' ? r.item.text : r.item.replace), paraId: out.id, step: step?.id || '' });
      } catch { failed += 1; markItem(project.id, r.unit.key, r.item.id, { status: 'gone' }); }
    }
    if (!done.length) { setMsg(L('Those sentences have been rewritten since, so these suggestions were taken off the list.', 'أُعيدت كتابة هذه الجمل، فحُذفت هذه الاقتراحات من القائمة.') + heldNote); return; }
    setMsg((failed
      ? L(`${done.length} put in as tracked changes. ${failed} taken off the list, because those sentences were rewritten since.`, `أُضيف ${done.length} كتعديلات متتبَّعة. ${failed} لم تعد تناسب نصك.`)
      : L(done.length === 1 ? 'Put in as a tracked change.' : `${done.length} put in as tracked changes.`, done.length === 1 ? 'أُضيف كتعديل متتبَّع.' : `أُضيف ${done.length} كتعديلات متتبَّعة.`)) + heldNote);
  };

  /** Undo one suggestion that is in, and let it wait again. */
  const undoOne = (row) => {
    setError(''); setMsg('');
    try {
      const words = row.item.edited ?? (row.item.kind === 'add' ? row.item.text : row.item.replace);
      const step = (row.item.step && undoById(project.id, row.item.step)) || undoByText(project.id, words);
      if (!step) throw new Error(L('That change is too old to undo here. Undo it in the editor.', 'هذا التعديل أقدم من أن يُتراجع عنه هنا. تراجع عنه في المحرر.'));
      markItem(project.id, row.unit.key, row.item.id, { status: 'open', paraId: '', step: '' });
      setMsg(L('Undone. The suggestion waits for you again.', 'تراجعتُ عنه. الاقتراح ينتظرك من جديد.'));
    } catch (e) { setError(e.message || String(e)); }
  };

  /** Undo the newest step in a section; suggestions it put in wait again. */
  const undo = (top) => {
    setError(''); setMsg('');
    try {
      const step = undoAndReopen(project.id, top);
      if (step) setMsg(L(`Undone: ${step.label || 'the last change'}.`, `تراجعتُ عن: ${step.label || 'آخر تعديل'}.`));
    } catch (e) { setError(e.message || String(e)); }
  };

  const headline = () => {
    if (!review) return hasKey() ? L('Ready to read the whole document.', 'جاهز لقراءة المستند كله.') : L('Add your Gemini or Groq key in Settings, then come back here to start.', 'أضف مفتاح Gemini أو Groq في الإعدادات، ثم عد إلى هنا لتبدأ.');
    if (status === 'needs-key') return L(`The review stopped: ${review.error || 'the AI key is missing or was refused'}. Fix it in Settings, then carry on here.`, `توقفت المراجعة: ${review.error || 'مفتاح الذكاء الاصطناعي مفقود أو مرفوض'}. أصلحه في الإعدادات ثم تابع هنا.`);
    if (status === 'paused') return review.error
      ? L(`Paused after ${finished} of ${reviewable.length} parts: ${review.error}`, `متوقفة بعد ${finished} من ${reviewable.length} أجزاء: ${review.error}`)
      : L(`Paused after ${finished} of ${reviewable.length} parts.`, `متوقفة بعد ${finished} من ${reviewable.length} أجزاء.`);
    if (status === 'done') {
      // A part the AI gave up on ends the review as 'done', so "all parts read" is checked
      // against the readings themselves, never against the status alone (tester, 18 Dec 2026).
      if (cover.unread > 0) {
        return L(`The review ended after ${cover.read} of ${cover.parts} parts: ${cover.unreadTitles.join(', ')} ${cover.unread === 1 ? 'was' : 'were'} not read. Read the rest to finish it.`,
          `انتهت المراجعة بعد ${cover.read} من ${cover.parts} أجزاء: لم يُقرأ ${cover.unreadTitles.join('، ')}. اقرأ الباقي لتكتمل.`);
      }
      if (!waiting.length && !inDoc) return L(`Done: all ${cover.parts} parts read, and nothing needed changing.`, `اكتملت: قُرئت الأجزاء الـ${cover.parts} كلها، ولم يحتج شيء إلى تغيير.`);
      return L(`Done: all ${cover.parts} parts read. ${waiting.length} suggestions wait for you, ${inDoc} are in your document.`, `اكتملت: قُرئت الأجزاء الـ${cover.parts}. ${waiting.length} اقتراحات تنتظرك، و${inDoc} في مستندك.`);
    }
    if (live?.wait) {
      // A busy or over-quota AI says so in its own words, so the person knows to come
      // back later rather than reading a different model's numbers (developer review, 17 Dec 2026).
      const busy = /[.!?]$/.test(String(live.wait.reason || '').trim());
      if (busy) {
        return L(`${String(live.wait.reason).trim()} I'll ask for ${working?.title || 'this part'} again in ${secs} s (try ${(live.wait.attempt || 0) + 1}).`,
          `الذكاء الاصطناعي مشغول. حاول لاحقًا: سأعيد محاولة ${working?.title || 'هذا الجزء'} بعد ${secs} ث (المحاولة ${(live.wait.attempt || 0) + 1}).`);
      }
      return live.wait.attempt
        ? L(`The AI limit was reached on ${working?.title || 'this part'}. I'll try again in ${secs} s (try ${live.wait.attempt + 1}).`, `بلغ الذكاء الاصطناعي حدّه في ${working?.title || 'هذا الجزء'}. سأحاول مجددًا بعد ${secs} ث (المحاولة ${live.wait.attempt + 1}).`)
        : L(`Some parts could not be read while the AI was busy. I'll try them again in ${secs} s.`, `تعذّرت قراءة بعض الأجزاء لانشغال الذكاء الاصطناعي. سأعيد المحاولة بعد ${secs} ث.`);
    }
    return L(`Reading ${working?.title || 'the opening pages'}${working?.parts > 1 ? ` (part ${working.part} of ${working.parts})` : ''}: ${finished} of ${reviewable.length} parts done.`, `أقرأ ${working?.title || 'الصفحات الأولى'}: أُنجز ${finished} من ${reviewable.length} أجزاء.`);
  };

  const pct = reviewable.length ? Math.round((finished / reviewable.length) * 100) : 0;
  const shownTree = clean ? shownChapters(tree, placed, hide) : tree;
  // The sentence above the chapters is this number: the sum of the badges rendered below,
  // counted once, here, from the same rows (tester, 18 Dec 2026: 15 above against 22 below).
  const tally = chapterTally(placed, shownTree, null);
  useEffect(() => { if (clean && onTally) onTally(tally.total); }, [clean, onTally, tally.total]);
  if (only) {
    // One chapter's own tools: its suggestions stand in the one list above (DocumentCheck).
    const node = tree.find((n) => n.key === only);
    return node ? (
      <ReviewCtx.Provider value={{ project, L, doc, entry, tree, shown: shownTree, reveal, units, placed, open: new Set([only]), toggle, putIn, undo, undoOne, onShow, tools, clean, ready: null, main, tally, abbrs, bare: true }}>
        {msg && <p className="text-[13px] font-semibold text-emerald-700">{msg}</p>}
        <ErrorNote error={error} />
        <SectionCard node={node} depth={0} />
      </ReviewCtx.Provider>
    ) : null;
  }
  if (clean) {
    // The enhance page: only the chapters, in the paper's own order. The
    // analysis counter above them says how far the review has gone.
    return (
      <ReviewCtx.Provider value={{ project, L, doc, entry, tree, shown: shownTree, reveal, units, placed, open, toggle, putIn, undo, undoOne, onShow, tools, clean, ready, main, tally, abbrs }}>
        {msg && <p className="text-[13px] font-semibold text-emerald-700">{msg}</p>}
        <ErrorNote error={error} />
        {readingRecord && (
          <div className="rounded-[12px] bg-surface-wash px-2.5 py-1.5">
            <ReadingProvenance record={readingRecord} fresh={!replayUnits.length} L={L} note={replayNote} busy={status === 'running'}
              onAgain={() => startReview(project.id, { fresh: true, name: project.manuscript?.name || '' })} againLabel={{ en: 'Read the whole document again', ar: 'اقرأ المستند كله مجددًا' }} />
          </div>
        )}
        {/* The count and the chapters it counts are rendered here, in one pass, so the number
            above the chapters is the sum of the badges below them (18 Dec 2026). */}
        {review?.status === 'paused' && review?.error && (
          <p role="alert" className="rounded-[12px] bg-surface-wash px-2.5 py-1.5 text-[13px] font-semibold text-brand-900" data-testid="review-paused">
            {L(`The review stopped: ${review.error}`, `توقفت المراجعة: ${review.error}`)}
          </p>
        )}
        <FreeAiAsk project={project} asking={reading?.asking} L={L} />
        {review?.movedTo && (
          <p className="px-1 text-[12px] leading-5" data-testid="review-moved">
            {L(`${review.movedTo.from} stopped answering${review.movedTo.part ? ` at ${review.movedTo.part}` : ''}, so ${midSentence(review.movedTo.to)} is reading the rest.${review.movedTo.reason ? ` It said: ${review.movedTo.reason}` : ''} This reading now has more than one model in it.`,
              `${review.movedTo.from} توقف عن الإجابة${review.movedTo.part ? ` عند ${review.movedTo.part}` : ''}، و${review.movedTo.to} يقرأ الباقي.${review.movedTo.reason ? ` وقال: ${review.movedTo.reason}` : ''} هذه القراءة فيها الآن أكثر من نموذج واحد.`)}
          </p>
        )}
        <ReadingBeside project={project} reading={reading} L={L}
          onRetry={() => {
            // A replacement starts first; the partial reading is kept aside and comes back if
            // nothing is read. A press with no AI changes nothing and says why.
            const out = restartReading(project.id);
            if (!out.started) setError(out.reason);
          }} />
        <EarlierReview project={project} before={entry?.reviewBefore || null} review={review} L={L} />
        {only === null && <p className="px-1 text-[13px] font-semibold" data-testid="review-count">
          {tally.total === 0
            ? L('No suggestion is waiting in the chapters.', 'لا اقتراح ينتظر في الفصول.')
            : L('The language and content suggestions of the check above, in the order of your document.', 'اقتراحات اللغة والمحتوى من الفحص أعلاه، بترتيب مستندك.')}
        </p>}
        {only === null && <div className="space-y-2">
          {shownTree.map((node) => <SectionCard key={node.key} node={node} depth={0} />)}
        </div>}
      </ReviewCtx.Provider>
    );
  }
  return (
    <div className="space-y-3">
      <section className="rounded-[20px] border border-brand-200 bg-card p-4 shadow-card">
        <div className="flex items-start gap-3">
          <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]">
            {status === 'running' ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : <Sparkles size={22} aria-hidden="true" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-bold">{L('Full review of your document', 'مراجعة كاملة لمستندك')}</p>
            <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" aria-live="polite">{headline()}</p>
            {readingRecord && (
              <div className="mt-1.5 rounded-[12px] bg-surface-wash px-2.5 py-1.5">
                <ReadingProvenance record={readingRecord} fresh={!replayUnits.length} L={L} note={replayNote} busy={status === 'running'}
                  onAgain={() => startReview(project.id, { fresh: true, name: project.manuscript?.name || '' })} againLabel={{ en: 'Read the whole document again', ar: 'اقرأ المستند كله مجددًا' }} />
              </div>
            )}
          </div>
        </div>
        {review && (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}
        {!review && <UsageMeter id="fullReview" className="mt-3" />}
        {review && status !== 'done' && (
          <label className="mt-3 block text-[13px] font-semibold" data-testid="review-priority">
            {L('What do you need first?', 'ماذا تحتاج أولًا؟')}
            <select value={review.priority || 'standard'} onChange={(e) => setReviewPriority(project.id, e.target.value)} className="mt-1 block min-h-[40px] w-full rounded-[12px] border border-line bg-card px-2 text-[14px] font-normal">
              {Object.entries(PRIORITIES).map(([id, p]) => <option key={id} value={id}>{L(p.en, p.ar)}</option>)}
            </select>
            <span className="muted mt-1 block text-[12px] font-normal leading-4">{L('The parts are read in this order. A part the AI does not read is tried again later, and the others carry on.', 'تُقرأ الأجزاء بهذا الترتيب. الجزء الذي لا يقرؤه الذكاء الاصطناعي يُعاد لاحقًا، وتستمر بقية الأجزاء.')}</span>
          </label>
        )}
        <div className="mt-3 space-y-3"><FreeAiAsk project={project} asking={review?.asking || reading?.asking} L={L} /><ReadingBeside project={project} reading={reading} L={L} /></div>
        <div className="mt-3 flex flex-wrap gap-2">
          {!review && hasKey() && (
            <button type="button" onClick={() => startReview(project.id, { name: project.manuscript?.name || '' })} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Play size={16} aria-hidden="true" /> {L('Start the full review', 'ابدأ المراجعة الكاملة')}</button>
          )}
          {status === 'running' && <button type="button" onClick={() => pauseReview(project.id)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Pause size={16} aria-hidden="true" /> {L('Pause', 'إيقاف مؤقت')}</button>}
          {status === 'running' && live?.wait && <button type="button" onClick={() => tryNow(project.id)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><RefreshCw size={16} aria-hidden="true" /> {L('Try now', 'حاول الآن')}</button>}
          {live?.note && <p className="text-[13px] leading-5" dir="auto">{live.note}</p>}
          {(status === 'paused' || status === 'needs-key') && !review?.asking && hasKey() && (
            <button type="button" onClick={() => startReview(project.id, { name: project.manuscript?.name || '' })} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Play size={16} aria-hidden="true" /> {L('Carry on', 'تابع')}</button>
          )}
          {status === 'done' && cover.unread > 0 && hasKey() && (
            <button type="button" onClick={() => startReview(project.id, { name: project.manuscript?.name || '' })} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Play size={16} aria-hidden="true" /> {L('Read the rest', 'اقرأ الباقي')}</button>
          )}
          {canTake(waiting, abbrs).length > 1 && (
            <button type="button" onClick={() => putIn(waiting, { bulk: true })} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Wand2 size={16} aria-hidden="true" /> {L(canTake(waiting, abbrs).length < waiting.length ? `Put the ${canTake(waiting, abbrs).length} ready ones in` : `Put all ${waiting.length} in`, `أضف الـ${canTake(waiting, abbrs).length} الجاهزة`)}</button>
          )}
          {review && hasKey() && (confirmAgain ? (
            <span className="flex flex-wrap items-center gap-2 text-[13px]">
              {L('Read the whole document again? What is already in your document stays.', 'أقرأ المستند كله مجددًا؟ ما أُضيف إلى مستندك يبقى.')}
              <button type="button" onClick={() => { setConfirmAgain(false); startReview(project.id, { fresh: true, name: project.manuscript?.name || '' }); }} className="btn-soft min-h-[38px] px-3 text-[13px]">{L('Yes, again', 'نعم، مجددًا')}</button>
              <button type="button" onClick={() => setConfirmAgain(false)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmAgain(true)} className="btn-ghost inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Review again from the start', 'راجع من البداية')}</button>
          ))}
        </div>
        <p className="muted mt-2 text-[12px] leading-4">{L('Each part is saved as soon as it is read, on this device and in your account when you are signed in. You can use the rest of the app while it works.', 'يُحفظ كل جزء فور قراءته، على هذا الجهاز وفي حسابك عند تسجيل الدخول. يمكنك استخدام بقية التطبيق أثناء العمل.')}</p>
        {msg && <p className="mt-2 text-[13px] font-semibold text-emerald-700">{msg}</p>}
        <ErrorNote error={error} />
      </section>

      <WritingCheck project={project} doc={doc} L={L} onShow={onShow} />

      {review && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[14px] font-semibold">{L('Your document, section by section', 'مستندك، قسمًا قسمًا')}</p>
          <button type="button" onClick={() => setOpen((s) => (s.size ? new Set() : new Set(flatten(tree).map((n) => n.key))))} className="btn-ghost min-h-[36px] px-3 text-[13px]">
            {open.size ? L('Close all', 'أغلق الكل') : L('Open all', 'افتح الكل')}
          </button>
        </div>
      )}
      {review && (
        <ReviewCtx.Provider value={{ project, L, doc, entry, tree, reveal, units, placed, open, toggle, putIn, undo, undoOne, onShow, tools, tally, abbrs }}>
          <div className="space-y-2">
            {tree.map((node) => <SectionCard key={node.key} node={node} depth={0} />)}
          </div>
        </ReviewCtx.Provider>
      )}
    </div>
  );
}

const ReviewCtx = createContext(null);

function SectionCard({ node, depth }) {
  const { project, L, doc, entry, tree, shown, reveal, units, placed, open, toggle, putIn, undo, onShow, tools, clean, ready, main, tally, abbrs, bare } = useContext(ReviewCtx);
    // Numbered among the chapters on screen, so a hidden title page doesn't make the first one 2.
    const order = Math.max(0, (shown || tree).findIndex((t) => t.key === node.key));
    const isOpen = open.has(node.key);
    const top = depth === 0;
    const here = useRef(null);
    // The assistant or a nudge can open a chapter by its kind ("results", "references" …).
    usePanelOpen(clean && top ? `chapter-${node.kind || node.key}` : '', () => {
      reveal(node.key);
      setTimeout(() => here.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
    });
    const mine = placed.get(node.key) || [];
    const deep = flatten([node]).flatMap((n) => placed.get(n.key) || []);
    const openCount = tally?.byChapter?.get(node.key) || 0;
    const canGo = canTake(deep.filter((x) => x.state === 'open'), abbrs);
    const parts = top ? units.filter((u) => u.top === node.key) : [];
    const stateOf = parts.find((u) => u.state === 'working') ? 'working'
      : parts.some((u) => u.state === 'waiting') ? 'waiting'
        : parts.some((u) => u.state === 'failed') ? 'failed'
          : parts.length && parts.every((u) => u.state === 'skipped') ? 'skipped'
            : parts.some((u) => u.state === 'done') ? 'done' : '';
    const steps = top ? sectionSteps(entry, node.key) : [];
    const title = node.key === 'start' ? (tree.length > 1 ? L('Title page', 'صفحة العنوان') : L('Your text', 'نصك')) : node.title;
    const extra = top && tools && !clean ? tools(node) : null;
    const inline = top && clean && main ? main(node) : null;
    const more = () => toggle(`more:${node.key}`);
    const locked = top && clean && ready ? !ready(node, parts) : false;
    if (locked) {
      // Opens once its review is finished, so what is shown is complete.
      return (
        <section ref={here} className="st-blk st-locked scroll-mt-24" aria-disabled="true">
          <div className="st-bh">
            <span className="st-n" aria-hidden="true"><Lock size={14} /></span>
            <span className="st-bh-title min-w-0 flex-1" dir="auto">{title}</span>
            {stateOf === 'working'
              ? <span className="mod-ink inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold"><Loader2 size={13} className="animate-spin" aria-hidden="true" /> {L('Analysing', 'قيد التحليل')}</span>
              : <span className="muted shrink-0 text-[12px]">{L('Waiting', 'في الانتظار')}</span>}
          </div>
        </section>
      );
    }
    return (
      <section ref={here} data-review-key={top ? node.key : undefined} className={bare ? '' : top ? 'st-blk scroll-mt-24' : 'border-s-2 border-line ps-3'}>
        {/* A chapter is a band as on the lecture pages of Easy Science of MCH: number, heading, folds away. */}
        {!bare && <button type="button" onClick={() => toggle(node.key)} aria-expanded={isOpen}
          className={top ? 'st-bh' : 'flex min-h-[40px] w-full items-start gap-2 py-1.5 text-start'}
          style={top ? { background: pastel(order) } : undefined}>
          {top
            ? <span className="st-n" aria-hidden="true">{order + 1}</span>
            : <ChevronRight size={16} className={`mt-1 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />}
          <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${top ? 'st-bh-title' : 'text-[14px] font-medium'}`} dir="auto">{title}</span>
          {top && stateOf === 'working' && <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-brand-700" aria-label={L('Reading', 'أقرأ')} />}
          {top && stateOf === 'waiting' && <CircleDashed size={16} className="mt-0.5 shrink-0 text-slate-400" aria-label={L('Waiting', 'ينتظر')} />}
          {top && stateOf === 'failed' && <span className="shrink-0 text-[12px] font-semibold text-amber-700">{L('Will try again', 'ستُعاد')}</span>}
          {openCount > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">{openCount}</span>}
          {top && stateOf === 'done' && !openCount && <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-800" aria-label={L('Done', 'تم')} />}
          {top && <ChevronDown size={18} className={`st-chev ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />}
        </button>}
        {isOpen && (
          <div className={`space-y-3 ${bare ? '' : top ? 'st-bb' : 'pb-2'}`}>
            {top && parts.map((u) => (
              <div key={u.key} className="space-y-1">
                {u.parts > 1 && <p className="muted text-[12px] font-semibold">{L(`Part ${u.part} of ${u.parts}`, `الجزء ${u.part} من ${u.parts}`)}</p>}
                {u.state === 'skipped' && <p className="muted text-[13px] leading-5">{u.skip === 'short' ? L('Too short to review.', 'أقصر من أن يُراجع.') : L(SKIP[u.skip] || '', SKIP_AR[u.skip] || '')}</p>}
                {u.state === 'waiting' && <p className="muted text-[13px]">{L('Waiting its turn.', 'ينتظر دوره.')}</p>}
                {u.state === 'working' && <p className="muted text-[13px]">{L('Reading it now…', 'أقرؤه الآن…')}</p>}
                {u.state === 'failed' && <p className="text-[13px] text-amber-700">{u.error || L('The AI stayed busy here. I will try this part again by itself.', 'ظل الذكاء الاصطناعي مشغولًا هنا. سأعيد هذا الجزء تلقائيًا.')}</p>}
                {u.state === 'done' && honestSummary(u.summary) && <p className="rounded-[12px] bg-slate-50 p-2.5 text-[13px] leading-5 dark:bg-slate-800/60" dir="auto"><Sparkles size={13} className="me-1 inline text-brand-700" aria-hidden="true" />{u.summary}</p>}
                {u.state === 'done' && !(u.items || []).length && <p className="muted text-[13px]">{L('Nothing to change here.', 'لا شيء يحتاج تغييرًا هنا.')}</p>}
              </div>
            ))}
            {!bare && mine.length > 0 && !(clean && node.children?.length) && <ul className="space-y-2">{mine.map((r) => <Suggestion key={r.item.id} row={r} />)}</ul>}
            {!bare && mine.some((r) => r.item.status === 'skipped') && (
              <p className="muted flex flex-wrap items-center gap-2 text-[12px]" data-testid="skipped-here">
                {L(`${mine.filter((r) => r.item.status === 'skipped').length} skipped here.`, `تخطيت ${mine.filter((r) => r.item.status === 'skipped').length} هنا.`)}
                <button type="button" onClick={() => mine.filter((r) => r.item.status === 'skipped').forEach((r) => markItem(project.id, r.unit.key, r.item.id, { status: 'open' }))}
                  className="btn-ghost min-h-[34px] px-2 text-[12px]" data-testid="bring-back-all">{L('Bring them back', 'أعدها')}</button>
              </p>
            )}
            {!bare && mine.length > 0 && clean && node.children?.length > 0 && (
              // Grouped under the paper's own subsections (2.1, 2.2 …), in their order.
              [{ key: '', title: '' }, ...node.children].map((sub) => {
                const ids = sub.key ? new Set(allIds(sub)) : null;
                const rows = mine.filter((r) => (ids ? ids.has(r.paraId) : !node.children.some((c) => allIds(c).includes(r.paraId))));
                if (!rows.length) return null;
                return (
                  <div key={sub.key || 'lead'} className="space-y-2">
                    {sub.title && <p className="text-[13px] font-semibold [overflow-wrap:anywhere]" dir="auto">{sub.title}</p>}
                    <ul className="space-y-2">{rows.map((r) => <Suggestion key={r.item.id} row={r} />)}</ul>
                  </div>
                );
              })
            )}
            {top && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {canGo.length > 1 && (
                  <button type="button" onClick={() => putIn(deep.filter((x) => x.state === 'open'), { bulk: true })} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                    <Wand2 size={14} aria-hidden="true" /> {L(canGo.length < openCount ? `Put the ${canGo.length} ready ones in` : `Put all ${openCount} in`, `أضف الـ${canGo.length} الجاهزة`)}
                  </button>
                )}
                <button type="button" disabled={!steps.length} onClick={() => undo(node.key)} title={steps[0]?.label || ''}
                  className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
                  <Undo2 size={14} aria-hidden="true" /> {steps.length ? L(`Undo (${steps.length})`, `تراجع (${steps.length})`) : L('Undo', 'تراجع')}
                </button>
                <button type="button" onClick={() => onShow(allIds(node).find((id) => doc.paras.find((p) => p.id === id && p.t !== undefined && p.t !== p.o)) || node.key)}
                  className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
                  <FilePenLine size={14} aria-hidden="true" /> {L('See it in my document', 'اعرضه في مستندي')}
                </button>
                {parts.some((u) => u.state !== 'skipped') && hasKey() && (
                  <button type="button" disabled={parts.some((u) => u.state === 'working')} onClick={() => parts.filter((u) => u.state !== 'skipped').forEach((u) => againUnit(project.id, u.key))}
                    className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
                    <RefreshCw size={14} aria-hidden="true" /> {L('Read it again', 'اقرأه مجددًا')}
                  </button>
                )}
              </div>
            )}
            {parts.some((u) => u.state === 'done') && (
              <p className="muted text-[12px] leading-4">
                {(() => {
                  // Which model read it, and when. A reading shown from a kept record is a replay
                  // and says so; it is the same reading on every device (developer review, 17 Dec 2026).
                  const run = parts.find((u) => u.run)?.run;
                  const round = Math.max(0, ...parts.map((u) => u.round || 0));
                  const who = run ? (run.model || AI_NAMES[run.provider] || run.provider || '') : '';
                  // Beside the model we asked for: the version the provider said answered, and
                  // its fingerprint of the backend, each only when the provider returned one.
                  const said = run ? [run.modelVersion && run.modelVersion !== run.model ? run.modelVersion : '', run.systemFingerprint].filter(Boolean) : [];
                  const saidText = said.length ? ` (${said.join(' · ')})` : '';
                  const when = run?.at ? dayLabel(run.at) : '';
                  const by = who && when ? L(`Read by ${who}${saidText} on ${when}.`, `قرأه ${who}${saidText} في ${when}.`) : (who ? L(`Read by ${who}${saidText}.`, `قرأه ${who}${saidText}.`) : '');
                  const roundEn = round ? ` Reading ${round + 1}, asked for with Read it again.` : '';
                  const roundAr = round ? ` القراءة رقم ${round + 1}، طُلبت بـ«اقرأه مجددًا».` : '';
                  const rotated = run?.rotated
                    ? L(' The app’s own AI answered with another provider for this reading; that is recorded here.', ' أجاب ذكاء التطبيق عبر مزوّد آخر لهذه القراءة، وهذا مسجّل هنا.')
                    : '';
                  if (parts.some((u) => u.reused)) {
                    // The same sentence as every other surface that shows a kept reading (Provenance.jsx).
                    const words = replayWords({ at: run?.at, model: who });
                    return L(`${words.en} The same text gets the same suggestions on every device.${roundEn} Read it again makes a new reading and keeps this one.`,
                      `${words.ar} النص نفسه يحصل على الاقتراحات نفسها على كل جهاز.${roundAr} «اقرأه مجددًا» يصنع قراءة جديدة ويحتفظ بهذه.`) + rotated;
                  }
                  return L(`The same text always gets this same review.${by ? ` ${by}` : ''}${roundEn} Read it again makes a new reading and keeps this one.`,
                    `النص نفسه يحصل دائمًا على هذه المراجعة نفسها.${by ? ` ${by}` : ''}${roundAr} «اقرأه مجددًا» يصنع قراءة جديدة ويحتفظ بهذه.`) + rotated;
                })()}
              </p>
            )}
            {top && steps.length > 0 && (
              <p className="muted text-[12px] leading-4 [overflow-wrap:anywhere]">{L(`Last step: ${steps[0].label || 'a change in the document'}.`, `آخر خطوة: ${steps[0].label || 'تعديل في المستند'}.`)}</p>
            )}
            {inline && <div className="min-w-0 space-y-3">{inline}</div>}
            {extra && (
              <div className="rounded-[14px] bg-slate-50 p-2.5 dark:bg-slate-800/40">
                <button type="button" onClick={more} aria-expanded={open.has(`more:${node.key}`)} className="flex min-h-[40px] w-full items-center gap-2 text-start text-[13px] font-semibold">
                  <ChevronRight size={15} className={`shrink-0 transition-transform ${open.has(`more:${node.key}`) ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">{L('More checks for this section', 'فحوص أخرى لهذا القسم')}</span>
                </button>
                {open.has(`more:${node.key}`) && <div className="mt-2 min-w-0">{extra}</div>}
              </div>
            )}
          </div>
        )}
      </section>
    );
}

function Suggestion({ row }) {
    const { project, L, putIn, onShow, undoOne, abbrs } = useContext(ReviewCtx);
    const { item, unit, state, paraId } = row;
    const [editing, setEditing] = useState(false);
    const [words, setWords] = useState(item.edited ?? (item.kind === 'add' ? item.text : item.replace));
    const t = TYPE[item.type] || TYPE.language;
    const after = item.edited ?? (item.kind === 'add' ? item.text : item.replace);
    const [filling, setFilling] = useState(false);
    const [filled, setFilled] = useState('');
    // The [brackets] filled with what the paper itself states; numbers not in the paper are refused.
    const fill = async () => {
      setFilling(true); setFilled('');
      try {
        const doc = getEntry(project.id)?.doc;
        const known = withDataFacts(paperFacts(doc ? docText(doc) : '', factsOf(project.id)), project);
        const text = fillFromReply(parseJsonReply(await ask(fillPrompt(after, known))), after, known);
        if (!text || text === after) { setFilled(L('Your paper does not state these details, so they stay for you to fill in.', 'ورقتك لا تذكر هذه التفاصيل، فتبقى لتملأها أنت.')); return; }
        markItem(project.id, unit.key, item.id, { edited: text, flag: /\[[^\]]+\]/.test(text) ? 'fill' : '' });
        setWords(text);
        setFilled(L('Filled from your paper. Check it before you put it in.', 'مُلئت من ورقتك. راجعها قبل الإضافة.'));
      } catch (e) { setFilled(e.message || String(e)); } finally { setFilling(false); }
    };
    return (
      <li className={`space-y-2 rounded-[12px] border p-2.5 text-[13px] leading-5 ${state === 'open' ? 'border-amber-200 bg-amber-50/40 dark:bg-amber-900/10' : 'border-line'}`}>
        <p className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${t[2]}`}>{L(t[0], t[1])}</span>
          {item.why && <span className="muted min-w-0 flex-1 [overflow-wrap:anywhere]" dir="auto">{item.why}</span>}
        </p>
        {item.kind === 'replace' ? (
          <p className="[overflow-wrap:anywhere]" dir="auto">
            {wordDiff(item.find, after).map(([op, text], k) => (
              op === '+' ? <ins key={k} className="bg-emerald-100 text-emerald-900 underline decoration-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-100">{text}</ins>
                : op === '-' ? <del key={k} className="text-red-600 decoration-red-600">{text}</del>
                  : <span key={k}>{text}</span>
            ))}
          </p>
        ) : (
          <div className="space-y-1">
            <p className="muted text-[12px] [overflow-wrap:anywhere]" dir="auto">{item.after ? L(`New sentence after “${item.after.slice(0, 90)}${item.after.length > 90 ? '…' : ''}”`, `جملة جديدة بعد «${item.after.slice(0, 90)}»`) : L('New sentence at the end of this part', 'جملة جديدة في آخر هذا الجزء')}</p>
            <p className="[overflow-wrap:anywhere]" dir="auto"><ins className="bg-emerald-100 text-emerald-900 underline decoration-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-100">{after}</ins></p>
          </div>
        )}
        {item.fromData && state === 'open' && <p className="rounded-xl bg-amber-50 p-2 text-[13px] font-semibold text-amber-800" data-testid="from-data">{L('In your data this result is significant on its own but not after correction, so the wording no longer calls it significant. The numbers come from your analysis.', 'في بياناتك هذه النتيجة ذات دلالة وحدها لا بعد التصحيح، لذلك لم تعد الصياغة تصفها بأنها ذات دلالة. الأرقام من تحليلك.')}</p>}
        {item.renumbers && state === 'open' && <p className="rounded-xl bg-amber-50 p-2 text-[13px] font-semibold text-amber-800" data-testid="renumbers">{L(`This gives a table or figure another number (${item.renumbers}). Look at its caption, the list of tables and every place that names it before you put it in.`, `هذا يغيّر رقم جدول أو شكل (${item.renumbers}). راجع عنوانه وقائمة الجداول وكل موضع يذكره قبل إضافته.`)}</p>}
        {item.flag === 'numbers' && !item.fromData && !item.renumbers && state === 'open' && <p className="rounded-xl bg-amber-50 p-2 text-[13px] font-semibold text-amber-800">{L('A number or date changes here. Check it against your data before you put it in.', 'يتغير رقم أو تاريخ هنا. راجعه مع بياناتك قبل إضافته.')}</p>}
        {item.ifTrue && state === 'open' && !item.edited && (
          <div className="space-y-1.5 rounded-xl bg-amber-50 p-2" data-testid="if-true">
            <p className="text-[13px] font-semibold text-amber-800">{L('Your paper does not say this. If it is true, say so and it goes in without the brackets. If not, skip it.', 'ورقتك لا تقول هذا. إن كان صحيحًا فاضغط «عدّل» واكتبه بكلماتك من دون الأقواس، وإلا فتخطَّه.')}</p>
            {!editing && <button type="button" onClick={() => {
              // A finished sentence goes in; one with a blank, or a few words only, is finished first.
              if (item.plainText && !putsBlankIn(item.plainText)) { putIn([{ ...row, item: { ...item, edited: item.plainText } }]); return; }
              setWords(offered(item)?.words || after); setEditing(true);
            }} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><CheckCircle2 size={14} aria-hidden="true" /> {item.plainText && !putsBlankIn(item.plainText) ? L('Yes, this is true. Put it in', 'نعم، هذا صحيح. أضفه') : L('Yes, this is true. Finish it', 'نعم، هذا صحيح. أكمله')}</button>}
          </div>
        )}
        {item.kind === 'replace' && state === 'open' && changesName(item.find, item.replace, abbrs) && <p className="rounded-xl bg-amber-50 p-2 text-[13px] font-semibold text-amber-800">{L('A name changes here (a place, hospital or person). Keep the spelling your data and sources use; the AI can be wrong about names.', 'يتغير اسم هنا (مكان أو مستشفى أو شخص). احتفظ بالتهجئة التي تستخدمها بياناتك ومصادرك، فالذكاء الاصطناعي قد يخطئ في الأسماء.')}</p>}
        {item.flag === 'fill' && !item.ifTrue && state !== 'skipped' && /\[[^\]]+\]/.test(after) && (
          <div className="space-y-1.5">
            <p className="text-[12px] font-semibold text-amber-700">{L('Your paper does not give these [bracketed] details yet: fill them in.', 'ورقتك لا تذكر هذه التفاصيل [بين الأقواس] بعد: املأها.')}</p>
            {state === 'open' && hasKey() && !filled && (
              <button type="button" disabled={filling} onClick={fill} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
                {filling ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Fill them from my paper', 'املأها من ورقتي')}
              </button>
            )}
            {filled && <p className="muted text-[12px]">{filled}</p>}
          </div>
        )}
        {editing && (
          <div className="space-y-2">
            <textarea value={words} onChange={(e) => setWords(e.target.value)} dir="auto" rows={Math.min(8, Math.max(3, Math.ceil(words.length / 70)))} className="input w-full text-[13px] leading-5" aria-label={L('Your wording', 'صياغتك')} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!words.trim() || putsBlankIn(words, item.find)} onClick={() => { markItem(project.id, unit.key, item.id, { edited: words.trim() }); putIn([{ ...row, item: { ...item, edited: words.trim() } }]); setEditing(false); }}
                className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><Wand2 size={14} aria-hidden="true" /> {L('Put my wording in', 'أضف صياغتي')}</button>
              <button type="button" onClick={() => setEditing(false)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
            </div>
          </div>
        )}
        {!editing && state === 'open' && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={blankLeft(item)} onClick={() => putIn([row])} className="mod-solid disabled:opacity-50 inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><Wand2 size={14} aria-hidden="true" /> {L('Put it in', 'أضفه')}</button>
            <button type="button" onClick={() => setEditing(true)} className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]"><Pencil size={14} aria-hidden="true" /> {L('Edit', 'عدّل')}</button>
            <button type="button" onClick={() => markItem(project.id, unit.key, item.id, { status: 'skipped' })} className="btn-ghost inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px]"><X size={14} aria-hidden="true" /> {L('Skip', 'تخطَّ')}</button>
          </div>
        )}
        {state === 'in' && (
          <p className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-emerald-700">
            <CheckCircle2 size={15} aria-hidden="true" /> {L('In your document as a tracked change', 'في مستندك كتعديل متتبَّع')}
            <button type="button" onClick={() => onShow(paraId)} className="btn-ghost min-h-[34px] px-2 text-[12px]">{L('Show', 'اعرض')}</button>
            <button type="button" onClick={() => undoOne(row)} className="btn-ghost inline-flex min-h-[34px] items-center gap-1 px-2 text-[12px]"><Undo2 size={13} aria-hidden="true" /> {L('Undo', 'تراجع')}</button>
          </p>
        )}
        {state === 'skipped' && (
          <p className="muted flex flex-wrap items-center gap-2 text-[12px]">
            {L('Skipped', 'تخطيتَه')}
            <button type="button" onClick={() => markItem(project.id, unit.key, item.id, { status: 'open' })} className="btn-ghost min-h-[34px] px-2 text-[12px]">{L('Bring it back', 'أعده')}</button>
          </p>
        )}
        {state === 'unplaced' && (
          <p className="muted flex flex-wrap items-center gap-2 text-[12px]">
            {L('I could not find these exact words in your text, so I cannot put this in for you. Change it by hand if it helps.', 'لم أجد هذه الكلمات بنصها في بحثك، فلا أستطيع إدخال التعديل. عدّله بيدك إن كان مفيدًا.')}
            {item.status !== 'skipped' && <button type="button" onClick={() => markItem(project.id, unit.key, item.id, { status: 'skipped' })} className="btn-ghost min-h-[34px] px-2 text-[12px]">{L('Clear it', 'أزله')}</button>}
          </p>
        )}
        {state === 'gone' && (
          <p className="muted flex flex-wrap items-center gap-2 text-[12px]">
            {L('Your text here has changed, so this no longer fits.', 'تغيّر نصك هنا، فلم يعد هذا يناسبه.')}
            {item.status !== 'skipped' && <button type="button" onClick={() => markItem(project.id, unit.key, item.id, { status: 'skipped' })} className="btn-ghost min-h-[34px] px-2 text-[12px]">{L('Clear it', 'أزله')}</button>}
          </p>
        )}
      </li>
    );
}


/** The data compared with the results chapter, without leaving the page. */
export function ResultsWithData({ prefer } = {}) {
  const [datasets] = useStore('datasets', []);
  const [projects] = useStore('projects', []);
  // The files of this paper's project, not every file in the app.
  const files = useMemo(() => filesFor((projects || []).find((p) => p && prefer && p.dataId === prefer)?.id || (datasets || []).find((d) => d && d.id === prefer)?.projectId || '', datasets, projects), [datasets, projects, prefer]);
  const list = [...files.mine, ...files.others];
  const [id, setId] = useState('');
  const [settings] = useStore('settings', {});
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const stored = list.find((d) => d.id === id) || openFirst(files.mine, prefer);
  const dataset = useMemo(() => normalizeDataset(stored), [stored]);
  const plan = useMemo(() => (dataset ? suggestPlan(dataset.fields, dataset.records) : []), [dataset]);
  if (!dataset) return <p className="muted text-[13px] leading-5">{L('Import your data in Data to compare this chapter with it.', 'استورد بياناتك في البيانات لتقارن هذا الفصل بها.')}</p>;
  return (
    <div className="space-y-2">
      <DataFiles files={files} value={stored?.id || ''} onChange={setId} label={L('Data', 'البيانات')} />
      <ResultsCheck dataset={dataset} plan={plan} />
    </div>
  );
}

/**
 * The whole enhanced document at the end of the page: download it with its
 * tracked changes or clean, share it, read it all, or undo the last step.
 */
export function FinalDocument({ project, L, onShow }) {
  const entry = useEntry(project.id);
  const doc = entry?.doc;
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  if (!doc) return null;
  const name = (project.manuscript?.name || project.name || 'paper').replace(/\.(pdf|docx|txt|md)$/i, '');
  const n = changeCount(doc);
  const words = (docText(doc).match(/\S+/g) || []).length;
  const units = entry?.review?.units || [];
  const left = units.filter((u) => ['waiting', 'working', 'failed'].includes(u.state)).length;
  const history = entry?.history || [];
  const file = async (clean) => [await docFile(project.id, doc, { clean, title: name }), `${name} ${clean ? 'enhanced' : 'enhanced, tracked changes'}.docx`];
  const run = async (fn) => {
    setMsg(''); setError('');
    try { const out = await fn(); if (out) setMsg(String(out)); } catch (e) { if (e?.name !== 'AbortError') setError(e.message || String(e)); }
  };
  return (
    <section className="rounded-[20px] border-2 border-brand-300 bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="mod-solid grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><FilePenLine size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-bold">{L('Your enhanced document', 'مستندك المحسَّن')}</p>
          <p className="text-[13px] leading-5">
            {L(`${words.toLocaleString()} words, ${n} tracked ${n === 1 ? 'change' : 'changes'} for you to keep or undo.`, `${words.toLocaleString()} كلمة، و${n} تعديلات متتبَّعة لتقبلها أو تتراجع عنها.`)}
            {left > 0 && ` ${L(`The review is still reading ${left} ${left === 1 ? 'part' : 'parts'}; what is ready is in.`, `ما زالت المراجعة تقرأ ${left} أجزاء؛ ما جهز موجود.`)}`}
          </p>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => run(async () => saveToDevice(...(await file(false))))} className="mod-solid inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold">
          <Download size={17} aria-hidden="true" /> {L('Word, with tracked changes', 'Word بالتعديلات المتتبَّعة')}
        </button>
        <button type="button" onClick={() => run(async () => saveToDevice(...(await file(true))))} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-4 text-[14px] font-semibold">
          <Download size={17} aria-hidden="true" /> {L('Clean copy, every change in', 'نسخة نظيفة بكل التعديلات')}
        </button>
        <button type="button" onClick={() => run(async () => shareFile(...(await file(false)), name))} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-4 text-[14px]">
          <Share2 size={17} aria-hidden="true" /> {L('Share', 'شارك')}
        </button>
        <button type="button" onClick={() => onShow('')} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-4 text-[14px]">
          <FilePenLine size={17} aria-hidden="true" /> {L('Read and edit it all', 'اقرأه كله وعدّله')}
        </button>
      </div>
      {history.length > 0 && (
        <button type="button" onClick={() => run(() => { const s = undoAndReopen(project.id, ''); return s ? L(`Undone: ${s.label || 'the last change'}.`, `تراجعتُ عن: ${s.label || 'آخر تعديل'}.`) : ''; })}
          className="btn-ghost mt-2 inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px] [overflow-wrap:anywhere]">
          <Undo2 size={14} aria-hidden="true" /> {L(`Undo the last step: ${history[history.length - 1].label || 'a change'}`, `تراجع عن آخر خطوة: ${history[history.length - 1].label || 'تعديل'}`)}
        </button>
      )}
      <SyncNote className="mt-2" />
      {msg && <p className="mt-2 text-[13px] font-semibold text-emerald-700">{msg}</p>}
      <ErrorNote error={error} />
    </section>
  );
}
