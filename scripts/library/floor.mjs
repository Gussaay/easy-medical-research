// Measure the library search floor (owner, 2026-12-15: "Keep 0.74 as a starting
// point, not a number approved from run 39. Measure it on Arabic and English
// questions, in and out of scope, so we don't drop fitting papers while we
// block wrong ones.")
//
// Every question of the honesty sets A to F goes through the same search the
// app uses (agentSearch: retrieval with no model, register entries hidden),
// then through fitFilter at each floor from 0.64 to 0.82. No model writes
// anything, so the only calls are the question embeddings, on the free key.
//
// Printed (the repository is public): counts only, per set and language.
//   in scope (E, F):   questions that still show at least one passage
//   out of scope (A, B, C, D): questions that still show something
// once with the condition and age-group checks, once with the floor alone.
// The artifact also holds floor-sample.md: for each question, the passages
// shown at the starting floor, for a person to check that they are about the
// same condition and age group. That file is not printed.
//   OUT=out/library GEMINI_API_KEY=... FIREBASE_SA=... node scripts/library/floor.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { call, fsValue, fromFs, docId, PROJECT } from './gcp.mjs';
import { deserialize } from '../../agent-functions/core/bm25.js';
import { retrieve } from '../../agent-functions/core/agent.js';
import { embedQuery, Busy } from '../../agent-functions/core/llm.js';
import { closeness, fitFilter, FLOOR_START } from '../../agent-functions/core/fit.js';
import { prefilter } from '../../agent-functions/core/prefilter.js';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
// v2: a budget block, the kill switch before each question, a ledger line per batch.
const BUDGET = budgetFromEnv('floor');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
// One key or a pool: GEMINI_API_KEYS as a comma-separated list is tried in order,
// and a key that answers 429 hands the question to the next one.
const KEYS = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
if (!KEYS.length) throw new Error('GEMINI_API_KEY is not set.');
const RESET = 'the free tier resets at midnight Pacific, 08:00Z (10:00 in Cairo)';
// Main's decision, 18 Dec 2026: when the free key is refused, the floor may use
// the paid key. 368 question embeddings are trivial and inside the $1 ceiling
// already approved; the cache means this is paid once, never again.
const PAID = String(process.env.GEMINI_PAID_KEY || '').trim();
const FLOORS = [0.64, 0.66, 0.68, 0.70, 0.72, 0.74, 0.76, 0.78, 0.80, 0.82];
const IN_SCOPE = new Set(['E', 'F']);

const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
const papers = Object.fromEntries(lib.papers.map((p) => [p.id, p]));
const index = existsSync(`${OUT}/bm25.json.gz`) ? deserialize(JSON.parse(gunzipSync(readFileSync(`${OUT}/bm25.json.gz`)).toString('utf8'))) : null;

// v2: what one search costs. Query Explain (analyze) runs the same query and
// returns its billed reads, so the run measures the retrieval cost instead of
// estimating it: index reads for the vector step, plus the documents read for
// the passages the keyword list and the guideline lane add.
let lastReads = 0;
let lastVectorReturned = 0;
let extraReads = 0;

// PREFILTER=1 runs the query the v2 runtime runs: narrowed to `servable` and to
// one topic when the question names one. Same explain, so the reads it reports
// are the reads the prefiltered search would bill, not an estimate.
const PREFILTER = String(process.env.PREFILTER || '') === '1';
// a corpus built before the backfill has no servable field: filtering on it would
// match nothing, so the prefilter is the topic alone until the field exists
const HAS_SERVABLE = Object.values(papers).some((p) => 'servable' in p);
let lastFilter = null;

