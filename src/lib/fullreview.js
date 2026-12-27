// The full review that starts on upload: every section of the document,
// one after the other, read by the AI as a senior editor would, with each
// suggestion checked here before it is shown (it must quote the text
// exactly and must not bring in numbers or sources the paper does not have).
// Pure functions, tested; the runner that calls the AI is reviewrunner.js.
import { spells } from './fixengine.js';
import { applyFix, insertAfter, isHeading } from './tracked.js';
import { allIds, flatten, outline, sectionKind } from './outline.js';
import { parseJsonReply } from './fixes.js';
import { plainNumbers } from './passagefit.js';
import { correctBriefly, correctSentence, guardContext, guardItem, honestSummary, overclaims, plainHyphens, sameToReader } from './suggestguard.js';
import { figureForReview, figureNumber, isFigure } from './figures.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const plain = (s) => squash(s).toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-');

/** Sections left out of the AI review, with the reason shown to the person. */
export const SKIP = {
  cover: 'The cover page is left as it is.',
  contents: 'Contents and lists are left as they are.',
  front: 'Acknowledgements and declarations are left as they are.',
  references: 'References are checked one by one in the References and citations panel.',
  appendix: 'Appendices such as questionnaires are left as they are.',
  arabic: 'The Arabic part of an English paper is left as it is; English checks do not apply to it.',
};

const LIMIT = 6500;

/**
 * The review's units, in document order: one per top-level section, split
 * into parts of about 6,500 characters at subsection breaks when it is long.
 * [{ key, top, title, kind, part, parts, ids, skip }]
 */
/**
 * Whether a unit may show the reading the account already holds instead of asking
 * again. A fresh review may not: "read the whole document again" is an instruction
 * to read, and reusing the kept reading is what made that control a lie (round 2,
 * 1.0.143, 18 Dec 2026: every unit came back fresh:false, reused:true).
 */
export const reuseKept = (fresh) => !fresh;

export function reviewUnits(doc, tree = outline(doc)) {
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  const units = [];
  for (const node of tree) {
    const kind = node.kind || sectionKind(node.title);
    const ids = allIds(node).filter((id) => byId.has(id));
    const text = ids.map((id) => cur(byId.get(id))).join('\n');
    const words = (text.match(/\S+/g) || []).length;
    const skip = SKIP[kind] ? kind : node.arabic ? 'arabic' : (words < 25 ? 'short' : '');
    // Parts break at the start of a subsection where they can, else at a paragraph.
    const starts = new Set(flatten(node.children).map((n) => n.key));
    const groups = [];
    let group = [];
    let size = 0;
    for (const id of ids) {
      const len = cur(byId.get(id)).length + 1;
      const breakHere = group.length && size + len > LIMIT && (starts.has(id) || size + len > LIMIT * 1.4);
      if (breakHere) { groups.push(group); group = []; size = 0; }
      group.push(id);
      size += len;
    }
    if (group.length) groups.push(group);
    const parts = skip ? 1 : groups.length;
    (skip ? [ids] : groups).forEach((g, i) => units.push({
      key: `${node.key}:${i}`, top: node.key, title: node.title, kind, part: i + 1, parts, ids: g, skip,
    }));
  }
  return units;
}

/** The text of a unit, as the AI reads it. */
export function unitText(doc, unit, figures = null) {
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  // A figure is read as what it shows, so a chart's numbers are checked against the text.
  const read = (t) => (figures && isFigure(t) ? figureForReview(figures[figureNumber(t)], figureNumber(t)) : t);
  return unit.ids.map((id) => byId.get(id)).filter(Boolean).map(cur).filter((t) => t.trim()).map(read).join('\n');
}

