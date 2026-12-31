import { assistantAccess } from './core/serviceAccessPolicy.js';
// The research agent's Cloud Functions (codebase "agent").
//   agentSearch  Tier 0: library search only; the person's own key writes the answer on their device.
//   agentAsk     Tier 1 (app free AI, after consent) and Tier 2 (app paid AI, when switched on).
//   agentConsent record or withdraw the consent for Tier 1.
//   agentFlag    a reader marks a citation as wrong (or an answer as good/bad).
//   agentMcp     the app's MCP server for outside AI programs: library search and
//                paper details only, read-only, OAuth sign-in (core/mcp.js), reached
//                at https://easy-medical-research.web.app/mcp through Hosting.
//   agentMcpRequest / agentMcpApprove / agentMcpGrants  the app's approval page
//                and the Settings list of connected programs.
// Every call: signed in, account active with the AI permission, App Check when
// AGENT_APPCHECK=enforce, tier and consent decided here, daily allowance,
// spending stop, answer cache for library questions, counts-only logs.
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
// `logger` was used in this file but never imported, so every fallback log line
// threw a ReferenceError inside the search and the whole call failed with INTERNAL.
// That is why a search whose prefiltered vector step was refused or came back empty
// returned a bare 500 instead of falling back and saying which of the two happened.
import { logger } from 'firebase-functions/logger';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { deserialize } from './core/bm25.js';
import { retrieve, answer, labelled, LIMITS } from './core/agent.js';
import { prefilter } from './core/prefilter.js';
import { searchWithFallback, emptyReason } from './core/searchfallback.js';
import { cacheKey, cacheFresh } from './core/cache.js';
import { textConsentIssue } from './core/privacy.js';
import { anchorAnswer } from './core/checks.js';
import { FLOOR_START, closeness, fitFilter } from './core/fit.js';
import { gemini, groq, ask, embedQuery, PINNED } from './core/llm.js';
import { decide, allowance, agentConfig, cacheText, costUsd, CONSENT_VERSION, AGENT_DEFAULTS } from './core/tiers.js';
import { DEFAULT_ROLE_PERMISSIONS } from './core/roles.js';
import { hasHealthSubject } from './core/scope.js';
import { oauth, rpc, mcpRefusal, mcpAllowance, protectedResource, authServer, WWW_AUTHENTICATE, PAPER_PASSAGES } from './core/mcp.js';

initializeApp();
const db = getFirestore();

// The Gemma weights ship inside the deployment, next to this file, because a model
// fetched on the first cold start makes the first question after an idle period take
// a minute, and the person asking it reads that as a broken app (owner, 2026-12-20).
if (!process.env.EMBED_MODEL_DIR) {
  // No trailing slash: transformers.js joins localModelPath and the model name, and a
  // trailing slash made it ask for /workspace/model/model/tokenizer.json.
  process.env.EMBED_MODEL_DIR = fileURLToPath(new URL('./model/', import.meta.url)).replace(/\/+$/, '');
}

/**
 * Which field holds this library's vectors, and which model made them.
 *
 * Both are read from `libraries/{id}` on every search, never assumed (owner,
 * 2026-12-20): a library can be re-embedded and flipped to a new field without a
 * code change, and a pointer read fresh cannot outlive a flip. One small document
 * read per search is the price of never searching the wrong field.
 *
 * A pointer that is absent, half-written, or names a model this build cannot embed
 * with stops the search with an error the page shows. It never falls back to a
 * remembered field name and never returns an empty list: an empty list would read as
 * "the library has nothing on this", which is a different and false answer.
 */
// A model this build can embed a question with. Gemma is loaded lazily and only when
// the library's pointer names it: importing onnxruntime and a 309 MB model at module
// load would slow every call and break the deploy that does not carry them.
const EMBEDDERS = {
  'gemini-embedding-001': (key, text) => embedQuery(key, text),
  'embeddinggemma-300m': async (_key, text) => {
    const m = await import('./core/queryembed.js');
    return m.embedQueryGemma(text);
  },
};

