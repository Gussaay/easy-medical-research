// The paper-writing pipeline's own parts: the facts every task is held to, the
// results written by code, the sources ranked on the device, and the prompts for
// the few tasks that need a model (writing pipeline, 22 Dec 2026). Which model
// answers each prompt is writingTiers.js and the gateway's business; this file
// has no network, no AI and no storage, so all of it is tested.
//
// Ground rules, the same as the rest of the app:
//   - the numbers come from the analysis, never from a model;
//   - every citation is a source the app holds, marked [S1], [S2]... so it can
//     be checked against that source's own words;
//   - a cross-sectional study shows association, never cause.

import { crossTab, groupsOf, levelsOf, nice, runAll } from './analysisplus.js';
import { describe } from './stats.js';
import { wilson } from './methodcheck.js';
import { allowedFrom, numbersIn } from './numberGuard.js';
import { parseReferenceList } from './thesisWriting.js';

const pct = (a, n) => (n ? Math.round((a / n) * 1000) / 10 : 0);
const lowerFirst = (s) => String(s || '').replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());

/* ---------- the facts ---------- */

/** Markdown tables of the analysis, in the shape direction.js reads: groups as rows. */
export function analysisTables(dataset, outcome, rows) {
  const out = [];
  const { levels } = levelsOf(dataset, outcome);
  let n = 0;
  for (const r of rows) {
    if (r.error) continue;
    n += 1;
    const label = r.field.label;
    if (r.spec.test === 'categorical') {
      const ct = crossTab(dataset, r.spec.varA, outcome);
      const head = `| ${label} | ${ct.cols.map((c) => `${c} n (%)`).join(' | ')} |`;
      const body = ct.rows.map((lv, i) => `| ${lv} | ${ct.table[i].map((k) => `${k} (${pct(k, ct.rowTotals[i])}%)`).join(' | ')} |`);
      out.push(`Table ${n}. ${label} by ${lowerFirst(levels.join(' or '))}`, head, `|${' --- |'.repeat(ct.cols.length + 1)}`, ...body, '');
    } else if (r.spec.test === 'compare') {
      const g = groupsOf(dataset, r.spec.varA, outcome);
      const head = `| Group | ${label} mean | ${label} median |`;
      const body = g.map(([k, v]) => { const d = describe(v); return `| ${k} | ${nice(d.mean)} | ${nice(d.median)} |`; });
      out.push(`Table ${n}. ${label} by group`, head, '| --- | --- | --- |', ...body, '');
    }
  }
  return out.join('\n');
}

/**
 * Everything the writing is held to, from the data alone.
 * `outcome` is the variable that defines the condition studied.
 */
export function studyFacts(dataset, outcome, roles = {}) {
  const all = runAll(dataset, outcome, roles);
  const { levels } = levelsOf(dataset, outcome);
  const yes = levels[levels.length - 1];
  const k = dataset.records.filter((r) => String(r.values[outcome]) === yes).length;
  const n = dataset.records.length;
  const ci = wilson(k, n);
  const prevalence = { label: yes, k, n, pct: pct(k, n), low: ci ? Number(ci.low.toFixed(1)) : null, high: ci ? Number(ci.high.toFixed(1)) : null };
  const descriptive = [];
  for (const f of dataset.fields) {
    if (f.name === outcome || !/choice|category|binary|yesno/.test(f.type) || !(f.type === 'yesno' || (f.options || []).length)) continue;
    const { levels: lv } = levelsOf(dataset, f.name);
    const counts = lv.map((l) => ({ level: l, k: dataset.records.filter((r) => String(r.values[f.name]) === l).length }));
    descriptive.push({ field: f.label, counts: counts.map((c) => ({ ...c, pct: pct(c.k, n) })) });
  }
  const tables = analysisTables(dataset, outcome, all.rows);
  const sentences = resultsSentences({ prevalence, descriptive, rows: all.rows.map((r) => (r.primary && all.model?.direction ? { ...r, model: all.model.direction } : r)), n });
  const text = [sentences.join(' '), tables].join('\n\n');
  return { n, outcome: all.outcome.label, prevalence, descriptive, rows: all.rows, skipped: all.skipped, tables, sentences, text, allowed: allowedFrom(text) };
}

