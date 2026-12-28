// Writing help in three layers, cheapest first (owner's spec, 21 Dec 2026).
//
//   a. Rules and a terminology dictionary. No model. Z-score, p value, χ², OR,
//      95% CI, decimal places, unit spacing. "Zscores -> Z-scores" lives here.
//   b. A small model: tense, voice, sentence length, hedging, filler. Only on
//      sentences (a) did not settle. The writing pipeline's languageRepair task.
//   c. A capable model: only sentences (a) and (b) could not settle, the design
//      and content judgements ("this reads as a cross-sectional study; follow
//      STROBE"). It runs on the person's OWN key, for every user, managers
//      included (owner, 23 Dec 2026). See writingCall.js.
// Both go through call(taskId, prompt) (writingCall.js in the app): (b) through the
// server's aiWrite gateway with the account's free or paid keys, (c) on the
// person's own key (owner, 23 Dec 2026; paid-only for thesis text is off for now,
// to be decided later; a self-hosted model in local-model/ is kept for later).
//
// This module is writing help only. Library Q&A is a different module with a
// different rule (no passage, no sentence: agent-functions/core/checks.js
// anchorAnswer). The two are never one setting.
import { splitSentences } from './sentenceSplit.js';
import { neverSuggest } from './suggestguard.js';

// ------------------------------------------------------------------ layer a

/** The terminology dictionary: [pattern, canonical form, why]. Whole words only. */
export const TERMS = [
  [/\b[Zz][- ]?scores\b|\bZscores\b|\bzscores\b/g, 'Z-scores', 'Write Z-scores with a capital Z and a hyphen'],
  [/\b[Zz][- ]?score\b(?!s)|\bZscore\b|\bzscore\b/g, 'Z-score', 'Write Z-score with a capital Z and a hyphen'],
  [/\b[Pp][- ]?values\b|\bPvalues\b/g, 'p values', 'One form for p value throughout'],
  [/\b[Pp][- ]value\b|\bPvalue\b|\bpvalue\b/g, 'p value', 'One form for p value throughout'],
  [/\b[Cc]hi[- ]?squared?\b|\b[Cc]hi2\b|\bX2(?=\s*(?:test|=|value))|\bx2(?=\s*(?:test|=|value))/g, 'χ²', 'Write the chi-square statistic as χ²'],
  [/\b[Oo]dds[- ]ratios\b|\b[Oo]dd ratios\b/g, 'odds ratios', 'odds ratio, not odd ratio'],
  [/\b[Oo]dds-ratio\b|\b[Oo]dd ratio\b/g, 'odds ratio', 'odds ratio, not odd ratio'],
  [/\bO\.R\.?(?=[\s,;)])/g, 'OR', 'Abbreviate odds ratio as OR'],
  [/\b95\s*%\s*C\.?\s?I\.?(?=[\s,:;)=]|$)/g, '95% CI', 'Write 95% CI'],
  [/\bCI\s*95\s*%/g, '95% CI', 'Write 95% CI, with the level first'],
  [/\bconfidence intervals?\s*\(CI\)\s*95\s*%/gi, '95% confidence interval (CI)', 'Put the level first'],
  [/\bS\.D\.?(?=[\s,;)])/g, 'SD', 'Abbreviate standard deviation as SD'],
  [/\+\/-|\+-(?=\s*\d)/g, '±', 'Use the ± sign'],
  [/\bet al(?![.\w])/g, 'et al.', 'et al. takes a full stop'],
  [/\bSPSS\s*[Vv]ersion\s*(\d+)/g, 'SPSS version $1', 'Write SPSS version N'],
  [/\b[Ss]tatistically significance\b/g, 'statistical significance', 'Grammar of a fixed term'],
  // Long phrases with a short twin (scientific writing lectures, 27 Dec 2026): same meaning, fewer words.
  [/\bdue to the fact that\b/g, 'because', 'Shorter: because'],
  [/\bDue to the fact that\b/g, 'Because', 'Shorter: because'],
  [/\b(?:despite|in spite of) the fact that\b/g, 'although', 'Shorter: although'],
  [/\b(?:Despite|In spite of) the fact that\b/g, 'Although', 'Shorter: although'],
  [/\bduring the course of\b/g, 'during', 'Shorter: during'],
  [/\ba sufficient number of\b/g, 'enough', 'Shorter: enough'],
];

