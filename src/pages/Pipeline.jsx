import { usePaper, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookMarked, Check, Copy, Download, ExternalLink, FileDown, FileText, FileUp, Filter, Globe2, Languages, ListChecks,
  Loader2, Pause, Play, Plus, Search, Trash2, Workflow, X,
} from 'lucide-react';
import { Page, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { Fold, RunPlan, WaitNote } from '../components/ReadingParts.jsx';
import Journey from '../components/Journey.jsx';
import { REVIEW_STEPS, REVIEW_TEMPLATES } from '../lib/journeys.js';
import { setStore, useStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { useArabic } from '../lib/lang.js';
import { saveToDevice } from '../lib/saveFile.js';
import { markdownToDocx } from '../lib/docx.js';
import { ARABIC_SITES, prismaCounts, prismaSvg, sourceName, toBib, toCsvRecords, toRis } from '../lib/pipeline.js';
import {
  abstractsOf, acceptSuggestions, addToLibrary, arabicWords, attachPdf, copyToPrisma, decide, fullTextDecision, importInto,
  kept, newPipeline, patchPipeline, pausePipeline, pdfZip, removePipeline, runDownloads, runHarvest, runReview,
  runScreen, sessionPdfs, usePipelineLive,
} from '../lib/pipelinerunner.js';

const MAIN = ['pubmed', 'europepmc', 'openalex', 's2'];
const ARABIC = ['pubmed_ar', 'europepmc_ar', 'openalex_ar'];
const slug = (t) => String(t || 'literature').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'literature';
const cite = (r) => [r.authors[0]?.family ? `${r.authors[0].family}${r.authors.length > 1 ? ' et al.' : ''}` : '', r.year, r.journal].filter(Boolean).join(' · ');

// The literature pipeline on one page: gather the studies from several
// databases (and Arabic-language studies), remove duplicates, screen them
// against the researcher's criteria with AI suggestions the researcher
// confirms, draw the PRISMA flow diagram, fetch legal open copies, and write
// the review chapter only from the papers that were kept.
export default function Pipeline() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const [list] = useStore('pipelines', []);
  const [projects] = useStore('projects', []);
  useStore('pipelineAbs', {});
  const [currentId, setCurrentId] = useState(() => list[0]?.id || '');
  const p = list.find((x) => x.id === currentId) || null;
  const live = usePipelineLive(p?.id || '-');
  const [params] = useSearchParams();
  const [open, setOpen] = useState(() => new Set(params.get('open') ? params.get('open').split(',') : [p ? 'screen' : 'gather']));
  const toggle = (k) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const act = async (name, fn) => {
    setBusy(name); setError(''); setNote('');
    try { await fn(); } catch (e) { setError(e?.message || String(e)); }
    setBusy('');
  };
  const chip = (on) => `chip ${on ? 'chip-on' : ''}`;

  // ---------- 1. gather ----------
  const [topic, setTopic] = useState(() => params.get('topic') || '');
  const [query, setQuery] = useState('');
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
    const made = newPipeline({ topic: t, query: (query.trim() || t), sources: chosen, max: Number(max), arabicQuery: arabicQuery.trim() });
    setCurrentId(made.id);
    setOpen(new Set(['gather']));
    await runHarvest(made.id);
    setOpen(new Set(['gather', 'screen']));
  });
  const suggestArabic = () => act('arabic', async () => setArabicQuery(await arabicWords(topic.trim() || query.trim())));
  const [importText, setImportText] = useState('');
  const doImport = (text) => act('import', async () => {
    const out = importInto(p.id, text);
    if (!out) { setError(L('No references were found in that text. Export them as RIS or BibTeX and try again.', 'لم أجد مراجع في هذا النص. صدّرها بصيغة RIS أو BibTeX وحاول مجددًا.')); return; }
    setImportText('');
    setNote(L(`${out.read} read, ${out.added} new after removing duplicates.`, `قُرئ ${out.read}، والجديد منها بعد حذف المكرر ${out.added}.`));
  });
  const download = (blob, ext) => act('save', async () => setNote(await saveToDevice(blob, `${slug(p.topic)}.${ext}`)));

  // ---------- 2. screen ----------
  const abstracts = p ? abstractsOf(p.id) : {};
  const [view, setView] = useState('todo');
  const [shown, setShown] = useState(30);
  const screen = p?.screen || {};
  const groups = useMemo(() => {
    const g = { todo: [], include: [], exclude: [], unsure: [] };
    for (const r of p?.records || []) {
      const s = screen[r.id] || {};
      if (s.decision) g[s.decision].push(r);
      else { g.todo.push(r); if (s.ai === 'unsure') g.unsure.push(r); }
    }
    // Records the AI suggests including come first among those to decide.
    const order = { include: 0, unsure: 1, exclude: 2 };
    g.todo.sort((a, b) => (order[screen[a.id]?.ai] ?? 3) - (order[screen[b.id]?.ai] ?? 3));
    return g;
  }, [p, screen]);
  const suggested = p ? p.records.filter((r) => screen[r.id]?.ai).length : 0;

  // ---------- 3. PRISMA ----------
  const counts = p ? prismaCounts(p) : null;
  const svg = counts ? prismaSvg(counts, { arabic }) : '';

  // ---------- 4. open copies ----------
  const keptList = p ? kept(p) : [];
  const oa = p?.oa || {};
  const oaCount = (st) => keptList.filter((r) => oa[r.id]?.status === st).length;
  const [folder, setFolder] = useState('');
  const toLibrary = () => act('library', async () => {
    const out = addToLibrary(p.id, folder || null);
    setNote(L(`${out.added} papers added to your Library.`, `أُضيفت ${out.added} ورقة إلى مكتبتك.`));
  });
  const toTable = () => act('table', async () => {
    const out = addToLibrary(p.id, folder || null);
    setStore('readingPick', out.ids);
    navigate('/read?open=table');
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

  // ---------- the plan, step by step ----------
  const running = (flag) => (flag === 'working' ? (live ? 'working' : 'paused') : flag);
  const openOnly = (k) => () => setOpen(new Set([k]));
  const decided = p ? p.records.length - groups.todo.length : 0;
  const plan = !p ? [] : [
    {
      id: 'gather', label: L('Gather the studies from each database', 'اجمع الدراسات من كل قاعدة بيانات'), onOpen: openOnly('gather'),
      state: p.state === 'harvesting' ? (live ? 'working' : 'paused') : 'done',
      detail: p.state === 'harvesting' ? liveLine() : L(`${p.identified} found, ${p.duplicates} duplicates removed`, `وُجد ${p.identified}، وحُذف ${p.duplicates} مكررًا`),
    },
    {
      id: 'screen', label: L('Screen them against your criteria (the AI suggests, you decide)', 'افرزها حسب معاييرك (يقترح الذكاء الاصطناعي وأنت تقرر)'), onOpen: openOnly('screen'),
      state: p.state === 'harvesting' ? 'waiting' : running(p.screening) || (decided && !groups.todo.length ? 'done' : 'waiting'),
      detail: p.state === 'harvesting' ? '' : p.screening === 'working' && live ? liveLine() : L(`${decided} of ${p.records.length} decided by you, ${suggested} suggested by the AI`, `قررت ${decided} من ${p.records.length}، واقترح الذكاء الاصطناعي ${suggested}`),
    },
    {
      id: 'prisma', label: L('Draw the PRISMA flow diagram', 'ارسم مخطط PRISMA'), onOpen: openOnly('prisma'),
      state: p.records.length && !groups.todo.length ? 'done' : 'waiting',
      detail: groups.todo.length ? L(`Ready when every record is decided (${groups.todo.length} left)`, `يكتمل عندما تُحسم كل السجلات (بقي ${groups.todo.length})`) : '',
    },
    {
      id: 'oa', label: L('Get the legal open-access PDFs of the papers you kept', 'احصل على الملفات المفتوحة قانونيًا للأوراق التي أبقيتها'), onOpen: openOnly('oa'),
      state: running(p.downloading) || 'waiting',
      detail: p.downloading === 'working' && live ? liveLine() : p.downloading ? L(`${oaCount('pdf')} PDFs, ${oaCount('text')} free full texts, ${oaCount('link')} links to open yourself`, `${oaCount('pdf')} ملف PDF، و${oaCount('text')} نص كامل مجاني، و${oaCount('link')} رابطًا تفتحه بنفسك`) : '',
    },
    {
      id: 'review', label: L('Write the review chapter from the kept papers', 'اكتب فصل الدراسات السابقة من الأوراق المحتفظ بها'), onOpen: openOnly('review'),
      state: running(p.reviewing) || 'waiting',
      detail: p.reviewing === 'working' && live ? liveLine() : p.review ? L(`${p.review.checked} sentences checked against their papers`, `طوبقت ${p.review.checked} جملة مع أوراقها`) : '',
    },
  ];
  const carryOn = () => {
    const stuck = plan.find((x) => x.state === 'paused' || x.state === 'error');
    if (!stuck) return;
    if (stuck.id === 'gather') runHarvest(p.id);
    if (stuck.id === 'screen') runScreen(p.id);
    if (stuck.id === 'oa') runDownloads(p.id);
    if (stuck.id === 'review') runReview(p.id, { words: Number(words) });
  };

  return (
    <Page pick="paper" title={L('Literature pipeline', 'مسار الأدبيات')}
      subtitle={L('Gather, screen, PRISMA, open PDFs and the review chapter, from real papers only', 'الجمع والفرز ومخطط PRISMA والملفات المفتوحة وفصل الدراسات السابقة، من أوراق حقيقية فقط')}>
      {!hasKey() && <NeedKeyNote />}
      <Journey id="review" title="Review journey: step by step" titleAr="رحلة المراجعة خطوة بخطوة" steps={REVIEW_STEPS} templates={REVIEW_TEMPLATES} />
      {list.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select className="input min-w-0 flex-1" value={currentId} onChange={(e) => setCurrentId(e.target.value)} aria-label={L('Saved searches', 'عمليات البحث المحفوظة')}>
            <option value="">{L('New search…', 'بحث جديد…')}</option>
            {list.map((x) => <option key={x.id} value={x.id}>{x.topic} ({x.records.length})</option>)}
          </select>
          {p && <button type="button" className="btn-ghost inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px] text-red-600" onClick={() => { if (window.confirm(L('Delete this search and its decisions?', 'أأحذف هذا البحث وقراراته؟'))) { removePipeline(p.id); setCurrentId(''); } }}><Trash2 size={14} aria-hidden="true" /> {L('Delete', 'حذف')}</button>}
        </div>
      )}
      <ErrorNote error={error} />
      {note && <p className="text-[13px] font-semibold text-emerald-700" aria-live="polite">{note}</p>}
      {p && (
        <RunPlan title={L('The plan, step by step', 'الخطة خطوة بخطوة')} steps={plan} L={L} live={live} liveId={p.id}
          onStop={plan.some((x) => x.state === 'working') ? () => pausePipeline(p.id) : null}
          onCarryOn={hasKey() || plan.find((x) => x.state === 'paused' || x.state === 'error')?.id === 'gather' ? carryOn : null} />
      )}

      <div className="space-y-3">
        <Fold icon={Search} open={open.has('gather')} onToggle={() => toggle('gather')}
          title={L('1. Gather the studies', '١. اجمع الدراسات')}
          note={p ? L(`${p.identified} found, ${p.duplicates} duplicates removed, ${p.records.length} left`, `وُجد ${p.identified}، وحُذف ${p.duplicates} مكررًا، وبقي ${p.records.length}`) : L('PubMed, Europe PMC, OpenAlex, Semantic Scholar, and Arabic-language studies', 'PubMed وEurope PMC وOpenAlex وSemantic Scholar والدراسات المنشورة بالعربية')}>
          {!p ? (
            <div className="space-y-3">
              <FromPaper paper={paper} value={topic} set={setTopic} pick="title" what="title" whatAr="العنوان" />
              <label className="block text-[13px] font-semibold">{L('Your topic or review question', 'موضوعك أو سؤال المراجعة')}
                <textarea className="input mt-1 w-full" rows={2} dir="auto" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={L('Zinc for acute diarrhoea in children under five', 'الزنك لعلاج الإسهال الحاد عند الأطفال دون الخامسة')} />
              </label>
              <label className="block text-[13px] font-semibold">{L('Search words (English, as the databases use them)', 'كلمات البحث (بالإنجليزية كما تستخدمها قواعد البيانات)')}
                <input className="input mt-1 w-full" dir="ltr" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L('Left empty, your topic is used', 'إذا تُركت فارغة يُستخدم موضوعك')} />
              </label>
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
                {['100', '250', '500'].map((n) => <button key={n} type="button" className={chip(max === n)} onClick={() => setMax(n)}>{n}</button>)}
              </div>
              <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" disabled={!topic.trim() || Boolean(busy)} onClick={start}>
                {busy === 'gather' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Gather the studies', 'اجمع الدراسات')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">
                {Object.entries(p.bySource).map(([src, n]) => (
                  <li key={src} className="rounded-[12px] bg-surface-wash px-3 py-2">
                    <span className="font-semibold">{sourceName(src, arabic)}</span>: {n}
                    {p.totals?.[src] > n && <span className="muted"> {L(`of ${p.totals[src]}`, `من ${p.totals[src]}`)}</span>}
                    {p.errors?.[src] && <span className="block text-[12px] text-amber-800">{p.errors[src] === 'stopped' ? L('Stopped by you', 'أوقفته أنت') : `${L('Stopped early', 'توقف مبكرًا')}: ${p.errors[src]}`}</span>}
                  </li>
                ))}
              </ul>
              {p.records.some((r) => r.lang === 'ar') && <p className="text-[13px]">{L(`${p.records.filter((r) => r.lang === 'ar').length} of them are in Arabic.`, `منها ${p.records.filter((r) => r.lang === 'ar').length} بالعربية.`)}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toCsvRecords(p.records, { abstracts, screen: Object.fromEntries(Object.entries(screen).map(([k, v]) => [k, { decision: v.decision, reason: v.reason }])), oa })], { type: 'text/csv' }), 'csv')}><Download size={14} aria-hidden="true" /> CSV</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toBib(p.records)], { type: 'application/x-bibtex' }), 'bib')}><Download size={14} aria-hidden="true" /> BibTeX</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => download(new Blob([toRis(p.records, abstracts)], { type: 'application/x-research-info-systems' }), 'ris')}><Download size={14} aria-hidden="true" /> RIS</button>
                <button type="button" className="btn-ghost inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => { setCurrentId(''); setOpen(new Set(['gather'])); }}><Plus size={14} aria-hidden="true" /> {L('New search', 'بحث جديد')}</button>
              </div>
              <ArabicSites L={L} arabic={arabic} words={p.arabicQuery} />
              <details className="rounded-[12px] border border-line p-3">
                <summary className="cursor-pointer text-[13px] font-semibold">{L('Add results you exported from another database (RIS or BibTeX)', 'أضف نتائج صدّرتها من قاعدة أخرى (RIS أو BibTeX)')}</summary>
                <div className="mt-2 space-y-2">
                  <textarea className="input w-full font-mono text-[12px]" rows={4} dir="ltr" value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="TY  - JOUR …  or  @article{…}" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="mod-solid inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 text-[13px] font-semibold" disabled={!importText.trim()} onClick={() => doImport(importText)}><Plus size={14} aria-hidden="true" /> {L('Add and remove duplicates', 'أضف واحذف المكرر')}</button>
                    <label className="btn-soft inline-flex min-h-[40px] cursor-pointer items-center gap-1 px-3 text-[13px]"><FileUp size={14} aria-hidden="true" /> {L('From a file', 'من ملف')}
                      <input type="file" accept=".ris,.bib,.txt,.nbib" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) doImport(await f.text()); }} />
                    </label>
                  </div>
                </div>
              </details>
            </div>
          )}
        </Fold>

        {p && (
          <>
            <Fold icon={Filter} open={open.has('screen')} onToggle={() => toggle('screen')}
              title={L('2. Screen by your criteria', '٢. افرز حسب معاييرك')}
              note={L(`${groups.include.length} included, ${groups.exclude.length} excluded, ${groups.todo.length} to decide`, `${groups.include.length} مشمولة، ${groups.exclude.length} مستبعدة، ${groups.todo.length} بانتظار قرارك`)}>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-[13px] font-semibold">{L('Include if', 'تُشمل إذا')}
                  <textarea className="input mt-1 w-full" rows={3} dir="auto" value={p.include} onChange={(e) => patchPipeline(p.id, (x) => ({ ...x, include: e.target.value }))} placeholder={L('Children under 5; zinc given; RCT or cohort; 2000 onwards', 'أطفال دون الخامسة؛ أُعطي الزنك؛ تجربة عشوائية أو أترابية؛ من 2000')} />
                </label>
                <label className="block text-[13px] font-semibold">{L('Exclude if', 'تُستبعد إذا')}
                  <textarea className="input mt-1 w-full" rows={3} dir="auto" value={p.exclude} onChange={(e) => patchPipeline(p.id, (x) => ({ ...x, exclude: e.target.value }))} placeholder={L('Adults only; animal studies; reviews; letters', 'بالغون فقط؛ دراسات حيوانية؛ مراجعات؛ رسائل')} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.screening === 'working' && live
                  ? <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => pausePipeline(p.id)}><Pause size={14} aria-hidden="true" /> {L('Pause', 'إيقاف مؤقت')}</button>
                  : hasKey() && suggested < p.records.length && (
                    <button type="button" className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold" disabled={!p.include.trim() && !p.exclude.trim()} onClick={() => runScreen(p.id)}>
                      <Play size={16} aria-hidden="true" /> {suggested ? L(`Carry on (${suggested} of ${p.records.length} done)`, `تابع (${suggested} من ${p.records.length})`) : L('Suggest a decision for each study', 'اقترح قرارًا لكل دراسة')}
                    </button>
                  )}
                {groups.todo.some((r) => ['include', 'exclude'].includes(screen[r.id]?.ai)) && (
                  <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => acceptSuggestions(p.id)}><Check size={14} aria-hidden="true" /> {L('Accept the include and exclude suggestions', 'اقبل اقتراحات الشمول والاستبعاد')}</button>
                )}
              </div>
              {p.screenError && <ErrorNote error={p.screenError} />}
              <p className="muted text-[12px] leading-4">{L('The AI only suggests, from the title and abstract. Nothing counts as included or excluded until you decide; “unsure” is always left to you.', 'الذكاء الاصطناعي يقترح فقط من العنوان والملخص. لا تُحسب دراسة مشمولة أو مستبعدة حتى تقرر أنت، و«غير متأكد» يبقى لك دائمًا.')}</p>
              <div className="flex flex-wrap gap-2">
                {[['todo', L('To decide', 'بانتظارك'), groups.todo.length], ['unsure', L('Unsure', 'غير متأكد'), groups.unsure.length], ['include', L('Included', 'مشمولة'), groups.include.length], ['exclude', L('Excluded', 'مستبعدة'), groups.exclude.length]].map(([k, label, n]) => (
                  <button key={k} type="button" className={chip(view === k)} onClick={() => { setView(k); setShown(30); }}>{label} ({n})</button>
                ))}
              </div>
              <ul className="space-y-2">
                {groups[view].slice(0, shown).map((r) => <RecordRow key={r.id} r={r} s={screen[r.id] || {}} abstract={abstracts[r.id]} L={L} arabic={arabic} onDecide={(d) => decide(p.id, r.id, d)} />)}
              </ul>
              {groups[view].length > shown && <button type="button" className="btn-ghost min-h-[40px] w-full text-[13px]" onClick={() => setShown(shown + 30)}>{L(`Show more (${groups[view].length - shown} left)`, `أظهر المزيد (بقي ${groups[view].length - shown})`)}</button>}
            </Fold>

            <Fold icon={Workflow} open={open.has('prisma')} onToggle={() => toggle('prisma')}
              title={L('3. PRISMA flow diagram', '٣. مخطط تدفق PRISMA')}
              note={L(`${counts.included} studies included so far`, `${counts.included} دراسة مشمولة حتى الآن`)}>
              {/* The SVG is built by the app from counts, with every text escaped. */}
              <div className="overflow-hidden rounded-[12px] border border-line bg-white [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => act('save', async () => setNote(await saveToDevice(new Blob([svg], { type: 'image/svg+xml' }), `PRISMA-${slug(p.topic)}.svg`)))}><Download size={14} aria-hidden="true" /> {L('Download (SVG)', 'تنزيل (SVG)')}</button>
                <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => { copyToPrisma(p.id); setNote(L('Counts copied to the PRISMA tab of Meta-analysis.', 'نُسخت الأعداد إلى تبويب PRISMA في التحليل التلوي.')); }}><ListChecks size={14} aria-hidden="true" /> {L('Copy counts to the PRISMA tab', 'انسخ الأعداد إلى تبويب PRISMA')}</button>
              </div>
            </Fold>

            <Fold icon={FileDown} open={open.has('oa')} onToggle={() => toggle('oa')}
              title={L('4. Open-access PDFs', '٤. الملفات المفتوحة الوصول')}
              note={L(`${oaCount('pdf')} downloaded, ${oaCount('text')} full texts read, ${oaCount('link')} to open, ${oaCount('none')} with no open copy`, `${oaCount('pdf')} نُزّلت، ${oaCount('text')} نص كامل قُرئ، ${oaCount('link')} للفتح، ${oaCount('none')} بلا نسخة مفتوحة`)}>
              {!keptList.length ? <p className="text-[13px]">{L('Include studies in step 2 first.', 'اشمل دراسات في الخطوة ٢ أولًا.')}</p> : (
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
                      <option value="">{L('Unfiled', 'بلا مجلد')}</option>
                      {projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                    <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={toLibrary}><BookMarked size={14} aria-hidden="true" /> {L('Add to my Library', 'أضف إلى مكتبتي')}</button>
                    <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={toTable}><FileText size={14} aria-hidden="true" /> {L('Extraction table from these', 'جدول استخلاص منها')}</button>
                  </div>
                </>
              )}
            </Fold>

            <Fold icon={FileText} open={open.has('review')} onToggle={() => toggle('review')}
              title={L('5. The literature review chapter', '٥. فصل الدراسات السابقة')}
              note={L('Written only from the studies you kept, each sentence checked against its paper', 'يُكتب فقط من الدراسات التي أبقيتها، وكل جملة مفحوصة مقابل ورقتها')}>
              {!keptList.length ? <p className="text-[13px]">{L('Include studies in step 2 first.', 'اشمل دراسات في الخطوة ٢ أولًا.')}</p> : (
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
              )}
            </Fold>
          </>
        )}
      </div>
    </Page>
  );
}

