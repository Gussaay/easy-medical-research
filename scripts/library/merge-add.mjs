// Library v2: add one harvest shard to the corpus that already exists.
//
// The owner's rule (20 Dec 2026): harvest is staged. Do not wait for the day's whole
// harvest before anything is usable - when a shard finishes, merge it, embed it and
// upload it, then move to the next. That means a merge that adds to a corpus instead
// of building one from all the parts, and a cap that is decided per shard before the
// shard lands rather than re-ranked over a pool that keeps growing.
//
// The allocation is the topic's cap divided across its shards, passed in as
// ALLOCATION. Pneumonia's 400 over three shards is 134, 133, 133; a topic with one
// shard gets the whole 400. The bound on the library is therefore the same one a
// whole-pool cap gives, and nothing is ever evicted: a paper that reaches the corpus
// stays in it, which is what makes "the library has N papers as of T" an honest
// sentence while the library grows.
//
//   PART=out/parts/pneumonia-1 OUT=out/library ALLOCATION=134 node scripts/library/merge-add.mjs
import { readFileSync, writeFileSync, existsSync, createWriteStream } from 'node:fs';
import { gzipSync, gunzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { buildIndex, serialize, serializeIndex } from '../../agent-functions/core/bm25.js';
import { LIBRARY, TOPICS, QUERIES, ON_TOPIC_BY } from './topic.mjs';
import { applyCap, rankInputs } from './v2/rank.mjs';
import { applyStatuses, fetchStatusRecords } from './v2/status.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const PART = process.env.PART || '';
const OUT = process.env.OUT || 'out/library';
const ALLOC = Number(process.env.ALLOCATION || 0);
if (!PART) { console.log('PART is not set: this adds one shard, not all of them.'); process.exit(1); }
if (!ALLOC) { console.log('ALLOCATION is not set: a shard with no allocation has no bound, and the bound is the point.'); process.exit(1); }

const readCorpus = (dir) => {
  const papers = existsSync(`${dir}/papers.json`) ? JSON.parse(readFileSync(`${dir}/papers.json`, 'utf8')).papers : [];
  const rows = existsSync(`${dir}/passages.jsonl.gz`) ? parseJsonl(gunzipSync(readFileSync(`${dir}/passages.jsonl.gz`))) : [];
  return { papers, rows };
};
const existing = readCorpus(OUT);
const part = readCorpus(PART);
if (!part.papers.length) { console.log('the part holds no papers: nothing to add.'); process.exit(0); }
console.log(`corpus holds ${existing.papers.length} papers and ${existing.rows.length} passages; the part brings ${part.papers.length} and ${part.rows.length}.`);

// 1. What is genuinely new: never a paper the corpus already has, by id or by DOI.
const haveIds = new Set(existing.papers.map((p) => p.id));
const haveDois = new Set(existing.papers.map((p) => p.doi).filter(Boolean));
const fresh = [];
let duplicates = 0;
for (const p of part.papers) {
  if (haveIds.has(p.id) || (p.doi && haveDois.has(p.doi))) { duplicates += 1; continue; }
  haveIds.add(p.id);
  if (p.doi) haveDois.add(p.doi);
  fresh.push(p);
}
console.log(`${fresh.length} new papers, ${duplicates} already in the corpus.`);

// 2. Preprint and retraction status, on the new ones only. A corpus that was not
//    checked is not a corpus (merge.mjs makes the same stand).
let statuses = new Map();
let retractions = new Map();
let statusError = null;
if (process.env.SKIP_STATUS === '1') statusError = 'status pass skipped by SKIP_STATUS=1';
else {
  try {
    // one pass, by DOI or PMCID (the bare id is a URL Europe PMC cannot look up)
    const recs = await fetchStatusRecords(fresh.map((p) => ({ id: p.id, doi: p.doi || null, pmid: p.pmid || null, pmcid: p.pmcid || p.aliases?.pmcid?.[0] || null })));
    for (const [id, r] of recs) {
      statuses.set(id, { updateType: r.updateType, publishedId: r.publishedId });
      retractions.set(id, { retracted: r.retracted, noticeId: r.noticeId, noticeType: r.noticeType, checkedAt: r.checkedAt, source: r.sourceOfVerdict });
    }
  } catch (e) { statusError = String(e?.message || e).slice(0, 200); }
}
if (statusError && process.env.ALLOW_UNCHECKED_STATUS !== '1') {
  console.log(`Status pass failed (${statusError}); nothing added. Set ALLOW_UNCHECKED_STATUS=1 only for a dry run.`);
  process.exit(1);
}
const statusResult = applyStatuses(fresh, { retractions });
const checked = statusResult.papers;

// 3. The shard's allocation, by rank. What loses the cut is written down, so raising
//    the allocation later needs no re-harvest.
const byTopic = new Map();
for (const p of checked) {
  if (!byTopic.has(p.topic)) byTopic.set(p.topic, []);
  byTopic.get(p.topic).push(p);
}
const kept = [];
const cut = [];
for (const [topic, group] of byTopic) {
  // the allocation is per topic within this shard: a shard belongs to one topic, so
  // the whole allocation goes to it
  const r = applyCap(group, ALLOC, { topic, topicRe: ON_TOPIC_BY[topic] || /.*/ });
  for (const x of r.kept) kept.push(x);
  for (const x of r.cut) cut.push(x);
}
writeFileSync(`${OUT}/capped-${PART.split('/').filter(Boolean).pop()}.json`, JSON.stringify({
  library: LIBRARY, part: PART, allocation: ALLOC, at: new Date().toISOString(),
  kept: kept.length, cut: cut.length, papers: cut,
}, null, 1));

// 4. Append: papers and their passages, in the order they arrive. `seq` stays the
//    passage's row in the corpus, which is what lets a rebuild keep every key's
//    embedded work a true prefix.
const keptIds = new Set(kept.map((p) => p.id));
const startSeq = existing.rows.length;
const newRows = part.rows.filter((r) => keptIds.has(r.paperId));
const allRows = [...existing.rows, ...newRows];
const papersOut = [...existing.papers, ...kept.map((p) => ({ ...p, rank: rankInputs(p, ON_TOPIC_BY[p.topic] || /.*/) }))];
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, built: new Date().toISOString(), papers: papersOut }, null, 0));
const gz = createGzip();
const out = createWriteStream(`${OUT}/passages.jsonl.gz`);
gz.pipe(out);
for (const r of allRows) if (!gz.write(`${JSON.stringify(r)}\n`)) await new Promise((ok) => gz.once('drain', ok));
gz.end();
await finished(out);

