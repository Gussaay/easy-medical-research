// The AI usage rollup, run from GitHub Actions every half hour instead of from
// a scheduled Cloud Function: deploying a scheduled function needs the Cloud
// Scheduler IAM permission (cloudscheduler.jobs.update), which the deploy
// account does not have, and the whole deploy failed on it (19 Dec 2026).
//
// The work is the same: read each person's capped call log, fold only what
// arrived since that person's last roll into the aggregate documents, prune the
// daily documents past the retention window, write the release row, and raise an
// alert document when the model share or the failure rate passes its threshold.
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { alertFor, expiredDays, foldBatch } from './aiUsage.js';

const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!saPath) {
  console.error('GOOGLE_APPLICATION_CREDENTIALS is not set');
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(readFileSync(saPath, 'utf8'))) });
const db = getFirestore();

const withIncrements = (patch) => {
  const out = {};
  for (const [key, value] of Object.entries(patch || {})) out[key] = typeof value === 'number' ? FieldValue.increment(value) : value;
  out.at = FieldValue.serverTimestamp();
  return out;
};

async function main() {
  const users = await db.collection('aiCalls').limit(500).get();
  let folded = 0;
  for (const doc of users.docs) {
    const data = doc.data() || {};
    const rolledTo = String(data.rolledTo || '');
    const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => e && String(e.at || '') > rolledTo);
    if (!entries.length) continue;
    const plan = foldBatch(entries);
    const batch = db.batch();
    for (const { id, patch } of plan.days) batch.set(db.doc(`aiUsageDaily/${id}`), withIncrements(patch), { merge: true });
    for (const { id, patch } of plan.keys) batch.set(db.doc(`aiUsageKeys/${id}`), withIncrements(patch), { merge: true });
    for (const { id, patch } of plan.models) batch.set(db.doc(`aiUsageModels/${id}`), withIncrements(patch), { merge: true });
    for (const { id, patch } of plan.tasks) batch.set(db.doc(`aiUsageTasks/${id}`), withIncrements(patch), { merge: true });
    for (const { id, patch } of plan.taskModels || []) batch.set(db.doc(`aiUsageTaskModels/${id}`), withIncrements(patch), { merge: true });
    const newest = entries.reduce((at, e) => (String(e.at || '') > at ? String(e.at) : at), rolledTo);
    batch.set(doc.ref, { rolledTo: newest }, { merge: true });
    await batch.commit();
    folded += entries.length;
  }

  const days = await db.collection('aiUsageDaily').limit(400).get();
  const old = expiredDays(days.docs.map((d) => d.id));
  if (old.length) {
    const batch = db.batch();
    for (const id of old) batch.delete(db.doc(`aiUsageDaily/${id}`));
    await batch.commit();
  }

  const todayId = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const todayDoc = await db.doc(`aiUsageDaily/${todayId}`).get();
  const verdict = alertFor(todayDoc.data() || {});
  if (verdict.alert) {
    await db.doc(`aiUsageAlerts/${new Date().toISOString()}`).set({
      at: FieldValue.serverTimestamp(), day: todayId, reasons: verdict.reasons, calls: verdict.calls,
    });
  }

  const release = process.env.APP_VERSION || 'unknown';
  const totals = (await db.collection('aiUsageTasks').limit(300).get()).docs.reduce((acc, d) => {
    const x = d.data() || {};
    acc.calls += Number(x.calls) || 0;
    acc.model += Number(x.model) || 0;
    acc.failed += Number(x.failures) || 0;
    acc.ms += Number(x.ms) || 0;
    return acc;
  }, { calls: 0, model: 0, failed: 0, ms: 0 });
  await db.doc(`aiUsageReleases/${release}`).set({ ...totals, at: FieldValue.serverTimestamp() }, { merge: true });

  console.log(JSON.stringify({ folded, users: users.size, prunedDays: old.length, alert: verdict.alert, release }));
}

main().catch((e) => { console.error(e); process.exit(1); });
