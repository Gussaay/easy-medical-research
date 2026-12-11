import test from 'node:test';
import assert from 'node:assert/strict';
import { PATHWAYS, pathwayById, pathwayStages, positionIn, routeFor } from './pathways.js';

const nums = (p) => pathwayStages(pathwayById(p)).map((x) => x.n);

test('Developing covers all five stages, enhancing 3 to 5, publishing 4 and 5', () => {
  assert.deepEqual(nums('develop'), [1, 2, 3, 4, 5]);
  assert.deepEqual(nums('enhance'), [3, 4, 5]);
  assert.deepEqual(nums('publish'), [4, 5]);
});

test('Every step has a stage and every route moves forward through the stages', () => {
  const order = ['idea', 'proposal', 'research', 'paper', 'publish'];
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
