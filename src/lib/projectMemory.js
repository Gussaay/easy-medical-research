// An explicitly confirmed project decision ledger. The proposal stays the
// source of truth: old snapshots can be viewed but never silently reused.
// No raw records, chat transcripts, full papers, extra model or database.
import { chainState, papersOf, designById, staleWords, staleAnalysis } from './proposalchain.js';
import { patientData } from '../../agent-functions/core/privacy.js';

export const MEMORY_PREFIX = 'projectMemory:';
export const MEMORY_ENABLED = import.meta.env?.VITE_PROJECT_MEMORY_PILOT !== '0';
export const memoryKey = id => MEMORY_PREFIX + id;
export const DOMAINS = {
  rationale: 'Research rationale', evidence: 'Evidence selection', protocol: 'Protocol decision',
  collection: 'Data collection', analysis: 'Analysis decision', writing: 'Writing decision',
  publication: 'Publication decision',
};
const STEP_LABELS = { question:'Research question', aims:'Objectives', design:'Study design', sample:'Sample size', measures:'Variables and analysis', criteria:'Eligibility criteria', search:'Search strategy', synth:'Synthesis plan', plan:'Ethics and planning' };
const FIELDS = {
  question: [['question','Question'],['P','Population'],['I','Intervention/exposure'],['C','Comparator'],['O','Outcome']],
  aims: [['general','General objective'],['aims','Specific objectives'],['hypothesis','Hypothesis']],
  design: [['design','Design'],['setting','Setting'],['include','Inclusion criteria'],['exclude','Exclusion criteria'],['sampling','Sampling']],
  sample: [['sampleSizeText','Sample-size calculation']],
  measures: [['vars','Variables'],['analysis','Analysis plan']],
  criteria: [['include','Inclusion criteria'],['exclude','Exclusion criteria'],['limits','Limits']],
  search: [['sources','Databases'],['strategy','Search strategy']],
  synth: [['rob','Risk of bias'],['analysis','Analysis plan']],
  plan: [['ethics','Ethics plan']],
};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const idOk=id=>typeof id==='string'&&id.length>0&&id.length<=160&&!/[\u0000-\u001f~\/]/.test(id);
const trim=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim():'';
const textSafe=s=>typeof s==='string'&&s.length<=2500&&!patientData(s)&&!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(s)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
const uniq=a=>[...new Set(a)];
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeLabel=s=>trim(s).slice(0,190);
export function memoryScope({projectId,ownerId,dataOwner,projects=[]}={}){
  if(!idOk(projectId)||!idOk(ownerId)||dataOwner!==ownerId||!Array.isArray(projects)||!projects.some(p=>p?.id===projectId))return null;
  return {projectId,ownerId};
}
export function paperReference(p,scope){
  if(!p||p.projectId!==scope?.projectId||!idOk(p.id)) return null;
  const title=safeLabel(p.title);
  let doi=trim(p.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'');
  if(!/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i.test(doi)||doi.length>180)doi='';
  const pmid=/^\d{1,12}$/.test(String(p.pmid||''))?String(p.pmid):'';
  if(!title||!textSafe(title))return null;
  return {id:p.id,title,doi,pmid};
}
function fields(proposal,step){
  const f=proposal.chain?.f||{};
  const out=[];
  for(const [key,label] of FIELDS[step]||[]){
    let value=key==='sampleSizeText'?proposal.sampleSizeText:f[key];
    if(key==='design')value=designById(value)?.en||'';
    if(key==='vars')value=(Array.isArray(value)?value:[]).filter(v=>v&&v.role!=='id'&&['outcome','exposure','confounder','background'].includes(v.role)).map(v=>[trim(v.name),trim(v.role),trim(v.type)].filter(Boolean).join(' / ')).filter(Boolean).join('; ');
    else if(Array.isArray(value))value=value.map(trim).filter(Boolean).join('; ');
    else value=trim(value);
    if(value){if(!textSafe(value))return null;out.push({label,value});}
  }
  // Refuse overlong or suspicious snapshots rather than silently truncate them.
  return out.length&&JSON.stringify(out).length<=2400?out:null;
}
export function proposalSnapshot(proposal,step,library,scope){
  if(!scope||proposal?.projectId!==scope.projectId||!idOk(proposal.id)||!own(STEP_LABELS,step)||!proposal.chain?.ok?.[step])return null;
  const papers=papersOf(proposal,Array.isArray(library)?library:[]);
  if(chainState(proposal,papers).steps.find(s=>s.id===step)?.state!=='done')return null;
  if(step==='question'&&staleWords(proposal).question)return null;
  if(step==='measures'&&staleAnalysis(proposal).analysis)return null;
  const values=fields(proposal,step);
  if(!values)return null;
  return {proposalId:proposal.id,step,upstream:String(proposal.chain.ok[step]),fields:values};
}
const slotOf=e=>e.kind==='proposal'?'proposal:'+e.proposalId+':'+e.step:'decision:'+e.domain;
export function scopedEvents(events,scope){
  if(!scope)return [];
  const rows=(Array.isArray(events)?events:[]).filter(e=>e&&e.v===1&&idOk(e.id)&&e.projectId===scope.projectId&&e.ownerId===scope.ownerId&&Number.isFinite(e.at)&&e.at>0&&e.at<=8640000000000000&&Array.isArray(e.parents)&&e.parents.length<=64&&e.parents.every(idOk)&&!e.parents.includes(e.id)&&(
    (e.kind==='decision'&&own(DOMAINS,e.domain)&&((e.withdrawn===true&&e.value==='')||(e.withdrawn===false&&trim(e.value)&&e.value.length<=350&&textSafe(e.value)))&&(!e.source||(idOk(e.source.id)&&typeof e.source.title==='string'&&e.source.title.length<=190&&textSafe(e.source.title))))||
    (e.kind==='proposal'&&idOk(e.proposalId)&&own(STEP_LABELS,e.step)&&e.snapshot?.proposalId===e.proposalId&&e.snapshot?.step===e.step&&typeof e.snapshot.upstream==='string'&&Array.isArray(e.snapshot.fields)&&e.snapshot.fields.length<=12&&JSON.stringify(e.snapshot.fields).length<=2400&&e.snapshot.fields.every(f=>f&&typeof f.label==='string'&&f.label.length<=100&&textSafe(f.value)))
  ));
  const seen=new Map(),duplicate=new Set();
  for(const e of rows){if(seen.has(e.id)&&!eq(seen.get(e.id),e))duplicate.add(e.id);else seen.set(e.id,e);}
  return [...seen.values()].filter(e=>!duplicate.has(e.id));
}
/** Heads derive from event parent links, not wall clock. Ambiguous or broken
 * chains fail closed and are never included in AI context. */
