// Which sentences need a source, by rules a reader can check. A sentence needs one when it states
// something the author did not find in this study: a figure, what others found, that one thing
// leads to another, or how common something is. The study's own aims, methods, results and
// advice need none, and neither does a sentence that carries a citation, or that a citation near it
// covers: one source often stands for two sentences, or for two paragraphs on the same point.
import { citationsInside } from './claimStrength.js';
import { hasCitation, scanCitations } from './citationEngine.js';
import { splitSections } from './manuscript.js';
import { bodyForChecklist } from './fixes.js';
import { sharedTelling } from './stems.js';

/** The rules, in the order they are tried. The words are shown beside each sentence. */
export const NEEDS = [
  { id: 'others', en: 'It says what other studies or bodies found', ar: 'يذكر ما وجدته دراسات أو جهات أخرى',
    re: /\b(?:(?:previous|other|several|many|some|recent|most|numerous|earlier|various|global|local|different)\s+(?:studies|research|reports|authors|researchers|reviews|surveys)|(?:studies|research|evidence|reports|surveys|literature|researchers)\s+(?:\w+\s+){0,2}?(?:show|shown|showed|find|found|suggest|suggested|suggests|report|reported|reports|indicate|indicated|indicates|demonstrate|demonstrated|reveal|revealed|confirm|confirmed|link|linked)|(?:according to|(?:WHO|UNICEF|World Health Organi[sz]ation|CDC)\s+(?:\w+\s+){0,2}?(?:recommend|estimate|report|define|state|advise)\w*)|it (?:is|has been) (?:well )?(?:known|established|documented|recogni[sz]ed|reported|estimated))\b/i },
  { id: 'figure', en: 'It gives a figure', ar: 'يذكر رقمًا',
    re: /\d+(?:\.\d+)?\s?(?:%|percent\b|per cent\b)|\b\d[\d,.]*\s+(?:million|billion|thousand)\b|\bper\s+(?:1,?000|10,?000|100,?000)\b|\b(?:one|two|three|four)[- ](?:third|quarter|fifth|half)s?\b|\bodds ratio\b/i },
  { id: 'cause', en: 'It says one thing leads to another', ar: 'يقول إن شيئًا يؤدي إلى آخر',
    re: /\b(?:associated with|linked to|risk factors?\b[^.]{0,60}\b(?:is|are|include)|(?:increas|reduc|decreas|rais|lower|improv|prevent|worsen|impair)(?:es|e|ed|s)\s+(?:the\s+)?(?:\w+\s+){0,3}?(?:risk|chance|likelihood|incidence|mortality|morbidity|growth|absorption|immunity|outcomes?|infections?|contamination|diarrh?o?ea|malnutrition|survival|death|development)|leads? to|results? in|causes?\b(?!\s+of)|contributes? to|due to|predispos\w+|protects? (?:against|from)|(?:higher|lower|increased|reduced|greater|elevated) risk)\b/i },
  { id: 'common', en: 'It says how common or how serious something is', ar: 'يذكر مدى شيوع الشيء أو خطورته',
    re: /\b(?:prevalence|incidence|mortality|morbidity|burden|leading cause|major cause|common(?:est)? cause|most common|highly prevalent|widespread|epidemic|public health (?:problem|concern|issue))\b/i },
];

