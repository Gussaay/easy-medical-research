// Synthetic local browser coverage of the actual proposal/editor/export entry point.
import {createServer} from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unzipSync,strFromU8} from 'fflate';
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false}});
await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
const folder=await mkdtemp(join(tmpdir(),'document-qa-'));
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage(),errors=[];page.setDefaultTimeout(45000);
 await page.setViewport({width:390,height:844});page.on('pageerror',e=>errors.push(e.message));
 await page.setRequestInterception(true);page.on('request',r=>{const u=new URL(r.url());if(u.origin===origin||['data:','blob:'].includes(u.protocol))r.continue();else r.abort();});
 const session=await page.createCDPSession();await session.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
 await page.goto(origin+'/scripts/document-activity-browser.html#/proposal?project=doc-fixture&step=document',{waitUntil:'domcontentloaded'});
 await page.waitForSelector('[data-proposal-document-editor]');console.log('proposal ready');
 assert.equal(await page.$('dialog[open] [data-proposal-setup]'),null,'direct document route does not block existing work');
 assert.ok(await page.$('[data-proposal-settings]'),'Setup remains accessible from the document phase');
 await page.locator('::-p-text(Open proposal editor)').click();
 await page.waitForSelector('dialog[open]');console.log('editor ready');await page.locator('::-p-text(Edit section)').click();
 const draft='Edited background wording. All citations retain their source.';
 await page.locator('textarea[aria-label="Edit section text"]').fill(draft);
 await page.locator('::-p-text(Save tracked change)').click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('era:proposals'))[0].sectionReviews?.['section:background']?.draft?.includes('Edited background'));
 assert.match(await page.evaluate(()=>JSON.parse(localStorage.getItem('era:proposals'))[0].sections.background),/Original background/);console.log('pending suggestion stored');
 await page.$eval('dialog[open] button[aria-label="Close"]',b=>b.click());
 await page.locator('::-p-text(Open proposal editor)').click();
 await page.waitForSelector('dialog[open] ins');
 await page.evaluate(()=>[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent.trim()==='Accept').click());console.log('accepted');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('era:proposals'))[0].sections.background.includes('Edited background'));
 await page.$eval('dialog[open] button[aria-label="Close"]',b=>b.click());
 await page.$eval('[data-documents] li:first-child button',b=>b.click());
 await page.waitForSelector('[data-download-status="handed_off"]');console.log('export sent to browser');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('era:exportActivity'))[0].retainedId);
 let file;for(let i=0;i<80;i++){file=(await readdir(folder)).find(x=>x.endsWith('.docx'));if(file)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(file,'browser receives an actual Word file');
 const docx=unzipSync(await readFile(join(folder,file)));const xml=strFromU8(docx['word/document.xml']);
 assert.match(xml,/Edited background wording/);assert.match(xml,/Original extra content/);
 await page.$eval('[data-documents] li:nth-child(2) button',b=>b.click());
 await page.waitForFunction(()=>{const r=JSON.parse(localStorage.getItem('era:exportActivity'))[0];return r?.name.endsWith('.pdf')&&r.status==='handed_off'&&r.retainedId;});
 let pdf;for(let i=0;i<80;i++){pdf=(await readdir(folder)).find(x=>x.endsWith('.pdf'));if(pdf)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(pdf,'browser receives an actual PDF');
 assert.equal((await readFile(join(folder,pdf))).subarray(0,5).toString(),'%PDF-');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.goto(origin+'/scripts/document-activity-browser.html#/files',{waitUntil:'domcontentloaded'});
 await page.waitForSelector('[data-project-files="2"]');
 assert.ok(await page.$('[data-download-status="handed_off"]'));
 assert.deepEqual(errors,[]);
 console.log('PASS mobile proposal route: tracked draft persists; accept updates canonical text; actual Word download contains edited and imported content and valid PDF bytes; local versions retained and visible in Project files; no external network.');
} catch(e) { console.error(e); throw e; } finally {await browser.close();await server.close();await rm(folder,{recursive:true,force:true});}
