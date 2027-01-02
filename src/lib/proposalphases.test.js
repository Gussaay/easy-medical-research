import test from 'node:test';
import assert from 'node:assert/strict';
import {newProposal, withChain, phasesOf, phaseForStep, openPhase, confirmPhase, setFields, chainState, stepsOf, questionFramework, fullProposal, claimSources, saveProposalSetup, templateOf, draftOf, fieldsOf} from './proposalchain.js';
import {applyProposalImport, proposalImportPlan} from './proposalimport.js';
import {factsOf,workSigns} from './worksigns.js';
import {proposalSections,proposalReviewDoc} from './proposalDocumentEditor.js';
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

// A v247 record had problem text in idea and expected significance in objectives.
const legacyHash=values=>{const t=JSON.stringify(values);let h=5381;for(let i=0;i<t.length;i++)h=((h*33)^t.charCodeAt(i))>>>0;return `${t.length}.${h.toString(36)}`;};
test('Legacy approved justification moves intact, and only a changed justification reopens its phase',()=>{
 const papers=[{id:'a'},{id:'b'},{id:'c'}];
 let p=openPhase(base(),'question',papers);
 p=setFields(p,{P:'Newborns',O:'Perinatal care quality',question:'What is the quality of newborn care?',why:'Problem text survives.',gap:'No recent local audit.',benefit:'Improve service planning.',known:'Existing review.'},papers);
 p=confirmPhase(p,'question',papers);
 p=confirmPhase(openPhase(p,'background',papers),'background',papers);
 assert.equal(phasesOf(p,papers)[1].status,'done');
 const f=p.chain.f;
 const old={...p,chain:{...p.chain,approved:{...p.chain.approved,idea:legacyHash([f.idea,f.why]),gap:legacyHash([f.gap]),aims:legacyHash([f.general,f.aims,f.hypothesis??'',f.benefit])}}};
 delete old.chain.approvalLayout;
 assert.equal(phasesOf(old,papers)[0].status,'done');
 assert.equal(phasesOf(old,papers)[1].status,'done');
 const setup=saveProposalSetup(old,{templateId:'thesis',questionKind:'descriptive'},papers);
 assert.equal(setup.setupVersion,1);assert.equal(setup.chain.f.questionKind,'descriptive');
 assert.equal(phasesOf(setup,papers)[0].status,'done');
 assert.equal(phasesOf(setup,papers)[1].status,'done');
 assert.equal(setup.chain.f.why,f.why);
 assert.equal(setup.chain.f.benefit,f.benefit);
 const edited=setFields(setup,{why:'Edited problem text.',justificationEvidence:'Verified evidence statement.'},papers);
 assert.equal(phasesOf(edited,papers)[0].status,'done');
 assert.equal(phasesOf(edited,papers)[1].status,'check');
 const doc=fullProposal(edited,[],{appendices:false,papers});
 assert.match(doc,/Edited problem text/);assert.match(doc,/Verified evidence statement/);assert.match(doc,/Improve service planning/);
 assert.equal(fieldsOf('idea').includes('why'),false);assert.ok(fieldsOf('gap').includes('why'));
 // If either moved legacy field had unapproved edits, do not treat justification as reviewed.
 const stale={...old,chain:{...old.chain,f:{...old.chain.f,why:'Unreviewed changed burden'}}};
 assert.equal(phasesOf(stale,papers)[1].status,'check');
});
test('Scoping review PCC does not get systematic-review meta-analysis or PROSPERO defaults',()=>{
 let p=saveProposalSetup(base('sr'),{templateId:'sr',questionKind:'scoping'});
 p=openPhase(setFields(p,{P:'Newborns',I:'Quality of perinatal care',O:'Low-resource maternity facilities'}),'question');
 assert.match(p.chain.f.question,/evidence is available/);assert.match(p.chain.f.title,/scoping review/);
 assert.match(templateOf(p).name,/Scoping review/);
 assert.match(draftOf('criteria',p).include,/Concept:.*Context:/s);
 assert.equal(draftOf('synth',p).rob,'');
 assert.doesNotMatch(draftOf('synth',p).analysis,/random-effects|GRADE|forest plot/);
 assert.doesNotMatch(draftOf('plan',p).ethics,/PROSPERO/);
 assert.match(fullProposal(p,[],{appendices:false}),/Scoping review/);
});

test('Changing document type keeps previous custom text editable, leaves it out of new export and invalidates approvals',()=>{
 let p=openPhase(base(),'question');
 p=confirmPhase(setFields(p,{P:'Newborns',O:'Care quality',question:'What is the quality of care?'}),'question');
 p={...p,sections:{...p.sections,methods:'My original methodology text.'}};
 const next=saveProposalSetup(p,{templateId:'sr',questionKind:'review'});
 assert.equal(next.sections.methods,'My original methodology text.');
 const retained=proposalSections(next).find(x=>x.id==='methods');
 assert.equal(retained.retained,true);
 assert.equal(retained.text,'My original methodology text.');
 assert.doesNotMatch(fullProposal(next,[],{appendices:false}),/My original methodology/);
 assert.doesNotMatch(JSON.stringify(proposalReviewDoc(next)),/My original methodology/);
 assert.equal(phasesOf(next)[0].status,'check');
 const back=saveProposalSetup(next,{templateId:'thesis',questionKind:'descriptive'});
 assert.equal(proposalSections(back).find(x=>x.id==='methods').retained,undefined);
 assert.equal(back.sections.methods,'My original methodology text.');
});
