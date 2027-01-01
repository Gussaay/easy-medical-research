// A model's positive verdict is never accepted unless its quotation actually
// occurs in the submitted part of the manuscript. Exact normalized text
// matching validates provenance, not the scientific adequacy of the passage.
import { requestScope } from './aiconsent.js';

export const normalizeEvidence = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
export function evidenceQuote(said, part) {
  const quote = String(said || '').match(/^(?:"([^"]+)"|“([^”]+)”)/);
  const value = normalizeEvidence(quote?.[1] || quote?.[2]);
  return value.length >= 8 && /\s/.test(value) && normalizeEvidence(part).includes(value) ? value : '';
}

// Bound each request and include every part of the manuscript, without losing
// a word at the boundary. A small overlap permits nearby context to be read.
export function evidenceChunks(text, limit = 10000) {
  if (!Number.isInteger(limit) || limit < 100) throw new Error('Invalid review chunk limit');
  const body = String(text || '');
  const parts = [];
  for (let start = 0; start < body.length;) {
    let end = Math.min(start + limit, body.length);
    if (end < body.length) {
      const cut = body.lastIndexOf(' ', end);
      if (cut > start + limit * 0.7) end = cut + 1;
    }
    parts.push(body.slice(start, end));
    if (end === body.length) break;
    start = end - Math.min(200, Math.floor(limit / 10));
  }
  return parts;
}

export async function reviewParts(text, buildPrompt, call, onProgress) {
  const parts = evidenceChunks(text);
  const responses = [];
  for (const [index, part] of parts.entries()) {
    onProgress?.(index + 1, parts.length);
    const response = await call(buildPrompt(part, index + 1, parts.length));
    responses.push({ part, answer: typeof response === 'string' ? response : response?.text });
  }
  return responses;
}

// Reject duplicate lines, omitted rows, missing/lack of evidence in a part,
// and unverified quotations. "Missing" requires all parts to say missing.
export function combineEvidence(item, responses, parseVerdicts, partialElementOk, model) {
  const results = responses.map(({ part, answer }) => {
    const s = parseVerdicts(answer)[String(item.n).toLowerCase()];
    if (!s) return { verdict: 'not_checked' };
    if (s.verdict === 'missing' || s.verdict === 'unclear') return { verdict: s.verdict };
    if (s.verdict === 'partial' && !partialElementOk(item, s.element)) return { verdict: 'unclear', rejected: 'partial-without-element' };
    const evidence = evidenceQuote(s.said, part);
    return evidence ? { verdict: s.verdict, evidence, element: s.element } : { verdict: 'unverified', rejected: 'quote-not-in-manuscript' };
  });
  const positives = results.filter(r => ['adequate', 'partial'].includes(r.verdict));
  let chosen;
  if (!results.length || results.some(r => r.verdict === 'not_checked')) chosen = { verdict: 'not_checked' };
  else if (results.some(r => r.verdict === 'unverified')) chosen = { verdict: 'unverified', rejected: 'quote-not-in-manuscript' };
  else if (positives.some(r => r.verdict === 'partial')) chosen = positives.find(r => r.verdict === 'partial');
  else if (results.some(r => r.verdict === 'unclear')) chosen = results.find(r => r.verdict === 'unclear');
  else if (positives.length) chosen = positives[0];
  else if (results.every(r => r.verdict === 'missing') && !item.found) chosen = { verdict: 'missing' };
  else chosen = { verdict: 'unverified' };
  return { ...item, ...chosen, decidedBy: chosen.verdict === 'not_checked' ? 'rules' : 'model', model: chosen.verdict === 'not_checked' ? '' : model, evidence: chosen.evidence || '', element: chosen.element || '', rejected: chosen.rejected || '' };
}

// One in-memory operation scope for every bounded part belonging to this
// specific pasted manuscript. Never inherit the unrelated active project.
export const reviewScope = requestScope;
