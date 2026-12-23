// The rubric for a piece of paper writing, scored by code so the same text
// always gets the same score (writing pipeline, 22 Dec 2026). Each measure
// says what it counted, so a score can be checked by hand:
//   numbers     every number in the text is in the analysis or a cited source
//   direction   no "higher in A than B" that the tables contradict (direction.js)
//   citations   every citation is a source the paper holds, and that source's
//               own words back the sentence (cite.js supportSentences)
//   overclaim   cause or certainty words in a study that shows association
//   words       length against a limit
// Pure, so it is tested.

import { numbersIn } from './numberGuard.js';
import { directionAgainstTables } from './direction.js';
import { supportSentences } from './cite.js';
import { countWords } from './wordcount.js';

const sentencesOf = (text) => String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9(\[])/).filter((s) => s.trim().length > 2);

const CAUSE = /\b(caus(e|es|ed|ing)|lead(s)? to|led to|result(s|ed)? in|due to|attributable to|contribut(e|es|ed|ing) to|because of|the effect of|impact of)\b/i;
const CERTAIN = /\b(prove(s|d|n)?|confirm(s|ed)?|clearly (shows?|showed|demonstrat\w+)|definitely|undoubtedly|conclusively|it is (well )?established)\b/i;

const MONTHS = /^(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)$/;

/** "S3, S5-S7" or "49,50" or "12-14" as ['S3','S5','S6','S7'] and so on. */
export function expandIds(raw) {
  const out = [];
  for (const part of String(raw).split(/\s*,\s*/)) {
    const m = part.match(/^S?(\d+)\s*[–-]\s*S?(\d+)$/);
    if (m && Number(m[2]) >= Number(m[1]) && Number(m[2]) - Number(m[1]) < 30) {
      for (let i = Number(m[1]); i <= Number(m[2]); i += 1) out.push(`S${i}`);
    } else {
      const n = part.match(/^S?(\d+)$/);
      if (n) out.push(`S${Number(n[1])}`);
    }
  }
  return out;
}

/** Author-year citations, such as (Ahmed et al., 2019) or Ahmed (2019). */
export function authorYearCites(sentence) {
  const out = [];
  for (const m of String(sentence).matchAll(/([A-Z][A-Za-z'’-]+)(?:\s+(?:et al\.?|and [A-Z][A-Za-z'’-]+|&\s*[A-Z][A-Za-z'’-]+))?,?\s*\(?((?:19|20)\d{2})[a-z]?\)?/g)) {
    if (/^(In|By|From|The|Since|Between|Of|And|To|For|On|At|During|Table|Figure)$/.test(m[1]) || MONTHS.test(m[1])) continue;
    out.push({ first: m[1], year: Number(m[2]) });
  }
  return out;
}

/** The numbers check: { numbers, stray: [...] }. */
export function numberScore(text, allowed, sources = []) {
  const allow = new Set([...allowed].map(String));
  for (const s of sources) for (const x of numbersIn(`${s.raw || ''} ${s.abstract || ''}`)) allow.add(x);
  const plain = String(text || '').replace(/\[\s*S?\d+[^\]]*\]/g, ' ').replace(/^\s*\d+[.)]\s/gm, ' ');
  const found = [...numbersIn(plain)];
  return { numbers: found.length, stray: found.filter((x) => !allow.has(x)) };
}

const CITES = /\[\s*S?\d+[^\]]*\]|\([^()]{0,120}?(19|20)\d{2}[a-z]?\)/;

/**
 * The direction check against the analysis tables: { checked, wrong: [...] }.
 * Only the study's own sentences are held to its tables: a sentence that cites
 * another study is about that study's groups, not these.
 */
export function directionScore(text, tables) {
  try {
    const own = sentencesOf(text).filter((s) => !CITES.test(s)).join('\n');
    const r = directionAgainstTables(own, tables);
    return { checked: r.checked ?? 0, wrong: (r.differ || r.wrong || []).map((d) => d.sentence || String(d)) };
  } catch {
    return { checked: 0, wrong: [] };
  }
}

/**
 * The citations check. A citation is [S#] or author-year; it is known when it
 * names a source the paper holds, and supported when that source's abstract has
 * a sentence that backs the citing sentence.
 */
export function citationScore(text, sources = []) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const byKey = new Map(sources.filter((s) => s.first && s.year).map((s) => [`${s.first.toLowerCase()} ${s.year}`, s]));
  let cites = 0; let known = 0; let supported = 0; let noAbstract = 0;
  const unknown = []; const unsupported = [];
  for (const sentence of sentencesOf(text)) {
    // [S3] from the pipeline, or a paper's own numbered citations [49,50] / [12-14], read as S49, S50...
    const ids = [...sentence.matchAll(/\[\s*(S?\d+(?:\s*[,–-]\s*S?\d+)*)\s*\]/g)].flatMap((m) => expandIds(m[1]));
    const refs = [...ids.map((id) => ({ tag: id, s: byId.get(id) })), ...authorYearCites(sentence).map((a) => ({ tag: `${a.first} ${a.year}`, s: byKey.get(`${a.first.toLowerCase()} ${a.year}`) }))];
    if (!refs.length) continue;
    const claim = sentence.replace(/\[[^\]]*\]/g, ' ').replace(/\([^()]*(19|20)\d{2}[^()]*\)/g, ' ');
    for (const ref of refs) {
      cites += 1;
      if (!ref.s) { unknown.push(ref.tag); continue; }
      known += 1;
      if (!ref.s.abstract) { noAbstract += 1; continue; }
      if (supportSentences(ref.s.abstract, claim).length) supported += 1;
      else unsupported.push(`${ref.tag}: ${sentence.slice(0, 160)}`);
    }
  }
  return { cites, known, supported, noAbstract, unknown: [...new Set(unknown)], unsupported };
}

/** Cause or certainty words: { sentences: [...] }. */
export function overclaimScore(text) {
  return { sentences: sentencesOf(text).filter((s) => CAUSE.test(s) || CERTAIN.test(s)).map((s) => s.slice(0, 200)) };
}

/** Every measure for one text. */
export function scoreWriting(text, { allowed = new Set(), tables = '', sources = [], wordLimit = 0 } = {}) {
  const words = countWords(String(text || ''));
  const wc = typeof words === 'number' ? words : words?.words ?? words?.total ?? 0;
  return {
    words: wc,
    overLimit: wordLimit ? Math.max(0, wc - wordLimit) : 0,
    numbers: numberScore(text, allowed, sources),
    direction: directionScore(text, tables),
    citations: citationScore(text, sources),
    overclaim: overclaimScore(text),
  };
}
