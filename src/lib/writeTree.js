// The manuscript as a tree: chapters, the sections under each, what state each
// one is in, and the citations sitting in its sentences. A citation in the text
// is a chip that opens the sentence of the paper behind it, so the writer can
// see that the paper says what the sentence says. Pure: no storage, no network.

import { authorYearKeys } from './thesisWriting.js';
import { supportFromAbstract } from './citeInsert.js';

const WORD = /\S+/g;

/** How many words a piece of text holds. */
export const wordsIn = (text) => (String(text || '').match(WORD) || []).length;

// A section under this many words is started, not finished; an abstract needs
// more, because it carries the whole paper's story in one place.
export const MIN_WORDS = 40;
export const ABSTRACT_WORDS = 120;

// The five states a row can be in. "Awaiting" and "returned" come from the
// writer sending the chapter to a supervisor and getting it back, so a chapter
// that reads finished is not called finished while someone else still has it.
export const ROW_STATES = ['empty', 'progress', 'awaiting', 'returned', 'done'];

const HEADING = /^(#{1,3})\s+(.+?)\s*#*$/;
const BULLET = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;

/** The heading a block of text is, or null. */
export function headingOf(text) {
  const m = String(text || '').split('\n')[0].match(HEADING);
  return m ? { level: m[1].length, title: m[2].trim() } : null;
}

/**
 * The text cut into blocks: a heading, a paragraph, a list, a table. Blocks keep
 * their offsets in the body, so an edit puts the new text back exactly where the
 * old text was and nothing else in the chapter moves.
 */
export function blocksOf(body = '', prefix = 'b') {
  const text = String(body || '');
  const out = [];
  let at = 0;
  for (const part of text.split(/(\n[ \t]*\n+)/)) {
    if (!part) continue;
    const from = at;
    at += part.length;
    if (/^\n[ \t]*\n+$/.test(part)) continue;
    const head = headingOf(part);
    const kind = head ? 'heading' : /^\s*\|/.test(part) ? 'table' : BULLET.test(part) ? 'list' : 'para';
    out.push({ id: `${prefix}${out.length}`, kind, level: head?.level || 0, text: part, from, to: at });
  }
  return out;
}

/** Put new text where a block was, leaving every other character of the body alone. */
export function replaceBlock(body, block, text) {
  const whole = String(body || '');
  if (!block) return whole;
  return `${whole.slice(0, block.from)}${text}${whole.slice(block.to)}`;
}

/** The sections of a chapter: the opening text before any heading, then one per heading. */
export function sectionsOf(chapter = {}) {
  const blocks = blocksOf(chapter.body, `${chapter.id || 'ch'}-`);
  const out = [];
  let cur = { id: `${chapter.id || 'ch'}:0`, title: '', level: 0, blocks: [] };
  const flush = () => { if (cur.title || cur.blocks.length) out.push(cur); };
  for (const b of blocks) {
    if (b.kind === 'heading' && b.level <= 3) {
      flush();
      cur = { id: `${chapter.id || 'ch'}:${out.length}`, title: headingOf(b.text)?.title || '', level: b.level, heading: b, blocks: [] };
    } else {
      cur.blocks.push(b);
    }
  }
  flush();
  return out.map((s, i) => {
    const text = s.blocks.map((b) => b.text).join('\n\n');
    const words = wordsIn(text);
    const markers = citeMarkers(text);
    // Where the page scrolls to for this section: its heading, or its first words.
    const anchor = s.heading?.id || s.blocks[0]?.id || '';
    return { ...s, index: i, text, words, citations: markers.length, markers, anchor };
  });
}

// ---------- citations in the text ----------

// [3], [3, 4], [5–7], (Smith, 2024), (Smith et al., 2024), Smith et al. (2024)
const MARKER = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]|\(([A-Z][A-Za-z'’-]+(?:\s+(?:et al\.?|and|&)(?:\s+[A-Z][A-Za-z'’-]*)?)?,?\s+(?:19|20)\d{2}[a-z]?)\)|\b([A-Z][A-Za-z'’-]+ et al\.? \((?:19|20)\d{2}[a-z]?\))/g;

/** Every citation marker in a passage, in order, with where it sits. */
export function citeMarkers(text) {
  const out = [];
  for (const m of String(text || '').matchAll(MARKER)) {
    const inner = m[1] || m[2] || m[3] || '';
    out.push({ marker: m[0], inner, start: m.index, end: m.index + m[0].length, numbers: numbersIn(inner), keys: keysIn(inner) });
  }
  return out;
}

function numbersIn(inner) {
  if (!/^[\d\s,–-]+$/.test(inner)) return [];
  const out = new Set();
  for (const part of inner.split(',')) {
    const range = part.trim().match(/^(\d{1,3})\s*[–-]\s*(\d{1,3})$/);
    if (range && Number(range[2]) - Number(range[1]) < 30) for (let n = Number(range[1]); n <= Number(range[2]); n += 1) out.add(n);
    else if (/^\d{1,3}$/.test(part.trim())) out.add(Number(part.trim()));
  }
  return [...out].sort((a, b) => a - b);
}

function keysIn(inner) {
  if (/^[\d\s,–-]+$/.test(inner)) return [];
  return authorYearKeys(`(${inner.replace(/^\(|\)$/g, '')})`);
}

/**
 * A paragraph as pieces to draw: plain text, and a chip for each citation.
 * Text between chips is kept exactly as written, spaces included.
 */
export function citeTokens(text) {
  const whole = String(text || '');
  const marks = citeMarkers(whole);
  const out = [];
  let at = 0;
  for (const m of marks) {
    if (m.start > at) out.push({ type: 'text', text: whole.slice(at, m.start) });
    out.push({ type: 'cite', ...m });
    at = m.end;
  }
  if (at < whole.length) out.push({ type: 'text', text: whole.slice(at) });
  return out;
}

/** The reference a chip points at: by number first, then by "Name 2024". */
export function referenceFor(chip, refs = []) {
  if (!chip) return null;
  if (chip.numbers?.length) {
    for (const n of chip.numbers) {
      const hit = refs.find((r) => Number(r.number) === Number(n));
      if (hit) return hit;
    }
    return null;
  }
  const want = (chip.keys || []).map((k) => k.toLowerCase());
  return refs.find((r) => want.includes(String(r.key || '').toLowerCase())) || null;
}

// ---------- state of a row ----------

const needsCitations = (title) => !/^(abstract|summary|acknowledg|dedication|declaration|table of contents|list of|appendix|annex|references|bibliography)/i.test(String(title || '').trim());

/**
 * The state of one section or chapter, from what it holds and where it stands
 * with the supervisor. Returned comes first: a chapter that came back with
 * comments is not finished, whatever its word count says.
 */
export function rowState({ words = 0, citations = 0, title = '', approval = null, abstract = false }) {
  const st = approval?.state || '';
  if (st === 'returned') return 'returned';
  if (st === 'awaiting') return 'awaiting';
  if (!words) return 'empty';
  if (st === 'approved') return 'done';
  const floor = abstract ? ABSTRACT_WORDS : MIN_WORDS;
  if (words < floor) return 'progress';
  if (needsCitations(title) && !citations) return 'progress';
  return 'done';
}

/** One chapter as the tree shows it: its sections, their states, and its own. */
export function chapterRow(chapter = {}, approval = null) {
  const sections = sectionsOf(chapter);
  const words = sections.reduce((n, s) => n + s.words, 0);
  const citations = sections.reduce((n, s) => n + s.citations, 0);
  const rows = sections.map((s) => ({ ...s, state: rowState({ words: s.words, citations: s.citations, title: s.title || chapter.title, approval: approval?.sections?.[s.id] || null }) }));
  let state;
  if (approval?.state === 'returned') state = 'returned';
  else if (approval?.state === 'awaiting') state = 'awaiting';
  else if (!words) state = 'empty';
  else if (approval?.state === 'approved') state = 'done';
  else if (rows.every((s) => s.state === 'done')) state = 'done';
  else state = 'progress';
  return {
    id: chapter.id,
    anchor: chapter.id,
    kind: 'chapter',
    title: String(chapter.title || '').trim(),
    words,
    citations,
    sections: rows,
    state,
    approval,
  };
}

/**
 * The whole manuscript as the outline lists it: the abstract, the chapters,
 * then the reference list. Each row carries its own state, so the writer sees
 * where the work is without opening anything.
 */
export function manuscriptRows({ abstract = '', chapters = [], references = [], approvals = {} } = {}) {
  const abs = String(abstract || '');
  const abstractRow = {
    id: 'abstract',
    anchor: 'abstract',
    kind: 'abstract',
    title: 'Abstract',
    words: wordsIn(abs),
    citations: citeMarkers(abs).length,
    sections: [],
    state: rowState({ words: wordsIn(abs), citations: citeMarkers(abs).length, title: 'Abstract', approval: approvals.abstract || null, abstract: true }),
    approval: approvals.abstract || null,
  };
  const rows = [abstractRow, ...chapters.map((c) => chapterRow(c, approvals[c.id] || null))];
  rows.push({
    id: 'references',
    anchor: 'references',
    kind: 'references',
    title: 'References',
    words: 0,
    citations: 0,
    sections: [],
    entries: references.length,
    state: references.length ? 'done' : 'empty',
  });
  const counted = rows.filter((r) => r.kind === 'chapter').flatMap((r) => (r.sections.length ? r.sections : [r]));
  return {
    rows,
    done: counted.filter((r) => r.state === 'done').length,
    total: counted.length,
    words: rows.reduce((n, r) => n + r.words, 0),
  };
}

// ---------- the passage behind a chip ----------

const stemsOf = (text) => [...new Set(String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 6)))];

