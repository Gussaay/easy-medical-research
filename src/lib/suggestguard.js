// What a suggestion may say about the author's study, checked by code before it is shown.
//
// Three rules (test on a real thesis, 24 Dec 2026):
//  1. A suggestion never states something the paper does not say: that it followed STROBE,
//     had ethics approval, was funded, was registered, used random sampling. The author is
//     offered "[Add if true: reported following STROBE]" and decides.
//  2. A result the data do not hold up is not called significant.
//  3. Table text is not a sentence, and an edit that changes nothing a reader can see is no edit.
//
// Pure functions, tested.
import { isTableRow } from './tables.js';
import { bodyLines, stripPageMarks } from './papertext.js';
import { definedAbbreviations } from './paperBrief.js';

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Text reduced to what a reader sees: every kind of hyphen, quote and space is one. */
export const seen = (s) => String(s || '').normalize('NFKC')
  .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
  .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
  .replace(/\s*\|\s*/g, ' ').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();

/** Does this edit change nothing a reader can see? chi-square and chi‑square are the same word. */
export const sameToReader = (a, b) => seen(a) === seen(b);

/** The app's plain hyphen in place of the special ones an AI may write. */
export const plainHyphens = (s) => String(s || '').replace(/[\u2010\u2011]/g, '-').replace(/\u00AD/g, '');

// ---------------------------------------------------------------- tables

const TELLS = /^table\s*\(?\d+(?:\.\d+)?\)?\s+(?:and|or|also|shows?|showed|presents?|presented|summari[sz]es?|describes?|lists?|gives?|illustrates?|displays?|demonstrates?|reveals?|indicates?|provides?|compares?|reports?|contains?|includes?)\b/i;

