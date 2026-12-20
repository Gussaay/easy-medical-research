// v2: the ledger.
//
// One line per batch, appended to agent/library/<library>/ledger.jsonl and
// committed, so a kill or a cancelled job loses at most one batch and the spend
// can be read from the repo without opening a run log. A line says: when, which
// phase, which model, how many units, what it cost, the running total, the cap
// and why the batch stopped.
//
// The commit is best effort: a job without push permission still writes the
// line locally and says so. It never throws, because losing the ledger must not
// lose the work.
import { appendFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

export const LEDGER_DIR = (library = process.env.LIBRARY_ID || 'child-core-v2') => `agent/library/${library}`;
/**
 * One file per job. The harvest matrix runs five jobs at once and each one commits
 * its own line, so a single shared file loses every line but the winner of the
 * push race (run 58: two harvest jobs finished, one line landed). A job names
 * itself in LEDGER_SHARD (the workflow passes github.job); without it the plain
 * ledger.jsonl is used, which is what a local run wants.
 */
export const LEDGER_FILE = (library, shard = process.env.LEDGER_SHARD || '') => `${LEDGER_DIR(library)}/ledger${shard ? `.${String(shard).replace(/[^\w.-]+/g, '-')}` : ''}.jsonl`;

/** Every ledger file of a library, so a total still covers all the jobs. */
export function ledgerFiles(library) {
  const dir = LEDGER_DIR(library);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^ledger(\.[\w.-]+)?\.jsonl$/.test(f)).map((f) => `${dir}/${f}`).sort();
}

/** One ledger line. Money is in US dollars; a free-tier batch costs 0. */
export function ledgerLine({
  phase, model = '', units = 0, unit = 'units', inputTokens = 0, costUsd = 0,
  cap = null, capUnit = '', stopReason = '', library = process.env.LIBRARY_ID || 'child-core-v2',
  note = '', at = new Date(),
}) {
  return {
    ts: at.toISOString(), library, phase, model, units, unit, inputTokens,
    costUsd: round6(costUsd), totalUsd: null, cap, capUnit, stopReason,
    // the number the line is about, when the unit alone does not say it (a smoke
    // run's units are questions, and the hit rate is what matters). Empty otherwise.
    ...(note ? { note } : {}),
  };
}

const round6 = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;

/** The running total before this line: every ledger file of the library, not only this job's. */
export function ledgerTotal(file, library) {
  const files = library ? ledgerFiles(library) : (existsSync(file) ? [file] : []);
  if (!files.length) return { units: {}, costUsd: 0, lines: 0 };
  const lines = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean)).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const units = {};
  let costUsd = 0;
  for (const l of lines) { units[l.phase] = (units[l.phase] || 0) + (Number(l.units) || 0); costUsd += Number(l.costUsd) || 0; }
  return { units, costUsd: round6(costUsd), lines: lines.length };
}

/** Append one line with its running total. Returns the line as written. */
export function appendLedger(line, { file } = {}) {
  const path = file || LEDGER_FILE(line.library);
  mkdirSync(dirname(path), { recursive: true });
  const before = ledgerTotal(path, line.library);
  const written = { ...line, totalUsd: round6(before.costUsd + (Number(line.costUsd) || 0)) };
  appendFileSync(path, `${JSON.stringify(written)}\n`);
  return written;
}

/**
 * Commit the ledger. Called after every batch when LEDGER_COMMIT=1 (the
 * workflow sets it and gives the job contents: write). Best effort: returns
 * { committed, reason } and never throws.
 */
export function commitLedger(message, { file, env = process.env, cwd = process.cwd() } = {}) {
  const path = file || LEDGER_FILE();
  if (String(env.LEDGER_COMMIT || '') !== '1') return { committed: false, reason: 'LEDGER_COMMIT is not 1' };
  if (!existsSync(path)) return { committed: false, reason: 'no ledger file yet' };
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
  // Every job checks out the commit that started the run, and the first job to
  // commit moves the branch on. Without a rebase before the push, every later job's
  // push is rejected and its line is lost (run 58: the merge and embed lines).
  // Each job writes its own file, so a rebase cannot conflict.
  const branch = String(env.LIBRARY_BRANCH || 'library-v2');
  let last = '';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      if (attempt === 0) {
        git('add', path);
        git('-c', 'user.name=library-pipeline', '-c', 'user.email=library@localhost', 'commit', '-m', `ledger: ${message}`.slice(0, 120), '--', path);
      } else {
        git('fetch', '-q', 'origin', branch);
        git('-c', 'user.name=library-pipeline', '-c', 'user.email=library@localhost', 'rebase', 'FETCH_HEAD');
      }
      git('push', 'origin', `HEAD:${branch}`);
      return { committed: true, reason: '' };
    } catch (e) {
      last = String(e?.stdout || '') + String(e?.stderr || '') + String(e?.message || '');
      if (/nothing to commit|no changes added/i.test(last)) return { committed: false, reason: 'nothing to commit' };
      if (!/rejected|non-fast-forward|fetch first|failed to push/i.test(last)) return { committed: false, reason: last.slice(0, 200) || 'git failed' };
      try { git('rebase', '--abort'); } catch { /* nothing to abort */ }
    }
  }
  return { committed: false, reason: last.slice(0, 200) || 'git failed' };
}

/** Record one batch: append the line and commit it. Returns the written line. */
export function recordBatch(fields, opts = {}) {
  const line = appendLedger(ledgerLine(fields), opts);
  // commit the same file that was written: without the explicit path the commit
  // step falls back to the default library, which is not always this line's
  const c = commitLedger(`${line.phase} ${line.units} ${line.unit}${line.stopReason ? ` (${line.stopReason})` : ''}`, { ...opts, file: opts.file || LEDGER_FILE(line.library) });
  return { line, commit: c };
}
