// Putting a new source into the paper: where to cite it, the marker in the
// text, and the entry for the reference list. Pure functions, tested.
import { formatReference } from './citations.js';
import { referenceAuthor, scanCitations } from './citationEngine.js';
import { referenceMatchesPaper } from './referenceIdentity.js';

/** How the paper cites: [1], (1) or (Author, year). */
export function citeStyle(text, maxListed = 0) {
  const body = String(text || '').split(/^\s*(?:references|bibliography|reference list|المراجع|قائمة المراجع)\s*:?\s*$/im)[0];
  const { style } = scanCitations(body, { maxListed });
  return style === 'none' ? 'bracket' : style;
}

/** Use the body, not the bibliography itself, to detect the current style.
 * An uncited but clearly author-year bibliography is a useful fallback. */
export function documentCiteStyle(text, refs = []) {
  const max = Math.max(0, ...refs.map((r) => Number(r.number) || 0));
  const body = String(text || '').split(/^\s*(?:references|bibliography|reference list|المراجع|قائمة المراجع)\s*:?\s*$/im)[0];
  const { style } = scanCitations(body, { maxListed: max });
  if (style !== 'none') return style;
  if (refs.length && refs.every((r) => r.numbered === false && referenceAuthor(r).first && r.year)) return 'author-year';
  return 'bracket';
}

/** Insert an existing reference exactly as its real list entry identifies it;
 * never invent an author or year to fill an author-year marker. */
export function existingReferenceMarker(ref, style = 'bracket') {
  if (style === 'author-year') {
    const a = referenceAuthor(ref);
    return a.first && a.year ? `(${a.first}, ${a.year}${a.suffix})` : '';
  }
  const n = Number(ref?.number);
  return n > 0 ? citeMarker(style, n) : '';
}

/** The number the next reference takes. */
export const nextRefNumber = (references = []) => references.reduce((m, r) => Math.max(m, Number(r?.number) || 0), 0) + 1;

/** Both citation insertion workflows use the same identity and allocation plan. */
export function allocateCitations(references = [], papers = [], style = 'bracket') {
  const listed = [...references];
  let next = nextRefNumber(listed);
  return papers.filter(Boolean).map((paper) => {
    const same = listed.find((r) => referenceMatchesPaper(r, paper));
    if (same) return { paper, n: same.number, same: true };
    const n = next++;
    listed.push({ number: n, raw: refEntry(style, n, paper), doi: paper.doi });
    return { paper, n, same: false };
  });
}

const surname = (paper) => {
  const a = (paper.authors || [])[0];
  if (!a) return 'Anonymous';
  if (typeof a === 'string') return a.split(/[\s,]+/)[0];
  return a.family || a.last || String(a.name || '').split(/\s+/).pop() || 'Anonymous';
};

/** The marker that goes in the text. */
export function citeMarker(style, n, paper = {}) {
  if (style === 'paren') return `(${n})`;
  if (style === 'author-year') {
    const many = (paper.authors || []).length > 2 ? ' et al.' : '';
    return `(${surname(paper)}${many}, ${paper.year || 'n.d.'})`;
  }
  return `[${n}]`;
}

