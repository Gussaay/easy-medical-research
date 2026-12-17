import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck, Check, CircleHelp, FilePenLine, Loader2, RotateCcw, Sparkles, TriangleAlert,
} from 'lucide-react';
import { ChangePreview } from './FixKit.jsx';
import { ErrorNote } from './ui.jsx';
import { applyFix, docText, newDoc, previewFix } from '../lib/tracked.js';
import { buildPlan, fixFor, planSummaryLine } from '../lib/fixengine.js';
import { splitSections } from '../lib/manuscript.js';
import { verifyReferenceList } from '../lib/verifier.js';

/**
 * Every finding the checks raised, each with the action that fixes it.
 *
 * Nothing here edits the manuscript on its own. The panel keeps its own copy
 * of the text, shows exactly which words a change touches, and applies it only
 * when the author taps: a change that rewrites the paper's own words is shown
 * first, a statement the journal requires asks for the fact only the author
 * has, and a finding the app cannot fix says so and says why. "Use this
 * version" hands the result back; until then the manuscript is untouched.
 */
export default function AutoFixPanel({ text, onUseText, L, thesis = false, title = 'Fix what the checks found' }) {
  const [base, setBase] = useState(() => String(text || ''));
  const [history, setHistory] = useState([]);
  const [expansions, setExpansions] = useState({});
  const [drafts, setDrafts] = useState({});
  const [confirmed, setConfirmed] = useState({});
  const [shown, setShown] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [refResults, setRefResults] = useState([]);
  const [refBusy, setRefBusy] = useState(false);
  const [refNote, setRefNote] = useState('');
  // The paper was changed in the box above: start again from what it says now.
  useEffect(() => {
    setBase(String(text || ''));
    setHistory([]);
  }, [text]);

  const plan = useMemo(() => buildPlan(base, { refResults, expansions, thesis }), [base, refResults, expansions, thesis]);
  const doc = useMemo(() => newDoc(base), [base]);
  const original = String(text || '');
  const dirty = base !== original;

  const apply = (item) => {
    setError('');
    setNote('');
    try {
      const fix = fixFor({ ...item, text: drafts[item.id] ?? item.text }, { text: base });
      if (!fix) throw new Error('There is nothing to change for this finding.');
      const out = applyFix(doc, fix);
      const next = docText(out.doc);
      setHistory((h) => [...h, base]);
      setBase(next);
      setShown(null);
      setNote(`Done: ${item.title}. ${out.where ? `In ${out.where}.` : ''} The change is in the copy below, not in your manuscript until you use it.`);
    } catch (e) {
      setError(e.message || String(e));
    }
  };

  const applyAll = () => {
    setError('');
    let d = doc;
    let count = 0;
    const failed = [];
    for (const item of plan.changes) {
      if (item.confirm?.length && !item.confirm.every((c, i) => confirmed[`${item.id}:${i}`])) continue;
      const fix = fixFor({ ...item, text: drafts[item.id] ?? item.text }, { text: docText(d) });
      if (!fix) continue;
      try { d = applyFix(d, fix).doc; count += 1; } catch { failed.push(item.title); }
    }
    if (!count) {
      setError(plan.changes.some((i) => i.confirm?.length)
        ? 'The statements and keywords need you to tick what you are confirming first.'
        : 'Nothing could be applied.');
      return;
    }
    setHistory((h) => [...h, base]);
    setBase(docText(d));
    setNote(`Applied ${count} change${count === 1 ? '' : 's'}.${failed.length ? ` ${failed.length} could not be placed: ${failed.slice(0, 3).join('; ')}.` : ''}`);
  };

  const undo = () => {
    setError('');
    setNote('');
    setHistory((h) => {
      if (!h.length) return h;
      setBase(h[h.length - 1]);
      return h.slice(0, -1);
    });
  };

  const checkReferences = async () => {
    const refs = splitSections(base).references || '';
    if (refs.trim().length < 40) { setRefNote('No reference list was found in the text.'); return; }
    setRefBusy(true);
    setRefNote('');
    setError('');
    try {
      const { results, counts } = await verifyReferenceList(refs, (i, n) => setRefNote(`Checking reference ${i} of ${n}…`));
      setRefResults(results);
      const differing = counts.mismatch || 0;
      const missing = (counts['no-index-record'] || 0) + (counts['could-not-check'] || 0);
      setRefNote(`Checked ${results.length} references: ${differing} differ from the index record, ${missing} could not be verified.`);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setRefBusy(false);
    }
  };

  const preview = (item) => {
    setError('');
    try {
      const fix = fixFor({ ...item, text: drafts[item.id] ?? item.text }, { text: base });
      if (!fix) { setShown({ item, changes: [], where: '' }); return; }
      const p = previewFix(doc, fix);
      setShown({ item, ...p });
    } catch (e) {
      setError(e.message || String(e));
    }
  };

  const allConfirmed = (item) => !item.confirm?.length || item.confirm.every((c, i) => confirmed[`${item.id}:${i}`]);

  if (!String(text || '').trim()) {
    return (
      <section className="card">
        <h3 className="font-extrabold">{title}</h3>
        <p className="muted mt-1 text-[13px]">Paste your manuscript above and the checks here will offer the fixes for what they find.</p>
      </section>
    );
  }

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-extrabold">{title}</h3>
          <p className="muted mt-1 text-[13px] leading-5">{planSummaryLine(plan)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip bg-emerald-50 text-emerald-800">{plan.changes.length} the app can fix</span>
          {plan.manual.length > 0 && <span className="chip bg-amber-50 text-amber-800">{plan.manual.length} need you</span>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {plan.changes.length > 0 && (
          <button type="button" onClick={applyAll} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
            <Sparkles size={15} aria-hidden="true" /> Apply all {plan.changes.length} changes
          </button>
        )}
        <button type="button" onClick={checkReferences} disabled={refBusy} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
          {refBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <BadgeCheck size={14} aria-hidden="true" />}
          {refBusy ? 'Checking references…' : refResults.length ? 'Check the references again' : 'Check my references'}
        </button>
        {history.length > 0 && (
          <button type="button" onClick={undo} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
            <RotateCcw size={14} aria-hidden="true" /> Undo the last change
          </button>
        )}
      </div>
      {refNote && <p className="text-[13px] font-semibold text-brand-900">{refNote}</p>}
      {note && <p className="text-[13px] font-semibold text-emerald-700">{note}</p>}
      <ErrorNote error={error} />

      {plan.changes.length === 0 && plan.manual.length === 0 && (
        <p className="rounded-2xl bg-emerald-50 p-3 text-[13px] font-semibold text-emerald-800">
          Nothing is left to fix in what the app can check: every finding it raised has been dealt with.
        </p>
      )}

      {plan.changes.length > 0 && (
        <ol className="space-y-2.5">
          {plan.changes.map((item) => (
            <li key={item.id} className="rounded-[14px] border border-line p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-[14px] font-bold">{item.title}</p>
                <span className="chip bg-slate-100 text-slate-600">{item.area}</span>
              </div>
              {item.detail && <p className="muted mt-1 text-[13px] leading-5">{item.detail}</p>}

              {(item.kind === 'statement' || item.kind === 'keywords') && (
                <div className="mt-2 space-y-2">
                  <textarea
                    className="input min-h-[92px] w-full text-[13px] leading-5"
                    value={drafts[item.id] ?? item.text}
                    onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                    dir="auto"
                    aria-label={item.title}
                  />
                  {item.options?.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.options.map(([label, body]) => (
                        <button key={label} type="button" onClick={() => setDrafts((d) => ({ ...d, [item.id]: body }))}
                          className="min-h-[32px] rounded-full border border-line px-3 text-[12px]">
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  {item.confirm?.length > 0 && (
                    <div className="rounded-[10px] bg-amber-50 p-2.5 dark:bg-amber-900/10">
                      <p className="text-[12px] font-bold text-amber-900 dark:text-amber-200">Before this can go in, you confirm:</p>
                      {item.confirm.map((c, i) => (
                        <label key={c} className="mt-1 flex items-start gap-2 text-[12.5px] leading-4 text-amber-900 dark:text-amber-200">
                          <input type="checkbox" className="mt-0.5" checked={Boolean(confirmed[`${item.id}:${i}`])}
                            onChange={(e) => setConfirmed((v) => ({ ...v, [`${item.id}:${i}`]: e.target.checked }))} />
                          <span>{c}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => preview(item)} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
                  <FilePenLine size={14} aria-hidden="true" /> Show the change
                </button>
                <button type="button" onClick={() => apply(item)} disabled={!allConfirmed(item)}
                  className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50">
                  <Check size={14} aria-hidden="true" /> Apply
                </button>
                {!allConfirmed(item) && <span className="text-[12px] text-amber-800">Tick what you confirm first</span>}
              </div>

              {shown?.item.id === item.id && (
                <div className="mt-2 space-y-2">
                  {shown.changes?.length ? (
                    <ChangePreview changes={shown.changes} where={shown.where} L={L} />
                  ) : (
                    <p className="rounded-[10px] bg-slate-50 p-2 text-[13px]">This one adds text without changing any of your words: the heading and the paragraph go in before the references.</p>
                  )}
                  <button type="button" onClick={() => apply(item)} disabled={!allConfirmed(item)}
                    className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50">
                    <Check size={14} aria-hidden="true" /> Make this change
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {plan.manual.length > 0 && (
        <div className="space-y-2">
          <p className="text-[13px] font-bold">The app will not fix these by itself</p>
          <ul className="space-y-2">
            {plan.manual.map((item) => (
              <li key={item.id} className="rounded-[14px] border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/40 dark:bg-amber-900/10">
                <p className="text-[14px] font-bold">{item.title}</p>
                <p className="muted mt-1 text-[13px] leading-5">{item.detail}</p>
                {item.why && <p className="mt-1 text-[12.5px] leading-4 text-amber-900 dark:text-amber-200">{item.why}</p>}
                {item.ask && (
                  <form
                    className="mt-2 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const value = new FormData(e.currentTarget).get(item.ask.key);
                      if (String(value || '').trim()) setExpansions((x) => ({ ...x, [item.ask.key]: String(value).trim() }));
                      e.currentTarget.reset();
                    }}
                  >
                    <label className="flex-1 text-[12px] font-semibold">
                      {item.ask.label}
                      <input name={item.ask.key} className="input mt-1 w-full" placeholder={item.ask.example} dir="auto" />
                    </label>
                    <button type="submit" className="btn-soft min-h-[36px] px-3 text-[13px]">Use this term</button>
                  </form>
                )}
                {item.status && <p className="mt-1 text-[12px] font-bold text-red-700">{item.status}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {dirty && (
        <div className="sticky bottom-2 rounded-[14px] border border-brand-200 bg-brand-50 p-3">
          <p className="text-[13px] font-semibold text-brand-900">
            The fixed copy is ready. Your manuscript has not been touched: nothing is saved until you use it.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { onUseText?.(base); setNote('The fixed copy is now in the manuscript box above. Nothing else was changed.'); }}
              className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
              <Check size={15} aria-hidden="true" /> Use this version in my manuscript
            </button>
            <button type="button" onClick={() => { setBase(original); setHistory([]); }} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
              <TriangleAlert size={14} aria-hidden="true" /> Throw the fixed copy away
            </button>
          </div>
        </div>
      )}

      {!plan.manual.length && plan.changes.length > 0 && (
        <p className="muted flex items-start gap-1.5 text-[12px] leading-4">
          <CircleHelp size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          A change is never made silently: each one is shown before it is applied, and it stays in the copy below until you use it.
        </p>
      )}
    </section>
  );
}
