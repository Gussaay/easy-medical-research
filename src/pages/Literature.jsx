import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Bell, BellPlus, ChevronRight, FlaskConical, HandCoins, Languages, Loader2, MapPin, Network, Rocket, Search, Sparkles, TrendingUp, UserPlus } from 'lucide-react';
import { Page, PaperCard, Spinner, ErrorNote, AiText, CopyButton, ListenButton, Feature, FeatureList } from '../components/ui.jsx';
import { searchPubMed, searchPubMedPage, searchEuropePmcPage, searchSemanticScholar, localEvidence, searchTrials, topicTrend } from '../lib/sources.js';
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
import { explicitScope } from '../lib/projectscope.js';
import { usePick } from '../lib/pick.js';
import { projectForPath } from '../lib/projects.js';
import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { savedEvidencePaper, scopedEvidencePapers } from '../lib/evidenceWorkspace.js';
import { getEvidenceSearch, keepEvidenceSearch, nextProposalSearch, proposalRank, proposalSearchHasMore, startProposalSearch, safeProposalQuery } from '../lib/proposalSearch.js';
import { searchError } from '../lib/netError.js';
import PreviousStudies from '../components/PreviousStudies.jsx';
import FindTabs from '../components/FindTabs.jsx';
import WatchedSearches from '../components/WatchedSearches.jsx';

const SOURCES = [
  { id:'both', name:'PubMed + Europe PMC', note:['Combined, deduplicated records and access metadata','سجلات مشتركة دون تكرار، ومعلومات الوصول'] },
  { id: 'pubmed', name: 'PubMed', note: ['Medicine, with full citation details', 'الطب، مع بيانات الاستشهاد كاملة'] },
  { id: 'scholar', name: 'Semantic Scholar', note: ['All fields, with citation counts', 'كل المجالات، مع عدد الاستشهادات'] },
];

