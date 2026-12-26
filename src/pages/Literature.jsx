import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, BellPlus, ChevronRight, FlaskConical, HandCoins, Languages, Loader2, MapPin, Network, Rocket, Search, Sparkles, TrendingUp, UserPlus } from 'lucide-react';
import { Page, PaperCard, Spinner, ErrorNote, AiText, CopyButton, ListenButton, Feature, FeatureList } from '../components/ui.jsx';
import { searchPubMed, searchSemanticScholar, localEvidence, searchTrials, topicTrend } from '../lib/sources.js';
import { translateSearch } from '../lib/searchTranslate.js';
import { dedupePapers } from '../lib/voice2.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { AiLockedNote, useAiReady } from '../components/AiLocked.jsx';
import { countPapers } from '../lib/plural.js';
import { deepReviewPlan, hasKey, literatureReview, searchStrategy, verifyAgainstSources } from '../lib/ai.js';
import { FundingPreprintSection } from '../components/round2b.jsx';
import { usePaper, useFill, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useArabic } from '../lib/lang.js';
import { nearestFirst, searchPlan } from '../lib/proposalchain.js';
import { searchError } from '../lib/netError.js';
import PreviousStudies from '../components/PreviousStudies.jsx';
import FindTabs from '../components/FindTabs.jsx';
import WatchedSearches from '../components/WatchedSearches.jsx';

const SOURCES = [
  { id: 'pubmed', name: 'PubMed', note: ['Medicine, with full citation details', 'الطب، مع بيانات الاستشهاد كاملة'] },
  { id: 'scholar', name: 'Semantic Scholar', note: ['All fields, with citation counts', 'كل المجالات، مع عدد الاستشهادات'] },
];

