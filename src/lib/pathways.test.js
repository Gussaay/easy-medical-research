import test from 'node:test';
import assert from 'node:assert/strict';
import { BEGINNINGS, PATHWAYS, STAGES, beginningOf, pathwayById, positionIn, routeFor, stageById, stageNamed, stagesOf } from './pathways.js';

const nums = (p, start) => stagesOf(routeFor(pathwayById(p), start)).map((x) => x.n);

test('One set of six stages, and each route covers the ones it needs', () => {
  assert.deepEqual(STAGES.map((s) => s.en), ['Research question', 'Literature review', 'Protocol', 'Data & analysis', 'Manuscript', 'Publication']);
  assert.deepEqual(nums('develop', 'topic'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(nums('enhance', 'data'), [4, 5, 6]);
  assert.deepEqual(nums('enhance', 'draft'), [5, 6]);
  assert.deepEqual(nums('publish', 'data'), [4, 5, 6]);
  assert.deepEqual(nums('publish', 'choose'), [6]);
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
  assert.equal(beginningOf('develop', 'proposal').id, 'existing-proposal');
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

test('A review has studies where another project has data, and a case report has no data stage', () => {
  const dev = pathwayById('develop');
  const ids = (start, study) => routeFor(dev, start, study).map((s) => s.id);
  assert.deepEqual(ids('review').slice(2, 8), ['proposal', 'gather', 'screen', 'extract', 'combine', 'write']);
  assert.ok(!ids('review').includes('form'));
  assert.ok(ids('topic').includes('form') && !ids('topic').includes('gather'));
  assert.deepEqual(stagesOf(routeFor(dev, 'case')).map((s) => s.id), ['question', 'write', 'publish']);
  assert.equal(routeFor(dev, 'case').find((s) => s.id === 'write').tools[0].to, '/case-report');
  // An uploaded review that starts at the writing keeps its route: no steps are put in front of it.
  assert.deepEqual(routeFor(pathwayById('enhance'), 'draft', 'review').map((s) => s.id), routeFor(pathwayById('enhance'), 'draft').map((s) => s.id));
  assert.equal(stageNamed(stageById('data'), 'review').en, 'Data & analysis (studies)');
  assert.equal(stageNamed(stageById('data'), 'data').en, 'Data & analysis');
});

test('literature is a separate stage without creating or losing any logged step', () => {
  const route = routeFor(pathwayById('develop'), 'topic');
  const log = [{step:'question',kind:'done'}];
  const next = route[positionIn(route,log)];
  assert.equal(next.id,'known');
  assert.equal(next.stage,'literature');
  assert.equal(route.find(s=>s.id==='proposal').stage,'proposal');
  assert.equal(stageById('protocol').id,'proposal');
  assert.equal(stageById('manuscript').id,'write');
  assert.equal(stageById('publication').id,'publish');
  assert.equal(route.length,13);
});