export function memoryHeads(events,scope){
  const rows=scopedEvents(events,scope), bySlot=new Map();
  for(const e of rows){const s=slotOf(e);if(!bySlot.has(s))bySlot.set(s,[]);bySlot.get(s).push(e);}
  const result=[];
  for(const [slot,es] of bySlot){
    const byId=new Map(es.map(e=>[e.id,e])), invalid=es.some(e=>e.parents.some(p=>!byId.has(p)));
    const parent=new Set(es.flatMap(e=>e.parents)), heads=es.filter(e=>!parent.has(e.id)).sort((a,b)=>a.id.localeCompare(b.id));
    const visited=new Set(),active=new Set();let cyclic=false;
    const visit=e=>{if(active.has(e.id)){cyclic=true;return;}if(visited.has(e.id))return;active.add(e.id);e.parents.forEach(p=>{if(byId.has(p))visit(byId.get(p));});active.delete(e.id);visited.add(e.id);};
    for(const e of es)visit(e);
    result.push({slot,heads,invalid:invalid||cyclic||heads.length===0,conflict:heads.length>1,events:es});
  }
  return result;
}
const headIds=(events,scope,slot)=>memoryHeads(events,scope).find(h=>h.slot===slot)?.heads.map(e=>e.id)||[];
function append(events,scope,event,expected){
  if(!scope||!idOk(event.id)||!Number.isFinite(event.at)||event.at<=0||event.at>8640000000000000)throw Error('The project is not available.');
  const rows=Array.isArray(events)?events:[];
  const ownRows=rows.filter(e=>e?.projectId===scope.projectId&&e?.ownerId===scope.ownerId);
  if(scopedEvents(rows,scope).length!==ownRows.length)throw Error('The decision history needs repair before saving.');
  if(rows.length>=1000)throw Error('Decision history is full. Export it before adding more decisions.');
  if(rows.some(e=>e?.id===event.id))throw Error('This decision identifier already exists.');
  const heads=memoryHeads(rows,scope).find(h=>h.slot===slotOf(event));
  if(heads?.invalid)throw Error('This decision history needs repair before saving.');
  const parents=heads?.heads.map(e=>e.id)||[];
  if(expected&&!eq([...expected].sort(),[...parents].sort()))throw Error('The decision changed on another device. Review it again.');
  const next={v:1,...scope,...event,parents};
  if(scopedEvents([next],scope).length!==1)throw Error('Invalid decision. Nothing saved.');
  return [...rows,next];
}
export function approveDecision({events,scope,domain,value,sourceId='',library=[],id,at,expectedHeads,withdrawn=false}){
  if(!scope||!own(DOMAINS,domain))throw Error('Select a research decision type.');
  const note=withdrawn?'':trim(value);
  if(!withdrawn&&(!note||note.length>350||!textSafe(note)||/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(note)))throw Error('Enter a brief, non-identifiable research decision (up to 350 characters).');
  const source=sourceId?paperReference(library.find(p=>p?.id===sourceId),scope):null;
  if(sourceId&&!source)throw Error('Choose a saved reference belonging to this project.');
  return append(events,scope,{kind:'decision',domain,value:note,source,withdrawn:Boolean(withdrawn),id,at},expectedHeads);
}
export function captureProposalApproval({events,scope,proposal,step,library=[],id,at}){
  const snapshot=proposalSnapshot(proposal,step,library,scope);
  if(!snapshot)return events;
  const slot='proposal:'+proposal.id+':'+step;
  const h=memoryHeads(events,scope).find(x=>x.slot===slot);
  // Explicit confirmation is the only path here. Reconfirming unchanged content
  // is idempotent; a changed value gets a new immutable version even if the
  // legacy proposal's upstream fingerprint is the same.
  if(h&&!h.invalid&&h.heads.length===1&&eq(h.heads[0].snapshot,snapshot))return events;
  return append(events,scope,{kind:'proposal',proposalId:proposal.id,step,snapshot,id,at},headIds(events,scope,slot));
}
export function inspectMemory({events,scope,proposals=[],library=[]}){
  const history=scopedEvents(events,scope);
  const ownRows=(Array.isArray(events)?events:[]).filter(e=>e?.projectId===scope?.projectId&&e?.ownerId===scope?.ownerId);
  const corrupt=ownRows.length!==history.length;
  const heads=memoryHeads(events,scope), ownProposals=(Array.isArray(proposals)?proposals:[]).filter(p=>p?.projectId===scope?.projectId);
  const current=[],stale=[],conflicts=[],withdrawn=[];
  for(const h of heads){
    if(h.invalid||h.conflict){conflicts.push(h);continue;}
    const e=h.heads[0];
    if(e.kind==='proposal'){
      const p=ownProposals.length===1&&ownProposals[0].id===e.proposalId?ownProposals[0]:null;
      const snapshot=proposalSnapshot(p,e.step,library,scope);
      if(!snapshot||!eq(snapshot,e.snapshot)){stale.push(e);continue;}
    }else{
      if(e.withdrawn){withdrawn.push(e);continue;}
      if(e.source&&!eq(paperReference(library.find(p=>p?.id===e.source.id),scope),e.source)){stale.push(e);continue;}
    }
    current.push(e);
  }
  return {current:corrupt?[]:current,stale,conflicts,withdrawn,corrupt,history:history.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)),multipleProposals:ownProposals.length>1};
}
export const decisionLabel=e=>e.kind==='proposal'?STEP_LABELS[e.step]:DOMAINS[e.domain];
export const decisionText=e=>e.kind==='proposal'?e.snapshot.fields.map(f=>f.label+': '+f.value).join('\n'):e.withdrawn?'Withdrawn':e.value;
const domainCue={
 question:/question|pico|population|outcome|سؤال|هدف/i, aims:/objectiv|aim|hypothes|أهداف|هدف/i,
 design:/design|protocol|eligib|setting|sample|method|تصميم|منهج/i, sample:/sample|power|number|عينة/i,
 measures:/variable|analys|regression|statistic|result|تحليل|متغير/i, criteria:/criteria|eligib|include|exclude/i,
 search:/search|review|literature|database/i, synth:/synth|meta-analysis|bias|review/i, plan:/ethic|protocol|consent|أخلاق/i,
 rationale:/why|gap|rationale|justif/i,evidence:/source|evidence|literature|citation|paper|مرجع/i,protocol:/protocol|design|method/i,
 collection:/data|collect|measure/i,analysis:/analys|variable|statistic|result|تحليل/i,writing:/write|manuscript|draft|discussion/i,publication:/publish|journal|reporting/i
};
const STAGE_KEYS={question:['question','aims','rationale'],known:['question','evidence','search','rationale'],proposal:['question','aims','design','sample','criteria','protocol','plan'],data:['design','measures','collection','analysis','sample'],write:['question','aims','design','measures','analysis','writing'],publish:['writing','publication','synth','plan']};
/** Return only complete fields fitting a fixed character budget, and the exact
 * version identifiers included. Decision notes are untrusted contextual data. */
