import test from 'node:test';
import assert from 'node:assert/strict';
import { validPublicQuery, publicIdeaSearch, rankIdea, mergeEvidence, protocolQuality, qualityProposal, evidenceMatrix, assessClaimRows, manuscriptQuality, projectWatchDue, updateProjectWatch } from './researchQuality.js';
import { newProposal, setFields } from './proposalchain.js';
import { storesAfterDelete } from './projectdelete.js';
import { SEEDED_PROFILES } from './journalProfiles.js';

const p1={id:'p1',doi:'10.1234/one',pmid:'100',title:'Sepsis and mortality among newborns in a hospital in Sudan',abstract:'A prospective cohort of 420 newborns admitted to a hospital in Sudan assessed mortality in neonates with sepsis. Mortality was higher among infants with sepsis compared with infants without sepsis.',year:2026,source:'PubMed'};
const p2={id:'p2',doi:'10.1234/two',pmid:'200',title:'Bronchiolitis among children in Sweden',abstract:'The study of children with bronchiolitis assessed admission duration in Sweden. No information about sepsis in the neonatal population was assessed.',year:2024,source:'OpenAlex'};
const p3={id:'p3',doi:'10.1234/one',title:p1.title,abstract:p1.abstract,year:2026,source:'OpenAlex'};
const idea={P:'newborns',I:'sepsis',O:'mortality',setting:'Sudan'};
const now=new Date('2027-01-01T12:00:00Z');

