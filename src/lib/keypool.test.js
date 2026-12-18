import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_ID, FREE_DAILY_REQUESTS, backoff, capped, cleanEntry, geminiQuotaId, groqHeaders, keepTier, keyHealth,
  keyOrder, keyProblem, keyState, maskKey, nextDailyReset, poolProblem, poolSummary, remainingToday, restAfter,
  groupTopUsers, projectGroups, retryDelaySeconds, skipReason, soonestRetry, tierFrom, topUsers,
} from '../../functions/keyPool.js';

const G = 'AIza' + 'x'.repeat(35);
const Q = 'gsk_' + 'a'.repeat(48);

test('a key is only ever shown masked', () => {
  assert.equal(maskKey(G), 'AIza…xxxx');
  assert.ok(!maskKey(G).includes('x'.repeat(5)));
  assert.equal(maskKey(''), '');
});

test('no shape or prefix rule decides whether a key can be sent (18 Dec 2026)', () => {
  // The old check refused anything not matching ^AIza[0-9A-Za-z_-]{30,}$ and told
  // the owner the prefix was wrong even when it was right. The provider judges.
  assert.equal(keyProblem('gemini', G), '');
  assert.equal(keyProblem('gemini', 'AIza-short'), '');
  assert.equal(keyProblem('gemini', 'not-a-gemini-key-at-all'), '');
  assert.equal(keyProblem('groq', 'sk-live-whatever'), '');
  assert.equal(keyProblem('gemini', 'AIza' + 'y'.repeat(24) + ' (free)'), '');
  // A key copied with spaces or a line break inside is the same key.
  assert.equal(keyProblem('gemini', ` ${G.slice(0, 10)} ${G.slice(10)}\n`), '');
  // Only a missing key, an impossible length and an unknown provider are refused.
  assert.equal(keyProblem('gemini', ''), 'Paste the key.');
  assert.equal(keyProblem('gemini', 'x'.repeat(600)), 'That is too long to be a key.');
  assert.equal(keyProblem('claude', G), 'Choose Gemini or Groq.');
});

test('Gemini left today is an estimate; Groq uses its own figure', () => {
  const g = cleanEntry({ provider: 'gemini' });
  assert.deepEqual(remainingToday(g, { requests: 40 }), { used: 40, limit: FREE_DAILY_REQUESTS.gemini, left: 210, estimated: true, source: 'typical' });
  const own = cleanEntry({ provider: 'gemini', dailyLimit: 1500 });
  assert.equal(remainingToday(own, { requests: 40 }).left, 1460);
  assert.equal(remainingToday(own, { requests: 40 }).source, 'owner');
  const q = cleanEntry({ provider: 'groq' });
  const r = remainingToday(q, { requests: 12, providerLimit: 1000, providerLeft: 985 });
  assert.equal(r.left, 985);
  assert.equal(r.estimated, false);
  assert.equal(remainingToday(q, { requests: 12 }).estimated, true);
});

test('an estimate that ran out never stops a key; the provider decides', () => {
  // This is the stuck-pool bug: a key was skipped once its typed estimate of 250
  // was used, without ever asking the provider, and nothing cleared it.
  const keys = [{ id: 'a', ...cleanEntry({ provider: 'gemini' }) }];
  const usedUp = { a: { requests: 400 } };
  assert.equal(remainingToday(keys[0], usedUp.a).left, 0);
  assert.deepEqual(keyOrder('gemini', keys, usedUp, Date.now(), { on: false, has: false }), ['a']);
  // A limit the owner set on purpose is the one count that does stop a key.
  const owned = [{ id: 'b', ...cleanEntry({ provider: 'gemini', dailyLimit: 100 }) }];
  assert.equal(capped(owned[0], { requests: 100 }), true);
  assert.deepEqual(keyOrder('gemini', owned, { b: { requests: 100 } }, Date.now(), { on: false, has: false }), []);
  assert.equal(skipReason(owned[0], { requests: 100 }).code, 'capped');
});

