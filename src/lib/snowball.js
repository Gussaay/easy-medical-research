// Citation snowballing: from one paper, walk what it cites and what cites it.
//
// No AI anywhere in this file. Every number is metadata from OpenAlex or Europe PMC, so
// the module works on a free key and with every AI switched off (parent brief, 19 Dec 2026).
//
// Two rules that come from the method itself, not from taste:
// - Backward is biased toward agreement: it shows only what the authors chose to cite, so
//   the literature that disagreed is never on that list. The panel says so next to the list.
// - A recent paper has almost no forward citations, and an empty list reads as "nothing
//   cites this", which is false. When it is thin because of age, the panel says that and
//   offers the author's later work instead, which is what a person would do by hand.
// Sources disagree (OpenAlex said 83 for one paper, Europe PMC 35), so every row and every
// count keeps its own source and nothing is blended into one number.

export const DIRECTIONS = {
    backward: { en: 'Backward citations', ar: 'المراجع (Backward citations)' },
    forward: { en: 'Forward citations', ar: 'الاستشهادات (Forward citations)' },
    later: { en: "Author's later work", ar: 'أعمال المؤلف اللاحقة (Author’s later work)' },
};

export const BACKWARD_BIAS = {
    en: 'Backward citations show only what these authors chose to cite, so work that disagreed with them is not on this list.',
    ar: 'المراجع تُظهر فقط ما اختار المؤلفون الاستشهاد به، فالأعمال التي خالفتهم ليست في هذه القائمة.',
};

const OA = 'https://api.openalex.org';
const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
const SELECT = 'id,doi,title,publication_year,cited_by_count,primary_location,authorships,type';

/** A DOI as both services write it: bare, lower case, no resolver prefix. */
export function bareDoi(value = '') {
    return String(value || '')
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
        .replace(/^doi:\s*/i, '')
        .toLowerCase();
}

/** One OpenAlex work as a row the panel can show. Its count is OpenAlex's own. */
export function rowFromOpenAlex(work, { direction = 'forward' } = {}) {
    if (!work) return null;
    const venue = work.primary_location?.source?.display_name || '';
    return {
        doi: bareDoi(work.doi || ''),
        openAlexId: String(work.id || '').replace(`${OA}/works/`, ''),
        title: String(work.title || '').trim(),
        year: Number(work.publication_year) || null,
        journal: venue,
        citedBy: Number.isFinite(work.cited_by_count) ? work.cited_by_count : null,
        source: 'OpenAlex',
        direction,
    };
}

/** One Europe PMC citation or reference as a row. Its count is Europe PMC's own. */
export function rowFromEuropePmc(row, { direction = 'forward' } = {}) {
    if (!row) return null;
    return {
        doi: bareDoi(row.doi || ''),
        pmid: String(row.id || row.pmid || ''),
        // Europe PMC reference records sometimes carry the title only in the book or report
        // details; a row with no title at all is dropped rather than added to a library blank.
        title: String(row.title || row.bookOrReportDetails?.title || '').trim(),
        year: Number(row.pubYear) || null,
        journal: String(row.journalAbbreviation || row.journalTitle || '').trim(),
        citedBy: Number.isFinite(Number(row.citedByCount)) ? Number(row.citedByCount) : null,
        source: 'Europe PMC',
        direction,
    };
}

/** Most cited first, then newest first; rows without a count go last. Pure, so it is tested. */
export function rankRows(rows = []) {
    return [...rows].sort((a, b) => {
        const ca = Number.isFinite(a.citedBy) ? a.citedBy : -1;
        const cb = Number.isFinite(b.citedBy) ? b.citedBy : -1;
        if (cb !== ca) return cb - ca;
        return (Number(b.year) || 0) - (Number(a.year) || 0);
    });
}

/**
 * Why a forward list is empty or short. A recent paper is not uncited, it is new: within
 * two years the citations have not been written yet. Pure, so it is tested.
 */
