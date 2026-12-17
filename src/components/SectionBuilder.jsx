import { useState } from 'react';
import { Check, FileDown, Loader2, Sparkles } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { REVIEW_TYPES, assembleReview, citationChips, reviewType, splitVerified, startOutline, projectInstructions } from '../lib/reviewBuilder.js';
import { reviewSection, verifyAgainstSources } from '../lib/ai.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';
import { ErrorNote } from './ui.jsx';

const short = (p) => {
  const a = (p.authors || [])[0];
  const name = typeof a === 'string' ? a : a?.family || 'Unknown';
  return `${name}${(p.authors || []).length > 1 ? ' et al.' : ''} ${p.year || 'n.d.'}`;
};

/** In-text citations of a draft as chips: green when the paper is among the section's papers, red when not. */
export function CitationChips({ text, papers }) {
  const [open, setOpen] = useState('');
  const chips = citationChips(text, papers);
  if (!chips.length) return <p className="muted text-[13px] font-semibold">No in-text citations found in this draft.</p>;
  const shown = chips.find((c) => c.label === open);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button key={c.label} type="button" onClick={() => setOpen(open === c.label ? '' : c.label)}
            className={`rounded-full px-2.5 py-1 text-[12px] font-bold ${c.paper ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
            {c.label}{c.paper ? '' : ' · not in this section\'s papers'}
          </button>
        ))}
      </div>
      {shown && (
        <div className="rounded-xl bg-white/80 p-2.5 text-[13px]">
          {shown.paper ? (
            <>
              <p className="font-bold" dir="auto">{shown.paper.title}</p>
              <p className="mt-1">{shown.quote ? <>From its abstract: “{shown.quote}”</> : 'No sentence in its abstract closely matches the sentence citing it. Check this citation by hand.'}</p>
            </>
          ) : <p>This citation does not match any paper chosen for this section. Remove it, or add the paper and draft again.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Outline-first review builder: pick a review type, pick the papers for each
 * section, draft one section at a time from those papers only, check it, then
 * approve it. Only approved sections go into the Word file.
 */
export default function SectionBuilder({ papers, topic, styleName, projectId }) {
  const [state, setState] = useStore(`reviewBuilder:${projectId || 'none'}`, { type: 'thematic', title: '', sections: [] });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const type = reviewType(state.type);
  const title = state.title || topic || 'Literature review';
  const byId = new Map(papers.map((p) => [p.id, p]));
  const update = (id, change) => setState((s) => ({ ...s, sections: s.sections.map((x) => (x.id === id ? { ...x, ...change } : x)) }));
  const hasInstructions = Boolean(projectInstructions(projectId));

  const draft = async (section) => {
    const chosen = section.paperIds.map((id) => byId.get(id)).filter(Boolean);
    if (!chosen.length) { setError('Choose at least one paper for this section.'); return; }
    setBusy(section.id); setError('');
    try {
      const raw = await reviewSection({ topic: title, type, heading: section.heading, purpose: section.purpose, papers: chosen, styleName, projectId });
      const checked = splitVerified(await verifyAgainstSources(raw, chosen));
      update(section.id, { draft: checked.draft, changes: checked.changes, approved: false });
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const approved = state.sections.filter((s) => s.approved && s.draft.trim());

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Review type">
        {REVIEW_TYPES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={state.type === t.id}
            className={`chip ${state.type === t.id ? 'chip-on' : ''}`} onClick={() => setState((s) => ({ ...s, type: t.id }))}>{t.en}</button>
        ))}
      </div>
      <p className="muted text-[13px]">{type.how}</p>
      <input className="input" value={state.title} onChange={(e) => setState((s) => ({ ...s, title: e.target.value }))} placeholder={topic || 'Review title'} />
      {hasInstructions && <p className="text-[13px] font-semibold text-brand-800">This project's standing instructions are added to every draft.</p>}
      <button className="btn-soft w-full" disabled={papers.length < 1 || Boolean(busy)}
        onClick={() => { setState((s) => ({ ...s, sections: startOutline(s.type, papers.map((p) => p.id)) })); setNote(''); }}>
        <Sparkles size={16} /> {state.sections.length ? `Start again with the ${type.en.toLowerCase()} outline` : `Start the ${type.en.toLowerCase()} outline`}
      </button>
      <ErrorNote error={error} />
      {state.sections.map((s, i) => {
        const sectionPapers = s.paperIds.map((id) => byId.get(id)).filter(Boolean);
        return (
          <div key={s.id} className={`space-y-2 rounded-[16px] border p-3 ${s.approved ? 'border-emerald-300 bg-emerald-50/40' : 'border-line'}`}>
            <input className="input font-bold" dir="auto" value={s.heading} aria-label={`Section ${i + 1} heading`} onChange={(e) => update(s.id, { heading: e.target.value })} />
            <p className="muted text-[13px]">{s.purpose}</p>
            <div className="flex flex-wrap gap-1.5" aria-label="Papers for this section">
              {papers.map((p) => {
                const on = s.paperIds.includes(p.id);
                return (
                  <button key={p.id} type="button" title={p.title} aria-pressed={on}
                    className={`rounded-full px-2.5 py-1 text-[12px] font-bold ${on ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                    onClick={() => update(s.id, { paperIds: on ? s.paperIds.filter((x) => x !== p.id) : [...s.paperIds, p.id], approved: false })}>
                    {short(p)}
                  </button>
                );
              })}
            </div>
            <button className="btn-primary w-full" disabled={Boolean(busy) || !sectionPapers.length} onClick={() => draft(s)}>
              {busy === s.id ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {s.draft ? 'Draft again from these papers' : `Draft from ${sectionPapers.length} paper${sectionPapers.length === 1 ? '' : 's'}`}
            </button>
            {s.draft && (
              <>
                <textarea className="input min-h-[160px] text-sm leading-relaxed" value={s.draft} dir="auto"
                  onChange={(e) => update(s.id, { draft: e.target.value, approved: false })} />
                <CitationChips text={s.draft} papers={sectionPapers} />
                {s.changes && (
                  <details className="text-[13px]"><summary className="cursor-pointer font-bold text-brand-800">What the citation check changed</summary><p className="mt-1 whitespace-pre-wrap">{s.changes}</p></details>
                )}
                <button className={`w-full ${s.approved ? 'btn-soft' : 'btn-primary'}`} onClick={() => update(s.id, { approved: !s.approved })}>
                  <Check size={16} /> {s.approved ? 'Approved. Tap to take back' : 'Approve this section'}
                </button>
              </>
            )}
          </div>
        );
      })}
      {state.sections.length > 0 && (
        <button className="btn-primary w-full" disabled={!approved.length} onClick={async () => {
          const md = assembleReview({ title, sections: state.sections, papers });
          setNote(await saveToDevice(markdownToDocx(md, title), `${title.replace(/[^\w؀-ۿ]+/g, '-').slice(0, 40) || 'review'}.docx`));
        }}>
          <FileDown size={16} /> Save {approved.length} approved section{approved.length === 1 ? '' : 's'} (Word)
        </button>
      )}
      {note && <p className="text-sm font-semibold text-brand-800">{note}</p>}
    </div>
  );
}
