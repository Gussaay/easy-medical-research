import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck, Check, CircleHelp, FilePenLine, Loader2, RotateCcw, Sparkles, TriangleAlert,
} from 'lucide-react';
import { ChangePreview } from './FixKit.jsx';
import { ErrorNote } from './ui.jsx';
import { applyFix, changeCount, docText, newDoc, previewFix } from '../lib/tracked.js';
import { ensureDoc, saveDoc, useDoc } from '../lib/manudoc.js';
import { buildPlan, fixFor, planSummaryLine } from '../lib/fixengine.js';
import { splitSections } from '../lib/manuscript.js';
import { fixScope, fixStillApplies, textKey } from '../lib/fixscope.js';
import { verifyReferenceList } from '../lib/verifier.js';

/**
 * Every finding the checks raised, each with the action that fixes it.
 *
 * Nothing here edits the paper silently. A change that rewrites the paper's
 * own words is shown first; a statement the journal requires asks for the fact
 * only the author has; a finding the app cannot fix says so and says why.
 *
 * Opened from a project (projectId given), each fix goes into the project's
 * own document as a tracked change, so the editor shows it in place and the
 * author accepts or rejects it there. A fix whose paragraph the author has
 * edited since the scan is refused rather than written over, and the panel
 * says which paragraph changed. Without a project the panel works on its own
 * copy of the text and hands the result back with "Use this version".
 */
export default function AutoFixPanel({ text, onUseText, projectId = null, manuscriptName = '', L, thesis = false, title = 'Fix what the checks found' }) {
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
  // The project's own document, when this panel was opened from a project:
  // every fix then lands there as a tracked change the editor can undo.
  const liveDoc = useDoc(projectId);
  // A project with a paper but no editable copy yet: make the copy once, from
  // the paper's own text, so the fixes land in the document rather than beside it.
  useEffect(() => {
    if (projectId && !liveDoc) { try { ensureDoc(projectId, manuscriptName); } catch { /* the copy mode below still works */ } }
  }, [projectId, liveDoc, manuscriptName]);
  // The paper was changed in the box above: the findings made from the old text
  // no longer belong to it, so they go, with everything computed from them.
  useEffect(() => {
    setBase(String(text || ''));
    setHistory([]);
    setShown(null);
    setRefResults([]);
    setRefNote('');
    setNote('');
    setError('');
  }, [text]);

  // Which text these findings belong to. The list is made from the text this
  // panel was opened with, and from nothing else: a list made from the project's
  // document is never applied to whatever sits in the box, and a list made from
  // the box is never written into the document. When the document and the box
  // hold the same text, the fixes go into the document as tracked changes.
  const docTextNow = liveDoc ? docText(liveDoc) : '';
  const scope = fixScope({ projectId, editorText: base, documentText: liveDoc ? docTextNow : null });
  const belongsToDoc = scope.belongsToDoc;
  const docDiffers = scope.docDiffers;
  const docMode = belongsToDoc;
  const source = base;
  const plan = useMemo(() => buildPlan(base, { refResults, expansions, thesis }), [base, refResults, expansions, thesis]);
  const doc = useMemo(() => (belongsToDoc ? liveDoc : newDoc(base)), [belongsToDoc, liveDoc, base]);
  const original = String(text || '');
  const dirty = base !== original;
  const sourceKey = textKey(base);

  // A fix is only made when the text it was computed from is still the text in
  // the editor, and when the words it would replace are still there. Anything
  // else is refused and said out loud.
  const stillTheSameText = () => {
    const check = fixStillApplies({ editorText: String(text || ''), listSource: base });
    if (!check.ok) throw new Error(check.reason);
  };
  const belongsHere = (item) => {
    const check = fixStillApplies({ editorText: base, listSource: base, item });
    if (!check.ok) throw new Error(check.reason);
  };

  // A fix whose paragraph has changed since the scan is refused, never written
  // over the author's own edit.
  const refusal = (e) => (/not found/i.test(e?.message || '')
    ? 'That paragraph has changed since the scan was made, so this fix was refused. Run the scan again and the fix will match your wording.'
    : (e?.message || String(e)));

  const apply = (item) => {
    setError('');
    setNote('');
    try {
      stillTheSameText();
      belongsHere(item);
      const fix = fixFor({ ...item, text: drafts[item.id] ?? item.text }, { text: source });
      if (!fix) throw new Error('There is nothing to change for this finding.');
      const out = applyFix(doc, fix);
      setShown(null);
      if (docMode) {
        saveDoc(projectId, out.doc, { label: item.title, by: 'Easy Research' });
        setNote(`Added to your document as a tracked change${out.where ? ` (${out.where})` : ''}. Accept or reject it in the editor.`);
      } else {
        setHistory((h) => [...h, base]);
        setBase(docText(out.doc));
        setNote(`Done: ${item.title}. ${out.where ? `In ${out.where}.` : ''} The change is in the copy below, not in your manuscript until you use it.`);
      }
    } catch (e) {
      setError(refusal(e));
    }
  };

  const applyAll = () => {
    setError('');
    try { stillTheSameText(); } catch (e) { setError(refusal(e)); return; }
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
    const tail = failed.length ? ` ${failed.length} could not be placed: ${failed.slice(0, 3).join('; ')}.` : '';
    if (docMode) {
      saveDoc(projectId, d, { label: `${count} fixes from the readiness scan`, by: 'Easy Research' });
      setNote(`Added ${count} change${count === 1 ? '' : 's'} to your document as tracked changes. Accept or reject each one in the editor.${tail}`);
    } else {
      setHistory((h) => [...h, base]);
      setBase(docText(d));
      setNote(`Applied ${count} change${count === 1 ? '' : 's'}.${tail}`);
    }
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
      stillTheSameText();
      belongsHere(item);
      const fix = fixFor({ ...item, text: drafts[item.id] ?? item.text }, { text: base });
      if (!fix) { setShown({ item, changes: [], where: '' }); return; }
      const p = previewFix(doc, fix);
      // Which text the preview is about: the document only when the fix will go
      // into it; otherwise the copy of the box text the fix stays in.
      setShown({ item, ...p, where: docMode ? p.where : 'copy of the text in the box' });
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

      {/* Which text these findings belong to, said on the panel itself. */}
      <p className="muted text-[12.5px] leading-5">
        {docMode
          ? `These findings are for this project's document: ${scope.words.toLocaleString()} words (${sourceKey}).`
          : `These findings are for the text in the box: ${scope.words.toLocaleString()} words (${sourceKey}).`}
      </p>
      {docDiffers && (
        <p className="rounded-[12px] bg-amber-50 p-2.5 text-[12.5px] font-semibold leading-5 text-amber-900 dark:bg-amber-900/10 dark:text-amber-200">
          The box and this project's document hold different texts: {scope.words.toLocaleString()} words in the box,{' '}
          {scope.documentWords.toLocaleString()} in the document. These findings belong to the box, so nothing here is
          written into your document. Clear the box to work on the document itself.
        </p>
      )}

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
        {!docMode && history.length > 0 && (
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

      {docMode && (
        <div className="rounded-[14px] border border-brand-200 bg-brand-50 p-3">
          <p className="text-[13px] font-semibold text-brand-900">
            {changeCount(liveDoc) > 0
              ? `${changeCount(liveDoc)} tracked change${changeCount(liveDoc) === 1 ? '' : 's'} now in your document. Open the editor to accept or reject them: nothing is final until you do.`
              : 'Fixes you accept go into your document as tracked changes, which the editor shows in place.'}
          </p>
        </div>
      )}

      {!docMode && dirty && (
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