async function libraryPointer(libraryId) {
  const id = String(libraryId || AGENT_DEFAULTS.corpusVersion);
  const snap = await db.doc(`libraries/${id}`).get();
  const d = snap.exists ? snap.data() || {} : null;
  const field = String(d?.embedField || '').trim();
  const model = String(d?.embedModel || '').trim();
  if (!d || !field || !model) {
    throw new HttpsError('failed-precondition', 'library-pointer-missing', {
      reason: 'library-pointer-missing',
      detail: !d ? `libraries/${id} does not exist`
        : `libraries/${id} names ${field ? `field ${field}` : 'no vector field'} and ${model ? `model ${model}` : 'no embedding model'}`,
    });
  }
  if (!EMBEDDERS[model]) {
    throw new HttpsError('failed-precondition', 'library-pointer-unsupported', {
      reason: 'library-pointer-unsupported',
      detail: `libraries/${id} names model ${model}, and this build embeds questions with ${Object.keys(EMBEDDERS).join(', ')}`,
    });
  }
  // The Gemma model is a directory of ONNX weights, not a package: a deployment that
  // names the model but carries no weights must say so, not fail at the first question.
  if (model === 'embeddinggemma-300m') {
    const dir = process.env.EMBED_MODEL_DIR;
    const onnx = existsSync(`${dir}/model_quantized.onnx`) ? 'model_quantized.onnx' : (existsSync(`${dir}/model.onnx`) ? 'model.onnx' : '');
    if (!onnx) {
      throw new HttpsError('failed-precondition', 'library-model-missing', {
        reason: 'library-model-missing',
        detail: `libraries/${id} names model ${model}, and ${dir} holds no ONNX weights`,
      });
    }
    process.env.EMBED_MODEL_ONNX = onnx;
  }
  return { id, field, model };
}

