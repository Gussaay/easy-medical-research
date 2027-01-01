// Before a growth batch touches Firestore: what does it change for real questions?
// (Owner, 22 Dec 2026: grow the library within the free tier; the floors must hold.)
//
// Runs on a runner with no Firestore at all. For each question: the question vector
// (local Gemma), the 30 nearest passages in an index, the best 8 kept, then the same
// fitFilter and per-language floors as the live search (0.60 English, 0.55 Arabic).
// This is the method the floors were measured with (floor-sweep.mjs), on two indexes:
// BEFORE (the live library) and AFTER (live + the batch).
//  - the 23 English and 23 Arabic off-corpus questions must still show nothing;
//  - the thesis questions (agent/testset/thesis-ftt.json + the 7 from the thesis's
//    objectives) are counted before and after.
//   BEFORE=out/idx-before AFTER=out/idx-after PAPERS=out/library/papers.json node scripts/library/offline-check.mjs
import { readFileSync } from 'node:fs';
import { loadIndex } from './index-guard.mjs';
import { topK } from '../../agent-functions/core/localindex.js';
import { fitFilter } from '../../agent-functions/core/fit.js';
import { embedQueryGemma } from '../../agent-functions/core/queryembed.js';

// Questions the library now answers on purpose (agent/testset/now-in-scope.json)
const NOW_IN_SCOPE = JSON.parse(readFileSync('agent/testset/now-in-scope.json', 'utf8')).ids;
const isArabic = (s) => /[\u0600-\u06FF]/.test(s);
const floorOf = (q) => (isArabic(q) ? 0.55 : 0.60);
const papers = Object.fromEntries(JSON.parse(readFileSync(process.env.PAPERS || 'out/library/papers.json', 'utf8')).papers.map((p) => [p.id, p]));
// BEFORE may be left out (phase 2: two indexes of 1.1M+ passages with text do not fit one
// runner): then before is the after index, and "fromBatch" counts rows from START_SEQ on.
const after = loadIndex(process.env.AFTER);
const idx = { before: process.env.BEFORE ? loadIndex(process.env.BEFORE) : after, after };

const ENGLISH_OFF = ['OUT-EN-29','OUT-EN-32','OUT-EN-33','OUT-EN-35','OUT-EN-36','OUT-EN-37','OUT-EN-38','OUT-EN-39','OUT-EN-40','OUT-EN-41','OUT-EN-42','OUT-EN-43','OUT-EN-44','OUT-EN-45','OUT-EN-46','OUT-EN-47','OUT-EN-48','OUT-EN-55','OUT-EN-56','OUT-EN-57','OUT-EN-58','OUT-EN-59','OUT-EN-60'];
const off = [];
for (const f of ['agent/ab/papers-floor-questions.json', 'agent/ab/papers-floor-questions-ar.json']) {
  const s = JSON.parse(readFileSync(f, 'utf8'));
  const ids = new Set(s.off_corpus || ENGLISH_OFF);
  for (const id of NOW_IN_SCOPE) ids.delete(id);
  off.push(...s.out_of_scope.filter((q) => ids.has(q.id)));
}
const thesis = [...JSON.parse(readFileSync('agent/testset/thesis-ftt.json', 'utf8')).questions, ...JSON.parse(readFileSync('agent/testset/thesis-ftt-extra.json', 'utf8')).questions];

function shown(ix, qv, question) {
  const top = topK(qv, ix.vecs, ix.scale, 30, (i) => ix.rows[i].servable !== false).slice(0, 8);
  const ps = top.map(({ i, similarity }) => ({ ...ix.rows[i], paperId: ix.rows[i].paperId || String(ix.rows[i].id).split('#')[0], similarity }));
  return fitFilter(question, ps, papers, floorOf(question)).shown;
}

let offCrossed = 0;
const tally = { thesisBefore: 0, thesisAfter: 0, newPassagesShown: 0 };
const START_SEQ = Number(process.env.START_SEQ || 0);
const beforeIds = new Set((process.env.BEFORE ? idx.before.rows : idx.after.rows.slice(0, START_SEQ || idx.after.rows.length)).map((r) => r.id));
for (const [set, qs] of [['off', off], ['thesis', thesis]]) {
  for (const q of qs) {
    const qv = Float32Array.from(await embedQueryGemma(q.question));
    const b = shown(idx.before, qv, q.question);
    const a = shown(idx.after, qv, q.question);
    const fresh = a.filter((p) => !beforeIds.has(p.id)).length;
    if (set === 'off' && a.length) offCrossed += 1;
    if (set === 'thesis') { if (b.length) tally.thesisBefore += 1; if (a.length) tally.thesisAfter += 1; tally.newPassagesShown += fresh; }
    console.log(`Q ${JSON.stringify({ set, id: q.id, before: b.length, after: a.length, fromBatch: fresh, best: a[0] ? +a[0].similarity.toFixed(3) : null, title: a[0] ? String(papers[a[0].paperId]?.title || '').slice(0, 80) : null })}`);
  }
}
console.log(`OFFLINE ${JSON.stringify({ offCorpus: off.length, offCorpusShowingSomething: offCrossed, thesisQuestions: thesis.length, ...tally })}`);
process.exit(offCrossed ? 1 : 0);
