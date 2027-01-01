// Firestore rules tests. Run with the Firebase emulator (needs Java):
//   npm i --no-save firebase-tools @firebase/rules-unit-testing
//   npx firebase emulators:exec --only firestore --project demo-era "node --test tests/firestore.rules.test.mjs"
// (run from the repo root; the emulator port is 8089, set in the test below).
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, getDocs, collection, deleteDoc, query, where, orderBy, limit, getCountFromServer, serverTimestamp, deleteField } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-era', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8089 } });
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'users/admin1'), { email: 'a@x.org', name: 'Ad', role: 'admin', status: 'active' });
    await setDoc(doc(db, 'users/admin2'), { email: 'b@x.org', name: 'Ad2', role: 'admin', status: 'active' });
    await setDoc(doc(db, 'users/super1'), { email: 's@x.org', name: 'Su', role: 'super_user', status: 'active' });
    await setDoc(doc(db, 'users/u2'), { email: 'u2@x.org', name: 'U2', role: 'user', status: 'active' });
    await setDoc(doc(db, 'users/blocked'), { email: 'k@x.org', name: 'K', role: 'user', status: 'blocked' });
    await setDoc(doc(db, 'users/u2/private/keys'), { geminiKey: 'secret', at: 1 });
  });
});
after(async () => { await env.cleanup(); });

const as = (uid, email) => env.authenticatedContext(uid, { email: email || `${uid}@x.org` }).firestore();
const profile = (extra = {}) => ({ email: 'u1@x.org', name: 'U1', role: 'user', status: 'active', usage: { aiCalls: 0 }, ...extra });

test('a new profile starts as a researcher', async () => {
  await assertFails(setDoc(doc(as('u1'), 'users/u1'), profile({ role: 'admin' })));
  await assertFails(setDoc(doc(as('u1'), 'users/u1'), profile({ email: 'other@x.org' })));
  await assertFails(setDoc(doc(as('u1'), 'users/u9'), profile()));
  await assertSucceeds(setDoc(doc(as('u1'), 'users/u1'), profile()));
});

test('people see only themselves and cannot promote themselves', async () => {
  await assertSucceeds(getDoc(doc(as('u1'), 'users/u1')));
  await assertFails(getDoc(doc(as('u1'), 'users/u2')));
  await assertFails(getDocs(collection(as('u1'), 'users')));
  await assertFails(updateDoc(doc(as('u1'), 'users/u1'), { role: 'super_user' }));
  await assertFails(updateDoc(doc(as('blocked'), 'users/blocked'), { status: 'active' }));
  await assertSucceeds(updateDoc(doc(as('u1'), 'users/u1'), { name: 'New', 'usage.aiCalls': 3 }));
});

test('admins manage researchers but not admins', async () => {
  const db = as('admin1', 'a@x.org');
  await assertSucceeds(getDocs(collection(db, 'users')));
  await assertSucceeds(updateDoc(doc(db, 'users/u2'), { role: 'supervisor' }));
  await assertSucceeds(updateDoc(doc(db, 'users/u2'), { status: 'blocked' }));
  await assertSucceeds(updateDoc(doc(db, 'users/u2'), { status: 'active', role: 'user' }));
  await assertFails(updateDoc(doc(db, 'users/u2'), { role: 'admin' }));
  await assertFails(updateDoc(doc(db, 'users/u2'), { name: 'Renamed' }));
  await assertFails(updateDoc(doc(db, 'users/admin2'), { status: 'blocked' }));
  await assertFails(updateDoc(doc(db, 'users/admin1'), { role: 'super_user' }));
  await assertFails(deleteDoc(doc(db, 'users/u2')));
});

test('super users can make admins and edit config', async () => {
  const db = as('super1', 's@x.org');
  await assertSucceeds(updateDoc(doc(db, 'users/u2'), { role: 'admin' }));
  await assertSucceeds(updateDoc(doc(db, 'users/u2'), { role: 'user' }));
  await assertSucceeds(setDoc(doc(db, 'config/permissions'), { roles: {} }));
  await assertFails(setDoc(doc(as('admin1', 'a@x.org'), 'config/permissions'), { roles: {} }));
  await assertSucceeds(getDoc(doc(as('u1'), 'config/permissions')));
});

