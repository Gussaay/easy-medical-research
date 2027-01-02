// Offline mobile test of actual Proposal route, no production account or real model calls.
import {createServer} from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const fixtureDir=await mkdtemp(join(tmpdir(),'emr-proposal-phase-'));
const fixture=join(fixtureDir,'guideline.txt');
const example=join(fixtureDir,'sample.txt');
await writeFile(example,'Example only: Background and methodology.');
await writeFile(fixture,'Font: Times New Roman, body font size 12 point.\nLine spacing 1.5.\nAll margins 2.5 cm.\nIntroduction\nMethods\nReferences\n');
const server=await createServer({server:{host:'127.0.0.1',port:Number(process.env.PROPOSAL_TEST_PORT||0),strictPort:true,hmr:false}});await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
let page;
try{
  page=await browser.newPage();page.setDefaultTimeout(90000);await page.setViewport({width:390,height:844});
  const errors=[],network=[];page.on('pageerror',e=>errors.push(e.message));await page.setRequestInterception(true);
  page.on('request',request=>{const u=new URL(request.url());if(u.origin===origin||['data:','blob:'].includes(u.protocol))return request.continue();network.push(u.href);return request.abort();});
  await page.goto(origin+'/scripts/proposal-search-browser.html#/proposal?project=proposal-search-fixture&step=idea',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForSelector('[data-proposal-phase=question]');
  assert.equal(await page.$$eval('nav[aria-label="Proposal phases"] button',b=>b.length),4);
  assert.equal(await page.$eval('body',e=>e.innerText.includes('Zinc (leave empty if none)')),false);
  await page.waitForSelector('dialog[open] [data-proposal-setup]');
  assert.equal(await page.$eval('[data-proposal-setup] select:nth-of-type(1)',e=>e.value),'thesis');
  assert.equal(await page.$$eval('[data-proposal-setup] select',es=>es[1].value),'descriptive');
  assert.equal(await page.$eval('body',e=>e.innerText.includes('Upload the guideline')),true);
  assert.ok(await page.$('[data-testid=guide-proposal]'));
  if(process.env.PROPOSAL_QA_DIR)await page.screenshot({path:join(process.env.PROPOSAL_QA_DIR,'proposal-setup-mobile.png')});
  const guide=await page.$('[data-testid=guide-proposal]');
  await guide.uploadFile(fixture);
  await page.waitForSelector('[data-guide=read]');
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-guide=read] button')].some(b=>b.textContent.trim()==='Use it'));
  await page.$eval('[data-guide=read]',el=>[...el.querySelectorAll('button')].find(b=>b.textContent.trim()==='Use it').click());
  await page.waitForSelector('[data-guide=used]');console.log('Guideline saved');
  await (await page.$('[data-testid=proposal-example]')).uploadFile(example);
  await page.waitForFunction(()=>document.querySelector('[data-proposal-setup]').innerText.includes('sample.txt'));
  await page.click('[data-proposal-setup-save]');
  await page.waitForFunction(()=>!document.querySelector('dialog[open] [data-proposal-setup]'));
  assert.deepEqual(await page.$$eval('[data-proposal-phase=question] [data-proposal-step]',es=>es.map(e=>e.dataset.proposalStep)),['idea','question']);
  assert.equal(await page.$('[data-proposal-phase=question] [data-testid=guide-proposal]'),null);
  assert.deepEqual(await page.$$eval('[data-question-parts] textarea',es=>es.map(e=>e.parentElement.parentElement.innerText.split('\n')[0])),['P · Population','O · Outcome or measure','Setting and time (if known)']);
  assert.equal(await page.$eval('[data-proposal-phase=question]',e=>e.innerText.includes('Why does it matter here?')),false);
  const fieldOrder=await page.$$eval('[data-proposal-step=question] label',es=>es.map(e=>e.innerText));
  assert.ok(fieldOrder.findIndex(x=>x.includes('Working title')) < fieldOrder.findIndex(x=>x.includes('Your research question')));
  if(process.env.PROPOSAL_QA_DIR)await page.screenshot({path:join(process.env.PROPOSAL_QA_DIR,'proposal-phase-1-mobile.png')});
  // Reproduce exact reported failure: an existing marked-up review opens DocView on Next.
  await page.evaluate(async()=>{const s=await import('/src/lib/store.js');const m=await import('/src/lib/proposalchain.js');const p=s.getStore('proposals',[])[0];s.setStore('proposals',[m.setFields(p,{why:'Existing problem narrative from the user.',known:'### Background\nSynthetic existing literature review.'},[])]);});

  const actual=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('era:proposals')||'[]'));
  const before=await actual();assert.equal(before.length,1);assert.deepEqual(before[0].chain.ok,{});
  const reviewButton=await page.$eval('[data-proposal-phase=question]',e=>{const b=[...e.querySelectorAll('button')].find(b=>b.textContent.includes('Save & continue'));return b?{disabled:b.disabled,text:b.textContent}:null;});
  assert.ok(reviewButton&&!reviewButton.disabled,JSON.stringify(reviewButton));
  await page.$eval('[data-proposal-phase=question]',e=>[...e.querySelectorAll('button')].find(b=>b.textContent.includes('Save & continue')).click());
  await page.waitForSelector('[data-proposal-phase=background]');console.log('Question phase confirmed');
  assert.deepEqual(await page.$$eval('[data-proposal-phase=background] [data-proposal-step]',es=>es.map(e=>e.dataset.proposalStep)),['gap','known','aims']);
  await page.waitForSelector('[role=document][aria-label="Your literature review"]');
  assert.match(await page.$eval('[role=document][aria-label="Your literature review"]',e=>e.innerText),/Synthetic existing literature review/);
  assert.equal(await page.$eval('[data-proposal-step=gap] textarea',e=>e.value),'Existing problem narrative from the user.');
  assert.equal(await page.$$eval('[data-proposal-step=gap] textarea',e=>e.length),4);
  if(process.env.PROPOSAL_QA_DIR)await page.screenshot({path:join(process.env.PROPOSAL_QA_DIR,'proposal-background-mobile.png')});
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForSelector('[role=document][aria-label="Your literature review"]');
  assert.equal(await page.$('dialog[open] [data-proposal-setup]'),null);
  assert.equal(await page.$eval('[data-proposal-step=gap] textarea',e=>e.value),'Existing problem narrative from the user.');

  assert.equal(await page.$eval('body',e=>e.innerText.includes('Save & continue')),true);
  const confirmed=await actual();assert.deepEqual(Object.keys(confirmed[0].chain.ok).sort(),['idea','question']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(network.filter(x=>x.includes('generativelanguage')).length,0);
  assert.deepEqual(errors,[]);
  console.log('PASS actual mobile Proposal: four phases, setup modal, saved guideline/example, idea first, descriptive framework, one phase confirmation, structured justification, marked-up literature rendering and reload, no model calls.');
}catch(e){if(page)console.error('Proposal mobile fixture:',(await page.$eval('body',x=>x.innerText).catch(()=>'' )).slice(0,2500));throw e;}
finally{await browser.close();await server.close();await rm(fixtureDir,{recursive:true,force:true});}
