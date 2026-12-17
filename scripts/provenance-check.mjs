// Browser check of the provenance labels and the data step, at phone width.
// Run: npm i --no-save puppeteer-core && VITE_OFFLINE_DEMO=1 npx vite build &&
//      npx vite preview --port 4173 & node scripts/provenance-check.mjs
// (VITE_OFFLINE_DEMO is only for this check: it skips the sign-out on start so the
// seeded account stands with the network closed. Never build the app that way.)
// Serves the built app, seeds one project the way the account holds it after a
// reading and a reference check (kept, so showing it costs no AI call), and
// screenshots each surface that shows a stored reading or a stored verdict,
// then links a data file that was saved but never linked.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { analyseManuscript } from '../src/lib/manuscript.js';

const OUT = '/downloads/proof';
mkdirSync(OUT, { recursive: true });

const READ_AT = Date.parse('2026-12-17T20:10:00+02:00');   // the reading's own date
const CHECKED_AT = '2026-12-17T20:12:00Z';                  // the verdict's own date
const now = Date.now();
const P = 'p1';

const LINES = [
  ['h0', 'Zinc in childhood diarrhoea'],
  ['h1', 'Abstract'],
  ['p1', 'Zinc supplementation shortens acute diarrhoea in children under five in Khartoum. We enrolled 120 children and followed them for seven days.'],
  ['h2', 'Introduction'],
  ['p2', 'Acute diarrhoea remains a leading cause of death in children under five, and zinc is recommended by the WHO.'],
  ['h3', 'Methods'],
  ['p3', 'We randomised 120 children to zinc or placebo and measured the duration of diarrhoea in hours.'],
  ['h4', 'Results'],
  ['p4', 'The mean duration was 46 hours with zinc and 71 hours with placebo, a difference of 25 hours.'],
  ['h5', 'Discussion'],
  ['p5', 'Zinc shortened diarrhoea by about a day in this single centre.'],
  ['h6', 'References'],
  ['p6', '1. Smith J. Zinc for acute diarrhoea in children. Lancet. 2020;395:100-110.'],
];
const TEXT = LINES.map(([, o]) => o).join('\n');
const doc = { v: 1, at: now, paras: LINES.map(([id, o]) => ({ id, o })) };
const analysis = analyseManuscript(TEXT, { name: 'Malaz paper.pdf' });

const run = { provider: 'gemini', model: 'gemini-3.5-flash', pinned: 'gemini', pinnedModel: 'gemini-3.5-flash', version: 2, round: 0, at: READ_AT, replay: true, from: 'account' };
const unit = (key, title, ids) => ({
  key, top: key, title, kind: 'section', part: 1, parts: 1, ids, state: 'done', summary: '', items: [], error: '',
  rounds: 0, round: 0, at: READ_AT, by: 'gemini-3.5-flash', reused: true, run,
});
const review = {
  v: 2, at: now, status: 'done', doneAt: now,
  plan: { provider: 'gemini', model: 'gemini-3.5-flash', temperature: 0, seed: 20261217 },
  units: [unit('h1', 'Abstract', ['h1', 'p1']), unit('h2', 'Introduction', ['h2', 'p2']), unit('h3', 'Methods', ['h3', 'p3']), unit('h4', 'Results', ['h4', 'p4'])],
};

const project = {
  id: P, name: 'Zinc in childhood diarrhoea', pathway: 'enhance', createdAt: now - 86400000, updated: now,
  // Mid-step on purpose: the five research steps are done, so the current step is "paper" and
  // its step card, with its Done button, is the one on screen.
  guide: {
    start: 'draft', index: 5, help: [],
    log: ['references', 'claims', 'language', 'appraise', 'originality'].map((step, i) => ({ step, kind: 'done', at: now - (5 - i) * 600000 })),
  },
  manuscript: {
    name: 'Malaz paper.pdf', at: now - 3600000,
    checks: [{ state: 'verified', checkedAt: CHECKED_AT, record: { title: 'Zinc for acute diarrhoea', authors: [{ family: 'Smith', given: 'J' }], journal: 'Lancet', year: 2020, index: 'Crossref', titleMatched: true }, fields: [], index: 'Crossref', v: 2 }],
    analysis,
  },
};

