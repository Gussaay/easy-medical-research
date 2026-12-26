// What "analysed" means for the paper's review, in one place: how much of the
// document the AI actually read, which parts it did not, and how many
// suggestions that reading produced. The analysis card and the chapter list
// both count from here, so a partial reading can never be shown as a full one
// and the chapters always add up to the number above them.
//
// Tester, 18 Dec 2026 (build 1.0.108): the same paper in two isolated profiles
// made 13 AI calls in one and 1 in the other, and both screens said "Your
// research is analysed". The second had read 0 of 10 parts and stored 1.5 KB.
// So "analysed" is not "the counter reached its total": it is every part of the
// paper read and every reference checked. Pure functions, tested.
import { notWriting } from './citekeep.js';

/** A suggestion still waits for the person: to be put in, changed by hand, or cleared. */
export const WAITS = new Set(['open', 'unplaced', 'gone']);

/** Whether a suggestion still waits for the person (the one count used everywhere). */
// One that only asks for a citation or a guideline's name is not for the writing: sources and reporting have their own pages.
export const waitsForPerson = (item) => (!item?.status || WAITS.has(item.status)) && !notWriting(item || {});

/** Parts of the review the AI is meant to read (not left out on purpose: cover, references, appendices). */
export const reviewableParts = (units = []) => (units || []).filter((u) => u && u.state !== 'skipped');

/** A part is read when its reading is saved. A part the AI gave up on is not read. */
export const partIsRead = (u) => u?.state === 'done';

const titleOf = (u) => u?.title || 'the opening pages';

/**
 * How much of the paper has been read, and what that reading produced.
 * complete is the only state in which the app may say the research is analysed.
 * why: '' when complete, else 'no-review' (no review yet), 'no-key' (the
 * language and content review cannot run without an AI key), 'reading' (a part
 * is being read now) or 'unread' (parts are waiting or the AI gave up on them).
 */
export function reviewCoverage({ refsTotal = 0, refsDone = 0, units = [], hasKey = true, originality = 'waiting' } = {}) {
  const parts = reviewableParts(units);
  const read = parts.filter(partIsRead);
  const unread = parts.filter((u) => !partIsRead(u));
  const suggestions = parts.flatMap((u) => u.items || []);
  const refsOk = refsTotal === 0 || refsDone >= refsTotal;
  const readAll = parts.length > 0 && unread.length === 0;
  const titles = (list) => [...new Set(list.map(titleOf))];
  const why = readAll && refsOk
    ? ''
    : !parts.length ? 'no-review'
      : !hasKey ? 'no-key'
        : unread.some((u) => u.state === 'working') ? 'reading'
          : 'unread';
  return {
    parts: parts.length,
    read: read.length,
    unread: unread.length,
    unreadTitles: titles(unread),
    readTitles: titles(read),
    failed: unread.filter((u) => u.state === 'failed').length,
    refsTotal,
    refsDone,
    refsOk,
    originality,
    suggestions: suggestions.length,
    waiting: suggestions.filter(waitsForPerson).length,
    inDocument: suggestions.filter((i) => i.status === 'in').length,
    complete: readAll && refsOk,
    why,
  };
}

/**
 * The number a chapter's badge shows: the suggestions under it that still wait
 * for the person. Summed over the chapters it is reviewCoverage().waiting, so
 * the list can never add up to more than the sentence above it.
 */
export const chapterWaits = (rows = []) => rows.filter((r) => waitsForPerson(r.item)).length;