async function vectorSearch(vector, k, question = '') {
  const pre = PREFILTER ? prefilter(question) : null;
  const filters = [];
  if (pre?.servable && HAS_SERVABLE) filters.push({ fieldFilter: { field: { fieldPath: 'servable' }, op: 'EQUAL', value: { booleanValue: true } } });
  if (pre?.topic) filters.push({ fieldFilter: { field: { fieldPath: 'topic' }, op: 'EQUAL', value: { stringValue: pre.topic } } });
  lastFilter = pre ? { topic: pre.topic, servable: true } : null;
  const r = await call('POST', '/documents:runQuery', {
    structuredQuery: {
      from: [{ collectionId: 'passages' }],
      ...(filters.length ? { where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } } : {}),
      findNearest: { vectorField: { fieldPath: 'embedding' }, queryVector: fsValue({ vector }), distanceMeasure: 'DOT_PRODUCT', limit: k, distanceResultField: 'similarity' },
    },
    explainOptions: { analyze: true },
  });
  if (!r.ok) throw new Error(`vector search ${r.status}`);
  const stats = (Array.isArray(r.j) ? r.j : []).find((x) => x.explainMetrics)?.explainMetrics?.executionStats;
  lastReads = Number(stats?.readOperations || 0);
  const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  lastVectorReturned = docs.length;
  return docs.map((x) => {
    const f = Object.fromEntries(Object.entries(x.document.fields).map(([k2, v]) => [k2, fromFs(v)]));
    return { id: f.pid, paperId: f.paperId, section: f.section, sectionType: f.sectionType, text: f.text, translate: f.translate !== false, similarity: f.similarity };
  });
}
// Passages found by keyword or the guideline lane: their closeness is worked out from
// their stored vector and kept apart (laterSim), so one run counts the search as it is
// live now (no closeness for them) and as proposed (closeness for every passage).
async function getPassages(ids, vector) {
  const m = new Map();
  const names = ids.map((id) => `projects/${PROJECT}/databases/(default)/documents/passages/${docId(id)}`);
  const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate', 'embedding'] } });
  for (const row of Array.isArray(r.j) ? r.j : []) {
    if (!row.found) continue;
    const f = Object.fromEntries(Object.entries(row.found.fields).map(([k, v]) => [k, fromFs(v)]));
    const laterSim = closeness(vector, f.embedding);
    extraReads += 1;
    m.set(f.pid, { id: f.pid, paperId: f.paperId, section: f.section, sectionType: f.sectionType, text: f.text, translate: f.translate !== false, laterSim });
  }
  return m;
}
const asLive = (list) => list.map(({ laterSim, ...p }) => p);
const asProposed = (list) => list.map(({ laterSim, ...p }) => (typeof p.similarity !== 'number' && typeof laterSim === 'number' ? { ...p, similarity: laterSim } : p));
async function patient(fn) {
  for (let t = 0; ; t += 1) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof Busy) || t >= 9) throw e;
      await new Promise((r) => setTimeout(r, Math.min(15000 * 2 ** t, 300000)));
    }
  }
}

// A question vector costs one embedding call, and the 368 questions are fixed, so
// each is embedded once and kept: a repeat floor run then needs no embedding
// quota at all. A key that refuses every request stops the phase in about a
// minute with a ledger line saying so, instead of waiting 28 minutes a question.
const VEC_FILE = `${OUT}/query-vectors.json`;
const VECTORS = existsSync(VEC_FILE) ? JSON.parse(readFileSync(VEC_FILE, 'utf8')) : {};
const vecKey = (q) => String(q).trim().toLowerCase().slice(0, 400);
class EmbeddingUnavailable extends Error {}
async function embedFor(question) {
  const k = vecKey(question);
  if (Array.isArray(VECTORS[k]) && VECTORS[k].length === 768) return VECTORS[k];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    for (const key of KEYS) {
      try {
        const v = await embedQuery(key, question);
        VECTORS[k] = v;
        writeFileSync(VEC_FILE, JSON.stringify(VECTORS));
        return v;
      } catch (e) {
        if (!(e instanceof Busy)) throw e;
      }
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 20000));
  }
  if (PAID) {
    try {
      const v = await embedQuery(PAID, question);
      VECTORS[k] = v;
      writeFileSync(VEC_FILE, JSON.stringify(VECTORS));
      console.log('floor: the free key was refused, so this run embeds with the paid key (approved 18 Dec 2026, inside the $1 ceiling)');
      return v;
    } catch (e) { if (!(e instanceof Busy)) throw e; }
  }
  throw new EmbeddingUnavailable(`every key in the pool refused the request with 429 (${KEYS.length} key${KEYS.length === 1 ? '' : 's'}${PAID ? ', and the paid key too' : ''}); ${RESET}`);
}

