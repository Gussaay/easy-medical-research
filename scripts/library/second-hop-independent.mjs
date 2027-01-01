// Independent-question variant of second-hop-real.mjs (same data path, same logs).
// Offline validation on approved protected library bundle. No Firebase or LLM
// credentials, no network requests, no external persistence. Public logs are
// aggregate numbers only. All passage text remains on the ephemeral runner.
import { readFileSync, createReadStream, createWriteStream, openSync, readSync, closeSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGunzip, gunzipSync } from 'node:zlib';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { localIndex, topK, similarityOf, servesMode } from '../../agent-functions/core/localindex.js';
import { readIndexBuffer } from '../../agent-functions/core/bm25.js';
import { searchPassages } from '../../agent-functions/core/librarypass.js';
import { resolveMode, floorFor } from '../../agent-functions/core/librarymode.js';
import { fitFilter } from '../../agent-functions/core/fit.js';
import { bridgeIntent } from '../../agent-functions/core/bridge.js';
import { sourceOf } from '../../agent-functions/core/agent.js';

const data=process.env.PILOT_DATA, modelDir=process.env.EMBED_MODEL_DIR;
const read=(p)=>JSON.parse(readFileSync(p,'utf8'));
const RE=/\b(?:NCT\d{8}|ISRCTN\d{8}|ACTRN\d{14}|ChiCTR\d{10})\b/gi;
const REG_CONTEXT=/\b(?:trial registration|registration number|registered (?:at|with|on|in)|clinicaltrials\.gov|trial identifier|registry number|registration identifier|clinical trial registration)\b/i;
export const regIds=text=>[...new Set([...String(text||'').matchAll(RE)].filter(m=>REG_CONTEXT.test(String(text).slice(Math.max(0,m.index-180),m.index+120))).map(m=>m[0].toUpperCase()))];
const cleanTitle=t=>String(t||'').replace(RE,'').replace(/\s+/g,' ').trim();
const norm=t=>cleanTitle(t).toLowerCase().replace(/[^a-z0-9]/g,'');
const hash=t=>createHash('sha256').update(t).digest('hex');
const avg=a=>a.length?a.reduce((n,v)=>n+v,0)/a.length:0;
const pct=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(a.length*p))]:0;
const ENGLISH_OFF = [29,32,33,35,36,37,38,39,40,41,42,43,44,45,46,47,48,55,56,57,58,59,60].map(n=>'OUT-EN-'+n);
const modes=['off','rrf','open'];
const IND=read('scripts/library/second-hop-independent-questions.json').questions;
const paperClass=new Map();
const classOf=(id,papers)=>{if(!paperClass.has(id))paperClass.set(id,sourceOf(papers[id]).sourceClass);return paperClass.get(id);};
const indGold=IND.map(q=>q.goldRule.map(()=>[]));
function permitted(p){
 return p && p.servable!==false && !p.register && !p.superseded && !p.retracted;
}
export function choosePairs(registry,papers,max=60){
 const out=[];
 for(const reg of [...registry.keys()].sort((a,b)=>hash(a).localeCompare(hash(b)))){
  const sources=[...registry.get(reg).entries()].filter(([id,ids])=>ids.length&&permitted(papers[id])&&sourceOf(papers[id]).sourceClass==='PRIMARY_STUDY'&&cleanTitle(papers[id].title).length>=20);
  const uniq=[];
  for(const [id,ids] of sources.sort(([a],[b])=>hash(a).localeCompare(hash(b)))){
   const p=papers[id];
   if(uniq.some(([i])=>norm(papers[i].title)===norm(p.title)||(p.doi&&papers[i].doi&&String(p.doi).toLowerCase()===String(papers[i].doi).toLowerCase())||(p.pmid&&papers[i].pmid&&String(p.pmid)===String(papers[i].pmid))))continue;
   uniq.push([id,ids]);
  }
  if(uniq.length<2)continue;
  const [a,aid]=uniq[0];
  // Title is a bibliographic identifier, not a claim. Remove the registration
  // itself from the question so the hop has to find it in the first publication.
  const title=cleanTitle(papers[a].title).slice(0,240);
  const q='Find the clinical study titled "'+title+'" and its companion paper with the same trial registration.';
  out.push({id:'BR-'+out.length,question:q,kind:'registry',goldGroups:[aid,uniq.slice(1).flatMap(([,ids])=>ids)]});
  if(out.length>=max)break;
 }
 return out;
}
async function main(){
 if(!data||!modelDir)throw Error('A verified private bundle and local model are required');
 const dir=resolve(data), libDir=join(dir,'library'), idxDir=join(dir,'index');
 const lm=resolveMode({});
 const idx=localIndex(pathToFileURL(idxDir+'/'));
 if(!idx||!servesMode(idx,lm)||idx.manifest.offline||idx.manifest.count!==idx.rows.length)throw Error('Index validation failed');
 const papers=Object.fromEntries(read(join(libDir,'papers.json')).papers.map(p=>[p.id,p]));
 if(idx.rows.length<1000000||Object.keys(papers).length<45000)throw Error('Not the expected production-sized snapshot');
 // Read the available corpus by indexed byte offsets instead of keeping all
 // text in JS heap. Only the exact downloaded verified snapshot is read.
 const plain=join(dir,'passages.tmp.jsonl');
 await pipeline(createReadStream(join(libDir,'passages.jsonl.gz')),createGunzip(),createWriteStream(plain,{mode:0o600}));
 const offsets=new Float64Array(idx.rows.length), lengths=new Uint32Array(idx.rows.length);
 const registry=new Map();let offset=0,n=0;
 const lineReader=createInterface({input:createReadStream(plain),crlfDelay:Infinity});
 for await(const line of lineReader){
  const size=Buffer.byteLength(line);
  if(line.trim()){
   const r=JSON.parse(line), i=idx.byId.get(r.id);
   if(i===undefined||lengths[i]||Boolean(r.servable===false)!==Boolean(idx.rows[i].servable===false))throw Error('Passage/index mismatch');
   offsets[i]=offset;lengths[i]=size;n++;
   if(r.servable!==false&&permitted(papers[r.paperId])&&typeof r.text==='string'){
    const low=(String(papers[r.paperId]?.title||'')+' '+r.text).toLowerCase(), cls=classOf(r.paperId,papers);
    for(const [qi,q] of IND.entries())for(const [gi,g] of q.goldRule.entries()){
     if(indGold[qi][gi].length<3000&&g.sourceClasses.includes(cls)&&g.mustMention.every(t=>low.includes(t)))indGold[qi][gi].push(r.id);
    }
    for(const reg of regIds(r.text)){
     let m=registry.get(reg);if(!m){m=new Map();registry.set(reg,m);}
     let ids=m.get(r.paperId);if(!ids){ids=[];m.set(r.paperId,ids);}
     if(ids.length<64)ids.push(r.id);
    }
   }
  }
  offset+=size+1;
 }
 if(n!==idx.rows.length||![statSync(plain).size,statSync(plain).size+1].includes(offset))throw Error('Text bundle count or newline mismatch');
 const fd=openSync(plain,'r');
 const getRow=(i,sim)=>{
  if(i===undefined||idx.rows[i].servable===false||!lengths[i])return null;
  const b=Buffer.allocUnsafe(lengths[i]);if(readSync(fd,b,0,b.length,offsets[i])!==b.length)throw Error('Passage read failed');
  const r=JSON.parse(b.toString('utf8'));if(r.id!==idx.rows[i].id||r.servable===false)throw Error('Passage identity mismatch');
  if(!r.text)return null;
  return {id:r.id,paperId:r.paperId,section:r.section,sectionType:r.sectionType,text:r.text,translate:r.translate!==false,servable:true,similarity:sim};
 };
 try{
  const bridge=choosePairs(registry,papers);
  const independent=IND.map((q,qi)=>({id:q.id,question:q.question,kind:'independent-'+q.style,goldGroups:indGold[qi].every(g=>g.length)?indGold[qi]:null,distinct:true}));
  const en=read('agent/ab/papers-floor-questions.json'),ar=read('agent/ab/papers-floor-questions-ar.json');
  const judged=read('agent/testset/retrieval-judgments.json').judgments||{};
  const oldGold=id=>Object.entries(judged[id]||{}).filter(([pid,score])=>score===2&&idx.byId.has(pid)&&idx.rows[idx.byId.get(pid)].servable!==false).map(([pid])=>pid);
  const qs=[...en.in_scope.map(q=>({...q,kind:'regression-in',gold:oldGold(q.id)})),...en.out_of_scope.map(q=>({...q,kind:ENGLISH_OFF.includes(q.id)?'regression-off':'regression-other',gold:[]})),...ar.out_of_scope.filter(q=>ar.off_corpus.includes(q.id)).map(q=>({...q,kind:'arabic-off',gold:[]})),...en.out_of_scope.filter(q=>ENGLISH_OFF.includes(q.id)).map((q,i)=>({id:'CO-'+i,question:'Find two independent studies answering this question: '+q.question,kind:'compound-off',gold:[]})),...bridge,...independent];
  console.log('START '+JSON.stringify({papers:Object.keys(papers).length,passages:n,tests:qs.length,registryCases:bridge.length,sourceRegistrationIds:registry.size,existingGoldQuestions:qs.filter(q=>q.gold?.length).length,independentCases:independent.length,noGold:independent.filter(q=>q.goldGroups.some(g=>!g.length)).length,model:lm.embedModel}));
  // Avoid loading/decompressing the large BM25 index until after metadata scan.
  const index=readIndexBuffer(gunzipSync(readFileSync(join(libDir,'bm25.json.gz'))));
  if(index.ids.length!==n)throw Error('Keyword snapshot count mismatch');
  for(const id of index.ids)if(!idx.byId.has(id))throw Error('Keyword snapshot identity mismatch');
  const {embedQueryGemma}=await import('../../agent-functions/core/queryembed.js');
  const results=[];
  for(const [num,q] of qs.entries()){
   const t0=performance.now(), v=Float32Array.from(await embedQueryGemma(q.question));
   if(v.length!==768||!v.every(Number.isFinite))throw Error('Query vector invalid');
   const embedMs=performance.now()-t0, t1=performance.now();
   const nearest=topK(v,idx.vecs,idx.scale,30,i=>idx.rows[i].servable!==false);
   const vectorMs=performance.now()-t1;
   const vrows=nearest.map(({i,similarity})=>getRow(i,similarity)).filter(Boolean);
   const shared=Object.fromEntries(vrows.map(r=>[r.id,r]));
   const byArm={};
   let fitGold=null;
   if(q.goldGroups){
    fitGold=q.goldGroups.every(g=>g.slice(0,40).some(id=>{
      const i=idx.byId.get(id), r=getRow(i,similarityOf(idx,v,i));
      return r&&fitFilter(q.question,[r],papers,floorFor(lm,q.question)).shown.length>0;
    }));
   }
   for(const arm of [...modes.slice(num%3),...modes.slice(0,num%3)]){
    let reads=vrows.length, batches=1;
    const deps={index,papers,vectorSearch:async(_,k)=>vrows.slice(0,k),getPassages:async ids=>{
     reads+=ids.length;batches++;
     const m=new Map();
     for(const id of ids){const i=idx.byId.get(id);if(i===undefined)continue;const p=shared[id]||getRow(i,similarityOf(idx,v,i));if(p)m.set(id,p);}
     return m;
    }};
    const st=performance.now();
    const {shown,found}=await searchPassages(q.question,deps,{floor:floorFor(lm,q.question),bridgeMode:arm});
    const ids=shown.map(p=>p.id), complete=(k)=>{if(!q.goldGroups)return null;const top=ids.slice(0,k);if(!q.distinct)return q.goldGroups.every(g=>g.some(pid=>top.includes(pid)));const [a,b]=q.goldGroups.map(g=>new Set(g));return top.some(x=>a.has(x)&&top.some(y=>b.has(y)&&x.split('#')[0]!==y.split('#')[0]));};
    const unsafe=shown.filter(p=>p.servable===false||papers[p.paperId]?.register||idx.rows[idx.byId.get(p.id)]?.servable===false).length;
    byArm[arm]={ids,shown:ids.length,complete5:complete(5),complete8:complete(8),oldHit:q.gold?.length?q.gold.some(id=>ids.slice(0,5).includes(id)):null,ms:performance.now()-st,reads,batches,extra:found.debug.bridgeReads,active:found.debug.bridgeLane,unsafe};
   }
   results.push({kind:q.kind,hasGold:Boolean(q.goldGroups&&q.goldGroups.every(g=>g.length)),intent:bridgeIntent(q.question),fitGold,embedMs,vectorMs,byArm});
   if((num+1)%25===0)console.log('PROGRESS '+JSON.stringify({done:num+1,total:qs.length}));
  }
  const groups={};
  for(const kind of [...new Set(results.map(r=>r.kind)),'ALL']){
   const rs=results.filter(r=>kind==='ALL'||r.kind===kind);
   const modesOut={};
   for(const arm of modes){
    const rows=rs.map(r=>r.byArm[arm]), hasGold=rows.filter(r=>r.oldHit!==null), paired=rows.filter(r=>r.complete5!==null);
    modesOut[arm]={n:rows.length,nonempty:rows.filter(r=>r.shown).length,oldHitN:hasGold.length,oldHit5:hasGold.filter(r=>r.oldHit).length,bridgeN:paired.length,goldN:rs.filter(r=>r.hasGold).length,full5:paired.filter(r=>r.complete5).length,full8:paired.filter(r=>r.complete8).length,active:rows.filter(r=>r.active).length,unsafe:rows.reduce((a,r)=>a+r.unsafe,0),meanReads:+avg(rows.map(r=>r.reads)).toFixed(2),maxExtra:Math.max(0,...rows.map(r=>r.extra||0)),p50ms:+pct(rows.map(r=>r.ms),.5).toFixed(2),p95ms:+pct(rows.map(r=>r.ms),.95).toFixed(2),newNonempty:rs.filter(r=>!r.byArm.off.shown&&r.byArm[arm].shown).length,changed:rs.filter(r=>JSON.stringify(r.byArm.off.ids)!==JSON.stringify(r.byArm[arm].ids)).length,pairGain5:rs.filter(r=>r.byArm.off.complete5===false&&r.byArm[arm].complete5).length,pairLoss5:rs.filter(r=>r.byArm.off.complete5&&r.byArm[arm].complete5===false).length,pairGain8:rs.filter(r=>r.byArm.off.complete8===false&&r.byArm[arm].complete8).length,pairLoss8:rs.filter(r=>r.byArm.off.complete8&&r.byArm[arm].complete8===false).length};
   }
   groups[kind]={tested:rs.length,trigger:rs.filter(r=>r.intent).length,fitGold:rs.filter(r=>r.fitGold).length,modes:modesOut};
  }
  console.log('RESULT '+JSON.stringify({papers:Object.keys(papers).length,passages:n,tests:qs.length,registryCases:bridge.length,independentCases:independent.length,model:lm.embedModel,vectorP50ms:+pct(results.map(r=>r.vectorMs),.5).toFixed(2),embedP50ms:+pct(results.map(r=>r.embedMs),.5).toFixed(2),groups}));
 }finally{closeSync(fd);rmSync(plain,{force:true});}
}
// Avoid exposing paths, private data, source text or raw errors in public logs.
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(()=>{console.error('Private read-only evaluation failed. No private error content published.');process.exitCode=1;});
}
