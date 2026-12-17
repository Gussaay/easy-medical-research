import test from 'node:test';
import assert from 'node:assert/strict';
import { greeting, homeFacts, homeKpis } from './homefacts.js';

test('the greeting follows the hour and uses the first name', () => {
  assert.equal(greeting(9, 'Qusay Eltayeb').en, 'Good morning, Qusay');
  assert.equal(greeting(14, '').en, 'Good afternoon');
  assert.equal(greeting(21, 'Qusay').en, 'Good evening, Qusay');
});

test('figures count projects under way, papers once each and steps done in started projects', () => {
  const projects = [
    { id: 'p1', name: 'Stunting', pathway: 'publish', guide: { start: 'paper', log: [] } },
    { id: 'p2', name: 'Zinc', pathway: 'develop', guide: { start: null, log: [] } },
  ];
  const library = [{ id: 'a', doi: '10.1/x', title: 'A', projectId: 'p1' }, { id: 'b', doi: '10.1/x', title: 'A' }, { id: 'c', doi: '10.1/y', title: 'B' }];
  const k = homeKpis({ projects, library });
  assert.equal(k.projects.n, 2);
  assert.equal(k.projects.subEn, '1 under way');
  assert.equal(k.papers.n, 2);
  assert.equal(k.papers.subEn, '1 extra copy · 1 in your projects');
  assert.equal(k.steps.n, '0/6');
  assert.equal(k.steps.subEn, 'in 1 started project');
});

test('highlights start with the next step of the latest project, and there is always one', () => {
  const projects = [{ id: 'p1', name: 'Stunting', pathway: 'publish', updated: 2, guide: { start: 'paper', log: [] } }];
  const f = homeFacts({ projects, library: [] });
  assert.match(f[0].en, /^Next in Stunting: /);
  assert.equal(homeFacts({}).length, 1);
});

test('papers saved this week count each paper once, never more than the library holds', () => {
  const now = 1_000_000_000_000;
  const library = [
    { id: 'a', doi: '10.1/x', title: 'A', projectId: 'p1', savedAt: now - 1000 },
    { id: 'b', doi: '10.1/x', title: 'A', projectId: 'p2', savedAt: now - 1000 },
    { id: 'c', doi: '10.1/y', title: 'B', savedAt: now - 1000 },
  ];
  const lib = homeFacts({ projects: [], library, now }).find((x) => /papers in your library/.test(x.en));
  assert.equal(lib.en, '2 papers in your library (1 extra copy), 2 saved this week');
  assert.equal(homeKpis({ library }).papers.subEn, '1 extra copy · 1 in your projects');
});

test('steps done count the steps in the log, even when an earlier step is still open', async () => {
  const { pathwayById, routeFor, doneIn, positionIn } = await import('./pathways.js');
  const route = routeFor(pathwayById('publish'), 'paper');
  const log = route.slice(1, 4).map((s) => ({ step: s.id, kind: 'done' }));
  assert.equal(positionIn(route, log), 0);
  assert.equal(doneIn(route, log), 3);
  const k = homeKpis({ projects: [{ id: 'p1', pathway: 'publish', guide: { start: 'paper', log } }], library: [] });
  assert.equal(k.steps.n, `3/${route.length}`);
});

test('Home says the route share the project page shows when chapter work counts before a step is finished', async () => {
  const { pathwayById, routeFor } = await import('./pathways.js');
  const route = routeFor(pathwayById('publish'), 'paper');
  const projects = [{ id: 'p1', pathway: 'publish', guide: { start: 'paper', log: [] } }];
  const k = homeKpis({ projects, library: [], progress: { p1: { pct: 27, total: route.length } } });
  assert.equal(k.steps.n, `0/${route.length}`);
  assert.equal(k.steps.routePct, 27);
  assert.equal(k.steps.subEn, '27% of the route with chapter work · in 1 started project');
  // A kept number for another route length is stale and is not used.
  assert.equal(homeKpis({ projects, library: [], progress: { p1: { pct: 27, total: 99 } } }).steps.subEn, 'in 1 started project');
});