const FOCUS = {
  abstract: 'An abstract: it should state the objective, design, setting, participants, main results with numbers, and the conclusion, in at most ${limit} words, with no claim the results do not support and numbers that match the results chapter.',
  introduction: 'An introduction: the problem and its size, what is known, the gap, why this study is needed here, and clear objectives. Statements of fact need a source.',
  literature: 'A literature review: each claim tied to a cited source, studies compared rather than listed, and the gap this study fills made clear.',
  methods: 'A methods section: design, setting, period, population, inclusion and exclusion, sampling and sample size with its calculation, variables and definitions, data collection tools and their testing, analysis with the tests named, and ethics and consent. Write in the past tense for a finished study.',
  results: 'A results section: findings only, no interpretation; every percentage must match its count and total; tables and figures referred to; the response rate and missing data stated; test results with their p-values or confidence intervals as given.',
  discussion: 'A discussion: the main finding first, compared with other studies with citations, possible explanations, strengths and limitations, and what it means for practice, without new results or claims beyond the data.',
  conclusion: 'A conclusion and recommendations: answers each objective from the results only, and recommendations that follow from the findings and say who should act.',
};

/** The prompt for one unit. */
// A sentence that states a fact of the study: who, how many, where, when, how.
const FACT_RE = /\b(total of|were (enrolled|included|studied|recruited|selected|admitted|examined|assessed)|sample|participants?|respondents?|aged?\b|months? old|years? old|males?|females?|boys|girls|study (area|population|period|design|site|setting)|conducted|carried out|hospital|cent(re|er)|orphanage|questionnaire|checklist|interview|measur|weigh|anthropometr|z-?score|data (were|was) (collected|analy[sz]ed|entered)|spss|cross-?sectional|descriptive|cohort|case-?control|prevalence|ethic|consent|approv)/i;

/**
 * Facts the whole document states, for filling a new sentence in full
 * rather than with [brackets]: the study facts read when the paper came in,
 * then sentences and table rows that carry them, numbers first. A list of
 * lines, at most `max` characters.
 */
export function paperFacts(fullText, facts = {}, max = 2500) {
  const out = [];
  const seen = new Set();
  const add = (line) => { const l = squash(line); if (l && !seen.has(plain(l))) { seen.add(plain(l)); out.push(l); } };
  if (facts.sample?.count) add(`Sample: ${facts.sample.count}${facts.sample.who ? ` ${facts.sample.who}` : ''}`);
  if (facts.places?.length) add(`Place: ${facts.places.join(', ')}`);
  if (facts.period) add(`Period: ${facts.period}`);
  if (facts.design) add(`Design: ${facts.design}`);
  const lines = String(fullText || '').split('\n').map(squash).filter(Boolean);
  const pool = [];
  for (const line of lines) {
    if (/^\|.*\|$/.test(line)) { if (/\d/.test(line)) pool.push({ s: line, digit: true }); continue; }
    for (const s of line.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)) {
      const n = (s.match(/\S+/g) || []).length;
      if (n >= 5 && n <= 45 && FACT_RE.test(s)) pool.push({ s, digit: /\d/.test(s) });
    }
  }
  const ordered = [...pool.filter((x) => x.digit), ...pool.filter((x) => !x.digit)];
  let size = out.join('\n').length;
  for (const { s } of ordered) {
    if (size + s.length + 3 > max) continue;
    const before = out.length;
    add(s);
    if (out.length > before) size += s.length + 3;
  }
  return out.map((l) => `- ${l}`).join('\n');
}

/** Asks for a new sentence with its [brackets] filled from the document's own facts. */
export function fillPrompt(text, known) {
  return `A medical author has this sentence to add to their paper, with [square-bracket placeholders] for missing facts:
${squash(text)}

Facts that the paper itself states:
${known || '- none found'}

Replace each placeholder with the fact from the list above, written in full. Where the list does not give that fact, keep the placeholder as it is. Do not invent numbers, names or dates, and change nothing else.
Reply with JSON only: {"text":"the sentence"}`;
}

/** The filled sentence, kept only when every number in it comes from the sentence or the facts. */
export function fillFromReply(json, text, known) {
  const out = squash(json?.text);
  if (out.length < 12) return '';
  const allowed = new Set([...numbersIn(text), ...numbersIn(known)]);
  if (numbersIn(out).some((n) => !allowed.has(n))) return '';
  return out;
}

