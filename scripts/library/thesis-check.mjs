// The library search on one real thesis (owner, 22 Dec 2026: "try it with Malaz's
// research"): the questions of agent/testset/thesis-ftt.json (written from the topics
// of a local thesis on failure to thrive in infants, in our own words) plus a few more
// taken from the thesis's own objectives, through the deployed agentSearch, as the app
// calls it. Prints per question: passages shown, best similarity, where it searched, and
// the titles of the papers shown (published papers only, never thesis text).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../../agent-functions/package.json', import.meta.url));
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const PROJECT = 'easy-medical-research';
const WEB_KEY = 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU'; // public web identifier, as in src/lib/firebase.js
const spec = JSON.parse(readFileSync('agent/testset/thesis-ftt.json', 'utf8'));
const extra = [
  { id: 'MZ-EN-01', lang: 'en', question: 'How common is failure to thrive among infants under six months living in orphanages or institutional care?' },
  { id: 'MZ-EN-02', lang: 'en', question: 'What volume of formula milk in ml per kg per day does a young infant need to gain weight?' },
  { id: 'MZ-EN-03', lang: 'en', question: 'Is weight-for-age z-score below -2 a valid way to diagnose failure to thrive in infants under six months?' },
  { id: 'MZ-EN-04', lang: 'en', question: 'Are congenital anomalies a risk factor for failure to thrive in young infants?' },
  { id: 'MZ-EN-05', lang: 'en', question: 'Does the caregiver-to-infant ratio in orphanages affect infant growth?' },
  { id: 'MZ-AR-01', lang: 'ar', question: 'ما مدى انتشار فشل النمو بين الرضع في دور الأيتام؟' },
  { id: 'MZ-AR-02', lang: 'ar', question: 'ما كمية الحليب الصناعي اللازمة للرضيع لكل كيلوغرام في اليوم؟' },
];
const questions = [...spec.questions, ...extra];
const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) { console.log('No service account given.'); process.exit(1); }
initializeApp({ credential: cert(sa), projectId: PROJECT });
const db = getFirestore();
const uid = `ci-thesis-${process.env.GITHUB_RUN_ID || Date.now()}`;
async function call(token, data) {
  for (let i = 0; i < 6; i += 1) {
    const r = await fetch(`https://us-central1-${PROJECT}.cloudfunctions.net/agentSearch`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ data }) });
    let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
    if (j.result || j.error) return j;
    await new Promise((res) => setTimeout(res, 15000));
  }
  return { error: { message: 'no answer' } };
}

let failed = false;
try {
  await db.doc(`users/${uid}`).set({ role: 'supervisor', status: 'active', name: 'Thesis search check', ciSmoke: true, aiTrialStartedAt: FieldValue.serverTimestamp() });
  const custom = await getAuth().createCustomToken(uid);
  const s = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) })).json();
  if (!s.idToken) throw new Error(`sign-in failed: ${s.error?.message || ''}`);
  let withPassages = 0; let notMemory = 0;
  for (const q of questions) {
    const t = Date.now();
    const j = await call(s.idToken, { question: q.question, dataConsent: true });
    const ms = Date.now() - t;
    if (j.error) { console.log(`Q ${JSON.stringify({ id: q.id, refused: j.error.message || j.error.status, ms })}`); continue; }
    const r = j.result;
    const n = (r.passages || []).length;
    if (n) withPassages += 1;
    if (r.searchedIn !== 'memory') notMemory += 1;
    const titles = [...new Set((r.passages || []).map((p) => r.papers?.[p.paperId]?.title).filter(Boolean))].slice(0, 3).map((x) => String(x).slice(0, 90));
    console.log(`Q ${JSON.stringify({ id: q.id, lang: q.lang, shown: n, papers: Object.keys(r.papers || {}).length, bestSim: r.bestSim, searchedIn: r.searchedIn, ms, titles })}`);
  }
  console.log(`RESULT ${JSON.stringify({ questions: questions.length, withPassages, empty: questions.length - withPassages, notInMemory: notMemory })}`);
  if (notMemory) failed = true;
} catch (e) {
  console.log(`FAIL ${e.message}`); failed = true;
} finally {
  const day = new Date().toISOString().slice(0, 10);
  await db.doc(`agentUsage/${day}/people/${uid}`).delete().catch(() => {});
  await db.doc(`users/${uid}`).delete().catch(() => {});
  await getAuth().deleteUser(uid).catch(() => {});
}
console.log(failed ? 'THESIS CHECK FAILED' : 'THESIS CHECK DONE');
process.exit(failed ? 1 : 0);
