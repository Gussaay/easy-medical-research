// Before/after measurement of the paper-writing pipeline on one paper and its
// data (Dr Qusay, 22 Dec 2026: "check the quality before and after, use Malaz
// paper"). Runs in GitHub Actions only, because the sandbox has no model keys.
//
//   MODE=before  the app as it is today: the real ai.js functions, on the
//                researcher's-own-Gemini-key route, with the paid key standing
//                in for a researcher's key so no unpublished data goes to a free
//                tier. The router (aiRouter.js) picks the model, as in the app.
//   MODE=after   the tiered pipeline: code where code can do it, a small paid
//                model for the short checked jobs, Claude for the writing that
//                needs judgement, all through the gateway (functions/gateway.js).
//
// Input: INPUT_DIR holds paper.txt (the PDF's text) and data.sav. Nothing from
// them is printed: the full result is written to OUT and sealed by the workflow
// before it reaches the public log. The log shows only counts.
//
// Spend: SPEND_CAP_USD (default 2.5) per run. Usage is read from each answer and
// priced from PRICES below; a call that would start past the cap is refused.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const L = (f) => join(ROOT, 'src/lib', f);
const MODE = process.env.MODE || 'before';
const INPUT = process.env.INPUT_DIR || '/tmp/writing-eval-input';
const OUT = process.env.OUT || join(ROOT, 'out/writing-eval');
const CAP = Number(process.env.SPEND_CAP_USD || 2.5);
const PAID_GEMINI = process.env.GEMINI_PAID_KEY || '';
const MOCK = process.env.MOCK === '1';

// Price per million tokens, in dollars (input, output). Claude from Anthropic's
// published table; Gemini figures are estimates until the bill confirms them.
const PRICES = {
  'claude-opus-5-5': [4, 20],
  'gemini-3.5-flash': [0.3, 2.5],
  'gemini-flash-latest': [0.3, 2.5],
  'gemini-3.5-flash-lite': [0.1, 0.4],
  'gemini-flash-lite-latest': [0.1, 0.4],
};

const ledger = { usd: 0, calls: [], refused: 0 };
const price = (model, inT, outT) => { const [a, b] = PRICES[model] || [1, 5]; return (inT * a + outT * b) / 1e6; };
function charge(task, model, inT, outT, ms) {
  const usd = price(model, inT, outT);
  ledger.usd += usd;
  ledger.calls.push({ task, model, in: inT, out: outT, usd: Number(usd.toFixed(5)), ms });
}
function guard() {
  if (ledger.usd >= CAP) { ledger.refused += 1; const e = new Error(`spend cap ${CAP} reached`); e.code = 'cap'; throw e; }
}

const { loadSav } = await import('./load.mjs');
const { splitSections } = await import(L('manuscript.js'));
const { studyFacts, sourcesFrom, rankSources, linkingPrompt, introductionPrompt, literaturePrompt, discussionPrompt, abstractPrompt, methodRepairPrompt, languageRepairPrompt, paperSummaryPrompt, markersIn, strayNumbers } = await import(L('paperWriter.js'));
const { scoreWriting } = await import(L('writingScore.js'));
const { checklistSplit } = await import(L('checklistpass.js'));
// The deployed rules pass of the reporting checklist (checklistpass.js, fixes.js), not a new one.
const STROBE = 'STROBE (observational)';
const strobeOf = (text) => { const s = checklistSplit(STROBE, text, null); return { found: s.found.length, of: s.items.length, missing: s.missing.map((i) => i.n) }; };
const { routeOf } = await import(L('writingTiers.js'));
const { runThrough } = await import(join(ROOT, 'functions/gateway.js'));
const { countWords } = await import(L('wordcount.js'));
const { numbersIn } = await import(L('numberGuard.js'));

/* ---------- the study ---------- */

const paperText = readFileSync(join(INPUT, 'paper.txt'), 'utf8');
const sections = splitSections(paperText);
const dataset = loadSav(readFileSync(join(INPUT, 'data.sav')));
const facts = studyFacts(dataset, process.env.OUTCOME || 'diagnosis');
const title = (process.env.TITLE || paperText.split('\n').map((l) => l.trim()).filter(Boolean).slice(1, 3).join(' ')).replace(/\s+/g, ' ').trim();
const setting = process.env.SETTING || '';
const objectives = String(sections.objectives || '').replace(/\d+\s*\|\s*P a g e/g, '').trim();

