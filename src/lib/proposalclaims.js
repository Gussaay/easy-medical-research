// Does the cited paper say what the sentence says? Run on the literature review and on the
// background of a proposal before they are used. Three readings, each shown with its reason:
//   absence   the sentence says that evidence is missing. No paper can be cited for what it did
//             not study, so the citation is offered to be taken off.
//   numbers   a number of the sentence is nowhere in the abstract of the paper.
//   source    the AI read the abstract and it does not say this; its answer counts only with the
//             abstract's own words behind it.
// The first two need no AI. Pure, tested; the asking is in claimrun.js.
import { sentencesOf, quoteIn } from './cite.js';
import { citedIn, isCited, withoutMarks } from './proposalcites.js';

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
/** Does this sentence say that something has not been studied? */
export const saysNothingKnown = (sentence) => ABSENCE.some((re) => re.test(withoutMarks(sentence)));

const numbersOf = (s) => [...new Set((withoutMarks(s).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map(Number))];
const WORD = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve' };
/** The numbers of a sentence that none of its papers holds. Years, and small counting words, are left alone. */
export function strayNumbers(sentence, papers) {
  const source = papers.map((p) => `${str(p.title)} ${str(p.abstract)} ${p.year || ''}`).join(' ').replace(/(\d),(?=\d{3})/g, '$1').toLowerCase();
  const have = new Set((source.match(/\d+(?:[.·]\d+)?/g) || []).map((x) => Number(x.replace('·', '.'))));
  return numbersOf(sentence).filter((n) => !(n >= 1900 && n <= 2100) && !have.has(n) && !(WORD[n] && new RegExp(`\\b${WORD[n]}\\b`).test(source)) && !(Number.isInteger(n) && n <= 5));
}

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
export function ruleFlags(text, sources) {
  const out = [];
  for (const c of citedClaims(text, sources)) {
    if (saysNothingKnown(c.text)) { out.push({ kind: 'absence', ...c, detail: '' }); continue; }
    const readable = c.papers.filter((p) => str(p.abstract).length > 80);
    if (readable.length !== c.papers.length) continue;
    const stray = strayNumbers(c.text, readable);
    if (stray.length) out.push({ kind: 'numbers', ...c, detail: stray.join(', ') });
  }
  return out;
}

/** The claims an AI is asked about: cited, about something found, by papers whose abstract is here. */
export const claimsToAsk = (text, sources) => citedClaims(text, sources).filter((c) => !saysNothingKnown(c.text) && c.papers.some((p) => str(p.abstract).length > 80));

export function claimPrompt(claims) {
  const papers = [...new Map(claims.flatMap((c) => c.papers).map((p) => [p.id, p])).values()].filter((p) => str(p.abstract));
  const at = (p) => papers.indexOf(p) + 1;
  return `A health researcher cites papers in a research proposal. For each numbered sentence, read the abstracts it cites and say whether together they state it.
"supports": the abstracts state the same thing. "partly": they back only part of it. "no": they do not say it. "opposite": they say the contrary.
Judge only what the abstracts say, never what is true elsewhere. A paper from one country does not support a statement about another country. A paper that shows something works does not support a sentence saying it is missing.
Copy into "quote" the exact words of the abstract your verdict rests on, letter for letter; for "no", leave it empty.

Papers:
${papers.map((p, i) => `P${i + 1}. ${str(p.title)} (${p.year || 'n.d.'}). ${flat(p.abstract).slice(0, 2500)}`).join('\n\n')}

Sentences:
${claims.map((c, i) => `${i + 1}. ${flat(withoutMarks(c.text)).slice(0, 600)} [cites ${c.papers.map((p) => (at(p) ? `P${at(p)}` : 'a paper with no abstract')).join(', ')}]`).join('\n')}

Reply with JSON only: {"claims":[{"n":1,"verdict":"supports","quote":"exact words","why":"one short sentence"}]}`;
}

/** The reply as verdicts, one for each claim. One that names words the abstract does not hold is not a verdict. */
export function claimVerdicts(reply, claims) {
  const rows = Array.isArray(reply?.claims) ? reply.claims : [];
  return claims.map((c, i) => {
    const r = rows.find((x) => Number(x?.n) === i + 1);
    const verdict = ['supports', 'partly', 'no', 'opposite'].includes(r?.verdict) ? r.verdict : '';
    const quote = c.papers.map((p) => quoteIn(p.abstract, r?.quote || '')).find(Boolean) || '';
    if (!verdict || (verdict !== 'no' && !quote)) return { text: c.text, verdict: 'unread', quote: '', why: '' };
    return { text: c.text, verdict, quote, why: str(r.why).slice(0, 240) };
  });
}

const id = (text) => flat(withoutMarks(text)).toLowerCase();
/**
 * Everything to look at in one text: the rules, then the AI's kept verdicts for the sentences that
 * still stand in it. kept: { rows: [verdict], ok: [sentences the researcher checked] }.
 */
export function claimFlags(text, sources, kept = null) {
  const okd = new Set((kept?.ok || []).map(id));
  const flags = ruleFlags(text, sources);
  const said = new Map((kept?.rows || []).map((r) => [id(r.text), r]));
  for (const c of citedClaims(text, sources)) {
    const r = said.get(id(c.text));
    if (!r || !['no', 'opposite', 'partly'].includes(r.verdict) || flags.some((f) => f.kind === 'absence' && f.text === c.text)) continue;
    const old = flags.findIndex((f) => f.text === c.text);
    const row = { kind: 'source', ...c, verdict: r.verdict, quote: r.quote, detail: r.why };
    if (old >= 0) flags[old] = row; else flags.push(row);
  }
  return flags.filter((f) => !okd.has(id(f.text)));
}
/** How many cited sentences no check has read yet. */
export const uncheckedClaims = (text, sources, kept = null) => {
  const said = new Set((kept?.rows || []).filter((r) => r.verdict !== 'unread').map((r) => id(r.text)));
  const okd = new Set((kept?.ok || []).map(id));
  return claimsToAsk(text, sources).filter((c) => !said.has(id(c.text)) && !okd.has(id(c.text))).length;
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
/** A review as it comes from the AI, with no citation left on a statement that evidence is missing. */
export function withoutAbsenceCitations(text, sources) {
  let out = str(text); let n = 0;
  for (const f of ruleFlags(out, sources)) if (f.kind === 'absence') { out = takeCitationOff(out, f.text); n += 1; }
  return { text: out, taken: n };
}
