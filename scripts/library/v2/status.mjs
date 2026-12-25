// v2: preprint and retraction status, from Europe PMC, applied in merge.
//
// Two different questions, one pass:
//  - Is this record a preprint with a published version? Then the journal
//    version wins; if the link is absent and the match is only title/author,
//    both stay and the preprint is tagged preprint: true (ranking prefers the
//    published one).
//  - Has it been retracted, withdrawn or removed? Withdrawn and removed are
//    excluded. Retracted is flagged, never deleted: a flag costs a write, a
//    delete costs delete quota, and a paper already cited in a saved answer must
//    not vanish without a count in the report.
//
// The rules are a pure function (applyStatuses) so they can be tested without
// the network. fetchStatuses is the only part that talks to Europe PMC.
export const STATUS_API = 'https://www.ebi.ac.uk/europepmc/webservices/rest/status-update';

const EXCLUDE = new Set(['WITHDRAWN', 'REMOVED']);
const PUBLISHED = 'PUBLISHED_VERSION_AVAILABLE';
const NEW_VERSION = 'NEW_VERSION_AVAILABLE';

/**
 * The body Europe PMC expects for one record. DOI first: on this corpus a
 * PMCID-only lookup returns nothing while the DOI finds the record and its
 * PMCID, so the identifier that works is the one we send.
 */
export function statusQuery(records) {
  return records.map((r) => (r.doi ? { src: 'DOI', extId: String(r.doi) } : r.pmid ? { src: 'MED', extId: String(r.pmid) } : { src: 'PMCID', extId: String(r.pmcid || r.id).replace(/^PMC/i, '') }));
}

const keyOf = (x) => String(x || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');

/** Walk whatever Europe PMC returns and pull out { extId, updateType, publishedId }. */
export function readStatusResponse(json, fallbackIds = []) {
  const rows = [];
  const seen = new Set();
  const walk = (node, i) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((x, k) => walk(x, k)); return; }
    const type = node.updateType || node.status || node.update;
    if (typeof type === 'string' && /^[A-Z_]+$/.test(type)) {
      const extId = String(node.extId || node.id || node.pmcid || node.doi || fallbackIds[i] || '');
      const publishedId = node.publishedId || node.publishedExtId || node.published || node.rel?.find?.((r) => /PUBLISHED/i.test(String(r))) || null;
      const key = `${extId}|${type}`;
      if (!seen.has(key)) { seen.add(key); rows.push({ extId: keyOf(extId), updateType: type, publishedId: publishedId ? keyOf(publishedId) : null }); }
      return;
    }
    for (const v of Object.values(node)) walk(v, i);
  };
  walk(json, 0);
  return rows;
}

const SEARCH = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';

/**
 * One Europe PMC record per paper, in batches, read for the fields that carry
 * status: source (MED/PMC/PPR), publicationStatus, pubTypeList and
 * commentCorrectionList. The documented status-update endpoint answered 404
 * from here on 17 Dec 2026, so the record itself is the source; it is the same
 * source the build skill names for retractions.
 *
 * Returns a Map keyed by the caller's paper id ->
 * { updateType, publishedId, retracted, noticeId, preprint, peerReview, checkedAt, source }.
 */
export async function fetchStatusRecords(records, { fetchImpl = fetch, batch = 40, pool = Number(process.env.STATUS_POOL) || 1, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), at = new Date().toISOString() } = {}) {
  const out = new Map();
  const list = records.map((r) => (typeof r === 'string' ? { id: r } : r));
  const starts = [];
  for (let i = 0; i < list.length; i += batch) starts.push(i);
  let next = 0;
  let done = 0;
  const t0 = Date.now();
  // a few batches at once: one at a time took over 4 hours for 41k papers
  const worker = async () => {
    while (next < starts.length) {
      const i = starts[next++];
      await oneBatch(i);
      done += 1;
      if (pool > 1 && done % 50 === 0) console.log(`status pass: ${done}/${starts.length} batches in ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  };
  const oneBatch = async (i) => {
    const part = list.slice(i, i + batch);
    const query = part.map((r) => (r.doi ? `DOI:"${r.doi}"` : r.pmid ? `EXT_ID:${r.pmid}` : r.title ? `TITLE:"${String(r.title).replace(/["\\]/g, ' ').slice(0, 120)}"` : `PMCID:${String(r.pmcid || r.id).replace(/^PMC/i, '')}`)).join(' OR ');
    const url = `${SEARCH}?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`;
    // Europe PMC answers 503 or stalls now and then on a long run: retry with backoff
    let r = null;
    for (let t = 0; t < 6; t += 1) {
      try {
        r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'EasyResearchAssistant-library-build/2.0' }, signal: AbortSignal.timeout(60000) });
        if (r.ok || (r.status !== 429 && r.status < 500)) break;
      } catch (e) { if (t === 5) throw e; r = null; }
      await sleep(2000 * 2 ** t);
    }
    if (!r || !r.ok) throw new Error(`status ${r ? r.status : 'timeout'} at batch ${i / batch + 1}`);
    const j = await r.json().catch(() => null);
    for (const rec of j?.resultList?.result || []) {
      const owner = part.find((x) => (x.doi && keyOf(x.doi) === keyOf(rec.doi)) || (x.pmid && String(x.pmid) === String(rec.pmid)) || (x.pmcid && String(x.pmcid).toUpperCase() === String(rec.pmcid || '').toUpperCase()) || (x.title && keyOf(x.title) === keyOf(rec.title)));
      if (!owner) continue;
      const pubTypes = [rec.pubTypeList?.pubType || []].flat();
      const ret = retractionOf({ commentCorrectionList: rec.commentCorrectionList, pubTypes });
      const source = String(rec.source || '').toUpperCase();
      const preprint = source === 'PPR' || pubTypes.some((t) => /preprint/i.test(t));
      const withdrawn = /withdraw/i.test(String(rec.publicationStatus || '')) || pubTypes.some((t) => /withdrawn/i.test(t));
      const updateType = withdrawn ? 'WITHDRAWN' : ret.retracted ? 'RETRACTED' : preprint ? 'PREPRINT' : 'NO_UPDATE';
      out.set(owner.id, {
        updateType, publishedId: null,
        retracted: ret.retracted, noticeId: ret.noticeId, noticeType: ret.noticeType,
        expressionOfConcern: /expression of concern/i.test([...pubTypes, ...(([].concat(rec.commentCorrectionList?.commentCorrection || [])).map((c) => c?.type || ''))].join(' ')),
        preprint, source: source || 'unknown', peerReview: preprint ? 'preprint' : (source ? 'published' : 'unknown'),
        checkedAt: at, sourceOfVerdict: 'europepmc-record',
      });
    }
    await sleep(150);
  };
  await Promise.all(Array.from({ length: Math.max(1, pool) }, worker));
  return out;
}

