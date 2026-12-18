// The numbers in a study, taken from the text by rules.
//
// extractStudy asks a model to fill fields like "sample size" and "age". Most
// of those values are already written in the text, and a model that retypes
// them can retype them wrong. Rules find them, with the sentence they came
// from, and the model is only asked for the fields rules could not settle.

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;

const PATTERNS = {
  sampleSize: [
    new RegExp(String.raw`\b(?:n\s*=\s*|a total of |total of |included |enrolled |recruited )(${NUM})\b`, 'i'),
    new RegExp(String.raw`\b(${NUM})\s+(?:children|infants|patients|participants|subjects|neonates|mothers|women|men|adults|cases)\b`, 'i'),
  ],
  age: [
    new RegExp(String.raw`\b(?:mean|median|average)\s+age\s+(?:of\s+)?(?:was\s+)?(${NUM}(?:\.\d+)?)\s*(?:years|months|weeks|days)?`, 'i'),
    new RegExp(String.raw`\baged\s+(${NUM})\s*(?:to|-|–)\s*(${NUM})\s*(?:years|months|weeks|days)`, 'i'),
  ],
  pValue: [new RegExp(String.raw`\bp\s*[<=>]\s*(0?\.\d+|\d\.\d+)`, 'i')],
  confidenceInterval: [new RegExp(String.raw`\b(?:95%\s*CI|confidence interval)[^.;\n]{0,40}?(${NUM}\s*(?:to|-|–)\s*${NUM})`, 'i')],
  percentage: [new RegExp(String.raw`\b(${NUM}(?:\.\d+)?)\s*%`, 'i')],
  duration: [new RegExp(String.raw`\b(?:over|for|during)\s+(?:a period of\s+)?(${NUM})\s*(days|weeks|months|years)\b`, 'i')],
};

/** The sentence a match sits in, so the number can be checked where it lives. */
function sentenceAt(text, index) {
  const before = text.lastIndexOf('.', index);
  const after = text.indexOf('.', index);
  const start = before === -1 ? 0 : before + 1;
  const end = after === -1 ? text.length : after + 1;
  return text.slice(start, end).trim().replace(/\s+/g, ' ').slice(0, 240);
}

/** Every field rules could settle, with the value and the sentence it came from. */
export function extractByRules(text, fields = []) {
  const t = String(text || '');
  const out = {};
  const wanted = fields.length ? fields.map((f) => String(f)) : Object.keys(PATTERNS);
  for (const key of Object.keys(PATTERNS)) {
    if (wanted.length && !wanted.some((f) => f.toLowerCase().includes(key.toLowerCase().replace(/([A-Z])/g, ' $1').trim().split(' ')[0]))) continue;
    for (const re of PATTERNS[key]) {
      const m = t.match(re);
      if (m) { out[key] = { value: m[0].trim(), evidence: sentenceAt(t, m.index) }; break; }
    }
  }
  return out;
}

/**
 * Which fields still need the model. Empty means rules settled every field the
 * caller asked for, and no model call is needed at all.
 */
export function fieldsNeedingModel(text, fields = []) {
  const found = extractByRules(text, fields);
  const settled = Object.keys(found);
  return fields.filter((f) => {
    const key = String(f).toLowerCase();
    return !settled.some((k) => key.includes(k.toLowerCase().replace(/([A-Z])/g, ' $1').trim().split(' ')[0]));
  });
}