// The study's own words: its aims, what it did and found, its advice, and pointers to a table or figure.
const OWN = /\b(?:this|the present|the current|our|my)\s+(?:study|research|thesis|survey|work|paper|trial|review|findings?|results?|sample|data|analysis|population)\b|\b(?:we|our)\b|\bthe (?:study|results?|findings|survey|data|analysis|questionnaire|participants|respondents|researchers?|investigators?)\b|\b(?:participants|respondents|enrolled|recruited)\b|\bin (?:table|figure|fig\.?)\s*\(?\d|\((?:table|figure|fig\.?)\s*\d|\b(?:objectives?|aims?|aimed|hypothes[ie]s|research question)\b|\b(?:recommend(?:ation|ed that)?s?|should|need(?:s|ed)? to|must|further (?:research|studies)|future (?:research|studies)|limitations?)\b/i;
const OTHERS_FIRST = /\b(?:previous|other|several|many|recent|numerous|earlier) (?:studies|research|reports|authors|researchers|reviews|surveys)\b|\b(?:WHO|UNICEF|World Health Organi[sz]ation)\b/i;
// Saying that nobody has studied something is a gap, not a finding to cite.
const GAP = /\b(?:lack of|no|few|limited|scarce|little)\s+(?:\w+\s+){0,3}(?:research|studies|data|evidence|literature)\b/i;
// What the author reasons from what was just said ("This heavy workload likely contributes to …"), or says with
// care of the very place studied, is the author's own reading (phone test, 26 Dec 2026).
const CAREFUL = /\b(?:likely|probably|possibly|perhaps|may|might|could|appears? to|seems? to|suggests?)\b/i;
const POINTS_BACK = /^(?:this|these|such|those)\b/i;
const HERE = /\b(?:in|at|of|within) (?:this|our|the studied|the present) (?:cent(?:er|re)|orphanage|hospital|clinic|facility|institution|school|setting|population|sample|group|cohort|study)\b/i;
const GOAL = /\b(?:can|could|will|would|may) be (?:developed|designed|planned|used|introduced|tailored|targeted)\b/i;
/** A study named in the text by its author: "Another study by Gabbad found …". */
const NAMED = /\b(?:stud(?:y|ies)|research|survey|report|paper|work|trial|review)\s+(?:done |conducted |carried out |published )?by\s+[A-Z][\w'’-]+/i;
const GOES_ON = /^(?:this|these|such|those|it|they|thus|therefore|hence|as a result)\b/i;
const ET_AL = /\bet al\b/i;

const ENDS = /[.!?:;]["'”’)\]]*$/;
const HEADING = /^(?:chapter\b|table\b|figure\b|fig\.|\d+(?:\.\d+)+\.?\s+[A-Z]|[•▪*\-–]\s*$)/i;

/**
 * Lines a PDF broke in the middle of a sentence, joined again: a line that does not end one goes
 * on into the next when that line starts in lower case, or when it is long enough to be running text.
 */
export function joinLines(text) {
  const out = [];
  let gap = false;
  let width = 0;
  const lines = String(text || '').split('\n');
  // A page cut into lines of one width: there a full line that ends a sentence is still inside its paragraph.
  const long = lines.map((l) => l.trim()).filter((l) => l.length > 40);
  const cut = long.length > 20 && long.filter((l) => l.length <= 125).length / long.length > 0.9 && long.filter((l) => !ENDS.test(l)).length / long.length > 0.5;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) { gap = true; continue; }
    // A citation that fell on a line of its own belongs to the sentence above it.
    if (out.length && /^[[(]\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*[\])]\.?$/.test(line)) { const l = out[out.length - 1]; const end = l.match(/[.!?]$/)?.[0] || ''; out[out.length - 1] = `${end ? l.slice(0, -1) : l} ${line.replace(/\.$/, '')}${end}`; continue; }
    if (/^\d{1,4}(?:\s*\|\s*p\s?a\s?g\s?e)?$/i.test(line)) continue; // a page number between two halves
    const last = out[out.length - 1];
    const full = cut && !gap && width >= 75 && line.length > 12 && !HEADING.test(line) && /^["'“‘(]?[A-Z]/.test(line) && !HEADING.test(last || '') && !(last || '').startsWith('|') && !line.startsWith('|') && ENDS.test(last || '');
    if (full) { out[out.length - 1] = `${last} ${line}`; width = line.length; continue; }
    const open = last !== undefined && !ENDS.test(last) && !HEADING.test(last) && !last.startsWith('|');
    if (open && !line.startsWith('|') && (/^[a-z(,;]/.test(line) || (!gap && last.length > 55 && !HEADING.test(line) && line.length > 12))) out[out.length - 1] = `${last}${/[a-z]-$/.test(last) ? '' : ' '}${line}`;
    else out.push(line);
    gap = false;
    width = line.length;
  }
  return out;
}

const NOT_AN_END = /(?:\b(?:et al|e\.g|i\.e|etc|vs|dr|prof|fig|no|approx|st|mr|mrs)|\b[A-Z])\.$/i;
/** The whole sentences of one paragraph. */
export function wholeSentences(para) {
  const out = [];
  for (const bit of String(para).split(/(?<=[.!?]["'”’)\]]?)\s+(?=["'“‘(]?[A-Z0-9])|(?<=\[\d[\d, –-]*\])\s+(?=(?:Another|Other|A|An|In|The|This|These|Many|Several|Study|Studies|Regional)\s)/)) {
    if (out.length && NOT_AN_END.test(out[out.length - 1])) out[out.length - 1] += ` ${bit}`; else out.push(bit);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** The rule a sentence falls under, or null. before: the sentence before it in the same paragraph. */
export function needOf(sentence, before = '', parenMode) {
  const s = String(sentence || '').trim();
  if (s.split(/\s+/).length < 8 || !/^["'“‘(]?[A-Z0-9]/.test(s) || !/[.!]["'”’)\]]*$/.test(s) || s.startsWith('|')) return null;
  if (hasCitation(s, { parenMode }) || ET_AL.test(s) || /[؀-ۿ]/.test(s) || HEADING.test(s)) return null;
  if (before && GOES_ON.test(s) && (hasCitation(before, { parenMode }) || ET_AL.test(before))) return null;
  if (CAREFUL.test(s) && (POINTS_BACK.test(s) || HERE.test(s)) && !OTHERS_FIRST.test(s)) return null;
  if (GOAL.test(s) || (before && /^(?:it|they|this|these)\b/i.test(s) && !/\d/.test(s) && !cites(before, parenMode) && (OWN.test(before) || (CAREFUL.test(before) && POINTS_BACK.test(before))))) return null;
  if (GAP.test(s) || (OWN.test(s) && !OTHERS_FIRST.test(s))) return null;
  return NEEDS.find((n) => n.re.test(s)) || null;
}

const cites = (s, parenMode) => hasCitation(s, { parenMode }) || ET_AL.test(s);

/**
 * Whether a citation near a sentence covers it. list: the sentences of its paragraph; i: its place;
 * before, after: the sentences of the paragraphs around it. A citation covers
 *  - the one or two sentences before it, when they are on its point or it closes the paragraph;
 *  - the sentences after it that go on from it ("This …") or stay on its point;
 *  - the whole of a short paragraph it closes, and all that is told of a named study before it;
 *  - the paragraph beside its own, when both speak of the same thing.
 */
export function coveredBy(list, i, before = [], after = [], parenMode) {
  const cited = (s) => cites(s, parenMode);
  const s = list[i];
  for (let k = i + 1; k <= i + 2 && k < list.length; k += 1) {
    if (!cited(list[k])) continue;
    if (sharedTelling(s, list[k]) >= 1 || GOES_ON.test(list[k])) return true;
    break;
  }
  for (let k = i - 1; k >= 0 && k >= i - 3; k -= 1) {
    const chain = list.slice(k + 1, i + 1).every((x) => GOES_ON.test(x));
    if (cited(list[k])) { if (chain || (k >= i - 2 && sharedTelling(s, list[k]) >= 2)) return true; break; }
  }
  const next = list.findIndex((x, k) => k > i && cited(x));
  if (next > 0) {
    const from = list.slice(0, i + 1).findLastIndex((x) => NAMED.test(x));
    // Everything told of a named study, up to the citation that closes it.
    if (from >= 0 && !list.slice(from, next).some(cited)) return true;
    if (list.length <= 5 && next === list.length - 1 && !list.slice(0, next).some(cited) && (sharedTelling(s, list[next]) >= 1 || GOES_ON.test(list[next]))) return true;
  }
  if (list.some(cited)) return false; // the paragraph has its own sources, so the next one's are not for it
  const close = [...before.slice(-2), ...after.slice(0, 2)].filter(cited);
  return close.some((x) => sharedTelling(s, x) >= 2);
}

/** Every sentence of a passage that needs a source: [{ text, need }], in order, each once. */
export function sentencesNeedingSource(text, { parenMode = scanCitations(text).paren } = {}) {
  const out = [];
  const seen = new Set();
  const paras = joinLines(citationsInside(text)).map(wholeSentences);
  // The paragraph beside it, past the headings and the lines too short to say anything.
  const next = (k, step) => { for (let j = k + step; j >= 0 && j < paras.length; j += step) { const t = paras[j].join(' '); if (HEADING.test(t) || t.split(' ').length < 8) return []; return paras[j]; } return []; };
  paras.forEach((list, k) => {
    list.forEach((s, i) => {
      const need = needOf(s, list[i - 1] || '', parenMode);
      const key = s.toLowerCase();
      if (need && !seen.has(key) && !coveredBy(list, i, next(k, -1), next(k, 1), parenMode)) { seen.add(key); out.push({ text: s, need: need.id }); }
    });
  });
  return out;
}

const ARGUED = ['introduction', 'problem', 'rationale', 'literature', 'discussion'];

/** The sentences of a whole paper that need a source: read where it argues from others' work, never in its results. */
export function paperNeeds(text) {
  const parts = splitSections(bodyForChecklist(text));
  const read = ARGUED.map((id) => parts[id] || '').filter(Boolean);
  if (read.length) return sentencesNeedingSource(read.join('\n\n'));
  // No chapter it can name: the text above the reference list.
  return sentencesNeedingSource(String(text || '').split(/^\s*(?:references|bibliography)\s*$/im)[0]);
}

export const needById = (id) => NEEDS.find((n) => n.id === id) || null;
