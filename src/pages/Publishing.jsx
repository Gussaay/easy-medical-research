import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PUBLISHING_TABS, publishingRoute, publishingUrl } from '../lib/routes.js';
import {
  BadgeCheck, BookOpenCheck, GitCompareArrows, Loader2, PenLine, Plus,
  Search, Send, Trash2,
} from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { LocalJournals } from '../components/LocalJournals.jsx';
import AutoFixPanel from '../components/AutoFixPanel.jsx';
import { cautionFlags, hasCitationData, searchJournals, sortJournals } from '../lib/publishing.js';
import { extractDois, readinessScan, uncitedClaims } from '../lib/readiness.js';
import { SEEDED_PROFILES } from '../lib/journalProfiles.data.js';
import { consistencyCheck } from '../lib/consistency.js';
import { checkRetractionsAndAccess } from '../lib/sources.js';
import {
  abstractAndTitles, coverLetter, editManuscript, editorReview, pinnedPlan, askPinnedOnce,
  hasKey, highlightsAndDisclosure, reviewerResponse, waiverLetter,
} from '../lib/ai.js';
import { readLine } from '../lib/editorreview.js';
import { checklistSplit, checklistPrompt, checklistMerge, checklistLine } from '../lib/checklistpass.js';
import { extractRequirements, requirementSplit, guidelinePrompt, guidelineMerge, guidelineLine } from '../lib/guidelinepass.js';
// Named apart from the page's own `route` (publishingRoute below), which shadowed
// it and made the reporting checklist fail with "n is not a function" (22 Dec 2026).
import { route as taskRoute } from '../lib/routing.js';
import { record } from '../lib/decisionlog.js';
import { anonymize, fieldJournals, matchScore, statCheck, topTerms } from '../lib/publishing2.js';
import { useStore, uid } from '../lib/store.js';
import { downloadDocx } from '../lib/docx.js';
import { ConferenceAbstractSection } from '../components/round2b.jsx';
import { usePaper, useFill, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { ScopusCheck, ScopusNote, useScopusIndex } from '../components/ScopusWarning.jsx';
import { findJournal } from '../lib/scopus.js';
import { METRICS_DIFFER } from '../lib/metricSource.js';

// Publishing studio: journal matching with quality/price/waiver
// sorting, manuscript readiness + editing, and submission tracking.
export default function Publishing() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const route = publishingRoute(pathname, search);
  const [tab, setTab] = useState(route.tab);
  // The address always names the tab that is showing, so a reload, a bookmark
  // or a shared link opens the same surface, and Back returns here.
  useEffect(() => { setTab(route.tab); }, [route.tab]);
  const pickTab = (id) => {
    setTab(id);
    const next = publishingUrl({ tab: id, projectId: route.projectId });
    if (`${pathname}${search}` !== next) navigate(next, { replace: true });
  };
  const [keywords, setKeywords] = useState('');
  const [journals, setJournals] = useState(null);
  const [sort, setSort] = useState('match');
  const [compare, setCompare] = useState(() => new Set());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [manuscript, setManuscript] = useState('');
  const [scan, setScan] = useState(null);
  const [refCheck, setRefCheck] = useState(null);
  const [aiOut, setAiOut] = useState('');
  const [aiTitle, setAiTitle] = useState('');
  const [readNote, setReadNote] = useState('');
  const [design, setDesign] = useState('STROBE (observational)');
  const [comments, setComments] = useState('');
  const [abstract, setAbstract] = useState('');
  const [guidelines, setGuidelines] = useState('');
  const [anonOut, setAnonOut] = useState('');
  const [changes, setChanges] = useState('');
  const [submissions, setSubmissions] = useStore('submissions', []);
  const scopus = useScopusIndex();
  const droppedHit = (j) => findJournal(scopus, { issns: j?.issns || [], title: j?.title ?? j?.journal ?? '' });
  const [library] = useStore('library', []);
  const paper = usePaper();
  useFill(paper, keywords, setKeywords, searchTerms);
  useFill(paper, abstract, setAbstract, 'abstract');
  useFill(paper, manuscript, setManuscript, 'text');

  // With an abstract, each journal shows its match to the abstract, so "Best match" orders by that same number.
  const sorted = useMemo(
    () => {
      if (!journals) return [];
      const list = abstract.trim() ? journals.map((j) => ({ ...j, match: matchScore(abstract, j) })) : journals;
      return sortJournals(list, sort);
    },
    [journals, sort, abstract],
  );

  // JANE's trick: authors in your library who publish in this field
  // are your suggested reviewers.
  const suggestedReviewers = useMemo(() => {
    const counts = new Map();
    for (const paper of library) {
      for (const author of (paper.authors || []).slice(0, 3)) {
        const name = `${author.given || ''} ${author.family || ''}`.trim();
        if (name) counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [library]);

  const findFromAbstract = () => {
    const terms = topTerms(abstract, 5);
    if (!terms.length) { setError('Paste a fuller abstract to match against journals.'); return; }
    setKeywords(terms.join(' '));
    setTimeout(() => document.getElementById('journal-find')?.click(), 50);
  };

  const find = async () => {
    if (!keywords.trim()) return;
    setBusy('find'); setError(''); setJournals(null); setCompare(new Set());
    try {
      const found = await searchJournals(keywords);
      if (!found.length) setError('No DOAJ journals matched — try broader keywords (e.g. "pediatrics nutrition").');
      setJournals(found);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const runAi = async (kind, fn, title) => {
    setBusy(kind); setError(''); setAiOut(''); setAiTitle(title); setReadNote('');
    try { setAiOut(await fn()); } catch (e) { setError(e.message); }
    setBusy('');
  };

  // The editor review reads the whole manuscript, in parts when it is long, and
  // says in plain words what it read, so its verdict is never read as covering
  // text the editor never saw (round 21, build 1.0.90).
  // Rules find the items; a model judges the sentences. Every line says which
  // of the two decided it, and a found item is not a pass (18 Dec 2026).
  const runChecklist = async () => {
    setBusy('checklist'); setError(''); setAiOut(''); setAiTitle(`${design} check`); setReadNote('');
    try {
      const started = Date.now();
      const split = checklistSplit(design, manuscript, null);
      const want = taskRoute('checklistReview', { chars: manuscript.length });
      record({ task: 'checklistReview', answeredBy: 'rules', why: `${split.found.length} of ${split.items.length} items found in the text by rule`, chars: manuscript.length });
      const plan = pinnedPlan();
      const res = await askPinnedOnce(checklistPrompt(design, split), plan);
      const model = plan.model || plan.provider || 'the model';
      record({ task: 'checklistReview', answeredBy: 'model', provider: plan.provider, model, why: want.why || '', ms: Date.now() - started, chars: manuscript.length });
      const merged = checklistMerge(split, res.text, model);
      const counts = merged.reduce((a, it) => ({ ...a, [it.verdict]: (a[it.verdict] || 0) + 1 }), {});
      setReadNote(`${split.found.length} of ${split.items.length} items were found in the text by rule (${split.share}%). Adequate ${counts.adequate || 0}, found but not adequate ${counts.partial || 0}, missing ${counts.missing || 0}.`);
      setAiOut(`${merged.map((it) => checklistLine(it)).join('\n')}\n\n---\n${res.text}`);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  // Author guidelines the same way: rules read the requirement lines and find
  // which the manuscript mentions, the model judges whether it meets them.
  const runGuidelines = async () => {
    setBusy('guidelines'); setError(''); setAiOut(''); setAiTitle('Author-guidelines compliance'); setReadNote('');
    try {
      const started = Date.now();
      const reqs = extractRequirements(guidelines);
      const split = requirementSplit(reqs, manuscript);
      const want = taskRoute('guidelinesCheck', { chars: manuscript.length });
      record({ task: 'guidelinesCheck', answeredBy: 'rules', why: `${reqs.length} requirements read from the guidelines`, chars: manuscript.length });
      const plan = pinnedPlan();
      const res = await askPinnedOnce(guidelinePrompt(reqs, split), plan);
      const model = plan.model || plan.provider || 'the model';
      record({ task: 'guidelinesCheck', answeredBy: 'model', provider: plan.provider, model, why: want.why || '', ms: Date.now() - started, chars: manuscript.length });
      const merged = guidelineMerge(split, res.text, model);
      const counts = merged.reduce((a, r) => ({ ...a, [r.verdict]: (a[r.verdict] || 0) + 1 }), {});
      setReadNote(`${reqs.length} requirements read from the guidelines. ${split.filter((r) => r.found).length} mentioned in the manuscript. Adequate ${counts.adequate || 0}, mentioned but not met ${counts.partial || 0}, missing ${counts.missing || 0}.`);
      setAiOut(`${merged.map((r) => guidelineLine(r)).join('\n')}\n\n---\n${res.text}`);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const runEditorReview = async () => {
    setBusy('structure'); setError(''); setAiOut(''); setAiTitle('Editor review'); setReadNote('');
    try {
      const { text, coverage } = await editorReview(manuscript, {
        onProgress: (i, n, last) => setReadNote(last ? 'Writing the report from every part…' : `Reading part ${i} of ${n}…`),
      });
      setReadNote(readLine(manuscript, { parts: coverage.parts }));
      setAiOut(text);
    } catch (e) { setError(e?.message || String(e)); }
    setBusy('');
  };

  const verifyReferences = async () => {
    const dois = extractDois(manuscript);
    if (!dois.length) { setError('No DOIs found in the manuscript — paste the reference list with DOIs to verify.'); return; }
    setBusy('refs'); setError('');
    const found = await checkRetractionsAndAccess(dois.map((doi) => ({ doi })));
    setRefCheck(dois.map((doi) => ({
      doi,
      known: found.has(doi),
      retracted: found.get(doi)?.retracted || false,
    })));
    setBusy('');
  };

  const trackJournal = (journal) => {
    setSubmissions([{
      id: uid(),
      title: keywords.trim() || 'Untitled manuscript',
      journal: journal.title,
      issns: journal.issns || [],
      apc: journal.apcText,
      hasWaiver: journal.hasWaiver,
      status: 'Considering',
      date: new Date().toISOString().slice(0, 10),
    }, ...submissions]);
    setNote(droppedHit(journal)
      ? `Tracking ${journal.title}. Scopus has stopped indexing it, so read the red warning in the Tracker before you submit or pay.`
      : `Tracking ${journal.title} — see the Tracker tab.`);
  };

  const journalCard = (journal) => {
    const flags = cautionFlags(journal);
    const dropped = droppedHit(journal);
    const inCompare = compare.has(journal.title);
    return (
      <article key={journal.title} className="card space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[16px] font-extrabold leading-snug">{journal.title}</h3>
          {hasCitationData(journal)
            ? <span className="chip shrink-0 bg-brand-50 text-brand-800">Quality {journal.score}</span>
            : <span className="chip shrink-0 bg-slate-100 text-slate-600" title="OpenAlex has no citation figures for this journal, so no quality score is given.">No citation data</span>}
        </div>
        <p className="muted text-[13px] font-semibold">
          {journal.publisher}{journal.country ? ` · ${journal.country}` : ''}
          {journal.subjects.length ? ` · ${journal.subjects.join(', ')}` : ''}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <span className={`chip ${journal.hasApc ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>
            {journal.hasApc ? `APC ${journal.apcText}` : 'FREE to publish'}
          </span>
          {journal.hasWaiver && <span className="chip bg-green-100 text-green-800">Fee waiver available</span>}
          {journal.weeks && <span className="chip bg-slate-100 text-slate-600">~{journal.weeks} weeks to publish</span>}
          {journal.citedness != null && (
            <span className="chip bg-slate-100 text-slate-600" title={METRICS_DIFFER}>2-year citedness {journal.citedness.toFixed(2)} (OpenAlex)</span>
          )}
          {journal.hIndex != null && <span className="chip bg-slate-100 text-slate-600" title={METRICS_DIFFER}>h-index {journal.hIndex} (OpenAlex)</span>}
          <span className="chip bg-slate-100 text-slate-600">DOAJ ✓</span>
          {abstract.trim().length >= 100 ? (
            <span className="chip bg-brand-50 text-brand-800" title="Share of your abstract's main words that the journal's title, subjects and keywords cover">Match {matchScore(abstract, journal)}%</span>
          ) : journal.match != null && (
            <span className="chip bg-brand-50 text-brand-800" title="How well the journal's title, subjects and keywords cover your search words: full for the same word, part for a word of the same field">Match {journal.match}% to your words</span>
          )}
        </div>
        {dropped && <ScopusNote hit={dropped} choosing />}
        {flags.map((flag) => (
          <p key={flag} className="text-[13px] font-semibold text-amber-700">⚠ {flag}</p>
        ))}
        <div className="flex flex-wrap gap-2">
          <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => trackJournal(journal)}>
            <Send size={15} /> Track submission
          </button>
          <button
            className={`btn-soft min-h-[38px] px-3 text-sm ${inCompare ? 'bg-brand-700 text-white' : ''}`}
            onClick={() => {
              const next = new Set(compare);
              if (next.has(journal.title)) next.delete(journal.title);
              else if (next.size < 3) next.add(journal.title);
              setCompare(next);
            }}
          >
            <GitCompareArrows size={15} /> Compare
          </button>
          {journal.url && (
            <a className="btn-soft min-h-[38px] px-3 text-sm" href={journal.url} target="_blank" rel="noreferrer">
              Journal site
            </a>
          )}
        </div>
      </article>
    );
  };

  const compared = sorted.filter((j) => compare.has(j.title));

  return (
    <Page pick="paper" title="Publishing" subtitle="Find the journal, ready the manuscript, track the submission">
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      <div className="flex flex-wrap gap-2">
        {[['journals', 'Journal finder'], ['manuscript', 'Manuscript'], ['tracker', 'Tracker']].map(([id, label]) => (
          <button
            key={id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => pickTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'journals' && (
        <>
          <ScopusCheck index={scopus} />
          <section className="card space-y-2">
            <h3 className="font-extrabold">Journals with their own rules on file</h3>
            <p className="muted text-[13px] leading-5">
              {SEEDED_PROFILES.length} journals read from their own author guidelines: limits, required statements,
              reference style, price and indexing, each with the page it came from. Ranked for this paper, with the
              journal-specific version ready to copy, and a way to add a journal the app did not suggest.
            </p>
            <Link to="/journal-fit" className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
              <BookOpenCheck size={16} aria-hidden="true" /> Open Where to publish
            </Link>
          </section>
          <section className="card space-y-3">
            <p className="muted text-sm leading-relaxed">
              Keywords from your title/abstract → open-access journals from DOAJ (vetted, so
              predatory titles are already filtered out), with real APCs, fee-waiver flags and
                Research4Life: Sudan is Group A (free access), Egypt Group B (low-cost) —
                state your group in waiver letters as a fact, not a promise. Sources:
              time-to-publish. Quality blends citation signals where available.
            </p>
            <FromPaper paper={paper} value={keywords} set={setKeywords} pick={searchTerms} what="keywords" whatAr="الكلمات المفتاحية" />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g. pediatrics nutrition diarrhoea"
                onKeyDown={(e) => e.key === 'Enter' && find()}
              />
              <button id="journal-find" className="btn-primary shrink-0 px-4" disabled={busy === 'find' || !keywords.trim()} onClick={find}>
                {busy === 'find' ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Find
              </button>
            </div>
            <FromPaper paper={paper} value={abstract} set={setAbstract} pick="abstract" what="abstract" whatAr="الملخص" />
            <textarea
              className="input min-h-[80px]"
              value={abstract}
              onChange={(e) => setAbstract(e.target.value)}
              placeholder="…or paste your abstract (JANE-style matching: keywords extracted, each journal gets a match score)"
            />
            <button className="btn-soft w-full" disabled={abstract.trim().length < 100} onClick={findFromAbstract}>
              <Search size={16} /> Match journals to my abstract
            </button>
            {journals && (
              <div className="flex flex-wrap gap-1.5">
                {[['match', 'Best match'], ['quality', 'Best quality'], ['price', 'Free & cheapest'], ['waiver', 'Waiver first'], ['fastest', 'Fastest']].map(([id, label]) => (
                  <button
                    key={id}
                    className={`chip ${sort === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                    onClick={() => setSort(id)}
                  >
                    {label}
                  </button>
                ))}
                <span className="muted self-center text-[13px] font-semibold">{sorted.length} journals</span>
              </div>
            )}
            {journals && <p className="muted text-[13px]">{METRICS_DIFFER}</p>}
          </section>

          {compared.length >= 2 && (
            <section className="card">
              <h3 className="mb-2 font-extrabold">Side by side</h3>
              <table className="w-full table-fixed text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="py-2 pe-2" />
                    {compared.map((j) => <th key={j.title} className="py-2 pe-2 font-extrabold">{j.title}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Quality score', (j) => (hasCitationData(j) ? j.score : 'No citation data')],
                    ['APC', (j) => j.apcText],
                    ['Fee waiver', (j) => (j.hasWaiver ? 'Yes' : 'No')],
                    ['Weeks to publish', (j) => j.weeks ?? '—'],
                    ['2-year citedness (OpenAlex)', (j) => (j.citedness != null ? j.citedness.toFixed(2) : '—')],
                    ['h-index (OpenAlex)', (j) => j.hIndex ?? '—'],
                    ['Publisher', (j) => j.publisher || '—'],
                  ].map(([label, get]) => (
                    <tr key={label} className="border-b border-slate-100">
                      <td className="py-2 pe-2 font-bold text-slate-500">{label}</td>
                      {compared.map((j) => <td key={j.title} className="py-2 pe-2">{get(j)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {sorted.slice(0, 25).map(journalCard)}

          {fieldJournals(library).length > 0 && (
            <section className="card">
              <h3 className="font-extrabold">Where your field publishes</h3>
              <p className="muted mt-1 text-sm leading-relaxed">
                Journals appearing most in your saved library — the EndNote Manuscript Matcher
                idea: your references already know your target journals.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {fieldJournals(library).map(({ journal, count }) => (
                  <button
                    key={journal}
                    className="chip bg-slate-100 text-slate-700"
                    onClick={() => { setKeywords(journal); }}
                  >
                    {journal} · {count} paper{count > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
            </section>
          )}

          {suggestedReviewers.length > 0 && (
            <section className="card">
              <h3 className="font-extrabold">Suggested reviewers (from your library)</h3>
              <p className="muted mt-1 text-sm leading-relaxed">
                Authors whose work you cite most — journals often let you suggest reviewers.
                Avoid recent collaborators and same-institution names.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestedReviewers.map(([name, count]) => (
                  <span key={name} className="chip bg-slate-100 text-slate-700">{name} · cited {count}×</span>
                ))}
              </div>
            </section>
          )}
          <LocalJournals />
        </>
      )}

      {tab === 'manuscript' && (
        <>
          <section className="card space-y-3">
            <FromPaper paper={paper} value={manuscript} set={setManuscript} pick="text" what="full text" whatAr="النص الكامل" />
            <textarea
              className="input min-h-[200px]"
              value={manuscript}
              onChange={(e) => { setManuscript(e.target.value); setScan(null); setRefCheck(null); }}
              placeholder="Paste your manuscript (or abstract + sections)…"
            />
            <p className="muted text-[13px] font-semibold">
              {manuscript.trim() ? `${manuscript.trim().split(/\s+/).length.toLocaleString()} words` : 'Nothing pasted yet'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-primary px-4"
                disabled={manuscript.trim().length < 200}
                onClick={() => setScan({ ...readinessScan(manuscript), consistency: consistencyCheck(manuscript) })}
              >
                <BadgeCheck size={17} /> Readiness scan
              </button>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || Boolean(busy)}
                onClick={runEditorReview}
              >
                {busy === 'structure' ? <Loader2 size={17} className="animate-spin" /> : <PenLine size={17} />}
                Editor review
              </button>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || Boolean(busy)}
                onClick={() => runAi('polish', () => editManuscript(manuscript), 'Polished text')}
              >
                {busy === 'polish' ? <Loader2 size={17} className="animate-spin" /> : <PenLine size={17} />}
                Polish English
              </button>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || Boolean(busy)}
                onClick={() => runAi('abstract', () => abstractAndTitles(manuscript), 'Abstract, titles, keywords')}
              >
                {busy === 'abstract' ? <Loader2 size={17} className="animate-spin" /> : <BookOpenCheck size={17} />}
                Abstract & titles
              </button>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || busy === 'refs'}
                onClick={verifyReferences}
              >
                {busy === 'refs' ? <Loader2 size={17} className="animate-spin" /> : <BadgeCheck size={17} />}
                Verify references (DOIs)
              </button>
            </div>
            {readNote && (
              <p className="rounded-2xl bg-brand-50 px-3 py-2 text-[13px] font-semibold text-brand-900" aria-live="polite">{readNote}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select className="input w-56" value={design} onChange={(e) => setDesign(e.target.value)}>
                {['STROBE (observational)', 'CONSORT (randomised trial)', 'PRISMA 2020 (systematic review)', 'CARE (case report)', 'SPIRIT (trial protocol)'].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || Boolean(busy)}
                onClick={runChecklist}
              >
                {busy === 'checklist' ? <Loader2 size={17} className="animate-spin" /> : <BadgeCheck size={17} />}
                Reporting checklist
              </button>
            </div>
          </section>

          <AutoFixPanel
            text={manuscript}
            onUseText={(t) => { setManuscript(t); setScan(null); }}
            projectId={paper?.projectId || null}
            manuscriptName={paper?.name || ''}
            L={(en) => en}
            title="Fix what the readiness scan found"
          />

          {scan && (
            <section className="card space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold">Submission readiness</h3>
                <span className={`chip ${scan.score >= 85 ? 'bg-green-100 text-green-800' : scan.score >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-red-50 text-red-600'}`}>
                  {scan.score}/100
                </span>
              </div>
              {scan.deskRejectRisks.length > 0 && (
                <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
                  Desk-reject risks: {scan.deskRejectRisks.map((c) => c.name).join(', ')}
                </p>
              )}
              {scan.consistency?.length > 0 && (
                <div className="rounded-2xl bg-amber-50 p-3">
                  <p className="font-extrabold text-amber-900">Consistency ({scan.consistency.length})</p>
                  {scan.consistency.map((issue, i) => (
                    <p key={i} className="text-sm font-semibold text-amber-900">• {issue.detail}</p>
                  ))}
                </div>
              )}
              {scan.checks.map((check) => (
                <p key={check.id} className="text-sm font-semibold">
                  {check.pass ? '✓' : '✗'} {check.name}
                  {!check.pass && <span className="muted block ps-5 text-[13px]">{check.fix}</span>}
                </p>
              ))}
              {statCheck(manuscript).length > 0 && (
                <div className="rounded-2xl bg-red-50 p-3.5">
                  <p className="text-sm font-extrabold text-red-700">Statistics wording check</p>
                  {statCheck(manuscript).map((flag) => (
                    <p key={flag.sentence} className="mt-1 text-sm text-red-800">
                      {flag.problem}: “{flag.sentence}”
                    </p>
                  ))}
                </div>
              )}
              {uncitedClaims(manuscript).length > 0 && (
                <div className="rounded-2xl bg-amber-50 p-3.5">
                  <p className="text-sm font-extrabold text-amber-800">Claims that may need a citation</p>
                  {uncitedClaims(manuscript).map((sentence) => (
                    <p key={sentence} className="mt-1 text-sm text-amber-900">“{sentence.trim()}”</p>
                  ))}
                </div>
              )}
            </section>
          )}

          {refCheck && (
            <section className="card space-y-1.5">
              <h3 className="font-extrabold">Reference verification ({refCheck.length} DOIs)</h3>
              {refCheck.map((ref) => (
                <p key={ref.doi} className="text-sm font-semibold">
                  {ref.retracted
                    ? <span className="text-red-600">🔴 RETRACTED — remove: {ref.doi}</span>
                    : ref.known
                      ? <span className="text-green-700">✓ {ref.doi}</span>
                      : <span className="text-amber-700">? Not verified — check manually: {ref.doi}</span>}
                </p>
              ))}
            </section>
          )}

          <section className="card space-y-3">
            <h3 className="font-extrabold">Submission package</h3>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200}
                onClick={() => setAnonOut(anonymize(manuscript))}
              >
                <BadgeCheck size={17} /> Anonymise for blind review
              </button>
              <button
                className="btn-soft px-4"
                disabled={manuscript.trim().length < 200 || Boolean(busy)}
                onClick={() => runAi('highlights', () => highlightsAndDisclosure(manuscript), 'Highlights, graphical abstract, disclosure')}
              >
                {busy === 'highlights' ? <Loader2 size={17} className="animate-spin" /> : <BookOpenCheck size={17} />}
                Highlights & disclosure
              </button>
            </div>
            {anonOut && (
              <>
                <textarea className="input min-h-[140px]" value={anonOut} readOnly />
                <CopyButton text={anonOut} label="Copy anonymised manuscript" />
              </>
            )}
            <textarea
              className="input min-h-[80px]"
              value={guidelines}
              onChange={(e) => setGuidelines(e.target.value)}
              placeholder="Paste the journal's author guidelines to check compliance…"
            />
            <button
              className="btn-soft w-full"
              disabled={!guidelines.trim() || manuscript.trim().length < 200 || Boolean(busy)}
              onClick={runGuidelines}
            >
              {busy === 'guidelines' ? <Loader2 size={17} className="animate-spin" /> : <BadgeCheck size={17} />}
              Check against author guidelines
            </button>
            <p className="muted text-[13px] leading-relaxed">
              Preprint option: posting to medRxiv before journal submission is free, timestamps
              your work, and most medical journals allow it — check the target journal's policy first.
            </p>
          </section>

          <section className="card space-y-3">
            <h3 className="font-extrabold">Letters</h3>
            {submissions[0] && droppedHit(submissions[0]) && <ScopusNote hit={droppedHit(submissions[0])} choosing />}
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-soft px-4"
                disabled={Boolean(busy)}
                onClick={() => runAi('cover', () => coverLetter({
                  title: keywords || 'our manuscript', journal: submissions[0]?.journal || 'the journal',
                  summary: manuscript.slice(0, 600),
                }), 'Cover letter')}
              >
                {busy === 'cover' ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                Cover letter
              </button>
              <button
                className="btn-soft px-4"
                disabled={Boolean(busy)}
                onClick={() => runAi('waiver', () => waiverLetter({
                  title: keywords || 'our manuscript', journal: submissions[0]?.journal || 'the journal', country: 'Egypt',
                }), 'Fee-waiver request')}
              >
                {busy === 'waiver' ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                Waiver request letter
              </button>
            </div>
            <textarea
              className="input min-h-[90px]"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Reviewer comments (for the response letter)…"
            />
            <textarea
              className="input min-h-[70px]"
              value={changes}
              onChange={(e) => setChanges(e.target.value)}
              placeholder="Changes you made in response…"
            />
            <button
              className="btn-soft w-full"
              disabled={!comments.trim() || Boolean(busy)}
              onClick={() => runAi('response', () => reviewerResponse(comments, changes), 'Response to reviewers')}
            >
              {busy === 'response' ? <Loader2 size={17} className="animate-spin" /> : <PenLine size={17} />}
              Draft response to reviewers
            </button>
          </section>
        </>
      )}

      {tab === 'tracker' && (
        <section className="space-y-3">
          <button
            className="btn-soft w-full"
            onClick={() => setSubmissions([{
              id: uid(), title: '', journal: '', apc: '', hasWaiver: false,
              status: 'Considering', date: new Date().toISOString().slice(0, 10),
            }, ...submissions])}
          >
            <Plus size={17} /> Add submission manually
          </button>
          {submissions.map((sub) => (
            <article key={sub.id} className="card space-y-2">
              <input
                className="input font-bold" value={sub.title} placeholder="Manuscript title"
                onChange={(e) => setSubmissions(submissions.map((s) => (s.id === sub.id ? { ...s, title: e.target.value } : s)))}
              />
              <input
                className="input" value={sub.journal} placeholder="Journal"
                onChange={(e) => setSubmissions(submissions.map((s) => (s.id === sub.id ? { ...s, journal: e.target.value } : s)))}
              />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="input w-44"
                  value={sub.status}
                  onChange={(e) => setSubmissions(submissions.map((s) => (s.id === sub.id ? { ...s, status: e.target.value } : s)))}
                >
                  {['Considering', 'Submitted', 'Under review', 'Revision requested', 'Revised', 'Accepted', 'Rejected', 'Published'].map((status) => (
                    <option key={status} value={status}>{status}</option>
                  ))}
                </select>
                <input
                  type="date" className="input w-44" value={sub.date}
                  onChange={(e) => setSubmissions(submissions.map((s) => (s.id === sub.id ? { ...s, date: e.target.value } : s)))}
                />
                {sub.apc && <span className="chip bg-slate-100 text-slate-600">{sub.apc}</span>}
                {sub.hasWaiver && <span className="chip bg-green-100 text-green-800">Waiver</span>}
                <button
                  className="btn-ghost ms-auto px-2 text-red-500"
                  onClick={() => setSubmissions(submissions.filter((s) => s.id !== sub.id))}
                  aria-label="Delete submission"
                >
                  <Trash2 size={17} />
                </button>
              </div>
              {droppedHit(sub) && <ScopusNote hit={droppedHit(sub)} choosing />}
              {sub.status === 'Rejected' && (
                <p className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-800">
                  Rejection is routing, not verdict. Take the reviewers' points, run the readiness
                  scan, and pick the next journal from the finder — most papers land within 2–3 tries.
                </p>
              )}
            </article>
          ))}
          {!submissions.length && (
            <p className="card text-sm font-semibold">No submissions tracked yet — find a journal and tap Track.</p>
          )}
        </section>
      )}

      {aiOut && (
        <section className="card">
          <p className="eyebrow mb-1.5">{aiTitle}</p>
          {aiTitle === 'Editor review' && readNote && (
            <p className="mb-2 rounded-2xl bg-brand-50 px-3 py-2 text-[13px] font-semibold text-brand-900">{readNote}</p>
          )}
          <AiText text={aiOut} save />
          <div className="mt-2 flex gap-2">
            <CopyButton text={aiOut} label="Copy" />
            <button className="btn-soft min-h-[38px] px-3 text-sm"
              onClick={() => downloadDocx(aiOut, aiTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-'), aiTitle)}>
              Word (.docx)
            </button>
          </div>
        </section>
      )}
          <ConferenceAbstractSection />
    </Page>
  );
}
