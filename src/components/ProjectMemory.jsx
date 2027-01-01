import { useEffect, useMemo, useState } from 'react';
import { BookMarked, ChevronDown, Clock, History } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { DOMAINS, MEMORY_ENABLED, memoryKey, inspectMemory, decisionLabel, decisionText, memoryHeads, paperReference } from '../lib/projectMemory.js';
import { currentMemoryScope, saveProjectDecision } from '../lib/projectMemoryStore.js';

const dateOf=at=>new Date(at).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
function DecisionCard({event,state}) {
 return <article className="rounded-xl border border-line bg-card p-3 text-[13px]" dir="auto">
   <div className="flex items-center justify-between gap-2"><strong>{decisionLabel(event)}</strong><span className="muted text-[11px]">{dateOf(event.at)}</span></div>
   {state&&<p className={state==='Current'?'text-emerald-700':'text-amber-700'}>{state}</p>}
   <p className="mt-1 whitespace-pre-line break-words">{decisionText(event)}</p>
   {event.kind==='proposal'&&<p className="muted mt-1">Source: confirmed proposal step · {event.proposalId.slice(-8)} · version {event.id.slice(-8)}</p>}
   {event.source&&<p className="muted mt-1">Saved reference (not independent verification): {event.source.title}{event.source.doi&&<> · DOI {event.source.doi}</>}{event.source.pmid&&<> · PMID {event.source.pmid}</>}</p>}
   {event.kind==='decision'&&!event.source&&<p className="muted mt-1">Researcher-approved decision · no evidence source attached.</p>}
 </article>;
}
export default function ProjectMemory({projectId}) {
 const [account]=useStore('account',null),[dataOwner]=useStore('dataOwner',null),[projects]=useStore('projects',[]),[events]=useStore(memoryKey(projectId),[]);
 const [proposals]=useStore('proposals',[]),[library]=useStore('library',[]);
 const [,refreshScope]=useState(0);
 useEffect(()=>{const changed=e=>{if(e.key==='era:dataOwner'||e.key==='era:account'||e.key===null)refreshScope(n=>n+1);};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);
 const scope=account?.uid&&dataOwner===account.uid&&projects.some(p=>p?.id===projectId)?currentMemoryScope(projectId):null;
 const view=useMemo(()=>inspectMemory({events,scope,proposals,library}),[events,scope?.ownerId,scope?.projectId,proposals,library]); // eslint-disable-line react-hooks/exhaustive-deps
 const [domain,setDomain]=useState('protocol'),[value,setValue]=useState(''),[source,setSource]=useState(''),[ack,setAck]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[history,setHistory]=useState(10);
 const activeHeads=memoryHeads(events,scope).find(h=>h.slot==='decision:'+domain);
 const expectedHeads=activeHeads?.heads.map(e=>e.id)||[];
 const available=library.map(p=>paperReference(p,scope)).filter(Boolean);
 function save(withdrawn=false){
   setMessage('');setError('');
   if(!scope)return;
   try{
     saveProjectDecision(projectId,scope.ownerId,{domain,value,sourceId:withdrawn?'':source,expectedHeads,withdrawn});
     setValue('');setSource('');setAck(false);setMessage(withdrawn?'Decision withdrawn; its previous version is in the history.':'Decision approved and saved to this project.');
   }catch(e){setError(e.message||'Could not save this decision.');}
 }
 if(!MEMORY_ENABLED||!scope)return null;
 return <details className="rounded-2xl border border-line bg-card p-3" data-project-memory>
  <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-semibold">
    <BookMarked size={18} className="mod-ink shrink-0" aria-hidden="true"/><span className="flex-1">Project memory &amp; provenance</span>
    <span className="muted text-[12px]">{view.current.length} current</span><ChevronDown size={16} aria-hidden="true"/>
  </summary>
  <div className="mt-3 space-y-3">
   <p className="muted text-[12px]">Only your confirmed proposal steps and decisions you approve are retained in this project’s account history. The assistant uses a small relevant selection, not all your chat. Historical versions are not used as current facts.</p>
   {view.corrupt&&<p role="alert" className="rounded-xl bg-amber-50 p-2 text-[12px] text-amber-900">The decision history needs validation. Existing versions will not be sent to AI.</p>}
   {view.multipleProposals&&<p className="rounded-xl bg-amber-50 p-2 text-[12px] text-amber-900">Multiple proposals are linked. Proposal decisions are not injected until the project has one unambiguous proposal.</p>}
   {!!view.stale.length&&<p role="status" className="rounded-xl bg-amber-50 p-2 text-[12px] text-amber-900">{view.stale.length} previous decision(s) changed or lost their source. Reconfirm in the proposal or approve a new decision. They will not be sent to AI.</p>}
   {!!view.conflicts.length&&<p role="status" className="rounded-xl bg-amber-50 p-2 text-[12px] text-amber-900">{view.conflicts.length} conflicting decision version(s) are withheld. For manual decisions, select the type and approve the correct version after reviewing the history. For a proposal, reconfirm its step.</p>}
   {view.current.map(e=><DecisionCard key={e.id} event={e} state="Current"/>)}
   {!view.current.length&&<p className="muted text-[13px]">No eligible confirmed decisions yet. Confirm your proposal steps or record a decision below.</p>}
   <div className="space-y-2 border-t border-line pt-3">
    <p className="text-[13px] font-semibold">Approve a research decision</p>
    <label className="block text-[12px]">Type<select className="input mt-1 w-full" value={domain} onChange={e=>{setDomain(e.target.value);setValue('');setSource('');setAck(false);setMessage('');setError('');}}>{Object.entries(DOMAINS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    {activeHeads?.heads.length>0&&<div className="rounded-xl bg-surface-wash px-2.5 py-2 text-[12px]">
     {activeHeads.heads.map(e=><p key={e.id} className="whitespace-pre-line break-words">{e.withdrawn?'Withdrawn':e.value}</p>)}<p className="muted mt-1">Approving a new decision replaces the current version, while keeping the history.</p>
    </div>}
    <label className="block text-[12px]">Decision (research plan only; no identifiable patient details)<textarea className="input mt-1 w-full" rows={3} maxLength={350} value={value} onChange={e=>{setValue(e.target.value);setAck(false);}} placeholder="e.g. Adjust the primary analysis for gestational age and admission weight."/></label>
    <div className="flex justify-end text-[11px] muted">{value.length}/350</div>
    <label className="block text-[12px]">Supporting saved paper (optional)<select value={source} onChange={e=>{setSource(e.target.value);setAck(false);}} className="input mt-1 w-full"><option value="">No source attached</option>{available.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
    <label className="flex items-start gap-2 text-[12px]"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} className="mt-0.5"/><span>I confirm this is my research decision, contains no identifiable patient information, and may be used as context in the AI Research Assistant.</span></label>
    <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary min-h-[44px] text-[13px]" disabled={!ack||!value.trim()} onClick={()=>save(false)}>Approve &amp; save</button>{activeHeads?.heads.some(e=>!e.withdrawn)&&<button type="button" className="btn-ghost min-h-[44px] text-[13px]" onClick={()=>save(true)}>Withdraw decision</button>}</div>
    {error&&<p role="alert" className="text-[12px] text-red-700">{error}</p>}{message&&<p role="status" className="text-[12px] text-emerald-700">{message}</p>}
   </div>
   {!!view.history.length&&<details className="border-t border-line pt-3"><summary className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold"><History size={15}/> Version history ({view.history.length})</summary><div className="mt-2 space-y-2">{view.history.slice(0,history).map(e=><DecisionCard key={e.id} event={e} state={view.current.some(c=>c.id===e.id)?'Current':view.stale.some(c=>c.id===e.id)?'Needs reconfirmation':'History'}/>)}</div>{history<view.history.length&&<button type="button" className="btn-soft mt-2 text-[12px]" onClick={()=>setHistory(n=>n+10)}>Show more versions</button>}</details>}
  </div>
 </details>;
}

/** Captured version references show exactly which context was supplied; they
 * are not proof that the model's particular sentence is supported. */
export function AnswerMemoryTrace({trace}) {
 if(!MEMORY_ENABLED||!Array.isArray(trace)||!trace.length)return null;
 return <details className="mt-1 rounded-xl border border-line p-2 text-[12px]">
   <summary className="flex cursor-pointer items-center gap-2 font-semibold"><Clock size={13}/> Project context used ({trace.length})</summary>
   <p className="muted mt-1">Decision versions sent to the AI. This is a context record, not verification of its claims.</p>
   {trace.map(e=><div key={e.id} className="mt-2 border-t border-line pt-1"><strong>{e.label} · {dateOf(e.at)} · {String(e.id).slice(-8)}</strong><p className="whitespace-pre-line break-words">{e.fields.join('\n')}</p>{e.source&&<p className="muted">{e.source.title}{e.source.doi?' · DOI '+e.source.doi:''}</p>}</div>)}
 </details>;
}
