// Google Cloud access for the library scripts, with the CI service account
// (FIREBASE_SA, the same secret the deploy uses). Firestore through REST.
import { createSign } from 'node:crypto';

export const PROJECT = process.env.FIREBASE_PROJECT || 'easy-medical-research';
// A local Firestore stub for tests, and only for tests: setting
// FIRESTORE_EMULATOR_HOST points every call at it and skips the service-account
// token. Nothing else changes, so the code under test is the code that runs.
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '';
const DB = EMULATOR
  ? `http://${EMULATOR}/v1/projects/${PROJECT}/databases/(default)`
  : `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`;

let cached = null;
export async function token() {
  if (EMULATOR) return 'emulator';
  if (cached && cached.exp > Date.now() + 60000) return cached.t;
  const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
  if (!sa.private_key) throw new Error('FIREBASE_SA is not set.');
  const b64 = (s) => Buffer.from(s).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${sig}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`No token: ${j.error_description || j.error}`);
  cached = { t: j.access_token, exp: Date.now() + 3500 * 1000 };
  return cached.t;
}

// Every call carries a deadline. A Firestore request that never answers must
// fail and be retried, not hang the step: two floor runs sat in a step for three
// hours with no ledger line because a single fetch had no timeout.
export const CALL_TIMEOUT_MS = Number(process.env.FS_TIMEOUT_MS || 60000);

export async function call(method, path, body) {
  const url = path.startsWith('http') ? path : `${DB}${path}`;
  for (let i = 0; i < 5; i += 1) {
    let r;
    try {
      r = await fetch(url, { method, headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    } catch (e) {
      if (i < 4) { await new Promise((res) => setTimeout(res, 1000 * 2 ** i)); continue; }
      return { ok: false, status: 0, j: {}, msg: `no answer in ${CALL_TIMEOUT_MS} ms: ${String(e?.message || e).slice(0, 120)}` };
    }
    let j = {};
    try { j = await r.json(); } catch { /* empty */ }
    if ((r.status === 429 || r.status >= 500) && i < 4) { await new Promise((res) => setTimeout(res, 1000 * 2 ** i)); continue; }
    return { ok: r.ok, status: r.status, j, msg: j.error ? `${j.error.status || ''} ${j.error.message || ''}`.trim() : '' };
  }
  return { ok: false, status: 0, j: {}, msg: 'gave up' };
}

/** JS value -> Firestore REST value. Float32Array / { vector: [...] } become vectors. */
export function fsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Float32Array || v?.vector) {
    const arr = v instanceof Float32Array ? Array.from(v) : v.vector;
    return { mapValue: { fields: { __type__: { stringValue: '__vector__' }, value: { arrayValue: { values: arr.map((x) => ({ doubleValue: x })) } } } } };
  }
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue) } };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsValue(x)])) } };
}

export function fromFs(val) {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(fromFs);
  if ('mapValue' in val) {
    const f = val.mapValue.fields || {};
    if (f.__type__?.stringValue === '__vector__') return fromFs(f.value);
    return Object.fromEntries(Object.entries(f).map(([k, x]) => [k, fromFs(x)]));
  }
  return null;
}

/**
 * Up to 500 set-writes in one commit. docs: [{ path: 'passages/x', data: {...} }]
 *
 * A Firestore `update` with no updateMask REPLACES the document: every field the write
 * does not name is deleted, and the call still answers 200. That is how `passages` lost
 * its text on 21 Dec - a vector load named five fields and Firestore deleted the other
 * eight, on all 84,827 documents, with every run green.
 *
 * So the mask is always sent. By default it is the fields this write names, which can
 * only add or change them. A deliberate whole-document write passes { mask: 'all' } and
 * says so at the call site.
 */
export async function commit(docs, opts = {}) {
  const mask = opts.mask;
  const writes = docs.map((d) => {
    const write = { update: { name: `projects/${PROJECT}/databases/(default)/documents/${d.path}`, fields: Object.fromEntries(Object.entries(d.data).map(([k, v]) => [k, fsValue(v)])) } };
    if (mask !== 'all') write.updateMask = { fieldPaths: mask ? Array.from(mask) : Object.keys(d.data) };
    return write;
  });
  return call('POST', '/documents:commit', { writes });
}

/**
 * Read one written document back and name the fields it should still hold but does not.
 * A commit answers 200 whether it replaced the document or added to it, so a read after
 * the write is the only evidence that the write kept what it did not name.
 *
 * The fields to check are the ones the write did NOT name: checking only the written
 * fields passes in exactly the failure this exists to catch.
 */
export async function verifyKept(path, mustKeep, callFn = call) {
  const r = await callFn('GET', `/documents/${path}`);
  if (!r.ok) return { ok: false, path, read: false, missing: [], fields: [], why: `read failed: ${r.status} ${r.msg}` };
  const fields = Object.keys(r.j.fields || {}).sort();
  const missing = mustKeep.filter((f) => !fields.includes(f));
  return { ok: missing.length === 0, path, read: true, missing, fields, why: '' };
}

/** One line for the job log. A check that could not run is not a pass. */
export function guardLine(g) {
  if (!g.read) return `WRITE CHECK: could not read ${g.path} back (${g.why}). Stopping: a check that cannot run is not a pass.`;
  if (g.ok) return `WRITE CHECK ok: ${g.path} still holds ${g.fields.length} fields after the write.`;
  return `WRITE CHECK FAILED: ${g.path} lost ${g.missing.join(', ')}. The write replaced the document instead of adding to it. Stopping the run.`;
}

export const docId = (passageId) => passageId.replace(/[#/]/g, '_');
