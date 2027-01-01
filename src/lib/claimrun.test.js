import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaims } from './claimrun.js';

const papers = [{ id: 'a', title: 'Coaching of nurses', year: 2017, authors: [{ family: 'Izu' }], abstract: 'Only 23 of 232 health workers (9.9%) followed all nine steps in Northland. Observation was part of every visit that the team made to the clinics.' }];
const sources = { listed: papers, papers };

test('checking one section keeps what was found in the others', async () => {
  let asked = 0;
  const askFor = async () => { asked += 1; return { claims: [{ n: 1, verdict: 'opposite', quote: 'Observation was part of every visit', why: '' }] }; };
  const first = await checkClaims({ liveId: 'x', text: 'Supervision here usually lacks any direct observation [1].', sources, askFor });
  assert.equal(first.rows.length, 1);
  const both = await checkClaims({ liveId: 'x', text: 'Another cited sentence of the background section stands here [1].', sources, kept: first, askFor });
  assert.equal(both.rows.length, 2);
  await checkClaims({ liveId: 'x', text: 'Supervision here usually lacks any direct observation [1].', sources, kept: both, askFor });
  assert.equal(asked, 2);
});

test('a local exact claim does not call the paid model', async () => {
  const text='Only 23 of 232 health workers (9.9%) followed all nine steps in Northland [1].';
  let called=0;const observed=[];
  const r=await checkClaims({liveId:'local-claim',text,sources,askFor:async()=>{called++; throw Error('must not call');},onProgress:x=>observed.push(x)});
  assert.equal(called,0);
  assert.equal(r.rows[0].method,'local-exact');
  assert.equal(r.rows[0].verdict,'supports');
  assert.equal(observed.at(-1).done,1);
  assert.equal(observed.at(-1).papers[0].status,'compared');
});

test('partial claims persist across batches and failed ones identify specific papers', async () => {
  const text=Array.from({length:6},(_,i)=>`Statement number ${i+1} describes supervision practices among clinic staff [1].`).join(' ');
  let called=0,saved=[];
  const progress=[];
  const r=await checkClaims({liveId:'partial',text,sources,askFor:async()=>{called++;if(called>1)throw Error('network timeout');return {claims:Array.from({length:5},(_,i)=>({n:i+1,verdict:'supports',quote:'Observation was part of every visit',why:'Observation was described.'}))};},onPartial:x=>saved.push(x),onProgress:x=>progress.push(x)});
  assert.equal(r.rows.length,6);
  assert.equal(r.rows.filter(x=>x.verdict==='supports').length,5);
  assert.equal(r.rows.find(x=>x.verdict==='unread').reason,'comparison-failed');
  assert.equal(saved.at(-1).rows.length,6);
  assert.equal(progress.at(-1).papers[0].status,'partial');
  assert.equal(progress.at(-1).done,6);
  // No claim is marked complete before it has actually been compared.
  assert.equal(progress.find(x=>x.stage==='checking').done,0);
});

test('retry reads lawfully available matching excerpts, not restricted papers',async()=>{
  const p={id:'retry-paper',title:'Audit reports',doi:'10.1111/test',authors:[{family:'Test'}],year:2020,abstract:'An audit of hospital care was performed. The abstract did not specify the details of monitoring or process assessment.'};
  const src={listed:[p],papers:[p]}; const text='Staff measured protocol adherence on every eligible visit [1].';
  let openCalls=0;
  const r=await checkClaims({liveId:'open-retry',text,sources:src,retryOpen:true,openText:async paper=>{openCalls++;assert.equal(paper.doi,p.doi);return {status:'open-text',text:'Introduction. Staff measured protocol adherence on every eligible visit using a standard checklist. Data were collected over a twelve month period.'};},askFor:async(id,prompt)=>{assert.match(prompt(),/open-text-excerpts/);return {claims:[{n:1,verdict:'supports',quote:'Staff measured protocol adherence on every eligible visit using a standard checklist',why:'The methods state the measurement.'}]};}});
  assert.equal(openCalls,1);
  assert.equal(r.rows[0].sourceKind,'open-text-excerpts');
  assert.equal(r.rows[0].verdict,'supports');
});

test('local-only mode does not send ambiguous paraphrases to an AI model', async () => {
  let called=0;
  const text='A small share of nurses adhered to each clinic step [1].';
  const r=await checkClaims({liveId:'local-only',text,sources,localOnly:true,askFor:async()=>{called++;}});
  assert.equal(called,0);
  assert.equal(r.rows[0].reason,'meaning-needs-review');
  assert.equal(r.rows[0].verdict,'unread');
});
