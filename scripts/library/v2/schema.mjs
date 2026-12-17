// The frozen passage schema (v2), and the exact derivation of every field that
// is not already stored.
//
// One pass writes these fields once. Anything that cannot be derived from what
// the library already holds is not in here: `retracted` and `preprint` stay
// absent until a status pass says otherwise, because a written `false` would be
// a claim nobody checked.
import { evidenceType } from './rank.mjs';
import { journalFieldsFor } from './journals.mjs';
import { servableFor } from '../../../agent-functions/core/licence.js';
import { IMNCI_TITLE, QUERIES } from '../topic.mjs';

export const SCHEMA_VERSION = 'passage-v2';

/** The issuing body's own jurisdiction. Five bodies, written once, never inferred per entry. */
export const JURISDICTION = {
  WHO: 'global',
  'WHO and UNICEF': 'global',
  'US Centers for Disease Control and Prevention (CDC)': 'United States',
  'US Department of Health and Human Services (NIH), Panel on Opportunistic Infections in Children': 'United States',
  'British Thoracic Society': 'United Kingdom',
};

export function jurisdictionFor(owner) {
  return JURISDICTION[String(owner || '').trim()] || null;
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * The citation string. Authors when they were fetched, otherwise title first.
 * A register entry is cited by its issuing body and document, never by a journal.
 */
export function citationOf(paper = {}, authors = '') {
  const year = paper.year ? String(paper.year) : 'n.d.';
  const id = paper.doi ? `doi:${paper.doi}` : paper.pmid ? `PMID:${paper.pmid}` : (paper.url || '');
  if (paper.register) return clean([paper.owner || paper.journal || '', paper.title, year, id || paper.url || ''].filter(Boolean).join('. ')).slice(0, 400);
  const who = clean(authors).replace(/\.+$/, '');
  return clean([who ? `${who}.` : '', paper.title, paper.journal, year, id].filter(Boolean).join('. ')).replace(/\.\./g, '.').slice(0, 400);
}

/** Every topic a paper belongs to: its queries' topics, the IMNCI title rule, else its stored topic. */
export function topicsOf(paper = {}, queryTopic = new Map(QUERIES.map(([q, , t]) => [q, t]))) {
  const set = new Set();
  for (const q of paper.queries || []) { const t = queryTopic.get(q); if (t) set.add(t); }
  if (IMNCI_TITLE.test(paper.title || '')) set.add('imnci');
  if (!set.size && paper.topic) set.add(paper.topic);
  if (paper.register && paper.topic) set.add(paper.topic);
  return [...set].sort();
}

/** How the record was reviewed, from what is stored: no preprint markers exist in this corpus. */
export function peerReviewOf(paper = {}) {
  if (paper.register) return 'unknown'; // a programme summary, not an article
  if (paper.pmid && paper.journal) return 'published';
  if (paper.journal) return 'published'; // journal-titled, PMC only, no PMID
  return 'unknown';
}

/**
 * The status fields, written only when the status pass actually looked at this
 * paper. `retracted: false` therefore means "checked and not flagged", never
 * "we did not look": the absence of the whole group is what means unchecked, and
 * statusCheckedAt says when.
 */
export function statusFields(status) {
  if (!status) return {};
  return {
    retracted: Boolean(status.retracted),
    retractionNotice: status.noticeId || null,
    expressionOfConcern: Boolean(status.expressionOfConcern),
    preprint: Boolean(status.preprint),
    statusCheckedAt: status.checkedAt || null,
    statusSource: status.sourceOfVerdict || 'europepmc-record',
  };
}

/** The fields one pass writes onto a passage. Nothing is guessed; anything unknown is null. */
export function passageFields(paper = {}, passage = {}, { mode = 'all', hasVector = true, authors = '', status = null, journal = null } = {}) {
  const body = paper.register ? (paper.owner || null) : null;
  const position = Number(String(passage.id || '').match(/#(\d+)$/)?.[1]) || null;
  return {
    servable: servableFor(passage.licence || paper.licence || 'unknown', mode),
    topics: topicsOf(paper),
    year: Number(paper.year) || null,
    evidenceType: evidenceType(paper.pubTypes || [], paper.title || ''),
    sourceClass: paper.sourceClass || null,
    effectiveDate: paper.effectiveDate || null,
    register: Boolean(paper.register),
    lang: 'en',
    position,
    approxTokens: passage.words ? Math.round(passage.words * 1.33) : null,
    hasVector: Boolean(hasVector),
    journal: paper.register ? null : (paper.journal || null),
    citation: citationOf(paper, authors),
    body,
    jurisdiction: jurisdictionFor(paper.owner),
    guidelineYear: body ? (Number(paper.year) || null) : null,
    ...statusFields(status),
    ...(journal || {}),
  };
}

/** The same fields on the paper document, plus the ones only a paper can carry. */
export function paperFields(paper = {}, { mode = 'all', authors = '', status = null, journal = null } = {}) {
  const body = paper.register ? (paper.owner || null) : null;
  return {
    servable: servableFor(paper.licence || 'unknown', mode),
    topics: topicsOf(paper),
    evidenceType: evidenceType(paper.pubTypes || [], paper.title || ''),
    peerReview: peerReviewOf(paper),
    lang: 'en',
    authors: authors || null,
    citation: citationOf(paper, authors),
    body,
    jurisdiction: jurisdictionFor(paper.owner),
    guidelineYear: body ? (Number(paper.year) || null) : null,
    ...statusFields(status),
    ...(journal || {}),
  };
}

/** The field list, for the report and for the backfill's update masks. */
/** Every journal field, so the field list and the update masks are complete. */
export const JOURNAL_FIELDS = Object.keys(journalFieldsFor({}));
export const PASSAGE_FIELDS = [...Object.keys(passageFields({ id: 'x', licence: 'cc-by' }, { id: 'x#1', words: 1 })), ...JOURNAL_FIELDS];
export const PAPER_FIELDS = [...Object.keys(paperFields({ id: 'x', licence: 'cc-by' })), ...JOURNAL_FIELDS];
