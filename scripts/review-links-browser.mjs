// Actual guest browser entry + owner share component. The local callable
// intercept invokes the same service implementation with a synthetic Admin DB.
// No live accounts, paid requests, production data, or invitation sends.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeReviewDb } from '../tests/helpers/reviewDb.js';
import { reviewLinkService, LinkError } from '../functions/reviewLinks.js';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.ERA_TEST_URL||'http://localhost:5199/';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'local test only');
const db=fakeReviewDb({'users/owner':{status:'active',plan:'paid'}});
const service=reviewLinkService(db);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const owner=await browser.newContext({viewport:{width:390,height:844}});
const guest=await browser.newContext({viewport:{width:390,height:844}});
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type,authorization,firebase-instance-id-token,x-firebase-appcheck','content-type':'application/json'};
let failClose=false;
async function route(context,auth){
  await context.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='127.0.0.1'&&u.port==='5001'&&u.pathname.endsWith('/reviewLinks')){
      if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
      try{
        const data=r.request().postDataJSON().data;
        let actor=auth;
        if(auth&&process.env.ERA_REVIEW_FULL_APP==='1'){
          const header=r.request().headers().authorization;
          assert.match(header||'',/^Bearer /);
          const token=JSON.parse(Buffer.from(header.slice(7).split('.')[1],'base64url').toString());
          actor={uid:token.sub||token.user_id};
          assert.equal(actor.uid,data.expectedUid);
          if(!db.map.has('users/'+actor.uid))db.map.set('users/'+actor.uid,{status:'active',plan:'paid'});
        }
        if(failClose&&data.action==='closeProject')throw new LinkError('unavailable','Synthetic offline failure');
        const value=await service({auth:actor,data});
        return r.fulfill({status:200,headers:cors,body:JSON.stringify({result:value})});
      }catch(e){
        const status=e instanceof LinkError?e.code.toUpperCase().replaceAll('-','_'):'INTERNAL';
        return r.fulfill({status:400,headers:cors,body:JSON.stringify({error:{status,message:e.message}})});
      }
    }
    if(['localhost','127.0.0.1'].includes(u.hostname))return r.continue();
    return r.abort();
  });
}
await route(owner,{uid:'owner'});await route(guest,undefined);
const a=await owner.newPage(),g=await guest.newPage();
a.setDefaultTimeout(60000);g.setDefaultTimeout(60000);a.setDefaultNavigationTimeout(90000);g.setDefaultNavigationTimeout(90000);
const errors=[];a.on('pageerror',e=>errors.push(e.message));g.on('pageerror',e=>errors.push(e.message));
const guestPaths=[];g.on('request',r=>guestPaths.push(new URL(r.url()).pathname));
try {
  if(process.env.ERA_REVIEW_FULL_APP==='1'){
    await a.goto(base+'#/assistant');
    await a.getByRole('heading',{name:'Sign in to continue'}).waitFor();
    await a.evaluate(async()=>{const c=await import('/src/lib/cloud.js');await c.startCloud();await c.signUp('review-qa-'+Date.now()+'@example.com','secret123','Synthetic Author');});
    await a.locator('[data-start-trial]').waitFor();
    await a.locator('[data-start-trial]').click();
    await a.getByRole('heading',{name:'Research workspace',exact:true}).waitFor();
    await a.evaluate(async()=>{
      const s=await import('/src/lib/store.js'),m=await import('/src/lib/manudoc.js'),man=await import('/src/lib/manuscript.js');
      const project={id:'review-test',name:'Synthetic study',pathway:'enhance',guide:{start:'draft',index:0,log:[],help:[]},manuscript:{name:'Synthetic.txt',at:1,analysis:man.analyseManuscript('We included 120 children.\nDo not share this excluded paragraph.',{name:'Synthetic.txt'})}};
      s.setStore('projects',[project]);s.setStore(m.textKey(project.id),'We included 120 children.\nDo not share this excluded paragraph.');
      s.setStore('manuscripts',[{id:project.id,doc:{v:1,paras:[{id:'p1',o:'We included 120 children.'},{id:'p2',o:'Do not share this excluded paragraph.'}],at:1}}]);
    });
    await a.goto(base+'#/project/review-test?stage=write');
    await a.locator('[data-open-doc]').first().click();
  } else await a.goto(base+'scripts/review-links-browser.html',{waitUntil:'domcontentloaded'});
  await a.getByRole('button',{name:'Share for review'}).click();
  await a.getByRole('button',{name:'New reviewer link'}).click();
  await a.getByLabel('Reviewer label (only you see this)').fill('Synthetic reviewer');
  await a.getByLabel('Include paragraph 2').uncheck();
  await a.getByText('I have reviewed this exact selection and confirm it is safe and authorised to share.').click();
  await a.getByRole('button',{name:'Create link'}).click();
  const urlInput=a.getByRole('textbox',{name:'Secret reviewer link'});
  await urlInput.waitFor();
  const url=await urlInput.inputValue();
  assert.equal(new URL(url).pathname,'/review-access');
  await g.goto(url);
  await g.getByRole('heading',{name:'Review a shared document'}).waitFor();
  await g.getByText('We included 120 children.',{exact:false}).waitFor();
  assert.equal(await g.getByText('Do not share this excluded paragraph.').count(),0);
  assert.equal(await g.getByRole('navigation',{name:'Main'}).count(),0);
  assert.ok(!guestPaths.some(x=>x.includes('/src/lib/store.js')||x.endsWith('/src/App.jsx')||x.endsWith('/src/lib/cloud.js')));
  await g.getByLabel('Your name (self-declared)').fill('Reviewer A');
  await g.getByRole('button',{name:'Suggest edit'}).click();
  await g.getByLabel('Suggest replacement text').fill('We included 125 children.');
  assert.equal(await g.locator('[data-review-diff] del').innerText(),'120');
  assert.equal(await g.locator('[data-review-diff] ins').innerText(),'125');
  await g.getByLabel('Reason or comment (optional)').fill('<script>malicious()</script>');
  await g.getByRole('button',{name:'Send suggestion'}).click();
  await g.getByText('Your suggestion was sent.',{exact:false}).waitFor();
  // The guest's snapshot never mutates and a new guest call is still required.
  await g.getByText('We included 120 children.',{exact:false}).waitFor();
  await a.getByRole('button',{name:'Read feedback'}).click();
  await a.locator('[data-review-feedback]').getByText('Reviewer A',{exact:false}).waitFor();
  assert.equal(await a.locator('[data-review-feedback] script').count(),0);
  await a.getByRole('button',{name:'Keep as tracked edit'}).click();
  await a.getByText('Imported as tracked edit',{exact:true}).waitFor();
  const tracked=await a.evaluate(async()=>{const s=await import('/src/lib/store.js');return s.getStore('manuscripts',[])[0].doc.paras[0]});
  assert.equal(tracked.o,'We included 120 children.');assert.equal(tracked.t,'We included 125 children.');
  await a.getByRole('button',{name:'Revoke link'}).click();
  await a.getByText('Revoked. Further access',{exact:false}).waitFor();
  await g.reload();await g.getByRole('alert').waitFor();assert.match(await g.getByRole('alert').innerText(),/unavailable/i);
  await g.goto(base+'review-access#token=bad');await g.getByRole('alert').waitFor();
  assert.equal(await g.locator('[data-review-paragraph]').count(),0);
  if(process.env.ERA_REVIEW_FULL_APP!=='1'){
    const newLink=async label=>{
      await a.getByRole('button',{name:'New reviewer link'}).click();
      await a.getByLabel('Reviewer label (only you see this)').fill(label);
      await a.getByText('I have reviewed this exact selection and confirm it is safe and authorised to share.').click();
      await a.getByRole('button',{name:'Create link'}).click();
      const input=a.getByRole('textbox',{name:'Secret reviewer link'});await input.waitFor();
      return input.inputValue();
    };
    const offlineUrl=await newLink('Offline deletion reviewer');
    await a.getByRole('dialog',{name:'Share for review'}).getByRole('button',{name:'Close'}).click();
    await a.getByRole('button',{name:'Delete this project'}).click();
    await a.getByText('1 active links',{exact:true}).waitFor();
    failClose=true;
    await a.locator('[data-delete-project="confirm"]').click();
    await a.getByText('Could not verify that review links were closed. No project was deleted.',{exact:false}).waitFor();
    assert.equal(await a.evaluate(async()=>{const s=await import('/src/lib/store.js');return s.getStore('projects',[]).length}),1);
    await a.getByText('Delete anyway. I understand shared text may remain accessible until expiry.',{exact:false}).click();
    await a.locator('[data-delete-project="confirm"]').click();
    await a.getByRole('button',{name:'Manage review links'}).click();
    await a.getByText('Offline deletion reviewer',{exact:false}).waitFor();
    const card=a.locator('[data-review-link-settings] article').filter({hasText:'Offline deletion reviewer'});
    await card.getByRole('button',{name:'Revoke link'}).click();
    await card.getByText('Revoked',{exact:false}).waitFor();
    await g.goto(offlineUrl);await g.getByRole('alert').waitFor();
    // Independent fresh local fixture; prior links remain revoked, and online
    // project deletion must close/purge every link for this identity.
    failClose=false;await a.reload();await a.getByRole('button',{name:'Share for review'}).click();
    const onlineUrl=await newLink('Online deletion reviewer');
    await a.getByRole('dialog',{name:'Share for review'}).getByRole('button',{name:'Close'}).click();
    await a.getByRole('button',{name:'Delete this project'}).click();
    await a.getByText('1 active links',{exact:true}).waitFor();
    await a.locator('[data-delete-project="confirm"]').click();
    await a.getByRole('dialog',{name:'Delete project'}).waitFor({state:'hidden'});
    assert.equal([...db.map.keys()].filter(k=>k.startsWith('reviewShares/')).length,0);
    await g.goto(onlineUrl);await g.getByRole('alert').waitFor();
    console.log('Deletion QA passed: failure retains project, explicit offline deletion, Settings revocation, online deletion purges review copies.');
  }
  if(process.env.ERA_REVIEW_FULL_APP==='1'){
    await g.goto(base+'#/project/review-test?stage=write');
    await g.getByRole('heading',{name:'Sign in to continue'}).waitFor();
    assert.equal(await g.getByRole('button',{name:'Share for review'}).count(),0);
  }
  assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(errors.length)throw Error(errors.join('\n'));
  console.log('Review browser QA passed: owner preview + selection, real signed-out route, word diff, plain text rendering, tracked import, revoke/invalid link.');
}finally{await browser.close()}
