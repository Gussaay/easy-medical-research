import test from 'node:test';
import assert from 'node:assert/strict';
import { explicitScope, projectToolUrl, resolveScope } from './projectscope.js';
import { attachData } from './projectdata.js';
import { getStore, setStore } from './store.js';
const projects = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
const choose = opts => resolveScope({ pathname: '/thesis', projects, picked: 'A', active: 'A', origin: 'A', first: true, ...opts });
test('a copied URL is authoritative over pick, active and origin', () => {
  assert.equal(choose({ search: '?project=B' }).project.id, 'B');
  assert.equal(choose({ pathname: '/project/B', search: '?project=A' }).project.id, 'B');
  assert.equal(choose({ search: '?project=B', picked: '' }).project.id, 'B');
});
test('a missing explicit project never opens a fallback project', () => {
  for (const search of ['?project=gone','?project=']) {
    const selected = choose({search});
    assert.equal(selected.project,null);
    assert.equal(selected.missing,true);
  }
});
test('standalone and stale selection do not inherit another project', () => {
  assert.equal(choose({search:'?text=1'}).project,null);
  assert.equal(choose({picked:''}).project,null);
  assert.equal(choose({picked:'deleted'}).project,null);
  assert.equal(choose({picked:null, origin:'gone'}).project,null);
  assert.equal(choose({picked:null, origin:null, active:'gone'}).project,null);
});
test('deliberate project and legacy origin remain functional', () => {
  assert.equal(choose({picked:'B'}).project.id,'B');
  assert.equal(choose({picked:null, origin:'B'}).project.id,'B');
  assert.equal(choose({picked:null, origin:null, active:'B'}).project.id,'B');
  assert.equal(choose({picked:null, origin:null, active:null}).project.id,'A');
  assert.equal(explicitScope('/project/new','?path=develop'),null);
  assert.equal(projectToolUrl('/proposal?step=gap','B'),'/proposal?step=gap&project=B');
});
test('reject cross-project or deleted-project dataset attachment without modifying either project', () => {
  const map = new Map();
  globalThis.localStorage = {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
  const saved = [{id:'A',name:'A',dataId:'d1'},{id:'B',name:'B'}];
  const data = [{id:'d1',projectId:'A'}];
  setStore('projects',saved); setStore('datasets',data);
  assert.throws(()=>attachData(saved[1],data[0]),/another project/);
  assert.throws(()=>attachData({id:'gone'}, {id:'d2'}),/no longer available/);
  assert.deepEqual(getStore('projects',[]),saved); assert.deepEqual(getStore('datasets',[]),data);
});
