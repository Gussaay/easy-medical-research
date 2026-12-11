import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Loader2 } from 'lucide-react';
import { Page, ErrorNote, CopyButton, Info } from '../components/ui.jsx';
import { citationContexts } from '../lib/sources.js';
import { citationAudit, verifyReferenceList } from '../lib/verifier.js';
import { diffRuns } from '../lib/evidence.js';
import { useStore, uid } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';

// Trust layer F1 + F2 + F5: reference verifier (five states),
// citation-to-list audit, append-only check runs with diff.
const STATE_UI = {
  verified: ['✓ Verified', 'bg-green-100 text-green-800'],
  'partially-verified': ['◐ Partially verified', 'bg-amber-100 text-amber-800'],
  mismatch: ['✗ Mismatch', 'bg-red-50 text-red-600'],
  'no-index-record': ['○ No index record', 'bg-slate-100 text-slate-600'],
  'could-not-check': ['? Could not check', 'bg-slate-100 text-slate-600'],
};

export default function Verify() {
  const [draft, setDraft] = useState('');
  const [references, setReferences] = useState('');
  const [results, setResults] = useState(null);
  const [audit, setAudit] = useState(null);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [runs, setRuns] = useStore('checkRuns', []);
  const [citedDoi, setCitedDoi] = useState('');
  const [citedRows, setCitedRows] = useState(null);
  const [citedBusy, setCitedBusy] = useState(false);
  const paper = usePaper();
  useFill(paper, draft, setDraft, 'body');
  useFill(paper, references, setReferences, 'references');

  const runChecks = async () => {
    setBusy(true); setError(''); setResults(null); setAudit(null);
    try {
      const auditResult = draft.trim() && references.trim()
        ? citationAudit(draft, references) : null;
      setAudit(auditResult);
      const verification = references.trim()
        ? await verifyReferenceList(references, (done, total) => setProgress(`Verifying ${done}/${total}…`))
        : null;
      setResults(verification);
      setProgress('');
      const findings = [
        ...(auditResult?.findings || []).map((f) => ({ key: `audit:${f.kind}:${f.detail}`, label: f.detail })),
        ...(verification?.results || [])
          .filter((r) => r.state !== 'verified')
          .map((r) => ({
            key: `ref:${r.number}:${r.state}`,
            label: `Reference ${r.number}: ${STATE_UI[r.state][0]}`,
          })),
      ];
      setRuns([...runs, {
        id: uid(), at: new Date().toISOString(),
        draftHash: draft.length, findings,
        counts: verification?.counts || {},
      }].slice(-20));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const lastTwo = runs.slice(-2);
  const diff = lastTwo.length === 2 ? diffRuns(lastTwo[0], lastTwo[1]) : null;

  return (
    <Page title="Verify references" subtitle="Every reference checked against the index — five honest states">
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <FromPaper paper={paper} value={draft} set={setDraft} pick="body" what="text" whatAr="النص" />
        <textarea className="input min-h-[140px]" value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Paste your draft text (for the citation audit)…" />
        <FromPaper paper={paper} value={references} set={setReferences} pick="references" what="reference list" whatAr="قائمة المراجع" />
        <textarea className="input min-h-[140px]" value={references}
          onChange={(e) => setReferences(e.target.value)}
          placeholder={'Paste your reference list, one per line:\n1. Smith J. Zinc for diarrhoea. Lancet. 2020;395:100-110. doi:10.1016/…'} />
        <button className="btn-primary w-full" disabled={busy || !references.trim()} onClick={runChecks}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <BadgeCheck size={18} />}
          {progress || 'Verify + audit'}
        </button>
        <p className="muted text-[13px] leading-relaxed">
          Coverage: references checked against Crossref (DOI first, then bibliographic search).
          Not searched: Google Scholar (no API), publisher sites, print-only sources.
          A reference with no index record is often a report or book chapter — that is
          reported neutrally, not as an error. <Link to="/limits" className="font-bold text-brand-700">What this cannot see</Link>
        </p>
      </section>

      {audit && (
        <section className="card space-y-2">
          <h3 className="font-extrabold">Citation audit</h3>
          <p className="muted text-sm">{audit.citationGroups} citation groups · {audit.entries} list entries · deterministic, offline</p>
          {audit.findings.length === 0
            ? <p className="font-semibold text-green-700">✓ No defects: every citation listed, every entry cited, numbering in order.</p>
            : audit.findings.map((finding) => (
              <p key={finding.detail} className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                {finding.detail}
              </p>
            ))}
        </section>
      )}

      {results && (
        <section className="space-y-3">
          <div className="card flex flex-wrap gap-1.5">
            {Object.entries(results.counts).map(([state, count]) => (
              <span key={state} className={`chip ${STATE_UI[state][1]}`}>
                {STATE_UI[state][0]}: {count}
              </span>
            ))}
          </div>
          {results.results.map((result) => (
            <article key={result.number} className="card space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold leading-relaxed">{result.number}. {result.raw}</p>
                <span className={`chip shrink-0 ${STATE_UI[result.state][1]}`}>{STATE_UI[result.state][0]}</span>
              </div>
              {result.state === 'no-index-record' && (
                <p className="muted text-[13px]">
                  No index record. If this is a report, strategy document or book chapter,
                  that is expected — check it against the copy you hold.
                </p>
              )}
              {result.state === 'could-not-check' && (
                <p className="muted text-[13px]">The index could not be reached ({result.error}). This is not a pass — retry when connected.</p>
              )}
              {result.fields?.filter((f) => f.result !== 'not-in-draft').map((field) => (
                <p key={field.name} className="text-[13px] font-semibold">
                  {field.result === 'match' ? '✓' : field.result === 'differ' ? '✗' : '◐'} {field.name}:
                  {' '}draft “{field.draft}” · index “{field.index}”
                  {field.result === 'differ' && ' — decide which is right; nothing is auto-applied.'}
                </p>
              ))}
              <p className="muted text-[12px]">
                Index: {result.index} · checked {new Date(result.checkedAt).toLocaleString()}
                {result.record?.title ? ` · Record: ${result.record.title}` : ''}
              </p>
            </article>
          ))}
        </section>
      )}

      {results && (
        <section className="card space-y-2">
          <h3 className="flex items-center gap-1 font-extrabold">Cleaned reference list<Info title="Cleaned reference list">Verified records reformatted from the index; unverified entries kept as typed
            and marked. Review before use — nothing was silently changed.</Info></h3>
          <CopyButton label="Copy cleaned list" text={results.results.map((r) => (
            r.record?.title
              ? `${r.number}. ${r.record.title}. ${r.record.journal || ''} ${r.record.year || ''}.${r.record.doi ? ` doi:${r.record.doi}` : ''}`
              : `${r.number}. [UNVERIFIED] ${r.raw}`
          )).join('\n')} />
        </section>
      )}

      <section className="card space-y-3">
        <h3 className="flex items-center gap-1 font-extrabold">How was this paper cited?<Info title="How was this paper cited?">Sentences in later papers that cite it, with citation intent
          (Semantic Scholar, shown with attribution; not resold).</Info></h3>
        <div className="flex gap-2">
          <input className="input flex-1" value={citedDoi} placeholder="DOI, e.g. 10.1136/bmj.332.7553.1352"
            onChange={(e) => setCitedDoi(e.target.value)} />
          <button className="btn-primary shrink-0 px-4" disabled={citedBusy || !citedDoi.trim()}
            onClick={async () => {
              setCitedBusy(true); setError('');
              try { setCitedRows(await citationContexts(citedDoi.trim())); }
              catch (e) { setError(e.message); }
              setCitedBusy(false);
            }}>
            {citedBusy ? <Loader2 size={17} className="animate-spin" /> : 'Check'}
          </button>
        </div>
        {citedRows && (
          <div className="space-y-2">
            <p className="eyebrow">{citedRows.length} citing sentences</p>
            {citedRows.slice(0, 30).map((row, i) => (
              <p key={i} className="rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
                “{row.context}”
                <span className="muted block text-[12px] font-bold">
                  {row.citingTitle}{row.year ? ` (${row.year})` : ''}
                  {row.intents.length ? ` · intent: ${row.intents.join(', ')}` : ''}
                </span>
              </p>
            ))}
            {!citedRows.length && <p className="muted text-sm font-semibold">No citing sentences found in Semantic Scholar.</p>}
          </div>
        )}
      </section>

      {runs.length > 0 && (
        <section className="card space-y-2">
          <h3 className="font-extrabold">Check runs (append-only)</h3>
          {[...runs].reverse().slice(0, 5).map((run) => (
            <p key={run.id} className="text-sm font-semibold">
              {new Date(run.at).toLocaleString()} — {run.findings.length} open finding(s)
            </p>
          ))}
          {diff && (
            <div className="rounded-2xl bg-slate-50 p-3 text-sm">
              <p className="font-extrabold">Since last run</p>
              <p>🆕 New: {diff.newFindings.length} · ✅ Fixed: {diff.fixed.length} · ⏳ Still open: {diff.stillOpen.length}</p>
              {diff.fixed.map((f) => <p key={f.key} className="text-green-700">Fixed: {f.label}</p>)}
              {diff.newFindings.map((f) => <p key={f.key} className="text-amber-700">New: {f.label}</p>)}
            </div>
          )}
        </section>
      )}
    </Page>
  );
}
