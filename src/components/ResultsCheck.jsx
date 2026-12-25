import { Suspense, lazy, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, CheckCircle2, FilePenLine, GitCompare, Loader2, Plus, Sparkles } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { useStore, getStore } from '../lib/store.js';
import { projectForPath } from '../lib/projects.js';
import { getDoc, saveDoc, textKey } from '../lib/manudoc.js';
import { applyFix, docText, findSection, sectionEnd } from '../lib/tracked.js';
import { runAll } from '../lib/analysisplus.js';
import { guessOutcome } from '../lib/analysissuggest.js';
import { guardContext, guardItem, plainHyphens, putsBlankIn } from '../lib/suggestguard.js';
import { compareResults, crossPercents, dataFacts, enhancePrompt, pValueFlags, runSuggestion, sentenceFor, significanceCorrections } from '../lib/resultscheck.js';
import { ask, hasKey } from '../lib/ai.js';
import { AiUseNote } from './AiLocked.jsx';
import { parseJsonReply } from '../lib/fixes.js';

const ManuscriptEditor = lazy(() => import('./ManuscriptEditor.jsx'));
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * The thesis's results chapter next to the app's own analysis of the data:
 * what matches, what differs, what is left out, which [placeholders] still
 * wait for a number. Every suggestion goes into the document as a tracked
 * change, to accept or reject there.
 */
