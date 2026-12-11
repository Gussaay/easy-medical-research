import { useState } from 'react';
import { BellPlus, Loader2, Rocket, Search, Sparkles } from 'lucide-react';
import { Page, PaperCard, Spinner, ErrorNote, AiText, CopyButton, ListenButton } from '../components/ui.jsx';
import { searchPubMed, searchSemanticScholar, localEvidence, searchTrials, topicTrend } from '../lib/sources.js';
import { translateSearch } from '../lib/searchTranslate.js';
import { dedupePapers } from '../lib/voice2.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { deepReviewPlan, hasKey, literatureReview, searchStrategy, verifyAgainstSources } from '../lib/ai.js';
import { FundingPreprintSection } from '../components/round2b.jsx';

const SOURCES = [
  { id: 'pubmed', name: 'PubMed', note: 'Medicine — full citation details' },
  { id: 'scholar', name: 'Semantic Scholar', note: 'All fields — citation counts' },
];

export default function Literature() {
  const [query, setQuery] = useState('');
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

  return (
    <Page title="Literature" subtitle="Real papers from real databases — never invented">
      <p className="muted px-1 text-[12px] font-semibold">
        Sources: PubMed (NCBI) · Semantic Scholar · OpenAlex · Europe PMC · DOAJ.
        No search is complete; coverage is stated on each result.
      </p>
      <form onSubmit={run} className="card space-y-3">
        <div className="flex gap-2">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSource(s.id)}
              className={`chip ${source === s.id ? 'chip-on' : ''}`}
            >
              {s.name}
            </button>
          ))}
        </div>
        <p className="muted text-[13px]">{SOURCES.find((s) => s.id === source).note}. Tip: PubMed understands field tags like <b>diarrhoea[ti] AND child*[tiab]</b>.</p>
        <div className="flex gap-2">
          <input
            className="input flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. zinc supplementation childhood diarrhoea"
            enterKeyHint="search"
          />
          <button className="btn-primary shrink-0 px-4" disabled={busy || !query.trim()}>
            <Search size={19} /> Search
          </button>
        </div>
      </form>

      <details className="card">
        <summary className="flex cursor-pointer items-center gap-2 text-[15px] font-extrabold">
          <Sparkles size={18} className="text-gold-600" /> Build my search strategy
        </summary>
        <p className="muted mt-2 text-sm leading-relaxed">
          Describe the topic in plain words. You get a PubMed query with MeSH terms and synonyms,
          a Scholar query, and the keywords worth trying — then apply either with one tap.
          {!hasKey() && ' Needs your Gemini key (Settings).'}
        </p>
        <div className="mt-3 flex gap-2">
          <input
            className="input flex-1"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Does zinc shorten diarrhoea in under-fives?"
            onKeyDown={(e) => e.key === 'Enter' && buildStrategy()}
          />
          <button className="btn-soft shrink-0 px-4" disabled={strategyBusy || !topic.trim()} onClick={buildStrategy}>
            {strategyBusy ? <Loader2 size={18} className="animate-spin" /> : 'Build'}
          </button>
        </div>
        {strategy && (
          <div className="mt-3 space-y-2.5">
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
      </details>

      <ErrorNote error={error} />
      {busy && <Spinner label={`Searching ${source === 'pubmed' ? 'PubMed' : 'Semantic Scholar'}…`} />}
      {results && !results.length && (
        <p className="card muted text-sm font-semibold">No papers found. Try fewer words, or the other source.</p>
      )}
      {results && results.length > 0 && (
        <div className="flex items-center gap-2">
          <button className="btn-soft px-4" onClick={watchSearch}>
            <BellPlus size={17} /> Watch this search
          </button>
          {watchNote && <p className="text-sm font-semibold text-brand-800">{watchNote}</p>}
        </div>
      )}
      {results?.map((paper) => (
        <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} />
      ))}

      <details className="card">
        <summary className="flex cursor-pointer items-center gap-2 text-[15px] font-extrabold">
          <Rocket size={18} className="text-brand-700" /> Deep review — topic to verified draft
        </summary>
        <p className="muted mt-2 text-sm leading-relaxed">
          The GPT-Researcher pattern, on real databases: plan sub-questions, search PubMed for
          each, synthesise the papers found, then verify every claim against them. Uses your
          Gemini key; a run is a handful of AI calls.
          {!hasKey() && ' Add your key in Settings first.'}
        </p>
        <div className="mt-3 flex gap-2">
          <input
            className="input flex-1"
            value={deepTopic}
            onChange={(e) => setDeepTopic(e.target.value)}
            placeholder="e.g. Zinc supplementation for childhood diarrhoea"
            onKeyDown={(e) => e.key === 'Enter' && runDeepReview()}
          />
          <button className="btn-primary shrink-0 px-4" disabled={!deepTopic.trim() || Boolean(deepStep)} onClick={runDeepReview}>
            {deepStep ? <Loader2 size={18} className="animate-spin" /> : <Rocket size={18} />} Run
          </button>
        </div>
        {deepStep && <Spinner label={deepStep} />}
        {deepOut && (
          <div className="mt-3 rounded-2xl bg-brand-50 p-3.5">
            <p className="eyebrow mb-1.5">Verified draft · {deepPapers.length} papers</p>
            <AiText text={deepOut} />
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyButton text={deepOut} label="Copy draft" />
              <ListenButton text={deepOut} label="Listen" />
            </div>
          </div>
        )}
        {deepPapers.length > 0 && (
          <div className="mt-3 space-y-3">
            <p className="eyebrow">Papers used — save the keepers</p>
            {deepPapers.map((paper) => (
              <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} hideRelated />
            ))}
          </div>
        )}
      </details>

      <section className="card space-y-3">
        <h2 className="text-lg font-extrabold">Local evidence, trials & trends</h2>
        <p className="muted text-sm">
          Uses the topic in the search box above. Local evidence finds studies by authors
          in Sudan and Egypt (OpenAlex) — the local prevalence figures proposals need.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-soft" disabled={!!extrasBusy} onClick={() => runExtra('local')}>
            {extrasBusy === 'local' ? <Loader2 size={16} className="animate-spin" /> : null} Local evidence (SD + EG)
          </button>
          <button className="btn-soft" disabled={!!extrasBusy} onClick={() => runExtra('trials')}>
            {extrasBusy === 'trials' ? <Loader2 size={16} className="animate-spin" /> : null} Trial registries
          </button>
          <button className="btn-soft" disabled={!!extrasBusy} onClick={() => runExtra('trend')}>
            {extrasBusy === 'trend' ? <Loader2 size={16} className="animate-spin" /> : null} Topic trend
          </button>
          <a className="btn-ghost" target="_blank" rel="noreferrer"
            href={`https://pesquisa.bvsalud.org/gim/?q=${encodeURIComponent(query)}`}>
            WHO Global Index Medicus ↗
          </a>
        </div>
        {localPapers && (
          <div className="space-y-3">
            <p className="eyebrow">{localPapers.length} local-author studies (OpenAlex, CC0)</p>
            {localPapers.map((paper) => (
              <PaperCard key={paper.id} paper={paper} saved={savedIds.has(paper.id)} hideRelated />
            ))}
            {!localPapers.length && <p className="muted text-sm font-semibold">None found — try broader terms, or the Global Index Medicus link above (IMEMR / African Index Medicus).</p>}
          </div>
        )}
        {trials && (
          <div className="space-y-2">
            <p className="eyebrow">{trials.length} registered trials (ClinicalTrials.gov, accessed {new Date().toISOString().slice(0, 10)})</p>
            {trials.map((trial) => (
              <p key={trial.nctId} className="rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
                <b>{trial.title}</b><br />
                <span className="muted font-semibold">
                  {trial.nctId} · {trial.status}{trial.phase ? ` · ${trial.phase}` : ''} · {trial.sponsor}
                </span>
              </p>
            ))}
          </div>
        )}
        {trend && trend.length > 0 && (
          <div>
            <p className="eyebrow">Papers per year (OpenAlex)</p>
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
              {trend[trend.length - 1].count.toLocaleString()} papers in {trend[trend.length - 1].year} — {trend[trend.length - 1].count > trend[Math.max(0, trend.length - 6)].count ? 'a growing topic.' : 'a stable or cooling topic.'}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          <input className="input flex-1" value={authorWatch} placeholder="Follow an author (name or ORCID)"
            onChange={(e) => setAuthorWatch(e.target.value)} />
          <button className="btn-soft shrink-0" disabled={!authorWatch.trim()} onClick={() => {
            const watches = getStore('watches', []);
            setStore('watches', [...watches, { id: uid(), query: authorWatch.trim(), source: 'scholar', author: true, lastChecked: Date.now(), seenIds: [] }]);
            setAuthorWatch('');
            setWatchNote('Following — new papers by this author will appear on Home.');
          }}>Follow</button>
        </div>
      </section>

      <details className="card">
        <summary className="cursor-pointer font-extrabold">Search translation + PRISMA-S log</summary>
        <p className="muted mt-2 text-sm">
          Rewrite the PubMed query above for other databases. Verify field tags in each
          database; MeSH needs mapping to Emtree in Embase.
        </p>
        {query.trim() && (() => {
          const translated = translateSearch(query);
          return (
            <div className="mt-3 space-y-2 text-sm">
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
          <div className="mt-3">
            <p className="eyebrow">Search log (PRISMA-S)</p>
            {searchLog.slice(0, 10).map((entry) => (
              <p key={entry.id} className="text-[13px] font-semibold">
                {entry.date} · {entry.database} · {entry.query}
              </p>
            ))}
            <CopyButton label="Copy full search log"
              text={searchLog.map((e) => `${e.date}\t${e.database}\t${e.query}`).join('\n')} />
          </div>
        )}
      </details>
          <FundingPreprintSection />
    </Page>
  );
}
