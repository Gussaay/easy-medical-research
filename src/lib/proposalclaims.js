// Does the cited paper say what the sentence says? Run on the literature review and on the
// background of a proposal before they are used. Three readings, each shown with its reason:
//   absence   the sentence says that evidence is missing. No paper can be cited for what it did
//             not study, so the citation is offered to be taken off.
//   numbers   a number of the sentence is nowhere in the abstract of the paper.
//   source    the AI read the abstract and it does not say this; its answer counts only with the
//             abstract's own words behind it.
// The first two need no AI. Pure, tested; the asking is in claimrun.js.
import { sentencesOf, quoteIn, supportSentences } from './cite.js';
import { citedIn, isCited, withoutMarks } from './proposalcites.js';
import { strangerIn } from './synonyms.js';

const str = (v) => String(v ?? '').trim();
const flat = (s) => str(s).replace(/\s+/g, ' ');

const THING = '(?:randomi[sz]ed |controlled |published |previous |local |national |direct |head-to-head |high-quality |good |such |other |single |clinical |cluster |similar )*(?:trials?|stud(?:y|ies)|evidence|data|research|papers?|reviews?|comparisons?|information|estimates?|reports?|figures|work)';
const ABSENCE = [
  new RegExp(`\\b(?:no|few|little|scarce|limited|insufficient|not enough|hardly any)\\s+${THING}\\b`, 'i'),
  new RegExp(`\\b${THING}\\b[^.;]{0,90}\\b(?:is|are|remains?|was|were)\\s+(?:still\\s+|largely\\s+|very\\s+|currently\\s+)?(?:lacking|missing|limited|scarce|absent|sparse|scant|few|unavailable|not available|needed)\\b`, 'i'),
  /\b(?:has|have|had)\s+(?:not|never)\s+(?:yet\s+)?(?:been\s+)?(?:studied|tested|compared|evaluated|examined|assessed|reported|measured|investigated|explored)\b/i,
  /\b(?:is|are|remains?)\s+(?:still\s+|largely\s+)?(?:not known|unknown|unclear|uncertain|unstudied|untested|unexplored|under-?studied)\b/i,
  /\b(?:little|not much|less) is known\b|\black of (?:evidence|data|studies|trials|research)\b|\b(?:evidence|research|knowledge) gap\b|\bgap (?:in|remains)\b|\b(?:none|neither) of (?:these|the|them)\b[^.;]{0,60}\b(?:compared|tested|measured|studied|examined|assessed)\b/i,
];
// Evidence said to be missing, whether or not a paper is named for it.
const LACKS = [/\b(?:critical|major|clear|important|significant|persistent|notable|serious|large|big|real|key|wide)\s+(?:[a-z-]+\s+)?gaps?\b(?!\s+(?:analysis|year|between))/i, /\bgaps?\s+(?:remains?|persists?|exists?)\b|\bremains?\s+(?:largely\s+|still\s+|poorly\s+)?(?:unknown|unclear|understudied|under-studied|unexplored)\b/i, ABSENCE[0], ABSENCE[1], new RegExp(`\\b(?:lack|absence|scarcity|paucity|dearth|shortage) of\\s+(?:[a-z-]+\\s+){0,3}?${THING}\\b`, 'i')];
/** Does this sentence say that something has not been studied? */
export const saysNothingKnown = (sentence) => [...ABSENCE, LACKS[4]].some((re) => re.test(withoutMarks(sentence)));