export default function ResultsCheck({ dataset, plan }) {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const [manuscripts] = useStore('manuscripts', []);
  const [settings] = useStore('settings', {});
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const withPaper = (projects || []).filter((p) => (manuscripts || []).some((m) => m.id === p.id && m.doc) || getStore(textKey(p.id), ''));
  const here = projectForPath(pathname, search)?.project;
  const [pickedId, setPickedId] = useState('');
  const project = withPaper.find((p) => p.id === pickedId) || (here && withPaper.find((p) => p.id === here.id)) || withPaper[0] || null;
  const stored = project && (manuscripts || []).find((m) => m.id === project.id)?.doc;
  const doc = useMemo(() => (project ? stored || getDoc(project.id, project.manuscript?.name) : null), [project, stored]);

  const results = useMemo(() => {
    if (!doc) return '';
    const start = findSection(doc, 'results');
    if (start < 0) return '';
    const end = sectionEnd(doc, 'results');
    return doc.paras.slice(start + 1, end + 1).map((p) => p.t ?? p.o).filter(Boolean).join('\n');
  }, [doc]);
  const facts = useMemo(() => dataFacts(dataset.fields, dataset.records), [dataset]);
  const crossPcts = useMemo(() => crossPercents(dataset.fields, dataset.records), [dataset]);
  const cmp = useMemo(() => compareResults(results, facts, crossPcts), [results, facts, crossPcts]);
  // p values in the chapter that are a chi-square p where the Analysis page reports an exact test.
  const pflags = useMemo(() => pValueFlags(results, dataset.fields, dataset.records, plan), [results, dataset, plan]);
  // Results that stop being significant once corrected, as the analysis cards say.
  const text = useMemo(() => (doc ? docText(doc) : ''), [doc]);
  const [outcomes] = useStore('analysisOutcome', {});
  const corrections = useMemo(() => {
    const outcome = (outcomes || {})[dataset.id] || guessOutcome(dataset, text);
    if (!outcome) return [];
    try { return significanceCorrections(runAll(dataset, outcome).rows, pflags, dataset, outcome); } catch { return []; }
  }, [dataset, text, outcomes, pflags]);
  const correctionOf = (f) => corrections.find((c) => c.vars.some((v) => (f.vars || []).includes(v)));
  const tests = useMemo(() => {
    const flagged = pflags.map((f) => `${f.step}: ${f.line}${correctionOf(f) ? ` ${correctionOf(f).sentence}` : ''}`);
    const rest = plan.filter((s) => s.run && ['compare', 'categorical', 'correlation'].includes(s.run.test)).slice(0, 8)
      .map((s) => { const line = runSuggestion(dataset.fields, dataset.records, s.run); return line ? `${s.step}: ${line}` : ''; }).filter(Boolean);
    return [...new Set([...flagged, ...rest])].slice(0, 10);
  }, [plan, dataset, pflags, corrections]);

  const [added, setAdded] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState(null);
  const [on, setOn] = useState(new Set());
  const [msg, setMsg] = useState('');
  const [editor, setEditor] = useState(false);
  const [focus, setFocus] = useState('');

  if (!project) {
    return <p className="muted text-sm leading-relaxed">Upload your thesis or paper in a project (Check my manuscript) to compare its results chapter with this analysis.</p>;
  }

  const put = (fix) => {
    const current = getDoc(project.id, project.manuscript?.name);
    const out = applyFix(current, { by: 'Easy Research', ...fix });
    saveDoc(project.id, out.doc);
    setFocus(out.id);
    return out;
  };
  const addSentence = (fact) => {
    setError('');
    try { put({ kind: 'append', section: 'results', text: sentenceFor(fact), why: `Analysis: ${fact.label}` }); setAdded((a) => ({ ...a, [fact.name]: true })); } catch (e) { setError(e.message || String(e)); }
  };

  const suggest = async () => {
    setBusy(true); setError(''); setAi(null); setMsg('');
    try {
      const json = parseJsonReply(await ask(enhancePrompt(results, facts, tests)));
      const flat = squash(results);
      const rules = { own: guardContext(text, doc).own, corrections, passage: results };
      const edits = (json?.fixes || []).map((f) => ({ find: squash(f.find), text: squash(f.replace), why: squash(f.why) }))
        .filter((f) => f.find.length > 8 && f.text && f.text !== f.find && flat.includes(f.find))
        .map((f) => guardItem({ ...f, kind: 'replace', replace: plainHyphens(f.text) }, rules)).filter(Boolean)
        .map((f) => ({ ...f, text: f.replace }));
      const adds = (json?.add || []).map((a) => ({ kind: 'append', section: 'results', text: squash(a.text), why: squash(a.why) })).filter((a) => a.text.length > 10).slice(0, 4)
        .map((a) => ({ ...guardItem({ ...a, kind: 'add' }, { ...rules, passage: '' }), kind: 'append' })).filter((a) => a.text);
      const all = [...edits, ...adds];
      setAi(all);
      setOn(new Set(all.map((f, i) => (f.ifTrue || putsBlankIn(f.text, f.find) ? -1 : i)).filter((i) => i >= 0)));
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const putChosen = () => {
    let ok = 0; let failed = 0;
    ai.forEach((f, i) => {
      if (!on.has(i) || putsBlankIn(f.text, f.find)) return;
      try { put({ ...f, why: `Analysis check: ${f.why || 'updated from the data'}`.slice(0, 140) }); ok += 1; } catch { failed += 1; }
    });
    setMsg(failed ? `Added ${ok} as tracked changes. ${failed} no longer matched the text.` : `Added ${ok} as tracked changes.`);
    setAi(null);
  };

  const differs = cmp.rows.filter((r) => r.status === 'differs');
  const missing = cmp.rows.filter((r) => r.status === 'missing');
  const matches = cmp.rows.filter((r) => r.status === 'matches');

  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <GitCompare size={20} className="text-brand-700" /> Compare with my results
      </h2>
      {withPaper.length > 1 && (
        <select className="input" value={project.id} onChange={(e) => setPickedId(e.target.value)}>
          {withPaper.map((p) => <option key={p.id} value={p.id}>{p.name || p.title || 'Project'}</option>)}
        </select>
      )}
      {!results ? (
        <p className="text-sm leading-relaxed">I couldn't find a Results heading in {project.name || 'your document'}. Open Your document and check that the chapter starts with a heading such as "Chapter (4) Results".</p>
      ) : !facts.length ? (
        <p className="text-sm leading-relaxed">This dataset has no values to compare yet. Import the data file again on the Data page.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <p className="rounded-2xl bg-green-50 p-2.5 text-green-800"><span className="block text-xl font-extrabold">{matches.length + pflags.length}</span><span className="text-xs">match the data</span></p>
            <p className="rounded-2xl bg-amber-50 p-2.5 text-amber-800"><span className="block text-xl font-extrabold">{differs.length}</span><span className="text-xs">differ</span></p>
            <p className="rounded-2xl bg-slate-100 p-2.5 text-slate-700"><span className="block text-xl font-extrabold">{missing.length}</span><span className="text-xs">not reported</span></p>
          </div>

          {pflags.length > 0 && (
            <div className="space-y-2">
              <p className="eyebrow">A better test for this table</p>
              {pflags.map((f, i) => (
                <div key={i} className="rounded-2xl bg-sky-50 p-3 text-sm leading-relaxed text-sky-900" data-testid="better-test">
                  <p className="font-semibold">{f.step}: chi-square gives p = {f.written}, as you wrote.</p>
                  <p className="mt-1">With expected counts below 5, {f.test} fits better: p = {f.p < 0.001 ? '< 0.001' : f.p.toFixed(3)}. Both numbers are correct for this table; report the {f.test} p and you can keep the chi-square p beside it.</p>
                  <p className="mt-1"><span className="font-semibold">Your results:</span> {f.sentence}</p>
                  <p className="mt-1"><span className="font-semibold">The data:</span> {f.line}</p>
                  <p className="mt-1" data-testid="conclusion">{correctionOf(f)
                    ? <span className="font-semibold">The conclusion changes. {correctionOf(f).sentence} Report the corrected result, and do not call this one significant.</span>
                    : f.changes
                    ? (f.p < 0.05
                      ? `With ${f.test} the result is significant at 0.05, so the sentence needs rewording.`
                      : `With ${f.test} the result is not significant at 0.05, so the sentence needs rewording.`)
                    : 'Both tests are on the same side of 0.05, so the conclusion stays the same.'}</p>
                </div>
              ))}
            </div>
          )}

          {differs.length > 0 && (
            <div className="space-y-2">
              <p className="eyebrow">Figures that differ from the data</p>
              {differs.map((r) => (
                <div key={r.fact.name} className="rounded-2xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                  <p className="font-semibold">{r.fact.label}</p>
                  <p className="mt-1"><span className="font-semibold">Your results:</span> {r.sentence}</p>
                  <p className="mt-1"><span className="font-semibold">The data:</span> {r.fact.line}</p>
                </div>
              ))}
            </div>
          )}

          {missing.length > 0 && (
            <div className="space-y-2">
              <p className="eyebrow">In the data, not in your results</p>
              {missing.map((r) => (
                <div key={r.fact.name} className="flex items-start gap-2 rounded-2xl bg-slate-50 p-3 text-sm leading-relaxed">
                  <p className="min-w-0 flex-1">{r.fact.line}</p>
                  {added[r.fact.name]
                    ? <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 size={15} /> Added</span>
                    : <button type="button" onClick={() => addSentence(r.fact)} className="btn-soft shrink-0 !min-h-[36px] px-3 text-xs"><Plus size={14} /> Add to results</button>}
                </div>
              ))}
            </div>
          )}

          {cmp.placeholders.length > 0 && (
            <div className="space-y-1.5">
              <p className="eyebrow">Still waiting for a number</p>
              {cmp.placeholders.slice(0, 8).map((s, i) => <p key={i} className="rounded-2xl bg-red-50 p-3 text-sm leading-relaxed text-red-800">{s}</p>)}
            </div>
          )}

          {cmp.unmatched.length > 0 && (
            <details className="rounded-2xl bg-slate-50 p-3 text-sm">
              <summary className="cursor-pointer font-semibold">{cmp.unmatched.length} percentages in your results have no match in this dataset</summary>
              <p className="muted mt-1 text-xs">They may come from another table or another dataset; check each one.</p>
              <ul className="mt-2 space-y-1.5">{cmp.unmatched.map((u, i) => <li key={i}><span className="font-semibold">{u.value}</span> · {u.sentence}</li>)}</ul>
            </details>
          )}

          {matches.length > 0 && (
            <details className="rounded-2xl bg-green-50 p-3 text-sm text-green-900">
              <summary className="cursor-pointer font-semibold">{matches.length} variables match the data</summary>
              <ul className="mt-2 space-y-1">{matches.map((r) => <li key={r.fact.name}><Check size={13} className="me-1 inline" />{r.fact.line}</li>)}</ul>
            </details>
          )}

          <div className="space-y-2 border-t border-line pt-3">
            <p className="font-semibold">Suggest improvements</p>
            <p className="muted text-xs leading-relaxed">Corrects figures that differ, fills [placeholders] the data can answer, adds missing results, using only the numbers above. Each edit goes in as a tracked change.</p>
            {hasKey() && <AiUseNote acceptFirst />}
            {hasKey() ? (
              <button type="button" className="btn-primary w-full" disabled={busy} onClick={suggest}>
                {busy ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />} Suggest improvements
              </button>
            ) : <p className="text-sm">Add a Gemini or Groq key in Settings to get suggested edits. You can still add the missing results above.</p>}
            {ai && (ai.length ? (
              <>
                <ol className="space-y-2">
                  {ai.map((f, i) => (
                    <li key={i} className="rounded-[12px] border border-line p-2.5 text-[13px] leading-5">
                      <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={on.has(i)} disabled={putsBlankIn(f.text, f.find)} onChange={() => setOn((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                        <span className="min-w-0 flex-1 space-y-1" dir="auto">
                          {f.kind === 'replace' && <span className="block text-red-700 line-through decoration-red-300">{f.find}</span>}
                          <span className="block text-emerald-800">{f.kind === 'append' ? <span className="font-semibold">New: </span> : null}{f.text}</span>
                          {f.why && <span className="muted block text-[12px]">{f.why}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ol>
                <button type="button" disabled={!on.size} onClick={putChosen} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
                  <FilePenLine size={14} /> Put {on.size} into my document
                </button>
              </>
            ) : <p className="text-sm">No changes needed: the results already agree with the data.</p>)}
            {msg && <p className="text-sm font-semibold text-emerald-700">{msg}</p>}
            <ErrorNote error={error} />
            {(msg || Object.keys(added).length > 0) && (
              <button type="button" className="btn-soft w-full" onClick={() => setEditor(true)}><FilePenLine size={16} /> Open Your document</button>
            )}
          </div>
        </>
      )}
      {editor && (
        <Suspense fallback={null}>
          <ManuscriptEditor open={editor} onClose={() => setEditor(false)} project={project} focusId={focus} L={L} />
        </Suspense>
      )}
    </section>
  );
}
