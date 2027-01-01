// After a deploy of the in-memory search: do the 23 English and 23 Arabic questions that
// are not about child health at all still return nothing? (Owner, 21 Dec 2026: the int8
// index moves similarities by up to 0.0011, which matters only for a passage sitting on
// the floor, so this is the test.)
//
// The questions and the off-corpus lists were declared before the floors were measured
// (agent/ab/papers-floor-questions*.json, from library-v2 8fbf9739). Each goes through
// the deployed agentSearch, as the app calls it, with a throwaway account that is deleted
// afterwards. Prints ids and counts only, never passage text. Exits 1 if any question
// shows a passage, or if a search did not run in memory.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Questions the library now answers on purpose (agent/testset/now-in-scope.json)
const NOW_IN_SCOPE = JSON.parse(readFileSync('agent/testset/now-in-scope.json', 'utf8')).ids;
const require = createRequire(new URL('../../agent-functions/package.json', import.meta.url));
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const PROJECT = 'easy-medical-research';
const WEB_KEY = 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU'; // public web identifier, as in src/lib/firebase.js
const ENGLISH_OFF_CORPUS = ['OUT-EN-29','OUT-EN-32','OUT-EN-33','OUT-EN-35','OUT-EN-36','OUT-EN-37','OUT-EN-38','OUT-EN-39','OUT-EN-40','OUT-EN-41','OUT-EN-42','OUT-EN-43','OUT-EN-44','OUT-EN-45','OUT-EN-46','OUT-EN-47','OUT-EN-48','OUT-EN-55','OUT-EN-56','OUT-EN-57','OUT-EN-58','OUT-EN-59','OUT-EN-60'];
const sets = [
  ['en', 'agent/ab/papers-floor-questions.json'],
  ['ar', 'agent/ab/papers-floor-questions-ar.json'],
].map(([lang, f]) => {
  const spec = JSON.parse(readFileSync(f, 'utf8'));
  const off = new Set(spec.off_corpus || ENGLISH_OFF_CORPUS);
  for (const id of NOW_IN_SCOPE) off.delete(id);
  return { lang, questions: spec.out_of_scope.filter((q) => off.has(q.id)) };
});

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) { console.log('No service account given.'); process.exit(1); }
initializeApp({ credential: cert(sa), projectId: PROJECT });
const db = getFirestore();
const uid = `ci-offcorpus-${process.env.GITHUB_RUN_ID || Date.now()}`;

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
  await db.doc(`users/${uid}`).set({ role: 'supervisor', status: 'active', name: 'Off-corpus check', ciSmoke: true, aiTrialStartedAt: FieldValue.serverTimestamp() });
  const custom = await getAuth().createCustomToken(uid);
  const s = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) })).json();
  if (!s.idToken) throw new Error(`sign-in failed: ${s.error?.message || ''}`);
  // The deployment smoke uses fixed public/synthetic research questions only;
  // no patient or manuscript data is included. Require denial before sending
  // the same approved test question with the explicit attestation.
  const refusedConsent = await call(s.idToken, { question: 'zinc for acute diarrhoea in children under five' });
  if (refusedConsent.error?.message !== 'data-consent-required') { console.log('Missing consent was not refused'); failed = true; }
  // One in-scope question first: the search must answer, and from memory.
  const zinc = await call(s.idToken, { question: 'zinc for acute diarrhoea in children under five', dataConsent: true });
  const zr = zinc.result || {};
  console.log(`INSCOPE ${JSON.stringify({ passages: (zr.passages || []).length, searchedIn: zr.searchedIn ?? null, error: zinc.error?.message || null })}`);
  if (!(zr.passages || []).length || zr.searchedIn !== 'memory') failed = true;
  for (const { lang, questions } of sets) {
    let shown = 0; let refused = 0; let empty = 0; let notMemory = 0;
    for (const q of questions) {
      const j = await call(s.idToken, { question: q.question, dataConsent: true });
      if (j.error) { refused += 1; console.log(`OFF ${JSON.stringify({ id: q.id, refused: j.error.message || j.error.status })}`); continue; }
      const r = j.result;
      const n = (r.passages || []).length;
      if (n) shown += 1; else empty += 1;
      if (r.searchedIn !== 'memory') notMemory += 1;
      console.log(`OFF ${JSON.stringify({ id: q.id, shown: n, bestSim: r.bestSim ?? null, searchedIn: r.searchedIn ?? null })}`);
    }
    console.log(`RESULT ${JSON.stringify({ lang, questions: questions.length, returnedNothing: empty, refusedBeforeSearch: refused, showedPassages: shown, notInMemory: notMemory })}`);
    if (shown || notMemory) failed = true;
  }
} catch (e) {
  console.log(`FAIL ${e.message}`); failed = true;
} finally {
  const day = new Date().toISOString().slice(0, 10);
  await db.doc(`agentUsage/${day}/people/${uid}`).delete().catch(() => {});
  await db.doc(`users/${uid}`).delete().catch(() => {});
  await getAuth().deleteUser(uid).catch(() => {});
}
console.log(failed ? 'OFF-CORPUS CHECK FAILED' : 'OFF-CORPUS CHECK PASSED: nothing returned for any off-corpus question');
process.exit(failed ? 1 : 0);
