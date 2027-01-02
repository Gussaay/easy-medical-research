// F3 Claim-to-source table (developer spec v1). The app proposes
// passages; only the researcher decides support. Quote gate: a
// passage must match the extracted source text verbatim at stored
// offsets. Rejection binds the exact claim-passage pair; if either
// side changes, the pair reopens. Pure — tested.

import { uniqueWorks } from './recordQuality.js';

export function hashText(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

const CLAIM_SIGNALS = /(\d|%|per cent|percent|increas|reduc|higher|lower|associated|risk|mortality|prevalence|compared|significant|\[\d+\]|\(\w+[^)]*\d{4}\))/i;

export function extractClaims(draft) {
  return draft
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 6 && CLAIM_SIGNALS.test(s))
    .slice(0, 60);
}

const STOP = new Set(('the and for with from this that were was are has have had not but all can '
  + 'between among during after before into than then such other more most also using used').split(' '));

function terms(text) {
  return [...new Set(text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w)))];
}

/** Split source text into sentences with character offsets. */
export function sentencesWithOffsets(text) {
  const out = [];
  const pattern = /[^.!?]+[.!?]+/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const sentence = match[0].trim();
    if (sentence.split(/\s+/).length >= 5) {
      out.push({ text: sentence, start: match.index, end: match.index + match[0].length });
    }
  }
  return out;
}

/** Quote gate: passage must exist verbatim (normalised) in source. */
export function quoteGate(passage, sourceText) {
  const normalise = (t) => t.replace(/-\n/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return normalise(sourceText).includes(normalise(passage));
}

/**
 * Build evidence rows: for each claim, best candidate passages from
 * each source. Sources: [{id, label, text}] — text may be abstract or
 * full text; empty text yields a cannot-access row with the reason.
 */
export function buildEvidenceRows(claims, sources, decisions = {}) {
  const rows = [];
  for (const claim of claims) {
    const claimTerms = terms(claim);
    let foundAny = false;
    for (const source of sources) {
      if (!source.text || source.text.trim().length < 80) continue;
      const candidates = sentencesWithOffsets(source.text)
        .map((sentence) => {
          const sentenceTerms = new Set(terms(sentence.text));
          const overlap = claimTerms.filter((t) => sentenceTerms.has(t)).length;
          return { ...sentence, overlap };
        })
        .filter((c) => c.overlap >= Math.max(2, Math.ceil(claimTerms.length * 0.25)))
        .sort((a, b) => b.overlap - a.overlap)
        .slice(0, 2);
      for (const candidate of candidates) {
        if (!quoteGate(candidate.text, source.text)) continue; // gate
        foundAny = true;
        const pairKey = `${hashText(claim)}:${source.id}:${hashText(candidate.text)}`;
        const decision = decisions[pairKey];
        rows.push({
          id: pairKey,
          claim,
          claimHash: hashText(claim),
          sourceId: source.id,
          sourceLabel: source.label,
          sourceKind: source.kind || '',
          passage: candidate.text,
          start: candidate.start,
          end: candidate.end,
          status: decision?.status || 'suggested',
          note: decision?.note || '',
          decidedAt: decision?.decidedAt || null,
        });
      }
    }
    if (!foundAny) {
      const readable = sources.some((s) => s.text && s.text.trim().length >= 80);
      rows.push({
        id: `${hashText(claim)}:none`,
        claim,
        claimHash: hashText(claim),
        sourceId: null,
        sourceLabel: '',
        passage: '',
        status: readable ? 'no-passage' : 'cannot-access',
        reason: readable
          ? 'No candidate passage found in the text we can read.'
          : 'No readable full text: upload the PDF or add the abstract to your library.',
        note: '',
      });
    }
  }
  return rows;
}

export const FIVE_CHECKS = [
  ['Negation', 'Does the source say the opposite, or say it about a subgroup?'],
  ['Units and scale', 'Per cent vs proportion, per 1,000 vs per 100,000, count vs rate?'],
  ['Denominator', 'Which population, which sample, which year\'s total?'],
  ['Population and setting', 'Same finding, different country / age band / level of care?'],
  ['Date', 'Period the source describes vs year it was published?'],
];

/** F5 diff between two check runs (finding key lists). */
export function diffRuns(previous, current) {
  const prev = new Map((previous?.findings || []).map((f) => [f.key, f]));
  const curr = new Map((current?.findings || []).map((f) => [f.key, f]));
  return {
    newFindings: [...curr.values()].filter((f) => !prev.has(f.key)),
    fixed: [...prev.values()].filter((f) => !curr.has(f.key)),
    stillOpen: [...curr.values()].filter((f) => prev.has(f.key)),
  };
}

/**
 * What Claim to source can read, counted the way Home and the library count:
 * one paper kept in several projects is one paper, not several (tester on
 * 1.0.68: Home said 142 papers while this page said "of 336"). A paper is
 * readable when any copy has its abstract or text the originality check read.
 */
export function evidenceCoverage(library = [], read = {}) {
  const readable = (p) => Boolean(p && (p.abstract || read[p.id]));
  const works = uniqueWorks(library);
  const readableWorks = uniqueWorks(library.filter(readable));
  const candidates = library.filter((p) => p && !readable(p) && (p.doi || (p.title || '').length > 20));
  const without = uniqueWorks([...readableWorks, ...uniqueWorks(candidates)]).slice(readableWorks.length);
  return { works: works.length, readable: readableWorks, without };
}

/** True when two library records are copies of the same paper (same DOI, or same title and year). */
export const sameWork = (a, b) => uniqueWorks([a, b]).length === 1;
