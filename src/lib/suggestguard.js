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
import { CITED, citationsInside } from './claimStrength.js';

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
  // A percent sign set apart from its number ("52.9 %") is part of the figure.
  const figures = words.filter((w) => w === '%' || /^[([<>=±~-]*\d[\d.,/%)\]:–-]*$/.test(w)).length;
  return words.length >= 4 && figures / words.length > 0.5;
}

/**
 * Does this paragraph have a table's cells run into it, as a PDF leaves them ("Milk amount
 * 214.9 22.5 Milk amount 204.4 24.0")? No rule may tidy it: the cells are not sentences.
 */
export function holdsTableCells(para) {
  const t = squash(stripPageMarks(para));
  if (/\|/.test(t) || (/^table\s*\(?\d+/i.test(t) && !TELLS.test(t))) return true;
  // The heads of two columns and then the cells: "Frequency Percent female 37 52.9 %".
  if (/\b(frequency|number|count|n)\s+\(?(valid )?(percent(age)?|%)\)?\s+(?:[^\s.;,]+\s+){0,4}\d/i.test(t)) return true;
  const words = t.split(' ');
  const figure = (w) => w === '%' || /^[([<>=±~-]*\d[\d./%)\]:–-]*$/.test(w);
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
    // Those of the paper's own list of abbreviations are defined too.
    abbrs: new Set([...definedAbbreviations(text).map((d) => d.abbr), ...[...String(text || '').matchAll(/(?:^|\s)([A-Z][A-Z0-9]{1,6})\s*:\s+[A-Z][a-z]+/g)].map((m) => m[1])]),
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

const RECORDS = /\b(secondary data|medical records?|hospital records?|patients? (?:files?|records?)|case (?:notes|files|records)|(?:record|chart|file)s? review|review of (?:the )?(?:records|files|charts)|retrospective(?:ly)?|registry|registers?)\b/i;
// Focus groups beside the records have no response rate either.
const ASKED = /\b(questionnaires?|(?:structured|household|telephone) interviews?|respondents?|self-administered)\b/i;
/** Does this study read records and ask nobody? A response rate is a word for people who were asked. */
export const readsRecords = (own) => RECORDS.test(own) && !ASKED.test(own);

// ---------------------------------------------------------------- what is never suggested

// Approval and consent are facts about people outside the paper. They are asked for by the check of
// what is missing, in words that state nothing; no suggestion writes them for the author.
const ETHICS = new Set(['ethics', 'written-consent', 'verbal-consent', 'consent', 'helsinki']);
// What tells a reader how far to trust the paper.
const CAVEATS = [
  /\b(simulat\w+|synthetic data|made[- ]up|fictitious|fictional|hypothetical|dummy data|mock data|not real|test data|illustrative)\b/i,
  /\blimitations?\b/i,
  /\b(?:cannot|can not|could not|does not|do not|did not) (?:show|prove|establish|be generali[sz]ed|support causal)\b/i,
];
const PLANNED = /\b(planned|will (?:be|have)|is to be|are to be|to be (?:done|conducted|carried out|collected)|proposed|is expected|are expected)\b/i;
const DONE = /\b(?:was|were|has been|have been) (?:\w+ly )?(?:conducted|carried out|done|performed|undertaken|collected|observed|recruited|enrolled|completed|interviewed|measured|obtained)\b|\bconducted (?:in|from|between|during|over|at)\b/i;
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATED = new RegExp(`\\b(${MONTHS})\\.?,? (?:\\d{1,2}(?:st|nd|rd|th)?,? )?((?:19|20)\\d{2})\\b`, 'gi');
const monthsIn = (s) => [...String(s || '').matchAll(DATED)].map((m) => ({ key: `${m[1].slice(0, 3).toLowerCase()} ${m[2]}`, at: Number(m[2]) * 12 + 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[1].slice(0, 3).toLowerCase()) / 3 }));

// What only the papers that were read can show, and the words that say it of all research (report on 1.0.228, H16).
const OF_THE_READ = /\b(?:none|no(?:t one)?|few|only \w+|one|two|three|some|most|all|each) of (?:the|these|those|our|my) (?:[\w-]+ ){0,2}?(?:papers?|studies|articles?|records)\b|\b(?:papers|studies|articles) (?:that )?(?:we|I|were|was)?\s*(?:found|kept|read|retrieved|reviewed|included|identified|searched)\b|\bamong (?:the|these) (?:papers|studies)\b/i;
const OF_ALL = /\b(?:previous|prior|earlier|existing|published|past|current) (?:research|studies|literature|evidence|work)\b|\bno (?:previous |prior |published |other |known )*(?:study|studies|research|evidence|data)\b|\b(?:has|have) (?:never|not (?:yet )?)(?:been )?(?:measured|studied|examined|investigated|assessed|reported|explored)\b|\bthe literature\b|\blittle is known\b|\bnobody has\b/i;
/** Does the new wording say of all research what the old said only of the papers that were found? */
export const widens = (was, words) => OF_THE_READ.test(was) && !OF_THE_READ.test(words) && (OF_ALL.test(words) || /\b(?:not|no|never|none|lack|absent|limited)\b/i.test(words));

/**
 * Why a suggestion must not be made at all, or '': 'ethics' (an approval or a consent the author's text does
 * not state), 'caveat' (it takes away that data are simulated, or a limitation), 'planned' (it turns a
 * plan, or a date still to come, into something done), 'scope' (what the found papers do not show becomes what
 * no research shows) or 'date' (a month the text does not give).
 */
export function neverSuggest(before, after, own = '', now = new Date()) {
  const was = squash(before); const words = squash(after); const paper = `${own}\n${was}`;
  const open = words.replace(/\[Add if true:?/gi, ' ').replace(/[[\]]/g, ' ');
  if (CLAIMS.some((c) => ETHICS.has(c.id) && c.re.test(open) && !c.shown.test(paper))) return 'ethics';
  if (was && CAVEATS.some((re) => re.test(was) && !re.test(words))) return 'caveat';
  if (PLANNED.test(was) && !PLANNED.test(words) && DONE.test(words) && !DONE.test(was)) return 'planned';
  // "Hands will be watched and forms filled" told as "were watched": a plan stays a plan, however many of its verbs are changed.
  const plans = (s) => (s.match(/\b(?:will|shall|(?:is|are) to|going to|plans? to|(?:is|are) (?:planned|expected|scheduled|intended))\b/gi) || []).length;
  const told = (s) => (s.match(/\b(?:was|were|had|did|has been|have been|\w{3,}ed)\b/gi) || []).length;
  if (plans(was) > plans(words) && told(words) > told(was)) return 'planned';
  if (widens(was, words)) return 'scope';
  if (DONE.test(words) && !DONE.test(was)) {
    const thisMonth = now.getFullYear() * 12 + now.getMonth();
    if (monthsIn(words).some((d) => d.at > thisMonth)) return 'planned';
  }
  const known = new Set(monthsIn(paper).map((d) => d.key));
  // "April to June 2027" gives April 2027 too.
  if (monthsIn(words).some((d) => !known.has(d.key) && !(paper.toLowerCase().includes(d.key.slice(0, 3)) && paper.includes(d.key.slice(4))))) return 'date';
  return '';
}

/**
 * What an offer in brackets says once its author agrees: { words, whole } or null when it is no offer.
 * whole: a finished sentence, which can go in as it is; the rest is finished by the author first.
 */
export function offered(item) {
  const raw = squash(item?.kind === 'add' ? item?.text : item?.replace);
  if (!/\[Add if true/i.test(raw)) return null;
  let words = squash(raw.replace(/\[Add if true\s*:?\s*\]/gi, '').replace(/\[Add if true:?\s*((?:[^\][]|\[[^\][]*\])*)\]/gi, '$1'));
  const whole = !hasBlank(words) && /^\p{Lu}/u.test(words) && words.split(' ').length > 4 && /\b(was|were|is|are|had|has|have|did|\p{L}+ed)\b/u.test(words);
  if (whole && !/[.!?]$/.test(words)) words = `${words}.`;
  return { words, whole };
}

const stem = (w) => w.toLowerCase().replace(/(ings?|ed|es|s|ly)$/, '').slice(0, 6);
const wordSet = (s) => new Set((String(s || '').match(/[A-Za-z][A-Za-z-]{4,}/g) || []).map(stem));
/** Do these words say something the old ones, and the paper, do not: a number, a claim about the study, or several new words? */
export function newFacts(before, after, own = '') {
  const had = new Set((`${before}\n${own}`.match(/\d+(?:\.\d+)?/g) || []));
  if ((String(after).match(/\d+(?:\.\d+)?/g) || []).some((n) => !had.has(n))) return true;
  if (unsupportedClaims(after, own, before).length) return true;
  const old = wordSet(before); const known = wordSet(own);
  const fresh = [...wordSet(after)].filter((w) => !old.has(w));
  return fresh.filter((w) => !known.has(w)).length > 1 || fresh.length > Math.max(3, old.size * 0.5);
}

/** One suggestion, made honest about claims. The item comes back as it was when it makes none. */
export function guardClaims(item, own) {
  // Every offer is the same kind of item, whoever wrote its brackets: the same buttons stand under it.
  const offer1 = offered(item);
  // The author's own sentence in other words, with nothing new in it, is no offer: there is nothing to confirm.
  if (offer1?.whole && item.kind !== 'add' && !newFacts(item.find, offer1.words, own)) return { ...item, replace: offer1.words, flag: item.flag === 'fill' ? '' : item.flag };
  if (offer1) return { ...item, flag: 'fill', ifTrue: item.ifTrue || ['offered'], ...(offer1.whole ? { plainText: offer1.words } : {}) };
  if (item.kind === 'add') {
    const claims = unsupportedClaims(item.text, own);
    if (!claims.length) return item;
    return { ...item, text: offer(item.text), plainText: squash(item.text), flag: 'fill', ifTrue: claims.map((c) => c.id) };
  }
  const claims = unsupportedClaims(item.replace, own, item.find);
  if (!claims.length) return item;
  // The author's sentence stays as it is; what the AI added is offered on its own, never hung on
  // the end of a sentence about something else.
  const label = claims.map((c) => (c.id === 'response-rate' && readsRecords(own) ? 'all eligible records were included' : c.label).replace(/\s*\[[^\]]*\](, number)?|,?\s*number\b/g, '').replace(/\s+(from|at|with)$/, '').trim()).join('; ');
  return { ...item, kind: 'add', find: '', replace: '', after: '', text: `[Add if true: ${label}]`, type: 'content', flag: 'fill', ifTrue: claims.map((c) => c.id) };
}

// ---------------------------------------------------------------- significance

const P_WRITTEN = /\bp(?:[\s-]*values?)?\s*[=:(<≤]*\s*\(?\s*(0?\.\d+)/gi;
const YES = /\bsignifican(t|tly|ce)\b/i;
const NO = /\b(no|not|non|nor|neither|without|lack of|lost|isn't|wasn't)\b[^.;]{0,40}\bsignifican|\bnon-?significan|\binsignifican/i;

const pIn = (s) => [...String(s || '').matchAll(P_WRITTEN)].map((m) => String(Number(m[1])));
/** Does this sentence call the result with this p value significant? */
export function callsSignificant(sentence, correction) {
  if (!YES.test(sentence) || NO.test(sentence)) return false;
  return pIn(sentence).some((p) => correction.written.includes(p));
}

/**
 * The correction a sentence needs, or undefined. A sentence that gives no p value of its own speaks of the
 * one just before it, as the words under a table do; it counts when it names the same variable. When two
 * results share a p value, the one the sentence names is meant.
 */
export function correctionFor(sentence, corrections = [], before = '') {
  const s = squash(sentence);
  const low = s.toLowerCase();
  const named = (c) => (c.words || []).filter((w) => w.length > 3 && low.includes(w.toLowerCase().slice(0, 5))).length;
  const best = (list) => [...list].sort((a, b) => named(b) - named(a))[0];
  const own = corrections.filter((c) => callsSignificant(s, c));
  if (own.length || pIn(s).length || !YES.test(s) || NO.test(s)) return best(own);
  const last = pIn(squash(before).slice(-400)).pop();
  return last ? best(corrections.filter((c) => c.written.includes(last) && named(c))) : undefined;
}

/** The sentence with "significant" taken out of it. */
export function unadjusted(sentence) {
  return sentence
    // "there is significant association", written without its article.
    .replace(/\bthere (was|were|is|are) (?:statistically |statically )?significant (?:statistically |statistical |statically )?([a-z])/gi, (m, v, c) => `there ${v} ${/ar|er/i.test(v) ? '' : `a${/[aeiou]/i.test(c) ? 'n' : ''} `}${c}`)
    .replace(/\b(was|were|is|are)\s+(statistically\s+|statically\s+)?significant\b/gi, '$1 seen before correction')
    .replace(/\b(a|an)\s+(?:statistically\s+|statically\s+)?significant(?:\s+(?:statistically|statistical|statically))?\s+(\w)/gi,
      (m, a, c) => `${/^A/.test(a) ? 'A' : 'a'}${/[aeiou]/i.test(c) ? 'n' : ''} ${c}`)
    .replace(/\b(statistically\s+|statically\s+)?significant(ly)?(\s+(statistically|statistical|statically))?\s+/gi, '')
    .replace(/\s+/g, ' ').trim();
}

/** The sentence with the chi-square p replaced by the exact test's, where that is the test to report. */
const swapP = (sentence, swap, label) => (swap && !pIn(sentence).includes(String(Number(swap.to))) ? sentence.replace(P_WRITTEN, (m, p) => (swap.from.includes(String(Number(p))) ? m.replace(p, `${swap.to}${label ? `, ${label}` : ''}`) : m)) : sentence);

/** The sentence as the corrected result allows it to be written. */
export function correctSentence(sentence, correction) {
  const plain = swapP(unadjusted(squash(sentence)), correction.swap, correction.swap?.test);
  return `${plain}${/[.!?]$/.test(plain) ? '' : '.'} ${correction.sentence}`;
}
const split = (s) => String(s || '').split(/(?<=[^\d\s][.!?])\s+/);

/**
 * The same in as many words as the author used, for an abstract with a word limit: the claim is
 * replaced, and nothing is added after it. The p value is the one of the test to report, before correction.
 */
export function correctBriefly(sentence, correction) {
  // "However" set this result against the ones before it that were not significant: it no longer does.
  const s = swapP(squash(sentence), correction.swap, '').replace(/^(however|but|nevertheless|in contrast|conversely),? /i, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  const lower = (w) => w.charAt(0).toLowerCase() + w.slice(1);
  const marked = (t) => t.replace(P_WRITTEN, (m, p) => (/^p/i.test(m) ? `p=${p}, uncorrected` : m));
  const THING = '(association|difference|relationship|relation|correlation|link|effect|increase|decrease|reduction)s?';
  const SIG = '(?:statistically |statically )?significant (?:statistically |statistical |statically )?';
  const found = s.match(new RegExp(`^(.*?[,;:] |)(?:an? |the )?${SIG}${THING} (?:was|were) (?:also )?(?:identified|found|observed|seen|noted|noticed|detected|reported|shown) `, 'i'));
  if (found) return marked(`${found[1]}${found[1] ? 'no' : 'No'} significant ${lower(found[2])} remained after correction ${s.slice(found[0].length)}`);
  const there = s.match(new RegExp(`^(.*?)\\bthere (was|is|were|are) (?:an? |the )?${SIG}${THING} `, 'i'));
  if (there) return marked(`${there[1]}${there[1] ? 'no' : 'No'} significant ${lower(there[3])} remained after correction ${s.slice(there[0].length)}`);
  return unadjusted(s).replace(/seen before correction/, 'not significant after correction').replace(P_WRITTEN, (m, p) => (correction.written.includes(String(Number(p))) || correction.swap?.to === p ? `${m}, not after correction` : m));
}

/** Every sentence of a text that calls a result significant when the data no longer do: [{ sentence, correction }]. */
export function overclaims(text, corrections = [], before = '') {
  if (!corrections.length) return [];
  let seen = String(before || '');
  return split(text).map((s) => {
    const correction = correctionFor(s, corrections, seen);
    seen = `${seen} ${s}`;
    return { sentence: s.trim(), correction };
  }).filter((x) => x.correction);
}

/** An abstract with those sentences put right in as many words: { text, fixed: [corrections] }. */
export function correctText(text, corrections = []) {
  let out = String(text || '');
  const hits = overclaims(out, corrections);
  for (const h of hits) out = out.replace(h.sentence, () => correctBriefly(h.sentence, h.correction));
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
export function guardSignificance(item, corrections = [], { before = '', brief = false } = {}) {
  if (!corrections.length) return item;
  const key = item.kind === 'add' ? 'text' : 'replace';
  let hit = null;
  let seen = before;
  const words = squash(item[key]).split(/(?<=[^\d][.!?])\s+/).map((s) => {
    const c = correctionFor(s, corrections, seen);
    seen = `${seen} ${s}`;
    if (!c) return s;
    hit = c;
    return brief ? correctBriefly(s, c) : correctSentence(s, c);
  }).join(' ');
  if (!hit) return item;
  return { ...item, [key]: words, type: 'accuracy', flag: 'numbers', why: hit.why, fromData: true };
}

// ---------------------------------------------------------------- blanks for what is already there

const WANTS_SOURCE = /\s*\[(?:citation|reference|source|ref|cite)s?(?: (?:is )?(?:needed|required|missing|here))?\]/gi;
const wantsSource = (s) => new RegExp(WANTS_SOURCE.source, 'i').test(s);
/** "[citation needed]" left out of every sentence that cites a source already. `before` is the text it follows. */
export function dropNeedlessCitationNeeded(text, before = '') {
  if (!wantsSource(text)) return String(text || '');
  const last = sentences(citationsInside(before)).pop() || '';
  return String(text).split('\n').map((line) => citationsInside(line).split(/(?<=[.!?\]])\s+(?=[A-Z])/).map((s, i) => {
    if (!wantsSource(s)) return s;
    const rest = s.replace(WANTS_SOURCE, '');
    // On its own it speaks of the sentence it stands after.
    const about = /\p{L}/u.test(rest) ? rest : i ? '' : last;
    return CITED.test(about) ? rest : s;
  }).filter((s) => /[\p{L}\d]/u.test(s)).join(' ')).join('\n').trim();
}

const NAMES_GUIDELINE = new RegExp(`\\b(${GUIDELINES.join('|')})\\b`);
/** Is this blank for something the paper says already: a guideline it names, an approval it reports? */
export function blankAlreadySaid(blank, own = '') {
  const words = String(blank).replace(/^\[|\]$/g, '');
  const named = words.match(NAMES_GUIDELINE);
  if (named) return new RegExp(`\\b${named[1]}\\b`).test(own);
  if (/\breporting (guideline|checklist)\b/i.test(words)) return NAMES_GUIDELINE.test(own);
  return false;
}
/** The words with the sentences left out whose blank asks for what the paper says already. */
export function dropSaidBlanks(text, own = '') {
  if (!/\[/.test(text)) return String(text || '');
  const again = (s) => (s.match(/\[[^\][]+\]/g) || []).some((b) => blankAlreadySaid(b, own))
    // "The study was reported following [STROBE / CONSORT]", "… according to STROBE [reference]".
    || (/\breport(ed|ing)?\b/i.test(s) && hasBlank(s) && NAMES_GUIDELINE.test(s) && blankAlreadySaid(s, own));
  return String(text).split('\n').map((l) => l.split(/(?<=[.!?\]])\s+(?=[A-Z[])/).filter((s) => !again(s)).join(' ')).join('\n').trim();
}

// ---------------------------------------------------------------- everything, for one item

const COMPARES = /\b(?:consistent|in (?:line|agreement|keeping|accordance|contrast)|agrees?|similar|comparable|contrary|contrasts?)\s+(?:with|to)\b[^.]{0,60}\b(?:stud(?:y|ies)|research|reports?|literature|evidence|elsewhere|findings (?:from|in|of) (?:other|previous))|\b(?:previous|other|earlier|several|many|recent) (?:studies|authors|researchers|reports|research)\b|\b(?:higher|lower|better|worse|greater|smaller) than (?:that|those|what|rates?|figures?)\b[^.]{0,40}\b(?:reported|found|observed|elsewhere|seen)\b|\breported (?:elsewhere|in other)\b/i;
/** A comparison with other people's work that names no source and leaves no place for one: nobody can check it. */
export const bareComparison = (s) => COMPARES.test(s) && !CITED.test(s) && !hasBlank(s) && !/\bet al\b/i.test(s);
const CLAIMS_IT = /\b(?:associated|association|reduc\w+|lower\w*|higher|increas\w+|protect\w+|improv\w+|halv\w+|significant\w*|less likely|more likely|effective)\b/i;
const CAREFUL = /\b(?:edge of chance|borderline|not (?:statistically )?significant|no (?:clear|significant)|may\b|might\b|suggests?|uncertain|cannot|could be chance|did not|was not)\b/i;
/** p between 0.045 and 0.055: one record more or less would change the verdict, so it is never told as a finding. */
export function edgeOfChance(text) {
  return sentences(text).map((s) => {
    const p = pIn(s).find((x) => Number(x) >= 0.045 && Number(x) < 0.055);
    return p && CLAIMS_IT.test(s) && !CAREFUL.test(s) ? `${s} This is at the edge of chance (p = ${Number(p).toFixed(3)}), so it suggests an association and does not show one.` : s;
  }).join(' ');
}
/** Words an AI wrote for the author, kept to what the study can say: no comparison without its source, no borderline result as a finding. */
export const honestDraft = (text) => String(text || '').split('\n').map((l) => (isTableText(l) || !l.trim() ? l : edgeOfChance(sentences(l).filter((s) => !bareComparison(s)).join(' ')))).join('\n').trim();

/**
 * A suggestion as it may be shown, or null when it should not be.
 * One the author has already put in, skipped or reworded is theirs and is left alone.
 */
export function guardItem(item, { own = '', corrections = [], passage = '', brief = false } = {}) {
  if (!item) return null;
  if ((item.status && item.status !== 'open') || item.edited !== undefined) return item;
  const key = item.kind === 'add' ? 'text' : 'replace';
  const from = item.kind === 'add' ? String(item.after || '') : '';
  const lean = dropSaidBlanks(dropNeedlessCitationNeeded(item[key], from), item.kind === 'add' ? own : `${own}\n${item.find || ''}`);
  if (lean !== String(item[key] || '')) {
    if (!lean) return null;
    item = { ...item, [key]: lean };
  }
  if (item.kind === 'replace') {
    if (sameToReader(item.find, item.replace)) return null;
    if (inTable(passage, item.find) || holdsTableCells(item.find)) return null;
  } else if (isTableText(item.text)) return null;
  if (neverSuggest(item.kind === 'add' ? '' : item.find, item.kind === 'add' ? item.text : item.replace, own)) return null;
  // A comparison with other studies that the author did not make, and that names none (report on 1.0.228, H15).
  const said = item.kind === 'add' ? item.text : item.replace;
  const made = sentences(said).filter(bareComparison).length > sentences(item.find || '').filter(bareComparison).length;
  if (made) return null;
  if (edgeOfChance(said) !== squash(said) && edgeOfChance(item.find || '') === squash(item.find || '')) item = { ...item, [item.kind === 'add' ? 'text' : 'replace']: edgeOfChance(said) };
  // "Use the past tense for a finished study", said of one that is simulated or still planned.
  if (/\b(?:finished|completed|concluded) (?:study|research|work)\b|\bpast tense\b/i.test(item.why || '') && /\bsimulat\w+|\bproposal\b|\bwill be\b/i.test(own)) return null;
  // Nobody was asked, so there is no response rate to add.
  const added = squash(item.kind === 'add' ? item.text : item.replace);
  if (/\bresponse rate\b/i.test(added) && !/\bresponse rate\b/i.test(squash(item.find || '')) && readsRecords(own)) return null;
  const anchor = item.kind === 'add' ? item.after : item.find;
  const at = anchor ? String(passage).indexOf(anchor) : -1;
  const before = at < 0 ? '' : String(passage).slice(0, item.kind === 'add' ? at + anchor.length : at);
  const out = guardSignificance(guardClaims(item, own), corrections, { before, brief });
  const moved = out.kind === 'replace' ? renumbering(out.find, out.replace) : '';
  return moved ? { ...out, renumbers: moved, flag: 'numbers' } : out;
}
