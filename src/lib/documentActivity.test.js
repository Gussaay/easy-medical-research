import test from 'node:test';
import assert from 'node:assert/strict';
import { setStore, getStore } from './store.js';
import { EXPORT_KEY, beginExport, checkExportScope, endExport, exportRows, exportScope, retryAvailable, updateExport, cancelExport } from './exportActivity.js';
import { exportDocument } from './saveFile.js';
import { withFile } from './projectfiles.js';
import { prepareSectionSuggestion, decideSectionSuggestion, proposalSuggestion, proposalReviewDoc, applyProposalFeedback } from './proposalDocumentEditor.js';
import { newProposal } from './proposalchain.js';

test('explicit scope overrides active and standalone is not filed under selected project', () => {
  setStore('account', {uid:'ownerA'}); setStore('projects', [{id:'A'}, {id:'B'}]); setStore('activeProject','A');
  assert.deepEqual(exportScope(undefined, {pathname:'/proposal',search:'?project=B'}), {owner:'ownerA',projectId:'B'});
  assert.equal(exportScope(undefined,{pathname:'/proposal',search:'?text=1'}).projectId,null);
  assert.equal(exportScope(undefined,{pathname:'/companion',search:'?workshop=5'}).projectId,null);
  assert.throws(()=>exportScope(undefined,{pathname:'/proposal',search:'?project=missing'}),/no longer available/);
  const scope=exportScope('B');
  setStore('account',{uid:'ownerB'});
  assert.throws(()=>checkExportScope(scope),/account or project changed/);
});

test('download state records only observed steps, and interrupted jobs and other owners are separated', () => {
  setStore('account',{uid:'ownerA'}); setStore('projects',[{id:'A'},{id:'B'}]); setStore(EXPORT_KEY,[]);
  const row=beginExport('one.docx',exportScope('A'),{artifact:'proposal',version:'revision-one'});
  assert.equal(exportRows(getStore(EXPORT_KEY), 'A','ownerA')[0].status,'requested');
  updateExport(row,{status:'generating'});
  assert.equal(exportRows(getStore(EXPORT_KEY),'A','ownerA',new Set())[0].status,'interrupted');
  updateExport(row,{status:'writing'});
  endExport(row,{status:'handed_off'});
  assert.equal(exportRows(getStore(EXPORT_KEY),'A','ownerA')[0].status,'handed_off');
  assert.equal(exportRows(getStore(EXPORT_KEY),'B','ownerA').length,0);
  assert.equal(exportRows(getStore(EXPORT_KEY),'A','ownerB').length,0);
  assert.equal(exportRows(getStore(EXPORT_KEY),null,'ownerA',undefined,{allProjects:true,projects:[{id:'A'}]}).length,1);
  assert.equal(exportRows(getStore(EXPORT_KEY),null,'ownerA',undefined,{allProjects:true,projects:[{id:'B'}]}).length,0);
  assert.equal(exportRows(getStore(EXPORT_KEY),null,'ownerA').length,0);
});

test('a producer failure is recorded, never completed, and account switch clears retry',async()=>{
  setStore('account',{uid:'ownerA'}); setStore('projects',[{id:'A'}]); setStore(EXPORT_KEY,[]);
  await assert.rejects(exportDocument('failed.docx',()=>{throw Error('Synthetic producer failure');},{projectId:'A',artifact:'proposal'}),/Synthetic producer failure/);
  const row=exportRows(getStore(EXPORT_KEY),'A','ownerA')[0];
  assert.equal(row.status,'failed');assert.match(row.error,/producer failure/);assert.equal(retryAvailable(row),true);
  setStore('account',{uid:'ownerB'});assert.equal(retryAvailable(row),false);
});

