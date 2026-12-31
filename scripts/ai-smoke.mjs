// After each deploy: does the app AI work for a person with no key of their own?
// (Owner, 2026-12-15: "publishing the keys is not proof the fix worked".)
//
// A throwaway account (role "user", no Gemini or Groq key) signs in, then sends
// the app's own rewrite and critical-appraisal prompts to aiShared, exactly as
// the app does. The sample text is made up for this check. The account, its
// profile and its usage count are removed afterwards.
//
// The repository is public, so this prints only what worked, the error code
// when something did not, and word counts. Never the text of a reply.
// Run in CI with FIREBASE_SA set to the service account JSON. Exits 1 on failure.
import { createRequire } from 'node:module';
import { protect, paraphrasePrompt, restore } from '../src/lib/paraphrase.js';
import { appraisalPrompt } from '../src/lib/appraisal.js';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
// firebase-admin 14 has only the modular API (no admin.credential or admin.auth()).
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const PROJECT = 'easy-medical-research';
const WEB_KEY = 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU'; // public web identifier, as in src/lib/firebase.js
const URL_OF = (fn) => `https://us-central1-${PROJECT}.cloudfunctions.net/${fn}`;

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) { console.log('No service account given, skipping.'); process.exit(0); }
initializeApp({ credential: cert(sa), projectId: PROJECT });
const db = getFirestore();
const uid = `ci-smoke-${process.env.GITHUB_RUN_ID || Date.now()}`;

const SAMPLE_REWRITE = 'In a sample hospital, 120 children aged 2 to 59 months with fast breathing were followed for 14 days. Treatment failure occurred in 9% of children (Smith et al., 2020), mostly in the first 3 days.';
const SAMPLE_STUDY = 'A made-up cohort for a software check: 200 children aged 1 to 5 years attending one clinic were weighed monthly for a year. Children whose mothers attended a feeding class gained 0.4 kg more on average than other children. No adjustment for family income was made. Twenty children were lost to follow-up.';

const words = (t) => (String(t || '').match(/\S+/g) || []).length;

async function idToken() {
  const custom = await getAuth().createCustomToken(uid);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sign-in for the check account failed: ${j.error?.message || r.status}`);
  return j.idToken;
}

async function call(token, fn, data) {
  const r = await fetch(URL_OF(fn), {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ data }),
  });
  let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
  if (j.error) return { ok: false, code: `${j.error.status || r.status} ${j.error.message || ''}`.trim() };
  return { ok: r.ok, text: j.result?.text || '', provider: j.result?.provider || '' };
}

let failed = false;
try {
  await db.doc(`users/${uid}`).set({ role: 'user', status: 'active', name: 'Deploy check', ciSmoke: true, aiTrialStartedAt: FieldValue.serverTimestamp() });
  const token = await idToken();

  const denied = await call(token, 'aiShared', { prompt: 'Synthetic deployment check without consent.' });
  if (denied.ok || !/FAILED_PRECONDITION.*AI consent required/i.test(denied.code || '')) {
    throw Error('The deployed server did not reject a request without consent.');
  }
  console.log('Consent gate: rejects the legacy request before external AI use.');
  const { masked, tokens } = protect(SAMPLE_REWRITE);
  const rw = await call(token, 'aiShared', { prompt: paraphrasePrompt(masked), dataConsent: true });
  if (!rw.ok) { failed = true; console.log(`Rewrite: FAILED (${rw.code})`); }
  else {
    const back = restore(rw.text, tokens);
    console.log(`Rewrite: answered by ${rw.provider || 'the app AI'}, ${words(rw.text)} words, numbers and citations kept: ${back.ok ? 'yes' : 'no'}`);
    if (!words(rw.text)) failed = true;
  }

  const ap = await call(token, 'aiShared', { prompt: appraisalPrompt(SAMPLE_STUDY), dataConsent: true });
  if (!ap.ok) { failed = true; console.log(`Critical appraisal: FAILED (${ap.code})`); }
  else {
    const headed = ['PICO', 'Validity verdict'].every((h) => ap.text.includes(h));
    console.log(`Critical appraisal: answered by ${ap.provider || 'the app AI'}, ${words(ap.text)} words, expected headings present: ${headed ? 'yes' : 'no'}`);
    if (!words(ap.text)) failed = true;
  }
} catch (e) {
  failed = true;
  console.log(`Check could not run: ${String(e.message || e).slice(0, 200)}`);
} finally {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }); // as functions/aiCore.js today()
  const keyDay = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); // as functions/keyPool.js keyDay()
  // The pool's per-key ledger keeps what the shared keys spent - that line is the
  // audit trail and stays. What must go is this throwaway uid in it: left behind,
  // it showed up in Admin > AI keys as "Removed account" once per deploy, naming a
  // deletion that never happened (18 Dec 2026).
  let ledger = [];
  try { ledger = (await db.collection(`aiKeyUsage/${keyDay}/keys`).get()).docs; } catch { /* nothing to clean */ }
  await Promise.allSettled([
    db.doc(`users/${uid}`).delete(),
    getAuth().deleteUser(uid),
    db.doc(`aiUsage/${day}/users/${uid}`).delete(),
    ...ledger.map((d) => d.ref.update({ [`users.${uid}`]: FieldValue.delete() })),
  ]);
}
if (failed) {
  console.log('::error::The app AI did not work for an account with no key of its own.');
  process.exit(1);
}
console.log('The app AI works for an account with no key of its own.');
