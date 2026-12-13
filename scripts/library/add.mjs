// Join papers named in agent/library-additions.json (harvested into ADDED by
// harvest.mjs with ADD_FILE) to an existing library in OUT: their records go at
// the end of papers.json and their passages at the end of passages.jsonl.gz, so
// the embeddings already made stay in place and embed.mjs embeds only the new
// passages. Rebuilds the keyword index. Prints counts only.
//   ADDED=out/add OUT=out/library node scripts/library/add.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { buildIndex, serialize } from '../../agent-functions/core/bm25.js';

const OUT = process.env.OUT || 'out/library';
const ADDED = process.env.ADDED || 'out/add';
const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
const add = existsSync(`${ADDED}/papers.json`) ? JSON.parse(readFileSync(`${ADDED}/papers.json`, 'utf8')).papers : [];
const have = new Set(lib.papers.flatMap((p) => [p.id, p.doi].filter(Boolean)));
const fresh = add.filter((p) => !have.has(p.id) && !(p.doi && have.has(p.doi)));
const freshIds = new Set(fresh.map((p) => p.id));
const oldRows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean);
const newRows = existsSync(`${ADDED}/passages.jsonl.gz`)
  ? gunzipSync(readFileSync(`${ADDED}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).filter((l) => freshIds.has(JSON.parse(l).paperId))
  : [];
const rows = [...oldRows, ...newRows];
lib.papers.push(...fresh.map((p) => ({ ...p, added: 'named by the owner\'s sources' })));
lib.built = new Date().toISOString();
writeFileSync(`${OUT}/papers.json`, JSON.stringify(lib));
writeFileSync(`${OUT}/passages.jsonl.gz`, gzipSync(rows.join('\n') + '\n'));
writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serialize(buildIndex(rows.map((l) => { const r = JSON.parse(l); return { id: r.id, section: r.section, text: r.text }; })))));
const report = existsSync(`${OUT}/report.json`) ? JSON.parse(readFileSync(`${OUT}/report.json`, 'utf8')) : {};
report.added = [...(report.added || []), ...fresh.map((p) => ({ id: p.id, passages: p.passages, licence: p.licence, at: lib.built }))];
report.papers = lib.papers.length; report.passages = rows.length;
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
writeFileSync(`${OUT}/added-ids.txt`, [...freshIds].join(','));
console.log(JSON.stringify({ named: add.length, added: fresh.length, alreadyThere: add.length - fresh.length, newPassages: newRows.length, papers: lib.papers.length, passages: rows.length }));
