// Asks the worker for a job and gives back its answer. Where a worker cannot start or stops (an old
// browser, a test), the same job runs here, so nothing depends on it.
import { JOBS } from './checkrun.js';

const HOLD = new Set(['dataset', 'plan', 'scopus', 'papers', 'analysis', 'checks', 'review', 'layers', 'corrections']);
let worker = null;
let off = typeof Worker === 'undefined';
let next = 1;
const waiting = new Map();
const names = new Map(); // key -> { value, name } last sent

function start() {
  if (worker || off) return worker;
  try {
    worker = new Worker(new URL('./checkworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.error) w.local(); else w.done(data.out);
    };
    worker.onerror = () => fail();
    worker.onmessageerror = () => fail();
  } catch { fail(); }
  return worker;
}
/** The worker is gone: what it still owed is done here. */
function fail() {
  off = true;
  worker?.terminate?.();
  worker = null;
  names.clear();
  const left = [...waiting.values()];
  waiting.clear();
  left.forEach((w) => w.local());
}

function pack(input) {
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'input') { out[k] = pack(v); continue; }
    if (!HOLD.has(k) || !v || typeof v !== 'object') { out[k] = v; continue; }
    const last = names.get(k);
    if (last?.value !== v) {
      if (last) worker.postMessage({ drop: last.name });
      const name = `${k}:${next}`;
      next += 1;
      worker.postMessage({ hold: name, value: v });
      names.set(k, { value: v, name });
    }
    out[k] = { held: names.get(k).name };
  }
  return out;
}

/** job: a name of JOBS. Resolves with its result; rejects only when the job itself cannot be done. */
export function runJob(job, input) {
  return new Promise((resolve, reject) => {
    const local = () => { try { resolve(JOBS[job](input)); } catch (e) { reject(e); } };
    if (!start()) { local(); return; }
    const id = next;
    next += 1;
    waiting.set(id, { done: resolve, local });
    // Something that cannot be sent (a function inside it) is not worth losing the job for.
    try { worker.postMessage({ id, job, input: pack(input) }); } catch { waiting.delete(id); local(); }
  });
}