test('only a super user sets one person\'s own permissions', async () => {
  await assertFails(updateDoc(doc(as('u2'), 'users/u2'), { permissions: { supervise: true } }));
  await assertFails(updateDoc(doc(as('admin1', 'a@x.org'), 'users/u2'), { permissions: { supervise: true } }));
  await assertFails(updateDoc(doc(as('super1', 's@x.org'), 'users/u2'), { permissions: { viewAdmin: true } }));
  await assertSucceeds(updateDoc(doc(as('super1', 's@x.org'), 'users/u2'), { permissions: { supervise: true, useAi: false } }));
  await assertSucceeds(updateDoc(doc(as('u2'), 'users/u2'), { platform: 'android', appVersion: '1.0.4 (12)' }));
  await assertFails(setDoc(doc(as('u3'), 'users/u3'), profile({ email: 'u3@x.org', permissions: { useAi: true } })));
});

test('keys and data are private to their owner', async () => {
  await assertFails(getDoc(doc(as('admin1', 'a@x.org'), 'users/u2/private/keys')));
  await assertFails(getDoc(doc(as('super1', 's@x.org'), 'users/u2/private/keys')));
  await assertFails(getDoc(doc(as('u1'), 'users/zz-safety-check/private/keys')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/u2')));
  await assertSucceeds(getDoc(doc(as('u2'), 'users/u2/private/keys')));
  await assertSucceeds(setDoc(doc(as('u1'), 'users/u1/private/keys'), { geminiKey: 'g', groqKey: '', groqModel: '', aiProvider: '', at: 2 }));
  await assertFails(setDoc(doc(as('u1'), 'users/u1/private/keys'), { geminiKey: 'g', evil: true }));
  await assertFails(setDoc(doc(as('blocked', 'k@x.org'), 'users/blocked/private/keys'), { geminiKey: 'g', at: 1 }));
  await assertSucceeds(setDoc(doc(as('u1'), 'users/u1/store/projects~0'), { data: 'x'.repeat(1000) }));
  await assertSucceeds(setDoc(doc(as('u1'), 'users/u1/store/projects'), { at: 5, parts: 1 }));
  await assertFails(setDoc(doc(as('u1'), 'users/u1/store/projects~1'), { data: 'x'.repeat(300001) }));
  await assertFails(getDoc(doc(as('admin1', 'a@x.org'), 'users/u1/store/projects')));
  await assertFails(setDoc(doc(as('u1'), 'other/x'), { a: 1 }));
});

test('drop-off records: own to write, admins to read', async () => {
  const rec = { projects: { p1: { p: 'enhance', s: 'draft', log: ['references:done'], c: 1, u: 2 } }, at: 3 };
  await assertSucceeds(setDoc(doc(as('u2'), 'funnel/u2'), rec));
  await assertFails(setDoc(doc(as('u2'), 'funnel/u1'), rec));
  await assertFails(setDoc(doc(as('u2'), 'funnel/u2'), { ...rec, title: 'x' }));
  await assertFails(setDoc(doc(as('blocked', 'k@x.org'), 'funnel/blocked'), rec));
  await assertSucceeds(getDoc(doc(as('admin1', 'a@x.org'), 'funnel/u2')));
  await assertSucceeds(getDocs(collection(as('super1', 's@x.org'), 'funnel')));
  await assertFails(getDoc(doc(as('u1'), 'funnel/u2')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'funnel/u2')));
});

test('limits config: everyone signed in reads it, only the super user sets it', async () => {
  await assertSucceeds(setDoc(doc(as('super1', 's@x.org'), 'config/limits'), { mode: 'preview', free: { refChecks: 3 } }));
  await assertFails(setDoc(doc(as('admin1', 'a@x.org'), 'config/limits'), { mode: 'on', free: {} }));
  await assertFails(setDoc(doc(as('u2'), 'config/limits'), { mode: 'off', free: {} }));
  await assertSucceeds(getDoc(doc(as('u2'), 'config/limits')));
});

test('error reports: people send their own, only the super user reads or deletes them', async () => {
  await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users/rep1'), { email: 'r@x.org', name: 'R', role: 'user', status: 'active' }); });
  const r = { at: 1, tool: '/verify', version: '1.0.69', build: 69, message: 'Failed to fetch', kind: 'error', uid: 'rep1' };
  await assertSucceeds(setDoc(doc(as('rep1'), 'bugReports/r1'), r));
  await assertFails(setDoc(doc(as('rep1'), 'bugReports/r2'), { ...r, uid: 'u9' }));
  await assertFails(setDoc(doc(as('rep1'), 'bugReports/r3'), { ...r, text: 'the thesis' }));
  await assertFails(setDoc(doc(as('blocked'), 'bugReports/r4'), { ...r, uid: 'blocked' }));
  await assertFails(getDoc(doc(as('rep1'), 'bugReports/r1')));
  await assertFails(getDoc(doc(as('admin1'), 'bugReports/r1')));
  await assertSucceeds(getDoc(doc(as('super1', 's@x.org'), 'bugReports/r1')));
  await assertFails(updateDoc(doc(as('super1', 's@x.org'), 'bugReports/r1'), { kind: 'notice' }));
  await assertSucceeds(deleteDoc(doc(as('super1', 's@x.org'), 'bugReports/r1')));
});

test('service requests: people send and see their own, managers answer them', async () => {
  const ask = (extra = {}) => ({ uid: 'u2', email: 'u2@x.org', name: 'U2', service: 'proposal', answers: { topic: 'T' }, by: 'whatsapp', phone: '+249912345678', deadline: '', note: '', status: 'new', reply: '', at: 1, updatedAt: 1, ...extra });
  const mine = as('u2');
  await assertSucceeds(setDoc(doc(mine, 'serviceRequests/r1'), ask()));
  await assertFails(setDoc(doc(mine, 'serviceRequests/r2'), ask({ uid: 'u1' })));
  await assertFails(setDoc(doc(mine, 'serviceRequests/r2'), ask({ email: 'other@x.org' })));
  await assertFails(setDoc(doc(mine, 'serviceRequests/r2'), ask({ status: 'done' })));
  await assertFails(setDoc(doc(mine, 'serviceRequests/r2'), ask({ service: 'other' })));
  await assertFails(setDoc(doc(as('blocked', 'k@x.org'), 'serviceRequests/r2'), ask({ uid: 'blocked', email: 'k@x.org' })));
  await assertSucceeds(getDocs(query(collection(mine, 'serviceRequests'), where('uid', '==', 'u2'), limit(50))));
  await assertFails(getDocs(collection(mine, 'serviceRequests')));
  await assertFails(getDoc(doc(as('u1'), 'serviceRequests/r1')));
  await assertFails(updateDoc(doc(mine, 'serviceRequests/r1'), { reply: 'x', updatedAt: 2 }));
  await assertFails(updateDoc(doc(as('u1'), 'serviceRequests/r1'), { status: 'cancelled', updatedAt: 2 }));
  const admin = as('admin1', 'a@x.org');
  await assertSucceeds(getDocs(query(collection(admin, 'serviceRequests'), orderBy('at', 'desc'), limit(200))));
  await assertSucceeds(getCountFromServer(query(collection(admin, 'serviceRequests'), where('status', '==', 'new'))));
  await assertFails(updateDoc(doc(admin, 'serviceRequests/r1'), { note: 'changed', updatedAt: 2 }));
  await assertSucceeds(updateDoc(doc(admin, 'serviceRequests/r1'), { status: 'talking', reply: 'Hello', updatedAt: 2 }));
  await assertSucceeds(updateDoc(doc(mine, 'serviceRequests/r1'), { status: 'cancelled', updatedAt: 3 }));
  await assertSucceeds(updateDoc(doc(admin, 'serviceRequests/r1'), { status: 'working', updatedAt: 4 }));
  await assertFails(updateDoc(doc(mine, 'serviceRequests/r1'), { status: 'cancelled', updatedAt: 5 }));
});

test('KDP pause denies ordinary learners all full book and matching course reads; admin preview and personal progress are retained', async () => {
  const batch='kdp-pause-test';
  const catalog='bookCourseCatalog/easy-paediatric-research-v1';
  const root='bookCourseBatches/'+batch;
  const children=['lessons/lesson-1','exercises/exercise-1','bookIndex/index','bookSections/section-1','facilitator/note-1'];
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,catalog),{courseId:'easy-paediatric-research-v1',publishedBatch:batch,updatedAt:1});
    await setDoc(doc(db,root),{courseId:'easy-paediatric-research-v1',status:'published',importBatch:batch});
    for(const path of children) await setDoc(doc(db,root+'/'+path),{importBatch:batch});
  });
  const learner=as('u2','u2@x.org'), manager=as('admin1','a@x.org'),anon=env.unauthenticatedContext().firestore();
  for(const path of [catalog,root,...children.map(p=>root+'/'+p)]){
    await assertFails(getDoc(doc(learner,path)));await assertFails(getDoc(doc(anon,path)));
    await assertSucceeds(getDoc(doc(manager,path)));
  }
  await assertFails(getDocs(collection(learner,root+'/bookSections')));
  await assertSucceeds(getDocs(collection(manager,root+'/bookSections')));
  await assertSucceeds(getDoc(doc(learner,'users/u2')));
  await assertSucceeds(getDoc(doc(learner,'users/u2/private/keys')));
  const progress=doc(learner,'users/u2/bookProgress/easy-paediatric-research-v1/activities/pause-test');
  await assertSucceeds(setDoc(progress,{done:true,attempts:1,firstTry:true,score:100,updatedAt:1}));
  await assertSucceeds(getDoc(progress));
  await assertFails(getDoc(doc(manager,'users/u2/bookProgress/easy-paediatric-research-v1/activities/pause-test')));
});


