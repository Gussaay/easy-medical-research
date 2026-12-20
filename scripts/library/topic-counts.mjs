// What topics are actually in the collections, from Firestore rather than from any
// artifact. An artifact's capped-*.json says what a merge wrote; this says what a
// reader would find.
import { call, fromFs } from './gcp.mjs';

const COLLECTIONS = (process.env.COLLECTIONS || 'papers,papers-v2').split(',');

async function pageAll(collection, mask) {
  const rows = [];
  let token = '';
  for (let i = 0; i < 200; i += 1) {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (token) qs.set('pageToken', token);
    for (const m of mask) qs.append('mask.fieldPaths', m);
    const r = await call('GET', `/documents/${collection}?${qs.toString()}`);
    if (!r.ok) throw new Error(`${collection}: ${r.status} ${r.msg}`);
    for (const d of r.j.documents || []) {
      rows.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromFs(v)])) });
    }
    token = r.j.nextPageToken || '';
    if (!token) break;
  }
  return rows;
}

for (const collection of COLLECTIONS) {
  const rows = await pageAll(collection, ['topic', 'topics', 'harvestedAt', 'addedAt', 'at', 'dateSource', 'effectiveDate', 'source']);
  const counts = new Map();
  for (const r of rows) {
    const t = Array.isArray(r.topics) ? r.topics : (r.topic ? [r.topic] : []);
    if (!t.length) { counts.set('(no topic)', (counts.get('(no topic)') || 0) + 1); continue; }
    for (const x of t) counts.set(String(x), (counts.get(String(x)) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`${collection}: ${rows.length} documents, ${sorted.length} distinct topic values`);
  for (const [t, n] of sorted) console.log(`  ${n}\t${t}`);
  const sample = rows[0] || {};
  console.log(`  fields on the first document: ${Object.keys(sample).join(', ')}`);
  const dates = rows.map((r) => r.harvestedAt || r.addedAt || r.at || '').filter(Boolean).sort();
  console.log(`  harvest/added dates recorded: ${dates.length ? `${dates[0]} .. ${dates[dates.length - 1]}` : 'none on any document'}`);
}
