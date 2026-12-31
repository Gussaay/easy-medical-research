import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assistantAccess,TRIAL_MS,serviceForPath} from './serviceAccess.js';
import {assistantAccess as serverAccess} from '../../functions/serviceAccessPolicy.js';
import {assistantAccess as agentAccess} from '../../agent-functions/core/serviceAccessPolicy.js';
import * as w from './workshopJourney.js';
const now=Date.UTC(2027,0,1),free={role:'user',status:'active',plan:'free'};
test('one 72-hour trial, no local preview licence or user-clock backdating in server check',()=>{
 const cases=[[free,false,'eligible'],[{...free,aiTrialStartedAt:now-TRIAL_MS+1},true,'trial'],[{...free,aiTrialStartedAt:now-TRIAL_MS},false,'expired'],[{...free,aiTrialStartedAt:now+1},false,'expired'],[{...free,plan:'personal'},true,'subscribed'],[{...free,plan:'paid',subscriptionUntil:now},false,'expired'],[{...free,plan:'paid',subscriptionUntil:now+1},true,'subscribed'],[{...free,role:'admin'},true,'staff'],[{...free,status:'blocked',plan:'paid'},false,'blocked']];
 for(const [p,allowed,state] of cases)for(const check of [assistantAccess,serverAccess,agentAccess]){
  assert.equal(check(p,now).allowed,allowed);assert.equal(check(p,now).state,state);
 }
 assert.equal(serverAccess({...free,aiTrialStartedAt:{toMillis:()=>now-1000}},now).expiresAt,now-1000+TRIAL_MS);
});
test('every route maps to exactly one service; deep tools cannot bypass subscription',()=>{
 for(const p of ['/assistant','/project/abc','/library','/ask','/mcp-connect','/clinical','/verify'])assert.equal(serviceForPath(p),'assistant');
 assert.equal(serviceForPath('/companion'),'companion');
 assert.equal(serviceForPath('/services/chat/a'),'services');
 for(const p of ['/education','/book','/learn','/gallery'])assert.equal(serviceForPath(p),'education');
 for(const p of ['/','/settings','/plans','/admin'])assert.equal(serviceForPath(p),'account');
});
test('protected server companion retains every exact workshop and sample manuscript',()=>{
 const payload=JSON.parse(readFileSync(new URL('../../functions/companion-content.json',import.meta.url),'utf8'));
 assert.equal(payload.WORKSHOPS.length,11);
 for(const original of w.WORKSHOPS){const {workedFile,...rest}=payload.WORKSHOPS.find(x=>x.id===original.id);assert.deepEqual(rest,original);assert.equal(workedFile.content,w.workshopExample(original));}
 assert.equal(payload.PAPER_FILE.content,w.paperText());
 assert.equal(payload.PAPER_MARKDOWN,w.paperMarkdown());
 assert.equal(payload.CASE_FILES[0].content,w.workshopCsv);
 assert.doesNotMatch(readFileSync(new URL('../pages/Companion.jsx',import.meta.url),'utf8'),/import.*workshopJourney/);
});

import {companionStatus} from '../../functions/companionPolicy.js';
test('book claim requires approval and a single matching enrolled device',()=>{
 const old={active:true,deviceHash:'old'};
 assert.equal(companionStatus(null,null,'new'),'unverified');
 assert.equal(companionStatus(null,{state:'pending',deviceHash:'new'},'new'),'pending');
 assert.equal(companionStatus(old,{state:'pending',deviceHash:'new'},'old'),'approved');
 assert.equal(companionStatus(old,{state:'pending',deviceHash:'new'},'new'),'pending');
 assert.equal(companionStatus(old,null,'new'),'other-device');
 const transferred={active:true,deviceHash:'new'};
 assert.equal(companionStatus(transferred,null,'old'),'other-device');
 assert.equal(companionStatus(transferred,null,'new'),'approved');
 assert.equal(companionStatus(null,{state:'rejected',deviceHash:'new'},'new'),'rejected');
});