function RecordRow({ r, s, abstract, L, arabic, onDecide }) {
  const ai = s.ai;
  const tone = { include: 'text-emerald-700', exclude: 'text-red-700', unsure: 'text-amber-800' };
  return (
    <li className="space-y-1.5 rounded-[14px] border border-line p-3">
      <p className="text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]" dir="auto">{r.title}</p>
      <p className="muted text-[12px] leading-4 [overflow-wrap:anywhere]">
        {cite(r)} · {r.sources.map((x) => sourceName(x, arabic)).join(', ')}{r.lang === 'ar' ? ` · ${L('Arabic', 'عربية')}` : ''}
      </p>
      {ai && <p className={`text-[13px] leading-5 ${tone[ai]}`}>{L('Suggested', 'المقترح')}: <span className="font-semibold">{{ include: L('include', 'شمول'), exclude: L('exclude', 'استبعاد'), unsure: L('unsure', 'غير متأكد') }[ai]}</span>{s.aiReason ? `: ${s.aiReason}` : ''}</p>}
      {s.decision && <p className="text-[13px] font-semibold">{L('Your decision', 'قرارك')}: {s.decision === 'include' ? L('included', 'مشمولة') : L('excluded', 'مستبعدة')}</p>}
      {abstract && <details><summary className="cursor-pointer text-[12px] font-semibold text-brand-800">{L('Abstract', 'الملخص')}</summary><p className="mt-1 text-[13px] leading-5" dir="auto">{abstract}</p></details>}
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={s.decision === 'include'} className={`chip ${s.decision === 'include' ? 'chip-on' : ''}`} onClick={() => onDecide(s.decision === 'include' ? null : 'include')}><Check size={13} aria-hidden="true" /> {L('Include', 'اشمل')}</button>
        <button type="button" aria-pressed={s.decision === 'exclude'} className={`chip ${s.decision === 'exclude' ? 'chip-on' : ''}`} onClick={() => onDecide(s.decision === 'exclude' ? null : 'exclude')}><X size={13} aria-hidden="true" /> {L('Exclude', 'استبعد')}</button>
      </div>
    </li>
  );
}

