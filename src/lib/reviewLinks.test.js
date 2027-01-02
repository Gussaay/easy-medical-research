import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeReviewDb } from '../../tests/helpers/reviewDb.js';
import { reviewLinkService, makeReviewThrottle, SHARE_LIMITS, shareIdForToken, cleanReviewSnapshot } from '../../functions/reviewLinks.js';
import { isGuestReviewPath, tokenFromFragment, reviewUrl, reviewDiff } from './reviewLinkClient.js';
import { reviewSnapshot, planReviewApply } from './reviewLinkApply.js';

const snapshot = {title:'Synthetic study',paragraphs:[{id:'p1',text:'We included 120 children.'},{id:'p2',text:'Methods were defined in advance.'}]};
const fixture=()=>{
  let now=1_800_000_000_000;
  const db=fakeReviewDb({'users/owner':{status:'active',plan:'paid'},'users/other':{status:'active',plan:'paid'},'users/free':{status:'active',plan:'free'}});
  const service=reviewLinkService(db,()=>now);
  const owner=(action,extra={},uid='owner')=>service({auth:{uid},data:{action,expectedUid:uid,...extra}});
  const guest=(action,extra={})=>service({data:{action,...extra}});
  const create=(options={})=>owner('create',{projectId:'projectA',documentKey:'manuscript',reviewerLabel:'Reviewer 1',snapshot,expiryDays:14,confirmed:true,...options});
  return{db,owner,guest,create,advance:ms=>now+=ms};
};
const feedback=(id='change_1',replacement='We included 125 children.')=>({id,paragraphId:'p1',name:'Reviewer',kind:'edit',replacement,comment:'Check the denominator.'});
const submit=(f,link,item=feedback())=>f.guest('submit',{token:link.token,version:link.link.version,feedback:item});
const claim=(f,l,itemId='change_1',claimId='reservation1')=>f.owner('claim',{shareId:l.link.id,feedbackId:itemId,claimId});
const code = c => e=>e.code===c;

