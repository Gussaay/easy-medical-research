// Bounded public-bibliography search for the proposal's "What is known" step.
import { searchPlan, widerSearches, rankProposalRecords } from './proposalchain.js';
import { doiKey, titleKey } from './referenceIdentity.js';
import { patientData } from '../../agent-functions/core/privacy.js';

export const PROPOSAL_PAGE=20;
export const PROPOSAL_MAX_PAGES=4;
export function safeProposalQuery(q){
  const v=String(q||'').trim();
  return v.length>=3&&v.length<=300&&!patientData(v)&&!/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(v);
}
export function sameProposalPaper(a,b){
  const da=doiKey(a?.doi),db=doiKey(b?.doi),pa=String(a?.pmid||''),pb=String(b?.pmid||'');
  if(da&&db&&da!==db||pa&&pb&&pa!==pb)return false;
  if(da&&db&&da===db||pa&&pb&&pa===pb)return true;
  const ta=titleKey(a?.title),tb=titleKey(b?.title);
  return Boolean(ta.length>=25&&ta===tb&&(!a.year||!b.year||a.year===b.year));
}
export function mergeProposalPapers(list=[]){
  const out=[];
  for(const row of list){
    if(!row?.title)continue;
    const prev=out.find(x=>sameProposalPaper(x,row));
    if(!prev){out.push({...row,foundIn:[...new Set([...(row.foundIn||[]),row.source].filter(Boolean))]});continue;}
    const better=String(row.abstract||'').length>String(prev.abstract||'').length;
    const merged={...row,...prev};
    for(const k of ['doi','pmid','pmcid','journal','volume','issue','pages','url','year'])merged[k]=prev[k]||row[k];
    merged.abstract=better?row.abstract:prev.abstract;
    merged.foundIn=[...new Set([...prev.foundIn,...(row.foundIn||[]),row.source].filter(Boolean))];
    merged.openAccess=prev.openAccess===true||row.openAccess===true?true:prev.openAccess===false||row.openAccess===false?false:null;
    merged.retracted=prev.retracted===true||row.retracted===true?true:prev.retracted===false||row.retracted===false?false:null;
    Object.assign(prev,merged);
  }
  return out;
}
export function proposalAccess(p){
  if(p.openAccess===true)return p.pmcid?'open-indexed':'open-link-only';
  if(p.openAccess===false)return 'not-open-indexed';
  return 'unknown';
}
export function proposalPublisherLink(p){
  const d=doiKey(p?.doi);
  if(/^10\.\d{4,9}\/[^\s<>"']+$/.test(d))return 'https://doi.org/'+encodeURI(d).replace(/[#?]/g,c=>encodeURIComponent(c));
  if(/^\d+$/.test(String(p?.pmid||'')))return 'https://pubmed.ncbi.nlm.nih.gov/'+p.pmid+'/';
  if(/^PMC\d+$/i.test(String(p?.pmcid||'')))return 'https://europepmc.org/articles/'+p.pmcid;
  return '';
}
export function startProposalSearch(query){
  if(!safeProposalQuery(query))throw Error('Use a short non-identifying topic search, not patient or contact details.');
  const plan=searchPlan(query);
  return {query,plan,papers:[],pages:0,source:{PubMed:{query:plan.pubmed,next:0,total:null},'Europe PMC':{query:plan.epmc,next:'*',total:null}},errors:[],complete:[]};
}
export const proposalSearchHasMore=s=>!!s&&s.pages<PROPOSAL_MAX_PAGES&&Object.values(s.source).some(x=>x.next!==null);
export async function nextProposalSearch(state,{pubmed,epmc,onProgress=()=>{}}){
  if(!proposalSearchHasMore(state))return state;
  const sources=Object.entries(state.source).filter(([,s])=>s.next!==null);
  for(const [name] of sources)onProgress({name,status:'searching'});
  const jobs=await Promise.allSettled(sources.map(async ([name,s])=>{
    try {
      const page=await (name==='PubMed'?pubmed(s.query,PROPOSAL_PAGE,s.next):epmc(s.query,PROPOSAL_PAGE,{cursor:s.next}));
      onProgress({name,status:'complete',count:(page.papers||[]).length,total:page.total??null});
      return page;
    } catch(err) {
      onProgress({name,status:'failed'});
      throw err;
    }
  }));
  const source={...state.source},errors=[],complete=new Set(state.complete),records=[...state.papers];
  jobs.forEach((job,i)=>{
    const [name,s]=sources[i];if(job.status==='rejected'){errors.push(name);return;}
    const r=job.value;
    source[name]={query:r.query||s.query,next:r.next??null,total:r.total??s.total};
    records.push(...(r.papers||[]));complete.add(name);
  });
  // Keep even low-scoring and unavailable records; ranking is not exclusion.
  return {...state,source,errors,complete:[...complete],pages:state.pages+1,papers:mergeProposalPapers(records)};
}
export function proposalRank(state){
  return rankProposalRecords(state?.papers||[],state?.plan?.names||[]);
}
export function broaderProposalQuery(query){
  const plan=searchPlan(query);
  if(plan.typed)return '';
  const parts=String(query).split(/\s+AND\s+/i).map(x=>x.trim()).filter(Boolean);
  // A dropped concept is visibly broader, never presented as an exact result.
  return parts.length>1?parts.slice(0,-1).join(' AND '):widerSearches(query).find(x=>x!==query)||'';
}

/** Suggestions are local and editable. Never send the complete proposal or
 * automatically add the setting to a public query. */
export function proposalSearchSuggestions(fields={}){
 const q=String(fields.search||'').trim();
 if(!q||searchPlan(q).typed)return [];
 const context=[fields.question,fields.setting,fields.O,fields.P].filter(Boolean).join(' ');
 const words=q.split(/\s+AND\s+/i).map(x=>x.trim()).filter(Boolean)
   .map(x=>/^(?:neonates?|newborns?)\s+delivered$/i.test(x)?'newborn':x);
 // Explicit, common place labels only; do not extract names of clinics/persons.
 const places=['South Sudan','Sudan','Egypt','Kenya','Ethiopia','Uganda','Tanzania','Nigeria','Ghana','India','Pakistan','Bangladesh','United Kingdom','Saudi Arabia','United States'];
 const place=places.find(x=>new RegExp('(?<![\\p{L}])'+x+'(?![\\p{L}])','iu').test(context));
 const addContext=(parts)=>[...new Set([...parts,...(place&&!parts.some(x=>x.toLowerCase()===place.toLowerCase())?[place]:[])])].join(' AND ');
 const options=[];
 if(place)options.push({label:'context',query:addContext(words)});
 if(/\b(?:quality|quality of care|quality improvement)\b/i.test(context)&&/\b(?:EmONC|emergency obstetric and (?:newborn|neonatal) care)\b/i.test(context)){
   options.push({label:'quality-service',query:addContext(['quality of care','EmONC'])});
 }else if(/\b(?:EmONC|emergency obstetric and (?:newborn|neonatal) care)\b/i.test(context)){
   options.push({label:'service',query:addContext([words[0],'EmONC'])});
 }
 return options.filter((x,i,a)=>x.query.toLowerCase()!==q.toLowerCase()&&safeProposalQuery(x.query)&&a.findIndex(y=>x.query===y.query)===i);
}

// Small, session-local public discovery cache. Both proposal and Find use
// the same account + explicit project + exact query key. No cross-project
// results or implicit network request on open; refining a query is a new run.
const discoveryCache=new Map();
const cacheKey=(accountId, projectId, query)=>JSON.stringify([accountId||'offline',projectId||null,String(query||'').trim()]);
export function getEvidenceSearch(accountId, projectId, query){
  return discoveryCache.get(cacheKey(accountId,projectId,query))||null;
}
export function keepEvidenceSearch(accountId, projectId, session){
  if(!session?.query)return session;
  const key=cacheKey(accountId,projectId,session.query);
  discoveryCache.delete(key);
  discoveryCache.set(key,session);
  while(discoveryCache.size>12)discoveryCache.delete(discoveryCache.keys().next().value);
  return session;
}
