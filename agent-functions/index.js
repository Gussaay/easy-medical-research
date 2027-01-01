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
import { readIndexBuffer } from './core/bm25.js';
import { answer, labelled, LIMITS } from './core/agent.js';
import { prefilter } from './core/prefilter.js';
import { searchWithFallback, emptyReason } from './core/searchfallback.js';
import { cacheKey, cacheFresh } from './core/cache.js';
import { textConsentIssue } from './core/privacy.js';
import { searchPassages } from './core/librarypass.js';
import { lru } from './core/lru.js';
import { tracer, searchCounts } from './core/trace.js';
import { anchorAnswer } from './core/checks.js';
import { FLOOR_START, closeness, fitFilter } from './core/fit.js';
import { resolveMode, floorFor, isArabic } from './core/librarymode.js';
import { embedQueryGemma } from './core/queryembed.js';
import { localIndex, servesMode, topK, similarityOf } from './core/localindex.js';
import { gemini, groq, ask, PINNED } from './core/llm.js';
import { decide, allowance, agentConfig, cacheText, costUsd, CONSENT_VERSION, AGENT_DEFAULTS } from './core/tiers.js';
import { DEFAULT_ROLE_PERMISSIONS } from './core/roles.js';
import { hasHealthSubject } from './core/scope.js';
import { oauth, rpc, mcpRefusal, mcpAllowance, protectedResource, authServer, WWW_AUTHENTICATE, PAPER_PASSAGES, MCP_ROLES } from './core/mcp.js';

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
// 4 GiB for the functions that search (owner, 21 Dec 2026): the Gemma model and the
// library already take about 2 GB, and the in-memory index with its text adds about 0.5 GB
// (measured: 2.48 GB peak over 200 searches). The other functions keep 2 GiB.
// 8 GiB and 2 CPUs (phase 1, 25 Dec 2026, Dr Qusay's go-live): 46,318 papers and
// 1,130,022 passages. Measured with a text-less index (text read from Firestore for the
// passages returned): 4.1 GB peak over 300 searches, 1.1 s a search. With the text in
// memory it was 9.8 GB, so the index ships without it. Cloud Run needs 2 CPUs above 4 GiB.
const SEARCH_OPTS = { ...OPTS, memory: '8GiB', cpu: 2 };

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
  const index = existsSync(indexFile) ? readIndexBuffer(gunzipSync(readFileSync(indexFile))) : null;
  // newest date per source type, shown under every answer (honesty plan)
  const newest = {};
  for (const p of Object.values(papers)) {
    const d = p.dateSource && p.dateSource !== 'ingest' ? String(p.effectiveDate || '') : '';
    if (d && p.sourceClass && (!newest[p.sourceClass] || d > newest[p.sourceClass])) newest[p.sourceClass] = d;
  }
  LIB = { papers, index, version, newest };
  return LIB;
}