const FREE_GEMINI = defineSecret('AGENT_GEMINI_FREE_KEY');
const PAID_GEMINI = defineSecret('AGENT_GEMINI_PAID_KEY');
const GROQ = defineSecret('AGENT_GROQ_KEY');
const OPTS = {
  region: 'us-central1',
  // 2 GiB, not 1 (owner, 2026-12-20): a Gemma question loads 309 MB of weights and
  // onnxruntime beside the library bundle, and an out-of-memory at 3am is a worse
  // failure than a larger instance.
  memory: '2GiB',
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

/**
 * v2: the vector step is narrowed before it runs (metadata prefilter) and its
 * size is fixed (hard top-K). Every passage carries `servable`; a question that
 * names one library topic also narrows to that topic, so the index scan stays
 * bounded as the corpus grows. If the prefiltered query is rejected (a missing
 * composite index, say), the search runs unfiltered rather than returning
 * nothing, and the passages are still filtered by `servable` after the read.
 */
let lastSearch = { searched: null, topic: null, returned: null };
/** How the last vector search went: filtered, unfiltered after a refusal, unfiltered after an empty result, or nothing anywhere. */
export const lastVectorSearch = () => ({ ...lastSearch });

async function vectorSearch(vector, k, topic = null, pointer = null) {
  const limit = Math.min(Number(k) || LIMITS.pool, LIMITS.pool);
  const field = pointer?.field || 'embedding';
  const near = { vectorField: field, queryVector: FieldValue.vector(vector), limit, distanceMeasure: 'DOT_PRODUCT', distanceResultField: 'similarity' };
  const mapDocs = (snap) => snap.docs.map((d) => { const x = d.data(); return { id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, servable: x.servable !== false, similarity: x.similarity }; })
    .filter((x) => x.servable !== false);
  const everything = async () => mapDocs(await db.collection('passages').findNearest(near).get());
  // A refusal is loud; an empty result is quiet, and a passage that lacks the
  // filtered field is excluded without an error at all. Both fall back, and the
  // result says which one happened (core/searchfallback.js).
  const { docs, searched } = await searchWithFallback({
    topic,
    filtered: async () => {
      let q = db.collection('passages').where('servable', '==', true);
      if (topic) q = q.where('topic', '==', topic);
      return mapDocs(await q.findNearest(near).get());
    },
    unfiltered: everything,
    log: (why, e) => logger.warn(why === 'refused' ? 'prefiltered vector search refused, searching every passage' : 'prefiltered vector search returned nothing, searching every passage', { topic, error: e ? String(e?.message || e).slice(0, 200) : undefined }),
  });
  lastSearch = { searched, topic: topic || null, returned: docs.length };
  return docs;
}

// With the question's vector, each passage also gets its closeness to the question,
// so the floor applies to passages found by keyword too (owner, 2026-12-15, after run 40).
async function getPassages(ids, vector = null, pointer = null) {
  if (!ids.length) return new Map();
  const field = pointer?.field || 'embedding';
  const mask = ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate', 'servable', ...(vector ? [field] : [])];
  const snaps = await db.getAll(...ids.map((id) => db.collection('passages').doc(docId(id))), { fieldMask: mask });
  const m = new Map();
  for (const s of snaps) {
    if (!s.exists) continue;
    const x = s.data();
    if (x.servable === false) continue; // the open-licence switch, applied on read as well as in the index
    const sim = vector ? closeness(vector, x[field]) : null;
    m.set(x.pid, { id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, ...(typeof sim === 'number' ? { similarity: sim } : {}) });
  }
  return m;
}

async function who(req) {
  if (!req.auth) return { signedIn: false };
  return whoUid(req.auth.uid);
}

async function whoUid(uid) {
  const [u, perms, consent] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    db.doc('config/permissions').get(),
    db.doc(`users/${uid}/agent/consent`).get(),
  ]);
  const d = u.exists ? u.data() : {};
  const role = d.role || 'user';
  const table = perms.exists ? perms.data().roles || {} : {};
  const mayUseAi = u.exists && assistantAccess(d).allowed && (role === 'super_user' || Boolean({ ...DEFAULT_ROLE_PERMISSIONS[role], ...(table[role] || {}), ...d.permissions }.useAi));
  return { signedIn: true, uid, role, active: u.exists && (d.status || 'active') === 'active', mayUseAi, staff: ['super_user', 'admin'].includes(role), consent: consent.exists ? consent.data() : null };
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
/** The library search itself, shared by agentSearch and the MCP server (same pipeline, unchanged). */
async function runSearch(question, libraryId) {
  const lib = library();
  const pointer = await libraryPointer(libraryId);
  const v = await EMBEDDERS[pointer.model](FREE_GEMINI.value(), question);
  const pre = prefilter(question);
  const found = await retrieve(question, { index: lib.index, papers: lib.papers, getPassages: (ids) => getPassages(ids, v, pointer), vectorSearch: (_, k) => vectorSearch(v, k, pre.topic, pointer) }, { rerank: false });
  // Register entries (programme summaries) are not shown until Ghassan has
  // audited them and the owner has approved them for people to read (2026-12-15).
  const open = found.passages.filter((p) => !lib.papers[p.paperId]?.register);
  // Only passages close to the question, about the same condition and age group (owner, 2026-12-15).
  const { shown, hidden } = fitFilter(question, open, lib.papers, FLOOR_START);
  return {
    library: lib.version, vectorField: pointer.field, embedModel: pointer.model, floor: FLOOR_START, hidden,
    searched: lastSearch.searched, emptyReason: shown.length ? null : emptyReason(lastSearch.searched),
    bestSim: Math.max(0, ...shown.map((p) => (typeof p.similarity === 'number' ? p.similarity : 0))),
    passages: labelled(shown, lib.papers).map((p, i) => ({ ...p, similarity: typeof shown[i].similarity === 'number' ? +shown[i].similarity.toFixed(3) : null })),
    missing: found.missing, papers: Object.fromEntries(shown.map((p) => [p.paperId, lib.papers[p.paperId]])),
  };
}

