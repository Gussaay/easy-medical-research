// The guideline register (agent/guidelines/register.json) into the library:
// each approved entry becomes one paper (sourceClass GUIDELINE or POLICY, its
// version date) and one passage, embedded and written to Firestore, added to
// papers.json, passages.jsonl.gz and the keyword index the function bundles.
// Entries no longer approved are taken out again. Prints counts only.
//   OUT=out/library GEMINI_API_KEY=... FIREBASE_SA=... node scripts/library/register.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { call, commit, docId, PROJECT } from './gcp.mjs';
import { buildIndex, serialize } from '../../agent-functions/core/bm25.js';
import { licenceMode, servableFor } from '../../agent-functions/core/licence.js';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const KEY = String(process.env.GEMINI_API_KEY || '').replace(/\s+/g, '');
const DIMS = 768;
const PREFIX = 'REG-';
const reg = JSON.parse(readFileSync(process.env.REGISTER || 'agent/guidelines/register.json', 'utf8'));

/**
 * POLICY means a national Ministry of Health policy (2026-12-14): an entry marked
 * "policy" by an international body (WHO, UNICEF...) is filed as a guideline, so a
 * question about Sudan's national policy still gets the "no national source" refusal.
 */
export function isNationalPolicy(e) {
  return e.kind === 'policy' && /\b(ministry|fmoh|moh|national|government|sudan)\b/i.test(`${e.owner || ''} ${e.document || ''}`)
    && !/^\s*(who|unicef|unfpa|unaids|gavi|msf|world health organi[sz]ation)\b/i.test(e.owner || '');
}

/**
 * Write in batches under a cap, re-reading the switch before each batch.
 *
 * maxCalls was required by the budget gate and then never read, so a register run
 * carried a budget nobody enforced. The cap is the outer limit here: the last batch
 * is trimmed to it, so a run stops at exactly maxCalls writes, not at the batch
 * boundary past it. A cap reached or a switch is a normal stop: what was written
 * stays written and the reason travels with the run.
 */
export async function writeCapped(items, { max, batch = 200, write, before = () => {} }) {
  let written = 0;
  let stopReason = '';
  for (let i = 0; i < items.length && written < max; i += batch) {
    try { before(); } catch (e) {
      if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
      throw e;
    }
    const chunk = items.slice(i, Math.min(i + batch, i + (max - written)));
    const ok = await write(chunk);
    if (!ok) { stopReason = 'write failed'; break; }
    written += chunk.length;
  }
  if (!stopReason && items.length > written) stopReason = `cap reached: maxCalls ${max}`;
  return { written, stopReason };
}

/** One approved entry -> { paper, passage }. Exported for the tests. */
export function entryToRecords(e, mode = 'all') {
  const policy = isNationalPolicy(e);
  const id = `${PREFIX}${String(e.id).replace(/[^A-Za-z0-9._-]/g, '-')}`;
  const date = String(e.versionDate || '');
  const where = [e.document, date && `(${date.slice(0, 7)})`, e.location].filter(Boolean).join(' ');
  const paper = {
    id, title: e.document, journal: e.owner, year: Number(date.slice(0, 4)) || null, doi: null, url: e.link || null,
    licence: 'programme-summary', servable: servableFor('programme-summary', mode), translate: true, type: policy ? 'policy' : 'guideline', topic: e.topic || null,
    register: true, owner: e.owner, location: e.location || '', approvedBy: e.approvedBy, approvedOn: e.approvedOn,
    sourceClass: policy ? 'POLICY' : 'GUIDELINE', effectiveDate: date || null, dateSource: date ? 'version' : 'ingest',
    inForceOverride: Boolean(e.inForce), superseded: Boolean(e.superseded), passages: 1,
  };
  const text = `${e.owner}, ${where}: ${String(e.text).trim()}`;
  const passage = { id: `${id}#1`, paperId: id, section: 'Recommendation (programme summary)', sectionType: 'recommendations', text, words: text.split(/\s+/).length, topic: e.topic || null, licence: 'programme-summary', servable: servableFor('programme-summary', mode), translate: true };
  return { paper, passage };
}