function OaRow({ r, o, s, L, pid, setError }) {
  const st = o?.status;
  const label = {
    pdf: L('PDF downloaded', 'نُزّل الملف'),
    text: L('Open full text read (Europe PMC)', 'قُرئ النص الكامل المفتوح (Europe PMC)'),
    link: L('Open copy, could not download here', 'نسخة مفتوحة تعذّر تنزيلها هنا'),
    none: L('No open copy found', 'لا توجد نسخة مفتوحة'),
    error: L('Could not check', 'تعذّر الفحص'),
  }[st] || L('Not checked yet', 'لم يُفحص بعد');
  const tone = { pdf: 'text-emerald-700', text: 'text-emerald-700', link: 'text-amber-800', none: 'muted', error: 'text-red-700' }[st] || 'muted';
  return (
    <li className="space-y-1 rounded-[14px] border border-line p-3">
      <p className="text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]" dir="auto">{r.title}</p>
      <p className="muted text-[12px]">{cite(r)}</p>
      <p className={`text-[12px] font-semibold ${tone}`}>{label}{s.fullText === 'exclude' ? ` · ${L('excluded after reading', 'استُبعدت بعد القراءة')}: ${s.fullReason}` : ''}</p>
      <div className="flex flex-wrap gap-2">
        {o?.url && /^https:\/\//.test(o.url) && <a href={o.url} target="_blank" rel="noreferrer" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]"><ExternalLink size={13} aria-hidden="true" /> {L('Open', 'افتح')}</a>}
        {st !== 'pdf' && st !== 'text' && (
          <label className="btn-soft inline-flex min-h-[34px] cursor-pointer items-center gap-1 px-3 text-[12px]"><FileUp size={13} aria-hidden="true" /> {L('Add my PDF', 'أضف ملفي')}
            <input type="file" accept="application/pdf" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await attachPdf(pid, r.id, f); } catch (err) { setError(err?.message === 'scanned' ? L('This PDF has almost no text; it may be a scan.', 'هذا الملف يكاد يخلو من النص؛ قد يكون صورًا ممسوحة.') : (err?.message || String(err))); } }} />
          </label>
        )}
        {s.fullText === 'exclude'
          ? <button type="button" className="btn-ghost min-h-[34px] px-3 text-[12px]" onClick={() => fullTextDecision(pid, r.id, false)}>{L('Keep it after all', 'أبقِها')}</button>
          : <button type="button" className="btn-ghost min-h-[34px] px-3 text-[12px]" onClick={() => { const why = window.prompt(L('Why is it excluded after reading the full text?', 'لماذا تُستبعد بعد قراءة النص الكامل؟')); if (why !== null) fullTextDecision(pid, r.id, true, why.trim() || L('Not eligible on full text', 'غير مؤهلة بعد قراءة النص')); }}>{L('Exclude after reading', 'استبعد بعد القراءة')}</button>}
      </div>
    </li>
  );
}

