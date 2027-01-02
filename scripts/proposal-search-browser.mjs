import {createServer} from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
const server=await createServer({server:{host:'127.0.0.1',port:Number(process.env.PROPOSAL_TEST_PORT||0),strictPort:true}});
await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
const requests=[],errors=[];
const fake=(i)=>({id:String(1000+i),source:'MED',pmid:String(1000+i),doi:'10.1234/qa'+i,pmcid:i===0?'PMC123456':'',title:i===0?'Perinatal care among neonates: open research':i===1?'Perinatal care among neonates: restricted citation':i===2?'Perinatal care among neonates: metadata only':'Maternal services and newborn care candidate '+i,pubYear:'2026',isOpenAccess:i===0?'Y':'N',abstractText:i===2?'':i<3?'Perinatal care among neonates in an audit of 300 infants. This is a synthetic abstract.':'The paper considers maternal and newborn services in another setting.',journalTitle:'QA journal',authorList:{author:[{lastName:'Tester',initials:'A'}]},pubTypeList:{pubType:['Journal Article']}});
try{
 const page=await browser.newPage();await page.setViewport({width:390,height:844});
 page.on('pageerror',e=>errors.push(e.message));await page.setRequestInterception(true);
 page.on('request',r=>{
  const u=new URL(r.url());if(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')return r.continue();
  const respond=(data,mime='application/json')=>r.respond({status:200,contentType:mime,headers:{'access-control-allow-origin':'*'},body:mime==='application/json'?JSON.stringify(data):data});
  if(u.hostname==='eutils.ncbi.nlm.nih.gov'){
   requests.push(u.href);
   if(u.pathname.endsWith('esearch.fcgi'))return respond({esearchresult:{count:'0',idlist:[]}});
   return respond({});
  }
  if(u.hostname==='www.ebi.ac.uk'){
   requests.push(u.href);
   if(u.pathname.includes('fullTextXML'))return respond('<article><body><sec><title>Methods</title><p>This is an authorized synthetic open access body, accessible in the app.</p></sec><sec><title>Results</title><p>Test result.</p></sec></body></article>','text/xml');
   const q=u.searchParams.get('query')||'';
   if(q.includes('EXT_ID:1000'))return respond({resultList:{result:[fake(0)]}});
   if(q.includes('EXT_ID:1001'))return respond({resultList:{result:[fake(1)]}});
   if(u.searchParams.get('cursorMark')==='next')return respond({hitCount:24,nextCursorMark:'next',resultList:{result:[fake(20),fake(21),fake(22),fake(23)]}});
   return respond({hitCount:24,nextCursorMark:'next',resultList:{result:Array.from({length:20},(_,i)=>fake(i))}});
  }
  return r.abort();
 });
 await page.goto(origin+'/scripts/proposal-search-browser.html#/proposal?project=proposal-search-fixture&step=known',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForSelector('[data-proposal-step=known]');
 await page.waitForSelector('dialog[open] [data-proposal-setup]');
 await page.click('[data-proposal-setup-save]');
 await page.waitForFunction(()=>!document.querySelector('dialog[open] [data-proposal-setup]'));
 assert.match(await page.$eval('body',e=>e.innerText),/perinatal care AND newborn AND Sudan/);
 assert.match(await page.$eval('body',e=>e.innerText),/quality of care AND EmONC AND Sudan/);
 await page.locator('::-p-text(Search PubMed and Europe PMC)').click();
 await page.waitForSelector('[data-proposal-search-results=exact]');
 const exact='[data-proposal-search-results=exact]';
 assert.equal(await page.$$eval(exact+' [data-proposal-paper]',r=>r.length),20);
 assert.match(await page.$eval(exact,e=>e.innerText),/No open full text indexed/);
 assert.match(await page.$eval(exact,e=>e.innerText),/Related candidate/);
 assert.match(await page.$eval(exact,e=>e.innerText),/Metadata only/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const first=await page.$(exact+' [data-proposal-paper]');
 await first.$$eval('button',bs=>bs.find(b=>b.textContent.includes('Read inside app')).click());
 await page.waitForSelector('[data-proposal-reader]');
 await page.locator('::-p-text(Check and read lawful open text)').click();
 await page.waitForSelector('[data-proposal-fulltext]');
 assert.match(await page.$eval('[data-proposal-fulltext]',e=>e.innerText),/authorized synthetic open access body/);
 if(process.env.PROPOSAL_QA_DIR)await page.screenshot({path:process.env.PROPOSAL_QA_DIR+'/proposal-open-reader.png'});
 await page.locator('::-p-text(Close reader)').click();
 const closed=(await page.$$(exact+' [data-proposal-paper]'))[1];
 await closed.$$eval('button',bs=>bs.find(b=>b.textContent.includes('Read inside app')).click());
 await page.locator('::-p-text(Check and read lawful open text)').click();
 await page.waitForFunction(()=>document.querySelector('[data-proposal-reader]')?.innerText.includes('Full text unavailable in this reader'));
 assert.equal(requests.filter(x=>x.includes('fullTextXML')).length,1);
 if(process.env.PROPOSAL_QA_DIR)await page.screenshot({path:process.env.PROPOSAL_QA_DIR+'/proposal-restricted-reader.png'});
 await page.locator('::-p-text(Close reader)').click();
 await page.locator('::-p-text(Load next database page)').click();
 await page.waitForFunction(()=>document.querySelector('[data-proposal-search-results=exact]').innerText.includes('24 distinct retrieved records'));
 assert.equal(await page.$$eval(exact+' [data-proposal-paper]',r=>r.length),24);
 assert.ok(requests.some(x=>x.includes('cursorMark=next')));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const btn=await page.$(exact+' [data-proposal-paper] button');await btn.click();
 await page.waitForFunction(()=>document.querySelector('[data-proposal-search-results=exact]').innerText.includes('Kept'));
 assert.doesNotMatch(await page.$eval('body',e=>e.innerText),/Unrelated other project private paper/);
 await page.setViewport({width:1280,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);
 console.log('PASS actual Proposal route: 20 initial / 24 retrieved after pagination, restricted + metadata candidates, open reader, restricted denial (no full XML request), keep/scoped data and mobile/desktop layout.');
}finally{await browser.close();await server.close();}