export function forwardVerdict({ seedYear, forwardCount = 0, nowYear = new Date().getFullYear() } = {}) {
    const age = Number.isFinite(seedYear) ? nowYear - seedYear : null;
    if (forwardCount > 0) {
        if (forwardCount >= 5) return { thin: false, reason: 'plenty' };
        return { thin: true, reason: age !== null && age <= 3 ? 'recent' : 'few' };
    }
    if (age !== null && age <= 3) {
        return { thin: true, reason: 'recent', note: 'No paper cites this one yet because it is recent, not because it is unimportant.' };
    }
    if (age === null) return { thin: true, reason: 'unknown' };
    return { thin: true, reason: 'none', note: 'No citing paper was returned by either source for this paper.' };
}

/** Rows already in the library, matched on DOI first and title second. Pure. */
export function markInLibrary(rows = [], library = []) {
    const dois = new Set(library.map((p) => bareDoi(p.doi)).filter(Boolean));
    const titles = new Set(library.map((p) => String(p.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean));
    return rows.map((row) => {
        const t = String(row.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        return { ...row, inLibrary: Boolean((row.doi && dois.has(row.doi)) || (t && titles.has(t))) };
    });
}

/** Which rows this walk has already shown, so a second hop does not repeat them. Pure. */
export function withoutSeen(rows = [], seen = new Set()) {
    return rows.filter((row) => {
        const key = row.doi || row.openAlexId || row.pmid || row.title;
        return key && !seen.has(key);
    });
}

/**
 * One request, retried once on a rate limit or a server wobble. OpenAlex answers 429 for a
 * shared address often enough that a single try would quietly leave a list half built
 * (live, 19 Dec 2026: the backward list came back from Europe PMC alone with no sign why).
 */
/**
 * OpenAlex gives a named contact a larger allowance than an anonymous one, and a shared
 * browser address hits 429 quickly without it (live, 19 Dec 2026). The address is the
 * signed-in person's own, sent only to OpenAlex, only for this.
 */
function polite(mailto = '') {
    const email = String(mailto || '').trim();
    return email && /^[^@\s]+@[^@\s]+$/.test(email) ? `&mailto=${encodeURIComponent(email)}` : '';
}

async function getJson(url, fetchImpl, { tries = 2, pauseMs = 1200 } = {}) {
    let last = null;
    for (let i = 0; i < tries; i += 1) {
        const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
        if (res.ok) return res.json();
        last = res.status;
        if (!(res.status === 429 || res.status >= 500) || i === tries - 1) break;
        await new Promise((r) => setTimeout(r, pauseMs));
    }
    const err = new Error(`The source returned ${last}.`);
    err.status = last;
    throw err;
}

/** The seed itself: what the two services know about the paper being snowballed. */
export async function snowballSeed(doi, { fetchImpl = fetch, mailto = '' } = {}) {
    const id = bareDoi(doi);
    if (!id) throw new Error('A DOI is needed to start from a paper.');
    const work = await getJson(`${OA}/works/doi:${id}?select=${SELECT},referenced_works${polite(mailto)}`, fetchImpl);
    const authors = (work.authorships || []).map((a) => a.author?.id).filter(Boolean);
    return {
        doi: bareDoi(work.doi || id),
        openAlexId: String(work.id || '').replace(`${OA}/works/`, ''),
        title: work.title || '',
        year: Number(work.publication_year) || null,
        citedBy: Number.isFinite(work.cited_by_count) ? work.cited_by_count : null,
        authors,
        referencedWorks: (work.referenced_works || []).map((u) => String(u).replace(`${OA}/works/`, '')).filter(Boolean),
    };
}

/**
 * One hop from a seed: both directions from both sources, each row carrying the source
 * that returned it. A source that fails leaves its own rows empty and says so; it never
 * stops the other one.
 */
export async function snowballHop(seed, { fetchImpl = fetch, perPage = 50, mailto = '' } = {}) {
    const out = { backward: [], forward: [], later: [], sources: {} };

    // OpenAlex: the primary source, already wired for the reference checks. Each direction
    // is asked on its own, so one rate limit cannot take the other two down with it.
    out.sources.openalex = { ok: true, backward: 0, forward: 0, later: 0 };
    const failOpenAlex = (e) => {
        out.sources.openalex = { ...out.sources.openalex, ok: false, why: String(e.message || e), status: Number(e.status) || 0 };
    };
    const ids = seed.referencedWorks.slice(0, perPage);
    if (ids.length) {
        try {
            const data = await getJson(`${OA}/works?filter=openalex:${ids.join('|')}&per-page=${perPage}&select=${SELECT}${polite(mailto)}`, fetchImpl);
            out.backward.push(...(data.results || []).map((w) => rowFromOpenAlex(w, { direction: 'backward' })).filter(Boolean));
            out.sources.openalex.backward = out.backward.length;
        } catch (e) { failOpenAlex(e); }
    }
    try {
        const citing = await getJson(`${OA}/works?filter=cites:${seed.openAlexId}&per-page=${perPage}&sort=cited_by_count:desc&select=${SELECT}${polite(mailto)}`, fetchImpl);
        out.forward.push(...(citing.results || []).map((w) => rowFromOpenAlex(w, { direction: 'forward' })).filter(Boolean));
        out.sources.openalex.forward = (citing.results || []).length;
        // Each source keeps its own total, so a capped list can say "top 50 of 83" rather
        // than looking like the whole of what cites this paper.
        out.totals = { ...(out.totals || {}), openalexForward: Number(citing.meta?.count) || out.forward.length };
    } catch (e) { failOpenAlex(e); }
    if (seed.authors?.length && seed.year) {
        try {
            const authorIds = seed.authors.slice(0, 3).map((a) => String(a).replace(`${OA}/authors/`, ''));
            const later = await getJson(
                `${OA}/works?filter=author.id:${authorIds.join('|')},from_publication_date:${seed.year}-01-01&per-page=25&sort=publication_date:desc&select=${SELECT}${polite(mailto)}`,
                fetchImpl,
            );
            out.later.push(...(later.results || [])
                .filter((w) => String(w.id || '').replace(`${OA}/works/`, '') !== seed.openAlexId)
                .map((w) => rowFromOpenAlex(w, { direction: 'later' }))
                .filter(Boolean));
            out.sources.openalex.later = out.later.length;
        } catch (e) { failOpenAlex(e); }
    }

    // Europe PMC: the second opinion, by PMID, with its own counts and its own lists.
    try {
        const search = await getJson(`${EPMC}/search?query=DOI:%22${encodeURIComponent(seed.doi)}%22&format=json&resultType=lite`, fetchImpl);
        const hit = (search.resultList?.result || [])[0];
        if (hit?.pmid) {
            const [cites, refs] = await Promise.all([
                getJson(`${EPMC}/MED/${hit.pmid}/citations?format=json&pageSize=${perPage}`, fetchImpl),
                getJson(`${EPMC}/MED/${hit.pmid}/references?format=json&pageSize=${perPage}`, fetchImpl),
            ]);
            out.forward.push(...(cites.citationList?.citation || []).map((r) => rowFromEuropePmc(r, { direction: 'forward' })).filter(Boolean));
            out.backward.push(...(refs.referenceList?.reference || []).map((r) => rowFromEuropePmc(r, { direction: 'backward' })).filter(Boolean));
            out.sources.europepmc = { ok: true, pmid: hit.pmid, citedBy: Number(hit.citedByCount) || 0, forward: (cites.citationList?.citation || []).length };
            out.totals = { ...(out.totals || {}), europepmcForward: Number(cites.hitCount) || (cites.citationList?.citation || []).length };
        } else {
            out.sources.europepmc = { ok: true, pmid: null, note: 'Europe PMC has no record for this DOI.' };
        }
    } catch (e) {
        out.sources.europepmc = { ok: false, why: String(e.message || e), status: Number(e.status) || 0 };
    }

    // The same paper can arrive from both sources: keep both rows so each source's count
    // stays visible, but mark the pair so the panel can show it as one paper, two counts.
    const byDoi = new Map();
    for (const row of [...out.backward, ...out.forward, ...out.later]) {
        if (!row.doi) continue;
        byDoi.set(row.doi, (byDoi.get(row.doi) || 0) + 1);
    }
    const withPairs = (rows) => rows.map((row) => ({ ...row, alsoIn: row.doi && byDoi.get(row.doi) > 1 ? byDoi.get(row.doi) : 0 }));
    const titled = (rows) => rows.filter((row) => row.title);
    out.backward = rankRows(withPairs(titled(out.backward)));
    out.forward = rankRows(withPairs(titled(out.forward)));
    out.later = rankRows(withPairs(titled(out.later)));
    out.forwardVerdict = forwardVerdict({ seedYear: seed.year, forwardCount: out.forward.length });
    return out;
}
