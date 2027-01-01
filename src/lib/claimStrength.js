// Claim strength, sentence by sentence: a cited sentence whose wording is
// stronger than a single study can carry. Two kinds, in English and Arabic:
//   certain   "proves", "confirms", "clearly demonstrates", "beyond doubt":
//             one paper rarely proves anything; say what it found
//   cause     "causes", "leads to", "results in": only a trial, or a design
//             built for it, supports cause; most studies show an association
// Only sentences that cite a source are read, because the point is the gap
// between the wording and the cited evidence. The suggested rewording only
// changes the strong words; the citation, the numbers and the rest of the
// sentence stay character for character. Whether the source supports the
// claim at all stays with the researcher, in Claim → source. Pure — tested.

const CERTAIN_EN = [
  [/\bclearly (demonstrates|demonstrated|demonstrate|shows|showed|shown|show|proves|proved|prove|establishes|established|establish)\b/i, (m) => ({
    demonstrates: 'indicates', demonstrated: 'indicated', demonstrate: 'indicate', shows: 'suggests', showed: 'suggested', shown: 'suggested', show: 'suggest',
    proves: 'suggests', proved: 'suggested', prove: 'suggest', establishes: 'suggests', established: 'suggested', establish: 'suggest',
  }[m[1].toLowerCase()])],
  [/\b(proved) to be\b/i, () => 'appeared to be'],
  [/\b(has|have|had) proved\b/i, (m) => `${m[1]} shown`],
  [/\bprove(s|d)?\b/i, (m) => ({ s: 'suggests', d: 'showed' }[m[1]] || 'suggest')],
  // "A proven treatment" is a description, "it is proven that" a claim.
  [/(?<=\b(?:is|are|was|were|been|has|have|had|not) )proven\b|\bproven(?= (?:to|that)\b)/i, () => 'shown'],
  // "Confirmed cases" and "confirmed by culture" speak of a test, not of what a study found.
  [/(?<!(?:\b(?:is|are|was|were|be|been|being|of|with|had|or|and) |-))\bconfirm(s|ed)?\b(?= (?:that|the|these|this|those|our|their|its|a|an|previous|earlier)\b)/i, (m) => `support${m[1] || ''}`],
  [/\b(definitively|conclusively|undoubtedly|unequivocally|indisputably)\s+/i, () => ''],
  [/\bbeyond (any )?doubt\b/i, () => ''],
  [/\bit is (now )?(well[- ])?established that\b/i, () => 'evidence suggests that'],
];
// "The leading causes of death" and "similar results in Kenya" are nouns: they claim nothing.
const NOUN_BEFORE = "(?:the|these|those|this|that|a|an|our|their|its|his|her|such|other|similar|same|main|major|leading|common|commonest|chief|top|important|frequent|preventable|treatable|avoidable|underlying|known|unknown|possible|likely|infectious|specific|different|several|many|some|all|most|both|no|any|two|three|four|five|ten|comparable|better|worse|poor|good|mixed|promising|positive|negative|of|by|and|or|for|on|\\w+(?:ic|al|ous|ive|ary|able|ible))";
const VERB = `(?<!(?:^|[.;:(]\\s*|\\b${NOUN_BEFORE}\\s+))`;
const verb = (words, after = '') => new RegExp(`${VERB}\\b${words}\\b${after}`, 'i');
const CAUSE_EN = [
  // The words before the verb decide its form: may lead to, has led to, is caused by.
  [/\b(is|are|was|were|be|been|being) (?:mainly |mostly |largely |often )?caused by\b/i, (m) => `${m[1]} associated with`],
  [/\bcaused by\b/i, () => 'associated with'],
  [/\b(may|might|can|could|will|would|should|must|to|not) (?:cause|lead to|result in)\b/i, (m) => `${m[1]} be associated with`],
  [/\b(has|have|had) (?:caused|led to|resulted in)\b/i, (m) => `${m[1]} been associated with`],
  [verb('cause(s|d)', '(?!\\s+(?:of|for|and|or|in|among|were|was|are|is|include[sd]?|by|such|but|than|rather)\\b|\\s*[,.;:)]|$)'), (m) => (m[1] === 'd' ? 'was associated with' : 'is associated with')],
  [/\bleads to\b/i, () => 'is associated with'],
  [/\blead to\b/i, () => 'are associated with'],
  [/\bled to\b/i, () => 'was associated with'],
  [/\bresulted in\b/i, () => 'was associated with'],
  [verb('results in'), () => 'is associated with'],
];
// An edited sentence that does not read as English is not offered.
const BROKEN = /\bassociated with (?:of|by|in|to|for|from|that|and|or|with|is|are|was|were)\b|\b(?:is|are|was|were|be|been|may|can|could|will|would) (?:is|are|was|were)\b|\b(?:have|has|had) (?:is|are|was|were|suggests?|supports?|indicates?)\b|\b(?:leading|main|common|major|the|a|an|of) (?:is|are|was|were) associated\b/i;
const CERTAIN_AR = [
  [/(أثبتت|أثبت|يثبت|تثبت)((?:\s+[^\s،.]+){0,3}?)\s+أن(?=\s)/, (m) => `${{ أثبتت: 'أشارت', أثبت: 'أشار', يثبت: 'يشير', تثبت: 'تشير' }[m[1]]}${m[2]} إلى أن`],
  [/(أثبتت|أثبت|يثبت|تثبت)/, (m) => ({ أثبتت: 'أظهرت', أثبت: 'أظهر', يثبت: 'يُظهر', تثبت: 'تُظهر' }[m[1]])],
  [/(بما لا يدع مجالا للشك|بما لا يدع مجالاً للشك|بلا أدنى شك|بلا شك|قطعياً|قطعيًا|قطعا|قطعاً)\s*/, () => ''],
  [/(من المؤكد أن|من الثابت أن)/, () => 'تشير الأدلة إلى أن'],
];
const CAUSE_AR = [
  [/(يسبب|تسبب|يؤدي إلى|تؤدي إلى|أدى إلى|أدت إلى)/, () => 'يرتبط بـ'],
];

