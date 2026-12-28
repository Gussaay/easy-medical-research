// Phone + web sync check, end to end, against the Firebase emulators.
//   1. firebase emulators:start --only auth,firestore   (uses firestore.rules)
//   2. VITE_FIREBASE_EMULATOR=1 npx vite --port 5199 --strictPort
//   3. node scripts/sync-e2e.cjs /tmp
// A phone and a computer sign in to one account; the script checks the paper
// text reaches the computer, a new project shows up live, and edits made while
// one side is offline are merged (renames kept, deletes carried over).
const assert = require('node:assert/strict');
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const S = process.argv[2] || '/tmp';
const EMAIL = `sync${Date.now()}@example.com`;
const URL = 'http://localhost:5199/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
  const webCtx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
  // No real accounts or providers: restrict network access to local emulators.
  for (const context of [phoneCtx, webCtx]) await context.route('**/*', route => {
    const host = new global.URL(route.request().url()).hostname;
    return ['localhost', '127.0.0.1'].includes(host) ? route.continue() : route.abort();
  });
  const A = await phoneCtx.newPage(); const B = await webCtx.newPage();
  for (const p of [A, B]) p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const store = (p, fn, arg) => p.evaluate(async ([fn, arg]) => { const s = await import('/src/lib/store.js'); const c = await import('/src/lib/cloud.js'); return eval(fn)(s, c, arg); }, [fn.toString(), arg]);
  const waitFor = async (p, fn, label, t = 20000) => { const end = Date.now() + t; while (Date.now() < end) { if (await store(p, fn)) return true; await sleep(300); } throw new Error('timeout: ' + label); };
  const pill = (p) => p.evaluate(() => [...document.querySelectorAll('a[title]')].map((a) => a.title).find((t) => /device|account|Offline/.test(t)) || '');
  const quiet = (s) => { const st = s.getStore('syncState', {}); return s.getStore('cloud', {}).lastSync && !Object.values(st).some((x) => x.dirty) && !s.getStore('cloud', {}).busy; };

  await A.goto(URL); await A.waitForLoadState('networkidle');
  await store(A, (s) => { s.setStore('projects', [{ id: 'p1', name: 'Thesis', updated: 1, pathway: 'enhance' }]); s.setStore('manuscriptText:p1', 'Background. أطفال السودان 😀 '.repeat(20000)); });
  await A.reload(); await A.waitForLoadState('networkidle'); await sleep(800);
  console.log('1 phone signed out pill:', await pill(A));
  console.log('  nudge shown:', await A.getByText('Your work is only on this device').count());
  await A.screenshot({ path: S + '/s1-signed-out.png' });

  await store(A, (s, c, email) => c.startCloud().then(() => c.signUp(email, 'secret123', 'QA')), EMAIL);
  await waitFor(A, (s) => { const st = s.getStore('syncState', {}); return s.getStore('cloud', {}).lastSync && st['manuscriptText:p1'] && !st['manuscriptText:p1'].dirty; }, 'phone first sync', 40000);
  await sleep(500);
  console.log('2 phone after sign-up pill:', await pill(A));

  await B.goto(URL); await B.waitForLoadState('networkidle');
  await store(B, (s, c, email) => c.startCloud().then(() => c.signIn(email, 'secret123')), EMAIL);
  await waitFor(B, (s) => (s.getStore('projects', []) || []).some((p) => p.id === 'p1') && (s.getStore('manuscriptText:p1', '') || '').length > 0, 'web gets project + paper text', 40000);
  const same = await B.evaluate(async (len) => { const s = await import('/src/lib/store.js'); return s.getStore('manuscriptText:p1', '').length; });
  const expected = 'Background. أطفال السودان 😀 '.repeat(20000);
  assert.equal(await store(B, s => s.getStore('manuscriptText:p1', '')), expected);
  console.log('3 web got project p1 and exact multilingual paper text, length', same);
  await waitFor(B, quiet, 'web quiet');

  // live: phone adds p2
  const t0 = Date.now();
  await store(A, (s) => s.setStore('projects', [...s.getStore('projects', []), { id: 'p2', name: 'Second', updated: Date.now() }]));
  await waitFor(B, (s) => s.getStore('projects', []).some((p) => p.id === 'p2'), 'live p2', 60000);
  console.log('4 web saw phone\'s new project live after', Date.now() - t0, 'ms');
  await waitFor(A, quiet, 'phone quiet'); await waitFor(B, quiet, 'web quiet2');

  // conflict: web offline renames p1; phone deletes p2, adds p3
  await webCtx.setOffline(true); await B.evaluate(() => window.dispatchEvent(new Event('offline')));
  await store(B, (s) => s.setStore('projects', s.getStore('projects', []).map((p) => (p.id === 'p1' ? { ...p, name: 'Thesis (edited on web)', updated: Date.now() } : p))));
  await sleep(2500);
  console.log('5 web offline pill:', await pill(B));
  await B.screenshot({ path: S + '/s2-web-offline.png' });
  await store(A, (s) => s.setStore('projects', [...s.getStore('projects', []).filter((p) => p.id !== 'p2'), { id: 'p3', name: 'Third', updated: Date.now() }], { removed: 'p2' }));
  await store(A, (_s, c) => c.flushNow());
  await waitFor(A, quiet, 'phone quiet3', 60000);
  await webCtx.setOffline(false); await B.evaluate(() => window.dispatchEvent(new Event('online')));
  await waitFor(B, (s) => { const ids = s.getStore('projects', []).map((p) => p.id).sort().join(); return ids === 'p1,p3' && !Object.values(s.getStore('syncState', {})).some((x) => x.dirty); }, 'web merged', 60000);
  await waitFor(A, (s) => s.getStore('projects', []).find((p) => p.id === 'p1')?.name.includes('edited on web') && s.getStore('projects', []).map((p) => p.id).sort().join() === 'p1,p3', 'phone gets merge', 60000);
  const show = async (p) => (await store(p, (s) => s.getStore('projects', []).map((x) => x.id + ':' + x.name).join(' | ')));
  console.log('6 after reconnect  web:', await show(B), '  phone:', await show(A));
  await sleep(800);
  console.log('7 pills  web:', await pill(B), '  phone:', await pill(A));
  await A.goto(URL + '#/project/p1'); await sleep(1500);
  await A.screenshot({ path: S + '/s3-phone-project.png' });
  await B.goto(URL); await sleep(1200);
  await B.screenshot({ path: S + '/s4-web-home.png' });
  assert.equal(await store(B, s => s.getStore('manuscriptText:p1', '')), expected);
  await browser.close();
  console.log('PASS: synthetic account sync, exact multi-chunk text, live save, offline merge and explicit delete in two browser contexts.');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
