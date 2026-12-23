import test from 'node:test';
import assert from 'node:assert/strict';
import { BEGINNINGS, PATHWAYS, STAGES, beginningOf, pathwayById, positionIn, routeFor, stageById, stagesOf } from './pathways.js';

const nums = (p, start) => stagesOf(routeFor(pathwayById(p), start)).map((x) => x.n);

test('One set of five stages, and each route covers the ones it needs', () => {
  assert.deepEqual(STAGES.map((s) => s.en), ['Question', 'Proposal', 'Data and results', 'Write', 'Publish']);
  assert.deepEqual(nums('develop', 'topic'), [1, 2, 3, 4, 5]);
  assert.deepEqual(nums('enhance', 'data'), [3, 4, 5]);
  assert.deepEqual(nums('enhance', 'draft'), [4, 5]);
  assert.deepEqual(nums('publish', 'data'), [3, 4, 5]);
  assert.deepEqual(nums('publish', 'choose'), [5]);
});

test('Links saved with the old stage names open the stage that holds the work now', () => {
  assert.equal(stageById('research').id, 'write');
  assert.equal(stageById('paper').id, 'write');
  assert.equal(stageById('idea').id, 'question');
  assert.equal(stageById('publishing').id, 'publish');
  assert.equal(stageById('data').id, 'data');
  assert.equal(stageById('nothing'), undefined);
});

test('Every beginning names a real pathway and start, and is recognised again', () => {
  for (const b of BEGINNINGS) {
    const path = pathwayById(b.pathway);
    assert.ok(path, b.id);
    if (b.start) assert.ok(routeFor(path, b.start).length, b.id);
    assert.equal(beginningOf(b.pathway, b.start).id, b.id);
  }
  assert.equal(beginningOf('develop', 'proposal').id, 'idea');
  assert.equal(beginningOf('enhance', 'both').id, 'draft');
  assert.equal(beginningOf('nothing'), undefined);
});

test('Every step has a stage and every route moves forward through the stages', () => {
  const order = STAGES.map((s) => s.id);
  for (const p of PATHWAYS) {
    for (const st of p.starts) {
      const route = routeFor(p, st.id);
      assert.ok(route.length, `${p.id}/${st.id} has steps`);
      const ranks = route.map((s) => order.indexOf(s.stage));
      assert.ok(ranks.every((r) => r >= 0), `${p.id}/${st.id}: every step has a stage`);
      assert.ok(ranks.every((r, i) => !i || r >= ranks[i - 1]), `${p.id}/${st.id}: stages in order`);
    }
  }
});

test('The place on a route comes from the log, so old projects keep their place', () => {
  const pub = pathwayById('publish');
  const route = routeFor(pub, 'choose');
  // An older route had the manuscript step third; it was done, and the journal and checks too.
  const log = [{ step: 'journal', kind: 'done' }, { step: 'checks', kind: 'done' }, { step: 'manuscript', kind: 'done' }];
  assert.equal(route[positionIn(route, log)].id, 'track');
  assert.equal(positionIn(route, []), 0);
  assert.equal(positionIn(route, route.map((s) => ({ step: s.id }))), route.length);
});

test('A project that started enhancing a proposal keeps its route, but new ones are not offered it', () => {
  const enh = pathwayById('enhance');
  assert.ok(routeFor(enh, 'proposal').length === 4);
  assert.ok(enh.starts.find((s) => s.id === 'proposal').hidden);
});
