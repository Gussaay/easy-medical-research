import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Loader2, Sparkles } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from '../ui.jsx';
import { useStore } from '../../lib/store.js';
import { hasKey, reviewerResponse } from '../../lib/ai.js';
import { saveToDevice } from '../../lib/saveFile.js';
import { STATES, responseGaps, responseLetter, splitComments } from '../../lib/responseBuilder.js';

// Point-by-point response to reviewer or examiner comments. The user writes each
// reply; the app splits the comments, tracks each decision and lays out the letter.
export default function ReviewerReply() {
  const [saved, setSaved] = useStore('responseBuilder', { title: '', raw: '', answers: {} });
  const [note, setNote] = useState('');
  const { title = '', raw = '', answers = {} } = saved;
  const set = (patch) => setSaved({ ...saved, ...patch });
  const points = useMemo(() => splitComments(raw), [raw]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The draft uses only the changes you marked and the replies you wrote: nothing else is claimed.
  const draftReplies = async () => {
    setBusy(true); setError(''); setDraft('');
    const changes = points.map((p, i) => { const a = answers[p.id] || {}; return a.state && a.state !== 'open' ? `Comment ${i + 1}: ${STATES[a.state]}. ${a.reply || ''} ${a.where || ''}` : ''; }).filter(Boolean).join('\n');
    try { setDraft(await reviewerResponse(raw, changes || 'None recorded yet.')); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const setAnswer = (id, patch) => set({ answers: { ...answers, [id]: { ...(answers[id] || {}), ...patch } } });
  const gaps = responseGaps(points, answers);
  const letter = responseLetter(points, answers, { title });
  const done = points.filter((p) => answers[p.id]?.state && answers[p.id].state !== 'open').length;

  return (
    <>
      <section className="card space-y-3">
        <p className="muted text-[13px]">For journal reviewers or thesis examiners. Paste the comments; each numbered or bulleted line becomes a point, and a heading like "Reviewer 2" starts a new reviewer. You write each reply. For your supervisor's comments on the thesis, use <Link className="font-semibold text-brand-700 underline" to="/comments?part=supervisor&tab=feedback">My supervisor</Link>.</p>
        <label className="block text-[13px] font-semibold">Paper or thesis title
          <input className="input mt-1 w-full" dir="auto" value={title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="block text-[13px] font-semibold">The comments
          <textarea className="input mt-1 w-full" rows={6} dir="auto" value={raw} onChange={(e) => set({ raw: e.target.value })} placeholder={'Reviewer 1\n1. The sample size is not justified.\n2. ...'} />
        </label>
      </section>

      {points.length > 0 && (
        <section className="space-y-2.5">
          <p className="eyebrow px-1">{points.length} points, {done} decided</p>
          {points.map((p, i) => {
            const a = answers[p.id] || {};
            return (
              <div key={p.id} className="card space-y-2">
                {p.who && <p className="muted text-[12px] font-semibold">{p.who}</p>}
                <p className="text-[14px]" dir="auto"><b>Comment {i + 1}.</b> {p.text}</p>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Decision on comment ${i + 1}`}>
                  {Object.entries(STATES).map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={(a.state || 'open') === id} className={`chip !min-h-[32px] !px-2.5 text-[12px] ${(a.state || 'open') === id ? 'chip-on' : ''}`} onClick={() => setAnswer(p.id, { state: id })}>{label}</button>
                  ))}
                </div>
                <textarea className="input w-full" rows={2} dir="auto" value={a.reply || ''} onChange={(e) => setAnswer(p.id, { reply: e.target.value })} placeholder={a.state === 'notChanged' ? 'Why you kept it as it is, politely and with your reason' : 'Your reply'} />
                {(a.state === 'changed' || a.state === 'partly') && <input className="input w-full" dir="auto" value={a.where || ''} onChange={(e) => setAnswer(p.id, { where: e.target.value })} placeholder="Where: page, section or line" />}
              </div>
            );
          })}
        </section>
      )}

      {points.length > 0 && (
        <section className="card space-y-2">
          <p className="text-[15px] font-bold">Before you send</p>
          {gaps.length ? <ul className="list-disc space-y-1 ps-5 text-[13px] text-amber-800">{gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className="text-[13px] font-semibold text-green-700">Every point has a decision and a reply.</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <CopyButton text={letter} label="Copy the letter" />
            <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={async () => setNote(await saveToDevice(new Blob([letter], { type: 'text/plain' }), 'response-to-comments.txt'))}><Download size={14} /> Save as a file</button>
          </div>
          {note && <p className="muted text-[12px]">{note}</p>}
        </section>
      )}

      {points.length > 0 && hasKey() && (
        <details className="card">
          <summary className="cursor-pointer text-[14px] font-semibold">Let the AI draft the replies</summary>
          <div className="mt-2 space-y-2">
            <p className="muted text-[13px]">It is given the comments, and the decisions and replies you wrote above. Check every sentence before you use it.</p>
            <button type="button" className="btn-soft min-h-[44px]" disabled={busy} onClick={draftReplies}>{busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />} Draft the replies</button>
            <ErrorNote error={error} />
            {draft && <><AiText text={draft} save label="Response to reviewers" /><CopyButton text={draft} label="Copy" /></>}
          </div>
        </details>
      )}
    </>
  );
}
