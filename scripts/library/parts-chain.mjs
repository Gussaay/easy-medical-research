// Library v2: the next parts run, asked for by this one.
//
// A leg stops on the day's quota long before its shard is embedded - a day buys about
// 4,500 passages and a shard brings more than that - so without this the staged path
// would need a person to push the run file every morning. This reads what the
// collection says the library holds, and when it is not complete writes the run file
// for the next attempt and pushes it, which is what starts the next run.
//
// It waits for the quota reset when the reset is close (the same rule as the
// whole-corpus chain), and it is bounded by `resume.attempt` so a bug cannot spin runs
// for a day.
//
//   GH_TOKEN=... GITHUB_REPOSITORY=owner/repo node scripts/library/parts-chain.mjs
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { call } from './gcp.mjs';

const REPO = process.env.GITHUB_REPOSITORY || '';
const RUN_ID = process.env.GITHUB_RUN_ID || '';
const RUN_NUMBER = process.env.GITHUB_RUN_NUMBER || '';
const BRANCH = process.env.LIBRARY_BRANCH || 'library-v2';
const RUN_FILE = process.env.RUN_FILE || 'agent/parts-run.json';
const MAX_ATTEMPTS = Number(process.env.CHAIN_MAX_ATTEMPTS || 40);
const WAIT_MINUTES = Number(process.env.CHAIN_WAIT_MINUTES || 300);
const log = (...a) => console.log(...a);

function msUntilReset(now = new Date()) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 0, 0));
  if (reset <= now) reset.setUTCDate(reset.getUTCDate() + 1);
  return reset - now;
}

if (existsSync('agent/library-stop.json')) { log('kill switch is on: no chain.'); process.exit(0); }
const runFile = JSON.parse(readFileSync(RUN_FILE, 'utf8'));
const library = runFile.library || 'child-core-v2';
const attempt = Number(runFile.resume?.attempt || 0);

const lib = await call('GET', `/documents/libraries/${library}`);
if (!lib.ok) { log(`no libraries/${library} document: the legs wrote nothing, so there is nothing to carry on from.`); process.exit(0); }
const f = Object.fromEntries(Object.entries(lib.j.fields || {}).map(([k, v]) => [k, v.integerValue ?? v.booleanValue ?? v.stringValue]));
const embedded = Number(f.embedded || 0);
const total = Number(f.passages || 0);
const complete = f.complete === true || f.complete === 'true' || (total > 0 && embedded >= total);
log(`${library}: ${embedded} of ${total} passages embedded.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `complete=${complete}\n`);
if (complete) { log('the corpus is fully embedded: no chain.'); process.exit(0); }
if (!total) { log('the library document says it holds no passages: no chain.'); process.exit(0); }
if (attempt >= MAX_ATTEMPTS) { log(`attempt ${attempt} of ${MAX_ATTEMPTS}: stopping the chain for a human.`); process.exit(0); }

const wait = Math.min(msUntilReset(), WAIT_MINUTES * 60000);
if (wait > 60000) {
  log(`waiting ${Math.round(wait / 60000)} minutes for the daily quota to come back.`);
  await new Promise((r) => setTimeout(r, wait));
}

const next = {
  ...runFile,
  note: `Attempt ${attempt + 1}: ${embedded} of ${total} passages embedded when the last attempt stopped. Same shards, same allocations; merge-add drops what the corpus already holds and embed resumes from the collection.`,
  run: Number(runFile.run || 0) + 1,
  resume: { of: Number(RUN_NUMBER), attempt: attempt + 1, embedded, at: new Date().toISOString() },
};
writeFileSync(RUN_FILE, `${JSON.stringify(next, null, 2)}\n`);
log(`run file written for run ${next.run}, attempt ${attempt + 1}.`);
if (String(process.env.CHAIN_PUSH || '') !== '1') { log('CHAIN_PUSH is not 1: not pushed.'); process.exit(0); }
const git = (...a) => execFileSync('git', a, { stdio: 'pipe' }).toString().trim();
try {
  git('-c', 'user.name=library-pipeline', '-c', 'user.email=library@localhost', 'commit', '-am', `Chain: parts run ${next.run} (${embedded}/${total} embedded)`);
  git('push', 'origin', `HEAD:${BRANCH}`);
  log('pushed: the next parts run starts from the push.');
} catch (e) {
  log(`push failed: ${String(e?.stderr || e?.message || e).slice(0, 300)}`);
  process.exitCode = 1;
}
