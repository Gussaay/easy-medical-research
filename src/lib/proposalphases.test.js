import test from 'node:test';
import assert from 'node:assert/strict';
import {newProposal, withChain, phasesOf, phaseForStep, openPhase, confirmPhase, setFields, chainState, stepsOf, questionFramework, fullProposal, claimSources} from './proposalchain.js';
import {applyProposalImport, proposalImportPlan} from './proposalimport.js';
import {factsOf,workSigns} from './worksigns.js';
const project={id:'p',name:'Test project',pathway:'develop'};
const base=(templateId='thesis')=>withChain(newProposal({id:'q',templateId,projectId:'p'}),project);

test('Exactly four real phases with legacy component IDs for primary study and systematic review',()=>{
 for(const template of ['thesis','sr']){
  const proposal=base(template),phases=phasesOf(proposal);
  assert.deepEqual(phases.map(x=>x.id),['question','background','methodology','final']);
  assert.deepEqual(phases.flatMap(x=>x.steps.map(s=>s.id)),stepsOf(proposal).map(x=>x.id));
  assert.equal(phaseForStep('known'),'background');
  assert.equal(phaseForStep('sample'),'methodology');
  assert.equal(phases[2].steps.some(x=>x.id==='criteria'),template==='sr');
 }
});

test('One action confirms only complete reviewed phase, later local draft changes re-open milestone',()=>{
 let p=openPhase(base(),'question');
 assert.equal(confirmPhase(p,'question'),p,'incomplete phase does not approve even the idea');
 p=setFields(p,{P:'Newborns',O:'Quality of routine care',question:'What is the quality of perinatal care?'});
 p=confirmPhase(p,'question');
 assert.deepEqual(Object.keys(p.chain.ok).sort(),['idea','question']);
 assert.equal(phasesOf(p)[0].status,'done');
 const f=factsOf({...project,question:p.chain.f.question},{proposals:[p]});
 assert.equal(workSigns(f).question.done,true);
 p=setFields(p,{question:'What is the quality of emergency care?'});
 assert.ok(chainState(p).check.includes('question'));
 assert.equal(workSigns(factsOf({...project,question:'Old approved question'},{proposals:[p]})).question.done,false);
 assert.equal(chainState(p).all,false);
 assert.equal(phasesOf(p)[0].status,'check');
});

test('Descriptive question framework never inherits zinc defaults; other design cues remain explicit',()=>{
 assert.equal(questionFramework({question:'What is the quality of perinatal care for neonates in Sudan?'}),'descriptive');
 assert.equal(questionFramework({question:'What factors are associated with mortality?'}),'exposure');
 assert.equal(questionFramework({question:'What are parents’ experiences?'}),'qualitative');
 assert.equal(questionFramework({question:'What is the sensitivity and specificity of the test?'}),'diagnostic');
 assert.equal(questionFramework({questionKind:'review',I:'x'}),'review');
});

test('Import keeps original exact text, mapped sections, unknown contents, and existing edits; no auto-confirmation',()=>{
 const text='Title\nQuality of newborn care\n\nBackground\nOriginal background [1].\n\nResearch question: What is the quality of newborn care?\nPopulation: Newborns\nPrimary outcome: Care quality\n\n# Local appendix\nRetain this unusual section.\n\nReferences\n1. Original reference.';
 const original={id:'src',name:'draft.txt',text,at:123};
 const rows=proposalImportPlan(text,'thesis','src');
 const p=applyProposalImport({...base(),sections:{background:'My existing background'}},{original,rows,project});
 assert.equal(p.importOriginals[0].text,text);
 assert.equal(p.sections.background,'My existing background');
 assert.equal(p.title,'Quality of newborn care');
 assert.equal(p.chain.f.question,'What is the quality of newborn care?');
 assert.equal(p.chain.f.P,'Newborns');
 assert.equal(p.chain.f.O,'Care quality');
 assert.deepEqual(p.chain.ok,{});
 assert.ok(p.guideParts.some(x=>x.text==='Retain this unusual section.'));
 assert.ok(p.guideParts.some(x=>x.text==='Original background [1].'));
 assert.equal(p.importCitationPending,true);
 assert.deepEqual(claimSources(p,[{id:'unrelated'}]).listed,[]);
 const out=fullProposal(p,[],{appendices:false,papers:[{id:'other',title:'Other unrelated paper'}]});
 assert.match(out,/Original background \[1\]/);assert.match(out,/Original reference/);assert.match(out,/not numbered against imported citations/);
});

test('An unheaded draft remains fully available instead of blank import',()=>{
 const text='A complete narrative draft.\nNo recognized heading.\nAnother line.';
 const rows=proposalImportPlan(text,'thesis','src');
 const p=applyProposalImport(base(),{original:{id:'src',text},rows,project});
 assert.equal(p.guideParts[0].text,text);
 assert.equal(p.importOriginals[0].text,text);
});
