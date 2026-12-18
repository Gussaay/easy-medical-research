// The study's numbers, read by rules from the text, each one carrying the
// sentence it came from and where that sentence sits in the source.
//
// The owner's rule (19 Dec 2026): a model may write around these numbers, never
// over them. So they are extracted here, handed to the model as fixed values, and
// checked against its output afterwards (numberGuard.js). The offset is kept, not
// just the sentence, so the screen can jump to and highlight the exact place.
//
// Six kinds: the sample size, ages, p-values, confidence intervals, proportions
// and a duration. Everything else stays in the text and is protected by the
// quotation and number guards instead.
const KINDS = [
  ['ci', /\b(\d{2})\s*%\s*(?:CI|confidence interval)\s*[:=]?\s*\(?\s*(-?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(-?\d+(?:\.\d+)?)/gi],
  ['pValue', /\bp\s*([<>=])\s*(\.?\d+(?:\.\d+)?)/gi],
  ['sampleSize', /\bn\s*=\s*(\d[\d,]*)/gi],
  ['sampleSize', /\b(\d[\d,]*)\s+(?:patients|infants|children|participants|subjects|adults|women|men|cases|newborns|neonates)\b/gi],
  ['age', /\b(?:mean\s+)?age[sd]?\s*(?:of|was|were)?\s*(\d+(?:\.\d+)?)(?:\s*(?:to|–|—|-)\s*(\d+(?:\.\d+)?))?\s*(years?|months?|weeks?)/gi],
  ['proportion', /\b(\d+(?:\.\d+)?)\s*%/g],
  ['proportion', /\b(\d+)\s*\/\s*(\d+)\b/g],
  ['duration', /\b(\d+(?:\.\d+)?)\s*(?:weeks?|months?|days?|hours?)\b/gi],
];

/** Sentences with their offsets, so a number can name the sentence that holds it. */
export function sentencesWithOffsets(text) {
  const src = String(text || '');
  const out = [];
  const re = /[^.!?\n]+[.!?]*\s*/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const raw = m[0];
    if (!raw.trim()) continue;
    out.push({ text: raw.trim(), offset: m.index, end: m.index + raw.length });
  }
  return out;
}

const sentenceAt = (sentences, index) => sentences.find((s) => index >= s.offset && index < s.end) || sentences[sentences.length - 1] || null;

const asNumber = (raw) => {
  const cleaned = String(raw || '').replace(/,/g, '').replace(/^\./, '0.').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

/**
 * Every study number in the text: { kind, raw, value, sentence, sentenceOffset, offset }.
 * A number found by two patterns is kept once, by the first kind that matched.
 */
export function extractStudyNumbers(text) {
  const src = String(text || '');
  const sentences = sentencesWithOffsets(src);
  const found = new Map();
  // One number, one kind: a later pattern may not re-read a span an earlier one
  // already claimed ("6 months" inside "aged 3 to 6 months" is part of the age,
  // not a separate duration).
  const taken = [];
  const overlaps = (a, b) => taken.some(([s, e]) => a < e && b > s);
  for (const [kind, re] of KINDS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      const raw = m[0].trim();
      const offset = m.index;
      const end = m.index + m[0].length;
      if (overlaps(offset, end)) continue;
      taken.push([offset, end]);
      if (found.has(`${offset}:${raw}`)) continue;
      const sentence = sentenceAt(sentences, offset);
      found.set(`${offset}:${raw}`, {
        kind,
        raw,
        value: asNumber(m[2] !== undefined && kind === 'ci' ? m[2] : m[1]),
        sentence: sentence ? sentence.text : raw,
        sentenceOffset: sentence ? sentence.offset : offset,
        offset,
      });
      if (m.index === re.lastIndex) re.lastIndex += 1;
    }
  }
  return [...found.values()].sort((a, b) => a.offset - b.offset);
}

/** The same numbers, ready to hand to a model as fixed values it may not change. */
export const studyNumberList = (text) => extractStudyNumbers(text).map((n) => `${n.kind}: ${n.raw}`);
