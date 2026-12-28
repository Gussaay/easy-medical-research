// The results chapter held against the app's own analysis of the dataset:
// which variables the chapter reports as the data say, which it reports with
// other figures, which it leaves out, which figures have no match in the data,
// and which [placeholders] are still waiting for a number.
import { isTableRow, isTableRule, rowCells } from './tables.js';
import { summarize, rowValues } from './datacollection.js';
import { clusterTest, crossTab, groupsOf, placesOf, runAnalysis, pText } from './analysisplus.js';
import { anova, chiSquare, kruskalWallis, mannWhitney, tTestIndependent } from './stats.js';

/**
 * The chapter's text with what a PDF adds between sentences taken out: page
 * footers ("37 | P a g e") become sentence breaks, and a table or figure
 * caption or a numbered heading ("4.8.4 Effect of …") starts a new sentence,
 * so a page number is never read as a mean and a table's cells are not
 * glued to the sentence after them (owner's test, 2026-12-17).
 */
export function cleanResultsText(text) {
  return String(text || '')
    .replace(/\b\d{1,3}\s*\|\s*P\s*a\s*g\s*e\b/gi, '. ')
    .replace(/\s+(?=(?:Table|Figure|Fig\.)\s*\d+\s*[:.]\s)/g, '. ')
    .replace(/\s+(?=\d{1,2}(?:\.\d{1,2}){1,3}\s+[A-Z])/g, '. ')
    .replace(/(\.\s*){2,}/g, '. ');
}

export const round = (x, d = 1) => {
  if (!Number.isFinite(x)) return '';
  const s = Number(x.toFixed(d)).toString();
  return s === '-0' ? '0' : s;
};

const STOP = new Set('the and of at in on for with to a an by or was were is are from this that study total number mean median amount'.split(' '));
// Words only: "weight15january" as a name says nothing a sentence would.
export const wordsOf = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !/\d/.test(w));

// One letter off counts as the same word, for long words (congental / congenital).
export const oneOff = (a, b) => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1; if (edits > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
};

// The label's words; the column name only when the label has none, since a
// name like "meanofmilk" is one run-together word a sentence never contains.
const factWords = (label, name) => { const w = wordsOf(label); return [...new Set(w.length ? w : wordsOf(name))]; };

/**
 * How strongly each sentence is about each variable: the share of the
 * variable's words found in the sentence, rare words counting more. A word
 * like "january" shared by many variables counts little, so a sentence about
 * weight on 15 January is no longer taken for age on 15 January.
 */
function aboutScores(sentences, facts) {
  const docFreq = new Map();
  facts.forEach((f) => new Set(f.words).forEach((w) => docFreq.set(w, (docFreq.get(w) || 0) + 1)));
  const weightOf = (w) => Math.log(1 + facts.length / (docFreq.get(w) || 1));
  return sentences.map((sentence) => {
    const tokens = wordsOf(sentence);
    return facts.map((f) => {
      const words = [...new Set(f.words)];
      const total = words.reduce((a, w) => a + weightOf(w), 0);
      if (!total) return 0;
      return words.filter((w) => tokens.some((t) => oneOff(t, w))).reduce((a, w) => a + weightOf(w), 0) / total;
    });
  });
}

