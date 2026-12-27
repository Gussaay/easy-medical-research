import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MODULES, teachingRows, teachingCsv, teachingData, teachingR, teachingDictionary} from './bookCourse.js';
import {normalizeDataset} from './datacollection.js';
import {runAnalysis} from './analysisplus.js';
import {cleaningRevision, cleanData, CLEAN_OPS} from './quality.js';
const close = (actual, expected, tol=.015) => assert.ok(Math.abs(actual-expected)<tol, `${actual} vs ${expected}`);

test('book pathway has 11 distinct ordered chapters and practical tasks', ()=>{
  assert.deepEqual(MODULES.map(m=>m.id),Array.from({length:11},(_,i)=>i+1));
  for(const m of MODULES) assert.ok(m.task&&m.feedback&&m.to.startsWith('/')&&m.options[m.answer]);
});
test('synthetic register exactly reconstructs book Workshop 5 and excludes transfers only from resolved comparison', ()=>{
  const rows=teachingRows();
  assert.equal(rows.length,420);
  assert.equal(new Set(rows.map(x=>x.study_id)).size,420);
  assert.deepEqual([1,0].flatMap(low_bw=>[1,0].map(referred=>['death','discharged','transferred'].map(exit_status=>rows.filter(r=>r.low_bw===low_bw&&r.referred===referred&&r.exit_status===exit_status).length))),[[24,36,6],[24,76,5],[6,34,6],[10,190,3]]);
  assert.equal(teachingCsv().trimEnd().split('\n').length,421);
  assert.match(teachingR,/exit_status!="transferred"/);
  assert.match(teachingDictionary,/Never use this example/);
  const ds=teachingData('training');
  assert.equal(ds.records.filter(r=>r.values.death===null).length,20);
  assert.equal(ds.records.filter(r=>r.values.death==='1').length,64);
  // Derived field never codes transferred as a survivor, even after a stale edit.
  const transfer=ds.records.find(r=>r.values.exit_status==='transferred');
  transfer.values.death='0';
  assert.equal(normalizeDataset(ds).records.find(r=>r.id===transfer.id).values.death,null);
  const full=runAnalysis(normalizeDataset(ds),{test:'categorical',varA:'referred',varB:'exit_status'});
  assert.equal(full.view.table.total,420);
  const crude=runAnalysis(normalizeDataset(ds),{test:'categorical',varA:'referred',varB:'death'});
  assert.equal(crude.view.table.total,400);
  assert.deepEqual(crude.view.table.rowTotals,[300,100]);
  close(crude.view.effect.riskDifference,.1866667,.00001);
  close(crude.view.effect.riskRatio,2.65);
  close(crude.view.effect.oddsRatio,3.35);
  assert.equal(crude.view.effect.nnt,null);
  const adjusted=runAnalysis(normalizeDataset(ds),{test:'logistic',varA:'death',predictors:['referred','low_bw'],event:'1'});
  assert.equal(adjusted.n,400);
  close(adjusted.terms.find(t=>t.name.includes('referred')).oddsRatio,2.41);
  close(adjusted.terms.find(t=>t.name.includes('Low birth weight')).oddsRatio,5.09);
  close((30/112-42/308)*100,13.1,.06);close((42/112-34/308)*100,26.5,.06);
});
test('non-significant comparison still reports effect estimates and intervals, never a causal NNT',()=>{
  const fields=[{name:'group',type:'choice',options:['0','1']},{name:'outcome',type:'choice',options:['0','1']}];
  const records=Array.from({length:100},(_,i)=>({values:{group:i>=50?'1':'0',outcome:i%50<10+(i>=50?1:0)?'1':'0'}}));
  const r=runAnalysis({fields,records},{test:'categorical',varA:'group',varB:'outcome'});
  assert.ok(r.p>.05);
  assert.ok(r.view.effect.riskRatio>1);
  assert.ok(r.view.effect.rrCi95.length===2);
  assert.ok(r.view.effect.rdCi95.length===2);
  assert.match(r.view.notes.join(' '),/reported regardless of statistical significance/);
  assert.equal(r.view.effect.nnt,null);
});
test('destructive mass cleaning is unavailable; safe changes require justified audit and source snapshot',()=>{
  assert.deepEqual(CLEAN_OPS.map(x=>x.id),['dedupe','trim']);
  const d={fields:[{name:'v',type:'text'}],records:[{values:{v:' text '}},{values:{v:null}}]};
  assert.throws(()=>cleanData(d.fields,d.records,'impute-mode'),/not permitted/);
  assert.throws(()=>cleaningRevision(d,'trim',''),/justified/);
  const corrected=cleaningRevision(d,'trim','Verified against source');
  assert.equal(corrected.records[0].values.v,'text');
  assert.equal(corrected.records[1].values.v,null);
  assert.equal(corrected.sourceSnapshot.records[0].values.v,' text ');
  assert.equal(corrected.cleaningAudit[0].reason,'Verified against source');
  assert.equal(d.records[0].values.v,' text ');
});