export default function Literature() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const aiReady = useAiReady();
  const [params] = useSearchParams();
  // /lit-search fills the box (the search runs only when the user presses Search)
  const [query, setQuery] = useState(() => params.get('q') || '');
  const paper = usePaper();
  useFill(paper, query, setQuery, searchTerms);
  const [source, setSource] = useState('pubmed');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [library] = useStore('library', []);
  const [watchNote, setWatchNote] = useState('');
  const [deepTopic, setDeepTopic] = useState('');
  const [deepStep, setDeepStep] = useState('');
  const [deepOut, setDeepOut] = useState('');
  const [deepPapers, setDeepPapers] = useState([]);
  const [localPapers, setLocalPapers] = useState(null);
  const [trials, setTrials] = useState(null);
  const [trend, setTrend] = useState(null);
  const [extrasBusy, setExtrasBusy] = useState('');
  const [searchLog, setSearchLog] = useStore('searchLog', []);
  const [authorWatch, setAuthorWatch] = useState('');
  const savedIds = new Set(library.map((p) => p.id));

  const runExtra = async (kind) => {
    const topic = query.trim();
    if (!topic) { setError(L('Type a topic in the search box first.', 'اكتب موضوعًا في مربع البحث أولًا.')); return; }
    setExtrasBusy(kind); setError('');
    try {
      if (kind === 'local') setLocalPapers(await localEvidence(topic));
      if (kind === 'trials') setTrials(await searchTrials(topic));
      if (kind === 'trend') setTrend(await topicTrend(topic));
      setSearchLog([{ id: uid(), date: new Date().toISOString().slice(0, 10), database: kind, query: topic }, ...searchLog].slice(0, 100));
    } catch (e) { setError(searchError(e, kind === 'trials' ? L('The trial registry', 'سجل التجارب') : L('The database', 'قاعدة البيانات'), '', arabic)); }
    setExtrasBusy('');
  };

  const watchSearch = () => {
    const watches = getStore('watches', []);
    if (watches.some((w) => w.query === query.trim())) { setWatchNote(L('Already watching this search.', 'تتابع هذا البحث بالفعل.')); return; }
    setStore('watches', [...watches, { id: uid(), query: query.trim(), source, lastChecked: Date.now(), seenIds: (results || []).map((p) => p.id) }]);
    setWatchNote(L('Watching: new papers on this search will appear on Home.', 'تتم المتابعة: ستظهر الأوراق الجديدة لهذا البحث في الصفحة الرئيسية.'));
  };

  const runDeepReview = async () => {
    if (!deepTopic.trim()) return;
    setError(''); setDeepOut(''); setDeepPapers([]);
    try {
      setDeepStep(L('Planning sub-questions…', 'أخطط للأسئلة الفرعية…'));
      const plan = await deepReviewPlan(deepTopic);
      const grab = (label) => plan.match(new RegExp(`^${label}:\\s*(.+)$`, 'm'))?.[1]?.trim() || '';
      const queries = [grab('QUERY1'), grab('QUERY2'), grab('QUERY3'), grab('QUERY4')].filter(Boolean);
      const collected = new Map();
      for (let i = 0; i < queries.length; i += 1) {
        setDeepStep(L(`Searching sub-question ${i + 1} of ${queries.length}…`, `أبحث في السؤال الفرعي ${i + 1} من ${queries.length}…`));
        const found = await searchPubMed(queries[i], 5).catch(() => []);
        for (const p of found) if (p.abstract) collected.set(p.id, p);
      }
      const papers = [...collected.values()].slice(0, 16);
      if (papers.length < 3) throw new Error(L('Too few papers with abstracts were found. Try a broader topic.', 'وُجدت أوراق قليلة جدًا بملخصات. جرّب موضوعًا أوسع.'));
      setDeepPapers(papers);
      setDeepStep(L(`Synthesising ${countPapers(papers.length)}…`, `أجمع ${countPapers(papers.length, true)} في مسودة…`));
      const draft = await literatureReview(papers, deepTopic, 'APA 7th');
      setDeepStep(L('Checking every claim against the sources…', 'أتحقق من كل ادعاء مقابل المصادر…'));
      setDeepOut(await verifyAgainstSources(draft, papers));
      setDeepStep('');
    } catch (e) {
      setError(e.message);
      setDeepStep('');
    }
  };

  const [topic, setTopic] = useState('');
  const [strategy, setStrategy] = useState(null);
  const [strategyBusy, setStrategyBusy] = useState(false);

  const buildStrategy = async () => {
    if (!topic.trim()) return;
    setStrategyBusy(true); setError('');
    try {
      const text = await searchStrategy(topic);
      const grab = (label) => text.match(new RegExp(`^${label}:\\s*(.+)$`, 'm'))?.[1]?.trim() || '';
      setStrategy({ pubmed: grab('PUBMED'), scholar: grab('SCHOLAR'), keywords: grab('KEYWORDS'), watch: grab('WATCH') });
    } catch (err) {
      setError(err.message);
    }
    setStrategyBusy(false);
  };

  const applyStrategy = (which) => {
    if (!strategy) return;
    setSource(which);
    setQuery(which === 'pubmed' ? strategy.pubmed : strategy.scholar);
  };

  const run = async (e) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setBusy(true); setError(''); setResults(null);
    try {
      const found = source === 'pubmed' ? await searchPubMed(query) : await searchSemanticScholar(query);
      // The papers on every subject of the search come first, and one about another place with a like name goes last.
      setResults(nearestFirst(dedupePapers(found), searchPlan(query).names));
    } catch (err) {
      const [name, other] = source === 'pubmed' ? ['PubMed', 'Semantic Scholar'] : ['Semantic Scholar', 'PubMed'];
      setError(searchError(err, name, other, arabic));
    }
    setBusy(false);
  };

  const savedNote = (list) => list.map((paper) => (
    <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} hideRelated />
  ));
  const topicBox = (
    <>
      <FromPaper paper={paper} value={query} set={setQuery} pick={searchTerms} what="keywords" whatAr="الكلمات المفتاحية" />
      <input className="input" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder={L('Topic, e.g. zinc childhood diarrhoea', 'الموضوع، مثل zinc childhood diarrhoea')} />
    </>
  );

  return (
    <Page pick="paper" title={L('Find', 'بحث')} subtitle={L('Real papers from PubMed, Semantic Scholar, OpenAlex, Europe PMC and DOAJ, never invented. No search is complete, so each result says where it came from.', 'أوراق حقيقية من PubMed وSemantic Scholar وOpenAlex وEurope PMC وDOAJ، لا تُختلق أبدًا. لا يوجد بحث كامل، لذلك تذكر كل نتيجة مصدرها.')}>
      <FindTabs L={L} />
      <form onSubmit={run} className="card space-y-3">
        <div className="flex gap-2">
          <input className="input flex-1" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={L('What to search for', 'ما تبحث عنه')}
            placeholder={L('e.g. zinc supplementation childhood diarrhoea', 'مثلًا: zinc supplementation childhood diarrhoea')} enterKeyHint="search" />
          <button className="btn-primary shrink-0 px-4" disabled={busy || !query.trim()}>
            <Search size={19} /> {L('Search', 'ابحث')}
          </button>
        </div>
        <details className="text-[13px]">
          <summary className="cursor-pointer font-semibold text-brand-800">{L(`More: searching ${SOURCES.find((s) => s.id === source).name}`, `المزيد: البحث في ${SOURCES.find((s) => s.id === source).name}`)}</summary>
          <div className="mt-2 flex items-center gap-2">
            {SOURCES.map((s) => (
              <button key={s.id} type="button" aria-pressed={source === s.id} onClick={() => setSource(s.id)}
                className={`chip ${source === s.id ? 'chip-on' : ''}`}>{s.name}</button>
            ))}
          </div>
          <p className="muted mt-1.5">{L(...SOURCES.find((s) => s.id === source).note)}. {L('PubMed understands field tags like', 'يفهم PubMed وسوم الحقول مثل')} <b dir="ltr">diarrhoea[ti] AND child*</b></p>
        </details>
      </form>
      <WatchedSearches L={L} />
      <PreviousStudies />

      <ErrorNote error={error} />
      {busy && <Spinner label={L(`Searching ${source === 'pubmed' ? 'PubMed' : 'Semantic Scholar'}…`, `أبحث في ${source === 'pubmed' ? 'PubMed' : 'Semantic Scholar'}…`)} />}
      {results && !results.length && (
        <p className="card muted text-sm font-semibold">{L('No papers found. Try fewer words, or the other source.', 'لم نجد أوراقًا. جرّب كلمات أقل، أو المصدر الآخر.')}</p>
      )}
      {results && results.length > 0 && (
        <div className="flex items-center gap-2">
          <p className="muted flex-1 text-[13px] font-semibold">{countPapers(results.length, arabic)}</p>
          {watchNote && <p className="text-[13px] font-semibold text-brand-800">{watchNote}</p>}
          <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={watchSearch}>
            <BellPlus size={16} /> {L('Watch', 'تابع')}
          </button>
        </div>
      )}
      {results?.map((paper) => (
        <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} />
      ))}

      <FeatureList title={L('More ways to search', 'طرق أخرى للبحث')}>
        <WayRow to="/snowball" icon={Network} title={L('Start from a paper you trust: what it cites, what cites it', 'ابدأ من ورقة تثق بها: ما تستشهد به وما يستشهد بها')} />
        <WayRow to="/alerts" icon={Bell} title={L('Alerts: new papers on your topics', 'التنبيهات: أوراق جديدة في مواضيعك')} />
        <Feature icon={Sparkles} title={L('Build my search strategy', 'ابنِ استراتيجية البحث')}
          info={L(`Describe the topic in plain words. You get a PubMed query with MeSH terms and synonyms, a Scholar query and keywords to try, and can apply either with one tap.${hasKey() ? '' : ' Needs the app AI or your own key.'}`, `صف الموضوع بكلمات بسيطة. تحصل على استعلام PubMed بمصطلحات MeSH ومرادفاتها، واستعلام Scholar، وكلمات مفتاحية للتجربة، ويمكنك تطبيق أيٍّ منها بلمسة واحدة.${hasKey() ? '' : ' يحتاج ذكاء التطبيق أو مفتاحك الخاص.'}`)}>
          {!aiReady && <AiLockedNote keepsEn="The plain search at the top still works." keepsAr="البحث العادي في أعلى الصفحة ما زال يعمل." />}
          <div className="flex gap-2">
            <input className="input flex-1" value={topic} onChange={(e) => setTopic(e.target.value)}
              placeholder={L('e.g. Does zinc shorten diarrhoea in under-fives?', 'مثلًا: هل يقصّر الزنك مدة الإسهال عند الأطفال دون الخامسة؟')}
              onKeyDown={(e) => e.key === 'Enter' && buildStrategy()} />
            <button className="btn-soft shrink-0 px-4" disabled={!aiReady || strategyBusy || !topic.trim()} onClick={buildStrategy}>
              {strategyBusy ? <Loader2 size={18} className="animate-spin" /> : L('Build', 'ابنِ')}
            </button>
          </div>
          {strategy && (
            <div className="space-y-2.5">
              {strategy.pubmed && (
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <p className="eyebrow">{L('PubMed query', 'استعلام PubMed')}</p>
                  <p className="mt-1 break-words text-sm font-semibold leading-relaxed">{strategy.pubmed}</p>
                  <button className="btn-soft mt-2 min-h-[38px] px-3 text-sm" onClick={() => applyStrategy('pubmed')}>{L('Use in PubMed', 'استخدمه في PubMed')}</button>
                </div>
              )}
              {strategy.scholar && (
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <p className="eyebrow">{L('Scholar query', 'استعلام Scholar')}</p>
                  <p className="mt-1 break-words text-sm font-semibold leading-relaxed">{strategy.scholar}</p>
                  <button className="btn-soft mt-2 min-h-[38px] px-3 text-sm" onClick={() => applyStrategy('scholar')}>{L('Use in Semantic Scholar', 'استخدمه في Semantic Scholar')}</button>
                </div>
              )}
              {strategy.keywords && <p className="text-sm"><b>{L('Keywords and synonyms:', 'الكلمات المفتاحية والمرادفات:')}</b> {strategy.keywords}</p>}
              {strategy.watch && <p className="text-sm"><b>{L('Do not miss:', 'لا تفوّت:')}</b> {strategy.watch}</p>}
            </div>
          )}
        </Feature>

        <Feature icon={Rocket} title={L('Deep review: topic to checked draft', 'مراجعة معمّقة: من الموضوع إلى مسودة مُتحقَّق منها')} meta={deepOut ? countPapers(deepPapers.length, arabic) : ''}
          info={L('Plans sub-questions, searches PubMed for each, writes a draft from the papers found, then checks every claim against them. Uses the app AI or your own key; one run is a handful of AI calls.', 'يخطط لأسئلة فرعية، ويبحث في PubMed عن كل منها، ويكتب مسودة من الأوراق التي وجدها، ثم يتحقق من كل ادعاء مقابلها. يستخدم ذكاء التطبيق أو مفتاحك الخاص؛ التشغيل الواحد بضع طلبات للذكاء الاصطناعي.')}>
          {!aiReady && <AiLockedNote keepsEn="The plain search at the top still works." keepsAr="البحث العادي في أعلى الصفحة ما زال يعمل." />}
          <div className="flex gap-2">
            <input className="input flex-1" value={deepTopic} onChange={(e) => setDeepTopic(e.target.value)}
              placeholder={L('e.g. Zinc supplementation for childhood diarrhoea', 'مثلًا: مكملات الزنك لإسهال الأطفال')}
              onKeyDown={(e) => e.key === 'Enter' && runDeepReview()} />
            <button className="btn-primary shrink-0 px-4" disabled={!aiReady || !deepTopic.trim() || Boolean(deepStep)} onClick={runDeepReview}>
              {deepStep ? <Loader2 size={18} className="animate-spin" /> : <Rocket size={18} />} {L('Run', 'شغّل')}
            </button>
          </div>
          {deepStep && <Spinner label={deepStep} />}
          {deepOut && (
            <div className="rounded-2xl bg-brand-50 p-3.5">
              <p className="eyebrow mb-1.5">{L('Checked draft', 'مسودة مُتحقَّق منها')} · {countPapers(deepPapers.length, arabic)}</p>
              <AiText text={deepOut} save label="Deep search" />
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={deepOut} label={L('Copy draft', 'انسخ المسودة')} />
                <ListenButton text={deepOut} label={L('Listen', 'استمع')} />
              </div>
            </div>
          )}
          {deepPapers.length > 0 && (<><p className="eyebrow">{L('Papers used: save the ones to keep', 'الأوراق المستخدمة: احفظ ما تريد الاحتفاظ به')}</p>{savedNote(deepPapers)}</>)}
        </Feature>

        <Feature icon={MapPin} title={L('Local evidence (Sudan, Egypt)', 'الأدلة المحلية (السودان، مصر)')} meta={localPapers ? localPapers.length : ''}
          info={L('Finds studies by authors in Sudan and Egypt (OpenAlex), for the local prevalence figures proposals need.', 'يجد دراسات لباحثين في السودان ومصر (OpenAlex)، لأرقام الانتشار المحلية التي تحتاجها المقترحات البحثية.')}>
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('local')}>
              {extrasBusy === 'local' ? <Loader2 size={16} className="animate-spin" /> : L('Find', 'ابحث')}
            </button>
          </div>
          {localPapers && (localPapers.length
            ? savedNote(localPapers)
            : <p className="muted text-sm font-semibold">{L('None found. Try broader terms, or the WHO Global Index Medicus.', 'لم نجد شيئًا. جرّب مصطلحات أوسع، أو WHO Global Index Medicus.')}</p>)}
          <a className="btn-ghost" target="_blank" rel="noreferrer"
            href={`https://pesquisa.bvsalud.org/gim/?q=${encodeURIComponent(query)}`}>WHO Global Index Medicus ↗</a>
        </Feature>

        <Feature icon={FlaskConical} title={L('Trial registries', 'سجلات التجارب السريرية')} meta={trials ? trials.length : ''}
          info={L('Registered trials on the topic, from ClinicalTrials.gov.', 'التجارب المسجلة في الموضوع، من ClinicalTrials.gov.')}>
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('trials')}>
              {extrasBusy === 'trials' ? <Loader2 size={16} className="animate-spin" /> : L('Find', 'ابحث')}
            </button>
          </div>
          {trials && trials.map((trial) => (
            <p key={trial.nctId} className="rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
              <b>{trial.title}</b><br />
              <span className="muted font-semibold">{trial.nctId} · {trial.status}{trial.phase ? ` · ${trial.phase}` : ''} · {trial.sponsor}</span>
            </p>
          ))}
        </Feature>

        <Feature icon={TrendingUp} title={L('Topic trend', 'اتجاه الموضوع')} info={L('How many papers appear on the topic each year (OpenAlex).', 'عدد الأوراق المنشورة في الموضوع كل عام (OpenAlex).')}>
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('trend')}>
              {extrasBusy === 'trend' ? <Loader2 size={16} className="animate-spin" /> : L('Show', 'اعرض')}
            </button>
          </div>
          {trend && trend.length > 0 && (
            <div>
              <div className="mt-2 flex h-28 items-end gap-1">
                {trend.slice(-15).map((row) => (
                  <div key={row.year} className="flex flex-1 flex-col items-center gap-1">
                    <div className="w-full rounded-t bg-brand-600"
                      style={{ height: `${Math.max(4, (row.count / Math.max(...trend.map((r) => r.count))) * 90)}px` }} />
                    <span className="text-[10px] font-bold text-slate-500">{String(row.year).slice(2)}</span>
                  </div>
                ))}
              </div>
              <p className="muted mt-1 text-[13px] font-semibold">
                {L(`${countPapers(trend[trend.length - 1].count)} in ${trend[trend.length - 1].year}: `, `${countPapers(trend[trend.length - 1].count, true)} في ${trend[trend.length - 1].year}: `)}{trend[trend.length - 1].count > trend[Math.max(0, trend.length - 6)].count ? L('a growing topic.', 'موضوع متنامٍ.') : L('a stable or cooling topic.', 'موضوع مستقر أو يتراجع.')}
              </p>
            </div>
          )}
        </Feature>

        <Feature icon={UserPlus} title={L('Follow an author', 'تابع باحثًا')} info={L('New papers by this author will appear on your Projects page.', 'ستظهر الأوراق الجديدة لهذا الباحث في صفحة مشاريعك.')}>
          <div className="flex gap-2">
            <input className="input flex-1" value={authorWatch} placeholder={L('Name or ORCID', 'الاسم أو ORCID')}
              onChange={(e) => setAuthorWatch(e.target.value)} />
            <button className="btn-soft shrink-0" disabled={!authorWatch.trim()} onClick={() => {
              const watches = getStore('watches', []);
              setStore('watches', [...watches, { id: uid(), query: authorWatch.trim(), source: 'scholar', author: true, lastChecked: Date.now(), seenIds: [] }]);
              setAuthorWatch('');
              setWatchNote(L('Following this author.', 'تتابع هذا الباحث.'));
            }}>{L('Follow', 'تابع')}</button>
          </div>
          {watchNote && <p className="text-sm font-semibold text-brand-800">{watchNote}</p>}
        </Feature>

        <Feature icon={Languages} title={L('Other databases and search log', 'قواعد بيانات أخرى وسجل البحث')} meta={searchLog.length || ''}
          info={L('Rewrites your PubMed query for Embase, Cochrane, Scopus and Web of Science, and keeps a PRISMA-S log of your searches. Check field tags in each database; MeSH needs mapping to Emtree in Embase.', 'يعيد كتابة استعلام PubMed لقواعد Embase وCochrane وScopus وWeb of Science، ويحتفظ بسجل PRISMA-S لعمليات البحث. راجع وسوم الحقول في كل قاعدة؛ مصطلحات MeSH تحتاج إلى مطابقتها مع Emtree في Embase.')}>
          {!query.trim() && <p className="muted text-sm">{L('Type a PubMed query in the search box first.', 'اكتب استعلام PubMed في مربع البحث أولًا.')}</p>}
          {query.trim() && (() => {
            const translated = translateSearch(query);
            return (
              <div className="space-y-2 text-sm">
                {[['Embase', translated.embase], ['Cochrane Library', translated.cochrane],
                  ['Scopus', translated.scopus], ['Web of Science', translated.wos]].map(([name, text]) => (
                  <div key={name} className="rounded-2xl bg-slate-50 p-3">
                    <p className="font-extrabold">{name}</p>
                    <p className="mt-0.5 break-words font-mono text-[13px]">{text}</p>
                    <CopyButton text={text} label={L(`Copy ${name}`, `انسخ ${name}`)} />
                  </div>
                ))}
                <p className="muted text-[13px]">{L(translated.note, 'تحتاج مصطلحات MeSH إلى مطابقة مع Emtree في Embase، فراجع كل مصطلح موسَّع. المرادفات الحرة تنتقل كما هي؛ وسوم الحقول أعلاه تقريبية، فتحقق منها في كل قاعدة.')}</p>
              </div>
            );
          })()}
          {searchLog.length > 0 && (
            <div>
              <p className="eyebrow">{L('Search log (PRISMA-S)', 'سجل البحث (PRISMA-S)')}</p>
              {searchLog.slice(0, 10).map((entry) => (
                <p key={entry.id} className="text-[13px] font-semibold">{entry.date} · {entry.database} · {entry.query}</p>
              ))}
              <CopyButton label={L('Copy full search log', 'انسخ سجل البحث كاملًا')} text={searchLog.map((e) => `${e.date}\t${e.database}\t${e.query}`).join('\n')} />
            </div>
          )}
        </Feature>

        <Feature icon={HandCoins} title={L('Funding and preprints', 'التمويل والمسودات الأولية')}>
          <FundingPreprintSection />
        </Feature>
      </FeatureList>
    </Page>
  );
}

/** A way to search that has its own page. */
function WayRow({ to, icon: Icon, title }) {
  return (
    <Link to={to} className="feature-row flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-brand-100 text-brand-800"><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-6">{title}</span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </Link>
  );
}