// Units that take a space after the number (SI style); % and ° do not.
const UNITS = 'kg|g|mg|mcg|µg|ml|mL|L|cm|mm|m|km|kcal|cal|mmHg|mmol|µmol|IU|h|hr|hrs|min|sec|days?|weeks?|months?|years?';

/** Layer (a) rules beyond the dictionary: numbers, statistics and spacing. */
export // "(4 - 1)" and "1 + (8 - 1) × 0.05" are sums, not ranges: a range goes up, with no other sign beside it.
const sum = (a, b, before, after) => Number(b) <= Number(a) || /[×*/=+^]\s*[([]?\s*$/.test(before) || /^\s*[)\]]?\s*[×*/=+^]/.test(after);

const RULES = [
  // p = .000 or p = 0.000: a p value is never zero
  { id: 'p-zero', re: /\b([Pp])\s*(=|<)\s*0?\.000\b/g, to: (m, p) => `${p} < 0.001`, why: 'A p value is never 0; report p < 0.001' },
  // leading zero: p = .05 -> p = 0.05
  { id: 'leading-zero', re: /([=<>≤≥]\s*)\.(\d)/g, to: (m, op, d) => `${op}0.${d}`, why: 'Put a zero before the decimal point' },
  // p value to three decimals at most: p = 0.04567 -> p = 0.046
  { id: 'p-decimals', re: /\b([Pp])\s*([=<>])\s*(0\.\d{4,})\b/g, to: (m, p, op, v) => `${p} ${op} ${Number(v) < 0.001 ? '0.001' : Number(v).toFixed(3)}`, why: 'Report p to three decimal places' },
  // spacing around = < > in statistics: p=0.03 -> p = 0.03
  { id: 'stat-spacing', re: /\b([Pp]|OR|RR|HR|r|t|F|n|N|χ²)\s*([=<>≤≥])\s*(?=[\d.−-])/g, to: (m, s, op) => `${s} ${op} `, why: 'Put a space either side of =, < and >' },
  // percentages to one decimal at most: 33.333% -> 33.3%
  { id: 'pct-decimals', re: /\b(\d+\.\d{2,})\s?%/g, to: (m, v) => `${Number(v).toFixed(1)}%`, why: 'Percentages to one decimal place' },
  // no space before %: 45 % -> 45%
  { id: 'pct-space', re: /(\d)\s+%/g, to: (m, d) => `${d}%`, why: 'No space before %' },
  // a space between a number and its unit: 5kg -> 5 kg
  { id: 'unit-space', re: new RegExp(`\\b(\\d+(?:\\.\\d+)?)(${UNITS})\\b`, 'g'), to: (m, n, u) => `${n} ${u}`, why: 'A space between a number and its unit' },
  // number ranges take an en dash: 1.2 - 3.4 -> 1.2–3.4
  { id: 'range-dash', re: /(?<![\d.])(\d+(?:\.\d+)?)\s+[-–]\s+(\d+(?:\.\d+)?)/g, to: (m, a, b, at, all) => (sum(a, b, all.slice(0, at), all.slice(at + m.length)) ? m : `${a}–${b}`), why: 'Use an en dash with no spaces in a range' },
  // CI with a colon or "of": 95% CI: 1.2 -> 95% CI 1.2
  { id: 'ci-colon', re: /95% CI\s*[:=]\s*/g, to: () => '95% CI ', why: 'Write 95% CI 1.2–3.4' },
  // double spaces and a space before punctuation
  { id: 'space-punct', re: /\s+([,;:]|\.(?!\d))(?=(\p{L})?)/gu, to: (m, p, next) => `${p}${next ? ' ' : ''}`, why: 'No space before punctuation, one after it' },
  { id: 'double-space', re: / {2,}/g, to: () => ' ', why: 'One space between words' },
];

/**
 * Layer (a) on one sentence: every fix the rules and the dictionary make, and
 * the sentence after all of them. No model is called.
 */
