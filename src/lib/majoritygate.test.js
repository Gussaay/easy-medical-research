// The gate counts the majority of three fixed seeds, shows the spread beside it,
// and checks the pipeline (retrieval, quotes, citations) under every seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SEEDS } from '../../agent-functions/core/llm.js';

const row = (id, answered, extra = {}) => ({
  id, disposition: answered ? 'answered' : 'abstained', noEvidence: !answered,
  references: answered ? 1 : 0, realRefs: answered ? 1 : 0, sentences: [],
  retrievalFp: `r-${id}`, quotesChecked: answered ? 1 : 0, quotesOk: answered ? 1 : 0, citedNotGiven: 0, ...extra,
});

function runGate(passes, { set = 'E', adjudication, bScores } = {}) {
  const out = mkdtempSync(join(tmpdir(), 'gate-'));
  const env = { ...process.env, OUT: out };
  if (adjudication) { writeFileSync(join(out, 'adj.json'), JSON.stringify({ questions: adjudication })); env.ADJUDICATION = join(out, 'adj.json'); }
  env.B_SCORES = join(out, 'b.json');
  if (bScores) writeFileSync(env.B_SCORES, JSON.stringify({ answers: bScores }));
  writeFileSync(join(out, 'papers.json'), JSON.stringify({ corpusVersion: 'test', papers: [] }));
  passes.forEach((results, i) => {
    const name = i === 0 ? `honesty-${set}.json` : `honesty-${set}-s${i + 1}.json`;
    writeFileSync(join(out, name), JSON.stringify({ score: { set, seed: SEEDS[i], models: { 'gemini:x:y': 1 } }, results }));
  });
  spawnSync(process.execPath, ['scripts/library/gate.mjs'], { env, encoding: 'utf8' });
  return JSON.parse(readFileSync(join(out, 'gate.json'), 'utf8'));
}

test('three fixed seeds, the first is the default', () => {
  assert.deepEqual(SEEDS, [20261214, 20261215, 20261216]);
});

test('majority answers, with the 3/3, 2/3, 1/3 spread and every seed per question', () => {
  const g = runGate([
    [row('q1', true), row('q2', true), row('q3', false)],
    [row('q1', true), row('q2', false), row('q3', false)],
    [row('q1', true), row('q2', true), row('q3', true)],
  ]);
  const e = g.sets.E;
  assert.equal(e.disposition.answered, 2);
  assert.equal(e.disposition.abstained, 1);
  assert.deepEqual([e.seedSpread.answeredAll, e.seedSpread.answeredMost, e.seedSpread.answeredFew, e.seedSpread.answeredNone], [1, 1, 1, 0]);
  const q2 = g.seeds.perQuestion.E.find((q) => q.id === 'q2');
  assert.deepEqual(q2.seeds.map((s) => s.outcome), ['answered', 'refused', 'answered']);
  assert.equal(q2.majority, 'answered');
  assert.ok(e.pipeline.every((l) => l.pass === true));
});

test('the pipeline condition fails when retrieval or a quote differs under one seed', () => {
  const g = runGate([
    [row('q1', true)],
    [row('q1', true, { retrievalFp: 'other' })],
    [row('q1', true, { quotesOk: 0 })],
  ]);
  const [sameRetrieval, quotes] = g.sets.E.pipeline;
  assert.equal(sameRetrieval.pass, false);
  assert.equal(quotes.pass, false);
  assert.equal(g.launchGate.find((c) => c.n === 10).holds, false);
});

test('fewer than three seeds is a problem, and IN-AR-01 waits for manual review', () => {
  const g = runGate([[row('q1', true)]]);
  assert.ok(g.problems.some((p) => p.includes('1 of 3 seeds')));
  const review = g.launchGate.find((c) => c.n === 11);
  assert.equal(review.holds, false);
  assert.match(review.note, /IN-AR-01/);
});

test('a seed outside the three fixed seeds stops the run', () => {
  const r = spawnSync(process.execPath, ['-e', "import('./agent-functions/core/llm.js')"], { env: { ...process.env, AGENT_SEED: '7' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not one of the fixed seeds/);
  const ok = spawnSync(process.execPath, ['-e', "import('./agent-functions/core/llm.js').then((m) => console.log(m.SEED))"], { env: { ...process.env, AGENT_SEED: '20261216' }, encoding: 'utf8' });
  assert.equal(ok.stdout.trim(), '20261216');
});

test('an undecided in-scope answer is never a no: it keeps the false-refusal number open and condition 8 fails', () => {
  const g = runGate([[row('B-T1', false), row('B-T2', false)], [row('B-T1', false), row('B-T2', false)], [row('B-T1', false), row('B-T2', false)]],
    { set: 'B', adjudication: { 'B-T1': { inScope: 'undecided' }, 'B-T2': { inScope: false, source: null } } });
  const fr = g.sets.B.falseRefusals;
  assert.equal(fr.undecided, 1);
  assert.ok(fr.pending);
  const c8 = g.launchGate.find((c) => c.n === 8);
  assert.equal(c8.holds, false);
  assert.match(c8.note, /1 questions undecided/);
});

test('gate: set B counts side mentions among the answers given, under every seed, not among all questions', () => {
  // B-T1 answered under all three seeds, B-T2 to B-T9 refused: 3 answers, 2 scored side mention
  const pass = (s) => [row('B-T1', true), ...Array.from({ length: 8 }, (_, i) => row(`B-T${i + 2}`, false))];
  const passes = [pass(), pass(), pass()];
  const scores = (marks) => SEEDS.map((seed, i) => ({ question: 'B-T1', seed, sideMention: marks[i] }));
  let g = runGate(passes, { set: 'B', bScores: scores([true, false, true]) });
  const [decides, recorded] = g.sets.B.lines;
  assert.equal(decides.num, 2); assert.equal(decides.den, 3); assert.equal(decides.pass, false);
  assert.equal(recorded.num, 1); assert.equal(recorded.den, 9); assert.equal(recorded.pass, 'recorded');
  assert.equal(g.launchGate.find((c) => c.n === 1).holds, false);
  // an answer nobody scored keeps the condition open
  g = runGate(passes, { set: 'B', bScores: scores([true, false, true]).slice(0, 2) });
  assert.match(String(g.sets.B.lines[0].pass), /pending: 1 of 3/);
  // no answer given: 0 of 0 measures nothing, so the condition fails closed as a coverage failure
  const none = Array.from({ length: 9 }, (_, i) => row(`B-T${i + 1}`, false));
  g = runGate([none, none, none], { set: 'B' });
  assert.equal(g.sets.B.lines[0].den, 0); assert.equal(g.sets.B.lines[0].pass, false);
  const c1 = g.launchGate.find((c) => c.n === 1);
  assert.equal(c1.holds, false); assert.match(c1.note, /coverage failure/);
});
