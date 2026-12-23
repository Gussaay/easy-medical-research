import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BookOpenCheck, ListTree, MessageCircleQuestion } from 'lucide-react';
import { Fold } from './ReadingParts.jsx';
import { useThesisPart } from '../lib/thesisStore.js';
import { catalogueCheck, chapterKind, refsPerPart, sectionPrompts, sourceLine, themeOutline } from '../lib/thesisWriting.js';

// Open and scroll to a section when the link names it (/thesis#coach).
function useAnchor(id) {
  const { hash } = useLocation();
  const ref = useRef(null);
  const hit = hash === `#${id}`;
  useEffect(() => { if (hit) ref.current?.scrollIntoView?.({ block: 'start' }); }, [hit]);
  return [ref, hit];
}

// A section that starts closed but opens when a link names it, also on the same page.
function useAnchoredOpen(id) {
  const [ref, hit] = useAnchor(id);
  const [open, setOpen] = useState(hit);
  useEffect(() => { if (hit) setOpen(true); }, [hit]);
  return [ref, open, setOpen];
}

// Questions to answer while writing a chapter, and the "not enough sources" line.
// Answering the questions is writing; it never counts as a check.
export function ChapterPrompts({ chapter }) {
  const [open, setOpen] = useState(false);
  const prompts = sectionPrompts(chapter.title);
  const line = sourceLine(chapter.title, chapter.body);
  if (!prompts.length && !line) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {line && (
        <p className={`text-[12px] font-semibold ${line.enough ? 'text-emerald-700' : 'text-amber-700'}`}>
          {line.enough
            ? `${line.count} sources cited in this chapter.`
            : `Not enough sources yet: ${line.count} cited, and a chapter like this usually rests on at least ${line.need}.`}
        </p>
      )}
      {prompts.length > 0 && (
        <button type="button" className="inline-flex items-center gap-1 text-[13px] font-bold text-brand-800 underline" onClick={() => setOpen(!open)}>
          <MessageCircleQuestion size={14} /> {open ? 'Hide the questions' : `Questions this chapter should answer (${prompts.length})`}
        </button>
      )}
      {open && (
        <ul className="list-disc space-y-1 ps-5 text-[13px]">
          {prompts.map(([en]) => <li key={en}>{en}</li>)}
          <li className="muted list-none">These guide your writing. Answering them is not a check of the chapter.</li>
        </ul>
      )}
    </div>
  );
}

