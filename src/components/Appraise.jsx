import { useEffect, useState } from 'react';
import { FileSearch, Loader2 } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from './ui.jsx';
import { AiLockedNote, useAiReady } from './AiLocked.jsx';
import { FromPaper } from './FromPaper.jsx';
import { appraiseText } from '../lib/ai.js';
import { usePaper, useFill } from '../lib/paper.js';
import { useStore } from '../lib/store.js';
import { useDraft } from '../lib/toolwork.js';

// What the appraisal reads from the project's own paper: title, abstract and methods.
const appraisable = (p) => [p.title, p.abstract, p.methods].filter(Boolean).join('\n\n');

/** A structured critical appraisal: PICO, risks of bias, a verdict on validity, and how it applies. */
export default function Appraise({ start = '' }) {
  const aiReady = useAiReady();
  const [text, setText] = useDraft('studio:text2');
  const [library] = useStore('library', []);
  const paper = usePaper();
  useFill(start ? null : paper, text, setText, appraisable);
  // Opened from one paper in the Library: that paper is what is appraised.
  const picked = library.find((p) => p.id === start);
  useEffect(() => { if (picked) setText(`${picked.title}\n\n${picked.abstract || ''}`.trim()); }, [picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setOut('');
    try { setOut(await appraiseText(text)); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        {library.some((p) => p.abstract) && (
          <select
            className="input"
            defaultValue={picked?.abstract ? picked.id : ''}
            onChange={(e) => {
              const p = library.find((x) => x.id === e.target.value);
              if (p) setText(`${p.title}\n\n${p.abstract}`);
            }}
          >
            <option value="">…or pick a saved paper</option>
            {library.filter((p) => p.abstract).map((p) => (
              <option key={p.id} value={p.id}>{p.title.slice(0, 70)}…</option>
            ))}
          </select>
        )}
        <FromPaper paper={paper} value={text} set={setText} pick={appraisable} what="abstract and methods" whatAr="الملخص والطريقة" />
        <textarea
          className="input min-h-[180px] leading-relaxed"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste the abstract or text to appraise…"
        />
        {aiReady ? (
          <button className="btn-primary w-full" disabled={text.trim().length < 120 || busy} onClick={run}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <FileSearch size={18} />}
            Appraise critically
          </button>
        ) : <AiLockedNote />}
        <ErrorNote error={error} />
      </div>
      {out && (
        <section className="card animate-rise space-y-3">
          <AiText text={out} save />
          <CopyButton text={out} label="Copy appraisal" />
        </section>
      )}
    </div>
  );
}
