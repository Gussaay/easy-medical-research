import test from 'node:test';
import assert from 'node:assert/strict';
import { hartungKnapp } from './meta2.js';
import { metaAnalyse } from './meta.js';
import { sampleSizePrevalence, sampleSizeTwoProportions } from './proposal.js';
import { sampleSizeProportion } from './fixes.js';
import { teachingCalculation } from './interactiveBook.js';
import { sampleSentence } from './samplesentence.js';
import { suggestPlan } from './quality.js';
import { runAnalysis } from './analysisplus.js';
import { pValueFlags, runPlanned } from './resultscheck.js';
import { rCodeFor } from './rcode.js';

test('neonatal sample planning uses one formula across proposal, audit and book', () => {
  const input = { p: 0.15, margin: 0.04 };
  assert.equal(sampleSizePrevalence(input).n, 307);
  assert.equal(sampleSizePrevalence({ ...input, dropout: 0.1 }).withDropout, 342);
  assert.equal(sampleSizePrevalence({ ...input, population: 420 }).n, 178);
  assert.equal(sampleSizeProportion(15, 4, 420), 178);
  assert.equal(teachingCalculation('prevalence', [15, 4]).n, 307);
  assert.match(sampleSentence({ kind: 'prevalence', p: 15, margin: 4, population: 420 }).text, /178 participants/);
  assert.equal(sampleSizeTwoProportions({ p1: 0.20, p2: 0.10 }).perGroup, 199);
  assert.equal(sampleSizePrevalence({ ...input, population: -1 }), null);
  assert.equal(sampleSentence({ kind: 'prevalence', p: 50, margin: 1, population: 2, dropout: 50 }).text, '');
  assert.equal(sampleSizePrevalence({ p: 0.10, margin: 0.10 }).flag, true);
});

test('modified Hartung–Knapp uses exact t critical beyond ten degrees of freedom', () => {
  const studies = Array.from({ length: 12 }, (_, i) => ({ yi: 0.2 + i/100, vi: 0.05 }));
  const result = metaAnalyse(studies);
  const hk = hartungKnapp(studies, result);
  assert.ok(Math.abs((hk.upper - hk.estimate)/hk.se - 2.200985) < 1e-6);
  const two = studies.slice(0,2);
  const hkTwo = hartungKnapp(two, metaAnalyse(two));
  assert.ok(Math.abs((hkTwo.upper - hkTwo.estimate)/hkTwo.se - 12.706205) < 1e-6);
});

test('planned comparison uses the same within-group decision as actual analysis', () => {
  const fields = [{ name:'weight',label:'Weight',type:'number' }, { name:'group',label:'Group',type:'choice' }];
  const records = [-1, -.5, 0, .5, 1].flatMap(x => [{values:{weight:x,group:'A'}},{values:{weight:x+100,group:'B'}}]);
  const plan = suggestPlan(fields, records).find(s=>s.run?.test==='compare');
  const actual = runAnalysis({fields,records}, { test:'compare',varA:'weight',varB:'group' });
  assert.match(actual.test, /Welch/);
  assert.match(plan.detail, /Welch/);
  assert.ok(!Number.isFinite(runPlanned(fields,records,{test:'categorical',a:'group',b:'weight'},null,{cluster:'site'}).p));
  assert.deepEqual(pValueFlags('Group and weight p = 0.01.',fields,records,[plan],{cluster:'site'}), []);
});

test('R export names the same OR estimator and clearly distinguishes Monte Carlo', () => {
  const code = rCodeFor({test:'categorical',varA:'exposure',varB:'outcome',rowLevels:['no','yes'],colLevels:['alive','died']});
  assert.match(code,/levels = c\("alive", "died"\)/);
  assert.match(code,/if \(any\(cells == 0\)\) cells <- cells \+ 0.5/);
  assert.match(code,/conditional OR is a different estimator/);
  assert.match(code,/simulate.p.value=TRUE, B=10000/);
  assert.match(code,/R RNG\/estimator differ/);
});

import { pairedKappa } from './kappa.js';
import { cohenKappa as screeningKappa } from './agreement.js';
import { cohenKappa as analysisKappa } from './stats2.js';
import { koboSubmissions,xlsformToFields } from './round2.js';
import { toXlsform } from './questionnaire.js';
import { cronbachAlpha,describe,exactRxC } from './stats.js';
import { primaryInference,STATS_VERSION,resultFingerprint,runAll } from './analysisplus.js';

test('screening and advanced analysis use same complete nominal pairs; constant ratings undefined',()=>{
  const a=['agree','agree','no','no',null,'agree'];
  const b=['agree','no','agree','no','agree',''];
  const s=screeningKappa(a.map((v,i)=>({a:v,b:b[i]})));
  assert.deepEqual(s,pairedKappa(a.map((v,i)=>({a:v,b:b[i]}))));
  assert.equal(s.n,4); assert.equal(s.omitted,2); assert.equal(s.kappa,0);
  assert.equal(analysisKappa(a,b).kappa,s.kappa);
  assert.equal(analysisKappa(['same','same'],['same','same']).kappa,null);
  assert.equal(analysisKappa([null],['same']),null);
  assert.throws(()=>analysisKappa([1,2],[1]));
});