/** Is this line a table: a row, a caption (with the cells a PDF runs into it), or a line of figures? */
export function isTableText(line) {
  const t = squash(stripPageMarks(line));
  if (!t) return false;
  if (isTableRow(t) || /\s\|\s/.test(t)) return true;
  if (/^table\s*\(?\d+/i.test(t) && !TELLS.test(t)) return true;
  const words = t.split(' ');
  const figures = words.filter((w) => /^[([<>=±~-]*\d[\d.,/%)\]:–-]*$/.test(w)).length;
  return words.length >= 4 && figures / words.length > 0.5;
}

/**
 * Does this paragraph have a table's cells run into it, as a PDF leaves them ("Milk amount
 * 214.9 22.5 Milk amount 204.4 24.0")? No rule may tidy it: the cells are not sentences.
 */
export function holdsTableCells(para) {
  const t = squash(stripPageMarks(para));
  if (/\|/.test(t) || (/^table\s*\(?\d+/i.test(t) && !TELLS.test(t))) return true;
  const words = t.split(' ');
  const figure = (w) => /^[([<>=±~-]*\d[\d./%)\]:–-]*$/.test(w);
  for (let i = 0; i + 8 <= words.length; i += 1) {
    const eight = words.slice(i, i + 8);
    if (eight.filter(figure).length >= 5 && !eight.some((w) => /[,;]$|\w\.$|^(and|or|of|to|versus|vs\.?)$/i.test(w))) return true;
  }
  return false;
}

/** Does this edit touch a table? Its words are looked for in the lines of the passage. */
export function inTable(passage, find) {
  if (/\|/.test(find) || (/^table\s*\(?\d+/i.test(squash(find)) && isTableText(find))) return true;
  const want = seen(find);
  if (!want) return false;
  const holding = String(passage || '').split('\n').filter((l) => seen(l).includes(want));
  return holding.length > 0 && holding.every(isTableText);
}

// ---------------------------------------------------------------- claims about the study

// Each claim: how a sentence makes it, how the paper would show it (the same words when not
// given), and the few words offered to the author.
const C = (id, re, label, shown = re) => ({ id, re, label, shown });
const GUIDELINES = ['STROBE', 'CONSORT', 'PRISMA', 'MOOSE', 'STARD', 'SPIRIT', 'TRIPOD', 'COREQ', 'SRQR', 'SQUIRE', 'ENTREQ', 'CHEERS', 'AGREE', 'ARRIVE', 'RECORD', 'GRADE', 'GCP'];
const CLAIMS = [
  ...GUIDELINES.map((g) => C(`guideline-${g}`, new RegExp(`\\b${g}\\b`), `reported following ${g}`)),
  C('guideline-CARE', /\bCARE\s+(guidelines?|checklist|statement)/, 'reported following CARE'),
  C('ethics', /ethic(s|al)?\b[^.]{0,80}\b(approv\w*|clear(ed|ance)|permission|granted)|\bapprov(ed|al)\b[^.]{0,80}\b(ethic\w*|committee|review board|\birb\b)|\bethical(ly)? (cleared|approved)/i,
    'ethical approval was obtained from [committee], number [number]', /ethic(s|al)?\b[^]{0,120}\b(approv\w*|clear(ed|ance)|permission|granted)|approv(ed|al)\b[^]{0,120}(ethic\w*|committee|review board)/i),
  C('helsinki', /Declaration of Helsinki/i, 'done in line with the Declaration of Helsinki'),
  C('written-consent', /\bwritten (informed )?(consent|assent)/i, 'written informed consent was obtained'),
  C('verbal-consent', /\b(verbal|oral) (informed )?(consent|assent)/i, 'verbal informed consent was obtained'),
  C('consent', /\b(informed )?consent (was|were|had been|is) |\bconsented\b|\bassent (was|were)|\bgave (their )?(informed )?consent|\binformed consent\b/i, 'informed consent was obtained', /\bconsent/i),
  C('confidential', /\bconfidential\w*|\banonymi[sz]ed\b|\bde-?identified\b/i, 'data were kept confidential'),
  C('funding', /\bfunded by\b|\breceived (no |any )?(specific |external )?(funding|grant)|\bno (specific |external )?(funding|grant)\b|\bself-?funded\b|\bfunding (was|came)/i, 'how the study was funded', /\bfunded by\b|\bfunding\b|\bgrant (no|number|from)|self-?funded/i),
  C('conflicts', /\b(no|any) (competing|conflicts?)\b|\bconflicts? of interests?\b|\bcompeting interests?\b/i, 'the authors have no competing interests'),
  C('registration', /\b(trial|study|protocol|review)\b[^.]{0,60}\bregistered\b|\bregistered (in|with|at|on) (the )?(\w+ ){0,4}(regist|PROSPERO|ClinicalTrials)|\bPROSPERO\b|ClinicalTrials\.gov/i, 'registered at [registry], number [number]'),
  C('data', /\bdata\b[^.]{0,60}\bavailable (from|on|upon|at)\b/i, 'data are available from [name] on request'),
  C('random-sample', /\b(simple |stratified |systematic |cluster |multistage )?random(ly)? (sampl\w+|selected|chosen)\b/i, 'participants were chosen by random sampling'),
  C('randomised', /\brandomi[sz]ed\b|\brandomly (assigned|allocated)\b|\brandomi[sz]ation\b/i, 'participants were allocated at random'),
  C('consecutive', /\bconsecutive(ly)?\b[^.]{0,30}\b(sampl|enrol|recruit|includ|patients|children|infants|participants|cases)/i, 'participants were enrolled consecutively'),
  C('convenience', /\bconvenience sampl/i, 'convenience sampling was used'),
  C('purposive', /\bpurposive/i, 'purposive sampling was used'),
  C('blinding', /\b(double|single|triple)-?\s?blind\w*|\b(were|was) (blinded|masked)\b/i, 'assessors were blinded'),
  C('sample-size', /\bsample size (was|were) (calculated|determined|estimated|computed)|\bpower (calculation|analysis)\b/i, 'the sample size was calculated with [formula and assumptions]', /sample size[^]{0,60}(calculat|determin|estimat|comput|formula)|power (calculation|analysis)/i),
  C('pilot', /\bpilot(ed| study| test\w*)?\b|\bpre-?tested\b/i, 'the tool was piloted'),
  C('validated', /\bvalidated\b|\bcronbach|\binter-?(rater|observer)\b|\bkappa\b/i, 'the tool was validated'),
  C('trained', /\btrained (data collectors?|enumerators?|research(ers| assistants?)?|nurses?|staff|observers?|interviewers?)\b/i, 'data were collected by trained staff', /\btrain(ed|ing)\b/i),
  C('double-entry', /\bdouble[- ](data )?ent(ry|ered)\b/i, 'data were entered twice'),
  C('normality', /\bshapiro|\bkolmogorov|\bnormality (was|test)|\btested for normality/i, 'normality was tested'),
  C('regression', /\b(logistic|linear|multivaria\w+|multiple|cox) regression\b|\bmultivaria(ble|te) (analysis|model)/i, 'a regression model was used', /\bregression\b|\bmultivaria/i),
  C('imputation', /\bimput(ed|ation)\b|\bcomplete[- ]case analysis\b/i, 'how missing data were handled'),
  C('response-rate', /\bresponse rate\b|\b(all|every)\b[^.]{0,40}\b(eligible|approached|invited)\b[^.]{0,60}\b(included|enrolled|took part|participated|agreed)/i, 'the response rate was [number]%', /\bresponse rate\b|\beligible\b/i),
  C('no-missing', /\bno (missing|incomplete) (data|values|records)\b|\bcomplete data\b|\b(data|records) (were|was) (100% )?complete\b|\bwithout (any )?missing (data|values)\b|\bnone (was|were) (excluded|lost)\b|\bno (exclusions|loss(es)? to follow)/i, 'no data were missing', /\bmissing (data|values)\b|\bcomplete data\b|\bexclu(ded|sion)|\blost to follow/i),
  C('saturation', /\b(data|thematic) saturation\b/i, 'data saturation was reached', /\bsaturation\b/i),
];

// Advice about other work, or a plan, states nothing about this study.
const ADVICE = /\b(should|must|could|may|might|recommend\w*|needs? to|future|further (research|studies|work)|we suggest|other studies|previous studies|et al)\b/i;
const unbracket = (s) => String(s || '').replace(/\[[^\]]*\]/g, ' ');

const papers = new WeakMap();
/** What the guard needs to know about a paper, read once: { own, abbrs }. */
export function guardContext(text, doc = null) {
  if (doc && papers.has(doc)) return papers.get(doc);
  const ctx = {
    // An offer that was put in and not confirmed yet does not make the claim true.
    own: bodyLines(text).replace(/\[Add if true[^\]]*\]/gi, ' '),
    abbrs: new Set(definedAbbreviations(text).map((d) => d.abbr)),
  };
  if (doc) papers.set(doc, ctx);
  return ctx;
}

const sentences = (s) => squash(s).split(/(?<=[.!?])\s+(?=[A-Z[(])/).filter(Boolean);

/** The claims these words make about the study that neither the paper nor the old words make. */
export function unsupportedClaims(words, own = '', before = '') {
  const out = [];
  const paper = `${own}\n${before}`;
  for (const s of sentences(unbracket(words))) {
    if (ADVICE.test(s)) continue;
    for (const c of CLAIMS) if (c.re.test(s) && !c.shown.test(paper) && !out.some((x) => x.id === c.id)) out.push(c);
  }
  // "Written informed consent" is one claim, not two.
  if (out.some((c) => /-consent$/.test(c.id))) return out.filter((c) => c.id !== 'consent');
  return out;
}

/** A sentence offered, not stated: the author takes the brackets off when it is true. */
export function offer(text) {
  const t = squash(text);
  return /[[\]]/.test(t) ? `[Add if true] ${t}` : `[Add if true: ${t.replace(/[.\s]+$/, '')}]`;
}

/** A [blank] the author has to fill. A citation number such as [3] or [2-4] is not one. */
export const hasBlank = (s) => /\[(?![\d\s,;–-]+\])[^\][]{2,}\]/.test(String(s || ''));
/** Would these words put a [blank] in the paper that the old words did not have? They never go in as they are. */
export const putsBlankIn = (words, before = '') => hasBlank(words) && !hasBlank(before);

/** One suggestion, made honest about claims. The item comes back as it was when it makes none. */
export function guardClaims(item, own) {
  if (item.kind === 'add') {
    if (/^\[Add if true/i.test(item.text)) return item;
    const claims = unsupportedClaims(item.text, own);
    if (!claims.length) return item;
    return { ...item, text: offer(item.text), plainText: squash(item.text), flag: 'fill', ifTrue: claims.map((c) => c.id) };
  }
  if (/\[Add if true/i.test(item.replace)) return item;
  const claims = unsupportedClaims(item.replace, own, item.find);
  if (!claims.length) return item;
  // The author's sentence stays as it is; what the AI added is offered on its own, never hung on
  // the end of a sentence about something else.
  const label = claims.map((c) => c.label.replace(/\s*\[[^\]]*\](, number)?|,?\s*number\b/g, '').replace(/\s+(from|at|with)$/, '').trim()).join('; ');
  return { ...item, kind: 'add', find: '', replace: '', after: '', text: `[Add if true: ${label}]`, type: 'content', flag: 'fill', ifTrue: claims.map((c) => c.id) };
}

// ---------------------------------------------------------------- significance

const P_WRITTEN = /\bp(?:[\s-]*values?)?\s*[=:(<≤]*\s*\(?\s*(0?\.\d+)/gi;
const YES = /\bsignifican(t|tly|ce)\b/i;
const NO = /\b(no|not|non|nor|neither|without|lack of|lost|isn't|wasn't)\b[^.;]{0,40}\bsignifican|\bnon-?significan|\binsignifican/i;

/** Does this sentence call the result with this p value significant? */
export function callsSignificant(sentence, correction) {
  if (!YES.test(sentence) || NO.test(sentence)) return false;
  return [...String(sentence).matchAll(P_WRITTEN)].some((m) => correction.written.includes(String(Number(m[1]))));
}

/** The sentence with "significant" taken out of it. */
export function unadjusted(sentence) {
  return sentence
    .replace(/\b(was|were|is|are)\s+(statistically\s+|statically\s+)?significant\b/gi, '$1 seen before correction')
    .replace(/\b(a|an)\s+(?:statistically\s+|statically\s+)?significant(?:\s+(?:statistically|statistical|statically))?\s+(\w)/gi,
      (m, a, c) => `${/^A/.test(a) ? 'A' : 'a'}${/[aeiou]/i.test(c) ? 'n' : ''} ${c}`)
    .replace(/\b(statistically\s+|statically\s+)?significant(ly)?(\s+(statistically|statistical|statically))?\s+/gi, '')
    .replace(/\s+/g, ' ').trim();
}

/** The sentence as the corrected result allows it to be written. */
export function correctSentence(sentence, correction) {
  const plain = unadjusted(squash(sentence));
  return `${plain}${/[.!?]$/.test(plain) ? '' : '.'} ${correction.sentence}`;
}
const split = (s) => String(s || '').split(/(?<=[^\d\s][.!?])\s+/);

/** Every sentence of a text that calls a result significant when the data no longer do: [{ sentence, correction }]. */
export function overclaims(text, corrections = []) {
  if (!corrections.length) return [];
  return split(text).map((s) => ({ sentence: s.trim(), correction: corrections.find((c) => callsSignificant(squash(s), c)) })).filter((x) => x.correction);
}

/** A text (an abstract, for one) with those sentences put right: { text, fixed: [corrections] }. */
export function correctText(text, corrections = []) {
  let out = String(text || '');
  const hits = overclaims(out, corrections);
  for (const h of hits) out = out.replace(h.sentence, () => correctSentence(h.sentence, h.correction));
  return { text: out, fixed: hits.map((h) => h.correction) };
}

// ---------------------------------------------------------------- the numbers of tables and figures

const LABELS = /\b(tables?|figures?|fig\.?)\s*\(?\s*(\d+(?:\.\d+)?)/gi;
const labelsIn = (s) => [...String(s || '').matchAll(LABELS)].map((m) => `${/^t/i.test(m[1]) ? 'Table' : 'Figure'} ${m[2]}`);
/** "Table 12 to Table 13" when an edit gives a table or a figure another number, else ''. */
export function renumbering(before, after) {
  const a = labelsIn(before); const b = labelsIn(after);
  if (!a.length || !b.length) return '';
  const pairs = a.length === b.length ? a.map((x, i) => [x, b[i]]).filter(([x, y]) => x !== y)
    : [[a.filter((x) => !b.includes(x)).join(', '), b.filter((x) => !a.includes(x)).join(', ')]].filter(([x, y]) => x && y);
  return pairs.map(([x, y]) => `${x} to ${y}`).join(', ');
}

// ---------------------------------------------------------------- the summary above a chapter's edits

/** A summary says what the text is like. What it says about its own edits may not be so, and is left out. */
export function honestSummary(summary) {
  const about = /\b(edits?|fix(es|ed)?|suggest(ions?|ed)|revisions?|revised|corrections?|changes)\b|\bI (have )?(corrected|added|changed|rewrote|removed)\b|\b(has|have) been (corrected|added|changed|clarified|removed)\b/i;
  return squash(split(summary).filter((s) => !about.test(s)).join(' '));
}

/** A suggestion that keeps calling a result significant when the data no longer do. */
export function guardSignificance(item, corrections = []) {
  if (!corrections.length) return item;
  const key = item.kind === 'add' ? 'text' : 'replace';
  let hit = null;
  const words = squash(item[key]).split(/(?<=[^\d][.!?])\s+/).map((s) => {
    const c = corrections.find((x) => callsSignificant(s, x));
    if (!c) return s;
    hit = c;
    return correctSentence(s, c);
  }).join(' ');
  if (!hit) return item;
  return { ...item, [key]: words, type: 'accuracy', flag: 'numbers', why: hit.why, fromData: true };
}

// ---------------------------------------------------------------- everything, for one item

/**
 * A suggestion as it may be shown, or null when it should not be.
 * One the author has already put in, skipped or reworded is theirs and is left alone.
 */
export function guardItem(item, { own = '', corrections = [], passage = '' } = {}) {
  if (!item) return null;
  if ((item.status && item.status !== 'open') || item.edited !== undefined) return item;
  if (item.kind === 'replace') {
    if (sameToReader(item.find, item.replace)) return null;
    if (inTable(passage, item.find) || holdsTableCells(item.find)) return null;
  } else if (isTableText(item.text)) return null;
  const out = guardSignificance(guardClaims(item, own), corrections);
  const moved = out.kind === 'replace' ? renumbering(out.find, out.replace) : '';
  return moved ? { ...out, renumbers: moved, flag: 'numbers' } : out;
}
