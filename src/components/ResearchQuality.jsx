import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenCheck, ChevronDown, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { currentMemoryScope, sameMemoryScope } from '../lib/projectMemoryStore.js';
import { searchPubMed, searchOpenAlex, checkRetractionsAndAccess } from '../lib/sources.js';
import { qualityProposal, defaultIdea, IDEA_FIELDS, validPublicQuery, publicIdeaSearch, protocolQuality, evidenceMatrix, assessClaimRows, manuscriptQuality, projectWatchDue, updateProjectWatch, watchNextTime, QUALITY_WATCH_DAYS } from '../lib/researchQuality.js';
import { getManuscriptText, useDoc } from '../lib/manudoc.js';
import { allProfiles } from '../lib/journalProfiles.js';
import { itemKey } from '../lib/alerts.js';
import { formatReference } from '../lib/citations.js';
import { extractFields } from '../lib/verifier.js';
import { verifyNewBatch } from '../lib/verifyrunner.js';
import { doiKey } from '../lib/referenceIdentity.js';
import { ask } from '../lib/ai.js';
import { searchLibrary } from '../lib/agent.js';
import { parseJsonReply } from '../lib/fixes.js';
import { newAiRunScope } from '../lib/aiRunScope.js';
import { AiUseNote } from './AiLocked.jsx';
import { CopyButton, saveToLibrary } from './ui.jsx';
import { Link } from 'react-router-dom';

const controls=(disabled=false)=>'btn-soft min-h-[44px] px-3 text-[14px]'+(disabled?' opacity-60':'');
const fmtDate=s=>s?String(s).slice(0,10):'Not yet checked';
const safeLink=p=>{try{const raw=p.url||(p.doi?'https://doi.org/'+p.doi:'');if(!raw)return '';const url=new URL(raw);return ['https:','http:'].includes(url.protocol)?url.href:'';}catch{return '';}};
const PaperTitle=({paper})=><div className="min-w-0">
  {safeLink(paper)?<a className="break-words font-semibold text-brand-700 underline" href={safeLink(paper)} target="_blank" rel="noreferrer">{paper.title} <ExternalLink size={12} className="inline"/></a>:<p className="break-words font-semibold">{paper.title}</p>}
  <p className="muted text-[12px] break-words">{[paper.year,paper.journal,(paper.foundIn||[]).join(' / ')||paper.source].filter(Boolean).join(' · ')}</p>
