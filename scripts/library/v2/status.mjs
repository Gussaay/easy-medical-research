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

/** The body Europe PMC expects for one batch of records. */
export function statusQuery(ids) {
  return ids.map((id) => (String(id).toUpperCase().startsWith('PMC')
    ? { src: 'PMCID', extId: String(id).replace(/^PMC/i, '') }
    : { src: 'DOI', extId: String(id) }));
}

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
      if (!seen.has(key)) { seen.add(key); rows.push({ extId: normId(extId), updateType: type, publishedId: publishedId ? normId(publishedId) : null }); }
      return;
    }
    for (const v of Object.values(node)) walk(v, i);
  };
  walk(json, 0);
  return rows;
}

const normId = (x) => {
  const s = String(x || '').trim();
  return /^\d+$/.test(s) ? `PMC${s}` : s.toUpperCase().replace(/^PMC:?/, 'PMC');
};

/**
 * Ask Europe PMC for the status of these records, in batches. Returns a Map
 * id -> { updateType, publishedId }. Throws on a failed batch: an unchecked
 * corpus is not a merged corpus (the caller decides whether to fail closed).
 */
export async function fetchStatuses(ids, { fetchImpl = fetch, batch = 50, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += batch) {
    const part = ids.slice(i, i + batch);
    const r = await fetchImpl(STATUS_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'EasyResearchAssistant-library-build/2.0' },
      body: JSON.stringify(statusQuery(part)),
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw new Error(`status-update ${r.status} at batch ${i / batch + 1}`);
    const json = await r.json().catch(() => null);
    for (const row of readStatusResponse(json, part)) out.set(row.extId, { updateType: row.updateType, publishedId: row.publishedId });
    await sleep(150);
  }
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

/**
 * The retraction re-check of the whole merged set: Europe PMC's own records,
 * read for commentCorrectionList ("Retraction in", "Expression of concern in",
 * "Retracted and republished in", "Erratum in") and for the retracted
 * publication type. Returns a Map id -> { retracted, noticeId, noticeType }.
 */
export async function fetchRetractions(ids, { fetchImpl = fetch, batch = 40, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += batch) {
    const part = ids.slice(i, i + batch);
    const query = part.map((id) => `PMCID:${String(id).replace(/^PMC/i, '')}`).join(' OR ');
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`;
    const r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'EasyResearchAssistant-library-build/2.0' }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`retraction re-check ${r.status} at batch ${i / batch + 1}`);
    const j = await r.json().catch(() => null);
    for (const rec of j?.resultList?.result || []) {
      const id = normId(rec.pmcid);
      if (id) out.set(id, retractionOf({ commentCorrectionList: rec.commentCorrectionList, pubTypes: [rec.pubTypeList?.pubType || []].flat() }));
    }
    await sleep(150);
  }
  return out;
}
