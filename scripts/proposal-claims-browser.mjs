// Offline browser regression on the same Proposal entry point. All external
// requests are intercepted; no production data, real credentials or model spend.
import {createServer} from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage(), errors=[],calls=[];page.setDefaultTimeout(60000);
 page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:390,height:844});
 await page.setRequestInterception(true);
 page.on('request',async r=>{
  const u=new URL(r.url());
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(u.hostname==='generativelanguage.googleapis.com'){
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type'};
   if(r.method()==='OPTIONS')return r.respond({status:204,headers});
   const prompt=JSON.parse(r.postData()||'{}').contents?.[0]?.parts?.[0]?.text||'';
   calls.push(prompt);
   const reply=prompt.includes('Write the literature review section')?{sections:[{h:'Audit and assessment',s:[{t:'The audit focused on selected cases and suggested improvements, but it does not provide systematic adherence data',src:[{n:1,q:'The audit focused on selected cases and suggested improvements.',p:null}]},{t:'Staff participated in a training programme during the study period',src:[{n:2,q:'Staff participated in a training programme during the study period.',p:null}]}]}]}:{claims:[]};
   await new Promise(r=>setTimeout(r,700));
   return r.respond({status:200,headers,contentType:'application/json',body:JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(reply)}]}}]})});
  }
  return r.abort();
 });
 await page.goto(origin+'/scripts/proposal-claims-browser.html#/proposal?project=fixture-claims&step=known',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForSelector('[data-proposal-step=known]');
 assert.match(await page.$eval('body',e=>e.innerText),/Finding and research-gap inference/);
 await page.locator('::-p-text(Check exact wording locally)').click();
 await page.waitForFunction(()=>document.querySelector('[data-unread]')?.innerText.includes('The training improved every outcome'));
 assert.match(await page.$eval('body',e=>e.innerText),/Finding supported; keep the citation/);
 assert.match(await page.$eval('[data-unread]',e=>e.innerText),/Synthetic rural training comparison/);
 assert.equal(calls.length,0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.locator('::-p-text(Write it again from my papers)').click();
 await page.waitForSelector('[data-free-ai-tool]');
 await page.locator('::-p-text(Yes, send authorised de-identified text)').click();
 await page.waitForFunction(()=>{const p=JSON.parse(localStorage.getItem('era:proposals')||'[]')[0];return p?.litInfo?.checked>=1;},{timeout:30000});
 assert.match(await page.$eval('body',e=>e.innerText),/Source finding|Checking factual claims|Draft generated/);
 // The source-backed draft is already saved, independently of the semantic pass.
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('era:proposals'))[0]);
 assert.match(saved.chain.f.known,/Audit and assessment/);
 assert.ok(calls.length>=1);
 assert.equal(await page.$('[data-working]'),null);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);
 console.log('PASS actual Proposal route: mixed claim, local-only, exact unverified sentence and paper, source-backed draft saved, no duplicate spinner, mobile layout; all external requests mocked.');
}finally{await browser.close();await server.close();}