test('query validation rejects patient identifiers and contacts; rank closest actual retrieved work', async()=>{
  assert.equal(validPublicQuery('MRN: 1234 sepsis'),false);
  assert.equal(validPublicQuery('case baby: Ahmed Omer'),false);
  assert.equal(validPublicQuery('sample alice@example.com'),false);
  assert.equal(mergeEvidence([p1,p2,p3]).length,2);
  const ranked=rankIdea(idea,[p2,p3,p1]);assert.equal(ranked[0].paper.doi,p1.doi); assert.equal(ranked[0].score,1);
  assert.deepEqual(ranked[0].paper.foundIn.sort(),['OpenAlex','PubMed']);
  const queries=[];
  const result=await publicIdeaSearch({idea,query:'neonatal sepsis',since:2025},{now,pubmed:(q,n)=>{queries.push([q,n]);return [p1];},openalex:(q,n,dates)=>{queries.push([q,n,dates]);return [p2,p3];}});
  assert.equal(result.ranked.length,1); assert.equal(queries[0][0].includes('2025'),true); assert.equal(queries[1][2].since,2025);
  assert.equal(queries.some(q=>q[0].includes('Sudan')),false);
  let called=false;await assert.rejects(publicIdeaSearch({idea,query:'MRN: 42'},{pubmed:()=>{called=true},openalex:()=>{called=true}}));assert.equal(called,false);
});
test('outage differs from zero results and never creates a novelty score',async()=>{
  const a=await publicIdeaSearch({idea,query:'neonatal sepsis'},{now,pubmed:()=>[],openalex:()=>{throw Error('offline')}});
  assert.deepEqual(a.completed,['PubMed']);assert.deepEqual(a.failed,['OpenAlex']);assert.equal(a.ranked.length,0);assert.equal(a.gaps.length,0);
  const b=await publicIdeaSearch({idea,query:'neonatal sepsis'},{now,pubmed:()=>[],openalex:()=>[]});
  assert.equal(b.completed.length,2);assert.equal(b.failed.length,0);assert.equal(b.ranked.length,0);
});
test('protocol missing sample assumptions and proposal scope block, complete inputs improve screen without ethics approval',()=>{
  const initial=newProposal({id:'a',projectId:'A',templateId:'thesis',now:+now});
  const bad=setFields(initial,{idea:'Sepsis',P:'Newborns',O:'Death',question:'Does sepsis cause death?',general:'Determine effect on mortality',design:'cross',setting:'Hospital'},[]);
  const first=protocolQuality({...bad,sampleSizeText:'100'},[]);
  assert.ok(first.rows.some(r=>r.id==='sample-assumptions'&&r.severity==='blocker'));
  assert.ok(first.rows.some(r=>r.id==='ethics-confirm'));
  assert.ok(first.blockers>0);
  const better=setFields(bad,{I:'Sepsis',C:'No sepsis',question:'What is the association of sepsis and death?',general:'Estimate association',aims:['Estimate mortality'],include:'All admissions',sampling:'Consecutive',ethics:'Obtain institutional approval before recruitment',vars:[{name:'mortality',role:'outcome',type:'yesno'},{name:'sepsis',role:'exposure',type:'yesno'},{name:'gestation',role:'confounder',type:'number'}],analysis:'Estimate adjusted association',weak:'Selection and confounding'},[]);
  const second=protocolQuality({...better,sampleSizeText:'Prevalence 20%, margin 5%, confidence level 95%'},[]);
  assert.ok(!second.rows.some(r=>r.id==='sample-assumptions'));
  assert.ok(second.rows.some(r=>r.id==='ethics-confirm'&&r.severity==='review'));
  assert.equal(qualityProposal('B',[initial]),null);assert.equal(qualityProposal('A',[initial,{...initial,id:'b'}]),null);
});
test('identity, retraction, support remain distinct; exact quote fence rejects hallucinated quotations',async()=>{
  const before=evidenceMatrix([p1,p2],'Sepsis increased mortality',{'doi:10.1234/one':{state:'verified',record:{doi:p1.doi,title:p1.title}}},{'10.1234/one':{retracted:false}});
  assert.equal(before[0].metadataState,'verified');assert.equal(before[0].claimState,'not-assessed');assert.equal(before[1].retractionState,'unchecked');
  const output=await assessClaimRows('Sepsis increased mortality',[p1,p2],{askFor:async()=>({claims:[{n:1,verdict:'supports',quote:'Mortality was higher among infants with sepsis'},{n:2,verdict:'opposite',quote:'There was a fabricated effect'}]})});
  assert.equal(output['doi:10.1234/one'].verdict,'supports');assert.equal(output['doi:10.1234/two'].verdict,'unread');
  const guarded=await assessClaimRows('Sepsis increased mortality',[p1],{askFor:async()=>({claims:[{n:1,verdict:'no',quote:''}]})});
  assert.equal(guarded['doi:10.1234/one'].verdict,'not-supported-by-abstract');
  let called=false;await assert.rejects(assessClaimRows('No previous study has been published',[p1],{askFor:()=>{called=true}}));assert.equal(called,false);
});
test('manuscript reviewer reads whole current text & detects inconsistent arithmetic, unmatched citations, journal limits',()=>{
  const raw='Neonatal mortality in Sudan\nAbstract\nA study of neonatal mortality.\nIntroduction\nSepsis is a concern [2].\nMethods\nA cross-sectional study included 70 neonates.\nResults\nThere were 45/70 (80%) deaths.\nDiscussion\nMortality was high.\nReferences\n1. Jones J. Sepsis. Pediatrics. 2024. doi: 10.1234/test';
  const report=manuscriptQuality(raw,{profile:SEEDED_PROFILES[0]});
  assert.equal(report.chars,raw.length);assert.ok(report.rows.some(r=>r.id==='method-percent'&&r.severity==='blocker'));
  assert.ok(report.rows.some(r=>r.id==='citation-2'));assert.ok(report.rows.some(r=>r.area.startsWith('Journal')));
  assert.equal(manuscriptQuality('').screened,false);
});
test('watch baseline, failed and new records; project delete preserves other project and general alerts',()=>{
  const watch={id:'watchA',kind:'project-quality-watch',projectId:'A',query:'neonatal sepsis',seen:[]};
  const r={completed:['PubMed','OpenAlex'],failed:[],ranked:[{paper:p1,score:1}]};
  const failure=updateProjectWatch(watch,{...r,completed:[],failed:['PubMed','OpenAlex']},now);
  assert.equal(failure.lastChecked,undefined);assert.equal(failure.lastFailures.length,2);
  const partial=updateProjectWatch(watch,{...r,completed:['PubMed'],failed:['OpenAlex']},now);assert.equal(partial.lastChecked,undefined);
  const base=updateProjectWatch(watch,r,now);assert.equal(base.newPapers.length,0);
  const next=updateProjectWatch(base,{...r,ranked:[...r.ranked,{paper:{...p2,title:'Neonatal sepsis in infants in Kenya'},score:0.8}]},new Date('2027-01-09'));
  assert.equal(next.newPapers.length,1);assert.equal(projectWatchDue(base,+new Date('2027-01-09')),true);
  assert.equal(projectWatchDue(base,+now),false);
  assert.equal(updateProjectWatch(next,{...r,ranked:[...r.ranked,{paper:p2,score:0.8}]},new Date('2027-01-10')).newPapers.length,1);
  const others=[{id:'general',topic:'Health'},{id:'watchB',kind:'project-quality-watch',projectId:'B',query:'sepsis'}];
  assert.deepEqual(storesAfterDelete({alerts:[watch,...others]},'A').alerts,others);
});
test('watch deduplicates a previously seen PMID when DOI or source changes',()=>{
 const watch={id:'x',projectId:'A',query:'neonatal sepsis',seen:[]};
 const base=updateProjectWatch(watch,{completed:['PubMed','OpenAlex'],failed:[],ranked:[{paper:{...p1,doi:''},score:1}]},now);
 const next=updateProjectWatch(base,{completed:['PubMed','OpenAlex'],failed:[],ranked:[{paper:p1,score:1}]},new Date('2027-01-09'));
 assert.equal(next.newPapers.length,0);assert.equal(next.ledger[0].newPapers,0);
});
test('quote outside actual 2500-character prompt is rejected; retracted and sensitive inputs never reach model',async()=>{
 const source={...p1,abstract:'Text of the abstract. '.repeat(150)+'A decisive phrase at the end of the abstract.'};
 const blocked={...p2,id:'retracted',doi:'10.1234/retracted',retracted:true};
 const sensitive={...p2,id:'private',doi:'10.1234/private',abstract:'Medical record number: 424242. '+p2.abstract};
 const out=await assessClaimRows('Sepsis increased mortality',[source,blocked,sensitive],{askFor:async prompt=>{
   assert.doesNotMatch(prompt,/decisive phrase|424242|retracted/);return {claims:[{n:1,verdict:'supports',quote:'A decisive phrase at the end of the abstract.'}]};
 }});
 assert.equal(out['doi:10.1234/one'].verdict,'unread');assert.equal(Object.keys(out).length,1);
});

