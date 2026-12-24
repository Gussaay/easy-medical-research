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

const endWith = (text, extra) => {
  const t = squash(text);
  const stop = t.match(/([.!?])$/);
  return stop ? `${t.slice(0, -1)} ${extra}${stop[1]}` : `${t} ${extra}`;
};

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
  // The author's sentence stays as it is; what the AI added to it is offered beside it.
  const label = claims.map((c) => c.label.replace(/\s*\[[^\]]*\](, number)?|,?\s*number\b/g, '').replace(/\s+(from|at|with)$/, '').trim()).join('; ');
  return { ...item, replace: endWith(item.find, `[Add if true: ${label}]`), flag: 'fill', ifTrue: claims.map((c) => c.id) };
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

/** A suggestion that keeps calling a result significant when the data no longer do. */
export function guardSignificance(item, corrections = []) {
  if (!corrections.length) return item;
  const key = item.kind === 'add' ? 'text' : 'replace';
  let hit = null;
  const words = squash(item[key]).split(/(?<=[^\d][.!?])\s+/).map((s) => {
    const c = corrections.find((x) => callsSignificant(s, x));
    if (!c) return s;
    hit = c;
    const plain = unadjusted(s);
    return `${plain}${/[.!?]$/.test(plain) ? '' : '.'} ${c.sentence}`;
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
    if (inTable(passage, item.find)) return null;
  } else if (isTableText(item.text)) return null;
  return guardSignificance(guardClaims(item, own), corrections);
}
