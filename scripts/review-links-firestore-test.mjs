// Isolated Firestore emulator check. Never connect to a deployed project.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { reviewLinkService } from '../functions/reviewLinks.js';
const require=createRequire(new URL('../functions/index.js',import.meta.url));
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const host=process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host||'',/^(127\.0\.0\.1|localhost):\d+$/,'Firestore emulator only');
const projectId='demo-era';
const app=initializeApp({projectId},'review-test');
const db=getFirestore(app);
const env=await initializeTestEnvironment({projectId,firestore:{host:host.split(':')[0],port:Number(host.split(':')[1])}});
const uid='review-qa-'+Date.now(), other=uid+'-other';
const request=reviewLinkService(db);
const owner=(action,extra={},id=uid)=>request({auth:{uid:id},data:{action,expectedUid:id,...extra}});
const guest=(action,extra={})=>request({data:{action,...extra}});
let link;
try{
  await db.doc('users/'+uid).set({status:'active',plan:'paid'});
  await db.doc('users/'+other).set({status:'active',plan:'paid'});
  link=await owner('create',{projectId:'synthetic-test',documentKey:'manuscript',reviewerLabel:'Reviewer',expiryDays:1,confirmed:true,snapshot:{title:'Synthetic sample',paragraphs:[{id:'p1',text:'The sample has 120 observations.'}]}});
  const stored=await db.doc('reviewShares/'+link.link.id).get();
  assert.equal(stored.data().ownerUid,uid);
  assert.ok(!JSON.stringify(stored.data()).includes(link.token));
  assert.equal((await owner('list',{projectId:'synthetic-test',documentKey:'manuscript'})).links[0].title,'Synthetic sample');
  assert.equal((await owner('list',{projectId:'synthetic-test',documentKey:'manuscript'},other)).links.length,0);
  const got=await guest('read',{token:link.token});
  assert.deepEqual(Object.keys(got).sort(),['expiresAt','snapshot','version']);
  const feedback={id:'change1',paragraphId:'p1',kind:'edit',name:'Guest',replacement:'The sample has 125 observations.'};
  await guest('submit',{token:link.token,version:got.version,feedback});
  const r=await owner('feedback',{shareId:link.link.id});
  assert.equal(r.feedback[0].base,'The sample has 120 observations.');
  await owner('claim',{shareId:link.link.id,feedbackId:feedback.id,claimId:'claim1'});
  await owner('decide',{shareId:link.link.id,feedbackId:feedback.id,claimId:'claim1',status:'imported'});
  assert.equal((await owner('feedback',{shareId:link.link.id})).feedback[0].status,'imported');
  // All direct Firestore access, including owners and admins, must be denied.
  for(const c of [env.unauthenticatedContext(),env.authenticatedContext(uid),env.authenticatedContext(other)]){
    const f=c.firestore();
    for(const path of ['reviewShares/'+link.link.id,'reviewShares/'+link.link.id+'/feedback/change1','reviewShareOwners/'+uid]){
      await assertFails(getDoc(doc(f,path)));await assertFails(setDoc(doc(f,path),{unsafe:true}));
    }
    await assertFails(getDocs(collection(f,'reviewShares')));
  }
  await owner('revoke',{shareId:link.link.id});
  await assert.rejects(guest('read',{token:link.token}),e=>e.code==='not-found');
  console.log('Firestore emulator review service and private rules checks passed.');
}finally{
  if(link)await db.recursiveDelete(db.doc('reviewShares/'+link.link.id));
  await db.recursiveDelete(db.doc('reviewShareOwners/'+uid));
  await db.doc('users/'+uid).delete();await db.doc('users/'+other).delete();
  await env.cleanup();await deleteApp(app);
}
