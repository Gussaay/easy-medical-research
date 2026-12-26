// A sentence without a source that was dealt with stays dealt with (phone test, 26 Dec 2026: "same for
// sentence without source, after finished it returned to 7 left"). The list is worked out from the text,
// so a better wording of a sentence made it a new one, and one that was left came back. Pure.
import { alike, closestPassage } from './closest.js';
import { citeGroups, namedCites } from './citekeep.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cites = (s) => citeGroups(s).length + namedCites(s).length + (String(s || '').match(/\(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\)/g) || []).length;

/**
 * The findings without those only a new wording brought back, and with the ones the author left still left.
 * claims: findings with a `quote`; left: what was left, { id: time or { at, words } }; keyOf(sentence) -> its id;
 * neededBefore(): the sentences that needed a source in the paper as it came in.
 */
export function settleClaims(claims, { doc, left = {}, keyOf, neededBefore }) {
  const kept = Object.entries(left || {}).filter(([id, v]) => id.startsWith('claim:') && v?.words).map(([, v]) => v.words);
  const paras = (doc?.paras || []).map((p) => ({ p, now: flat(cur(p)) }));
  let before = null;
  const out = [];
  for (const f of claims) {
    if (left?.[f.id]) { out.push(f); continue; }
    if (kept.some((w) => alike(w, f.quote) >= 0.7)) { out.push({ ...f, settled: true }); continue; }
    const home = paras.find(({ p, now }) => p.t !== undefined && p.t !== p.o && p.o && (now.includes(flat(f.quote)) || flat(f.quote).includes(now)));
    if (home) {
      const o = flat(home.p.o);
      const was = o.includes(flat(f.quote)) ? flat(f.quote) : closestPassage(o, f.quote, 0.6);
      if (was && left?.[keyOf(was)]) { out.push({ ...f, settled: true }); continue; }
      // As it came in this sentence needed none, and the paragraph has lost no citation since: only its wording is new.
      if (was && cites(home.now) >= cites(o)) {
        before = before || neededBefore().map(flat);
        if (!before.some((x) => x === was || x.includes(was) || was.includes(x))) continue;
      }
    }
    out.push(f);
  }
  return out;
}