/**
 * The passage cut into plain and matching pieces, so the words the sentence and
 * the paper share are visible. Word stems, so "orphanages" meets "orphanage".
 */
export function highlightPieces(passage, claim) {
  const want = new Set(stemsOf(claim));
  const out = [];
  for (const piece of String(passage || '').split(/(\s+)/)) {
    if (!piece) continue;
    const hit = want.size > 0 && want.has(piece.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6));
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += piece;
    else out.push({ text: piece, hit });
  }
  return out;
}

/**
 * What a chip opens: the passage of the paper that supports the sentence.
 * The passages kept with the citation when it was inserted come first; when the
 * citation was typed by hand, the paper's abstract is searched now. Only a
 * passage that is the paper's own words is ever shown as one, and when nothing
 * matches, the answer says so instead of dressing up the paper's title.
 */
export function passageFor({ claim = '', paper = null, saved = null } = {}) {
  const kept = (saved?.passages || []).filter(Boolean);
  if (kept.length) {
    return { claim: saved?.claim || claim, passages: kept, from: 'saved', note: saved?.note || '' };
  }
  if (!paper) return { claim, passages: [], from: 'none', note: 'This citation has no paper in your Library, so there is no passage to show. Add the paper to the Library, or open the reference line itself.' };
  // A reference line has no sentence of yours to match: the paper's own abstract is what opens.
  if (!String(claim || '').trim()) {
    return { claim: '', passages: [String(paper.abstract).replace(/\s+/g, ' ').trim()], from: 'abstract', note: '' };
  }
  if (!String(paper.abstract || '').trim()) return { claim, passages: [], from: 'none', note: 'This paper is in your Library without an abstract. There is no text to quote here; check the full text.' };
  const out = supportFromAbstract(paper, claim);
  return { claim: out.claim || claim, passages: out.passages || [], from: 'abstract', note: out.note || '' };
}

/** A short label for a state, for the tree row and the counters. */
export const STATE_LABEL = {
  empty: 'Empty',
  progress: 'In progress',
  awaiting: 'Awaiting supervisor',
  returned: 'Back with comments',
  done: 'Done',
};
