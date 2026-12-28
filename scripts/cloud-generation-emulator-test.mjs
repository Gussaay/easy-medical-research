// Run only on an isolated local emulator (e.g. firebase emulators:exec
// --project demo-era-sync --only firestore "node scripts/cloud-generation-emulator-test.mjs").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ensureCloudProtocol, protocolIO } from '../src/lib/cloudprotocol.js';
import { readGeneration, readPreviousGeneration, publishGeneration, detachProjectGeneration } from '../src/lib/cloudgeneration.js';
import { mergeById, pieceId, unionGone } from '../src/lib/syncmerge.js';
const host = process.env.FIRESTORE_EMULATOR_HOST || '';
if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host)) throw Error('Refusing to run outside a local Firestore emulator');
const req = createRequire(import.meta.url);
const { initializeTestEnvironment, assertFails } = req('@firebase/rules-unit-testing');
const F = req('firebase/firestore');
const testEnv = await initializeTestEnvironment({
  projectId: 'demo-era',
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
  const legacyRef = id => F.doc(dbA, 'users', uid, 'store', id);
  // The legacy wire format can still be saved before this account upgrades.
  await F.setDoc(legacyRef('projects~0'), { data: '[{"id":"old"}]' });
  await F.setDoc(legacyRef('projects'), { at: 123, parts: 1 });
  const options = db => ({ F, db, uid, active: () => {}, timed: p => p, readMs: 10000, writeMs: 10000 });
  const oldOffline = testEnv.authenticatedContext(uid).firestore();
  await F.disableNetwork(oldOffline);
  const oldQueued = F.setDoc(F.doc(oldOffline, 'users', uid, 'store', 'projects'), { at: 999, parts: 1 });
  // Attach a rejection handler immediately; the local SDK has not sent it yet.
  const queuedOutcome = oldQueued.then(() => 'accepted', e => e.code);
  await Promise.all([ensureCloudProtocol(options(dbA)), ensureCloudProtocol(options(dbB))]);
  await F.enableNetwork(oldOffline);
  assert.equal(await queuedOutcome, 'permission-denied');
  const a = protocolIO(options(dbA)), b = protocolIO(options(dbB));
  // Old, queued writes and direct deletes are rejected after upgrade, even
  // before a v2 generation exists. Legacy reads remain possible.
  await assertFails(F.setDoc(legacyRef('projects'), { at: 124, parts: 1 }));
  await assertFails(F.setDoc(legacyRef('projects~0'), { data: '[]' }));
  await assertFails(F.setDoc(legacyRef('~gone'), { at: 1, data: '{}' }));
  await assertFails(F.deleteDoc(legacyRef('projects~0')));
  await assertFails(F.deleteDoc(F.doc(dbA, 'users', uid, 'syncProtocol', 'version')));
  await assertFails(F.setDoc(F.doc(dbA, 'users', uid, 'syncProtocol', 'version'), { version: 1 }));
  assert.equal((await F.getDocFromServer(legacyRef('projects'))).data().at, 123);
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
  const prior=await readPreviousGeneration(b,'projects');
  assert.equal(prior.at,winner);
  assert.deepEqual(prior.value.map(x=>x.id).sort(),['B','old']);
  assert.equal((await readGeneration(a,'projects')).at,final);
  assert.equal((await b.read('projects~backup')).at,winner);
  assert.ok(await b.read(pieceId('projects',winner,0)));
  const finalPiece = pieceId('projects', final, 0);
  // Reproduce the old client's generation+1 overwrite and its cleanup path.
  await assertFails(F.setDoc(legacyRef('projects'), { at: final+1, parts: 1 }));
  await assertFails(F.setDoc(legacyRef(finalPiece), { data: '[]' }));
  await assertFails(F.deleteDoc(legacyRef(finalPiece)));
  await assertFails(F.deleteDoc(legacyRef('projects~backup')));
  await assertFails(F.deleteDoc(legacyRef('projects')));
  assert.equal((await a.read('projects')).at, final);
  // An explicit v2 delete works, but its permit cannot be replayed separately.
  await a.write('delete-test', { data: '[]' });
  await a.remove('delete-test');
  await a.write('delete-test', { data: '["new"]' });
  await assertFails(F.deleteDoc(legacyRef('delete-test')));
  assert.ok(await a.read('delete-test'));
  // Local emulator rules still reject access from any other account.
  const other = testEnv.authenticatedContext('stranger').firestore();
  await assertFails(F.getDocFromServer(F.doc(other,'users',uid,'store','projects')));
  // A stale absence can't erase an existing per-project manuscript.
  await publishGeneration(a,'manuscriptText:A',null,'synthetic manuscript');
  assert.equal(await detachProjectGeneration(b,'manuscriptText:A',base.meta),false);
  assert.equal((await readGeneration(a,'manuscriptText:A')).value,'synthetic manuscript');
  const currentProjects = await readGeneration(a, 'projects');
  assert.equal(await detachProjectGeneration(a,'manuscriptText:A',currentProjects.meta),true);
  assert.equal((await readGeneration(a,'manuscriptText:A')).value,null);
  // A transaction joins concurrent delete notes instead of replacing them.
  const note = (io,id) => io.transact(async tx=>{
    const prev=await tx.get('~gone');
    const both=unionGone(prev?JSON.parse(prev.data):{},{projects:{[id]:Date.now()}});
    tx.set('~gone',{at:Date.now(),data:JSON.stringify(both)});
  });
  await Promise.all([note(a,'goneA'),note(b,'goneB')]);
  assert.deepEqual(Object.keys(JSON.parse((await a.read('~gone')).data).projects).sort(),['goneA','goneB']);
  assert.ok(final>winner);
  console.log('Firestore emulator: legacy store, permanent upgrade guard, legacy overwrites/deletes denied, permit replay denied, two-context CAS, previous generation, explicit and stale deletes, concurrent delete notes and account isolation verified.');
} finally { await testEnv.cleanup(); }
