import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, search } from '../../agent-functions/core/bm25.js';
import { bridgeIntent, bridgeCandidates, linkedCompanion } from '../../agent-functions/core/bridge.js';
import { retrieve, LIMITS } from '../../agent-functions/core/agent.js';
import { searchPassages } from '../../agent-functions/core/librarypass.js';

const q='Find the neonatal sepsis study and its companion document describing implementation.';
const p=(pid,text,title='',meta={})=>({id:pid+'#1',paperId:pid,text,title,section:'Results',sectionType:'results',similarity:.85,...meta});
const seed=p('seed','Neonatal sepsis research. Trial NCT99000123 studied documentation.','Neonatal sepsis NCT99000123');
const good=p('good','Neonatal sepsis trial NCT99000123 verification workflow.','Implementation report');
const wrong=p('wrong','Adult sepsis trial NCT99000123.','Adult trial');
const retired=p('retired','Neonatal sepsis trial NCT99000123.','Historical trial');
const hidden=p('hidden','Neonatal sepsis trial NCT99000123.','Unservable trial');
const distractors=Array.from({length:200},(_,i)=>p('d'+i,'Unrelated research about organisms, population and random methods.'));
const docs=[seed,good,wrong,retired,hidden,...distractors];
const papers=Object.fromEntries(docs.map(d=>[d.paperId,{title:d.title,sourceClass:'PRIMARY_STUDY',servable:d.paperId!=='hidden',superseded:d.paperId==='retired'}]));
function setup({fail=false}={}) {
 const index=buildIndex(docs), byId=new Map(docs.map(d=>[d.id,d])); const calls=[];
 return {calls,index,papers,vectorSearch:async(_,k)=>[seed,...distractors.slice(0,k-1)],
 getPassages:async ids=>{calls.push(ids);if(fail&&calls.length>1)throw Error('unavailable');return new Map(ids.filter(id=>byId.has(id)&&id!=='hidden#1').map(id=>[id,byId.get(id)]))},
 keepOnly:list=>list.filter(c=>!['wrong','retired','hidden'].includes(c.paperId))};
}
test('compound intent conservative; single questions not activated',()=>{
 assert.equal(bridgeIntent(q),true);assert.equal(bridgeIntent('Find two studies comparing treatments of childhood asthma'),true);
 assert.equal(bridgeIntent('ما هي النتائج من مصدرين عن الربو؟'),true);
 assert.equal(bridgeIntent('What is the treatment of pneumonia?'),false);
 assert.equal(bridgeIntent('Compare oral and IV treatment'),false);
});
test('bridge uses existing index, distinct papers; rejects inaccessible and superseded sources',()=>{
 const d=setup();search(d.index,['sepsis']);
 const ids=bridgeCandidates(q,d.index,[seed],papers,3);
 assert.ok(ids.includes(good.id));assert.ok(!ids.includes(seed.id));assert.ok(!ids.includes(retired.id));assert.ok(!ids.includes(hidden.id));
 assert.ok(ids.length<=3);
});
test('explicit registry match required for reserve; not for independent papers',()=>{
 assert.equal(linkedCompanion(q,good,[seed],papers),true);
 assert.equal(linkedCompanion('Find two independent studies and companion report',good,[seed],papers),false);
 assert.equal(linkedCompanion(q,{...good,text:'Sepsis record NCT99000999'},[seed],papers),false);
 assert.equal(linkedCompanion(q,retired,[seed],papers),false);
});
test('disabled and noncompound parity, one vector call, strict bounds',async()=>{
 const baseline=await retrieve(q,setup(),{rerank:false});
 const off=await retrieve(q,setup(),{rerank:false,bridgeMode:'off'});
 assert.deepEqual(off.passages,baseline.passages);
 const single='Find the neonatal sepsis study';
 const a=await retrieve(single,setup(),{rerank:false}), b=await retrieve(single,setup(),{rerank:false,bridgeMode:'reserve'});
 assert.deepEqual(a.passages,b.passages);assert.equal(b.debug.bridgeReads,0);
 for(const bridgeMode of ['rrf','reserve']){
  const d=setup();const r=await retrieve(q,d,{rerank:false,bridgeMode});
  assert.ok(r.passages.length<=LIMITS.keep);assert.ok(r.debug.bridgeReads<=3);
  assert.ok(r.passages.every(c=>!['retired','hidden','wrong'].includes(c.paperId)));
  assert.ok(d.calls.length<=2);
 }
});
test('no fit gate = disabled; extra read failure falls back',async()=>{
 const d=setup();delete d.keepOnly;
 const a=await retrieve(q,d,{rerank:false,bridgeMode:'reserve'}), b=await retrieve(q,setup(),{rerank:false});
 assert.equal(a.debug.bridgeReads,0);
 const f=setup({fail:true}); const r=await retrieve(q,f,{rerank:false,bridgeMode:'rrf'});
 assert.ok(r.passages.length<=LIMITS.keep);
 assert.ok(r.passages.every(c=>!['retired','hidden','wrong'].includes(c.paperId)));
 // The original read set is not mutated by a failed optional read.
 if(f.calls.length>1)assert.deepEqual(r.passages,b.passages);
});
test('library search retains actual age and condition filter, final 8',async()=>{
 const d=setup();
 const {shown}=await searchPassages(q,d,{floor:.74,bridgeMode:'reserve'});
 assert.ok(shown.length<=8);
 assert.ok(shown.every(c=>c.paperId!=='wrong'));
});
test('actual new read stays within cap, failure preserves baseline, registry link can reserve one slot',async()=>{
 const q='Find neonatal sepsis research at a cerulean coastal site and its companion document describing implementation.';
 const seed=p('s','Neonatal sepsis research cerulean coastal site companion document implementation NCT99000234','Neonatal sepsis');
 const target=p('t','Neonatal sepsis NCT99000234 verification','Registry report');
 const noisy=Array.from({length:80},(_,i)=>p('n'+i,'neonatal sepsis research coastal site companion document implementation research coastal site companion document implementation'));
 const all=[seed,target,...noisy], ix=buildIndex(all), meta=Object.fromEntries(all.map(d=>[d.paperId,{title:d.title,sourceClass:'PRIMARY_STUDY'}]));
 const factory=fail=>{const calls=[];return {calls,index:ix,papers:meta,keepOnly:x=>x,vectorSearch:async(_,k)=>[seed,...noisy.slice(0,k-1)],getPassages:async ids=>{calls.push(ids);if(fail && ids.includes(target.id))throw Error('optional lookup unavailable');return new Map(all.filter(p=>ids.includes(p.id)).map(p=>[p.id,p]));}};};
 const a=await retrieve(q,factory(false),{rerank:false});
 assert.ok(!a.passages.some(p=>p.id===target.id));
 const bdeps=factory(false),b=await retrieve(q,bdeps,{rerank:false,bridgeMode:'reserve'});
 assert.equal(b.debug.bridgeReads,1);
 assert.ok(b.passages.some(p=>p.id===target.id));assert.ok(b.passages.some(p=>p.id===seed.id));assert.ok(b.passages.length<=LIMITS.keep);
 const fdeps=factory(true),f=await retrieve(q,fdeps,{rerank:false,bridgeMode:'reserve'});
 assert.ok(fdeps.calls.some(ids=>ids.includes(target.id)));assert.deepEqual(f.passages,a.passages);
});
test('open arm runs the lane without the wording gate; gated arms do not',()=>{
 const d=setup();search(d.index,['sepsis']);
 const plain='What did the neonatal sepsis study find?';
 assert.equal(bridgeIntent(plain),false);
 assert.deepEqual(bridgeCandidates(plain,d.index,[seed],papers,3),[]);
 const ids=bridgeCandidates(plain,d.index,[seed],papers,3,{gate:false});
 assert.ok(ids.length<=3);assert.ok(!ids.includes(seed.id));assert.ok(!ids.includes(hidden.id));assert.ok(!ids.includes(retired.id));
});
