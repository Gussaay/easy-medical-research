// The wiring between a reading and the account (developer review, 17 Dec 2026):
// a reading is kept in the person's account under its project, so a second
// device sees the same reading, and the device keeps a copy only as a cache.
import test from 'node:test';
import assert from 'node:assert/strict';

// A small store in memory, so the modules under test run as they do in the app.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
Object.defineProperty(globalThis.localStorage, 'keys', { enumerable: false, value: () => [...mem.keys()] });

const { getStore, setStore } = await import('./store.js');
const steady = await import('./steady.js');
const { readingStoreKey } = await import('./shared.js');

const PLAN = { provider: 'gemini', model: 'gemini-3.5-flash', temperature: 0, seed: 20261217 };
const AT = Date.parse('2026-12-17T09:30:00Z');

test('a reading is kept in the account value of its project, with the model and the date', async () => {
  const key = steady.readingKey('Chapter one text', { version: 2, round: 0, plan: PLAN });
  await steady.keepAnswer(key, '{"summary":"six sections"}', { projectId: 'p1', provider: 'gemini', model: 'gemini-3.5-flash', at: AT, paper: 'paper-1' });
  const account = getStore(readingStoreKey('p1'), {});
  assert.equal(account[key].text, '{"summary":"six sections"}');
  assert.equal(account[key].model, 'gemini-3.5-flash');
  assert.equal(account[key].at, AT);
  assert.equal(account[key].paper, 'paper-1');
});

test('a device that pulls the account sees that reading, and it is marked a replay', async () => {
  const key = steady.readingKey('Chapter one text', { version: 2, round: 0, plan: PLAN });
  const hit = await steady.keptAnswer(key, { projectId: 'p1' });
  assert.ok(hit);
  assert.equal(hit.text, '{"summary":"six sections"}');
  assert.equal(hit.replay, true);
  assert.equal(hit.from, 'account');
  assert.equal(hit.model, 'gemini-3.5-flash');
});

test('the account copy wins over the copy this device cached', async () => {
  const key = steady.readingKey('Chapter one text', { version: 2, round: 0, plan: PLAN });
  const account = getStore(readingStoreKey('p1'), {});
  // Another device read the same chapter again after "Read it again" and saved that.
  setStore(readingStoreKey('p1'), { [key]: { ...account[key], text: '{"summary":"from the other device"}', at: AT + 60_000 } });
  const hit = await steady.keptAnswer(key, { projectId: 'p1' });
  assert.equal(hit.text, '{"summary":"from the other device"}');
  assert.equal(hit.from, 'account');
});

test('a reading found only on this device goes up to the account, so the next device sees it', async () => {
  const key = steady.readingKey('Chapter two text', { version: 2, round: 0, plan: PLAN });
  await steady.keepAnswer(key, '{"summary":"device only"}', { projectId: 'p2', provider: 'gemini', model: 'gemini-3.5-flash', at: AT });
  setStore(readingStoreKey('p2'), {}); // the account has nothing for this project yet
  const hit = await steady.keptAnswer(key, { projectId: 'p2' });
  assert.equal(hit.from, 'device');
  assert.equal(hit.replay, true);
  assert.equal(getStore(readingStoreKey('p2'), {})[key].text, '{"summary":"device only"}');
});

test('a different model is a different reading: it never reuses another model\'s answer', () => {
  const a = steady.readingKey('same chapter', { version: 2, round: 0, plan: PLAN });
  const b = steady.readingKey('same chapter', { version: 2, round: 0, plan: { ...PLAN, model: 'gemini-3.5-flash-lite' } });
  const again = steady.readingKey('same chapter', { version: 2, round: 1, plan: PLAN });
  assert.notEqual(a, b);
  assert.notEqual(a, again);
  assert.equal(a, steady.readingKey('same chapter', { version: 2, round: 0, plan: { ...PLAN } }));
});

test('an answer that is not a reading stays on the device and does not go to the account', async () => {
  const before = JSON.stringify(getStore(readingStoreKey('p3'), {}));
  await steady.keepAnswer('ai:abc123', 'some answer', { projectId: 'p3', provider: 'gemini', model: 'gemini-3.5-flash' });
  assert.equal(JSON.stringify(getStore(readingStoreKey('p3'), {})), before);
});

test('forgetting a project\'s readings empties its account value', async () => {
  const key = steady.readingKey('Chapter one text', { version: 2, round: 0, plan: PLAN });
  assert.ok(Object.keys(getStore(readingStoreKey('p1'), {})).length);
  await steady.forgetReadings('p1');
  assert.deepEqual(getStore(readingStoreKey('p1'), {}), {});
  assert.equal(await steady.keptAnswer(key, { projectId: 'p1' }), null);
});
