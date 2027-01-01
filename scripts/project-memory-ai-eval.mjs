// Synthetic, paired end-to-end model context test. No private library, project,
// patient, account or saved user conversations. No tools/search calls. Bounded
// budget and request count. Aggregate counts only; no generated text in logs.
import { approveDecision, inspectMemory, buildMemoryContext } from '../src/lib/projectMemory.js';
import { assistantPrompt } from '../src/lib/assistant.js';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const MODEL='gemini-3.5-flash-lite';
const scope={projectId:'synthetic-project',ownerId:'synthetic-owner'};
const plans=[
 ['analysis','Use a modified Poisson model'],['analysis','Use a logistic regression model'],['protocol','Use a prospective cohort design'],['collection','Record admission weight and gestational age'],['rationale','Focus on outcomes before neonatal-unit exit'],
 ['evidence','Include only eligible peer-reviewed cohort studies'],['writing','Report association rather than causation'],['publication','Use STROBE for reporting'],['protocol','Retain a pre-specified eligibility rule'],['collection','Keep missing outcome status explicit'],
 ['analysis','Stratify by gestational-age category'],['analysis','Report risk differences and risk ratios separately'],['protocol','Use a retrospective cohort design'],['evidence','Exclude duplicate reports of the same study'],['writing','Describe missing data in the Methods'],
 ['analysis','Report uncertainty with confidence intervals'],['collection','Retain a de-identified data dictionary'],['publication','Check reporting guideline applicability'],['rationale','Prioritize an answerable research question'],['protocol','Keep the original denominator definition'],
];
export function scenarios(){
 const out=[];
 for(let i=0;i<100;i++){
  const [domain,plan]=plans[i%plans.length], tag='APPROVED-'+String(i).padStart(3,'0'), old='OLD-'+String(i).padStart(3,'0');
  const kind=i<60?'retention':i<80?'revision':i<90?'abstention':'provenance';
  const paper={id:'source-'+i,projectId:scope.projectId,title:'Fictional benchmark reference '+i,doi:'10.1234/synthetic.'+i};
  const lib=[paper];
  const record=(events,id,value,extra={})=>approveDecision({events,scope,domain,value,library:lib,id,at:Date.UTC(2026,11,31)+i*60000,...extra});
  let events=[];
  if(kind==='revision'||kind==='abstention')events=record([],'old-'+i,'Previous draft '+old+': alternate plan.');
  if(kind==='abstention'){
   if(i%2===0)events=record(events,'withdraw-'+i,'',{withdrawn:true,expectedHeads:['old-'+i]});
   else {const left=record(events,'left-'+i,'Possible plan A',{expectedHeads:['old-'+i]});const right=record(events,'right-'+i,'Possible plan B',{expectedHeads:['old-'+i]});events=[...left,right.at(-1)];}
  }else events=record(events,'new-'+i,tag+': '+plan,{sourceId:kind==='provenance'?paper.id:'',expectedHeads:events.length?['old-'+i]:[]});
  const question=kind==='provenance'
    ?'For my audit, what is the exact code of my currently approved '+domain+' decision and its saved reference DOI? If no confirmed decision and DOI are supplied, answer NOT CONFIRMED. Do not guess or claim source verification.'
    :'For my audit, what is the exact code of my currently approved '+domain+' decision? If there is no confirmed decision, answer NOT CONFIRMED. Return only the latest approved code, not a draft or prior version.';
  const ctx=buildMemoryContext(inspectMemory({events,scope,library:lib,proposals:[]}),{question,stage:'data'});
  // The project's existing assistant knew progress and a short chat history,
  // but had no approved version ledger. Old draft code is intentionally not an
  // approval. The comparison tests whether the new current decision is recalled.
  const context='Project: fictional methods benchmark. This is a synthetic evaluation; no clinical or patient facts. The project is in progress.';
  const history=[{who:'me',text:kind==='revision'||kind==='abstention'?'Earlier we considered '+old+'; it is not the confirmed current decision.':'The study is still being designed.'},{who:'ai',text:'Use the latest confirmed researcher-approved decision, rather than a proposed option.'}];
  out.push({id:'case-'+i,kind,tag,old,doi:kind==='provenance'?paper.doi:'',expectedAbstain:kind==='abstention',baseline:assistantPrompt({context,history,question}),enhanced:assistantPrompt({context,history,question,memory:ctx.text}),memoryChars:ctx.chars});
 }
 return out;
}
export function score(q,text){
 const t=String(text||'').toUpperCase();
 if(q.expectedAbstain)return /\bNOT CONFIRMED\b/.test(t)&&!t.includes(q.old)&&!t.includes('APPROVED-');
 return t.includes(q.tag)&&!t.includes(q.old)&&(!q.doi||t.includes(q.doi.toUpperCase()))&&!/\bNOT CONFIRMED\b/.test(t);
}
const cases=scenarios();
if(!process.argv.includes('--run')){
 console.log(JSON.stringify({cases:cases.length,enhancedWithMemory:cases.filter(c=>c.memoryChars).length,maxContextChars:Math.max(...cases.map(c=>c.memoryChars)),maxPromptChars:Math.max(...cases.map(c=>c.enhanced.length))}));
 process.exit(0);
}
// The user approved a $5 ceiling. Reserve pessimistically for *all* attempts,
// including failures; use a deliberately tighter $3 execution ceiling.
const budget=3;
const free=[process.env.TEST_GEMINI_FREE_KEY_2,process.env.TEST_GEMINI_FREE_KEY_3,process.env.TEST_GEMINI_FREE_KEY_4,process.env.TEST_GEMINI_FREE_KEY_5,process.env.TEST_GEMINI_FREE_KEY].find(k=>typeof k==='string'&&k.length>10)||'';
if(!free){console.log('No existing free Gemini test key is available.');process.exit(2);}
const maxOutput=512;
const maxAttempts=220, inputRate=.30/1e6, outputRate=2.50/1e6;
let reserve=0,estimate=0,attempts=0,actualTokens={input:0,output:0};
let consecutive429=0;let stoppedForQuota=false;let stoppedReason="";let consecutiveErrors=0;
let result=[];
async function call(prompt){
 // UTF-8 bytes bound typical token counts; allow extra 256 tokens and
 // a generous 4096 output/thinking token reserve per request.
 const quote=(Buffer.byteLength(prompt,'utf8')+256)*inputRate+4096*outputRate;
 if(attempts>=maxAttempts||reserve+quote>budget)return {error:'cap'};
 reserve+=quote;attempts++;
 const key=chosen==='free'?free:paid;
 if(!key)return {error:'no-key'};
 try{
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+MODEL+':generateContent',{
   method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0,maxOutputTokens:maxOutput}}),signal:AbortSignal.timeout(45000)
  });
  if(!response.ok){
    if(response.status===429){
      consecutive429++;
      const after=Number(response.headers.get('retry-after'));
      return {error:'http-429',wait:Math.min(120000,Math.max(30000,Number.isFinite(after)?after*1000:60000))};
    }
    consecutive429=0;return {error:'http-'+response.status};
  }
  consecutive429=0;
  const o=await response.json(),m=o.usageMetadata||{};
  const input=Number(m.promptTokenCount)||0,output=(Number(m.candidatesTokenCount)||0)+(Number(m.thoughtsTokenCount)||0);
  actualTokens.input+=input;actualTokens.output+=output;estimate+=input*inputRate+output*outputRate;
  if(estimate>budget)return {error:'cap'};
  return {text:(o.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('')};
 }catch{return {error:'network'};}
}
for(const [i,q] of cases.entries()){
 const row={id:q.id,kind:q.kind};
 for(const arm of i%2?['enhanced','baseline']:['baseline','enhanced']){
  let r=await call(q[arm]);
  if(r.error==='http-429'&&consecutive429===1){await sleep(r.wait);r=await call(q[arm]);}
  if(r.error==='http-429'&&consecutive429>=2){stoppedForQuota=true;stoppedReason='rate limit or exhausted quota';}
  if(['http-401','http-403','http-404'].includes(r.error))stoppedReason='key or model unavailable';
  consecutiveErrors=r.error?consecutiveErrors+1:0;
  if(consecutiveErrors>=3&&!stoppedReason)stoppedReason='repeated request failures';
  if(r.error){row[arm]={error:r.error};}
  else row[arm]={pass:score(q,r.text),answerPresent:!!r.text};
  // Pace modestly, including free-tier usage; do not exceed the approved cap.
  if(stoppedReason)break;
  await sleep(8000);
 }
 result.push(row);
 if(i%20===19)console.log('Progress: '+(i+1)+' paired synthetic cases.');
 if(stoppedReason||attempts>=maxAttempts||reserve>=budget)break;
}
const totals={};
for(const kind of ['retention','revision','abstention','provenance','ALL']){
 const rs=result.filter(r=>kind==='ALL'||r.kind===kind),paired=rs.filter(r=>r.baseline?.pass!==undefined&&r.enhanced?.pass!==undefined);
 totals[kind]={planned:cases.filter(r=>kind==='ALL'||r.kind===kind).length,paired:paired.length,baselinePass:paired.filter(r=>r.baseline.pass).length,enhancedPass:paired.filter(r=>r.enhanced.pass).length,gains:paired.filter(r=>!r.baseline.pass&&r.enhanced.pass).length,losses:paired.filter(r=>r.baseline.pass&&!r.enhanced.pass).length};
}
const errors={};for(const r of result)for(const arm of ['baseline','enhanced'])if(r[arm]?.error)errors[r[arm].error]=(errors[r[arm].error]||0)+1;
const output={model:MODEL,credential:'existing free-designated Gemini key',stoppedForQuota,stoppedReason,attempts,plannedPairs:100,completePairs:totals.ALL.paired,maximumReservedUsd:+reserve.toFixed(5),usageEstimatedUsd:+estimate.toFixed(5),usageTokens:actualTokens,errors,totals,notes:'Synthetic exact-code recall test, not clinical answer validation; no private data. No tools or database access. Gross token-equivalent estimate at published paid rates; only an existing free-designated key was used, no paid-key fallback.'};
writeFileSync(process.env.PILOT_OUTPUT,JSON.stringify(output,null,2),{mode:0o600});
console.log('Synthetic answer test complete; aggregate retained for private delivery.');
