import { useState } from 'react';
import { BellPlus, FlaskConical, HandCoins, Languages, Loader2, MapPin, Rocket, Search, Sparkles, TrendingUp, UserPlus } from 'lucide-react';
import { Page, PaperCard, Spinner, ErrorNote, AiText, CopyButton, ListenButton, Feature, FeatureList, Info, NeedKeyNote } from '../components/ui.jsx';
import { searchPubMed, searchSemanticScholar, localEvidence, searchTrials, topicTrend } from '../lib/sources.js';
import { translateSearch } from '../lib/searchTranslate.js';
import { dedupePapers } from '../lib/voice2.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { deepReviewPlan, hasKey, literatureReview, searchStrategy, verifyAgainstSources } from '../lib/ai.js';
import { FundingPreprintSection } from '../components/round2b.jsx';
import { usePaper, useFill, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';

const SOURCES = [
  { id: 'pubmed', name: 'PubMed', note: 'Medicine — full citation details' },
  { id: 'scholar', name: 'Semantic Scholar', note: 'All fields — citation counts' },
];

export default function Literature() {
  const [query, setQuery] = useState('');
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
    if (!topic) { setError('Type a topic in the search box first.'); return; }
    setExtrasBusy(kind); setError('');
    try {
      if (kind === 'local') setLocalPapers(await localEvidence(topic));
      if (kind === 'trials') setTrials(await searchTrials(topic));
      if (kind === 'trend') setTrend(await topicTrend(topic));
      setSearchLog([{ id: uid(), date: new Date().toISOString().slice(0, 10), database: kind, query: topic }, ...searchLog].slice(0, 100));
    } catch (e) { setError(e.message); }
    setExtrasBusy('');
  };

  const watchSearch = () => {
    const watches = getStore('watches', []);
    if (watches.some((w) => w.query === query.trim())) { setWatchNote('Already watching this search.'); return; }
    setStore('watches', [...watches, { id: uid(), query: query.trim(), source, lastChecked: Date.now(), seenIds: (results || []).map((p) => p.id) }]);
    setWatchNote('Watching — new papers on this search will appear on Home.');
  };

  const runDeepReview = async () => {
    if (!deepTopic.trim()) return;
    setError(''); setDeepOut(''); setDeepPapers([]);
    try {
      setDeepStep('Planning sub-questions…');
      const plan = await deepReviewPlan(deepTopic);
      const grab = (label) => plan.match(new RegExp(`^${label}:\\s*(.+)$`, 'm'))?.[1]?.trim() || '';
      const queries = [grab('QUERY1'), grab('QUERY2'), grab('QUERY3'), grab('QUERY4')].filter(Boolean);
      const collected = new Map();
      for (let i = 0; i < queries.length; i += 1) {
        setDeepStep(`Searching sub-question ${i + 1} of ${queries.length}…`);
        const found = await searchPubMed(queries[i], 5).catch(() => []);
        for (const p of found) if (p.abstract) collected.set(p.id, p);
      }
      const papers = [...collected.values()].slice(0, 16);
      if (papers.length < 3) throw new Error('Too few papers with abstracts found — try a broader topic.');
      setDeepPapers(papers);
      setDeepStep(`Synthesising ${papers.length} papers…`);
      const draft = await literatureReview(papers, deepTopic, 'APA 7th');
      setDeepStep('Verifying every claim against the sources…');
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
      setResults(dedupePapers(found));
    } catch (err) {
      setError(err.message);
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
        placeholder="Topic, e.g. zinc childhood diarrhoea" />
    </>
  );

  return (
    <Page title="Literature" subtitle="Real papers from PubMed, Semantic Scholar, OpenAlex, Europe PMC and DOAJ, never invented. No search is complete, so each result says where it came from.">
      <form onSubmit={run} className="card space-y-3">
        <div className="flex items-center gap-2">
          {SOURCES.map((s) => (
            <button key={s.id} type="button" onClick={() => setSource(s.id)}
              className={`chip ${source === s.id ? 'chip-on' : ''}`}>{s.name}</button>
          ))}
          <Info title={SOURCES.find((s) => s.id === source).name}>
            {SOURCES.find((s) => s.id === source).note}. PubMed understands field tags like <b>diarrhoea[ti] AND child*[tiab]</b>.
          </Info>
        </div>
        <div className="flex gap-2">
          <input className="input flex-1" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. zinc supplementation childhood diarrhoea" enterKeyHint="search" />
          <button className="btn-primary shrink-0 px-4" disabled={busy || !query.trim()}>
            <Search size={19} /> Search
          </button>
        </div>
      </form>

      <ErrorNote error={error} />
      {busy && <Spinner label={`Searching ${source === 'pubmed' ? 'PubMed' : 'Semantic Scholar'}…`} />}
      {results && !results.length && (
        <p className="card muted text-sm font-semibold">No papers found. Try fewer words, or the other source.</p>
      )}
      {results && results.length > 0 && (
        <div className="flex items-center gap-2">
          <p className="muted flex-1 text-[13px] font-semibold">{results.length} papers</p>
          {watchNote && <p className="text-[13px] font-semibold text-brand-800">{watchNote}</p>}
          <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={watchSearch}>
            <BellPlus size={16} /> Watch
          </button>
        </div>
      )}
      {results?.map((paper) => (
        <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} />
      ))}

      <FeatureList title="More ways to search">
        <Feature icon={Sparkles} title="Build my search strategy"
          info={`Describe the topic in plain words. You get a PubMed query with MeSH terms and synonyms, a Scholar query and keywords to try, and can apply either with one tap.${hasKey() ? '' : ' Needs your Gemini key.'}`}>
          {!hasKey() && <NeedKeyNote />}
          <div className="flex gap-2">
            <input className="input flex-1" value={topic} onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Does zinc shorten diarrhoea in under-fives?"
              onKeyDown={(e) => e.key === 'Enter' && buildStrategy()} />
            <button className="btn-soft shrink-0 px-4" disabled={strategyBusy || !topic.trim()} onClick={buildStrategy}>
              {strategyBusy ? <Loader2 size={18} className="animate-spin" /> : 'Build'}
            </button>
          </div>
          {strategy && (
            <div className="space-y-2.5">
              {strategy.pubmed && (
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <p className="eyebrow">PubMed query</p>
                  <p className="mt-1 break-words text-sm font-semibold leading-relaxed">{strategy.pubmed}</p>
                  <button className="btn-soft mt-2 min-h-[38px] px-3 text-sm" onClick={() => applyStrategy('pubmed')}>Use in PubMed</button>
                </div>
              )}
              {strategy.scholar && (
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <p className="eyebrow">Scholar query</p>
                  <p className="mt-1 break-words text-sm font-semibold leading-relaxed">{strategy.scholar}</p>
                  <button className="btn-soft mt-2 min-h-[38px] px-3 text-sm" onClick={() => applyStrategy('scholar')}>Use in Semantic Scholar</button>
                </div>
              )}
              {strategy.keywords && <p className="text-sm"><b>Keywords & synonyms:</b> {strategy.keywords}</p>}
              {strategy.watch && <p className="text-sm"><b>Don't miss:</b> {strategy.watch}</p>}
            </div>
          )}
        </Feature>

        <Feature icon={Rocket} title="Deep review: topic to verified draft" meta={deepOut ? `${deepPapers.length} papers` : ''}
          info="Plans sub-questions, searches PubMed for each, writes a draft from the papers found, then checks every claim against them. Uses your Gemini key; one run is a handful of AI calls.">
          {!hasKey() && <NeedKeyNote />}
          <div className="flex gap-2">
            <input className="input flex-1" value={deepTopic} onChange={(e) => setDeepTopic(e.target.value)}
              placeholder="e.g. Zinc supplementation for childhood diarrhoea"
              onKeyDown={(e) => e.key === 'Enter' && runDeepReview()} />
            <button className="btn-primary shrink-0 px-4" disabled={!deepTopic.trim() || Boolean(deepStep)} onClick={runDeepReview}>
              {deepStep ? <Loader2 size={18} className="animate-spin" /> : <Rocket size={18} />} Run
            </button>
          </div>
          {deepStep && <Spinner label={deepStep} />}
          {deepOut && (
            <div className="rounded-2xl bg-brand-50 p-3.5">
              <p className="eyebrow mb-1.5">Verified draft · {deepPapers.length} papers</p>
              <AiText text={deepOut} />
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={deepOut} label="Copy draft" />
                <ListenButton text={deepOut} label="Listen" />
              </div>
            </div>
          )}
          {deepPapers.length > 0 && (<><p className="eyebrow">Papers used: save the keepers</p>{savedNote(deepPapers)}</>)}
        </Feature>

        <Feature icon={MapPin} title="Local evidence (Sudan, Egypt)" meta={localPapers ? localPapers.length : ''}
          info="Finds studies by authors in Sudan and Egypt (OpenAlex), for the local prevalence figures proposals need.">
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('local')}>
              {extrasBusy === 'local' ? <Loader2 size={16} className="animate-spin" /> : 'Find'}
            </button>
          </div>
          {localPapers && (localPapers.length
            ? savedNote(localPapers)
            : <p className="muted text-sm font-semibold">None found. Try broader terms, or the WHO Global Index Medicus.</p>)}
          <a className="btn-ghost" target="_blank" rel="noreferrer"
            href={`https://pesquisa.bvsalud.org/gim/?q=${encodeURIComponent(query)}`}>WHO Global Index Medicus ↗</a>
        </Feature>

        <Feature icon={FlaskConical} title="Trial registries" meta={trials ? trials.length : ''}
          info="Registered trials on the topic, from ClinicalTrials.gov.">
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('trials')}>
              {extrasBusy === 'trials' ? <Loader2 size={16} className="animate-spin" /> : 'Find'}
            </button>
          </div>
          {trials && trials.map((trial) => (
            <p key={trial.nctId} className="rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
              <b>{trial.title}</b><br />
              <span className="muted font-semibold">{trial.nctId} · {trial.status}{trial.phase ? ` · ${trial.phase}` : ''} · {trial.sponsor}</span>
            </p>
          ))}
        </Feature>

        <Feature icon={TrendingUp} title="Topic trend" info="How many papers appear on the topic each year (OpenAlex).">
          <div className="flex gap-2">
            <div className="flex-1">{topicBox}</div>
            <button className="btn-soft shrink-0 px-4" disabled={!!extrasBusy || !query.trim()} onClick={() => runExtra('trend')}>
              {extrasBusy === 'trend' ? <Loader2 size={16} className="animate-spin" /> : 'Show'}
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
                {trend[trend.length - 1].count.toLocaleString()} papers in {trend[trend.length - 1].year}: {trend[trend.length - 1].count > trend[Math.max(0, trend.length - 6)].count ? 'a growing topic.' : 'a stable or cooling topic.'}
              </p>
            </div>
          )}
        </Feature>

        <Feature icon={UserPlus} title="Follow an author" info="New papers by this author will appear on your Projects page.">
          <div className="flex gap-2">
            <input className="input flex-1" value={authorWatch} placeholder="Name or ORCID"
              onChange={(e) => setAuthorWatch(e.target.value)} />
            <button className="btn-soft shrink-0" disabled={!authorWatch.trim()} onClick={() => {
              const watches = getStore('watches', []);
              setStore('watches', [...watches, { id: uid(), query: authorWatch.trim(), source: 'scholar', author: true, lastChecked: Date.now(), seenIds: [] }]);
              setAuthorWatch('');
              setWatchNote('Following this author.');
            }}>Follow</button>
          </div>
          {watchNote && <p className="text-sm font-semibold text-brand-800">{watchNote}</p>}
        </Feature>

        <Feature icon={Languages} title="Other databases and search log" meta={searchLog.length || ''}
          info="Rewrites your PubMed query for Embase, Cochrane, Scopus and Web of Science, and keeps a PRISMA-S log of your searches. Check field tags in each database; MeSH needs mapping to Emtree in Embase.">
          {!query.trim() && <p className="muted text-sm">Type a PubMed query in the search box first.</p>}
          {query.trim() && (() => {
            const translated = translateSearch(query);
            return (
              <div className="space-y-2 text-sm">
                {[['Embase', translated.embase], ['Cochrane Library', translated.cochrane],
                  ['Scopus', translated.scopus], ['Web of Science', translated.wos]].map(([name, text]) => (
                  <div key={name} className="rounded-2xl bg-slate-50 p-3">
                    <p className="font-extrabold">{name}</p>
                    <p className="mt-0.5 break-words font-mono text-[13px]">{text}</p>
                    <CopyButton text={text} label={`Copy ${name}`} />
                  </div>
                ))}
                <p className="muted text-[13px]">{translated.note}</p>
              </div>
            );
          })()}
          {searchLog.length > 0 && (
            <div>
              <p className="eyebrow">Search log (PRISMA-S)</p>
              {searchLog.slice(0, 10).map((entry) => (
                <p key={entry.id} className="text-[13px] font-semibold">{entry.date} · {entry.database} · {entry.query}</p>
              ))}
              <CopyButton label="Copy full search log" text={searchLog.map((e) => `${e.date}\t${e.database}\t${e.query}`).join('\n')} />
            </div>
          )}
        </Feature>

        <Feature icon={HandCoins} title="Funding and preprints">
          <FundingPreprintSection />
        </Feature>
      </FeatureList>
    </Page>
  );
}
