import test from 'node:test';
import assert from 'node:assert/strict';
import { workflowToolUrl, workflowToolKey, uniqueWorkflowTools, viewedStepIndex, reviewFor, reviewsForProject, requestedDatasetId, scopedReadingPick } from './workflowNavigation.js';

test('tool handoffs preserve target, project and origin stage, never a browser-wide active default', () => {
  assert.equal(workflowToolUrl('/data?form=abc&text=1','b','data'),'/data?form=abc&project=b&fromStage=data');
  assert.equal(workflowToolUrl('/read?open=table&project=a','b','literature'),'/read?open=table&project=b&fromStage=literature');
  assert.equal(workflowToolUrl('/literature?project=a&fromStage=data'),'/literature?text=1');
  for (const path of ['/companion','/book?chapter=4','/learn?tab=path','/education','/settings']) assert.equal(workflowToolUrl(path,'b','data'),path);
});
test('primary step actions replace duplicate generic stage tool surfaces but keep distinct actions', () => {
  const tools = ['/studies','/studies?at=combine&show=meta','/read','/studies?at=combine'].map(to=>({to}));
  assert.deepEqual(uniqueWorkflowTools(tools, ['/studies?at=combine']).map(t=>t.to), ['/read']);
  assert.deepEqual(uniqueWorkflowTools(tools, ['/studies?at=screen']).map(t=>t.to), ['/studies?at=combine&show=meta','/read']);
  assert.equal(workflowToolKey('/publishing/tracker?project=b'), workflowToolKey('/publishing?tab=tracker&fromStage=publish'));
  assert.notEqual(workflowToolKey('/publishing?tab=tracker'), workflowToolKey('/publishing?tab=manuscript'));
});
test('viewing another stage does not change the recommendation or re-open earlier steps within the recommended stage', () => {
  const route=[{id:'idea',stage:'question'},{id:'form',stage:'data'},{id:'analyse',stage:'data'},{id:'write',stage:'write'}];
  const log=[{step:'idea',kind:'done'}];
  assert.equal(viewedStepIndex(route,log,2,'data'),2);
  assert.equal(viewedStepIndex(route,log,2,'write'),3);
  assert.equal(viewedStepIndex(route,log,2,'question'),2);
  assert.deepEqual(log,[{step:'idea',kind:'done'}]);
});
test('a requested review cannot fall back to a different project or standalone review', () => {
  const all=[{id:'alpha',projectId:'A'}, {id:'unfiled'}, {id:'beta',projectId:'B'}];
  assert.equal(reviewFor(all,{asked:'alpha',projectId:'B'}),'');
  assert.equal(reviewFor(all,{asked:'unfiled',projectId:'B'}),'');
  assert.equal(reviewFor(all,{projectId:'B'}),'beta');
  assert.equal(reviewFor(all,{projectId:'none'}),'');
  assert.equal(reviewFor(all,{asked:'missing'}),'');
  assert.equal(reviewFor(all,{asked:'alpha'}),'alpha');
  assert.deepEqual(reviewsForProject(all,null),[all[1]]);
  assert.equal(reviewFor(all,{projectId:'B',fresh:true}),'');
});
test('questionnaire and analysis handoffs keep the explicitly requested project-owned file', () => {
  const list=[{id:'a',projectId:'A'},{id:'b',projectId:'B'},{id:'b2',projectId:'B'},{id:'legacy'}];
  assert.equal(requestedDatasetId(list,'b2',{id:'B',dataId:'b'}),'b2');
  assert.equal(requestedDatasetId(list,'a',{id:'B',dataId:'b'}),null);
  assert.equal(requestedDatasetId(list,'legacy',{id:'B',dataId:'legacy'}),'legacy');
  assert.equal(requestedDatasetId(list,'legacy',{id:'B',dataId:'b'}),null);
  assert.equal(requestedDatasetId(list,'a'), 'a'); // legacy direct links
});
test('stale reading picks cannot silently mix papers from another project', () => {
  const papers=[{id:'a',projectId:'A'},{id:'b',projectId:'B'},{id:'u'}];
  assert.deepEqual(scopedReadingPick(papers,['a','b','u','gone'],'B'),['b']);
  assert.deepEqual(scopedReadingPick(papers,['a','b','u']),['a','b','u']);
});