test('the order is fixed: proven, then untested, then recovering, least recently used first', () => {
  const now = 1_000_000;
  const mk = (id, extra = {}) => ({ id, ...cleanEntry({ provider: 'gemini' }), ...extra });
  const keys = [
    mk('never', {}),
    mk('old-proven', { lastOkAt: 900, lastUsedAt: 900 }),
    mk('new-proven', { lastOkAt: 990, lastUsedAt: 990 }),
    mk('failed-once', { lastErrorAt: 950, lastError: 'Gemini: 500' }),
  ];
  assert.deepEqual(keyOrder('gemini', keys, {}, now, { on: false, has: false }), ['old-proven', 'new-proven', 'never', 'failed-once']);
  // Ties are broken by the most room left, then by id, never by Firestore's order.
  const twins = [mk('b', { lastOkAt: 5, lastUsedAt: 5 }), mk('a', { lastOkAt: 5, lastUsedAt: 5 })];
  assert.deepEqual(keyOrder('gemini', twins, { b: { requests: 10 }, a: { requests: 200 } }, now, { on: false, has: false }), ['b', 'a']);
  assert.deepEqual(keyOrder('gemini', [mk('z', { lastOkAt: 1, lastUsedAt: 1 }), mk('y', { lastOkAt: 1, lastUsedAt: 1 })], {}, now, { on: false, has: false }), ['y', 'z']);
  // The built-in key always comes last.
  assert.deepEqual(keyOrder('gemini', [mk('a')], {}, now, { on: true, has: true }), ['a', BUILTIN_ID.gemini]);
});

test('every stop heals itself: a cooldown that expires, a day that starts again, a refusal that is retried', () => {
  const now = Date.UTC(2026, 11, 16, 17, 0);
  // A per-minute refusal rests for the provider's delay, or a minute.
  assert.deepEqual(restAfter({ status: 429 }, now), { restUntil: now + 65000, exhaustedUntil: 0, rejectedUntil: 0 });
  assert.deepEqual(restAfter({ status: 429, retryAfter: '20' }, now), { restUntil: now + 20000, exhaustedUntil: 0, rejectedUntil: 0 });
  // A daily refusal rests until the provider's own day starts (midnight in California).
  const daily = restAfter({ status: 429, daily: true }, now);
  assert.equal(daily.exhaustedUntil, nextDailyReset(now));
  assert.equal(new Date(daily.exhaustedUntil).toISOString(), '2026-12-17T08:00:00.000Z');
  // A refused key is not dropped for good: it is asked again, later each time.
  const first = restAfter({ status: 401, rejected: true }, now, 1);
  const second = restAfter({ status: 401, rejected: true }, now, 2);
  assert.ok(first.rejectedUntil > now && second.rejectedUntil > first.rejectedUntil);
  assert.ok(backoff(30 * 60 * 1000, 99) <= 6 * 60 * 60 * 1000);
  // A 500 rests a minute; a 400 about the request does not rest at all.
  assert.deepEqual(restAfter({ status: 500 }, now), { restUntil: now + 65000, exhaustedUntil: 0, rejectedUntil: 0 });
  assert.deepEqual(restAfter({ status: 400 }, now), { restUntil: 0, exhaustedUntil: 0, rejectedUntil: 0 });
});

test('a state ends when its time passes, and an old permanent refusal is asked again', () => {
  const now = 1_000_000;
  assert.equal(keyState(cleanEntry({ restUntil: now + 1 }), now), 'resting');
  assert.equal(keyState(cleanEntry({ restUntil: now - 1 }), now), 'ready');
  assert.equal(keyState(cleanEntry({ exhaustedUntil: now + 1 }), now), 'exhausted');
  assert.equal(keyState(cleanEntry({ exhaustedUntil: now - 1 }), now), 'ready');
  assert.equal(keyState(cleanEntry({ rejected: true, rejectedUntil: now + 1 }), now), 'rejected');
  assert.equal(keyState(cleanEntry({ rejected: true, rejectedUntil: now - 1 }), now), 'ready');
  // Saved before the cooldown existed: refused with no date. It gets one more try.
  assert.equal(keyState({ on: true, rejected: true, rejectedUntil: 0 }, now), 'ready');
  assert.equal(keyState(cleanEntry({ on: false }), now), 'off');
});

