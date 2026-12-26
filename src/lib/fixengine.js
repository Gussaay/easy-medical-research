// The auto-fix engine: every finding the app raises, turned into an action
// that changes the manuscript, shown before it is applied and applied only
// when the author accepts it.
//
// Two kinds of finding:
//   - mechanical: the app can work out the right text from the paper itself
//     (spelling consistency, spacing, percent and figure style, a definition
//     for an abbreviation whose full term is in the paper, a reference entry
//     corrected against the index record). These are offered as one change
//     per paragraph, each with the words that change shown.
//   - needs a fact: only the author knows it (who funded the study, whether
//     there is a competing interest, where the data are, what an abbreviation
//     stands for). The app drafts the wording and asks for the fact. It never
//     fills one in itself and never says a fix was made when it was not.
//
// A fix is a change to the paper's own text, so it goes through the same
// tracked-changes model as every other edit (tracked.js): the paragraph keeps
// its accepted text and the new text until the author accepts or rejects it.
// Pure functions: no network, no storage, tested in fixengine.test.js.

import { tidySpacing } from './papertext.js';
import { holdsTableCells, isTableText } from './suggestguard.js';
import { newDoc } from './tracked.js';
import { readinessScan } from './readiness.js';
import { splitSections } from './manuscript.js';
import { statementDrafts, suggestKeywords } from './fixes.js';
import { PLAIN_WORDS } from './paperBrief.js';

// ---------------------------------------------------------------- vocabulary

/**
 * One spelling system per paper. Each pair is [US, UK]; when both spellings
 * of the same word are in the paper, the one used more often wins and the
 * other is changed to it, so the fix follows the paper instead of a rule.
 * Inflections ("behaviors", "randomised") are covered by the trailing suffix.
 */
export const SPELLING_PAIRS = [
  ['behavior', 'behaviour'], ['randomized', 'randomised'], ['organized', 'organised'],
  ['center', 'centre'], ['labor', 'labour'], ['utilize', 'utilise'],
  ['analyzed', 'analysed'], ['analyze', 'analyse'], ['program', 'programme'],
  ['fetus', 'foetus'], ['anemia', 'anaemia'], ['diarrhea', 'diarrhoea'],
  ['edema', 'oedema'], ['pediatric', 'paediatric'], ['estrogen', 'oestrogen'],
  ['leukemia', 'leukaemia'], ['hemoglobin', 'haemoglobin'], ['orthopedic', 'orthopaedic'],
  ['gynecology', 'gynaecology'], ['counseling', 'counselling'], ['modeling', 'modelling'],
  ['signaling', 'signalling'], ['tumor', 'tumour'], ['aging', 'ageing'],
  ['recognize', 'recognise'], ['hospitalized', 'hospitalised'], ['categorized', 'categorised'],
  ['normalized', 'normalised'], ['standardized', 'standardised'], ['emphasize', 'emphasise'],
  ['immunization', 'immunisation'],
];

/** Statistical and unit abbreviations a reader is not owed a definition of. */
const STANDARD_ABBREVIATIONS = new Set([
  ...PLAIN_WORDS,
  'SD', 'CI', 'OR', 'RR', 'HR', 'IRR', 'IQR', 'SE', 'SEM', 'IQ', 'P', 'N', 'A', 'I',
  'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII',
  'KG', 'CM', 'MM', 'ML', 'MG', 'DL', 'GM', 'M2', 'BP', 'TEMP',
]);

const AREA = {
  consistency: 'Spelling and usage',
  abbreviation: 'Abbreviations',
  readiness: 'Submission readiness',
  reference: 'References',
};

const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (s) => (String(s || '').match(/\S+/g) || []).length;

/** The paper as paragraphs, the same way the editor and every fix see it. */
export function paragraphsOf(text) {
  return newDoc(text || '').paras.map((p) => ({ id: p.id, text: p.o }));
}

// ---------------------------------------------------------------- consistency

/** How many times a word appears, whole word, any case. */
function usesIn(text, word) {
  return (String(text).match(new RegExp(`\\b${esc(word)}(s|es|d|ed|ing)?\\b`, 'gi')) || []).length;
}

