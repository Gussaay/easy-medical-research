// Research quality screens. These are independent, bounded evidence checks,
// not novelty certification, ethical approval, or full peer review.
import { doiKey, titleKey } from './referenceIdentity.js';
import { chainState, needs, openPoints, designById, isReview, isRandomised } from './proposalchain.js';
import { methodChecks } from './methodcheck.js';
import { analyseManuscript, splitSections } from './manuscript.js';
import { chapterChecks } from './chapters.js';
import { prepareForJournal } from './journalProfiles.js';
import { citationMatch, referenceFlaws } from './submitCheck.js';
import { claimPrompt, claimVerdicts, saysNoneAnywhere, strayNumbers } from './proposalclaims.js';
import { extractByRules } from './studyextract.js';
import { patientData } from '../../agent-functions/core/privacy.js';
import { afterCheck, isDue, itemKey } from './alerts.js';

export const QUALITY_WATCH_DAYS = 7;
const text = v => typeof v === 'string' ? v.trim() : '';
const flat = v => text(v).replace(/\s+/g, ' ');
const list = v => Array.isArray(v) ? v.filter(Boolean) : [];
const STOP = new Set('the a an and in of for to is are by from with without does do what how effect study between among compared versus using at on this that as or can whether research about outcome primary secondary'.split(' '));
export const tokens = value => [...new Set((flat(value).toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[])
  .filter(w=>w.length>2&&!STOP.has(w)).map(w=>w.replace(/paediatr/g,'pediatr').replace(/randomis/g,'randomiz').replace(/s$/,'')).filter(Boolean))];