import { hasCitation, scanCitations } from './citationEngine.js';

const ARABIC = /[؀-ۿ]/;
export const CITED = /\[\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\]|\([^()]{0,120}?(?:19|20)\d{2}[a-z]?\)|[¹²³⁴⁵⁶⁷⁸⁹⁰]|\(\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\)/;

/** Text with a citation that stands after the full stop ("… of death. [3] Next") moved into its sentence. */
export const citationsInside = (text) => String(text || '').replace(/([.!?])[ \t]*(\[\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\])(?=\s|$)/g, ' $2$1');

/** A sentence that quotes another author word for word, or ends such a quotation, is not the author's to soften. */
const quotes = (s) => /[“"][^“”"]{25,}[”"]/.test(s) || /^[^“"]{25,}”/.test(s);

/** Replace the first match of each rule, never touching the citation marks. */
function soften(sentence, rules) {
  // Citations swapped out first, so a rule can never change them.
  const kept = [];
  let s = sentence;
  const scan = scanCitations(sentence);
  for (const g of [...scan.groups, ...scan.ambiguous].sort((a, b) => b.start - a.start)) {
    kept.push(g.raw); s = s.slice(0, g.start) + `⟦${kept.length - 1}⟧` + s.slice(g.end);
  }
  let hit = null;
  for (const [re, to] of rules) {
    const m = s.match(re);
    if (!m) continue;
    hit = hit || m[0].trim();
    let rep = to(m);
    if (m[0][0] === m[0][0].toUpperCase() && /[a-z]/i.test(m[0][0]) && rep) rep = rep[0].toUpperCase() + rep.slice(1);
    s = s.slice(0, m.index) + rep + s.slice(m.index + m[0].length);
  }
  if (!hit) return null;
  s = s.replace(/\s{2,}/g, ' ').replace(/^\s+/, '').replace(/^./, (c) => c.toUpperCase());
  s = s.replace(/⟦(\d+)⟧/g, (all, i) => kept[Number(i)]);
  if (BROKEN.test(s) && !BROKEN.test(sentence)) return null;
  return { phrase: hit, text: s };
}

/** Flags for the writing quality check: [{ group:'claims', kind, phrase, quote, why, fix }]. */
export function claimStrength(sentences = [], { max = 8 } = {}) {
  const out = [];
  const parenMode = scanCitations(sentences.join(' ')).paren;
  for (const s of sentences) {
    if (out.length >= max) break;
    const scan = scanCitations(s, { parenMode });
    const uncertainCitation = !hasCitation(s, { parenMode }) && scan.ambiguous.length > 0;
    // This is wording advice, not a verified source match. We may still
    // flag overclaiming beside an uncertain marker, explicitly labeled.
    if ((!hasCitation(s, { parenMode }) && !uncertainCitation) || quotes(s)) continue;
    const ar = ARABIC.test(s);
    const certain = soften(s, ar ? CERTAIN_AR : CERTAIN_EN);
    if (certain) {
      out.push({
        group: 'claims', kind: 'certain', ...(uncertainCitation ? { uncertainCitation: true } : {}), phrase: certain.phrase, quote: s, fix: { find: s, text: certain.text },
        why: [`"${certain.phrase}" is stronger than a cited study can usually carry. Say what the study found; check in Claim → source that it says so.`,
          `"${certain.phrase}" أقوى مما تحتمله دراسة واحدة عادة. اذكر ما وجدته الدراسة، وتأكد في أداة الادعاء ومصدره أنها تقول ذلك.`],
      });
      continue;
    }
    const cause = soften(s, ar ? CAUSE_AR : CAUSE_EN);
    if (cause) {
      out.push({
        group: 'claims', kind: 'cause', ...(uncertainCitation ? { uncertainCitation: true } : {}), phrase: cause.phrase, quote: s, fix: { find: s, text: cause.text },
        why: [`"${cause.phrase}" claims cause. Only a trial, or a design built for it, shows cause; if the cited study is observational, write "is associated with".`,
          `"${cause.phrase}" يدّعي علاقة سببية. لا تثبت السببية إلا تجربة أو تصميم مخصص لها؛ إن كانت الدراسة المستشهد بها رصدية فاكتب "يرتبط بـ".`],
      });
    }
  }
  return out;
}