/**
 * Does the deployed function actually carry a model it can load?
 *
 * Staff only. It loads the Gemma weights that ship with the function and embeds one
 * question, and returns the vector, the load time and which files it found. The pointer
 * does not move for this: it proves the runtime before the flip, so a broken deployment
 * is a 500 in a log rather than a silent minute in someone's app (owner, 2026-12-20).
 */
/** The check itself, shared by the staff callable and the MCP tool. */
async function runEmbedCheck(text) {
  const dir = process.env.EMBED_MODEL_DIR || '';
  const files = ['model_quantized.onnx', 'model_quantized.onnx_data', 'model.onnx', 'tokenizer.json'].map((f) => [f, existsSync(`${dir}/${f}`)]);
  const t0 = Date.now();
  try {
    const m = await import('./core/queryembed.js');
    const vector = await m.embedQueryGemma(text);
    return { ok: true, model: m.EMBED_MODEL, dims: vector.length, ms: Date.now() - t0, dir, files, vector: Array.from(vector) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, dir, files, error: String(e?.message || e).slice(0, 400) };
  }
}

/**
 * The same check through the MCP door. The gate is the app's own: staff, or one of the
 * MCP roles. It used to be the MCP role list alone, which refused a staff account that
 * the search path would have allowed.
 */
async function mcpEmbedCheck(me, text, dataConsent) {
  if (!me?.active || !me?.mayUseAi || !me?.staff) return { refused: 'not-allowed' };
  const issue = textConsentIssue(text, dataConsent, 500);
  if (issue) return { refused: issue.reason };
  return runEmbedCheck(text);
}

export const agentEmbedCheck = onCall(OPTS, async (req) => {
  const me = await who(req);
  if (!me.signedIn) throw new HttpsError('unauthenticated', 'sign-in', { reason: 'sign-in' });
  if (!me.active || !me.mayUseAi || !me.staff) throw new HttpsError('permission-denied', 'staff-only', { reason: 'staff-only' });
  const text = req.data?.text ?? 'What weight-for-age Z-score defines severe acute malnutrition in children under five?';
  const issue = textConsentIssue(text, req.data?.text == null || req.data?.dataConsent, 500);
  if (issue) throw refusal(issue);
  return runEmbedCheck(text);
});

export const agentSearch = onCall({ ...OPTS, secrets: [FREE_GEMINI] }, async (req) => {
  const question = typeof req.data?.question === 'string' ? req.data.question.trim() : '';
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier: 0, task: 'search', text: question, dataConsent: req.data?.dataConsent }, me, cfg);
  if (!d.ok) throw refusal(d);
  let result;
  try {
    result = await runSearch(question, cfg.corpusVersion);
  } catch (e) {
    // A refusal names itself. Anything else is a fault in the search, and the page
    // gets its message rather than a bare INTERNAL (owner, 2026-12-20: fail loudly).
    if (e instanceof HttpsError) throw e;
    logger.error('library search failed', { code: String(e?.code || 'unknown').slice(0, 40) });
    throw new HttpsError('internal', 'search-failed', { reason: 'search-failed', detail: 'The search could not complete.' });
  }
  await logCounts(me.uid, { searches: 1, ...(result.passages.length ? {} : { searchesEmpty: 1 }) });
  return result;
});

