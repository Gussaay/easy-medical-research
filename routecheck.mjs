import { chromium } from 'playwright';
import fs from 'node:fs';
const stub = fs.readFileSync('/tmp/work/cloud-stub.js', 'utf8');
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript(() => {
  localStorage.setItem('era:account', JSON.stringify({ uid: 'u1', email: 'p@local' }));
  localStorage.setItem('era:cloud', JSON.stringify({ authChecked: true }));
  localStorage.setItem('era:settings', JSON.stringify({ lang: 'en', theme: 'light', onboarded: true }));
  localStorage.setItem('era:activeProject', JSON.stringify('p1'));
  localStorage.setItem('era:projects', JSON.stringify([{ id: 'p1', name: 'Orphanage growth study', pathway: 'develop', steps: [], manuscript: { name: 'paper.docx', analysis: { facts: { title: 'Growth faltering' }, design: { id: 'cross-sectional' }, kind: 'paper' } } }]));
  localStorage.setItem('era:manuscriptText:p1', JSON.stringify('Title\n\nAbstract\n\nBackground: x.\n\nReferences\n1. R.'));
});
await ctx.route('**/*', (r) => (/^http:\/\/localhost/.test(r.request().url()) ? r.continue() : r.abort()));
await ctx.route('**/src/lib/cloud.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: stub }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
const urls = ['#/publishing', '#/publishing?tab=journals', '#/publishing?tab=manuscript', '#/project/p1?stage=publishing', '#/module/publishing', '#/journal-fit'];
for (const u of urls) {
  await page.goto(`http://localhost:5173/preview.html${u}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const h1 = await page.locator('h1').first().innerText().catch(() => '(none)');
  const hash = await page.evaluate(() => location.hash);
  console.log(u.padEnd(34), '->', 'h1:', h1.replace(/\s+/g, ' ').slice(0, 40).padEnd(42), 'hash:', hash);
}
console.log('errors', JSON.stringify([...new Set(errors)].slice(0, 5)));
await browser.close();