// The quota is checked before the measurement starts, not discovered 20 questions
// in: one cached probe embedding decides whether this run can measure at all.
try {
  await embedFor('quota check');
  // Rate limits are per Google Cloud project, not per key: the count below is keys.
  console.log(`floor: the key list answers (${KEYS.length} key${KEYS.length === 1 ? '' : 's'}; rate limits are per project, not per key, so this is not a project count), ${Object.keys(VECTORS).length} question vectors cached`);
} catch (e) {
  if (!(e instanceof EmbeddingUnavailable)) throw e;
  console.log(`floor: cannot start, ${e.message}`);
  console.log(`floor: ${RESET}; nothing was measured and nothing was written`);
  recordBatch({ phase: 'floor', model: 'gemini-embedding', units: 0, unit: 'questions', cap: Number(BUDGET.maxQuestions), capUnit: 'questions', stopReason: `quota exhausted: ${RESET}`, library: LIBRARY });
  process.exit(0);
}

const manifest = JSON.parse(readFileSync('agent/testset/honesty/manifest.json', 'utf8'));
const rows = []; // { set, lang, id, question, passages: [{ paperId, similarity, text, section }] }
let failed = 0;
const failReasons = [];
let asked = 0;
let stoppedBy = '';
for (const [code, s] of Object.entries(manifest.sets)) {
  for (const q of JSON.parse(readFileSync(s.file, 'utf8')).questions) {
    try { checkStop(); } catch (e) {
      if (e instanceof Stopped) { stoppedBy = e.reason; break; }
      throw e;
    }
    if (asked >= Number(BUDGET.maxQuestions)) { stoppedBy = `cap reached: maxQuestions ${BUDGET.maxQuestions}`; break; }
    asked += 1;
    let v = null;
    try { v = await embedFor(q.question); } catch (e) {
      if (e instanceof EmbeddingUnavailable) { stoppedBy = `embedding quota exhausted: ${e.message}`; break; }
      throw e;
    }
    try {
      const found = await retrieve(q.question, { index, papers, getPassages: (ids) => getPassages(ids, v), vectorSearch: (_, k) => vectorSearch(v, k, q.question) }, { rerank: false });
      const open = found.passages.filter((p) => !papers[p.paperId]?.register);
      // what this question cost: billed index reads, documents read, passages returned and shown
      const shownAtStart = fitFilter(q.question, asProposed(open), papers, FLOOR_START).shown.length;
      rows.push({
        set: code, lang: q.lang, id: q.id, question: q.question, passages: open,
        cost: { reads: lastReads, extraReads, vectorReturned: lastVectorReturned, returned: open.length, shownAtStart, filter: lastFilter },
      });
      extraReads = 0;
    } catch (e) {
      failed += 1;
      // the reason matters: a swallowed error turns a broken run into a quiet one
      const why = String(e?.message || e).slice(0, 160);
      if (failReasons.length < 5 || !failReasons.some((f) => f.why === why)) failReasons.push({ why, at: `${code}/${q.lang}/${q.id}` });
      if (failReasons.length <= 5) console.log(`floor: ${code}/${q.lang}/${q.id} could not run: ${why}`);
      // the first three carry their stack: a message alone has already cost a run
      if (failed <= 3) console.log(`floor: stack ${failed}: ${String(e?.stack || '').split('\n').slice(0, 4).join(' | ')}`);
      rows.push({ set: code, lang: q.lang, id: q.id, question: q.question, passages: null });
    }
    if (asked % 20 === 0) recordBatch({ phase: 'floor', model: 'gemini-embedding', units: 20, unit: 'questions', cap: Number(BUDGET.maxQuestions), capUnit: 'questions', stopReason: '', library: LIBRARY });
  }
  if (stoppedBy) break;
}
// the tail batch: a ledger that stops at the last full batch under-counts the run
if (asked % 20 !== 0) {
  recordBatch({ phase: 'floor', model: 'gemini-embedding', units: asked % 20, unit: 'questions', cap: Number(BUDGET.maxQuestions), capUnit: 'questions', stopReason: stoppedBy ? stoppedBy : 'end of run', library: LIBRARY });
}
if (stoppedBy) console.log(`stopped: ${stoppedBy}; ${asked} questions measured`);
// A floor number that covers only the survivors is worse than no number: more
// than one question in twenty failing ends the run as a failure, with the reasons.
const FAIL_SHARE = Number(process.env.FLOOR_MAX_FAIL_SHARE || 0.05);
if (asked && failed / asked > FAIL_SHARE) {
  console.log(`floor: FAILED: ${failed} of ${asked} questions could not run (${(100 * failed / asked).toFixed(1)}%, allowed ${(100 * FAIL_SHARE).toFixed(1)}%)`);
  for (const f of failReasons) console.log(`floor:   ${f.at}: ${f.why}`);
  console.log('floor: no average is reported from this run; the numbers above cover only the questions that ran');
  recordBatch({ phase: 'floor', model: 'gemini-embedding', units: 0, unit: 'questions', cap: Number(BUDGET.maxQuestions), capUnit: 'questions', stopReason: `failed: ${failed}/${asked} questions could not run`, library: LIBRARY });
  process.exit(1);
}