export default function Literature(){
  const {pathname,search}=useLocation();
  const explicit=explicitScope(pathname,search);
  const picked=usePick();
  const projectId=explicit?explicit.id:picked??projectForPath(pathname,search)?.project?.id??null;
  const [account]=useStore('account',null);
  return <LiteratureWorkspace key={JSON.stringify([account?.uid,projectId,new URLSearchParams(search).get('q')])} projectId={projectId}/>;
}
function LiteratureWorkspace({projectId}) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const aiReady = useAiReady();
  const [params] = useSearchParams();
  const [account]=useStore('account',null);
  const [proposals]=useStore('proposals',[]);
  const proposal=projectId ? proposals.find(p=>p?.projectId===projectId) : null;
  const paper=usePaper();
  // Only an editable search phrase is prefilled; nothing is sent on open.
  const initialQuery=()=>params.get('q')||proposal?.chain?.f?.search||(paper?searchTerms(paper):'');
  const [query, setQuery] = useState(initialQuery);
  const [source, setSource] = useState('both');
  const [session,setSession]=useState(()=>getEvidenceSearch(account?.uid,projectId,initialQuery()));
  const [progress,setProgress]=useState({});
  const request=useRef(0);
  useFill(paper, query, setQuery, searchTerms);
  const [single,setSingle]=useState(null);
  const cached=session&&session.query===query.trim()&&source==='both'?session:null;
  const results=cached?proposalRank(cached).map(r=>r.paper):single?.query===query.trim()&&single?.source===source?single.papers:null;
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
  const [allSearchLog, setSearchLog] = useStore('searchLog', []);
  const searchLog=allSearchLog.filter(x=>(x.projectId||null)===(projectId||null));
  const [authorWatch, setAuthorWatch] = useState('');
  const ownLibrary=scopedEvidencePapers(library,projectId,proposals);
  const saveLog=(database,topic)=>setSearchLog(rows=>[{id:uid(),date:new Date().toISOString().slice(0,10),database,query:topic,projectId},...rows].slice(0,100));
  // Cancel stale responses when the account/project/query changes. A completed
  // cached batch can be reopened from the proposal or from this workspace.
  useEffect(()=>{
    request.current+=1;
    setQuery(initialQuery());setSource('both');setSingle(null);setProgress({});setBusy(false);setError('');
    setSession(getEvidenceSearch(account?.uid,projectId,initialQuery()));
    return ()=>{request.current+=1;};
  },[account?.uid,projectId,params.get('q')]);
  useEffect(()=>{
    request.current+=1;setBusy(false);setProgress({});setError('');setWatchNote('');
    if(source==='both')setSession(getEvidenceSearch(account?.uid,projectId,query));
  },[query,source]);

  const runExtra = async (kind) => {
    const topic = query.trim();
    if (!safeProposalQuery(topic)) { setError(L('Type a topic in the search box first.', 'اكتب موضوعًا في مربع البحث أولًا.')); return; }
    const owner=account?.uid;
    setExtrasBusy(kind); setError('');
    try {
      if (kind === 'local') setLocalPapers(await localEvidence(topic));
      if (kind === 'trials') setTrials(await searchTrials(topic));
      if (kind === 'trend') setTrend(await topicTrend(topic));
      if(getStore('account',null)?.uid===owner)saveLog(kind,topic);
    } catch (e) { setError(searchError(e, kind === 'trials' ? L('The trial registry', 'سجل التجارب') : L('The database', 'قاعدة البيانات'), '', arabic)); }
    setExtrasBusy('');
  };

  const watchSearch = () => {
    if(!safeProposalQuery(query))return;
    const watches = getStore('watches', []);
    if (watches.some((w) => w.query === query.trim())) { setWatchNote(L('Already watching this search.', 'تتابع هذا البحث بالفعل.')); return; }
    setStore('watches', [...watches, { id: uid(), query: query.trim(), source:source==='both'?'pubmed':source, lastChecked: Date.now(), seenIds: (results || []).map((p) => p.id) }]);
    setWatchNote(L('Watching: new papers on this search will appear on Home.', 'تتم المتابعة: ستظهر الأوراق الجديدة لهذا البحث في الصفحة الرئيسية.'));
  };

  const runDeepReview = async () => {
    if (!safeProposalQuery(deepTopic)) { setError(L('Use a short, non-identifying research topic.','استخدم موضوعًا بحثيًا مختصرًا دون بيانات تعريفية.')); return; }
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
    if (!safeProposalQuery(topic)) { setError(L('Use a short, non-identifying research topic.','استخدم موضوعًا بحثيًا مختصرًا دون بيانات تعريفية.')); return; }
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

  const run = async (e,prior=null) => {
    e?.preventDefault();
    if (busy) return;
    const q=query.trim();
    if(!safeProposalQuery(q)){setError(L('Search using non-identifying scholarly terms only. Do not include patient or contact details.','استخدم كلمات بحث علمية دون بيانات تعرّف المرضى أو جهات الاتصال.'));return;}
    const id=++request.current,owner=account?.uid;
    const here=()=>request.current===id&&getStore('account',null)?.uid===owner;
    setBusy(true);setError('');setProgress({});
    try{
      if(source==='both'){
        const next=await nextProposalSearch(prior||startProposalSearch(q),{pubmed:searchPubMedPage,epmc:searchEuropePmcPage,
          onProgress:p=>{if(here())setProgress(old=>({...old,[p.name]:p}));}});
        if(here())setSession(keepEvidenceSearch(owner,projectId,next));
      }else{
        const name=source==='pubmed'?'PubMed':'Semantic Scholar';
        setProgress({[name]:{name,status:'searching'}});
        const found=source==='pubmed'?await searchPubMed(q):await searchSemanticScholar(q);
        if(here()){
          setSingle({source,query:q,papers:nearestFirst(dedupePapers(found),searchPlan(q).names)});
          setProgress({[name]:{name,status:'complete',count:found.length}});
        }
      }
      if(here())saveLog(source==='both'?'PubMed + Europe PMC':source,q);
    }catch(err){
      if(here())setError(searchError(err,SOURCES.find(s=>s.id===source).name,'',arabic));
    }finally{if(here())setBusy(false);}
  };

  const savedNote = (list) => list.map((paper) => (
    <PaperCard key={paper.id} paper={paper} saved={Boolean(savedEvidencePaper(paper,ownLibrary))} hideRelated />
  ));
  const topicBox = (
    <>
      <FromPaper paper={paper} value={query} set={setQuery} pick={searchTerms} what="keywords" whatAr="الكلمات المفتاحية" />
      <input className="input" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder={L('Topic, e.g. zinc childhood diarrhoea', 'الموضوع، مثل zinc childhood diarrhoea')} />
    </>
  );

  return (
    <Page pick="paper" title={L('Find', 'بحث')} subtitle={L('Find real research papers, save them once, read and cite. Database coverage is not exhaustive.', 'ابحث عن أبحاث حقيقية، احفظها واقرأها واستشهد بها. البحث ليس شاملًا.')}>
      <FindTabs L={L} />
      <div className="flex flex-wrap gap-2">
        <Link className="btn-soft min-h-[44px]" to={workflowToolUrl('/library',projectId,'literature')}>{L('Saved papers','الأوراق المحفوظة')} ({ownLibrary.length})</Link>
        <Link className="btn-soft min-h-[44px]" to={workflowToolUrl('/read',projectId,'literature')}>{L('Read and extract','القراءة والاستخلاص')}</Link>
        <Link className="btn-soft min-h-[44px]" to={workflowToolUrl('/evidence',projectId,'literature')}>{L('Check claims','تحقق من الادعاءات')}</Link>
      </div>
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
      <ErrorNote error={error} />
      {(busy||Object.keys(progress).length>0) && <div className="card space-y-1 text-sm" aria-live="polite" data-evidence-progress>{Object.values(progress).map(p=><p key={p.name}><b>{p.name}:</b> {p.status==='searching'?L('Searching…','جارٍ البحث…'):p.status==='failed'?L('Did not answer — partial search','لم يُجب — بحث جزئي'):L(`${p.count} retrieved`,`استُرجع ${p.count}`)}</p>)}</div>}
      {cached && <div className="card space-y-2 text-sm" data-evidence-search><p>{L(`${cached.papers.length} distinct records. Index totals may overlap.`,`${cached.papers.length} سجلات فريدة، قد تتداخل أعداد الفهارس.`)}</p>{Object.entries(cached.source).map(([name,v])=><p key={name}>{name}: {v.total??L('count unknown','عدد غير معروف')}</p>)}{cached.errors.length>0&&<p className="text-amber-800">{L('Incomplete: ','غير مكتمل: ')} {cached.errors.join(', ')}. {L('Their absence is not evidence of no papers.','هذا لا يعني عدم وجود أوراق.')}</p>}
      <details><summary className="cursor-pointer font-semibold">{L('Exact database queries','استعلامات قواعد البيانات')}</summary>{Object.entries(cached.source).map(([name,v])=><p className="break-words" key={name}>{name}: {v.query}</p>)}</details></div>}
      {results && !results.length && !cached?.errors.length && (
        <p className="card muted text-sm font-semibold">{L('No papers found. Try fewer words, or the other source.', 'لم نجد أوراقًا. جرّب كلمات أقل، أو المصدر الآخر.')}</p>
      )}
      {results && results.length > 0 && (
        <div className="flex items-center gap-2">
          <p className="muted flex-1 text-[13px] font-semibold">{countPapers(results.length, arabic)}</p>
          {watchNote && <p className="text-[13px] font-semibold text-brand-800">{watchNote}</p>}
          <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={watchSearch}>
            <BellPlus size={16} /> {source==='both'?L('Watch PubMed','تابع PubMed'):L('Watch','تابع')}
          </button>
        </div>
      )}
      {results?.map((paper) => (
        <PaperCard key={paper.id} paper={paper} saved={Boolean(savedEvidencePaper(paper,ownLibrary))} />
      ))}

      {cached&&proposalSearchHasMore(cached)&&<button className="btn-soft w-full" disabled={busy} onClick={e=>run(e,cached)}>{cached.errors.length?L('Retry / next page','أعد المحاولة / الصفحة التالية'):L('Load next database page','حمّل الصفحة التالية')}</button>}
      <details className="card space-y-2"><summary className="cursor-pointer font-bold">{L('Watched searches and previous studies','عمليات البحث المتابعة والدراسات السابقة')}</summary><WatchedSearches L={L}/><PreviousStudies/></details>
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
