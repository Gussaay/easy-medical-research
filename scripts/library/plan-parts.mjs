// Library v2: read agent/parts-run.json for a per-shard run.
//
// The owner's rule (20 Dec 2026) is that harvest is staged: when a shard finishes,
// merge it, embed it and upload it, then move to the next, rather than waiting for
// the day's whole harvest. This turns that run file into the matrix the workflow
// runs, and refuses a shard that has no allocation - because a shard with no
// allocation has no bound, and the bound is the whole reason the cap exists.
//
//   node scripts/library/plan-parts.mjs agent/parts-run.json
import { readFileSync, appendFileSync } from 'node:fs';

const file = process.argv[2] || 'agent/parts-run.json';
let run;
try { run = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.log(`${file} is not JSON: ${e.message}`); process.exit(1); }

const shards = Array.isArray(run.shards) ? run.shards : [];
if (!shards.length) { console.log(`${file} names no shards.`); process.exit(1); }
const problems = [];
for (const s of shards) {
  if (!s.name) problems.push('a shard has no name');
  if (!Number.isFinite(Number(s.allocation)) || Number(s.allocation) <= 0) problems.push(`shard ${s.name} has no allocation`);
  if (!s.topic) problems.push(`shard ${s.name} has no topic`);
}
if (!run.partsFrom?.id || !run.partsFrom?.number) problems.push('partsFrom needs the run id and number whose part artifacts this reads');
if (!run.budget?.embed?.maxPassages || !Number.isFinite(Number(run.budget.embed.maxSpendUsd))) problems.push('budget.embed needs maxPassages and maxSpendUsd');
if (!run.budget?.load?.maxWrites) problems.push('budget.load needs maxWrites');
if (problems.length) { console.log(`No parts run. ${file}:`); for (const p of problems) console.log(`  - ${p}`); process.exit(1); }

const matrix = { include: shards.map((s) => ({ name: s.name, topic: s.topic, allocation: Number(s.allocation) })) };
const out = {
  matrix: JSON.stringify(matrix),
  partsRun: String(run.partsFrom.id),
  partsNumber: String(run.partsFrom.number),
  budget: JSON.stringify({ budget: run.budget }),
  freeOnly: String(run.freeOnly ?? true),
  // Which library and which collections this run builds. A proof run can build its
  // own library beside the real one rather than into it.
  library: String(run.library || 'child-core-v2'),
  collection: String(run.collection || 'passages-v2'),
  papersCollection: String(run.papersCollection || 'papers-v2'),
};
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${Object.entries(out).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
console.log(`parts run ${run.run ?? '?'}: ${shards.length} shards, allocations ${shards.map((s) => `${s.name}:${s.allocation}`).join(', ')}; parts from run ${run.partsFrom.number}.`);