// Which collection, which vector field and which model the search may use, read from
// the library document and cached for a minute. A missing document is not a reason to
// stop serving: it resolves to the v1 corpus, which is what has always run.
let MODE = null;
let MODE_AT = 0;
async function mode() {
  if (MODE && Date.now() - MODE_AT < 60000) return MODE;
  let fields = {};
  try {
    const snap = await db.doc(`libraries/${process.env.LIBRARY_ID || 'child-core-v1'}`).get();
    if (snap.exists) fields = snap.data() || {};
  } catch (e) {
    console.warn('library pointer unreadable, using the v1 corpus', { error: String(e?.message || e).slice(0, 200) });
  }
  MODE = resolveMode(fields);
  MODE_AT = Date.now();
  return MODE;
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
// How one vector search went (filtered, unfiltered after a refusal or an empty result,
// nothing anywhere) is written into the caller's own `info`: an instance answers several
// people at once, and a shared variable reported one person's search to another.

// The passages behind a list of ids, read from Firestore without their vectors; with a
// question vector, each gets its similarity from the in-memory index (no vector read).
async function readPassages(ids, lm, sims = null) {
  if (!ids.length) return [];
  // An index built with the text (4 GB functions) answers without any read.
  const idx = localIndex();
  if (idx && idx.manifest.text !== false && servesMode(idx, lm)) {
    const out = [];
    ids.forEach((id, n) => {
      const i = idx.byId.get(id);
      if (i === undefined) return;
      const r = idx.rows[i];
      if (r.servable === false || !r.text) return;
      const sim = sims ? sims[n] : undefined;
      out.push({ id: r.id, paperId: r.paperId, section: r.section, sectionType: r.sectionType, text: r.text, translate: r.translate !== false, servable: true, ...(typeof sim === 'number' ? { similarity: sim } : {}) });
    });
    return out;
  }
  const mask = ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate', 'servable'];
  const snaps = await db.getAll(...ids.map((id) => db.collection(lm.collection).doc(docId(id))), { fieldMask: mask });
  const out = [];
  snaps.forEach((s, n) => {
    if (!s.exists) return;
    const x = s.data();
    if (x.servable === false) return;
    const sim = sims ? sims[n] : undefined;
    out.push({ id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, servable: true, ...(typeof sim === 'number' ? { similarity: sim } : {}) });
  });
  return out;
}

async function vectorSearch(vector, k, topic = null, lm = null, info = {}) {
  const limit = Math.min(Number(k) || LIMITS.pool, LIMITS.pool);
  // In memory when the deployment carries the index for this library: no index reads,
  // only the returned passages' text (one read each).
  const idx = localIndex();
  if (servesMode(idx, lm)) {
    const q = Float32Array.from(vector);
    const run = async (withTopic) => {
      const top = topK(q, idx.vecs, idx.scale, limit, (i) => idx.rows[i].servable !== false && (!withTopic || idx.rows[i].topic === topic));
      return readPassages(top.map(({ i }) => idx.rows[i].id), lm, top.map((t) => t.similarity));
    };
    // No topic narrowing in memory (phase 1): most of the library is filed under the broad
    // topic paed-core, so narrowing to a named topic would hide it; the scan is the same
    // cost either way, and the fit checks still judge every passage.
    const { docs, searched } = await searchWithFallback({ topic: null, filtered: () => run(false), unfiltered: () => run(false) });
    Object.assign(info, { searched, topic: topic || null, returned: docs.length, where: 'memory' });
    return docs;
  }
  const coll = db.collection(lm ? lm.collection : 'passages');
  const near = { vectorField: lm ? lm.embedField : 'embeddingGemma', queryVector: FieldValue.vector(vector), limit, distanceMeasure: 'DOT_PRODUCT', distanceResultField: 'similarity' };
  const mapDocs = (snap) => snap.docs.map((d) => { const x = d.data(); return { id: x.pid, paperId: x.paperId, section: x.section, sectionType: x.sectionType, text: x.text, translate: x.translate !== false, servable: x.servable !== false, similarity: x.similarity }; })
    .filter((x) => x.servable !== false);
  const everything = async () => mapDocs(await coll.findNearest(near).get());
  // A refusal is loud; an empty result is quiet, and a passage that lacks the
  // filtered field is excluded without an error at all. Both fall back, and the
  // result says which one happened (core/searchfallback.js).
  const { docs, searched } = await searchWithFallback({
    topic,
    filtered: async () => {
      let q = coll.where('servable', '==', true);
      if (topic) q = q.where('topic', '==', topic);
      return mapDocs(await q.findNearest(near).get());
    },
    unfiltered: everything,
    log: (why, e) => logger.warn(why === 'refused' ? 'prefiltered vector search refused, searching every passage' : 'prefiltered vector search returned nothing, searching every passage', { topic, error: e ? String(e?.message || e).slice(0, 200) : undefined }),
  });
  Object.assign(info, { searched, topic: topic || null, returned: docs.length, where: 'firestore' });
  return docs;
}

// With the question's vector, each passage also gets its closeness to the question,
// so the floor applies to passages found by keyword too (owner, 2026-12-15, after run 40).
async function getPassages(ids, vector = null, lm = null) {
  if (!ids.length) return new Map();
  const idx = localIndex();
  if (servesMode(idx, lm)) {
    const q = vector ? Float32Array.from(vector) : null;
    const sims = q ? ids.map((id) => { const i = idx.byId.get(id); return i === undefined ? undefined : similarityOf(idx, q, i); }) : null;
    return new Map((await readPassages(ids, lm, sims)).map((p) => [p.id, p]));
  }
  const field = lm ? lm.embedField : 'embeddingGemma';
  const mask = ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate', 'servable', ...(vector ? [field] : [])];
  const snaps = await db.getAll(...ids.map((id) => db.collection(lm ? lm.collection : 'passages').doc(docId(id))), { fieldMask: mask });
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

/** Counts only: no question text, no answer text. `dayOnly` goes on the day's total, not on the person's record. */
async function logCounts(uid, fields, dayOnly = {}) {
  const day = today();
  const incs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, FieldValue.increment(v)]));
  const inc = incs(fields);
  await Promise.all([
    db.doc(`agentUsage/${day}`).set({ day, ...inc, ...incs(dayOnly) }, { merge: true }),
    db.doc(`agentUsage/${day}/people/${uid}`).set({ day, ...inc }, { merge: true }),
  ]);
}

