import { useMemo, useState } from 'react';
import { BookmarkPlus, Check, CheckCircle2, CircleDashed, ExternalLink, FilePenLine, Loader2, Search, Sparkles } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from './ui.jsx';
import { saveToLibrary } from './ui.jsx';
import { ask, hasKey } from '../lib/ai.js';
import { searchPubMed } from '../lib/sources.js';
import { formatReference } from '../lib/citations.js';
import { splitSections } from '../lib/manuscript.js';
import { citationAudit } from '../lib/verifier.js';
import { keepAi, savedAi } from '../lib/manudoc.js';
import {
  checklistFor, citationContext, claimQuery, groupAudit, runChecklist, sampleSizeProportion,
  statementDrafts, suggestKeywords, topicQuery, wilsonCI,
} from '../lib/fixes.js';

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
  return 'open';
}

/** The fix for one gap, worked on the uploaded document, shown inside a pop-up. */
export default function GapFix({ gap, analysis, text, L, onOpen, project, onApply }) {
  const kind = fixKind(gap.id);
  const sections = useMemo(() => splitSections(text || ''), [text]);
  const thesis = /thesis|dissertation|clinical md|in partial fulfil/i.test(String(text).slice(0, 6000));
  const props = { gap, analysis, text, sections, thesis, L, project, onApply };
  return (
    <div className="space-y-3">
      <p className="text-[14px] leading-5">{L(gap.en, gap.ar)}</p>
      {kind === 'statement' && <StatementFix {...props} />}
      {kind === 'keywords' && <KeywordsFix {...props} />}
      {kind === 'checklist' && <ChecklistFix {...props} />}
      {kind === 'audit' && <AuditFix {...props} />}
      {kind === 'search' && <SearchFix {...props} />}
      {kind === 'uncited' && <UncitedFix {...props} />}
      {kind === 'ci' && <CiFix {...props} />}
      {kind === 'sample' && <SampleFix {...props} />}
      {kind === 'abstract' && <AbstractFix {...props} />}
      {gap.to && (
        <button type="button" onClick={() => onOpen(gap.to.to)} className="btn-ghost min-h-[40px] px-3 text-[13px]">
          <ExternalLink size={14} aria-hidden="true" /> {kind === 'open' ? L(`Open ${gap.to.en}`, `افتح ${gap.to.ar}`) : L(`More in ${gap.to.en}`, `المزيد في ${gap.to.ar}`)}
        </button>
      )}
    </div>
  );
}

const HEADINGS = { funding: 'Funding', ethics: 'Ethical approval', consent: 'Informed consent', conflicts: 'Conflicts of interest', data: 'Data availability', contributions: 'Author contributions', acknowledgements: 'Acknowledgements', registration: 'Registration' };

