// Second wave of publishing ideas, from the same research:
// JANE-style abstract matching, EndNote-style reference-based journal
// suggestions, double-blind anonymising, and statcheck-style
// p-value sanity checks. Pure functions — tested.

const STOP = new Set(('the and for with from this that were was are has have had not but all can '
  + 'between among during after before into than then such other more most also using used use '
  + 'study studies patients children results methods background objective conclusion conclusions').split(' '));

export function topTerms(text, limit = 8) {
  const counts = new Map();
  for (const word of text.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/)) {
    if (word.length < 4 || STOP.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
}

// Words that mean the same field, so "infants feeding" finds "Paediatric Nutrition".
export const SAME_FIELD = [
  ['pediatric', 'paediatric', 'pediatrics', 'paediatrics', 'child', 'children', 'childhood', 'infant', 'infants', 'infancy', 'neonatal', 'neonate', 'newborn', 'adolescent', 'adolescents', 'youth'],
  ['nutrition', 'nutritional', 'feeding', 'diet', 'dietary', 'food', 'breastfeeding', 'malnutrition', 'undernutrition', 'stunting', 'wasting', 'growth', 'anthropometry'],
  ['maternal', 'mother', 'mothers', 'pregnancy', 'pregnant', 'obstetric', 'obstetrics', 'antenatal', 'perinatal'],
  ['public', 'community', 'population', 'epidemiology', 'epidemiological'],
  ['nursing', 'nurse', 'nurses', 'midwifery'],
];

const stem = (w) => w.toLowerCase().replace(/[^a-z]/g, '').replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '').slice(0, 7);

export function groupsOf(word) {
  const w = word.toLowerCase();
  const s = stem(w);
  return SAME_FIELD.map((g, i) => (g.some((x) => x === w || stem(x) === s) ? i : -1)).filter((i) => i >= 0);
}

const wordsIn = (list) => list.join(' ').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);

/** The words of a journal's title, subjects and keywords, ready to match. */
function journalWords(journal) {
  const main = wordsIn([journal.title || '', ...(journal.subjectsAll || journal.subjects || [])]);
  const keys = wordsIn(journal.keywords || []);
  return {
    stems: new Set([...main, ...keys].map(stem)),
    mainGroups: new Set(main.flatMap(groupsOf)),
    keyGroups: new Set(keys.flatMap(groupsOf)),
  };
}

/**
 * How well a journal covers one word: 1 for the word itself, 0.7 for a word of
 * the same field in its title or subjects, 0.5 for one only in its keywords.
 */
function cover(jw, term) {
  if (jw.stems.has(stem(term))) return 1;
  const groups = groupsOf(term);
  if (groups.some((g) => jw.mainGroups.has(g))) return 0.7;
  if (groups.some((g) => jw.keyGroups.has(g))) return 0.5;
  return 0;
}

/** How well a journal covers the given words, 0–100. */
export function wordsMatch(words, journal) {
  const terms = [...new Set((words || []).map((w) => String(w).toLowerCase()).filter((w) => w.length >= 3 && !STOP.has(w)))];
  if (!terms.length) return 0;
  const jw = journalWords(journal);
  return Math.round((terms.reduce((sum, t) => sum + cover(jw, t), 0) / terms.length) * 100);
}

/** Match score 0–100: the abstract's main terms against the journal's title, subjects and keywords. */
export function matchScore(abstract, journal) {
  return wordsMatch(topTerms(abstract, 12), journal);
}

/** EndNote Manuscript Matcher idea: journals your own references
 *  (here: saved library) publish in most — where your field lives. */
export function fieldJournals(library) {
  const counts = new Map();
  for (const paper of library) {
    const journal = (paper.journal || '').trim();
    if (journal) counts.set(journal, (counts.get(journal) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([journal, count]) => ({ journal, count }));
}

/** Double-blind anonymiser: strip emails, ORCID, affiliations lines,
 *  acknowledgements and self-identifying phrases. */
export function anonymize(text, names = []) {
  let out = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email removed]')
    .replace(/\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g, '[ORCID removed]')
    .replace(/^.*\b(university|hospital|institute|faculty|department of|ministry of)\b.*$/gim,
      '[affiliation removed]')
    .replace(/acknowledgements?[\s\S]*?(?=\n\s*\n|\breferences\b|$)/i, '[acknowledgements removed for blind review]')
    .replace(/\b(our previous (study|work)|we previously (reported|published|showed))\b/gi,
      'a previous study');
  for (const name of names.filter(Boolean)) {
    out = out.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[author]');
  }
  return out;
}

/** Words that say a result is not significant, with up to a few words between the "not" and it. */
export const NOT_SIGNIFICANT = /\b(?:not|no|non|nor|never|neither|without|lack(?:ed|s|ing)? (?:of )?|fail(?:ed|s)? to|didn['’]t|wasn['’]t|weren['’]t|isn['’]t|aren['’]t|don['’]t|hardly)\b[^.;:]{0,60}?\bsignifican(?:t|tly|ce)\b|\binsignifican(?:t|tly|ce)\b|\bnon-?significan(?:t|tly|ce)\b/i;

/** The same sentence with its wording turned round to agree with the p value, or null when it cannot be done safely. */
export function agreeWith(sentence, says) {
  const s = String(sentence);
  const out = says === 'significant'
    ? s.replace(/\b(there) (is|was) (?:a )?((?:statistically )?significant(?:ly)?)\b/i, '$1 $2 no $3')
      .replace(s, (x) => x.replace(/\b(is|was|are|were) ((?:statistically )?significant(?:ly)?)\b/i, '$1 not $2'))
    : s.replace(/\b(is|was|are|were) not ((?:statistically )?significant(?:ly)?)\b/i, '$1 $2').replace(/\b(no|non-?) ?((?:statistically )?significant)\b/i, (_, n, w) => (/^non/i.test(n) ? w : `a ${w}`));
  return out !== s ? out : says === 'significant' && /\ba (?:statistically )?significant\b/i.test(s) ? s.replace(/\ba ((?:statistically )?significant)\b/i, 'no $1') : null;
}

/** statcheck-lite: flag p-values whose wording contradicts them. */
export function statCheck(text) {
  const flags = [];
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const all = [...sentence.matchAll(/\bp\s*(?:-?\s*value)?\s*(?:of|was|is)?\s*([=<])\s*(0?\.\d+)/gi)];
    let from = 0;
    for (const [i, m] of all.entries()) {
      const p = Number(m[2]);
      const end = m.index + m[0].length;
      // Only the words this p value stands beside are judged: "A was significant (p = 0.01), B was not significant (p = 0.4)".
      const before = sentence.slice(from, m.index);
      const part = /signific/i.test(before) || i < all.length - 1 ? before : sentence.slice(from);
      from = end;
      const saysNot = NOT_SIGNIFICANT.test(part);
      const saysSignificant = !saysNot && /\bsignificant(ly)?\b/i.test(part);
      const flag = (problem, more = {}) => flags.push({ sentence: sentence.trim(), problem, written: m[0], ...more });
      // "p < 0.05" is a level; "p < 0.3" beside "significant" is still the author's to explain.
      if (p >= 0.05 && saysSignificant && !(m[1] === '<' && p === 0.05)) flag(`Called significant but p = ${m[2]} (≥ 0.05)`, { says: 'significant' });
      if (p < 0.05 && saysNot) flag(`Called not significant but p = ${m[2]} (< 0.05)`, { says: 'not' });
      if (m[1] === '=' && /^0?\.000$/.test(m[2])) flag('p = 0.000 is impossible — report p < 0.001');
    }
  }
  return flags.slice(0, 10);
}
