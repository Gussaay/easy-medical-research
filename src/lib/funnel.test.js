import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropOff, dropOffCsv, funnelSummary, worstStep } from './funnel.js';
import { pathwayById, routeFor } from './pathways.js';

const NOW = Date.UTC(2026, 11, 12);
const DAY = 864e5;
const route = routeFor(pathwayById('enhance'), 'draft');
const ids = route.map((s) => s.id);

const project = (id, done, updated, extra = {}) => ({
  id, name: 'Secret title', pathway: 'enhance', createdAt: 1, updated,
  guide: { start: 'draft', index: done, log: ids.slice(0, done).map((step, i) => ({ step, kind: i === 1 ? 'skip' : 'done' })) },
  manuscript: { analysis: { text: 'secret' } }, ...extra,
});

test('the draft route has the eleven steps', () => {
  assert.equal(route.length, 11);
  assert.equal(ids[0], 'references');
  assert.equal(ids[1], 'claims');
});

test('the record keeps only the shape, never titles or text', () => {
  const rec = funnelSummary([project('a', 2, NOW)]);
  assert.deepEqual(Object.keys(rec.a).sort(), ['c', 'log', 'p', 's', 'u']);
  assert.deepEqual(rec.a.log, ['references:done', 'claims:skip']);
  assert.ok(!JSON.stringify(rec).includes('Secret'));
  assert.ok(!JSON.stringify(rec).includes('secret'));
});

test('adds up where projects are and where they stopped', () => {
  const records = [
    { uid: 'u1', projects: funnelSummary([project('a', 0, NOW), project('b', 2, NOW - 30 * DAY)]) },
    { uid: 'u2', projects: funnelSummary([project('c', 2, NOW), project('d', 11, NOW), { id: 'e', pathway: 'enhance', guide: { start: null, log: [] }, updated: NOW - 9 * DAY }]) },
  ];
  const r = dropOff(records, NOW);
  assert.equal(r.accounts, 2);
  assert.equal(r.projects, 5);
  assert.equal(r.noStart, 1);
  assert.equal(r.noStartStalled, 1);
  assert.equal(r.finished, 1);
  const draft = r.routes.find((x) => x.key === 'enhance:draft');
  assert.equal(draft.total, 4);
  assert.equal(draft.steps[0].reached, 4);
  assert.equal(draft.steps[0].here, 1);
  assert.equal(draft.steps[1].skipped, 3);
  assert.equal(draft.steps[2].reached, 3);
  assert.equal(draft.steps[2].here, 1);
  assert.equal(draft.steps[2].stalled, 1);
  assert.equal(draft.steps[3].reached, 1);
  assert.equal(draft.finished, 1);
  const worst = worstStep(draft);
  assert.equal(worst.index, 2);
  assert.equal(worst.lost, 2);
  assert.match(dropOffCsv(r), /Back each claim/);
});
