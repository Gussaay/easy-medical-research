// Checks before an answer is shown: every quote must be in the passage it
// cites (at least 90% of its words, in order), every citation must point to
// a passage the agent was given, and every reference comes from the library,
// never from the model's text.
import { words, foldArabic } from './text.js';

export const QUOTE_MIN = 0.9;

function lcs(a, b) {
  let prev = new Uint16Array(b.length + 1);
  let cur = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

/**
 * Share of the quote's words found in order inside one stretch of the
 * passage no longer than 1.5 times the quote. Words spread thinly over the
 * whole passage do not count as a quote.
 */
export function quoteScore(quote, passage) {
  const q = words(quote);
  if (q.length < 4) return 0;
  const p = words(passage);
  if (!p.length) return 0;
  if (lcs(q, p) / q.length < QUOTE_MIN) return lcs(q, p) / q.length * 0.999;
  const inQ = new Set(q);
  const span = Math.ceil(q.length * 1.5);
  let best = 0;
  for (let s = 0; s < p.length && best < 1; s += 1) {
    if (!inQ.has(p[s])) continue;
    best = Math.max(best, lcs(q, p.slice(s, s + span)) / q.length);
  }
  return best;
}

const TYPES = ['POLICY', 'GUIDELINE_RECOMMENDATION', 'DOSE_OR_THRESHOLD', 'EFFECT_SIZE', 'BACKGROUND', 'NONE'];
const RANK = { NONE: 0, BACKGROUND: 1, EFFECT_SIZE: 2, DOSE_OR_THRESHOLD: 3, GUIDELINE_RECOMMENDATION: 4, POLICY: 5 };

/**
 * The claim type the model gave (a "type" field, or a [[TYPE]] tag at the
 * start of the sentence), raised (never lowered) when the wording plainly
 * states a recommendation, a policy or a dose. An unknown type counts as
 * BACKGROUND, so it still needs a study or better behind it.
 */
export function claimType(given, text) {
  const tag = String(text || '').match(/^\s*\[\[([A-Z_]+)\]\]/);
  let t = String(given || tag?.[1] || '').toUpperCase().trim();
  if (!TYPES.includes(t)) t = 'BACKGROUND';
  const s = String(text || '').toLowerCase();
  const raise = (to) => { if (RANK[to] > RANK[t]) t = to; };
  if (/\bnational (policy|protocol|treatment guideline|immuni[sz]ation schedule|vaccination schedule)\b|\b(ministry of health|fmoh|government) (recommends|policy|protocol|guideline)/.test(s)) raise('POLICY');
  if (/\b(recommends|recommended|recommendation|recommendations|first[- ]line|is advised|should (receive|be (given|treated|offered|started|administered)))\b/.test(s)) raise('GUIDELINE_RECOMMENDATION');
  // the same in Arabic answers
  if (/(السياسه|البروتوكول|الدليل) الوطني|وزاره الصحه (توصي|تنص)/.test(foldArabic(s))) raise('POLICY');
  if (/(يوصي|توصي|يوصى|توصيه|التوصيات|الخط الاول|ينبغي اعطاء|يجب اعطاء)/.test(foldArabic(s))) raise('GUIDELINE_RECOMMENDATION');
  if (/\d\s*(mg|mcg|µg|iu|ml)(\s*\/\s*kg)?\b|\bmg\s*\/\s*kg\b/.test(s) && RANK[t] < RANK.EFFECT_SIZE) raise('DOSE_OR_THRESHOLD');
  return t;
}

/**
 * Model output + the passages it was given -> the answer the app may show.
 * passages: [{ label: 'P1', id, paperId, text, translate }]
 * papers:   { [paperId]: { title, journal, year, doi, url } }
 */
export function checkAnswer(parsed, passages, papers, { claimCheck } = {}) {
  const byLabel = new Map(passages.map((p) => [p.label, p]));
  const kept = [];
  const dropped = [];
  for (const s of parsed?.answer || []) {
    const text = String(s?.text || '').replace(/^\s*\[\[[A-Z_]+\]\]\s*/, '').trim();
    if (!text) continue;
    const cites = [...new Set((s.cites || []).map((c) => String(c).trim().toUpperCase()))];
    const unknown = cites.filter((c) => !byLabel.has(c));
    if (!cites.length) { dropped.push({ text, why: 'no citation' }); continue; }
    if (unknown.length) { dropped.push({ text, why: 'cites a passage it was not given' }); continue; }
    // the quote must come from one of the cited passages
    const quote = String(s.quote || '').trim();
    let best = { score: 0, label: null };
    for (const c of cites) {
      const sc = quoteScore(quote, byLabel.get(c).text);
      if (sc > best.score) best = { score: sc, label: c };
    }
    if (best.score < QUOTE_MIN) { dropped.push({ text, why: 'quote not found in the cited passage', score: best.score }); continue; }
    const src = byLabel.get(best.label);
    // answer honesty (honesty.js): the claim's type must fit the source type,
    // be recent enough, and rest on more than a passing mention
    const type = claimType(s.type, s.text);
    const entity = String(s.entity || '').trim();
    if (claimCheck) {
      const v = claimCheck({ claimType: type, entity, passage: src });
      if (!v.keep) { dropped.push({ text, why: 'honesty', claimType: type, entity, passageId: src.id, paperId: src.paperId, ...v }); continue; }
    }
    kept.push({
      text,
      cites,
      type,
      entity,
      quote: { label: best.label, passageId: src.id, text: quote, score: Number(best.score.toFixed(3)),
        // CC BY-ND: English only, a translation would be a changed version
        translation: src.translate === false ? '' : String(s.quote_translation || '').trim() },
    });
  }
  const used = new Set(kept.flatMap((k) => k.cites));
  const refs = [];
  const seenPaper = new Map();
  for (const p of passages) {
    if (!used.has(p.label) || seenPaper.has(p.paperId)) continue;
    const meta = papers[p.paperId];
    if (!meta) continue; // never shown: not a library paper
    seenPaper.set(p.paperId, refs.length + 1);
    refs.push({ n: refs.length + 1, paperId: p.paperId, ...meta });
  }
  // number citations by reference, not by passage label
  const refOf = (label) => seenPaper.get(byLabel.get(label)?.paperId);
  for (const k of kept) k.refs = [...new Set(k.cites.map(refOf).filter(Boolean))];
  const noEvidence = Boolean(parsed?.no_evidence) || kept.length === 0;
  return { noEvidence, sentences: noEvidence ? [] : kept, references: noEvidence ? [] : refs, dropped, gaps: String(parsed?.gaps || '').trim() };
}