const datasets = [
  { id: 'ds1', name: 'Malaz data', projectId: null, createdAt: now - 7200000, fields: [{ name: 'age', label: 'Age', type: 'number' }, { name: 'duration', label: 'Duration', type: 'number' }], records: Array.from({ length: 120 }, (_, i) => ({ id: `r${i}`, values: { age: 24 + (i % 30), duration: 40 + (i % 40) } })) },
  { id: 'ds2', name: 'Pilot data', projectId: null, createdAt: now - 7000000, fields: [{ name: 'x', label: 'X', type: 'number' }], records: [{ id: 'a', values: { x: 1 } }, { id: 'b', values: { x: 2 } }] },
];

const summaryItem = {
  id: 'sum1', kind: 'summary', key: 'doc:d1', cite: 'Malaz et al., 2026', title: 'Zinc in childhood diarrhoea (uploaded PDF)',
  sourceKind: 'pdf', provider: 'gemini', model: 'gemini-3.5-flash', at: READ_AT, createdAt: now - 3600000, answers: [], questions: ['What dose of zinc was used?'],
  parts: {
    aim: { value: 'Whether zinc shortens acute diarrhoea in children under five.', quote: 'Zinc supplementation shortens acute diarrhoea', page: 1, check: 'found' },
    design: { value: 'Randomised controlled trial.', quote: 'We randomised 120 children', page: 1, check: 'found' },
    participants: { value: '120 children under five.', quote: '120 children', page: 1, check: 'found' },
    findings: { value: 'Diarrhoea lasted 46 hours with zinc and 71 with placebo.', quote: 'The mean duration was 46 hours', page: 2, check: 'found' },
    limitations: { value: 'Single centre.', quote: '', page: null, check: 'not-found' },
    bottom: { value: 'Zinc shortened diarrhoea by about a day.', quote: '', page: null, check: 'opinion' },
  },
};

const seed = {
  settings: { lang: 'en', geminiKey: 'AIzaTESTKEY0000000000000000000000000', style: 'vancouver' },
  account: { uid: 'testuid0001', email: 'tester@example.com', name: 'Tester', status: 'active', plan: 'paid' },
  permTable: { useAi: true, review: true },
  projects: [project],
  activeProject: P,
  manuscripts: [{ id: P, doc, history: [], log: [{ at: now - 3600000, stage: 'start', label: 'Uploaded', words: 1180 }], review, updatedAt: now, docAt: now }],
  datasets,
  reading: [summaryItem],
  readingDocs: [{ id: 'd1', name: 'Malaz paper.pdf', title: 'Zinc in childhood diarrhoea', pages: ['Zinc supplementation shortens acute diarrhoea in children under five. We enrolled 120 children and followed them for seven days.', 'The mean duration was 46 hours with zinc and 71 hours with placebo.'], addedAt: now - 3600000 }],
  readingPick: ['d1'],
  library: [{
    id: `ref:${P}:1`, projectId: P, refNumber: 1, refState: 'verified', refCheckedAt: CHECKED_AT,
    raw: 'Smith J. Zinc for acute diarrhoea in children. Lancet. 2020;395:100-110.',
    title: 'Zinc for acute diarrhoea in children', authors: [{ family: 'Smith', given: 'J' }], journal: 'Lancet', year: 2020,
    tags: ['From my paper'], savedAt: now - 3600000, updatedAt: now,
  }],
};

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const log = (...a) => console.log(...a);

// Scroll the element that carries the label into the middle of the screen, so the
// screenshot shows it rather than the top of the page.
const shot = async (name, selector = '[data-provenance]') => {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, selector);
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log(`shot ${name} at ${selector}`);
};