/** The spelling pairs used both ways in this paper, with the winner and the loser. */
export function spellingConflicts(text) {
  const out = [];
  for (const [us, uk] of SPELLING_PAIRS) {
    if (us === uk) continue;
    const a = usesIn(text, us);
    const b = usesIn(text, uk);
    if (a && b) out.push({ us, uk, usCount: a, ukCount: b, keep: a >= b ? us : uk, change: a >= b ? uk : us });
  }
  return out;
}

/** The usage habits the app can settle by itself: percent style, figure style, an impossible p. */
export function usageConflicts(text) {
  const out = [];
  const pctSymbol = (String(text).match(/\d\s*%/g) || []).length;
  const pctWord = (String(text).match(/\d\s+(?:per ?cent|percent)\b/gi) || []).length;
  if (pctSymbol && pctWord) {
    out.push({
      id: 'percent',
      detail: `Mixed "%" ×${pctSymbol} and "percent" ×${pctWord}`,
      keep: pctSymbol >= pctWord ? '%' : 'percent',
      change: pctSymbol >= pctWord ? 'percent' : '%',
    });
  }
  const figLong = (String(text).match(/\bFigure\s+\d/g) || []).length;
  const figShort = (String(text).match(/\bFig\.\s*\d/g) || []).length;
  if (figLong && figShort) {
    out.push({
      id: 'figure',
      detail: `Mixed "Figure" ×${figLong} and "Fig." ×${figShort}`,
      keep: figLong >= figShort ? 'Figure' : 'Fig.',
      change: figLong >= figShort ? 'Fig.' : 'Figure',
    });
  }
  if (/p\s*=\s*0\.000\b/i.test(String(text))) {
    out.push({ id: 'pzero', detail: '"p = 0.000" is impossible — written as p < 0.001', keep: 'p < 0.001', change: 'p = 0.000' });
  }
  return out;
}

/**
 * Rewrite one paragraph for the mechanical rules. Returns the new text and
 * one note per rule that changed something, so the change can say what it did.
 */
/**
 * What an earlier fault left behind: "Growth Hormone (GH) (GH) (GH)-IGF-1" is "GH-IGF-1" again, and a short
 * form given twice in a row stands once (phone test, 26 Dec 2026).
 */
