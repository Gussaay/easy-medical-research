import { useState } from 'react';
import { CircleAlert, CircleCheck, Loader2, Search, ShieldCheck, PenLine } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from './ui.jsx';
import { AiLockedNote, AiUseNote, useAiReady } from './AiLocked.jsx';
import { ask } from '../lib/ai.js';
import { useStore, uid } from '../lib/store.js';
import { plainText } from '../lib/plainText.js';
import { searchEuropePmc, searchPubMed, tryTwice } from '../lib/sources.js';
import { kindInfo, mergePapers, rankPapers } from '../lib/answers.js';
import { paperFits, questionFacts } from '../../agent-functions/core/fit.js';
import { hasHealthSubject } from '../../agent-functions/core/scope.js';
import { critique, synthesisPrompt } from '../lib/team.js';

const STEPS = [
  { id: 'scout', icon: Search, name: 'Scout', say: 'finds on-topic papers in PubMed and Europe PMC' },
  { id: 'synthesis', icon: PenLine, name: 'Synthesis', say: 'writes from those papers only, citing each one' },
  { id: 'critic', icon: ShieldCheck, name: 'Critic', say: 'checks every citation and number against the papers' },
];

// Scout, Synthesis and Critic: one question, answered only from papers the Scout found,
// and checked line by line before the user sees it as finished. One AI call per run.
export default function ResearchTeam({ start = '' }) {
  const ready = useAiReady();
  const [topic, setTopic] = useState(start);
  const [stage, setStage] = useState('');
  const [papers, setPapers] = useState([]);
  const [text, setText] = useState('');
  const [check, setCheck] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [runs, setRuns] = useStore('teamRuns', []);

  const run = async () => {
    const q = topic.trim();
    if (!q) return;
    setError(''); setNote(''); setPapers([]); setText(''); setCheck(null);
    if (!hasHealthSubject(q)) { setError('The team only works on health questions. Try naming the condition and the age group.'); return; }
    try {
      setStage('scout');
      const settled = await Promise.allSettled([tryTwice(() => searchPubMed(q, 15)), tryTwice(() => searchEuropePmc(q, 15))]);
      const failed = settled.filter((s) => s.status === 'rejected').length;
      if (failed) setNote(`${failed} of 2 sources did not answer, so the Scout found fewer papers.`);
      const facts = questionFacts(q);
      const found = rankPapers(mergePapers(settled.filter((s) => s.status === 'fulfilled').map((s) => s.value)), { clinical: false })
        .filter((p) => p.abstract && paperFits(facts, p).ok)
        .slice(0, 8)
        .map((p) => ({ ...p, kindLabel: kindInfo(p.kind).en }));
      setPapers(found);
      if (found.length < 2) { setStage(''); setError('The Scout found fewer than two on-topic papers with abstracts, so the team stops here rather than write from too little.'); return; }
      setStage('synthesis');
      const out = await ask(synthesisPrompt(q, found));
      setText(out);
      setStage('critic');
      const c = critique(out, found);
      setCheck(c);
      setRuns([{ id: uid(), date: new Date().toISOString().slice(0, 10), topic: q, papers: found.length, ok: c.ok }, ...runs].slice(0, 20));
    } catch (e) { setError(e.message); }
    setStage('');
  };

  return (
    <>
      <section className="card space-y-3">
        <ol className="space-y-1.5">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const on = stage === s.id;
            return (
              <li key={s.id} className={`flex items-center gap-2 rounded-2xl p-2 text-[13px] ${on ? 'bg-brand-50' : 'bg-surface-wash'}`}>
                {on ? <Loader2 size={16} className="animate-spin text-brand-700" /> : <Icon size={16} className="text-brand-700" aria-hidden="true" />}
                <span><b>{i + 1}. {s.name}</b> {s.say}</span>
              </li>
            );
          })}
        </ol>
        <input className="input w-full" dir="auto" value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ready && run()} placeholder="Question, e.g. zinc for acute diarrhoea in children under five" />
        {ready ? (
          <>
            <button type="button" className="btn-primary w-full" disabled={!topic.trim() || Boolean(stage)} onClick={run}>{stage ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Ask the team</button>
            <AiUseNote acceptFirst />
          </>
        ) : <AiLockedNote keepsEn="The Scout's search still works in Literature search." />}
      </section>
      <ErrorNote error={error} />
      {note && <p className="muted px-1 text-[13px]">{note}</p>}

      {check && (
        <section className="card space-y-2">
          <p className={`flex items-center gap-1.5 text-[14px] font-bold ${check.ok ? 'text-green-700' : 'text-amber-800'}`}>
            {check.ok ? <CircleCheck size={16} /> : <CircleAlert size={16} />}
            {check.ok ? 'Critic: every sentence is cited, and every number is in a cited abstract.' : `Critic found ${[check.unsupported && `${check.unsupported} sentences with no citation`, check.badNumbers && `${check.badNumbers} with a number not in the cited abstracts`, check.unknownCites && `${check.unknownCites} citing a paper the Scout did not find`].filter(Boolean).join(', ')}. Those sentences are marked; do not use them as they are.`}
          </p>
          <div className="space-y-1.5 text-[14px] leading-6">
            {check.lines.map((l, i) => (
              <p key={i} className={l.problems.length ? 'rounded-xl bg-amber-50 p-1.5' : ''} dir="auto">
                {l.text}
                {l.problems.length > 0 && <span className="block text-[12px] font-semibold text-amber-800">Critic: {l.problems.join('; ')}</span>}
              </p>
            ))}
          </div>
          <CopyButton text={text} label="Copy the synthesis" />
          <p className="muted text-[12px]">For research and learning. It summarises the papers below and does not replace clinical judgement or your national guidelines.</p>
        </section>
      )}
      {!check && text && <section className="card"><AiText text={text} save /></section>}

      {papers.length > 0 && (
        <section className="card space-y-1.5">
          <p className="text-[14px] font-bold">Papers the Scout found ({papers.length})</p>
          <ol className="space-y-1 text-[13px]">
            {papers.map((p, i) => (
              <li key={p.id}><b>P{i + 1}</b> {p.url ? <a className="text-brand-700 underline" href={p.url} target="_blank" rel="noreferrer">{plainText(p.title)}</a> : plainText(p.title)} <span className="muted">({[p.year, p.kindLabel].filter(Boolean).join(', ')})</span></li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
