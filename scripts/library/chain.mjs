// Library v2: the next run, asked for by this one.
//
// A free-key build cannot finish inside one run: the day's request quota ends, a
// job hits its time limit, or a run is cut off. None of those is a failure, so the
// last job of a run reads the artifact's progress.json and, when the corpus is not
// complete, writes the run file for the next run and pushes it. A push of
// agent/pipeline-run.json to library-v2 is what starts a run, so the chain needs
// no scheduler, no default-branch file and no human.
//
// What it will not do:
//  - chain when progress.json is missing or says complete
//  - chain past `maxAttempts` (the run file carries the count), so a bug cannot
//    spin runs for a day
//  - chain while agent/library-stop.json is in the tree
//
// Waiting: a day's quota comes back at midnight Pacific (08:00 UTC). If the last
// stop was that, this job sleeps until just after the reset when the reset is
// within WAIT_MINUTES, and pushes straight away when it is not (the next run's
// embed then stops at once and its own chain job waits the rest). Jobs are free on
// a public repository, so bridging a gap with two short hops costs nothing.
//   GH_TOKEN=... GITHUB_REPOSITORY=owner/repo node scripts/library/chain.mjs
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';

/**
 * One file out of a zip buffer, through the central directory. An Actions
 * artifact is a zip; Node has no zip reader, and the entry is deflated, so it
 * cannot be found by scanning the bytes for its text.
 */
export function zipEntry(buf, name) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i -= 1) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(off) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const entry = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (entry === name || entry.endsWith(`/${name}`)) {
      const lNameLen = buf.readUInt16LE(local + 26);
      const lExtraLen = buf.readUInt16LE(local + 28);
      const start = local + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : inflateRawSync(data);
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const REPO = process.env.GITHUB_REPOSITORY || '';
const TOKEN = process.env.GH_TOKEN || '';
const RUN_ID = process.env.GITHUB_RUN_ID || '';
const RUN_NUMBER = process.env.GITHUB_RUN_NUMBER || '';
const BRANCH = process.env.LIBRARY_BRANCH || 'library-v2';
const RUN_FILE = process.env.RUN_FILE || 'agent/pipeline-run.json';
const MAX_ATTEMPTS = Number(process.env.CHAIN_MAX_ATTEMPTS || 60);
const WAIT_MINUTES = Number(process.env.CHAIN_WAIT_MINUTES || 300);
const log = (...a) => console.log(...a);

const run = () => JSON.parse(readFileSync(RUN_FILE, 'utf8'));

/** The run's library artifact, unzipped far enough to read progress.json. */
async function progress() {
  const headers = { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json' };
  const list = await (await fetch(`https://api.github.com/repos/${REPO}/actions/runs/${RUN_ID}/artifacts`, { headers })).json();
  // The newest library artifact is the one to read: a run that embedded across
  // several jobs leaves one per job, and the earlier ones are incomplete.
  const art = (list.artifacts || [])
    .filter((a) => /^library-/.test(a.name) && !a.expired)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  if (!art) return { why: 'no library artifact on this run' };
  const zip = await fetch(art.archive_download_url, { headers, redirect: 'follow' });
  if (!zip.ok) return { why: `artifact download failed: ${zip.status}` };
  const buf = Buffer.from(await zip.arrayBuffer());
  const entry = zipEntry(buf, 'progress.json');
  if (!entry) return { why: 'no progress.json in the artifact' };
  try { return { progress: JSON.parse(entry.toString('utf8')), artifact: art.name }; } catch { return { why: 'progress.json could not be read' }; }
}

function msUntilReset(now = new Date()) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 0, 0));
  if (reset <= now) reset.setUTCDate(reset.getUTCDate() + 1);
  return reset - now;
}