/** Puts the fix into the document as a tracked change, and says where. */
function ApplyButton({ fix, onApply, L, disabled }) {
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  if (!onApply) return null;
  return (
    <div className="space-y-1">
      <button type="button" disabled={disabled} onClick={() => { setError(''); try { setDone(onApply(fix)); } catch (e) { setError(e.message || String(e)); } }}
        className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
        <FilePenLine size={16} aria-hidden="true" /> {done ? L('Put it in again', 'أضفه مرة أخرى') : L('Put it in my document', 'أضفه إلى مستندي')}
      </button>
      {done && <p className="text-[13px] font-semibold text-emerald-700">{L(`Added ${done} as a tracked change. Open the editor to accept or change it.`, `أُضيف (${done}) كتعديل متتبَّع. افتح المحرر لقبوله أو تعديله.`)}</p>}
      <ErrorNote error={error} />
    </div>
  );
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
      <p className="muted text-[12px] leading-4">{L('Fill in the parts in [brackets], here or later in the editor.', 'املأ ما بين [الأقواس] هنا أو لاحقًا في المحرر.')}</p>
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

function ChecklistFix({ analysis, text, L }) {
  const name = checklistFor(analysis.design?.guideline);
  const items = useMemo(() => runChecklist(name, text), [name, text]);
  const missing = items.filter((i) => !i.found);
  return (
    <>
      <p className="font-semibold">{L(`${name}: ${items.length - missing.length} of ${items.length} items found in your document.`, `${name}: وُجد ${items.length - missing.length} من ${items.length} بندًا في مستندك.`)}</p>
      <p className="muted text-[12px] leading-4">{L('Found means the words were there. Read each one to be sure it says enough.', 'وُجد يعني أن الكلمات موجودة. اقرأ كل بند لتتأكد أنه كافٍ.')}</p>
      <ol className="divide-y divide-line rounded-[16px] border border-line">
        {[...missing, ...items.filter((i) => i.found)].map((i) => (
          <li key={i.n} className="flex items-start gap-2 p-3 text-[13px] leading-5">
            {i.found ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Found', 'موجود')} /> : <CircleDashed size={16} className="mt-0.5 shrink-0 text-amber-600" aria-label={L('Not found', 'غير موجود')} />}
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{i.n}.</span> {i.en}
              {i.found && <span className="muted block text-[12px]" dir="ltr">“…{i.where}…”</span>}
            </span>
          </li>
        ))}
      </ol>
      {missing.length > 0 && <CopyButton text={`${name} items still to add:\n${missing.map((i) => `${i.n}. ${i.en}`).join('\n')}`} label={L('Copy what is missing', 'انسخ الناقص')} />}
    </>
  );
}

function AuditFix({ analysis, sections, L }) {
  const groups = useMemo(() => {
    const body = Object.entries(sections).filter(([id]) => !['references', 'appendix'].includes(id)).map(([, v]) => v).join('\n');
    return groupAudit(citationAudit(body, sections.references || '').findings);
  }, [sections]);
  const refBy = (n) => (analysis.references || []).find((r) => r.number === n)?.raw || '';
  const bodyText = useMemo(() => Object.entries(sections).filter(([id]) => id !== 'references').map(([, v]) => v).join('\n'), [sections]);
  const summary = groups.map((g) => `${g.title} (${g.items.length}): ${g.items.map((f) => f.n ?? f.detail).join(', ')}\nFix: ${g.fix}`).join('\n\n');
  if (!groups.length) return <p className="text-[14px]">{L('No citation problems found in this version.', 'لا توجد مشكلات استشهاد في هذه النسخة.')}</p>;
  return (
    <>
      {groups.map((g) => (
        <section key={g.kind} className="space-y-2 rounded-[16px] border border-line p-3">
          <p className="text-[14px] font-semibold">{g.title} <span className="muted font-normal">({g.items.length})</span></p>
          <p className="text-[13px] leading-5">{g.fix}</p>
          <ul className="space-y-1.5 text-[13px] leading-5">
            {g.items.slice(0, 40).map((f, i) => (
              <li key={i} className="flex gap-2">
                {f.n != null && <span className="w-8 shrink-0 text-end font-semibold">{f.n}</span>}
                <span className="muted min-w-0 flex-1 break-words" dir="auto">
                  {g.kind === 'listed-not-cited' ? refBy(f.n) || f.detail : g.kind === 'cited-not-listed' && f.n != null ? citationContext(bodyText, f.n) || f.detail : f.detail}
                </span>
              </li>
            ))}
          </ul>
          {g.items.length > 40 && <p className="muted text-[12px]">{L(`and ${g.items.length - 40} more`, `و${g.items.length - 40} أخرى`)}</p>}
        </section>
      ))}
      <CopyButton text={summary} label={L('Copy the list', 'انسخ القائمة')} />
    </>
  );
}

function PaperRow({ paper, L }) {
  const [saved, setSaved] = useState(false);
  const ref = formatReference(paper, 'vancouver');
  return (
    <li className="space-y-1.5 p-3">
      <a href={paper.url} target="_blank" rel="noreferrer" className="text-[14px] font-semibold leading-5 hover:underline">{paper.title}</a>
      <p className="muted text-[12px]">{[paper.journal, paper.year].filter(Boolean).join(' · ')}</p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={ref} label={L('Copy reference', 'انسخ المرجع')} />
        <button type="button" disabled={saved} onClick={() => { saveToLibrary(paper); setSaved(true); }} className="btn-ghost min-h-[40px] px-3 text-[13px]">
          <BookmarkPlus size={14} aria-hidden="true" /> {saved ? L('Saved', 'حُفظ') : L('Save', 'احفظ')}
        </button>
      </div>
    </li>
  );
}

function SearchBox({ initial, limit = 8, L }) {
  const [q, setQ] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState(null);
  const run = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try { setResults(await searchPubMed(q, limit)); } catch (err) { setError(err.message || String(err)); } finally { setBusy(false); }
  };
  return (
    <>
      <form onSubmit={run} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} className="input min-h-[44px] flex-1 text-[14px]" dir="ltr" aria-label={L('Search words', 'كلمات البحث')} />
        <button type="submit" disabled={busy || !q.trim()} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Search', 'ابحث')}
        </button>
      </form>
      <ErrorNote error={error} />
      {results && (results.length
        ? <ol className="divide-y divide-line rounded-[16px] border border-line">{results.map((p) => <PaperRow key={p.id} paper={p} L={L} />)}</ol>
        : <p className="muted text-[13px]">{L('Nothing found. Try fewer words.', 'لم يُعثر على شيء. جرّب كلمات أقل.')}</p>)}
    </>
  );
}