export function unitPrompt({ text, unit, path = [], facts = {}, language = 'English', known = '', abstractMax = 300, corrections = [] }) {
  const where = [...path, unit.title].filter(Boolean).join(' > ') || 'The opening part of the document';
  const focus = FOCUS[unit.kind]?.replace('${limit}', String(abstractMax)) || 'A part of a research document: check that it is accurate, consistent with itself, clear and in good academic English.';
  return `You are a senior academic editor and peer reviewer for medical and public health research. A paediatrician wrote this ${facts.kind || 'research document'}. Review one part of it closely and prepare edits the author can accept one by one, as tracked changes.

Read every paragraph of the passage, from the first to the last, before you answer: the whole of it is yours to review.
Lines written as | cell | cell |, and lines that start with "Table" and a number, are tables. Read them to check the text against them, but never edit them.

Document title: ${facts.title || 'not stated'}
Study design: ${facts.design || 'not stated'}
This part: ${where}${unit.parts > 1 ? ` (part ${unit.part} of ${unit.parts})` : ''}
What this part should do: ${focus}

Check, most important first:
1. Accuracy and consistency: numbers that disagree within the passage, percentages that do not match their counts, the same thing named in different ways, wrong tense.
2. Content this part should have: where something is missing, add one short sentence written in full, using the facts in this passage or in the list of facts from the rest of the document below (copy numbers exactly). Put a [square-bracket placeholder], for example [number] or [name of hospital], only for a fact that is in neither.
3. Claims: overstatement, causal words for an association, and generalisations. Leave citations alone: another part of the app finds the missing sources and orders the numbers, so never write [citation needed], never add, remove or change a citation number.
4. Clarity and academic English: grammar, spelling, wordy or informal phrasing, very long sentences.

Rules:
- Never state something the paper does not say about how the study was done: funding, registration, sampling, blinding, a sample size calculation. When it would help, offer it in brackets for the author to confirm, for example [Add if true: records were sampled at random]. Never suggest naming a reporting guideline such as STROBE. A study of existing records asked nobody, so never suggest a response rate for one.
- Never write an ethics approval, a consent or a date that the passage does not give, not even in brackets.
- Never remove or weaken words that say the data are simulated or made up, or that state a limitation.
- What is planned stays planned: never turn "planned" or "will be" into something that was done.
${corrections.length ? `- These results are not significant once corrected. Never call them significant:\n${corrections.map((c) => `  p = ${c.written[c.written.length - 1]}: ${c.sentence}`).slice(0, 8).join('\n')}\n` : ''}- Never invent data, numbers, results, names or references. Keep every number, citation marker and reference as written, unless the passage itself shows it is wrong.
- "find" must be copied exactly, character for character, from the passage: a sentence or a phrase within one paragraph, never a heading.
- One edit, one thing: "find" holds only the sentences the edit changes, and "why" names everything it changes.
- Keep the author's meaning, the document's language (${language}) and its spelling style.
- Fewer, valuable edits are better than many small ones: at most 15. Do not change punctuation style only.
- If the part is already good, say so and return few or no edits.

Reply with JSON only, in this shape:
{"summary":"two short sentences about the passage: what is good, and what most needs work. Never say what your edits do","fixes":[{"find":"exact words from the passage","replace":"the improved words","type":"accuracy|content|claim|clarity|language","why":"a reason in under 15 words"}],"add":[{"after":"the exact sentence it should follow, or empty for the end of this part","text":"the new sentence","why":"a reason in under 15 words"}]}

${known ? `Facts stated elsewhere in this document, for filling new sentences:\n${known}\n\n` : ''}Passage:
<<<
${text}
>>>`;
}

const TYPES = ['accuracy', 'content', 'claim', 'clarity', 'language'];
export const numbersIn = (s) => (String(s || '').replace(/\[[^\]]*\]/g, ' ').match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(',', '.'));
// Words that look like names: capitalised mid-sentence, or with capitals inside (MoH, McDonald).
export const namesIn = (s) => {
  const out = [];
  const text = String(s || '').replace(/\[[^\]]*\]/g, ' ');
  const re = /(^|[^A-Za-z])([A-Z][A-Za-z'’-]{2,})/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(0, m.index + m[1].length).trimEnd();
    const startsSentence = !before || /[.!?:;]$/.test(before);
    if (!startsSentence || /[A-Z]/.test(m[2].slice(1))) out.push(m[2]);
  }
  return out;
};

/**
 * True when a suggestion takes out a name and puts another in, as in
 * Mygoma -> Maygoma (owner's test, 2026-12-16). Spelling of a place, a
 * hospital or a person is the author's to check, never the AI's to decide.
 */
