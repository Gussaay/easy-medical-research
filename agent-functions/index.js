// The research agent's Cloud Functions (codebase "agent").
//   agentSearch  Tier 0: library search only; the person's own key writes the answer on their device.
//   agentAsk     Tier 1 (app free AI, after consent) and Tier 2 (app paid AI, when switched on).
//   agentConsent record or withdraw the consent for Tier 1.
//   agentFlag    a reader marks a citation as wrong (or an answer as good/bad).
// Every call: signed in, account active with the AI permission, App Check when
// AGENT_APPCHECK=enforce, tier and consent decided here, daily allowance,
// spending stop, answer cache for library questions, counts-only logs.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { deserialize } from './core/bm25.js';
import { retrieve, answer, labelled } from './core/agent.js';
import { FLOOR_START, closeness, fitFilter } from './core/fit.js';
import { gemini, groq, ask, embedQuery, PINNED } from './core/llm.js';
import { decide, allowance, agentConfig, cacheText, costUsd, CONSENT_VERSION } from './core/tiers.js';
import { DEFAULT_ROLE_PERMISSIONS } from './core/roles.js';

initializeApp();
const db = getFirestore();

const FREE_GEMINI = defineSecret('AGENT_GEMINI_FREE_KEY');
const PAID_GEMINI = defineSecret('AGENT_GEMINI_PAID_KEY');
const GROQ = defineSecret('AGENT_GROQ_KEY');
const OPTS = {
  region: 'us-central1',
  memory: '1GiB',
  timeoutSeconds: 120,
  maxInstances: 5,
  enforceAppCheck: process.env.AGENT_APPCHECK === 'enforce',
};

// Library files bundled at deploy time (built by scripts/library/harvest.mjs).
let LIB = null;
function library() {
  if (LIB) return LIB;
  const dir = new URL('./data/', import.meta.url);
  const papersFile = new URL('papers.json', dir);
  const indexFile = new URL('bm25.json.gz', dir);
  const papers = {};
  let version = 'none';
  if (existsSync(papersFile)) {
    const j = JSON.parse(readFileSync(papersFile, 'utf8'));
    // the corpus version (classify.mjs) changes when papers or their source types change
    version = j.corpusVersion || j.library;
    for (const p of j.papers) papers[p.id] = p;
  }
  const index = existsSync(indexFile) ? deserialize(JSON.parse(gunzipSync(readFileSync(indexFile)).toString('utf8'))) : null;
  // newest date per source type, shown under every answer (honesty plan)
  const newest = {};
  for (const p of Object.values(papers)) {
    const d = p.dateSource && p.dateSource !== 'ingest' ? String(p.effectiveDate || '') : '';
    if (d && p.sourceClass && (!newest[p.sourceClass] || d > newest[p.sourceClass])) newest[p.sourceClass] = d;
  }
  LIB = { papers, index, version, newest };
  return LIB;
}

const docId = (id) => id.replace(/[#/]/g, '_');
const today = () => new Date().toISOString().slice(0, 10);

async function vectorSearch(vector, k) {
  const snap = await db.collection('passages')
    .findNearest({ vectorField: 'embedding', queryVector: FieldValue.vector(vector), limit: k, distanceMeasure: 'DOT_PRODUCT', distanceResultField: 'similarity' })
    .get();
  return snap.docs.map((d) => { const x = d.data(); return { id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, similarity: x.similarity }; });
}

// With the question's vector, each passage also gets its closeness to the question,
// so the floor applies to passages found by keyword too (owner, 2026-12-15, after run 40).
async function getPassages(ids, vector = null) {
  if (!ids.length) return new Map();
  const mask = ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate', ...(vector ? ['embedding'] : [])];
  const snaps = await db.getAll(...ids.map((id) => db.collection('passages').doc(docId(id))), { fieldMask: mask });
  const m = new Map();
  for (const s of snaps) {
    if (!s.exists) continue;
    const x = s.data();
    const sim = vector ? closeness(vector, x.embedding) : null;
    m.set(x.pid, { id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, ...(typeof sim === 'number' ? { similarity: sim } : {}) });
  }
  return m;
}

async function who(req) {
  if (!req.auth) return { signedIn: false };
  const [u, perms, consent] = await Promise.all([
    db.doc(`users/${req.auth.uid}`).get(),
    db.doc('config/permissions').get(),
    db.doc(`users/${req.auth.uid}/agent/consent`).get(),
  ]);
  const d = u.exists ? u.data() : {};
  const role = d.role || 'user';
  const table = perms.exists ? perms.data().roles || {} : {};
  const mayUseAi = role === 'super_user' || Boolean({ ...DEFAULT_ROLE_PERMISSIONS[role], ...(table[role] || {}) }.useAi);
  return { signedIn: true, uid: req.auth.uid, active: u.exists && (d.status || 'active') === 'active', mayUseAi, staff: ['super_user', 'admin'].includes(role), consent: consent.exists ? consent.data() : null };
}

async function config() {
  const s = await db.doc('config/agent').get();
  return agentConfig(s.exists ? s.data() : {});
}

const refusal = (r) => new HttpsError(r.code, r.reason, { reason: r.reason, detail: r.detail || '' });

/** Counts only: no question text, no answer text. */
async function logCounts(uid, fields) {
  const day = today();
  const inc = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, FieldValue.increment(v)]));
  await Promise.all([
    db.doc(`agentUsage/${day}`).set({ day, ...inc }, { merge: true }),
    db.doc(`agentUsage/${day}/people/${uid}`).set({ day, ...inc }, { merge: true }),
  ]);
}

