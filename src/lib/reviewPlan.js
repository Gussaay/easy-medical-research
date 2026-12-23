// The order the review reads the parts in, by what the student needs first (modular
// review, Dr Qusay, 23 Dec 2026: "modular work that prioritize according to user and
// context"). The parts are the full review's units (fullreview.js reviewUnits); only
// the order changes, and a part that fails no longer stops the others (reviewrunner.js).
// Pure functions, tested.

/** What the student needs first. Each lists section kinds, most urgent first; the rest follow in document order. */
export const PRIORITIES = {
  standard: {
    en: 'Results first, then the parts that repeat them',
    ar: 'النتائج أولًا ثم الأجزاء التي تكررها',
    // Results fixed first reach every part that repeats a number; the abstract is read last.
    kinds: ['results', 'methods', 'discussion', 'conclusion', 'introduction', 'literature', 'abstract'],
  },
  supervisor: {
    en: 'Going to my supervisor: introduction, methods and language first',
    ar: 'للمشرف: المقدمة والمنهجية واللغة أولًا',
    kinds: ['introduction', 'literature', 'methods', 'results', 'discussion', 'conclusion', 'abstract'],
  },
  journal: {
    en: 'Submitting to a journal: abstract, methods and results first',
    ar: 'للمجلة: الملخص والمنهجية والنتائج أولًا',
    kinds: ['abstract', 'methods', 'results', 'discussion', 'conclusion', 'introduction', 'literature'],
  },
  data: {
    en: 'My data or analysis changed: results and everything that repeats them',
    ar: 'تغيرت بياناتي أو تحليلي: النتائج وكل ما يكررها',
    kinds: ['results', 'discussion', 'conclusion', 'abstract', 'methods', 'introduction', 'literature'],
  },
  short: {
    en: 'Short of time: what most often leads to rejection first',
    ar: 'وقتي قصير: ما يؤدي غالبًا إلى الرفض أولًا',
    kinds: ['results', 'abstract', 'methods', 'discussion', 'conclusion', 'introduction', 'literature'],
  },
};

export const priorityOf = (id) => PRIORITIES[id] || PRIORITIES.standard;

/** The units' keys in reading order for a priority; units keep document order within a kind. */
export function orderUnits(units = [], priority = 'standard') {
  const kinds = priorityOf(priority).kinds;
  const rank = (u) => { const i = kinds.indexOf(u.kind); return i === -1 ? kinds.length : i; };
  return units.map((u, i) => ({ u, i })).sort((a, b) => rank(a.u) - rank(b.u) || a.i - b.i).map(({ u }) => u.key);
}

/** The next unit to read: waiting or cut-off parts, in the priority's order. */
export function pickNext(units = [], priority = 'standard', order = null) {
  const keys = order || orderUnits(units, priority);
  const byKey = new Map(units.map((u) => [u.key, u]));
  for (const k of keys) {
    const u = byKey.get(k);
    if (u && (u.state === 'waiting' || u.state === 'working')) return u;
  }
  return null;
}
