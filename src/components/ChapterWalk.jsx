import { useContext, useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight, CircleDashed, FilePenLine, Loader2, Search, Sparkles } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { AiEdits, DraftList, InsertButton, InsertedContext, NewerPapers } from './FixKit.jsx';
import { AuditFix } from './GapFix.jsx';
import Originality from './Originality.jsx';
import { CHAPTERS, chapterChecks } from '../lib/chapters.js';
import { checklistDraft, suggestKeywords, topicQuery } from '../lib/fixes.js';
import { splitSections } from '../lib/manuscript.js';
import { abstractLimit } from '../lib/abstractLimit.js';
import { ask, hasKey } from '../lib/ai.js';
import { openPanel } from '../lib/panels.js';

const MODES = {
  abstract: ['language', 'claims'],
  introduction: ['language', 'claims'],
  methods: ['language', 'methods'],
  results: ['language', 'methods'],
  discussion: ['language', 'claims'],
  conclusion: ['language', 'claims'],
};

/**
 * Enhance, one chapter at a time: what each chapter needs, its citations
 * and its language, each fix put into the paper as a tracked change.
 */
export default function ChapterWalk({ project, analysis, text, L, walk, onWalk, onApply, onApplyMany, onCite, onShow, refsPanel }) {
  const done = walk?.done || [];
  const firstOpen = CHAPTERS.findIndex((c) => !done.includes(c.id));
  const [at, setAt] = useState(firstOpen < 0 ? 0 : firstOpen);
  const chapter = CHAPTERS[at];
  const finished = (id) => done.includes(id);
  const next = () => {
    const now = [...new Set([...done, chapter.id])];
    onWalk(now);
    const after = CHAPTERS.findIndex((c, i) => i > at && !now.includes(c.id));
    if (after >= 0) setAt(after);
  };
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[16px] font-bold">{L('Strengthen it chapter by chapter', 'قوِّه فصلًا فصلًا')}</p>
        <p className="muted text-[13px] leading-5">{L(`${done.length} of ${CHAPTERS.length} sections done. Every fix goes into your document as a tracked change.`, `أُنجز ${done.length} من ${CHAPTERS.length} أقسام. كل إصلاح يدخل مستندك كتعديل متتبَّع.`)}</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={CHAPTERS.length} aria-valuenow={done.length}>
          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${(done.length / CHAPTERS.length) * 100}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 pb-1">
        {CHAPTERS.map((c, i) => (
          <button key={c.id} type="button" onClick={() => setAt(i)} aria-current={i === at}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-3 text-[13px] ${i === at ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
            {finished(c.id) && <CheckCircle2 size={14} className="text-emerald-700" aria-hidden="true" />} {i + 1}. {L(c.en, c.ar)}
          </button>
        ))}
      </div>
      <ChapterTools key={chapter.id} id={chapter.id} chapter={chapter} project={project} analysis={analysis} text={text} L={L}
        onApply={onApply} onApplyMany={onApplyMany} onCite={onCite} refsPanel={refsPanel} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={next} className="mod-solid inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold">
          <CheckCircle2 size={16} aria-hidden="true" /> {at === CHAPTERS.length - 1 ? L('Done', 'تم') : L('Done, next section', 'تم، القسم التالي')} <ChevronRight size={16} className="rtl:rotate-180" aria-hidden="true" />
        </button>
        <button type="button" onClick={onShow} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><FilePenLine size={16} aria-hidden="true" /> {L('See my document', 'اعرض مستندي')}</button>
      </div>
    </div>
  );
}