export async function main() {
if (existsSync('agent/library-stop.json')) { log('kill switch is on: no chain.'); return; }
const runFile = run();
// The job that sees the corpus finished is also the only place the retrieval smoke
// can run: the build job's embed is often paused and a continuation job finishes
// the work, so a smoke that only lived in the build job would never see a complete
// library (run 60, 19 Dec: complete after embed2, and no smoke ran at all).
const say = (kv) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${kv}\n`); };
// A run file may sit at the limit on purpose: the load-only run 65 sets attempt 60
// so a load cannot spawn an embed. "at the limit" therefore means "stop", not "stuck".
const attempt = Number(runFile.resume?.attempt || 0);
const { progress: p, artifact, why } = await progress();
if (!p) { log(`no chain: ${why}.`); return; }
say(`complete=${Boolean(p.complete)}`);
say(`artifact=${artifact}`);
say(`budget=${JSON.stringify({ budget: runFile.budget })}`);
if (p.complete) { log('the corpus is fully embedded: no chain.'); return; }
if (attempt >= MAX_ATTEMPTS) { log(`attempt ${attempt} of ${MAX_ATTEMPTS}: stopping the chain for a human.`); return; }

const quotaStop = /quota/i.test(String(p.stopReason || ''));
if (quotaStop) {
  const wait = Math.min(msUntilReset(), WAIT_MINUTES * 60000);
  if (wait > 60000) { log(`the day's quota is spent: waiting ${Math.round(wait / 60000)} minutes for the reset.`); await new Promise((r) => setTimeout(r, wait)); }
}

const next = {
  ...runFile,
  note: `Run ${RUN_NUMBER} stopped at ${p.embedded} of ${p.of} passages (${p.stopReason}). This run carries on from its artifact; attempt ${attempt + 1} of ${MAX_ATTEMPTS}.`,
  run: Number(runFile.run || 0) + 1,
  steps: (runFile.steps || ['embed']).filter((s) => s !== 'harvest'),
  fromRun: { id: Number(RUN_ID), artifact },
  partsFrom: undefined,
  resume: { of: Number(RUN_NUMBER), attempt: attempt + 1, embedded: p.embedded, at: new Date().toISOString() },
};
const nextText = `${JSON.stringify(next, null, 2)}\n`;
writeFileSync(RUN_FILE, nextText);
log(`run file prepared for run ${next.run}: steps ${next.steps.join(', ')}, from ${artifact}, attempt ${attempt + 1}.`);
if (String(process.env.CHAIN_PUSH || '') !== '1') { log('CHAIN_PUSH is not 1: not pushed.'); return; }

// The push is the thing that starts the next run, so it has to be the last word.
// Run 64's chain (20 Dec) wrote its run file, committed, and was rejected because
// library-v2 had moved while the job slept through a quota wait; the attempt it had
// already written described a push that never landed. So: take the branch as it is
// now, write our file on top of it, and only then commit and push - retrying on a
// fresh base rather than failing on a stale one. A push that still fails leaves the
// branch's own file untouched and exits non-zero, so no attempt is ever counted
// that did not land.
const git = (...a) => execFileSync('git', a, { stdio: 'pipe' }).toString().trim();
const MAX_PUSH_TRIES = Number(process.env.CHAIN_PUSH_TRIES || 3);
let pushed = false;
for (let i = 1; i <= MAX_PUSH_TRIES && !pushed; i += 1) {
  try {
    git('fetch', 'origin', BRANCH);
    git('reset', '--hard', `origin/${BRANCH}`);
    writeFileSync(RUN_FILE, nextText);
    git('-c', 'user.name=library-pipeline', '-c', 'user.email=library@localhost', 'commit', '-am', `Chain: run ${next.run} from ${p.embedded}/${p.of}`);
    git('push', 'origin', `HEAD:${BRANCH}`);
    pushed = true;
    log(`pushed on try ${i}: the next run starts from the push.`);
  } catch (e) {
    log(`push try ${i} failed: ${String(e?.stderr || e?.message || e).slice(0, 300)}`);
  }
}
if (!pushed) {
  // Leave the branch's own run file alone: restore it so nothing here claims an
  // attempt that never reached the branch, and fail loudly for a human.
  try { git('fetch', 'origin', BRANCH); git('reset', '--hard', `origin/${BRANCH}`); } catch { /* nothing left to restore */ }
  log('the next run file could not be pushed: the chain stops here and needs a person.');
  process.exitCode = 1;
}
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main();
