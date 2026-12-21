// Repair: libraries/child-core-v2 was written by my restore script, which took LIBRARY
// from scripts/library/topic.mjs ('child-core-v2') instead of the v1 library the flip
// touched. It wrote nine v1-shaped fields onto the v2 document. No field was deleted -
// the mask named only those nine - but six values are now wrong for v2 and two fields
// exist there that did not before.
//
// Every value below is the verbatim BEFORE line from run 50753197576:
//   at 2026-12-20T19:38:33.443Z, licenceMode all, topics [pneumonia-ari,
//   nutrition-growth, imnci], papersCollection papers-v2, collection passages-v2,
//   passages 26781, complete false, corpusWritten true, workers 5,
//   library child-core-v2, embedded 8550, papers 1067
// Fields that were not in that line (loaded, embedFieldAt) are deleted, not zeroed.
import { call, commit, fromFs } from './gcp.mjs';

const LIBRARY = 'child-core-v2';
const show = (label, f) => console.log(`${label} ${JSON.stringify(Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fromFs(v)])))}`);

const before = await call('GET', `/documents/libraries/${LIBRARY}`);
show('BEFORE', before.j?.fields);

const data = {
  papers: 1067,
  passages: 26781,
  embedded: 8550,
  complete: false,
  at: new Date('2026-12-20T19:38:33.443Z'),
  loaded: null,
  embedFieldAt: null,
};
const mask = Object.keys(data);
console.log(`WRITING ${JSON.stringify(mask)}`);

const w = await commit([{ path: `libraries/${LIBRARY}`, data }], { mask });
if (!w.ok) { console.log(`REPAIR FAILED ${w.status} ${w.msg}`); process.exit(1); }

const after = await call('GET', `/documents/libraries/${LIBRARY}`);
const f = after.j?.fields || {};
show('AFTER', f);
const want = { papers: 1067, passages: 26781, embedded: 8550, complete: false, at: '2026-12-20T19:38:33.443Z', library: 'child-core-v2', collection: 'passages-v2', papersCollection: 'papers-v2', licenceMode: 'all', workers: 5, corpusWritten: true };
const bad = Object.entries(want).filter(([k, v]) => String(fromFs(f[k])) !== String(v));
const extra = ['loaded', 'embedFieldAt'].filter((k) => k in f);
console.log(`CHECK wrong=${JSON.stringify(bad)} extra=${JSON.stringify(extra)}`);
if (bad.length || extra.length) { console.log('REPAIR VERIFY FAILED'); process.exit(1); }
console.log('REPAIRED libraries/child-core-v2 is back to its recorded values');