test('each key says what it is doing, with the evidence and the time', () => {
  const now = 1_000_000;
  assert.equal(keyHealth(cleanEntry({}), {}, now).health, 'untested');
  assert.equal(keyHealth(cleanEntry({ lastOkAt: 1, lastUsedAt: 1 }), {}, now).health, 'working');
  const cooling = keyHealth(cleanEntry({ restUntil: now + 5000, lastError: 'Groq: 429' }), {}, now);
  assert.equal(cooling.health, 'cooling');
  assert.equal(cooling.retryAt, now + 5000);
  const refused = keyHealth(cleanEntry({ rejected: true, rejectedUntil: now + 5000, lastError: 'Invalid API Key' }), {}, now);
  assert.equal(refused.health, 'refused');
  assert.match(refused.why, /Invalid API Key/);
  assert.equal(keyHealth(cleanEntry({ exhaustedUntil: now + 5000 }), {}, now).health, 'exhausted');
});

test('the pool says why it could not answer, and when the first key is back', () => {
  const now = 1_000_000;
  const gem = (extra) => ({ id: 'g1', ...cleanEntry({ provider: 'gemini' }), ...extra });
  const none = poolProblem([], {}, now, { providers: ['gemini'] });
  assert.equal(none.code, 'no-keys');
  const usedUp = poolProblem([gem({ exhaustedUntil: now + 9000 })], {}, now, { providers: ['gemini'] });
  assert.equal(usedUp.code, 'exhausted');
  assert.equal(usedUp.retryAt, now + 9000);
  const cooling = poolProblem([gem({ restUntil: now + 3000 }), gem({ id: 'g2', restUntil: now + 8000 })], {}, now, { providers: ['gemini'] });
  assert.equal(cooling.code, 'resting');
  assert.equal(cooling.retryAt, now + 3000);
  const refused = poolProblem([gem({ rejected: true, rejectedUntil: now + 1000 })], {}, now, { providers: ['gemini'] });
  assert.equal(refused.code, 'rejected');
  const mixed = poolProblem([gem({ restUntil: now + 3000 }), gem({ id: 'g2', exhaustedUntil: now + 8000 })], {}, now, { providers: ['gemini'] });
  assert.equal(mixed.code, 'exhausted');
  assert.equal(mixed.keys.length, 2);
  // The soonest moment anything could serve again.
  assert.equal(soonestRetry([gem({ restUntil: now + 3000 })], {}, now, ['gemini']), now + 3000);
  assert.equal(soonestRetry([gem({})], {}, now, ['gemini']), now);
});