const open = async (hash, name) => {
  await page.goto(`http://127.0.0.1:4173/#${hash}`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log(`--- ${name}: ${hash}`);
};

try {
  // The app signs out on start when no Firebase user is present, which would wipe the seeded
  // account on every load. The check runs with the network closed, so the sign-out write is
  // dropped and the seeded account stands: the pages then render from the seeded store only.
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith('http://127.0.0.1:4173') ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument((data) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(data)) localStorage.setItem(`era:${k}`, JSON.stringify(v));
  }, seed);

  // 1. The project's review panel (the paper's enhance page): the readings are replays.
  await open(`/project/${P}?stage=research`, '1-review-panel');
  await shot('1-review-panel-label');
  const panelText = await page.evaluate(() => document.body.innerText);
  log('has replay sentence:', /Shown again, not read now/.test(panelText));
  log('has model+date:', /read by gemini-3\.5-flash on 17 Dec/.test(panelText));
  log('has again control:', /Read the whole document again|Read it again/.test(panelText));

  // 2. Read papers with AI: the stored summary says when and by which model.
  await open('/read?open=papers,paper', '2-read-before');
  const picked = await page.evaluate(() => {
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'doc:d1'));
    if (!sel) return 'no select';
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'doc:d1');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return 'set';
  });
  log('summary paper picked:', picked);
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: `${OUT}/2-read-summary.png` });
  await shot('2-read-summary-label');
  const readText = await page.evaluate(() => document.body.innerText);
  log('summary replay sentence:', /Shown again, not read now/.test(readText));
  log('summary says model+date:', /read by gemini-3\.5-flash on 17 Dec/.test(readText));

  // 3. Library: the reference verdict keeps its date, and can be checked again here.
  await open('/library', '3-library-row');
  const libText = await page.evaluate(() => document.body.innerText);
  log('library verdict date:', /checked 17 Dec · kept from that check/.test(libText));
  const opened = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /Zinc for acute diarrhoea/.test(b.innerText));
    if (!btn) return 'no row';
    btn.click();
    return 'clicked';
  });
  log('paper sheet opened:', opened);
  await new Promise((r) => setTimeout(r, 900));
  await page.screenshot({ path: `${OUT}/3-library-sheet.png` });
  await shot('3-library-sheet-label');
  const sheetText = await page.evaluate(() => document.body.innerText);
  log('sheet verdict date:', /checked 17 Dec · kept from that check/.test(sheetText));
  log('sheet re-check control:', /Check this one again/.test(sheetText));

  // 5. The guard: pressing Done with a data file still unlinked stops the flow.
  await open(`/project/${P}?stage=paper`, '6-guard-before');
  const guard = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /Done, next step|Done, finish/.test(b.innerText));
    if (!btn) return 'no done button';
    if (btn.disabled) return 'done button disabled';
    btn.click();
    return 'clicked';
  });
  log('done clicked:', guard);
  await new Promise((r) => setTimeout(r, 900));
  await page.screenshot({ path: `${OUT}/7-guard.png` });
  await shot('7-guard-label', '[data-dataset-unlinked="true"]');
  // One more frame, lower, so the notice's own buttons are on screen and not under the bar.
  await page.evaluate(() => window.scrollBy(0, 420));
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${OUT}/7-guard-buttons.png` });
  const guardText = await page.evaluate(() => document.body.innerText);
  log('guard notice:', /not linked to this project/.test(guardText), /It is not for this paper/.test(guardText));
  log('GUARD TEXT:', (guardText.match(/You have a data file[\s\S]{0,200}/) || ['(none)'])[0].replace(/\n+/g, ' | '));
  // The step is still on the same step: the flow did not move on.
  log('still on the same step:', /Done, next step|Done, finish/.test(guardText));
  const notMine = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /It is not for this paper/.test(b.innerText));
    if (!btn) return 'no option';
    btn.click();
    return 'clicked';
  });
  log('not-for-this-paper clicked:', notMine);
  await new Promise((r) => setTimeout(r, 700));
  await page.screenshot({ path: `${OUT}/8-guard-answered.png` });
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('era:projects') || '[]')[0]?.dataDeclined ?? null);
  log('dataDeclined stored:', after);
  // 4. The data step: a data file saved but never linked is named, then linked.
  await open(`/project/${P}?stage=research`, '4-data-offer');
  await shot('4-data-offer-label', '[data-dataset-unlinked="true"]');
  const offerText = await page.evaluate(() => document.body.innerText);
  log('DATA CARD TEXT:', (offerText.match(/Your data file[\s\S]{0,160}/) || ['(none)'])[0].replace(/\n+/g, ' | '));
  log('data offer names the file:', /A data file is saved here but linked to no project/.test(offerText), /Malaz data/.test(offerText));
  const linked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /Link .*Malaz data/.test(b.innerText));
    if (!btn) return 'no link button';
    btn.click();
    return 'clicked';
  });
  log('link clicked:', linked);
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: `${OUT}/5-data-linked.png` });
  const afterText = await page.evaluate(() => document.body.innerText);
  log('AFTER LINK:', (afterText.match(/Your data[\s\S]{0,120}/) || ['(none)'])[0].replace(/\n+/g, ' | '));
  log('linked now:', /Your data: Malaz data/.test(afterText), /120 records/.test(afterText));
  const stored = await page.evaluate(() => ({
    dataId: JSON.parse(localStorage.getItem('era:projects') || '[]')[0]?.dataId || null,
    guideStart: JSON.parse(localStorage.getItem('era:projects') || '[]')[0]?.guide?.start || null,
  }));
  log('project now:', JSON.stringify(stored));

} finally {
  await browser.close();
}
