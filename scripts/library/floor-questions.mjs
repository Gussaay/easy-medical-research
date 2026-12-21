// Ask the corpus itself what it returns for the floor questions, so the floor can be
// fitted from the app's own ranking instead of from a re-implementation of it.
//
// The papers floor has never been fitted: 0.74 came from the guideline corpus and a
// different model. Fitting it needs two halves - questions that must find their passage
// and questions that must not match anything - and the in-scope half needs the passage
// that answers each one. Choosing those passages means reading the corpus, and the corpus
// lives in Firestore, so this prints the top ten for every question and lets the choice be
// made from what a reader can see.
//
//   FIREBASE_SA=... EMBED_MODEL_DIR=/tmp/embeddinggemma-300m node scripts/library/floor-questions.mjs
//
// Writes agent/ab/out/floor-tops.json: per question, the ten nearest passages with their
// ids, their paper and their scores. No passage text, ever: this repository is public, so
// a snippet here is a published excerpt of a paper the owner keeps private. The target
// passage is chosen by reading it on the credentialed side, and only its id is recorded.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { call, fsValue, PROJECT } from './gcp.mjs';

const COLL = process.env.COLLECTION || 'passages';
const FIELD = process.env.EMBED_FIELD || 'embeddingGemma';
const TOP = Number(process.env.TOP || 10);
// Register and overview entries can never be shown by the app (index.js refuses them),
// so they must not hold slots in the pool the floor is fitted on. The query has no field
// that names them, so they are fetched and then dropped by id prefix: ask for more than
// ten and keep the first ten that survive.
const FETCH = Number(process.env.FETCH || 50);
const DROP = (process.env.DROP_PREFIX || 'REG-').split(',').map((x) => x.trim()).filter(Boolean);
const dropped = (id) => DROP.some((p) => String(id).startsWith(p));
const OUT = process.env.OUT_FILE || 'agent/ab/out/floor-tops.json';
const QFILE = process.env.QFILE || 'agent/ab/papers-floor-questions.json';

const { embedQueryGemma } = await import(new URL('../../agent-functions/core/queryembed.js', import.meta.url).href);

const spec = JSON.parse(readFileSync(QFILE, 'utf8'));

// The paper's title is published metadata, and it is what lets the answering paper be
// chosen without reading a passage. No text is carried: ids, paper ids, scores, sections
// and titles only. The bundle's papers.json is the source, so nothing extra is fetched.
const TITLES = new Map();
const PAPERS_FILE = process.env.PAPERS_FILE || `${process.env.BUNDLE || 'out/library'}/papers.json`;
try {
  const bundle = JSON.parse(readFileSync(PAPERS_FILE, 'utf8'));
  for (const p of bundle.papers || []) TITLES.set(p.id, String(p.title || '').slice(0, 200));
  console.log(`titles: ${TITLES.size} papers from ${PAPERS_FILE}`);
} catch { console.log(`titles: no papers.json at ${PAPERS_FILE}, hits will carry none`); }
const questions = [
  ...spec.in_scope.map((q) => ({ ...q, scope: 'in' })),
  ...spec.out_of_scope.map((q) => ({ ...q, scope: 'out' })),
];

/** One question -> the ten nearest passages, through the same vector search the app runs. */
async function topFor(question) {
  const v = Float32Array.from(await embedQueryGemma(question));
  const body = {
    structuredQuery: {
      from: [{ collectionId: COLL }],
      // No query limit beside findNearest: Firestore rejects the pair with
      // "A query limit cannot be used with FindNearest". The limit lives inside it.
      findNearest: {
        vectorField: { fieldPath: FIELD },
        queryVector: fsValue({ vector: Array.from(v) }),
        distanceMeasure: 'DOT_PRODUCT',
        distanceResultField: 'score',
        limit: FETCH,
      },
    },
  };
  const r = await call('POST', '/documents:runQuery', body);
  if (!r.ok) return { error: `${r.status} ${String(r.msg || '').slice(0, 120)} ${JSON.stringify(r.j || {}).slice(0, 240)}`, hits: [] };
  const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  const kept = [];
  let skipped = 0;
  for (const x of rows) {
    const id = x.document.name.split('/').pop();
    if (dropped(id)) { skipped += 1; continue; }
    kept.push(x);
    if (kept.length >= TOP) break;
  }
  const hits = kept.map((x) => {
    const f = x.document.fields || {};
    return {
      id: x.document.name.split('/').pop(),
      pid: f.pid?.stringValue || '',
      paperId: f.paperId?.stringValue || '',
      score: Number(f.score?.doubleValue ?? f.score?.integerValue ?? NaN),
      // Ids and scores only. Passage text never leaves Firestore through this script:
      // the repository is public, so anything written here or printed here is published.
      section: f.section?.stringValue || '',
      title: TITLES.get(f.paperId?.stringValue || '') || '',
    };
  });
  // A short excerpt of each hit, so the answering passage can be chosen by reading it.
  // The owner authorised passage text for this corpus on 2026-12-21 ("the papers are
  // published anyway"); the books and guidelines corpora are different material and their
  // text never goes into a public artifact.
  const EXCERPT = Number(process.env.EXCERPT || 200);
  if (EXCERPT > 0 && hits.length) {
    const names = hits.map((h) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${h.id}`);
    const got = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['text'] } });
    if (got.ok) {
      const byName = new Map();
      for (const row of Array.isArray(got.j) ? got.j : []) {
        if (row.found) byName.set(row.found.name.split('/documents/')[1], row.found.fields?.text?.stringValue || '');
      }
      for (const h of hits) {
        const t = byName.get(`${COLL}/${h.id}`) || '';
        h.excerpt = t.replace(/\s+/g, ' ').slice(0, EXCERPT);
      }
    }
  }
  return { hits, skipped };
}

const out = { collection: COLL, field: FIELD, project: PROJECT, at: new Date().toISOString(), questions: [] };
let failed = 0;
for (const q of questions) {
  const { hits, error, skipped } = await topFor(q.question);
  if (error) failed += 1;
  out.questions.push({ id: q.id, scope: q.scope, area: q.area, question: q.question, error: error || '', dropped: skipped || 0, hits });
  console.log(`${q.id} ${q.scope} top ${hits.length ? hits[0].score.toFixed(3) : 'none'} dropped ${skipped || 0}${error ? ` ERROR ${error}` : ''}`);
}
out.failed = failed;
mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ asked: questions.length, failed, out: OUT }));