/** The results, written by code from the analysis: one sentence per fact. */
export function resultsSentences({ prevalence, descriptive = [], rows = [], n }) {
  const out = [];
  const p = prevalence;
  out.push(`Of the ${n} participants studied, ${p.k} (${p.pct}%; 95% CI ${p.low} to ${p.high}%) had ${lowerFirst(p.label)}.`);
  for (const d of descriptive.slice(0, 6)) {
    out.push(`By ${lowerFirst(d.field)}: ${d.counts.map((c) => `${c.level} ${c.k} (${c.pct}%)`).join(', ')}.`);
  }
  for (const r of rows) {
    if (r.error || !r.direction) continue;
    out.push(String(r.direction).replace(/\s+/g, ' ').trim());
    // The weight-adjusted result the analysis shows beside a per-kg measure goes with it, so the
    // writing cannot keep a finding that adjustment changes (before test, 22 Dec 2026: the AI
    // interpretation kept a finding the adjusted result on the same card no longer supported).
    if (r.adjusted) out.push(String(r.adjusted).replace(/^\W+/, '').replace(/\s+/g, ' ').trim());
    if (r.model) out.push(r.model);
  }
  return out;
}

/**
 * The results an abstract carries, by code: the prevalence, then each finding that
 * passed p < 0.05 with its adjusted result where the analysis gives one.
 */
export function keyResults(facts) {
  const out = [facts.sentences[0]];
  for (const r of facts.rows || []) {
    if (r.error || !r.direction || !(Number(r.p) < 0.05)) continue;
    out.push(String(r.direction).replace(/\s+/g, ' ').trim());
    if (r.adjusted) out.push(String(r.adjusted).replace(/^\W+/, '').replace(/\s+/g, ' ').trim());
  }
  return out.join(' ');
}

/* ---------- the sources ---------- */

const stems = (t) => [...new Set(String(t || '').toLowerCase().match(/\p{L}{4,}/gu) || [])].map((w) => w.slice(0, 6));

/**
 * The sources the writing may cite: the paper's own reference list, each with
 * its abstract when one was found. `abstracts` maps reference index to text.
 */
export function sourcesFrom(referencesText, abstracts = {}) {
  return parseReferenceList(referencesText).map((r, i) => {
    const abs = String(abstracts[r.index] || abstracts[i + 1] || '').trim();
    return { id: `S${i + 1}`, index: r.index, first: r.first, year: r.year, raw: r.raw, abstract: abs, text: abs || r.raw };
  });
}

