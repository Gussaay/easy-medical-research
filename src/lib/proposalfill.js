// A draft from the AI is used without holes. What the researcher has already written fills a
// [blank]; a sentence that still holds one is left out, and what is missing is named beside the
// draft instead of standing in the field (24 Dec 2026). Pure, tested.
const str = (v) => String(v ?? '').trim();
const BLANK = /\[(?![\d\s,;–-]+\])[^\][]{2,400}\](?!\()/g;
const has = (s) => new RegExp(BLANK.source).test(str(s));
const low = (s) => { const t = str(s).replace(/[.!?]+$/, ''); return /^[A-Z][a-z]+(\s|$|-)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };

const DATES = /[,;]?\s*(?:from\s+|between\s+|in\s+)?\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(?:20\d{2})?\s*(?:(?:to|until|and|-|–)\s*[a-z]+\.?\s*)?20\d{2}.*$/i;
/** The place of "Gezira, White Nile and Kassala states, April to June 2027", without its dates. */
export const placeOf = (setting) => str(setting).replace(DATES, '').replace(/[,;.\s]+$/, '');

const HOUSE = /\b(?:cent(?:re|er)s?|hospitals?|clinics?|schools?|wards?|facilit(?:y|ies)|villages?|camps?)\b/i;
const KNOWN = [
  // A state or a city is not a list of health centres, and the other way round.
  [/^(?:name of (?:the )?)?(?:states?|cit(?:y|ies)|regions?|areas?|countr(?:y|ies)|localit(?:y|ies))(?: names?)?$/i, (f) => (HOUSE.test(placeOf(f.setting)) ? '' : placeOf(f.setting))],
  [/^(?:name of (?:the )?)?(?:hospitals?|facilit(?:y|ies))(?: names?)?$/i, (f) => (HOUSE.test(placeOf(f.setting)) ? placeOf(f.setting) : '')],
  [/^(?:name of (?:the )?)?(?:places?|sites?|settings?|locations?|study (?:site|area|setting|place)s?)(?: names?)?$/i, (f) => placeOf(f.setting)],
  [/^(?:the )?(?:main |primary )?outcomes?(?: measures?)?$/i, (f) => low(f.O)],
  [/^(?:the )?(?:study )?(?:population|participants?|health ?care (?:providers?|workers?|professionals?)|health workers?|patients?|who)$/i, (f) => low(f.P)],
  [/^(?:the )?(?:intervention|exposure|treatment|programme|program)$/i, (f) => low(f.I)],
  [/^(?:the )?(?:comparison|comparator|control(?: group)?)$/i, (f) => low(f.C)],
];
/** The text with every blank filled that the researcher has already answered. */
export function fillKnown(text, f = {}) {
  return str(text).replace(BLANK, (m) => {
    const name = m.slice(1, -1).replace(/^(?:decide|state|specify|insert|add)\s*:\s*/i, '').trim();
    const said = KNOWN.find(([re]) => re.test(name))?.[1](f) || '';
    return said && !has(said) ? said : m;
  });
}
const label = (m) => m.slice(1, -1).replace(/^(?:decide|state|specify|insert|add)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();

/** One text: { text without the sentences that hold a blank, missing: [what they asked for] }. */
export function withoutHoles(text, f = {}) {
  const filled = fillKnown(text, f);
  if (!has(filled)) return { text: filled, missing: [] };
  const missing = [...new Set((filled.match(BLANK) || []).map(label))];
  const kept = filled.split('\n').map((line) => (has(line) ? line.split(/(?<=[.!?])\s+/).filter((s) => !has(s)).join(' ') : line)).join('\n');
  return { text: kept.replace(/\n{3,}/g, '\n\n').trim(), missing };
}

/** The AI ends a section with "MISSING: the site; the dates". Taken off, and joined to what was left out. */
export function readSection(text, f = {}) {
  const lines = str(text).split('\n');
  const at = lines.findIndex((l) => /^\W*missing\W*:/i.test(l));
  const said = at < 0 ? [] : lines.slice(at).join(' ').replace(/^\W*missing\W*:/i, '').split(/\s*[;\n]\s*|\s+-\s+/).map((x) => x.replace(/^[\s*[-]+|[\s*\].]+$/g, '')).filter((x) => x && !/^(?:none|nothing|n\/a)$/i.test(x));
  const out = withoutHoles(at < 0 ? text : lines.slice(0, at).join('\n'), f);
  return { text: out.text, missing: [...new Set([...out.missing, ...said])].slice(0, 12) };
}