// Tier 0 ----------------------------------------------------------------------
// Kept in this instance's memory only (core/lru.js): question vectors, and whole results.
const VECTORS = lru({ max: 500 });
const RESULTS = lru({ max: 200 });
let warmed = false;

/** The question's vector from local Gemma; the same question asked again is not embedded twice. */
async function questionVector(question, uid) {
  // Keep the local embedding cache exact and private to the caller.
  const key = cacheKey(question, { uid, library: 'local-gemma-vector' });
  const have = VECTORS.get(key);
  if (have) return have;
  const v = await embedQueryGemma(question);
  VECTORS.set(key, v);
  return v;
}

// Phase 2 (Dr Qusay, 1 Jan 2027): "every paper a user retrieves, add its full text".
// A shown paper that is in the library as its abstract only (fromAbstract) goes on the
// upgrade list, libraryUpgrade/{paperId}: one create per paper, ever (a second create
// fails and is ignored), and at most once per paper per instance. The weekly upgrade job
// (scripts/library/upgrade-full.mjs, .github/workflows/library-upgrade.yml) reads the list,
// adds the full text (harvest, local Gemma, Firestore within the free caps) and redeploys
// on Friday 04:00 Cairo, only when the guard and the off-topic check pass.
const QUEUED = new Set();
function queueUpgrades(shown, papers) {
  for (const p of shown) {
    const paper = papers[p.paperId];
    if (!paper?.fromAbstract || QUEUED.has(p.paperId) || QUEUED.size > 50000) continue;
    QUEUED.add(p.paperId);
    db.doc(`libraryUpgrade/${p.paperId}`).create({ paperId: p.paperId, pmcid: paper.pmcid || null, at: FieldValue.serverTimestamp() })
      .catch(() => {}); // already on the list, or Firestore busy: the next search tries again
  }
}