function SearchFix({ analysis, L }) {
  const since = new Date().getFullYear() - 5;
  return (
    <>
      <p className="muted text-[13px] leading-5">{L(`PubMed, from ${since} on, on your topic. Edit the words if you like.`, `PubMed، من ${since} فصاعدًا، عن موضوعك. عدّل الكلمات إن شئت.`)}</p>
      <SearchBox initial={topicQuery(analysis.facts.title, since)} L={L} />
    </>
  );
}

function UncitedFix({ analysis, L }) {
  const [open, setOpen] = useState(-1);
  return (
    <ol className="divide-y divide-line rounded-[16px] border border-line">
      {(analysis.uncited || []).map((s, i) => (
        <li key={i} className="space-y-2 p-3 text-[13px] leading-5">
          <p dir="auto">{s}</p>
          {open === i
            ? <SearchBox initial={claimQuery(s)} limit={3} L={L} />
            : <button type="button" onClick={() => setOpen(i)} className="btn-soft min-h-[36px] px-3 text-[13px]"><Search size={14} aria-hidden="true" /> {L('Find a source', 'ابحث عن مصدر')}</button>}
        </li>
      ))}
    </ol>
  );
}

function CiFix({ analysis, L }) {
  const [x, setX] = useState('');
  const [n, setN] = useState(String(analysis.facts.sample?.count || ''));
  const ci = wilsonCI(x, n);
  const line = ci ? `${ci.p}% (95% CI ${ci.low}% to ${ci.high}%)` : '';
  return (
    <>
      <p className="muted text-[13px] leading-5">{L('Work out the 95% CI for any percentage in your results.', 'احسب فترة الثقة 95٪ لأي نسبة في نتائجك.')}</p>
      <div className="flex flex-wrap items-end gap-2 text-[13px]">
        <label className="flex flex-col gap-1">{L('Number with the outcome', 'عدد من لديهم النتيجة')}<input inputMode="numeric" value={x} onChange={(e) => setX(e.target.value)} className="input min-h-[44px] w-36" /></label>
        <label className="flex flex-col gap-1">{L('Total', 'الإجمالي')}<input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} className="input min-h-[44px] w-28" /></label>
      </div>
      {line && <><p className="rounded-[12px] bg-surface-wash p-3 text-[15px] font-semibold" dir="ltr">{line}</p><CopyButton text={line} label={L('Copy', 'نسخ')} /></>}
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
  return (
    <>
      <AiButton L={L} label={L('Shorten it to 250 words', 'اختصره إلى 250 كلمة')} run={async () => {
        const text = (await ask(`Shorten this structured abstract to at most 250 words. Keep the headings, every number and the main finding. Do not add anything new. Reply with the abstract only, as plain text without markdown.\n\n${String(sections.abstract || '').slice(0, 8000)}`)).trim();
        setOut(text);
        if (project) keepAi(project.id, 'gap:abstract', text);
      }} />
      {!hasKey() && <p className="muted text-[13px]">{L('Add a Gemini or Groq key in Settings to shorten it here.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتختصره هنا.')}</p>}
      {out && <><AiText text={out} /><ApplyButton fix={{ kind: 'section', section: 'abstract', text: out.replace(/\*\*/g, ''), why: 'Shorter abstract' }} onApply={onApply} L={L} /><CopyButton text={out} label={L('Copy', 'نسخ')} /></>}
    </>
  );
}
