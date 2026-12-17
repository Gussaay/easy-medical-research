import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Scale } from 'lucide-react';
import { Page, ErrorNote } from '../components/ui.jsx';
import { FIVE_CHECKS, buildEvidenceRows, evidenceCoverage, extractClaims, sameWork } from '../lib/evidence.js';
import { saveToDevice } from '../lib/saveFile.js';
import { useStore } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { keptAnswer } from '../lib/steady.js';
import { refKey } from '../lib/sources.js';
import { findAbstract } from '../lib/panelrunner.js';

// F3 Claim-to-source table: the app proposes passages behind a quote
// gate; only the researcher decides Supports / Contradicts /
// Insufficient. Rejection binds the exact claim-passage pair.
const STATUS_UI = {
  suggested: ['Suggested evidence', 'bg-brand-50 text-brand-800'],
  supports: ['✓ Supports', 'bg-green-100 text-green-800'],
  contradicts: ['✗ Contradicts', 'bg-red-50 text-red-600'],
  insufficient: ['◐ Insufficient', 'bg-amber-100 text-amber-800'],
  rejected: ['Rejected pair', 'bg-slate-100 text-slate-500'],
  'no-passage': ['No passage found', 'bg-amber-100 text-amber-800'],
  'cannot-access': ['Cannot access', 'bg-slate-100 text-slate-600'],
};