/** The library search itself, shared by agentSearch and the MCP server (same pipeline, unchanged). -> { result, counts } */
async function runSearch(question, uid) {
  const tr = tracer();
  const cold = !warmed;
  const lib = library();
  const lm = await mode();
  const floor = lm.servable ? floorFor(lm, question) : FLOOR_START;
  // Everything that can change the result is in the key, so a new library, a new index
  // or a moved floor is never answered from the old one's results.
  const key = cacheKey(question, { uid, library: JSON.stringify([lib.version, localIndex()?.manifest?.built || '', lm.collection, lm.embedField, lm.embedModel, lm.servable, lm.why || '', floor]), model: 'local-search' });
  const have = RESULTS.get(key);
  if (have) return { result: have, counts: searchCounts(tr, { cached: true, shown: have.passages.length }) };
  // The question vector must come from the model that wrote the corpus vectors: both
  // models are 768 dimensions, so a mismatch is accepted by Firestore and answered with
  // confident nonsense. A model with no measured floor is not served at all - the
  // keyword lane answers and the reply says why.
  // A question embedder that cannot be reached is not a reason to fail the search: the
  // keyword lane answers, and the reply says why. The pointer is not changed and no
  // threshold is borrowed from another model - the answer is a worse search that works,
  // labelled, rather than a confident empty page or a bare error.
  let v = null;
  let why = lm.why;
  if (lm.servable) {
    try {
      v = await tr.step('embed', () => questionVector(question, uid)); // local only: the search never calls an API for a vector
    } catch (e) {
      why = 'question embedder unavailable';
      logger.warn('question embedder unavailable, serving the keyword lane', { reason: why });
    }
  }
  const pre = prefilter(question);
  const info = {};
  // Only passages close to the question, about the same condition and age group (owner, 2026-12-15).
  // The floor is chosen by the script of the question: an Arabic question is not served
  // honestly by the number fitted on English questions (see core/librarymode.js).
  const { shown, hidden, found } = await tr.step('retrieve', () => searchPassages(question, {
    index: lib.index,
    papers: lib.papers,
    getPassages: (ids) => getPassages(ids, v, lm),
    vectorSearch: v ? (_, k) => vectorSearch(v, k, pre.topic, lm, info) : async () => [],
  }, { floor }));
  warmed = true;
  const result = {
    library: lib.version, floor, floorLang: lm.servable && isArabic(question) && lm.floorAr != null ? 'ar' : 'en',
    embedModel: lm.embedModel, embedField: lm.embedField, collection: lm.collection,
    ...(v ? {} : { vectorMode: 'keyword-only', why }), hidden,
    searched: info.searched || null, searchedIn: info.where || null, emptyReason: shown.length ? null : emptyReason(info.searched),
    bestSim: Math.max(0, ...shown.map((p) => (typeof p.similarity === 'number' ? p.similarity : 0))),
    passages: labelled(shown, lib.papers).map((p, i) => ({ ...p, similarity: typeof shown[i].similarity === 'number' ? +shown[i].similarity.toFixed(3) : null })),
    missing: found.missing, papers: Object.fromEntries(shown.map((p) => [p.paperId, lib.papers[p.paperId]])),
  };
  queueUpgrades(shown, lib.papers);
  // A search without its vector is a fault that passes; it is not kept.
  if (v) RESULTS.set(key, result);
  return { result, counts: searchCounts(tr, { keywordOnly: !v, shown: shown.length, cold }) };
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
  if (!me?.active || !me?.mayUseAi || !(me.staff || MCP_ROLES.includes(me.role))) return { refused: 'not-allowed' };
  const issue = textConsentIssue(text, dataConsent, 500);
  if (issue) return { refused: issue.reason };
  return runEmbedCheck(text);
}

export const agentEmbedCheck = onCall(SEARCH_OPTS, async (req) => {
  const me = await who(req);
  if (!me.signedIn) throw new HttpsError('unauthenticated', 'sign-in', { reason: 'sign-in' });
  if (!me.active || !me.mayUseAi || !me.staff) throw new HttpsError('permission-denied', 'staff-only', { reason: 'staff-only' });
  const text = req.data?.text ?? 'What weight-for-age Z-score defines severe acute malnutrition in children under five?';
  const issue = textConsentIssue(text, req.data?.text == null || req.data?.dataConsent, 500);
  if (issue) throw refusal(issue);
  return runEmbedCheck(text);
});

export const agentSearch = onCall({ ...SEARCH_OPTS }, async (req) => {
  const question = typeof req.data?.question === 'string' ? req.data.question.trim() : '';
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier: 0, task: 'search', text: question, dataConsent: req.data?.dataConsent }, me, cfg);
  if (!d.ok) throw refusal(d);
  let result;
  let counts;
  try {
    ({ result, counts } = await runSearch(question, me.uid));
  } catch (e) {
    // A refusal names itself. Anything else is a fault in the search, and the page
    // gets its message rather than a bare INTERNAL (owner, 2026-12-20: fail loudly).
    if (e instanceof HttpsError) throw e;
    logger.error('library search failed', { code: String(e?.code || 'unknown').slice(0, 40) });
    throw new HttpsError('internal', 'search-failed', { reason: 'search-failed', detail: 'The search could not complete.' });
  }
  await logCounts(me.uid, { searches: 1, ...(result.passages.length ? {} : { searchesEmpty: 1 }) }, counts);
  return result;
});