export function approved(entries) {
  return entries.filter((e) => e.status === 'approved' && e.approvedBy && e.approvedOn && e.text && e.document && e.owner);
}

async function embed(texts, titles) {
  if (!texts.length) return [];
  const body = { requests: texts.map((t, i) => ({ model: 'models/gemini-embedding-001', content: { parts: [{ text: t }] }, taskType: 'RETRIEVAL_DOCUMENT', title: titles[i]?.slice(0, 300), outputDimensionality: DIMS })) };
  for (let t = 0; t < 8; t += 1) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
    if (r.ok) {
      return (await r.json()).embeddings.map((e) => { const n = Math.hypot(...e.values) || 1; return e.values.map((x) => x / n); });
    }
    if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 15000 * 2 ** Math.min(t, 4))); continue; }
    throw new Error(`embedding failed: ${r.status}`);
  }
  throw new Error('embedding failed: busy');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  // v2: a budget block, a ledger line, and the licence mode on every register entry.
  // A programme summary is not a commercial-use open licence, so it is on the
  // pending-licence list and stops being servable in open mode.
  const BUDGET = budgetFromEnv('register');
  const MODE = licenceMode(process.env.LIBRARY_LICENCE_MODE);
  const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
  const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
  const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const list = approved(reg.entries || []);
  const recs = list.map((e) => entryToRecords(e, MODE));
  const before = lib.papers.filter((p) => p.register).map((p) => p.id);
  lib.papers = [...lib.papers.filter((p) => !p.register), ...recs.map((r) => r.paper)];
  lib.registerVersion = reg.version;
  const kept = rows.filter((r) => !String(r.paperId).startsWith(PREFIX));
  const all = [...kept, ...recs.map((r) => r.passage)];
  writeFileSync(`${OUT}/papers.json`, JSON.stringify(lib));
  writeFileSync(`${OUT}/passages.jsonl.gz`, gzipSync(all.map((r) => JSON.stringify(r)).join('\n')));
  writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serialize(buildIndex(all.map((r) => ({ id: r.id, section: r.section, text: r.text }))))));

  // Firestore: write the approved entries, take out the ones no longer approved
  if (process.env.FIREBASE_SA) {
    const vecs = await embed(recs.map((r) => r.passage.text), recs.map((r) => r.paper.title));
    const writes = recs.flatMap((r, i) => [
      { path: `papers/${r.paper.id}`, data: { ...r.paper, library: 'register' } },
      { path: `passages/${docId(r.passage.id)}`, data: { pid: r.passage.id, paperId: r.paper.id, library: 'register', topic: r.passage.topic || 'register', section: r.passage.section, sectionType: r.passage.sectionType, text: r.passage.text, words: r.passage.words, licence: r.passage.licence, servable: r.passage.servable !== false, translate: true, embedding: Float32Array.from(vecs[i]) } },
    ]);
    const MAX = Number(BUDGET.maxCalls);
    const { written, stopReason } = await writeCapped(writes, {
      max: MAX,
      before: () => checkStop(),
      write: async (chunk) => {
        const res = await commit(chunk, { mask: 'all' });
        if (!res.ok) console.log(`register write failed: ${res.status}`);
        if (!res.ok) process.exitCode = 1;
        return res.ok;
      },
    });
    const now = new Set(recs.map((r) => r.paper.id));
    let removed = 0;
    for (const id of before.filter((x) => !now.has(x))) {
      for (const path of [`papers/${id}`, `passages/${docId(`${id}#1`)}`]) {
        const res = await call('DELETE', `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${path}`);
        if (res.ok) removed += 0.5;
      }
    }
    console.log(JSON.stringify({ register: reg.version, approved: recs.length, drafts: (reg.entries || []).length - recs.length, written, of: writes.length, removed: Math.round(removed), stopReason: stopReason || null, licenceMode: MODE }));
    recordBatch({ phase: 'register', model: 'firestore', units: written, unit: 'writes', cap: MAX, capUnit: 'writes', stopReason: stopReason || 'complete', library: LIBRARY });
  } else {
    console.log(JSON.stringify({ register: reg.version, approved: recs.length, firestore: 'not written (no service account)' }));
  }
}
