// The paper brief and the checks across parts (modular review, Dr Qusay, 23 Dec 2026:
// "what the best approach to ensure consistent writing and enhancement across all the
// part that already written"). The brief is read from the document by code, once, and
// given to every part's review, so each part is held to the same terms, spelling and
// facts. The checks run by code across the whole document after the parts are read.
// Pure functions, tested.
import { directionAgainstTables } from './direction.js';
import { US_UK } from './consistency.js';

// Abbreviations every reader knows, never asked to be defined.
export const KNOWN = new Set(['ANOVA', 'WHO', 'UNICEF', 'SPSS', 'USA', 'UK', 'HIV', 'AIDS', 'CI', 'OR', 'SD', 'IQR', 'BMI', 'DNA', 'RNA', 'ICU', 'NICU', 'PICU', 'COVID', 'MD', 'MBBS', 'PHD', 'MSC', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'AM', 'PM', 'ID', 'NO', 'OK', 'TABLE', 'FIGURE', 'CHAPTER', 'APA', 'STROBE', 'CONSORT', 'PRISMA', 'MOH', 'FMOH', 'MS', 'PDF', 'URL', 'DOI', 'PMID', 'ISBN', 'ISSN', 'SE', 'RR', 'AOR', 'COR', 'P', 'N']);

// One list of UK and US spellings for the whole app (consistency.js), reused here.
const WORD_PAIRS = US_UK.map(([us, uk]) => [uk, us]);

const count = (text, w) => (String(text).toLowerCase().match(new RegExp(`\\b${w}\\b`, 'g')) || []).length;

