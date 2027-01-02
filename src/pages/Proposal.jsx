import { readSection } from '../lib/proposalfill.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpenCheck, ClipboardCheck, FileDown, FileText, Gavel, Loader2, Play, Plus, Rocket,
  Download, Save, Sparkles, Trash2,
} from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote, Info } from '../components/ui.jsx';
import {
  TEMPLATES, DEFAULT_PHASES, buildTimeline, detectSections, endMonth, litSectionOf,
  wordCount,
} from '../lib/proposal.js';
import {
  critiqueProposal, enhanceProposal, gapFinder, hasKey, methodologyAdvice,
  proposalSection, refineQuestion, searchStrategy,
} from '../lib/ai.js';
import { formatReference } from '../lib/citations.js';
import { saveToDevice, exportDocument } from '../lib/saveFile.js';
import DownloadActivity from '../components/DownloadActivity.jsx';
import { getStore, setStore, useStore, uid } from '../lib/store.js';
import { usePaper } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { RunPlan } from '../components/ReadingParts.jsx';
import { proposalReview, usePipelineLive } from '../lib/pipelinerunner.js';
import { pauseItem } from '../lib/readingrunner.js';
import { markdownToDocx } from '../lib/docx.js';
import { explicitScope } from '../lib/projectscope.js';
import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { createProject, originProjectId, updateProject } from '../lib/projects.js';
import { readManuscriptFile } from '../lib/manuscript.js';
import { PAPER_ACCEPT } from '../lib/filetypes.js';
import { uploadError, withLimit } from '../lib/uploaderror.js';
import { keepFile } from '../lib/projectfiles.js';
import { proposalImportPlan, applyProposalImport } from '../lib/proposalimport.js';
import SampleSize from '../components/SampleSize.jsx';
import SixDayPlan from '../components/SixDayPlan.jsx';
import ProposalSteps from '../components/ProposalSteps.jsx';
import { chainState, phasesOf, fileName, newProposal as blankProposal, papersOf, proposalDocument, settle, phaseForStep, templateOf, withChain } from '../lib/proposalchain.js';
import { studyOf } from '../lib/studies.js';

/** The project this page was opened for: the one it was opened from, else the one worked on last. */
function projectHere(step, search) {
  const explicit = explicitScope('/proposal', search);
  const origin = originProjectId('/proposal', search);
  const id = explicit ? explicit.id : origin || (step ? getStore('activeProject', null) : null);
  const x = id ? getStore('projects', []).find(p => p?.id === id) : null;
  return x && (x.pathway === 'develop' || (x.pathway === 'enhance' && x.guide?.start === 'proposal')) && studyOf(x) !== 'case' ? x : null;
}
/** Fields edited in the sections that a step also holds, handed to the steps when they changed. */
function fromSections(next, old) {
  if (!old?.chain) return next;
  const f = {};
  if (next.title !== old.title) f.title = next.title;
  for (const [k, part] of [['P', 'population'], ['I', 'intervention'], ['C', 'comparator'], ['O', 'outcome']]) if (next.pico?.[part] !== old.pico?.[part]) f[k] = next.pico?.[part] || '';
  if (next.variables !== old.variables) {
    const had = new Map((old.chain.f.vars || []).map((x) => [String(x.name).trim(), x]));
    f.vars = String(next.variables || '').split('\n').map((x) => had.get(x.trim()) || { name: x, role: 'background', type: 'number', how: '' });
  }
  return Object.keys(f).length ? { ...next, chain: { ...next.chain, f: { ...next.chain.f, ...f } } } : next;
}
const proposalOf = (project, all) => (project && (Array.isArray(all) ? all : []).find((x) => x?.projectId === project.id)) || null;