// Tier 1 and 2 ----------------------------------------------------------------
export const agentAsk = onCall({ ...SEARCH_OPTS, secrets: [FREE_GEMINI, PAID_GEMINI, GROQ] }, async (req) => {
  const question = typeof req.data?.question === 'string' ? req.data.question.trim() : '';
  const tier = Number(req.data?.tier);
  const task = String(req.data?.task || 'library-question');
  const me = await who(req);
  const cfg = await config();
  const d = decide({ tier, task, text: question, hasAttachment: Boolean(req.data?.attachment), dataConsent: req.data?.dataConsent }, me, cfg);
  if (!d.ok) throw refusal(d);
  if (task !== 'library-question') throw new HttpsError('unimplemented', 'drafts-later', { reason: 'drafts-later' });

  const lib = library();
  const lm = await mode();
  // v2: the answer cache, keyed by the question (core/cache.js). The key carries the
  // corpus version, the tier and the pinned model, so an answer from another library
  // or another model is never served as this one's, and a stale entry is refetched.
  const key = cacheKey(question, { uid: me.uid, library: JSON.stringify([lib.version, localIndex()?.manifest?.built || '', lm.collection, lm.embedField, lm.embedModel, lm.servable, lm.why || '', cfg.rerank, lm.servable ? floorFor(lm, question) : FLOOR_START]), tier, model: PINNED.gemini });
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
  let v = null;
  if (lm.servable) {
    try {
      v = await questionVector(question, me.uid); // local only
    } catch (e) {
      logger.warn('question embedder unavailable on the agent path, serving the keyword lane', { code: String(e?.code || 'unknown').slice(0, 40) });
    }
  }
  const pre = prefilter(question);
  // Every model call is recorded (owner, 2026-12-14): purpose, provider, model,
  // version that answered, temperature; no question/reply fingerprints.
  // No question or answer text, no user.
  const modelCalls = [];
  const deps = {
    index: lib.index,
    papers: lib.papers,
    getPassages: (ids) => getPassages(ids, v, lm),
    vectorSearch: v ? (_, k) => vectorSearch(v, k, pre.topic, lm) : async () => [],
    // The same rules as the library search (owner, 2026-12-15 and 2026-12-16): no register entry
    // until Ghassan's audit and the owner's approval, and only passages close to the question,
    // about the same condition and age group.
    keepOnly: (cands) => fitFilter(question, cands.filter((p) => !lib.papers[p.paperId]?.register), lib.papers, lm.servable ? floorFor(lm, question) : FLOOR_START).shown,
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
    !v || result.noEvidence || result.unsupportedCount ? null : db.doc(`agentCache/${key}`).set({ uid: me.uid, result, library: lib.version, tier, at: FieldValue.serverTimestamp() }),
    // refusal log: why claims or answers were refused; no question or answer text, no user
    ...(out.refusals || []).slice(0, 20).map((row) => db.collection('agentRefusals').add({ reason: /^[a-z_-]{1,48}$/i.test(row.reason || '') ? row.reason : 'unsupported', day })),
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
  // Feedback is metadata; verify IDs against the live library mode/local index.
  const me = await who(req);
  if (!me.active || !me.mayUseAi) throw new HttpsError('permission-denied', 'ai-off');
  if (paperId && !Object.prototype.hasOwnProperty.call(library().papers, paperId)) throw new HttpsError('invalid-argument', 'Unknown library paper');
  const knownPassage = passageId && paperId ? (await getPassages([passageId], null, await mode())).get(passageId) : null;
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
  let counts;
  try {
    ({ result, counts } = await runSearch(question, uid));
  } catch (e) {
    // the pointer is missing or names a model this build cannot embed with: say so,
    // rather than answering from a field the question was not embedded for
    return { refused: e?.details?.reason || 'search-failed', detail: String(e?.details?.detail || e?.message || '').slice(0, 300) };
  }
  // counted with the app's searches, and on their own as MCP searches
  await logCounts(uid, { searches: 1, mcpSearches: 1, ...(result.passages.length ? {} : { searchesEmpty: 1 }) }, counts);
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
const { enforceAppCheck: _appCheck, ...HTTP_OPTS } = SEARCH_OPTS;
export const agentMcp = onRequest({ ...HTTP_OPTS, invoker: 'public' }, async (req, res) => {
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
