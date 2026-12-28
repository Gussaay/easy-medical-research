// Two windows of one browser, and a list the account or a page saved short (developer report, 25 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deletedIds, lostIds, mergeById, sigOf } from './syncmerge.js';

const disk = new Map();
globalThis.localStorage = { getItem: (k) => (disk.has(k) ? disk.get(k) : null), setItem: (k, v) => { disk.set(k, String(v)); }, removeItem: (k) => { disk.delete(k); } };
const open = async (n) => { const s = await import(`./store.js?window=${n}`); s.shareAcrossWindows((k) => ['projects', 'manuscripts', 'syncState'].includes(k)); return s; };
const ids = (s, key = 'projects') => s.getStore(key, []).map((x) => x.id).sort().join();

test('a second window that makes a project keeps the one the first window just made', async () => {
  disk.set('era:projects', JSON.stringify([{ id: 'old', updated: 1 }]));
  const a = await open('a1'); const b = await open('b1');
  ids(a); const stale = b.getStore('projects', []);
  a.setStore('projects', [{ id: 'A', updated: 2 }, ...a.getStore('projects', [])]);
  b.setStore('projects', [{ id: 'B', updated: 3 }, ...stale]);
  assert.equal(ids(b), 'A,B,old');
  assert.equal(ids(a), 'A,B,old');
  assert.equal(ids(await open('c1')), 'A,B,old');
});

test('papers and the sync notes of both windows are kept too', async () => {
  const a = await open('a2'); const b = await open('b2');
  a.setStore('manuscripts', [{ id: 'm0' }]); a.setStore('syncState', { projects: { base: 1 } });
  const old = b.getStore('manuscripts', []); const st = b.getStore('syncState', {});
  a.setStore('manuscripts', [{ id: 'm0' }, { id: 'm1' }]); a.setStore('syncState', { projects: { base: 2 } });
  b.setStore('manuscripts', [...old, { id: 'm2' }]); b.setStore('syncState', { ...st, library: { base: 9 } });
  assert.equal(ids(a, 'manuscripts'), 'm0,m1,m2');
  assert.deepEqual(a.getStore('syncState', {}), { projects: { base: 2 }, library: { base: 9 } });
});

test('only a delete by the person takes a project out', async () => {
  const s = await open('a3');
  s.setStore('projects', [{ id: 'p' }, { id: 'q' }], { fromCloud: true });
  s.setStore('projects', [{ id: 'q' }]);
  assert.match(ids(s), /p,q/);
  s.setStore('projects', s.getStore('projects', []).filter((x) => x.id !== 'p'), { removed: 'p' });
  assert.doesNotMatch(ids(s), /p/);
});

test('a project missing from one side with no delete noted is kept, a noted delete is not', () => {
  const list = [{ id: 'p', updated: 1 }, { id: 'q', updated: 1 }];
  const m = (local, cloud, gone) => mergeById(local, cloud, deletedIds('projects', ['p', 'q'], gone), sigOf(list)).map((x) => x.id).sort().join();
  assert.equal(m([list[1]], list, {}), 'p,q');
  assert.equal(m(list, [list[1]], {}), 'p,q');
  assert.equal(m([list[1]], list, { p: 5 }), 'q');
  assert.deepEqual(lostIds('projects', ['p', 'q'], [list[1]], {}), ['p']);
  assert.deepEqual(lostIds('projects', ['p', 'q'], [list[1]], { p: 5 }), []);
  assert.deepEqual(lostIds('library', ['p'], [], {}), ['p']);
});
