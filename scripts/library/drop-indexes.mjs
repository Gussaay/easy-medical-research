// Step 4 of the owner's plan for the retired Gemini field (21 Dec 2026): once no passage
// holds `embedding`, remove the vector indexes built on it. Deletes only the index ids in
// agent/drop-indexes-run.json, and only after re-reading each one: it must be on the
// collection named there and its vector field must be `embedding`. Reads no documents.
// Deleting an index is undone by creating it again (Firestore rebuilds it).
import { readFileSync } from 'node:fs';
import { call, PROJECT } from './gcp.mjs';

const spec = JSON.parse(readFileSync('agent/drop-indexes-run.json', 'utf8'));
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups`;
let bad = 0;
for (const { group, id } of spec.indexes) {
  const url = `${base}/${group}/indexes/${id}`;
  const r = await call('GET', url);
  const vec = (r.j.fields || []).find((f) => f.vectorConfig);
  const shape = (r.j.fields || []).filter((f) => f.fieldPath !== '__name__').map((f) => f.fieldPath).join('+');
  if (!r.ok || vec?.fieldPath !== 'embedding') { console.log(`SKIP ${JSON.stringify({ group, id, status: r.status, shape, why: 'not an index on embedding' })}`); bad += 1; continue; }
  const d = await call('DELETE', url);
  console.log(`DELETE ${JSON.stringify({ group, id, shape, status: d.status, ok: d.ok, msg: d.msg || null })}`);
  if (!d.ok) bad += 1;
}
process.exit(bad ? 1 : 0);
