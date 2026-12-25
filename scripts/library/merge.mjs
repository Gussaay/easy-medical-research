// Library v2: join the topic parts into one library.
//
// v2 order (owner, 17 Dec 2026):
//  1. de-duplicate by PMCID/DOI, one copy of each paper.
//  2. preprint and retraction status against Europe PMC: the published version
//     wins, an unmatched record keeps both with the preprint tagged, withdrawn or
//     removed records are excluded, retracted papers are flagged not deleted, and
//     the verdicts are written to retraction.json. An unchecked corpus fails the
//     merge unless ALLOW_UNCHECKED_STATUS=1.
//  3. the per-topic cap by rank (v2/rank.mjs), with every paper that loses the cut
//     written to capped-<topic>.json so raising a cap later needs no re-harvest.
//  4. one passages file, the keyword index, and a report that states the ranking
//     inputs, the caps and cuts, the pending-licence list and the status counts.
//  5. one ledger line, committed.
//
// Prints counts only (the Actions log is public).
//   PARTS=out/parts OUT=out/library BUDGET=... LIBRARY_LICENCE_MODE=all node scripts/library/merge.mjs
import { readdirSync, readFileSync, writeFileSync, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { gzipSync, gunzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { buildIndex, serialize, serializeIndex } from '../../agent-functions/core/bm25.js';
import { licenceMode, servableFor, pendingLicence } from '../../agent-functions/core/licence.js';
import { LIBRARY, QUERIES, TOPICS, ON_TOPIC_BY, IMNCI_TITLE } from './topic.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { applyCap, capsFor, cappedFile, rankInputs } from './v2/rank.mjs';
import { applyStatuses, fetchStatuses, fetchRetractions } from './v2/status.mjs';

const PARTS = process.env.PARTS || 'out/parts';
const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('merge');
const LICENCE = licenceMode(process.env.LIBRARY_LICENCE_MODE);
const RUN = (() => { try { return JSON.parse(readFileSync(process.env.RUN_FILE || 'agent/pipeline-run.json', 'utf8')); } catch { return {}; } })();
mkdirSync(OUT, { recursive: true });
const topicOrder = [...new Set(QUERIES.map(([, , t]) => t))];
const dirs = readdirSync(PARTS).filter((d) => existsSync(`${PARTS}/${d}/papers.json`)).sort();
if (!dirs.length) { console.log('No harvest parts found.'); process.exit(1); }

// 1. De-duplicate ---------------------------------------------------------------
const chosen = new Map(); // pmcid -> { record, dir }
const byDoi = new Map();
const parts = [];
let duplicates = 0;
const rank = (t) => (topicOrder.indexOf(t) + 1) || 99;
let candidatesSeen = 0;
for (const d of dirs) {
  const { papers } = JSON.parse(readFileSync(`${PARTS}/${d}/papers.json`, 'utf8'));
  const report = existsSync(`${PARTS}/${d}/report.json`) ? JSON.parse(readFileSync(`${PARTS}/${d}/report.json`, 'utf8')) : {};
  parts.push({ part: d, papers: papers.length, passages: report.passages, counts: report.counts, quarantined: report.quarantine?.passages || 0, queries: report.queries || [], licencesSeen: report.licencesSeen || {} });
  for (const p of papers) {
    candidatesSeen += 1;
    const key = chosen.has(p.id) ? p.id : (p.doi && byDoi.get(p.doi)) || p.id;
    const prev = chosen.get(key);
    if (prev) {
      duplicates += 1;
      // an IMCI/IMNCI title belongs to IMNCI; otherwise the first topic in the search list wins
      const want = IMNCI_TITLE.test(p.title || '') ? 'imnci' : [prev.record.topic, p.topic].sort((a, b) => rank(a) - rank(b))[0];
      if (want === p.topic && want !== prev.record.topic) chosen.set(key, { record: p, dir: d });
      continue;
    }
    chosen.set(key, { record: p, dir: d });
    if (p.doi) byDoi.set(p.doi, key);
  }
}
const merged = [...chosen.values()].map((x) => x.record);
const dirOf = new Map([...chosen.values()].map((x) => [x.record.id, x.dir]));
const beforeDedupe = candidatesSeen;

// 2. Preprint and retraction status ---------------------------------------------
const ids = merged.map((p) => p.id);
let statuses = new Map();
let retractions = new Map();
let statusError = null;
if (process.env.SKIP_STATUS === '1') {
  statusError = 'status pass skipped by SKIP_STATUS=1';
} else {
  try {
    statuses = await fetchStatuses(ids);
    retractions = await fetchRetractions(ids);
  } catch (e) { statusError = String(e?.message || e).slice(0, 200); }
}
if (statusError && process.env.ALLOW_UNCHECKED_STATUS !== '1') {
  console.log(`Status pass failed (${statusError}); the merge stops here. A corpus that was not checked for preprints and retractions is not a merged corpus. Set ALLOW_UNCHECKED_STATUS=1 only for a dry run.`);
  process.exit(1);
}
const statusResult = applyStatuses(merged, statuses, { retractions });
let papers = statusResult.papers;
writeFileSync(`${OUT}/retraction.json`, JSON.stringify({
  at: new Date().toISOString(), checked: statuses.size, flagged: statusResult.flagged,
  excluded: statusResult.excluded.filter((x) => /withdrawn|removed/.test(x.why)), unchecked: statusResult.unchecked,
  statusError,
}, null, 1));

// 3. The cap, by rank -----------------------------------------------------------
const caps = capsFor(TOPICS, RUN);
const capReports = [];
const keptIds = new Set();
for (const topic of TOPICS) {
  const group = papers.filter((p) => p.topic === topic);
  const { kept, cut, cap } = applyCap(group, caps[topic], { topic, topicRe: ON_TOPIC_BY[topic] });
  for (const p of kept) keptIds.add(p.id);
  writeFileSync(cappedFile(OUT, topic), JSON.stringify({
    library: LIBRARY, topic, cap, at: new Date().toISOString(),
    kept: kept.length, cut: cut.length,
    ranking: 'title hits, abstract hits, evidence type (SR/meta, guideline, RCT, cohort/case-control, other), recency, Europe PMC cited-by, PMCID',
    papers: cut,
  }, null, 1));
  capReports.push({ topic, cap, before: group.length, kept: kept.length, cut: cut.length, cappedFile: cappedFile(OUT, topic) });
}
// papers from a topic the run does not name are kept as they are (never silently dropped)
for (const p of papers) if (!TOPICS.includes(p.topic)) keptIds.add(p.id);
if (keptIds.size > Number(BUDGET.maxPapers)) {
  console.log(`The cap allows ${BUDGET.maxPapers} papers and the caps produce ${keptIds.size}; the budget is the outer limit. Nothing written.`);
  process.exit(1);
}

// 4. Passages, index, papers, report -------------------------------------------
const papersOut = [];
const allForIndex = [];
const out = createWriteStream(`${OUT}/passages.jsonl.gz`);
const gz = createGzip();
gz.pipe(out);
let passageCount = 0;
const seen = new Set();
for (const d of dirs) {
  const keep = new Set([...keptIds].filter((id) => dirOf.get(id) === d));
  if (!keep.size) continue;
  const text = gunzipSync(readFileSync(`${PARTS}/${d}/passages.jsonl.gz`)).toString('utf8');
  for (const line of text.split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (!keep.has(r.paperId) || seen.has(r.id)) continue;
    seen.add(r.id);
    const p = papers.find((x) => x.id === r.paperId);
    r.topic = p?.topic || r.topic;
    r.licence = r.licence || p?.licence || 'unknown';
    // the one switch: in open mode nothing outside the commercial-use licences is servable
    r.servable = LICENCE === 'open' ? servableFor(r.licence, 'open') : (r.servable !== false);
    gz.write(`${JSON.stringify(r)}\n`);
    allForIndex.push({ id: r.id, section: r.section, text: r.text });
    passageCount += 1;
  }
}
gz.end();
await finished(out);

for (const p of papers) {
  if (!keptIds.has(p.id)) continue;
  p.servable = LICENCE === 'open' ? servableFor(p.licence, 'open') : (p.servable !== false);
  p.rank = rankInputs(p, ON_TOPIC_BY[p.topic]);
  papersOut.push(p);
}
writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serializeIndex(buildIndex(allForIndex))));
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, licenceMode: LICENCE, built: new Date().toISOString(), papers: papersOut }, null, 0));