// Tier 0 ----------------------------------------------------------------------
export const agentSearch = onCall({ ...OPTS, secrets: [FREE_GEMINI] }, async (req) => {
  const question = String(req.data?.question || '').trim();
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier: 0, task: 'search', text: question }, me, cfg);
  if (!d.ok) throw refusal(d);
  const lib = library();
  const v = await embedQuery(FREE_GEMINI.value(), question);
  const found = await retrieve(question, { index: lib.index, papers: lib.papers, getPassages: (ids) => getPassages(ids, v), vectorSearch: (_, k) => vectorSearch(v, k) }, { rerank: false });
  // Register entries (programme summaries) are not shown until Ghassan has
  // audited them and the owner has approved them for people to read (2026-12-15).
  const open = found.passages.filter((p) => !lib.papers[p.paperId]?.register);
  // Only passages close to the question, about the same condition and age group (owner, 2026-12-15).
  const { shown, hidden } = fitFilter(question, open, lib.papers, FLOOR_START);
  await logCounts(me.uid, { searches: 1, ...(shown.length ? {} : { searchesEmpty: 1 }) });
  return {
    library: lib.version, floor: FLOOR_START, hidden,
    bestSim: Math.max(0, ...shown.map((p) => (typeof p.similarity === 'number' ? p.similarity : 0))),
    passages: labelled(shown, lib.papers).map((p, i) => ({ ...p, similarity: typeof shown[i].similarity === 'number' ? +shown[i].similarity.toFixed(3) : null })),
    missing: found.missing, papers: Object.fromEntries(shown.map((p) => [p.paperId, lib.papers[p.paperId]])),
  };
});

