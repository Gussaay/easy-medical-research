// The journal fields: what the source says about the journal a paper sits in.
//
// Two sources, both named on every value:
//   - Europe PMC's own record for the paper (ISSN, open-access flag, PMID),
//     which is the same record the author pass already reads.
//   - The SCImago SJR list, matched on ISSN only, never on title.
//
// The quartile written here is the SJR best quartile from SCImago. It is not a
// Clarivate/JCR impact-factor quartile and is never labelled as one: they are
// different measures. A journal with no ISSN match stays empty and says
// "unverified", because a rank invented from a title is the thing this avoids.
export const SCIMAGO_CSV = 'https://www.scimagojr.com/journalrank.php?out=xls';
/** A copy of the same file, for networks the official host refuses. Verified on read. */
export const SCIMAGO_MIRROR = 'https://research.ukzn.ac.za/wp-content/uploads/2026/05/Scimagojr-SJR-Best-Quartile-2025.csv';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
export const normIssn = (s) => String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();

/** Split one semicolon-separated, double-quoted CSV row. */
export function splitRow(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ';') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map(clean);
}

/** The list year the file itself states, from its "Total Docs. (2025)" column. */
export function listYearOf(header = []) {
  const hit = header.map((h) => String(h).match(/\((\d{4})\)/)).find(Boolean);
  return hit ? Number(hit[1]) : null;
}

/** ISSN -> SCImago row. Every ISSN a journal carries is a key. */
export function parseScimago(csv) {
  const lines = String(csv || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { byIssn: new Map(), listYear: null, rows: 0 };
  const head = splitRow(lines[0]);
  const col = (name) => head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const ix = {
    issn: col('Issn'), title: col('Title'), publisher: col('Publisher'), oa: col('Open Access'),
    sjr: col('SJR'), quartile: col('SJR Best Quartile'), h: col('H index'), categories: col('Categories'), areas: col('Areas'),
  };
  const byIssn = new Map();
  for (const line of lines.slice(1)) {
    const r = splitRow(line);
    if (r.length < head.length - 2) continue;
    const rec = {
      title: clean(r[ix.title]),
      publisher: clean(r[ix.publisher]) || null,
      openAccess: /^yes$/i.test(clean(r[ix.oa])) ? true : (/^no$/i.test(clean(r[ix.oa])) ? false : null),
      sjr: num(r[ix.sjr]),
      quartile: /^Q[1-4]$/i.test(clean(r[ix.quartile])) ? clean(r[ix.quartile]).toUpperCase() : null,
      hIndex: Number(String(r[ix.h]).replace(/[^0-9]/g, '')) || null,
      categories: splitList(r[ix.categories]),
      areas: splitList(r[ix.areas]),
    };
    for (const one of String(r[ix.issn] || '').split(/[,\s]+/)) {
      const k = normIssn(one);
      if (k) byIssn.set(k, rec);
    }
  }
  return { byIssn, listYear: listYearOf(head), rows: lines.length - 1 };
}

const num = (s) => {
  const v = Number(String(s || '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};
const splitList = (s) => String(s || '').split(';').map((x) => clean(x.replace(/\(Q[1-4]\)/i, ''))).filter(Boolean);

/**
 * What kind of journal this is, from the categories the source states.
 * Paediatric first, then public health, then general medicine, else specialty.
 */
export function journalTypeOf(categories = [], areas = []) {
  const all = [...categories, ...areas].join(' | ');
  if (/pediatric|paediatr|perinatology|child health|neonat/i.test(all)) return 'paediatric';
  if (/public health|epidemiology|health policy|tropical medicine|global health|infectious diseases/i.test(all)) return 'public health';
  if (/medicine \(miscellaneous\)|general medicine|internal medicine/i.test(all)) return 'general medicine';
  return all ? 'specialty' : null;
}

/**
 * The journal fields for one paper. `issns` is what Europe PMC stated for the
 * journal; `pmid` only proves the paper is in PubMed. Nothing is filled in that
 * a source did not state.
 */
export function journalFieldsFor({ issns = [], pmid = null } = {}, scimago, { fetchedAt = null, via = null } = {}) {
  const byIssn = scimago?.byIssn || new Map();
  const listYear = scimago?.listYear || null;
  const stated = issns.map((i) => String(i || '').trim()).filter(Boolean);
  const matched = stated.map((raw) => ({ raw, key: normIssn(raw) })).find((x) => x.key && byIssn.get(x.key)) || null;
  const rec = matched ? byIssn.get(matched.key) : null;
  // Never a local path in a stored value: a copy is named by its URL, and a
  // copy handed in as a file is named as such.
  const from = via && via !== SCIMAGO_CSV ? (/^https?:/.test(via) ? ` (copy retrieved from ${via})` : ' (copy supplied as a file of the same list)') : '';
  const where = `${SCIMAGO_CSV}${from}`;
  const source = rec
    ? `SCImago SJR ${listYear || ''} (SJR best quartile, not a JCR impact factor); ${where}; fetched ${fetchedAt || ''}`.replace(/\s+/g, ' ').trim()
    : `unverified: no ISSN match in SCImago SJR ${listYear || ''}; ${where}; fetched ${fetchedAt || ''}`.replace(/\s+/g, ' ').trim();
  const indexedIn = [];
  if (pmid) indexedIn.push('PubMed');
  if (rec) indexedIn.push('Scopus'); // the SCImago list is built from Scopus
  return {
    // The join key, stored so the rank can be re-checked when the list is
    // replaced: the ISSN that matched, and every ISSN the record states.
    journalIssn: matched ? matched.raw : null,
    journalIssns: stated.length ? stated : null,
    journalType: rec ? journalTypeOf(rec.categories, rec.areas) : null,
    isOpenAccess: rec ? rec.openAccess : null,
    indexedIn: indexedIn.length ? indexedIn : null,
    publisher: rec?.publisher || null,
    journalQuartile: rec?.quartile || null,
    journalQuartileSource: source,
    journalSjr: rec?.sjr ?? null,
    journalHIndex: rec?.hIndex ?? null,
    journalCategories: rec?.categories?.length ? rec.categories : null,
  };
}