const sum = (k) => parts.reduce((a, p) => { for (const [x, n] of Object.entries(p[k] || {})) a[x] = (a[x] || 0) + n; return a; }, {});
const quarantined = parts.reduce((n, p) => n + p.quarantined, 0);
const pending = pendingLicence(papersOut.map((p) => p.licence));
const report = {
  library: LIBRARY,
  licenceMode: LICENCE,
  finished: new Date().toISOString(),
  papers: papersOut.length,
  beforeDedupe,
  duplicatesAcrossParts: duplicates,
  byTopic: papersOut.reduce((a, p) => ({ ...a, [p.topic]: (a[p.topic] || 0) + 1 }), {}),
  caps: capReports,
  ranking: 'title hits, abstract hits, evidence type, recency, cited-by, PMCID',
  passages: passageCount,
  shares: 'none; every topic is capped by rank in merge (v2)',
  parts: parts.map(({ part, papers: n, passages, counts }) => ({ part, papers: n, passages, counts })),
  queries: parts.flatMap((p) => p.queries),
  counts: sum('counts'),
  quarantine: { passages: quarantined, rate: passageCount ? Number((quarantined / (quarantined + passageCount)).toFixed(4)) : 0 },
  licencesSeen: sum('licencesSeen'),
  licencesKept: papersOut.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  pendingLicence: pending,
  servable: papersOut.filter((p) => p.servable !== false).length,
  status: {
    checked: statuses.size,
    excluded: statusResult.excluded,
    flaggedRetracted: statusResult.flagged,
    preprintDuplicates: statusResult.preprintDuplicates,
    unchecked: statusResult.unchecked.length,
    error: statusError,
  },
  abstractOnly: papersOut.filter((p) => p.abstractOnly).length,
  years: papersOut.reduce((a, p) => ({ ...a, [p.year]: (a[p.year] || 0) + 1 }), {}),
  estimatedTokens: allForIndex.reduce((n, p) => n + Math.round(p.text.split(/\s+/).length * 1.33), 0),
};
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
recordBatch({
  phase: 'merge', model: 'europepmc', units: papersOut.length, unit: 'papers',
  cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: '', library: LIBRARY,
});
console.log(JSON.stringify({
  papers: report.papers, beforeDedupe, byTopic: report.byTopic, passages: report.passages,
  caps: capReports.map((c) => [c.topic, c.before, c.kept, c.cut]),
  pendingLicence: pending.total, servable: report.servable, status: report.status.error || `${statuses.size} checked`,
  tokens: report.estimatedTokens,
}, null, 1));
