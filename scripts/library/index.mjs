// Create the vector indexes the prefilter needs, and wait until Firestore reports
// them READY. It writes no documents: an index is built from the values already
// stored, so nothing is re-embedded and no passage is rewritten.
//
//   OUT=out/library BUDGET=... FIREBASE_SA=... node scripts/library/index.mjs
import { readFileSync } from 'node:fs';
import { call, PROJECT } from './gcp.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('index');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const DIMS = 768;
const VECTOR = { fieldPath: 'embedding', vectorConfig: { dimension: DIMS, flat: {} } };
// topic+embedding is the one the cost prefilter needs on a corpus with no servable field.
// The order is the order Firestore asks for, and it is not cosmetic: a query
// filtering on servable and topic needs servable first, then topic, then the
// vector. Firestore named this index itself in run 55's rejection body:
//   --field-config=order=ASCENDING,field-path=servable
//   --field-config=order=ASCENDING,field-path=topic
//   --field-config=vector-config='{"dimension":"768","flat":{}}',field-path=embedding
const WANTED = [
  { name: 'topic+embedding', fields: [{ fieldPath: 'topic', order: 'ASCENDING' }, VECTOR] },
  { name: 'servable+embedding', fields: [{ fieldPath: 'servable', order: 'ASCENDING' }, VECTOR] },
  { name: 'servable+topic+embedding', fields: [{ fieldPath: 'servable', order: 'ASCENDING' }, { fieldPath: 'topic', order: 'ASCENDING' }, VECTOR] },
];
const IX = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/passages/indexes`;

// Only the ones the caller asked for: INDEXES=topic+embedding
// All three by default: the prefilter filters on servable and on topic at once,
// and Firestore needs an index that carries both equality fields before the
// vector field, or the query is rejected with 400 (measured: probe, run 52).
const wanted = String(process.env.INDEXES || 'topic+embedding,servable+topic+embedding').split(',').map((s) => s.trim()).filter(Boolean);
for (const w of WANTED.filter((x) => wanted.includes(x.name))) {
  const r = await call('POST', IX, { queryScope: 'COLLECTION', fields: w.fields });
  console.log(`index ${w.name}: ${r.ok ? 'creating' : r.status === 409 ? 'already there' : `${r.status} ${r.msg}`}`);
  if (!r.ok && r.status !== 409) { console.log('The account cannot create the index (Cloud Datastore Index Admin).'); process.exit(1); }
}

const deadline = Date.now() + Number(BUDGET.maxMinutes) * 60000;
let state = '';
for (;;) {
  try { checkStop(); } catch (e) { if (e instanceof Stopped) { console.log(`stopped: ${e.reason}`); break; } throw e; }
  const r = await call('GET', IX);
  const vec = (r.j.indexes || []).filter((x) => x.fields?.some((f) => f.vectorConfig));
  const shape = (x) => (x.fields || []).map((f) => f.fieldPath).filter((f) => f !== '__name__').join('+');
  const mine = vec.filter((x) => wanted.includes(shape(x)));
  state = mine.map((x) => `${shape(x)}:${x.state}`).join(', ') || `none yet (want ${wanted.join(' and ')}; have ${vec.map(shape).join(', ') || 'nothing'})`;
  console.log(`indexes: ${state}`);
  if (mine.length === wanted.length && mine.every((x) => x.state === 'READY')) break;
  if (Date.now() > deadline) { console.log(`still not READY after ${BUDGET.maxMinutes} minutes; the index build carries on in Firestore`); break; }
  await new Promise((res) => setTimeout(res, 20000));
}
recordBatch({ phase: 'index', model: 'firestore', units: 0, unit: 'indexes', cap: Number(BUDGET.maxMinutes), capUnit: 'minutes', stopReason: state.includes('READY') ? 'ready' : 'not ready in time', library: LIBRARY });
console.log(JSON.stringify({ wanted, state }));