export function ChapterTools({ id, chapter, project, analysis, text, L, onApply, onApplyMany, onCite, refsPanel, bare = false }) {
  const max = abstractLimit(project?.id);
  const ch = useMemo(() => (['originality'].includes(id) ? null : chapterChecks(id, text, analysis, { abstractMax: max.limit, journal: max.journal })), [id, text, analysis, max.limit, max.journal]);
  const [newer, setNewer] = useState(false);
  const inserted = useContext(InsertedContext);
  if (id === 'originality') {
    return (
      <section className="space-y-2 rounded-[16px] border border-line p-3">
        <p className="text-[15px] font-semibold">{L('Originality', 'الأصالة')}</p>
        <p className="muted text-[13px] leading-5">{L('Your text compared with the papers in your reference list first, then with similar papers on your topic.', 'نصك مقارنًا بأوراق قائمة مراجعك أولًا، ثم بأوراق مشابهة في موضوعك.')}</p>
        <Originality project={project} analysis={analysis} text={text} L={L} onApply={onApply} onCite={onCite} />
      </section>
    );
  }
  if (id === 'references') {
    const sections = splitSections(text);
    return (
      <section className="space-y-3 rounded-[16px] border border-line p-3">
        {refsPanel !== null && <p className="text-[15px] font-semibold">{L('References', 'المراجع')}</p>}
        {refsPanel}
        <p className="text-[14px] font-semibold">{L('Citations in the text and the list', 'الاستشهادات في النص والقائمة')}</p>
        <AuditFix analysis={analysis} sections={sections} text={text} L={L} onApply={onApply} />
      </section>
    );
  }
  const missingParts = ch.items.filter((i) => !i.ok && i.draft);
  const missingItems = ch.checklist.filter((i) => !i.found);
  const keywordsMissing = id === 'abstract' && ch.items.some((i) => i.id === 'keywords' && !i.ok);
  const drafts = [
    ...missingParts.map((i) => ({ key: `part:${id}:${i.id}`, en: i.en, ar: i.ar, section: i.section, text: i.draft })),
    ...missingItems.map((i) => ({ key: `${ch.guideline}:${i.n}`, n: i.n, en: i.en, ...checklistDraft(i) })),
  ];
  if (keywordsMissing) {
    const kw = suggestKeywords({ title: analysis.facts?.title, abstract: ch.text, text, design: analysis.design, places: analysis.facts?.places || [] });
    drafts.push({ key: 'part:abstract:keywords', en: 'Keywords', ar: 'الكلمات المفتاحية', section: 'abstract', kind: 'keywords', text: `Keywords: ${kw.slice(0, 6).join('; ')}` });
  }
  const left = drafts.filter((d) => !inserted?.has(d.key)).length;
  const since = new Date().getFullYear() - 5;
  const cites = ['introduction', 'discussion'].includes(id);
  return (
    <section className="space-y-4 rounded-[16px] border border-line p-3">
      <div>
        {!bare && <p className="text-[15px] font-semibold">{L(chapter.en, chapter.ar)}</p>}
        {!ch.present && <p className="mt-1 text-[13px] leading-5 text-amber-700">{L(`I could not find a ${chapter.en.toLowerCase()} heading. If your paper has one under another name, the checks below may be incomplete; drafts still go in at the right place or at the end.`, `لم أجد عنوانًا لهذا القسم. إن كان بعنوان آخر فقد تكون الفحوص ناقصة؛ والمسودات تُضاف في مكانها أو في النهاية.`)}</p>}
        {ch.present && <p className="muted text-[12px]">{L(`${ch.words.toLocaleString()} words`, `${ch.words.toLocaleString()} كلمة`)}{ch.checklist.length ? ` · ${ch.guideline}` : ''}</p>}
      </div>

      <div className="space-y-2">
        <p className="text-[14px] font-semibold">{L('What this section needs', 'ما يحتاجه هذا القسم')}</p>
        <ul className="space-y-1.5">
          {[...ch.items.map((i) => ({ k: `part:${id}:${i.id}`, ok: i.ok, en: i.id === 'length' && i.words ? `${i.en} (now ${i.words})` : i.en, ar: i.ar })),
            ...ch.checklist.map((i) => ({ k: `${ch.guideline}:${i.n}`, ok: i.found, en: `${ch.guideline} ${i.n}: ${i.en}`, ar: `${ch.guideline} ${i.n}: ${i.en}` }))].map((r) => (
            <li key={r.k} className="flex items-start gap-2 text-[13px] leading-5">
              {r.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Done', 'موجود')} />
                : inserted?.has(r.k) ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Added', 'أُضيف')} />
                  : <CircleDashed size={16} className="mt-0.5 shrink-0 text-amber-600" aria-label={L('Missing', 'ناقص')} />}
              <span className="min-w-0 flex-1">{L(r.en, r.ar)}{!r.ok && inserted?.has(r.k) && <span className="ms-1 text-[12px] font-semibold text-emerald-700">· {L('added', 'أُضيف')}</span>}</span>
            </li>
          ))}
        </ul>
        {id === 'abstract' && <AbstractTools ch={ch} L={L} onApply={onApply} />}
        {drafts.length > 0 && <DraftList items={drafts} text={text} guideline={ch.guideline} onApply={onApply} onApplyMany={onApplyMany} L={L}
          title={left ? L(`${left} to add, each drafted for the right place`, `${left} للإضافة، كل منها مكتوب لمكانه`) : L('All added to your document', 'أُضيفت كلها إلى مستندك')} />}
      </div>

      {(cites || ch.cites.count > 0) && (
        <div className="space-y-2">
          <p className="text-[14px] font-semibold">{L('Citations', 'الاستشهادات')}</p>
          <p className="text-[13px] leading-5">
            {ch.cites.count
              ? L(`${ch.cites.count} ${ch.cites.count === 1 ? 'source' : 'sources'} cited here${ch.cites.dated ? `, ${ch.cites.recent} of them from ${since} on` : ''}.`, `${ch.cites.count} مصادر مستشهد بها هنا${ch.cites.dated ? `، منها ${ch.cites.recent} من ${since} فصاعدًا` : ''}.`)
              : L('No citations found in this section.', 'لا استشهادات في هذا القسم.')}
          </p>
          {ch.claims.length > 0 && (
            <>
              <button type="button" onClick={() => openPanel('sources')} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-start text-[14px]"><Search size={15} aria-hidden="true" /> {L(`See sources for ${ch.claims.length} ${ch.claims.length === 1 ? 'sentence' : 'sentences'} here`, `اعرض مصادر لـ${ch.claims.length} جمل هنا`)}</button>
            </>
          )}
          {cites && (newer
            ? <NewerPapers query={topicQuery(analysis.facts?.title || '', 0, analysis.facts?.places || [])} since={since} body={ch.text} section={id} onCite={onCite} L={L} />
            : <button type="button" onClick={() => setNewer(true)} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><Search size={14} aria-hidden="true" /> {L('Find newer papers to cite here', 'ابحث عن أوراق أحدث للاستشهاد بها هنا')}</button>)}
        </div>
      )}

      {ch.present && (
        <AiEdits passage={ch.text} text={text} modes={MODES[id]} onApplyMany={onApplyMany} L={L} label={L('Language and content', 'اللغة والمحتوى')} />
      )}
    </section>
  );
}

