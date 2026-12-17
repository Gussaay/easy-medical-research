import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpenCheck, Calculator, ClipboardCheck, FileDown, FileText, Gavel, Loader2, Play, Plus, Rocket,
  Download, Save, Sparkles, Trash2,
} from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote, Info } from '../components/ui.jsx';
import {
  TEMPLATES, DEFAULT_PHASES, assembleDocument, buildTimeline, detectSections, litSectionOf,
  sampleSizePrevalence, sampleSizeTwoMeans, sampleSizeTwoProportions, wordCount,
} from '../lib/proposal.js';
import { sampleCorrelation, sampleDiagnostic, clusterInflate, sampleNonInferiority, sampleSurvival } from '../lib/samplesize2.js';
import {
  critiqueProposal, enhanceProposal, gapFinder, hasKey, methodologyAdvice,
  proposalSection, refineQuestion, searchStrategy,
} from '../lib/ai.js';
import { formatReference } from '../lib/citations.js';
import { saveToDevice } from '../lib/saveFile.js';
import { getStore, setStore, useStore, uid } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { RunPlan } from '../components/ReadingParts.jsx';
import { proposalReview, usePipelineLive } from '../lib/pipelinerunner.js';
import { pauseItem } from '../lib/readingrunner.js';
import { markdownToDocx } from '../lib/docx.js';
import { createProject, updateProject } from '../lib/projects.js';
import { dropDoc, ensureDoc, textKey } from '../lib/manudoc.js';
import { analyseManuscript } from '../lib/manuscript.js';
import { startPanel } from '../lib/panelrunner.js';
import SixDayPlan from '../components/SixDayPlan.jsx';