export function layerA(sentence) {
  let text = String(sentence || '');
  const fixes = [];
  for (const [re, to, why] of TERMS) {
    text = text.replace(re, (m, ...g) => {
      const out = to.replace(/\$(\d)/g, (x, i) => g[Number(i) - 1] ?? '');
      if (out !== m) fixes.push({ layer: 'a', rule: 'term', from: m, to: out, why });
      return out;
    });
  }
  for (const r of RULES) {
    text = text.replace(r.re, (...args) => {
      const out = r.to(...args);
      if (out !== args[0]) fixes.push({ layer: 'a', rule: r.id, from: args[0], to: out, why: r.why });
      return out;
    });
  }
  return { text, fixes };
}

// ------------------------------------------------------- routing to b and c

// Style questions the local model can settle (layer b).
const STYLE = [
  ['filler', /\b(it is worth (mentioning|noting) that|it should be noted that|it is important to note that|in order to|due to the fact that|the fact that|as a matter of fact|needless to say|at the present time|a total (number )?of)\b/i],
  ['hedging', /\b(may possibly|might possibly|could possibly|it seems that|it appears that|somewhat|to some extent|relatively quite|quite)\b/i],
  ['voice', /\b(was|were|is|are|been|being)\s+(\w+ed|done|seen|taken|given|found|shown|made|known|chosen)\b/i],
  ['tense', /\b(this study (aims|aim)|we (aim|investigate|assess)|the results (show|shows|indicate)|participants (are|have))\b/i],
  ['informal', /\b(a lot of|lots of|big|huge|got|get|kids|thing|things|nowadays|etc\.?)\b/i],
];
const LONG_WORDS = 35;

// Design and content judgements a strong model is needed for (layer c).
const DESIGN = [
  ['design', /\b(cross[- ]sectional|case[- ]control|cohort|randomi[sz]ed|quasi[- ]experimental|descriptive (study|design)|analytic(al)? (study|design)|retrospective|prospective|hospital[- ]based|community[- ]based)\b/i],
  ['sampling', /\b(sample size|sampling|convenience|consecutive(ly)?|purposive|random(ly)? selected|power calculation|margin of error|Cochran|Kish)\b/i],
  ['causal', /\b(caus(e|ed|es|ing)|led to|leads to|resulted in|results in|due to|because of|effect of|impact of|prove[sd]?|determinant)\b/i],
  ['reporting', /\b(STROBE|CONSORT|PRISMA|STARD|limitations?|bias|confound\w*|generali[sz]\w*|validity|reliability|pilot(ed)?|Cronbach)\b/i],
  ['inference', /\b(significant(ly)?|associated|association|correlat\w+|predict\w*|risk factor)\b/i],
];

/**
 * Which layer a sentence still needs after (a): 'b' for style the local model can
 * settle, 'c' for a design or content judgement, or null when nothing is left.
 * A sentence with both goes to (b) first; (b) passes it on to (c) only when it says
 * the question is about the study, not the wording.
 */
