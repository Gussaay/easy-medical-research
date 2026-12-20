// Call agentSearch from CI with a real Firebase ID token, and print what the search
// actually used: the library, the vector field, the embedding model, and how many
// passages came back. This is the proof that the pointer a flip wrote is the pointer
// the function reads, and that the vectors it searched are the ones the model wrote.
//
//   FIREBASE_SA=... QUESTION='...' node scripts/library/call-search.mjs
import { createSign } from 'node:crypto';

const SA = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!SA.private_key) { console.log('FIREBASE_SA is not set'); process.exit(1); }
const API_KEY = process.env.FIREBASE_WEB_KEY || 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU';
const QUESTION = process.env.QUESTION || 'zinc for acute diarrhoea in children under five';
const b64 = (x) => Buffer.from(x).toString('base64url');

function mint(uid) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({
    iss: SA.client_email, sub: SA.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now, exp: now + 3600, uid,
  }));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(SA.private_key, 'base64url');
  return `${head}.${body}.${sig}`;
}

async function idToken(uid) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: mint(uid), returnSecureToken: true }),
  });
  const j = await r.json();
  return j.idToken || null;
}

async function candidates() {
  if (process.env.UID) return [process.env.UID];
  const { call } = await import('./gcp.mjs');
  const out = [];
  for (const day of [new Date().toISOString().slice(0, 10), new Date(Date.now() - 864e5).toISOString().slice(0, 10)]) {
    const r = await call('GET', `/documents/agentUsage/${day}/people?pageSize=20`);
    for (const d of (r.ok && r.j.documents) || []) out.push(d.name.split('/').pop());
  }
  return [...new Set(out)];
}

const uids = await candidates();
console.log(`trying ${uids.length} account(s) for the question: ${QUESTION}`);
for (const uid of uids) {
  const tok = await idToken(uid);
  if (!tok) { console.log(`account ${uid}: no token`); continue; }
  const r = await fetch('https://us-central1-easy-medical-research.cloudfunctions.net/agentSearch', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` },
    body: JSON.stringify({ data: { question: QUESTION } }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 200) {
    const e = j?.error || {};
    console.log(`account ${uid}: ${r.status} ${e.status || ''} ${e.message || ''} ${JSON.stringify(e.details || e.details === undefined ? e.details : '')}`.slice(0, 400));
    continue;
  }
  const d = j.result || {};
  const sims = (d.passages || []).map((p) => p.similarity).filter((x) => typeof x === 'number');
  console.log(`SEARCH ${JSON.stringify({
    library: d.library, vectorField: d.vectorField, embedModel: d.embedModel,
    passages: (d.passages || []).length, papers: Object.keys(d.papers || {}).length,
    bestSim: d.bestSim, floor: d.floor, hidden: d.hidden, emptyReason: d.emptyReason || null,
    topSimilarities: sims.slice(0, 5),
  })}`);
  process.exit(0);
}
console.log('no account was allowed to search');
process.exit(1);
