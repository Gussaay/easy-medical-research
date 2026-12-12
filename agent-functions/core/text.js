// Words for keyword search, shared by the library build, the Cloud Function
// and the test-set runner. No imports, so the app's own tests run it too.

const STOP = new Set(`a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your also may might per vs versus et al among within without however therefore thus use used using based study studies children child patients patient`.split(/\s+/));

/** Arabic letters folded so spelling variants meet: alef forms, ta marbuta, ya, diacritics, tatweel. */
export function foldArabic(s) {
  return String(s || '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[آأإٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

/** A light English stemmer: enough to meet plurals and common endings, never cut short words. */
export function stem(w) {
  if (w.length <= 4 || /\d/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ness')) return w.slice(0, -4);
  if (w.endsWith('ing') && w.length > 6) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 5 && !w.endsWith('eed')) return w.slice(0, -2);
  if (w.endsWith('es') && /(ch|sh|x|ss|z)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** Raw lower-case word list, Latin and Arabic, numbers kept (decimals too). */
export function words(s) {
  const t = foldArabic(String(s || '').normalize('NFKC').toLowerCase())
    .replace(/(\d),(\d{3})/g, '$1$2');
  return t.match(/[a-z0-9]+(?:\.[0-9]+)?|[ء-ي]+/g) || [];
}

/** Search terms: stop words dropped, stemmed. */
export function terms(s) {
  const out = [];
  for (const w of words(s)) {
    if (STOP.has(w)) continue;
    if (w.length === 1 && !/\d/.test(w)) continue;
    out.push(/[a-z]/.test(w) ? stem(w) : w);
  }
  return out;
}

const COMMON_ACRONYMS = new Set(['WHO', 'USA', 'UK', 'CI', 'OR', 'RR', 'HR', 'AND', 'NOT', 'THE', 'DNA', 'RNA', 'PCR']);

/**
 * Terms that must not be blurred: doses, thresholds, percentages and acronyms.
 * Each comes back in the folded form used to look for it in a passage (see norm).
 */
export function hardTerms(question) {
  const q = String(question || '').normalize('NFKC');
  const found = new Set();
  const dose = /(\d+(?:\.\d+)?)\s*(?:to|-|–)?\s*(\d+(?:\.\d+)?)?\s*(mg\s*\/\s*kg(?:\s*\/\s*(?:day|dose))?|mcg|µg|mg|ml|g\/dl|mmol\/l|%|per cent|percent|breaths?\s*(?:per|\/)\s*min(?:ute)?|\/min)/gi;
  for (const m of q.matchAll(dose)) {
    const unit = m[3].toLowerCase().replace(/\s+/g, '').replace('percent', '%').replace('percent', '%').replace('per cent', '%');
    found.add(norm(`${m[1]} ${unit}`));
    if (m[2]) found.add(norm(`${m[2]} ${unit}`));
  }
  for (const m of q.matchAll(/\b([A-Z][A-Za-z]*[A-Z][A-Za-z0-9-]*|[A-Z]{2,}[0-9]*)\b/g)) {
    const a = m[1];
    if (COMMON_ACRONYMS.has(a.toUpperCase()) || a.length < 2) continue;
    if (!/[A-Z].*[A-Z]|\d/.test(a)) continue;
    found.add(norm(a));
  }
  return [...found];
}

/** Folded text for exact look-ups: lower case, one space, no space around slashes. */
export function norm(s) {
  return String(s || '').normalize('NFKC').toLowerCase()
    .replace(/[‐-―]/g, '-')
    .replace(/\s*\/\s*/g, '/')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/(\d)\s+(mg|ml|mcg|µg|g)\b/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Does a passage carry this hard term? Numbers must stand alone, not inside a bigger number. */
export function hasTerm(text, term) {
  const t = norm(text);
  const n = norm(term);
  const i = t.indexOf(n);
  if (i < 0) {
    // "40 mg/kg" also matches "40mg/kg"
    const tight = n.replace(/(\d) /g, '$1');
    if (tight !== n && t.replace(/(\d) (mg|ml|mcg|µg|g)\b/g, '$1$2').includes(tight)) return true;
    return false;
  }
  const before = t[i - 1] || ' ';
  const after = t[i + n.length] || ' ';
  return !/[a-z0-9.]/.test(before) && !/[a-z0-9]/.test(after);
}
