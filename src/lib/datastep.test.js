// The data step on a new project, tested on its own (developer review, 17 Dec 2026):
// a data file that is saved in the app but linked to no project is offered by name
// instead of being passed over, and linking it puts it on the project for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachData, detachData, projectDataset, unlinkedDatasets } from './projectdata.js';
import { getStore, setStore } from './store.js';

const store = () => {
  globalThis.localStorage = globalThis.localStorage || {
    store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); }, removeItem(k) { delete this.store[k]; },
  };
};

const dataset = (id, name, projectId = null) => ({ id, name, projectId, records: [{ id: 'r1' }, { id: 'r2' }], fields: [{ name: 'age' }] });

test('a data file saved but linked to no project is found, and a linked one is not', () => {
  store();
  setStore('datasets', [dataset('d1', 'Malaz data'), dataset('d2', 'Other data', 'p2')]);
  setStore('projects', [{ id: 'p2', name: 'Other', dataId: 'd2' }]);
  assert.deepEqual(unlinkedDatasets(getStore('datasets', [])).map((d) => d.id), ['d1']);
  assert.deepEqual(unlinkedDatasets(null, null), []);
  assert.deepEqual(unlinkedDatasets({ a: 1 }, null), []);
});

test('linking that data file puts it on the project and moves the route to the steps with data', () => {
  store();
  setStore('datasets', [dataset('d1', 'Malaz data')]);
  setStore('projects', [{ id: 'p1', name: 'Zinc', pathway: 'enhance', guide: { start: 'draft', index: 0, log: [], help: [] } }]);
  const project = getStore('projects', [])[0];
  const out = attachData(project, getStore('datasets', [])[0]);
  assert.equal(out.moved, true);
  const after = getStore('projects', []).find((p) => p.id === 'p1');
  assert.equal(after.dataId, 'd1');
  assert.equal(after.guide.start, 'both');
  // The file is now the project's own, and no longer loose.
  assert.equal(projectDataset(after, getStore('datasets', [])).name, 'Malaz data');
  assert.deepEqual(unlinkedDatasets(getStore('datasets', [])), []);
  // Taking it off the project leaves the file in Data but unlinked again, never silently gone.
  detachData(after);
  const off = getStore('projects', []).find((p) => p.id === 'p1');
  assert.equal(off.dataId, null);
  assert.equal(unlinkedDatasets(getStore('datasets', [])).length, 1);
});