/** The sentences of a passage. */
export const sentencesOf = (text) => String(text || '').replace(/\s+/g, ' ')
  .split(/(?<=[.!?])\s+(?=[A-Z0-9؀-ۿ[(])/).map((s) => s.trim()).filter(Boolean);

/** What the data say, variable by variable: [{ name, label, kind, n, missing, line, pcts, counts, stats, words }]. */
export function dataFacts(fields, records) {
  const out = [];
  for (const s of summarize(fields, records)) {
    const label = s.field.label || s.field.name;
    if (!s.n) continue;
    if (s.kind === 'number') {
      out.push({
        name: s.field.name, label, kind: 'number', n: s.n, missing: s.missing,
        mean: s.mean, sd: s.sd, median: s.median, min: s.min, max: s.max,
        line: `${label}: mean ${round(s.mean, 2)} (SD ${round(s.sd, 2)}), median ${round(s.median, 2)}, range ${round(s.min, 2)} to ${round(s.max, 2)}; n = ${s.n}${s.missing ? `, ${s.missing} missing` : ''}.`,
        words: factWords(label, s.field.name),
      });
    } else if (s.frequencies.length >= 2 && s.frequencies.length <= 12) {
      const levels = s.frequencies.map((f) => ({ value: f.value, count: f.count, pct: f.pct }));
      out.push({
        name: s.field.name, label, kind: 'categorical', n: s.n, missing: s.missing, levels,
        line: `${label}: ${levels.map((l) => `${l.value} ${l.count} (${round(l.pct)}%)`).join(', ')}; n = ${s.n}${s.missing ? `, ${s.missing} missing` : ''}.`,
        words: factWords(label, s.field.name),
        levelWords: levels.flatMap((l) => wordsOf(l.value)),
      });
    }
  }
  return out;
}

const PCT = /(\d{1,3}(?:\.\d+)?)\s?%/g;
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const numbersIn = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
// The numbers given as a mean or median: those within six words after the word.
const statNumbers = (s) => [...String(s).matchAll(/\b(?:mean|median|average)\b((?:\s+\S+){0,6})/gi)]
  .flatMap((m) => numbersIn(m[1].split(/\(|±|\bsd\b/i)[0]
    .replace(/\b(visit|day|week|month|year|time|group|table|figure|stage|point|wave)s?\s+\d+/gi, '')));

/**
 * Is a figure as written the rounded form of the true one? The number of decimals written decides:
 * 11.5 stands for 11.46 and not for 11.4, 2.13 for 2.128.
 */
export const roundsTo = (written, exact) => {
  const d = (String(written).split('.')[1] || '').length;
  return Math.abs(Number(written) - exact) <= 0.5 * 10 ** -d + 1e-9 * Math.max(1, Math.abs(exact));
};

/** The text without its table rows, and the rows, each with the caption and the heading over it. */
export function splitTables(text) {
  const prose = []; const rows = [];
  let caption = ''; let head = null; let lastLine = ''; let open = false;
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (isTableRule(t)) continue;
    if (isTableRow(t)) {
      if (!open) { caption = /^(\*\*)?table\b/i.test(lastLine) ? lastLine : ''; head = rowCells(t); open = true; } else rows.push({ caption, head, cells: rowCells(t), line: rowCells(t).filter(Boolean).join(' | ') });
      continue;
    }
    prose.push(line);
    if (t) { open = false; lastLine = t; }
  }
  return { prose: prose.join('\n'), rows };
}

const GROUP_SHARE = /\b(?:than|versus|vs|compared (?:with|to)|respectively|between the|(?:of|among|in) (?:those|these)|in the [\w -]{2,30} (?:group|shift|arm|ward|unit))\b/i;
const NOT_A_SUMMARY = /\b(p[- ]?values?|odds|ratio|regression|coefficient|adjusted|model|exploratory|association|correlat\w*|test)\b/i;
/**
 * What the rows of the summary tables say of each number: the row named after the variable, in a
 * table that gives one mean or median for everyone. A table of tests, or of groups side by side, is not one.
 */
function tableFigures(rows, facts) {
  const out = new Map();
  for (const r of rows) {
    if (NOT_A_SUMMARY.test(`${r.caption} ${r.head.join(' ')}`)) continue;
    const label = r.cells[0] || '';
    const kind = /\bmedian\b/i.test(`${label} ${r.head.join(' ')}`) && !/\bmean\b/i.test(label) ? 'median' : /\bmean\b/i.test(`${label} ${r.head.join(' ')}`) ? 'mean' : '';
    if (!kind) continue;
    // The column for everyone, or the only one that holds figures of the variable.
    const all = r.head.findIndex((h, i) => i > 0 && /^(all|total|overall|everyone)\b/i.test(h));
    const holding = r.cells.map((c, i) => i).filter((i) => i > 0 && /\d/.test(r.cells[i]) && !/^(missing|n|number|p)\b/i.test(r.head[i] || ''));
    const at = all > 0 ? all : holding.length === 1 || /^(mean|median)\b/i.test(r.head[holding[0]] || '') ? holding[0] : -1;
    const written = at > 0 ? (String(r.cells[at] || '').match(/-?\d+(?:\.\d+)?/) || [])[0] : undefined;
    if (written === undefined) continue;
    const said = wordsOf(label.replace(/\b(sd|iqr|mean|median|range|years?|months?|days?)\b/gi, (w) => (/^(sd|iqr|mean|median|range)$/i.test(w) ? ' ' : w)));
    // The variable whose words are all in the label, with the fewest words of the label left over.
    const fits = facts.filter((f) => f.kind === 'number' && f.words.length && f.words.every((w) => said.some((t) => oneOff(t, w))))
      .sort((a, b) => b.words.length - a.words.length);
    if (!fits.length || (fits[1] && fits[1].words.length === fits[0].words.length)) continue;
    if (!out.has(fits[0].name)) out.set(fits[0].name, { ok: roundsTo(written, fits[0][kind]), sentence: r.line, written, kind });
  }
  return out;
}

/**
 * Compare the results chapter with the facts. Returns
 * { rows: [{ fact, status: 'matches'|'differs'|'missing', sentence }], unmatched: [{ value, sentence }], placeholders: [sentence] }.
 */
export function compareResults(text, facts, crossPcts = [], totalPcts = []) {
  // The rows of a table are read as rows, against the variable each is named after. Run into the
  // sentences around them, a row of one table would be taken for the words of another.
  const { prose, rows: tableRows } = splitTables(text);
  const inTables = tableFigures(tableRows, facts);
  const levelNames = facts.flatMap((f) => (f.levels || []).map((l) => String(l.value).toLowerCase())).filter((v) => v.length >= 3);
  const tableSays = tableRows.filter((r) => !NOT_A_SUMMARY.test(`${r.caption} ${r.head.join(' ')}`)).map((r) => r.line);
  const sentences = sentencesOf(cleanResultsText(prose));
  const lower = sentences.map((s) => s.toLowerCase());
  const allPcts = facts.flatMap((f) => (f.levels || []).map((l) => l.pct)).concat(crossPcts);
  const allNums = facts.flatMap((f) => [f.mean, f.median, f.sd].filter(Number.isFinite));
  const scores = aboutScores(sentences, facts);
  const best = scores.map((row) => Math.max(0, ...row));
  // A sentence with a percentage speaks of a categorical variable, one without of a number.
  const hasPct = sentences.map((x) => /\d\s?%/.test(x));
  const kindFits = (i, f) => (f.kind === 'categorical') === hasPct[i];
  const rows = facts.map((fact, k) => {
    const levelHit = (i) => (fact.levelWords || []).some((w) => w.length >= 4 && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?\\b`).test(lower[i]));
    // A sentence is about this variable when no other variable fits it better.
    // and it is the only variable that fits that well; a sentence shared by
    // several variables is never used to call one of them different.
    const owns = (i) => scores[i][k] >= 0.5 && scores[i][k] >= best[i] - 1e-9
      && scores[i].filter((x, j) => x >= best[i] - 1e-9 && kindFits(i, facts[j])).length === 1;
    const about = sentences.filter((s, i) => owns(i) || (best[i] === 0 && levelHit(i)));
    const mentions = sentences.filter((s, i) => scores[i][k] > 0 || levelHit(i));
    if (fact.kind === 'categorical') {
      const ok = mentions.find((s) => [...s.matchAll(PCT)].some((m) => fact.levels.some((l) => near(Number(m[1]), l.pct, 0.15))));
      if (ok) return { fact, status: 'matches', sentence: ok };
      const row = tableSays.find((r) => { const t = wordsOf(r); return (fact.words.some((w) => t.includes(w)) || (fact.levelWords || []).some((w) => t.includes(w))) && [...r.matchAll(PCT)].some((m) => fact.levels.some((l) => near(Number(m[1]), l.pct, 0.15))); });
      if (row) return { fact, status: 'matches', sentence: row };
      // Only a percentage that matches nothing in the data counts against it.
      // A share of one group ("45% of those on the morning shift, than …") is a row percentage: it is not set against the share of everyone.
      const off = about.find((s) => !GROUP_SHARE.test(s) && [...s.matchAll(PCT)].some((m) => !allPcts.some((p) => near(Number(m[1]), p, 0.15))));
      return off ? { fact, status: 'differs', sentence: off } : { fact, status: 'missing' };
    }
    const want = [fact.mean, fact.median].filter(Number.isFinite);
    const cell = inTables.get(fact.name);
    if (cell && !cell.ok) return { fact, status: 'differs', sentence: cell.sentence };
    // A mean of everyone that is almost right (11.4 for 11.5) is a slip of the pen, not a match.
    const slip = about.find((s) => /\b(mean|average)\b/i.test(s) && !/\b(median|versus|vs|compared|than|respectively|between|group|groups|those|visit|week|day)\b/i.test(s)
      && !levelNames.some((v) => new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?\\b`, 'i').test(s))
      && (() => {
        const w = (s.match(/\b(?:mean|average)\b[^\d]{0,60}?(\d+(?:\.\d+)?)/i) || [])[1];
        return w && /\./.test(w) && !want.some((x) => roundsTo(w, x)) && Math.abs(Number(w) - fact.mean) <= Math.abs(fact.mean) * 0.05;
      })());
    if (slip) return { fact, status: 'differs', sentence: slip };
    if (cell) return { fact, status: 'matches', sentence: cell.sentence };
    const ok = mentions.find((s) => numbersIn(s).some((x) => want.some((w) => near(x, w, Math.max(0.051, Math.abs(w) * 0.005)))));
    if (ok) return { fact, status: 'matches', sentence: ok };
    // Only a number that could be this variable's mean or median counts against it:
    // one on the same scale as its values (within ten times either way) that
    // matches nothing in the data. A row of SDs or of other variables' figures
    // pasted into the same sentence (0.8 next to a mean of 210) is not a different mean.
    const scale = Math.max(Math.abs(fact.min), Math.abs(fact.max));
    const could = (x) => !Number.isFinite(scale) || scale === 0 || (x >= fact.min && x <= fact.max)
      || (Math.abs(x) >= scale / 10 && Math.abs(x) <= scale * 10);
    // and it must stand just after "mean", "median" or "average" (within a few
    // words): a cut-off or a count in a table caption beside the word is not a mean.
    const off = about.find((s) => statNumbers(s).some((x) => could(x) && !allNums.some((w) => near(x, w, Math.max(0.051, Math.abs(w) * 0.005)))));
    return off ? { fact, status: 'differs', sentence: off } : { fact, status: 'missing' };
  });
  const unmatched = [];
  sentences.forEach((s) => {
    // A table read as one long line may give each cell as a share of everyone; a sentence that does so is looked at.
    const cells = [...s.matchAll(PCT)].length >= 6 ? totalPcts : [];
    for (const m of s.matchAll(PCT)) {
      const v = Number(m[1]);
      if (v === 100 || v === 0 || /95\s?%/.test(m[0])) continue;
      if (![...allPcts, ...cells].some((p) => near(v, p, 0.15)) && unmatched.length < 12) unmatched.push({ value: `${m[1]}%`, sentence: s });
    }
  });
  const placeholders = sentences.filter((s) => /\[(?:[A-Z]|SD|N|n|mean|median|type|number|x|value|p|[a-z ]{2,20})\]/.test(s));
  return { rows, unmatched, placeholders };
}

