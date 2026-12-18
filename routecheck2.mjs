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
const probe = async (u) => {
  await page.goto(`http://localhost:5173/preview.html${u}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const h1 = await page.locator('h1').first().innerText().catch(() => '(none)');
  const active = await page.locator('button.chip.bg-brand-700').first().innerText().catch(() => '(none)');
  const hash = await page.evaluate(() => location.hash);
  return { u, h1: h1.replace(/\s+/g, ' ').slice(0, 34), active: active.trim(), hash };
};
const urls = ['#/publishing', '#/publishing?tab=journals', '#/publishing?tab=manuscript', '#/publishing?tab=tracker', '#/publishing/manuscript', '#/module/publishing', '#/module/publishing?tool=tracker', '#/project/p1?stage=publishing', '#/journal-fit'];
for (const u of urls) {
  const r = await probe(u);
  console.log(`${r.u.padEnd(32)} h1=${r.h1.padEnd(34)} tab=${r.active.padEnd(14)} hash=${r.hash}`);
}
// screenshots of the three tabs reached by deep link
for (const [u, name] of [['#/publishing?tab=journals', '50-journals'], ['#/publishing?tab=manuscript', '51-manuscript'], ['#/publishing?tab=tracker', '52-tracker'], ['#/module/publishing', '53-module-redirect']]) {
  await page.goto(`http://localhost:5173/preview.html${u}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `/downloads/era-shots4/${name}.png` });
}
// tab click updates the address
await page.goto('http://localhost:5173/preview.html#/publishing?tab=journals', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
await page.getByRole('button', { name: 'Manuscript', exact: true }).first().click();
await page.waitForTimeout(600);
console.log('after clicking Manuscript, hash =', await page.evaluate(() => location.hash));
await page.screenshot({ path: '/downloads/era-shots4/54-tab-click.png' });
// back returns to Publishing after leaving it
await page.goto('http://localhost:5173/preview.html#/publishing?tab=journals', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.evaluate(() => { location.hash = '#/library'; });
await page.waitForTimeout(900);
await page.goBack();
await page.waitForTimeout(1200);
console.log('after Back, hash =', await page.evaluate(() => location.hash), 'h1 =', (await page.locator('h1').first().innerText().catch(() => '(none)')).replace(/\s+/g, ' ').slice(0, 30));
console.log('errors', JSON.stringify([...new Set(errors)].slice(0, 4)));
await browser.close();