/** The sentence with the marker before its full stop. */
export function withCitation(sentence, marker) {
  const s = String(sentence || '').trimEnd();
  const m = s.match(/^([\s\S]*?)(\s*)([.!?;:]["')\]]*)$/);
  return m ? `${m[1]} ${marker}${m[3]}` : `${s} ${marker}`;
}

/** The entry for the reference list, in the paper's style. */
export function refEntry(style, n, paper) {
  if (style === 'author-year') return formatReference(paper, 'apa');
  return `${n}. ${formatReference(paper, 'vancouver')}`;
}

const STOP = new Set('the and for with from that this were was are has have had been their than which among into also more less such these those using used study studies children child infants infant patients years months between after before during about other there where when while within without however'.split(' '));
const words = (s) => [...new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
  .filter((w) => w.length > 3 && !STOP.has(w)))];

/** Sentences of a passage, long enough to carry a claim. */
export function sentencesOf(text) {
  return String(text || '').replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 600 && /[.!?]$/.test(s) && !/^(table|figure|fig\.)\s*\d/i.test(s));
}

/**
 * The words of a sentence that stand together in one paragraph, for a document read from a PDF whose
 * line breaks cut the sentence into two: its longest ending found there, or the sentence itself.
 */
export function placeOf(paras, sentence) {
  const flat = (x) => String(x || '').replace(/\s+/g, ' ').trim();
  const list = paras.map((p) => flat(p).toLowerCase());
  const bits = flat(sentence).split(' ');
  for (let k = 0; k <= bits.length - 3; k += 1) {
    const tail = bits.slice(k).join(' ');
    if (list.some((p) => (k ? p.startsWith(tail.toLowerCase()) : p.includes(tail.toLowerCase())))) return tail;
  }
  return sentence;
}

/** The sentences that best fit a new source, most likely first. */
export function bestSentences(body, source, k = 3) {
  const want = words(source);
  if (!want.length) return [];
  return sentencesOf(body)
    .map((s, i) => {
      const have = words(s);
      const hits = have.filter((w) => want.includes(w)).length;
      const cited = /\[\d|\(\d{1,3}\)|et al\.?,? (19|20)\d{2}/.test(s) ? 0.5 : 0;
      return { s, i, score: hits / Math.sqrt(have.length + 4) - cited * 0.1 };
    })
    .filter((x) => x.score > 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.s);
}

// ---------- where a source says what the sentence claims ----------

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** The sentences of an abstract that best match a claim, in the abstract's own words, most likely first. */
export function supportSentences(abstract, claim, k = 2, least = 2) {
  // Word stems, so "orphanages" meets "orphanage" and "institutional" meets "institutionalised".
  const stems = (t) => [...new Set(words(t).map((w) => w.slice(0, 6)))];
  const want = stems(claim);
  if (!want.length) return [];
  return flat(abstract).split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.trim()).filter((s) => s.length >= 25)
    .map((s) => {
      const have = stems(s);
      const hits = have.filter((w) => want.includes(w)).length;
      return { s, hits, score: hits / Math.sqrt(have.length + 4) };
    })
    .filter((x) => x.hits >= least && x.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.s);
}

const loose = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The quote exactly as the abstract has it, or '' when the abstract does not
 * hold those words: a quote that is not in the source is never shown as one.
 */
export function quoteIn(abstract, quote) {
  const text = flat(abstract);
  const q = flat(quote).replace(/^["“'‘]+|["”'’]+$/g, '');
  if (q.length < 15) return '';
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at >= 0) return text.slice(at, at + q.length);
  // Same words, other spacing or punctuation: give back the abstract's own sentence.
  const want = loose(q);
  return text.split(/(?<=[.!?])\s+/).find((s) => loose(s).includes(want)) || '';
}

/** The abstract cut into pieces, with the given sentences marked, for showing. */
export function markedPieces(abstract, marks = []) {
  const text = flat(abstract);
  const spans = marks.map((m) => flat(m)).filter(Boolean)
    .map((m) => { const at = text.indexOf(m); return at < 0 ? null : [at, at + m.length]; })
    .filter(Boolean).sort((a, b) => a[0] - b[0]);
  const out = [];
  let i = 0;
  for (const [a, b] of spans) {
    if (a < i) continue;
    if (a > i) out.push({ text: text.slice(i, a), mark: false });
    out.push({ text: text.slice(a, b), mark: true });
    i = b;
  }
  if (i < text.length) out.push({ text: text.slice(i), mark: false });
  return out;
}

/** Asks whether the abstract backs the sentence, with the exact words that do. */
export function supportPrompt(claim, abstract) {
  return `A medical author wants to cite this paper after the sentence below. Read the abstract and say whether it backs the sentence.
Reply with JSON only: {"verdict":"supports" | "partly" | "no","quote":"the exact words from the abstract that back it, copied letter for letter, or empty"}.
Use "supports" only when the abstract states the same thing, "partly" when it backs part of it or a related point, and "no" when it does not. Copy the quote exactly; do not reword it.

Sentence: ${flat(claim).slice(0, 800)}

Abstract: ${flat(abstract).slice(0, 5000)}`;
}

/** The reply, kept only when its quote is really in the abstract (no verdict without the words behind it). */
export function supportFromReply(json, abstract) {
  const verdict = ['supports', 'partly', 'no'].includes(json?.verdict) ? json.verdict : '';
  if (!verdict) return null;
  const quote = quoteIn(abstract, json.quote);
  if (verdict !== 'no' && !quote) return null;
  return { verdict, quote };
}