// Proposal studio: build from a template with grounded AI drafting,
// enhance an existing proposal under peer-reviewer critique, then
// turn the finished proposal into a running research project.
export default function Proposal() {
  const [proposals, setProposals] = useStore('proposals', []);
  const [library] = useStore('library', []);
  const [mode, setMode] = useState('list'); // list | build | enhance
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [aiOut, setAiOut] = useState('');
  const [aiTitle, setAiTitle] = useState('');
  const [paste, setPaste] = useState('');
  const paper = usePaper();
  useFill(paper, paste, setPaste, 'text');
  const [pasteTemplate, setPasteTemplate] = useState('thesis');
  const [calc, setCalc] = useState({ kind: 'prevalence', p: 50, margin: 5, p1: 30, p2: 20, delta: 5, sd: 10, dropout: 10, r: 0.3, sens: 90, prev: 10, clusterSize: 20, icc: 0.05, marginNI: 5, hr: 0.7, eventProb: 30 });
  const [note, setNote] = useState('');
  const navigate = useNavigate();
  const [litStep, setLitStep] = useState('');
  const litLive = usePipelineLive(current ? `proposal:${current.id}` : '-');

  const template = TEMPLATES.find((t) => t.id === current?.templateId) || TEMPLATES[0];
  const references = useMemo(
    () => library.slice(0, 30).map((p) => formatReference(p, 'vancouver')),
    [library],
  );
  const document_ = current ? assembleDocument(current, references) : '';
  const litSection = litSectionOf(template);
  const fileBase = (current?.title || 'proposal').replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proposal';

  /** The literature review from real papers only: found by the title in PubMed and Europe PMC, every sentence checked against its paper. */
  const draftFromPapers = async (section) => {
    if (!current.title.trim()) { setError('Write the proposal title first: the papers are found by it.'); return; }
    setBusy(`lit-${section.id}`); setError(''); setLitStep('search');
    try {
      const out = await proposalReview({ liveId: `proposal:${current.id}`, title: current.title.trim(), words: section.words, onStep: setLitStep });
      persist({
        ...current,
        sections: { ...current.sections, [section.id]: out.text },
        litRefs: out.refLines,
        litInfo: { found: out.found, rejected: out.rejected, papers: out.papers, cited: out.refLines.length, checked: out.checked, dropped: out.dropped, at: Date.now() },
      });
      setLitStep('done');
    } catch (e) {
      setLitStep('');
      setError(e.message === 'no-papers'
        ? 'PubMed and Europe PMC found no papers with a DOI or PubMed ID and an abstract for this title. Try a shorter title with the key terms.'
        : e.message === 'stopped' ? '' : e.message);
    }
    setBusy('');
  };

  const saveWord = async () => {
    try { setNote(await saveToDevice(markdownToDocx(document_, current.title || 'Research proposal'), `${fileBase}.docx`)); }
    catch (e) { setError(e.message); }
  };
  const savePdf = async () => {
    setBusy('pdf'); setError('');
    try {
      const { markdownPdf } = await import('../lib/docPdf.js');
      setNote(await saveToDevice(await markdownPdf(document_), `${fileBase}.pdf`));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  /** The proposal goes in front of the examiner panel, as a project of its own. */
  const facePanel = () => {
    const text = document_.trim();
    if (text.split(/\s+/).length < 80) { setError('Write a little more first: the panel needs at least 80 words.'); return; }
    let projectId = current.panelProjectId;
    if (!projectId || !getStore('projects', []).some((p) => p.id === projectId)) {
      projectId = createProject(current.title || 'Research proposal', 'enhance').id;
      persist({ ...current, panelProjectId: projectId });
    }
    const name = `${fileBase}.md`;
    setStore(textKey(projectId), text.slice(0, 400000));
    dropDoc(projectId);
    updateProject(projectId, { manuscript: { name, at: Date.now(), analysis: analyseManuscript(text, { name }), checks: null, ai: '' } });
    ensureDoc(projectId, name);
    startPanel(projectId, { fresh: true });
    navigate(`/project/${projectId}`);
  };

  const persist = (proposal) => {
    setCurrent(proposal);
    setProposals(proposals.some((p) => p.id === proposal.id)
      ? proposals.map((p) => (p.id === proposal.id ? proposal : p))
      : [proposal, ...proposals]);
  };

  const newProposal = (templateId) => {
    const proposal = {
      id: uid(),
      templateId,
      title: '',
      sections: {},
      pico: { population: '', intervention: '', comparator: '', outcome: '' },
      variables: '',
      timeline: buildTimeline(DEFAULT_PHASES).map((p) => ({ ...p, start: p.start.toISOString(), end: p.end.toISOString() })),
      budget: [],
      sampleSizeText: '',
      createdAt: Date.now(),
    };
    persist(proposal);
    setMode('build');
  };

  const runAi = async (kind, fn, title) => {
    setBusy(kind); setError(''); setAiOut(''); setAiTitle(title);
    try { setAiOut(await fn()); } catch (e) { setError(e.message); }
    setBusy('');
  };

  const draftSection = (section) => runAi(`sec-${section.id}`, async () => {
    const text = await proposalSection({
      sectionName: section.name,
      hint: section.hint,
      words: section.words,
      proposalTitle: current.title || 'Untitled proposal',
      pico: current.pico,
      existing: current.sections[section.id] || '',
      papers: library.slice(0, 12),
    });
    persist({ ...current, sections: { ...current.sections, [section.id]: text } });
    return text;
  }, `${section.name} — drafted into the section below`);

  const calcResult = () => {
    const dropout = (Number(calc.dropout) || 0) / 100;
    if (calc.kind === 'prevalence') {
      const r = sampleSizePrevalence({ p: calc.p / 100, margin: calc.margin / 100, dropout });
      return { text: `Sample size: ${r.n} participants (${r.withDropout} allowing ${calc.dropout}% non-response). ${r.formula}, 95% confidence.`, headline: `${r.withDropout} participants` };
    }
    if (calc.kind === 'proportions') {
      const r = sampleSizeTwoProportions({ p1: calc.p1 / 100, p2: calc.p2 / 100, dropout });
      return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${calc.dropout}% dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
    }
    if (calc.kind === 'correlation') {
      const n = sampleCorrelation(Number(calc.r));
      return { text: `Sample size: ${n} participants to detect correlation r = ${calc.r} (80% power, α = 0.05).`, headline: `${n} participants` };
    }
    if (calc.kind === 'diagnostic') {
      const n = sampleDiagnostic({ sensitivity: calc.sens / 100, prevalence: calc.prev / 100 });
      return { text: `Sample size: ${n} participants for sensitivity ${calc.sens}% ±10% at prevalence ${calc.prev}% (Buderer).`, headline: `${n} participants` };
    }
    if (calc.kind === 'cluster') {
      const base = sampleSizePrevalence({ p: calc.p / 100, margin: calc.margin / 100, dropout: 0 });
      const r = clusterInflate(base.n, Number(calc.clusterSize), Number(calc.icc));
      return { text: `Sample size: ${r.n} participants in ${r.clusters} clusters (design effect ${r.deff.toFixed(2)}, cluster size ${calc.clusterSize}, ICC ${calc.icc}).`, headline: `${r.n} in ${r.clusters} clusters` };
    }
    if (calc.kind === 'noninferiority') {
      const perGroup = sampleNonInferiority({ pControl: calc.p1 / 100, margin: calc.marginNI / 100 });
      return { text: `Sample size: ${perGroup} per group (${perGroup * 2} total) for non-inferiority margin ${calc.marginNI}% (one-sided α = 0.025, 80% power).`, headline: `${perGroup * 2} total (${perGroup}/group)` };
    }
    if (calc.kind === 'survival') {
      const r = sampleSurvival({ hazardRatio: Number(calc.hr), eventProbability: calc.eventProb / 100 });
      return { text: `Sample size: ${r.events} events required; ${r.n} participants at ${calc.eventProb}% event probability (HR ${calc.hr}, Freedman).`, headline: `${r.n} participants, ${r.events} events` };
    }
    const r = sampleSizeTwoMeans({ delta: Number(calc.delta), sd: Number(calc.sd), dropout });
    return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${calc.dropout}% dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
  };

  /** The proposal becomes a running project. */
  const startResearch = async () => {
    setBusy('start'); setError('');
    try {
      const projects = getStore('projects', []);
      // The proposal is written, so the project joins the Develop pathway at its next step: the data form.
      const project = { id: uid(), name: current.title || 'Research project', pathway: 'develop', createdAt: Date.now(), updated: Date.now(), guide: { start: 'proposal', index: 1, log: [{ step: 'proposal', kind: 'done' }], help: [] } };
      setStore('projects', [...projects, project]);
      const tasks = (current.timeline || []).map((phase) => ({
        task: phase.name,
        from: new Date(phase.start).toLocaleDateString(),
        to: new Date(phase.end).toLocaleDateString(),
      }));
      let strategy = '';
      if (hasKey()) {
        strategy = await searchStrategy(
          `${current.title} ${current.pico.population} ${current.pico.intervention} ${current.pico.outcome}`.trim(),
        ).catch(() => '');
        const pubmed = strategy.match(/^PUBMED:\s*(.+)$/m)?.[1]?.trim();
        if (pubmed) {
          const watches = getStore('watches', []);
          setStore('watches', [...watches, { id: uid(), query: pubmed, source: 'pubmed', lastChecked: Date.now(), seenIds: [] }]);
        }
      }
      const variables = (current.variables || '').split('\n').map((v) => v.trim()).filter(Boolean);
      setAiTitle('Research started 🚀');
      setAiOut([
        `**Project created** in your Library: “${project.name}” — save papers into it as you find them.`,
        strategy ? `**Search strategy** (also added to Watched searches on Home):\n${strategy}` : '**Search strategy**: add your Gemini key to generate one automatically, or build it in Literature.',
        `**Task timeline**:\n${tasks.map((t) => `- ${t.task}: ${t.from} → ${t.to}`).join('\n')}`,
        variables.length
          ? `**Data-collection sheet** ready below — ${variables.length} variables, one row per participant.`
          : '**Data collection**: list your variables in the builder to generate a ready CSV sheet.',
        current.templateId === 'sr'
          ? '**Register before screening**: submit this protocol to PROSPERO (health outcomes) or OSF, and record the registration ID here.'
          : '**Next**: ethics submission, then pilot your data-collection tool on 5 participants.',
      ].join('\n\n'));
      if (variables.length) {
        const csv = `participant_id,${variables.join(',')}\n`;
        setNote(await saveToDevice(new Blob([csv], { type: 'text/csv' }), 'data-collection-sheet.csv'));
      }
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const detected = paste.trim()
    ? detectSections(paste, TEMPLATES.find((t) => t.id === pasteTemplate))
    : [];

  return (
    <Page pick="paper" title="Proposal" subtitle="Build it, strengthen it, then start the research from it">
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      <div className="flex gap-2">
        {[['list', 'My proposals'], ['enhance', 'Enhance existing']].map(([id, label]) => (
          <button
            key={id}
            className={`chip ${mode === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
        {mode === 'build' && <span className="chip bg-brand-700 text-white">Building</span>}
      </div>
      {mode === 'list' && <SixDayPlan />}
      {mode === 'build' && <SixDayPlan title={current?.title || ''} />}

      {mode === 'list' && (
        <>
          <section className="card space-y-3">
            <h2 className="text-lg font-extrabold">New proposal</h2>
            <div className="grid gap-2">
              {TEMPLATES.map((t) => (
                <button key={t.id} className="btn-soft justify-between px-4" onClick={() => newProposal(t.id)}>
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </section>
          {proposals.map((p) => (
            <section key={p.id} className="card flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-extrabold">{p.title || 'Untitled proposal'}</p>
                <p className="muted text-[13px] font-semibold">
                  {TEMPLATES.find((t) => t.id === p.templateId)?.name} · {new Date(p.createdAt).toLocaleDateString()}
                </p>
              </div>
              <button className="btn-primary min-h-[42px] px-4" onClick={() => { setCurrent(p); setMode('build'); }}>
                Open
              </button>
              <button
                className="btn-ghost min-h-[42px] px-2 text-red-500"
                onClick={() => setProposals(proposals.filter((x) => x.id !== p.id))}
                aria-label="Delete proposal"
              >
                <Trash2 size={18} />
              </button>
            </section>
          ))}
        </>
      )}

      {mode === 'enhance' && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-1 text-lg font-extrabold">Enhance an existing proposal<Info title="Enhance an existing proposal">Paste it. First see which sections a reviewer expects are present or missing, then get
            a peer-reviewer critique with section scores, then a strengthened rewrite that keeps
            every fact and marks decisions only you can make.</Info></h2>
          <select className="input" value={pasteTemplate} onChange={(e) => setPasteTemplate(e.target.value)}>
            {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <FromPaper paper={paper} value={paste} set={setPaste} pick="text" what="full text" whatAr="النص الكامل" />
          <textarea
            className="input min-h-[220px]"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="Paste the full proposal text…"
          />
          {detected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {detected.map((s) => (
                <span
                  key={s.id}
                  className={`chip ${s.present ? 'bg-green-100 text-green-800' : 'bg-red-50 text-red-600'}`}
                >
                  {s.present ? '✓' : '✗'} {s.name}
                </span>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-soft px-4"
              disabled={paste.trim().length < 300 || Boolean(busy)}
              onClick={() => runAi('critique', () => critiqueProposal(paste, TEMPLATES.find((t) => t.id === pasteTemplate).name), 'Peer-reviewer critique')}
            >
              {busy === 'critique' ? <Loader2 size={17} className="animate-spin" /> : <ClipboardCheck size={17} />}
              Critique like a reviewer
            </button>
            <button
              className="btn-primary px-4"
              disabled={paste.trim().length < 300 || Boolean(busy)}
              onClick={() => runAi('enhance', () => enhanceProposal(paste), 'Strengthened proposal')}
            >
              {busy === 'enhance' ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
              Enhance it
            </button>
          </div>
        </section>
      )}

      {mode === 'build' && current && (
        <>
          <section className="card space-y-3">
            <p className="eyebrow">{template.name}</p>
            <input
              className="input text-[17px] font-bold"
              value={current.title}
              onChange={(e) => persist({ ...current, title: e.target.value })}
              placeholder="Working title — population, intervention, outcome"
            />
            <div className="grid grid-cols-2 gap-2">
              {[['population', 'P — Population'], ['intervention', 'I/E — Intervention or exposure'], ['comparator', 'C — Comparator'], ['outcome', 'O — Primary outcome']].map(([key, label]) => (
                <input
                  key={key}
                  className="input"
                  value={current.pico[key]}
                  onChange={(e) => persist({ ...current, pico: { ...current.pico, [key]: e.target.value } })}
                  placeholder={label}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-soft px-3 text-sm"
                disabled={Boolean(busy) || !current.title}
                onClick={() => runAi('refine', () => refineQuestion(current.title, current.pico), 'Question refiner + FINER check')}
              >
                {busy === 'refine' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Refine question
              </button>
              <button
                className="btn-soft px-3 text-sm"
                disabled={Boolean(busy) || !current.title}
                onClick={() => runAi('methods-advice', () => methodologyAdvice(current.title, ''), 'Methodology advisor')}
              >
                {busy === 'methods-advice' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Methodology advice
              </button>
              <button
                className="btn-soft px-3 text-sm"
                disabled={Boolean(busy) || library.length < 3}
                onClick={() => runAi('gaps', () => gapFinder(current.title || 'this topic', library.slice(0, 12)), 'Research gaps in your library')}
              >
                {busy === 'gaps' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Find the gap
              </button>
            </div>
            {library.length < 3 && (
              <p className="muted text-[13px] font-semibold">
                Save at least 3 papers in your Library and section drafting will cite them properly —
                otherwise drafts carry [cite] placeholders instead of invented references.
              </p>
            )}
          </section>

          {template.sections.map((section) => {
            const body = current.sections[section.id] || '';
            const count = wordCount(body);
            const pct = Math.min(100, Math.round((count / section.words) * 100));
            return (
              <section key={section.id} className="card space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-extrabold">{section.name}</h3>
                  <span className={`text-[13px] font-bold ${count >= section.words * 0.7 ? 'text-green-700' : 'text-slate-400'}`}>
                    {count}/{section.words} words
                  </span>
                </div>
                <p className="muted text-[13px] font-semibold">{section.hint}</p>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <textarea
                  className="input min-h-[110px]"
                  value={body}
                  onChange={(e) => persist({ ...current, sections: { ...current.sections, [section.id]: e.target.value } })}
                  placeholder="Write your notes here, then let AI draft around them — or draft first and edit."
                />
                <button
                  className="btn-soft px-3 text-sm"
                  disabled={Boolean(busy)}
                  onClick={() => draftSection(section)}
                >
                  {busy === `sec-${section.id}` ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  {body ? 'Redraft with AI' : 'Draft with AI'}
                </button>
                {section.id === litSection?.id && (
                  <div className="space-y-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-900">
                    <button className="btn-primary px-3 text-sm" disabled={Boolean(busy) || !hasKey()} onClick={() => draftFromPapers(section)}>
                      {busy === `lit-${section.id}` ? <Loader2 size={15} className="animate-spin" /> : <BookOpenCheck size={15} />}
                      Draft it from real papers (PubMed and Europe PMC)
                    </button>
                    <p className="muted text-[13px] font-semibold leading-relaxed">
                      Finds papers by your title, keeps only those with a DOI or PubMed ID, and writes from their abstracts.
                      Every sentence must quote its paper; a sentence whose words are not found in the paper is left out.
                      The references list holds only the papers the text cites.
                    </p>
                    {(busy === `lit-${section.id}` || litStep === 'done') && (
                      <RunPlan
                        title="The plan, step by step"
                        L={(en) => en}
                        live={litLive}
                        liveId={`proposal:${current.id}`}
                        onStop={busy === `lit-${section.id}` ? () => pauseItem(`proposal:${current.id}`) : null}
                        steps={[
                          { id: 'search', label: 'Search PubMed and Europe PMC by the title', state: litStep === 'search' ? 'working' : 'done' },
                          { id: 'keep', label: 'Keep papers with a DOI or PubMed ID and an abstract', state: litStep === 'search' ? 'waiting' : 'done', detail: current.litInfo && litStep === 'done' ? `${current.litInfo.found} found, ${current.litInfo.rejected} set aside for having no DOI or PubMed ID` : '' },
                          { id: 'write', label: 'Write the review, each sentence quoting its paper', state: litStep === 'write' ? 'working' : litStep === 'done' ? 'done' : 'waiting' },
                          { id: 'check', label: 'Check every quote against its paper', state: litStep === 'done' ? 'done' : 'waiting', detail: current.litInfo && litStep === 'done' ? `${current.litInfo.checked} sentences found in their papers, ${current.litInfo.dropped} left out` : '' },
                        ]}
                      />
                    )}
                    {current.litInfo && (
                      <p className="text-[13px] font-semibold text-green-800">
                        {current.litInfo.cited} papers cited, from {current.litInfo.papers} read. {current.litInfo.rejected} search results had no DOI or PubMed ID and were not used.
                        {current.litInfo.dropped ? ` ${current.litInfo.dropped} sentences were left out because their words were not found in the paper.` : ''}
                      </p>
                    )}
                    {current.litInfo && litStep === 'done' && (
                      <button className="btn-soft px-3 text-sm" disabled={Boolean(busy)} onClick={facePanel}>
                        <Gavel size={15} /> Now face the examiner panel with the whole proposal
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}

          <section className="card space-y-3">
            <h3 className="flex items-center gap-2 font-extrabold">
              <Calculator size={18} className="text-brand-700" /> Sample size calculator
            </h3>
            <div className="flex flex-wrap gap-2">
              {[['prevalence', 'Prevalence'], ['proportions', 'Two proportions'], ['means', 'Two means'], ['correlation', 'Correlation'], ['diagnostic', 'Diagnostic accuracy'], ['cluster', 'Cluster'], ['noninferiority', 'Non-inferiority'], ['survival', 'Survival']].map(([id, label]) => (
                <button
                  key={id}
                  className={`chip ${calc.kind === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                  onClick={() => setCalc({ ...calc, kind: id })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {calc.kind === 'prevalence' && (
                <>
                  <label className="text-[13px] font-bold">Expected %<input type="number" className="input mt-1" value={calc.p} onChange={(e) => setCalc({ ...calc, p: e.target.value })} /></label>
                  <label className="text-[13px] font-bold">Margin %<input type="number" className="input mt-1" value={calc.margin} onChange={(e) => setCalc({ ...calc, margin: e.target.value })} /></label>
                </>
              )}
              {calc.kind === 'proportions' && (
                <>
                  <label className="text-[13px] font-bold">Group 1 %<input type="number" className="input mt-1" value={calc.p1} onChange={(e) => setCalc({ ...calc, p1: e.target.value })} /></label>
                  <label className="text-[13px] font-bold">Group 2 %<input type="number" className="input mt-1" value={calc.p2} onChange={(e) => setCalc({ ...calc, p2: e.target.value })} /></label>
                </>
              )}
              {calc.kind === 'means' && (
                <>
                  <label className="text-[13px] font-bold">Difference Δ<input type="number" className="input mt-1" value={calc.delta} onChange={(e) => setCalc({ ...calc, delta: e.target.value })} /></label>
                  <label className="text-[13px] font-bold">SD σ<input type="number" className="input mt-1" value={calc.sd} onChange={(e) => setCalc({ ...calc, sd: e.target.value })} /></label>
                </>
              )}
              {calc.kind === 'correlation' && (
                <label className="text-[13px] font-bold">Expected r<input type="number" step="0.05" className="input mt-1" value={calc.r} onChange={(e) => setCalc({ ...calc, r: e.target.value })} /></label>
              )}
              {calc.kind === 'diagnostic' && (<>
                <label className="text-[13px] font-bold">Sensitivity %<input type="number" className="input mt-1" value={calc.sens} onChange={(e) => setCalc({ ...calc, sens: e.target.value })} /></label>
                <label className="text-[13px] font-bold">Prevalence %<input type="number" className="input mt-1" value={calc.prev} onChange={(e) => setCalc({ ...calc, prev: e.target.value })} /></label>
              </>)}
              {calc.kind === 'cluster' && (<>
                <label className="text-[13px] font-bold">Expected %<input type="number" className="input mt-1" value={calc.p} onChange={(e) => setCalc({ ...calc, p: e.target.value })} /></label>
                <label className="text-[13px] font-bold">Cluster size<input type="number" className="input mt-1" value={calc.clusterSize} onChange={(e) => setCalc({ ...calc, clusterSize: e.target.value })} /></label>
                <label className="text-[13px] font-bold">ICC<input type="number" step="0.01" className="input mt-1" value={calc.icc} onChange={(e) => setCalc({ ...calc, icc: e.target.value })} /></label>
              </>)}
              {calc.kind === 'noninferiority' && (<>
                <label className="text-[13px] font-bold">Control %<input type="number" className="input mt-1" value={calc.p1} onChange={(e) => setCalc({ ...calc, p1: e.target.value })} /></label>
                <label className="text-[13px] font-bold">NI margin %<input type="number" className="input mt-1" value={calc.marginNI} onChange={(e) => setCalc({ ...calc, marginNI: e.target.value })} /></label>
              </>)}
              {calc.kind === 'survival' && (<>
                <label className="text-[13px] font-bold">Hazard ratio<input type="number" step="0.05" className="input mt-1" value={calc.hr} onChange={(e) => setCalc({ ...calc, hr: e.target.value })} /></label>
                <label className="text-[13px] font-bold">Event prob. %<input type="number" className="input mt-1" value={calc.eventProb} onChange={(e) => setCalc({ ...calc, eventProb: e.target.value })} /></label>
              </>)}
              <label className="text-[13px] font-bold">Dropout %<input type="number" className="input mt-1" value={calc.dropout} onChange={(e) => setCalc({ ...calc, dropout: e.target.value })} /></label>
            </div>
            <div className="flex items-center gap-3">
              <p className="text-lg font-extrabold text-brand-800">{calcResult().headline}</p>
              <button
                className="btn-soft px-3 text-sm"
                onClick={() => persist({ ...current, sampleSizeText: calcResult().text })}
              >
                Insert into proposal
              </button>
            </div>
            {current.sampleSizeText && <p className="muted text-sm font-semibold">{current.sampleSizeText}</p>}
          </section>

          <section className="card space-y-2">
            <h3 className="flex items-center gap-1 font-extrabold">Registration export (PROSPERO / PACTR)<Info title="Registration export (PROSPERO / PACTR)">Fields registries ask for, assembled from this proposal. Paste into the registry form.</Info></h3>
            <CopyButton label="Copy registration fields" text={[
              `Title: ${current.title || ''}`,
              `Research question: ${current.question || ''}`,
              `Population: ${current.pico?.population || ''}`,
              `Intervention/exposure: ${current.pico?.intervention || ''}`,
              `Comparator: ${current.pico?.comparator || ''}`,
              `Outcome: ${current.pico?.outcome || ''}`,
              `Sample size: ${current.sampleSizeText || 'see proposal'}`,
              'Databases: PubMed, Embase, Cochrane Library, ClinicalTrials.gov (adjust)',
              'Risk of bias: RoB 2 / ROBINS-I / Newcastle-Ottawa as appropriate',
              'Synthesis: random-effects meta-analysis where studies are comparable',
            ].join('\n')} />
          </section>

          <section className="card space-y-3">
            <h3 className="font-extrabold">Timeline</h3>
            {(current.timeline || []).map((phase, i) => (
              <div key={phase.name} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 font-semibold">{phase.name}</span>
                <span className="muted shrink-0 text-[13px] font-semibold">
                  {new Date(phase.start).toLocaleDateString()} → {new Date(phase.end).toLocaleDateString()}
                </span>
                <input
                  type="number"
                  min="1"
                  className="input w-16 shrink-0 px-2 py-1.5 text-center"
                  value={phase.months}
                  onChange={(e) => {
                    const phases = current.timeline.map((p, j) => (j === i ? { ...p, months: Math.max(1, Number(e.target.value) || 1) } : p));
                    persist({
                      ...current,
                      timeline: buildTimeline(phases, new Date(current.timeline[0].start))
                        .map((p) => ({ ...p, start: p.start.toISOString(), end: p.end.toISOString() })),
                    });
                  }}
                />
                <span className="muted shrink-0 text-[13px] font-bold">mo</span>
              </div>
            ))}
          </section>

          <section className="card space-y-3">
            <h3 className="font-extrabold">Budget</h3>
            {(current.budget || []).map((item, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className="input flex-1" value={item.name} placeholder="Item"
                  onChange={(e) => persist({ ...current, budget: current.budget.map((b, j) => (j === i ? { ...b, name: e.target.value } : b)) })}
                />
                <input
                  type="number" className="input w-20" value={item.qty} placeholder="Qty"
                  onChange={(e) => persist({ ...current, budget: current.budget.map((b, j) => (j === i ? { ...b, qty: e.target.value } : b)) })}
                />
                <input
                  type="number" className="input w-24" value={item.cost} placeholder="Unit cost"
                  onChange={(e) => persist({ ...current, budget: current.budget.map((b, j) => (j === i ? { ...b, cost: e.target.value } : b)) })}
                />
                <button
                  className="btn-ghost px-2 text-red-500"
                  onClick={() => persist({ ...current, budget: current.budget.filter((_, j) => j !== i) })}
                  aria-label="Remove item"
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <button
                className="btn-soft px-3 text-sm"
                onClick={() => persist({ ...current, budget: [...(current.budget || []), { name: '', qty: 1, cost: 0 }] })}
              >
                <Plus size={15} /> Add item
              </button>
              <p className="font-extrabold">
                Total: {(current.budget || []).reduce((acc, b) => acc + (Number(b.qty) || 0) * (Number(b.cost) || 0), 0).toLocaleString()}
              </p>
            </div>
          </section>

          <section className="card space-y-3">
            <h3 className="flex items-center gap-1 font-extrabold">Variables for data collection<Info title="Variables for data collection">One per line — becomes your data-collection sheet when you start.</Info></h3>
            <textarea
              className="input min-h-[90px] font-mono text-sm"
              value={current.variables}
              onChange={(e) => persist({ ...current, variables: e.target.value })}
              placeholder={'age_months\nsex\nweight_kg\nmuac_cm\noutcome'}
            />
          </section>

          <section className="card space-y-3">
            <h3 className="flex items-center gap-2 font-extrabold">
              <FileText size={18} className="text-brand-700" /> The document
            </h3>
            <p className="muted max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3.5 text-sm leading-relaxed">
              {document_}
            </p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={document_} label="Copy proposal" className="btn-soft" />
              <button
                className="btn-soft px-4"
                onClick={async () => {
                  try { setNote(await saveToDevice(new Blob([document_], { type: 'text/markdown' }), `${(current.title || 'proposal').replace(/[^\w-]+/g, '-').slice(0, 60)}.md`)); }
                  catch (e) { setError(e.message); }
                }}
              >
                <Save size={16} /> Save to device
              </button>
              <button className="btn-soft px-4" onClick={saveWord}>
                <FileText size={16} /> Word
              </button>
              <button className="btn-soft px-4" disabled={Boolean(busy)} onClick={savePdf}>
                {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />} PDF
              </button>
              <button
                className="btn-soft px-4"
                disabled={Boolean(busy)}
                onClick={() => runAi('critique-doc', () => critiqueProposal(document_, template.name), 'Peer-reviewer critique')}
              >
                {busy === 'critique-doc' ? <Loader2 size={16} className="animate-spin" /> : <ClipboardCheck size={16} />}
                Critique it
              </button>
            </div>
            <button className="btn-soft w-full" disabled={Boolean(busy) || !hasKey()} onClick={facePanel}>
              <Gavel size={18} /> Face the examiner panel
            </button>
            <p className="muted text-[13px] font-semibold leading-relaxed">
              Three examiners question the proposal: weak points, how it reads its key papers (including later papers that
              disagree with them), and its assumptions. The PDF is for reading and printing; edit in the Word file.
            </p>
            <button className="btn-primary w-full" disabled={Boolean(busy)} onClick={startResearch}>
              {busy === 'start' ? <Loader2 size={18} className="animate-spin" /> : <Rocket size={18} />}
              Start the research from this proposal
            </button>
            <p className="muted text-[13px] font-semibold leading-relaxed">
              Creates the Library project, generates the search strategy and adds it to watched
              searches, dates your timeline tasks, and saves a data-collection sheet from your
              variables. Then <Link className="font-bold text-brand-800 underline" to="/screening">screen</Link> what
              the search finds.
            </p>
          </section>
        </>
      )}

      {aiOut && (
        <section className="card">
          <p className="eyebrow mb-1.5">{aiTitle}</p>
          <AiText text={aiOut} save />
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton text={aiOut} label="Copy" />
            {aiTitle === 'Research gaps in your library' && (
              <button className="btn-soft px-3 text-sm" onClick={async () => {
                const papers = library.slice(0, 12);
                const md = [
                  `# Proposal seed: ${current?.title || 'research gaps'}`, '',
                  'Gaps and candidate questions drawn from the papers in my library. Each needs checking against the papers before it goes into a proposal.', '',
                  aiOut, '', '## Papers these gaps were drawn from', '',
                  ...papers.map((p, i) => `${i + 1}. ${formatReference(p, 'apa')}`),
                ].join('\n');
                try { setNote(await saveToDevice(markdownToDocx(md, 'Proposal seed'), 'proposal-seed.docx')); } catch (e) { setError(e.message); }
              }}><Download size={15} /> Save as a proposal seed (Word)</button>
            )}
            {mode === 'enhance' && aiTitle === 'Strengthened proposal' && (
              <button
                className="btn-soft px-3 text-sm"
                onClick={() => {
                  const proposal = {
                    id: uid(), templateId: pasteTemplate,
                    title: aiOut.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 120) || 'Enhanced proposal',
                    sections: {}, pico: { population: '', intervention: '', comparator: '', outcome: '' },
                    variables: '', timeline: buildTimeline(DEFAULT_PHASES).map((p) => ({ ...p, start: p.start.toISOString(), end: p.end.toISOString() })),
                    budget: [], sampleSizeText: '', createdAt: Date.now(),
                  };
                  persist(proposal);
                  setMode('build');
                  setNote('Saved as a proposal — paste the strengthened text into its sections, or keep editing here.');
                }}
              >
                <Play size={15} /> Continue in builder
              </button>
            )}
          </div>
        </section>
      )}
    </Page>
  );
}
