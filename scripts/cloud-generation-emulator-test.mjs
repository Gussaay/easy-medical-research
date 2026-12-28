// Run only on an isolated local emulator (e.g. firebase emulators:exec
// --project demo-era-sync --only firestore "node scripts/cloud-generation-emulator-test.mjs").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readGeneration, publishGeneration, detachProjectGeneration } from '../src/lib/cloudgeneration.js';
import { mergeById, pieceId, unionGone } from '../src/lib/syncmerge.js';
const host = process.env.FIRESTORE_EMULATOR_HOST || '';
if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host)) throw Error('Refusing to run outside a local Firestore emulator');
const req = createRequire(import.meta.url);
const { initializeTestEnvironment, assertFails } = req('@firebase/rules-unit-testing');
const F = req('firebase/firestore');
const testEnv = await initializeTestEnvironment({
  projectId: 'demo-era-sync',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
});
const uid = 'sync-test-' + Date.now();
try {
  await testEnv.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await F.setDoc(F.doc(db, 'users', uid), { role: 'user', status: 'active' });
  });
  const dbA = testEnv.authenticatedContext(uid).firestore();
  const dbB = testEnv.authenticatedContext(uid).firestore();
  function adapter(db) {
    const ref = id => F.doc(db, 'users', uid, 'store', id);
    const data = s => s.exists() ? s.data() : null;
    return {
      read: async id => data(await F.getDocFromServer(ref(id))),
      write: (id, value) => F.setDoc(ref(id), value),
      remove: id => F.deleteDoc(ref(id)),
      transact: fn => F.runTransaction(db, t => fn({
        get: async id => data(await t.get(ref(id))),
        set: (id, value) => t.set(ref(id), value),
        delete: id => t.delete(ref(id)),
      })),
    };
  }
  const a = adapter(dbA), b = adapter(dbB);
  // Existing legacy storage is readable with unchanged security rules.
  await a.write('projects', { at: 123, parts: 1 });
  await a.write('projects~0', { data: '[{"id":"old"}]' });
  const base = await readGeneration(a, 'projects');
  assert.deepEqual(base.value, [{ id: 'old' }]);
  let release, started;
  const barrier = new Promise(r => { release = r; });
  const staging = new Promise(r => { started = r; });
  const slow = { ...a, write: async (id,v) => { await a.write(id,v); started(); await barrier; } };
  const mine = [...base.value, { id: 'A', text: 'x'.repeat(320000) }];
  const theirs = [...base.value, { id: 'B' }];
  const pending = publishGeneration(slow, 'projects', base.meta, mine);
  await staging;
  const winner = await publishGeneration(b, 'projects', base.meta, theirs);
  release();
  assert.equal(await pending, null);
  const current = await readGeneration(a, 'projects');
  assert.equal(current.at, winner);
  const final = await publishGeneration(a, 'projects', current.meta, mergeById(mine,current.value));
  assert.deepEqual((await readGeneration(b,'projects')).value.map(x=>x.id).sort(), ['A','B','old']);
  assert.equal((await b.read('projects~backup')).at,winner);
  assert.ok(await b.read(pieceId('projects',winner,0)));
  // Local emulator rules still reject access from any other account.
  const other = testEnv.authenticatedContext('stranger').firestore();
  await assertFails(F.getDocFromServer(F.doc(other,'users',uid,'store','projects')));
  // A stale absence can't erase an existing per-project manuscript.
  await publishGeneration(a,'manuscriptText:A',null,'synthetic manuscript');
  assert.equal(await detachProjectGeneration(b,'manuscriptText:A',base.meta),false);
  assert.equal((await readGeneration(a,'manuscriptText:A')).value,'synthetic manuscript');
  // A transaction joins concurrent delete notes instead of replacing them.
  const note = (io,id) => io.transact(async tx=>{
    const prev=await tx.get('~gone');
    const both=unionGone(prev?JSON.parse(prev.data):{},{projects:{[id]:Date.now()}});
    tx.set('~gone',{at:Date.now(),data:JSON.stringify(both)});
  });
  await Promise.all([note(a,'goneA'),note(b,'goneB')]);
  assert.deepEqual(Object.keys(JSON.parse((await a.read('~gone')).data).projects).sort(),['goneA','goneB']);
  assert.ok(final>winner);
  console.log('Firestore emulator: legacy store, two-context CAS, previous generation, stale delete, concurrent delete notes and account isolation verified.');
} finally { await testEnv.cleanup(); }
