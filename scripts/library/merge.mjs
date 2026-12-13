// Join the topic parts of a harvest into one library: one copy of each paper
// (a paper two topics found is kept once), one passages file, the keyword index
// and a combined report. Prints counts only (the Actions log is public).
//   PARTS=out/parts OUT=out/library node scripts/library/merge.mjs
import { readdirSync, readFileSync, writeFileSync, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { gzipSync, gunzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { buildIndex, serialize } from '../../agent-functions/core/bm25.js';
import { LIBRARY, QUERIES, IMNCI_TITLE } from './topic.mjs';

const PARTS = process.env.PARTS || 'out/parts';
const OUT = process.env.OUT || 'out/library';
mkdirSync(OUT, { recursive: true });
const topicOrder = [...new Set(QUERIES.map(([, , t]) => t))];
const dirs = readdirSync(PARTS).filter((d) => existsSync(`${PARTS}/${d}/papers.json`)).sort();
if (!dirs.length) { console.log('No harvest parts found.'); process.exit(1); }

const chosen = new Map(); // pmcid -> { record, dir }
const byDoi = new Map();
const parts = [];
let duplicates = 0;
const rank = (t) => (topicOrder.indexOf(t) + 1) || 99;
for (const d of dirs) {
  const { papers } = JSON.parse(readFileSync(`${PARTS}/${d}/papers.json`, 'utf8'));
  const report = existsSync(`${PARTS}/${d}/report.json`) ? JSON.parse(readFileSync(`${PARTS}/${d}/report.json`, 'utf8')) : {};
  parts.push({ part: d, papers: papers.length, passages: report.passages, counts: report.counts, quarantined: report.quarantine?.passages || 0, queries: report.queries || [], licencesSeen: report.licencesSeen || {} });
  for (const p of papers) {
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

const papers = [];
const wanted = new Map(); // dir -> Set of paper ids to take passages from
for (const { record, dir } of chosen.values()) {
  papers.push(record);
  if (!wanted.has(dir)) wanted.set(dir, new Set());
  wanted.get(dir).add(record.id);
}
const topicOf = new Map(papers.map((p) => [p.id, p.topic]));

const allForIndex = [];
const out = createGzip();
const file = createWriteStream(`${OUT}/passages.jsonl.gz`);
out.pipe(file);
let passageCount = 0;
for (const d of dirs) {
  const keep = wanted.get(d) || new Set();
  const text = gunzipSync(readFileSync(`${PARTS}/${d}/passages.jsonl.gz`)).toString('utf8');
  for (const line of text.split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (!keep.has(r.paperId)) continue;
    r.topic = topicOf.get(r.paperId) || r.topic;
    out.write(`${JSON.stringify(r)}\n`);
    allForIndex.push({ id: r.id, section: r.section, text: r.text });
    passageCount += 1;
  }
}
out.end();
await finished(file);
writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serialize(buildIndex(allForIndex))));
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, built: new Date().toISOString(), papers }, null, 0));

const sum = (k) => parts.reduce((a, p) => { for (const [x, n] of Object.entries(p[k] || {})) a[x] = (a[x] || 0) + n; return a; }, {});
const quarantined = parts.reduce((n, p) => n + p.quarantined, 0);
const report = {
  library: LIBRARY,
  finished: new Date().toISOString(),
  papers: papers.length,
  byTopic: papers.reduce((a, p) => ({ ...a, [p.topic]: (a[p.topic] || 0) + 1 }), {}),
  passages: passageCount,
  shares: 'none (every paper that passes the rules)',
  duplicatesAcrossParts: duplicates,
  parts: parts.map(({ part, papers: n, passages, counts }) => ({ part, papers: n, passages, counts })),
  queries: parts.flatMap((p) => p.queries),
  counts: sum('counts'),
  quarantine: { passages: quarantined, rate: passageCount ? Number((quarantined / (quarantined + passageCount)).toFixed(4)) : 0 },
  licencesSeen: sum('licencesSeen'),
  licencesKept: papers.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  abstractOnly: papers.filter((p) => p.abstractOnly).length,
  years: papers.reduce((a, p) => ({ ...a, [p.year]: (a[p.year] || 0) + 1 }), {}),
  estimatedTokens: allForIndex.reduce((n, p) => n + Math.round(p.text.split(/\s+/).length * 1.33), 0),
};
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ papers: report.papers, byTopic: report.byTopic, passages: report.passages, duplicatesAcrossParts: duplicates, tokens: report.estimatedTokens, parts: report.parts.map((p) => [p.part, p.papers]) }, null, 1));