export function needsAfterA(sentence, section = '') {
  const s = String(sentence || '');
  const methodsOrResults = /^(methods?|methodology|materials and methods|results?)$/i.test(String(section).trim());
  // the passive is the normal voice of Methods and Results: not a question there
  const style = STYLE.filter(([k, re]) => re.test(s) && !(k === 'voice' && methodsOrResults)).map(([k]) => k);
  if (s.split(/\s+/).length > LONG_WORDS) style.push('length');
  // Results and Methods describe what was done: past tense
  if (methodsOrResults && /\b(is|are) (\w+ed)\b/i.test(s)) style.push('tense');
  // A design judgement is about the writer's own study: their Methods, Results, Discussion,
  // Conclusions or Abstract. A sentence that cites others reports their work, and a table or
  // figure caption is not a claim, so neither goes to the strong model.
  const ownStudy = !section || /abstract|objective|method|result|discussion|conclusion|recommendation|limitation/i.test(section);
  const citesOthers = /\[\d+(?:[,\s–-]+\d+)*\]|\([A-Z][^()]{0,60}?\d{4}[a-z]?\)/.test(s);
  const caption = /^\s*(table|figure|fig\.)\s*\(?\d+/i.test(s);
  const design = ownStudy && !citesOthers && !caption ? DESIGN.filter(([, re]) => re.test(s)).map(([k]) => k) : [];
  // "significant" with no number beside it is a content question; with p or CI it is fine
  const bareInference = design.includes('inference') && !/\b(p\s*[=<>]|p[- ]?values?\s*(?:of|was|is|=|<|>)?\s*0?\.\d|95% CI|OR\s*=|r\s*=)/i.test(s);
  const judge = design.filter((k) => k !== 'inference');
  if (bareInference) judge.push('inference');
  return { style: [...new Set(style)], design: judge };
}

// ---------------------------------------------------------------- the runner

/** One local-model prompt for the sentences (a) left with style questions. */
export function localPrompt(rows) {
  return 'You are a copy editor for a medical thesis in English. For each numbered sentence, fix ONLY tense, voice, '
    + 'sentence length, hedging and filler. Keep the meaning, every number, unit, abbreviation and citation exactly. '
    + 'Do not add facts. If a sentence raises a question about the study itself (design, sampling, causation, reporting '
    + 'guideline), do not rewrite it: answer JUDGE for it.\n'
    + 'Return JSON only: {"items":[{"n":1,"edit":"the rewritten sentence" | "KEEP" | "JUDGE","why":"under 8 words"}]}\n\n'
    + rows.map((r) => `${r.n}. ${r.text}`).join('\n');
}

/** One strong-model prompt for the few sentences (a) and (b) could not settle. */
export function strongPrompt(rows, paper = {}) {
  return 'You are a research methods supervisor reading an unpublished thesis. '
    + `Title: ${paper.title || 'not given'}. Stated design: ${paper.design || 'not stated'}.\n`
    + 'For each numbered sentence give one judgement about the study, not the wording: the design it implies, the '
    + 'reporting guideline it should follow (STROBE, CONSORT, PRISMA, STARD), causal language an observational study '
    + 'cannot support, a sampling or bias question. Never invent numbers or references.\n'
    + 'Return JSON only: {"items":[{"n":1,"judgement":"one or two sentences","guideline":"STROBE|CONSORT|PRISMA|STARD|"}]}\n\n'
    + rows.map((r) => `${r.n}. [${r.section || 'text'}] ${r.text}`).join('\n');
}

const NUMS = (s) => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).sort().join('|');
const CITES = (s) => (String(s).match(/\[[\d,\s–-]+\]|\([A-Z][^()]{0,60}?\d{4}[a-z]?\)/g) || []).map((c) => c.replace(/\s+/g, '')).sort().join('|');
const readJson = (t) => { try { return JSON.parse(String(t).replace(/^```(json)?|```$/gm, '').trim()); } catch { return null; } };

/**
 * Run the three layers on a list of { text, section } paragraphs.
 * deps.call(taskId, prompt) -> reply text: 'languageRepair' for layer (b) and
 * 'designJudgement' for layer (c), through the aiWrite gateway (the account's free
 * or paid keys). Without deps.call only layer (a) runs and the rest is counted as waiting.
 * Returns every sentence with the layer that settled it, and the counts per layer.
 */
