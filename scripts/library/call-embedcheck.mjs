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
const UID = process.env.UID || '';
if (!UID) { console.log('UID is not set: the callable is staff-only, so it needs a staff account'); process.exit(1); }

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

const ex = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ token: customToken, returnSecureToken: true }),
});
const ej = await ex.json();
if (!ej.idToken) { console.log(`token exchange failed: ${ex.status} ${JSON.stringify(ej).slice(0, 300)}`); process.exit(1); }

const text = process.env.QUESTION || 'What weight-for-age Z-score defines severe acute malnutrition in children under five?';
const r = await fetch('https://us-central1-easy-medical-research.cloudfunctions.net/agentEmbedCheck', {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${ej.idToken}` },
  body: JSON.stringify({ data: { text } }),
});
const j = await r.json();
const res = j.result || {};
console.log(`call: ${r.status}`);
console.log(`EMBEDCHECK ${JSON.stringify({ ok: res.ok, model: res.model, dims: res.dims, ms: res.ms, dir: res.dir, files: res.files, error: res.error, errorBody: j.error })}`);
if (Array.isArray(res.vector)) {
  console.log(`QEMBED ${JSON.stringify({ dims: res.vector.length, vector: res.vector })}`);
}