/** Shorten or structure the abstract, as one tracked change. */
function AbstractTools({ ch, L, onApply }) {
  const long = ch.items.some((i) => i.id === 'length' && !i.ok && i.words > i.max);
  const max = ch.items.find((i) => i.id === 'length')?.max || 300;
  const flat = ch.items.some((i) => i.id === 'structured' && !i.ok);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [out, setOut] = useState('');
  if (!ch.present || (!long && !flat) || !hasKey()) return null;
  const run = async () => {
    setBusy(true); setError('');
    try {
      const want = [long && `at most ${max} words`, flat && 'with the headings Background, Methods, Results and Conclusion, each on its own line'].filter(Boolean).join(', ');
      setOut((await ask(`Rewrite this abstract of a medical study ${want}. Keep every number and the main finding; add nothing that is not in it. Reply with the abstract only, as plain text.\n\n${ch.text.slice(0, 8000)}`)).trim().replace(/\*\*/g, ''));
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      {!out && (
        <button type="button" disabled={busy} onClick={run} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
          {long && flat ? L('Shorten and structure it', 'اختصره ونظّمه') : long ? L(`Shorten it to ${max} words`, `اختصره إلى ${max} كلمة`) : L('Give it headings', 'أضف له عناوين')}
        </button>
      )}
      <ErrorNote error={error} />
      {out && (
        <>
          <textarea value={out} onChange={(e) => setOut(e.target.value)} rows={8} dir="auto" className="input w-full text-[13px] leading-5" />
          <InsertButton fix={{ kind: 'section', section: 'abstract', text: out, old: ch.text, why: 'Abstract rewritten' }} onApply={onApply} L={L} label={L('Replace the abstract', 'استبدل الملخص')} />
        </>
      )}
    </div>
  );
}