</div>;
function Findings({rows=[]}) {
  const [filter,setFilter]=useState('all');
  const [limit,setLimit]=useState(15);
  const visible=rows.filter(r=>filter==='all'||r.severity===filter);
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter findings">
      {['all','blocker','review','suggestion'].map(s=><button type="button" key={s} className={controls()} aria-pressed={filter===s} onClick={()=>{setFilter(s);setLimit(15);}}>{s==='all'?'All':s} ({s==='all'?rows.length:rows.filter(r=>r.severity===s).length})</button>)}
    </div>
    {visible.slice(0,limit).map((r,i)=><article key={r.id+'-'+i} className="rounded-xl border border-line p-3 text-[13px] leading-5 break-words">
      <p className={r.severity==='blocker'?'font-bold text-red-700 dark:text-red-300':'font-semibold'}>{r.severity.toUpperCase()} · {r.area}</p>
      <p>{r.detail}</p>
      {r.evidence&&<p className="muted mt-1 text-[12px] whitespace-pre-wrap">{r.evidence}</p>}
      {r.next&&<p className="muted text-[12px] mt-1">Review at: {r.next}</p>}
    </article>)}
    {!visible.length&&<p className="muted text-[13px]">No findings in this category from this screen. This is not a pass or approval.</p>}
    {limit<visible.length&&<button type="button" className={controls()} onClick={()=>setLimit(limit+15)}>Show more ({visible.length-limit})</button>}
    <CopyButton label="Copy findings" text={rows.map(r=>`${r.severity.toUpperCase()} · ${r.area}: ${r.detail}${r.evidence?' — '+r.evidence:''}`).join('\n')}/>
  </div>;
}
function Panel({title,desc,children,test}) {
  return <details className="card space-y-3" data-research-quality={test}>
    <summary className="cursor-pointer list-none flex items-center gap-2 font-semibold text-[16px] min-h-[44px]">
      <BookOpenCheck size={19} className="shrink-0 text-brand-700"/>
      <span className="flex-1 min-w-0">{title}<span className="block muted text-[12px] font-normal">{desc}</span></span><ChevronDown size={16}/>
    </summary>
    {children}
  </details>;
}
function Status({error,busy}){return error?<p role="alert" className="text-red-700 dark:text-red-300 text-[13px] break-words">{error}</p>:busy?<p role="status" className="muted text-[13px] flex gap-2"><Loader2 size={16} className="animate-spin"/> Working…</p>:null;}
function useFence(projectId){
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[projectId]);
  const start=()=>{const scope=currentMemoryScope(projectId);if(!scope)throw Error('Sign in and reopen this project before running a check.');return scope;};
  return {start,live:scope=>active.current&&sameMemoryScope(scope)};
}
function Idea({project,proposal}) {
  const seed=defaultIdea(proposal?.chain?.f||{});
  const [idea,setIdea]=useState(seed);
  const [query,setQuery]=useState('');
  const [year,setYear]=useState(new Date().getFullYear()-5);
  const [result,setResult]=useState(null);
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const [saved,setSaved]=useState({});
  const [libraryResult,setLibraryResult]=useState(null);
  const [libraryBusy,setLibraryBusy]=useState(false);
  const libraryRun=useRef(null);
  useEffect(()=>()=>libraryRun.current?.abort(),[]);
  const fence=useFence(project.id);
  const runLibrary=async()=>{
    if(libraryBusy||!validPublicQuery(query))return;
    setLibraryBusy(true);setLibraryResult(null);setError('');let scope;
    try{scope=fence.start();libraryRun.current?.abort();const session=newAiRunScope();libraryRun.current=session;const result=await searchLibrary(query,session.options());if(fence.live(scope))setLibraryResult(result);}
    catch(e){if(!scope||fence.live(scope))setError(e.message||'Library search unavailable');}
    finally{if(!scope||fence.live(scope))setLibraryBusy(false);}
  };
  const run=async()=>{
    if(busy)return;setError('');setBusy(true);setResult(null);
    let scope;
    try{scope=fence.start();const r=await publicIdeaSearch({query,since:year,idea},{pubmed:searchPubMed,openalex:searchOpenAlex});if(fence.live(scope))setResult(r);}
    catch(e){if(!scope||fence.live(scope))setError(e.message||'Search failed');}
    finally{if(!scope||fence.live(scope))setBusy(false);}
  };
  return <Panel title="Research Idea Validator" desc="Find the closest prior work and test proposed gaps" test="idea">
    <p className="muted text-[13px]">PICO/PECO terms stay on this device. Only the public search words below are sent to PubMed and OpenAlex. Do not enter patient identifiers or confidential details. This is an initial search, not a systematic review or proof of novelty.</p>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {IDEA_FIELDS.map(([k,label])=><label key={k} className="block text-[13px] font-semibold">{label}<input className="input w-full mt-1" value={idea[k]||''} onChange={e=>{setIdea({...idea,[k]:e.target.value});setResult(null);}} maxLength={300} disabled={busy} /></label>)}
    </div>
    <button type="button" className={controls()} disabled={busy} onClick={()=>{setIdea(defaultIdea(proposal?.chain?.f||{}));setResult(null);}}>Use current proposal fields</button>
    <label className="block text-[13px] font-semibold">Public search words (review before sending)
      <input className="input w-full mt-1" placeholder="e.g. neonatal sepsis mortality predictors" value={query} maxLength={240} onChange={e=>{setQuery(e.target.value);setResult(null);setLibraryResult(null);}} disabled={busy||libraryBusy}/>
    </label>
    <label className="block text-[13px] font-semibold">Publication year from
      <input className="input w-full mt-1" type="number" min="1900" max={new Date().getFullYear()} value={year} onChange={e=>{setYear(e.target.value);setResult(null);}} disabled={busy}/>
    </label>
    <button type="button" className="btn-primary w-full" disabled={busy||libraryBusy||!validPublicQuery(query)} onClick={run}>Search both indexes</button>
    <button type="button" className={controls()} disabled={busy||libraryBusy||!validPublicQuery(query)} onClick={runLibrary}>Also search child health library</button>
    <p className="muted text-[12px]">Uses the existing library search with its own consent and subscription/access checks. Only the approved search terms are sent; passages are not a complete abstract or systematic search.</p>
    {libraryResult&&<div className="space-y-2" data-quality-private-library>
      <p className="text-[13px] font-semibold">{libraryResult.sources?.length||0} suitable library sources returned</p>
      {!libraryResult.sources?.length&&<p className="muted text-[13px]">No suitable library evidence returned for this query. This does not prove a research gap.</p>}
      {(libraryResult.sources||[]).slice(0,8).map(p=><article key={p.paperId} className="rounded-xl border border-line p-3 text-[13px] space-y-1"><PaperTitle paper={p}/>{p.passages.map(q=><p key={q.id} className="break-words muted">{q.section? q.section+': ':''}“{q.text}”</p>)}</article>)}
    </div>}
    <Status error={error} busy={busy||libraryBusy}/>
    {result&&<div className="space-y-2" data-quality-idea-results>
      <p className="text-[13px]">Checked {fmtDate(result.at)} · {result.completed.join(', ')||'No index answered'} · {result.ranked.length} distinct records in returned batches (up to 15 per source).</p>
      {!!result.failed.length&&<p role="status" className="text-amber-800 dark:text-amber-200 text-[13px]">Did not answer: {result.failed.join(', ')}. Search incomplete; do not infer absence.</p>}
      {!result.ranked.length&&<p className="text-[13px]">{result.completed.length?'No records returned by the indexes that answered. Broaden search terms, dates and synonyms.':'Nothing could be checked.'} Neither result establishes novelty.</p>}
      {!!result.ranked.length&&<p className="muted text-[13px]">Highest lexical overlap first. Word presence is not proof of equivalent study design, results or setting; review abstracts/full text. {result.close.length} non-retracted or unchecked returned records have at least 60% overlap across defined terms.</p>}
      {[...result.ranked.filter(r=>r.paper.retracted!==true).slice(0,8),...result.excluded].map((r,i)=><article key={r.paper.id||i} className="border border-line rounded-xl p-3 space-y-2 text-[13px]">
        <PaperTitle paper={r.paper}/>
        <p className={r.paper.retracted===true?'text-red-700 dark:text-red-300 font-bold':'muted'}>{r.paper.retracted===true?'Retracted or retraction notice — excluded from evidence and gap inference.':r.paper.retracted===false?'Not flagged by returned index metadata; verify before use.':'Retraction status unchecked — excluded from gap inference.'}</p>
        <div className="flex flex-wrap gap-1.5">{r.fields.filter(f=>f.term).map(f=><span key={f.id} className="rounded-full bg-surface-wash px-2 py-1 text-[11px]">{f.label}: {f.state==='words-found'?'terms found':f.state==='partial-words'?'partial':'not seen'}</span>)}</div>
        <details><summary className="font-semibold cursor-pointer">Source abstract and matched terms</summary><p className="whitespace-pre-wrap break-words muted">{r.paper.abstract||'Abstract unavailable'}</p>{r.fields.filter(f=>f.term).map(f=><p className="text-[12px] break-words" key={f.id}>{f.label}: {f.matched.join(', ')||'none'}</p>)}</details>
        <button type="button" className={controls()} disabled={!!saved[r.paper.id]} onClick={()=>{try{fence.start();const exists=getStore('library',[]).some(p=>p.id===r.paper.id);const ok=!exists&&saveToLibrary(r.paper,project.id);setSaved(s=>({...s,[r.paper.id]:ok?'Saved to this project':'Already in library — use its existing filing controls'}));}catch(e){setError(e.message);}}}>{saved[r.paper.id]||'Save paper to this project'}</button>
      </article>)}
      {result.gaps.length>0&&<section className="rounded-xl bg-surface-wash p-3 space-y-1 text-[13px]"><b>Candidate differences to investigate (not established gaps)</b>{result.gaps.map(g=><p key={g.label}>{g.label}: “{g.requested}” was not fully visible in {g.notFullySeen}/{g.readable} top readable abstracts not flagged by returned index metadata. Check full text and terminology. Examples: {g.examples.join('; ')}.</p>)}</section>}
      <p className="muted text-[12px]">Search dates, query and returned sources are the provenance. Unindexed theses, non-English studies and ongoing work may be missed.</p>
      <CopyButton label="Copy search record" text={JSON.stringify({at:result.at,query,since:result.since,completed:result.completed,failed:result.failed,records:result.ranked.map(r=>({title:r.paper.title,doi:r.paper.doi,pmid:r.paper.pmid,year:r.paper.year,fields:r.fields,retracted:r.paper.retracted??null,foundIn:r.paper.foundIn})),gaps:result.gaps},null,2)}/>
    </div>}
  </Panel>;
}
function Protocol({project,proposal,papers}) {
  const [show,setShow]=useState(false);
  const result=useMemo(()=>show?protocolQuality(proposal,papers):null,[show,proposal,papers]);
  return <Panel title="Protocol Quality Gate" desc="Find missing inputs before data collection" test="protocol">
    <p className="muted text-[13px]">Screens your current proposal, not old project copies. Resolve blockers in the proposal before collecting data. Reconfirm changed proposal steps to keep project memory current. The app does not certify methodology or ethics approval.</p>
    <button type="button" className="btn-primary w-full" onClick={()=>setShow(true)}>Check the protocol</button>
    {result&&<div className="space-y-2" data-quality-protocol-results>
      <p role="status" className="font-semibold text-[14px]">{result.screened?(result.blockers?`${result.blockers} blockers — do not start collection yet`:'No automated blocker detected — human review and approvals still required'):'No current structured proposal to screen'}</p>
      <Link className="font-semibold text-brand-700 underline text-[13px]" to={`/proposal?project=${encodeURIComponent(project.id)}&fromStage=proposal`}>Open this project's proposal to resolve findings</Link>
      <Findings rows={result.rows}/>
    </div>}
  </Panel>;
}
function Evidence({project,papers}) {
  const [claim,setClaim]=useState('');const [chosen,setChosen]=useState([]);
  const [identity,setIdentity]=useState({});const [retractions,setRetractions]=useState({});const [assessment,setAssessment]=useState({});
  const [busy,setBusy]=useState('');const [error,setError]=useState('');
  const fence=useFence(project.id);const runRef=useRef(null);
  useEffect(()=>()=>runRef.current?.abort(),[]);
  const signature=JSON.stringify(papers.map(p=>[p.id,p.doi,p.pmid,p.abstract]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  useEffect(()=>{setIdentity({});setRetractions({});setAssessment({});setChosen([]);runRef.current?.abort();},[signature]);
  const matrix=evidenceMatrix(papers,claim,identity,retractions,assessment);
  const picked=matrix.filter(r=>chosen.includes(r.key)).map(r=>({...r.paper,retracted:r.retractionState==='retracted'?true:r.retractionState==='not-flagged-in-index'?false:null}));
  const run=async(kind)=>{
    if(busy||!picked.length)return;setBusy(kind);setError('');let scope;
    try{
      scope=fence.start();
      if(kind==='identity'){
        const entries=picked.map((p,i)=>{const raw=formatReference(p,'vancouver');return {raw,number:i+1,titleGuess:p.title,...extractFields(raw)};});
        const out=await verifyNewBatch(entries,{check:()=>{if(!fence.live(scope))throw Error('Project changed; stopped');}});
        if(!fence.live(scope))return;
        setIdentity(old=>({...old,...Object.fromEntries(out.map((r,i)=>[itemKey(picked[i])||picked[i].id,r]))}));
        const checked=await checkRetractionsAndAccess(picked.map(p=>({...p,doi:doiKey(p.doi)})));
        if(fence.live(scope))setRetractions(old=>({...old,...Object.fromEntries([...checked].map(([k,v])=>[k,{...v,retracted:old[k]?.retracted===true?true:v.retracted}]))}));
      }else{
        runRef.current?.abort();const session=newAiRunScope();runRef.current=session;
        const check=()=>{session.check();if(!fence.live(scope))throw Error('Project changed; stopped');};
        const out=await assessClaimRows(claim,picked,{check,askFor:async prompt=>{check();return parseJsonReply(await ask(prompt,{...session.options(),json:true}));}});
        if(fence.live(scope))setAssessment(old=>({...old,...out}));
      }
    }catch(e){if(!scope||fence.live(scope))setError(e.message||'Check failed');}
    finally{if(!scope||fence.live(scope))setBusy('');}
  };
  const support=matrix.filter(r=>r.claimState==='supports'||r.claimState==='partly'), opposite=matrix.filter(r=>r.claimState==='opposite');
  return <Panel title="Evidence Matrix & Citation Checker" desc="Bibliographic identity, claim support, contradictions and retraction checks" test="evidence">
    <p className="muted text-[13px]">Only papers already filed in this project are shown. A matched reference is not evidence that it supports your claim. Abstract extraction is preliminary, not full-text appraisal. AI checks only the supplied abstract excerpt (up to 2,500 characters), and quoted wording must match it; even then the result requires your review. Use the existing Library search and evidence controls for full-text reading.</p>
    {!matrix.length&&<Link to={`/literature?project=${encodeURIComponent(project.id)}`} className="text-brand-700 underline text-[13px]">Find and save papers to this project first</Link>}
    <label className="block text-[13px] font-semibold">One specific claim to compare (optional)
      <textarea className="input w-full mt-1" rows={3} maxLength={600} value={claim} disabled={!!busy} onChange={e=>{setClaim(e.target.value);setAssessment({});}} placeholder="A precise, non-identifying research claim"/>
    </label>
    <p className="muted text-[12px]">Select up to eight papers per check ({chosen.length} selected).</p>
    {matrix.map(r=><article key={r.key} className="border border-line rounded-xl p-3 space-y-1.5 text-[13px]" data-quality-paper>
      <label className="font-semibold flex items-start gap-2"><input type="checkbox" checked={chosen.includes(r.key)} disabled={!!busy||(!chosen.includes(r.key)&&chosen.length>=8)} onChange={e=>setChosen(c=>e.target.checked?[...c,r.key]:c.filter(x=>x!==r.key))}/><span className="min-w-0 flex-1 break-words">{r.paper.title}</span></label>
      <p className="muted text-[12px] break-words">{[r.paper.year,r.paper.journal,r.paper.source].filter(Boolean).join(' · ')} {safeLink(r.paper)&&<a href={safeLink(r.paper)} target="_blank" rel="noreferrer" className="text-brand-700 underline">Open source</a>}</p>
      <p>Identity: <b>{r.metadataState}</b> · Retraction: <b>{r.retractionState}</b> · Claim: <b>{r.claimState}</b></p>
      {r.retractionState==='retracted'&&<p className="text-red-700 dark:text-red-300">Retracted — investigate and exclude as supporting evidence unless explicitly discussing the retraction.</p>}
      {r.numbers.length>0&&<p className="text-amber-800 dark:text-amber-200">Claim numbers not present in abstract: {r.numbers.join(', ')}; check units and source full text.</p>}
      {r.claimQuote&&<p className="break-words">Source quote: “{r.claimQuote}”</p>}{r.claimWhy&&<p className="muted">{r.claimWhy}</p>}
      <details><summary className="cursor-pointer font-semibold">Abstract / extracted study measurements</summary><p className="muted whitespace-pre-wrap break-words">{r.paper.abstract||'Abstract not available'}</p>{Object.entries(r.extraction).map(([k,v])=><p key={k} className="text-[12px] break-words">{k}: {v.value} — {v.evidence}</p>)}</details>
    </article>)}
    {support.length>0&&opposite.length>0&&<p role="alert" className="text-amber-800 dark:text-amber-200 text-[13px]">Selected abstracts suggest different directions for this claim. Assess populations, definitions, design and certainty rather than counting studies as votes.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={controls()} disabled={!picked.length||!!busy} onClick={()=>run('identity')}>Verify identity & retractions</button>
      <button type="button" className={controls()} disabled={!picked.length||!claim.trim()||!!busy} onClick={()=>run('claim')}>AI claim support check</button>
    </div>
    <AiUseNote acceptFirst/>
    <Status error={error} busy={busy}/>
    <CopyButton label="Copy evidence matrix" text={matrix.map(r=>[r.paper.title,r.paper.doi||r.paper.pmid,r.metadataState,r.retractionState,r.claimState,r.claimQuote,r.claimWhy].join('\t')).join('\n')}/>
  </Panel>;
}
function Reviewer({project,stage}) {
  const [ownProfiles]=useStore('journalProfiles',[]);
  const profiles=allProfiles(ownProfiles);
  const [target,setTarget]=useState('');const [article,setArticle]=useState('research');
  const [result,setResult]=useState(null);const [error,setError]=useState('');const [sourceText,setSourceText]=useState('');
  const doc=useDoc(project.id);
  const profile=profiles.find(p=>p.id===target);
  const run=()=>{try{
    if(!currentMemoryScope(project.id))throw Error('Sign in and reopen this project.');
    const text=getManuscriptText(project.id);setSourceText(text);setResult(manuscriptQuality(text,{profile,articleType:article,project}));setError('');
  }catch(e){setError(e.message);}};
  const stale=result&&sourceText!==getManuscriptText(project.id);
  return <Panel title={stage==='publish'?'Manuscript Reviewer & Submission check':'Manuscript Reviewer'} desc="Prioritised methodological, statistical and reporting findings" test="reviewer">
    <p className="muted text-[13px]">Runs existing local method, statistics, citation and reporting screens against the entire current manuscript. Findings are checks to verify, not a consultant's peer review or proof of guideline compliance. No model calls.</p>
    <label className="block font-semibold text-[13px]">Journal target (optional)<select className="input w-full mt-1" value={target} onChange={e=>{setTarget(e.target.value);setResult(null);setArticle('research');}}><option value="">General scientific review</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    {profile&&<label className="block font-semibold text-[13px]">Article type<select className="input w-full mt-1" value={article} onChange={e=>{setArticle(e.target.value);setResult(null);}}>{(profile.articleTypes||[]).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
    <button className="btn-primary w-full" type="button" onClick={run}>Review current manuscript</button><Status error={error}/>
    {result&&<div className="space-y-2" data-quality-review-results>
      {stale&&<p role="alert" className="text-amber-800 dark:text-amber-200 text-[13px]">Manuscript changed since this screen ran. Run again.</p>}
      {!stale&&<><p className="text-[13px]">{result.screened?`${result.chars.toLocaleString()} characters screened · ${result.design}${result.guideline?' · '+result.guideline:''}`:'No manuscript available'}</p>
        {profile&&<p className="text-[12px] muted">Journal requirements reflect the saved profile; confirm against <a className="underline text-brand-700" href={profile.guidelinesUrl} target="_blank" rel="noreferrer">current author guidance</a> before submission.</p>}
        <Findings rows={result.rows}/>
      </>}
    </div>}
  </Panel>;
}
const watchesOf=(alerts,id)=>alerts.filter(a=>a.kind==='project-quality-watch'&&a.projectId===id);
function Watch({project}) {
  const [alerts]=useStore('alerts',[]);const watch=watchesOf(alerts,project.id)[0]||null;
  const [query,setQuery]=useState('');const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const fence=useFence(project.id);
  const checkRef=useRef(false);
  const check=async({force=false}={})=>{
    if(checkRef.current)return;
    const current=watchesOf(getStore('alerts',[]),project.id)[0];if(!current)return;
    // Manual rechecks require a short delay; automatic repeats after failure are throttled.
    const prior=new Date(current.lastAttempt||0).getTime();if(prior&&(Date.now()-prior<(force?60_000:24*3600_000))){if(force)setError('A check was just attempted. Wait one minute before retrying.');return;}
    checkRef.current=true;setBusy(true);setError('');let scope;
    try{
      scope=fence.start(); const r=await publicIdeaSearch({query:current.query,since:new Date().getFullYear()-1,idea:{}},{pubmed:searchPubMed,openalex:searchOpenAlex,limit:15});
      if(!fence.live(scope))return;
      const all=getStore('alerts',[]), live=all.find(a=>a.id===current.id&&a.projectId===project.id&&a.query===current.query);
      if(live)setStore('alerts',all.map(a=>a.id===current.id?updateProjectWatch(live,r):a));
    }catch(e){if(!scope||fence.live(scope))setError(e.message||'Watch check failed');}
    finally{checkRef.current=false;if(!scope||fence.live(scope))setBusy(false);}
  };
  useEffect(()=>{if(projectWatchDue(watch))check();},[watch?.id]); // one check per opening, not a background task
  const enable=()=>{
    try{fence.start();if(!consent||!validPublicQuery(query))return;
      if(watchesOf(getStore('alerts',[]),project.id).length)return;
      setStore('alerts',[{id:uid(),kind:'project-quality-watch',projectId:project.id,topic:'Project literature watch',query:query.trim(),made:new Date().toISOString(),seen:[]},...getStore('alerts',[])]);
      setQuery('');setConsent(false);setError('');
    }catch(e){setError(e.message);}
  };
  const stop=()=>{try{fence.start();setStore('alerts',getStore('alerts',[]).filter(a=>!(a.kind==='project-quality-watch'&&a.projectId===project.id)));setError('');}catch(e){setError(e.message);}};
  const clear=()=>{try{fence.start();setStore('alerts',getStore('alerts',[]).map(a=>a.id===watch?.id?{...a,newPapers:[]}:a));}catch(e){setError(e.message);}};
  return <Panel title={`Literature Watch${watch?.newPapers?.length?` · ${watch.newPapers.length} new`:''}`} desc="Opt-in project-specific checks for new potentially relevant papers" test="watch">
    <p className="muted text-[13px]">When this project’s literature stage is opened, the app checks PubMed and OpenAlex if {QUALITY_WATCH_DAYS} days have passed. Manual check available. No closed-app background job, email or push notification; results appear here. First complete check establishes the baseline. Returned papers are candidates, not confirmed changes to novelty or evidence.</p>
    {!watch?<><label className="block text-[13px] font-semibold">Public scholarly search (not the full proposal)
      <input className="input w-full mt-1" maxLength={240} value={query} onChange={e=>setQuery(e.target.value)} placeholder="neonatal sepsis mortality predictors"/></label>
      <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>I agree to send these search terms to the public indexes on future checks, and have removed patient identifiers/confidential details.</span></label>
      <button type="button" className="btn-primary w-full" disabled={!validPublicQuery(query)||!consent} onClick={enable}>Start watching this project</button>
    </>:<div className="space-y-2">
      <p className="font-semibold text-[13px] break-words">Query: {watch.query}</p>
      <p className="muted text-[12px]">Baseline/last check: {fmtDate(watch.lastChecked)} · Last attempt: {fmtDate(watch.lastAttempt)} · Next eligible check: {fmtDate(new Date(watchNextTime(watch)).toISOString())}</p>
      {!!watch.lastFailures?.length&&<p role="status" className="text-amber-800 dark:text-amber-200 text-[13px]">Did not answer: {watch.lastFailures.join(', ')}. Results incomplete.</p>}
      <div className="flex flex-wrap gap-2"><button className={controls()} type="button" disabled={busy} onClick={()=>check({force:true})}>Check now</button><button className={controls()} type="button" onClick={stop}>Stop watch</button>{!!watch.newPapers?.length&&<button type="button" className={controls()} onClick={clear}>Mark new results read</button>}</div>
      {watch.lastChecked&&<p className="text-[13px]">{watch.newPapers?.length||0} newly seen potentially relevant records.</p>}
      {(watch.newPapers||[]).map(p=><PaperTitle key={itemKey(p)} paper={p}/>)}
    </div>}
    <Status error={error} busy={busy}/>
  </Panel>;
}
/** Only mounted within the existing project stages, behind the Assistant access route. */
export default function ResearchQuality({project,stage}) {
  const [proposals]=useStore('proposals',[]);const [library]=useStore('library',[]);
  const options=proposals.filter(p=>p.projectId===project.id&&p.chain);
  const [selected,setSelected]=useState('');
  const proposal=qualityProposal(project.id,proposals)||options.find(p=>p.id===selected)||null;
  const papers=useMemo(()=>library.filter(p=>p.projectId===project.id),[library,project.id]);
  if(!['question','literature','proposal','write','publish'].includes(stage))return null;
  return <section className="space-y-3" aria-label="Scientific quality checks">
    <p className="flex items-center gap-2 text-[14px] font-bold px-1"><ShieldCheck size={17} className="text-brand-700"/> Scientific quality checks</p>
    {options.length>1&&['question','proposal'].includes(stage)&&<label className="block text-[13px] font-semibold">Proposal to assess<select className="input mt-1 w-full" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select the proposal</option>{options.map(x=><option value={x.id} key={x.id}>{x.title||x.id}</option>)}</select></label>}
    {stage==='question'&&<Idea key={proposal?.id||'new'} project={project} proposal={proposal}/>}
    {stage==='proposal'&&<Protocol project={project} proposal={proposal} papers={papers}/>}
    {stage==='literature'&&<><Evidence project={project} papers={papers}/><Watch project={project}/></>}
    {['write','publish'].includes(stage)&&<Reviewer project={project} stage={stage}/>}
  </section>;
}
