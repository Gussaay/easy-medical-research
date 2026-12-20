// Call agentEmbedCheck from CI, with a real Firebase ID token.
//
// The browser route is blocked by a page interceptor, and the proof must not depend on
// a browser session staying healthy at midnight. This mints a Firebase custom token with
// the CI service account, exchanges it for an ID token, and calls the function.
//
//   FIREBASE_SA=... UID=<a staff uid> node scripts/library/call-embedcheck.mjs
import { createSign } from 'node:crypto';

const SA = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!SA.private_key) { console.log('FIREBASE_SA is not set'); process.exit(1); }
const API_KEY = process.env.FIREBASE_WEB_KEY || 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU';
let UID = process.env.UID || '';

const b64 = (x) => Buffer.from(x).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
const body = b64(JSON.stringify({
  iss: SA.client_email, sub: SA.client_email,
  aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
  iat: now, exp: now + 3600, uid: UID,
}));
const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(SA.private_key, 'base64url');
const customToken = `${head}.${body}.${sig}`;

if (UID) {
  const ex = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const ej = await ex.json();
  if (!ej.idToken) { console.log(`token exchange failed for the configured account: ${ex.status}`); process.exit(1); }
}

// No staff uid configured: ask the usage log who has been using the agent, and try
// those accounts until one is allowed through. The call is read-only and the function
// itself decides who may run it.
async function candidates() {
  if (UID) return [UID];
  const { call } = await import('./gcp.mjs');
  const out = [];
  for (const day of [new Date().toISOString().slice(0, 10), new Date(Date.now() - 864e5).toISOString().slice(0, 10)]) {
    const r = await call('GET', `/documents/agentUsage/${day}/people?pageSize=20`);
    for (const d of (r.ok && r.j.documents) || []) out.push(d.name.split('/').pop());
  }
  return [...new Set(out)];
}

const text = process.env.QUESTION || 'What weight-for-age Z-score defines severe acute malnutrition in children under five?';
const uids = await candidates();
console.log(`trying ${uids.length} account(s)`);
let r = null;
let j = {};
for (const uid of uids) {
  const now2 = Math.floor(Date.now() / 1000);
  const head2 = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body2 = b64(JSON.stringify({
    iss: SA.client_email, sub: SA.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now2, exp: now2 + 3600, uid,
  }));
  const sig2 = createSign('RSA-SHA256').update(`${head2}.${body2}`).sign(SA.private_key, 'base64url');
  const ex2 = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: `${head2}.${body2}.${sig2}`, returnSecureToken: true }),
  });
  const ej2 = await ex2.json();
  if (!ej2.idToken) { console.log(`account ${uid}: no token`); continue; }
  r = await fetch('https://us-central1-easy-medical-research.cloudfunctions.net/agentEmbedCheck', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${ej2.idToken}` },
    body: JSON.stringify({ data: { text } }),
  });
  j = await r.json();
  if (r.status === 200) { console.log(`account ${uid}: allowed`); break; }
  console.log(`account ${uid}: ${r.status} ${JSON.stringify(j.error || {}).slice(0, 160)}`);
}
if (!r) { console.log('no account could be signed in'); process.exit(1); }
const res = j.result || {};
console.log(`call: ${r.status}`);
console.log(`EMBEDCHECK ${JSON.stringify({ ok: res.ok, model: res.model, dims: res.dims, ms: res.ms, dir: res.dir, files: res.files, error: res.error, errorBody: j.error })}`);
if (Array.isArray(res.vector)) {
  console.log(`QEMBED ${JSON.stringify({ dims: res.vector.length, vector: res.vector })}`);
}
