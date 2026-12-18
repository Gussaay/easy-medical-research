// After the call: every number in the model's output must be one the rules found.
//
// A prompt that says "do not change the numbers" is a request. This is the check
// that makes it true (owner, 19 Dec 2026). The model's whole answer is rejected
// if it contains a number that is not in the extracted set, and the call is made
// again; after the last attempt the answer is refused rather than shown.
//
// The comparison is on the number itself, not on how it was written: "1,200",
// "1200" and "1200.0" are one value, and a percentage matches its own number.

/** Every numeric token in a text, normalised so 1,200 and 1200.0 compare equal. */
export function numbersIn(text) {
  const out = new Set();
  const re = /\d[\d,]*(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const raw = m[0].replace(/,/g, '');
    const n = Number(raw);
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

/** Which numbers in the output are not in the allowed set. */
export function offendingNumbers(output, allowed) {
  const allow = allowed instanceof Set ? allowed : new Set([...allowed || []].map((v) => String(Number(v))));
  const bad = [];
  for (const n of numbersIn(output)) if (!allow.has(n)) bad.push(n);
  return bad;
}

/** ok, or the numbers that have no source. */
export function checkNumbers(output, allowed) {
  const offending = offendingNumbers(output, allowed);
  return { ok: offending.length === 0, offending };
}

/**
 * Run a call and enforce the numbers on its answer. `call(attempt, why)` returns
 * the text; a rejected answer is retried with the offending numbers named, and
 * after the last attempt this throws instead of returning a changed number.
 */
export async function enforcedCall({ call, allowed, attempts = 2 }) {
  let lastBad = [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const why = attempt ? `Your last version had numbers that are not in the study: ${lastBad.join(', ')}. Use only these numbers.` : '';
    const text = await call(attempt, why);
    const verdict = checkNumbers(text, allowed);
    if (verdict.ok) return { text, attempts: attempt + 1 };
    lastBad = verdict.offending;
  }
  const err = new Error(`The AI's version had numbers that are not in the study (${lastBad.join(', ')}), so it was not used.`);
  err.code = 'numbers-not-in-source';
  err.offending = lastBad;
  throw err;
}

/**
 * The set the output is checked against: every number in the source text, plus
 * the study numbers the rules extracted (which may be written differently there,
 * such as a range that reads as two values). Nothing outside this set may appear
 * in a model's answer, so a number can never be invented and none can move.
 */
export function allowedFrom(sourceText, extracted = []) {
  const allowed = numbersIn(sourceText);
  for (const n of extracted || []) {
    const value = typeof n === 'object' ? n.value : n;
    if (Number.isFinite(Number(value))) allowed.add(String(Number(value)));
  }
  return allowed;
}
