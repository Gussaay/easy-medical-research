import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ResearchTeam from '../components/ResearchTeam.jsx';
import { Loader2, Users } from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { councilCritique, councilPropose, councilSynthesize, hasKey } from '../lib/ai.js';
import { getStore, useStore, uid } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';

// Research council, inspired by ASCollab (Liu et al., NeurIPS 2026):
// heterogeneous personas propose hypotheses, peer-review each other,
// and a synthesis ranks them. Diversity beats identical agents.
// The human decides; hypotheses are proposals, not findings.
const PERSONAS = [
  {
    name: 'Dr Layla', avatar: 'avatars/layla.png', role: 'paediatric clinician',
    behaviour: 'starts from bedside problems and what would change practice tomorrow',
    color: '#B8436B',
  },
  {
    name: 'Prof. Omar', avatar: 'avatars/omar.png', role: 'epidemiologist',
    behaviour: 'thinks in populations, denominators, and confounding structures',
    color: '#24497A',
  },
  {
    name: 'Dr Sara', avatar: 'avatars/sara.png', role: 'biostatistician',
    behaviour: 'asks what is measurable, powered, and identifiable from real data',
    color: '#0E7490',
  },
  {
    name: 'Dr Karim', avatar: 'avatars/karim.png', role: 'methodological critic',
    behaviour: 'looks for bias, reverse causation, and questions already answered',
    color: '#7A4A8C',
  },
];

