import { usePaper } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BookMarked, Copy, Download, FileDown, FileText, FileUp, Filter, Languages, Loader2, Pause, Plus, Search, Sigma, Table2, Trash2 } from 'lucide-react';
import { Page, CopyButton, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { Fold, RunPlan, WaitNote } from '../components/ReadingParts.jsx';
import Journey from '../components/Journey.jsx';
import SureButton from '../components/SureButton.jsx';
import ScreenPart from '../components/review/ScreenPart.jsx';
import ReviewNumbers from '../components/review/ReviewNumbers.jsx';
import { ArabicSites, OaRow, ReviewText } from '../components/review/ReviewRows.jsx';
import { LivingReviewSection } from '../components/round2b.jsx';
import { REVIEW_STEPS, REVIEW_TEMPLATES } from '../lib/journeys.js';
import { getStore, setStore, useStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { useArabic } from '../lib/lang.js';
import { saveToDevice } from '../lib/saveFile.js';
import { downloadDocx, markdownToDocx } from '../lib/docx.js';
import { projectForPath } from '../lib/projects.js';
import { reviewFor, reviewsForProject, workflowToolUrl } from '../lib/workflowNavigation.js';
export { reviewFor } from '../lib/workflowNavigation.js';
import { prismaGaps, prismaMarkdown } from '../lib/prismaflow.js';
import { REVIEW_PAGES, REVIEW_PARTS, prismaOf, reviewCounts, reviewParts } from '../lib/studies.js';
import { ReviewScope, copyEarlierWork, declineEarlierWork, offerEarlierWork, useReviewPart, workOf } from '../lib/useReview.js';
import { prismaCounts, prismaSvg, sourceName, toBib, toCsvRecords, toRis } from '../lib/pipeline.js';
import {
  abstractsOf, addToLibrary, arabicWords, importInto, kept, newPipeline, patchPipeline, pausePipeline, pdfZip, removePipeline,
  reviewFromExport, runDownloads, runHarvest, runReview, runScreen, sessionPdfs, usePipelineLive,
} from '../lib/pipelinerunner.js';

const MAIN = ['pubmed', 'europepmc', 'openalex', 's2'];
const ARABIC = ['pubmed_ar', 'europepmc_ar', 'openalex_ar'];
const slug = (t) => String(t || 'literature').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'literature';

const PART_ICON = { gather: Search, screen: Filter, extract: Table2, combine: Sigma };
const PAGE_NAME = {
  texts: ['Full texts', 'النصوص الكاملة'], extract: ['Extraction', 'الاستخراج'], rob: ['Risk of bias and GRADE', 'خطر التحيز وGRADE'],
  meta: ['Meta-analysis', 'التحليل التلوي'], prisma: ['PRISMA flow', 'مخطط PRISMA'], chapter: ['Review chapter', 'فصل المراجعة'], advanced: ['DTA, TSA and network', 'تحليلات متقدمة'],
};

/**
 * Studies: a whole review on one page, from gathering the records to the pooled result, with the
 * counts at the top (step 4 of the simpler flow, 23 Dec 2026). It replaces the literature pipeline,
 * the screening page and the meta-analysis page, which each kept their own copy of the review.
 */
export default function Studies() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [params, setParams] = useSearchParams();
  const [list] = useStore('pipelines', []);
  const [work] = useStore('reviewWork', []);
  const [projects] = useStore('projects', []);
  const [allAbstracts] = useStore('pipelineAbs', {});
  useStore('reviewEarlier', {});
  const project = projects.find((x) => x.id === params.get('project')) || projectForPath(pathname, search)?.project || null;
  const scopeId = project?.id || (params.get('text') === '1' ? null : '');
  const available = reviewsForProject(list, scopeId);
  const unfiled = project ? reviewsForProject(list, null) : [];
  const requested = params.get('review') || '';
  const [currentId, setCurrentId] = useState(() => params.get('topic') ? '' : requested || reviewFor(list, { projectId: scopeId }));
  const p = available.find((x) => x.id === currentId) || null;
  const unavailable = Boolean(currentId && !p);
  // Data may arrive after initial auth/sync. Only pick a matching review, never the latest review belonging elsewhere.
  const chose = useRef(Boolean(requested || params.get('topic') || currentId));
  useEffect(() => { if (!chose.current && available.length) { chose.current = true; setCurrentId(available[0].id); } }, [available.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = usePipelineLive(p?.id || '-');
  const mine = workOf(work, p?.id);
  const parts = reviewParts(p, mine);
  const counts = reviewCounts(p);
  // The address names the part that is open, so a link, a reload and Back all return to it.
  const at = REVIEW_PARTS.some((x) => x.id === params.get('at')) ? params.get('at') : params.get('at') === 'none' ? '' : parts.find((x) => x.state === 'now')?.id || 'combine';
  const page = REVIEW_PAGES[at]?.includes(params.get('show')) ? params.get('show') : REVIEW_PAGES[at]?.[0] || '';
  // A search can finish after you have left this page: it then changes no address.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const activeReview = useRef(currentId);
  activeReview.current = currentId;
  const latestParams = useRef(params);
  latestParams.current = params;
  const visiblePart = useRef(at);
  visiblePart.current = at;
  const go = (part, show = '', reviewId = activeReview.current) => {
    if (!here.current || reviewId !== activeReview.current) return;
    const next = new URLSearchParams(latestParams.current);
    visiblePart.current = part;
    latestParams.current = next;
    if (reviewId) next.set('review', reviewId); else next.delete('review');
    if (reviewId) next.delete('topic');
    next.set('at', part || 'none');
    if (show) next.set('show', show); else next.delete('show');
    setParams(next, { replace: true });
  };
  useEffect(() => { if (requested) setCurrentId(requested); }, [requested]);
  const openReview = (id) => { chose.current = true; activeReview.current = id; setCurrentId(id); const next = new URLSearchParams(latestParams.current); for (const k of ['at', 'show', 'topic', 'review']) next.delete(k); if (id) next.set('review', id); latestParams.current = next; setParams(next, { replace: true }); };
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { setNote(''); setError(''); }, [currentId, at, page]);
  const act = async (name, fn) => {
    setBusy(name); setError(''); setNote('');
    try { await fn(); } catch (e) { setError(e?.message || String(e)); }
    setBusy('');
  };
  const chip = (on) => `chip ${on ? 'chip-on' : ''}`;

  // ---------- 1. gather ----------
  const [topic, setTopic] = useState(() => params.get('topic') || project?.question || '');
  // The search written in the review's protocol is the one that runs.
  const [query, setQuery] = useState(() => (project && (getStore('proposals', []) || []).find((x) => x?.projectId === project.id)?.chain?.f?.strategy) || '');
  const paper = usePaper();
  const [sources, setSources] = useState(['pubmed', 'europepmc', 'openalex', 's2']);
  const [withArabic, setWithArabic] = useState(arabic);
  const [arabicQuery, setArabicQuery] = useState('');
  const [max, setMax] = useState('250');
  const flip = (id) => setSources((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const start = () => act('gather', async () => {
    const t = topic.trim();
    if (!t) return;
    const chosen = [...sources, ...(withArabic ? ARABIC : [])];
    if (!chosen.length) return;
    const made = newPipeline({ projectId: project?.id || null, topic: t, query: (query.trim() || t), sources: chosen, max: Number(max), arabicQuery: arabicQuery.trim() });
    chose.current = true; activeReview.current = made.id; setCurrentId(made.id);
    go('gather', '', made.id);
    await runHarvest(made.id);
    // Harvest may finish while the learner is viewing a different review or part.
    if (activeReview.current === made.id && visiblePart.current === 'gather') go('screen', '', made.id);
  });
  const suggestArabic = () => act('arabic', async () => setArabicQuery(await arabicWords(topic.trim() || query.trim())));
  const [importText, setImportText] = useState('');
  const startFromExport = (text) => act('import', async () => {
    const made = reviewFromExport({ topic: topic.trim() || L('Imported records', 'سجلات مستوردة'), text, projectId: project?.id || null });
    if (!made) { setError(L('No references were found in that text. Export them as RIS, BibTeX or CSV and try again.', 'لم أجد مراجع في هذا النص. صدّرها بصيغة RIS أو BibTeX أو CSV وحاول مجددًا.')); return; }
    setImportText('');
    chose.current = true; activeReview.current = made.id; setCurrentId(made.id);
    go('screen', '', made.id);
  });
  const doImport = (text) => act('import', async () => {
    const out = importInto(p.id, text);
    if (!out) { setError(L('No references were found in that text. Export them as RIS or BibTeX and try again.', 'لم أجد مراجع في هذا النص. صدّرها بصيغة RIS أو BibTeX وحاول مجددًا.')); return; }
    setImportText('');
    setNote(L(`${out.read} read, ${out.added} new after removing duplicates.`, `قُرئ ${out.read}، والجديد منها بعد حذف المكرر ${out.added}.`));
  });
  const download = (blob, ext) => act('save', async () => setNote(await saveToDevice(blob, `${slug(p.topic)}.${ext}`)));

  const abstracts = (p && allAbstracts?.[p.id]) || NONE;
  const screen = p?.screen || {};

  // ---------- 4. open copies ----------
  const keptList = p ? kept(p) : [];
  const oa = p?.oa || {};
  const oaCount = (st) => keptList.filter((r) => oa[r.id]?.status === st).length;
  const [folder, setFolder] = useState(() => project?.id || '');
  const toLibrary = () => act('library', async () => {
    const out = addToLibrary(p.id, project?.id || folder || null);
    setNote(L(`${out.added} papers added to your Library.`, `أُضيفت ${out.added} ورقة إلى مكتبتك.`));
  });
  const toTable = () => act('table', async () => {
    const out = addToLibrary(p.id, project?.id || folder || null);
    setStore('readingPick', out.ids);
    navigate(workflowToolUrl('/read?open=table&selection=1', project?.id || folder || null, params.get('fromStage') || 'data'));
  });

  // ---------- 5. review ----------
  const [words, setWords] = useState('900');
  const reviewDoc = () => {
    const r = p.review;
    return `# ${L('Literature review', 'الدراسات السابقة')}: ${p.topic}\n\n${r.text}\n\n## ${L('References', 'المراجع')}\n\n${r.refLines.join('\n')}`;
  };

  const liveLine = () => {
    if (!live) return null;
    const [kind, a, b] = String(live.step || '').split(':');
    if (live.wait) return <WaitNote id={p.id} live={live} L={L} />;
    let text = L('Working…', 'جارٍ العمل…');
    if (kind === 'harvest') text = L(`Gathering: ${Object.entries(live.counts || {}).map(([k, v]) => `${sourceName(k)} ${v}`).join(', ')}`, `أجمع: ${Object.entries(live.counts || {}).map(([k, v]) => `${sourceName(k, true)} ${v}`).join('، ')}`);
    if (kind === 'screen') text = L(`Suggesting decisions: from record ${a} of ${b}`, `أقترح القرارات: من السجل ${a} من ${b}`);
    if (kind === 'oa') text = L(`Looking for open copies: ${a} of ${b}`, `أبحث عن النسخ المفتوحة: ${a} من ${b}`);
    if (kind === 'review') text = L('Writing the review from your papers…', 'أكتب المراجعة من أوراقك…');
    return <p className="flex items-center gap-1.5 text-[13px] font-semibold text-brand-800" aria-live="polite"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {text}</p>;
  };

  // What is running, or was cut off, is shown above the parts until it is done.
  const jobs = !p ? [] : [
    { id: 'gather', flag: p.state === 'harvesting' ? 'working' : '', label: L('Gathering the studies', 'جمع الدراسات') },
    { id: 'screen', flag: p.screening, label: L('Suggesting decisions', 'اقتراح القرارات') },
    { id: 'oa', flag: p.downloading, label: L('Getting the open full texts', 'جلب النصوص المفتوحة') },
    { id: 'review', flag: p.reviewing, label: L('Writing the review chapter', 'كتابة فصل المراجعة') },
  ].filter((x) => ['working', 'paused', 'error'].includes(x.flag)).map((x) => ({ ...x, state: x.flag === 'working' ? (live ? 'working' : 'paused') : x.flag, detail: x.flag === 'working' && live ? liveLine() : '' }));
  const carryOn = () => {
    const stuck = jobs.find((x) => x.state === 'paused' || x.state === 'error');
    if (!stuck) return;
    if (stuck.id === 'gather') runHarvest(p.id);
    if (stuck.id === 'screen') runScreen(p.id);
    if (stuck.id === 'oa') runDownloads(p.id);
    if (stuck.id === 'review') runReview(p.id, { words: Number(words) });
  };

  const line = (x) => ({
    gather: p ? L(`${x.found} found, ${x.duplicates} duplicates removed`, `وُجد ${x.found}، وحُذف ${x.duplicates} مكررًا`) : L('Search the databases, or bring the records you have', 'ابحث في قواعد البيانات أو أحضر سجلاتك'),
    screen: p ? L(`${x.toScreen} to screen, ${x.included} included, ${x.excluded} excluded`, `${x.toScreen} بانتظار الفرز، ${x.included} مشمولة، ${x.excluded} مستبعدة`) : L('Decide which records belong', 'قرر أي السجلات تنتمي'),
    extract: L(`${x.texts} full texts read, ${x.judged} judged for bias${p ? `, of ${x.included} included` : ''}`, `${x.texts} نصوص كاملة، ${x.judged} قُيّم تحيزها`),
    combine: L(`${x.pooled} ${x.pooled === 1 ? 'study' : 'studies'} with numbers to pool`, `${x.pooled} دراسات بأرقام للدمج`),
  })[x.id];
  const flow = p ? prismaOf(p, mine.prisma) : null;
  const svg = p ? prismaSvg(prismaCounts(p), { arabic }) : '';
  const gaps = flow ? prismaGaps({ ...flow, registers: 0, other: 0 }) : [];
  const offer = p ? offerEarlierWork(p.id) : null;
  const others = available.filter((x) => x.id !== p?.id);
  const needsStudies = <p className="text-[14px] leading-6">{L('Include studies in Screen first.', 'اشمل دراسات في الفرز أولًا.')}</p>;

  const PARTS = {
    gather: () => (!p ? (
            <div className="space-y-3">
              <FromPaper paper={paper} value={topic} set={setTopic} pick="title" what="title" whatAr="العنوان" />
              <label className="block text-[13px] font-semibold">{L('Your topic or review question', 'موضوعك أو سؤال المراجعة')}
                <textarea className="input mt-1 w-full" rows={2} dir="auto" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={L('Zinc for acute diarrhoea in children under five', 'الزنك لعلاج الإسهال الحاد عند الأطفال دون الخامسة')} />
              </label>
              <label className="block text-[13px] font-semibold">{L('Search words (English, as the databases use them)', 'كلمات البحث (بالإنجليزية كما تستخدمها قواعد البيانات)')}
                <input className="input mt-1 w-full" dir="ltr" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L('Left empty, your topic is used', 'إذا تُركت فارغة يُستخدم موضوعك')} />
              </label>
              <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" disabled={!topic.trim() || Boolean(busy)} onClick={start}>
                {busy === 'gather' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Gather the studies', 'اجمع الدراسات')}
              </button>
              <details className="rounded-[14px] border border-line p-3">
                <summary className="cursor-pointer text-[13px] font-semibold">{L(`More: ${sources.length} databases${withArabic ? ', Arabic studies too' : ''}, up to ${max} from each`, `المزيد: ${sources.length} قواعد بيانات، حتى ${max} من كل مصدر`)}</summary>
                <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                {MAIN.map((id) => <button key={id} type="button" aria-pressed={sources.includes(id)} className={chip(sources.includes(id))} onClick={() => flip(id)}>{sourceName(id, arabic)}</button>)}
              </div>
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-1" checked={withArabic} onChange={(e) => setWithArabic(e.target.checked)} />
                <span>{L('Also gather Arabic-language studies (from PubMed, Europe PMC and OpenAlex), merged with the rest', 'اجمع أيضًا الدراسات المنشورة بالعربية (من PubMed وEurope PMC وOpenAlex)، مدمجة مع البقية')}</span>
              </label>
              {withArabic && (
                <div className="flex flex-wrap gap-2">
                  <input className="input min-w-0 flex-1" dir="rtl" value={arabicQuery} onChange={(e) => setArabicQuery(e.target.value)} placeholder={L('Arabic search words', 'كلمات البحث بالعربية')} />
                  {hasKey() && <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" disabled={busy === 'arabic' || !(topic.trim() || query.trim())} onClick={suggestArabic}>{busy === 'arabic' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Languages size={14} aria-hidden="true" />} {L('Suggest', 'اقترح')}</button>}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="font-semibold">{L('Up to, from each:', 'حتى، من كل مصدر:')}</span>
                {['100', '250', '500', '1000'].map((n) => <button key={n} type="button" className={chip(max === n)} onClick={() => setMax(n)}>{n}</button>)}
              </div>
                </div>
              </details>
              <details className="rounded-[14px] border border-line p-3">
                <summary className="cursor-pointer text-[13px] font-semibold">{L('I already have the records (RIS, BibTeX or CSV export)', 'لديّ السجلات من قبل (ملف RIS أو BibTeX أو CSV)')}</summary>
                <ImportBox L={L} text={importText} setText={setImportText} busy={Boolean(busy)} onImport={startFromExport} label={L('Start the review from these', 'ابدأ المراجعة من هذه')} />
              </details>
            </div>
    ) : (
            <div className="space-y-3">
              <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">
                {Object.entries(p.bySource || {}).map(([src, n]) => (
                  <li key={src} className="rounded-[12px] bg-surface-wash px-3 py-2">
                    <span className="font-semibold">{sourceName(src, arabic)}</span>: {n}
                    {p.totals?.[src] > n && <span className="muted"> {L(`of ${p.totals[src]}`, `من ${p.totals[src]}`)}</span>}
                    {p.errors?.[src] && <span className="block text-[12px] text-amber-800">{p.errors[src] === 'stopped' ? L('Stopped by you', 'أوقفته أنت') : `${L('Stopped early', 'توقف مبكرًا')}: ${p.errors[src]}`}</span>}
                  </li>
                ))}
              </ul>
              {p.records.some((r) => r.lang === 'ar') && <p className="text-[13px]">{L(`${p.records.filter((r) => r.lang === 'ar').length} of them are in Arabic.`, `منها ${p.records.filter((r) => r.lang === 'ar').length} بالعربية.`)}</p>}
              <ArabicSites L={L} arabic={arabic} words={p.arabicQuery} />
              <details className="rounded-[12px] border border-line p-3">
                <summary className="cursor-pointer text-[13px] font-semibold">{L('Add results you exported from another database (RIS or BibTeX)', 'أضف نتائج صدّرتها من قاعدة أخرى (RIS أو BibTeX)')}</summary>
                <ImportBox L={L} text={importText} setText={setImportText} busy={Boolean(busy)} onImport={doImport} label={L('Add them', 'أضفها')} />
              </details>
            </div>

    )),
    screen: () => (p
      ? <ScreenPart key={p.id} p={p} abstracts={abstracts} live={live} L={L} arabic={arabic} />
      : <p className="text-[14px] leading-6">{L('Gather the records first. Your decisions are then kept with the review.', 'اجمع السجلات أولًا. ثم تُحفظ قراراتك مع المراجعة.')}</p>),
    texts: () => (
              !keptList.length ? needsStudies : (
                <>
                  <p className="muted text-[12px] leading-4">{L('Only legal open copies: the open-access location OpenAlex and Semantic Scholar list, and Europe PMC’s open-access collection. Paywalled papers are never fetched; for those, add the PDF you have yourself.', 'نسخ مفتوحة قانونية فقط: الموقع المفتوح الذي يذكره OpenAlex وSemantic Scholar، ومجموعة Europe PMC المفتوحة. لا تُجلب الأوراق المدفوعة أبدًا؛ لها أضف ملفك أنت.')}</p>
                  <div className="flex flex-wrap gap-2">
                    {p.downloading === 'working' && live
                      ? <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => pausePipeline(p.id)}><Pause size={14} aria-hidden="true" /> {L('Pause', 'إيقاف مؤقت')}</button>
                      : <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" onClick={() => runDownloads(p.id)}><FileDown size={16} aria-hidden="true" /> {L(`Find open copies (${keptList.length} studies)`, `ابحث عن النسخ المفتوحة (${keptList.length} دراسة)`)}</button>}
                    {[...sessionPdfs.keys()].some((k) => k.startsWith(`${p.id}:`)) && (
                      <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => act('zip', async () => { const z = await pdfZip(p.id); if (z) setNote(await saveToDevice(z, `PDFs-${slug(p.topic)}.zip`)); })}><Download size={14} aria-hidden="true" /> {L('PDFs as a ZIP', 'الملفات في ZIP')}</button>
                    )}
                  </div>
                  <ul className="space-y-2">
                    {keptList.map((r) => <OaRow key={r.id} r={r} o={oa[r.id]} s={screen[r.id] || {}} L={L} pid={p.id} setError={setError} />)}
                  </ul>
                  <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <select className="input min-w-0 flex-1" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label={L('Folder', 'المجلد')}>
                      {!project && <option value="">{L('Unfiled', 'بلا مجلد')}</option>}
                      {(project ? [project] : projects).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                    <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={toLibrary}><BookMarked size={14} aria-hidden="true" /> {L('Add to my Library', 'أضف إلى مكتبتي')}</button>
                  </div>
                </>
              )
    ),
    extract: () => (
      <>
        {keptList.length > 0 && (
          <div className="space-y-2 rounded-[14px] bg-surface-wash p-3">
            <p className="text-[14px] leading-6">{L(`One table for your ${keptList.length} included studies, each value with the sentence it came from.`, `جدول واحد لدراساتك الـ${keptList.length} المشمولة، وكل قيمة مع الجملة التي جاءت منها.`)}</p>
            <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" onClick={toTable}><Table2 size={16} aria-hidden="true" /> {L('Make the extraction table', 'أنشئ جدول الاستخراج')}</button>
          </div>
        )}
        <ReviewNumbers show="extract" kept={keptList} />
      </>
    ),
    rob: () => <ReviewNumbers show="rob" kept={keptList} />,
    meta: () => <ReviewNumbers show="meta" kept={keptList} />,
    advanced: () => <ReviewNumbers show="advanced" kept={keptList} />,
    prisma: () => (!p ? <ReviewNumbers show="prisma" /> : (
      <>
        {/* The SVG is built by the app from counts, with every text escaped. */}
        <div className="overflow-hidden rounded-[12px] border border-line bg-white [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        {gaps.length > 0 && (
          <div className="rounded-[12px] bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
            {/* While records wait, the numbers cannot add up yet: that is said once, not as a fault. */}
            {counts.toScreen > 0 ? <p>{L(`${counts.toScreen} records are still to screen, so the diagram is not final.`, `بقي ${counts.toScreen} سجلات للفرز، فالمخطط ليس نهائيًا بعد.`)}</p> : gaps.map((x) => <p key={x}>{x}</p>)}
            {!counts.toScreen && <p>{L('Open Full texts and say which ones you have read.', 'افتح النصوص الكاملة وحدد ما قرأته منها.')}</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" onClick={() => downloadDocx(prismaMarkdown(flow), 'prisma-flow', 'PRISMA 2020 flow diagram')}><Download size={16} aria-hidden="true" /> {L('Numbers as Word', 'الأرقام في Word')}</button>
          <button type="button" className="btn-soft inline-flex min-h-[44px] items-center gap-1 px-3 text-[13px]" onClick={() => act('save', async () => setNote(await saveToDevice(new Blob([svg], { type: 'image/svg+xml' }), `prisma-${slug(p.topic)}.svg`)))}><Download size={14} aria-hidden="true" /> {L('Diagram as a picture (SVG)', 'المخطط كصورة (SVG)')}</button>
        </div>
        <details className="rounded-[14px] border border-line p-3">
          <summary className="cursor-pointer text-[13px] font-semibold">{L('Records from registers or other sources', 'سجلات من سجلات أخرى أو مصادر أخرى')}</summary>
          <PrismaExtra L={L} />
        </details>
      </>
    )),
    chapter: () => (
              !keptList.length ? needsStudies : (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="font-semibold">{L('About', 'نحو')}</span>
                    {['600', '900', '1500'].map((n) => <button key={n} type="button" className={chip(words === n)} onClick={() => setWords(n)}>{L(`${n} words`, `${n} كلمة`)}</button>)}
                  </div>
                  {hasKey() && <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" disabled={p.reviewing === 'working' && Boolean(live)} onClick={() => runReview(p.id, { words: Number(words) })}>
                    {p.reviewing === 'working' && live ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />} {p.review ? L('Write it again', 'اكتبه من جديد') : L('Write the review', 'اكتب المراجعة')}
                  </button>}
                  {p.reviewError && <ErrorNote error={p.reviewError === 'nothing-kept' ? L('None of the kept studies has a DOI or PubMed ID with an abstract to read.', 'لا توجد دراسة مُبقاة لها DOI أو رقم PubMed وملخص يمكن قراءته.') : p.reviewError} />}
                  {p.review && (
                    <div className="space-y-3">
                      <p className="rounded-[12px] bg-surface-wash p-3 text-[13px] leading-5">
                        {L(`From ${p.review.papers} studies. ${p.review.checked} sentences were checked against the words of their paper.`, `من ${p.review.papers} دراسة. فُحصت ${p.review.checked} جملة مقابل كلمات ورقتها.`)}
                        {p.review.dropped > 0 && ` ${L(`${p.review.dropped} sentences were left out because their words were not found in the paper they named.`, `حُذفت ${p.review.dropped} جمل لأن كلماتها لم توجد في الورقة التي ذكرتها.`)}`}
                      </p>
                      <ReviewText text={p.review.text} />
                      <div>
                        <p className="text-[14px] font-semibold">{L('References', 'المراجع')}</p>
                        <ol className="mt-1 space-y-1 text-[12px] leading-5" dir="ltr">{p.review.refLines.map((x) => <li key={x}>{x}</li>)}</ol>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(markdownToDocx(reviewDoc(), p.topic), 'docx')}><Download size={14} aria-hidden="true" /> Word</button>
                        <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => { navigator.clipboard?.writeText(`${p.review.text}\n\n${p.review.refLines.join('\n')}`); setNote(L('Copied.', 'نُسخ.')); }}><Copy size={14} aria-hidden="true" /> {L('Copy', 'نسخ')}</button>
                      </div>
                    </div>
                  )}
                </>
              )
    ),
  };

  return (
    <Page title={L('Studies', 'الدراسات')} subtitle={L('One review on one page: gather the records, screen them, extract the data and combine the results. Real papers only.', 'مراجعة واحدة في صفحة واحدة: اجمع السجلات وافرزها واستخرج البيانات وادمج النتائج. من أوراق حقيقية فقط.')}>
      <div className="mod-literature space-y-3">
        <section className="mod-soft space-y-3 rounded-[20px] p-4">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 text-[16px] font-bold leading-6 [overflow-wrap:anywhere]" dir="auto">{p ? p.topic : L('A new review', 'مراجعة جديدة')}</p>
            {(others.length > 0) && (
              <select className="input min-h-[40px] w-auto max-w-[45%] py-1 text-[13px]" value={currentId} onChange={(e) => openReview(e.target.value)} aria-label={L('Your reviews', 'مراجعاتك')}>
                <option value="">{L('New review', 'مراجعة جديدة')}</option>
                {available.map((x) => <option key={x.id} value={x.id}>{x.topic}</option>)}
              </select>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center" aria-label={L('The review in numbers', 'المراجعة بالأرقام')}>
            {[[counts.toScreen, L('to screen', 'بانتظار الفرز')], [counts.included, L('included', 'مشمولة')], [counts.excluded, L('excluded', 'مستبعدة')]].map(([n, name]) => (
              <div key={name} className="flex flex-col-reverse rounded-[14px] bg-card px-1 py-2">
                <dt className="text-[12px] leading-4">{name}</dt>
                <dd className="text-[22px] font-bold leading-7 tabular">{n}</dd>
              </div>
            ))}
          </dl>
        </section>

        {unavailable && <div role="status" data-review-unavailable className="rounded-[16px] border border-line bg-card p-3 space-y-2 text-[14px]">
          <p>{L('The requested review is unavailable in this workspace. No other review has been opened.', 'المراجعة المطلوبة غير متاحة في هذه المساحة. لم تُفتح مراجعة أخرى.')}</p>
          <button type="button" className="btn-soft min-h-[40px]" onClick={() => openReview('')}>{L('Start a new review', 'ابدأ مراجعة جديدة')}</button>
          {available.length > 0 && <button type="button" className="btn-soft min-h-[40px]" onClick={() => openReview(available[0].id)}>{L('Open a review from this project', 'افتح مراجعة من هذا المشروع')}</button>}
        </div>}
        {!p && project && unfiled.length > 0 && <details className="rounded-[16px] border border-line bg-card p-3 text-[14px]">
          <summary className="font-semibold cursor-pointer">{L('Attach an earlier unfiled review', 'اربط مراجعة سابقة بلا مشروع')}</summary>
          <p className="muted mt-2 text-[13px]">{L('Choose only a review that belongs to this project. Other projects are kept separate.', 'اختر فقط مراجعة تخص هذا المشروع. تبقى المشاريع الأخرى منفصلة.')}</p>
          {unfiled.map(row => <button key={row.id} type="button" className="btn-soft mt-2 w-full min-h-[44px] text-start" onClick={() => { const stillUnfiled = reviewsForProject(getStore('pipelines', []), null).some(x => x.id === row.id); if (!stillUnfiled) { setError(L('This review is no longer unfiled.', 'لم تعد هذه المراجعة بلا مشروع.')); return; } patchPipeline(row.id, x => ({...x, projectId: project.id})); openReview(row.id); }}>{L('Attach', 'اربط')} {row.topic}</button>)}
        </details>}
        {offer && (
          <div className="space-y-2 rounded-[16px] border border-amber-300 bg-amber-50 p-3 text-[14px] leading-6 text-amber-900" role="note">
            <p>{L('You entered study numbers before each review had its own. Do they belong to this review?', 'أدخلت أرقام دراسات قبل أن يكون لكل مراجعة أرقامها. هل تخص هذه المراجعة؟')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => copyEarlierWork(p.id)}>{L('Yes, copy them here', 'نعم، انسخها هنا')}</button>
              <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => declineEarlierWork(p.id)}>{L('No', 'لا')}</button>
            </div>
          </div>
        )}
        <ErrorNote error={error} />
        {note && <p className="text-[13px] font-semibold text-emerald-700" aria-live="polite">{note}</p>}
        {jobs.length > 0 && (
          <RunPlan title={L('Working on', 'قيد العمل')} steps={jobs} L={L} live={live} liveId={p.id}
            onStop={jobs.some((x) => x.state === 'working') ? () => pausePipeline(p.id) : null}
            onCarryOn={hasKey() || jobs.find((x) => x.state !== 'working')?.id === 'gather' ? carryOn : null} />
        )}

        {!unavailable && <ReviewScope.Provider value={p?.id || ''}>
          <div className="space-y-2">
            {parts.map((x, i) => (
              <Fold key={x.id} icon={PART_ICON[x.id]} open={at === x.id} onToggle={() => go(at === x.id ? '' : x.id)}
                title={`${i + 1}. ${L(x.en, x.ar)}`} note={line(x)}
                badge={<span className={`shrink-0 text-[12px] font-semibold ${x.state === 'later' ? 'muted' : 'mod-ink'}`}>{x.state === 'done' ? L('Done', 'تم') : x.state === 'now' ? L('Now', 'الآن') : ''}</span>}>
                {REVIEW_PAGES[x.id] && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={L(x.en, x.ar)}>
                    {REVIEW_PAGES[x.id].map((id) => <button key={id} type="button" aria-pressed={page === id} className={chip(page === id)} onClick={() => go(x.id, id)}>{L(...PAGE_NAME[id])}</button>)}
                  </div>
                )}
                {REVIEW_PAGES[x.id] ? PARTS[page]?.() : PARTS[x.id]()}
              </Fold>
            ))}
          </div>
        </ReviewScope.Provider>}

        {!unavailable && <details className="rounded-[18px] border border-line bg-card px-3.5 py-3">
          <summary className="min-h-[28px] cursor-pointer text-[15px] font-semibold">{L('More', 'المزيد')}</summary>
          <div className="space-y-3 pt-3">
            {p && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toCsvRecords(p.records, { abstracts, screen: Object.fromEntries(Object.entries(screen).map(([k, v]) => [k, { decision: v.decision, reason: v.reason }])), oa })], { type: 'text/csv' }), 'csv')}><Download size={14} aria-hidden="true" /> CSV</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toBib(p.records)], { type: 'application/x-bibtex' }), 'bib')}><Download size={14} aria-hidden="true" /> BibTeX</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toRis(p.records, abstracts)], { type: 'application/x-research-info-systems' }), 'ris')}><Download size={14} aria-hidden="true" /> RIS</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => openReview('')}><Plus size={14} aria-hidden="true" /> {L('New review', 'مراجعة جديدة')}</button>
                <SureButton className="btn-ghost inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px] text-red-600" question={L('Delete this review and its decisions?', 'أأحذف هذه المراجعة وقراراتها؟')} yes={L('Delete', 'حذف')} no={L('Keep it', 'أبقِها')}
                  onYes={() => { removePipeline(p.id); openReview(''); }}><Trash2 size={14} aria-hidden="true" /> {L('Delete the review', 'احذف المراجعة')}</SureButton>
              </div>
            )}
            <Journey id="review" title="The steps of a review, with how to do each" titleAr="خطوات المراجعة وكيف تنجز كلًّا منها" steps={REVIEW_STEPS} templates={REVIEW_TEMPLATES} />
            <LivingReviewSection />
          </div>
        </details>}
      </div>
    </Page>
  );
}

