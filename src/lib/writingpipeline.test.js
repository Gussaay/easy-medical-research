import test from 'node:test';
import assert from 'node:assert/strict';
import { keyLine, lineProblem, reserve, release, keyReady, retryAfterMs, runThrough } from '../../functions/gateway.js';
import { MINUTE_REST_MS } from '../../functions/keyPool.js';
import { WRITING_TASKS, routeOf, tierCounts } from './writingTiers.js';
import { scoreWriting, citationScore, expandIds, authorYearCites } from './writingScore.js';
import { rankSources, markersIn, strayNumbers, resultsSentences } from './paperWriter.js';
import { DETERMINISTIC_TASKS } from './deterministicTasks.js';

const KEYS = [
  { id: 'free-a', provider: 'gemini', cls: 'free' },
  { id: 'free-b', provider: 'gemini', cls: 'free' },
  { id: 'paid-g', provider: 'gemini', cls: 'paid' },
  { id: 'claude', provider: 'claude', cls: 'paid' },
];

test('with the paid-only rule on, private material goes to paid keys only', () => {
  const line = keyLine({ provider: 'gemini', private: true }, KEYS, { paidOnly: true });
  assert.deepEqual(line.map((k) => k.id), ['paid-g']);
});

test('for now the account decides: private material may use its free key, then paid (owner, 23 Dec 2026)', () => {
  const line = keyLine({ provider: 'gemini', private: true }, KEYS);
  assert.deepEqual(line.map((k) => k.id), ['free-a', 'paid-g']);
});

test('public material tries one free key, then paid, never a second free key', () => {
  const line = keyLine({ provider: 'gemini', private: false }, KEYS);
  assert.deepEqual(line.map((k) => k.id), ['free-a', 'paid-g']);
});

test('a private task with no paid key waits instead of going free', () => {
  const freeOnly = KEYS.filter((k) => k.cls === 'free');
  assert.equal(lineProblem({ provider: 'gemini', private: true }, freeOnly, { paidOnly: true }), 'no-paid-key-for-private');
  assert.equal(lineProblem({ provider: 'gemini', private: true }, freeOnly), '');
});

test('a key is reserved before the call and a 429 rests it', () => {
  const now = 1_000_000;
  let r = reserve({}, 'paid-g', now);
  assert.ok(r.ok);
  assert.equal(keyReady(r.state, 'paid-g', now).why, 'busy');
  const s = release(r.state, 'paid-g', 'rate', now);
  assert.equal(s['paid-g'].busy, 0);
  assert.equal(s['paid-g'].restUntil, now + MINUTE_REST_MS);
  assert.equal(keyReady(s, 'paid-g', now + 1000).why, 'resting');
  assert.ok(keyReady(s, 'paid-g', now + MINUTE_REST_MS + 1).ok);
  r = reserve(s, 'paid-g', now + 1000);
  assert.equal(r.ok, false);
});

test("the provider's retry-after is honoured", () => {
  assert.equal(retryAfterMs('12'), 12000);
  const s = release(reserve({}, 'k', 0).state, 'k', 'rate', 0, retryAfterMs('5'));
  assert.equal(s.k.restUntil, 5000);
});

test('runThrough fails over from free to paid on a 429', async () => {
  const box = { state: {} };
  const asked = [];
  const out = await runThrough({
    task: { provider: 'gemini', private: false }, keys: KEYS, box, now: () => 0,
    call: async (key) => { asked.push(key.id); if (key.cls === 'free') throw Object.assign(new Error('busy'), { status: 429 }); return { text: 'ok' }; },
  });
  assert.equal(out.text, 'ok');
  assert.deepEqual(asked, ['free-a', 'paid-g']);
  assert.ok(box.state['free-a'].restUntil > 0);
});

test('runThrough refuses a private task with no paid key, and asks nothing', async () => {
  let asked = 0;
  await assert.rejects(runThrough({ task: { provider: 'gemini', private: true }, keys: KEYS.filter((k) => k.cls === 'free'), paidOnly: true, call: async () => { asked += 1; return { text: '' }; } }), /private/);
  assert.equal(asked, 0);
});

