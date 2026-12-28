import test from 'node:test';
import assert from 'node:assert/strict';
import { readGeneration, publishGeneration, detachProjectGeneration, GENERATION_BASE } from './cloudgeneration.js';
import { mergeById, deletedIds, sigOf, pieceId } from './syncmerge.js';

// An isolated Firestore transaction model: serialized commit, writes staged
// independently. A controlled interleaving simulates two windows/devices.
function memory(seed = {}) {
  const docs = new Map(Object.entries(seed));
  let queue = Promise.resolve();
  const io = {
    read: async id => docs.get(id) ?? null,
    write: async (id, value) => { docs.set(id, value); },
    remove: async id => { docs.delete(id); },
    transact(fn) {
      const run = queue.then(async () => {
        const changes = new Map();
        const result = await fn({
          get: async id => docs.get(id) ?? null,
          set: (id, value) => changes.set(id, value),
          delete: id => changes.set(id, null),
        });
        for (const [id, v] of changes) v == null ? docs.delete(id) : docs.set(id, v);
        return result;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
  return { docs, io };
}
test('two writers reserve different chunks, CAS conflict retries and preserves both projects', async () => {
  const { io, docs } = memory();
  const key = 'projects';
  const first = await publishGeneration(io, key, null, [{ id: 'a' }]);
  const shared = await readGeneration(io, key);
  let unblock, staged;
  const wait = new Promise(r => { unblock = r; });
  const began = new Promise(r => { staged = r; });
  const slow = { ...io, write: async (id,v) => { await io.write(id,v); staged(); await wait; } };
  const left = [...shared.value, { id: 'left', text: 'x'.repeat(310000) }];
  const right = [...shared.value, { id: 'right' }];
  const leftWrite = publishGeneration(slow,key,shared.meta,left);
  await began;
  const winner = await publishGeneration(io,key,shared.meta,right);
  unblock();
  assert.equal(await leftWrite, null);
  assert.equal((await readGeneration(io,key)).at,winner);
  const latest = await readGeneration(io,key);
  const merged = mergeById(left,latest.value,deletedIds(key,['a']),sigOf(shared.value));
  const final = await publishGeneration(io,key,latest.meta,merged);
  const result = await readGeneration(io,key);
  assert.equal(result.at,final);
  assert.deepEqual(result.value.map(x=>x.id).sort(),['a','left','right']);
  assert.equal(docs.get(key+'~backup').at,winner);
  assert.ok(docs.has(pieceId(key,winner,0)));
  assert.ok(!docs.has(pieceId(key,first,0)));
});
test('legacy chunks remain readable, modern damaged pointers do not fall back', async () => {
  const {io,docs}=memory({ p:{at:123,parts:1}, 'p~0':{data:'[{"id":"p"}]'} });
  const old=await readGeneration(io,'p');
  assert.deepEqual(old.value,[{id:'p'}]);
  const at=await publishGeneration(io,'p',old.meta,[{id:'new'}]);
  assert.ok(at>GENERATION_BASE);
  assert.ok(docs.has('p~0'));
  docs.delete(pieceId('p',at,0));
  await assert.rejects(readGeneration(io,'p'),{code:'unavailable'});
});
test('failed chunk upload leaves old pointer and backup intact',async()=>{
  const {io,docs}=memory();
  const first=await publishGeneration(io,'p',null,[{id:'old'}]);
  const old=await readGeneration(io,'p');
  const offline={...io,write:async()=>{throw Object.assign(new Error('offline'),{code:'unavailable'});}};
  await assert.rejects(publishGeneration(offline,'p',old.meta,[{id:'future'}]));
  assert.equal((await readGeneration(io,'p')).at,first);
  assert.ok(docs.has(pieceId('p',first,0)));
});
test('stale project list pointer never permits deletion, explicit confirmed pointer detaches safely',async()=>{
  const {io,docs}=memory();
  await publishGeneration(io,'projects',null,[]);
  const stale=await readGeneration(io,'projects');
  await publishGeneration(io,'manuscriptText:p',null,'keep');
  await publishGeneration(io,'projects',stale.meta,[{id:'p'}]);
  assert.equal(await detachProjectGeneration(io,'manuscriptText:p',stale.meta),false);
  assert.equal((await readGeneration(io,'manuscriptText:p')).value,'keep');
  const live=await readGeneration(io,'projects');
  await publishGeneration(io,'projects',live.meta,[]);
  const deleted=await readGeneration(io,'projects');
  assert.equal(await detachProjectGeneration(io,'manuscriptText:p',deleted.meta),true);
  assert.ok(!docs.has('manuscriptText:p'));
});
