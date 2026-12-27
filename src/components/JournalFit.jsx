import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight, BadgeCheck, BookOpenCheck, CircleDollarSign, Copy as CopyIcon, FileText, Globe2, Loader2, Plus, Ruler, Sparkles,
} from 'lucide-react';
import { CopyButton, ErrorNote, Sheet } from './ui.jsx';
import { useStore, uid } from '../lib/store.js';
import { usePaper, useFill, startWith } from '../lib/paper.js';
import { useCorrections } from '../lib/useOneCheck.js';
import {
  SEEDED_PROFILES, allProfiles, articleTypeOf, copySummaryLine, feeWords, fetchGuidelines, paperFacts,
  prepareForJournal, profileFromGuidelines, rankProfiles, submissionCopy, valueOf,
  localProfile,
} from '../lib/journalProfiles.js';
import { copyLine, dropCopy, saveCopy, useCopies } from '../lib/submissionCopies.js';

const TYPE_IDS = [
  ['research', 'Research article'],
  ['case', 'Case report'],
  ['review', 'Review'],
  ['short', 'Short report'],
  ['letter', 'Letter'],
];

const INDEXES = ['PubMed', 'Scopus', 'Web of Science', 'DOAJ'];

/**
 * Where to publish: the journals the app has a profile for, in the order that
 * fits this paper, with the reason for the order shown; and the journal's own
 * version of the paper when one is chosen. Every fact comes from the journal's
 * guidelines page and says which page and which day.
 */