test('the tiers follow the split, with the review changes', () => {
  assert.deepEqual(tierCounts(), { code: 6, small: 4, capable: 5 });
  assert.equal(routeOf('discussion').model, 'claude-opus-5-5');
  assert.equal(routeOf('abstract').tier, 'small');
  assert.equal(routeOf('analysis'), null);
  assert.ok(WRITING_TASKS.every((t) => t.tier === 'code' || typeof t.private === 'boolean'));
  assert.equal(routeOf('discussion').private, true);
  assert.match(WRITING_TASKS.find((t) => t.id === 'discussion').en, /recommendations/i);
});

test('numbered and pipeline citations read the same way', () => {
  assert.deepEqual(expandIds('49,50'), ['S49', 'S50']);
  assert.deepEqual(expandIds('S3-S5'), ['S3', 'S4', 'S5']);
  assert.deepEqual(authorYearCites('as shown in January 2023'), []);
  assert.equal(authorYearCites('as Ahmed et al. (2019) found').length, 1);
});

test('a citation is supported only when its source backs the sentence', () => {
  const sources = [{ id: 'S1', first: 'Ahmed', year: 2019, raw: 'Ahmed. School nutrition. 2019', abstract: 'Stunting affected 38% of children in boarding schools, against 21% of children living at home.' }];
  const yes = citationScore('Children in boarding schools were more often stunted than children living at home [S1].', sources);
  assert.equal(yes.supported, 1);
  const no = citationScore('Breastfeeding protects against otitis media [S1]. Formula was cheap [S9].', sources);
  assert.equal(no.supported, 0);
  assert.deepEqual(no.unknown, ['S9']);
});

test('the score finds a number the facts do not hold, and a cause claim', () => {
  const s = scoreWriting('Of 70 infants, 45 had it. Formula caused 12 deaths.', { allowed: new Set(['70', '45']) });
  assert.deepEqual(s.numbers.stray, ['12']);
  assert.equal(s.overclaim.sentences.length, 1);
});

test('sources are ranked by shared words, on the device', () => {
  const src = [
    { id: 'S1', index: 1, raw: 'Car engines', abstract: 'Engines and fuel economy in cars.' },
    { id: 'S2', index: 2, raw: 'School anaemia', abstract: 'Anaemia among schoolchildren given iron.' },
  ];
  assert.equal(rankSources('anaemia schoolchildren iron', src, 1)[0].id, 'S2');
  assert.deepEqual(markersIn('as [S2] and [S7] say', src).unknown, ['S7']);
  assert.deepEqual(strayNumbers('In 2019, 38% [S2].', new Set(), [{ raw: '2019', abstract: '38%' }]), []);
});

test('the results sentences carry the prevalence with its interval', () => {
  const s = resultsSentences({ prevalence: { label: 'Anaemia', k: 30, n: 80, pct: 37.5, low: 27.7, high: 48.4 }, rows: [], n: 80 });
  assert.match(s[0], /30 \(37\.5%; 95% CI 27\.7 to 48\.4%\) had anaemia/);
});

test('the deterministic list names the new code tasks with their tests', () => {
  for (const id of ['results-sentences', 'source-ranking', 'citation-support']) assert.ok(DETERMINISTIC_TASKS.some((t) => t.id === id), id);
});

test('with the paid-only rule on, private writing tasks never go to the free key; no free test route', async () => {
  const mod = await import('../../functions/writingRoutes.js');
  const { keyLine } = await import('../../functions/gateway.js');
  assert.equal(mod.freeTestRoute, undefined);
  assert.equal(keyLine(mod.writingRoute('discussion'), [{ id: 'free', provider: 'gemini', cls: 'free' }], { paidOnly: true }).length, 0);
});

test('the abstract is given only the results that carry a finding, with their adjusted result', async () => {
  const { keyResults } = await import('./paperWriter.js');
  const facts = { sentences: ['Of the 80 participants studied, 30 (37.5%) had anaemia.'], rows: [
    { p: 0.2, direction: 'No clear difference in age.' },
    { p: 0.01, direction: 'Anaemia was more common in girls (45%) than boys (30%), p = 0.010.', adjusted: '⚖ Adjusted for age, the odds ratio is 1.9 (p = 0.040).' },
  ] };
  const k = keyResults(facts);
  assert.match(k, /37\.5%/);
  assert.match(k, /more common in girls/);
  assert.match(k, /^Of the 80[^⚖]*Adjusted for age/);
  assert.doesNotMatch(k, /No clear difference/);
});