export function untangle(para) {
  let text = String(para || '');
  text = text.replace(/((?:\b[A-Za-z][\w'’]*[\s-]+){1,6})((?:\(([A-Z][A-Z0-9]{1,6})\)\s*)(?:\(\3\)\s*)*)(?=-[A-Z0-9])/g, (all, before, _, abbr) => {
    const w = before.trim().split(/\s+/);
    for (let n = 1; n <= w.length; n += 1) if (spells(w.slice(-n).join(' '), abbr)) return [...w.slice(0, -n), abbr].join(' ');
    return all;
  });
  text = text.replace(/\(([A-Z][A-Z0-9-]{1,8})\)(?:\s*\(\1\))+/g, '($1)');
  return text;
}

export function rewriteParagraph(para, { spelling = [], usage = [] } = {}) {
  const plain = String(para || '');
  let text = untangle(plain);
  const notes = text === plain ? [] : ['A short form was written more than once in the same place'];
  for (const c of spelling) {
    const re = new RegExp(`\\b${esc(c.change)}(s|es|d|ed|ing)?\\b`, 'gi');
    let n = 0;
    text = text.replace(re, (m, suffix = '') => {
      n += 1;
      // Keep the capital the sentence gave it.
      const replacement = `${c.keep}${suffix || ''}`;
      return /^[A-Z]/.test(m) ? cap(replacement) : replacement;
    });
    if (n) notes.push(`"${c.change}" → "${c.keep}" (${n})`);
  }
  for (const u of usage) {
    if (u.id === 'percent') {
      let n = 0;
      if (u.keep === '%') {
        text = text.replace(/(\d)\s+(?:per ?cent|percent)\b/gi, (m, d) => { n += 1; return `${d}%`; });
        text = text.replace(/(\d)\s+%/g, (m, d) => { n += 1; return `${d}%`; });
      } else {
        text = text.replace(/(\d)\s*%/g, (m, d) => { n += 1; return `${d} percent`; });
      }
      if (n) notes.push(`percent style → "${u.keep}" (${n})`);
    }
    if (u.id === 'figure') {
      const from = u.change === 'Fig.' ? /(\bFig)\.\s*(\d)/g : /\bFigure\s+(\d)/g;
      let n = 0;
      text = text.replace(from, (m, a, b) => {
        n += 1;
        return u.keep === 'Figure' ? `Figure ${b}` : `Fig. ${b}`;
      });
      if (n) notes.push(`figure style → "${u.keep}" (${n})`);
    }
    if (u.id === 'pzero' && /p\s*=\s*0\.000\b/i.test(text)) {
      text = text.replace(/p\s*=\s*0\.000\b/gi, 'p < 0.001');
      notes.push('"p = 0.000" → "p < 0.001"');
    }
  }
  // Spacing last, so the rules above are matched on the paper's own spacing.
  const before = text;
  text = tidySpacing(text).trim();
  if (text !== before) notes.push('spacing tidied (between words, and around punctuation)');
  return { text, notes };
}

// ---------------------------------------------------------------- abbreviations

/** Every abbreviation written in the paper, with how often and where it first appears. */
export function abbreviationUses(text) {
  const t = String(text || '');
  const defined = new Set();
  for (const m of t.matchAll(/\(([A-Z][A-Z0-9-]{1,6})s?\)/g)) defined.add(m[1]);
  for (const m of t.matchAll(/^\s*([A-Z][A-Z0-9-]{1,6})\s*[:=]\s+\S/gm)) defined.add(m[1]);
  for (const m of t.matchAll(/\b([A-Z][A-Z0-9-]{1,6})\s*\(([^)]{3,80})\)/g)) defined.add(m[1]);
  const counts = new Map();
  // "GH" inside "GH-IGF-1" is part of another short form, not one of its own.
  for (const m of t.matchAll(/(?<![A-Z0-9)]-)\b([A-Z][A-Z0-9]{1,5})\b(?!-[A-Z0-9])/g)) {
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([abbr, n]) => n >= 2 && !defined.has(abbr) && !PLAIN_WORDS.has(abbr) && !(abbr.length > 3 && new RegExp(`\\b${esc(abbr.toLowerCase())}\\b`).test(t)) && !STANDARD_ABBREVIATIONS.has(abbr) && !listedTerm(t, abbr) && !new RegExp(`\\b${esc(abbr)}:\\s+[A-Z][a-z]`).test(t))
    .map(([abbr, n]) => ({ abbr, count: n, defined: false }));
}

/**
 * The full term behind an abbreviation, found in the paper itself: a run of
 * words whose initials spell it ("severe acute malnutrition" → SAM,
 * "weight-for-age z-score" → WAZ). Null when the paper never writes it out.
 */
export function findExpansion(text, abbr) {
  const t = String(text || '');
  const target = String(abbr).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (target.length < 2) return null;
  // Words, with the parts of a hyphenated word as words of their own, so
  // "weight-for-age z-score" can give WAZ.
  const tokens = [];
  for (const m of t.matchAll(/[A-Za-z][A-Za-z-]*/g)) {
    let at = m.index;
    for (const part of m[0].split('-')) {
      if (part) tokens.push({ text: part, at, end: at + part.length });
      at += part.length + 1;
    }
  }
  const stop = new Set(['of', 'for', 'and', 'the', 'in', 'to', 'with', 'a', 'an', 'on', 'by', 'at']);
  let best = null;
  for (let i = 0; i < tokens.length; i += 1) {
    // A window a few words longer than the abbreviation itself, so a word may be skipped.
    for (let n = target.length; n <= Math.min(target.length + 2, 8); n += 1) {
      const run = tokens.slice(i, i + n);
      if (run.length < target.length) break;
      // The letters of the abbreviation, matched backwards at the start of the words.
      let k = target.length - 1;
      const used = [];
      for (let j = run.length - 1; j >= 0 && k >= 0; j -= 1) {
        if ((run[j].text[0] || '').toUpperCase() === target[k]) { used.unshift(run[j]); k -= 1; }
      }
      if (k >= 0 || used.length < target.length) continue;
      const first = used[0];
      const last = used[used.length - 1];
      // A hyphenated word is one term: "z-score", not "z".
      const tail = t.slice(last.at).match(/^[A-Za-z][A-Za-z-]*/);
      const end = last.at + (tail ? tail[0].length : last.text.length);
      const span = t.slice(first.at, end);
      const content = used.filter((x) => !stop.has(x.text.toLowerCase()) && x.text.length > 2);
      if (!content.length) continue;
      const term = t.slice(tokens[i].at, end).replace(/^(the|a|an)\s+/i, '');
      // A term the abbreviation follows closely is the one it stands for.
      const near = t.slice(end, end + 300).includes(abbr) || t.slice(Math.max(0, first.at - 120), first.at).includes(abbr);
      const score = (near ? 10 : 0) + (span.length > 3 ? 2 : 0);
      if (!best || score > best.score || (score === best.score && first.at < best.at)) {
        best = { term: term.replace(/\s+/g, ' ').trim(), at: first.at, score };
      }
    }
  }
  return best ? { term: best.term, at: best.at } : null;
}

