import {createServer} from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[],requests=[];
try{
 const page=await browser.newPage();
 await page.setRequestInterception(true);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{
   const u=new URL(r.url());if(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')return r.continue();
   if(u.hostname==='eutils.ncbi.nlm.nih.gov'){
     requests.push(u.href);
     return r.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({esearchresult:{idlist:[]}})});
   }
   if(u.hostname==='api.openalex.org'){
     requests.push(u.href);
     const n=2026;
     const words='A cohort of newborns in Sudan compared mortality with and without neonatal sepsis'.split(' ');
     const index={};words.forEach((w,i)=>(index[w]??=[]).push(i));
     return r.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({results:[{id:'https://openalex.org/WQA',doi:'https://doi.org/10.1234/qa-public',title:'Neonatal sepsis mortality in Sudan',publication_year:n,abstract_inverted_index:index,authorships:[],primary_location:{source:{display_name:'QA Journal'}},is_retracted:false,ids:{pmid:'https://pubmed.ncbi.nlm.nih.gov/12345678'}},{id:'https://openalex.org/WRETRACTED',doi:'https://doi.org/10.1234/qa-retracted',title:'Retracted neonatal sepsis mortality study',publication_year:n,abstract_inverted_index:index,authorships:[],is_retracted:true}]})});
   }
   return r.abort();
 });
 const go=async(stage,id='qa-A')=>{
   await page.goto(origin+'/scripts/research-quality-browser.html#/project/'+id+'?stage='+stage);
   await page.waitForSelector('[data-research-quality]');
 };
 const open=async(id)=>{const sel='[data-research-quality="'+id+'"]';await page.waitForSelector(sel);await page.click(sel+' summary');return sel;};
 const over=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 await page.setViewport({width:390,height:844});
 await go('question');let sel=await open('idea');
 await page.type(sel+' input[placeholder="e.g. neonatal sepsis mortality predictors"]','neonatal sepsis');
 await page.locator('::-p-text(Search both indexes)').click();
 await page.waitForSelector('[data-quality-idea-results]',{timeout:30000});
 assert.match(await page.$eval('[data-quality-idea-results]',e=>e.innerText),/Neonatal sepsis mortality in Sudan/);
 assert.ok(requests.some(r=>r.includes('from_publication_date')));
 assert.match(await page.$eval('[data-quality-idea-results]',e=>e.innerText),/Retracted or retraction notice — excluded/);
 assert.equal(await over(),false);
 if(process.env.QUALITY_SCREENSHOTS)await page.screenshot({path:process.env.QUALITY_SCREENSHOTS+'/idea-validator-mobile.png',fullPage:true});
 await go('proposal');sel=await open('protocol');
 await page.locator('::-p-text(Check the protocol)').click();await page.waitForSelector('[data-quality-protocol-results]');
 assert.match(await page.$eval('[data-quality-protocol-results]',e=>e.innerText),/blockers/);
 assert.equal(await over(),false);
 if(process.env.QUALITY_SCREENSHOTS)await page.screenshot({path:process.env.QUALITY_SCREENSHOTS+'/protocol-gate-mobile.png',fullPage:true});
 await go('literature');sel=await open('evidence');
 const text=await page.$eval(sel,e=>e.innerText);assert.match(text,/Project A source/);assert.doesNotMatch(text,/Project B confidential/);
 assert.match(text,/Identity: unchecked/);assert.match(text,/Claim: no-claim/);
 const watch=await open('watch');
 await page.type(watch+' input[placeholder="neonatal sepsis mortality predictors"]','neonatal sepsis mortality');
 assert.equal(await page.$eval(watch+' button.btn-primary',e=>e.disabled),true);
 await page.click(watch+' input[type=checkbox]');await page.locator('::-p-text(Start watching this project)').click();
 await page.waitForFunction(()=>document.querySelector('[data-research-quality=watch]').innerText.includes('0 newly seen'),{timeout:30000});
 assert.equal(await over(),false);
 if(process.env.QUALITY_SCREENSHOTS)await page.screenshot({path:process.env.QUALITY_SCREENSHOTS+'/evidence-watch-mobile.png',fullPage:true});
 await go('write');await open('reviewer');await page.locator('::-p-text(Review current manuscript)').click();
 await page.waitForSelector('[data-quality-review-results]');
 assert.match(await page.$eval('[data-quality-review-results]',e=>e.innerText),/percentage does not match/);
 assert.equal(await over(),false);
 await page.setViewport({width:1280,height:900});await go('publish');await open('reviewer');await page.locator('::-p-text(Review current manuscript)').click();
 assert.equal(await over(),false);
 if(process.env.QUALITY_SCREENSHOTS)await page.screenshot({path:process.env.QUALITY_SCREENSHOTS+'/reviewer-desktop.png',fullPage:true});
 await go('literature','qa-B');await open('evidence');let b=await page.$eval('[data-research-quality=evidence]',e=>e.innerText);
 assert.match(b,/Project B confidential/);assert.doesNotMatch(b,/Project A source/);
 await open('watch');assert.match(await page.$eval('[data-research-quality=watch]',e=>e.innerText),/Start watching this project/);
 await go('literature','qa-A');await open('watch');assert.match(await page.$eval('[data-research-quality=watch]',e=>e.innerText),/neonatal sepsis mortality/);
 await page.locator('::-p-text(Stop watch)').click();await page.waitForFunction(()=>document.querySelector('[data-research-quality=watch]').innerText.includes('Start watching this project'));
 assert.deepEqual(errors,[]);
 console.log('PASS actual Project route all five features, mocked PubMed/OpenAlex, explicit opt-in, baseline, persisted stop, project isolation, phone and desktop no horizontal overflow; no external traffic.');
}finally{await browser.close();await server.close();}
