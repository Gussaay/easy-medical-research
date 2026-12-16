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
  [/\bprove(s|d)?\b/i, (m) => ({ s: 'suggests', d: 'showed' }[m[1]] || 'suggest')],
  [/\bproven\b/i, () => 'shown'],
  [/\bconfirm(s|ed)?\b/i, (m) => `support${m[1] || ''}`],
  [/\b(definitively|conclusively|undoubtedly|unequivocally|indisputably)\s+/i, () => ''],
  [/\bbeyond (any )?doubt\b/i, () => ''],
  [/\bit is (now )?(well[- ])?established that\b/i, () => 'evidence suggests that'],
];
const CAUSE_EN = [
  [/\bcause(s|d)\b/i, (m) => (m[1] === 'd' ? 'was associated with' : 'is associated with')],
  [/\blead(s)? to\b/i, () => 'is associated with'],
  [/\bled to\b/i, () => 'was associated with'],
  [/\bresult(s|ed)? in\b/i, (m) => (m[1] === 'ed' ? 'was associated with' : 'is associated with')],
];
const CERTAIN_AR = [
  [/(أثبتت|أثبت|يثبت|تثبت)((?:\s+[^\s،.]+){0,3}?)\s+أن(?=\s)/, (m) => `${{ أثبتت: 'أشارت', أثبت: 'أشار', يثبت: 'يشير', تثبت: 'تشير' }[m[1]]}${m[2]} إلى أن`],
  [/(أثبتت|أثبت|يثبت|تثبت)/, (m) => ({ أثبتت: 'أظهرت', أثبت: 'أظهر', يثبت: 'يُظهر', تثبت: 'تُظهر' }[m[1]])],
  [/(بما لا يدع مجالا للشك|بما لا يدع مجالاً للشك|بلا أدنى شك|بلا شك|قطعياً|قطعيًا|قطعا|قطعاً)\s*/, () => ''],
  [/(من المؤكد أن|من الثابت أن)/, () => 'تشير الأدلة إلى أن'],
];
const CAUSE_AR = [
  [/(يسبب|تسبب|يؤدي إلى|تؤدي إلى|أدى إلى|أدت إلى)/, () => 'يرتبط بـ'],
];

const ARABIC = /[؀-ۿ]/;
export const CITED = /\[\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\]|\([^()]{0,120}?(?:19|20)\d{2}[a-z]?\)|[¹²³⁴⁵⁶⁷⁸⁹⁰]|\(\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\)/;

/** Replace the first match of each rule, never touching the citation marks. */
function soften(sentence, rules) {
  // Citations swapped out first, so a rule can never change them.
  const kept = [];
  let s = sentence.replace(new RegExp(CITED.source, 'g'), (c) => { kept.push(c); return `⟦${kept.length - 1}⟧`; });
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
  return { phrase: hit, text: s };
}

/** Flags for the writing quality check: [{ group:'claims', kind, phrase, quote, why, fix }]. */
export function claimStrength(sentences = [], { max = 8 } = {}) {
  const out = [];
  for (const s of sentences) {
    if (out.length >= max) break;
    if (!CITED.test(s)) continue;
    const ar = ARABIC.test(s);
    const certain = soften(s, ar ? CERTAIN_AR : CERTAIN_EN);
    if (certain) {
      out.push({
        group: 'claims', kind: 'certain', phrase: certain.phrase, quote: s, fix: { find: s, text: certain.text },
        why: [`"${certain.phrase}" is stronger than a cited study can usually carry. Say what the study found; check in Claim → source that it says so.`,
          `"${certain.phrase}" أقوى مما تحتمله دراسة واحدة عادة. اذكر ما وجدته الدراسة، وتأكد في أداة الادعاء ومصدره أنها تقول ذلك.`],
      });
      continue;
    }
    const cause = soften(s, ar ? CAUSE_AR : CAUSE_EN);
    if (cause) {
      out.push({
        group: 'claims', kind: 'cause', phrase: cause.phrase, quote: s, fix: { find: s, text: cause.text },
        why: [`"${cause.phrase}" claims cause. Only a trial, or a design built for it, shows cause; if the cited study is observational, write "is associated with".`,
          `"${cause.phrase}" يدّعي علاقة سببية. لا تثبت السببية إلا تجربة أو تصميم مخصص لها؛ إن كانت الدراسة المستشهد بها رصدية فاكتب "يرتبط بـ".`],
      });
    }
  }
  return out;
}
