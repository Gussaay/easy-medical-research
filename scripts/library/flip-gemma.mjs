// Count the EmbeddingGemma vectors in a library, and move the pointer only when the
// count is exactly the corpus size. No checkpoint, no writing: this is the check and
// the one commit, and nothing else.
//
// One walk, three counters. Total documents, documents carrying embedModel, and
// documents carrying the embeddedGemma flag are three tallies over the same rows, so
// the pass reads each document once rather than once per question.
//
//   LIBRARY_ID=child-core-v1 COLLECTION=passages FIREBASE_SA=... node scripts/library/flip-gemma.mjs
//   ... --flip   moves libraries/{library}.embedField to embeddingGemma when, and only when,
//                the count of documents whose embedModel is embeddinggemma-300m equals EXPECTED.
import { call, commit } from './gcp.mjs';
import { recordBatch } from './v2/ledger.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = process.env.COLLECTION || 'passages';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
const EXPECTED = Number(process.env.EXPECTED || 84827);
const PAGE = Number(process.env.PAGE || 300);
const FLIP = process.argv.includes('--flip');

// One pass over the collection, three counters. Pages by document name rather than by
// offset, because an offset makes the server walk the skipped rows again on every page.
async function tally(collection) {
  let total = 0;
  let carryingModel = 0;
  let embeddedGemmaFlag = 0;
  let pages = 0;
  let after = null;
  for (;;) {
    const q = {
      from: [{ collectionId: collection }],
      select: { fields: [{ fieldPath: '__name__' }, { fieldPath: 'embedModel' }, { fieldPath: 'embeddedGemma' }] },
      limit: PAGE,
    };
    if (after) q.startAt = { values: [{ referenceValue: after }], before: true };
    const r = await call('POST', '/documents:runQuery', { structuredQuery: q });
    if (!r.ok) return { error: `${r.status} ${r.msg}`, total, carryingModel, embeddedGemmaFlag, pages };
    let rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    if (!rows.length) break;
    // Belt and braces: if the server ignored `before`, the boundary document repeats.
    if (after && rows[0].document.name === after) rows = rows.slice(1);
    if (!rows.length) break;
    pages += 1;
    for (const { document: d } of rows) {
      total += 1;
      const f = d.fields || {};
      if (f.embedModel?.stringValue === MODEL) carryingModel += 1;
      if (f.embeddedGemma?.booleanValue === true) embeddedGemmaFlag += 1;
    }
    if (rows.length < PAGE) break;
    after = rows[rows.length - 1].document.name;
  }
  return { total, carryingModel, embeddedGemmaFlag, pages };
}

const t = await tally(COLL);
if (t.error) {
  console.log(`COUNT FAILED ${JSON.stringify({ library: LIBRARY, collection: COLL, why: t.error, countedSoFar: t.total, pages: t.pages })}`);
  process.exit(1);
}
// The numbers come first and whatever they are: a refusal must be diagnosable from the
// log alone, without a second run.
console.log(`COUNT ${JSON.stringify({ library: LIBRARY, collection: COLL, expected: EXPECTED, passages: t.total, carryingModel: t.carryingModel, embeddedGemmaFlag: t.embeddedGemmaFlag, pages: t.pages })}`);

if (!FLIP) { console.log('no --flip: count only'); process.exit(0); }

if (t.carryingModel !== EXPECTED || t.total !== EXPECTED) {
  console.log(`refusing to flip: ${t.carryingModel} of ${t.total} passages in ${COLL} carry ${MODEL}; expected ${EXPECTED} of ${EXPECTED}`);
  process.exit(1);
}
const r = await commit([{
  path: `libraries/${LIBRARY}`,
  data: { embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, embedFlippedAt: new Date() },
}], { mask: 'all' });
if (!r.ok) { console.log(`flip failed: ${r.status} ${r.msg}`); process.exit(1); }
try {
  recordBatch({
    phase: 'flip', model: 'firestore', units: 1, unit: 'pointer', cap: 1, capUnit: 'pointer', stopReason: 'complete', library: LIBRARY,
    note: `libraries/${LIBRARY}.embedField = embeddingGemma, embedModel ${MODEL}, ${t.carryingModel} of ${t.total} passages carry it`,
  });
} catch (e) { console.log(`ledger note failed (not fatal): ${e.message}`); }
console.log(`FLIP ${JSON.stringify({ flipped: true, library: LIBRARY, embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, counted: t.carryingModel, passages: t.total })}`);