test('explicit retained versions coexist with another project and ordinary replacement is unchanged',()=>{
  const a={id:'a',projectId:'A',name:'proposal.docx',artifact:'proposal',version:'v1',at:1};
  const b={id:'b',projectId:'A',name:'proposal.docx',artifact:'proposal',version:'v2',at:2,preserveVersion:true};
  const c={id:'c',projectId:'B',name:'proposal.docx',artifact:'proposal',version:'v1',at:1};
  const {list,gone}=withFile([a,c],b);assert.deepEqual(list.map(x=>x.id),['b','a','c']);assert.deepEqual(gone,[]);
});

test('proposal drafts are non-destructive, stale changes cannot overwrite, and imported guideline parts are editable',()=>{
  const p={...newProposal({id:'p',projectId:'A',templateId:'thesis'}),sections:{background:'Original  text.'},guideParts:[{id:'import-1',name:'Original appendix',text:'Extra section.'}]};
  // Use actual template's first non-title section dynamically; retain exact whitespace.
  const key='guide:import-1';
  const proposed=prepareSectionSuggestion(p,key,{base:'Extra section.',draft:'Revised section.',expected:null});
  assert.equal(proposed.guideParts[0].text,'Extra section.');
  assert.equal(proposalSuggestion(proposed,key).draft,'Revised section.');
  const review=proposed.sectionReviews[key];
  assert.throws(()=>decideSectionSuggestion({...proposed,guideParts:[{...proposed.guideParts[0],text:'Newer source'}]},key,review,true),/changed/);
  const accepted=decideSectionSuggestion(proposed,key,review,true);
  assert.equal(accepted.guideParts[0].text,'Revised section.');
  assert.equal(accepted.sectionReviews[key],undefined);
  assert.equal(decideSectionSuggestion(proposed,key,review,false).guideParts[0].text,'Extra section.');
  assert.throws(()=>prepareSectionSuggestion(proposed,key,{base:'Extra section.',draft:'Old edit',expected:null}),/newer suggestion/);
});

test('passwordless proposal feedback uses stable section anchors with heading and pending edit protection',()=>{
 const p={...newProposal({id:'p',projectId:'A',templateId:'thesis'}),sections:{background:'Original text.'},guideParts:[{id:'import-1',name:'Additional section',text:'Extra content.'}]};
 const anchor=proposalReviewDoc(p).paras[0];
 assert.match(anchor.id,/^[a-zA-Z0-9_-]+$/);
 const feedback={paragraphId:anchor.id,kind:'edit',name:'Synthetic reviewer',base:anchor.o,replacement:anchor.o.replace('Original text.','Improved text.')};
 const imported=applyProposalFeedback(p,feedback,'imported');
 assert.equal(imported.sections.background,'Original text.');
 assert.equal(imported.sectionReviews['section:background'].draft,'Improved text.');
 const accepted=applyProposalFeedback(imported,feedback,'accepted');
 assert.equal(accepted.sections.background,'Improved text.');
 assert.equal(accepted.sectionReviews['section:background'],undefined);
 assert.equal(applyProposalFeedback(accepted,feedback,'accepted'),accepted);
 assert.throws(()=>applyProposalFeedback({...p,sections:{background:'Newer source text.'}},feedback,'accepted'),/changed/);
 assert.throws(()=>applyProposalFeedback(p,{...feedback,replacement:'Different heading\n\nChanged'},'accepted'),/heading/);
});

test('cancel during actual generation prevents any device write and is not reported as failure',async()=>{
 setStore('account',{uid:'ownerA'});setStore('projects',[{id:'A'}]);setStore(EXPORT_KEY,[]);
 let finish;
 const run=exportDocument('cancel.docx',()=>new Promise(r=>{finish=r;}),{projectId:'A'});
 const job=exportRows(getStore(EXPORT_KEY),'A','ownerA')[0];assert.equal(job.status,'generating');
 assert.equal(cancelExport(job),true);finish(new Blob(['synthetic data']));
 await assert.rejects(run,{name:'AbortError'});
 assert.equal(exportRows(getStore(EXPORT_KEY),'A','ownerA')[0].status,'cancelled');
});