const numbersOf = (s) => [...new Set((withoutMarks(s).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map(Number))];
const WORD = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve' };
/** The numbers of a sentence that none of its papers holds. Years, and small counting words, are left alone. */
export function strayNumbers(sentence, papers) {
  const source = papers.map((p) => `${str(p.title)} ${str(p.abstract)} ${p.year || ''}`).join(' ').replace(/(\d),(?=\d{3})/g, '$1').toLowerCase();
  const have = new Set((source.match(/\d+(?:[.·]\d+)?/g) || []).map((x) => Number(x.replace('·', '.'))));
  return numbersOf(sentence).filter((n) => !(n >= 1900 && n <= 2100) && !have.has(n) && !(WORD[n] && new RegExp(`\\b${WORD[n]}\\b`).test(source)) && !(Number.isInteger(n) && n <= 5));
}

// "No study has been published on this in Sudan." Only the papers that were kept were read, so
// the text can say what they show, and not what the whole literature holds.
const UNIVERSAL = [
  new RegExp(`\\b(?:no|not a single|not one)\\s+(?:[a-z-]+\\s+){0,2}?(?:published|previous|prior|earlier|existing|known)\\s+(?:[a-z-]+\\s+){0,3}?(?:trials?|stud(?:y|ies)|research|evidence|data|papers?|reviews?|reports?|evaluations?|assessments?)\\b`, 'i'),
  /\bno\s+(?:[a-z-]+\s+){0,3}?(?:trials?|study|studies|research|evaluations?|papers?)\b[^.;]{0,60}\b(?:has|have)\s+(?:yet\s+|ever\s+)?(?:been\s+(?:published|done|conducted|carried out|reported|undertaken|performed)|examined|evaluated|assessed|studied|tested|measured|compared|investigated|explored|reported)\b/i,
  /\b(?:has|have)\s+never\s+(?:been\s+)?(?:studied|tested|compared|evaluated|examined|assessed|reported|measured|investigated|explored)\b/i,
  /\bthis (?:will be|is) the first (?:study|trial|evaluation|research)\b/i,
];
const OF_THE_PAPERS = /\b(?:among|in|of|from|by) (?:the|these|our|my) (?:[a-z-]+ )?(?:papers|studies)(?: (?:found|kept|read|reviewed|searched))?\b|\b(?:our|my|this|the) search\b|\bwe (?:found|identified|did not find)\b|\bnone of (?:these|the|them)\b/i;
// A source finding followed by the researcher's interpretation of its scope is not
// two findings attributed to the paper. Keep the citation for the first clause.
// Deliberately narrow: contrast plus a subject that refers to the paper/study and an
// explicit omission. A clinical negation or actual negative result is not a gap.
export function splitGapClaim(sentence) {
  const clean = withoutMarks(sentence);
  const match = clean.match(/^(.{20,}?)[,;]\s*(?:but|yet|however|whereas)\s+((?:(?:it|they|this|the (?:study|paper|audit|report|authors|abstract))(?:\s+[^.;]{0,24}?)?\s+)?(?:does|do|did|has|have|had)\s+not\s+(?:provide|report|assess|measure|evaluate|examine|address|investigate|compare|include|establish|study|document|describe|test|cover)\b[^.!?]*[.!?]?)$/i);
  if (!match) return null;
  // Do not classify a universal literature claim as merely the scope of this paper.
  if (saysNoneAnywhere(match[2])) return null;
  return { finding: match[1].trim().replace(/[.;]$/, '') + '.', gap: match[2].trim() };
}
// Prevent reuse of a verdict after reference numbering, paper identity or evidence changes.
export function sourceSignature(c) {
  const stamp = c.papers.map(p=>[p.id||p.doi||p.pmid||p.ref||p.title, p.doi||'', p.pmid||'', !!p.retracted, str(p.abstract)].join('|')).sort().join('\n');
  let h=2166136261;
  for(let i=0;i<stamp.length;i++)h=Math.imul(h^stamp.charCodeAt(i),16777619);
  return (h>>>0).toString(16);
}
export const currentVerdict = (r,c) => !!r && (!r.sourceSignature||r.sourceSignature===sourceSignature(c)) && (!splitGapClaim(c.text)||!!r.checkedText);
export function checkedClaim(c) {
  return splitGapClaim(c.text)?.finding || withoutMarks(c.text);
}
// Exact source text is the only deterministic positive path; lexical retrieval
// ranks candidate passages, it does not establish entailment.
export function exactLocalVerdict(c) {
  const finding = checkedClaim(c);
  if (finding.length < 35 || c.papers.length !== 1) return null;
  const p = c.papers[0];
  if (p.retracted || !str(p.abstract)) return null;
  const wanted = finding.replace(/[.!?]$/, '').trim();
  const hit = quoteIn(p.abstract, wanted);
  if (!hit || flat(hit).toLowerCase().replace(/[.!?]$/, '') !== flat(wanted).toLowerCase()) return null;
  return { text: c.text, verdict: 'supports', quote: hit, why: 'Exact statement found in the indexed abstract.', sourceKind: 'abstract', paperId: p.id, checkedText: finding, gap: splitGapClaim(c.text)?.gap || '', method: 'local-exact', sourceSignature: sourceSignature(c), paperResults:[{id:p.id,status:'quote-matched'}] };
}
export const claimSourceText = (p) => str(p.claimEvidence || p.abstract);
export const claimSourceKind = (p) => p.claimEvidence ? 'open-text-excerpts' : 'abstract';
export function evidenceExcerpts(p, claim, fullText) {
  const excerpts = supportSentences(fullText, checkedClaim(claim), 8, 2);
  return excerpts.length ? [str(p.abstract), ...excerpts].filter(Boolean).join('\n').slice(0, 8000) : '';
}

/** Does this sentence say that nobody, anywhere, has studied something? */
export const saysNoneAnywhere = (sentence) => UNIVERSAL.some((re) => re.test(withoutMarks(sentence))) && !OF_THE_PAPERS.test(withoutMarks(sentence));
/** The same sentence, held to the papers that were read. */
export const ofThePapers = (sentence) => {
  const s = str(sentence);
  const first = /^(?:No|Not|There|This|It|The|Few|Little|To|However)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  return `Among the papers found for this proposal, ${first.replace(/^however,?\s+/i, '')}`;
};
/** From this many papers on one claim, some are there for company. */
export const MANY_PAPERS = 4;

/** Every sentence of a text, with a short cited one kept. */
const sentences = (text) => str(text).split('\n').filter((l) => !/^\s*(#|\||>)/.test(l)).join('\n').split(/\n{2,}/)
  .flatMap((para) => flat(para).split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)).map((s) => s.trim()).filter((s) => s.length > 20);

/** The cited sentences of a text, each with its papers: [{ text, papers }]. */
export function citedClaims(text, sources) {
  const body = str(text).split('\n').filter((l) => !/^\s*(#|\||>)/.test(l)).join('\n');
  return body.split(/\n{2,}/).flatMap((para) => {
    const all = sentencesOf(para);
    // sentencesOf leaves very short ones out; a short cited sentence is still a claim.
    const more = flat(para).split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).filter((s) => s.length < 40 && isCited(s));
    return [...all, ...more];
  }).filter(isCited).map((s) => ({ text: s, papers: citedIn(s, sources) })).filter((x) => x.papers.length);
}

/** What the rules find, with no AI: [{ kind, text, papers, detail }]. */
export function ruleFlags(text, sources, { bare = false } = {}) {
  const out = [];
  for (const c of citedClaims(text, sources)) {
    if (!splitGapClaim(c.text) && saysNothingKnown(c.text)) { out.push({ kind: 'absence', ...c, detail: '' }); continue; }
    const readable = c.papers.filter((p) => str(p.abstract).length > 80);
    if (readable.length !== c.papers.length) continue;
    const stray = strayNumbers(checkedClaim(c), readable);
    if (stray.length) { out.push({ kind: 'numbers', ...c, detail: stray.join(', ') }); continue; }
    const other = readable.length ? strangerIn(checkedClaim(c), readable.map((p) => `${str(p.title)} ${str(p.abstract)}`)) : '';
    if (other) { out.push({ kind: 'subject', ...c, detail: other }); continue; }
    if (c.papers.length >= MANY_PAPERS) out.push({ kind: 'many', ...c, detail: String(c.papers.length) });
  }
  for (const s of sentences(text)) if (saysNoneAnywhere(s) && !out.some((f) => f.text === s)) out.push({ kind: 'nostudy', text: s, papers: [], detail: '' });
  // With no paper named, a sentence that says evidence is missing speaks for more than the papers that were read.
  for (const s of sentences(text)) if (!isCited(s) && LACKS.some((re) => re.test(s)) && !OF_THE_PAPERS.test(s) && !out.some((f) => f.text === s)) out.push({ kind: 'nostudy', text: s, papers: [], detail: 'lack' });
  // The opening paragraph gives the size of the problem: a number there needs its source.
  if (bare) for (const s of sentences(text)) if (!isCited(s) && /\d+(?:\.\d+)?\s*(?:%|per (?:cent|1[ ,]?000|100[ ,]?000))|\b\d{1,3}(?:,\d{3})+\b|\b(?:one|two|three|\d+) (?:in|out of) (?:every )?(?:\d+|three|four|five|ten)\b/i.test(s) && !out.some((f) => f.text === s)) out.push({ kind: 'bare', text: s, papers: [], detail: '' });
  return out;
}

/** The claims an AI is asked about: cited, about something found, by papers whose abstract is here. */
export const claimsToAsk = (text, sources) => citedClaims(text, sources).filter((c) => splitGapClaim(c.text) || !saysNothingKnown(c.text));

export function claimPrompt(claims) {
  const papers = [...new Map(claims.flatMap((c) => c.papers).map((p) => [p.id, p])).values()].filter((p) => claimSourceText(p));
  const at = (p) => papers.indexOf(p) + 1;
  return `A health researcher cites papers in a research proposal. For each numbered sentence, read the evidence excerpts it cites and say whether together they state the factual clause. A research-gap inference (if supplied separately) is the author's interpretation of scope, not a factual claim attributed verbatim to the paper. Do not penalize the factual clause merely because the gap is not stated; do not infer a universal gap from limited excerpts.
"supports": the abstracts state the same thing. "partly": they back only part of it. "no": they do not say it. "opposite": they say the contrary.
Judge only what the supplied evidence says, never what is true elsewhere. A paper from one country does not support a statement about another country. A paper that shows something works does not support a sentence saying it is missing. A paper on one way of working does not support a sentence about another: a refresher course is not mentorship.
Copy into "quote" the exact words of the provided evidence your verdict rests on, letter for letter; for "no", leave it empty. In "why" name the specific factual words that are unsupported or contradicted, not merely that a gap is missing. For "supports", explain what is actually supported.

Papers:
${papers.map((p, i) => `P${i + 1}. ${str(p.title)} (${p.year || 'n.d.'}). ${claimSourceKind(p)}: ${flat(claimSourceText(p)).slice(0, p.claimEvidence ? 8000 : 2500)}`).join('\n\n')}

Sentences:
${claims.map((c, i) => `${i + 1}. ${flat(checkedClaim(c)).slice(0, 600)} [cites ${c.papers.map((p) => (at(p) ? `P${at(p)}` : 'a paper with no abstract')).join(', ')}]`).join('\n')}

Reply with JSON only: {"claims":[{"n":1,"verdict":"supports","quote":"exact words","why":"one short sentence"}]}`;
}

/** The reply as verdicts, one for each claim. One that names words the abstract does not hold is not a verdict. */
export function claimVerdicts(reply, claims) {
  const rows = Array.isArray(reply?.claims) ? reply.claims : [];
  return claims.map((c, i) => {
    const r = rows.find((x) => Number(x?.n) === i + 1);
    const verdict = ['supports', 'partly', 'no', 'opposite'].includes(r?.verdict) ? r.verdict : '';
    const matching = c.papers.map((p) => ({ p, quote: quoteIn(flat(claimSourceText(p)).slice(0, p.claimEvidence ? 8000 : 2500), r?.quote || '') })).find((x) => x.quote);
    const common = { text: c.text, sourceSignature:sourceSignature(c), paperResults:c.papers.map(p=>({id:p.id||p.doi||p.pmid||p.title,status:!claimSourceText(p)?'no-source-text':matching?.p===p?'quote-matched':'submitted'})), checkedText: checkedClaim(c), gap: splitGapClaim(c.text)?.gap || '', paperId: matching?.p?.id || '', sourceKind: matching ? claimSourceKind(matching.p) : '', method: 'ai' };
    if (!verdict || (verdict !== 'no' && !matching)) return { ...common, verdict: 'unread', quote: '', why: '', reason: !r ? 'missing-verdict' : 'unverified-quote' };
    return { ...common, verdict, quote: matching?.quote || '', why: str(r.why).slice(0, 400) || (verdict==='no'?'The provided evidence does not establish the exact factual claim; the model supplied no specific explanation. Check the original source.':'') };
  });
}

// The words of a sentence and nothing else, so a comma, a space or another citation number changes nothing.
const id = (text) => withoutMarks(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Is this one of the sentences the researcher checked? A neighbour joined to it, or split from it, does not undo the mark. */
const isOkd = (okd, text) => {
  const t = id(text);
  return okd.some((x) => x === t || (Math.min(x.length, t.length) >= 40 && (x.includes(t) || t.includes(x))));
};
/** What is saved now with what was just read: a mark made meanwhile is never lost. */
export const mergeKept = (now, next) => (next ? { ...next, rows:[...new Map([...(now?.rows||[]),...(next.rows||[])].map(r=>[r.text,r])).values()].slice(-400), ok: [...new Set([...(now?.ok || []), ...(next.ok || [])])].slice(-400) } : now || null);
/**
 * Everything to look at in one text: the rules, then the AI's kept verdicts for the sentences that
 * still stand in it. kept: { rows: [verdict], ok: [sentences the researcher checked] }.
 */
export function claimFlags(text, sources, kept = null, options = {}) {
  const okd = (kept?.ok || []).map(id);
  const flags = ruleFlags(text, sources, options);
  const said = new Map((kept?.rows || []).map((r) => [id(r.text), r]));
  for (const c of citedClaims(text, sources)) {
    const r = said.get(id(c.text));
    if (!currentVerdict(r,c) || !['no', 'opposite', 'partly'].includes(r.verdict) || flags.some((f) => ['absence', 'nostudy'].includes(f.kind) && f.text === c.text)) continue;
    const old = flags.findIndex((f) => f.text === c.text);
    const row = { kind: 'source', ...c, verdict: r.verdict, quote: r.quote, detail: r.why, checkedText: r.checkedText, gap: r.gap, paperId: r.paperId, sourceKind: r.sourceKind };
    if (old >= 0) flags[old] = row; else flags.push(row);
  }
  return flags.filter((f) => !isOkd(okd, f.text)).map(f=>{const gap=splitGapClaim(f.text);return gap?{...f,checkedText:gap.finding,gap:gap.gap}:f;});
}
/** Cited sentences the AI was asked about and could not compare with their papers. */
export function unreadClaimDetails(text, sources, kept = null) {
  const failed = new Map((kept?.rows || []).filter((r) => r.verdict === 'unread').map((r) => [id(r.text), r]));
  const okd = (kept?.ok || []).map(id);
  return claimsToAsk(text, sources).filter((c) => currentVerdict(failed.get(id(c.text)),c) && !isOkd(okd, c.text)).map((c) => ({ ...c, ...failed.get(id(c.text)) }));
}
export const unreadClaims = (text, sources, kept = null) => unreadClaimDetails(text, sources, kept).length;
export function gapClaimDetails(text, sources, kept = null) {
  const said = new Map((kept?.rows || []).map((r) => [id(r.text), r]));
  return citedClaims(text, sources).flatMap((c) => {
    const split = splitGapClaim(c.text);
    const r = said.get(id(c.text));
    return split ? [{ ...c, ...split, ...(currentVerdict(r,c) && r?.checkedText ? { verdict: r.verdict, quote: r.quote, sourceKind: r.sourceKind, paperId: r.paperId } : {}) }] : [];
  });
}
/** How many cited sentences no check has read yet. Legacy mixed claims need a new check. */
export const uncheckedClaims = (text, sources, kept = null) => {
  const said = new Map((kept?.rows || []).map((r) => [id(r.text), r]));
  const okd = (kept?.ok || []).map(id);
  return claimsToAsk(text, sources).filter((c) => {
    const r = said.get(id(c.text));
    return !currentVerdict(r,c) && !isOkd(okd, c.text);
  }).length;
};

const swap = (text, from, to) => {
  const at = str(text).indexOf(from);
  if (at >= 0) return `${text.slice(0, at)}${to}${text.slice(at + from.length)}`;
  // The sentence was read with its line breaks made into spaces.
  const re = new RegExp(from.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
  return text.replace(re, () => to);
};
const tidy = (t) => t.replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/** The text with this sentence's citation taken off, or with the sentence taken out. */
export const takeCitationOff = (text, sentence) => tidy(swap(text, sentence, withoutMarks(sentence)));
export const takeSentenceOut = (text, sentence) => tidy(swap(text, sentence, ''));
/** The text with this sentence said of the papers that were read. */
export const sayOfPapers = (text, sentence) => tidy(swap(text, sentence, ofThePapers(sentence)));
/** A review as it comes from the AI, with no citation left on a statement that evidence is missing. */
export function withoutAbsenceCitations(text, sources) {
  let out = str(text); let n = 0;
  for (const f of ruleFlags(out, sources)) if (f.kind === 'absence') { out = takeCitationOff(out, f.text); n += 1; }
  return { text: out, taken: n };
}