function ArabicSites({ L, arabic, words }) {
  const [copied, setCopied] = useState(false);
  const access = (a) => ({ open: L('free to search', 'بحث مجاني'), subscription: L('needs a subscription, usually through your university', 'يحتاج اشتراكًا، عادة عبر جامعتك'), egypt: L('free for Egyptian citizens, with a national ID', 'مجاني للمصريين بالرقم القومي') }[a]);
  return (
    <details className="rounded-[12px] border border-line p-3">
      <summary className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold"><Globe2 size={14} aria-hidden="true" /> {L('Arabic databases to search yourself', 'قواعد عربية تبحث فيها بنفسك')}</summary>
      <div className="mt-2 space-y-2 text-[13px] leading-5">
        <p>{L('These have no open connection the app can use, and some are paid. Search them in your browser, export the results as RIS or BibTeX where the site offers it, and add them below; they are merged without duplicates.', 'هذه القواعد بلا اتصال مفتوح يستطيع التطبيق استخدامه، وبعضها مدفوع. ابحث فيها من متصفحك، وصدّر النتائج بصيغة RIS أو BibTeX إن أتاحها الموقع، ثم أضفها بالأسفل؛ تُدمج دون تكرار.')}</p>
        {words && (
          <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-wash p-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" dir="rtl">{words}</span>
            <button type="button" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]" onClick={() => { navigator.clipboard?.writeText(words); setCopied(true); }}><Copy size={13} aria-hidden="true" /> {copied ? L('Copied', 'نُسخت') : L('Copy the Arabic words', 'انسخ الكلمات العربية')}</button>
          </div>
        )}
        <ul className="space-y-1.5">
          {ARABIC_SITES.map((s) => (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-800 hover:underline">{arabic ? s.ar : s.name}</a>
              <span className="muted"> · {access(s.access)}</span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function ReviewText({ text }) {
  return (
    <div className="space-y-2 text-[14px] leading-6" dir="auto">
      {text.split(/\n{2,}/).map((block, i) => (block.startsWith('### ')
        ? <p key={i} className="pt-1 text-[15px] font-semibold">{block.slice(4)}</p>
        : <p key={i}>{block}</p>))}
    </div>
  );
}

