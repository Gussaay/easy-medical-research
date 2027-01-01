import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACES, QUICK_JOBS, findTools, oldModuleTo, placeForPath, placesForStage, toolGroups, directoryGroup } from './modules.js';
import { PATHWAYS, STAGES } from './pathways.js';

const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');
const routes = ['/publishing', '/companion', ...[...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1])]; // Publishing uses a route list; the public companion is handled by AuthGate.
const hasRoute = (to) => {
  const path = to.split('?')[0];
  return routes.some((r) => r !== '*' && new RegExp(`^${r.replace(/:[^/]+/g, '[^/]+')}$`).test(path));
};
const all = PLACES.flatMap((p) => p.tools);

test('one function, one place, one name', () => {
  assert.equal(new Set(all.map((t) => t.to)).size, all.length, 'a function is listed in two places');
  assert.equal(new Set(all.map((t) => t.title)).size, all.length, 'two functions share a name');
});

test('every function opens a page that exists', () => {
  for (const t of all) assert.ok(hasRoute(t.to), `${t.title} opens ${t.to}`);
  for (const p of PATHWAYS) for (const s of p.steps || []) for (const t of s.tools || []) assert.ok(hasRoute(t.to), `step ${s.id} opens ${t.to}`);
});

test('a quick job is one of the listed functions, under the same name', () => {
  for (const q of QUICK_JOBS) assert.equal(all.find((t) => t.to === q.to)?.title, q.title);
});

test('every stage of a project has its tools', () => {
  for (const st of STAGES) assert.ok(placesForStage(st.id).some((p) => p.tools.length), st.id);
});

test('every place is found from its own links', () => {
  for (const p of PLACES) for (const t of p.tools) {
    const [path, search] = t.to.split('?');
    assert.ok(placeForPath(path, search ? `?${search}` : ''), t.to);
  }
});

test('an old module link still opens something', () => {
  for (const id of ['literature', 'proposal', 'data', 'writing', 'publishing', 'learn', 'unknown']) assert.ok(hasRoute(oldModuleTo(id)), id);
});

test('search finds a function by its name', () => {
  assert.ok(findTools('sample size', false).some((t) => t.to.startsWith('/sample-size')));
  assert.equal(findTools('zzzz', false).length, 0);
});

test('the tool directory follows the same six stage groups without duplicate tool targets', () => {
  const groups=toolGroups();
  assert.deepEqual(groups.slice(0,6).map(g=>g.id),STAGES.map(s=>s.id));
  const targets=groups.flatMap(g=>g.tools).map(t=>t.to);
  assert.equal(new Set(targets).size,targets.length);
  assert.deepEqual(targets.slice().sort(),all.map(t=>t.to).sort());
  assert.equal(directoryGroup('find').id,'literature');
  assert.equal(directoryGroup('library').id,'literature');
  assert.equal(directoryGroup('studies').id,'data');
  assert.equal(placeForPath('/figures','?tab=abstract&project=test').id,'publish');
});

test('a review and an individual-data project offer their own data workspace', () => {
  assert.deepEqual(placesForStage('data','review').map(p=>p.id),['studies']);
  assert.deepEqual(placesForStage('data','data').map(p=>p.id),['data']);
});

test('book companion is a standalone public learning destination and discoverable in search', () => {
  assert.equal(placeForPath('/companion').id, 'learn');
  assert.equal(findTools('book companion').filter(t=>t.to==='/companion').length, 1);
  assert.equal(placesForStage('write').flatMap(p=>p.tools).some(t=>t.to==='/companion'), false);
});
