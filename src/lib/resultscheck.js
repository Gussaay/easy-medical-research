// The results chapter held against the app's own analysis of the dataset:
// which variables the chapter reports as the data say, which it reports with
// other figures, which it leaves out, which figures have no match in the data,
// and which [placeholders] are still waiting for a number.
import { summarize, rowValues } from './datacollection.js';
import { anova, chiSquare, correlation, describe, fisherExact, kruskalWallis, mannWhitney, tTestIndependent } from './stats.js';

const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
export const round = (x, d = 1) => {
  if (!Number.isFinite(x)) return '';
  const s = Number(x.toFixed(d)).toString();
  return s === '-0' ? '0' : s;
};
const pText = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);

const STOP = new Set('the and of at in on for with to a an by or was were is are from this that study total number mean median amount'.split(' '));
// Words only: "weight15january" as a name says nothing a sentence would.
const wordsOf = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !/\d/.test(w));

// One letter off counts as the same word, for long words (congental / congenital).
const oneOff = (a, b) => {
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

/**
 * Compare the results chapter with the facts. Returns
 * { rows: [{ fact, status: 'matches'|'differs'|'missing', sentence }], unmatched: [{ value, sentence }], placeholders: [sentence] }.
 */
export function compareResults(text, facts, crossPcts = []) {
  const sentences = sentencesOf(text);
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
      // Only a percentage that matches nothing in the data counts against it.
      const off = about.find((s) => [...s.matchAll(PCT)].some((m) => !allPcts.some((p) => near(Number(m[1]), p, 0.15))));
      return off ? { fact, status: 'differs', sentence: off } : { fact, status: 'missing' };
    }
    const want = [fact.mean, fact.median].filter(Number.isFinite);
    const ok = mentions.find((s) => numbersIn(s).some((x) => want.some((w) => near(x, w, Math.max(0.051, Math.abs(w) * 0.005)))));
    if (ok) return { fact, status: 'matches', sentence: ok };
    const off = about.find((s) => /\b(mean|median|average|sd|standard deviation)\b/i.test(s)
      && numbersIn(s).some((x) => !allNums.some((w) => near(x, w, Math.max(0.051, Math.abs(w) * 0.005)))));
    return off ? { fact, status: 'differs', sentence: off } : { fact, status: 'missing' };
  });
  const unmatched = [];
  sentences.forEach((s) => {
    for (const m of s.matchAll(PCT)) {
      const v = Number(m[1]);
      if (v === 100 || v === 0 || /95\s?%/.test(m[0])) continue;
      if (!allPcts.some((p) => near(v, p, 0.15)) && unmatched.length < 12) unmatched.push({ value: `${m[1]}%`, sentence: s });
    }
  });
  const placeholders = sentences.filter((s) => /\[(?:[A-Z]|SD|N|n|mean|median|type|number|x|value|p|[a-z ]{2,20})\]/.test(s));
  return { rows, unmatched, placeholders };
}

/**
 * Every row and column percentage of every pair of categorical variables,
 * so a correct cross-table percentage in the chapter is not called unmatched.
 */
export function crossPercents(fields, records) {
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
      if (rowT.size > 8 || colT.size > 8) continue;
      for (const [key, c] of counts) {
        const [a, b] = key.split('\u0000');
        out.add(Number(((c / rowT.get(a)) * 100).toFixed(2)));
        out.add(Number(((c / colT.get(b)) * 100).toFixed(2)));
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

const column = (records, name) => records.map((r) => rowValues(r)[name]);

/** Run one suggested analysis from the plan: a short line with its test and p value, or ''. */
export function runSuggestion(fields, records, run) {
  try {
    if (!run) return '';
    if (run.test === 'compare') {
      const groups = new Map();
      for (const r of records) {
        const k = String(rowValues(r)[run.b] ?? '');
        if (!k || Number.isNaN(num(rowValues(r)[run.a]))) continue;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(num(rowValues(r)[run.a]));
      }
      const g = [...groups.entries()];
      if (g.length < 2) return '';
      const values = g.map(([, v]) => v);
      const normal = describe(values.flat())?.normality.normal;
      const out = g.length === 2 ? (normal ? tTestIndependent(values[0], values[1]) : mannWhitney(values[0], values[1]))
        : (normal ? anova(values) : kruskalWallis(values));
      const by = g.map(([k, v]) => `${k}: ${normal ? `mean ${round(describe(v).mean, 2)}` : `median ${round(describe(v).median, 2)}`} (n = ${v.length})`).join('; ');
      return `${out.test}: ${by}; ${pText(out.p)}.`;
    }
    if (run.test === 'categorical') {
      const a = column(records, run.a).map((v) => String(v ?? '')).filter(Boolean);
      const rowsL = [...new Set(a)];
      const colsL = [...new Set(column(records, run.b).map((v) => String(v ?? '')).filter(Boolean))];
      if (rowsL.length < 2 || colsL.length < 2) return '';
      const table = rowsL.map((x) => colsL.map((y) => records.filter((r) => String(rowValues(r)[run.a] ?? '') === x && String(rowValues(r)[run.b] ?? '') === y).length));
      const chi = chiSquare(table);
      const fisher = rowsL.length === 2 && colsL.length === 2 ? fisherExact(table) : null;
      return `${fisher ? `Fisher exact test ${pText(fisher.p)}` : `Chi-square ${round(chi.statistic, 2)}, df ${chi.df}, ${pText(chi.p)}`}.`;
    }
    if (run.test === 'correlation') {
      const x = column(records, run.a); const y = column(records, run.b);
      const normal = describe(x)?.normality.normal && describe(y)?.normality.normal;
      const out = correlation(x, y, normal ? 'pearson' : 'spearman');
      return `${out.test || (normal ? 'Pearson' : 'Spearman')}: r = ${round(out.r ?? out.rho ?? out.statistic, 2)}, ${pText(out.p)}.`;
    }
  } catch { /* not enough data for this one */ }
  return '';
}

/** The AI prompt that turns the comparison into tracked edits, using only the data's figures. */
export function enhancePrompt(resultsText, facts, extra = []) {
  return `You are checking the Results chapter of a medical thesis against the dataset it came from.
Below are the figures computed from the dataset (the only numbers you may use), then the chapter.
Suggest edits that:
- correct any figure in the chapter that differs from the dataset;
- fill every [placeholder] the dataset can answer, and leave the others in [brackets];
- report n/N with percentages, mean with SD or median with IQR, and test with p value where the dataset gives them;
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