export default function JournalFit({ asked = null, onAsked = () => {} }) {
  const paper = usePaper();
  const [saved, setSaved] = useState(() => startWith('', paper?.text || ''));
  useFill(paper, saved, setSaved, 'text');
  const [own, setOwn] = useStore('journalProfiles', []);
  const [budget, setBudget] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [wanted, setWanted] = useState([]);
  const [type, setType] = useState('research');
  const [open, setOpen] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [pageText, setPageText] = useState('');
  const [name, setName] = useState('');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [openedCopy, setOpenedCopy] = useState(null);

  const text = String(saved || '').trim();
  const profiles = useMemo(() => allProfiles(own), [own]);
  // "Prepare for this journal" on the regional list opens the same view, with your own reading of its guidelines when you added one.
  const [wants, setWants] = useState(null);
  useEffect(() => {
    if (!asked) return;
    setWants(asked);
    onAsked();
    if (!text) document.querySelector('[data-paper-first]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [asked]);
  useEffect(() => {
    if (!wants || text.length < 200) return;
    setOpen(profiles.find((p) => p.name.toLowerCase() === wants.name.toLowerCase()) || localProfile(wants)); setWants(null);
  }, [wants, text]); // eslint-disable-line react-hooks/exhaustive-deps
  // The title and the study design the project already names, while this is the project's own text.
  const known = useMemo(() => (paper && text === String(paper.text || '').trim() ? { title: paper.title, design: paper.design } : {}), [paper, text]);
  const facts = useMemo(() => (text ? paperFacts(text, known) : null), [text, known]);
  const ranked = useMemo(() => (facts
    ? rankProfiles(profiles, facts, {
      budget: budget.trim() ? Number(budget) : null,
      freeOnly,
      wantIndexing: wanted,
      articleType: type,
    })
    : []), [profiles, facts, budget, freeOnly, wanted, type]);

  const projectId = paper?.projectId || null;
  // What the project's data no longer support: the abstract made here never calls it significant.
  const [projects] = useStore('projects', []);
  const project = useMemo(() => (projects || []).find((p) => p.id === projectId) || null, [projects, projectId]);
  const corrections = useCorrections(project, text);
  // The abstract limits the author read on a journal's own page, by journal.
  const [limits, setLimits] = useStore('journalAbstractLimits', {});
  const prepared = useMemo(() => (open && text ? prepareForJournal(text, open, { articleType: type, project: known, corrections, ownLimit: limits?.[open.id] }) : null), [open, text, type, known, corrections, limits]);
  // The copy itself, so the panel states what the copy really changes and how
  // much of the paper it keeps, rather than what the journal's rules would ask
  // of a paper in the abstract.
  const copyResult = useMemo(() => (open && text ? submissionCopy(text, open, { articleType: type, project: known, corrections, ownLimit: limits?.[open.id] }) : null), [open, text, type, known, corrections, limits]);
  const copies = useCopies(projectId);
  const keepCopy = () => {
    if (!open || !copyResult) return;
    const entry = saveCopy(projectId, copyResult);
    setSavedNote(entry
      ? `Saved as a copy for ${entry.journalName}. Your research document was not changed.`
      : 'Open this page from a project to keep the copy with your paper.');
  };

  const readPage = async () => {
    setBusy('read'); setError(''); setDraft(null);
    try {
      const { text: body, via } = await fetchGuidelines(url);
      const p = profileFromGuidelines(body, { url, name });
      setDraft({ ...p, readVia: via, pageText: body });
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };

  const readPasted = () => {
    setError('');
    if (pageText.trim().length < 200) { setError('Paste the text of the guidelines page (a few paragraphs at least).'); return; }
    const p = profileFromGuidelines(pageText, { url: url.trim(), name });
    setDraft({ ...p, readVia: 'the text you pasted', pageText });
  };

  const saveDraft = () => {
    if (!draft) return;
    const profile = { ...draft, id: draft.id || `own-${uid()}`, own: true, checkedOn: new Date().toISOString().slice(0, 10) };
    delete profile.pageText;
    setOwn((list) => [profile, ...(list || []).filter((p) => p.id !== profile.id)]);
    setAddOpen(false);
    setDraft(null);
    setUrl('');
    setPageText('');
    setName('');
  };

  return (
    <>
      {!text && (
        <section className="card space-y-2" data-paper-first>
          <h2 className="font-extrabold">Start from your paper</h2>
          {wants && <p className="rounded-[10px] bg-amber-50 p-2 text-[13px] font-semibold text-amber-900">Paste your paper here first. Then it opens for {wants.name}.</p>}
          <p className="muted text-[13px] leading-5">
            Open this page from a project to use its paper, or paste the manuscript here. The ranking reads the title, abstract,
            keywords, statements and length.
          </p>
          <textarea className="input min-h-[160px]" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="Paste your manuscript…" />
        </section>
      )}

      {text && (
        <>
          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-extrabold">What the ranking is based on</h2>
              <span className="chip bg-slate-100 text-slate-700">{facts.words.toLocaleString()} words</span>
            </div>
            <p className="text-[12.5px] leading-5">
              Measured on {paper?.name ? `“${paper.name}”` : 'the text you pasted'}: <span className="font-semibold">{facts.words.toLocaleString()} words before the references</span>, the same count the editor and the project header show, with an abstract of {facts.abstractWords.toLocaleString()} words.
              {` Main text (every word before the references, except the abstract): ${facts.mainWords.toLocaleString()} words.`}
              {!facts.sectionsComplete && ` The headings for ${facts.sectionsMissing.join(', ')} were not found, so this is the stricter count.`}
              {facts.headings?.methods && facts.headings.methods.toLowerCase() !== 'methods' && ` The heading used for Methods is “${facts.headings.methods}”.`}
              {Boolean(facts.unmatchedHeadings?.length) && ` Headings I could not place, counted in the main text and not guessed into a section: ${facts.unmatchedHeadings.map((h) => `“${h}”`).join(', ')}.`}
              {` Whole document, references included: ${facts.counts.whole.toLocaleString()} words.`}
            </p>
            <div className="flex flex-wrap gap-1.5 text-[12px]">
              <span className="chip bg-slate-100 text-slate-700">Abstract {facts.abstractWords} words</span>
              <span className="chip bg-slate-100 text-slate-700" title="Every word before the references, except the abstract">Main text {facts.mainWords.toLocaleString()} words</span>
              <span className="chip bg-slate-100 text-slate-700">{facts.keywords.length} keywords</span>
              <span className="chip bg-slate-100 text-slate-700">{facts.references} references</span>
              <span className="chip bg-slate-100 text-slate-700">{facts.figures} figures · {facts.tables} tables</span>
              <span className="chip bg-slate-100 text-slate-700">{facts.designName}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-[12px] font-semibold">
                Most you will pay (USD)
                <input className="input mt-1" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))} placeholder="no limit" />
              </label>
              <label className="text-[12px] font-semibold">
                Article type
                <select className="input mt-1" value={type} onChange={(e) => setType(e.target.value)}>
                  {TYPE_IDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => setFreeOnly((v) => !v)}
                className={`min-h-[34px] rounded-full border px-3 text-[12.5px] ${freeOnly ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
                Free to publish only
              </button>
              {INDEXES.map((n) => (
                <button key={n} type="button"
                  onClick={() => setWanted((w) => (w.includes(n) ? w.filter((x) => x !== n) : [...w, n]))}
                  className={`min-h-[34px] rounded-full border px-3 text-[12.5px] ${wanted.includes(n) ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
                  {n}
                </button>
              ))}
            </div>
            <p className="muted text-[12px] leading-4">
              Each profile was read from the journal's own guidelines and shows the day it was checked. Prices and limits change:
              check the linked page before you submit.
            </p>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold">{ranked.length} journals, best fit first</h2>
              <button type="button" onClick={() => setAddOpen(true)} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
                <Plus size={14} aria-hidden="true" /> Add a journal
              </button>
            </div>
            {!ranked.length && (
              <p className="card text-[13px]">No journal in the list matches those filters. Widen the budget or take off an indexing filter.</p>
            )}
            {copies.length > 0 && (
              <section className="card space-y-2">
                <h3 className="font-extrabold">Copies you have kept</h3>
                <p className="muted text-[12.5px] leading-4">Each one is a separate document made for that journal. Your research document is unchanged.</p>
                <ul className="space-y-1.5">
                  {copies.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2">
                      <span className="min-w-0 text-[12.5px]">{copyLine(c)}</span>
                      <span className="flex gap-1.5">
                        <button type="button" onClick={() => setOpenedCopy(c)} className="btn-soft min-h-[32px] px-2.5 text-[12px]">Open</button>
                        <button type="button" onClick={() => dropCopy(c.id)} className="btn-ghost min-h-[32px] px-2 text-[12px]">Remove</button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <ol className="space-y-3">
              {ranked.map((row, i) => (
                <li key={row.profile.id} className="card space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[15px] font-extrabold leading-5">
                        {i === 0 && <span className="me-1 rounded bg-brand-100 px-1.5 py-0.5 text-[11px] font-bold text-brand-800">Best fit</span>}
                        {row.profile.name}
                      </p>
                      <p className="muted text-[12px]">{row.profile.publisher}</p>
                    </div>
                    <span className={`chip ${row.score >= 70 ? 'bg-emerald-50 text-emerald-800' : row.score >= 50 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                      Fit {row.score}/100
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[12px]">
                    <span className={`chip whitespace-normal ${row.apc === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                      <CircleDollarSign size={12} className="me-1" aria-hidden="true" />{feeWords(row.profile.apc)}
                    </span>
                    {row.indexed.map((n) => <span key={n} className="chip bg-brand-50 text-brand-900">{n}</span>)}
                    {row.profile.referenceStyle && <span className="chip bg-slate-100 text-slate-700">{{ apa: 'APA', ama: 'AMA', 'any-consistent': 'Any consistent style', 'oxford-scimed': 'Oxford SCIMED' }[row.profile.referenceStyle.id] || row.profile.referenceStyle.id.replace(/^[a-z]/, (c) => c.toUpperCase())} references</span>}
                  </div>
                  <details className="rounded-[12px] bg-surface-wash/60 p-2.5" open={i === 0}>
                    <summary className="cursor-pointer text-[13px] font-semibold">Why it is here</summary>
                    <ul className="mt-1.5 space-y-1">
                      {row.reasons.slice(0, 6).map((r, k) => (
                        <li key={k} className="text-[12.5px] leading-5">
                          <span className="font-semibold capitalize">{r.kind}</span>: {r.text}
                        </li>
                      ))}
                    </ul>
                  </details>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setOpen(row.profile)} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold">
                      <FileText size={14} aria-hidden="true" /> Prepare for this journal
                    </button>
                    {row.profile.guidelinesUrl && (
                      <a href={row.profile.guidelinesUrl} target="_blank" rel="noreferrer" className="btn-ghost inline-flex min-h-[38px] items-center gap-1 px-2 text-[12.5px]">
                        Author guidelines <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    )}
                    <span className="muted text-[11.5px]">checked {row.profile.checkedOn}</span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}

      <Sheet open={Boolean(open)} onClose={() => { setOpen(null); setSavedNote(''); }} title={open ? `For ${open.name}` : ''} size="full">
        {prepared && (
          <div className="space-y-3">
            <div className="rounded-[12px] border border-brand-200 bg-brand-50 p-3">
              <p className="text-[12.5px] font-semibold text-brand-900">
                {copySummaryLine(copyResult || { journal: open, changes: prepared.changes })}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={keepCopy} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold">
                  <BadgeCheck size={14} aria-hidden="true" /> Keep this copy for {open.short || open.name}
                </button>
                {projectId && <span className="self-center text-[11.5px]">Saved with this paper, one copy per journal.</span>}
              </div>
              {savedNote && <p className="mt-1.5 text-[12.5px] font-semibold text-emerald-700">{savedNote}</p>}
            </div>
            <Prepared prepared={prepared} changes={copyResult?.changes} ownLimit={limits?.[open.id] || ''} onLimit={(n) => setLimits((l) => ({ ...(l || {}), [open.id]: n }))} />
          </div>
        )}
      </Sheet>

      <Sheet open={Boolean(openedCopy)} onClose={() => setOpenedCopy(null)} title={openedCopy ? openedCopy.journalName : ''} size="full">
        {openedCopy && (
          <div className="space-y-3">
            <p className="muted text-[12.5px] leading-4">{copyLine(openedCopy)}. Your research document is unchanged.</p>
            {openedCopy.changes?.length > 0 && (
              <ul className="space-y-1">
                {openedCopy.changes.map((c, i) => (
                  <li key={i} className="rounded-[10px] bg-surface-wash/70 p-2 text-[12px] leading-4"><span className="font-bold">{c.what}.</span> {c.note}</li>
                ))}
              </ul>
            )}
            <pre className="whitespace-pre-wrap rounded-[10px] bg-surface-wash/70 p-2.5 text-[12.5px] leading-5" dir="auto">{openedCopy.copy}</pre>
            <CopyButton text={openedCopy.copy} label="Copy this submission" />
          </div>
        )}
      </Sheet>

      <Sheet open={addOpen} onClose={() => { setAddOpen(false); setDraft(null); }} title="Add a journal" size="full">
        <div className="space-y-3">
          <p className="muted text-[13px] leading-5">
            Paste the address of the journal's author guidelines. The app reads the page and builds the profile from it, showing what it
            read for each field. If the page cannot be read from here, paste its text instead: the reading is the same.
          </p>
          <label className="block text-[12px] font-semibold">
            Guidelines page address
            <input className="input mt-1 w-full" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://journal.example.org/instructions-for-authors" inputMode="url" />
          </label>
          <label className="block text-[12px] font-semibold">
            Journal name
            <input className="input mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sudanese Journal of Paediatrics" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={readPage} disabled={busy === 'read' || !url.trim()} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold disabled:opacity-50">
              {busy === 'read' ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Globe2 size={15} aria-hidden="true" />} Read the page
            </button>
          </div>
          <ErrorNote error={error} />
          <details className="rounded-[12px] border border-line p-3">
            <summary className="cursor-pointer text-[13px] font-semibold">The page would not open? Paste its text</summary>
            <textarea className="input mt-2 min-h-[140px] w-full text-[13px]" value={pageText} onChange={(e) => setPageText(e.target.value)}
              placeholder="Paste the author guidelines here…" />
            <button type="button" onClick={readPasted} className="btn-soft mt-2 inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
              <BookOpenCheck size={14} aria-hidden="true" /> Read this text
            </button>
          </details>

          {draft && (
            <section className="space-y-2 rounded-[14px] border border-brand-200 bg-brand-50/60 p-3">
              <p className="text-[13px] font-bold text-brand-900">Read from {draft.readVia}</p>
              <ul className="space-y-1 text-[12.5px] leading-5">
                <li>Abstract limit: {valueOf(articleTypeOf(draft)?.abstractWords) ? `${valueOf(articleTypeOf(draft).abstractWords)} words (${valueOf(articleTypeOf(draft).abstractStyle)})` : 'not stated on the page'}</li>
                <li>Main text limit: {valueOf(articleTypeOf(draft)?.words) ? `${valueOf(articleTypeOf(draft).words).toLocaleString()} words` : 'not stated on the page'}</li>
                <li>References: {valueOf(articleTypeOf(draft)?.references) || 'no limit stated'}</li>
                <li>Keywords: {valueOf(articleTypeOf(draft)?.keywords) ? `${valueOf(articleTypeOf(draft).keywords).min || 0}–${valueOf(articleTypeOf(draft).keywords).max || '∞'}` : 'not stated on the page'}</li>
                <li>Reference style: {draft.referenceStyle?.name || 'not stated on the page'}</li>
                <li>Charge: {draft.apc ? (draft.apc.usd === 0 ? 'none stated' : feeWords(draft.apc)) : 'not stated on the page'}</li>
                <li>Review: {draft.review ? valueOf(draft.review) : 'not stated on the page'}</li>
                <li>Indexing named on the page: {draft.indexing.length ? draft.indexing.map((i) => i.name).join(', ') : 'none'}</li>
                <li>Statements the page asks for: {draft.statements.length ? draft.statements.map((s) => s.key).join(', ') : 'none found'}</li>
              </ul>
              <p className="muted text-[12px] leading-4">
                Nothing here was guessed: a field the page does not state is left empty, and the profile keeps the address it was read from.
                Read it over before saving.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={saveDraft} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold">
                  <BadgeCheck size={14} aria-hidden="true" /> Save this journal
                </button>
                <button type="button" onClick={() => setDraft(null)} className="btn-ghost min-h-[38px] px-3 text-[13px]">Start again</button>
              </div>
            </section>
          )}

          {own.length > 0 && (
            <section className="space-y-1.5">
              <p className="text-[13px] font-bold">Journals you added</p>
              {own.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2 text-[13px]">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <button type="button" onClick={() => setOwn((list) => list.filter((x) => x.id !== p.id))} className="btn-ghost min-h-[32px] px-2 text-[12px]">Remove</button>
                </div>
              ))}
            </section>
          )}
        </div>
      </Sheet>
    </>
  );
}

/** The journal-specific version of the paper, with every change it made named. */
function Prepared({ prepared, changes: copyChanges = null, ownLimit = '', onLimit = null }) {
  const { profile, abstract, limits, statements, checklist, changes: preparedChanges, titlePage, keywords } = prepared;
  // What the copy itself changes, when the caller has built it: the same list
  // the kept copy carries, so the panel and the copy cannot disagree.
  const changes = copyChanges || preparedChanges;
  return (
    <div className="space-y-4">
      <section className="card space-y-1.5">
        <h3 className="font-extrabold">What changes for {profile.short || profile.name}</h3>
        {changes.length ? (
          <ul className="space-y-1.5">
            {changes.map((c, i) => (
              <li key={i} className="rounded-[10px] bg-surface-wash/70 p-2 text-[12.5px] leading-5">
                <span className="font-bold">{c.what}.</span> {c.note}
              </li>
            ))}
          </ul>
        ) : <p className="muted text-[13px]">Nothing in the paper needs to change for this journal's stated rules.</p>}
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold">Limits, as the journal states them</h3>
          <span className="muted text-[11.5px]">{profile.checkedOn ? `checked ${profile.checkedOn}` : 'not read yet'}</span>
        </div>
        {(profile.local || profile.id === 'emhj') && <p className="rounded-[10px] bg-amber-50 p-2 text-[12.5px] leading-5 text-amber-900">{profile.notes[0]} {profile.guidelinesUrl && <a href={profile.guidelinesUrl} target="_blank" rel="noreferrer" className="font-semibold underline">Open the journal page</a>}</p>}
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-start text-slate-500"><th className="text-start font-semibold">Item</th><th className="text-start font-semibold">Yours</th><th className="text-start font-semibold">Journal</th></tr></thead>
          <tbody>
            {limits.map((l) => (
              <tr key={l.what} className="border-t border-line">
                <td className="py-1.5 pe-2 font-semibold">{l.what}</td>
                <td className="py-1.5 pe-2">{l.value.toLocaleString()}{l.over ? <span className="ms-1 font-bold text-red-700">+{l.over} over</span> : l.under ? <span className="ms-1 font-bold text-amber-700">{l.under} short</span> : null}</td>
                <td className="py-1.5">{l.limit ? l.limit.toLocaleString() : profile.local ? 'not read yet' : 'no limit stated'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {profile.articleTypes[0]?.abstractWords?.unconfirmed && (
          <p className="rounded-[10px] bg-amber-50 p-2 text-[12px] text-amber-900">{profile.articleTypes[0].abstractWords.note}</p>
        )}
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">Title page</h3>
        <pre className="whitespace-pre-wrap rounded-[10px] bg-surface-wash/70 p-2.5 text-[12.5px] leading-5" dir="auto">{titlePage}</pre>
        <CopyButton text={titlePage} label="Copy the title page" />
      </section>

      <section className="card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-extrabold">Abstract in the journal's shape</h3>
          <span className="chip bg-slate-100 text-slate-700">{abstract.style}{abstract.limit ? ` · ${abstract.limit} words max` : ''}</span>
        </div>
        <p className="muted text-[12px]">Yours: {abstract.words} words{abstract.over ? ` (${abstract.over} over)` : ''}.</p>
        {abstract.unread && (
          <div className="space-y-2 rounded-[10px] bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" data-testid="limit-unread">
            <p><span className="font-semibold">This journal's abstract word limit was not found on the page the app checked.</span> {abstract.limit ? `The limit used here is yours: ${abstract.limit} words.` : 'So nothing was shortened.'} Confirm it {profile.guidelinesUrl ? <a className="underline" href={profile.guidelinesUrl} target="_blank" rel="noreferrer">on the journal's page</a> : "on the journal's page"} before you send it.</p>
            {onLimit && (
              <label className="flex flex-wrap items-center gap-2 font-semibold">Words allowed
                <input type="number" inputMode="numeric" min="0" className="input min-h-[40px] w-28" value={ownLimit} onChange={(e) => onLimit(Number(e.target.value) || '')} />
              </label>
            )}
          </div>
        )}
        {abstract.corrected?.length > 0 && <p className="rounded-[10px] bg-amber-50 p-2.5 text-[13px] font-semibold leading-5 text-amber-900" data-testid="abstract-corrected">One result is no longer called significant here, because your data do not hold it up after correction.</p>}
        <pre className="whitespace-pre-wrap rounded-[10px] bg-surface-wash/70 p-2.5 text-[12.5px] leading-5" dir="auto">{abstract.shaped}</pre>
        <CopyButton text={abstract.shaped} label="Copy this abstract" />
        {abstract.trimmed && (
          <details className="rounded-[10px] border border-amber-300 p-2">
            <summary className="cursor-pointer text-[13px] font-semibold text-amber-900">A shorter version that fits the limit</summary>
            <p className="muted mt-1 text-[12px]">Built from your own opening sentences and stopped at {abstract.limit} words. Something will be missing: read it before you use it.</p>
            <pre className="mt-1 whitespace-pre-wrap rounded-[8px] bg-white/70 p-2 text-[12.5px] leading-5 dark:bg-black/20" dir="auto">{abstract.trimmed}</pre>
            <CopyButton text={abstract.trimmed} label="Copy the shorter abstract" />
          </details>
        )}
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">Keywords</h3>
        <p className="text-[13px]" dir="auto">{keywords}</p>
        <CopyButton text={keywords} label="Copy the keywords line" />
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">Statements the journal requires</h3>
        <ul className="space-y-2">
          {statements.map((s) => (
            <li key={s.key} className="rounded-[10px] border border-line p-2">
              <p className="text-[13px] font-bold">
                {s.label} {s.present ? <span className="ms-1 chip bg-emerald-50 text-emerald-800">in the paper</span> : !s.needed ? <span className="ms-1 chip bg-slate-100 text-slate-700">not needed for this study design</span> : <span className="ms-1 chip bg-red-50 text-red-700">not in the paper</span>}
              </p>
              {s.note && <p className="muted text-[12px] leading-4">{s.note}</p>}
              {!s.present && s.draft && (
                <>
                  <p className="mt-1 text-[12.5px] leading-5" dir="auto">{s.draft}</p>
                  <p className="text-[11.5px] font-semibold text-amber-800">Fill in the [brackets] and confirm it is true before you use it.</p>
                  <CopyButton text={s.draft} label="Copy this statement" />
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">Reference style</h3>
        {profile.referenceStyle ? (
          <>
            <p className="text-[13px]">{profile.referenceStyle.name}</p>
            <p className="muted text-[12.5px] leading-5">{profile.referenceStyle.example}</p>
            <p className="muted text-[12px]">The paper lists {prepared.references.count} references{prepared.references.limit ? ` against a limit of ${prepared.references.limit}` : ''}. The app does not renumber or restyle the list here: the reference check and the citation tools do that.</p>
          </>
        ) : <p className="muted text-[13px]">The journal's page did not state a reference style.</p>}
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">Submission checklist</h3>
        <ul className="space-y-1">
          {checklist.map((c) => (
            <li key={c.item} className="flex items-start gap-2 text-[12.5px] leading-5">
              <Ruler size={13} className="mt-1 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{c.item}</span>
            </li>
          ))}
        </ul>
        {(profile.local || profile.id === 'emhj') && (
          <div className="rounded-[10px] bg-surface-wash/70 p-2">
            {profile.notes.map((n) => <p key={n} className="text-[12px] leading-4">{n}</p>)}
          </div>
        )}
      </section>

      <p className="muted flex items-start gap-1.5 px-1 text-[11.5px] leading-4">
        <Sparkles size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
        Every rule above was read from {profile.guidelinesUrl ? <a className="underline" href={profile.guidelinesUrl} target="_blank" rel="noreferrer">the journal's own guidelines</a> : 'the page you gave'} on {profile.checkedOn}.
        The app has not contacted the journal and has not submitted anything.
      </p>
    </div>
  );
}

/** The five seeded journals, for a page that wants to name them without ranking. */
export const SEEDED_NAMES = SEEDED_PROFILES.map((p) => p.name);
