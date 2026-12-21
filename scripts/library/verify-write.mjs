// The round-trip test: write a document, read every field back, and fail if the set does
// not match. Plus the read-back a loader uses to check its own first batch.
//
// Why it exists: on 21 Dec every vector load replaced each passage with a vector-only
// shell because the write carried no updateMask, and Firestore replaces the whole document
// when a write has no mask. Every run was green. The check that catches it is one document
// written and read back, and it costs one document read.
//
//   FIREBASE_SA=... node scripts/library/verify-write.mjs              # the round trip, then clean up
//   FIREBASE_SA=... node scripts/library/verify-write.mjs --read-back passages-v2/<id>
//   node scripts/library/verify-write.mjs --selftest                   # no network, no credential
import { call, PROJECT, docId } from './gcp.mjs';
import { missingFields, fieldNamesOf, guardLine } from './v2/writelock.mjs';

const SCRATCH = process.env.VERIFY_COLLECTION || '_verify';
const arg = process.argv.slice(2);
const flag = (name) => { const i = arg.indexOf(name); return i >= 0 ? arg[i + 1] : ''; };

const nameOf = (path) => `projects/${PROJECT}/databases/(default)/documents/${path}`;
const field = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) });

async function readNames(path) {
  const r = await call('GET', `/documents/${path}`);
  if (!r.ok) return { ok: false, fields: [], why: `${r.status} ${String(r.msg || '').slice(0, 160)}` };
  return { ok: true, fields: fieldNamesOf(r.j) };
}

async function selftest() {
  const before = ['pid', 'text', 'paperId'];
  const shell = ['embedModel', 'embeddingGemma'];
  if (missingFields(before, shell).length !== 3) throw new Error('selftest: the shell should lose all three');
  if (missingFields(before, [...before, ...shell]).length !== 0) throw new Error('selftest: adding fields must lose none');
  console.log('selftest: ok (the pure check names a vector-only shell correctly)');
}

async function roundTrip() {
  const path = `${SCRATCH}/${docId(`rt-${Date.now()}`)}`;
  const full = { pid: 'rt-1', text: 'a passage that must survive the next write', paperId: 'p-1', section: 'results' };
  const vector = { embedModel: 'embeddinggemma-300m', embeddedGemma: true };

  // 1. create the document the way the corpus write does
  let r = await call('POST', '/documents:commit', { writes: [{ update: { name: nameOf(path), fields: Object.fromEntries(Object.entries(full).map(([k, v]) => [k, field(v)])) } }] });
  if (!r.ok) throw new Error(`create failed: ${r.status} ${String(r.msg || '').slice(0, 160)}`);

  // 2. read every field back
  const afterCreate = await readNames(path);
  if (!afterCreate.ok) throw new Error(`read back failed: ${afterCreate.why}`);
  const lostOnCreate = missingFields(Object.keys(full), afterCreate.fields);
  if (lostOnCreate.length) throw new Error(`the create lost fields: ${lostOnCreate.join(', ')}`);

  // 3. add the vector fields the way a vector load must: masked, so nothing is replaced
  r = await call('POST', '/documents:commit', {
    writes: [{
      update: { name: nameOf(path), fields: Object.fromEntries(Object.entries(vector).map(([k, v]) => [k, field(v)])) },
      updateMask: { fieldPaths: Object.keys(vector) },
    }],
  });
  if (!r.ok) throw new Error(`masked write failed: ${r.status} ${String(r.msg || '').slice(0, 160)}`);

  const afterVector = await readNames(path);
  if (!afterVector.ok) throw new Error(`read back failed: ${afterVector.why}`);
  const lost = missingFields([...Object.keys(full), ...Object.keys(vector)], afterVector.fields);

  // 4. clean up, whatever the result
  await call('DELETE', `/documents/${path}`);

  const guard = { ok: lost.length === 0, path, fields: afterVector.fields, missing: lost, why: lost.length ? `fields lost by the masked write: ${lost.join(', ')}` : '' };
  console.log(guardLine(guard));
  if (!guard.ok) {
    console.log('If this fails, the write path is replacing documents. A vector load must send updateMask.');
    process.exit(1);
  }
  console.log('round trip: ok (create kept every field, the masked write added fields and lost none)');
}

if (arg.includes('--selftest')) await selftest();
else if (arg.includes('--read-back')) {
  const path = flag('--read-back');
  if (!path) { console.log('--read-back needs a document path'); process.exit(2); }
  const got = await readNames(path);
  console.log(got.ok ? `${path}: ${got.fields.length} fields: ${got.fields.join(', ')}` : `${path}: ${got.why}`);
  if (!got.ok) process.exit(1);
} else await roundTrip();
