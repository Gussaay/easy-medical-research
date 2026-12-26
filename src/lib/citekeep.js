// What a suggestion may do to the citations of a sentence: nothing. Citing, and the order of the
// numbers, is the work of the references and the sources pages (phone test, 26 Dec 2026: "also for
// citation, which is the job of the other section"). A suggestion was also written while the numbers
// were others, so it always takes the numbers the sentence carries now. Pure.
const GROUP = /\[\s*\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\s*\]/g;
// "[citation needed]", "(add reference)": a note to the author, never words of a paper.
const NEEDED = /\s*[[(](?:please\s+)?(?:add|insert|provide|needs?)?\s*(?:a\s+)?(?:citations?|references?|sources?|cite)(?:\s+(?:is\s+)?(?:needed|required|here|missing))?[\])]/gi;
// "(Block, Krebs & Neglect, 2005)" and "(Block et al., 2005)": a source named by its authors and year.
const NAMED = /\((?=[^()]*\b(?:19|20)\d{2}[a-z]?\b)(?=[^()]*[A-Z][a-z'’-]+)(?![^()]*\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Table|Figure)\b)[^()]{4,220}\)/g;
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export const citeGroups = (s) => String(s || '').match(GROUP) || [];
/** The sources a text names by author and year, in brackets. */
export const namedCites = (s) => String(s || '').match(NAMED) || [];
/** The words with every citation number left out, so a sentence is the same one after the numbers change. */
export const withoutNumbers = (s) => flat(String(s || '').replace(GROUP, '[]'));

/**
 * The suggested words with the citations the sentence has now, or null when nothing else is
 * changed by them, or when they would lose a source the author cites.
 */
export function keepCitations(now, after) {
  let text = String(after ?? '').replace(NEEDED, '');
  const have = citeGroups(now);
  let got = citeGroups(text);
  if (got.length > have.length) {
    // Numbers the author never wrote there.
    const left = [...have];
    text = text.replace(/\s*\[\s*\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\s*\]/g, (m) => { const k = left.indexOf(m.trim()); if (k < 0) return have.length ? m : ''; left.splice(k, 1); return m; });
    got = citeGroups(text);
  }
  if (got.length !== have.length) return null;
  // A source named by its authors keeps the author's own wording: shortened to "et al." it no longer finds its entry.
  const names = namedCites(now);
  if (namedCites(text).length !== names.length) return null;
  let k = 0;
  text = text.replace(NAMED, () => { k += 1; return names[k - 1]; });
  let i = 0;
  text = text.replace(GROUP, () => { i += 1; return have[i - 1]; });
  return flat(text) === flat(now) ? null : text;
}

/** Whether a suggestion only asks for a citation, or only names a reporting guideline the paper does not. */
export function notWriting(item) {
  const words = String(item?.kind === 'add' ? item.text : item?.replace || '');
  const before = String(item?.find || '');
  const why = String(item?.why || '');
  if ((item?.ifTrue || []).some((id) => /^guideline-/.test(id))) return true;
  const guide = /\b(?:STROBE|CONSORT|PRISMA|STARD|SPIRIT|COREQ|SRQR|TRIPOD|MOOSE|CARE (?:guideline|checklist))\b/;
  if (guide.test(words) && !guide.test(before)) return true;
  if (/\bcitation (?:placeholder|needed)|\b(?:add|insert|needs?|missing) (?:a |the )?(?:citation|reference|source)s?\b/i.test(why) && (item?.kind === 'add' || keepCitations(before, words) === null)) return true;
  return false;
}

/** Some words as a text has them now, when only their citation numbers have changed since; '' when they are gone. text: with single spaces. */
export function asItStands(text, words) {
  const w = flat(words);
  if (!w) return '';
  if (text.includes(w)) return w;
  if (!citeGroups(w).length) return '';
  const re = withoutNumbers(w).split('[]').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\[[\\d\\s,–-]*\\]');
  return (text.match(new RegExp(re)) || [''])[0];
}
