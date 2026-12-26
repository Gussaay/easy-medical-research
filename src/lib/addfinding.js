// How a suggestion of the check goes into the document: one at a time, or all of them at once
// (phone test, 25 Dec 2026: "with one button to add all suggestions immediately instead of one by one").
// What only the author can know is never put in by "Add all": a blank to fill in, a choice between
// two answers, or a change to a number, a date or a name. Pure.
import { applyFix } from './tracked.js';
import { applySuggestion } from './fullreview.js';
import { blanksOf } from './quickfix.js';

/** The words a finding would put in, or null when it has none of its own. */
export const wordsOf = (f) => (f.kind === 'review' ? (f.add || f.after || null) : f.fix ? f.fix.text ?? '' : null);

/** The blanks of some words that were not already in the author's sentence. */
export const newBlanks = (words, quote = '') => { const had = new Set(blanksOf(quote)); return blanksOf(words).filter((b) => !had.has(b)); };

// Words of its own, with nothing left for the author to write, pick or confirm.
const whole = (f) => !f.left && !f.optional && wordsOf(f) !== null && !f.options && !f.blank && !f.tool && !newBlanks(wordsOf(f), f.quote).length && !f.item?.ifTrue && f.item?.flag !== 'fill';
const cares = (f) => Boolean(f.care || f.item?.renumbers || ['numbers', 'name'].includes(f.item?.flag));

/** Whether "Add all" may put a finding in without asking its author anything. */
export const readyToAdd = (f) => whole(f) && !cares(f);
/** Ready too, but it changes a number, a date or a name, or gives a usual meaning: added together only when the author asks for these. */
export const lookFirst = (f) => whole(f) && cares(f);

/** An abbreviation written out at its first use: "FTT" becomes "failure to thrive (FTT)" there. */
export function writeOut(f, term) {
  const { abbr, ids } = f.blank;
  const full = String(term || '').replace(/\s+/g, ' ').trim();
  const at = new RegExp(`(^|[^A-Za-z0-9])${abbr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`);
  return { kind: 'replace', find: f.quote, text: f.quote.replace(at, (_, b) => `${b}${full} (${abbr})`), ids, why: `${abbr} written out` };
}

/** One finding put into the document: { doc, id, label, words }. Throws when its place is gone. */
export function addOne(doc, f, { words, fix } = {}) {
  if (f.kind === 'review') {
    const text = words ?? wordsOf(f);
    const out = applySuggestion(doc, { ...f.item, edited: text }, f.unitIds || []);
    return { doc: out.doc, id: out.id, label: f.whyEn || f.en, words: text };
  }
  const base = fix || f.fix || { kind: 'replace', find: f.quote, why: f.en };
  const change = words === undefined || base.kind === 'many' ? base : { ...base, text: words };
  const out = applyFix(doc, change);
  return { doc: out.doc, id: out.id, where: out.where, label: change.why || f.en, words: change.text || '' };
}

const first = (f) => (f.fix?.whole || f.fix?.kind === 'many' ? 0 : f.kind === 'review' && f.item?.kind === 'add' ? 2 : f.fix?.kind === 'replace' || f.kind === 'review' ? 1 : 2);

/**
 * Every finding that can go in at once: { doc, done: [{ f, doc, id, label, words }], failed: [f] }.
 * Changes to whole paragraphs go first, new sentences last; one that did not fit beside another is
 * tried once more when the rest are in.
 */
export function addAll(doc, findings, pick = readyToAdd) {
  let d = doc;
  const done = [];
  let wait = findings.filter(pick).map((f, i) => ({ f, i })).sort((a, b) => first(a.f) - first(b.f) || a.i - b.i).map((x) => x.f);
  for (let round = 0; round < 2 && wait.length; round += 1) {
    const failed = [];
    for (const f of wait) { try { const out = addOne(d, f); d = out.doc; done.push({ f, ...out }); } catch { failed.push(f); } }
    if (failed.length === wait.length) { wait = failed; break; }
    wait = failed;
  }
  return { doc: d, done, failed: wait };
}

/**
 * "Add all", to the end: some suggestions only fit, or only show, once others are in, so the text is
 * read again after each round and what is ready then goes in too. reread(doc) -> findings.
 */
export function addAllThrough(doc, findings, reread, rounds = 3, pick = readyToAdd) {
  let out = addAll(doc, findings, pick);
  const done = [...out.done];
  for (let k = 1; reread && k < rounds && out.done.length; k += 1) {
    const next = reread(out.doc).filter(pick);
    if (!next.length) return { doc: out.doc, done, failed: [] };
    out = addAll(out.doc, next, pick);
    done.push(...out.done);
  }
  return { doc: out.doc, done, failed: out.failed };
}
