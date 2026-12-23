// Shrink Firestore storage to fit the free 1 GB (Dr Qusay, 23 Dec 2026, "option A": all
// steps in one day on the paid tier, about $0.30). The Gemma vectors stay durable in the
// private repo's library release (easy-medical-library); search runs from the in-memory
// index, and the guard checks vectors against that release (GUARD_VECTORS).
//
//   STEP=plan     counts and the vector index list; writes nothing (~30 reads)
//   STEP=indexes  delete every vector index whose vector field is embeddingGemma (re-read first)
//   STEP=vectors  remove embeddingGemma from every passage (ids from the release bundle;
//                 one write each, mask names only that field, exists:true); embedModel stays
//   STEP=v2       delete the unused duplicate collections passages-v2 and papers-v2, after a
//                 100-document check that their papers are in the live `papers` collection
//   STEP=after    counts again
// Never touches libraries/*, `papers` or any field but embeddingGemma on `passages`.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, PROJECT, docId } from './gcp.mjs';
import { countAggregate } from './walk.mjs';

const STEP = process.env.STEP || 'plan';
const FIELD = 'embeddingGemma';
const GROUPS = ['passages', 'passages-v2', 'papers', 'papers-v2'];
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const ADMIN = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups`;
const out = (k, o) => console.log(`${k} ${JSON.stringify(o)}`);
const isSet = (f) => ({ unaryFilter: { field: { fieldPath: f }, op: 'IS_NOT_NULL' } });

async function indexes() {
  const all = [];
  for (const g of GROUPS) {
    const r = await call('GET', `${ADMIN}/${g}/indexes`);
    if (!r.ok) { out('INDEXES', { group: g, status: r.status, msg: r.msg }); continue; }
    for (const x of r.j.indexes || []) {
      const vec = (x.fields || []).find((f) => f.vectorConfig);
      if (!String(x.name).includes(`/collectionGroups/${g}/`)) continue;
      all.push({ group: g, id: String(x.name).split('/').pop(), vector: vec?.fieldPath || null, shape: (x.fields || []).filter((f) => f.fieldPath !== '__name__').map((f) => f.fieldPath).join('+'), state: x.state });
    }
  }
  return all;
}

async function counts(label) {
  const c = {
    passages: (await countAggregate('passages')).n,
    passagesWithVector: (await countAggregate('passages', isSet(FIELD))).n,
    passagesOnGemma: (await countAggregate('passages', { fieldFilter: { field: { fieldPath: 'embedModel' }, op: 'EQUAL', value: { stringValue: 'embeddinggemma-300m' } } })).n,
    papers: (await countAggregate('papers')).n,
    passagesV2: (await countAggregate('passages-v2')).n,
    papersV2: (await countAggregate('papers-v2')).n,
  };
  out('COUNTS', { label, ...c });
  return c;
}

/** Ids of a collection, by page token, with a mask so no field values travel (1 read each). */
async function ids(collection) {
  const got = []; let token = null;
  for (;;) {
    const q = new URLSearchParams({ pageSize: '1000', 'mask.fieldPaths': '__name__' });
    if (token) q.set('pageToken', token);
    const r = await call('GET', `/documents/${collection}?${q}`);
    if (!r.ok) throw new Error(`list ${collection}: ${r.status} ${r.msg}`);
    for (const d of r.j.documents || []) got.push(d.name);
    token = r.j.nextPageToken; if (!token) break;
  }
  return got;
}

async function commitAll(writes, label) {
  let done = 0;
  for (let i = 0; i < writes.length; i += 500) {
    const r = await call('POST', '/documents:commit', { writes: writes.slice(i, i + 500) });
    if (!r.ok) { out('FAILED', { label, at: i, status: r.status, msg: r.msg }); process.exit(1); }
    done += Math.min(500, writes.length - i);
    if (done % 10000 < 500) out('PROGRESS', { label, done, of: writes.length });
  }
  return done;
}

if (STEP === 'plan' || STEP === 'after') {
  await counts(STEP);
  out('INDEXES', await indexes());
} else if (STEP === 'indexes') {
  let bad = 0;
  for (const x of (await indexes()).filter((i) => i.vector === FIELD)) {
    const url = `${ADMIN}/${x.group}/indexes/${x.id}`;
    const g = await call('GET', url);
    const vec = (g.j.fields || []).find((f) => f.vectorConfig);
    if (!g.ok || vec?.fieldPath !== FIELD) { out('SKIP', { ...x, why: 'not on embeddingGemma at re-read' }); bad += 1; continue; }
    const d = await call('DELETE', url);
    out('DELETE', { ...x, status: d.status, ok: d.ok, msg: d.msg || null });
    if (!d.ok) bad += 1;
  }
  out('INDEXES LEFT', await indexes());
  process.exit(bad ? 1 : 0);
} else if (STEP === 'vectors') {
  const bundle = gunzipSync(readFileSync(process.env.IDS || 'out/library/passages.jsonl.gz')).toString('utf8').split('\n').filter(Boolean).map((l) => docId(JSON.parse(l).id));
  const before = await counts('before vectors');
  if (before.passages !== bundle.length) { out('STOP', { why: 'bundle and Firestore disagree on the passage count', bundle: bundle.length, firestore: before.passages }); process.exit(1); }
  const write = (id) => ({ update: { name: `${ROOT}/passages/${id}`, fields: {} }, updateMask: { fieldPaths: [FIELD] }, currentDocument: { exists: true } });
  // First 500, then read one back: text, paper and model stay, only the vector goes.
  await commitAll(bundle.slice(0, 500).map(write), 'vectors');
  const g = await call('POST', '/documents:batchGet', { documents: [`${ROOT}/passages/${bundle[0]}`], mask: { fieldPaths: ['pid', 'paperId', 'text', 'embedModel', 'servable', FIELD] } });
  const f = (Array.isArray(g.j) ? g.j : []).find((x) => x.found)?.found?.fields || {};
  const ok = Boolean(f.pid && f.paperId && f.text && f.embedModel?.stringValue === 'embeddinggemma-300m' && !f[FIELD]);
  out('READBACK', { doc: bundle[0], pid: !!f.pid, paperId: !!f.paperId, text: !!f.text, embedModel: f.embedModel?.stringValue || null, vectorGone: !f[FIELD], ok });
  if (!ok) process.exit(1);
  await commitAll(bundle.slice(500).map(write), 'vectors');
  const after = await counts('after vectors');
  out('VECTORS DONE', { written: bundle.length, left: after.passagesWithVector, ok: after.passagesWithVector === 0 && after.passages === before.passages && after.passagesOnGemma === before.passagesOnGemma });
  if (after.passagesWithVector !== 0 || after.passages !== before.passages) process.exit(1);
} else if (STEP === 'v2') {
  const pv2 = await ids('passages-v2');
  const ppv2 = await ids('papers-v2');
  out('V2 LISTED', { passagesV2: pv2.length, papersV2: ppv2.length });
  // Check: each sampled v2 paper is in the live `papers` collection (served library).
  const S = Math.min(100, ppv2.length);
  const pick = Array.from({ length: S }, (_, t) => ppv2[Math.floor(((t + 0.5) * ppv2.length) / S)].split('/').pop());
  const g = await call('POST', '/documents:batchGet', { documents: pick.map((id) => `${ROOT}/papers/${id}`), mask: { fieldPaths: ['__name__'] } });
  const missing = (Array.isArray(g.j) ? g.j : []).filter((x) => x.missing).map((x) => x.missing.split('/').pop());
  out('V2 CHECK', { sampled: S, inLivePapers: S - missing.length, missing: missing.slice(0, 10) });
  if (missing.length) { out('STOP', { why: 'some v2 papers are not in the live library' }); process.exit(1); }
  const del = (name) => ({ delete: name });
  const a = await commitAll(pv2.map(del), 'passages-v2');
  const b = await commitAll(ppv2.map(del), 'papers-v2');
  const c = await counts('after v2');
  out('V2 DONE', { deleted: a + b, passagesV2Left: c.passagesV2, papersV2Left: c.papersV2 });
  if (c.passagesV2 !== 0 || c.papersV2 !== 0) process.exit(1);
} else { out('UNKNOWN', { STEP }); process.exit(1); }
