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

const STOP = new Set('the and of at in on for with to a an by or was were is are from this that study age group type total number mean median'.split(' '));
const wordsOf = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));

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
        words: wordsOf(label).concat(wordsOf(s.field.name)),
      });
    } else if (s.frequencies.length >= 2 && s.frequencies.length <= 12) {
      const levels = s.frequencies.map((f) => ({ value: f.value, count: f.count, pct: f.pct }));
      out.push({
        name: s.field.name, label, kind: 'categorical', n: s.n, missing: s.missing, levels,
        line: `${label}: ${levels.map((l) => `${l.value} ${l.count} (${round(l.pct)}%)`).join(', ')}; n = ${s.n}${s.missing ? `, ${s.missing} missing` : ''}.`,
        words: wordsOf(label).concat(wordsOf(s.field.name)),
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
export function compareResults(text, facts) {
  const sentences = sentencesOf(text);
  const lower = sentences.map((s) => s.toLowerCase());
  const allPcts = facts.flatMap((f) => (f.levels || []).map((l) => l.pct));
  const rows = facts.map((fact) => {
    const about = sentences.filter((s, i) => fact.words.some((w) => lower[i].includes(w))
      || (fact.levelWords || []).some((w) => w.length >= 4 && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?\\b`).test(lower[i])));
    if (fact.kind === 'categorical') {
      const ok = about.find((s) => [...s.matchAll(PCT)].some((m) => fact.levels.some((l) => near(Number(m[1]), l.pct, 0.15))));
      if (ok) return { fact, status: 'matches', sentence: ok };
      const off = about.find((s) => PCT.test(s) && (PCT.lastIndex = 0, true));
      PCT.lastIndex = 0;
      return off ? { fact, status: 'differs', sentence: off } : { fact, status: 'missing' };
    }
    const want = [fact.mean, fact.median].filter(Number.isFinite);
    const ok = about.find((s) => numbersIn(s).some((x) => want.some((w) => near(x, w, Math.max(0.051, Math.abs(w) * 0.005)))));
    if (ok) return { fact, status: 'matches', sentence: ok };
    const off = about.find((s) => /\b(mean|median|average|sd|standard deviation)\b/i.test(s) && numbersIn(s).length);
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
