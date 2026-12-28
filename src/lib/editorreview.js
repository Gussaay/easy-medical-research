// The editor review: a journal editor's view of the whole manuscript.
// Round 21 (build 1.0.90) showed the review was handed only the first 30,000
// characters of the paper: it reported the text as cutting off mid-sentence in
// Chapter 2, called the Methods chapter missing, and gave a verdict on that
// partial read. So the whole manuscript is read here, in parts when it is long,
// and the report says in plain words what was read.
// Pure: prompts and the coverage line only, so all of it can be tested.

/** Characters one request carries in one go; a longer manuscript is read in parts. */
export const ONE_GO_LIMIT = 60000;

// The app's only counter (lib/wordcount.js): a second one here is how the same
// paper came to be reported as three different numbers (owner, 19 Dec 2026).
import { countWords } from './wordcount.js';
import { modelBrief } from './writingModel.js';
const words = (text) => countWords(text);
const nf = (n) => Number(n || 0).toLocaleString('en-US');

/** How much of the manuscript a review read: { chars, words, read, percent, whole, parts }. */
export function coverageOf(text, { parts = 1, read = null } = {}) {
  const full = String(text || '');
  const total = full.length;
  const asked = Number(read);
  const seen = Number.isFinite(asked) && asked > 0 ? Math.min(asked, total) : total;
  return {
    chars: total,
    words: words(full),
    read: seen,
    percent: total ? Math.round((seen / total) * 100) : 0,
    whole: seen >= total,
    parts: Math.max(1, Number(parts) || 1),
  };
}

/** The last few whole words of the part that was read, so the reader sees where it stopped. */
export function endsAt(text, upto = null) {
  const full = String(text || '');
  let part = full;
  if (upto !== null && upto !== undefined) {
    const n = Math.max(0, Number(upto) || 0);
    part = full.slice(0, n);
    // A cut inside a word leaves a fragment: drop it, so the line ends on a whole word.
    const lastWord = part.search(/\s\S*$/);
    if (n < full.length && lastWord > 0) part = part.slice(0, lastWord);
  }
  return part.trim().split(/\s+/).slice(-8).join(' ');
}

/**
 * The one line that says what the editor read, in plain words.
 * readLine(manuscript, { parts: 12 }) when the whole paper was read;
 * readLine(manuscript, { read: 30000 }) when only part of it was.
 */
export function readLine(text, opts = {}) {
  const c = coverageOf(text, opts);
  const size = `${nf(c.chars)} characters, ${nf(c.words)} words`;
  if (c.whole) {
    return c.parts > 1
      ? `The editor read the whole manuscript: ${size}, in ${c.parts} parts.`
      : `The editor read the whole manuscript: ${size}.`;
  }
  return `The editor read only the first ${nf(c.read)} of ${nf(c.chars)} characters (${c.percent}%), ending at “${endsAt(text, c.read)}”. Its verdict covers that portion only.`;
}

/** The review when the whole manuscript goes in one request. */
export function wholePrompt(text, language = 'English') {
  const c = coverageOf(text);
  return `Review this manuscript like a journal editor before peer review. You have the complete manuscript below: ${nf(c.chars)} characters, ${nf(c.words)} words, from the title to the end of the last section. Judge it as a whole. Write in ${language}.

Return, under these exact headings:
**What was read** — one line: the whole manuscript (${nf(c.chars)} characters, ${nf(c.words)} words). Never call the text cut off, partial, truncated or a "text block": the complete manuscript is below. If a section the manuscript should have is truly absent, name it as a finding about the manuscript itself, and say what you looked for.
**Verdict** — ready / minor fixes / major restructuring, one sentence.
**Structure** — IMRaD flow, section by section: what works, what to move, cut, or expand.
**Logic** — do conclusions match results? Any claim stronger than the data?
**Paragraphs and interpretation** — read like a Q1/Q2 reviewer: paragraphs whose first sentence does not state the point, discussion paragraphs that only repeat numbers without explaining or comparing them, and sentences that could be cut. Quote at most three, briefly.
**Claims and their evidence** — each main claim of the abstract and the conclusion on one line: Claim | Evidence in the results | supported / needs evidence. A claim the results do not support is to be softened or removed.
**Desk-reject risks** — the specific things an editor would reject on first read.
**Fix order** — five changes, most important first.

How published papers in the library are written, to judge against:
${modelBrief('', { rewrite: false })}

--- MANUSCRIPT (complete) ---
${text}`;
}

/** Notes on one part of a long manuscript, for reading it in pieces. */
export function partPrompt(chunk, i, n, language = 'English') {
  return `You are a journal editor reading part ${i} of ${n} of one manuscript, in order. This is one part of the whole, not the whole manuscript: never say a section is missing, because it may be in another part.

Write short notes in ${language}, at most 140 words:
- What this part is and what it does: its heading, aims, design, setting, sample and key numbers, copying numbers exactly.
- Problems an editor would raise about this part, one line each, including paragraphs that only describe without interpreting and sentences that carry nothing.

Do not invent anything that is not in the text.

PART ${i} OF ${n}:
${chunk}`;
}

/** The editor's report, built from the notes on every part. */
export function notesPrompt(notes, coverage, language = 'English') {
  const c = coverage || {};
  const parts = nf(c.parts || 1);
  const chars = nf(c.chars || 0);
  return `You are a journal editor. Below are your own notes from reading the whole manuscript part by part: all ${parts} parts, ${chars} characters in all. Write the report for the author from these notes only, in ${language}.

Return, under these exact headings:
**What was read** — one line: the whole manuscript, ${chars} characters, read in ${parts} parts.
**Verdict** — ready / minor fixes / major restructuring, one sentence.
**Structure** — IMRaD flow, section by section: what works, what to move, cut, or expand.
**Logic** — do conclusions match results? Any claim stronger than the data?
**Paragraphs and interpretation** — read like a Q1/Q2 reviewer: paragraphs whose first sentence does not state the point, discussion paragraphs that only repeat numbers without explaining or comparing them, and sentences that could be cut. Quote at most three, briefly.
**Claims and their evidence** — each main claim of the abstract and the conclusion on one line: Claim | Evidence in the results | supported / needs evidence. A claim the results do not support is to be softened or removed.
**Desk-reject risks** — the specific things an editor would reject on first read.
**Fix order** — five changes, most important first.

Do not call a section missing unless the notes say the manuscript has no such section, and never describe the manuscript as cut off, partial or truncated.

How published papers in the library are written, to judge against:
${modelBrief('', { rewrite: false })}

NOTES ON EVERY PART:
${notes}`;
}