test('review token is high entropy, hashed at rest, response snapshot whitelisted', async()=>{
  const f=fixture(), l=await f.create({snapshot:{...snapshot,hidden:'PRIVATE',paragraphs:snapshot.paragraphs.map(p=>({...p,o:'HISTORY',attachments:[1]}))}});
  assert.match(l.token,/^[a-f0-9]{64}$/); assert.equal(l.link.id,shareIdForToken(l.token));assert.notEqual(l.token,l.link.id);
  assert.ok(!JSON.stringify([...f.db.map.entries()]).includes(l.token));
  const guest=await f.guest('read',{token:l.token});
  assert.deepEqual(guest.snapshot,snapshot);
  assert.deepEqual(Object.keys(guest).sort(),['expiresAt','snapshot','version']);
  assert.ok(!JSON.stringify(guest).includes('projectA')); assert.ok(!JSON.stringify(guest).includes('owner'));
});
test('guest route is exact and token is only in fragment',()=>{
  const token='a'.repeat(64), url=new URL(reviewUrl(token));
  assert.equal(url.pathname,'/review-access');assert.equal(url.search,'');assert.equal(tokenFromFragment(url.hash),token);
  for(const p of ['/','/review-access/','/review-access-invalid','/#/review-access','/assistant'])assert.equal(isGuestReviewPath(p),false);
  assert.equal(isGuestReviewPath('/review-access'),true);
  assert.equal(tokenFromFragment('#token='+token+'&project=foo'),'');assert.equal(tokenFromFragment('#token=bad'),'');
});
test('owner operations do not authorize guest or other accounts; lists are document scoped',async()=>{
  const f=fixture(),l=await f.create(),b=await f.create({projectId:'projectB'}),c=await f.create({documentKey:'proposal:aims'});
  for(const action of ['create','list','feedback','revoke','decide','claim','release']) await assert.rejects(f.guest(action,{token:l.token,shareId:l.link.id}),code('unauthenticated'));
  for(const action of ['feedback','revoke','claim','release','decide']) {
    await assert.rejects(f.owner(action,{shareId:l.link.id,feedbackId:'change_1',claimId:'test',status:'rejected'},'other'),code('permission-denied'));
  }
  assert.deepEqual((await f.owner('list',{projectId:'projectA',documentKey:'manuscript'})).links.map(x=>x.id),[l.link.id]);
  assert.deepEqual((await f.owner('list',{projectId:'projectB',documentKey:'manuscript'})).links.map(x=>x.id),[b.link.id]);
  assert.deepEqual((await f.owner('list',{projectId:'projectA',documentKey:'proposal:aims'})).links.map(x=>x.id),[c.link.id]);
  assert.equal((await f.owner('list',{projectId:'projectA',documentKey:'manuscript'},'other')).links.length,0);
  await assert.rejects(f.owner('list',{projectId:'projectA',documentKey:'manuscript',expectedUid:'other'}),code('permission-denied'));
  await assert.rejects(f.owner('create',{projectId:'x'},'free'),code('permission-denied'));
});
test('guest edits cannot change shared text, other reviewer feedback, or hidden fields',async()=>{
  const f=fixture(),a=await f.create(),b=await f.create({reviewerLabel:'Second reviewer'});
  assert.notEqual(a.token,b.token);
  await submit(f,a,{...feedback(),ownerUid:'other',status:'accepted',base:'FORGED',privateField:'SECRET'});
  const r=await f.owner('feedback',{shareId:a.link.id});
  assert.equal(r.feedback[0].status,'new');assert.equal(r.feedback[0].base,snapshot.paragraphs[0].text);
  assert.equal(r.feedback[0].privateField,undefined);assert.equal(r.feedback[0].ownerUid,undefined);
  assert.deepEqual((await f.guest('read',{token:a.token})).snapshot,snapshot);
  assert.deepEqual((await f.guest('read',{token:b.token})).snapshot,snapshot);
  assert.equal((await f.owner('feedback',{shareId:b.link.id})).feedback.length,0);
  await assert.rejects(f.guest('submit',{token:a.token,version:b.link.version+'x',feedback:feedback('other')}),code('failed-precondition'));
  await assert.rejects(submit(f,a,{...feedback('other'),paragraphId:'unknown'}),code('invalid-argument'));
  await assert.rejects(submit(f,a,{...feedback('other'),name:'\x00malicious'}),code('invalid-argument'));
  await assert.rejects(submit(f,a,{...feedback('other'),replacement:'x'.repeat(12001)}),code('invalid-argument'));
  assert.equal((await submit(f,a,feedback())).id,'change_1'); // retry is idempotent
  await assert.rejects(submit(f,a,feedback('change_1','Another edit')),code('already-exists'));
});
test('invalid, expired, revoked, or blocked-owner token cannot fetch/submit',async()=>{
  const f=fixture(),a=await f.create({expiryDays:1});
  for(const token of ['',a.token.slice(1),'f'.repeat(64)])await assert.rejects(f.guest('read',{token}),code('not-found'));
  f.advance(86400000);await assert.rejects(f.guest('read',{token:a.token}),code('not-found'));await assert.rejects(submit(f,a),code('not-found'));
  const b=await f.create();await f.owner('revoke',{shareId:b.link.id});
  await assert.rejects(f.guest('read',{token:b.token}),code('not-found'));await assert.rejects(submit(f,b),code('not-found'));
  const c=await f.create();f.db.map.set('users/owner',{status:'blocked',plan:'paid'});
  await assert.rejects(f.guest('read',{token:c.token}),code('not-found'));await assert.rejects(submit(f,c),code('not-found'));
  f.db.map.delete('users/owner');await assert.rejects(f.guest('read',{token:c.token}),code('not-found'));
});
test('owner can decide individual feedback; overlapping reviewer decisions are reserved and conflict',async()=>{
  const f=fixture(),a=await f.create(),b=await f.create({reviewerLabel:'Other reviewer'});
  await submit(f,a);await submit(f,b,feedback('change_2','We included 130 children.'));
  await assert.rejects(f.owner('decide',{shareId:a.link.id,feedbackId:'change_1',status:'accepted',claimId:'none'}),code('failed-precondition'));
  await claim(f,a);
  await assert.rejects(claim(f,b,'change_2','reservation2'),code('failed-precondition'));
  await assert.rejects(f.owner('decide',{shareId:a.link.id,feedbackId:'change_1',status:'rejected'}),code('failed-precondition'));
  await f.owner('release',{shareId:a.link.id,feedbackId:'change_1',claimId:'reservation1'});
  await claim(f,b,'change_2','reservation2');
  f.advance(120001);await claim(f,a);
  const r=await f.owner('decide',{shareId:a.link.id,feedbackId:'change_1',claimId:'reservation1',status:'imported'});
  assert.equal(r.feedback.status,'imported');
  await assert.rejects(claim(f,b,'change_2','reservation2'),code('failed-precondition'));
  await f.owner('decide',{shareId:b.link.id,feedbackId:'change_2',status:'rejected'});
  assert.equal((await f.owner('feedback',{shareId:b.link.id})).feedback[0].status,'rejected');
  // Comment resolution is independent of the document text.
  await submit(f,a,{id:'remark',paragraphId:'p2',name:'Reviewer',kind:'comment',comment:'Clarify eligibility'});
  assert.equal((await f.owner('decide',{shareId:a.link.id,feedbackId:'remark',status:'resolved'})).feedback.status,'resolved');
});
test('link requests, snapshot and feedback sizes are bounded',async()=>{
  const f=fixture(),a=await f.create();
  for(let i=0;i<SHARE_LIMITS.guestReadsPerHour;i++)await f.guest('read',{token:a.token});
  await assert.rejects(f.guest('read',{token:a.token}),code('resource-exhausted'));
  for(let i=0;i<SHARE_LIMITS.guestWritesPerHour;i++)await submit(f,a,feedback('r'+i));
  await assert.rejects(submit(f,a,feedback('extra')),code('resource-exhausted'));
  f.advance(3600000);await f.guest('read',{token:a.token});await submit(f,a,feedback('extra'));
  for(let i=1;i<SHARE_LIMITS.linksPerDay;i++)await f.create();
  await assert.rejects(f.create(),code('resource-exhausted'));
  assert.throws(()=>cleanReviewSnapshot({...snapshot,paragraphs:[...snapshot.paragraphs,snapshot.paragraphs[0]]}),code('invalid-argument'));
  assert.throws(()=>cleanReviewSnapshot({...snapshot,paragraphs:Array.from({length:200},(_,i)=>({id:'p'+i,text:'أ'.repeat(2000)}))}),code('invalid-argument'));
  await assert.rejects(f.create({confirmed:false}),code('invalid-argument'));
});
test('owner snapshot contains only current visible wording; apply is exact, tracked and conflict safe',()=>{
  const doc={paras:[{id:'p1',o:'We included 120 children.'},{id:'p2',o:'old hidden',t:'Methods were defined in advance.',by:'You'},{id:'p3',o:'deleted hidden',t:''}]};
  assert.deepEqual(reviewSnapshot(doc,'Synthetic study'),snapshot);
  const f={...feedback(),base:snapshot.paragraphs[0].text};
  const tracked=planReviewApply(doc,f,'imported').doc;
  assert.equal(tracked.paras[0].o,f.base);assert.equal(tracked.paras[0].t,f.replacement);
  assert.deepEqual(tracked.paras[1],doc.paras[1]);assert.match(tracked.paras[0].by,/Reviewer.*self-declared/);
  const accepted=planReviewApply(tracked,f,'accepted').doc;assert.equal(accepted.paras[0].o,f.replacement);assert.equal(accepted.paras[0].t,undefined);
  assert.equal(planReviewApply(accepted,f,'accepted').changed,false);
  assert.throws(()=>planReviewApply(doc,{...f,paragraphId:'p2',base:snapshot.paragraphs[1].text},'accepted'),/Conflict/);
  assert.throws(()=>planReviewApply(doc,{...f,paragraphId:'missing'},'accepted'),/no longer exists/);
  assert.throws(()=>planReviewApply(doc,{...f,base:'another draft'},'accepted'),/Conflict/);
  const deleted=planReviewApply(doc,{...f,replacement:''},'accepted').doc;assert.equal(deleted.paras.some(p=>p.id==='p1'),false);
  const diff=reviewDiff(f.base,f.replacement);assert.ok(diff.some(([op,t])=>op==='-'&&t.includes('120')));assert.ok(diff.some(([op,t])=>op==='+'&&t.includes('125')));
});

