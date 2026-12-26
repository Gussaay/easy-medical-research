import { useContext, useMemo, useState } from 'react';
import { CheckCircle2, CircleDashed, Sparkles } from 'lucide-react';
import { DraftList, InsertedContext } from './FixKit.jsx';
import { AbstractRewrite, AuditFix } from './GapFix.jsx';
import { ORIGINALITY_WHY } from '../lib/originalityverdict.js';
import Originality from './Originality.jsx';
import { chapterChecks } from '../lib/chapters.js';
import { alreadyWritten, itemDraft, mainEstimate } from '../lib/itemdrafts.js';
import { suggestKeywords } from '../lib/fixes.js';
import { splitSections } from '../lib/manuscript.js';
import { abstractLimit } from '../lib/abstractLimit.js';
import { hasKey } from '../lib/ai.js';

// What one chapter of the paper still lacks, each with a draft for the right place. Citing, polishing the
// language and appraising the paper have pages of their own and are not repeated here.

export function ChapterTools({ id, chapter, project, analysis, text, L, onApply, onCite, undoer = null, refsPanel, dataset = null, outcome = '', leave = null, isLeft, bare = false }) {
  const max = abstractLimit(project?.id);
  const ch = useMemo(() => (['originality'].includes(id) ? null : chapterChecks(id, text, analysis, { abstractMax: max.limit, journal: max.journal })), [id, text, analysis, max.limit, max.journal]);
  const inserted = useContext(InsertedContext);
  if (id === 'originality') {
    return (
      <div className="space-y-3">
        <p className="text-[14px] leading-6">{L(...ORIGINALITY_WHY)}</p>
        <Originality project={project} analysis={analysis} text={text} L={L} onApply={onApply} onCite={onCite} undoer={undoer} />
      </div>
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
  // A part that is already written is not asked for again (phone test, 26 Dec 2026).
  const missingItems = ch.checklist.filter((i) => !i.found && !alreadyWritten(i, splitSections(text)));
  const keywordsMissing = id === 'abstract' && ch.items.some((i) => i.id === 'keywords' && !i.ok);
  const drafts = [
    ...missingParts.map((i) => ({ key: `part:${id}:${i.id}`, en: i.en, ar: i.ar, section: i.section, text: (id === 'abstract' && i.id === 'numbers' && dataset && outcome && mainEstimate(dataset, outcome)) || i.draft })),
    ...missingItems.map((i) => ({ key: `${ch.guideline}:${i.n}`, n: i.n, en: i.en, ...itemDraft(i, { dataset, outcome, analysis }) })),
  ];
  if (keywordsMissing) {
    const kw = suggestKeywords({ title: analysis.facts?.title, abstract: ch.text, text, design: analysis.design, places: analysis.facts?.places || [] });
    drafts.push({ key: 'part:abstract:keywords', en: 'Keywords', ar: 'الكلمات المفتاحية', section: 'abstract', kind: 'keywords', text: `Keywords: ${kw.slice(0, 6).join('; ')}` });
  }
  const left = drafts.filter((d) => !inserted?.has(d.key)).length;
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
            ...ch.checklist.map((i) => ({ k: `${ch.guideline}:${i.n}`, ok: !missingItems.includes(i), en: `${ch.guideline} ${i.n}: ${i.en}`, ar: `${ch.guideline} ${i.n}: ${i.en}` }))].map((r) => (
            <li key={r.k} className="flex items-start gap-2 text-[13px] leading-5">
              {r.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Done', 'موجود')} />
                : inserted?.has(r.k) ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Added', 'أُضيف')} />
                  : <CircleDashed size={16} className="mt-0.5 shrink-0 text-amber-600" aria-label={L('Missing', 'ناقص')} />}
              <span className="min-w-0 flex-1">{L(r.en, r.ar)}{!r.ok && inserted?.has(r.k) && <span className="ms-1 text-[12px] font-semibold text-emerald-700">· {L('added', 'أُضيف')}</span>}</span>
            </li>
          ))}
        </ul>
        {id === 'abstract' && <AbstractTools ch={ch} project={project} L={L} onApply={onApply} undoer={undoer} />}
        {drafts.length > 0 && <DraftList items={drafts} text={text} guideline={ch.guideline} onApply={onApply} L={L} leave={leave} isLeft={isLeft}
          title={left ? L(`${left} to add, each drafted for the right place`, `${left} للإضافة، كل منها مكتوب لمكانه`) : L('All added to your document', 'أُضيفت كلها إلى مستندك')} />}
      </div>

    </section>
  );
}

/** An abstract without its headings, or too long: rewritten in one go, with the same three buttons. */
function AbstractTools({ ch, project, L, onApply, undoer }) {
  const long = ch.items.some((i) => i.id === 'length' && !i.ok && i.words > i.max);
  const max = ch.items.find((i) => i.id === 'length')?.max || 300;
  const flat = ch.items.some((i) => i.id === 'structured' && !i.ok);
  const [open, setOpen] = useState(false);
  // One that is only too long is a finding of its own, on the methods and reporting page.
  if (!ch.present || !flat || !hasKey()) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Sparkles size={15} aria-hidden="true" /> {long ? L('Suggest it shorter, with headings', 'اقترحه أقصر وبعناوين') : L('Suggest it with headings', 'اقترحه بعناوين')}</button>;
  return <AbstractRewrite id="abstract-headings" abstract={ch.text} want={[long && `in at most ${max} words`, 'with the headings Background, Methods, Results and Conclusion, each on its own line'].filter(Boolean).join(', ')} project={project} L={L} onApply={onApply} undoer={undoer} onLeave={() => setOpen(false)} />;
}
