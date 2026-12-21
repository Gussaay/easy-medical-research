// Which vectors a search may use, decided by what the library document says.
//
// Two models have written vectors into these collections, both at 768 dimensions, so
// Firestore accepts either one without a word and a mixed index does not error: it
// returns the wrong passage with a confident score. The library document is therefore
// the authority - it names the collection, the vector field and the model - and this
// module turns that into what a search may do.
//
// A model is only servable when its floor has been measured on this corpus. A floor is
// a property of a model, not of the app: gemini-embedding-001 at 0.74 keeps 8 of 13
// known targets, and embeddinggemma-300m's similarities sit about 0.10 lower across the
// board, so 0.74 against Gemma vectors would hide almost everything. A model with no
// measured floor is not served by the vector step at all; the search falls back to the
// keyword lane and says so, which is a worse answer than a good vector search and a
// better one than a confident wrong one.

/** Models whose floor has been measured on the English papers question set, and the embedder each needs. */
export const KNOWN = {
  'gemini-embedding-001': { dims: 768, floor: 0.74, embedder: 'gemini' },
  // 0.60 is a NOISE GATE, not a measured relevance boundary. It is the highest
  // threshold at which, over all 100 questions of the owner's set on 2026-12-21, no
  // in-scope question returned nothing and no off-corpus question returned anything
  // (sweep run 50741151635). The margin is thin: the highest off-corpus score was 0.590,
  // so 0.60 sits 0.01 above it. Relevance is the condition and age checks' job, not this
  // number's. Re-derive it when the corpus grows; do not inherit it.
  // ENGLISH ONLY: all 100 questions in that set were English, so 0.60 is the floor for
  // English questions and nothing else. No Arabic question entered the number, and
  // Gemma's Arabic similarities are unmeasured, so they may sit tighter or looser than
  // its English ones. An Arabic question is not served by this floor by default: sweep
  // an Arabic set the same way and give it its own threshold.
  'embeddinggemma-300m': { dims: 768, floor: 0.60, embedder: 'gemma' },
};

/** What a library with no pointer at all means: the v1 corpus, as it has always run. */
export const DEFAULT_MODE = { collection: 'passages', embedField: 'embedding', embedModel: 'gemini-embedding-001' };

const clean = (v) => String(v ?? '').trim();

/**
 * Resolve the fields of a `libraries/{id}` document into a mode.
 * Pure, so it can be tested without Firestore.
 */
export function resolveMode(fields = {}) {
  const collection = clean(fields.collection) || DEFAULT_MODE.collection;
  const embedField = clean(fields.embedField) || DEFAULT_MODE.embedField;
  const embedModel = clean(fields.embedModel) || DEFAULT_MODE.embedModel;
  const known = KNOWN[embedModel] || null;
  return {
    collection,
    embedField,
    embedModel,
    floor: known ? known.floor : null,
    embedder: known ? known.embedder : null,
    servable: Boolean(known),
    why: known ? '' : `no measured floor for ${embedModel}`,
  };
}
