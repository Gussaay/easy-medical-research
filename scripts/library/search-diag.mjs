// Why does the search answer nothing? Ask the search function itself, not the MCP door,
// so the fault names itself instead of arriving as a 502 from the proxy.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

const here = (p) => new URL(p, import.meta.url);
const pkg = ['../../agent-functions/package.json', '../../functions/package.json'].find((p) => existsSync(here(p.replace('package.json', 'node_modules/firebase-admin'))));
if (!pkg) { console.log('firebase-admin is not installed next to the functions, skipping.'); process.exit(0); }
const require = createRequire(here(pkg));
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PROJECT = 'easy-medical-research';
const WEB_KEY = 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU';
const CALLABLE = (fn) => `https://us-central1-${PROJECT}.cloudfunctions.net/${fn}`;
const QUESTION = process.env.QUESTION || 'zinc for acute diarrhoea in children under five';
const nobrace = (v) => String(v).replace(/\{/g, '<').replace(/\}/g, '>');

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) { console.log('No service account given, skipping.'); process.exit(0); }
initializeApp({ credential: cert(sa), projectId: PROJECT });
const db = getFirestore();
const uid = `ci-search-${process.env.GITHUB_RUN_ID || Date.now()}`;

async function idToken() {
  const custom = await getAuth().createCustomToken(uid);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sign-in for the check account failed: ${j.error?.message || r.status}`);
  return j.idToken;
}

try {
  const idt = await idToken();
  await db.doc(`users/${uid}`).set({ role: 'supervisor', status: 'active', name: 'Search check', ciSmoke: true });
  const t0 = Date.now();
  const r = await fetch(CALLABLE('agentSearch'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${idt}` }, body: JSON.stringify({ data: { question: QUESTION } }) });
  const text = await r.text();
  console.log(`SEARCHCALL status=${r.status} ms=${Date.now() - t0} type=${nobrace(r.headers.get('content-type') || '')} bytes=${text.length}`);
  console.log(`SEARCHBODY ${nobrace(text.slice(0, 300))}`);
  let j = {};
  try { j = JSON.parse(text); } catch { j = {}; }
  const res = j.result || {};
  console.log(`SEARCHLANE ${nobrace(JSON.stringify({ floor: res.floor ?? null, floorLang: res.floorLang ?? null, embedModel: res.embedModel ?? null, embedField: res.embedField ?? null, collection: res.collection ?? null, vectorMode: res.vectorMode ?? null, why: res.why ?? null, bestSim: res.bestSim ?? null, hidden: res.hidden ?? null, passages: (res.passages || []).length, papers: Object.keys(res.papers || {}).length }))}`);
  const top = (res.passages || []).slice(0, 8).map((x) => ({ pid: x.id ?? x.pid, paperId: x.paperId, sim: x.similarity, section: String(x.section || '').slice(0, 40) }));
  console.log(`SEARCHSCORES ${nobrace(JSON.stringify(top))}`);
  const titles = Object.values(res.papers || {}).slice(0, 3).map((pp) => String(pp.title || '').slice(0, 120));
  console.log(`SEARCHTITLES ${nobrace(JSON.stringify(titles))}`);
} catch (e) {
  console.log(`SEARCHCALL threw ${nobrace(String(e?.message || e).slice(0, 400))}`);
} finally {
  await getAuth().deleteUser(uid).catch(() => {});
  await db.doc(`users/${uid}`).delete().catch(() => {});
  console.log('cleaned up the check account');
}