test('Kobo imports form type and preserves choice code vs label and grouped paths, blank values',()=>{
 const survey=[{type:'begin_group',name:'nicu'},{type:'decimal',name:'weight',label:'Birth weight'},
  {type:'select_one outcomes',name:'status',label:'Outcome'}, {type:'select_multiple signs',name:'signs'},
  {type:'end_group'}];
 const choices=[{list_name:'outcomes',name:'01',label:'Discharged'},{list_name:'outcomes',name:'02',label:'Died'},
 {list_name:'signs',name:'cough',label:'Cough'},{list_name:'signs',name:'fever',label:'Fever'}];
 const out=koboSubmissions([{'nicu/weight':'1600','nicu/status':'01','nicu/signs':'fever cough','study_id':'001','_id':1},
 {'nicu/weight':null,'nicu/status':'02','nicu/signs':null,'study_id':'002','_id':2}],survey,choices);
 assert.deepEqual(out.fields.map(f=>f.type),['number','choice','multi','text']);
 assert.equal(out.records[0].values['nicu/weight'],1600);
 assert.equal(out.records[0].values['nicu/status'],'01');
 assert.deepEqual(out.records[0].values['nicu/signs'],['fever','cough']);
 assert.equal(out.records[1].values['nicu/weight'],null);
 assert.equal(out.records[1].values['nicu/signs'],null);
 assert.equal(out.records[0].values.study_id,'001');
 assert.equal(out.fields.find(f=>f.name==='nicu/status').choiceCodes[0].label,'Discharged');
 assert.equal(out.inferred,1);
 assert.deepEqual(toXlsform('form',xlsformToFields(survey,choices)).choices.slice(0,2).map(c=>[c.name,c.label]),[['01','Discharged'],['02','Died']]);
});

test('no absent numeric measure is recoded to zero, including ROC and reliability',()=>{
 assert.equal(describe([1,2,null,'',undefined]).mean,1.5);
 const fields=[{name:'a',type:'number'},{name:'b',type:'number'},{name:'event',type:'choice',options:['0','1']}];
 const records=[{a:1,b:2,event:'0'},{a:2,b:4,event:'1'},{a:null,b:100,event:null},{a:3,b:6,event:'1'}].map(values=>({values}));
 const ds={fields,records};
 const pair=runAnalysis(ds,{test:'paired',varA:'a',varB:'b'});
 assert.equal(pair.n,3);
 assert.equal(pair.view.groups[1].mean,4);
 const roc=runAnalysis(ds,{test:'roc',varA:'event',varB:'b',event:'1'});
 assert.equal(roc.nPos,2); assert.equal(roc.nNeg,1); assert.equal(roc.auc,1);
 assert.equal(cronbachAlpha([[1,2,null,3],[2,4,100,6]]).alpha,cronbachAlpha([[1,2,3],[2,4,6]]).alpha);
 assert.throws(()=>runAnalysis(ds,{test:'diagnostic',diag:{tp:-1,fp:2,fn:1,tn:3}}),/non-negative/);
});

test('Monte Carlo never claims p=0; seed fixed and method version updated',()=>{
 const exact=exactRxC([[50,0,0],[0,50,0],[0,0,50]],100,20261216);
 assert.equal(exact.p,1/101);
 assert.equal(exact.exceedances,0);
 assert.ok(exact.ci99[1]>0);
 assert.match(exact.test,/Monte Carlo/);
 assert.equal(STATS_VERSION,4);
});

test('cluster-primary result unavailable cannot fall back to naive p',()=>{
 const fields=[{name:'exposure',type:'choice',options:['no','yes']},{name:'outcome',type:'choice',options:['no','yes']},{name:'site',type:'choice'}];
 const records=Array.from({length:20},(_,i)=>({values:{exposure:i<10?'no':'yes',outcome:i%3?'yes':'no',site:'one site'}}));
 const spec={test:'categorical',varA:'exposure',varB:'outcome',outcome:'outcome',cluster:'site'};
 const result=runAnalysis({fields,records},spec);
 assert.equal(primaryInference(result).test,'Cluster-aware inference unavailable');
 assert.ok(!Number.isFinite(primaryInference(result).p));
 assert.match(primaryInference(result).summary,/Do not use independence-based/);
 assert.notEqual(resultFingerprint({fields,records},spec,result).input,resultFingerprint({fields,records},{...spec,outcome:'exposure'},result).input);
});

test('sample calculators refuse invalid assumptions instead of exporting infinity',()=>{
 const base={kind:'proportions',p1:20,p2:20,dropout:10};
 assert.equal(sampleSentence(base).text,'');
 assert.equal(sampleSentence({...base,p2:10,dropout:100}).text,'');
 assert.equal(sampleSentence({kind:'survival',hr:1,eventProb:20}).text,'');
 assert.equal(sampleSentence({kind:'cluster',p:15,margin:4,clusterSize:10,icc:1}).text,'');
});

test('R export preserves coded categorical levels and explicit event, and uses GEE for clustered inference',()=>{
 const code=rCodeFor({test:'categorical',varA:'exposure',varB:'died',outcome:'died',cluster:'hospital',rowLevels:['0','1'],colLevels:['0','1'],
 factorLevels:{exposure:['0','1'],died:['0','1']},fieldTypes:{exposure:'character',died:'character',hospital:'character'}});
 assert.match(code,/geeglm\(outcome ~ exposure/);
 assert.match(code,/factor\(d\$exposure, levels = c\("0", "1"\)\)/);
 assert.match(code,/as.character\(d\$died\) == "1"/);
 assert.match(code,/na.strings = ""/);
 assert.doesNotMatch(code,/fisher.test/);
});

test('categorical inference ignores levels without complete paired observations',()=>{
 const ds={fields:[{name:'a',type:'choice'},{name:'b',type:'choice'}],records:[
  {a:'x',b:'yes'},{a:'x',b:'no'},{a:'y',b:'yes'},{a:'y',b:'no'},{a:'z',b:null},
 ].map(values=>({values}))};
 const r=runAnalysis(ds,{test:'categorical',varA:'a',varB:'b'});
 assert.deepEqual(r.view.table.rows,['x','y']);
 assert.equal(r.view.table.total,4);
 assert.ok(Number.isFinite(r.p));
});