export async function runLayers(paragraphs, deps = {}) {
  const rows = [];
  for (const p of paragraphs || []) {
    for (const text of splitSentences(p.text)) rows.push({ n: rows.length + 1, section: p.section || '', text });
  }
  // a: everything, no model
  for (const r of rows) {
    const a = layerA(r.text);
    r.fixes = a.fixes;
    r.afterA = a.text;
    const need = needsAfterA(a.text, r.section);
    r.style = need.style;
    r.design = need.design;
    r.layer = a.fixes.length ? 'a' : null;
    r.open = need.style.length ? 'b' : need.design.length ? 'c' : null;
  }
  // b: only what (a) left with a style question
  const forB = rows.filter((r) => r.open === 'b');
  if (forB.length && deps.call) {
    const askB = (prompt) => deps.call('languageRepair', prompt);
    for (let i = 0; i < forB.length; i += 20) {
      const chunk = forB.slice(i, i + 20).map((r, k) => ({ ...r, n: k + 1 }));
      const reply = readJson(await askB(localPrompt(chunk.map((r) => ({ n: r.n, text: r.afterA })))));
      for (const item of reply?.items || []) {
        const r = forB[i + Number(item.n) - 1];
        if (!r) continue;
        const edit = String(item.edit || '').trim();
        if (edit === 'JUDGE') { r.open = 'c'; continue; }
        if (edit && edit !== 'KEEP' && edit !== r.afterA) {
          // the same guard as the editing assistant: no number or citation may change
          if (NUMS(edit) !== NUMS(r.afterA) || CITES(edit) !== CITES(r.afterA)) { r.open = r.design.length ? 'c' : null; continue; }
          if (neverSuggest(r.afterA, edit, r.afterA)) { r.open = r.design.length ? 'c' : null; continue; }
          r.fixes.push({ layer: 'b', rule: r.style.join('+'), from: r.afterA, to: edit, why: String(item.why || '') });
          r.layer = 'b';
        }
        r.open = r.design.length ? 'c' : null;
      }
    }
  }
  // c: only what (a) and (b) could not settle
  const forC = rows.filter((r) => r.open === 'c');
  let waitingWhy = '';
  if (forC.length && deps.call) {
    const chunk = forC.map((r, k) => ({ ...r, n: k + 1 }));
    let reply = null;
    // Layer (c) runs on the person's own key (writingCall.js). Without one, these sentences
    // wait and the screen says why; layers (a) and (b) are kept.
    try { reply = readJson(await deps.call('designJudgement', strongPrompt(chunk, deps.paper))); } catch (e) { waitingWhy = e?.reason || 'failed'; }
    for (const item of reply?.items || []) {
      const r = forC[Number(item.n) - 1];
      if (!r || !item.judgement) continue;
      r.fixes.push({ layer: 'c', rule: r.design.join('+'), from: r.afterA, to: '', why: String(item.judgement), guideline: item.guideline || '' });
      r.layer = 'c';
      r.open = null;
    }
  }
  return { sentences: rows, counts: countLayers(rows), waitingWhy };
}

/** Counts per layer: suggestions made, and sentences still waiting for a layer that is not set up. */
export function countLayers(rows) {
  const fixes = rows.flatMap((r) => r.fixes || []);
  return {
    sentences: rows.length,
    suggestions: { a: fixes.filter((f) => f.layer === 'a').length, b: fixes.filter((f) => f.layer === 'b').length, c: fixes.filter((f) => f.layer === 'c').length },
    waiting: { b: rows.filter((r) => r.open === 'b').length, c: rows.filter((r) => r.open === 'c').length },
  };
}

/**
 * Which layer an existing suggestion belongs to (for the acceptance test: the full
 * review's suggestions split by layer). item: { from|original, to|suggestion, why|reason }.
 */
export function layerOfSuggestion(item = {}) {
  const from = String(item.from ?? item.original ?? item.quote ?? '');
  const to = String(item.to ?? item.suggestion ?? item.edit ?? '');
  const why = String(item.why ?? item.reason ?? item.comment ?? item.text ?? '');
  // (a) when the rules alone turn the original into the suggestion, or the reason is one of theirs
  if (from && to && layerA(from).text.replace(/\s+/g, ' ').trim() === to.replace(/\s+/g, ' ').trim()) return 'a';
  if (/\b(z[- ]?score|p[- ]?value|chi|χ²|odds ratio|\bOR\b|95%? ?CI|decimal|unit|spacing|space|hyphen|en dash|abbreviat|capitali[sz]|et al|±|percent(age)? sign)\b/i.test(why) && !DESIGN.slice(0, 4).some(([, re]) => re.test(why))) return 'a';
  // (c) when the reason is about the study, not the wording
  if (DESIGN.slice(0, 4).some(([, re]) => re.test(why)) || /\b(objective|aim|research question|outcome|variable|table|figure|discussion|conclusion|guideline|ethic|consent|literature|reference|evidence|claim|overstat|generali)\w*/i.test(why)) return 'c';
  return 'b';
}
