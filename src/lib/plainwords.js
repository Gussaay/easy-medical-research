// A ready sentence in place of advice: the plainer wording of a sentence the check stopped at, made
// from the author's own words (phone test, 26 Dec 2026: "suggestion of sentence change better than ask
// user to enter the change"). Rules only, so nothing is invented; '' when no rule is sure. Pure.
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const JOIN = (a, b) => {
  const x = a.trim().replace(/,$/, '');
  const y = b.trim();
  // "physical growth disorders" and "cognitive and behavioral issues": a second "and" reads badly.
  return /\b(?:and|or)\b/.test(`${x} ${y.split(/[,.;]/)[0]}`) ? `${x} as well as ${y}` : `${x} and ${y}`;
};

const RULES = [
  // it is not only X but also Y -> X and Y
  [/\b(?:not only|not just)\s+([^.;]{3,90}?),?\s+but(?:\s+also)?\s+([^.;]+)/i, (m) => (/^(?:does|do|did|is|are|was|were|has|have|can)\b/i.test(m[1]) ? null : JOIN(m[1], m[2]))],
  [/\b(underscores|highlights|emphasi[sz]es) the (?:importance|significance|need) of (this|the present|the current) (study|research|work|survey) in providing\b/i, (m) => `shows why ${m[2]} ${m[3]} is needed to provide`],
  [/\b(underscores|highlights|emphasi[sz]es) the (?:importance|significance|critical importance) of\b/i, () => 'shows the need for'],
  [/\b(underscores|highlights|emphasi[sz]es) the (?:critical |urgent |pressing )?need (for|to)\b/i, (m) => (m[2] === 'to' ? 'shows a need to' : 'shows a need for')],
  [/\b(underscore|highlight|emphasi[sz]e) the (?:importance|significance|critical importance) of\b/i, () => 'show the need for'],
  [/\b(underscore|highlight|emphasi[sz]e) the (?:critical |urgent |pressing )?need (for|to)\b/i, (m) => `show a need ${m[2]}`],
  [/\bplays? (?:an? )?(?:crucial|pivotal|vital|key|significant|critical|central|important) roles? in\b/i, (m) => (/^plays/i.test(m[0]) ? 'contributes to' : 'contribute to')],
  [/\b(?:stands|serves) as a (?:testament to|reminder of)\b|\b(?:is|remains) a testament to\b/i, () => 'shows'],
  [/\bin today's (?:fast-paced|rapidly changing|modern|ever-changing) (?:world|era|society),?\s*/i, () => ''],
  [/\bdelves? (?:into|deeper into)\b/i, (m) => (/^delves/i.test(m[0]) ? 'examines' : 'examine')],
  [/\bdelving (?:into|deeper into)\b/i, () => 'examining'],
  [/\bnavigat(e|es|ing) the (?:complexities|challenges|intricacies) of\b/i, (m) => ({ e: 'manage', es: 'manages', ing: 'managing' }[m[1].toLowerCase()])],
  [/\bin the realm of\b/i, () => 'in'],
  [/\bpaving the way for\b/i, () => 'allowing'],
  [/\bdespite (?:these|its|the) challenges,?\s*/i, () => ''],
  [/\bit is (?:widely|generally|commonly) (?:believed|accepted|known|recogni[sz]ed) that\s+/i, () => ''],
  // Openers that carry nothing (scientific writing lectures, 27 Dec 2026).
  [/\bas (?:it )?is well[- ]known,?\s+/i, () => ''],
  [/\bit should be (?:emphasi[sz]ed|stressed|mentioned) that\s+/i, () => ''],
  [/\bit is (?:important|worth|crucial) (?:to note|noting|to mention|to highlight) that\s+|\bit should be noted that\s+/i, () => ''],
];

/** The sentence in plainer words, or ''. */
export function plainer(sentence) {
  const s = String(sentence || '');
  let out = s;
  for (const [re, to] of RULES) {
    const m = out.match(re);
    if (!m) continue;
    const words = to(m);
    if (words === null || words === undefined) continue;
    const at = m.index;
    let rest = out.slice(at + m[0].length);
    if (!words && at === 0) rest = cap(rest);
    out = `${out.slice(0, at)}${at === 0 ? cap(words) : words}${rest}`.replace(/ {2,}/g, ' ').replace(/\s+([,.;])/g, '$1');
  }
  // Both words may stand with a comma left before "and".
  return out.trim() !== s.trim() && out.trim().split(/\s+/).length >= 4 ? out.trim() : '';
}
