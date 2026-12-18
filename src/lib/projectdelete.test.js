import test from 'node:test';
import assert from 'node:assert/strict';
import { leftoverKeys, libraryAfterDelete, ownedByProject, papersOf, projectsToDrop, storesAfterDelete } from './projectdelete.js';

const lib = [
  { id: 'a', projectId: 'p1' },
  { id: 'b', projectId: 'p1' },
  { id: 'c', projectId: 'p2' },
  { id: 'd', projectId: null },
];

test('deleting a project with its papers removes only that project\'s papers (owner retest, 2026-12-16)', () => {
  const out = libraryAfterDelete(lib, 'p1', true);
  assert.deepEqual(out.map((p) => p.id), ['c', 'd']);
  assert.equal(papersOf(lib, 'p1').length, 2);
  assert.equal(papersOf(lib, null).length, 0);
});

test('deleting a project and keeping its papers leaves them unfiled', () => {
  const out = libraryAfterDelete(lib, 'p1', false);
  assert.equal(out.length, 4);
  assert.deepEqual(out.filter((p) => !p.projectId).map((p) => p.id), ['a', 'b', 'd']);
  assert.equal(out.find((p) => p.id === 'c').projectId, 'p2');
});

test('no project id changes nothing', () => {
  assert.equal(libraryAfterDelete(lib, null, true).length, 4);
});

test('a deleted project\'s paper is removed once, wherever it was deleted', () => {
  // Deleted here (p1) and on another device (p2); p3 was deleted but saved again; p4 is done already.
  const ids = projectsToDrop({ dropped: ['p1'], gone: { p2: 1, p3: 1, p4: 1 }, live: ['p3', 'p9'], done: { p4: 5 } });
  assert.deepEqual(ids.sort(), ['p1', 'p2']);
  assert.deepEqual(projectsToDrop(), []);
});

test('per-project keys left for projects that no longer exist', () => {
  const keys = ['manuscriptText:p1', 'manuscriptText:p9', 'inserted:p1', 'library', 'projects'];
  assert.deepEqual(leftoverKeys(keys, ['p9'], ['manuscriptText:', 'inserted:']), ['manuscriptText:p1', 'inserted:p1']);
});

// ---- deleting a project clears what it owns, and only that (owner, 18 Dec 2026) ----

const stores = {
  projects: [{ id: 'p1', name: 'Thesis', dataId: 'd1' }, { id: 'p2', name: 'Other', dataId: 'd2' }],
  library: [{ id: 'a', projectId: 'p1' }, { id: 'b', projectId: 'p2' }, { id: 'c', projectId: null }],
  manuscripts: [{ id: 'p1', versions: 4 }, { id: 'p2' }],
  datasets: [{ id: 'd1', name: 'Malaz data', projectId: 'p1', records: [{}, {}] }, { id: 'd2', projectId: 'p2' }],
  toolWork: [{ id: 'w1', projectId: 'p1' }, { id: 'w2', projectId: 'p2' }, { id: 'w3', projectId: null }],
  submissionCopies: [{ id: 's1', projectId: 'p1' }, { id: 's2', projectId: 'p2' }],
  proposals: [{ id: 'q1', panelProjectId: 'p1' }, { id: 'q2', panelProjectId: 'p2' }],
  pipelines: [{ id: 'l1', projectId: 'p1' }, { id: 'l2', projectId: 'p2' }],
  reading: [{ id: 'ref:p1:3' }, { id: 'ref:p2:3' }, { id: 'free-1' }],
};

test('what a project owns is counted for the confirmation, and named', () => {
  const c = ownedByProject({ ...stores, project: stores.projects[0] }, 'p1');
  assert.equal(c.papers, 1);
  assert.equal(c.paper, true);
  assert.equal(c.dataset.name, 'Malaz data');
  assert.equal(c.toolWork, 1);
  assert.equal(c.copies, 1);
  assert.equal(c.proposals, 1);
  assert.equal(c.pipelines, 1);
  assert.equal(c.reading, 1);
});

test('deleting a project removes its own records and leaves every other project whole', () => {
  const next = storesAfterDelete({ ...stores, project: stores.projects[0] }, 'p1', { withPapers: true });
  assert.deepEqual(next.projects.map((p) => p.id), ['p2']);
  assert.deepEqual(next.manuscripts.map((m) => m.id), ['p2']);
  assert.deepEqual(next.datasets.map((d) => d.id), ['d2']);
  assert.deepEqual(next.toolWork.map((x) => x.id), ['w2', 'w3']);
  assert.deepEqual(next.submissionCopies.map((x) => x.id), ['s2']);
  assert.deepEqual(next.proposals.map((x) => x.id), ['q2']);
  assert.deepEqual(next.pipelines.map((x) => x.id), ['l2']);
  assert.deepEqual(next.reading.map((x) => x.id), ['ref:p2:3', 'free-1']);
  assert.deepEqual(next.library.map((p) => p.id), ['b', 'c']);
});

test('its data file goes even when the link is only on the project (dataId)', () => {
  const s = { ...stores, project: stores.projects[0], datasets: [{ id: 'd1', name: 'Malaz data' }, { id: 'd2', projectId: 'p2' }] };
  const next = storesAfterDelete(s, 'p1');
  assert.deepEqual(next.datasets.map((d) => d.id), ['d2']);
});

test('keeping the papers leaves them unfiled, and only the stores that change are returned', () => {
  const s = { ...stores, project: stores.projects[0], pipelines: [], proposals: [] };
  const next = storesAfterDelete(s, 'p1', { withPapers: false });
  assert.deepEqual(next.library.filter((p) => !p.projectId).map((p) => p.id), ['a', 'c']);
  assert.equal('pipelines' in next, false);
  assert.equal('proposals' in next, false);
});

test('a project that is not there changes nothing', () => {
  assert.deepEqual(storesAfterDelete({ ...stores, project: null }, 'nope'), {});
  assert.deepEqual(storesAfterDelete({ ...stores, project: stores.projects[0] }, null), {});
});
