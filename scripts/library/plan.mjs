// v2: the plan job.
//
// Reads agent/pipeline-run.json and refuses the whole run when any step it lists
// has no budget block. A phase that never said what it may spend does not start
// (build skill 0.1). Writes the outputs the workflow's jobs read.
//   node scripts/library/plan.mjs [agent/pipeline-run.json]
import { readFileSync, appendFileSync } from 'node:fs';
import { validateRun, PHASES, JOBS } from './v2/budget.mjs';

const file = process.argv[2] || 'agent/pipeline-run.json';
const raw = readFileSync(file, 'utf8');
let run;
try { run = JSON.parse(raw); } catch (e) { console.log(`${file} is not JSON: ${e.message}`); process.exit(1); }

const check = validateRun(run);
if (!check.ok) {
  console.log(`No budget block, no run. ${file} lists: ${check.steps.join(', ')}.`);
  for (const p of check.problems) console.log(`  - ${p}`);
  console.log(`\nAdd a budget entry for each step, for example:\n${JSON.stringify({
    budget: Object.fromEntries(check.steps.map((s) => [s, Object.fromEntries((PHASES[s] || ['maxUnits']).map((k) => [k, 0]))])),
  }, null, 2)}`);
  process.exit(1);
}

const out = {
  steps: check.steps.join(','),
  limit: String(run.limit ?? 0),
  freeOnly: String(run.freeOnly ?? false),
  // How many of the free keys this run may use. Absent means all five, which is what
  // every run does; a number here is for a deliberate single-key run.
  keys: String(run.keys ?? 5),
  fromRun: String(run.fromRun?.id ?? ''),
  fromArtifact: String(run.fromRun?.artifact ?? ''),
  partsRun: String(run.partsFrom?.id ?? ''),
  partsNumber: String(run.partsFrom?.number ?? ''),
  seeds: String(run.seeds ?? 3),
  repeat: String(run.repeat ?? 1),
  // every phase reads its own entry out of this, and re-checks it before its first batch
  budget: JSON.stringify({ budget: run.budget }),
};
const lines = Object.entries(out).map(([k, v]) => `${k}=${v}`).join('\n');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
console.log(lines.replace(/budget=.*/, `budget=${JSON.stringify(run.budget)}`));
const orphans = check.steps.filter((s) => !JOBS[s]);
if (orphans.length) {
  console.log(`\nNo job runs: ${orphans.join(', ')}. Known steps and the job that runs each: ${Object.keys(JOBS).join(', ')}.`);
  process.exit(1);
}
console.log(`\nRun ${run.run ?? '?'}: ${check.steps.length} step(s), every one budgeted and run by a job:`);
for (const s of check.steps) console.log(`  ${s} -> ${JOBS[s]} (budget: ${Object.keys(run.budget[s]).join(', ')})`);