test('retraction provenance retained; retracted and unknown records never inform candidate gaps',async()=>{
 const known={...p1,retracted:false};
 const bad={...p3,retracted:true};
 const unknown={...p2,retracted:null};
 const report=await publicIdeaSearch({idea:{...idea,C:'different comparator'},query:'neonatal sepsis'},{now,pubmed:()=>[known],openalex:()=>[bad,unknown]});
 assert.equal(report.ranked.length,2);
 assert.equal(report.excluded.length,1);
 assert.deepEqual(report.excluded[0].paper.foundIn.sort(),['OpenAlex','PubMed']);
 assert.equal(report.excluded[0].paper.retracted,true);
 assert.equal(report.ranked.find(r=>r.paper.doi===p2.doi).paper.retracted,null);
 assert.equal(report.gaps.length,0);
 const eligible=await publicIdeaSearch({idea:{...idea,C:'different comparator'},query:'neonatal sepsis'},{now,pubmed:()=>[known],openalex:()=>[unknown]});
 assert.ok(eligible.gaps.some(g=>g.label==='Comparator'&&g.readable===1));
});
test('strict identity fence distinguishes metadata mismatch, link-only verdict, unknown and retracted flags',()=>{
 const ref={'doi:10.1234/one':{state:'verified',record:{doi:p1.doi,title:'Another article'}}};
 const result=evidenceMatrix([p1], 'Sepsis increased mortality',ref,{'10.1234/one':{retracted:null}});
 assert.equal(result[0].metadataState,'identity-mismatch');
 assert.equal(result[0].retractionState,'unchecked');
 assert.equal(evidenceMatrix([p1],'',{'doi:10.1234/one':{state:'verified'}})[0].metadataState,'identity-unconfirmed');
 const noFlag=evidenceMatrix([p1],'',{}, {'10.1234/one':{retracted:false}});
 assert.equal(noFlag[0].retractionState,'not-flagged-in-index');
 const retracted=evidenceMatrix([{...p1,retracted:true}],'sepsis prevents mortality',{}, {'10.1234/one':{retracted:false}},{'doi:10.1234/one':{verdict:'supports',quote:'old quote'}});
 assert.equal(retracted[0].retractionState,'retracted');
 assert.equal(retracted[0].claimState,'retracted-excluded');
 assert.equal(retracted[0].claimQuote,'');
});
