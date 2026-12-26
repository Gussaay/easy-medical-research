// What each column of the data is in the study: the main outcome, the exposure (what is being studied),
// what may confuse the result, and the place or person whose records are alike. The proposal says it;
// this finds the columns it speaks of. Without a proposal only the grouping column is guessed, from its
// name. Pure, tested.
import { levelsOf } from './analysisplus.js';
import { isIdName, isPlaceId, measuresExposure } from './proposalpeople.js';

const list = (x) => (Array.isArray(x) ? x.filter(Boolean) : []);
const str = (v) => String(v ?? '').trim();
const plain = (s) => str(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const SMALL = /^(?:the|and|for|with|from|that|this|not|any|are|was|has|had|have|having|being|per|its|who|yes|between|among|within|each|every|whether|did|does|their|than|versus)$/;
const stem = (w) => (w.length <= 4 ? w.replace(/s$/, '') : w.replace(/(?:ments?|ations?|ings?|ships?|edly|ed|ors?|ees?|ies|es|s|e|y)$/, '')) || w;
export const nameWords = (s) => [...new Set(plain(s).split(' ').filter((w) => w.length >= 3 && !SMALL.test(w)).map(stem))];

const isNumber = (f) => ['number', 'scale'].includes(f.type);
const isGroup = (f) => ['choice', 'yesno'].includes(f.type);
const labelOf = (f) => f.label || f.name;

/** Every record that has `whole` also has `part`: the part is one of the things that make up the whole. */
function holds(dataset, whole, part) {
  const a = levelsOf(dataset, whole.name).levels; const b = levelsOf(dataset, part.name).levels;
  if (a.length !== 2 || b.length !== 2) return false;
  const yes = dataset.records.filter((r) => String(r.values[whole.name]) === a[1]);
  const all = dataset.records.filter((r) => String(r.values[part.name]) === b[1]);
  return yes.length > 0 && yes.length < all.length && yes.every((r) => String(r.values[part.name]) === b[1]);
}

/**
 * An outcome of several parts ("correct assessment, classification and treatment") reads most like the
 * column of one part. When another column needs that part and at least one more, that column is the outcome.
 */
function madeOf(dataset, x, f, words) {
  if (!isGroup(f) || nameWords(x.name).every((w) => words.get(f.name).has(w))) return null;
  const mine = new Set([...nameWords(x.name), ...words.get(f.name)]);
  return dataset.fields.filter((g) => g !== f && isGroup(g) && [...words.get(g.name)].some((w) => mine.has(w)) && holds(dataset, g, f)
    && dataset.fields.filter((h) => h !== g && isGroup(h) && [...words.get(h.name)].some((w) => mine.has(w)) && holds(dataset, g, h)).length >= 2)[0] || null;
}

/** The columns the names speak of, best pairs first: Map from name to field. */
export function matchColumns(vars, dataset) {
  const fields = dataset.fields;
  const words = new Map(fields.map((f) => [f.name, new Set([...nameWords(f.label), ...nameWords(f.name)])]));
  // A word that many columns share ("correct", "child") says little about which one is meant.
  const count = new Map();
  for (const set of words.values()) for (const w of set) count.set(w, (count.get(w) || 0) + 1);
  const pairs = [];
  vars.forEach((x, vi) => {
    const mine = nameWords(x.name);
    fields.forEach((f, fi) => {
      if (plain(x.name) === plain(f.label) || plain(x.name) === plain(f.name)) { pairs.push({ x, f, score: 100, vi, fi }); return; }
      if (isIdName(labelOf(f)) !== isIdName(x.name)) return;
      const own = words.get(f.name);
      const shared = mine.filter((w) => own.has(w));
      if (!shared.length) return;
      const weight = shared.reduce((a, w) => a + 1 / Math.sqrt(count.get(w)), 0);
      let score = weight + weight / Math.max(1, own.size) + weight / Math.max(1, mine.length);
      const typed = x.type === 'number' ? isNumber(f) : ['yesno', 'choice'].includes(x.type) ? isGroup(f) : true;
      if (!typed) score *= 0.5;
      if (x.role === 'outcome') {
        if (/\b(?:overall|composite|final|total|all)\b/i.test(plain(labelOf(f)))) score += 0.5;
        // "Correct care" beside "correct assessment" and "correct treatment": the one the others make up.
        score += 0.4 * fields.filter((g) => g !== f && isGroup(f) && isGroup(g) && [...words.get(g.name)].some((w) => own.has(w)) && holds(dataset, f, g)).length;
      }
      pairs.push({ x, f, score, vi, fi });
    });
  });
  pairs.sort((a, b) => b.score - a.score || a.vi - b.vi || a.fi - b.fi);
  const out = new Map(); const taken = new Set();
  for (const { x, f, score } of pairs) {
    if (score < 0.75 || out.has(x.name) || taken.has(f.name)) continue;
    const whole = x.role === 'outcome' && score < 100 ? madeOf(dataset, x, f, words) : null;
    out.set(x.name, whole || f); taken.add((whole || f).name);
  }
  return out;
}

const PLACE_ONLY = /^(?:health\s+|study\s+)?(?:cent(?:re|er)|clinic|ward|hospital|facility|school|village|cluster|site|household|camp|orphanage|kindergarten)(?:\s+name)?$/;
/** Records per group, when a column puts them in enough groups that hold more than one record. */
function grouping(dataset, f) {
  const seen = new Map();
  for (const r of dataset.records) { const v = r.values[f.name]; if (v !== null && v !== undefined && v !== '') seen.set(String(v), (seen.get(String(v)) || 0) + 1); }
  const n = [...seen.values()].reduce((a, b) => a + b, 0);
  return { groups: seen.size, fits: seen.size >= 5 && n >= seen.size * 1.5 };
}
/** Columns that can say which records belong together, the place before the person. */
export function clusterColumns(dataset) {
  return list(dataset?.fields).filter((f) => f.type !== 'date' && (isIdName(labelOf(f)) || isIdName(f.name) || PLACE_ONLY.test(plain(labelOf(f)))) && grouping(dataset, f).fits)
    .map((f) => ({ field: f, place: isPlaceId(labelOf(f)) || isPlaceId(f.name) || PLACE_ONLY.test(plain(labelOf(f))), groups: grouping(dataset, f).groups }))
    // Workers sit inside centres: the outer group covers the inner one.
    .sort((a, b) => Number(b.place) - Number(a.place) || a.groups - b.groups);
}
/**
 * A smaller group that sits wholly inside the groups the test is made on, such as the worker inside the health
 * centre: grouping at the outer level already covers it (report on 1.0.224, P3). The field, or null.
 */
export function innerGroup(dataset, cluster) {
  if (!cluster) return null;
  const outer = dataset.fields.find((f) => f.name === cluster);
  return clusterColumns(dataset).map((x) => x.field).find((f) => {
    if (f.name === cluster) return false;
    const at = new Map(); const inside = new Map();
    for (const r of dataset.records) {
      const a = r.values[f.name]; const b = r.values[cluster];
      if (a === null || a === undefined || a === '' || b === null || b === undefined || b === '') continue;
      if (at.has(String(a)) && at.get(String(a)) !== String(b)) return false;
      at.set(String(a), String(b)); inside.set(String(b), (inside.get(String(b)) || new Set()).add(String(a)));
    }
    // One for one, it is the same grouping by another name, not a smaller one.
    return at.size > inside.size && outer;
  }) || null;
}
export const isIdColumn = (f) => isIdName(labelOf(f)) || isIdName(f.name);

/** The variables a proposal names, from its steps or from the older lists. */
export function proposalVars(proposal) {
  const f = proposal?.chain?.f || {};
  const vars = (list(f.vars).length ? list(f.vars) : list(proposal?.named)).filter((x) => str(x.name)).map((x) => ({ ...x, name: str(x.name) }));
  const O = str(f.O) || str(proposal?.pico?.outcome); const I = str(f.I) || str(proposal?.pico?.intervention);
  if (O && !vars.some((x) => x.role === 'outcome')) vars.unshift({ name: O, role: 'outcome' });
  if (I && !vars.some((x) => x.role === 'exposure')) vars.push({ name: I, role: 'exposure' });
  return vars;
}

/**
 * The roles of the columns: { outcome, exposure, cluster, adjust, otherOutcomes, about, unitless }.
 * Each is a column name or ''. `chosen` holds what the person picked on the page and always wins;
 * a cluster of '' that they picked means "the records are independent".
 */
export function studyRoles(dataset, proposal = null, chosen = {}) {
  const none = { outcome: '', exposure: '', cluster: '', adjust: [], otherOutcomes: [], about: '', named: '', fromProposal: false };
  if (!dataset?.fields?.length) return none;
  const f = proposal?.chain?.f || {};
  const vars = proposalVars(proposal);
  const found = vars.length && dataset.records?.length ? matchColumns(vars, dataset) : new Map();
  const of = (role) => vars.filter((x) => x.role === role).map((x) => found.get(x.name)?.name).filter(Boolean);
  const outcomes = of('outcome');
  const outcome = chosen.outcome || outcomes[0] || '';
  const mainExposure = chosen.exposure ?? of('exposure').find((n) => n !== outcome) ?? '';
  const exposure = mainExposure === outcome ? '' : mainExposure;
  const places = clusterColumns(dataset);
  const cluster = chosen.cluster ?? places[0]?.field.name ?? '';
  const adjust = vars.filter((x) => x.role === 'confounder' && !measuresExposure(x.name, f)).map((x) => found.get(x.name)?.name)
    .filter((n) => n && n !== outcome && n !== exposure && n !== cluster);
  return {
    outcome, exposure, cluster, adjust,
    // Another measure of the exposure (number of visits of the programme) is never adjusted for.
    sameAsExposure: exposure ? dataset.fields.filter((x) => x.name !== exposure && measuresExposure(labelOf(x), { ...f, vars: [...list(f.vars), { name: labelOf(dataset.fields.find((y) => y.name === exposure) || {}), role: 'exposure' }] })).map((x) => x.name) : [],
    otherOutcomes: outcomes.filter((n) => n !== outcome),
    about: vars.filter((x) => x.role === 'outcome').map((x) => `${x.name} ${str(x.how)}`).join(' '),
    named: vars.find((x) => x.role === 'outcome')?.name || '',
    fromProposal: Boolean(outcomes.length || of('exposure').length),
  };
}
