import { useMemo, useState } from 'react';
import { Check, CheckCircle2, ExternalLink, FilePenLine, Loader2, Quote, Search, Sparkles } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from './ui.jsx';
import { ask, hasKey } from '../lib/ai.js';
import { searchRecent } from '../lib/sources.js';
import { DraftList, InsertButton, NewerPapers } from './FixKit.jsx';
import { FixOrder, RemoveRef } from './RefActions.jsx';
import SourcesPage from './SourcesPage.jsx';
import { firstCited } from '../lib/renumber.js';
import { paperYear } from '../lib/sourcefinder.js';
import { paperNeeds, sentencesNeedingSource } from '../lib/claimneeds.js';
import Originality from './Originality.jsx';
import { bestSentences, citeMarker, citeStyle, refEntry, withCitation } from '../lib/cite.js';
import { splitSections } from '../lib/manuscript.js';
import { abstractLimit } from '../lib/abstractLimit.js';
import { citationAudit } from '../lib/verifier.js';
import { keepAi, savedAi } from '../lib/manudoc.js';
import {
  checklistDraft, checklistFor, citationContext, claimQuery, groupAudit, runChecklist, sampleSizeProportion,
  countsIn, statementDrafts, suggestKeywords, topicQuery, wilsonCI,
} from '../lib/fixes.js';
import { withInterval } from '../lib/quickfix.js';

const STATEMENTS = ['funding', 'ethics', 'consent', 'conflicts', 'data', 'contributions', 'acknowledgements', 'registration', 'limitations', 'design'];

/** Which kind of fix a gap gets, so the list can say "Fix" or "Show". */
export function fixKind(gapId) {
  const id = gapId.replace(/^ready-/, '');
  if (STATEMENTS.includes(id)) return 'statement';
  if (id === 'keywords') return 'keywords';
  if (id === 'guideline') return 'checklist';
  if (id === 'cite-audit') return 'audit';
  if (id === 'old-refs' || id === 'few-refs') return 'search';
  if (id === 'uncited') return 'uncited';
  if (id === 'ci') return 'ci';
  if (id === 'sample') return 'sample';
  if (id === 'abstract-long') return 'abstract';
  if (id === 'originality') return 'originality';
  return 'open';
}

/** The fix for one gap, worked on the uploaded document, shown inside a pop-up. */
export default function GapFix({ gap, analysis, text, L, onOpen, project, onApply, onApplyMany, onCite, onShow, onOrder = null, onRemove = null, bare = false }) {
  const kind = fixKind(gap.id);
  const sections = useMemo(() => splitSections(text || ''), [text]);
  const thesis = /thesis|dissertation|clinical md|in partial fulfil/i.test(String(text).slice(0, 6000));
  const props = { gap, analysis, text, sections, thesis, L, project, onApply, onApplyMany, onCite, onShow, onOrder, onRemove };
  return (
    <div className="space-y-3">
      {!bare && <p className="text-[14px] leading-5">{L(gap.en, gap.ar)}</p>}
      {kind === 'statement' && <StatementFix {...props} />}
      {kind === 'keywords' && <KeywordsFix {...props} />}
      {kind === 'checklist' && <ChecklistFix {...props} />}
      {kind === 'audit' && <AuditFix {...props} />}
      {kind === 'search' && <SearchFix {...props} />}
      {kind === 'uncited' && <UncitedFix {...props} />}
      {kind === 'ci' && <CiFix {...props} />}
      {kind === 'sample' && <SampleFix {...props} />}
      {kind === 'abstract' && <AbstractFix {...props} />}
      {kind === 'originality' && <Originality project={project} analysis={analysis} text={text} L={L} onApply={onApply} onCite={onCite} />}
      {onShow && <button type="button" onClick={onShow} className="btn-ghost min-h-[40px] px-3 text-[13px]"><FilePenLine size={14} aria-hidden="true" /> {L('See my document with the changes', 'اعرض مستندي مع التعديلات')}</button>}
      {gap.to && kind === 'open' && (
        <button type="button" onClick={() => onOpen(gap.to.to)} className="btn-ghost min-h-[40px] px-3 text-[13px]">
          <ExternalLink size={14} aria-hidden="true" /> {kind === 'open' ? L(`Open ${gap.to.en}`, `افتح ${gap.to.ar}`) : L(`More in ${gap.to.en}`, `المزيد في ${gap.to.ar}`)}
        </button>
      )}
    </div>
  );
}