/* ---------- the sources: the paper's own references, with abstracts ---------- */

mkdirSync(OUT, { recursive: true });
const absFile = join(OUT, 'abstracts.json');
async function abstractsFor(refsText) {
  if (existsSync(absFile)) return JSON.parse(readFileSync(absFile, 'utf8'));
  const { parseReferenceList } = await import(L('thesisWriting.js'));
  const out = {};
  if (MOCK) return out;
  for (const r of parseReferenceList(refsText)) {
    const doi = (r.raw.match(/10\.\d{4,9}\/[^\s,;]+/) || [])[0]?.replace(/[.)]$/, '');
    const titleGuess = (r.raw.split(/\.\s+/)[1] || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim();
    const q = doi ? `DOI:"${doi}"` : titleGuess.length > 20 ? `TITLE:"${titleGuess.slice(0, 180)}"` : '';
    if (!q) continue;
    try {
      const res = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&resultType=core&format=json&pageSize=1`);
      const j = await res.json();
      const hit = j?.resultList?.result?.[0];
      if (hit?.abstractText) out[r.index] = String(hit.abstractText).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    } catch { /* not found is fine: the source stays reference-only */ }
  }
  writeFileSync(absFile, JSON.stringify(out));
  return out;
}
const sources = sourcesFrom(sections.references || '', await abstractsFor(sections.references || ''));

/* ---------- model calls ---------- */

async function gemini(model, prompt, key, task) {
  guard();
  if (MOCK) { charge(task, model, prompt.length / 4, 300, 0); return { text: `[mock ${task}] ${facts.sentences[0]}`, usage: {} }; }
  const t0 = Date.now();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, seed: 20261217 } }),
  });
  if (!res.ok) { const e = new Error(`gemini ${res.status}`); e.status = res.status; e.retryAfter = res.headers.get('retry-after'); throw e; }
  const data = await res.json();
  const u = data.usageMetadata || {};
  charge(task, model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), Date.now() - t0);
  return { text: (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim() };
}

let anthropic = null;
async function claude(model, prompt, task) {
  guard();
  if (MOCK) { charge(task, model, prompt.length / 4, 900, 0); return { text: `[mock ${task}] ${facts.sentences[0]} [S1]\n\nRecommendations\n1. x` }; }
  if (!anthropic) {
    const { default: Anthropic } = await import(join(ROOT, 'functions/node_modules/@anthropic-ai/sdk/index.mjs')).catch(() => import('@anthropic-ai/sdk'));
    anthropic = new Anthropic();
  }
  const t0 = Date.now();
  try {
    // The same request shape as the server's aiClaude (functions/index.js).
    const r = await anthropic.beta.messages.create({
      model, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'medium' }, messages: [{ role: 'user', content: prompt }],
    });
    charge(task, model, r.usage?.input_tokens || 0, r.usage?.output_tokens || 0, Date.now() - t0);
    if (r.stop_reason === 'refusal') throw Object.assign(new Error('refused'), { status: 'refusal' });
    return { text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim() };
  } catch (e) {
    if (e?.status === 429) e.retryAfter = e?.headers?.['retry-after'];
    throw e;
  }
}

const KEYS = [
  ...(PAID_GEMINI || MOCK ? [{ id: 'gemini-paid', provider: 'gemini', cls: 'paid' }] : []),
  ...(process.env.ANTHROPIC_API_KEY || MOCK ? [{ id: 'claude', provider: 'claude', cls: 'paid' }] : []),
];
const box = { state: {} };
/** One task through the gateway, as the app's server would send it. */
async function viaGateway(taskId, prompt) {
  const route = routeOf(taskId);
  const out = await runThrough({
    task: route, keys: KEYS, box,
    call: (key) => (key.provider === 'claude' ? claude(route.model, prompt, taskId) : gemini(route.model, prompt, PAID_GEMINI, taskId)),
  });
  return out.text;
}

/* ---------- scoring ---------- */

const T = { tasks: {} };
const base = { allowed: facts.allowed, tables: facts.tables };
const stripPlaceholders = (t) => String(t || '').replace(/\[(to fill|DECIDE|STATE)[^\]]*\]/gi, ' ');
function record(id, how, text, extra = {}) {
  const calls = ledger.calls.filter((c) => c.task === id);
  T.tasks[id] = { how, text, calls: calls.length, usd: Number(calls.reduce((a, c) => a + c.usd, 0).toFixed(4)), ...extra };
  const s = T.tasks[id].score;
  console.log(`${id}: ${how}; calls ${calls.length}; numbers stray ${s?.numbers?.stray?.length ?? '-'}; direction wrong ${s?.direction?.wrong?.length ?? '-'}; cites ${s?.citations?.cites ?? '-'} known ${s?.citations?.known ?? '-'} supported ${s?.citations?.supported ?? '-'}; overclaim ${s?.overclaim?.sentences?.length ?? '-'}`);
}
async function attempt(id, fn) {
  try { await fn(); } catch (e) { T.tasks[id] = { how: 'failed', error: String(e.message || e).slice(0, 300), calls: ledger.calls.filter((c) => c.task === id).length }; console.log(`${id}: failed (${String(e.code || e.status || 'error')})`); }
}
const recsIn = (text) => {
  const m = String(text || '').split(/\n\s*#*\s*\**\s*Recommendations?\b[^\n]*\n/i);
  return m.length > 1 ? (m[1].match(/^\s*(\d+[.)]|[-•*])\s+/gm) || []).length : 0;
};
const sameNumbers = (a, b) => { const x = numbersIn(a); const y = numbersIn(b); return { lost: [...x].filter((n) => !y.has(n)), added: [...y].filter((n) => !x.has(n)) }; };

const discussionSources = rankSources(`${facts.sentences.join(' ')} ${title} ${objectives}`, sources, 12);
const introSources = rankSources(`${title} ${objectives} ${setting}`, sources, 12);
const langInput = String(sections.discussion || '').replace(/\d+\s*\|\s*P a g e/g, ' ').split(/\s+/).slice(0, 450).join(' ');
const methodsText = String(sections.methods || '').replace(/\d+\s*\|\s*P a g e/g, ' ').trim();
const strobeBefore = strobeOf(paperText);

/* ---------- BEFORE: the app as it is ---------- */

async function before() {
  const store = await import(L('store.js'));
  store.setStore('settings', { ...(store.getStore('settings', {}) || {}), geminiKey: PAID_GEMINI || 'mock', aiProvider: ['gemini'], lang: 'en' });
  // Read the usage off every Gemini answer the app's own code receives.
  const realFetch = globalThis.fetch;
  let current = 'before';
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('generativelanguage.googleapis.com')) return realFetch(url, init);
    guard();
    const model = (String(url).match(/models\/([^:]+):/) || [])[1] || '';
    if (MOCK) { charge(current, model, 1000, 300, 0); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: `[mock ${current}] ${facts.sentences[0]}` }] } }] }), { status: 200 }); }
    const t0 = Date.now();
    const res = await realFetch(url, init);
    const body = await res.clone().json().catch(() => ({}));
    const u = body.usageMetadata || {};
    if (res.ok) charge(current, model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), Date.now() - t0);
    else ledger.calls.push({ task: current, model, failed: res.status });
    return res;
  };
  const ai = await import(L('ai.js'));
  const { promptFor } = await import(L('promptLibrary.js'));
  const run = async (id, fn) => { current = id; await attempt(id, fn); };

  await run('methodCheck', async () => {
    const text = await ai.checklistReview(paperText, 'STROBE (cross-sectional)');
    record('methodCheck', 'model reads the first 30,000 characters (checklistReview)', text, { readChars: Math.min(30000, paperText.length), paperChars: paperText.length, ruleFound: strobeBefore });
  });
  T.tasks.analysis = { how: 'code (analysisplus.js), unchanged', calls: 0, usd: 0, check: facts.rows.find((r) => /mean amount of milk\/day/i.test(r.field.label))?.p };
  await run('resultsNumbers', async () => {
    const text = await ai.interpretResult(facts.text, title);
    record('resultsNumbers', 'model interprets the analysis (interpretResult)', text, { score: scoreWriting(text, base) });
  });
  T.tasks.linking = { how: 'no separate step: part of the model-written results', calls: 0, usd: 0 };
  for (const [id, sec] of [['introduction', 'introduction'], ['literature', 'literature']]) {
    await run(id, async () => {
      const text = await ai.ask(promptFor(sec, { topic: title, setting }));
      record(id, 'Prompt Library prompt, no sources given (the app hands it out for any AI)', text, { score: scoreWriting(text, { ...base, sources }) });
    });
  }
  await run('discussion', async () => {
    const text = await ai.ask(`${promptFor('discussion', { topic: title, setting })}\n\nMY MAIN FINDINGS:\n${facts.sentences.join('\n')}`);
    record('discussion', 'Prompt Library prompt with the findings pasted; recommendations not asked for', text, { score: scoreWriting(text, { ...base, sources }), recommendations: recsIn(text) });
  });
  await run('abstract', async () => {
    const text = await ai.abstractAndTitles(paperText);
    const abs = (text.split(/\*\*\s*Three title/i)[0] || text);
    record('abstract', 'model reads the first 30,000 characters (abstractAndTitles)', abs, { score: scoreWriting(abs, { ...base, wordLimit: 250 }) });
  });
  await run('paperSummary', async () => {
    const picks = sources.filter((s) => s.abstract).slice(0, 3);
    const outs = [];
    for (const s of picks) outs.push(await ai.summarizePaper({ title: s.raw.slice(0, 200), abstract: s.abstract, authors: s.first, year: s.year }));
    record('paperSummary', 'summarizePaper', outs.join('\n\n---\n\n'), { score: scoreWriting(outs.join('\n'), { allowed: new Set(), sources: picks }) });
  });
  await run('methodRepair', async () => {
    const text = await ai.enhanceProposal(methodsText);
    const cov = strobeOf(paperText.replace(methodsText, stripPlaceholders(text)));
    record('methodRepair', 'enhanceProposal on the Methods', text, { score: scoreWriting(stripPlaceholders(text), { allowed: numbersIn(methodsText) }), strobe: cov, placeholders: (text.match(/\[(DECIDE|to fill)/gi) || []).length });
  });
  await run('languageRepair', async () => {
    const text = await ai.humanize(langInput, 'formal academic');
    record('languageRepair', 'humanize', text, { numbers: sameNumbers(langInput, text), lengthRatio: Number((countWords(text) / countWords(langInput)).toFixed(2)) });
  });
  T.tasks.citationCheck = { how: 'Crossref match of the reference list (unchanged); no claim-support check on written text', calls: 0, usd: 0 };
  globalThis.fetch = realFetch;
}

/* ---------- AFTER: the tiered pipeline ---------- */

async function retryOnce(id, prompt, problems) {
  let text = await viaGateway(id, prompt);
  const bad = problems(text);
  if (bad) text = await viaGateway(id, `${prompt}\n\nYour last version had these problems. Fix them and return the whole text again:\n${bad}\n\n--- YOUR LAST VERSION ---\n${text}`);
  return text;
}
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

async function after() {
  const split = checklistSplit(STROBE, paperText, null);
  T.tasks.methodCheck = { how: 'code: the deployed STROBE rules pass alone (no model judging)', calls: 0, usd: 0, ruleFound: strobeOf(paperText) };
  T.tasks.analysis = { how: 'code (analysisplus.js), unchanged', calls: 0, usd: 0, check: facts.rows.find((r) => /mean amount of milk\/day/i.test(r.field.label))?.p };
  T.tasks.resultsNumbers = { how: 'code: one sentence per analysis result', calls: 0, usd: 0, text: facts.sentences.join(' '), score: scoreWriting(facts.sentences.join(' '), base) };
  let results = facts.sentences.join(' ');
  await attempt('linking', async () => {
    const text = await retryOnce('linking', linkingPrompt(facts.sentences), problemsOf([]));
    const sc = scoreWriting(text, base);
    const kept = sc.numbers.stray.length === 0 && sc.direction.wrong.length === 0;
    if (kept) results = text;
    record('linking', `small model, checked; ${kept ? 'kept' : 'rejected, code sentences used'}`, text, { score: sc, kept });
  });
  T.tasks.passages = { how: 'code: sources ranked on the device', calls: 0, usd: 0, discussion: discussionSources.map((s) => s.id), introduction: introSources.map((s) => s.id), withAbstract: sources.filter((s) => s.abstract).length, of: sources.length };
  await attempt('paperSummary', async () => {
    const picks = sources.filter((s) => s.abstract).slice(0, 3);
    const outs = [];
    for (const s of picks) outs.push(await viaGateway('paperSummary', paperSummaryPrompt(s)));
    record('paperSummary', 'small model', outs.join('\n\n---\n\n'), { score: scoreWriting(outs.join('\n'), { allowed: new Set(), sources: picks }) });
  });
  let intro = '';
  await attempt('introduction', async () => {
    intro = await retryOnce('introduction', introductionPrompt({ title, objectives, setting, sources: introSources }), problemsOf(introSources));
    record('introduction', 'capable model, from the paper\'s own sources, checked', intro, { score: scoreWriting(intro, { ...base, sources }) });
  });
  await attempt('literature', async () => {
    const text = await retryOnce('literature', literaturePrompt({ title, sources: introSources }), problemsOf(introSources));
    record('literature', 'capable model, from the paper\'s own sources, checked', text, { score: scoreWriting(text, { ...base, sources }) });
  });
  let disc = '';
  await attempt('discussion', async () => {
    disc = await retryOnce('discussion', discussionPrompt({ title, objectives, results: `${facts.sentences.join('\n')}\n\n${facts.tables}`, setting, sources: discussionSources }), problemsOf(discussionSources));
    record('discussion', 'capable model, discussion and recommendations in one call, checked', disc, { score: scoreWriting(disc, { ...base, sources }), recommendations: recsIn(disc) });
  });
  let repaired = methodsText;
  await attempt('methodRepair', async () => {
    const missing = split.missing.filter((i) => ['9', '10', '11', '12', '12a', '12b', '12c', '12d', '12e', '8', '7', '6', '5', '4', '22'].includes(String(i.n)));
    const text = await viaGateway('methodRepair', methodRepairPrompt({ methods: methodsText, missing }));
    repaired = text;
    const c2 = strobeOf(paperText.replace(methodsText, stripPlaceholders(text)));
    record('methodRepair', 'capable model, placeholders where the paper is silent', text, { score: scoreWriting(stripPlaceholders(text), { allowed: numbersIn(methodsText) }), strobe: c2, placeholders: (text.match(/\[(DECIDE|to fill)/gi) || []).length });
  });
  await attempt('abstract', async () => {
    const conclusion = (disc.split(/\n\s*#*\s*\**\s*Recommendations?/i)[0] || '').split(/\n\s*\n/).slice(-1)[0] || '';
    const prompt = abstractPrompt({ title, background: intro.split(/\n\s*\n/)[0] || objectives, methods: stripPlaceholders(repaired).slice(0, 2500), results, conclusion });
    let text = await viaGateway('abstract', prompt);
    if (countWords(text) > 250 || strayNumbers(text, facts.allowed).length) text = await viaGateway('abstract', `${prompt}\n\nYour last version was ${countWords(text)} words${strayNumbers(text, facts.allowed).length ? ` and had numbers not in the text (${strayNumbers(text, facts.allowed).join(', ')})` : ''}. Return it again within 250 words with only the numbers given.\n\n${text}`);
    record('abstract', 'small model, assembled from the written parts, word limit and number check', text, { score: scoreWriting(text, { ...base, wordLimit: 250 }) });
  });
  T.tasks.citationCheck = { how: 'code: every citation held to its source (marker known, abstract backs the sentence)', calls: 0, usd: 0 };
  await attempt('languageRepair', async () => {
    let text = await viaGateway('languageRepair', languageRepairPrompt(langInput));
    const n = sameNumbers(langInput, text);
    if (n.lost.length || n.added.length) text = await viaGateway('languageRepair', `${languageRepairPrompt(langInput)}\n\nYour last version changed numbers (lost ${n.lost.join(', ') || 'none'}, added ${n.added.join(', ') || 'none'}). Keep every number as written.`);
    record('languageRepair', 'small model, number check', text, { numbers: sameNumbers(langInput, text), lengthRatio: Number((countWords(text) / countWords(langInput)).toFixed(2)) });
  });
}

/* ---------- run ---------- */

const t0 = Date.now();
if (MODE === 'before') await before(); else await after();
T.mode = MODE;
T.minutes = Number(((Date.now() - t0) / 60000).toFixed(1));
T.ledger = { usd: Number(ledger.usd.toFixed(4)), calls: ledger.calls, refusedByCap: ledger.refused, cap: CAP };
T.study = { n: facts.n, prevalence: facts.prevalence, sources: sources.length, withAbstract: sources.filter((s) => s.abstract).length, title };
writeFileSync(join(OUT, `${MODE}.json`), JSON.stringify(T, null, 1));
console.log(`${MODE}: ${ledger.calls.length} calls, $${ledger.usd.toFixed(3)} of $${CAP}, ${T.minutes} min, sources with abstract ${T.study.withAbstract}/${T.study.sources}`);
