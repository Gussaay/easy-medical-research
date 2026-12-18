// The two ways a narrowed search comes back with nothing, and why they are not
// the same thing.
//
// A refused query is loud: Firestore rejects it (a missing composite index, say)
// and the caller can fall back and say so. An EMPTY result is quiet, and it is the
// worse of the two: a passage that lacks the filtered field is excluded by the
// where clause with no error at all, so the screen shows an empty list that looks
// like "the library has nothing" when in fact the search never looked.
//
// So: filter, and if that returns nothing, search everything once before giving
// up. The result says which of the three happened, so the screen can tell the
// reader "no passage answers this" apart from "the narrowed search found nothing
// and the full search found nothing either".
export const SEARCHED = {
  FILTERED: 'filtered',                 // the narrowed search answered
  REFUSED: 'unfiltered-after-refusal',  // the narrowed search was rejected, the full one ran
  EMPTY: 'unfiltered-after-empty',      // the narrowed search returned nothing, the full one ran
  NOTHING: 'nothing-anywhere',          // both ran, both empty: the corpus has no passage for this
};

/**
 * Run the narrowed search; if it is refused or returns nothing, run the full one.
 * `filtered` and `unfiltered` are thunks returning an array of already-mapped
 * documents. `log(why, error)` is told which path was taken.
 */
export async function searchWithFallback({ filtered, unfiltered, log = () => {}, topic = null }) {
  let searched = SEARCHED.FILTERED;
  let docs;
  try {
    docs = (await filtered()) || [];
  } catch (e) {
    log('refused', e);
    searched = SEARCHED.REFUSED;
    docs = (await unfiltered()) || [];
  }
  if (!docs.length && searched === SEARCHED.FILTERED) {
    log('empty', null);
    searched = SEARCHED.EMPTY;
    docs = (await unfiltered()) || [];
  }
  if (!docs.length) searched = SEARCHED.NOTHING;
  return { docs, searched, topic: topic || null };
}

/** What the screen should say when a search found nothing, given how it searched. */
export function emptyReason(searched) {
  if (searched === SEARCHED.NOTHING) return 'the library has no passage for this question';
  if (searched === SEARCHED.EMPTY) return 'the narrowed search found nothing and the full search found nothing either';
  return 'no passage was close enough to this question';
}
