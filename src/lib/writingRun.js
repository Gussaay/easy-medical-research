// The tiered writing pipeline run on one paper and its data, from start to end:
// code where code can do it, the model tasks through `call(taskId, prompt)`
// (the server's aiWrite in the app, the gateway in scripts/writing-eval), and
// every model answer held to the analysis and the sources by writingScore.js.
// The same steps as scripts/writing-eval/run.mjs "after", so the app and the
// measurement run one pipeline.

import { splitSections } from './manuscript.js';
import { keyResults, studyFacts, sourcesFrom, rankSources, linkingPrompt, introductionPrompt, literaturePrompt, discussionPrompt, abstractPrompt, methodRepairPrompt, languageRepairPrompt, paperSummaryPrompt, markersIn, strayNumbers } from './paperWriter.js';
import { scoreWriting } from './writingScore.js';
import { checklistSplit } from './checklistpass.js';
import { countWords } from './wordcount.js';
import { numbersIn } from './numberGuard.js';
import { parseReferenceList } from './thesisWriting.js';

// The deployed rules pass of the reporting checklist, not a new one.
export const STROBE = 'STROBE (observational)';
export const strobeOf = (text) => { const s = checklistSplit(STROBE, text, null); return { found: s.found.length, of: s.items.length, missing: s.missing.map((i) => i.n) }; };

const clean = (t) => String(t || '').replace(/\d+\s*\|\s*P a g e/g, ' ');
const stripPlaceholders = (t) => String(t || '').replace(/\[(to fill|DECIDE|STATE)[^\]]*\]/gi, ' ');
export const recsIn = (text) => {
  const m = String(text || '').split(/\n\s*#*\s*\**\s*Recommendations?\b[^\n]*\n/i);
  return m.length > 1 ? (m[1].match(/^\s*(\d+[.)]|[-•*])\s+/gm) || []).length : 0;
};
export const sameNumbers = (a, b) => { const x = numbersIn(a); const y = numbersIn(b); return { lost: [...x].filter((n) => !y.has(n)), added: [...y].filter((n) => !x.has(n)) }; };

/**
 * Abstracts for the paper's own reference list, read the way the app's citation
 * check reads them (sources.js referenceTexts: OpenAlex by DOI, then Europe PMC,
 * OpenAlex by title and Crossref), so one slow or unreachable service does not
 * leave the writing with no sources. Returns { index: abstract }.
 */
export async function referenceAbstracts(refsText, { onProgress = () => {} } = {}) {
  const { referenceTexts } = await import('./sources.js');
  const refs = parseReferenceList(refsText).map((r) => ({
    number: r.index,
    raw: r.raw,
    doi: (r.raw.match(/10\.\d{4,9}\/[^\s,;]+/) || [])[0]?.replace(/[.)]$/, '') || '',
    title: (r.raw.split(/\.\s+/)[1] || '').trim(),
  }));
  const { sources } = await referenceTexts(refs, { onProgress, fullTexts: 0 });
  return Object.fromEntries(sources.filter((x) => x.text).map((x) => [x.number, String(x.text).slice(0, 4000)]));
}

/**
 * Runs the pipeline. `call(taskId, prompt)` returns the model's text.
 * `onStep(id, entry)` is told as each task finishes.
 */
