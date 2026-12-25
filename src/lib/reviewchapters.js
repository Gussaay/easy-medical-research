// Where each suggestion of the review sits in the paper, and how many are
// waiting under each chapter. One module for both numbers on the screen: the
// sentence above the chapters and the badge on each chapter are counted here,
// from the same rows, so they cannot disagree.
//
// Tester, 18 Dec 2026: run A's chapters summed to 83 against a stated 80, and a
// live check on 18 Dec showed 15 above the chapters against 5+4+3+1+2+7 = 22 in
// the badges. The sentence counted the review's items and the badges counted the
// rows placed under each chapter; the two were never the same list.
// Pure functions, tested.
import { addedNames } from './fullreview.js';
import { docText } from './tracked.js';
import { guardContext, guardItem } from './suggestguard.js';
import { flatten, topOf } from './outline.js';
import { waitsForPerson } from './reviewcoverage.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  .replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-');

/**
 * Where a suggestion sits now: its paragraph, and whether it is still waiting,
 * in, or no longer fits the text. `doc` may be null (no editable copy yet), in
 * which case the suggestion stays with its own section.
 */
export function placeOf(doc, unit, item) {
  const paras = doc?.paras || [];
  const byId = new Map(paras.map((p) => [p.id, p]));
  const pool = (unit.ids || []).map((id) => byId.get(id)).filter(Boolean);
  const fallback = (unit.ids || [])[0] || '';
  const words = plain(item.edited ?? (item.kind === 'add' ? item.text : item.replace)).slice(0, 120);
  if (!paras.length) return { paraId: fallback, state: item.status === 'in' ? 'in' : (item.status || 'open') };
  if (item.status === 'in' && item.paraId && byId.has(item.paraId)) {
    const here = plain(cur(byId.get(item.paraId)));
    if (here.includes(words)) return { paraId: item.paraId, state: 'in' };
  }
  if (item.status === 'skipped') {
    const p = item.kind === 'replace' ? pool.find((x) => plain(cur(x)).includes(plain(item.find).slice(0, 120))) : null;
    return { paraId: p?.id || item.paraId || fallback, state: 'skipped' };
  }
  if (item.kind === 'replace') {
    const has = (x) => plain(cur(x)).includes(plain(item.find).slice(0, 120));
    // Look in the section first, then the whole document, as putting it in does,
    // so a passage just past the section's edge is not called gone.
    const p = pool.find(has) || paras.find(has);
    if (p) return { paraId: p.id, state: 'open' };
    const done = pool.find((x) => plain(cur(x)).includes(words));
    if (done) return { paraId: done.id, state: 'in' };
    // Nothing in the section was edited, so the text did not change: the review quoted
    // words that are not in the paper as written. Say that, not that the text changed.
    const touched = pool.some((x) => x.t !== undefined && x.t !== x.o);
    return { paraId: item.paraId || fallback, state: touched ? 'gone' : 'unplaced' };
  }
  const there = pool.find((x) => plain(cur(x)).includes(words));
  if (there && item.status === 'in') return { paraId: there.id, state: 'in' };
  const anchor = item.after ? pool.find((x) => plain(cur(x)).includes(plain(item.after).slice(0, 120))) : null;
  return { paraId: (anchor || pool[pool.length - 1])?.id || fallback, state: 'open' };
}

/**
 * Every suggestion under the chapter that holds it, once: Map(chapterKey → rows),
 * each row { unit, item, paraId, state }. A suggestion whose paragraph is not in
 * the tree stays with its own section, so nothing is lost or counted twice.
 *
 * Every suggestion passes the guard first (suggestguard.js), so one kept from an older
 * review is held to the same rules as a new one. corrections: what the data no longer
 * support (dataCorrections).
 */
export function placeReview(doc, units = [], tree = [], { corrections = [] } = {}) {
  const map = new Map();
  const seen = new Set();
  const text = doc?.paras ? docText(doc) : '';
  const { own = null, abbrs = null } = text ? guardContext(text, doc) : {};
  for (const unit of units || []) {
    for (const kept of unit.items || []) {
      let item = own === null ? kept : guardItem(kept, { own, corrections, passage: text, brief: unit.kind === 'abstract' });
      if (!item) continue;
      // A name flag from an older reading, for what is only a spelling fix, is let go.
      if (item.flag === 'name' && item.kind === 'replace' && !addedNames(item.find, item.replace, abbrs).length) item = { ...item, flag: '' };
      const id = `${unit.key}:${item.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const where = placeOf(doc, unit, item);
      const key = (tree.length && topOf(tree, where.paraId)) || unit.top || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ unit, item, ...where });
    }
  }
  return map;
}

/**
 * The numbers on the screen: each chapter's badge, and the sentence above the
 * chapters, which is the sum of those badges.
 *
 * Every suggestion is claimed by the first chapter that holds it and counted
 * there once; a suggestion is never counted twice, however the tree nests or
 * however a stale review keyed it (live, 18 Dec 2026: 17 waiting in the review,
 * 24 across the chapters, 7 of them under one chapter).
 */
export function chapterTally(placed, tree = [], hide = null) {
  const shown = hide
    ? tree.filter((n) => !hide(n) || flatten([n]).some((x) => (placed.get(x.key) || []).length))
    : tree;
  const byChapter = new Map(shown.map((n) => [n.key, 0]));
  const claimed = new Set();
  let total = 0;
  for (const node of shown) {
    for (const x of flatten([node])) {
      for (const row of placed.get(x.key) || []) {
        const id = `${row.unit?.key || ''}:${row.item?.id ?? ''}`;
        if (claimed.has(id)) continue;
        claimed.add(id);
        if (!waitsForPerson(row.item)) continue;
        byChapter.set(node.key, (byChapter.get(node.key) || 0) + 1);
        total += 1;
      }
    }
  }
  // Without a document there is no chapter list to add up: every waiting suggestion counts.
  if (!tree.length) {
    for (const rows of placed.values()) {
      for (const row of rows) {
        if (!waitsForPerson(row.item)) continue;
        total += 1;
        byChapter.set(row.unit?.top || '', (byChapter.get(row.unit?.top || '') || 0) + 1);
      }
    }
  }
  return { total, byChapter };
}

/** The waiting suggestions under one chapter's card, its subsections included. */
export function chapterWaitsOf(placed, node) {
  return flatten([node]).reduce((n, x) => n + (placed.get(x.key) || []).filter((r) => waitsForPerson(r.item)).length, 0);
}
