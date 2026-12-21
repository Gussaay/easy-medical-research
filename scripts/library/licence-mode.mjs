// The licence switch (v2, owner's decision of 17 Dec 2026).
//
// Every passage carries `servable`. In the personal phase everything is servable.
// Before any public or paid release, one command turns the corpus to the
// open-licence rule, without a rebuild:
//
//   OUT=out/library FIREBASE_SA=... node scripts/library/licence-mode.mjs --mode open            (dry run: counts only)
//   OUT=out/library FIREBASE_SA=... node scripts/library/licence-mode.mjs --mode open --apply    (writes the flags)
//   ... --mode all --apply    puts the personal-phase flags back
//
// It reads the library's papers.json for each paper's licence, reads the passage
// ids from Firestore (collection group by library), and writes only the passages
// whose flag changes. It stops at --max-writes (default 20000, inside Firestore's
// free write quota) and can be run again to finish.
//
// The switch is tested before launch, not at launch (the owner's rule): flip it on
// staging, confirm retrieval returns only open-licence content, flip it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { call, commit, docId, PROJECT } from './gcp.mjs';
import { servableFor, pendingLicence } from '../../agent-functions/core/licence.js';

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const MODE = arg('mode', '');
if (!['open', 'all'].includes(MODE)) { console.log('--mode open|all is required'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const OUT = process.env.OUT || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).library || 'child-core-v2';
const MAX = Number(arg('max-writes', '20000'));

const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const byId = new Map(papers.map((p) => [p.id, p]));
const pending = pendingLicence(papers.map((p) => p.licence));

// Every passage of this library, a page at a time: the collection group query the
// load wrote, ordered by document name so the pages do not overlap.
const rows = [];
let last = null;
for (;;) {
  const structuredQuery = {
    from: [{ collectionId: 'passages', allDescendants: true }],
    where: { fieldFilter: { field: { fieldPath: 'library' }, op: 'EQUAL', value: { stringValue: LIBRARY } } },
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    ...(last ? { startAt: { before: false, values: [{ referenceValue: last }] }, offset: 1 } : {}),
    limit: 1000,
  };
  const r = await call('POST', '/documents:runQuery', { structuredQuery });
  if (!r.ok) { console.log(`reading passages failed: ${r.status} ${r.msg}`); process.exit(1); }
  const page = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  for (const x of page) {
    const f = x.document.fields || {};
    const licence = f.licence?.stringValue || 'unknown';
    const servable = f.servable?.booleanValue !== false;
    rows.push({ path: x.document.name.replace(`projects/${PROJECT}/databases/(default)/documents/`, ''), licence, servable });
  }
  if (page.length < 1000) break;
  last = page[page.length - 1].document.name;
}

const want = rows.map((r) => ({ ...r, next: servableFor(r.licence, MODE) }));
const changing = want.filter((r) => r.next !== r.servable);
const summary = {
  mode: MODE, applied: APPLY, library: LIBRARY, passages: rows.length,
  changing: changing.length, maxWrites: MAX,
  byLicence: want.reduce((a, r) => ({ ...a, [r.licence]: (a[r.licence] || 0) + 1 }), {}),
  pendingLicence: pending.total,
  servableAfter: want.filter((r) => r.next).length,
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(`${OUT}/licence-mode-${MODE}.json`, JSON.stringify({ ...summary, at: new Date().toISOString() }, null, 1));

if (!APPLY) { console.log('Dry run: nothing written. Add --apply to write the flags.'); process.exit(0); }
let n = 0;
for (let i = 0; i < changing.length && n < MAX; i += 200) {
  const chunk = changing.slice(i, Math.min(i + 200, MAX - n)).map((r) => ({ path: r.path, data: { servable: r.next }, updateMask: ['servable'] }));
  const res = await commit(chunk, { mask: 'all' });
  if (!res.ok) { console.log(`write failed at ${n}: ${res.status} ${res.msg}`); process.exit(1); }
  n += chunk.length;
}
console.log(JSON.stringify({ written: n, of: changing.length, remaining: changing.length - n }));
if (changing.length - n > 0) console.log('The write cap stopped this run; run it again to finish.');