export function changesName(find, replace, abbrs = null) {
  const lost = newNames(replace, find, abbrs);
  const added = newNames(find, replace, abbrs);
  return lost.length > 0 && added.length > 0;
}

/** Names in after that before does not have: a place, a hospital or a person the change brings in. */
export function addedNames(before, after, abbrs = null) {
  return newNames(before, after, abbrs);
}

// A word without its capitals, hyphens and apostrophes: Zscores, Z-scores and Z scores are one word.
const bare = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** One letter apart, or two neighbours swapped. */
function nearlySame(a, b) {
  if (a.length !== b.length) return false;
  const off = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
  return off.length === 1 || (off.length === 2 && a[off[0]] === b[off[1]] && a[off[1]] === b[off[0]]);
}

/** Whether some words of the text in a row spell the abbreviation with their first letters. */
function spelledIn(text, abbr) {
  const words = String(text || '').match(/[A-Za-z][A-Za-z'’]*/g) || [];
  for (let i = 0; i < words.length; i += 1) for (let k = 2; k <= abbr.length + 2 && i + k <= words.length; k += 1) if (spells(words.slice(i, i + k).join(' '), abbr)) return true;
  return false;
}

/**
 * Names in `after` that `before` does not have. A spelling fix is not a new name: a hyphen,
 * a space or a capital (Zscores to Z-scores), or an abbreviation put right to the one the
 * paper defines (FFT to FTT; abbrs is the set the paper defines). A place, a hospital or a
 * person spelled another way still counts.
 */
function newNames(before, after, abbrs) {
  const words = String(before || '').split(/\s+/).map(bare).filter(Boolean);
  const had = new Set(words);
  words.forEach((w, i) => { if (words[i + 1]) had.add(w + words[i + 1]); });
  // A word joined to another by a hyphen or a slash is there too (Khartoum-based).
  for (const w of String(before || '').split(/[^\p{L}\p{N}'’]+/u)) had.add(bare(w));
  const acronyms = String(before || '').match(/\b[A-Z]{2,6}\b/g) || [];
  return namesIn(after).filter((n) => {
    if (had.has(bare(n)) || n.split('-').every((part) => had.has(bare(part)))) return false;
    // The short form of words that stand there, where the paper defines it (failure to thrive -> FTT).
    if (/^[A-Z]{2,6}$/.test(n) && abbrs?.has(n) && spelledIn(before, n)) return false;
    if (/^[A-Z]{2,6}$/.test(n) && abbrs?.has(n) && acronyms.some((x) => !abbrs.has(x) && nearlySame(x, n))) return false;
    return true;
  });
}

/**
 * True when a change has to be checked by the author one by one, never put in
 * or accepted with the rest: its numbers are not the same numbers in the same
 * order (45 of 70 -> 70 of 45 counts), or it brings in a name (review 1.0.55).
 */
const valuesIn = (s) => numbersIn(plainNumbers(s)).map(Number);
export function needsOwnCheck(before, after, abbrs = null) {
  const a = valuesIn(before);
  const b = valuesIn(after);
  if (a.length !== b.length || a.some((n, i) => n !== b[i])) return true;
  return addedNames(before, after, abbrs).length > 0;
}

const citesIn = (s) => String(s || '').match(/\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]|\([A-Z][^()]{1,60}?\d{4}[a-z]?\)/g) || [];

/** Where in the passage these words are, allowing for spaces, quotes and dashes. -1 if not there. */
function locate(passage, find) {
  return plain(passage).indexOf(plain(find));
}

/**
 * Checks the AI's reply against the passage and keeps only the suggestions
 * that are safe to show: { summary, items: [...], dropped }.
 * An item: { id, kind: 'replace'|'add', find, replace, after, text, type, why, flag }
 */
export function checkReply(reply, passage, unitKey = '', known = '', { paper = '', corrections = [], brief = false } = {}) {
  const json = typeof reply === 'string' ? parseJsonReply(reply) : reply;
  if (!json || (typeof json !== 'object')) return null;
  const passageNumbers = new Set(numbersIn(passage));
  // A new sentence may also use numbers the rest of the document states.
  const knownNumbers = new Set([...passageNumbers, ...numbersIn(known)]);
  const items = [];
  const seen = new Set();
  let dropped = 0;
  const lines = String(passage).split('\n').map((l) => l.trim());
  // What the whole paper says, so a sentence is never added that states something it does not.
  const { own, abbrs } = guardContext(`${paper || passage}`);
  const allowed = (item) => guardItem(item, { own: `${own}\n${passage}`, corrections, passage, brief });
  (Array.isArray(json.fixes) ? json.fixes : []).forEach((f) => {
    const find = squash(f?.find);
    const replace = plainHyphens(squash(f?.replace));
    const type = TYPES.includes(f?.type) ? f.type : 'language';
    const why = squash(f?.why).slice(0, 160);
    if (find.length < 6 || !replace || sameToReader(find, replace) || seen.has(plain(find))) { dropped += 1; return; }
    // A figure line stands for the figure itself: it is changed in the editor, not by a text edit.
    if (/\[Figure \d+/.test(find) || /\[Figure \d+/.test(replace)) { dropped += 1; return; }
    if (locate(passage, find) < 0 || lines.some((l) => plain(l) === plain(find) && isHeading(l))) { dropped += 1; return; }
    if (replace.length > find.length * 3 + 300) { dropped += 1; return; }
    // Every citation stays; a number that is in neither the passage nor a placeholder is invented.
    if (citesIn(find).some((c) => !replace.includes(c))) { dropped += 1; return; }
    const added = numbersIn(replace).filter((n) => !passageNumbers.has(n));
    if (added.length) { dropped += 1; return; }
    const lost = valuesIn(find).filter((n) => !valuesIn(replace).includes(n));
    seen.add(plain(find));
    // Any change to the numbers, their order included, is checked one by one; so is a name brought in.
    const flag = lost.length || valuesIn(find).join('|') !== valuesIn(replace).join('|') ? 'numbers' : addedNames(find, replace, abbrs).length ? 'name' : '';
    const item = allowed({ id: `${unitKey}#${items.length}`, kind: 'replace', find, replace, type, why, flag });
    if (item) items.push(item); else dropped += 1;
  });
  (Array.isArray(json.add) ? json.add : []).slice(0, 5).forEach((a) => {
    const text = plainHyphens(squash(a?.text));
    const after = squash(a?.after);
    const why = squash(a?.why).slice(0, 160);
    if (text.length < 12 || locate(passage, text) >= 0) { dropped += 1; return; }
    if (numbersIn(text).some((n) => !knownNumbers.has(n))) { dropped += 1; return; }
    if (after && locate(passage, after) < 0) { dropped += 1; return; }
    // A new sentence with a figure or a name is checked one by one too (review 1.0.55).
    const flag = /\[[^\]]+\]/.test(text) ? 'fill' : numbersIn(text).length ? 'numbers' : addedNames(passage, text, abbrs).length ? 'name' : '';
    const item = allowed({ id: `${unitKey}#${items.length}`, kind: 'add', after, text, type: 'content', why, flag });
    if (item) items.push(item); else dropped += 1;
  });
  // A result the data do not hold up is put right even when the AI did not touch its sentence.
  let put = 0;
  let above = '';
  for (const line of lines) {
    const before = above;
    above = `${above} ${line}`.slice(-600);
    for (const { sentence, correction } of overclaims(line, corrections, before)) {
      const has = plain(sentence);
      if (items.some((x) => x.kind === 'replace' && (has.includes(plain(x.find)) || plain(x.find).includes(has)) && x.fromData)) continue;
      // An edit of the same words that leaves the claim standing gives way to this one.
      for (let i = items.length - 1; i >= 0; i -= 1) if (items[i].kind === 'replace' && (has.includes(plain(items[i].find)) || plain(items[i].find).includes(has))) items.splice(i, 1);
      items.push({ id: `${unitKey}#data${put}`, kind: 'replace', find: squash(sentence), replace: brief ? correctBriefly(sentence, correction) : correctSentence(sentence, correction), type: 'accuracy', why: correction.why, flag: 'numbers', fromData: true });
      put += 1;
    }
  }
  return { summary: honestSummary(squash(json.summary)).slice(0, 400), items, dropped };
}

/**
 * Puts one suggestion into the document as a tracked change.
 * Returns { doc, id } or throws when its words are no longer there.
 */
export function applySuggestion(doc, item, unitIds = []) {
  const meta = { by: 'Easy Medical Research', why: item.why || item.type || '' };
  if (item.kind === 'replace') {
    const text = item.edited ?? item.replace;
    const out = applyFix(doc, { kind: 'replace', find: item.find, text, ids: unitIds, ...meta });
    return { doc: out.doc, id: out.id };
  }
  const pool = (unitIds.length ? unitIds : doc.paras.map((p) => p.id)).map((id) => doc.paras.find((p) => p.id === id)).filter(Boolean);
  let anchor = null;
  if (item.after) anchor = pool.find((p) => plain(cur(p)).includes(plain(item.after).slice(0, 120)));
  if (!anchor) anchor = [...pool].reverse().find((p) => cur(p).trim());
  if (!anchor) throw new Error('That part of the document was not found.');
  const out = insertAfter(doc, anchor.id, item.edited ?? item.text, meta);
  return { doc: out.doc, id: out.id };
}

/** Is this error worth waiting and trying again (a limit, a busy service, the network)? */
/**
 * Whether a reading answered by `answer` may join a review already read by `pin`.
 * One review is one model's reading: the route may choose the model at the start,
 * and after that a different model's answer is not accepted (tester, 18 Dec 2026).
 */
export function sameModelAsReview(pin, answer) {
  const pinned = String(pin?.model || '').trim();
  const served = String(answer?.model || '').trim();
  if (!pinned || !served) return true;
  // A provider whose model the server chooses is pinned by provider, not by name:
  // the plan carries the provider's own word ('shared') as its model, and no answer
  // can match it. Comparing the two strings rejected every answer the app's free AI
  // gave, so the review stopped at 7 of 10 parts and the panel called it a refusal
  // (Malaz test, 19 Dec 2026). The model it answered with is adopted as the pin.
  if (pin?.serverPicked) return true;
  return pinned === served;
}

/**
 * Whether a kept reading still counts as that reading. It is kept with the number
 * of suggestions it produced; when it is read back with fewer, its quotes no longer
 * match the text as this device holds it, so it is no reading at all — the part must
 * be read again rather than shown as read with nothing in it (18 Dec 2026).
 */
export function replayStillWhole(keptItems, itemsNow) {
  const kept = Number(keptItems);
  if (!Number.isFinite(kept)) return true;
  return Number(itemsNow) >= kept;
}

/**
 * Whether an error is our own interruption rather than the provider answering.
 *
 * A page reload, a closed tab or a dropped connection kills the answer that was in
 * flight; nothing was refused, and the provider was never asked again. Treating that
 * as a refusal moved the whole review to another AI and told the person his key had
 * refused, on a call the provider never failed (Malaz test, 19 Dec 2026: a reload at
 * 11:49:59 re-pinned account B's review, and no failed call exists in its log).
 *
 * The rule, for every surface: never attribute to a provider a failure that happened
 * in our own guard or our own interruption, and never say "refused" unless a provider
 * actually refused.
 */
export function isInterruption(error) {
  if (!error) return false;
  if (error.interrupted === true) return true;
  if (error.name === 'AbortError') return true;
  const m = String(error.message || error || '');
  return /abort|interrupt|failed to fetch|load failed|network ?error|networkrequestfailed|offline|connection (?:lost|closed)/i.test(m);
}

export function canRetry(error) {
  // A flagged error says what it is: busy or out of quota waits, a refused key needs Settings.
  // The message is only read for errors that carry no flag.
  // The day's requests used up is over tomorrow, not in a minute: asking again changes nothing.
  if (error?.busy) return error.code !== 'exhausted' && error.code !== 'no-allowance';
  if (error?.rejected) return false;
  const m = String(error?.message || error || '');
  if (/key|Settings|switched on|rejected|permission/i.test(m)) return false;
  return true;
}

/** How long to wait before try number n (from 1), in seconds: 15, 30, 45, 60, 90, 120 … */
export function waitFor(n) {
  return [15, 30, 45, 60, 90, 120, 150, 180][Math.min(n - 1, 7)];
}
