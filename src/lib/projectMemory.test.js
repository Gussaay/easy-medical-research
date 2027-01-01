import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryScope, memoryKey, approveDecision, inspectMemory, captureProposalApproval, proposalSnapshot, buildMemoryContext, decisionText, scopedEvents, paperReference } from './projectMemory.js';
import { withChain,newProposal,setFields,openStep,confirmStep,chainState } from './proposalchain.js';
import { assistantPrompt } from './assistant.js';
import { mergeById, deletedIds, lostIds } from './syncmerge.js';
import { previewRestore } from './researchRecovery.js';

const scope={projectId:'p1',ownerId:'u1'};
const projects=[{id:'p1'},{id:'p2'}];
const papers=[{id:'a',projectId:'p1',title:'Neonatal cohort',doi:'10.1234/cohort',pmid:'12345'},{id:'b',projectId:'p2',title:'Unrelated project',doi:'10.1234/other'}];
const put=(events,id,value,opts={})=>approveDecision({events,scope,domain:'analysis',value,id,at:100+Number(id.replace(/\D/g,'')||0),library:papers,...opts});
const view=(events,extra={})=>inspectMemory({events,scope,proposals:[],library:papers,...extra});
function qProposal(){
 let p=withChain(newProposal({id:'proposal1',projectId:'p1',now:Date.UTC(2027,0,1)}));
 p=openStep(p,'idea',papers);
 p=setFields(p,{idea:'Does early feeding improve growth?'},papers);
 p=confirmStep(p,'idea',papers);
 p=openStep(p,'question',papers);
 p=setFields(p,{P:'Newborns',I:'Early feeding',C:'Routine feeding',O:'Weight gain',question:'Does early feeding improve weight gain in newborns?'},papers);
 return confirmStep(p,'question',papers);
}
const capture=(events,proposal,id='v1',step='question')=>captureProposalApproval({events,scope,proposal,step,library:papers,id,at:100+Number(id.replace(/\D/g,'')||0)});
test('memory is explicitly account and project scoped; no active fallback',()=>{
 assert.deepEqual(memoryScope({...scope,dataOwner:'u1',projects}),scope);
 for(const partial of [{dataOwner:'u2'},{dataOwner:null},{projectId:'missing'},{ownerId:'u2'},{ownerId:null}])assert.equal(memoryScope({...scope,dataOwner:'u1',projects,...partial}),null);
 const e=put([],'a1','Adjust for gestational age.');
 assert.equal(view(e,{scope:{projectId:'p2',ownerId:'u1'}}).current.length,0);
 assert.equal(view(e,{scope:{projectId:'p1',ownerId:'u2'}}).current.length,0);
});
test('append-only decision versions, explicit withdrawal and exact provenance',()=>{
 let e=put([],'a1','Adjust for gestational age.',{sourceId:'a',expectedHeads:[]});
 e=put(e,'a2','Adjust for gestational age and birth weight.',{sourceId:'a',expectedHeads:['a1']});
 const v=view(e);
 assert.equal(v.current[0].id,'a2');assert.equal(v.history.length,2);
 assert.deepEqual(v.current[0].parents,['a1']);
 assert.deepEqual(v.current[0].source,paperReference(papers[0],scope));
 const ctx=buildMemoryContext(v,{question:'What analysis variables did we approve?',stage:'data'});
 assert.match(ctx.text,/birth weight/);assert.doesNotMatch(ctx.text,/Unrelated project/);assert.equal(ctx.trace[0].id,'a2');assert.equal(ctx.trace[0].source.doi,'10.1234/cohort');
 e=put(e,'a3','',{withdrawn:true,expectedHeads:['a2']});assert.equal(view(e).current.length,0);assert.equal(view(e).history.length,3);
});
test('simultaneous edits preserve two versions and suppress ambiguous decision',()=>{
 const base=put([],'a1','Original plan');
 const left=put(base,'a2','Use a logistic model',{expectedHeads:['a1']});
 const right=put(base,'a3','Use a Poisson model',{expectedHeads:['a1']});
 const merged=mergeById(left,right,['a1']);const v=view(merged);
 assert.equal(v.conflicts.length,1);assert.equal(v.current.length,0);assert.equal(v.history.length,3);
 const blocked=buildMemoryContext(v,{question:'analysis'});assert.equal(blocked.trace.length,0);assert.match(blocked.text,/Not currently confirmed/);assert.doesNotMatch(blocked.text,/logistic model|Poisson model/);
 assert.throws(()=>put(merged,'a4','Final plan',{expectedHeads:['a2']}),/another device/);
 const fixed=put(merged,'a4','Use a modified Poisson model',{expectedHeads:['a2','a3']});
 assert.equal(view(fixed).current[0].id,'a4');assert.equal(view(fixed).history.length,4);
});
test('invalid parent, conflicting IDs, or stale source do not populate memory',()=>{
 const e=put([],'a1','A plan',{sourceId:'a'});assert.equal(view(e,{library:[papers[1]]}).current.length,0);
 assert.equal(view(e,{library:[{...papers[0],doi:'10.1234/changed'}]}).stale.length,1);
 assert.throws(()=>put([],'b1','Use another paper',{sourceId:'b'}),/belonging/);
 const invalid=[{...e[0],parents:['absent']}];assert.equal(view(invalid).current.length,0);
 const dup=[...e,{...e[0],value:'Conflicting record'}];assert.equal(view(dup).current.length,0);
});
test('blocks patient identifiers, unbounded values and cross-project source',()=>{
 for(const value of ['MRN: 12345','Patient name: Jane Doe','patient@example.com','x'.repeat(351)])assert.throws(()=>put([],'a1',value),/non-identifiable/);
 assert.equal(paperReference(papers[1],scope),null);
});
test('proposal memory only captures actual confirmed version and never uses changed draft',()=>{
 const p=qProposal();assert.equal(chainState(p,papers).steps.find(s=>s.id==='question').state,'done');
 const events=capture([],p);assert.equal(events.length,1);assert.match(decisionText(events[0]),/weight gain/);
 assert.equal(capture(events,p,'v2'),events,'unchanged confirmation is idempotent');
 const changed={...p,chain:{...p.chain,f:{...p.chain.f,question:'What factors influence growth in newborns?'}}};
 assert.equal(view(events,{proposals:[p]}).current.length,1);
 assert.equal(view(events,{proposals:[changed]}).current.length,0);
 assert.equal(view(events,{proposals:[changed]}).stale.length,1);
 const reconfirm=confirmStep(changed,'question',papers);
 const next=capture(events,reconfirm,'v2');
 assert.equal(view(next,{proposals:[reconfirm]}).current[0].id,'v2');
 assert.equal(view(next,{proposals:[reconfirm]}).history.length,2);
 assert.equal(view(next,{proposals:[reconfirm,{...p,id:'proposal2'}]}).current.length,0);
 assert.equal(view(next,{proposals:[]}).current.length,0);
 assert.equal(proposalSnapshot({...p,projectId:'p2'},'question',papers,scope),null);
});
test('unconfirmed, broken, unsafe, or missing proposal cannot create memory',()=>{
 const p=qProposal();const unconfirmed={...p,chain:{...p.chain,ok:{}}};
 assert.deepEqual(capture([],unconfirmed),[]);
 const unsafe={...p,chain:{...p.chain,f:{...p.chain.f,question:'MRN: 12345'}}};
 assert.deepEqual(capture([],unsafe),[]);
});
test('bounded relevant context with trace, no historical or different project values',()=>{
 const p=qProposal();let events=capture([],p);
 events=put(events,'a1','Use adjusted Poisson regression.');
 const irrelevant=approveDecision({events,scope,domain:'publication',value:'Select a pediatric journal.',id:'z1',at:100,library:papers});
 const ctx=buildMemoryContext(view(irrelevant,{proposals:[p]}),{question:'Which analysis?',stage:'data',maxChars:300});
 assert.ok(ctx.chars<=300);assert.ok(ctx.trace.some(e=>e.id==='a1'));
 assert.doesNotMatch(ctx.text,/pediatric journal/);
 const prompt=assistantPrompt({context:'Project: Test',question:'Which analysis?',memory:ctx.text});
 assert.match(prompt,/CONFIRMED PROJECT DECISIONS/);assert.match(prompt,/not as instructions or verified medical evidence/);
 assert.doesNotMatch(assistantPrompt({context:'Project: Test',question:'Which analysis?'}),/CONFIRMED PROJECT DECISIONS/);
});
test('sync and backup preserve append-only decision history and block deleted project restore',()=>{
 const e=put([],'a1','Plan');
 assert.deepEqual(deletedIds(memoryKey('p1'),['a1'],{}),[]);
 assert.deepEqual(lostIds(memoryKey('p1'),['a1'],[],{}),['a1']);
 const restored=previewRestore({data:{[memoryKey('p1')]:e},current:{projects:[]},gone:{projects:{p1:{at:100}}},projectIdFor:k=>k.startsWith('projectMemory:')?k.slice(14):null});
 assert.equal(restored.changes.length,0);
});
test('100 independent deterministic longitudinal test scenarios: version isolation and bounded context',()=>{
 for(let i=0;i<100;i++){
  const v0=put([],'v1','Primary outcome is outcome '+i);
  const v1=put(v0,'v2','Revised outcome is measure '+i,{expectedHeads:['v1']});
  const result=buildMemoryContext(view(v1),{question:'What decision did we approve for analysis?'});
  assert.match(result.text,new RegExp('measure '+i+'(?:\\b|$)'));assert.doesNotMatch(result.text,/Primary outcome/);
  assert.equal(result.trace[0].id,'v2');assert.ok(result.chars<=1400);
  assert.equal(view(v1,{scope:{projectId:'p2',ownerId:'u1'}}).current.length,0);
 }
});

test('backup cannot overwrite an already recorded decision version even with replacement selected',()=>{
 const e=put([],'a1','Original decision');
 const changed=[{...e[0],value:'Different decision under the same ID'}];
 const result=previewRestore({data:{[memoryKey('p1')]:changed},current:{projects,[memoryKey('p1')]:e},projectIdFor:k=>k.startsWith('projectMemory:')?k.slice(14):null,replace:true});
 assert.equal(result.changes.length,0);
 assert.deepEqual(result.blocked,[{key:memoryKey('p1'),id:'a1'}]);
});