/** Retraction notice on a Europe PMC record, from its commentCorrectionList. */
export function retractionOf(record = {}) {
  const list = record.commentCorrectionList?.commentCorrection || record.commentCorrectionList || [];
  const rows = Array.isArray(list) ? list : [list];
  const notice = rows.find((c) => /^retract/i.test(String(c?.type || '')) || /retraction in/i.test(String(c?.type || '')));
  if (notice) return { retracted: true, noticeId: String(notice.id || notice.extId || '') || null, noticeType: String(notice.type || '') };
  if (/retracted publication/i.test([].concat(record.pubTypes || []).join(' '))) return { retracted: true, noticeId: null, noticeType: 'Retracted Publication' };
  return { retracted: false, noticeId: null, noticeType: '' };
}

/**
 * Apply the statuses to a merged set. Pure.
 *
 * papers: [{ id, doi, title, year, preprint, ... }]
 * statuses: Map|object id -> { updateType, publishedId }
 * retractions: Map|object id -> { retracted, noticeId } (the re-check of the whole corpus)
 *
 * -> { papers, excluded: [{id, why}], flagged: [{id, noticeId}], preprintDuplicates, unchecked: [ids] }
 */
export function applyStatuses(papers, statuses = new Map(), { retractions = new Map(), at = new Date().toISOString() } = {}) {
  const byId = new Map(papers.map((p) => [String(p.id), p]));
  const get = (m, id) => (m instanceof Map ? m.get(String(id)) : m?.[String(id)]);
  const excluded = [];
  const flagged = [];
  const drop = new Set();
  const updated = new Map();
  const unchecked = [];
  let preprintDuplicates = 0;

  for (const p of papers) {
    const st = get(statuses, p.id);
    const ret = get(retractions, p.id) || retractionOf(p);
    const next = { ...p, preprint: Boolean(p.preprint), retracted: false, retractionNotice: null, status: st ? 'checked' : 'unchecked', statusAt: at };
    if (!st) unchecked.push(p.id);

    if (ret.retracted) { next.retracted = true; next.retractionNotice = ret.noticeId || null; flagged.push({ id: p.id, noticeId: ret.noticeId || null }); }

    if (st) {
      const type = String(st.updateType || '').toUpperCase();
      if (EXCLUDE.has(type)) { excluded.push({ id: p.id, why: type.toLowerCase() }); drop.add(p.id); continue; }
      if (type === PUBLISHED) {
        const published = st.publishedId ? byId.get(String(st.publishedId)) : null;
        if (published && published.id !== p.id) {
          // the journal version is in the set: the preprint goes
          preprintDuplicates += 1;
          excluded.push({ id: p.id, why: `published version ${published.id} wins` });
          drop.add(p.id);
          updated.set(String(published.id), { ...(updated.get(String(published.id)) || published), preprint: false });
          continue;
        }
        // no link in the set: both stay, the preprint tagged
        next.preprint = true;
        preprintDuplicates += 1;
      }
      if (type === NEW_VERSION) {
        // keep the newest preprint version only
        const same = papers.filter((x) => x !== p && x.preprintFamily && p.preprintFamily && x.preprintFamily === p.preprintFamily);
        for (const other of same) {
          const newer = (Number(other.year) || 0) > (Number(p.year) || 0);
          if (newer && !drop.has(other.id)) { excluded.push({ id: p.id, why: `newer version ${other.id} wins` }); drop.add(p.id); }
        }
      }
    }
    updated.set(String(p.id), next);
  }

  const kept = [];
  for (const p of papers) {
    if (drop.has(String(p.id))) continue;
    kept.push(updated.get(String(p.id)) || p);
  }
  return { papers: kept, excluded, flagged, preprintDuplicates, unchecked };
}

/** Kept for merge.mjs: the status map in the shape applyStatuses expects. */
export async function fetchStatuses(records, opts = {}) {
  const recs = await fetchStatusRecords(records, opts);
  const out = new Map();
  for (const [id, r] of recs) out.set(id, { updateType: r.updateType, publishedId: r.publishedId });
  return out;
}

/** Kept for merge.mjs: the retraction verdicts in the shape applyStatuses expects. */
export async function fetchRetractions(records, opts = {}) {
  const recs = await fetchStatusRecords(records, opts);
  const out = new Map();
  for (const [id, r] of recs) out.set(id, { retracted: r.retracted, noticeId: r.noticeId, noticeType: r.noticeType, checkedAt: r.checkedAt, source: r.sourceOfVerdict });
  return out;
}