export async function runWritingPipeline({ paperText, dataset, outcome, title = '', setting = '', abstracts = {}, call, onStep = () => {} }) {
  const sections = splitSections(paperText);
  const facts = studyFacts(dataset, outcome);
  const sources = sourcesFrom(sections.references || '', abstracts);
  const objectives = clean(sections.objectives).trim();
  const base = { allowed: facts.allowed, tables: facts.tables };
  const T = { tasks: {}, study: { n: facts.n, prevalence: facts.prevalence, sources: sources.length, withAbstract: sources.filter((s) => s.abstract).length, title } };
  const calls = {};
  const ask = async (id, prompt) => { calls[id] = (calls[id] || 0) + 1; return call(id, prompt); };
  const put = (id, entry) => { T.tasks[id] = { calls: calls[id] || 0, ...entry }; onStep(id, T.tasks[id]); };
  const attempt = async (id, fn) => { try { await fn(); } catch (e) { put(id, { how: 'failed', error: String(e?.message || e).slice(0, 300) }); } };
  const problemsOf = (srcs) => (text) => {
    const p = [];
    const stray = strayNumbers(text, facts.allowed, srcs);
    if (stray.length) p.push(`- These numbers are not in the results or the sources: ${stray.join(', ')}.`);
    const unknown = markersIn(text, srcs).unknown;
    if (unknown.length) p.push(`- These markers are not in the source list: ${unknown.join(', ')}.`);
    const sc = scoreWriting(text, { ...base, sources: srcs });
    if (sc.direction.wrong.length) p.push(`- These sentences state a direction the results contradict: ${sc.direction.wrong.join(' | ')}`);
    if (sc.overclaim.sentences.length) p.push(`- These sentences claim cause or certainty: ${sc.overclaim.sentences.join(' | ')}`);
    return p.join('\n');
  };
  const retryOnce = async (id, prompt, problems) => {
    let text = await ask(id, prompt);
    const bad = problems(text);
    if (bad) text = await ask(id, `${prompt}\n\nYour last version had these problems. Fix them and return the whole text again:\n${bad}\n\n--- YOUR LAST VERSION ---\n${text}`);
    return text;
  };

  const split = checklistSplit(STROBE, paperText, null);
  put('methodCheck', { how: 'code: the deployed STROBE rules pass', ruleFound: strobeOf(paperText) });
  put('analysis', { how: 'code (analysisplus.js), unchanged' });
  put('resultsNumbers', { how: 'code: one sentence per analysis result', text: facts.sentences.join(' '), score: scoreWriting(facts.sentences.join(' '), base) });

  let results = facts.sentences.join(' ');
  await attempt('linking', async () => {
    const text = await retryOnce('linking', linkingPrompt(facts.sentences), problemsOf([]));
    const sc = scoreWriting(text, base);
    const kept = sc.numbers.stray.length === 0 && sc.direction.wrong.length === 0;
    if (kept) results = text;
    put('linking', { how: `small model, checked; ${kept ? 'kept' : 'rejected, code sentences used'}`, text, score: sc, kept });
  });
  const discussionSources = rankSources(`${facts.sentences.join(' ')} ${title} ${objectives}`, sources, 12);
  const introSources = rankSources(`${title} ${objectives} ${setting}`, sources, 12);
  put('passages', { how: 'code: sources ranked on the device', withAbstract: T.study.withAbstract, of: sources.length });
  await attempt('paperSummary', async () => {
    const picks = sources.filter((s) => s.abstract).slice(0, 3);
    const outs = [];
    for (const s of picks) outs.push(await ask('paperSummary', paperSummaryPrompt(s)));
    put('paperSummary', { how: 'small model', text: outs.join('\n\n---\n\n'), score: scoreWriting(outs.join('\n'), { allowed: new Set(), sources: picks }) });
  });
  let intro = '';
  await attempt('introduction', async () => {
    intro = await retryOnce('introduction', introductionPrompt({ title, objectives, setting, sources: introSources }), problemsOf(introSources));
    put('introduction', { how: "capable tier, from the paper's own sources, checked", text: intro, score: scoreWriting(intro, { ...base, sources }) });
  });
  await attempt('literature', async () => {
    const text = await retryOnce('literature', literaturePrompt({ title, sources: introSources }), problemsOf(introSources));
    put('literature', { how: "capable tier, from the paper's own sources, checked", text, score: scoreWriting(text, { ...base, sources }) });
  });
  let disc = '';
  await attempt('discussion', async () => {
    disc = await retryOnce('discussion', discussionPrompt({ title, objectives, results: `${facts.sentences.join('\n')}\n\n${facts.tables}`, setting, sources: discussionSources }), problemsOf(discussionSources));
    put('discussion', { how: 'capable tier, discussion and recommendations in one call, checked', text: disc, score: scoreWriting(disc, { ...base, sources }), recommendations: recsIn(disc) });
  });
  const methodsText = clean(sections.methods).trim();
  let repaired = methodsText;
  await attempt('methodRepair', async () => {
    const missing = split.missing.filter((i) => ['4', '5', '6', '7', '8', '9', '10', '11', '12', '12a', '12b', '12c', '12d', '12e', '22'].includes(String(i.n)));
    const text = await ask('methodRepair', methodRepairPrompt({ methods: methodsText, missing }));
    repaired = text;
    put('methodRepair', { how: 'capable tier, placeholders where the paper is silent', text, score: scoreWriting(stripPlaceholders(text), { allowed: numbersIn(methodsText) }), strobe: strobeOf(paperText.replace(methodsText, stripPlaceholders(text))), placeholders: (text.match(/\[(DECIDE|to fill)/gi) || []).length });
  });
  await attempt('abstract', async () => {
    // The parts the abstract is built from, cut down by code: no citations, the discussion's
    // closing paragraph as the conclusion, and only the results that carry a finding.
    const noCites = (t) => String(t || '').replace(/\s*\[S\d+(?:\s*[,–-]\s*S?\d+)*\]/g, '');
    const paras = (t) => String(t || '').split(/\n\s*\n/).map((x) => x.replace(/^[\s*#-]+$/gm, '').trim()).filter((x) => x.length > 40);
    const conclusion = paras(disc.split(/\n\s*#*\s*\**\s*Recommendations?/i)[0]).slice(-1)[0] || '';
    const background = noCites(paras(intro)[0] || objectives).split(/(?<=\.)\s+/).slice(0, 3).join(' ');
    const prompt = abstractPrompt({ title, background, methods: stripPlaceholders(repaired).slice(0, 1500), results: keyResults(facts), conclusion: noCites(conclusion) });
    let text = await ask('abstract', prompt);
    // Up to two more tries for the length and the numbers; what is still over is reported, not cut.
    for (let i = 0; i < 2 && (countWords(text) > 250 || strayNumbers(text, facts.allowed).length); i += 1) {
      const stray = strayNumbers(text, facts.allowed);
      text = await ask('abstract', `${prompt}\n\nYour last version was ${countWords(text)} words${stray.length ? ` and had numbers not in the text (${stray.join(', ')})` : ''}. Return it again in 230 words or fewer, with only the numbers given.\n\n${text}`);
    }
    put('abstract', { how: 'small model, assembled from the written parts, word limit and number check', text, score: scoreWriting(text, { ...base, wordLimit: 250 }) });
  });
  put('citationCheck', { how: 'code: every citation held to its source' });
  const langInput = clean(sections.discussion).split(/\s+/).slice(0, 450).join(' ');
  await attempt('languageRepair', async () => {
    let text = await ask('languageRepair', languageRepairPrompt(langInput));
    const n = sameNumbers(langInput, text);
    if (n.lost.length || n.added.length) text = await ask('languageRepair', `${languageRepairPrompt(langInput)}\n\nYour last version changed numbers (lost ${n.lost.join(', ') || 'none'}, added ${n.added.join(', ') || 'none'}). Keep every number as written.`);
    put('languageRepair', { how: 'small model, number check', text, numbers: sameNumbers(langInput, text), lengthRatio: Number((countWords(text) / Math.max(1, countWords(langInput))).toFixed(2)) });
  });
  return T;
}
