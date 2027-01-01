import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisCounts, chapterReady, checkedCount, checksFromJob, enhanceProgress, stageProgress } from './enhance.js';
import { pathwayById, routeFor } from './pathways.js';

const u = (state, extra = {}) => ({ key: Math.random().toString(36), state, ...extra });

test('analysisCounts adds references, sections and originality into one counter', () => {
  const c = analysisCounts({ refsTotal: 10, refsDone: 4, units: [u('done'), u('working'), u('skipped')], originality: 'waiting' });
  assert.equal(c.total, 10 + 2 + 1);
  assert.equal(c.done, 4 + 1);
  assert.equal(c.pct, Math.round((5 / 13) * 100));
  assert.equal(c.finished, false);
  const all = analysisCounts({ refsTotal: 2, refsDone: 2, units: [u('done'), u('failed', { rounds: 3 })], originality: 'done' });
  assert.equal(all.finished, true);
  assert.equal(all.pct, 100);
});

test('analysisCounts keeps the unread sections in the total when no key can read them', () => {
  // Dropping them made the remaining parts add up to 100% and the card say "analysed"
  // with nothing read (tester, 18 Dec 2026: 1 AI call, 0 of 10 parts, "80 suggestions").
  const c = analysisCounts({ refsTotal: 3, refsDone: 3, units: [u('waiting'), u('waiting')], hasKey: false, originality: 'done' });
  assert.equal(c.total, 3 + 2 + 1);
  assert.equal(c.done, 3 + 0 + 1);
  assert.equal(c.finished, false);
  assert.equal(c.needsKey, true);
  assert.deepEqual(c.parts.map((p) => p.id), ['references', 'sections', 'originality']);
  assert.equal(c.parts.find((p) => p.id === 'sections').total, 2);
});

test('chapterReady opens a chapter only once its review is finished', () => {
  assert.equal(chapterReady([u('done'), u('working')]), false);
  assert.equal(chapterReady([u('done'), u('done')]), true);
  assert.equal(chapterReady([u('skipped')]), true);
  assert.equal(chapterReady([u('waiting')], { hasKey: false }), true);
  assert.equal(chapterReady([u('skipped')], { kind: 'references', refsChecked: false }), false);
  assert.equal(chapterReady([u('skipped')], { kind: 'references', refsChecked: true }), true);
});

test('enhanceProgress gives half to the analysis and half to the suggestions dealt with', () => {
  const counts = { done: 10, total: 10 };
  assert.equal(enhanceProgress(counts, [{ status: 'open' }, { status: 'in' }]), 75);
  assert.equal(enhanceProgress({ done: 0, total: 0 }, []), 0);
  assert.equal(enhanceProgress({ done: 10, total: 10 }, []), 100);
});

test('new suggestions arriving during the analysis never pull the stage down', () => {
  const before = enhanceProgress({ done: 69, total: 82 }, []);
  const during = enhanceProgress({ done: 75, total: 82 }, Array.from({ length: 40 }, () => ({ status: 'open' })));
  const after = enhanceProgress({ done: 82, total: 82 }, Array.from({ length: 77 }, () => ({ status: 'open' })));
  assert.ok(during >= before && after >= during, `${before} ${during} ${after}`);
  assert.equal(after, 50);
});

test('stageProgress gives every stage its own percentage', () => {
  const path = pathwayById('enhance');
  const route = routeFor(path, 'draft');
  const improve = route.filter((s) => s.improve);
  const write = route.filter((s) => s.stage === 'write');
  const fresh = stageProgress(route, [], { research: 40 });
  assert.equal(fresh.length, 6);
  assert.deepEqual(fresh.map((s) => s.state), ['before', 'before', 'before', 'before', 'now', 'next']);
  assert.equal(fresh[0].pct, null);
  // The chapter work counts for the improving steps only, not for the paper that comes after them.
  assert.equal(fresh[4].pct, Math.round((0.4 * improve.length / write.length) * 100));
  const improved = improve.map((s) => ({ step: s.id, kind: 'done' }));
  const later = stageProgress(route, [...improved, { step: 'paper', kind: 'done' }], { research: 40 });
  assert.equal(later[4].state, 'now');
  assert.equal(later[4].pct, Math.round(((improve.length + 1) / write.length) * 100));
  const all = stageProgress(route, write.map((s) => ({ step: s.id })), { research: 40 });
  assert.equal(all[4].pct, 100);
  assert.equal(all[5].state, 'now');
});

test('checksFromJob lines the background results up with the paper by number', () => {
  const refs = [{ number: 1, raw: 'Smith J. Growth in infants. Lancet 2020.' }, { number: 2, raw: 'Ali A. Stunting. BMJ 2019.' }];
  const results = [{ number: 2, raw: 'Ali A. Stunting. BMJ 2019.', state: 'verified', fields: [{ result: 'match' }] }, null];
  const checks = checksFromJob(refs, results);
  assert.equal(checks[0], null);
  assert.equal(checks[1].state, 'verified');
  assert.deepEqual(checks[1].fields, []);
  assert.equal(checkedCount(checks), 1);
  assert.equal(checksFromJob(refs, []), null);
});

test('the project percentage is the share of route steps done, matching "5 of 11 done"', async () => {
  const { overallProgress, stageProgress } = await import('./enhance.js');
  const { pathwayById, routeFor } = await import('./pathways.js');
  const p = pathwayById('enhance');
  const route = routeFor(p, 'draft');
  assert.ok(route.length > 5);
  const log = route.slice(0, 5).map((s) => ({ step: s.id }));
  const pct = overallProgress(stageProgress(route, log));
  assert.equal(pct, Math.round((5 / route.length) * 100));
  assert.equal(overallProgress([]), 0);
});