// Tier 1 and 2 ----------------------------------------------------------------
export const agentAsk = onCall({ ...OPTS, secrets: [FREE_GEMINI, PAID_GEMINI, GROQ] }, async (req) => {
  const question = String(req.data?.question || '').trim();
  const tier = Number(req.data?.tier);
  const task = String(req.data?.task || 'library-question');
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier, task, text: question, hasAttachment: Boolean(req.data?.attachment) }, me, cfg);
  if (!d.ok) throw refusal(d);
  if (task !== 'library-question') throw new HttpsError('unimplemented', 'drafts-later', { reason: 'drafts-later' });

  const lib = library();
  // the pinned model is part of the cache key, so an answer from another model is never served as this one's
  const key = createHash('sha256').update(`${cacheText(question)}|${lib.version}|${tier}|${PINNED.gemini}`).digest('hex');
  const cached = await db.doc(`agentCache/${key}`).get();
  if (cached.exists) {
    await logCounts(me.uid, { cached: 1 });
    return { ...cached.data().result, cached: true };
  }

  const day = today();
  const [all, mine] = await Promise.all([db.doc(`agentUsage/${day}`).get(), db.doc(`agentUsage/${day}/people/${me.uid}`).get()]);
  const a = allowance({ mine: mine.data()?.asks || 0, all: all.data()?.asks || 0, staff: me.staff, spentUsd: all.data()?.spentUsd || 0, tier }, cfg);
  if (!a.ok) throw new HttpsError('resource-exhausted', a.reason, { reason: a.reason });

  const geminiKey = tier === 2 ? PAID_GEMINI.value() : FREE_GEMINI.value();
  const order = tier === 2 ? [[gemini, geminiKey], [groq, GROQ.value()]] : [[gemini, geminiKey], [groq, GROQ.value()]];
  const v = await embedQuery(geminiKey, question);
  // Every model call is recorded (owner, 2026-12-14): purpose, provider, model,
  // version that answered, temperature, and fingerprints of prompt and reply.
  // No question or answer text, no user.
  const fp = (x) => createHash('sha256').update(String(x || '')).digest('hex').slice(0, 16);
  const modelCalls = [];
  const deps = {
    index: lib.index,
    papers: lib.papers,
    getPassages: (ids) => getPassages(ids, v),
    vectorSearch: (_, k) => vectorSearch(v, k),
    // The same rules as the library search (owner, 2026-12-15 and 2026-12-16): no register entry
    // until Ghassan's audit and the owner's approval, and only passages close to the question,
    // about the same condition and age group.
    keepOnly: (cands) => fitFilter(question, cands.filter((p) => !lib.papers[p.paperId]?.register), lib.papers, FLOOR_START).shown,
    llm: async (prompt, purpose) => {
      const r = await ask(order, prompt, { json: true });
      modelCalls.push({ purpose: purpose || 'other', provider: r.provider, model: r.model, version: r.version || r.model, temperature: r.temperature ?? 0, seed: r.seed ?? null, prompt: fp(prompt), reply: fp(r.text) });
      return r;
    },
  };
  const out = await answer(question, deps, { rerank: cfg.rerank, minSimilarity: 0.45, corpusVersion: lib.version, model: 'gemini-flash-lite' });
  const result = {
    library: lib.version,
    language: out.language,
    noEvidence: out.noEvidence || !out.sentences.length,
    sentences: out.sentences,
    references: out.references,
    gaps: out.gaps || '',
    dropped: out.dropped.length,
    // fixed refusal text when the honesty rules leave nothing to show (honesty.js)
    refusal: out.refusal || null,
    newest: lib.newest,
    // which model wrote this answer, for the audit trail
    models: [...new Set(modelCalls.map((c) => `${c.provider}:${c.version}`))],
  };
  const spent = tier === 2 ? out.usage.filter((u) => u.provider === 'gemini').reduce((s, u) => s + costUsd('gemini-flash-lite', u.inTokens, u.outTokens), 0) : 0;
  await Promise.all([
    logCounts(me.uid, { asks: 1, [`tier${tier}`]: 1, noEvidence: result.noEvidence ? 1 : 0, droppedSentences: result.dropped, spentUsd: spent, groqFallback: out.usage.some((u) => u.provider === 'groq') ? 1 : 0 }),
    result.noEvidence ? null : db.doc(`agentCache/${key}`).set({ result, library: lib.version, tier, at: FieldValue.serverTimestamp() }),
    // refusal log: why claims or answers were refused; no question or answer text, no user
    ...(out.refusals || []).slice(0, 20).map((row) => db.collection('agentRefusals').add({ ...row, day })),
    // per-call audit record, one document per answer
    db.collection('agentCalls').add({ day, at: FieldValue.serverTimestamp(), library: lib.version, tier, pinned: PINNED, embedModel: PINNED.embedding, question: fp(question), calls: modelCalls }),
  ]);
  return result;
});

// Consent ---------------------------------------------------------------------
export const agentConsent = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'sign-in');
  const ref = db.doc(`users/${req.auth.uid}/agent/consent`);
  if (req.data?.withdraw) {
    await ref.set({ revokedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { ok: true, withdrawn: true };
  }
  if (req.data?.version !== CONSENT_VERSION) throw new HttpsError('failed-precondition', 'consent-version', { reason: 'consent-version' });
  if (req.data?.adult !== true) throw new HttpsError('failed-precondition', 'adult', { reason: 'adult' });
  const language = req.data?.language === 'ar' ? 'ar' : 'en';
  await ref.set({ version: CONSENT_VERSION, adult: true, language, at: FieldValue.serverTimestamp(), revokedAt: FieldValue.delete() }, { merge: true });
  return { ok: true, version: CONSENT_VERSION };
});

// Wrong-citation and answer feedback -------------------------------------------
export const agentFlag = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'sign-in');
  const kind = ['wrong-citation', 'wrong-passage', 'good', 'bad'].includes(req.data?.kind) ? req.data.kind : null;
  if (!kind) throw new HttpsError('invalid-argument', 'kind');
  const passageId = String(req.data?.passageId || '').slice(0, 120);
  const paperId = String(req.data?.paperId || '').slice(0, 120);
  const sentence = kind === 'wrong-citation' ? String(req.data?.sentence || '').slice(0, 600) : '';
  await db.collection('agentFlags').add({ kind, passageId, paperId, sentence, library: library().version, uid: req.auth.uid, at: FieldValue.serverTimestamp() });
  return { ok: true };
});