/**
 * Every row and column percentage of every pair of categorical variables,
 * so a correct cross-table percentage in the chapter is not called unmatched.
 */
export function crossPercents(fields, records, totals = false) {
  const cats = fields.filter((f) => ['choice', 'yesno'].includes(f.type));
  const out = new Set();
  const val = (r, name) => { const v = rowValues(r)[name]; return v === null || v === undefined || v === '' ? null : String(v); };
  for (let i = 0; i < cats.length; i += 1) {
    for (let j = i + 1; j < cats.length; j += 1) {
      const counts = new Map(); const rowT = new Map(); const colT = new Map();
      for (const r of records) {
        const a = val(r, cats[i].name); const b = val(r, cats[j].name);
        if (a === null || b === null) continue;
        counts.set(`${a}\u0000${b}`, (counts.get(`${a}\u0000${b}`) || 0) + 1);
        rowT.set(a, (rowT.get(a) || 0) + 1); colT.set(b, (colT.get(b) || 0) + 1);
      }
      if (rowT.size > 30 || colT.size > 30) continue;
      const all = [...rowT.values()].reduce((a, b) => a + b, 0);
      for (const [key, c] of counts) {
        const [a, b] = key.split('\u0000');
        out.add(Number(((c / rowT.get(a)) * 100).toFixed(2)));
        out.add(Number(((c / colT.get(b)) * 100).toFixed(2)));
        if (totals) out.add(Number(((c / all) * 100).toFixed(2))); // of everyone, as SPSS prints it
      }
    }
  }
  return [...out];
}

