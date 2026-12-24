// Spots library records whose details look broken (QA 2026-12-15): a title
// that is only a word or a placeholder, an author that is a fragment like
// "Am", or a year field holding page text like "2012, pp. 6-". Such records
// are marked "details under review" and left out of drafts and citations
// until the person fixes them, so a broken record never reaches a reference
// list. Nothing is deleted or rewritten here.

const PLACEHOLDER = /^(website|web ?page|home ?page|home|untitled|no title|title|pdf|document|article|file|download|full text|abstract|null|undefined|n\/?a|-+)$/i;

export function recordIssues(paper = {}) {
  const issues = [];
  const title = String(paper.title || '').trim();
  const words = title.split(/\s+/).filter(Boolean);
  if (!title) issues.push('noTitle');
  else if (PLACEHOLDER.test(title)) issues.push('placeholderTitle');
  else if (title.length < 12 || words.length < 3) issues.push('shortTitle');

  const authors = paper.authors || [];
  if (authors.some((a) => {
    const family = String(a?.family || '').trim();
    const given = String(a?.given || '').trim();
    const whole = `${given} ${family}`.trim();
    const letters = family.replace(/[^\p{L}]/gu, '').length;
    // "Li" or "Wu" with a given name is a real name; "Am" alone is a fragment.
    return whole && (letters < 2 || (letters <= 2 && !given) || /\d/.test(whole));
  })) issues.push('fragmentAuthor');

  if (paper.year !== null && paper.year !== undefined && paper.year !== '') {
    const text = String(paper.year).trim();
    const next = new Date().getFullYear() + 1;
    if (!/^\d{4}$/.test(text) || Number(text) < 1800 || Number(text) > next) issues.push('badYear');
  }
  return issues;
}

export function needsReview(paper) {
  return recordIssues(paper).length > 0;
}

const ISSUE_TEXT = {
  noTitle: ['No title', 'بلا عنوان'],
  placeholderTitle: ['The title is a placeholder', 'العنوان ليس عنوانًا حقيقيًا'],
  shortTitle: ['The title looks cut short', 'العنوان يبدو مقطوعًا'],
  fragmentAuthor: ['An author name looks broken', 'اسم أحد المؤلفين يبدو ناقصًا'],
  badYear: ['The year field holds other text', 'خانة السنة فيها نص آخر'],
};

export function issueText(code, arabic = false) {
  const pair = ISSUE_TEXT[code];
  return pair ? pair[arabic ? 1 : 0] : code;
}

/** Tags without "#", spaces at the ends, or repeats that differ only in case. */
export function cleanTags(tags = []) {
  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    const tag = String(raw || '').trim().replace(/^#+/, '').trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

const normTitle = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const normDoi = (d) => String(d || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').trim();

/**
 * Finds records that are the same paper saved twice in the same folder: same
 * DOI, or the same title and year. The same paper in two projects is one copy
 * for each project, not a duplicate (live 1.0.56 counted 197 "duplicates" in a
 * project of 99 papers, and merging them emptied the other projects' folders).
 * Returns groups of two or more, each with the record to keep first (the one
 * with the most details). Nothing is changed.
 */
export function duplicateGroups(list = []) {
  const groups = new Map();
  const keyOf = new Map();
  for (const p of list) {
    if (!p) continue;
    const folder = `${p.projectId || ''}::`;
    const doi = normDoi(p.doi);
    const title = normTitle(p.title);
    const keys = [doi && `${folder}doi:${doi}`, title.length >= 12 && `${folder}t:${title}|${p.year || ''}`].filter(Boolean);
    let key = keys.map((k) => keyOf.get(k)).find(Boolean);
    if (!key) key = keys[0] || `${folder}id:${p.id}`;
    for (const k of keys) keyOf.set(k, key);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const richness = (p) => (p.abstract ? 4 : 0) + (p.doi ? 2 : 0) + (p.journal ? 1 : 0) + (p.note ? 1 : 0) + (p.authors || []).length / 100;
  return [...groups.values()].filter((g) => g.length > 1)
    .map((g) => [...g].sort((a, b) => richness(b) - richness(a)));
}

/** What makes two records the same work: the DOI, or the same title and year. */
export function sameWorkKeys(p = {}) {
  const doi = normDoi(p.doi);
  const title = normTitle(p.title);
  return [doi && `doi:${doi}`, title.length >= 12 && `t:${title}|${p.year || ''}`].filter(Boolean);
}

/**
 * The different papers in a list, whatever folder each copy is in: same DOI, or the
 * same title and year, is one paper. The same paper saved in three folders is three
 * copies and one paper, so "All" never adds the folders together (v1.0.59 report:
 * All showed 336 for folders of 69, 99, 69 and 99). Returns the first copy of each.
 */
export function uniqueWorks(list = []) {
  const out = [];
  const seen = new Map();
  for (const p of list) {
    if (!p) continue;
    const doi = normDoi(p.doi);
    const title = normTitle(p.title);
    const keys = [doi && `doi:${doi}`, title.length >= 12 && `t:${title}|${p.year || ''}`].filter(Boolean);
    if (keys.some((k) => seen.has(k))) { for (const k of keys) seen.set(k, true); continue; }
    for (const k of keys) seen.set(k, true);
    out.push(p);
  }
  return out;
}

/** Joins each duplicate group into its first record, keeping every tag and note. */
export function mergeDuplicates(list = []) {
  const groups = duplicateGroups(list);
  if (!groups.length) return { list, merged: 0 };
  const drop = new Set();
  const replace = new Map();
  for (const [keep, ...rest] of groups) {
    const notes = [keep.note, ...rest.map((r) => r.note)].filter(Boolean);
    replace.set(keep.id, {
      ...keep,
      tags: cleanTags([...(keep.tags || []), ...rest.flatMap((r) => r.tags || [])]),
      note: [...new Set(notes)].join('\n\n') || keep.note,
      projectId: keep.projectId || rest.find((r) => r.projectId)?.projectId || null,
    });
    for (const r of rest) drop.add(r.id);
  }
  return {
    list: list.filter((p) => !drop.has(p.id)).map((p) => replace.get(p.id) || p),
    merged: drop.size,
  };
}