// Tier 1 and 2 ----------------------------------------------------------------
export const agentAsk = onCall({ ...OPTS, secrets: [FREE_GEMINI, PAID_GEMINI, GROQ] }, async (req) => {
  const question = typeof req.data?.question === 'string' ? req.data.question.trim() : '';
  const tier = Number(req.data?.tier);
  const task = String(req.data?.task || 'library-question');
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier, task, text: question, hasAttachment: Boolean(req.data?.attachment), dataConsent: req.data?.dataConsent }, me, cfg);
  if (!d.ok) throw refusal(d);
  if (task !== 'library-question') throw new HttpsError('unimplemented', 'drafts-later', { reason: 'drafts-later' });

  const lib = library();
  // v2: the answer cache, keyed by the question (core/cache.js). The key carries the
  // corpus version, the tier and the pinned model, so an answer from another library
  // or another model is never served as this one's, and a stale entry is refetched.
  const key = cacheKey(question, { uid: me.uid, library: lib.version, tier, model: PINNED.gemini });
  const cached = await db.doc(`agentCache/${key}`).get();
  if (cached.exists && cached.data()?.uid === me.uid && cacheFresh(cached.data()?.at)) {
    await logCounts(me.uid, { cached: 1 });
    return { ...cached.data().result, cached: true };
  }

  const day = today();
  const [all, mine] = await Promise.all([db.doc(`agentUsage/${day}`).get(), db.doc(`agentUsage/${day}/people/${me.uid}`).get()]);
  const a = allowance({ mine: mine.data()?.asks || 0, all: all.data()?.asks || 0, staff: me.staff, spentUsd: all.data()?.spentUsd || 0, tier }, cfg);
  if (!a.ok) throw new HttpsError('resource-exhausted', a.reason, { reason: a.reason });

  const geminiKey = tier === 2 ? PAID_GEMINI.value() : FREE_GEMINI.value();
  const order = tier === 2 ? [[gemini, geminiKey], [groq, GROQ.value()]] : [[gemini, geminiKey], [groq, GROQ.value()]];
  const pointer = await libraryPointer(cfg.corpusVersion);
  const v = await EMBEDDERS[pointer.model](geminiKey, question);
  const pre = prefilter(question);
  // Every model call is recorded (owner, 2026-12-14): purpose, provider, model,
  // version that answered, temperature; no question/reply fingerprints.
  // No question or answer text, no user.
  const modelCalls = [];
  const deps = {
    index: lib.index,
    papers: lib.papers,
    getPassages: (ids) => getPassages(ids, v, pointer),
    vectorSearch: (_, k) => vectorSearch(v, k, pre.topic, pointer),
    // The same rules as the library search (owner, 2026-12-15 and 2026-12-16): no register entry
    // until Ghassan's audit and the owner's approval, and only passages close to the question,
    // about the same condition and age group.
    keepOnly: (cands) => fitFilter(question, cands.filter((p) => !lib.papers[p.paperId]?.register), lib.papers, FLOOR_START).shown,
    llm: async (prompt, purpose) => {
      const r = await ask(order, prompt, { json: true });
      modelCalls.push({ purpose: purpose || 'other', provider: r.provider, model: r.model, version: r.version || r.model, temperature: r.temperature ?? 0, seed: r.seed ?? null });
      return r;
    },
  };
  const out = await answer(question, deps, { rerank: cfg.rerank, minSimilarity: 0.45, corpusVersion: lib.version, model: 'gemini-flash-lite' });
  const result = {
    library: lib.version,
    language: out.language,
    noEvidence: out.noEvidence || !out.sentences.length,
    // every shown sentence carries its passage; the rest are counted as unsupported
    ...anchorAnswer(out, out.passages || [], lib.papers),
    references: out.references,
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
    result.noEvidence || result.unsupportedCount ? null : db.doc(`agentCache/${key}`).set({ uid: me.uid, result, library: lib.version, tier, at: FieldValue.serverTimestamp() }),
    // refusal log: why claims or answers were refused; no question or answer text, no user
    ...(out.refusals || []).slice(0, 20).map((row) => db.collection('agentRefusals').add({ reason: String(row.reason || row.why || 'unsupported').replace(/[^a-z-]/gi, '').slice(0, 40), day })),
    // per-call audit record, one document per answer
    db.collection('agentCalls').add({ day, at: FieldValue.serverTimestamp(), library: lib.version, tier, pinned: PINNED, embedModel: PINNED.embedding, calls: modelCalls }),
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
  // Feedback is metadata, not research prose; never retain arbitrary pasted sentences.
  const me = await who(req);
  if (!me.active || !me.mayUseAi) throw new HttpsError('permission-denied', 'ai-off');
  if (paperId && !library().papers[paperId]) throw new HttpsError('invalid-argument', 'Unknown library paper');
  const knownPassage = passageId && paperId && (await db.collection('passages').doc(docId(passageId)).get()).data();
  if (passageId && knownPassage?.paperId !== paperId) throw new HttpsError('invalid-argument', 'Unknown library passage');
  await db.collection('agentFlags').add({ kind, passageId, paperId, library: library().version, uid: req.auth.uid, at: FieldValue.serverTimestamp() });
  return { ok: true };
});

