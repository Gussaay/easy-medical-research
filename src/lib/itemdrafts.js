// The first draft of a missing reporting item, filled from the data file and from what the paper already
// says (phone test, 26 Dec 2026: "it should be answered from the line list already available"). Only what
// neither of them can tell stays in [brackets] for the author. Pure.
import { levelsOf } from './analysisplus.js';
import { checklistDraft, wilsonCI } from './fixes.js';
import { describe } from './stats.js';

const pct = (a, n) => `${Number(((a / n) * 100).toFixed(1))}%`;
const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const values = (dataset, name) => dataset.records.map((r) => r.values[name]).filter((v) => v !== null && v !== undefined && v !== '');
const GENERIC = /^(yes|no|1|0|2|true|false|present|absent)$/i;

/** Who took part, from the file: how many, their sex and their age. '' for what it does not hold. */
export function participants(dataset) {
  const n = dataset?.records?.length || 0;
  if (!n) return null;
  const named = (re) => dataset.fields.filter((f) => re.test(String(f.label || f.name).trim()));
  const sex = named(/^(sex|gender|الجنس|النوع)\b/i).find((f) => { const { levels } = levelsOf(dataset, f.name); return levels.length === 2; });
  const age = named(/^(age|mean age|العمر)\b(?!.*(group|categor|class))/i).find((f) => ['number', 'scale'].includes(f.type) && values(dataset, f.name).map(Number).some(Number.isFinite));
  const out = { n, sex: '', age: '' };
  if (sex) {
    const all = values(dataset, sex.name).map(String);
    const { levels } = levelsOf(dataset, sex.name);
    const first = levels.find((l) => /^(male|boy|m|ذكر)/i.test(l)) || levels[0];
    if (!GENERIC.test(first)) out.sex = `${all.filter((v) => v === first).length} (${pct(all.filter((v) => v === first).length, all.length)}) were ${lower(first)}`;
  }
  if (age) {
    const d = describe(values(dataset, age.name).map(Number).filter(Number.isFinite));
    // The unit stands in the name, or in the groups of an age column beside it ("1 month to 2 months").
    const groups = named(/^age\b/i).flatMap((f) => f.options || []).join(' ');
    const unit = [`${age.label || ''} ${age.name} ${age.unit || ''}`, groups].map((x) => x.match(/\b(day|week|month|year)s?\b/i)?.[1]).find(Boolean)?.toLowerCase();
    out.age = `the mean age was ${d.mean.toFixed(1)}${unit ? ` ${unit}s` : ' [days, months or years]'} (SD ${d.sd.toFixed(1)})`;
  }
  return out;
}

/** The main outcome in one line: how many had it, with the interval; or its mean. */
export function mainEstimate(dataset, outcome) {
  const f = dataset?.fields?.find((x) => x.name === outcome);
  if (!f) return null;
  const all = values(dataset, outcome);
  if (['number', 'scale'].includes(f.type)) {
    const d = describe(all.map(Number).filter(Number.isFinite));
    if (d.n < 3) return null;
    const half = 1.96 * (d.sd / Math.sqrt(d.n));
    return `The mean ${lower(f.label || f.name)} was ${d.mean.toFixed(2)} (95% CI ${(d.mean - half).toFixed(2)} to ${(d.mean + half).toFixed(2)}).`;
  }
  const { levels } = levelsOf(dataset, outcome);
  if (levels.length !== 2) return null;
  const event = levels.find((l) => /^(yes|1|true|present|positive)$/i.test(l)) || levels[1];
  const x = all.filter((v) => String(v) === event).length;
  const ci = wilsonCI(x, all.length);
  const what = GENERIC.test(event) ? lower(f.label || f.name) : lower(event);
  return `${what[0].toUpperCase()}${what.slice(1)} was found in ${x} of ${all.length} participants (${pct(x, all.length)}; 95% CI ${ci.low}% to ${ci.high}%).`;
}

/** { section, text } for one item, or { section, options, ask } where the author has to say which is true. */
export function itemDraft(item, { dataset = null, outcome = '', analysis = {}, about = '' } = {}) {
  const base = checklistDraft(item, about);
  if (item.guideline && item.guideline !== 'STROBE') return base;
  const who = participants(dataset);
  const main = dataset && outcome ? mainEstimate(dataset, outcome) : null;
  const n = who?.n || analysis.facts?.sample?.count;
  const k = String(item.n);
  const say = (text) => ({ ...base, text });
  if (k === '13' && who) return say(`Of [number approached] participants approached, ${who.n} were included in the analysis and [number left out] were left out because [reasons].`);
  if (k === '14' && who && (who.sex || who.age)) return say(`Of the ${who.n} participants, ${[who.sex, who.age].filter(Boolean).join('; ')}.`);
  if ((k === '15' || k === '16') && main) return say(main);
  if (k === '17') return { ...base, ask: ['Did you do any subgroup or sensitivity analysis?', 'هل أجريت تحليلًا لمجموعات فرعية أو تحليل حساسية؟'], options: [
    { label: 'No, none was done', text: 'No subgroup or sensitivity analysis was done.' },
    { label: 'Yes', text: 'A further analysis was done in [which group or which change], and it showed [what it showed].' },
  ] };
  if (k === '10' && n) return say(`The sample size was [how it was decided, such as a formula or all who were eligible], giving ${n} participants.`);
  if (['1a', '4'].includes(k) && analysis.design?.en) return say(base.text.replace('[descriptive cross-sectional]', lower(analysis.design.en).replace(/ study$/, '')));
  if (k === '18' && main) return say(`The main finding of this study was that ${lower(main).replace(/\.$/, '')}.`);
  return base;
}

/** Items that ask for a part the paper already has: a written abstract, a written background. */
export function alreadyWritten(item, sections = {}) {
  if (item.guideline && item.guideline !== 'STROBE') return false;
  const words = (s) => (String(s || '').match(/\S+/g) || []).length;
  const k = String(item.n);
  if (k === '1b') return words(sections.abstract) >= 80;
  if (k === '2') return words([sections.introduction, sections.problem, sections.rationale].filter(Boolean).join(' ')) >= 120;
  if (k === '3') return words(sections.objectives) >= 8;
  return false;
}
