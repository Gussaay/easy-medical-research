// Owner's round-3 test (2026-12-16): names that change, library questions
// that must never end in a silent empty box, and misses on library topics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { changesName } from './fullreview.js';
import { libraryMissNote, withinTime } from './agent.js';

test('a suggestion that respells a place name is caught', () => {
  assert.equal(changesName('children admitted to Mygoma orphanage', 'children admitted to Maygoma orphanage'), true);
  assert.equal(changesName('The study was done in Khartoum.', 'This study was carried out in Khartoum.'), false);
  assert.equal(changesName('analysed with spss', 'analysed with SPSS'), false);
});

test('a library question that never answers is stopped and said so', async () => {
  await assert.rejects(withinTime(new Promise(() => {}), 20), (e) => e.reason === 'too-slow');
  assert.equal(await withinTime(Promise.resolve(7), 50), 7);
});

test('a miss on a library topic says the library has the topic', () => {
  const en = libraryMissNote('What is the prevalence of malnutrition in Khartoum?', { floor: 6, condition: 0, age: 0 }, false);
  assert.match(en, /has papers on malnutrition/);
  assert.match(en, /6 passages/);
  assert.match(libraryMissNote('nutrition in Malaz thesis', null, false), /malnutrition/);
  assert.match(libraryMissNote('ما انتشار سوء التغذية في الخرطوم؟', null, true), /سوء التغذية/);
  assert.equal(libraryMissNote('What causes autism?', null, false), null);
});

test('the library tries each AI in Settings order and names each when all fail', async () => {
  const { askLibraryInOrder, allFailedText } = await import('./agent.js');
  const seen = [];
  const switches = [];
  // "each" wraps every attempt; here it makes each one fail with a reason.
  const fail = (reason) => (p) => { p.catch(() => {}); const e = new Error(reason); e.reason = reason; return Promise.reject(e); };
  await assert.rejects(
    askLibraryInOrder('Does zinc help diarrhoea?', { order: ['shared', 'gemini'], onSwitch: (s) => switches.push(s), each: (p) => { seen.push(1); return fail('pool')(p); } }),
    (e) => e.reason === 'all-failed' && e.tried.length === 2,
  );
  assert.equal(seen.length, 2);
  assert.deepEqual(switches.map((s) => [s.from, s.to]), [['shared', 'gemini']]);
  const text = allFailedText([{ id: 'shared', reason: 'pool' }, { id: 'gemini', reason: 'own-key-failed', detail: 'Gemini refused your key.' }], false);
  assert.match(text, /free AI: The app has reached/);
  assert.match(text, /Gemini \(your key\): Gemini refused your key/);
});

test('a step for the person stops the chain at once', async () => {
  const { askLibraryInOrder } = await import('./agent.js');
  let n = 0;
  await assert.rejects(
    askLibraryInOrder('q', { order: ['shared', 'gemini'], each: (p) => { n += 1; p.catch(() => {}); const e = new Error('c'); e.reason = 'consent-needed'; return Promise.reject(e); } }),
    (e) => e.reason === 'consent-needed',
  );
  assert.equal(n, 1);
});
