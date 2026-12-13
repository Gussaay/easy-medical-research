// Writing the paper from the research: the same frame, the same document.
// The paper is read from the research as it stands, chapter by chapter, so a
// fix made in the research is already in the paper. Only a chapter longer
// than the journal allows gets its own shorter version, kept with a note of
// the research text it came from: when the research changes there, the
// chapter says so instead of the edit being made twice. Pure, tested.
import { allIds, outline } from './outline.js';
import { textFingerprint } from './paperHealth.js';
import { isFigure } from './figures.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const words = (s) => (String(s || '').match(/\S+/g) || []).length;

// The parts of a paper, in order, and their usual share of the main text.
export const PAPER_PARTS = ['abstract', 'introduction', 'literature', 'methods', 'results', 'discussion', 'conclusion'];
const SHARE = { introduction: 0.15, methods: 0.25, results: 0.25, discussion: 0.3, conclusion: 0.05 };
export const DEFAULT_JOURNAL = { name: '', words: 3500, abstractWords: 250, refStyle: 'Vancouver' };

/** The word target of each part, from the journal's limits. A literature review is folded into the introduction. */
export function partTargets(journal = {}) {
  const j = { ...DEFAULT_JOURNAL, ...journal };
  const main = Math.max(1000, Number(j.words) || DEFAULT_JOURNAL.words);
  return {
    abstract: Math.max(100, Number(j.abstractWords) || DEFAULT_JOURNAL.abstractWords),
    literature: 0,
    ...Object.fromEntries(Object.entries(SHARE).map(([k, v]) => [k, Math.round(main * v)])),
  };
}

/** The text of a chapter as it reads now, headings and figure lines included. */
export function chapterText(doc, node) {
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  return allIds(node).map((id) => byId.get(id)).filter(Boolean).map(cur).filter((t) => t.trim()).join('\n');
}

/**
 * The paper's chapters, from the research document, with what each needs:
 * 'same'     short enough: the research text is the paper text, nothing to do
 * 'long'     longer than the journal allows: a shorter version is needed
 * 'ready'    a shorter version is made, from the research as it reads now
 * 'changed'  a shorter version is made, but the research changed there since
 * 'merge'    a literature review: in a paper it is folded into the introduction
 */
export function paperChapters(doc, paper = {}, journal = {}) {
  if (!doc) return [];
  const targets = partTargets(journal);
  const tree = outline(doc);
  return tree.filter((n) => PAPER_PARTS.includes(n.kind)).map((node) => {
    const text = chapterText(doc, node);
    const body = text.split('\n').slice(1).filter((l) => !isFigure(l)).join('\n');
    const n = words(body);
    const target = targets[node.kind] ?? 0;
    const saved = paper?.chapters?.[node.key] || null;
    const from = textFingerprint(text);
    let state;
    if (node.kind === 'literature') state = 'merge';
    else if (saved?.text) state = saved.from !== from ? 'changed' : words(saved.text) <= target * 1.1 ? 'ready' : 'long';
    else state = n <= target * 1.1 ? 'same' : 'long';
    return { key: node.key, first: allIds(node)[0] || '', kind: node.kind, title: node.title, text, words: n, target, saved, from, state, paperWords: saved?.text ? words(saved.text) : n };
  });
}

/** How far the paper is: every chapter either fits, or has an up-to-date shorter version. */
export function paperPct(chapters) {
  if (!chapters.length) return 0;
  const done = chapters.filter((c) => ['same', 'ready', 'merge'].includes(c.state)).length;
  return Math.round((done / chapters.length) * 100);
}

/**
 * The whole paper as text: the title page, then each chapter (its shorter
 * version where there is one), then the references. Contents, front matter,
 * a literature review and appendices are left out.
 */
