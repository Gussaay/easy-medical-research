// Read a document back after writing it, and say what disappeared.
//
// On 21 Dec 2026 every vector load replaced each passage document with a vector-only
// shell: `commit()` sent `update` writes with no `updateMask`, and Firestore replaces the
// whole document when a write carries no mask. Two collections lost their text - 84,827
// documents in `passages`, 26,781 in `passages-v2` - and every run reported success,
// because a write that destroys fields is still a 200.
//
// The only thing that catches that is reading the document back. This module is the small
// piece every loader needs: after the first batch, ask Firestore for one of the documents
// it just wrote and check that the fields which must survive are still there.

/**
 * Pure: which fields are in `before` but missing from `after`.
 * The unit under test, and the thing a loader asks before it trusts its own write.
 */
export function missingFields(before, after) {
  const have = new Set(after);
  return [...new Set(before)].filter((f) => !have.has(f)).sort();
}

/** Field names of a document, from a Firestore REST document body. */
export function fieldNamesOf(doc) {
  return Object.keys((doc && doc.fields) || {}).sort();
}

/**
 * Read a document's field names. `call` is passed in so the caller keeps using the one
 * transport in gcp.mjs and a test can hand in a stub.
 */
export async function readFieldNames(path, call, mask = []) {
  const q = mask.length ? `?mask.fieldPaths=${mask.map(encodeURIComponent).join('&mask.fieldPaths=')}` : '';
  const r = await call('GET', `/documents/${path}${q}`);
  if (!r.ok) return { ok: false, status: r.status, fields: [], why: `${r.status} ${String(r.msg || '').slice(0, 160)}` };
  return { ok: true, status: r.status, fields: fieldNamesOf(r.j) };
}

/**
 * Check one document after a write: every field in `mustKeep` is still present.
 * Returns { ok, path, fields, missing, why } and never throws - a failed check is a
 * result the loader turns into a stop, not an exception it swallows.
 */
export async function verifyKept(path, mustKeep, call) {
  const got = await readFieldNames(path, call);
  if (!got.ok) return { ok: false, path, fields: got.fields, missing: [], why: got.why };
  const missing = missingFields(mustKeep, got.fields);
  return { ok: missing.length === 0, path, fields: got.fields, missing, why: missing.length ? `fields lost by the write: ${missing.join(', ')}` : '' };
}

/**
 * The loader's guard: verify the first document written and stop the run if it lost a field.
 *
 *   const guard = await verifyKept(`${COLL}/${docId(rows[0].id)}`, ['text', 'pid', 'paperId'], call);
 *   if (!guard.ok) throw new Error(`write lost fields on ${guard.path}: ${guard.why}`);
 *
 * Called after the first batch and not after every batch: one read is enough to know
 * whether the write path replaces documents, and it costs one document read instead of
 * hundreds.
 */
export function guardLine(guard) {
  return guard.ok
    ? `write check: ${guard.path} still has ${guard.fields.length} fields (${guard.fields.join(', ')})`
    : `WRITE CHECK FAILED: ${guard.path}: ${guard.why}`;
}
