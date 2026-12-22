// Two cheap, read-only checks approved by Dr Qusay on 21 Dec 2026, during the freeze.
// Writes nothing (no commit import), walks nothing, pages nothing.
//  1. Aggregation count of passages-v2 documents stamped embedModel = embeddinggemma-300m
//     (about one billed read per 1,000 documents: ~27 reads for 26,781).
//  2. The composite index list for the passages and passages-v2 collection groups
//     (Firestore Admin API: no document reads).
import { call, PROJECT } from './gcp.mjs';
import { countAggregate } from './walk.mjs';

const MODEL = 'embeddinggemma-300m';
const where = { fieldFilter: { field: { fieldPath: 'embedModel' }, op: 'EQUAL', value: { stringValue: MODEL } } };
// Run 2 (22 Dec, after the last Gemini-field batch): how many passages still hold the
// retired `embedding` field (expected 0), and how many hold embeddingGemma (84,827).
for (const field of ['embedding', 'embeddingGemma']) {
  const c = await countAggregate('passages', { unaryFilter: { field: { fieldPath: field }, op: 'IS_NOT_NULL' } });
  console.log(`COUNT ${JSON.stringify({ collection: 'passages', where: `${field} is set`, ...c })}`);
}

for (const group of ['passages', 'passages-v2']) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/${group}/indexes`;
  const r = await call('GET', url);
  if (!r.ok) { console.log(`INDEXES ${group} ${r.status} ${r.msg}`); continue; }
  const rows = (r.j.indexes || []).map((x) => ({
    shape: (x.fields || []).filter((f) => f.fieldPath !== '__name__')
      .map((f) => (f.vectorConfig ? `${f.fieldPath}[vector ${f.vectorConfig.dimension}]` : f.fieldPath)).join('+'),
    state: x.state,
    scope: x.queryScope,
    id: String(x.name || '').split('/').pop(),
    group: String(x.name || '').split('/collectionGroups/')[1]?.split('/')[0],
  }));
  console.log(`INDEXES ${group} ${JSON.stringify(rows)}`);
}