/** Abbreviations defined in the text as "full name (ABBR)": [{ abbr, full, at }], first definition first. */
export function definedAbbreviations(text) {
  const out = [];
  const t = String(text || '');
  // The bracket is found first and the words before it read back from there: looking for the words first
  // took most of the time of the whole check on a phone.
  for (const m of t.matchAll(/\(([A-Z][A-Za-z]{1,7}s?)\)/g)) {
    const run = t.slice(Math.max(0, m.index - 240), m.index).match(/(?:(?<![\w'-])[A-Za-z][\w'-]*\s+){1,7}[A-Za-z][\w'-]*\s*$/);
    if (!run) continue;
    const abbr = m[1].replace(/s$/, '');
    const letters = abbr.replace(/[^A-Z]/g, '');
    if (letters.length < 2) continue;
    // The full name is the last words whose initials spell the abbreviation.
    const full = run[0].trim().split(/\s+/).slice(-letters.length).join(' ');
    out.push({ abbr, full, at: m.index });
  }
  return out;
}

/** Ordinary words written in capitals in a heading or for weight. */
export const PLAIN_WORDS = new Set(['AND', 'NOT', 'BUT', 'THE', 'FOR', 'ALL', 'ANY', 'NO', 'YES', 'WITH', 'FROM', 'BY', 'IN', 'ON', 'OF', 'TO', 'AT', 'IS', 'MALE', 'FEMALE', 'AGE', 'TOTAL', 'TABLE',
  'REAL', 'DATA', 'ONLY', 'NOTE', 'TEST', 'TRUE', 'FALSE', 'DRAFT', 'STUDY', 'SIMULATED', 'EXAMPLE', 'MUST', 'NONE', 'NEVER', 'EACH', 'BOTH', 'VERY', 'WAS', 'ARE', 'HAS']);

/** The brief every part is read against. */
export function briefOf(text) {
  const t = String(text || '');
  const defs = definedAbbreviations(t);
  const firstDef = new Map();
  for (const d of defs) if (!firstDef.has(d.abbr)) firstDef.set(d.abbr, d);
  let uk = 0;
  let us = 0;
  const mixed = [];
  for (const [a, b] of WORD_PAIRS) {
    const x = count(t, a);
    const y = count(t, b);
    uk += x;
    us += y;
    if (x && y) mixed.push({ uk: a, us: b, ukCount: x, usCount: y });
  }
  const spelling = uk === 0 && us === 0 ? '' : uk >= us ? 'UK' : 'US';
  return { abbreviations: [...firstDef.values()].map(({ abbr, full }) => ({ abbr, full })), spelling, mixed };
}

/** The brief as a few lines for a prompt. */
export function briefLines(brief) {
  if (!brief) return '';
  const lines = [];
  if (brief.spelling) lines.push(`Spelling: ${brief.spelling} English, as the rest of the document.`);
  if (brief.abbreviations?.length) lines.push(`Abbreviations as the document defines them: ${brief.abbreviations.slice(0, 25).map((a) => `${a.abbr} = ${a.full}`).join('; ')}. Use them the same way.`);
  return lines.join('\n');
}

/** A line of the list of abbreviations ("LBW: Low Birth Weight"), or the whole list read as one paragraph. */
export function isAbbreviationList(line) {
  const t = String(line || '').trim();
  const entries = t.match(/(?:^|[\s;,])[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\s*[:=]\s+[A-Za-z][a-z]+/g) || [];
  return entries.length >= 3 || (entries.length === 1 && t.length < 110 && /^[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)*\s*[:=]\s+[A-Za-z][A-Za-z ,'–-]+[;.]?$/.test(t));
}

const SECTION_ORDER = ['abstract', 'introduction', 'literature', 'methods', 'results', 'discussion', 'conclusion'];

/**
 * Checks across the parts, by code: [{ kind, where, text, detail }].
 * parts: [{ name, kind, text }] in document order. opts: { tables, references }.
 */
export function crossPartChecks(input = [], { tables = '', references = 0 } = {}) {
  const issues = [];
  // The reference list is not part of the text: author initials (Smith DA) are not abbreviations.
  let listed = false;
  const parts = input.map((p) => {
    if (listed) return { ...p, text: '' };
    // Index terms are spelled the index's way (Anemia, Diarrhea), whatever the paper's own spelling.
    const lines = String(p.text || '').split('\n').map((l) => (/^\s*key\s*words?\s*:/i.test(l) || isAbbreviationList(l) ? '' : l));
    const at = lines.findIndex((l) => /^\s*(\d+(\.\d+)*\.?\s*)?(references?|bibliography|المراجع)\s*:?\s*$/i.test(l));
    if (at === -1) return { ...p, text: lines.join('\n') };
    listed = true;
    return { ...p, text: lines.slice(0, at).join('\n') };
  });
  // An abbreviation given in square brackets, "low birth weight [LBW]", is written out too.
  const all = parts.map((p) => p.text).join('\n').replace(/\[([A-Z][A-Z0-9]{1,6})\]/g, '($1)');
  const brief = briefOf(all);
  // Abbreviations: defined twice, used before their definition, used but never defined.
  const defs = definedAbbreviations(all);
  const seen = new Map();
  const times = new Map();
  for (const d of defs) {
    times.set(d.abbr, (times.get(d.abbr) || 0) + 1);
    if (!seen.has(d.abbr)) seen.set(d.abbr, d);
  }
  // Written out once in the abstract and once in the text is how journals ask for it, so the abstract is counted apart.
  const inAbstract = parts.find((p) => p.kind === 'abstract')?.text || '';
  const absAt = inAbstract ? all.indexOf(inAbstract) : -1;
  const absEnd = absAt + inAbstract.length;
  for (const [a] of times) times.set(a, Math.max(...[true, false].map((x) => defs.filter((d) => d.abbr === a && (absAt >= 0 && d.at >= absAt && d.at < absEnd) === x).length)));
  for (const [a, n] of times) {
    if (n > 1) issues.push({ kind: 'abbreviation', where: whereOf(parts, seen.get(a).at), text: `${a} is defined ${n} times; define it once, at first use.`, ar: `عُرّف ${a} ${n} مرات؛ عرّفه مرة واحدة عند أول استخدام.`, detail: a });
  }
  // Words in capitals on a heading or title line are not abbreviations.
  const shouty = new Set();
  for (const line of all.split('\n')) {
    const letters = line.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 4 && (line.match(/[A-Z]/g) || []).length / letters.length > 0.6) for (const w of line.match(/\b[A-Z]{2,}\b/g) || []) shouty.add(w);
  }
  const uses = new Map();
  // "GH" inside "GH-IGF-1" is part of another short form.
  const re = /(?<![A-Z0-9)]-)\b([A-Z][A-Z0-9]{1,6})s?\b(?!-[A-Z0-9])/g;
  let m;
  while ((m = re.exec(all))) {
    const a = m[1];
    if (PLAIN_WORDS.has(a) || (a.length > 3 && new RegExp(`\\b${a.toLowerCase()}\\b`).test(all)) || KNOWN.has(a) || /^\d/.test(a) || (shouty.has(a) && !seen.has(a) && !/\(([A-Z]{2,})\)/.test(a))) continue;
    if (!uses.has(a)) uses.set(a, { first: m.index, n: 0 });
    uses.get(a).n += 1;
  }
  for (const [a, u] of uses) {
    const d = seen.get(a);
    if (!d && u.n >= 2) issues.push({ kind: 'abbreviation', where: whereOf(parts, u.first), text: `${a} is used ${u.n} times but never defined.`, ar: `استُخدم ${a} ${u.n} مرات دون تعريفه.`, detail: a });
    else if (d && u.first < d.at - a.length - 3) issues.push({ kind: 'abbreviation', where: whereOf(parts, u.first), text: `${a} is used before it is defined (${d.full}).`, ar: `استُخدم ${a} قبل تعريفه (${d.full}).`, detail: a });
  }
  // Spelling: one variety throughout.
  for (const x of brief.mixed) {
    const keep = brief.spelling === 'US' ? x.us : x.uk;
    const other = keep === x.uk ? x.us : x.uk;
    issues.push({ kind: 'spelling', where: '', text: `Both "${x.uk}" (${x.ukCount}) and "${x.us}" (${x.usCount}) are used; keep "${keep}" and change "${other}".`, ar: `استُخدم "${x.uk}" و"${x.us}" معًا؛ أبقِ "${keep}" وغيّر "${other}".`, detail: other });
  }
  // The abstract against the body: a number in the abstract the body never states.
  const abs = parts.find((p) => p.kind === 'abstract');
  if (abs) {
    const body = parts.filter((p) => p !== abs).map((p) => p.text).join('\n');
    const bodyNums = new Set(numbers(body));
    const lost = [...new Set(numbers(abs.text))].filter((n) => !bodyNums.has(n) && !/^(19|20)\d\d$/.test(n));
    if (lost.length) issues.push({ kind: 'abstract', where: abs.name, text: `The abstract gives ${lost.slice(0, 6).join(', ')}, which the body does not state.`, ar: `يذكر الملخص ${lost.slice(0, 6).join('، ')} ولا يذكرها متن البحث.`, detail: lost.join(',') });
  }
  // Direction against the analysis tables, where the analysis is attached.
  if (tables) {
    for (const p of parts.filter((x) => ['abstract', 'results', 'discussion', 'conclusion'].includes(x.kind))) {
      const r = directionAgainstTables(p.text, tables);
      for (const d of r.differ) issues.push({ kind: 'direction', where: p.name, text: 'This sentence states a direction the analysis does not show.', ar: 'تذكر هذه الجملة اتجاهًا لا يُظهره التحليل.', quote: d.sentence, detail: d.sentence });
    }
  }
  // Citation markers that point past the end of the reference list.
  if (references > 0) {
    const over = new Set();
    for (const c of all.matchAll(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/g)) {
      for (const n of c[1].split(/\s*[,–-]\s*/).map(Number)) if (n > references) over.add(n);
    }
    if (over.size) issues.push({ kind: 'citation', where: '', text: `Citation ${[...over].sort((a, b) => a - b).slice(0, 8).join(', ')} points past the ${references} references in the list.`, ar: `الإحالة ${[...over].sort((a, b) => a - b).slice(0, 8).join('، ')} تتجاوز عدد المراجع في القائمة (${references}).`, detail: [...over].join(',') });
  }
  return issues;

  function whereOf(list, at) {
    let pos = 0;
    for (const p of list) { pos += p.text.length + 1; if (at < pos) return p.name; }
    return '';
  }
}

const numbers = (s) => (String(s || '').replace(/\[[^\]]*\]/g, ' ').match(/\d+(?:\.\d+)?/g) || []);

export { SECTION_ORDER };