export function buildMemoryContext(view,{question='',stage='',maxChars=1400}={}){
  const max=Math.min(1600,Math.max(0,Number(maxChars)||0));
  const rank=e=>{const k=e.kind==='proposal'?e.step:e.domain;return (/remember|decision|agreed|approved|recall|تذكر|قرار/i.test(question)?3:0)+(domainCue[k]?.test(question)?8:0)+(STAGE_KEYS[stage]?.includes(k)?4:0)+(k==='question'?2:0);};
  const sorted=(view?.current||[]).filter(e=>rank(e)>0).sort((a,b)=>rank(b)-rank(a)||a.id.localeCompare(b.id));
  const lines=[],trace=[];let used=0;
  // A withdrawn/stale/conflicting decision is not a missing fact the model may
  // fill from old chat. Expose only the status, not the superseded contents.
  const withheld=[...(view?.stale||[]),...(view?.withdrawn||[]),...(view?.conflicts||[]).flatMap(h=>h.heads||[])].filter(e=>rank(e)>0);
  const labels=uniq(withheld.map(decisionLabel).filter(Boolean));
  if(view?.multipleProposals)labels.push('Proposal steps (multiple proposals)');
  if(view?.corrupt)labels.push('Decision history could not be validated');
  if(labels.length){
    const warning='- Not currently confirmed: '+uniq(labels).join('; ')+'. Do not use old chat as approval; ask the researcher to reconfirm.';
    if(warning.length+1<=max){lines.push(warning);used=warning.length+1;}
  }
  for(const e of sorted){
    const label=decisionLabel(e);
    const source=e.source?' [saved reference: '+e.source.title+(e.source.doi?' DOI '+e.source.doi:e.source.pmid?' PMID '+e.source.pmid:'')+']':'';
    const prefix='- '+label+' (confirmed, '+new Date(e.at).toISOString().slice(0,10)+'): ';
    const fs=e.kind==='proposal'?e.snapshot.fields.map(f=>f.label+': '+f.value):[e.value];
    let line=prefix, included=[];
    for(const f of fs){const candidate=line+(included.length?'; ':'')+f;if(used+candidate.length+source.length+1<=max){line=candidate;included.push(f);}}
    if(!included.length)continue;
    line+=source;lines.push(line);used+=line.length+1;
    trace.push({id:e.id,at:e.at,label,fields:included,source:e.source||null,proposalId:e.proposalId||null,step:e.step||null});
  }
  return {text:lines.join('\n'),trace,chars:used};
}
