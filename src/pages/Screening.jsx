import { useDraft } from '../lib/toolwork.js';
import { usePaper, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useMemo, useState } from 'react';
import { Check, Loader2, Search, X } from 'lucide-react';
import { Page, CopyButton, ErrorNote, authorLine } from '../components/ui.jsx';
import { searchPubMed } from '../lib/sources.js';
import { parseImport } from '../lib/importers.js';
import { rankQueue, stopPoint, whyRanked } from '../lib/screening.js';
import { getStore, setStore, useStore, uid } from '../lib/store.js';
import { bibtex } from '../lib/citations.js';
import { dedupePapers } from '../lib/voice2.js';
import { LivingReviewSection } from '../components/round2b.jsx';
import { DualScreening } from '../components/DualScreening.jsx';

// ASReview-style screening: label include/exclude, the queue re-ranks
// itself after every decision, relevant papers surface first.
export default function Screening() {
  const [pool, setPool] = useState([]);
  const [labelled, setLabelled] = useState([]);
  const [query, setQuery] = useState('');
  const paper = usePaper();
  const [paste, setPaste] = useDraft('screening:paste');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [projects, setProjects] = useStore('projects', []);
  const [savedNote, setSavedNote] = useState('');
  const [includeWords, setIncludeWords] = useState('');
  const [excludeWords, setExcludeWords] = useState('');
  const [reason, setReason] = useState('Wrong population');
  const [dupeNote, setDupeNote] = useState('');

  const queue = useMemo(() => rankQueue(pool, labelled), [pool, labelled]);
  const highlight = (text) => {
    const inc = includeWords.split(',').map((w) => w.trim()).filter(Boolean);
    const exc = excludeWords.split(',').map((w) => w.trim()).filter(Boolean);
    if (!inc.length && !exc.length) return text;
    const pattern = new RegExp(`(${[...inc, ...exc].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return text.split(pattern).map((part, i) => {
      const lower = part.toLowerCase();
      if (inc.some((w) => w.toLowerCase() === lower)) {
        return <mark key={i} className="rounded bg-green-200 px-0.5">{part}</mark>;
      }
      if (exc.some((w) => w.toLowerCase() === lower)) {
        return <mark key={i} className="rounded bg-red-200 px-0.5">{part}</mark>;
      }
      return part;
    });
  };
  const current = queue[0]?.paper;
  const included = labelled.filter((x) => x.label === 'include');
  const stop = stopPoint(labelled, queue, pool.length);
  const ranked = included.length > 0;
  const why = current ? whyRanked(current, labelled, 4, pool) : [];

  const loadFromPubMed = async () => {
    if (!query.trim()) return;
    setBusy(true); setError('');
    try {
      const found = await searchPubMed(query, 1000);
      const papers = dedupePapers(found);
      setDupeNote(found.length !== papers.length
        ? `${found.length - papers.length} duplicates removed.` : '');
      if (!papers.length) setError('PubMed found nothing for that query.');
      setPool(papers);
      setLabelled([]);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const loadFromPaste = () => {
    const found = parseImport(paste);
    const papers = dedupePapers(found);
    setDupeNote(found.length !== papers.length
      ? `${found.length - papers.length} duplicates removed.` : '');
    if (!papers.length) { setError('Nothing recognised — paste a BibTeX, RIS, Scopus CSV, Web of Science or PubMed CSV export.'); return; }
    setPool(papers);
    setLabelled([]);
    setPaste('');
  };

  const decide = (label) => {
    if (!current) return;
    setLabelled([...labelled, { paper: current, label, reason: label === 'exclude' ? reason : '' }]);
  };

  const saveIncluded = () => {
    const project = { id: uid(), name: `Screened: ${query.trim() || 'imported set'}`, createdAt: Date.now() };
    setProjects([...projects, project]);
    const library = getStore('library', []);
    const fresh = included
      .map((x) => x.paper)
      .filter((p) => !library.some((l) => l.id === p.id))
      .map((p) => ({ ...p, projectId: project.id, savedAt: Date.now() }));
    setStore('library', [...fresh, ...library]);
    setSavedNote(`Saved ${fresh.length} included papers to project “${project.name}” in your Library.`);
  };

  const log = [
    ...labelled.map((x) => `${x.label.toUpperCase()}${x.reason ? ` (${x.reason})` : ''}\t${x.paper.title}`),
    ...(stop.reached ? ['', stop.methods] : []),
  ].join('\n');

  return (
    <Page pick="paper" title="Screening" subtitle="Active-learning title & abstract screening">
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          For systematic reviews and theses: load a search, then decide include or exclude.
          After every decision the queue re-ranks itself toward what you keep — relevant papers
          first, and a defensible point to stop.
        </p>
        <FromPaper paper={paper} value={query} set={setQuery} pick={searchTerms} what="keywords" whatAr="الكلمات المفتاحية" />
        <div className="flex gap-2">
          <input
            className="input flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="PubMed query — loads up to 1,000 records, duplicates removed"
            onKeyDown={(e) => e.key === 'Enter' && loadFromPubMed()}
          />
          <button className="btn-primary shrink-0 px-4" disabled={busy || !query.trim()} onClick={loadFromPubMed}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Load
          </button>
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-extrabold text-brand-800">…or paste an export (BibTeX, RIS, Scopus CSV, Web of Science, PubMed CSV)</summary>
          <textarea
            className="input mt-2 min-h-[90px] text-sm"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="@article{...}  or  TY  - JOUR ..."
          />
          <button className="btn-soft mt-2 px-4" disabled={!paste.trim()} onClick={loadFromPaste}>Load pasted set</button>
        </details>
        <ErrorNote error={error} />
      </section>

      {pool.length > 0 && (
        <section className="card">
          <div className="flex items-baseline justify-between text-sm font-extrabold">
            <span>{labelled.length} decided · {included.length} included</span>
            <span className="muted">{queue.length} to go of {pool.length}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-700 transition-all"
              style={{ width: `${pool.length ? (labelled.length / pool.length) * 100 : 0}%` }}
            />
          </div>
          {dupeNote && <p className="mt-2 text-sm font-semibold text-slate-500">{dupeNote}</p>}
          <div className={`mt-3 space-y-2 rounded-2xl p-3.5 text-sm ${stop.reached ? 'bg-green-50 text-green-900' : 'bg-slate-50 text-slate-700'}`}>
            <p className="font-extrabold">{stop.reached ? 'You can stop screening here' : 'When to stop'}</p>
            {stop.included === 0 ? (
              <p>The stop rule starts after your first include: stop once {stop.needed} records in a row are excluded (for {stop.total} records that is {stop.needed}: a tenth of the set, at least 5 and at most 50).</p>
            ) : (
              <>
                <p>
                  {stop.streak} excluded in a row since your last include. The rule for {stop.total} records is {stop.needed} in a row.
                  {stop.reached ? ` ${stop.left} records stay unscreened.` : ''}
                </p>
                <div className="h-2 overflow-hidden rounded-full bg-white">
                  <div className={`h-full rounded-full ${stop.reached ? 'bg-green-600' : 'bg-brand-700'}`} style={{ width: `${Math.min(100, (stop.streak / stop.needed) * 100)}%` }} />
                </div>
                {stop.reached && stop.nextScore != null && stop.nextScore > 0.5 && (
                  <p className="font-semibold text-amber-800">The next record still scores {stop.nextScore.toFixed(2)}, so it may be relevant. Screening a few more is safer.</p>
                )}
                {stop.reached && (
                  <>
                    <p className="font-semibold">For your methods section:</p>
                    <p className="rounded-xl bg-white p-2.5 leading-relaxed">{stop.methods}</p>
                    <CopyButton text={stop.methods} label="Copy the sentence" />
                  </>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {current && (
        <section className="rounded-2xl bg-brand-50 p-3 text-sm leading-relaxed text-brand-900">
          {ranked ? (
            <>
              <p className="font-semibold">Ranked by relevance: this paper is first of {queue.length} still to screen (relevance score {queue[0].score.toFixed(2)}; above 0 leans relevant, below 0 leans not).</p>
              {why.length > 0 && <p className="mt-0.5">Words from the papers you included that raised it: {why.join(', ')}.</p>}
              {queue.length > 1 && (
                <ol className="mt-1.5 list-decimal space-y-0.5 ps-5 text-[13px]">
                  {queue.slice(1, 4).map((q) => <li key={q.paper.id}>{q.paper.title} <span className="muted">({q.score.toFixed(2)})</span></li>)}
                </ol>
              )}
            </>
          ) : (
            <p className="font-semibold">In the order found. After your first Include, the rest re-rank by relevance and the score shows here.</p>
          )}
        </section>
      )}

      {current && (
        <article className="card animate-rise" key={current.id}>
          <p className="eyebrow">{current.journal || current.source}{current.year ? ` · ${current.year}` : ''}</p>
          <h3 className="mt-1 text-[18px] font-extrabold leading-snug">{current.title}</h3>
          <p className="muted mt-0.5 text-sm">{authorLine(current)}</p>
          {current.abstract
            ? <p className="mt-2 max-h-72 overflow-y-auto text-sm leading-relaxed text-slate-600">{highlight(current.abstract)}</p>
            : <p className="muted mt-2 text-sm font-semibold">No abstract — judge by the title, or exclude and note it.</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <input className="input" placeholder="Highlight include words, comma separated"
              value={includeWords} onChange={(e) => setIncludeWords(e.target.value)} />
            <input className="input" placeholder="Highlight exclude words"
              value={excludeWords} onChange={(e) => setExcludeWords(e.target.value)} />
          </div>
          <p className="muted mt-3 text-[13px] font-bold">Exclusion reason (recorded in the log):</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {['Wrong population', 'Wrong intervention', 'Wrong outcome', 'Wrong design', 'Not primary research', 'Duplicate', 'Language'].map((option) => (
              <button key={option} onClick={() => setReason(option)}
                className={`chip ${reason === option ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {option}
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button className="btn min-h-[54px] bg-red-50 text-[16px] text-red-700 hover:bg-red-100" onClick={() => decide('exclude')}>
              <X size={20} /> Exclude
            </button>
            <button className="btn min-h-[54px] bg-green-600 text-[16px] text-white hover:bg-green-700" onClick={() => decide('include')}>
              <Check size={20} /> Include
            </button>
          </div>
          {labelled.length > 0 && (
            <button className="btn-ghost mt-2 w-full text-sm" onClick={() => setLabelled(labelled.slice(0, -1))}>
              Undo last decision
            </button>
          )}
        </article>
      )}

      {pool.length > 0 && !current && (
        <p className="card text-sm font-extrabold">Queue finished — every record decided. 🎉</p>
      )}

      {included.length > 0 && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">Included ({included.length})</h2>
          {included.map(({ paper }) => (
            <p key={paper.id} className="rounded-2xl bg-slate-50 p-3 text-sm font-semibold leading-relaxed">{paper.title}</p>
          ))}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary px-4" onClick={saveIncluded}>Save to Library as a project</button>
            <CopyButton text={included.map((x) => bibtex(x.paper)).join('\n\n')} label="Copy BibTeX" />
            <CopyButton text={log} label="Copy screening log" />
          </div>
          {savedNote && <p className="text-sm font-semibold text-green-700">{savedNote}</p>}
        </section>
      )}
      <DualScreening labelled={labelled} topic={query.trim()} />
          <LivingReviewSection />
    </Page>
  );
}