// The MCP server for outside AI programs (core/mcp.js) ------------------------
const store = {
  get: async (col, id) => { const x = await db.collection(col).doc(id).get(); return x.exists ? x.data() : null; },
  set: (col, id, data) => db.collection(col).doc(id).set(data),
  update: (col, id, patch) => db.collection(col).doc(id).set(patch, { merge: true }),
  del: (col, id) => db.collection(col).doc(id).delete(),
  where: async (col, field, value) => (await db.collection(col).where(field, '==', value).limit(50).get()).docs.map((x) => ({ id: x.id, ...x.data() })),
};
const auth = oauth(store);

async function mcpSearch(uid, question, dataConsent) {
  const me = await whoUid(uid);
  const cfg = await config();
  const no = mcpRefusal(me, cfg);
  if (no) return { refused: no };
  const d = decide({ tier: 0, task: 'search', text: question, dataConsent }, me, cfg);
  if (!d.ok) return { refused: d.reason };
  // the same scope check the app makes before it searches (src/lib/agent.js)
  if (!hasHealthSubject(question)) return { refused: 'out-of-scope' };
  const day = today();
  const [all, mine] = await Promise.all([db.doc(`agentUsage/${day}`).get(), db.doc(`agentUsage/${day}/people/${uid}`).get()]);
  const a = mcpAllowance({ mine: mine.data()?.mcpSearches || 0, all: all.data()?.mcpSearches || 0 }, cfg);
  if (!a.ok) return { refused: a.reason };
  let result;
  try {
    result = await runSearch(question, cfg.corpusVersion);
  } catch (e) {
    // the pointer is missing or names a model this build cannot embed with: say so,
    // rather than answering from a field the question was not embedded for
    return { refused: e?.details?.reason || 'search-failed', detail: String(e?.details?.detail || e?.message || '').slice(0, 300) };
  }
  // counted with the app's searches, and on their own as MCP searches
  await logCounts(uid, { searches: 1, mcpSearches: 1, ...(result.passages.length ? {} : { searchesEmpty: 1 }) });
  return result;
}

