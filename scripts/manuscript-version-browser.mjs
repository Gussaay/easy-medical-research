// Browser regression: tests the actual editor entry point with invented data.
// No production requests, accounts, storage or server resources.
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';

const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true},configFile:undefined});
await server.listen();
const port=server.httpServer.address().port;
const origin='http://127.0.0.1:'+port;
const dir=await mkdtemp(join(tmpdir(),'manuscript-browser-'));
const file=join(dir,'revision.docx');
await writeFile(file,zipSync({'word/document.xml':strToU8('<w:document><w:body><w:p><w:r><w:t>Methods</w:t></w:r></w:p><w:p><w:r><w:t>We included 130 children.</w:t></w:r></w:p><w:p><w:r><w:t>Results</w:t></w:r></w:p><w:p><w:r><w:t>13 died.</w:t></w:r></w:p></w:body></w:document>')}));
const browser=await puppeteer.launch({ executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium', args:['--no-sandbox'] });
try {
  const page=await browser.newPage();
  await page.setViewport({width:390,height:844});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request',r=>{const u=new URL(r.url());return u.origin===origin||u.protocol==='data:'||u.protocol==='blob:'?r.continue():r.abort();});
  await page.goto(origin+'/scripts/manuscript-version-browser.html');
  await page.waitForSelector('[data-open-doc]');
  await page.click('[data-open-doc]');
  const direct='button[aria-label="Versions and writing history"]';
  await page.waitForSelector(direct);
  await page.click(direct);
  await page.waitForSelector('dialog[aria-label="Versions and writing history"][open]');
  await page.type('input[placeholder="Stage, e.g. Sent to supervisor"]','After edit');
  await page.locator('::-p-text(Save this draft)').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('dialog[open] li')].some(e=>e.innerText.includes('After edit')));
  await page.locator('::-p-text(Compare versions)').click();
  await page.waitForSelector('[data-testid="version-comparison"]');
  const beforeKey=await page.$eval('select[aria-label="Before"]',el=>[...el.options].find(o=>o.textContent.includes('Before edit')).value);
  await page.select('select[aria-label="Before"]',beforeKey);
  const marked='[data-testid="version-word-diff"]';
  await page.waitForSelector(marked+' ins');
  const markedText=await page.$eval(marked,el=>[el.querySelector('del')?.textContent,el.querySelector('ins')?.textContent]);
  assert.deepEqual(markedText,['120','125']);
  await page.locator('::-p-text(Before / after)').click();
  await page.waitForFunction(()=>document.querySelector('[data-testid="version-comparison"]').innerText.includes('We included 120 children.') && document.querySelector('[data-testid="version-comparison"]').innerText.includes('We included 125 children.'));
  await page.locator('::-p-text(Show changes)').click();
  const upload=await page.$('input[aria-label="Choose comparison file"]');
  await upload.uploadFile(file);
  await page.waitForFunction(()=>document.querySelector('[data-testid="version-comparison"]').innerText.includes('File loaded for comparison only'));
  assert.match(await page.$eval('select[aria-label="After"]',el=>el.options[el.selectedIndex].textContent),/revision.docx/);
  const original=await page.evaluate(async()=>{const m=await import('/src/lib/manudoc.js');return m.getManuscriptText('qa-manuscript')});
  assert.match(original,/125 children/); // comparison never changed the current manuscript
  assert(!original.includes('130 children'));
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].every(x=>x.scrollWidth<=x.clientWidth+1)),true);
  await page.setViewport({width:1280,height:800});
  await page.locator('::-p-text(Saved versions)').click();
  await page.click('dialog[aria-label="Versions and writing history"] button[aria-label="Close"]');
  await page.click('button[aria-label="Download"]');
  await page.waitForSelector('[data-testid="download-panel"]');
  await page.locator('::-p-text(Word file, clean)').click();
  await page.waitForFunction(()=>document.querySelector('[data-testid="download-panel"]').innerText.includes('No file was downloaded'));
  assert.match(await page.$eval('[data-testid="download-panel"]',el=>el.innerText),/Rebuild clean Word/);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile / desktop manuscript editor, version snapshot, visual word diff, read-only external DOCX, explicit missing-layout export guard.');
} finally {await browser.close(); await server.close(); await rm(dir,{recursive:true,force:true});}