/** A results sentence for a variable the chapter does not report, in the data's own figures. */
export function sentenceFor(fact) {
  const label = fact.label.charAt(0).toLowerCase() + fact.label.slice(1);
  if (fact.kind === 'number') {
    return `The mean ${label} was ${round(fact.mean, 2)} (SD ${round(fact.sd, 2)}), with a median of ${round(fact.median, 2)} and a range of ${round(fact.min, 2)} to ${round(fact.max, 2)} (n = ${fact.n}).`;
  }
  const parts = fact.levels.map((l) => `${l.count} (${round(l.pct)}%) ${l.value}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `Regarding ${label}, ${list} (n = ${fact.n}${fact.missing ? `; ${fact.missing} not recorded` : ''}).`;
}

const asDataset = (fields, records) => ({ fields, records: records.map((r) => ({ values: rowValues(r) })) });

/**
 * Run one suggested analysis from the plan with the Analysis page's own code
 * (runAnalysis), so the Results chapter check uses the same test, the same
 * p value and the same notes as that page: Fisher's exact test (or
 * Fisher–Freeman–Halton) when expected counts are below 5, and the
 * weight-adjusted model for per-kg measures.
 * Returns { line, test, p, chiSquareP, adjusted } or null.
 */
export function runPlanned(fields, records, run, dataset = null, roles = {}) {
  try {
    if (!run || !['compare', 'categorical', 'correlation'].includes(run.test)) return null;
    if (roles.cluster) {
      const ds = dataset || asDataset(fields, records);
      const outcome = [run.a, run.b].includes(roles.outcome) ? roles.outcome : run.test === 'compare' ? run.a : null;
      if (!outcome || run.test === 'correlation') return { line: 'Cluster-aware inference required; p not available for this comparison.', p: NaN };
      const c = clusterTest(ds, outcome === run.a ? run.b : run.a, outcome, roles.cluster);
      if (!Number.isFinite(c.p)) return { line: 'Cluster-aware inference unavailable; do not report an independence-based p value.', p: NaN };
      return { line: `${c.test}: ${c.effect}. ${c.note}`, p: c.p, test: c.test };
    }
    const out = runAnalysis(dataset || asDataset(fields, records), { test: run.test, varA: run.a, varB: run.b });
    const groups = run.test === 'compare' && out.view.groups
      ? `${out.view.groups.map((g) => `${g.label}: ${g.normal ? `mean ${round(g.mean, 2)}` : `median ${round(g.median, 2)}`} (n = ${g.n})`).join('; ')}; ` : '';
    const name = out.exact ? 'Fisher–Freeman–Halton exact test' : out.test || (run.test === 'correlation' ? 'Correlation' : 'Test');
    const stat = run.test === 'correlation' && Number.isFinite(out.r) ? `r = ${round(out.r, 2)}, ` : '';
    const adjusted = out.view.adjusted?.message || '';
    const notes = [out.warning, adjusted].filter(Boolean).join(' ');
    return { line: `${name}: ${groups}${stat}${pText(out.p)}.${notes ? ` ${notes}` : ''}`, test: name, p: out.p, chiSquareP: out.chiSquareP, adjusted };
  } catch { return null; /* not enough data for this one */ }
}

/** One suggested analysis as a short line with its test, p value and notes, or ''. */
export function runSuggestion(fields, records, run, roles = {}) {
  return runPlanned(fields, records, run, null, roles)?.line || '';
}

const P_IN = /\bp\s*(?:-?\s*values?)?\s*(?:=|<|≤|<=|was|of)?\s*\(?\s*(0?\.\d{2,4})\b/gi;
const sameP = (written, value) => {
  const digits = String(written).replace(/^0?\./, '').length;
  return Number.isFinite(value) && Math.abs(Number(written) - value) < (digits >= 3 ? 0.0006 : 0.006);
};
// Initials of the words in a sentence, so "FTT" is found in "failure to thrive".
const initialsOf = (s) => (String(s).toLowerCase().match(/[a-z]+/g) || []).map((w) => w[0]).join('');
const acronyms = (label) => (String(label).match(/\b[A-Z]{2,5}\b/g) || []).map((w) => w.toLowerCase());

/** How well a sentence names both variables of a comparison: 0 when it misses either. */
function namesBoth(sentence, labelA, labelB) {
  const tokens = wordsOf(sentence);
  const initials = initialsOf(sentence);
  // A word both names share ("adequacy of milk on 15 January", "… on 15 February") names neither of them:
  // each needs a word of its own in the sentence, or one table is judged by another's test.
  const both = new Set(factWords(labelA, '').filter((w) => factWords(labelB, '').includes(w)));
  const hits = (label) => factWords(label, '').filter((w) => !both.has(w) && tokens.some((t) => oneOff(t, w))).length
    + acronyms(label).filter((a) => initials.includes(a) || tokens.includes(a)).length;
  const a = hits(labelA); const b = hits(labelB);
  return a && b ? a + b : 0;
}

/**
 * p values in the Results chapter that are the chi-square p of a planned
 * comparison where the Analysis page reports another test (Fisher's exact
 * when expected counts are below 5). A sentence counts for a comparison only
 * when it names both of its variables and gives its chi-square p; the
 * comparison it names best wins. Only those comparisons run in full, so the
 * check stays quick. Returns [{ sentence, written, line, test, p, changes, adjusted, step }].
 */
export function pValueFlags(text, fields, records, plan = [], roles = {}) {
  // Independence-based exact tests do not repair within-cluster dependence.
  if (roles.cluster) return [];
  const sentences = sentencesOf(cleanResultsText(text)).map((sentence) => ({ sentence, ps: [...sentence.matchAll(P_IN)].map((m) => m[1]) })).filter((x) => x.ps.length);
  if (!sentences.length) return [];
  const dataset = asDataset(fields, records);
  const label = (name) => (fields.find((f) => f.name === name) || {}).label || name;
  const best = new Map(); // sentence -> { score, run, step, chiP, written }
  for (const s of plan) {
    if (s.run?.test !== 'categorical') continue;
    let chiP;
    try {
      const ct = crossTab(dataset, s.run.a, s.run.b);
      if (ct.rows.length < 2 || ct.cols.length < 2) continue;
      const chi = chiSquare(ct.table);
      if (chi.minExpected >= 5) continue; // chi-square is the right test here
      chiP = chi.p;
    } catch { continue; }
    for (const x of sentences) {
      const written = x.ps.find((w) => sameP(w, chiP));
      if (!written) continue;
      const score = namesBoth(x.sentence, label(s.run.a), label(s.run.b));
      if (score && score > (best.get(x.sentence)?.score || 0)) best.set(x.sentence, { score, run: s.run, step: s.step, chiP, written });
    }
  }
  const out = [];
  for (const [sentence, b] of best) {
    const full = runPlanned(fields, records, b.run, dataset);
    if (!full || Math.abs(Number(full.p.toFixed(3)) - Number(b.chiP.toFixed(3))) < 0.001) continue;
    out.push({ sentence, written: b.written, line: full.line, test: full.test, p: full.p, changes: (full.p < 0.05) !== (b.chiP < 0.05), adjusted: full.adjusted, step: b.step, vars: [b.run.a, b.run.b], chiP: b.chiP });
    if (out.length >= 6) break;
  }
  return out;
}

/** The p value of an adjusted result, read from the analysis's own sentence; null when there is none. */
export function adjustedResult(message) {
  const m = String(message || '').match(/Adjusted for (.+?), the (odds ratio|difference)[^]*? is (-?[\d.]+) \(95% CI (-?[\d.]+) to (-?[\d.]+), p (=|<) ([\d.]+)\)/);
  if (!m) return null;
  return { for: m[1].replace(/\b(?:january|february|april|june|july|august|september|october|november|december)\b/g, (w) => w[0].toUpperCase() + w.slice(1)), kind: m[2], value: m[3], low: m[4], high: m[5], p: m[6] === '<' ? 0 : Number(m[7]), pText: `p ${m[6]} ${m[7]}` };
}

const showP = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);

/** The p values of the other tests a paper may report for the same two variables: { all, chi }. */
function otherPs(dataset, field, outcome) {
  if (!dataset || !outcome || !field) return { all: [], chi: undefined };
  const numeric = (name) => ['number', 'scale'].includes(dataset.fields.find((f) => f.name === name)?.type);
  const run = (fn) => { try { const p = fn()?.p; return Number.isFinite(p) ? p : null; } catch { return null; } };
  const [a, b] = numeric(field) ? [field, outcome] : [outcome, field];
  let all; let chi;
  if (numeric(a) && !numeric(b)) {
    const groups = groupsOf(dataset, a, b).map(([, v]) => v);
    if (groups.length < 2) return { all: [], chi };
    all = [run(() => anova(groups)), run(() => kruskalWallis(groups))];
    if (groups.length === 2) all.push(run(() => tTestIndependent(...groups, true)), run(() => tTestIndependent(...groups, false)), run(() => mannWhitney(...groups)));
  } else if (!numeric(a) && !numeric(b)) {
    chi = run(() => chiSquare(crossTab(dataset, a, b).table)) ?? undefined;
    all = [chi];
  } else all = [];
  return { all: all.filter(Number.isFinite), chi };
}

/** The correction that is about the same two variables as a flagged p value, or undefined. */
export const correctionFor = (corrections = [], vars = []) => corrections.find((c) => c.vars.every((v) => vars.includes(v)) && (!c.outcome || vars.includes(c.outcome)));

/**
 * Results that are significant on their own and not once corrected: for the number of tests
 * (Holm) or for weight. `rows` are the analyses of the Data page (runAll), so Compare and the
 * review say what the analysis cards say. Returns [{ written, p, holmP, tests, adjusted, vars, sentence, why }],
 * `written` holding every p value the paper may give for that comparison: with the `dataset`, that of
 * every test a paper may run on the same two variables (ANOVA, t, Mann-Whitney, chi-square), so one
 * variable is not corrected in one sentence and called significant in the next (25 Dec 2026).
 * `swap` is the chi-square p to be replaced by the exact test's, where Compare recommends that one.
 */
export function significanceCorrections(rows = [], flags = [], dataset = null, outcome = '') {
  const out = [];
  // Holm corrects the exploratory tests among themselves; the main one keeps its own p value.
  const tests = rows.filter((r) => Number.isFinite(r.p) && !r.primary).length;
  for (const r of rows) {
    if (!Number.isFinite(r.p)) continue;
    const field = r.field?.name;
    // The test of this variable against the outcome, not of it against some third one.
    const flag = flags.find((f) => (f.vars || []).includes(field) && (!outcome || (f.vars || []).includes(outcome)));
    // `simpleP`: the test that treats every record as separate, where they come in groups.
    const grouped = Number.isFinite(r.simpleP);
    const raw = Math.min(r.p, grouped ? r.simpleP : 1, flag?.chiP ?? 1);
    if (!(raw < 0.05)) continue;
    const adjusted = adjustedResult(r.adjusted);
    const groupsOut = grouped && r.p >= 0.05;
    const holmOut = !groupsOut && !r.primary && Number.isFinite(r.holmP) && r.holmP >= 0.05;
    const adjustedOut = Boolean(adjusted && adjusted.p >= 0.05);
    if (!holmOut && !adjustedOut && !groupsOut) continue;
    const others = otherPs(dataset, field, outcome);
    const ps = [...(groupsOut ? [r.simpleP] : [r.p]), ...others.all, ...(flag ? [flag.chiP, Number(flag.written)] : [])].filter(Number.isFinite);
    const written = [...new Set(ps.flatMap((p) => [2, 3, 4, 5].map((d) => Number(p.toFixed(d)))).filter((p) => p > 0).map(String))]
      // Two decimals fit many results; they count only when that is all the paper gives.
      .filter((p) => p.replace(/^0\./, '').length > 2 || flag?.written === p);
    const parts = [
      groupsOut ? `once the analysis takes into account that the records come from ${placesOf(dataset, r.spec?.cluster, r.clusters)} (${showP(r.p)})` : '',
      holmOut ? `after Holm correction for ${tests} tests (${showP(r.holmP)})` : '',
      adjustedOut ? `after adjustment for ${adjusted.for} (${adjusted.kind === 'odds ratio' ? 'odds ratio' : 'difference'} ${adjusted.value}, 95% CI ${adjusted.low} to ${adjusted.high}, ${adjusted.pText})` : '',
    ].filter(Boolean);
    const chiP = flag?.chiP ?? others.chi;
    const named = String(flag?.test || r.test || '');
    const swap = Number.isFinite(chiP) && /fisher/i.test(named) && chiP.toFixed(3) !== r.p.toFixed(3)
      ? { from: [...new Set([2, 3, 4].map((d) => String(Number(chiP.toFixed(d)))))].filter((x) => x.length > 4 || x === flag?.written), to: showP(r.p).replace(/^p (= )?/, ''), test: named.replace(/^Fisher's exact$/i, "Fisher's exact test") } : null;
    out.push({
      written, swap, words: factWords(r.field?.label || '', ''), p: r.p, holmP: r.holmP, tests, holmOut, groupsOut, adjusted: adjustedOut ? adjusted : null, vars: [field], outcome,
      sentence: `This result was not statistically significant ${parts.join(' or ')}.`,
      why: 'Your data: significant on its own, not after correction',
    });
  }
  return out;
}

/** The AI prompt that turns the comparison into tracked edits, using only the data's figures. */
export function enhancePrompt(resultsText, facts, extra = []) {
  return `You are checking the Results chapter of a medical thesis against the dataset it came from.
Below are the figures computed from the dataset (the only numbers you may use), then the chapter.
Suggest edits that:
- correct any figure in the chapter that differs from the dataset;
- fill every [placeholder] the dataset can answer, and leave the others in [brackets];
- report n/N with percentages, mean with SD or median with IQR, and test with p value where the dataset gives them;
- where a test below says Fisher's exact test (or Fisher–Freeman–Halton) is reported because expected counts are below 5, report that test's p value and name the test, keep the chapter's chi-square p value beside it with its test named (it is correct for chi-square, never call it wrong), and say again whether the result is significant at 0.05;
- where a test below is not significant after Holm correction or adjustment, never call that result significant: say it was not significant after correction, with the corrected p value;
- where a test below gives a weight-adjusted result and says the conclusion changes after adjustment, add that adjusted result next to the unadjusted one;
- the figures below are shares of everyone. A percentage inside one group (of the nurses, of the morning shift) is a share of that group: never compare the two, and never put one in place of the other;
- keep the author's wording and order otherwise, and never invent a number, unit or reference.
For each edit, copy the exact original sentence from the chapter as "find" (word for word) and give the corrected sentence as "replace", with a few words on why.
You may also add up to 4 new sentences for important results the chapter leaves out, as "add".
Reply with JSON only: {"fixes":[{"find":"…","replace":"…","why":"…"}],"add":[{"text":"…","why":"…"}]}

Dataset figures:
${facts.map((f) => `- ${f.line}`).join('\n')}
${extra.length ? `\nTests from the analysis plan:\n${extra.map((l) => `- ${l}`).join('\n')}\n` : ''}
Results chapter:
${String(resultsText).slice(0, 9000)}`;
}
