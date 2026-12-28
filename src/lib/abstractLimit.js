// One abstract limit for the whole app: the limit of the journal the paper is being
// prepared for, or 300 words when no journal is chosen or it states none. The checklist
// line, the "Shorten it" buttons and the review all name this same number (24 Dec 2026:
// a 300-word limit stood beside a button that shortened to 250).
import { getStore } from './store.js';
import { allProfiles, articleTypeOf, valueOf } from './journalProfiles.js';
import { copiesFor } from './submissionCopies.js';

export const GENERAL_LIMIT = 300;

/** { limit, journal } from the project's copies, the author's typed rules and the profiles. Pure. */
export function abstractLimitFrom({ copies = [], rules = null, profiles = [], own = {}, guide = null } = {}) {
  for (const copy of copies) {
    const profile = profiles.find((p) => p.id === copy.journalId);
    const limit = Number(valueOf(articleTypeOf(profile, copy.articleType)?.abstractWords)) || Number(own?.[copy.journalId]) || 0;
    // The newest copy is the journal chosen now: when it states no limit, 300 applies.
    return limit ? { limit, journal: profile?.short || profile?.name || copy.journalId } : { limit: GENERAL_LIMIT, journal: '' };
  }
  // A thesis follows its own faculty's guideline, when one was uploaded.
  if (Number(guide?.abstractWords) > 0) return { limit: Number(guide.abstractWords), journal: '' };
  const typed = Number(rules?.abstractWords) || 0;
  if (typed > 0) return { limit: typed, journal: String(rules?.journal || '').trim() };
  return { limit: GENERAL_LIMIT, journal: '' };
}

/** The limit for one project, from what is saved on the device. */
export function abstractLimit(projectId) {
  return abstractLimitFrom({
    copies: projectId ? copiesFor(projectId) : [],
    rules: getStore('targetJournalRules', null),
    profiles: allProfiles(getStore('journalProfiles', []) || []),
    own: getStore('journalAbstractLimits', {}) || {},
    guide: (getStore('projects', []) || []).find((p) => p.id === projectId)?.guides?.thesis,
  });
}