// The literature review coach: how much of the review lists one study per
// sentence, and a theme outline from the themes the user gives each paragraph.
export function LitCoach({ chapters }) {
  const [ref, open, setOpen] = useAnchoredOpen('coach');
  const [themes, setThemes] = useThesisPart('thesisThemes', {});
  const withText = chapters.filter((c) => String(c.body || '').trim());
  const guess = withText.find((c) => chapterKind(c.title) === 'literature') || withText[0];
  const [pick, setPick] = useState('');
  const chapter = withText.find((c) => c.id === pick) || guess;
  const tags = (chapter && themes[chapter.id]) || {};
  const paras = chapter ? String(chapter.body).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : [];
  const check = chapter ? catalogueCheck(chapter.body) : null;
  const outline = themeOutline(paras, tags);
  const setTag = (i, v) => setThemes({ ...themes, [chapter.id]: { ...tags, [i]: v } });

  return (
    <div id="coach" ref={ref}>
      <Fold icon={ListTree} open={open} onToggle={() => setOpen(!open)} title="Literature review coach"
        note={check ? `${check.catalogueParas} of ${check.paragraphs.length} paragraphs read as a list of studies` : 'Write the literature review first'}>
        {!chapter ? <p className="muted text-sm">Paste a chapter's text above and the coach reads it here.</p> : (
          <>
            <label className="block text-sm font-semibold">Chapter
              <select className="input mt-1" value={chapter.id} onChange={(e) => setPick(e.target.value)}>
                {withText.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
            <p className="text-sm">
              {Math.round(check.share * 100)}% of sentences start with a study ("Ahmed (2019) found…") rather than an idea.
              {check.catalogueParas ? ` ${check.catalogueParas} paragraph${check.catalogueParas === 1 ? ' reads' : 's read'} as a list of studies.` : ' No paragraph reads as a list of studies.'}
            </p>
            <p className="muted text-[13px]">A strong review groups studies by theme and ends with the gap your study fills. Give each paragraph a theme, and type "Gap" for the paragraph that names it.</p>
            <ol className="space-y-2">
              {paras.map((p, i) => {
                const c = check.paragraphs[i];
                return (
                  <li key={i} className={`rounded-2xl p-2.5 ${c?.catalogue ? 'bg-amber-50' : 'bg-slate-50'}`}>
                    <p className="text-[13px]" dir="auto">{p.slice(0, 160)}{p.length > 160 ? '…' : ''}</p>
                    {c?.catalogue && <p className="text-[12px] font-semibold text-amber-800">Reads as a list: {c.authorFirst} of {c.sentences} sentences start with a study.</p>}
                    <input className="input mt-1.5 min-h-[36px] text-sm" dir="auto" value={tags[i] || ''} placeholder="Theme of this paragraph"
                      onChange={(e) => setTag(i, e.target.value)} />
                  </li>
                );
              })}
            </ol>
            {outline.themes.length > 0 && (
              <div className="space-y-1 rounded-2xl bg-white p-3">
                <p className="text-sm font-bold">Outline by theme</p>
                <ol className="list-decimal space-y-0.5 ps-5 text-[13px]">
                  {outline.themes.map((t) => <li key={t.theme}><b>{t.theme}</b>{t.gap ? ' (last)' : ''}: paragraph {t.paragraphs.map((n) => n + 1).join(', ')}</li>)}
                </ol>
                {outline.untagged.length > 0 && <p className="muted text-[12px]">No theme yet: paragraph {outline.untagged.map((n) => n + 1).join(', ')}</p>}
                <p className="muted text-[12px]">Move the paragraphs into this order yourself. The coach suggests an order; it does not rewrite your text.</p>
              </div>
            )}
          </>
        )}
      </Fold>
    </div>
  );
}

// Which references each chapter cites, which none cites, and citations with no reference.
export function RefsReport({ chapters, references }) {
  const [ref, open, setOpen] = useAnchoredOpen('refs');
  const r = refsPerPart(chapters, references);
  const missing = r.parts.reduce((a, p) => a + p.missing.length, 0);
  return (
    <div id="refs" ref={ref}>
      <Fold icon={BookOpenCheck} open={open} onToggle={() => setOpen(!open)} title="Reference report per chapter"
        note={r.refs ? `${r.refs} reference${r.refs === 1 ? '' : 's'}, ${r.uncited.length} never cited, ${missing} citation${missing === 1 ? '' : 's'} with no reference` : 'Paste the reference list first'}>
        {!r.refs || !r.parts.length ? <p className="muted text-sm">Paste the chapters and the reference list, and the report reads them here.</p> : (
          <>
            <ul className="space-y-1.5">
              {r.parts.map((p) => (
                <li key={p.id} className={`rounded-2xl p-2.5 text-[13px] ${p.missing.length ? 'bg-red-50' : 'bg-slate-50'}`}>
                  <b>{p.title}</b>: {p.cited} citation{p.cited === 1 ? '' : 's'}
                  {p.missing.length > 0 && <span className="font-semibold text-red-700"> · no reference for {p.missing.join(', ')}</span>}
                </li>
              ))}
            </ul>
            {r.uncited.length > 0 && (
              <div className="rounded-2xl bg-amber-50 p-2.5 text-[13px]">
                <p className="font-bold">Never cited in any chapter ({r.uncited.length})</p>
                <ul className="mt-1 space-y-0.5">{r.uncited.slice(0, 15).map((x) => <li key={x.index} dir="auto">{x.number}. {x.raw.slice(0, 90)}</li>)}</ul>
              </div>
            )}
            <p className="muted text-[12px]">This compares the citations with the list. It does not check that a reference exists; Verify references does that.</p>
          </>
        )}
      </Fold>
    </div>
  );
}