const HEADINGS = { funding: 'Funding', ethics: 'Ethical approval', consent: 'Informed consent', conflicts: 'Conflicts of interest', data: 'Data availability', contributions: 'Author contributions', acknowledgements: 'Acknowledgements', registration: 'Registration' };

/** Puts the fix into the document as a tracked change, and says where; a replacement is shown first. */
function ApplyButton({ fix, onApply, L, disabled }) {
  return <InsertButton fix={fix} onApply={onApply} L={L} disabled={disabled} label={L('Add', 'أضف')} />;
}

function Chips({ options, value, onPick }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([label], i) => (
        <button key={label} type="button" onClick={() => onPick(i)}
          className={`min-h-[36px] rounded-full border px-3 text-[13px] ${i === value ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function AiButton({ label, run, L }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!hasKey()) return null;
  return (
    <>
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { await run(); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); } }}
        className="btn-soft min-h-[40px] px-3 text-[13px]">
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {busy ? L('Writing…', 'أكتب…') : label}
      </button>
      <ErrorNote error={error} />
    </>
  );
}

function StatementFix({ gap, sections, text, thesis, L, project, onApply }) {
  const id = gap.id.replace(/^ready-/, '');
  const drafts = statementDrafts(id, { thesis });
  const [pick, setPick] = useState(0);
  const [draft, setDraft] = useState(() => savedAi(project, `gap:${id}`) || drafts[0]?.[1] || '');
  const fix = id === 'limitations' ? { kind: 'append', section: 'discussion', text: draft, why: 'Limitations' }
    : id === 'design' ? { kind: 'methods', text: draft, why: 'Study design' }
      : { kind: 'statement', heading: HEADINGS[id], text: draft, why: HEADINGS[id] || id };
  const choose = (i) => { setPick(i); setDraft(drafts[i][1]); };
  const source = [sections.abstract, sections.methods, sections.results].filter(Boolean).join('\n').slice(0, 9000) || String(text).slice(0, 9000);
  const aiFor = { limitations: 'a limitations paragraph (4 to 6 sentences) for the discussion', design: 'one sentence for the start of the methods that names the study design, setting and period' }[id];
  return (
    <>
      {drafts.length > 1 && <Chips options={drafts} value={pick} onPick={choose} />}
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} className="input w-full text-[14px] leading-5" dir="auto" />
      <p className="muted text-[12px] leading-4">{L('Fill in the parts in [brackets] here first.', 'املأ ما بين [الأقواس] هنا أولًا.')}</p>
      <ApplyButton fix={fix} onApply={onApply} L={L} disabled={!draft.trim()} />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={draft} label={L('Copy', 'نسخ')} />
        {aiFor && <AiButton L={L} label={L('Write it from my document', 'اكتبه من مستندي')} run={async () => {
          const out = (await ask(`Write ${aiFor} for this medical study, in plain academic English, using ONLY facts in the text below. Where a detail is missing, leave [brackets] for the author. Reply with the text only.\n\n${source}`)).trim();
          setDraft(out);
          if (project) keepAi(project.id, `gap:${id}`, out);
        }} />}
      </div>
    </>
  );
}

function KeywordsFix({ analysis, sections, text, L, project, onApply }) {
  const initial = useMemo(() => {
    const base = suggestKeywords({ title: analysis.facts.title, abstract: sections.abstract, text, design: analysis.design, places: analysis.facts.places });
    const kept = savedAi(project, 'gap:keywords').split('\n').filter(Boolean);
    return [...new Set([...base, ...kept])];
  }, [analysis, sections, text, project]);
  const [terms, setTerms] = useState(initial);
  const [on, setOn] = useState(() => new Set(initial.slice(0, 6)));
  const line = `Keywords: ${terms.filter((t) => on.has(t)).join('; ')}`;
  const toggle = (t) => setOn((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  return (
    <>
      <p className="muted text-[13px] leading-5">{L('Pick 3 to 6. Tap to add or remove.', 'اختر من 3 إلى 6. اضغط للإضافة أو الإزالة.')}</p>
      <div className="flex flex-wrap gap-2">
        {terms.map((t) => (
          <button key={t} type="button" onClick={() => toggle(t)} aria-pressed={on.has(t)}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3 text-[13px] ${on.has(t) ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
            {on.has(t) && <Check size={14} aria-hidden="true" />} {t}
          </button>
        ))}
      </div>
      <p className="rounded-[12px] bg-surface-wash p-3 text-[14px]" dir="ltr">{line}</p>
      <ApplyButton fix={{ kind: 'keywords', text: line, why: 'Keywords' }} onApply={onApply} L={L} disabled={!on.size} />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={line} label={L('Copy', 'نسخ')} />
        <AiButton L={L} label={L('More with AI', 'المزيد بالذكاء الاصطناعي')} run={async () => {
          const out = await ask(`Suggest 6 MeSH headings (exact MeSH wording) for indexing this study. Reply with one heading per line, nothing else.\n\nTitle: ${analysis.facts.title}\nAbstract: ${String(sections.abstract || text).slice(0, 4000)}`);
          const more = out.split('\n').map((s) => s.replace(/^[\s\-*\d.)]+/, '').trim()).filter((s) => s && s.length < 60);
          setTerms((t) => [...new Set([...t, ...more])]);
          if (project) keepAi(project.id, 'gap:keywords', more.join('\n'));
        }} />
      </div>
    </>
  );
}

export function ChecklistFix({ analysis, text, L, onApply, onApplyMany }) {
  const name = checklistFor(analysis.design?.guideline);
  const items = useMemo(() => runChecklist(name, text, splitSections), [name, text]);
  const missing = items.filter((i) => !i.found);
  const drafts = missing.map((i) => ({ key: `${name}:${i.n}`, n: i.n, en: i.en, ...checklistDraft(i) }));
  return (
    <>
      <p className="font-semibold">{L(`${name}: ${items.length - missing.length} of ${items.length} items found in your document.`, `${name}: وُجد ${items.length - missing.length} من ${items.length} بندًا في مستندك.`)}</p>
      {missing.length > 0 && (
        <DraftList items={drafts} text={text} guideline={name} onApply={onApply} onApplyMany={onApplyMany} L={L}
          title={L(`${missing.length} missing: a draft for each, ready to go into the right section`, `${missing.length} ناقصة: مسودة لكل منها جاهزة لتوضع في القسم المناسب`)} />
      )}
      <details className="rounded-[16px] border border-line p-3">
        <summary className="cursor-pointer text-[13px] font-semibold">{L(`${items.length - missing.length} found`, `${items.length - missing.length} موجودة`)}</summary>
        <p className="muted mt-1 text-[12px] leading-4">{L('Found means the words were there, in the right section. Read each one to be sure it says enough.', 'موجود يعني أن الكلمات وردت في القسم المناسب. اقرأ كل بند لتتأكد أنه كافٍ.')}</p>
        <ol className="mt-2 divide-y divide-line">
          {items.filter((i) => i.found).map((i) => (
            <li key={i.n} className="flex items-start gap-2 py-2 text-[13px] leading-5">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Found', 'موجود')} />
              <span className="min-w-0 flex-1"><span className="font-semibold">{i.n}.</span> {i.en}<span className="muted block text-[12px]" dir="ltr">“…{i.where}…”</span></span>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}

/** Cite an existing reference number after a sentence. */
const citeNumberFix = (text, sentence, n) => ({ kind: 'replace', find: sentence, text: withCitation(sentence, citeMarker(citeStyle(text), n)), why: `Cites reference ${n}` });

/** Where an uncited source may belong: first among the sentences that need one, then among those that are not the study's own words. */
function placesFor(body, raw) {
  const need = bestSentences(sentencesNeedingSource(body).map((x) => x.text).join('\n'), raw, 3);
  if (need.length) return need;
  return bestSentences(body, raw, 12).filter((s) => !/\b(?:recommend|should|further research|future research|this study|our|we)\b|^(?:conduct|provide|ensure|improve|establish|implement|increase|develop|encourage|promote|train|strengthen)\b/i.test(s)).slice(0, 3);
}

function ListedNotCited({ n, raw, body, text, L, onApply, onRemove }) {
  const [open, setOpen] = useState(false);
  const spots = useMemo(() => (open ? placesFor(body, raw) : []), [open, body, raw]);
  const [pick, setPick] = useState(0);
  return (
    <li className="space-y-2 py-2.5 text-[13px] leading-5">
      <p className="flex gap-2"><span className="w-7 shrink-0 text-end font-semibold">{n}.</span><span className="muted min-w-0 flex-1 break-words" dir="auto">{raw}</span></p>
      <div className="ms-9 space-y-2">
        {open && (spots.length ? (
          <>
            <p className="muted text-[12px]">{L('Where it fits in your text:', 'أين يناسب في نصك:')}</p>
            {spots.map((s, i) => (
              <button key={i} type="button" onClick={() => setPick(i)} dir="auto" className={`block w-full rounded-[12px] border p-2 text-start text-[12px] leading-5 ${i === pick ? 'border-brand-700 bg-brand-50' : 'border-line'}`}>{s}</button>
            ))}
            <InsertButton small fix={citeNumberFix(text, spots[pick], n)} onApply={onApply} L={L} label={L(`Cite ${n} here`, `استشهد بـ${n} هنا`)} />
          </>
        ) : <p className="muted text-[12px]">{L('No sentence in your text matches this paper well. You can remove it from the list.', 'لا توجد جملة في نصك تناسب هذه الورقة جيدًا. يمكنك حذفها من القائمة.')}</p>)}
        <div className="flex flex-wrap gap-2">
          {!open && <button type="button" onClick={() => setOpen(true)} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Quote size={14} aria-hidden="true" /> {L('Find where to cite it', 'ابحث أين تستشهد به')}</button>}
          {onRemove ? <RemoveRef number={n} L={L} onRemove={onRemove} /> : <InsertButton small fix={{ kind: 'reference', number: n, raw, text: '', remove: true, why: `Reference ${n}: removed, never cited` }} onApply={onApply} L={L} label={L('Remove from the list', 'احذفه من القائمة')} />}
        </div>
      </div>
    </li>
  );
}

function CitedNotListed({ f, context, text, L, onApply }) {
  const [mode, setMode] = useState('');
  const [num, setNum] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState(null);
  const style = citeStyle(text);
  const find = async () => {
    setMode('find'); setBusy(true); setError('');
    try { setResults(await searchRecent(claimQuery(context || f.detail), 0, 4, paperYear(text))); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  // Renumber this one citation in its sentence.
  const renumber = () => {
    const to = Number(num);
    const fixed = context.replace(/\[([\d,\s–-]+)\]/g, (all, inner) => (inner.split(/\s*,\s*/).includes(String(f.n)) ? `[${inner.split(/\s*,\s*/).map((x) => (x === String(f.n) ? String(to) : x)).join(', ')}]` : all));
    return { kind: 'replace', find: context, text: fixed, why: `Citation ${f.n} changed to ${to}` };
  };
  return (
    <li className="space-y-2 py-2.5 text-[13px] leading-5">
      <p className="flex gap-2">{f.n != null && <span className="w-7 shrink-0 text-end font-semibold">{f.n}</span>}<span className="muted min-w-0 flex-1 break-words" dir="auto">{context || f.detail}</span></p>
      <div className="ms-9 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={find} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Search size={14} aria-hidden="true" /> {L('Find the source and add it', 'ابحث عن المصدر وأضفه')}</button>
          {f.n != null && context && <button type="button" onClick={() => setMode('num')} className="btn-soft inline-flex min-h-[36px] items-center px-3 text-[13px]">{L('The number is wrong', 'الرقم خطأ')}</button>}
        </div>
        {mode === 'num' && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-[12px]">{L('Correct number', 'الرقم الصحيح')}<input inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ''))} className="input min-h-[38px] w-24" /></label>
            <InsertButton small fix={num ? renumber() : null} disabled={!num} onApply={onApply} L={L} label={L('Change it', 'غيّره')} />
          </div>
        )}
        {mode === 'find' && busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        <ErrorNote error={error} />
        {mode === 'find' && results && (results.length ? (
          <ol className="divide-y divide-line rounded-[12px] border border-line">
            {results.map((p) => (
              <li key={p.id} className="space-y-1.5 p-2.5">
                <a href={p.url} target="_blank" rel="noreferrer" className="block text-[13px] font-semibold leading-5 hover:underline" dir="ltr">{p.title}</a>
                <p className="muted text-[12px]">{[p.journal, p.year].filter(Boolean).join(' · ')}</p>
                <InsertButton small fix={{ kind: 'add-reference', number: f.n ?? undefined, text: refEntry(style, f.n ?? '', p), why: f.n != null ? `Reference ${f.n} added` : 'Reference added' }} onApply={onApply} L={L}
                  label={f.n != null ? L(`Add as reference ${f.n}`, `أضفه كمرجع ${f.n}`) : L('Add to the reference list', 'أضفه إلى قائمة المراجع')} />
              </li>
            ))}
          </ol>
        ) : <p className="muted text-[12px]">{L('Nothing found. Edit the sentence words and try PubMed.', 'لم يُعثر على شيء.')}</p>)}
      </div>
    </li>
  );
}

/** noNumbers: the numbers are put in order elsewhere on the page, so only what is missing is listed here. */
export function AuditFix({ analysis, sections, text, L, onApply, onOrder = null, onRemove = null, noNumbers = false }) {
  const groups = useMemo(() => {
    const body = Object.entries(sections).filter(([id]) => !['references', 'appendix'].includes(id)).map(([, v]) => v).join('\n');
    return groupAudit(citationAudit(body, sections.references || '').findings).filter((g) => !noNumbers || !['order', 'gap', 'duplicate-number'].includes(g.kind));
  }, [sections, noNumbers]);
  const refBy = (n) => (analysis.references || []).find((r) => r.number === n)?.raw || '';
  const bodyText = useMemo(() => Object.entries(sections).filter(([id]) => !['references', 'appendix', 'front'].includes(id)).map(([, v]) => v).join('\n'), [sections]);
  const authorContext = (detail) => {
    const m = String(detail).match(/\(([^,]+), (\d{4})\)/);
    if (!m) return '';
    const hit = bodyText.match(new RegExp(`[^.\\n]{0,200}\\(${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^)]{0,20}${m[2]}\\)[^.\\n]{0,80}\\.?`));
    return hit ? hit[0].trim() : '';
  };
  if (!groups.length) return <p className="text-[14px]">{L('No citation problems found in this version.', 'لا توجد مشكلات استشهاد في هذه النسخة.')}</p>;
  return (
    <>
      {groups.map((g) => (g.kind === 'order' && onOrder ? <FixOrder key="order" met={firstCited(bodyText)} L={L} onOrder={onOrder} /> : (
        <section key={g.kind} className="space-y-1 rounded-[16px] border border-line p-3">
          <p className="text-[14px] font-semibold">{g.title} <span className="muted font-normal">({g.items.length})</span></p>
          <p className="text-[13px] leading-5">{g.fix}</p>
          <ul className="divide-y divide-line">
            {g.items.slice(0, 40).map((f, i) => (
              g.kind === 'listed-not-cited'
                ? <ListedNotCited key={i} n={f.n} raw={refBy(f.n) || f.detail} body={bodyText} text={text} L={L} onApply={onApply} onRemove={onRemove} />
                : g.kind === 'cited-not-listed'
                  ? <CitedNotListed key={i} f={f} context={f.n != null ? citationContext(bodyText, f.n) : authorContext(f.detail)} text={text} L={L} onApply={onApply} />
                  : (
                    <li key={i} className="flex gap-2 py-2 text-[13px] leading-5">
                      {f.n != null && <span className="w-7 shrink-0 text-end font-semibold">{f.n}</span>}
                      <span className="muted min-w-0 flex-1 break-words" dir="auto">{f.detail}</span>
                    </li>
                  )
            ))}
          </ul>
          {g.items.length > 40 && <p className="muted text-[12px]">{L(`and ${g.items.length - 40} more`, `و${g.items.length - 40} أخرى`)}</p>}
        </section>
      )))}
    </>
  );
}


function SearchFix({ analysis, sections, L, onCite }) {
  const since = new Date().getFullYear() - 5;
  const body = [sections.introduction, sections.problem, sections.rationale, sections.discussion].filter(Boolean).join('\n');
  return (
    <>
      <p className="muted text-[13px] leading-5">{L('Each paper shows the sentences in your introduction or discussion where it fits. One tap cites it there and adds it to your reference list, as tracked changes.', 'تُظهر كل ورقة الجمل في مقدمتك أو مناقشتك حيث تناسب. بنقرة واحدة تستشهد بها هناك وتضيفها إلى قائمة مراجعك، كتعديلات متتبَّعة.')}</p>
      <NewerPapers query={topicQuery(analysis.facts.title, 0, analysis.facts.places || [])} since={since} body={body} section="discussion" onCite={onCite} L={L} />
    </>
  );
}

function UncitedFix({ text, project, L, onCite }) {
  const items = useMemo(() => paperNeeds(text), [text]);
  const cite = onCite && ((papers, sentence) => { const at = onCite(papers, sentence); return { said: L(`Cited in ${at}, and added to your reference list, as tracked changes.`, `استُشهد به في ${at} وأُضيف إلى قائمة مراجعك كتعديلات متتبَّعة.`), undo: null }; });
  return <SourcesPage scope={project?.id || 'paste'} items={items} year={paperYear(text)} L={L} onCite={cite} />;
}

function CiFix({ analysis, text = '', L, onApply }) {
  const [x, setX] = useState('');
  const [n, setN] = useState(String(analysis.facts.sample?.count || ''));
  const found = countsIn(text);
  const picked = found.find((c) => String(c.x) === x && String(c.n) === n);
  const ci = String(x).trim() ? wilsonCI(x, n) : null;
  const line = ci ? `${ci.p}% (95% CI ${ci.low}% to ${ci.high}%)` : '';
  const inText = ci && withInterval(splitSections(text).references ? text.split(splitSections(text).references)[0] : text, { a: Number(x), n: Number(n), low: Number(ci.low), high: Number(ci.high) }, true);
  return (
    <>
      <p className="muted text-[13px] leading-5">{L('Work out the 95% CI for any percentage in your results.', 'احسب فترة الثقة 95٪ لأي نسبة في نتائجك.')}</p>
      <div className="flex flex-wrap items-end gap-2 text-[13px]">
        <label className="flex flex-col gap-1">{L('Number with the outcome', 'عدد من لديهم النتيجة')}<input inputMode="numeric" value={x} onChange={(e) => setX(e.target.value)} className="input min-h-[44px] w-36" /></label>
        <label className="flex flex-col gap-1">{L('Total', 'الإجمالي')}<input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} className="input min-h-[44px] w-28" /></label>
      </div>
      {found.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold">{L('Or take one from your results:', 'أو اختر واحدة من نتائجك:')}</p>
          {found.map((c) => (
            <button key={`${c.x}/${c.n}/${c.said}`} type="button" onClick={() => { setX(String(c.x)); setN(String(c.n)); }} aria-pressed={picked === c}
              className={`block w-full rounded-[12px] border p-2 text-start text-[13px] leading-5 ${picked === c ? 'border-brand-700 bg-brand-100' : 'border-line'}`} dir="auto"><b>{c.x} / {c.n}</b> · {c.said}</button>
          ))}
        </div>
      )}
      {line && picked && <p className="text-[13px] leading-5" dir="auto">{L('This interval is for: ', 'هذه الفترة لـ: ')}“{picked.said}”</p>}
      {line && <><p className="rounded-[12px] bg-surface-wash p-3 text-[15px] font-semibold" dir="ltr">{line}</p>{inText && <ApplyButton fix={{ kind: 'replace', ...inText, why: 'Confidence interval' }} onApply={onApply} L={L} />}<CopyButton text={line} label={L('Copy', 'نسخ')} /></>}
    </>
  );
}

function SampleFix({ L, onApply }) {
  const [p, setP] = useState('50');
  const [d, setD] = useState('5');
  const [pop, setPop] = useState('');
  const n = sampleSizeProportion(p, d, Number(pop) || 0);
  const line = n ? `The sample size was calculated using the formula n = Z²p(1−p)/d², with Z = 1.96, an expected prevalence p = ${p}% and a margin of error d = ${d}%${Number(pop) ? `, corrected for a population of ${pop}` : ''}, giving a minimum of ${n} participants.` : '';
  return (
    <>
      <div className="flex flex-wrap items-end gap-2 text-[13px]">
        <label className="flex flex-col gap-1">{L('Expected %', 'النسبة المتوقعة ٪')}<input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} className="input min-h-[44px] w-24" /></label>
        <label className="flex flex-col gap-1">{L('Margin of error %', 'هامش الخطأ ٪')}<input inputMode="decimal" value={d} onChange={(e) => setD(e.target.value)} className="input min-h-[44px] w-24" /></label>
        <label className="flex flex-col gap-1">{L('Population (if small)', 'المجتمع (إن كان صغيرًا)')}<input inputMode="numeric" value={pop} onChange={(e) => setPop(e.target.value)} className="input min-h-[44px] w-28" /></label>
      </div>
      {line && <><p className="rounded-[12px] bg-surface-wash p-3 text-[14px] leading-5" dir="ltr">{line}</p><ApplyButton fix={{ kind: 'append', section: 'methods', text: line, why: 'Sample size' }} onApply={onApply} L={L} /><CopyButton text={line} label={L('Copy', 'نسخ')} /></>}
    </>
  );
}

function AbstractFix({ sections, L, project, onApply }) {
  const [out, setOut] = useState(() => savedAi(project, 'gap:abstract'));
  const max = abstractLimit(project?.id).limit;
  return (
    <>
      <AiButton L={L} label={L(`Shorten it to ${max} words`, `اختصره إلى ${max} كلمة`)} run={async () => {
        const text = (await ask(`Shorten this structured abstract to at most ${max} words. Keep the headings, every number and the main finding. Do not add anything new. Reply with the abstract only, as plain text without markdown.\n\n${String(sections.abstract || '').slice(0, 8000)}`)).trim();
        setOut(text);
        if (project) keepAi(project.id, 'gap:abstract', text);
      }} />
      {!hasKey() && <p className="muted text-[13px]">{L('Add a Gemini or Groq key in Settings to shorten it here.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتختصره هنا.')}</p>}
      {out && <><AiText text={out} save label="Shorter abstract" /><ApplyButton fix={{ kind: 'section', section: 'abstract', text: out.replace(/\*\*/g, ''), old: sections.abstract, why: 'Shorter abstract' }} onApply={onApply} L={L} /><CopyButton text={out} label={L('Copy', 'نسخ')} /></>}
    </>
  );
}
