// Actual app, separate phone/desktop browser contexts and LOCAL emulators only.
const assert = require('node:assert/strict');
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const URL = 'http://localhost:5199/';
const suffix = Date.now();
const email = 'memory' + suffix + '@example.com';
const otherEmail = 'other' + suffix + '@example.com';
const password = 'synthetic-memory-test123';
const p1='memory-p1',p2='memory-p2';
const key = 'projectMemory:'+p1;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try {
 const ac=await browser.newContext({...devices['Pixel 7']});
 const bc=await browser.newContext({viewport:{width:1200,height:800}});
 for(const c of [ac,bc]) await c.route('**/*',r=>['localhost','127.0.0.1'].includes(new global.URL(r.request().url()).hostname)?r.continue():r.abort());
 const A=await ac.newPage(),B=await bc.newPage();
 const run=(p,fn,arg)=>p.evaluate(async([fn,arg])=>{
  const s=await import('/src/lib/store.js'), c=await import('/src/lib/cloud.js'), m=await import('/src/lib/projectMemoryStore.js'), b=await import('/src/lib/recoveryApp.js'), j=await import('/src/lib/projects.js');
  return eval(fn)(s,c,m,b,j,arg);
 },[fn.toString(),arg]);
 const wait=async(p,fn,label,arg,ms=120000)=>{
  const end=Date.now()+ms;
  while(Date.now()<end){if(await run(p,fn,arg))return;await sleep(500);}
  const diagnostic=await run(p,s=>({cloudError:s.getStore('cloud',{}).error||'',projects:s.getStore('projects',[]).map(x=>x.id),pending:s.getStore('droppedProjects',[]),done:Object.keys(s.getStore('droppedProjectsDone',{})),dirty:Object.keys(s.getStore('syncState',{})).filter(k=>s.getStore('syncState',{})[k]?.dirty)}));
  throw Error('timeout: '+label+' '+JSON.stringify(diagnostic));
 };
 const ready=s=>Boolean(s.getStore('cloud',{}).lastSync)&&s.getStore('account',null)?.uid===s.getStore('dataOwner',null)&&!s.getStore('cloud',{}).busy;
 const open=async(p,signup,mail)=>{await p.goto(URL);await p.waitForLoadState('networkidle');await run(p,async(s,c,m,b,j,{signup,mail,password})=>{await c.startCloud();if(signup)await c.signUp(mail,password,'Synthetic QA');else await c.signIn(mail,password);},{signup,mail,password});await wait(p,ready,'authenticated isolated account');};
 const put=async(p,projectId,value,expectedHeads,withdrawn=false,sourceId='')=>run(p,(s,c,m,b,j,a)=>m.saveProjectDecision(a.projectId,s.getStore('account').uid,{domain:'analysis',value:a.value,sourceId:a.sourceId,expectedHeads:a.expectedHeads,withdrawn:a.withdrawn}),{projectId,value,expectedHeads,withdrawn,sourceId});
 const flush=p=>run(p,(s,c)=>c.flushNow());
 const context=(p,id)=>run(p,(s,c,m,b,j,id)=>m.projectMemoryForAsk(id,'What is the approved analysis decision?','data'),id);
 const synced=async(p,k,n)=>wait(p,(s,c,m,b,j,{k,n})=>s.getStore(k,[]).length===n&&s.getStore('syncState',{})[k]&&!s.getStore('syncState',{})[k].dirty,'synced memory '+n,{k,n});
 await open(A,true,email);
 await run(A,(s,c,m,b,j,{p1,p2})=>{
  s.setStore('projects',[{id:p1,name:'Synthetic QA one',pathway:'enhance',updated:Date.now()},{id:p2,name:'Synthetic QA two',pathway:'enhance',updated:Date.now()}]);
  s.setStore('library',[{id:'source1',projectId:p1,title:'Synthetic cohort QA',doi:'10.1234/synthetic-qa'},{id:'source2',projectId:p2,title:'Other synthetic QA'}]);
 },{p1,p2});
 await flush(A);
 const e1=await put(A,p1,'Adjust for gestational age.',[],false,'source1');
 await put(A,p2,'Use a distinct unrelated endpoint.',[]);
 await flush(A);await synced(A,key,1);await synced(A,'projectMemory:'+p2,1);
 await open(B,false,email);
 await synced(B,key,1);await synced(B,'projectMemory:'+p2,1);
 const first=await context(B,p1);
 assert.match(first.text,/gestational age/);assert.equal(first.trace[0].source.doi,'10.1234/synthetic-qa');assert.doesNotMatch(first.text,/unrelated endpoint/);
 assert.match((await context(B,p2)).text,/unrelated endpoint/);
 const backup=await run(B,(s,c,m,b)=>b.exportLocalResearch());
 assert.ok(backup.groups.some(g=>g.key===key));
 console.log('PASS signed-in phone to fresh desktop, exact decision and source, two projects separated, account backup');
 // Concurrent revisions from two devices starting with the very same version.
 await bc.setOffline(true);await B.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await put(B,p1,'Use a Poisson model.',[e1[0].id]);
 await put(A,p1,'Use a logistic model.',[e1[0].id]);
 await flush(A);await synced(A,key,2);
 await bc.setOffline(false);await B.evaluate(()=>window.dispatchEvent(new Event('online')));await flush(B);
 await synced(B,key,3);await synced(A,key,3);
 for(const p of [A,B]){const x=await context(p,p1);assert.equal(x.trace.length,0);assert.match(x.text,/Not currently confirmed/);assert.doesNotMatch(x.text,/Poisson model|logistic model/);}
 const heads=await run(A,(s,c,m,b,j,k)=>s.getStore(k,[]).filter(e=>e.parents.length).map(e=>e.id),key);
 const resolved=await put(A,p1,'Use an adjusted Poisson model.',heads,false,'source1');
 await flush(A);await synced(B,key,4);
 assert.match((await context(B,p1)).text,/adjusted Poisson model/);
 await put(B,p1,'',[resolved.at(-1).id],true);await flush(B);await synced(A,key,5);
 assert.equal((await context(A,p1)).trace.length,0);
 const old=await run(A,(s,c,m,b,j,backup)=>b.inspectForRestore(backup,{replace:true}),backup);
 assert.ok(!old.plan.changes.some(x=>x.key===key),'old backup cannot revive withdrawn decision');
 console.log('PASS concurrent offline revisions retained; conflicting decisions withheld; explicit resolution and withdrawal propagated; old backup does not revive');
 // A stale offline revision cannot recreate a deleted project or its account copy.
 await bc.setOffline(true);await B.evaluate(()=>window.dispatchEvent(new Event('offline')));
 const last=await run(B,(s,c,m,b,j,k)=>s.getStore(k,[]).find(x=>x.withdrawn).id,key);
 await put(B,p1,'Offline revision after withdrawal.',[last]);
 await run(A,(s,c,m,b,j,id)=>j.deleteProject(id,{silent:true}),p1);
 await flush(A);
 await wait(A,(s,c,m,b,j,id)=>Boolean(s.getStore('droppedProjectsDone',{})[id]),'server project deletion',p1);
 await bc.setOffline(false);await B.evaluate(()=>window.dispatchEvent(new Event('online')));await flush(B);
 await wait(B,(s,c,m,b,j,{key,p1})=>!s.getStore('projects',[]).some(p=>p.id===p1)&&!s.getStore(key,null),'deleted project and stale edit removed on desktop',{key,p1});
 assert.equal((await context(B,p1)).text,'');
 assert.match((await context(B,p2)).text,/unrelated endpoint/);
 const deleted=await run(B,(s,c,m,b,j,backup)=>b.inspectForRestore(backup,{replace:true}),backup);
 assert.ok(deleted.plan.blocked.some(x=>x.key===key));assert.ok(!deleted.plan.changes.some(x=>x.key===key));
 // Signed-out account and a different account on the very same device.
 await run(B,async(s,c)=>c.signOutHere());
 assert.equal((await context(B,p2)).text,'');
 await open(B,true,otherEmail);
 await run(B,(s,c,m,b,j,p2)=>s.setStore('projects',[{id:p2,name:'Other account same ID',pathway:'enhance',updated:Date.now()}]),p2);
 assert.equal((await context(B,p2)).trace.length,0);
 assert.equal(await run(B,(s,c,m,b,j,p2)=>s.getStore('projectMemory:'+p2,[]).length,p2),0);
 const rejects=await run(B,async(s,c,m,b,j,backup)=>{try{await b.inspectForRestore(backup);return false;}catch(e){return /different account/.test(e.message);}},backup);
 assert.equal(rejects,true);
 console.log('PASS project deletion defeats stale offline write; remaining project untouched; deleted backup blocked; same-device account switch and foreign backup denied');
 }finally{await browser.close();}
})().catch(e=>{console.error('FAIL memory sync:',e.message);process.exit(1);});
