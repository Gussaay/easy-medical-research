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
  // gemini-embedding-001 (floor 0.74) is retired, 21 Dec 2026 (owner): the search runs on
  // local Gemma only, needs no API key, and the old `embedding` field is being removed
  // from passages. A pointer that still names Gemini resolves to "no measured floor" and
  // the keyword lane answers, rather than searching a field that is being deleted.
  // Two floors for one model, because one number cannot serve two languages honestly.
  //
  // floor 0.60: the English noise gate, measured 2026-12-21 on the owner's own 100
  // English questions (sweep run 50741151635). The highest threshold at which no
  // in-scope question returned nothing and no off-corpus question returned anything.
  // Thin margin: the loudest off-corpus English question scored 0.590, so 0.60 sits
  // 0.01 above it.
  //
  // floorAr 0.55: the Arabic noise gate, measured the same way on the owner's own 100
  // Arabic questions (sweep run 50753905056, 2026-12-21): 40 in-scope, 23 off-corpus
  // declared before measuring. At 0.60 five of those 40 real clinical questions returned
  // nothing (best scores 0.559, 0.591, 0.594, 0.596, 0.599); at 0.55 all 40 return
  // something and still none of the 23 off-corpus questions does. The loudest off-corpus
  // Arabic question scored 0.522, so 0.55 sits 0.033 above it - a wider margin than the
  // English one, which is why 0.55 is not a loosening.
  //
  // Neither number is a relevance judgement, and neither should be "fixed" to chase the
  // adjacent-topic questions: 12 of the Arabic out-of-scope questions that are child
  // health outside this library return passages at 0.55, the loudest being iron dosing
  // for anaemia at 0.668. The library genuinely holds adjacent nutrition content, so
  // those are the relevance and answer layers' problem, not the gate's. The fabricated-
  // study traps are likewise excluded from both negative sets for the same reason: a
  // floor cannot judge a question that sounds on-topic, and the honesty check owns them.
  //
  // Which floor applies is decided by the script of the question, not by a setting: an
  // Arabic question is not served honestly by the English number. Re-derive both when
  // the corpus grows; do not inherit either.
  'embeddinggemma-300m': { dims: 768, floor: 0.60, floorAr: 0.55, embedder: 'gemma', field: 'embeddingGemma' },
};

/**
 * What a library with no pointer at all means: the merged library on local Gemma
 * (owner, 21 Dec 2026). It used to be the Gemini field, which is being removed, so no
 * path may fall back to it.
 */
export const DEFAULT_MODE = { collection: 'passages', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' };

const clean = (v) => String(v ?? '').trim();

/**
 * Resolve the fields of a `libraries/{id}` document into a mode.
 * Pure, so it can be tested without Firestore.
 */
export function resolveMode(fields = {}) {
  const collection = clean(fields.collection) || DEFAULT_MODE.collection;
  const embedField = clean(fields.embedField) || DEFAULT_MODE.embedField;
  const embedModel = clean(fields.embedModel) || DEFAULT_MODE.embedModel;
  // The field must be the one this model writes: a pointer that names the retired
  // Gemini field (with or without a model) would have a Gemma question searched against
  // Gemini vectors, which Firestore accepts and answers with confident nonsense.
  const model = KNOWN[embedModel] || null;
  const known = model && (!model.field || model.field === embedField) ? model : null;
  return {
    collection,
    embedField,
    embedModel,
    floor: known ? known.floor : null,
    floorAr: known && typeof known.floorAr === 'number' ? known.floorAr : null,
    embedder: known ? known.embedder : null,
    servable: Boolean(known),
    why: known ? '' : model ? `field ${embedField} does not hold ${embedModel} vectors` : `no measured floor for ${embedModel}`,
  };
}

/**
 * Arabic script in the question. Detection is the presence of an Arabic letter, which is
 * unambiguous for this purpose: a question written in Arabic cannot be served by a floor
 * measured on English questions, and a Latin question cannot be served by the Arabic one.
 * Mixed questions follow the script they are written in, which is what the reader is
 * reading.
 */
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export const isArabic = (text) => ARABIC_SCRIPT.test(String(text || ''));

/**
 * The floor this question is judged by: the Arabic one when the question is written in
 * Arabic and the model has one, otherwise the model's own floor. Null when the model has
 * no measured floor at all, which is the same condition as not being served.
 */
export function floorFor(mode, question) {
  if (!mode || !mode.servable || typeof mode.floor !== 'number') return null;
  return isArabic(question) && typeof mode.floorAr === 'number' ? mode.floorAr : mode.floor;
}