// Proposal studio: from an idea to a full proposal step by step (ProposalSteps), or section by
// section; enhance an existing proposal under peer-reviewer critique; then turn the finished
// proposal into a running research project. A project has one proposal, whichever way it is written.
export default function Proposal() {
  const [proposals, setProposals] = useStore('proposals', []);
  const [library] = useStore('library', []);
  const [projects] = useStore('projects', []);
  const [params, setParams] = useSearchParams();
  const at = params.get('step') || '';
  const [mode, setMode] = useState(() => params.get('import') === '1' ? 'enhance' : (projectHere(at, params.toString()) ? 'steps' : 'list')); // list | steps | build | enhance
  const [currentId, setCurrentId] = useState(() => proposalOf(projectHere(at, params.toString()), proposals)?.id || null);
  const scopedProject = projectHere(at,params.toString());
  const current = (Array.isArray(proposals) ? proposals : []).find((x) => x?.id === currentId && (!scopedProject || x.projectId === scopedProject.id)) || null;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [aiOut, setAiOut] = useState('');
  const [aiTitle, setAiTitle] = useState('');
  const [sectionSuggestion,setSectionSuggestion]=useState(null);
  const [paste, setPaste] = useState('');
  const paper = usePaper();
  const [pasteTemplate, setPasteTemplate] = useState(() => studyOf(projectHere(at,params.toString()))==='review' ? 'sr' : 'thesis');
  const [importFile,setImportFile] = useState(null);
  const [importPreview,setImportPreview] = useState(null);
  const [importReading,setImportReading] = useState(false);
  const importRequest = useRef(0);
  const [account] = useStore('account',null);
  const scopeKey = `${account?.uid||''}:${params.get('project')||''}`;
  const lastScope = useRef(scopeKey);
  useEffect(()=>{if(lastScope.current!==scopeKey){lastScope.current=scopeKey;importRequest.current+=1;setPaste('');setImportPreview(null);setImportFile(null);setImportReading(false);setAiOut('');setSectionSuggestion(null);if(params.get('project')&&params.get('import')!=='1')setMode('steps');}return()=>{importRequest.current+=1;};},[scopeKey]);
  useEffect(()=>{if(params.get('import')==='1')setMode('enhance');},[params.get('import')]);
  const [note, setNote] = useState('');
  const navigate = useNavigate();
  const [litStep, setLitStep] = useState('');
  const litLive = usePipelineLive(current ? `proposal:${current.id}` : '-');

  const template = templateOf(current);
  // The papers of this proposal's project, not everything saved in the app.
  const papers = useMemo(() => (current?.chain || current?.projectId ? papersOf(current, library) : library).slice(0, 30), [library, current]);
  const references = useMemo(() => papers.map((p) => formatReference(p, 'vancouver')), [papers]);
  const document_ = current ? proposalDocument(current, references, { papers }) : '';
  const litSection = litSectionOf(template);
  const fileBase = fileName(current?.title);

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

  const exportOpts = () => { let h=5381;for(let i=0;i<document_.length;i+=1)h=((h*33)^document_.charCodeAt(i))>>>0;return {projectId:current?.projectId||null,artifact:'proposal',version:h.toString(36),retain:true}; };
  const saveWord = async () => {
    try { setNote(await exportDocument(`${fileBase}.docx`,()=>markdownToDocx(document_,current.title||'Research proposal'),exportOpts())); }
    catch (e) { setError(e.message); }
  };
  const savePdf = async () => {
    setBusy('pdf'); setError('');
    try {
      setNote(await exportDocument(`${fileBase}.pdf`,async()=>{const {markdownPdf}=await import('../lib/docPdf.js');return markdownPdf(document_);},exportOpts()));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  /** Review the proposal itself, in the same record. Do not overwrite an existing manuscript
   * or make another project just to request an examiner-style critique. */
  const facePanel = () => {
    const text=document_.trim();
    if (text.split(/\s+/).length<80) { setError('Write a little more first: a critique needs at least 80 words.'); return; }
    return runAi('critique-doc',()=>critiqueProposal(text,template.name),'Proposal critique');
  };

  // The steps and the sections write one record. What is changed in the sections is carried into the
  // steps by the same rule: the title, the four parts of the question and the variables are the same fields.
  const persist = (proposal) => {
    if (proposal.projectId && !(getStore('projects', []) || []).some(p => p?.id === proposal.projectId)) { setError('This project is no longer available.'); return; }
    const now = getStore('proposals', []) || [];
    const kept = proposal.chain ? settle(fromSections(proposal, now.find((p) => p?.id === proposal.id)), papersOf(proposal, getStore('library', []) || [])) : proposal;
    setProposals(now.some((p) => p?.id === proposal.id) ? now.map((p) => (p?.id === proposal.id ? kept : p)) : [kept, ...now]);
    setCurrentId(proposal.id);
  };

  const goStep = (step, projectId = null) => { setMode('steps'); setParams(old => { const next = new URLSearchParams(old); next.delete('import'); if (projectId) { next.delete('text'); next.set('project', projectId); } if (step) next.set('step', step); else next.delete('step'); return next; }, { replace: true }); };
  const openProposal = (p) => { setCurrentId(p.id); if (!p.chain) persist(withChain(p,projects.find(x=>x.id===p.projectId)||null)); goStep('',p.projectId); };
  const bySteps = () => { if (!current.chain) persist(withChain(current, projects.find((x) => x.id === current.projectId) || null)); goStep(''); };
  // Opened from a project, its proposal opens at the step asked for; the first visit makes it.
  useEffect(() => {
    const project = projectHere(at, params.toString());
    if (!project || mode !== 'steps') return;
    const mine = proposalOf(project, getStore('proposals', []) || []);
    if (mine?.chain) { if (currentId !== mine.id) setCurrentId(mine.id); return; }
    persist(withChain(mine || blankProposal({ id: uid(), templateId: studyOf(project) === 'review' ? 'sr' : 'thesis', projectId: project.id }), project));
  }, [mode, currentId, params.get('project')]); // eslint-disable-line react-hooks/exhaustive-deps

  const projectForNew = (templateId,title='Research proposal') => projectHere(at,params.toString()) || createProject(title,'develop',{start:'proposal',index:0,log:[],help:[]},{study:templateId==='sr'?'review':'data'});
  const newProposal = (templateId) => {
    const own = projectForNew(templateId);
    const existing = proposalOf(own,getStore('proposals',[]));
    persist(withChain(existing || blankProposal({ id:uid(),templateId,projectId:own.id }),own));
    goStep('question',own.id);
  };
  const readImport = async file => {
    if(!file)return;
    const request=++importRequest.current, owner=account?.uid;
    setError('');setImportReading(true);setImportPreview(null);
    try {
      const source=await withLimit(readManuscriptFile(file));
      if(request!==importRequest.current||getStore('account',null)?.uid!==owner)return;
      if(!source.trim())throw new Error('No readable text was found. Upload a text-selectable PDF, Word file, or paste the text; scanned pages are not reconstructed.');
      setPaste(source);setImportFile(file);
    } catch(e){if(request===importRequest.current)setError(uploadError(e));}
    finally {if(request===importRequest.current)setImportReading(false);}
  };
  const reviewImport = () => {
    const scope=projectHere(at,params.toString());
    const found=proposalOf(scope,getStore('proposals',[]));
    const templateId=found?.templateId||pasteTemplate;
    const sourceId=`import-${uid()}`;
    setImportPreview({ id:sourceId,templateId,text:paste,rows:proposalImportPlan(paste,templateId,sourceId),scopeId:scope?.id||null,proposalId:found?.id||null });
  };
  const saveImport = async () => {
    if(!importPreview || !paste.trim() || importPreview.text!==paste)return;
    const here=projectHere(at,params.toString()), saved=proposalOf(here,getStore('proposals',[]));
    if((here?.id||null)!==importPreview.scopeId || (saved?.id||null)!==importPreview.proposalId){setError('The selected project or proposal changed. Review the mapping again.');return;}
    const own=here||projectForNew(importPreview.templateId,'Imported research proposal');
    const original={id:importPreview.id,name:importFile?.name||'Pasted proposal',text:paste,at:Date.now()};
    const proposal=saved||blankProposal({id:uid(),templateId:importPreview.templateId,projectId:own.id});
    const next=applyProposalImport(proposal,{original,rows:importPreview.rows,project:own},papersOf(proposal,getStore('library',[])));
    persist(next);
    setImportPreview(null);setPaste('');setImportFile(null);
    goStep('question',own.id);
    setNote('Original proposal text saved. Review the imported fields and sections; no scientific decisions were confirmed.');
    if(importFile) {
      const owner=account?.uid;
      try {
        if(getStore('account',null)?.uid!==owner)return;
      await keepFile(own.id,importFile,`Original-${importPreview.id}-${importFile.name}`,{expectedOwner:owner||'',artifact:'proposal original',version:String(original.at),preserveVersion:true});
      } catch {setNote('Original extracted text saved; the binary file could not be retained on this device. Keep your original file.');}
    }
  };
  const runAi = async (kind, fn, title) => {
    setBusy(kind); setError(''); setAiOut(''); setAiTitle(title);
    try { setAiOut(await fn()); } catch (e) { setError(e.message); }
    setBusy('');
  };

  const draftSection = (section) => runAi(`sec-${section.id}`, async () => {
    const { text, missing } = readSection(await proposalSection({
      sectionName: section.name,
      hint: section.hint,
      words: section.words,
      proposalTitle: current.title || 'Untitled proposal',
      pico: current.pico,
      existing: current.sections[section.id] || '',
      papers: papers.slice(0, 12),
    }), current.chain?.f || { P: current.pico?.population, I: current.pico?.intervention, C: current.pico?.comparator, O: current.pico?.outcome });
    if (text) setSectionSuggestion({ proposalId:current.id,sectionId:section.id,base:current.sections?.[section.id]||'',text });
    return missing.length ? `${text}\n\nLeft out, because only you can say it: ${missing.join('; ')}.` : text;
  }, `${section.name} — suggested draft (not applied)`);

  /** The proposal becomes a running project. */
  const startResearch = async () => {
    setBusy('start'); setError('');
    try {
      const own = getStore('projects', []).find((p) => p.id === current.projectId);
      // The proposal is written, so the project joins the Develop pathway at its next step: the data form.
      // One proposal is one project: the project it was written in carries on, and no second one is made.
      const project = own || { id: uid(), name: current.title || 'Research project', pathway: 'develop', createdAt: Date.now(), updated: Date.now(), guide: { start: 'proposal', index: 1, log: [{ step: 'proposal', kind: 'done' }], help: [] } };
      if (own) updateProject(own.id, { guide: { ...(own.guide || {}), log: [...(own.guide?.log || []).filter((l) => l.step !== 'proposal'), { step: 'proposal', kind: 'done', at: Date.now() }] } });
      else { setStore('projects', [...getStore('projects', []), project]); persist({ ...current, projectId: project.id }); }
      const tasks = (current.timeline || []).map((phase) => ({
        task: phase.name,
        from: new Date(phase.start).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
        to: endMonth(phase)?.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) || '',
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
        own ? `**The project goes on**: “${project.name}”. Its proposal is marked done.` : `**Project created** in your Library: “${project.name}” — save papers into it as you find them.`,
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
    <Page pick={mode === 'steps' ? undefined : 'paper'} title="Proposal" subtitle="Build it, strengthen it, then start the research from it">
      {!hasKey() && mode !== 'steps' && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      {(mode==='list'||mode==='enhance') && <div className="flex gap-2">
        <button className="btn-soft min-h-[44px]" onClick={()=>{if (scopedProject&&current?.chain) goStep('',scopedProject.id); else setMode('list');}}> {scopedProject&&current?.chain?'Back to proposal':'My proposals'}</button>
        {mode==='list' && <button className="btn-soft min-h-[44px]" onClick={()=>{setImportPreview(null);setMode('enhance');}}>Import existing proposal</button>}
      </div>}
      {mode === 'steps' && current?.chain && <>
        <ProposalSteps id={current.id} at={at} onStep={goStep} onPanel={facePanel} />
        <details className="rounded-xl border border-line p-2 text-[13px]"><summary className="min-h-[44px] cursor-pointer py-2 font-semibold">Proposal settings &amp; import</summary>
          <button className="btn-soft min-h-[44px]" onClick={()=>{setPaste('');setImportFile(null);setImportPreview(null);setMode('enhance');}}>Import an existing draft into this proposal</button>
          {(current.importOriginals||[]).map(x=><details className="mt-2 rounded-xl border border-line p-2" key={x.id}><summary className="cursor-pointer min-h-[44px] py-2">Original · {x.name}</summary><p className="whitespace-pre-wrap break-words text-[13px]" dir="auto">{x.text}</p></details>)}
          <button className="btn-ghost min-h-[44px]" onClick={()=>setMode('build')}>Advanced section and planning tools</button>
        </details>
      </>}
      {mode === 'build' && current && <button className="btn-soft min-h-[44px]" onClick={bySteps}>Return to proposal phases</button>}
      {mode === 'list' && <SixDayPlan />}
      {mode === 'build' && <SixDayPlan title={current?.title || ''} />}

      {mode === 'list' && (
        <>
          <section className="card space-y-3">
            <h2 className="text-lg font-extrabold">New proposal</h2>
            <p className="muted text-[14px]">Start from a question, work through four phases and export one proposal in Word or PDF.</p>
            <div className="grid gap-2">
              {TEMPLATES.map((t) => (
                <button key={t.id} className="btn-soft justify-between px-4" onClick={() => newProposal(t.id)}>
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </section>
          {proposals.filter(Boolean).map((p) => (
            <section key={p.id} className="card flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-extrabold">{p.title || 'Untitled proposal'}</p>
                <p className="muted text-[13px] font-semibold">
                  {TEMPLATES.find((t) => t.id === p.templateId)?.name} · {p.chain ? (() => { return `${phasesOf(p,papersOf(p,library)).filter(x=>x.status==='done').length} of 4 phases reviewed`; })() : new Date(p.createdAt).toLocaleDateString()}
                </p>
              </div>
              <button className="btn-primary min-h-[42px] px-4" onClick={() => openProposal(p)}>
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
        <section className="card space-y-3" data-proposal-import>
          <h2 className="text-lg font-extrabold">Import and review an existing proposal</h2>
          <p className="muted text-sm">Upload Word, a text-selectable PDF or paste your draft. Review suggested headings first. Existing text stays intact; unrecognized sections are kept in the editor.</p>
          {!scopedProject && <label className="block text-[13px] font-semibold">Proposal template<select className="input mt-1" value={pasteTemplate} onChange={e=>{setPasteTemplate(e.target.value);setImportPreview(null);}}>{TEMPLATES.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
          <label className="btn-soft min-h-[44px] cursor-pointer inline-flex items-center gap-2"><FileText size={17}/>{importReading?'Reading file…':'Upload Word / PDF / text'}<input className="hidden" type="file" accept={PAPER_ACCEPT} disabled={importReading} onChange={e=>{const file=e.target.files?.[0];e.target.value='';readImport(file);}}/></label>
          {importFile && <p className="text-[13px] muted">{importFile.name}</p>}
          <FromPaper paper={paper} value={paste} set={v=>{setPaste(v);setImportFile(null);setImportPreview(null);}} pick="text" what="full text" whatAr="النص الكامل" />
          <textarea className="input min-h-[180px]" value={paste} onChange={e=>{setPaste(e.target.value);setImportPreview(null);setImportFile(null);}} placeholder="Paste the full proposal text…" />
          {!importPreview && <button className="btn-primary min-h-[48px] w-full" disabled={!paste.trim()||importReading} onClick={reviewImport}>Review suggested headings</button>}
          {importPreview && <div className="space-y-3">
            <p className="font-semibold">Review mapping (no text changed yet)</p><p className="muted text-[13px]">Choose a destination or keep as an additional section. Explicit field suggestions are copied only into empty fields; author confirmation is still needed. Check the original reference numbering.</p>
            {importPreview.rows.map((row,i)=><div className="rounded-xl border border-line p-2 space-y-1" key={row.id}><p className="font-semibold text-[14px]">{row.heading}</p><p className="text-[13px] line-clamp-3 whitespace-pre-line" dir="auto">{row.text}</p>
              <label className="text-[12px] block">Destination<select className="input min-h-[44px] w-full" value={row.sectionId} onChange={e=>setImportPreview(old=>({...old,rows:old.rows.map((x,j)=>i===j?{...x,sectionId:e.target.value,fieldId:''}:x)}))}><option value="">Keep as additional section</option>{TEMPLATES.find(t=>t.id===importPreview.templateId)?.sections.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              {row.fieldId && <label className="flex min-h-[44px] items-center gap-2 text-[12px]"><input type="checkbox" checked onChange={()=>setImportPreview(old=>({...old,rows:old.rows.map((x,j)=>i===j?{...x,fieldId:''}:x)}))}/> Also fill empty structured field: {row.fieldId}</label>}
            </div>)}
            <button className="btn-primary w-full min-h-[48px]" onClick={saveImport}>Save imported draft &amp; review in proposal</button>
          </div>}
          <details className="text-[13px]"><summary className="min-h-[44px] cursor-pointer py-2 font-semibold">Optional critique of this draft</summary><div className="flex flex-wrap gap-2"><button className="btn-soft" disabled={paste.trim().length<300||Boolean(busy)} onClick={()=>runAi('critique',()=>critiqueProposal(paste,TEMPLATES.find(t=>t.id===pasteTemplate).name),'Peer-reviewer critique')}>Critique like a reviewer</button><button className="btn-soft" disabled={paste.trim().length<300||Boolean(busy)} onClick={()=>runAi('enhance',()=>enhanceProposal(paste),'Suggested improvements (not applied)')}>Suggest improvements</button></div></details>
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
            <label className="block text-[13px] font-semibold">Project
              <select className="input mt-1" value={current.projectId || ''} onChange={(e) => persist({ ...current, projectId: e.target.value || null })}>
                <option value="">In no project</option>
                {projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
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
                disabled={Boolean(busy) || papers.length < 3}
                onClick={() => runAi('gaps', () => gapFinder(current.title || 'this topic', papers.slice(0, 12)), 'Research gaps in your library')}
              >
                {busy === 'gaps' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Find the gap
              </button>
            </div>
            {papers.length < 3 && (
              <p className="muted text-[13px] font-semibold">
                Save at least 3 papers for this proposal and section drafting will cite them properly —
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
                        <Gavel size={15} /> Review the whole proposal
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}

          <SampleSize saved={current.sampleSizeText} onUse={(text) => persist({ ...current, sampleSizeText: text })} />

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
                  {new Date(phase.start).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} → {endMonth(phase)?.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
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
                Total: {(current.budget || []).reduce((acc, b) => acc + (Number(b.qty) || 0) * (Number(b.cost) || 0), 0).toLocaleString()} {current.currency || ''}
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
                  try { setNote(await exportDocument(`${fileBase}.md`,()=>new Blob([document_],{type:'text/markdown'}),exportOpts())); }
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
            <DownloadActivity projectId={current.projectId||null} compact/>
            <button className="btn-soft w-full" disabled={Boolean(busy) || !hasKey()} onClick={facePanel}>
              <Gavel size={18} /> Request proposal critique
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
              variables. Then <Link className="font-bold text-brand-800 underline" to={workflowToolUrl('/studies?at=screen', current?.projectId, params.get('fromStage') || 'proposal')}>screen</Link> what
              the search finds.
            </p>
          </section>
        </>
      )}

      {aiOut && (
        <section className="card">
          <p className="eyebrow mb-1.5">{aiTitle}</p>
          <AiText text={aiOut} save />
          {sectionSuggestion && aiTitle.endsWith('suggested draft (not applied)') && <button className="btn-primary min-h-[44px]" onClick={()=>{const latest=(getStore('proposals',[])||[]).find(x=>x?.id===sectionSuggestion.proposalId);if(!latest||(latest.sections?.[sectionSuggestion.sectionId]||'')!==sectionSuggestion.base||current?.id!==latest.id){setError('The section changed; no text was replaced.');return;}persist({...latest,sections:{...latest.sections,[sectionSuggestion.sectionId]:sectionSuggestion.text}});setSectionSuggestion(null);}}>Accept suggested draft</button>}
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton text={aiOut} label="Copy" />
            {aiTitle === 'Research gaps in your library' && (
              <button className="btn-soft px-3 text-sm" onClick={async () => {
                const from = papers.slice(0, 12);
                const md = [
                  `# Proposal seed: ${current?.title || 'research gaps'}`, '',
                  'Gaps and candidate questions drawn from the papers in my library. Each needs checking against the papers before it goes into a proposal.', '',
                  aiOut, '', '## Papers these gaps were drawn from', '',
                  ...from.map((p, i) => `${i + 1}. ${formatReference(p, 'apa')}`),
                ].join('\n');
                try { setNote(await saveToDevice(markdownToDocx(md, 'Proposal seed'), 'proposal-seed.docx')); } catch (e) { setError(e.message); }
              }}><Download size={15} /> Save as a proposal seed (Word)</button>
            )}
          </div>
        </section>
      )}
    </Page>
  );
}