const NONE = {};

function ImportBox({ L, text, setText, busy, onImport, label }) {
  return (
    <div className="mt-2 space-y-2">
      <textarea className="input w-full font-mono text-[12px]" rows={4} dir="ltr" value={text} onChange={(e) => setText(e.target.value)} placeholder="TY  - JOUR …  or  @article{…}" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px] font-semibold" disabled={!text.trim() || busy} onClick={() => onImport(text)}><Plus size={14} aria-hidden="true" /> {label}</button>
        <label className="btn-soft inline-flex min-h-[40px] cursor-pointer items-center gap-1 px-3 text-[13px]"><FileUp size={14} aria-hidden="true" /> {L('From a file', 'من ملف')}
          <input type="file" accept=".ris,.bib,.txt,.nbib,.csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(await f.text()); }} />
        </label>
      </div>
    </div>
  );
}

/** Registers and other sources are searched by hand, so only their numbers are typed. */
function PrismaExtra({ L }) {
  const [own, setOwn] = useReviewPart('prisma', {}, {});
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      {[['registers', L('From registers', 'من السجلات')], ['other', L('From other sources', 'من مصادر أخرى')]].map(([k, name]) => (
        <label key={k} className="block text-[13px] font-semibold">{name}
          <input type="number" min="0" className="input mt-1 w-full" value={own[k] || ''} onChange={(e) => setOwn({ ...own, [k]: Number(e.target.value) || 0 })} />
        </label>
      ))}
    </div>
  );
}