function CouncilBoard({ start = '' }) {
  const [topic, setTopic] = useState(start);
  const paper = usePaper();
  useFill(paper, topic, setTopic, 'title');
  const [useLibrary, setUseLibrary] = useState(true);
  const [library] = useStore('library', []);
  const [projects] = useStore('projects', []);
  // The council reads the same papers the Library shows for this project (review of 1.0.56:
  // it read every folder and counted only papers with abstracts, so its number matched nothing).
  const folderId = paper?.projectId || getStore('activeProject', null);
  const folder = projects.find((p) => p.id === folderId) || null;
  const folderPapers = library.filter((p) => (p.projectId || null) === (folder ? folder.id : null));
  const withAbstract = folderPapers.filter((p) => p.abstract);
  const [sessions, setSessions] = useStore('councilSessions', []);
  const [stage, setStage] = useState('');
  const [proposals, setProposals] = useState([]);
  const [critiques, setCritiques] = useState([]);
  const [synthesis, setSynthesis] = useState('');
  const [error, setError] = useState('');

  const run = async () => {
    if (!topic.trim()) return;
    setError(''); setProposals([]); setCritiques([]); setSynthesis('');
    const papers = useLibrary ? [...withAbstract, ...folderPapers.filter((p) => !p.abstract)].slice(0, 10) : [];
    try {
      setStage('Council members are proposing hypotheses…');
      const proposed = await Promise.all(PERSONAS.map(async (persona) => ({
        persona: persona.name,
        color: persona.color,
        role: persona.role,
        text: await councilPropose(persona, topic.trim(), papers),
      })));
      setProposals(proposed);
      setStage('Peer review round — each member critiques the others…');
      const reviewed = await Promise.all(PERSONAS.map(async (persona) => ({
        persona: persona.name,
        color: persona.color,
        text: await councilCritique(persona, proposed),
      })));
      setCritiques(reviewed);
      setStage('Synthesising and ranking…');
      const final = await councilSynthesize(
        topic.trim(), proposed, reviewed.map((r) => `${r.persona}:\n${r.text}`),
      );
      setSynthesis(final);
      setSessions([{
        id: uid(),
        topic: topic.trim(),
        projectId: folder?.id || null,
        date: new Date().toISOString().slice(0, 10),
        synthesis: final,
      }, ...sessions].slice(0, 20));
    } catch (e) {
      setError(e.message);
    }
    setStage('');
  };

  return (
    <>
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          Inspired by ASCollab (NeurIPS 2026): diverse agents beat identical ones.
          Four personas propose hypotheses from different angles, peer-review each
          other, and a synthesis ranks them. Hypotheses are proposals, not findings —
          you are the final judge.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {PERSONAS.map((persona) => (
            <span key={persona.name} className="chip !py-1 ps-1 text-white" style={{ background: persona.color }}>
              <img src={persona.avatar} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white/60" />
              {persona.name} · {persona.role}
            </span>
          ))}
        </div>
        <FromPaper paper={paper} value={topic} set={setTopic} pick="title" what="title" whatAr="العنوان" />
        <input className="input" value={topic}
          placeholder="Topic, e.g. zinc and childhood diarrhoea in Sudan"
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && run()} />
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={useLibrary}
            onChange={(e) => setUseLibrary(e.target.checked)} />
          Ground in {folder ? `the papers of ${folder.name || 'this project'}` : 'my saved papers'} ({folderPapers.length === 1 ? '1 paper' : `${folderPapers.length} papers`}, {withAbstract.length} with abstracts; the first 10 are read)
        </label>
        <button className="btn-primary w-full" disabled={!topic.trim() || Boolean(stage)} onClick={run}>
          {stage ? <Loader2 size={18} className="animate-spin" /> : <Users size={18} />}
          Convene the council
        </button>
        {stage && <p className="text-sm font-bold text-brand-700">{stage}</p>}
        <p className="muted text-[13px]">Nine AI calls on your own key per session.</p>
      </section>

      {proposals.map((proposal) => (
        <section key={proposal.persona} className="card space-y-2">
          <p className="font-extrabold" style={{ color: proposal.color }}>
            {proposal.persona} <span className="muted font-semibold">· {proposal.role}</span>
          </p>
          <AiText text={proposal.text} />
        </section>
      ))}

      {critiques.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer font-extrabold">Peer review round</summary>
          <div className="mt-3 space-y-4">
            {critiques.map((critique) => (
              <div key={critique.persona}>
                <p className="font-extrabold" style={{ color: critique.color }}>{critique.persona} reviewing</p>
                <AiText text={critique.text} />
              </div>
            ))}
          </div>
        </details>
      )}

      {synthesis && (
        <section className="card space-y-2 bg-brand-50">
          <h3 className="text-lg font-extrabold">Council synthesis</h3>
          <AiText text={synthesis} save label="Synthesis" />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={synthesis} label="Copy synthesis" />
            {folder && <Link to="/proposal?step=question" className="btn-soft min-h-[40px] px-3 text-sm">Back to my question</Link>}
          </div>
        </section>
      )}

      {sessions.length > 0 && (
        <section className="card space-y-2">
          <h3 className="font-extrabold">Past sessions (shared memory)</h3>
          {sessions.slice(0, 5).map((session) => (
            <details key={session.id} className="rounded-2xl bg-slate-50 p-3">
              <summary className="cursor-pointer text-sm font-bold">
                {session.date} · {session.topic}
              </summary>
              <div className="mt-2"><AiText text={session.synthesis} /></div>
            </details>
          ))}
        </section>
      )}
    </>
  );
}

// Two ways to use the council: the research team answers a question from papers,
// the hypothesis council proposes new questions.
export default function Council() {
  const [params] = useSearchParams();
  const [team, setTeam] = useState(params.get('team') === '1');
  return (
    <Page pick="paper" title="Research council" subtitle={team ? 'Scout, Synthesis and Critic answer from papers' : 'Four minds propose, critique, and rank hypotheses'}>
      <div className="flex gap-2" role="radiogroup" aria-label="Kind of work">
        <button type="button" role="radio" aria-checked={team} className={`chip flex-1 justify-center ${team ? 'chip-on' : ''}`} onClick={() => setTeam(true)}>Research team</button>
        <button type="button" role="radio" aria-checked={!team} className={`chip flex-1 justify-center ${!team ? 'chip-on' : ''}`} onClick={() => setTeam(false)}>Hypothesis council</button>
      </div>
      {team ? <ResearchTeam start={params.get('q') || ''} /> : <CouncilBoard start={params.get('q') || ''} />}
    </Page>
  );
}