export default function Evidence() {
  const [draft, setDraft] = useState('');
  const [extraSource, setExtraSource] = useState('');
  const [library, setLibrary] = useStore('library', []);
  // What the originality check already read for a reference (its abstract or full text),
  // so a library paper with no abstract of its own is still a source here.
  const [read, setRead] = useState({});
  // Until the kept texts are read, the coverage line says so instead of showing 0.
  const [readLoaded, setReadLoaded] = useState(false);
  const [finding, setFinding] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const out = {};
      for (const p of library) {
        if (p.abstract) continue;
        const kept = await keptAnswer(refKey({ doi: p.doi, raw: p.raw, title: p.title }));
        try { const hit = kept?.text ? JSON.parse(kept.text) : null; if (hit?.text) out[p.id] = hit.text; } catch { /* not a reference text */ }
      }
      if (live) { setRead(out); setReadLoaded(true); }
    })();
    return () => { live = false; };
  }, [library]);
  // Counted as papers, the way Home and the library count, not as copies.
  const coverage = useMemo(() => evidenceCoverage(library, read), [library, read]);
  const { without } = coverage;
  const findAbstracts = async () => {
    const list = without.slice(0, 40);
    let found = 0;
    const got = {};
    for (let i = 0; i < list.length; i += 1) {
      setFinding({ done: i, total: list.length, found });
      try {
        const hit = await findAbstract(list[i]);
        if (hit?.abstract) { got[list[i].id] = hit; found += 1; }
      } catch { /* this one stays without */ }
    }
    // An abstract found for a paper goes on every copy of it, so each project sees it.
    const hits = list.filter((p) => got[p.id]);
    if (found) setLibrary((lib) => lib.map((p) => {
      const from = !p.abstract && hits.find((h) => h.id === p.id || sameWork(h, p));
      return from ? { ...p, abstract: got[from.id].abstract, abstractSource: got[from.id].source } : p;
    }));
    setFinding({ done: list.length, total: list.length, found, finished: true });
  };
  const [decisions, setDecisions] = useStore('evidenceDecisions', {});
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const paper = usePaper();
  useFill(paper, draft, setDraft, 'body');

  const sources = useMemo(() => [
    ...coverage.readable.map((p) => ({
      id: p.id,
      label: `${p.authors?.[0]?.family || 'Unknown'} ${p.year || ''} — ${p.title}`,
      text: p.abstract || read[p.id],
    })),
    ...(extraSource.trim().length >= 80
      ? [{ id: 'pasted', label: 'Pasted full text', text: extraSource }] : []),
  ], [coverage, extraSource, read]);

  const build = () => {
    const claims = extractClaims(draft);
    if (!claims.length) {
      setError('No factual claims detected — paste draft sentences with numbers, comparisons, or citations.');
      return;
    }
    setError('');
    setRows(buildEvidenceRows(claims, sources, decisions));
  };

  const decide = (row, status) => {
    const next = {
      ...decisions,
      // The claim, its source and the quoted passage are kept with the decision, for the transparency pack.
      [row.id]: { status, note: row.note || '', decidedAt: new Date().toISOString(), claim: String(row.claim || '').slice(0, 400), source: row.sourceLabel || '', passage: String(row.passage || '').slice(0, 600) },
    };
    setDecisions(next);
    setRows(rows.map((r) => (r.id === row.id ? { ...r, status } : r)));
  };

  const exportCsv = async () => {
    const escape = (value) => `"${String(value || '').replace(/"/g, '""')}"`;
    const csv = [
      'row_id,claim,source,passage,offsets,status,note',
      ...rows.map((row) => [
        row.id, escape(row.claim), escape(row.sourceLabel), escape(row.passage),
        row.start !== undefined ? `${row.start}-${row.end}` : '', row.status, escape(row.note),
      ].join(',')),
      `# exported ${new Date().toISOString()} · Easy Research Assistant · coverage: ${sources.length} readable sources`,
    ].join('\n');
    await saveToDevice(new Blob([csv], { type: 'text/csv' }), 'evidence-table.csv');
  };

  return (
    <Page pick="paper" title="Claim → source" subtitle="Every claim beside its passage. You decide if it supports it">
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <FromPaper paper={paper} value={draft} set={setDraft} pick="body" what="text" whatAr="النص" />
        <textarea className="input min-h-[150px]" value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Paste your draft — factual sentences (numbers, comparisons, citations) become claims…" />
        <textarea className="input min-h-[90px]" value={extraSource}
          onChange={(e) => setExtraSource(e.target.value)}
          placeholder="Optional: paste a source's full text (from PDF chat or Europe PMC) for deeper matching…" />
        <p className="muted text-[13px] leading-relaxed">
          {readLoaded
            ? <>Coverage: {coverage.readable.length} of {coverage.works} {coverage.works === 1 ? 'paper' : 'papers'} in your library can be read here — abstracts, and what the originality check read</>
            : <>Counting which of your {coverage.works} {coverage.works === 1 ? 'paper' : 'papers'} can be read here…</>}
          {extraSource.trim().length >= 80 ? ' + pasted full text' : ''}.
          Paywalled papers without uploaded text cannot be checked and will say so.
          An exact quote proves provenance, not support — support is your judgement.
          {' '}<Link to="/limits" className="font-bold text-brand-700">What this cannot see</Link>
        </p>
        {readLoaded && without.length > 0 && (
          <div className="rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
            <p>{without.length} {without.length === 1 ? 'paper' : 'papers'} in your library have no abstract here yet, so their claims cannot be matched.</p>
            {finding && !finding.finished
              ? <p className="mt-1 font-semibold">Looking: {finding.done} of {finding.total}, {finding.found} found…</p>
              : <button type="button" className="btn-soft mt-2" onClick={findAbstracts}>Find their abstracts (Europe PMC, Crossref)</button>}
            {finding?.finished && <p className="mt-1 font-semibold">Found {finding.found} of {finding.total}. The rest have no open abstract; upload the PDF or paste the text above.</p>}
          </div>
        )}
        <button className="btn-primary w-full" disabled={draft.trim().length < 60} onClick={build}>
          <Scale size={18} /> Build claim-to-source table
        </button>
      </section>

      {rows && (
        <>
          <div className="card flex flex-wrap items-center gap-1.5">
            {Object.entries(STATUS_UI).map(([status, [label, classes]]) => {
              const count = rows.filter((r) => r.status === status).length;
              return count ? <span key={status} className={`chip ${classes}`}>{label}: {count}</span> : null;
            })}
            <button className="btn-soft ms-auto min-h-[38px] px-3 text-sm" onClick={exportCsv}>
              <Download size={15} /> Export CSV
            </button>
          </div>
          {rows.map((row) => (
            <article key={row.id} className="card space-y-2.5">
              <div>
                <p className="eyebrow">Claim</p>
                <p className="font-semibold leading-relaxed">{row.claim}</p>
              </div>
              {row.passage ? (
                <div className="rounded-2xl bg-slate-50 p-3">
                  <p className="eyebrow">{row.sourceLabel}</p>
                  <p className="mt-1 leading-relaxed">
                    <mark className="rounded bg-gold-300/60 px-0.5">{row.passage}</mark>
                  </p>
                  <p className="muted mt-1 text-[12px]">
                    Verbatim from source text · characters {row.start}–{row.end} · quote gate passed
                  </p>
                </div>
              ) : (
                <p className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                  {row.reason}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`chip ${STATUS_UI[row.status][1]}`}>{STATUS_UI[row.status][0]}</span>
                {row.passage && (
                  <>
                    {[['supports', '✓ Supports'], ['contradicts', '✗ Contradicts'], ['insufficient', '◐ Insufficient'], ['rejected', 'Reject pair']].map(([status, label]) => (
                      <button key={status} className="chip bg-slate-100 text-slate-700"
                        onClick={() => decide(row, status)}>
                        {label}
                      </button>
                    ))}
                  </>
                )}
              </div>
              {row.passage && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-bold text-brand-700">Five checks before you decide</summary>
                  {FIVE_CHECKS.map(([name, question]) => (
                    <p key={name} className="mt-1"><b>{name}:</b> {question}</p>
                  ))}
                </details>
              )}
            </article>
          ))}
        </>
      )}
    </Page>
  );
}