const LITTLE = new Set(['of', 'for', 'and', 'the', 'in', 'to', 'with', 'a', 'an', 'on', 'by', 'at', 'from']);

/** Whether the words of a term spell the abbreviation with their first letters, in order, little words left out or not. */
export function spells(term, abbr) {
  const parts = String(term || '').split(/[\s-]+/).filter(Boolean);
  const want = String(abbr || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!parts.length || !want || LITTLE.has(parts[0].toLowerCase()) || LITTLE.has(parts[parts.length - 1].toLowerCase())) return false;
  if (parts.some((w) => /^[A-Z]{2,}$/.test(w) || !/^[A-Za-z]/.test(w))) return false;
  const first = (list) => list.map((w) => w[0].toUpperCase()).join('');
  return first(parts) === want || first(parts.filter((w) => !LITTLE.has(w.toLowerCase()))) === want;
}

/** The full term a list of abbreviations gives for it ("WHO: World Health Organization"), or ''. */
export function listedTerm(text, abbr) {
  for (const m of String(text || '').matchAll(new RegExp(`\\b${esc(abbr)}\\s*[:=]\\s*((?:[A-Za-z][\\w'-]*[ -]){1,7}[A-Za-z][\\w'-]*)`, 'g'))) {
    const words = m[1].split(' ');
    for (let n = 1; n <= words.length; n += 1) if (spells(words.slice(0, n).join(' '), abbr)) return words.slice(0, n).join(' ');
  }
  return '';
}

/**
 * The full term the paper itself writes for an abbreviation, only when it is beyond doubt: three letters
 * or more, spelled by the words in a row, with the abbreviation written right beside it. Anything less is asked of the author, never guessed.
 */
