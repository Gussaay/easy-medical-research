// A sentence that gives counts with percentages, put right from the data file: "26 (37.1%) received standard
// formula while 44 (62.9%) received high calorie formula" where the file says 56 and 14 (phone test, 26 Dec
// 2026: a finding that only says "not found" is no help; it comes with the corrected sentence). Pure.
import { oneOff } from './resultscheck.js';

const SHARE = /(\d+)(\s*(?:\/\s*\d+\s*)?[([]\s*)(\d{1,3}(?:\.\d+)?)(\s?%\s*[)\]])/g;
const LITTLE = new Set('the and for with from that this were was are has have had been more less than while who whom which them they their received given had were infants infant children child participants patients them respectively year years month months week weeks day days per'.split(' '));
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').split(' ').filter((w) => w.length > 2 && !LITTLE.has(w) && !/^\d+$/.test(w));
// "calory", "calorie" and "calories" are one word here.
const same = (a, b) => oneOff(a, b) || (Math.min(a.length, b.length) >= 5 && a.slice(0, 5) === b.slice(0, 5));
const hits = (list, own) => list.filter((w) => own.some((x) => same(x, w))).length;

/** The counts of a sentence: [{ n, pct, at, clause }], the clause being the words that say what was counted. */
export function sharesIn(sentence) {
  const s = String(sentence || '');
  const all = [...s.matchAll(SHARE)];
  return all.map((m, i) => ({ n: Number(m[1]), pct: Number(m[3]), at: m.index, all: m[0], parts: [m[2], m[4]], decimals: (m[3].split('.')[1] || '').length,
    clause: s.slice(m.index + m[0].length, all[i + 1]?.index ?? s.length), before: s.slice(i ? all[i - 1].index + all[i - 1][0].length : 0, m.index) }));
}

/**
 * The sentence with the counts of the variable it speaks of: { text, fact, says } or null when that is not
 * beyond doubt. Every level has to find its own words in the sentence; only one may be left to the last.
 */
export function rightShares(sentence, facts) {
  const got = sharesIn(sentence);
  if (got.length < 2 || got.length > 6) return null;
  const said = words(sentence);
  const fits = [];
  for (const fact of facts.filter((f) => f.kind === 'categorical' && f.levels.length === got.length)) {
    const lists = fact.levels.map((l) => words(l.value));
    const own = lists.map((l, i) => l.filter((w) => !lists.some((o, j) => j !== i && o.some((x) => same(x, w)))));
    const about = hits([...new Set([...words(fact.label), ...words(fact.name), ...lists.flat()])], said);
    if (about < 2) continue;
    // "26 received standard formula" names it after the count, "standard formula was given to 26" before it.
    // Where the sentence can be read both ways, nothing is suggested.
    const named = own.flat();
    const lead = hits(named, words(got[0].before)) > 0;
    const tail = hits(named, words(got[got.length - 1].clause)) > 0;
    if (lead === tail) continue;
    for (const side of [lead ? 'before' : 'clause']) {
      const score = got.map((g) => { const c = words(g[side]); return own.map((l) => hits(l, c)); });
      const to = got.map((g, i) => { const best = Math.max(...score[i]); return best > 0 && score[i].filter((x) => x === best).length === 1 ? score[i].indexOf(best) : -1; });
      const open = to.filter((x) => x < 0).length;
      const used = new Set(to.filter((x) => x >= 0));
      if (open > 1 || used.size !== to.length - open || !used.size) continue;
      if (open) to[to.indexOf(-1)] = fact.levels.findIndex((_, i) => !used.has(i));
      fits.push({ fact, to, about });
      break;
    }
  }
  fits.sort((a, b) => b.about - a.about);
  if (!fits.length || (fits[1] && fits[1].about === fits[0].about)) return null;
  const { fact, to } = fits[0];
  if (got.every((g, i) => g.n === fact.levels[to[i]].count)) return null;
  let text = '';
  let from = 0;
  got.forEach((g, i) => {
    const l = fact.levels[to[i]];
    text += `${sentence.slice(from, g.at)}${l.count}${g.parts[0]}${l.pct.toFixed(Math.max(1, g.decimals)).replace(/\.0$/, g.decimals ? '.0' : '')}${g.parts[1]}`;
    from = g.at + g.all.length;
  });
  return { text: text + sentence.slice(from), fact, says: fact.levels.map((l) => `${l.value} ${l.count} (${Number(l.pct.toFixed(1))}%)`).join(', ') };
}

/** Another line of the paper that already gives the same count and percentage, such as its own table, or ''. */
export function alsoSays(text, fact, not = '') {
  const flat = String(not).replace(/\s+/g, ' ');
  const lines = String(text || '').split('\n').map((l) => l.replace(/[|\s]+/g, ' ').trim()).filter((l) => l && l.length < 200 && !flat.includes(l));
  const has = (l, lv) => new RegExp(`(?:^|[^\\d.])${lv.count}[^\\d]{1,6}${String(Number(lv.pct.toFixed(1))).replace('.', '\\.')}(?:\\.0)?\\s?%`).test(l) && hits(words(lv.value), words(l)) >= 1;
  const found = fact.levels.map((lv) => lines.find((l) => has(l, lv)));
  return found.every(Boolean) ? [...new Set(found)].join('; ') : '';
}