test('instance throttle also bounds malformed requests before storage reads',()=>{
  let now=300000;
  const limit=makeReviewThrottle({clock:()=>now,limit:2,maxKeys:2});
  const ip=x=>({rawRequest:{ip:x}});
  limit(ip('a'));limit(ip('a'));assert.throws(()=>limit(ip('a')),code('resource-exhausted'));
  limit(ip('b'));assert.throws(()=>limit(ip('c')),code('resource-exhausted'));
  now+=60000;limit(ip('c'));
});

test('project deletion closes all its guest access, purges its snapshots and leaves other project links',async()=>{
  const f=fixture(),a=await f.create(),b=await f.create({projectId:'projectB'});
  await submit(f,a);
  assert.equal((await f.owner('listAll')).links.length,2);
  assert.equal((await f.owner('listProject',{projectId:'projectA'})).links.length,1);
  await assert.rejects(f.owner('closeProject',{projectId:'projectA'}),code('invalid-argument'));
  const result=await f.owner('closeProject',{projectId:'projectA',confirmed:true});
  assert.deepEqual(result,{closed:true,deleted:1});
  assert.equal((await f.owner('listAll')).links.length,1);
  await assert.rejects(f.guest('read',{token:a.token}),code('not-found'));
  assert.equal((await f.guest('read',{token:b.token})).snapshot.title,snapshot.title);
  await assert.rejects(f.create(),code('failed-precondition'));
});