async function mcpPaper(uid, paperId) {
  const me = await whoUid(uid);
  const no = mcpRefusal(me, await config());
  if (no) return { refused: no };
  const paper = library().papers[paperId];
  // register entries stay hidden here too, until audited and approved
  if (!paper || paper.register || String(paperId).startsWith('REG-')) return { refused: 'not-found' };
  let passages = [];
  try {
    // v2: the licence switch applies here too. Read the flag and filter in code,
    // so get_paper needs no extra composite index and can never serve a passage
    // the open-licence mode has switched off.
    const snap = await db.collection('passages').where('paperId', '==', paperId).select('pid', 'section', 'text', 'servable').limit(PAPER_PASSAGES * 2).get();
    passages = snap.docs.map((x) => x.data()).filter((x) => x.servable !== false).slice(0, PAPER_PASSAGES);
  } catch (e) {
    console.error('agentMcp paper passages', e?.message || e); // the paper's details still go back
  }
  await logCounts(uid, { mcpPapers: 1 });
  return { paper, passages };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Accept',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};

// Outside AI programs cannot pass App Check, so this function has its own sign-in gate (OAuth).
const { enforceAppCheck: _appCheck, ...HTTP_OPTS } = OPTS;
export const agentMcp = onRequest({ ...HTTP_OPTS, invoker: 'public', secrets: [FREE_GEMINI] }, async (req, res) => {
  for (const [k, v] of Object.entries(CORS)) res.set(k, v);
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  // Through Hosting the path is /mcp; on the function's own address it may start with /agentMcp.
  const path = (req.path || '/').replace(/^\/agentMcp(?=\/|$)/, '') || '/';
  const body = typeof req.body === 'object' && req.body ? req.body : {};
  try {
    if (req.method === 'GET' && path.startsWith('/.well-known/oauth-protected-resource')) { res.json(protectedResource()); return; }
    if (req.method === 'GET' && (path.startsWith('/.well-known/oauth-authorization-server') || path.startsWith('/.well-known/openid-configuration'))) { res.json(authServer()); return; }
    if (path === '/oauth/register' && req.method === 'POST') { const r = await auth.register(body); res.status(r.status).json(r.body); return; }
    if (path === '/oauth/authorize' && req.method === 'GET') {
      const r = await auth.authorize(req.query || {});
      if (r.location) res.redirect(r.status, r.location);
      else res.status(r.status).type('text/plain').send(r.text);
      return;
    }
    if (path === '/oauth/token' && req.method === 'POST') { const r = await auth.token(body); res.status(r.status).json(r.body); return; }
    if (path === '/mcp' || path === '/mcp/') {
      if (req.method !== 'POST') { res.status(405).set('Allow', 'POST, OPTIONS').json({ error: 'Use POST with JSON-RPC. This server does not open event streams.' }); return; }
      const who = await auth.bearer(req.get('authorization'));
      if (!who) { res.status(401).set('WWW-Authenticate', WWW_AUTHENTICATE).json({ error: 'invalid_token', error_description: 'Sign in to Easy Research from your AI program.' }); return; }
      const tools = { search: (q, approved) => mcpSearch(who.uid, q, approved), paper: (id) => mcpPaper(who.uid, id), embedCheck: async (t, approved) => mcpEmbedCheck(await whoUid(who.uid), t, approved) };
      const batch = Array.isArray(body);
      const msgs = (batch ? body : [body]).slice(0, 10);
      const out = (await Promise.all(msgs.map((m) => rpc(m, tools)))).filter(Boolean);
      if (!out.length) { res.status(202).send(''); return; }
      res.json(batch ? out : out[0]);
      return;
    }
    res.status(404).json({ error: 'not_found' });
  } catch (e) {
    console.error('agentMcp', path, e?.message || e);
    res.status(500).json({ error: 'server_error' });
  }
});

// The approval page in the app (#/mcp-connect) and Settings.
export const agentMcpRequest = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'sign-in', { reason: 'sign-in' });
  const r = await auth.request(String(req.data?.req || ''));
  const no = mcpRefusal(await whoUid(req.auth.uid), await config());
  return { ...r, refusal: no };
});

export const agentMcpApprove = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'sign-in', { reason: 'sign-in' });
  const approve = req.data?.approve === true;
  const no = approve ? mcpRefusal(await whoUid(req.auth.uid), await config()) : null;
  return auth.decideRequest(String(req.data?.req || ''), req.auth.uid, approve, no);
});

export const agentMcpGrants = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'sign-in', { reason: 'sign-in' });
  if (req.data?.revoke) await auth.revoke(req.auth.uid, String(req.data.revoke));
  return { grants: await auth.grants(req.auth.uid) };
});
