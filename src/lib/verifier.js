// F1 Reference verifier + F2 citation-to-list audit (developer spec
// v1). Five states, field-by-field, never auto-filled. Deterministic
// audit: no model. Pure parts tested; fetch parts fail to
// "could-not-check", never to "verified".

// A line that opens a reference: a family name and initials ("Smith J,", "Al-Amin AB.",
// "Smith, J.", "van der Berg JM,"), or a group author in capitals ("WHO.").
const AUTHOR_START = /^(?:(?:van|von|de|del|der|da|di|la|le|al|el|bin|ibn)\s+)*[A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+)?(?:,\s*|\s+)(?:[A-Z]\.?\s?){1,3}[.,]/;
const GROUP_START = /^(?:[A-Z]{2,}|World Health Organi[sz]ation|Ministry of Health|UNICEF)\b/;
const looksLikeStart = (line) => AUTHOR_START.test(line) || GROUP_START.test(line);

/** A reference has ended when it has its year and either its DOI or its pages. */
const complete = (raw) => {
  const f = extractFields(raw);
  return Boolean(f.doi || (f.year && f.pages) || /https?:\/\/\S+\s*\.?$/.test(raw.trim()));
};

export function parseReferenceList(text) {
  // Page footers such as "71 | P a g e" are not part of any reference.
  const lines = String(text || '').split(/\n/).map((l) => l.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim()).filter((l) => l && !/^\d{1,4}\s*\|\s*p\s?a\s?g\s?e$/i.test(l));
  const NUMBERED = /^\[?(\d{1,3})[\].)]\s+(.*)$/;
  // A number alone on its line ("1.", "[1]", "2)") opens the reference written on the
  // lines under it, as PDFs and Word lists often export them (review round 1, 2026-12-16:
  // the Malaz thesis read as 63 references instead of 69).
  const BARE = /^\[?(\d{1,3})[\].)]?$/;
  // In a numbered list only a number starts a reference; every other line belongs to the
  // reference above it (Dr Qusay's retest, 2026-12-16: 16 references read as 19).
  const numberedList = lines.filter((l) => NUMBERED.test(l) || BARE.test(l)).length >= 2;
  const entries = [];
  let current = null;
  for (const line of lines) {
    if (/^(references|bibliography|reference list)$/i.test(line)) continue;
    // A number counts as the next reference only when it is the number that comes next,
    // or opens with authors: "188." or "7. doi:10…" left over from a wrapped page range
    // stays with the reference above it (it made the same thesis read as 70).
    const next = (n, rest) => !current || n === current.number + 1 || (rest !== undefined && looksLikeStart(rest));
    const bare = numberedList && line.match(BARE);
    if (bare && !next(Number(bare[1]))) {
      current.raw += ` ${line}`;
      continue;
    }
    if (bare) {
      if (current) entries.push(current);
      current = { number: Number(bare[1]), raw: '', numbered: true };
      continue;
    }
    const numbered = line.match(NUMBERED);
    if (numbered && current && current.raw === '') {
      // the text under a bare number carries a second number of its own ("[5. Cogill B")
      current.raw = numbered[2];
      if (Number(numbered[1]) !== current.number) current.markedAs = Number(numbered[1]);
    } else if (numbered && numberedList && !next(Number(numbered[1]), numbered[2])) {
      current.raw += ` ${line}`;
    } else if (numbered) {
      if (current) entries.push(current);
      current = { number: Number(numbered[1]), raw: numbered[2], numbered: true };
    } else if (current && current.raw === '') {
      current.raw = line;
    } else if (!current) {
      current = { number: 1, raw: line };
    } else if (!numberedList && line.length > 3 && looksLikeStart(line) && complete(current.raw)) {
      // an unnumbered list: a new reference only when the one above has ended
      // and this line opens like a reference, with its authors
      entries.push(current);
      current = { number: entries.length + 1, raw: line };
    } else {
      current.raw += ` ${line}`;
    }
  }
  if (current) entries.push(current);
  return entries.filter((entry) => entry.raw).map((entry) => ({ ...entry, ...extractFields(entry.raw) }));
}

