import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,ShieldCheck,Loader2} from 'lucide-react';
import {Link} from 'react-router-dom';
import {getStore,setStore,useStore} from '../lib/store.js';
import {currentMemoryScope,sameMemoryScope} from '../lib/projectMemoryStore.js';
import {getManuscriptText,textKey,useDoc} from '../lib/manudoc.js';
import {qualityProposal} from '../lib/researchQuality.js';
import {qualityInputs,qualityVersion,localSuggestions,suggestionsKey,suggestionGroup,visibleSuggestions,recordSuggestionDecision,councilDomain,councilPrompt,councilSaved,normalizeCouncil,saveCouncilReview} from '../lib/projectSuggestions.js';
import {newAiRunScope} from '../lib/aiRunScope.js';
import {ask} from '../lib/ai.js';
import {parseJsonReply} from '../lib/fixes.js';
import {AiUseNote} from './AiLocked.jsx';
import {CopyButton} from './ui.jsx';

const actionClass='btn-soft min-h-[44px] px-3 text-[13px]';
const statusLabels={'new':'New','needs-recheck':'Source changed · recheck','accepted':'Accepted to act on','dismissed':'Dismissed for this version','deferred':'Deferred'};
const active=r=>r.status==='new'||r.status==='needs-recheck'||r.severity==='blocker';
function href(projectId,row){
  const p=encodeURIComponent(projectId);
  if(row.domain==='proposal') {
    const step=['idea','question','known','gap','aims','design','sample','measures','criteria','search','synth','plan','document'].includes(row.next)?row.next:'document';
    return '/proposal?project='+p+'&step='+step;
  }
  if(row.domain==='evidence')return '/literature?project='+p;
  if(row.domain==='data')return '/analysis?project='+p+'&data='+encodeURIComponent(row.anchor);
  return '/project/'+p+'?stage=write';
}
function Finding({row,projectId,decide}){
  const [editing,setEditing]=useState(false),[note,setNote]=useState(row.note||'');
  return <article data-suggestion-id={row.id} data-suggestion-status={row.status} className="rounded-xl border border-line p-3 space-y-2 text-[13px] leading-5 break-words">
    <p className="flex flex-wrap gap-1.5 text-[11px] font-semibold muted">{row.sources?.map(s=><span key={s} className="bg-surface-wash rounded-full px-2 py-1">{s}</span>)}<span>{statusLabels[row.status]}</span></p>
    <p className={row.severity==='blocker'?'font-bold text-red-700 dark:text-red-300':'font-semibold'}>{row.area}{row.severity==='blocker'?' · unresolved check':''}</p>
    <p>{row.detail}</p>
    {row.evidence&&<details><summary className="cursor-pointer muted">Supporting text / rule</summary><p className="mt-1 whitespace-pre-wrap">{row.evidence}</p></details>}
    {row.action&&<><p className="font-semibold">Suggested next action</p><p>{row.action}</p></>}
    {row.alternatives?.length>0&&<div className="rounded-lg bg-surface-wash p-2"><b>Additional perspective — compare before applying</b>{row.alternatives.map((x,i)=><p key={i}>{x.reason} {x.action}</p>)}</div>}
    {row.note&&<p className="muted">Your plan: {row.note}</p>}
    {editing?<div className="space-y-2">
      <label className="block">Edit your intended change (does not edit the source)<textarea className="input w-full mt-1" rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <div className="flex flex-wrap gap-2"><button type="button" className={actionClass} onClick={()=>{if(decide(row,'accepted',note))setEditing(false);}}>Save plan</button><button type="button" className={actionClass} onClick={()=>setEditing(false)}>Cancel</button></div>
    </div>:<div className="flex flex-wrap items-center gap-2">
      <Link className={actionClass} to={href(projectId,row)}>Open source</Link>
      {row.status==='accepted'||row.status==='dismissed'||row.status==='deferred'?<button type="button" className={actionClass} onClick={()=>decide(row,'new')}>Reopen</button>:<>
        <button type="button" className={actionClass} onClick={()=>decide(row,'accepted')}>Accept to act</button>
        <button type="button" className={actionClass} onClick={()=>{setNote(row.note||row.action||'');setEditing(true);}}>Edit plan</button>
        <details><summary className="min-h-[44px] flex items-center cursor-pointer muted">More</summary><div className="flex flex-wrap gap-1"><button className={actionClass} type="button" onClick={()=>decide(row,'deferred')}>Later</button><button className={actionClass} type="button" onClick={()=>decide(row,'dismissed')}>Dismiss</button></div></details>
      </>}
      {row.action&&<CopyButton label="Copy suggestion" text={row.action}/>}
    </div>}
    {row.severity==='blocker'&&row.status!=='new'&&row.status!=='needs-recheck'&&<p className="muted text-[12px]">Still detected in the saved source. A review decision does not clear this check.</p>}
  </article>;
}
function CouncilReview({input,local,ledger,scope,stage,liveInput,save,errorTo}){
  const domain=councilDomain(stage);
  const seed=domain==='proposal'?input.question:'';
  const [context,setContext]=useState(seed),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const runRef=useRef(null);
  useEffect(()=>()=>runRef.current?.abort(),[]);
  const cached=councilSaved(ledger,scope,domain,input.versions[domain]);
  const oldReviewCount=ledger.filter(x=>x.kind==='council'&&x.domain===domain&&x.projectId===scope?.projectId&&x.ownerId===scope?.ownerId&&x.version!==input.versions[domain]).length;
  let prompt='';try{prompt=councilPrompt(context,domain,local);}catch{/* never send invalid data */}
  const run=async()=>{
    if(busy||cached||!approved||!prompt||!scope)return;
    const requestScope=scope, version=input.versions[domain],snapshot=input, reviewedLocal=local;
    setBusy(true);setMessage('');errorTo('');
    runRef.current?.abort();const run=newAiRunScope();runRef.current=run;
    const check=()=>{
      run.check();
      if(!sameMemoryScope(requestScope)||liveInput()?.versions[domain]!==version)throw Error('Source or account changed. Review cancelled; nothing was saved.');
    };
    try{
      check();
      const reply=await ask(prompt,{...run.options(),json:true,capability:'reason',budget:6500});
      check();
      const findings=normalizeCouncil(parseJsonReply(reply),{input:snapshot,domain,local:reviewedLocal});
      check();
      save(rows=>saveCouncilReview({ledger:rows,scope:requestScope,input:snapshot,domain,findings}));
      setMessage(findings.length?'Review saved in this inbox. Expand the findings above.':'No suggestions returned for this excerpt. This is not a quality pass.');
      setApproved(false);
    }catch(e){if(sameMemoryScope(requestScope))setMessage(e.message||'Review failed. You may retry.');}
    finally{if(runRef.current===run){setBusy(false);runRef.current=null;}}
  };
  return <details className="rounded-xl border border-line p-2.5 space-y-2" data-council-review>
    <summary className="cursor-pointer text-[13px] font-semibold min-h-[44px] flex items-center">Research Council review {cached?'· this version reviewed':''}</summary>
    <p className="muted text-[12px]">Optional AI advice from four perspectives in one request, subject to your current provider/subscription and its cost or quota. Not a verified peer review. Runs while this project screen stays open; no closed-app background task.</p>
    {!cached&&oldReviewCount>0&&<p className="muted text-[12px]">An earlier review is stale because the saved source changed. Its suggestions are not reused as current advice.</p>}
    {cached?<p className="text-[13px]">{cached.findings?.length||0} suggestions saved. If the underlying content changes, the next version can be reviewed. Reopening the project will not spend another request.</p>:<>
      <label className="block text-[13px] font-semibold">Research excerpt or question to review<textarea rows={3} maxLength={3500} className="input mt-1 w-full" value={context} disabled={busy} onChange={e=>{setContext(e.target.value);setApproved(false);}} placeholder="Paste a non-identifying research excerpt or question."/></label>
      <details><summary className="cursor-pointer text-[12px] font-semibold">Preview exactly what will be sent</summary><pre className="text-[12px] whitespace-pre-wrap break-words mt-2">{prompt||'Enter a safe, non-identifying research excerpt.'}</pre></details>
      <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={approved} disabled={busy||!prompt} onChange={e=>setApproved(e.target.checked)}/><span>I reviewed the excerpt and local finding hints. No patient identifiers or confidential material; I approve one AI review of this version.</span></label>
      <AiUseNote acceptFirst/>
      <button className="btn-primary w-full" type="button" disabled={busy||!approved||!prompt} onClick={run}>{busy?<><Loader2 size={16} className="animate-spin"/> Review running…</>:'Review this version'}</button>
      {busy&&<button className={actionClass} type="button" onClick={()=>runRef.current?.abort()}>Cancel review</button>}
    </>}
    {message&&<p role="status" className="text-[13px] break-words">{message}</p>}
  </details>;
}
/** One inbox; actual findings are computed on the device after source saves. */
export default function ProjectSuggestions({project,stage,proposal,papers,children,compact=false}){
  const [account]=useStore('account',null);const [owner]=useStore('dataOwner',null);
  const [ledger]=useStore(suggestionsKey(project.id),[]);
  const [datasets]=useStore('datasets',[]);
  const [analysisHistory]=useStore('analysisHistory',{});
  const doc=useDoc(project.id);
  const [original]=useStore(textKey(project.id),'');
  const text=useMemo(()=>getManuscriptText(project.id),[doc,original,project.id]);
  const input=useMemo(()=>qualityInputs({project,proposal,papers,manuscript:text,datasets,analysisHistory}),[project,proposal,papers,text,datasets,analysisHistory]);
  const signature=qualityVersion(input.versions);
  const [screen,setScreen]=useState(null);const cacheRef=useRef({});
  const [filter,setFilter]=useState('current');const [limit,setLimit]=useState(4);const [error,setError]=useState('');
  const scope=account?.uid&&owner===account.uid?currentMemoryScope(project.id):null;
  const ownerId=scope?.ownerId;
  useEffect(()=>{
    if(!ownerId){setScreen(null);return;}
    const timer=setTimeout(()=>{
      if(!sameMemoryScope({ownerId,projectId:project.id}))return;
      try{
        const previous=cacheRef.current, next={ownerId,projectId:project.id};
        for(const domain of ['proposal','evidence','data','manuscript']){
          const old=previous.ownerId===ownerId&&previous.projectId===project.id?previous[domain]:null;
          next[domain]=old?.version===input.versions[domain]?old:{version:input.versions[domain],rows:localSuggestions(input,[domain])};
        }
        cacheRef.current=next;
        setScreen({signature,ownerId,rows:['proposal','evidence','data','manuscript'].flatMap(domain=>next[domain].rows).sort((a,b)=>({blocker:0,review:1,suggestion:2})[a.severity]-({blocker:0,review:1,suggestion:2})[b.severity])});
        setError('');
      }
      catch{setError('Some local quality checks could not run. Open advanced checks to review manually.');}
    },350);
    return()=>clearTimeout(timer);
    // Only recalculate when scientific inputs change; no polling/no requests.
  },[signature,ownerId,project.id]);
  const current=screen?.signature===signature&&screen?.ownerId===ownerId;
  const local=current?screen.rows:[];
  const rows=current?visibleSuggestions({input,local,ledger,scope}):[];
  const relevant=rows.filter(r=>filter==='all'||suggestionGroup(stage)==='all'||r.group===suggestionGroup(stage));
  const shown=relevant.filter(active);
  const reviewed=relevant.filter(r=>!active(r));
  const total=shown.length; // Match the selected view; do not overwhelm a current task with unrelated findings.
  const readLatest=()=>{
    if(!scope||!sameMemoryScope(scope))return null;
    const now=getStore('projects',[]).find(p=>p.id===project.id);
    if(!now)return null;
    const proposals=getStore('proposals',[]);
    const chosen=proposal?proposals.find(p=>p.id===proposal.id&&p.projectId===project.id):qualityProposal(project.id,proposals);
    return qualityInputs({project:now,proposal:chosen,papers:getStore('library',[]),manuscript:getManuscriptText(project.id),datasets:getStore('datasets',[]),analysisHistory:getStore('analysisHistory',{})});
  };
  const save=fn=>{
    if(!scope||!sameMemoryScope(scope))throw Error('Project or account changed. Nothing was saved.');
    const key=suggestionsKey(project.id);
    const next=fn(getStore(key,[]));
    if(!sameMemoryScope(scope))throw Error('Account changed. Nothing was saved.');
    setStore(key,next);
  };
  const decide=(row,status,note='')=>{
    try{
      if(!current||!scope||!sameMemoryScope(scope)||qualityVersion(readLatest()?.versions)!==signature)throw Error('Source changed. Wait for the new findings.');
      save(old=>recordSuggestionDecision({ledger:old,scope,finding:row,status,note}));
      setError('');return true;
    }catch(e){setError(e.message);return false;}
  };
  if(!scope)return null;
  return <details className={compact?"border-t border-line space-y-2 px-1 py-1":"rounded-xl border border-line bg-card p-2.5 space-y-3"} data-suggestions-inbox aria-label="Scientific suggestions">
    <summary className={compact?"cursor-pointer list-none min-h-[36px] flex items-center gap-2 text-[12px] font-semibold muted":"cursor-pointer list-none min-h-[44px] flex items-center gap-2 text-[14px] font-semibold"}>
      <ShieldCheck size={18} className="text-brand-700 shrink-0"/><span className="flex-1">Suggestions {current?'('+total+')':'· checking saved work…'}</span><ChevronDown size={16}/>
    </summary>
    <p className="muted text-[12px]">Local checks run after saved changes with no AI request. Findings are guidance, not clinical, statistical or ethics approval. Accepting a plan never edits your document or clears an unresolved check.</p>
    {current&&<label className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">Show<select className="input flex-1 min-w-[120px]" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(4);}}><option value="current">Current section</option><option value="all">All project suggestions</option></select></label>}
    {error&&<p role="alert" className="text-red-700 dark:text-red-300 text-[13px]">{error}</p>}
    {!current&&<p role="status" className="muted text-[13px]">Checking the current saved version…</p>}
    {current&&!shown.length&&<p className="muted text-[13px]">No open automated findings in this section. Missing evidence or unscreened material is not verified.</p>}
    {current&&['blocker','review','suggestion'].map((type,i)=>{
      const group=shown.slice(0,limit).filter(r=>r.severity===type);return group.length>0&&<section key={type} className="space-y-2">
        <h3 className="text-[13px] font-bold">{['Scientific blockers','Improvements','Optional ideas'][i]}</h3>
        {group.map(r=><Finding key={r.id+':'+r.version} row={r} projectId={project.id} decide={decide}/>)}
      </section>;
    })}
    {current&&shown.length>limit&&<button type="button" className={actionClass} onClick={()=>setLimit(n=>n+4)}>Show {Math.min(4,shown.length-limit)} more</button>}
    {!!reviewed.length&&<details className="space-y-2"><summary className="cursor-pointer font-semibold text-[13px] min-h-[44px] flex items-center">Previously reviewed ({reviewed.length})</summary>{reviewed.slice(0,limit).map(r=><Finding key={r.id+':'+r.version} row={r} projectId={project.id} decide={decide}/>)}</details>}
    {current&&stage!=='data'&&<CouncilReview key={ownerId+':'+councilDomain(stage)+':'+input.versions[councilDomain(stage)]} {...{input,local,ledger,scope,stage,liveInput:readLatest,save,errorTo:setError}}/>}
    {['proposal','write','publish'].includes(stage)&&<section className="rounded-xl border border-line p-2.5 space-y-1">
      <h3 className="font-semibold text-[13px]">Reviewer comments</h3>
      <p className="muted text-[12px]">Human review stays separate from automated checks. Open the document and use Review to read tracked changes/comments.</p>
      <Link className={actionClass+' inline-flex items-center'} to={stage==='proposal'?'/proposal?project='+encodeURIComponent(project.id)+'&step=document':'/project/'+encodeURIComponent(project.id)+'?stage=write'}>Open document review</Link>
    </section>}
    {children&&<details className="space-y-3" data-suggestions-advanced><summary className="cursor-pointer font-semibold text-[13px] min-h-[44px] flex items-center">Advanced scientific checks</summary>{children}</details>}
  </details>;
}
