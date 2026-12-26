// Each cited sentence beside the text of the paper it cites (phone test, 26 Dec 2026: "search for
// plagiarism by comparing referenced text to the reference, and suggest rephrasing"). A sentence is too
// close when it carries a run of the source's own words; quoted words and set phrases are not counted.
// It says "close", never "plagiarism": the author judges. Pure.
import { joinLines, wholeSentences } from './claimneeds.js';
import { groupNumbers } from './verifier.js';
import { tellingStems } from './stems.js';
import { citationsInside } from './claimStrength.js';

const N = 6;
const GROUP = /\[\s*(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\s*\]/g;
const tokens = (s) => [...String(s || '').matchAll(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)].map((m) => ({ w: m[0].toLowerCase().replace(/’/g, "'"), from: m.index, to: m.index + m[0].length }));

/** The runs of a sentence, N words or more, that stand in the source: [{ from, to, words }] as places in the sentence. */
export function sharedRuns(sentence, source) {
  const have = source.runs || new Map();
  // Quoted words and the citations themselves are left out, each with as many blanks, so the places stay right.
  const bare = String(sentence).replace(/["“][^"”]{3,}["”]/g, (m) => ' '.repeat(m.length)).replace(GROUP, (m) => ' '.repeat(m.length));
  const list = tokens(bare);
  const out = [];
  let i = 0;
  while (i + N <= list.length) {
    const key = list.slice(i, i + N).map((x) => x.w).join(' ');
    if (!have.has(key)) { i += 1; continue; }
    let end = i + N;
    while (end < list.length && have.has(list.slice(end - N + 1, end + 1).map((x) => x.w).join(' '))) end += 1;
    const run = { from: list[i].from, to: list[end - 1].to, words: end - i, at: have.get(key) };
    if (tellingStems(sentence.slice(run.from, run.to)).size >= 3) out.push(run);
    i = end;
  }
  return out;
}

/** A source read once: its text, and where each run of N words stands. */
export function readSource(text) {
  const flat = String(text || '').replace(/\s+/g, ' ');
  const list = tokens(flat);
  const runs = new Map();
  for (let i = 0; i + N <= list.length; i += 1) {
    const key = list.slice(i, i + N).map((x) => x.w).join(' ');
    if (!runs.has(key)) runs.set(key, list[i].from);
  }
  return { flat, runs };
}

/** The source's sentence around a place. */
function sentenceAt(flat, at) {
  const from = Math.max(flat.lastIndexOf('. ', at), flat.lastIndexOf('? ', at)) + 1;
  const next = flat.slice(at).search(/[.!?](?:\s|$)/);
  return flat.slice(from ? from + 1 : 0, next < 0 ? Math.min(flat.length, at + 400) : at + next + 1).trim().slice(0, 600);
}

/**
 * Every cited sentence that stands too close to a reference it cites, the closest first:
 * [{ sentence, number, title, url, runs, words, share, theirs }].
 * sources: [{ number, title, text, url }] as the originality check reads them.
 */
export function closeCopies(text, sources = [], max = 40) {
  const byNumber = new Map();
  for (const s of sources) if (s?.number && s.text) byNumber.set(Number(s.number), { ...s, ...readSource(s.text) });
  const out = [];
  if (!byNumber.size) return out;
  for (const para of joinLines(citationsInside(text))) {
    for (const sentence of wholeSentences(para)) {
      const cited = [...new Set([...sentence.matchAll(GROUP)].flatMap((m) => groupNumbers(m[1])))];
      let best = null;
      for (const n of cited) {
        const src = byNumber.get(Number(n));
        const runs = src ? sharedRuns(sentence, src) : [];
        const words = runs.reduce((a, r) => a + r.words, 0);
        if (words && (!best || words > best.words)) best = { sentence, number: Number(n), title: src.title || '', url: src.url || '', runs: runs.map(({ from, to }) => ({ from, to })), words, share: Math.round((words / Math.max(1, tokens(sentence.replace(GROUP, ' ')).length)) * 100), theirs: sentenceAt(src.flat, runs[0].at) };
      }
      if (best) out.push(best);
    }
  }
  return out.sort((a, b) => b.words - a.words).slice(0, max);
}