test('paid or free is read from what the key did, never from a label', () => {
  const now = Date.UTC(2026, 11, 18, 6, 0);
  // Served more than a free day's worth: paid, with the numbers as evidence.
  const paid = tierFrom({ provider: 'groq', usage: { requests: 1240 }, now });
  assert.equal(paid.verdict, 'paid');
  assert.match(paid.why, /1,240 requests served/);
  assert.match(paid.why, /1,000/);
  // The provider itself reports a limit above the free tier: paid.
  const limit = tierFrom({ provider: 'groq', usage: { requests: 3, providerLimit: 14400 }, now });
  assert.equal(limit.verdict, 'paid');
  assert.match(limit.why, /14,400/);
  // A refusal on the free-tier quota: free.
  const free = tierFrom({ provider: 'gemini', quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', now });
  assert.equal(free.verdict, 'free');
  assert.match(free.why, /free-tier quota/);
  // Nothing yet: say so instead of guessing.
  assert.equal(tierFrom({ provider: 'gemini', usage: { requests: 4 }, now }), null);
  // A stronger verdict is kept.
  assert.equal(keepTier({ verdict: 'paid', why: 'x' }, { verdict: 'free', why: 'y' }).verdict, 'paid');
  assert.equal(keepTier(null, { verdict: 'free', why: 'y' }).verdict, 'free');
});

test('Groq headers are read as numbers, and Gemini’s retry delay is understood', () => {
  const h = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '997', 'x-ratelimit-remaining-tokens': '' };
  assert.deepEqual(groqHeaders((k) => h[k] ?? null), { providerLimit: 1000, providerLeft: 997, tokensLeftMinute: null });
  assert.equal(retryDelaySeconds({ retryAfter: '20' }), 20);
  assert.equal(retryDelaySeconds({ body: '{"error":{"details":[{"retryDelay":"37s"}]}}' }), 37);
  assert.equal(retryDelaySeconds({}), 0);
  assert.equal(geminiQuotaId('{"error":{"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}'), 'GenerateRequestsPerDayPerProjectPerModel-FreeTier');
  assert.equal(geminiQuotaId('{}'), '');
});

test('top users are ranked by requests with their share', () => {
  const t = topUsers([{ uid: 'x', requests: 3, tokens: 30 }, { uid: 'y', requests: 1 }, { uid: 'x', requests: 2, tokens: 5 }, { uid: 'z', requests: 0 }]);
  assert.deepEqual(t.map((r) => [r.uid, r.requests, r.tokens, r.share]), [['x', 5, 35, 83.3], ['y', 1, 0, 16.7]]);
});

test('pool summary adds up ready keys only for what is left', () => {
  const keys = [
    { id: 'a', ...cleanEntry({ provider: 'gemini' }) },
    { id: 'b', ...cleanEntry({ provider: 'gemini', on: false }) },
    { id: 'q', ...cleanEntry({ provider: 'groq' }) },
  ];
  const s = poolSummary(keys, { a: { requests: 50 }, b: { requests: 5 }, q: { requests: 1, providerLeft: 999, providerLimit: 1000 } });
  assert.deepEqual(s.gemini, { keys: 2, ready: 1, used: 55, left: 200, limit: 250, estimated: true, projects: 1 });
  assert.deepEqual(s.groq, { keys: 1, ready: 1, used: 1, left: 999, limit: 1000, estimated: false, projects: 1 });
});

test('keys from one project share one quota, because Google counts per project', () => {
  const now = Date.now();
  const keys = [
    { id: 'a', ...cleanEntry({ provider: 'gemini', project: 'easy-ai-3' }) },
    { id: 'b', ...cleanEntry({ provider: 'gemini', project: 'easy-ai-3' }) },
    { id: 'c', ...cleanEntry({ provider: 'gemini', project: 'other-project' }) },
    { id: 'd', ...cleanEntry({ provider: 'gemini' }) },
  ];
  const usage = { a: { requests: 200 }, b: { requests: 100 }, c: { requests: 5 }, d: { requests: 7 } };
  const g = projectGroups(keys, usage);
  assert.equal(g.list.length, 3, 'two projects plus one key that stands alone');
  const shared = g.list.find((x) => x.project === 'easy-ai-3');
  assert.deepEqual(shared.ids.sort(), ['a', 'b']);
  assert.equal(shared.used, 300);
  assert.equal(shared.shared, true);
  assert.equal(g.list.find((x) => x.project === '').shared, false);
  // The project's requests are what an owner-set limit counts.
  assert.equal(g.effectiveUsage(keys[0], usage.a).requests, 300);
  assert.equal(g.effectiveUsage(keys[3], usage.d).requests, 7, 'a key with no project counts alone');
  // When the project runs out, every key in it is out, not just the one that was refused.
  const spent = projectGroups([{ ...keys[0], exhaustedUntil: now + 60000 }, keys[1]], usage);
  assert.equal(spent.effective(keys[1]).exhaustedUntil, now + 60000);
  assert.equal(keyState(spent.effective(keys[1]), now), 'exhausted');
  // A key in another project is untouched.
  assert.equal(spent.effective(keys[2]).exhaustedUntil, 0);
});

test('two keys in one project add no daily room, and the tile counts projects', () => {
  const keys = [
    { id: 'a', ...cleanEntry({ provider: 'gemini', project: 'p1' }) },
    { id: 'b', ...cleanEntry({ provider: 'gemini', project: 'p1' }) },
    { id: 'c', ...cleanEntry({ provider: 'gemini', project: 'p2' }) },
  ];
  const s = poolSummary(keys, { a: { requests: 10 }, b: { requests: 5 }, c: { requests: 1 } });
  assert.equal(s.gemini.keys, 3);
  assert.equal(s.gemini.projects, 2, 'two projects, not three keys');
  assert.equal(s.gemini.limit, 500, 'two projects of 250, never three times 250');
  assert.equal(s.gemini.left, 484, '250-15 for the shared project, 250-1 for the other');
  // A spent project contributes no room, whichever key of it is asked.
  const spent = poolSummary([{ ...keys[0], exhaustedUntil: Date.now() + 60000 }, keys[2]], {});
  assert.equal(spent.gemini.projects, 1);
  assert.equal(spent.gemini.limit, 250);
});

test('the pool’s users: people by name, deploy checks folded into one line', () => {
  const rows = [
    { uid: 'u-gassan', requests: 20, tokens: 200 },
    { uid: 'ci-smoke-50174842491', requests: 2, tokens: 30 },
    { uid: 'ci-smoke-50175128789', requests: 2, tokens: 30 },
    { uid: 'ci-smoke-50177150091', requests: 2, tokens: 30 },
    { uid: 'gone-1', requests: 4, tokens: 40 },
    { uid: 'gone-2', requests: 1, tokens: 10 },
  ];
  const people = { 'u-gassan': { name: 'Gassan', email: 'gassaan@gmail.com' }, 'ci-smoke-1': { name: '', email: '' } };
  const out = groupTopUsers(rows, people);
  // Seven ledger rows become three lines, not seven.
  assert.equal(out.length, 3);
  const person = out.find((r) => r.kind === 'person');
  assert.equal(person.name, 'Gassan');
  assert.equal(person.requests, 20);
  const check = out.find((r) => r.kind === 'check');
  assert.equal(check.count, 3);
  assert.equal(check.requests, 6, 'the check rows are summed, not repeated');
  const unknown = out.find((r) => r.kind === 'unknown');
  assert.equal(unknown.count, 2);
  assert.equal(unknown.requests, 5);
  const total = out.reduce((s2, r) => s2 + r.share, 0);
  assert.ok(Math.abs(total - 100) < 0.3);
  assert.ok(out.every((r) => r.kind !== 'removed'));
});

test('a uid with a profile and no name is still that person, not an unknown', () => {
  const out = groupTopUsers([{ uid: 'x', requests: 3, tokens: 0 }], { x: { name: '', email: 'x@example.com' } });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'person');
  assert.equal(out[0].email, 'x@example.com');
});

test('a removed key keeps its record but is never used again', () => {
  const now = Date.now();
  const gone = { id: 'g', ...cleanEntry({ provider: 'gemini', deleted: true, deletedAt: now, label: 'old key' }) };
  const live = { id: 'l', ...cleanEntry({ provider: 'gemini' }) };
  assert.equal(keyState(gone, now), 'deleted');
  assert.equal(keyHealth(gone, {}, now).health, 'removed');
  assert.deepEqual(keyOrder('gemini', [gone, live], {}, now, { on: false, has: false }), ['l']);
  // A pool of only removed keys is empty, and says so rather than looking broken.
  assert.deepEqual(keyOrder('gemini', [gone], {}, now, { on: false, has: false }), []);
  assert.equal(poolProblem([gone], {}, now, { providers: ['gemini'] }).code, 'deleted');
  // The record still answers what it spent, which is why it is kept.
  assert.equal(remainingToday(gone, { requests: 12 }).used, 12);
});
