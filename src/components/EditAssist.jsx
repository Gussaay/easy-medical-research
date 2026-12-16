import { useState } from 'react';
import { Check, Loader2, SpellCheck, X } from 'lucide-react';
import { Fold } from './ReadingParts.jsx';
import { ErrorNote } from './ui.jsx';
import { AiLockedNote, AiUseNote, useAiReady } from './AiLocked.jsx';
import { ask } from '../lib/ai.js';
import { applyEdit, editPrompt, parseEdits } from '../lib/editAssist.js';

// Editing assistant: grammar, clarity and tone only. Each change is shown as
// before and after, and goes into the chapter only when the user accepts it.
// Changes that touch a number or a citation are dropped before they are shown.
export default function EditAssist({ chapters, setChapters }) {
  const ready = useAiReady();
  const [open, setOpen] = useState(false);
  const withText = chapters.filter((c) => String(c.body || '').trim());
  const [pick, setPick] = useState('');
  const chapter = withText.find((c) => c.id === pick) || withText[0];
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState(null);
  const [error, setError] = useState('');

  const run = async () => {
    if (!chapter) return;
    setBusy(true); setError(''); setEdits(null);
    try {
      const reply = await ask(editPrompt(chapter.body));
      setEdits({ chapterId: chapter.id, ...parseEdits(/^\s*NONE\s*$/i.test(reply) ? '' : reply, chapter.body), done: {} });
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const decide = (edit, accept) => {
    if (accept) setChapters(chapters.map((c) => (c.id === edits.chapterId ? { ...c, body: applyEdit(c.body, edit) } : c)));
    setEdits({ ...edits, done: { ...edits.done, [edit.id]: accept ? 'accepted' : 'skipped' } });
  };
  const left = edits ? edits.ok.filter((e) => !edits.done[e.id]).length : 0;

  return (
    <Fold icon={SpellCheck} open={open} onToggle={() => setOpen(!open)} title="Editing assistant" note={withText.length ? 'Grammar, clarity and tone; you accept each change' : 'Write a chapter first'}>
      {!withText.length ? <p className="muted text-sm">Write or paste a chapter above, then come back here.</p> : (
        <div className="space-y-2.5">
          <p className="muted text-[13px]">It edits language only. It never adds facts, numbers or references, and any change that touches a number or a citation is dropped before you see it. It is not for making text look human-written.</p>
          {withText.length > 1 && (
            <select className="input w-full" value={chapter?.id || ''} onChange={(e) => { setPick(e.target.value); setEdits(null); }} aria-label="Chapter to edit">
              {withText.map((c) => <option key={c.id} value={c.id}>{c.title || 'Untitled chapter'}</option>)}
            </select>
          )}
          {ready ? (
            <>
              <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]" disabled={busy} onClick={run}>{busy ? <Loader2 size={14} className="animate-spin" /> : <SpellCheck size={14} />} Suggest edits{withText.length > 1 ? '' : ` to ${chapter.title || 'the chapter'}`}</button>
              <AiUseNote acceptFirst />
            </>
          ) : <AiLockedNote />}
          <ErrorNote error={error} />
          {edits && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold">{edits.ok.length ? `${edits.ok.length} suggested changes, ${left} still to decide.` : 'No changes suggested.'}{edits.dropped.length ? ` ${edits.dropped.length} more were dropped because they changed a number, a citation or text that is not in the chapter.` : ''}</p>
              {edits.ok.map((e) => (
                <div key={e.id} className={`rounded-2xl p-2.5 text-[13px] ${edits.done[e.id] ? 'bg-slate-50 opacity-70' : 'bg-surface-wash'}`}>
                  <p dir="auto"><span className="text-red-700 line-through">{e.from}</span></p>
                  <p dir="auto" className="text-green-800">{e.to}</p>
                  {e.why && <p className="muted text-[12px]">{e.why}</p>}
                  {edits.done[e.id] ? <p className="mt-1 text-[12px] font-semibold">{edits.done[e.id] === 'accepted' ? 'Accepted' : 'Skipped'}</p> : (
                    <div className="mt-1.5 flex gap-2">
                      <button type="button" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]" onClick={() => decide(e, true)}><Check size={13} /> Accept</button>
                      <button type="button" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]" onClick={() => decide(e, false)}><X size={13} /> Skip</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Fold>
  );
}