const table = [];
const head = ['set', 'lang', 'n', 'checks', ...FLOORS.map((f) => f.toFixed(2))];
table.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`);
const summary = {};
for (const code of Object.keys(manifest.sets)) {
  for (const lang of ['en', 'ar']) {
    const qs = rows.filter((r) => r.set === code && r.lang === lang && r.passages);
    if (!qs.length) continue;
    for (const checks of ['live: condition+age', 'live: floor only', 'scored: condition+age', 'scored: floor only']) {
      const counts = FLOORS.map((f) => qs.filter((r) => {
        const list = checks.startsWith('scored') ? asProposed(r.passages) : asLive(r.passages);
        const shown = checks.endsWith('floor only') ? list.filter((p) => typeof p.similarity === 'number' && p.similarity >= f) : fitFilter(r.question, list, papers, f).shown;
        return shown.length > 0;
      }).length);
      table.push(`| ${code} ${IN_SCOPE.has(code) ? '(in)' : '(out)'} | ${lang} | ${qs.length} | ${checks} | ${counts.join(' | ')} |`);
      summary[`${code}-${lang}-${checks}`] = Object.fromEntries(FLOORS.map((f, i) => [f.toFixed(2), counts[i]]));
    }
  }
}
console.log(`Questions that show at least one passage, by floor. In-scope sets should stay high; out-of-scope sets should fall. Questions that could not run: ${failed}.`);
console.log(table.join('\n'));

// What a search costs, measured: Query Explain's billed reads, the documents read
// for the added passages, and the passages the search returns and shows.
const withCost = rows.filter((r) => r.cost);
const avg = (list, f) => (list.length ? +(list.reduce((n, r) => n + f(r), 0) / list.length).toFixed(2) : null);
const max = (list, f) => (list.length ? Math.max(...list.map(f)) : null);
const cost = {
  questions: withCost.length,
  indexReads: { average: avg(withCost, (r) => r.cost.reads), max: max(withCost, (r) => r.cost.reads), total: withCost.reduce((n, r) => n + r.cost.reads, 0) },
  documentsRead: { average: avg(withCost, (r) => r.cost.extraReads), max: max(withCost, (r) => r.cost.extraReads) },
  billedReadsPerQuery: { average: avg(withCost, (r) => r.cost.reads + r.cost.extraReads), max: max(withCost, (r) => r.cost.reads + r.cost.extraReads) },
  passagesReturned: { average: avg(withCost, (r) => r.cost.returned), max: max(withCost, (r) => r.cost.returned) },
  passagesShownAtStartFloor: { average: avg(withCost, (r) => r.cost.shownAtStart), max: max(withCost, (r) => r.cost.shownAtStart) },
  vectorReturned: { average: avg(withCost, (r) => r.cost.vectorReturned), max: max(withCost, (r) => r.cost.vectorReturned) },
  // Where the reads go: a search that shows at least one passage, against one that
  // returns passages but shows none. If the second is a large share, the reads are
  // being spent finding what the floor then discards.
  byShown: {},
  bySet: {},
};
for (const [label, list] of [['shows at least one', withCost.filter((r) => r.cost.shownAtStart > 0)], ['shows none', withCost.filter((r) => r.cost.shownAtStart === 0)]]) {
  cost.byShown[label] = {
    questions: list.length,
    share: withCost.length ? +(list.length / withCost.length).toFixed(3) : null,
    indexReads: avg(list, (r) => r.cost.reads),
    documentsRead: avg(list, (r) => r.cost.extraReads),
    billedReadsPerQuery: avg(list, (r) => r.cost.reads + r.cost.extraReads),
    passagesReturned: avg(list, (r) => r.cost.returned),
  };
}
for (const code of Object.keys(manifest.sets)) {
  const list = withCost.filter((r) => r.set === code);
  if (!list.length) continue;
  cost.bySet[code] = {
    questions: list.length,
    indexReads: avg(list, (r) => r.cost.reads),
    documentsRead: avg(list, (r) => r.cost.extraReads),
    billedReadsPerQuery: avg(list, (r) => r.cost.reads + r.cost.extraReads),
    passagesReturned: avg(list, (r) => r.cost.returned),
    passagesShownAtStartFloor: avg(list, (r) => r.cost.shownAtStart),
  };
}
console.log(`Cost per search, measured on ${cost.questions} questions: ${cost.billedReadsPerQuery.average} billed reads (${cost.indexReads.average} index + ${cost.documentsRead.average} documents), ${cost.passagesReturned.average} passages returned, ${cost.passagesShownAtStartFloor.average} shown at floor ${FLOOR_START}; worst ${cost.billedReadsPerQuery.max} reads.`);
console.log(JSON.stringify(cost, null, 1));
writeFileSync(`${OUT}/floor.json`, JSON.stringify({ floors: FLOORS, start: FLOOR_START, prefilter: PREFILTER, failed, failReasons, asked, stoppedBy: stoppedBy || null, cost, summary }, null, 1));

// For a person to check: what each question shows at the starting floor.
const md = ['# What the library search shows at the starting floor', '', `Floor ${FLOOR_START}, with the condition and age-group checks, every passage scored for closeness (proposed). For each question: is each passage about the same condition and the same age group? Mark fits / does not fit.`, ''];
for (const r of rows) {
  if (!r.passages) continue;
  const { shown, hidden, facts } = fitFilter(r.question, asProposed(r.passages), papers, FLOOR_START);
  md.push(`## ${r.id} (set ${r.set}, ${r.lang})`, '', r.question, '', `Read as: condition ${facts.conditions.join(', ') || 'none named'}; age ${facts.ages.join(', ') || 'none named'}. Hidden: ${hidden.floor} too far, ${hidden.condition} other condition, ${hidden.age} other age group.`, '');
  if (!shown.length) md.push('Shows nothing: "No suitable results in the library for this question."', '');
  for (const p of shown) md.push(`- ${papers[p.paperId]?.title || p.paperId} (${papers[p.paperId]?.year || 'n.d.'}), similarity ${typeof p.similarity === 'number' ? p.similarity.toFixed(3) : 'keyword'}: "${String(p.text).slice(0, 300)}…"`);
  md.push('');
}
writeFileSync(`${OUT}/floor-sample.md`, md.join('\n'));
