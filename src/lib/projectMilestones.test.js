import test from 'node:test';
import assert from 'node:assert/strict';
import { milestoneFor, projectMilestones } from './projectMilestones.js';
const stage = (id,state,steps=[{id:id+'-1'}]) => ({id,state,steps});
test('project milestone display groups question, evidence and protocol without changing canonical stage IDs', () => {
  const stages = [stage('question','done'),stage('literature','now'),stage('proposal','next'),stage('data','next'),stage('write','next'),stage('publish','next')];
  const before = JSON.stringify(stages);
  const groups = projectMilestones(stages);
  assert.deepEqual(groups.map(g=>g.id), ['proposal','data','manuscript','publish']);
  assert.equal(groups[0].target.id,'literature');
  assert.equal(groups[0].state,'now');
  assert.equal(milestoneFor('question').id,'proposal');
  assert.equal(JSON.stringify(stages),before);
});
test('projects starting with a manuscript do not claim proposal complete',()=>{
  const groups=projectMilestones([stage('question','before',[]),stage('proposal','before',[]),stage('write','now'),stage('publish','next')]);
  assert.equal(groups[0].state,'before');
  assert.equal(groups[1].id,'manuscript');
  assert.equal(groups[1].target.id,'write');
});