export function paperText(doc, paper = {}) {
  if (!doc) return '';
  const tree = outline(doc);
  const out = [];
  for (const node of tree) {
    const kind = node.kind || '';
    if (['contents', 'front', 'appendix', 'literature'].includes(kind)) continue;
    const saved = paper?.chapters?.[node.key];
    if (saved?.text) {
      const heading = chapterText(doc, node).split('\n')[0];
      out.push(heading, saved.text);
    } else out.push(chapterText(doc, node));
  }
  return out.filter(Boolean).join('\n');
}

const numbersIn = (s) => (String(s || '').replace(/\[\[figure:\d+\]\]/g, ' ').match(/\d+(?:\.\d+)?/g) || []);
const citesIn = (s) => (String(s || '').match(/\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]|\([A-Z][^()]{1,60}?\d{4}[a-z]?\)/g) || []);

export function condensePrompt(text, kind, target, title = '') {
  const body = String(text).split('\n').slice(1).join('\n');
  return `You are an editor turning a thesis or research report into a journal paper. Shorten the ${kind} chapter of "${title || 'this study'}" to about ${target} words for the paper.

Rules:
- Keep the meaning, the main findings and every number that matters, copied exactly. Never add a number, a name or a source that is not in the text.
- Keep each citation marker such as [3] or (Ali, 2020) with the sentence it supports. Do not add citations.
- Keep every line that reads [[figure:N]] exactly as it is, on its own line, at its place.
- Keep table rows written as | cell | cell | when the table is kept; you may leave out a table the paper does not need.
- Write in plain academic English, in paragraphs, with no headings and no comments of your own.

Reply with the shortened text only.

Chapter:
<<<
${body}
>>>`;
}

/**
 * The AI's shorter chapter, checked: no number or citation that the research
 * chapter lacks, and every kept figure line intact. { text, problems }.
 */
export function checkCondensed(source, reply, kind = '') {
  const text = String(reply || '').replace(/^```[a-z]*\n?|```$/g, '').trim();
  const body = String(source || '').split('\n').slice(1).join('\n');
  const problems = [];
  if (words(text) < Math.min(20, Math.ceil(words(source) / 3))) problems.push('too-short');
  const srcNums = new Set(numbersIn(source));
  const newNums = numbersIn(text).filter((x) => !srcNums.has(x));
  if (newNums.length) problems.push(`numbers:${[...new Set(newNums)].slice(0, 5).join(',')}`);
  // In the results and the abstract every number is a finding: none may be lost.
  if (['results', 'abstract'].includes(kind)) {
    const kept = new Set(numbersIn(text));
    const lost = [...new Set(numbersIn(body))].filter((x) => !kept.has(x));
    if (lost.length) problems.push(`lost-numbers:${lost.slice(0, 5).join(',')}`);
  }
  const srcCites = citedIn(body);
  const nowCites = citedIn(text);
  const added = [...nowCites].filter((c) => !srcCites.has(c));
  if (added.length) problems.push(`citations:${added.slice(0, 3).join(',')}`);
  const dropped = [...srcCites].filter((c) => !nowCites.has(c));
  if (dropped.length) problems.push(`lost-citations:${dropped.slice(0, 5).join(',')}`);
  const figs = (s) => new Set(String(s).match(/\[\[figure:\d+\]\]/g) || []);
  const nowFigs = figs(text);
  const lostFigs = [...figs(body)].filter((f) => !nowFigs.has(f));
  if (lostFigs.length) problems.push(`lost-figures:${lostFigs.map((f) => f.match(/\d+/)[0]).join(',')}`);
  return { text, problems };
}

/** Every source a text cites: [1], [2, 3], [4-6] as numbers, (Ali, 2020) as written. */
function citedIn(s) {
  const out = new Set();
  for (const c of citesIn(s)) {
    if (c.startsWith('(')) { out.add(c.replace(/\s+/g, ' ')); continue; }
    for (const part of c.slice(1, -1).split(',')) {
      const [a, b] = part.split(/[–-]/).map((x) => Number(x.trim()));
      if (b && b > a && b - a < 50) for (let n = a; n <= b; n++) out.add(`[${n}]`);
      else if (a) out.add(`[${a}]`);
    }
  }
  return out;
}
