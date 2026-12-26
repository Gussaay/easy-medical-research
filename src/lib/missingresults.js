// Results the data file holds and the results chapter does not give yet: each with its sentence, its table,
// how much it matters for this paper, and what it means for the discussion and the recommendations
// (phone test, 26 Dec 2026: "are all of these missed results, to which extent important to add, how will it
// be added as a table including the description, and how will this affect the discussion").
// One list, so no other box on the page counts them again. The numbers are those of the Analysis page. Pure.
import { crossTab, groupsOf, levelsOf, runAnalysis, stemOf } from './analysisplus.js';
import { describe } from './stats.js';
import { adjustedResult, dataFacts, compareResults, crossPercents, oneOff, sentencesOf, wordsOf } from './resultscheck.js';
import { isIdColumn } from './studyroles.js';
import { makeRow } from './tables.js';

const n1 = (v, d = 1) => String(Number(Number(v).toFixed(d)));
const n2 = (v) => Number(v).toFixed(2);
const pct = (a, b) => `${n1((a / b) * 100)}%`;
const showP = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);
const MONTHS = /\b(january|february|march|april|june|july|august|september|october|november|december)\b/gi;
const lower = (s) => { const t = String(s || '').trim().replace(MONTHS, (m) => m[0].toUpperCase() + m.slice(1).toLowerCase()); return /^[A-Z][a-z]/.test(t) && !new RegExp(MONTHS.source, 'i').test(t.split(' ')[0]) ? t[0].toLowerCase() + t.slice(1) : t; };
const upper = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const joined = (list) => (list.length < 2 ? list[0] || '' : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
const GENERIC = /^(yes|no|1|0|2|true|false|present|absent|positive|negative|نعم|لا)$/i;

/** The next free table number of a text: one more than the highest a caption or a sentence uses. */
export const nextTable = (text) => Math.max(0, ...[...String(text || '').matchAll(/\btable\s*\(?\s*(\d{1,2})\b/gi)].map((m) => Number(m[1]))) + 1;

// Words that a variable's name shares with half of any paper say nothing about which one is meant.
const LOOSE = new Set('group groups type level status time date day days week weeks month months year years start end study score overall per january february march april may june july august september october november december'.split(' '));
const own = (label) => [...new Set(wordsOf(label).filter((w) => !LOOSE.has(w)))];
const MONTH_IN = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
const monthsOf = (s) => (String(s).toLowerCase().match(MONTH_IN) || []).map((m) => m.slice(0, 3));
const initials = (s) => (String(s).toLowerCase().match(/[a-z]+/g) || []).map((w) => w[0]).join('');
const SAME = { sex: ['gender'], gender: ['sex'], formula: ['feeding'], weight: ['wt'] };
const has = (words, w) => words.some((t) => t === w || oneOff(t, w) || (SAME[w] || []).includes(t) || (w.length >= 5 && (t.startsWith(w.slice(0, -1)) || w.startsWith(t.slice(0, -1)) && t.length >= 5)));

/** Does a passage name this variable: at least half of its own words, or a short name of it ("FTT")? */
export function names(passage, field) {
  const label = field.label || field.name;
  const words = wordsOf(passage);
  const short = (label.match(/\b[A-Z]{2,5}\b/g) || []).map((x) => x.toLowerCase());
  if (short.some((x) => words.includes(x) || initials(passage).includes(x))) return true;
  const mine = own(label).filter((w) => !short.includes(w));
  // Feeding "more than 180 ml/kg/day": a group's own name stands for the variable too.
  const level = [...new Set((field.options || []).flatMap((o) => own(o)))].filter((w) => w.length >= 5 && !/^(more|less|than|normal|other)$/.test(w));
  const hits = mine.filter((w) => has(words, w)).length;
  if (!mine.length ? !wordsOf(label).some((w) => has(words, w)) : hits < Math.ceil(mine.length / 2) && !level.some((w) => has(words, w))) return false;
  // "Weight on 15 January" is not the weight of a passage that speaks of February.
  const when = monthsOf(label); const there = monthsOf(passage);
  return !when.length || !there.length || when.some((m) => there.includes(m));
}

const P_SAID = /\bp\s*[-‐]?\s*(?:value|[<=>≤]|\()|\bsignifican/i;
/** Does the results chapter already test these two variables against each other, in words or in a table? */
export function reportsTest(results, a, b) {
  const both = (x) => names(x, a) && names(x, b);
  if (sentencesOf(results).some((s) => s.length < 500 && !/\btable\s*\(?\d+\)?\s*:/i.test(s) && P_SAID.test(s) && both(s))) return true;
  // A table whose caption names both, with a p value in the lines under it.
  const lines = String(results || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.some((l, i) => {
    if (!/^(\*\*)?table\b/i.test(l) || l.length > 700) return false;
    const upTo = lines.slice(i + 1, i + 26).findIndex((x) => /^(\*\*)?(table|figure)\b/i.test(x));
    const under = lines.slice(i + 1, i + 1 + (upTo < 0 ? 25 : upTo));
    const head = [l, ...under.slice(0, 3)].join(' ');
    // Several measures in one table stand in its first column.
    return names(head, b) && (names(l, a) || under.some((x) => x.startsWith('|') && names(x.split('|')[1] || '', a))) && P_SAID.test([l, ...under].join(' '));
  });
}

/** The words that say the study asked for something: its title, its aim and its objectives. */
function askedWords(text, sections) {
  const aims = sentencesOf([sections.introduction, sections.problem, sections.rationale, sections.abstract].filter(Boolean).join('\n')).filter((s) => /\b(objectives?|aims?|aimed|purpose|research questions?)\b/i.test(s)).join(' ');
  const title = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' ').slice(0, 400);
  // The objectives end where the methods begin, also when one heading holds both.
  const goals = String(sections.objectives || '').split(/\n[^\n]{0,20}\b(?:materials?|methods?|methodology|study design)\b/i)[0].slice(0, 1500);
  const all = `${title} ${goals} ${aims}`;
  // "To determine the risk factors of …" asks for each factor that was measured, whatever its name.
  return { words: new Set(wordsOf(all)), factors: /\b(risk factors?|factors? (?:associated|related|affecting|influencing)|associated factors|predictors?|determinants?|causes of)\b/i.test(all) };
}
/** What a result says once it is corrected: 'yes', 'no', or 'corrected' (significant only before correction). */
function verdict(r) {
  if (!Number.isFinite(r.p)) return { is: 'none' };
  if (r.p >= 0.05) return { is: 'no' };
  const adj = adjustedResult(r.adjusted);
  if (!r.primary && Number.isFinite(r.holmP) && r.holmP >= 0.05) return { is: 'corrected', how: `after Holm correction for the number of tests (${showP(r.holmP)})` };
  if (adj && adj.p >= 0.05) return { is: 'corrected', how: `after adjustment for ${adj.for} (${adj.pText})` };
  return { is: 'yes' };
}
const tail = (v) => (v.is === 'corrected' ? `, but the difference was not statistically significant ${v.how}` : v.is === 'no' ? '; the difference was not statistically significant' : '');

const spread = (g) => (g.normal ? `${n2(g.mean)} (${n2(g.sd)})` : `${n2(g.median)} (${n2(g.q1)} to ${n2(g.q3)})`);

/** The rows of a table and the sentence for one variable against the outcome. */
function against(dataset, r, of) {
  const label = lower(r.field.label || r.field.name);
  const out = lower(of.label || of.name);
  const v = verdict(r);
  const p = Number.isFinite(r.p) ? showP(r.p) : '';
  if (r.spec.test === 'compare') {
    const a = runAnalysis(dataset, { test: 'compare', varA: r.spec.varA, varB: r.spec.varB }, { inner: true });
    const g = a.view.groups;
    const all = g.every((x) => x.normal);
    const groups = g.map((x) => ({ ...x, normal: all }));
    const what = all ? 'mean' : 'median';
    if (r.spec.varA === r.field.name) {
      const said = `${/^mean\b/i.test(label) && all ? '' : `${what} `}${label}`;
      const [hi, lo] = groups.length === 2 ? [...groups].sort((x, y) => (all ? y.mean - x.mean : y.median - x.median)) : [];
      const val = (x) => n2(all ? x.mean : x.median);
      return {
        v, kind: 'groups', cols: groups.map((x) => `${x.label} (n = ${x.n})`),
        row: [`${upper(label)}, ${all ? 'mean (SD)' : 'median (IQR)'}`, ...groups.map(spread), p.replace(/^p (= )?/, '') || 'not tested'],
        sentence: hi ? `The ${said} was ${val(hi) === val(lo) ? `${val(hi)} in both groups` : `higher in the "${hi.label}" group (${val(hi)}) than in the "${lo.label}" group (${val(lo)})`}${p ? ` (${p})` : ''}${tail(v)}.`
          : `The ${said} was ${joined(groups.map((x) => `${val(x)} in the "${x.label}" group`))}${p ? ` (${p})` : ''}${tail(v)}.`,
      };
    }
    return {
      v, kind: 'levels', cols: ['n', `${upper(out)}, ${all ? 'mean (SD)' : 'median (IQR)'}`],
      rows: groups.map((x, i) => [i ? x.label : `${upper(label)}: ${x.label}`, String(x.n), spread(x), i ? '' : p.replace(/^p (= )?/, '')]),
      sentence: `The ${what} ${out} was ${joined(groups.map((x) => `${n2(all ? x.mean : x.median)} for "${x.label}"`))} by ${label}${p ? ` (${p})` : ''}${tail(v)}.`,
    };
  }
  if (r.spec.test === 'categorical') {
    const ct = crossTab(dataset, r.field.name, of.name);
    const at = ct.cols.length - 1;
    const event = ct.cols[at];
    const parts = ct.rows.map((x, i) => `${ct.table[i][at]} of ${ct.rowTotals[i]} (${pct(ct.table[i][at], ct.rowTotals[i])}) in the "${x}" group`);
    const by = `By ${label}, `;
    return {
      v, kind: 'cross', cols: ct.cols.map((c, j) => `${c} (n = ${ct.colTotals[j]})`),
      rows: ct.rows.map((x, i) => [`${upper(label)}: ${x} (n = ${ct.rowTotals[i]})`, ...ct.table[i].map((c) => `${c} (${pct(c, ct.rowTotals[i])})`), i ? '' : p.replace(/^p (= )?/, '')]),
      sentence: ct.cols.length === 2
        ? `${by}${GENERIC.test(event) ? `${out} was "${event}"` : `${lower(event)} was found`} in ${joined(parts)}${p ? ` (${p})` : ''}${tail(v)}.`
        : `There was ${v.is === 'yes' ? 'a' : 'no'} statistically significant association between ${label} and ${out}${p ? ` (${p})` : ''}${v.is === 'corrected' ? ` ${v.how}` : ''}.`,
    };
  }
  const a = runAnalysis(dataset, r.spec, { inner: true });
  return {
    v, kind: 'corr', cols: ['n', 'Correlation (r)'], row: [upper(label), String(a.n ?? dataset.records.length), n2(a.r), p.replace(/^p (= )?/, '')],
    sentence: `${upper(label)} and ${out} were ${v.is === 'yes' ? `${a.r > 0 ? 'positively' : 'negatively'} correlated` : 'not clearly correlated'} (r = ${n2(a.r)}${p ? `, ${p}` : ''})${v.is === 'corrected' ? ` ${v.how}` : ''}.`,
  };
}

/** One variable described for everyone. */
function alone(dataset, field) {
  const label = lower(field.label || field.name);
  if (['number', 'scale'].includes(field.type)) {
    const xs = dataset.records.map((r) => r.values[field.name]).filter((x) => x !== null && x !== undefined && x !== '').map(Number).filter(Number.isFinite);
    if (!xs.length) return null;
    const d = describe(xs);
    return { kind: 'number', cols: ['n', 'Mean (SD)', 'Median', 'Range'], row: [upper(label), String(d.n), `${n2(d.mean)} (${n2(d.sd)})`, n2(d.median), `${n2(Math.min(...xs))} to ${n2(Math.max(...xs))}`], sentence: `The ${/^mean\b/i.test(label) ? '' : 'mean '}${label} was ${n2(d.mean)} (SD ${n2(d.sd)}).` };
  }
  const { levels } = levelsOf(dataset, field.name);
  if (levels.length < 2 || levels.length > 12) return null;
  const c = levels.map((l) => [l, dataset.records.filter((r) => String(r.values[field.name] ?? '') === l).length]);
  const n = c.reduce((a, [, k]) => a + k, 0);
  return { kind: 'levels1', cols: ['n (%)'], rows: c.map(([l, k]) => [`${upper(label)}: ${l}`, `${k} (${pct(k, n)})`]), sentence: `By ${label}, there were ${joined(c.map(([l, k]) => `${k} (${pct(k, n)}) ${l}`))}.` };
}

const familyOf = (f) => (/\d/.test(`${f.name}${f.label}`) && ['number', 'scale'].includes(f.type) ? stemOf(f.name) || f.name : f.name);
const familyName = (fields) => (fields.length === 1 ? lower(fields[0].label || fields[0].name)
  : lower(fields[0].label || fields[0].name).replace(/\s*\b(?:at|on|in|for)?\s*(?:visit\s*)?\d+\S*(?:\s*(?:st|nd|rd|th))?\s*(?:january|february|march|april|may|june|july|august|september|october|november|december|weeks?|months?|days?)?\s*$/i, '').trim() || lower(fields[0].label));

/**
 * What is not in the results yet:
 * [{ id, label, asked, verdict, sentence, table, caption, rows: [cells], note, discuss, advise: [en, ar], why: [en, ar], already: [sentence] }].
 * rows: the analyses of the Analysis page against the main outcome (runAll().rows); outcome: that column's name;
 * skipped: the columns left out of them because they make up the outcome.
 */
export function missingResults({ dataset, rows: tests = [], skipped = [], outcome = '', text = '', results = '', sections = {} }) {
  if (!dataset?.records?.length || !String(results).trim()) return [];
  const of = dataset.fields.find((f) => f.name === outcome) || null;
  const facts = dataFacts(dataset.fields, dataset.records);
  const said = new Map(compareResults(results, facts, crossPercents(dataset.fields, dataset.records)).rows.map((r) => [r.fact.name, r.status]));
  const asked = askedWords(text, sections);
  const later = sentencesOf([sections.discussion, sections.conclusion].filter(Boolean).join('\n'));
  const tested = new Map(tests.filter((r) => r.field && !r.error).map((r) => [r.field.name, r]));

  const groups = new Map();
  for (const f of dataset.fields) {
    if (f.name === outcome || !['number', 'scale', 'choice', 'yesno'].includes(f.type) || isIdColumn(f)) continue;
    const r = of && tested.get(f.name);
    const need = r ? !reportsTest(results, f, of) && 'test' : said.get(f.name) === 'missing' && 'alone';
    if (!need) continue;
    const key = `${need}:${familyOf(f)}`;
    if (!groups.has(key)) groups.set(key, { need, fields: [] });
    groups.get(key).fields.push(f);
  }

  const table = nextTable(text);
  const list = [];
  for (const [key, { need, fields }] of groups) {
    const parts = fields.map((f) => { try { return need === 'test' ? against(dataset, tested.get(f.name), of) : alone(dataset, f); } catch { return null; } }).filter(Boolean);
    if (!parts.length) continue;
    const same = parts.filter((x) => x.kind === parts[0].kind && x.cols.join('|') === parts[0].cols.join('|'));
    const label = familyName(fields.slice(0, same.length));
    const wanted = own(fields.map((f) => f.label || f.name).join(' '));
    const isAsked = Boolean(wanted.length) && wanted.some((w) => asked.words.has(w)) && [...new Set(own(label))].filter((w) => asked.words.has(w)).length >= Math.min(2, new Set(own(label)).size);
    // Weight, where the outcome is worked out from weight for age: a difference is there by definition.
    const part = need === 'test' && own(label).length > 0 && dataset.fields.some((f) => skipped.includes(f.name) && ['number', 'scale'].includes(f.type) && own(label).every((w) => has(wordsOf(f.label || f.name), w)));
    const factor = !part && need === 'test' && asked.factors;
    const is = same.some((x) => x.v?.is === 'yes') ? 'yes' : same.some((x) => x.v?.is === 'corrected') ? 'corrected' : need === 'test' ? 'no' : '';
    const outName = of ? lower(of.label || of.name) : '';
    const head = need === 'test' ? ['Variable', ...parts[0].cols, 'P value'] : ['Variable', ...parts[0].cols];
    const body = same.flatMap((x) => x.rows || [x.row]);
    const corrected = same.some((x) => x.v?.is === 'corrected');
    list.push({
      id: key, fields: fields.map((f) => f.name), label, asked: (isAsked && !part) || factor, verdict: is, table,
      sentence: `${same.map((x) => x.sentence).join(' ')} The figures are shown in Table ${table}.`,
      caption: `Table ${table}: ${upper(label)}${need === 'test' ? ` and ${outName}` : ''}`,
      rows: [head, ...body].map(makeRow),
      note: corrected ? 'P values are before correction for the number of tests.' : '',
      discuss: need !== 'test' ? '' : part ? `The difference in ${label} was expected, because ${outName} is worked out from it (Table ${table}).` : is === 'yes'
        ? `In this study, ${label} was associated with ${outName} (Table ${table}). This shows that they occurred together, not that one caused the other.`
        : is === 'corrected' ? `In this study, ${label} differed by ${outName} when each result was read alone, but not once the number of tests or the other factors were taken into account (Table ${table}). This link is therefore uncertain.`
        : `In this study, there was no clear association between ${label} and ${outName} (Table ${table}). With ${dataset.records.length} participants, a small difference could have been missed.`,
      advise: need !== 'test' ? ['It describes your participants, so it does not change your recommendations.', 'يصف المشاركين، فلا يغيّر توصياتك.']
        : part ? ['It changes nothing in your recommendations: your outcome is worked out from it.', 'لا يغيّر شيئًا في توصياتك: نتيجتك محسوبة منه.']
        : is === 'yes' ? ['You can use it in a recommendation, worded as an association and not as a cause.', 'يمكنك استعماله في توصية، بصيغة ارتباط لا سبب.']
          : is === 'corrected' ? ['Do not base a recommendation on it: the difference does not hold after correction.', 'لا تبنِ عليه توصية: الفرق لا يثبت بعد التصحيح.']
          : ['Do not base a recommendation on it: your data do not show a clear difference.', 'لا تبنِ عليه توصية: بياناتك لا تُظهر فرقًا واضحًا.'],
      why: part ? ['Optional: your outcome is worked out from this, so a difference is expected.', 'اختياري: نتيجتك محسوبة من هذا، فالفرق متوقع.']
        : factor ? ['Important: your objectives ask for the factors linked to the outcome, and you measured this one.', 'مهم: أهدافك تسأل عن العوامل المرتبطة بالنتيجة، وقد قست هذا العامل.']
        : isAsked ? ['Important: your title or objectives ask about this.', 'مهم: عنوانك أو أهدافك تسأل عن هذا.']
        : is === 'yes' ? ['Worth adding: your data show a clear difference, though your objectives do not ask about it.', 'يستحق الإضافة: بياناتك تُظهر فرقًا واضحًا وإن لم تسأل أهدافك عنه.']
          : ['Optional: your objectives do not ask about it.', 'اختياري: أهدافك لا تسأل عنه.'],
      already: need === 'test' ? later.filter((s) => s.length < 500 && [...new Set(own(label))].length && [...new Set(own(label))].every((w) => wordsOf(s).includes(w))).slice(0, 2) : [],
    });
  }
  // What the paper asks for first, then what the data show clearly, then the rest.
  const rank = (x) => (x.asked ? 0 : x.verdict === 'yes' && !/^Optional/.test(x.why[0]) ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b));
}
