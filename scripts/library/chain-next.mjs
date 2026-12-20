// Start the next embed run when this one stops with the corpus unfinished.
//
// A six-hour job limit is not the end of the work: 84,827 passages at ~2.25 a second is
// about ten and a half hours. Without this the library sits half-embedded until someone
// wakes up. Three guards, because an unattended loop is worse than a stalled one: only
// an embed chains, only a checkpoint that holds vectors chains, and no more than six
// runs chain from the original request.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const RUN_NUMBER = process.env.RUN_NUMBER || '';
const RUN_ID = process.env.RUN_ID || '';
if (!RUN_NUMBER || !RUN_ID) { console.log('no run identity: not chaining'); process.exit(0); }

let chain = 0;
try { chain = Number(JSON.parse(readFileSync('agent/gemma-run.json', 'utf8')).chain || 0); } catch { chain = 0; }

let ids = 0;
try { ids = JSON.parse(readFileSync('out/library/gemma.ids.json', 'utf8')).ids.length; } catch { ids = 0; }
let rows = 0;
try { rows = gunzipSync(readFileSync('out/library/passages.jsonl.gz')).toString('utf8').split('\n').filter(Boolean).length; } catch { rows = 0; }

console.log(`checkpoint ${ids} of ${rows}, chain ${chain}`);
if (!ids) { console.log('no vectors in the checkpoint: a run that embedded nothing would loop, so not chaining'); process.exit(0); }
if (!rows) { console.log('no corpus to compare against: not chaining'); process.exit(0); }
if (ids >= rows) { console.log('the corpus is finished: nothing to chain'); process.exit(0); }
if (chain >= 6) { console.log('chain limit reached: stopping rather than running unattended all night'); process.exit(0); }

const req = {
  action: 'embed',
  fromRun: RUN_NUMBER,
  runId: RUN_ID,
  library: process.env.LIBRARY || '',
  collection: process.env.COLL || '',
  chain: chain + 1,
  note: `chained from run ${RUN_NUMBER} at ${ids} of ${rows} passages`,
};
writeFileSync('agent/gemma-run.json', `${JSON.stringify(req)}\n`);
console.log('chaining:', JSON.stringify(req));