/** Sources ranked for a piece of text by shared word stems, on the device. Code, not a model. */
export function rankSources(query, sources = [], k = 10, { needAbstract = true } = {}) {
  const want = new Set(stems(query));
  return sources
    .filter((s) => !needAbstract || s.abstract)
    .map((s) => {
      const have = stems(`${s.raw} ${s.abstract}`);
      const hits = have.filter((w) => want.has(w)).length;
      return { s, score: hits / Math.sqrt(have.length + 8) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.s.index - b.s.index)
    .slice(0, k)
    .map((x) => x.s);
}

const sourceBlock = (sources, chars = 1400) => sources.map((s) => `[${s.id}] ${s.raw.slice(0, 300)}\n${s.abstract ? `Abstract: ${s.abstract.slice(0, chars)}` : '(no abstract held)'}`).join('\n\n');

/* ---------- the prompts ---------- */

const RULES = [
  'Use only the numbers given here. Do not round them differently, do not add any number, percentage, year or count that is not written here.',
  'Cite only the sources listed, by their marker, such as [S3]. Never cite anything else, and never invent an author, a year or a finding.',
  'Say what a source found only when its own text above says so.',
  'This is a cross-sectional study: write "was associated with" or "was more common in", never "caused", "led to", "resulted in", "due to" or "proves".',
  'Keep each direction exactly as the results state it: if a group had more of something, do not write that it had less.',
].map((r, i) => `${i + 1}. ${r}`).join('\n');

/** Small model: join the code-written result sentences into readable paragraphs. */
export function linkingPrompt(sentences = []) {
  return [
    'Join these result sentences into two or three readable paragraphs for the Results section of a paper.',
    'Add only short linking words between them. Keep every sentence\'s figures, groups, p values and direction exactly as written. Do not interpret, explain or compare with other studies.',
    RULES,
    'Return only the paragraphs.',
    '--- RESULT SENTENCES ---',
    sentences.join('\n'),
  ].join('\n\n');
}

/** Capable model: the introduction, from the paper's own sources. */
export function introductionPrompt({ title, objectives, setting, sources }) {
  return [
    `Write the Introduction of a journal paper titled "${title}". About 400 words, in three or four paragraphs: the problem and its size globally and in ${setting}, what earlier studies show, the gap, and the objectives.`,
    RULES,
    `--- OBJECTIVES (the researcher's own) ---\n${objectives}`,
    `--- SOURCES YOU MAY CITE ---\n${sourceBlock(sources)}`,
    'Return only the introduction text.',
  ].join('\n\n');
}

/** Capable model: the literature review by theme, from the paper's own sources. */
export function literaturePrompt({ title, sources }) {
  return [
    `Write a literature review for the paper "${title}", by theme and not study by study: where the studies agree and differ, what studies from Sudan and the region add, how strong the evidence is, and the gap it leaves. About 500 words.`,
    RULES,
    `--- SOURCES YOU MAY CITE ---\n${sourceBlock(sources)}`,
    'Return only the review text.',
  ].join('\n\n');
}

/** Capable model: discussion and recommendations in one call, so both read the same results. */
export function discussionPrompt({ title, objectives, results, setting, design = 'cross-sectional', sources }) {
  return [
    `Write the Discussion and the Recommendations of the ${design} study "${title}", set in ${setting}.`,
    'Discussion, about 600 words: open with the main findings in the order of the objectives; compare each with the sources below, saying where they agree or differ and the likely reasons; then a paragraph of strengths and limitations, naming the direction of any bias; then what the findings mean in practice.',
    'Then a heading "Recommendations" with four to six numbered recommendations, each naming who should act (for example the ministry, the centre, caregivers, researchers) and following directly from a finding above. Recommend nothing the results do not support.',
    RULES,
    `--- OBJECTIVES ---\n${objectives}`,
    `--- RESULTS (from the analysis; every number you use must be one of these) ---\n${results}`,
    `--- SOURCES YOU MAY CITE ---\n${sourceBlock(sources, 1100)}`,
    'Return only the Discussion, then the Recommendations.',
  ].join('\n\n');
}

/** Small model: the abstract, assembled from what is already written. */
export function abstractPrompt({ title, background, methods, results, conclusion, words = 250 }) {
  return [
    `Write the structured abstract of "${title}" with the headings Background, Methods, Results and Conclusions, ${words} words at most in all: about ${Math.round(words * 0.15)} words for Background, ${Math.round(words * 0.2)} for Methods, ${Math.round(words * 0.45)} for Results and ${Math.round(words * 0.2)} for Conclusions.`,
    'Assemble it from the text below; add nothing that is not there. An abstract cites no sources: leave out every [S#] marker. Write a Conclusions section from the conclusion given.',
    RULES,
    `--- BACKGROUND ---\n${background}`,
    `--- METHODS ---\n${methods}`,
    `--- RESULTS ---\n${results}`,
    `--- CONCLUSION ---\n${conclusion}`,
    'Return only the abstract.',
  ].join('\n\n');
}

/** Capable model: rewrite the methods to close STROBE gaps without inventing study details. */
export function methodRepairPrompt({ methods, missing = [] }) {
  return [
    'Rewrite the Methods below so that it reports these STROBE items, which a check found missing:',
    missing.map((m) => `- ${m.n}: ${m.en}`).join('\n'),
    'Use only facts already in the Methods. Where an item needs a fact the text does not give (for example how missing data were handled), write a placeholder in square brackets, such as [to fill: how missing data were handled], instead of inventing it. Keep every number, date, place and test exactly as written, and keep the order of the sections.',
    `--- METHODS ---\n${methods}`,
    'Return only the rewritten Methods.',
  ].join('\n\n');
}

/** Small model: grammar and flow only. */
export function languageRepairPrompt(text) {
  return [
    'Correct the grammar, spelling and flow of the text below for a journal paper. Keep every fact, number, citation marker, name and technical term exactly as written. Do not add or remove any claim. Keep about the same length.',
    'Return only the corrected text.',
    `--- TEXT ---\n${text}`,
  ].join('\n\n');
}

/** Small model: one published paper in three sentences. */
export function paperSummaryPrompt(source) {
  return [
    'Summarise this published study in three sentences: who was studied and where, what was measured, and the main finding with its numbers. Use only the text below.',
    `--- ${source.raw.slice(0, 300)} ---\n${source.abstract}`,
  ].join('\n\n');
}

/* ---------- after a model answers ---------- */

/** The [S#] markers a text uses, and any that are not in the list. */
export function markersIn(text, sources = []) {
  const ids = new Set(sources.map((s) => s.id));
  const used = [...String(text || '').matchAll(/\[\s*(S\d+(?:\s*[,–-]\s*S?\d+)*)\s*\]/g)].flatMap((m) => m[1].split(/\s*[,–-]\s*/).map((x) => (x.startsWith('S') ? x : `S${x}`)));
  return { used: [...new Set(used)], unknown: [...new Set(used.filter((u) => !ids.has(u)))] };
}

/** A text's numbers that the facts and the sources do not hold. */
export function strayNumbers(text, allowed, sources = []) {
  const allow = new Set(allowed);
  for (const s of sources) for (const x of numbersIn(`${s.raw} ${s.abstract}`)) allow.add(x);
  const plain = String(text || '').replace(/\[\s*S\d+[^\]]*\]/g, ' ').replace(/^\s*\d+[.)]\s/gm, ' ');
  return [...numbersIn(plain)].filter((x) => !allow.has(x));
}