export function sureTerm(text, abbr) {
  const t = String(text || '');
  const n = String(abbr).replace(/[^A-Za-z]/g, '').length;
  if (n < 3 || n !== String(abbr).length) return '';
  const words = [...t.matchAll(/[A-Za-z][A-Za-z'-]*/g)];
  for (let i = 0; i < words.length; i += 1) {
    if (words[i][0][0].toUpperCase() !== abbr[0]) continue;
    for (let k = 1; k <= n + 2 && i + k < words.length; k += 1) {
      const to = words[i + k].index + words[i + k][0].length;
      const term = t.slice(words[i].index, to);
      if (!/^[A-Za-z' -]+$/.test(term)) break;
      if (spells(term, abbr) && t.slice(to, to + abbr.length + 6).includes(abbr)) return term;
    }
  }
  return '';
}

/** The sentence around a position, so a finding can show where it happens. */
export function sentenceAround(text, at, width = 140) {
  const t = String(text || '');
  const start = Math.max(0, t.lastIndexOf('.', at) + 1, t.lastIndexOf('\n', at) + 1);
  const end = t.indexOf('.', at);
  const cut = t.slice(start, end < 0 ? Math.min(t.length, start + width) : end + 1).replace(/\s+/g, ' ').trim();
  return cut.length > width ? `${cut.slice(0, width - 1)}…` : cut;
}

/**
 * The paragraph rewritten so an abbreviation is defined at its first use.
 * With the full term in the paper: "severe acute malnutrition (SAM)".
 * With the author's own term: the same, or, when the full term is nowhere in
 * the paper, "severe acute malnutrition (SAM)" replaces the first bare "SAM".
 * Returns { before, after } or null when there is nothing to change.
 */
export function abbreviationRewrite(text, abbr, term) {
  const full = String(term || '').trim();
  if (!full) return null;
  const paras = paragraphsOf(text);
  const defined = new RegExp(`\\(${esc(abbr)}\\)`);
  const termRe = new RegExp(`\\b${esc(full).replace(/\s+/g, '\\s+')}\\b`, 'i');
  const hitTerm = paras.find((p) => termRe.test(p.text) && !defined.test(p.text));
  if (hitTerm) {
    const after = hitTerm.text.replace(termRe, (m) => `${m} (${abbr})`);
    return { before: hitTerm.text, after };
  }
  const hitAbbr = paras.find((p) => new RegExp(`\\b${esc(abbr)}\\b`).test(p.text) && !defined.test(p.text));
  if (!hitAbbr) return null;
  const after = hitAbbr.text.replace(new RegExp(`\\b${esc(abbr)}\\b`), `${full} (${abbr})`);
  return { before: hitAbbr.text, after };
}

// ---------------------------------------------------------------- readiness

const HEADINGS = {
  funding: 'Funding',
  conflicts: 'Conflicts of interest',
  data: 'Data availability',
  ethics: 'Ethical approval',
  consent: 'Informed consent',
  contributions: 'Author contributions',
  acknowledgements: 'Acknowledgements',
  registration: 'Registration',
  limitations: 'Limitations',
};

/** What the author has to confirm before a drafted statement can be true. */
const CONFIRM = {
  funding: ['who funded the study, or that there was no funding', 'the grant number, if there is one', 'whether the funder had any role in the study'],
  conflicts: ['that no author has a competing interest, or what that interest is'],
  data: ['where the data are kept, or that they are available on request', 'any access conditions'],
  ethics: ['the committee that approved the study and its approval number', 'or why approval was not required, and who said so'],
  consent: ['how consent was obtained, from whom', 'or that it was waived, and by whom'],
  contributions: ['which author did which part of the work'],
  acknowledgements: ['who helped and is not an author', 'their permission to be named'],
  registration: ['whether the study was registered, and the number if it was'],
};

/** What the paper itself already says, so a draft can start from the paper's own words. */
function statementContext(text, id) {
  const t = String(text || '');
  if (id === 'data' && /available (from|on) (the |reasonable )?(corresponding )?author|on reasonable request/i.test(t)) return 'on-request';
  if (id === 'data' && /(repository|figshare|zenodo|dryad|osf\.io|github\.com)/i.test(t)) return 'shared';
  if (id === 'funding' && /no (external )?funding|self[- ]funded|no specific grant/i.test(t)) return 'none';
  if (id === 'ethics' && /ethic/i.test(t)) return 'approved';
  return null;
}

/**
 * The readiness findings, each with the fix it can offer: a keywords line
 * built from the paper, or a statement drafted in the journal's usual wording
 * with the facts only the author knows left as [brackets] and listed for
 * confirmation.
 */
export function readinessFindings(text, { thesis = false } = {}) {
  const scan = readinessScan(text || '');
  const sections = splitSections(text || '');
  const title = (String(text || '').trim().split('\n')[0] || '').trim();
  const out = [];
  for (const check of scan.checks) {
    if (check.pass) continue;
    const id = check.id;
    if (id === 'keywords') {
      const suggested = suggestKeywords({ title, abstract: sections.abstract || '', text, design: null, places: [] });
      const line = `Keywords: ${(suggested.length ? suggested : ['[keyword 1]', '[keyword 2]', '[keyword 3]']).join('; ')}`;
      out.push({
        id: 'readiness:keywords',
        area: 'readiness',
        title: 'Keywords are missing',
        detail: 'Most journals ask for 3–10 keywords; MeSH terms help the paper be found.',
        kind: 'keywords',
        text: line,
        confirm: ['that these words describe the paper', 'the number the journal allows'],
        fixable: true,
      });
      continue;
    }
    if (HEADINGS[id] && statementDrafts(id, { thesis }).length) {
      const options = statementDrafts(id, { thesis });
      const context = statementContext(text, id);
      const start = context === 'none' ? 0 : context === 'approved' ? 1 : 0;
      out.push({
        id: `readiness:${id}`,
        area: 'readiness',
        title: `${HEADINGS[id]} is missing`,
        detail: check.fix,
        kind: 'statement',
        heading: HEADINGS[id],
        options,
        text: options[Math.min(start, options.length - 1)][1],
        confirm: CONFIRM[id] || [],
        fixable: true,
      });
      continue;
    }
    // A section the app cannot write for the author: named, with what it needs.
    out.push({
      id: `readiness:${id}`,
      area: 'readiness',
      title: `${check.name} is missing`,
      detail: check.fix,
      kind: 'manual',
      fixable: false,
      why: 'This has to be written from your study, not from the app.',
    });
  }
  return out;
}

// ---------------------------------------------------------------- references

const initials = (given = '') => String(given).replace(/[^A-Za-z\s-]/g, ' ').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join('');

/** One reference entry in Vancouver order, from the index record. */
export function referenceTextFromRecord(record = {}) {
  if (!record || !record.title) return '';
  const authors = (record.authors || []).slice(0, 6).map((a) => `${a.family || ''} ${initials(a.given || '')}`.trim()).filter(Boolean);
  const more = (record.authors || []).length > 6 ? ', et al' : '';
  const who = authors.length ? `${authors.join(', ')}${more}` : '';
  const journal = String(record.journal || '').replace(/\.$/, '');
  const year = record.year || '';
  const volume = record.volume || '';
  const issue = record.issue ? `(${record.issue})` : '';
  const pages = record.pages ? `:${record.pages}` : '';
  const doi = record.doi ? `. doi:${record.doi}` : '';
  return [who, record.title.replace(/\.$/, ''), `${journal}${journal ? '. ' : ''}${year}${volume ? `;${volume}` : ''}${issue}${pages}${doi}`]
    .filter(Boolean).join('. ').replace(/\.\./g, '.').trim();
}

/**
 * The reference findings, from the reference check's own results. A record
 * that differs gives the corrected entry; a reference no index could find is
 * marked "could not verify" and is never rewritten with an invented record.
 */
export function referenceFindings(results = []) {
  const out = [];
  for (const r of results || []) {
    const number = r.number || '';
    const raw = r.raw || '';
    if (r.state === 'mismatch') {
      const text = referenceTextFromRecord(r.record || {});
      const differs = (r.fields || []).filter((f) => f.result === 'differ' || f.result === 'not-in-draft')
        .map((f) => `${f.name}: yours "${f.draft}", the record "${f.index}"`);
      out.push({
        id: `reference:${number}`,
        area: 'reference',
        title: `Reference ${number} differs from the index record`,
        detail: differs.join('; ') || 'The details in the list do not match the record found.',
        kind: 'reference',
        number,
        raw,
        text,
        record: r.record || null,
        index: r.index || '',
        fixable: Boolean(text),
        confirm: ['that the corrected entry is the paper you meant to cite'],
      });
    } else if (r.state === 'no-index-record' || r.state === 'could-not-check') {
      out.push({
        id: `reference:${number}`,
        area: 'reference',
        title: `Reference ${number}: could not verify`,
        detail: r.state === 'could-not-check'
          ? 'No index answered the check, so this is unchecked, not wrong.'
          : 'Crossref, PubMed, OpenAlex and Google Books had no record of it. That is not proof it does not exist.',
        kind: 'manual',
        number,
        raw,
        status: 'could not verify',
        fixable: false,
        why: 'Check the reference by hand (the DOI, or the journal page) before submitting.',
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the plan

/**
 * Everything the app can offer for this paper, split into changes it can make
 * (each shown before it is applied) and findings that need a person.
 *
 * opts:
 *   refResults  results from verifyReferenceList, for the reference fixes
 *   expansions  { SAM: 'severe acute malnutrition' } — terms the author gave
 *               for abbreviations the paper never writes out
 *   thesis      the paper is a thesis, so the wording says so
 */
export function buildPlan(text, { refResults = [], expansions = {}, thesis = false } = {}) {
  const paper = String(text || '');
  const changes = [];
  const manual = [];

  // 1. Spelling, usage and spacing: one change per paragraph.
  const spelling = spellingConflicts(paper);
  const usage = usageConflicts(paper);
  if (spelling.length || usage.length) {
    for (const para of paragraphsOf(paper)) {
      if (holdsTableCells(para.text) || isTableText(para.text)) continue; // cells are not a sentence
      const { text: after, notes } = rewriteParagraph(para.text, { spelling, usage });
      if (after && after !== para.text) {
        changes.push({
          id: `consistency:${para.id}`,
          area: 'consistency',
          title: notes.length === 1 ? cap(notes[0]) : `Consistency in one paragraph (${notes.length} changes)`,
          detail: notes.join('; '),
          kind: 'rewrite',
          before: para.text,
          after,
          fixable: true,
        });
      }
    }
  }

  // 2. Abbreviations: a definition at first use, when the paper holds the term.
  const abbrevs = abbreviationUses(paper);
  for (const { abbr, count } of abbrevs) {
    const given = expansions[abbr];
    const found = findExpansion(paper, abbr);
    const term = given || found?.term || '';
    const rewrite = term ? abbreviationRewrite(paper, abbr, term) : null;
    if (rewrite) {
      changes.push({
        id: `abbreviation:${abbr}`,
        area: 'abbreviation',
        title: `Define "${abbr}" at first use`,
        detail: `Used ${count} times and never defined${found?.term && !given ? ` — the paper already writes it out as "${found.term}"` : ''}.`,
        kind: 'rewrite',
        before: rewrite.before,
        after: rewrite.after,
        fixable: true,
      });
    } else {
      manual.push({
        id: `abbreviation:${abbr}`,
        area: 'abbreviation',
        title: `"${abbr}" is never defined`,
        detail: `Used ${count} times. The paper never writes the full term, so only you can give it.`,
        kind: 'ask',
        ask: { key: abbr, label: `What does ${abbr} stand for?`, example: 'the full term, as you would write it in the paper' },
        fixable: false,
      });
    }
  }

  // 3. Statements and keywords.
  for (const f of readinessFindings(paper, { thesis })) {
    if (f.fixable) changes.push(f); else manual.push(f);
  }

  // 4. References.
  for (const f of referenceFindings(refResults)) {
    if (f.fixable) changes.push(f); else manual.push(f);
  }

  return { changes, manual, counts: countPlan({ changes, manual }) };
}

/** The one-line summary both the panel and the report use. */
export function countPlan({ changes = [], manual = [] } = {}) {
  const byArea = {};
  for (const item of [...changes, ...manual]) byArea[item.area] = (byArea[item.area] || 0) + 1;
  return {
    canFix: changes.length,
    needYou: manual.length,
    total: changes.length + manual.length,
    byArea,
  };
}

/** A finding's fix, in the shape tracked.js applyFix takes. */
export function fixFor(item, { text = '' } = {}) {
  if (!item) return null;
  if (item.kind === 'rewrite') {
    return { kind: 'replace', find: item.before, text: item.after, whole: true, why: item.title, by: 'Easy Medical Research' };
  }
  if (item.kind === 'keywords') return { kind: 'keywords', text: item.text, why: 'Keywords', by: 'Easy Medical Research' };
  if (item.kind === 'statement') return { kind: 'statement', heading: item.heading, text: item.text, why: item.heading, by: 'Easy Medical Research' };
  if (item.kind === 'reference') {
    return { kind: 'reference', number: item.number, raw: item.raw, text: item.text, why: `Reference ${item.number}`, by: 'Easy Medical Research' };
  }
  if (item.kind === 'abbrev-term') {
    const r = abbreviationRewrite(text, item.abbr, item.term);
    return r ? { kind: 'replace', find: r.before, text: r.after, whole: true, why: `Define ${item.abbr}`, by: 'Easy Medical Research' } : null;
  }
  return null;
}

/** A plan item for a term the author just gave for an abbreviation. */
export function itemForExpansion(text, abbr, term) {
  const r = abbreviationRewrite(text, abbr, term);
  if (!r) return null;
  return {
    id: `abbreviation:${abbr}`,
    area: 'abbreviation',
    title: `Define "${abbr}" at first use`,
    detail: `The full term you gave: "${term}".`,
    kind: 'abbrev-term',
    abbr,
    term,
    before: r.before,
    after: r.after,
    fixable: true,
  };
}

/** The report line: what the app fixed, what it could not, and what is left to a person. */
export function planSummaryLine({ changes = [], manual = [] } = {}) {
  if (!changes.length && !manual.length) return 'Nothing to fix: every check the app can make passed.';
  const parts = [];
  if (changes.length) parts.push(`${changes.length} change${changes.length === 1 ? '' : 's'} the app can make for you`);
  if (manual.length) parts.push(`${manual.length} that need${manual.length === 1 ? 's' : ''} a fact only you have, or a hand check`);
  return `${parts.join(', ')}.`;
}

export { AREA };