const overlap = (a,b) => { const terms=tokens(a); const pool=new Set(tokens(b)); return terms.length?terms.filter(t=>pool.has(t)):[]; };
export const IDEA_FIELDS = [
  ['P','Population'], ['I','Intervention / exposure'], ['C','Comparator'], ['O','Outcome'], ['setting','Setting'],
];
export const qualityProposal = (projectId, proposals) => {
  const found=list(proposals).filter(p => p.projectId===projectId && p.chain);
  // Multiple proposals are possible; let the user choose explicitly rather than guessing.
  return found.length===1?found[0]:null;
};
export function validPublicQuery(value) {
  const q=flat(value);
  return q.length>=3&&q.length<=240&&!patientData(q)&&!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(q)&&!/[\u0000-\u001f]/.test(q);
}
export function defaultIdea(f={}) {
  return Object.fromEntries(IDEA_FIELDS.map(([k])=>[k, flat(f[k])]));
}
export const mergedRetraction=(a,b)=>a===true||b===true?true:a===false||b===false?false:null;
export function checkedIdentity(paper,verdict){
  if(!verdict)return null;
  const r=verdict.record;
  if(!r)return {...verdict,state:verdict.state==='verified'?'identity-unconfirmed':verdict.state};
  const a=doiKey(paper.doi),b=doiKey(r.doi),at=titleKey(paper.title),bt=titleKey(r.title);
  if((a&&b&&a!==b)||(at&&bt&&at!==bt))return {...verdict,state:'identity-mismatch'};
  if(verdict.state==='verified'&&(!at||!bt||(a&&!b)))return {...verdict,state:'identity-unconfirmed'};
  return verdict;
}
export function mergeEvidence(rows=[]) {
  const out=[];
  for(const r of rows) {
    if(!r?.title)continue;
    const doi=doiKey(r.doi), pmid=String(r.pmid||''), title=titleKey(r.title);
    const old=out.find(p => (doi&&doiKey(p.doi)===doi) || (pmid&&String(p.pmid||'')===pmid) ||
      (!doiKey(p.doi)||!doi) && title.length>=20 && titleKey(p.title)===title && (!p.year||!r.year||p.year===r.year));
    if(!old){out.push({...r,foundIn:[r.source].filter(Boolean)});continue;}
    const sources=[...new Set([...old.foundIn,r.source].filter(Boolean))];
    const better=text(r.abstract).length>text(old.abstract).length;
    const id=old.id; Object.assign(old, better?{...old,...r}:{...r,...old}, {id,foundIn:sources, retracted:mergedRetraction(old.retracted,r.retracted),doi:old.doi||r.doi,pmid:old.pmid||r.pmid});
  }
  return out;
}
export function rankIdea(idea, papers, query='') {
  return mergeEvidence(papers).map(paper=>{
    const body=flat(`${paper.title} ${paper.abstract||''}`);
    const fields=IDEA_FIELDS.map(([id,label])=>{
      const term=tokens(idea?.[id]); const matched=overlap(idea?.[id],body);
      return {id,label,term:flat(idea?.[id]),matched,ratio:term.length?matched.length/term.length:null,
        state:!term.length?'not-defined':matched.length===term.length?'words-found':matched.length?'partial-words':'not-seen'};
    });
    const defined=fields.filter(f=>f.ratio!=null);
    const score=defined.length?defined.reduce((s,f)=>s+f.ratio,0)/defined.length:overlap(query,body).length/Math.max(1,tokens(query).length);
    return {paper,fields,score};
  }).sort((a,b)=>b.score-a.score || (b.paper.year||0)-(a.paper.year||0));
}
export function ideaAssessment({idea,papers,query,failed=[],completed=[],since=0,now=new Date()}) {
  const ranked=rankIdea(idea,papers,query);
  const eligible=ranked.filter(r=>r.paper.retracted!==true);
  const excluded=ranked.filter(r=>r.paper.retracted===true);
  const close=eligible.filter(r=>r.score>=0.6);
  const top=eligible.filter(r=>r.score>0&&r.paper.retracted===false).slice(0,8);
  return {ranked,close,top,excluded,failed,completed,since,at:now.toISOString(),gaps:IDEA_FIELDS.flatMap(([id,label])=>{
    const requested=flat(idea?.[id]); if(!requested||!top.length)return [];
    const readable=top.filter(r=>text(r.paper.abstract).length>80);
    if(!readable.length)return [];
    const missing=readable.filter(r=>r.fields.find(f=>f.id===id)?.state!=='words-found');
    if(!missing.length)return [];
    return [{label,requested,readable:readable.length,notFullySeen:missing.length,examples:missing.slice(0,3).map(r=>r.paper.title)}];
  })};
}
/** Only the explicit, validated scholarly query is sent, not a proposal/document. */
export async function publicIdeaSearch({query,since,idea}, {pubmed,openalex,now=new Date(),limit=15}) {
  if(!validPublicQuery(query))throw Error('Enter a short non-identifying scholarly search, not patient or contact details.');
  const q=flat(query);
  const year=Math.max(1900,Math.min(now.getFullYear(),Number(since)||now.getFullYear()-5));
  const jobs=[['PubMed',()=>pubmed(`(${q}) AND ("${year}"[dp] : "${now.getFullYear()}"[dp])`,limit)],
    ['OpenAlex',()=>openalex(q,limit,{since:year,until:now.getFullYear()})]];
  const all=await Promise.allSettled(jobs.map(([,run])=>Promise.resolve().then(run)));
  const completed=jobs.filter((_,i)=>all[i].status==='fulfilled').map(x=>x[0]);
  const failed=jobs.filter((_,i)=>all[i].status!=='fulfilled').map(x=>x[0]);
  const papers=all.flatMap((x,i)=>x.status==='fulfilled'?list(x.value).filter(p=>!p.year||p.year>=year&&p.year<=now.getFullYear()).map(p=>({...p,source:p.source||jobs[i][0]})):[]);
  return ideaAssessment({idea,papers,query:q,failed,completed,since:year,now});
}
const row = (id,severity,area,detail,evidence='',next='')=>({id,severity,area,detail,evidence,next});
export function protocolQuality(proposal, papers=[]) {
  if(!proposal?.chain)return {rows:[row('no-proposal','blocker','Protocol','Choose or build the project proposal before checking readiness.','','proposal')],screened:false};
  const f=proposal.chain.f||{}, review=isReview(proposal);
  const rows=[];
  const add=(...a)=>rows.push(row(...a));
  const steps=review?['question','aims','criteria','search','synth','plan']:['question','aims','design','sample','measures','plan'];
  for(const step of steps)for(const [i,p] of needs(step,proposal,papers).entries())add(`missing-${step}-${i}`,'blocker',step,`Missing or unresolved: ${p.en}`,'',step);
  for(const [i,p] of openPoints(proposal,papers).entries())add(`proposal-${i}`,p.blank?'blocker':'review',p.step,p.en,'',p.step);
  if(!review){
    const design=designById(f.design);
    if(!text(f.sampling))add('sampling','review','Feasibility','Record recruitment/sampling strategy and source population.',flat(f.setting),'design');
    const size=text(proposal.sampleSizeText);
    if(size){
      // Local canonical calculator provides the sentence, but a number alone is not an assumption.
      const precision=/\b(?:precision|margin|prevalence|proportion|confidence|power|effect|standard deviation|saturation|all eligible|census|\bICC\b)/i.test(size);
      if(!precision)add('sample-assumptions','blocker','Sample size','Give the assumptions, source of expected value/effect, calculation or reason for census/qualitative sample.',size,'sample');
      else add('sample-source','review','Sample size','Confirm assumption sources, attrition, finite population and clustering where applicable; verify with the sample calculator.',size,'sample');
    }
    const vars=list(f.vars);
    const conf=vars.filter(v=>v.role==='confounder').map(v=>v.name).filter(Boolean);
    if(!isRandomised(f)&&text(f.I)&&design?.id!=='qualitative'&&!conf.length)add('confounding','review','Bias','Specify plausible confounders or explain why none are relevant; do not adjust for mediators/colliders by default.',flat(f.analysis),'measures');
    if(!text(f.weak))add('limitations','review','Bias','Document selection, measurement and other biases and mitigations.','','measures');
  }
  if(!list(proposal.timeline).length)add('timeline','blocker','Feasibility','Plan the recruitment/data collection or review timeline.','','plan');
  add('ethics-confirm','review','Ethics','Check actual ethics approval or documented exemption, consent/assent and data protection before recruitment; this screen cannot grant approval.',flat(f.ethics),'plan');
  const draft=Object.values(proposal.sections||{}).filter(v=>typeof v==='string').join('\n\n');
  for(const fnd of methodChecks(draft,{sections:{methods:proposal.sections?.methods||''},design: f.design==='cross'?'cross-sectional':f.design,kind:'proposal'}))add(fnd.id,fnd.severity==='high'?'blocker':'review','Methodology',fnd.en,'',fnd.to);
  const stale=chainState(proposal,papers).check;
  if(stale.length)add('stale','blocker','Dependencies','Reconfirm changed upstream decisions: '+stale.join(', '),'','proposal');
  return {screened:true,rows,blockers:rows.filter(r=>r.severity==='blocker').length,review:rows.filter(r=>r.severity==='review').length};
}
export function evidenceMatrix(papers=[],claim='',identity={},retractions={},assessment={}) {
  return mergeEvidence(papers).map(p=>{
    const key=itemKey(p)||p.id;
    const ref=checkedIdentity(p,identity[key]);
    const retraction=retractions[doiKey(p.doi)];
    const cited=assessment[key];
    const sourceText=flat(p.abstract||'');
    const numbers=sourceText&&claim?strayNumbers(claim,[p]):[];
    return {key,paper:p,metadataState:ref?.state||'unchecked',retractionState:mergedRetraction(p.retracted,retraction?.retracted)===true?'retracted':mergedRetraction(p.retracted,retraction?.retracted)===false?'not-flagged-in-index':'unchecked',
      extraction:extractByRules(sourceText),abstractAvailable:sourceText.length>80,
      claimState:!claim?'no-claim':mergedRetraction(p.retracted,retraction?.retracted)===true?'retracted-excluded':saysNoneAnywhere(claim)?'absence-not-proven':!sourceText?'unread':cited?.verdict||'not-assessed',
      claimQuote:mergedRetraction(p.retracted,retraction?.retracted)===true?'':cited?.quote||'',claimWhy:mergedRetraction(p.retracted,retraction?.retracted)===true?'':cited?.why||'',numbers};
  });
}
/** One abstract per claim row; reuse canonical quote fence, not a combined unsupported verdict. */
export async function assessClaimRows(claim,papers,{askFor,check=()=>{}}) {
  if(!flat(claim)||flat(claim).length>600||patientData(claim)||/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(claim))throw Error('Use one short, non-identifying claim (up to 600 characters).');
  if(saysNoneAnywhere(claim))throw Error('A claim of universal absence cannot be established by these abstracts.');
  const readable=mergeEvidence(papers).filter(p=>text(p.abstract).length>80&&!p.retracted&&!patientData(p.abstract)&&!patientData(p.title)).slice(0,8).map(p=>({...p,abstract:flat(p.abstract).slice(0,2500)}));
  const result={};
  for(let i=0;i<readable.length;i+=4){
    check();const batch=readable.slice(i,i+4);
    const claims=batch.map(p=>({text:claim,papers:[p]}));
    const reply=await askFor(claimPrompt(claims));check();
    const verdicts=claimVerdicts(reply,claims);
    batch.forEach((p,j)=>{const v=verdicts[j];result[itemKey(p)||p.id]=v.verdict==='no'?{...v,verdict:'not-supported-by-abstract'}:v;});
  }
  return result;
}
export function manuscriptQuality(manuscript,{profile=null,articleType='research',project={}}={}) {
  const body=String(manuscript||''); if(!body.trim())return {screened:false,rows:[row('no-text','blocker','Manuscript','Attach a manuscript before reviewing.')]};
  const analysis=analyseManuscript(body), sections=splitSections(body), rows=[];
  const add=(...a)=>rows.push(row(...a));
  for(const f of methodChecks(body,{sections,design:analysis.design?.id,kind:'draft'}))add(f.id,f.severity==='high'?'blocker':f.severity==='medium'?'review':'suggestion',f.to==='analysis'?'Statistics':'Methods',f.en,'',f.to);
  for(const id of ['abstract','introduction','methods','results','discussion']){
    const c=chapterChecks(id,body,analysis);
    if(!c.present){add(`section-${id}`,'review','Reporting',`No recognizable ${id} section. Confirm if required for this article type.`);continue;}
    for(const f of c.items.filter(i=>!i.ok))add(`chapter-${id}-${f.id}`,'review','Reporting',`${id}: ${f.en||f.text||f.id} (not detected)`);
    for(const f of c.checklist.filter(i=>!i.found))add(`check-${id}-${f.n}`,'review','Reporting cues',`${c.guideline?.name||analysis.design?.guideline||'Guideline'} item ${f.n}: ${f.en||f.text} (not detected; check manually)`);
  }
  const refs=sections.references||'', prose=refs&&body.includes(refs)?body.slice(0,body.lastIndexOf(refs)):body;
  if(refs){
    const match=citationMatch(prose,refs), flaws=referenceFlaws(refs);
    for(const n of match.missing)add('citation-'+n,'blocker','Citations',`Citation ${n} has no matching listed reference.`);
    for(const f of flaws.flaws)add(`ref-${f.index}-${f.kind}`,f.kind==='duplicate'?'review':'suggestion','References',f.kind,f.raw);
  } else add('refs-absent','review','References','No reference list detected. Confirm actual article requirements.');
  if(profile){
    const journal=prepareForJournal(body,profile,{articleType,project});
    for(const f of journal.limits.filter(r=>r.over||r.under))add('journal-limit-'+f.what,'blocker','Journal format',`${f.what}: ${f.value}, specified ${f.over?'maximum '+f.limit:'minimum '+f.min}.`,profile.guidelinesUrl||'');
    for(const f of journal.statements.filter(r=>r.needed&&!r.present))add('journal-statement-'+f.key,'review','Journal declarations',`${f.label}: required but not detected. Confirm or add truthfully.`,f.src||profile.guidelinesUrl||'');
    for(const [i,f] of journal.checklist.entries())add('journal-check-'+i,'review','Journal checklist',typeof f.item==='string'?f.item:(f.item?.text||f.item?.label||JSON.stringify(f.item)),profile.guidelinesUrl||'');
  }
  const priority={blocker:0,review:1,suggestion:2}; rows.sort((a,b)=>priority[a.severity]-priority[b.severity]);
  return {screened:true,rows,design:analysis.design?.en||'Not established',guideline:analysis.design?.guideline||'',chars:body.length,profile:profile?.name||'',checkedAt:profile?.checkedOn||'',source:profile?.guidelinesUrl||''};
}
export const projectWatchDue=(watch,now=Date.now()) => Boolean(watch?.projectId&&validPublicQuery(watch.query)&&(isDue(watch,now,QUALITY_WATCH_DAYS)||(watch.lastFailures?.length&&now-new Date(watch.lastAttempt||0).getTime()>=86400000)));
export function watchNextTime(watch,now=Date.now()){
  const last=Date.parse(watch?.lastChecked||''),attempt=Date.parse(watch?.lastAttempt||'');
  if(watch?.lastFailures?.length&&Number.isFinite(attempt))return Math.max(now,attempt+86400000);
  return Number.isFinite(last)?Math.max(now,last+QUALITY_WATCH_DAYS*86400000):now;
}
function aliases(p){
  const keys=[itemKey(p),doiKey(p.doi)&&'doi:'+doiKey(p.doi),p.pmid&&'pmid:'+p.pmid,titleKey(p.title).length>=20&&'title:'+titleKey(p.title)+':'+(p.year||'')];
  return [...new Set(keys.filter(Boolean))];
}
/** First successful check is baseline. An outage cannot advance the baseline; a partial check is explicitly incomplete. */
export function updateProjectWatch(watch, report, now=new Date()) {
  if(!report.completed?.length)return {...watch,lastAttempt:now.toISOString(),lastFailures:report.failed||[]};
  const papers=report.ranked.filter(r=>r.score>=0.45&&r.paper.retracted!==true).map(r=>r.paper);
  // Do not mark a partial initial baseline as complete; retry missing indexes.
  if(!watch.lastChecked&&report.failed?.length)return {...watch,lastAttempt:now.toISOString(),lastFailures:report.failed};
  // A DOI appearing later must not turn a PMID already seen into a new study.
  const prior=new Set([...(watch.seen||[]),...(watch.seenAliases||[])]);
  const unseen=papers.filter(p=>!aliases(p).some(k=>prior.has(k)));
  const freshKeys=new Set(unseen.map(itemKey));
  const next=afterCheck(watch,{papers,failed:report.failed||[]},now);
  const last=next.alert.ledger?.[0];if(last&&!next.first)last.newPapers=unseen.length;
  const seenAliases=[...new Set([...prior,...papers.flatMap(aliases)])].slice(-3000);
  const fresh=next.fresh.papers.filter(p=>freshKeys.has(itemKey(p))).map(p=>({title:p.title,doi:p.doi||'',pmid:p.pmid||'',year:p.year||null,url:p.url||'',source:p.source||'',id:p.id||itemKey(p)}));
  return {...next.alert,seenAliases, lastAttempt:now.toISOString(),lastFailures:report.failed||[], newPapers:[...fresh,...list(watch.newPapers)].filter((p,i,a)=>a.findIndex(x=>itemKey(x)===itemKey(p))===i).slice(0,50)};
}
