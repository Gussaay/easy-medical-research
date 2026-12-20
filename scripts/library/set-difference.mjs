// Is one collection a subset of the other, or do they hold different things?
//
// Topic counts cannot answer that: two collections can share every topic label and
// still hold different papers. This compares the identifiers themselves.
import { call, fromFs } from './gcp.mjs';

async function pageAll(collection, mask) {
  const rows = [];
  let token = '';
  for (let i = 0; i < 400; i += 1) {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (token) qs.set('pageToken', token);
    for (const m of mask) qs.append('mask.fieldPaths', m);
    const r = await call('GET', `/documents/${collection}?${qs.toString()}`);
    if (!r.ok) throw new Error(`${collection}: ${r.status} ${r.msg}`);
    for (const d of r.j.documents || []) {
      rows.push(Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromFs(v)])));
    }
    token = r.j.nextPageToken || '';
    if (!token) break;
  }
  return rows;
}

const v1 = await pageAll('papers', ['id', 'topic', 'title']);
const v2 = await pageAll('papers-v2', ['id', 'topic', 'title']);
const ids1 = new Set(v1.map((p) => p.id));
const ids2 = new Set(v2.map((p) => p.id));
const onlyV2 = v2.filter((p) => !ids1.has(p.id));
const onlyV1 = v1.filter((p) => !ids2.has(p.id));
console.log(`papers: ${ids1.size} ids, papers-v2: ${ids2.size} ids, shared: ${v2.filter((p) => ids1.has(p.id)).length}`);
console.log(`papers-v2 ids NOT in papers: ${onlyV2.length}`);
for (const p of onlyV2.slice(0, 10)) console.log(`  ${p.id}  topic ${p.topic || '(none)'}  title ${p.title || '(not on the document)'}`);
console.log(`papers ids NOT in papers-v2: ${onlyV1.length}`);
for (const p of onlyV1.slice(0, 5)) console.log(`  ${p.id}  topic ${p.topic || '(none)'}`);

const p1 = await pageAll('passages', ['pid', 'paperId']);
const p2 = await pageAll('passages-v2', ['pid', 'paperId']);
const src1 = new Set(p1.map((x) => x.paperId).filter(Boolean));
const src2 = new Set(p2.map((x) => x.paperId).filter(Boolean));
const srcOnlyV2 = [...src2].filter((x) => !src1.has(x));
console.log(`passages: ${p1.length} passages over ${src1.size} sources; passages-v2: ${p2.length} passages over ${src2.size} sources`);
console.log(`passages-v2 sources NOT in passages: ${srcOnlyV2.length}`);
for (const s of srcOnlyV2.slice(0, 10)) console.log(`  ${s}`);
