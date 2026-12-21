// Put back the fields the library document lost on 21 Dec, and nothing else.
//
// The pointer flip wrote libraries/child-core-v1 with a whole-document replace, so every
// field the flip did not name was deleted. The pre-flip document was captured verbatim by
// a diag run (50673246645, job 156361891804) at 2026-12-20 20:02Z: library, papers, total,
// embedded, passages, complete, topics, at, embedModel, embedFieldAt, embedField, loaded.
//
// Each restored value has a source:
//   library, at        exactly as the pre-flip document recorded them
//   topics             the loader's own constant (scripts/library/topic.mjs)
//   papers             counted now, from the papers collection
//   passages, embedded, loaded   84,827, the exact count the flip proved (run 50747176623)
//   complete           true: the corpus is fully written and restored
//   embedFieldAt       the flip time, from the document's own embedFlippedAt
//
// `total` is deliberately not written: parts-chain.mjs:43 reads it with `embedded` to
// decide `complete`, which makes it "how many passages the load set out to write" - a
// number only the load run owns. `complete` is written directly, so nothing needs it.
import { call, commit, fromFs } from './gcp.mjs';
import { LIBRARY, TOPICS } from './topic.mjs';

const PCOLL = 'papers';
const PASSAGES = 84827;
const LOADED_AT = new Date('2026-12-13T21:45:57.977Z');
const PAGE = 300;

const show = (label, f) => console.log(`${label} ${JSON.stringify(Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fromFs(v)])))}`);

async function count(collection) {
  let total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: { from: [{ collectionId: collection }], select: { fields: [{ fieldPath: '__name__' }] }, limit: PAGE, offset },
    });
    if (!r.ok) throw new Error(`count ${collection}: ${r.status} ${r.msg}`);
    const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += rows.length;
    if (rows.length < PAGE) break;
  }
  return total;
}

const before = await call('GET', `/documents/libraries/${LIBRARY}`);
show('BEFORE', before.j?.fields);

const papers = await count(PCOLL);
console.log(`COUNTED papers=${papers} passages=${PASSAGES}`);

const flipped = fromFs(before.j?.fields?.embedFlippedAt || null);
const data = {
  library: LIBRARY, papers, passages: PASSAGES, embedded: PASSAGES, loaded: PASSAGES,
  complete: true, topics: TOPICS, at: LOADED_AT,
  embedFieldAt: flipped ? new Date(flipped) : new Date(),
};
const mask = Object.keys(data);
console.log(`WRITING ${JSON.stringify(mask)}`);

const w = await commit([{ path: `libraries/${LIBRARY}`, data }], { mask });
if (!w.ok) { console.log(`RESTORE FAILED ${w.status} ${w.msg}`); process.exit(1); }

const after = await call('GET', `/documents/libraries/${LIBRARY}`);
const f = after.j?.fields || {};
show('AFTER', f);

const kept = ['embedField', 'embedModel', 'embedDims', 'embedFlippedAt'];
const lost = kept.filter((k) => !(k in f));
const missing = mask.filter((k) => !(k in f));
console.log(`CHECK lostPointer=${JSON.stringify(lost)} missingRestored=${JSON.stringify(missing)}`);
if (lost.length || missing.length) { console.log('VERIFY FAILED'); process.exit(1); }
console.log('VERIFIED all fields present');