test('subscription trial uses a server timestamp once, and private companion grants are never client-writable', async () => {
  const db=as('trial1','trial@x.org');
  await assertFails(setDoc(doc(db,'users/trial1'),profile({email:'trial@x.org',aiTrialStartedAt:serverTimestamp()})));
  await assertSucceeds(setDoc(doc(db,'users/trial1'),profile({email:'trial@x.org'})));
  await assertFails(updateDoc(doc(db,'users/trial1'),{aiTrialStartedAt:0}));
  await assertSucceeds(updateDoc(doc(db,'users/trial1'),{aiTrialStartedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(db,'users/trial1'),{aiTrialStartedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(db,'users/trial1'),{aiTrialStartedAt:deleteField()}));
  await assertFails(updateDoc(doc(db,'users/trial1'),{plan:'paid'}));
  await assertFails(updateDoc(doc(db,'users/trial1'),{subscriptionUntil:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(as('super1','s@x.org'),'users/trial1'),{plan:'paid',subscriptionUntil:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(db,'users/trial1'),{name:'updated'}));
  for(const path of ['companionRequests/trial1','companionEntitlements/trial1','companionOrders/order']){
    await assertFails(setDoc(doc(db,path),{active:true}));
    await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),path),{active:true})});
    await assertFails(getDoc(doc(db,path)));
    await assertFails(getDoc(doc(as('u1'),path)));
  }
});

test('memory generations and their previous version stay private to the account', async () => {
  const owner = as('u2');
  const path = 'users/u2/store/projectMemory:synthetic';
  await env.withSecurityRulesDisabled(async c => {
    const db=c.firestore();
    await setDoc(doc(db,path),{at:1,parts:1});
    await setDoc(doc(db,path+'~backup'),{at:1,parts:1});
    await setDoc(doc(db,path+'~1~0'),{data:'[]'});
  });
  for(const p of [path,path+'~backup',path+'~1~0']){
    await assertSucceeds(getDoc(doc(owner,p)));
    for(const intruder of [as('admin1'),as('super1'),as('blocked'),env.unauthenticatedContext().firestore()]){
      await assertFails(getDoc(doc(intruder,p)));
      await assertFails(setDoc(doc(intruder,p),{data:'[]'}));
    }
  }
});