// 5. The keyword index over the whole corpus, because the smoke and the fallback
//    search read it as one index.
const allForIndex = allRows.map((r) => ({ id: r.id, section: r.section, text: r.text }));
writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serializeIndex(buildIndex(allForIndex))));

const report = {
  library: LIBRARY, part: PART, allocation: ALLOC, at: new Date().toISOString(),
  partPapers: part.papers.length, duplicates, checked: statuses.size, statusError,
  newPapers: kept.length, cut: cut.length, papers: papersOut.length,
  newPassages: newRows.length, passages: allRows.length, startSeq,
  byTopic: papersOut.reduce((a, p) => ({ ...a, [p.topic]: (a[p.topic] || 0) + 1 }), {}),
  licences: papersOut.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  estimatedTokens: allForIndex.reduce((n, p) => n + Math.round(String(p.text || '').split(/\s+/).length * 1.33), 0),
};
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
recordBatch({ phase: 'mergeadd', model: 'europepmc', units: kept.length, unit: 'papers', cap: ALLOC, capUnit: 'papers', stopReason: '', library: LIBRARY });
console.log(JSON.stringify({ newPapers: kept.length, cut: cut.length, corpusPapers: papersOut.length, corpusPassages: allRows.length, status: statusError || `${statuses.size} checked` }));