const YEAR = /\b(?:19|20)\d{2}\b/g;

export function extractFields(raw) {
  const doiMatch = raw.match(/10\.\d{4,9}\/[^\s"'<>\]]+/i);
  let doi = doiMatch ? doiMatch[0].replace(/[.,;]+$/, '') : '';
  while (doi.endsWith(')') && (doi.match(/\)/g) || []).length > (doi.match(/\(/g) || []).length) {
    doi = doi.slice(0, -1);
  }
  // Year and pages are read with the DOI and web addresses taken out, so a DOI's
  // digits are never read as pages or a year (2026-12-16).
  const bare = raw.replace(/https?:\/\/\S+/gi, ' ').replace(/\b(?:doi:\s*)?10\.\d{4,9}\/\S+/gi, ' ');
  return { doi: doi.toLowerCase(), year: readYear(bare), pages: readPages(bare) };
}

/** The year of publication: where a citation puts it, not the first year in the title ("2014-2022"). */
function readYear(text) {
  const placed = text.match(/\((?:19|20)\d{2}[a-z]?\)/) // APA: (2024)
    || text.match(/\b(?:19|20)\d{2}[a-z]?(?=\s*(?:[A-Z][a-z]{2}\b[^;]{0,12})?;)/) // Vancouver: 2024;12 or 2024 Mar 5;12
    || text.match(/\.\s*(?:19|20)\d{2}[a-z]?\s*[.,:](?!\d)/); // Harvard: . 2024.
  if (placed) return Number(placed[0].match(/(?:19|20)\d{2}/)[0]);
  // otherwise the first year that is not one end of a range such as 2014-2022
  for (const m of text.matchAll(YEAR)) {
    const before = text.slice(Math.max(0, m.index - 2), m.index);
    const after = text.slice(m.index + 4, m.index + 6);
    if (/[-–—\/]\s?$/.test(before) && /\d$/.test(text.slice(0, m.index).replace(/[-–—\/]\s?$/, ''))) continue;
    if (/^\s?[-–—\/]\s?\d/.test(after + text.slice(m.index + 6, m.index + 7))) continue;
    return Number(m[0]);
  }
  return null;
}

/** Pages from the volume, issue and pages part only. */
function readPages(text) {
  const span = String.raw`([A-Za-z]?\d{1,6})\s*[-–—]\s*([A-Za-z]?\d{1,6})\b`;
  const m = text.match(new RegExp(String.raw`:\s*` + span)) // Vancouver: 12(3):45-50
    || text.match(new RegExp(String.raw`\bpp?\.?\s*` + span, 'i')) // pp. 45-50
    || text.match(new RegExp(String.raw`\d\s*(?:\([^)]{1,12}\))?,\s*` + span)); // APA: 12(3), 45–50
  if (!m) return '';
  const isYear = (x) => /^(19|20)\d{2}$/.test(x);
  if (isYear(m[1]) && isYear(m[2])) return '';
  return `${m[1]}-${m[2]}`;
}

const normalise = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** "829-34" and "829–834" are the same pages. */
export function samePages(a, b) {
  const span = (p) => {
    const m = String(p || '').match(/([a-z]?)(\d+)\s*[-–—]\s*[a-z]?(\d+)/i);
    if (!m) return normalise(p);
    const start = m[2];
    let end = m[3];
    if (end.length < start.length) end = start.slice(0, start.length - end.length) + end;
    return `${m[1].toLowerCase()}${Number(start)}-${Number(end)}`;
  };
  return span(a) === span(b);
}

/** Field-by-field comparison. Returns one of the five states. */
export function compareReference(entry, record) {
  if (!record) return { state: 'no-index-record', fields: [] };
  const fields = [];
  const check = (name, draftValue, indexValue, match) => {
    if (draftValue === null || draftValue === '' || draftValue === undefined) {
      fields.push({ name, draft: '—', index: indexValue ?? '—', result: 'not-in-draft' });
    } else if (indexValue === null || indexValue === '' || indexValue === undefined) {
      fields.push({ name, draft: draftValue, index: '—', result: 'open' });
    } else {
      fields.push({ name, draft: draftValue, index: indexValue, result: match ? 'match' : 'differ' });
    }
  };
  check('Year', entry.year, record.year, entry.year === record.year);
  check('Pages', entry.pages, record.pages,
    samePages(entry.pages, record.pages));
  if (entry.titleGuess && record.title) {
    check('Title', entry.titleGuess, record.title,
      normalise(record.title).includes(normalise(entry.titleGuess).slice(0, 40))
      || normalise(entry.titleGuess).includes(normalise(record.title).slice(0, 40)));
  }
  const differs = fields.filter((f) => f.result === 'differ');
  const open = fields.filter((f) => f.result === 'open');
  // A year disagreement alone is "partially verified" (publisher date
  // vs front matter), shown with both values, never auto-filled.
  if (differs.length === 1 && differs[0].name === 'Year' && record.titleMatched) {
    return { state: 'partially-verified', fields };
  }
  if (differs.length) return { state: 'mismatch', fields };
  if (open.length && !fields.some((f) => f.result === 'match')) {
    return { state: 'partially-verified', fields };
  }
  return { state: 'verified', fields };
}

const people = (list) => (list || []).slice(0, 30).map((a) => ({ given: a.given || '', family: a.family || a.name || '' })).filter((a) => a.family);

/** Version of the checking method; checks made by an older one are run again in the background. */
export const VERIFIER_VERSION = 3;

let wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** Tests make the waits instant. */
export function setVerifierWait(fn) { wait = fn; }

class NoAnswer extends Error {}

/**
 * GET JSON with a time limit and up to three tries: a busy or slow service
 * (429, 5xx, timeout, dropped connection) is asked again after a pause.
 * Returns null for 404. Throws NoAnswer when it never answered.
 */
async function getJson(url, { tries = 3, timeout = 15000 } = {}) {
  let last = '';
  for (let k = 0; k < tries; k += 1) {
    if (k) await wait(Math.min(1000 * 3 ** (k - 1), 9000));
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
    try {
      const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
      last = `HTTP ${res.status}`;
      if (res.status === 429 || res.status >= 500) {
        const after = Number(res.headers?.get?.('retry-after'));
        if (after > 0 && after <= 10) await wait(after * 1000);
        continue;
      }
      throw new NoAnswer(last);
    } catch (e) {
      if (e instanceof NoAnswer) throw e;
      last = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network');
    } finally { if (timer) clearTimeout(timer); }
  }
  throw new NoAnswer(last);
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'are', 'was', 'were', 'its', 'into', 'among', 'between', 'their', 'this', 'that', 'than', 'not', 'but', 'has', 'have', 'who', 'all']);
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

/** The title as well as plain text allows: the part after the authors, before the journal. */
export function titleGuess(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').replace(/^\s*\[?\d{1,3}[\].)]\s*/, '').replace(/\bAvailable\b.*$/i, '').replace(/https?:\/\/\S+/g, '').trim();
  const bits = text.split(/\.\s+(?=[A-Z0-9"“(])/).map((b) => b.trim()).filter(Boolean);
  const looksLikeAuthors = (b) => !/\b(19|20)\d{2}\b/.test(b) && (/,/.test(b) || /\bet al\b/i.test(b) || /^[A-Z][A-Za-z'’-]+\s+[A-Z]{1,3}$/.test(b) || /(organi[sz]ation|ministry|unicef|who\b|world health)/i.test(b));
  const t = bits.length > 1 && looksLikeAuthors(bits[0]) ? bits[1] : bits[0] || text;
  return t.replace(/[.?!]+$/, '').slice(0, 250);
}

/** How well a found title fits this reference (0 to 1), both ways round. */
export function titleFit(found, raw, guess = titleGuess(raw)) {
  const f = words(found);
  const g = words(guess);
  if (f.length < 2 || !g.length) return 0;
  const inRaw = new Set(words(raw));
  const fSet = new Set(f);
  const a = f.filter((w) => inRaw.has(w)).length / f.length;
  const b = g.filter((w) => fSet.has(w)).length / g.length;
  return Math.min(a, b);
}
const fits = (found, entry) => titleFit(found, entry.raw) >= 0.75;

function fromCrossref(work, doi) {
  return {
    doi: (work.DOI || doi || '').toLowerCase(),
    authors: people(work.author),
    issue: work.issue || '',
    title: (work.title || [])[0] || '',
    year: work.issued?.['date-parts']?.[0]?.[0] || null,
    journal: (work['container-title'] || [])[0] || '',
    issns: (work.ISSN || []).slice(0, 4),
    volume: work.volume || '',
    pages: work.page || '',
    type: work.type || '',
  };
}

async function crossrefByDoi(doi) {
  const data = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=easy-research@example.com`);
  if (!data?.message) return null;
  return { ...fromCrossref(data.message, doi), titleMatched: true, index: 'Crossref' };
}

async function crossrefSearch(entry) {
  const data = await getJson(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(entry.raw.slice(0, 300))}&rows=3&mailto=easy-research@example.com`);
  const items = data?.message?.items || [];
  const best = items.find((w) => fits((w.title || [])[0], entry)) || items[0];
  if (!best || ((best.score || 0) < 40 && !fits((best.title || [])[0], entry))) return null;
  return { ...fromCrossref(best), titleMatched: fits((best.title || [])[0], entry), index: 'Crossref' };
}

function fromEuropePmc(hit) {
  const list = hit.authorList?.author || [];
  return {
    title: String(hit.title || '').replace(/\.$/, ''),
    authors: list.map((a) => ({ family: a.lastName || a.collectiveName || '', given: a.initials || '' })).filter((a) => a.family).slice(0, 30),
    year: Number(hit.pubYear) || null,
    journal: hit.journalInfo?.journal?.isoabbreviation || hit.journalInfo?.journal?.title || hit.bookOrReportDetails?.publisher || '',
    volume: hit.journalInfo?.volume || '',
    issue: hit.journalInfo?.issue || '',
    pages: hit.pageInfo || '',
    doi: (hit.doi || '').toLowerCase(),
    pmid: hit.pmid || '',
  };
}

/** Europe PMC holds all of PubMed, plus PMC, books and reports. */
async function europePmc(entry) {
  const t = titleGuess(entry.raw);
  const queries = [];
  if (entry.doi) queries.push(`DOI:"${entry.doi}"`);
  if (words(t).length >= 2) queries.push(`TITLE:"${t.replace(/"/g, '')}"`, words(t).slice(0, 12).join(' '));
  for (const q of queries) {
    const data = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=5`);
    const hits = data?.resultList?.result || [];
    const hit = hits.find((h) => (entry.doi && (h.doi || '').toLowerCase() === entry.doi) || fits(h.title, entry));
    if (hit) return { ...fromEuropePmc(hit), titleMatched: true, index: 'PubMed' };
  }
  return null;
}

/** OpenAlex covers journals, books, reports and theses. */
async function openAlex(entry) {
  const t = titleGuess(entry.raw);
  if (words(t).length < 2) return null;
  const data = await getJson(`https://api.openalex.org/works?search=${encodeURIComponent(t)}&per-page=5&select=title,publication_year,type,authorships,doi,biblio,primary_location`);
  const hit = (data?.results || []).find((w) => fits(w.title, entry));
  return hit ? fromOpenAlex(hit) : null;
}

function fromOpenAlex(hit) {
  const b = hit.biblio || {};
  return {
    title: hit.title || '',
    authors: (hit.authorships || []).map((x) => {
      const name = String(x.author?.display_name || '').trim();
      const parts = name.split(/\s+/);
      return { family: parts.pop() || '', given: parts.map((p) => p[0]).join('') };
    }).filter((a) => a.family).slice(0, 30),
    year: hit.publication_year || null,
    journal: hit.primary_location?.source?.display_name || '',
    issns: (hit.primary_location?.source?.issn || []).slice(0, 4),
    volume: b.volume || '',
    issue: b.issue || '',
    pages: b.first_page ? `${b.first_page}${b.last_page ? `-${b.last_page}` : ''}` : '',
    doi: String(hit.doi || '').replace(/^https?:\/\/doi\.org\//i, '').toLowerCase(),
    type: hit.type || '',
    titleMatched: true,
    index: 'OpenAlex',
  };
}

/** Google Books, for books, manuals and reports. */
async function googleBooks(entry) {
  const t = titleGuess(entry.raw);
  if (words(t).length < 2) return null;
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${t}`)}&maxResults=5&printType=all`, { tries: 2 });
  const hit = (data?.items || []).map((i) => i.volumeInfo || {})
    .find((v) => fits(v.title, entry) || fits(`${v.title || ''} ${v.subtitle || ''}`, entry));
  if (!hit) return null;
  return {
    title: [hit.title, hit.subtitle].filter(Boolean).join(': '),
    authors: (hit.authors || []).map((n) => { const p = String(n).split(/\s+/); return { family: p.pop() || '', given: p.map((x) => x[0]).join('') }; }).filter((a) => a.family),
    year: Number(String(hit.publishedDate || '').slice(0, 4)) || null,
    journal: hit.publisher || '',
    volume: '', issue: '', pages: '', doi: '', type: 'book',
    titleMatched: true,
    index: 'Google Books',
  };
}

/** The web address written in the reference, if any. */
export function linkIn(raw) {
  const m = String(raw || '').match(/https?:\/\/[^\s<>"']+/i) || String(raw || '').match(/\bwww\.[^\s<>"']+/i);
  if (!m) return '';
  const url = m[0].replace(/[.,;)\]]+$/, '');
  return /^https?:/i.test(url) ? url : `http://${url}`;
}

/**
 * Does the reference's own link still lead to a document? In the phone app
 * the link is opened directly; in a browser, which may not open other sites,
 * the web archive is asked whether it holds a working copy.
 */
async function checkLink(url) {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (cap?.isNativePlatform?.()) {
    try {
      const { CapacitorHttp } = await import('@capacitor/core');
      for (const address of [...new Set([url.replace(/^http:/i, 'https:'), url])]) {
        for (const method of ['HEAD', 'GET']) {
          try {
            const res = await CapacitorHttp.request({ url: address, method, headers: method === 'GET' ? { Range: 'bytes=0-2047' } : {}, connectTimeout: 15000, readTimeout: 15000 });
            if (res.status >= 200 && res.status < 300) return { ok: true, how: 'opened' };
          } catch { /* try the next way */ }
        }
      }
    } catch { /* fall back to the archive */ }
  }
  const data = await getJson(`https://archive.org/wayback/available?url=${encodeURIComponent(url.replace(/^https?:\/\//i, ''))}`, { tries: 2 });
  const snap = data?.archived_snapshots?.closest;
  if (snap?.available && String(snap.status) === '200') {
    const ts = String(snap.timestamp || '');
    return { ok: true, how: 'archived', year: Number(ts.slice(0, 4)) || null };
  }
  return { ok: false };
}

/** The indexes that decide whether a paper exists. Google Books and a link only add to them. */
const DECIDING = ['Crossref', 'PubMed', 'OpenAlex'];
const notSettled = (r) => r.state === 'no-index-record' || (r.state !== 'verified' && r.state !== 'could-not-check' && !r.record?.titleMatched);

/**
 * Verify one parsed reference. "Not found" is said only after a second look a moment later,
 * and only when every deciding index answered in one of the two: a busy index used to read as
 * "not found", and the next check by hand then found the paper (Dr Qusay, 25 Dec 2026).
 */
export async function verifyReference(entry) {
  const one = await verifyOnce(entry);
  if (!notSettled(one)) return one;
  await wait(2500);
  const two = await verifyOnce(entry);
  if (!notSettled(two)) return two;
  const answered = new Set([...(one.searched || []), ...(two.searched || [])]);
  const last = two.state === 'could-not-check' ? one : two;
  const quiet = DECIDING.filter((n) => !answered.has(n));
  // A record that settled nothing is kept, so its details can still be read.
  return quiet.length ? { ...last, state: 'could-not-check', fields: [], unanswered: quiet, error: 'no answer' } : { ...last, searched: [...answered], unanswered: [] };
}

/**
 * Published papers that look like this reference, best first: for one that was not found, or
 * whose nearest record is another paper. Each is a full record, so it can take the reference's place.
 */
export async function similarReferences(entry, max = 3) {
  const t = titleGuess(entry.raw);
  const w = words(t);
  if (w.length < 2) return [];
  const q = encodeURIComponent(w.slice(0, 10).join(' '));
  const got = await Promise.allSettled([
    getJson(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(t.slice(0, 250))}&rows=6&mailto=easy-research@example.com`, { tries: 2 })
      .then((d) => (d?.message?.items || []).map((x) => ({ ...fromCrossref(x), index: 'Crossref' }))),
    getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q}&format=json&resultType=core&pageSize=6`, { tries: 2 })
      .then((d) => (d?.resultList?.result || []).map((x) => ({ ...fromEuropePmc(x), index: 'PubMed' }))),
    getJson(`https://api.openalex.org/works?search=${q}&per-page=6&select=title,publication_year,type,authorships,doi,biblio,primary_location`, { tries: 2 })
      .then((d) => (d?.results || []).map(fromOpenAlex)),
  ]);
  if (got.every((g) => g.status === 'rejected')) throw new Error('No search service answered. Try again in a moment.');
  const year = entry.year || null;
  const seen = new Set();
  return got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []))
    .map((r) => ({ ...r, fit: titleFit(r.title, entry.raw, t) + (year && r.year === year ? 0.1 : 0) }))
    .filter((r) => r.title && r.fit >= 0.34)
    .sort((a, b) => b.fit - a.fit)
    .filter((r) => { const k = normalise(r.title).slice(0, 80); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, max)
    .map((r) => ({ ...r, titleMatched: true }));
}

/**
 * One look at the indexes. Never throws: failure is a state.
 * Crossref first; when it has nothing, did not answer, or its details
 * differ, PubMed (Europe PMC), OpenAlex and Google Books are asked too,
 * and for a website or report its own link is tried.
 */
async function verifyOnce(entry) {
  const checkedAt = new Date().toISOString();
  const searched = [];
  const unanswered = [];
  const ask = async (name, fn) => {
    try { const r = await fn(); searched.push(name); return r; } catch { unanswered.push(name); return undefined; }
  };
  const judge = (record) => compareReference({ ...entry, titleGuess: record.titleMatched ? record.title : '' }, record);
  const done = (record, verdict, extra = {}) => ({
    ...entry, ...verdict, record, checkedAt, index: record?.index || '', searched, ...(unanswered.length ? { unanswered } : {}), v: VERIFIER_VERSION, ...extra,
  });

  const cross = await ask('Crossref', () => (entry.doi ? crossrefByDoi(entry.doi) : crossrefSearch(entry)));
  let first = null;
  if (cross) {
    const verdict = judge(cross);
    if (verdict.state === 'verified') return done(cross, verdict);
    first = { record: cross, verdict };
  }

  // Ask the other indexes, one at a time, until one of them matches the list's details.
  let best = first;
  for (const [name, fn] of [['PubMed', europePmc], ['OpenAlex', openAlex], ['Google Books', googleBooks]]) {
    const rec = await ask(name, () => fn(entry));
    if (!rec) continue;
    const verdict = judge(rec);
    if (verdict.state === 'verified') {
      const note = first?.record?.titleMatched ? `${first.record.index} gives different details, but ${name} matches yours.` : '';
      return done(rec, verdict, note ? { note } : {});
    }
    if (first?.record?.titleMatched && rec.titleMatched && first.verdict.state === verdict.state) {
      // A second index gives the same details as the first: the difference is real.
      return done(first.record, first.verdict, { confirmedBy: name });
    }
    if (!best || (!best.record.titleMatched && rec.titleMatched)) best = { record: rec, verdict };
  }
  if (best?.record?.titleMatched) return done(best.record, best.verdict);

  // A report, manual or website: its own link.
  const url = linkIn(entry.raw);
  if (url) {
    const link = await ask('its link', () => checkLink(url));
    if (link?.ok) {
      return done(null, { state: 'verified', fields: [] }, {
        source: link.how === 'opened' ? 'link' : 'archive', link: url, archivedYear: link.year || null,
      });
    }
  }
  if (best) return done(best.record, best.verdict);
  if (!searched.some((name) => name !== 'its link')) {
    return { ...entry, state: 'could-not-check', fields: [], checkedAt, index: '', searched, unanswered, v: VERIFIER_VERSION, error: 'no answer' };
  }
  return { ...entry, state: 'no-index-record', fields: [], checkedAt, index: '', searched, unanswered, v: VERIFIER_VERSION };
}

export async function verifyReferenceList(text, onProgress) {
  const entries = parseReferenceList(text);
  const results = [];
  for (const entry of entries) {
    results.push(await verifyReference(entry));
    onProgress?.(results.length, entries.length);
  }
  const counts = {};
  for (const result of results) counts[result.state] = (counts[result.state] || 0) + 1;
  return { results, counts };
}

/** F2: deterministic citation-to-list audit. No model, offline. */
/** Numbers inside one citation group's brackets: "1, 3-5" gives 1, 3, 4, 5. */
export function groupNumbers(inner) {
  const out = [];
  for (const part of String(inner).split(',')) {
    const range = part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range && Number(range[2]) - Number(range[1]) < 30) {
      for (let n = Number(range[1]); n <= Number(range[2]); n += 1) out.push(n);
    } else if (/^\d+$/.test(part.trim())) {
      out.push(Number(part.trim()));
    }
  }
  return out;
}

/** Is the bracket at this place a count, like "n = (70)" or "(70)%", and not a citation? */
export const isCount = (text, at, len) => /[=<>]\s*$|\bn\s*$/i.test(text.slice(Math.max(0, at - 6), at))
  || /^\s?%/.test(text.slice(at + len, at + len + 2));

export const BRACKET_CITE = /\[([\d,\s\-–]+)\]/g;
export const PAREN_CITE = /\(([\d,\s\-–]{1,20})\)/g;

const slug = (s) => String(s || '').toLowerCase().replace(/^\s*\[?\d+[\].)]?\s*/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80);
/** The name under which one citation problem is remembered as left: the entry's own words, since its number may change. */
export const citeKey = (f, raw = '') => `cite:${f.kind}:${f.kind === 'listed-not-cited' && raw ? slug(raw) : slug(f.detail)}`;

const NOT_A_NAME = /^(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Spring|Summer|Autumn|Winter|Table|Figure|Fig|Since|From|Until|Before|After|During|In|By|Year|Years|Accessed|Updated|Version|WHO|UNICEF|MOH|FMOH|Ministry)$/;
/** The sources a text names by author and year: [{ author, year }]. A long list of authors counts like a short one. */
export function authorYearIn(text) {
  return [...String(text || '').matchAll(/\(([A-Z][A-Za-z'-]+)(?:\s+et al\.?|(?:,|\s+(?:and|&))\s+(?:[A-Z&]|and\b)[^()]{0,200}?)?,?\s+((?:19|20)\d{2})[a-z]?\)/g)]
    .map((m) => ({ author: m[1], year: Number(m[2]) })).filter((x) => !NOT_A_NAME.test(x.author));
}

/**
 * Citation numbers in the order they appear: [1], [1,2], [1-3], and (1) or (1,2)
 * when the text does not use square brackets. paren says which form was read.
 */
export function citedNumbers(draft, maxListed = 0) {
  const collect = (pattern) => {
    const out = [];
    for (const match of String(draft).matchAll(pattern)) {
      if (isCount(draft, match.index, match[0].length)) continue;
      out.push(...groupNumbers(match[1]));
    }
    return out;
  };
  let order = collect(BRACKET_CITE);
  let paren = false;
  if (order.length < 3) {
    const more = collect(PAREN_CITE).filter((n) => n >= 1 && (!maxListed || n <= maxListed));
    if (more.length >= 3) { order = [...order, ...more]; paren = true; }
  }
  return { order, numeric: order.length > 0, paren };
}

export function citationAudit(draft, referenceText) {
  const entries = parseReferenceList(referenceText);
  const listedNumbers = entries.map((e) => e.number);
  const findings = [];

  const maxListed = listedNumbers.length ? Math.max(...listedNumbers) : 0;
  const { order: citedOrder, numeric } = citedNumbers(draft, maxListed);
  const citedSet = new Set(citedOrder);
  const listedSet = new Set(listedNumbers);

  if (numeric) {
    for (const n of citedSet) {
      if (!listedSet.has(n)) findings.push({ kind: 'cited-not-listed', n, detail: `Citation [${n}] has no reference-list entry` });
    }
    for (const n of listedSet) {
      if (!citedSet.has(n)) findings.push({ kind: 'listed-not-cited', n, detail: `Reference ${n} is never cited in the text` });
    }
  }
  const seen = new Set();
  for (const n of listedNumbers) {
    if (seen.has(n)) findings.push({ kind: 'duplicate-number', n, detail: `Reference number ${n} appears more than once in the list` });
    seen.add(n);
  }
  if (listedNumbers.length) {
    for (let n = Math.min(...listedNumbers); n <= Math.max(...listedNumbers); n += 1) {
      if (!listedSet.has(n)) findings.push({ kind: 'gap', n, detail: `Reference number ${n} is missing from the list sequence` });
    }
  }
  const firstAppearance = [];
  for (const n of citedOrder) {
    if (!firstAppearance.includes(n)) firstAppearance.push(n);
  }
  const sortedFirst = [...firstAppearance].sort((a, b) => a - b);
  if (numeric && JSON.stringify(firstAppearance) !== JSON.stringify(sortedFirst)) {
    findings.push({
      kind: 'order',
      detail: `Numbering does not follow first appearance (first cited in order: ${firstAppearance.join(', ')})`,
    });
  }

  // Author-year citations: (Smith, 2020), (Smith et al., 2020), (Smith, Jones & Lee, 2020)
  const authorYear = authorYearIn(draft);
  for (const citation of authorYear) {
    const found = entries.filter((e) => e.raw.toLowerCase().includes(citation.author.toLowerCase()) && e.year === citation.year);
    // An entry cited by its author's name is cited, though its number is not used.
    for (const e of found) { const at = findings.findIndex((f) => f.kind === 'listed-not-cited' && f.n === e.number); if (at >= 0) findings.splice(at, 1); }
    if (!found.length) {
      findings.push({
        kind: 'cited-not-listed',
        detail: `Citation (${citation.author}, ${citation.year}) has no matching reference-list entry`,
      });
    }
  }
  if (!numeric && !authorYear.length && entries.length) {
    findings.push({ kind: 'none-found', detail: 'No in-text citations were recognised. If you used superscript numbers, they may have been lost when the PDF was read; upload the Word file to check them.' });
  }

  return {
    citationGroups: citedOrder.length + authorYear.length,
    entries: entries.length,
    findings,
  };
}
