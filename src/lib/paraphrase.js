// A paraphrase that cannot touch the citations or the numbers. Before the
// text goes to the AI, every citation mark and every number is swapped for a
// numbered stand-in such as ⟦3⟧. The reply is accepted only when each
// stand-in comes back exactly once and no new number or citation appears;
// then the originals go back in, character for character. Pure — tested.
import { wordDiff } from './tracked.js';

const DIGIT = '0-9٠-٩۰-۹';
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

// Order matters: the longer, more specific forms come first.
const PATTERNS = [
  // Smith (2020), Smith et al. (2019a), Smith and Jones (2018)
  { kind: 'cite', re: new RegExp(`\\p{Lu}[\\p{L}'’-]+(?:\\s+(?:et al\\.?|and|&)\\s*(?:\\p{Lu}[\\p{L}'’-]+)?)?\\s*\\((?:19|20)\\d{2}[a-z]?(?:,\\s*pp?\\.\\s*[${DIGIT}]+(?:[-–][${DIGIT}]+)?)?\\)`, 'u') },
  // (Smith, 2020), (Smith et al., 2019; Jones 2018), (WHO, 2021, p. 4), (منظمة الصحة العالمية، 2020)
  { kind: 'cite', re: new RegExp(`\\([^()\\n]{0,200}?(?:19|20)\\d{2}[a-z]?(?:[,،]\\s*(?:pp?\\.|ص)\\s*[${DIGIT}]+(?:[-–][${DIGIT}]+)?)?\\)`, 'u') },
  // [1], [1, 3], [2-5], [1,4–6]
  { kind: 'cite', re: new RegExp(`\\[\\s*[${DIGIT}]+(?:\\s*[-–,،]\\s*[${DIGIT}]+)*\\s*\\]`, 'u') },
  // superscript numbers ¹²,³
  { kind: 'cite', re: new RegExp(`[${SUP}]+(?:[,–-][${SUP}]+)*`, 'u') },
  // numbers, with what is glued to them: 12.5%, 95%, 1.2–3.4, n=40, p<0.05, COVID-19, IL-6, 3×, 2/3
  { kind: 'number', re: new RegExp(`(?:[<>≤≥=±]\\s*)?(?:\\p{L}+[-‐])?\\p{L}*[${DIGIT}][\\p{L}${DIGIT}.,٫٬/:×-]*(?:\\s?[%٪])?(?:\\s*[-–]\\s*[${DIGIT}][${DIGIT}.,٫٬]*(?:\\s?[%٪])?)?`, 'u') },
];

const MARK = (n) => `⟦${n}⟧`;
// The AI may write a stand-in back as [[3]], ⟦ 3 ⟧ or 【3】; all count as the same.
const BACK = /(?:⟦|\[\[|【)\s*(\d{1,3})\s*(?:⟧|\]\]|】)/g;

/** The text with citations and numbers swapped for stand-ins: { masked, tokens:[{ id, kind, text }] }. */
export function protect(text) {
  const tokens = [];
  let rest = String(text || '');
  let masked = '';
  while (rest) {
    let best = null;
    for (const p of PATTERNS) {
      const m = p.re.exec(rest);
      if (!m || !m[0]) continue;
      let hit = m[0];
      // A sentence's last full stop or comma is not part of the number.
      if (p.kind === 'number') hit = hit.replace(/[.,،٫٬:/-]+$/, '');
      if (!hit || !/[0-9٠-٩۰-۹⁰-⁹]/.test(hit)) continue;
      if (!best || m.index < best.index || (m.index === best.index && hit.length > best.hit.length)) best = { index: m.index, hit, kind: p.kind };
    }
    if (!best) { masked += rest; break; }
    const id = tokens.length + 1;
    tokens.push({ id, kind: best.kind, text: best.hit });
    masked += rest.slice(0, best.index) + MARK(id);
    rest = rest.slice(best.index + best.hit.length);
  }
  return { masked, tokens };
}

/**
 * Put the originals back into the AI's reply, or say why the reply cannot be
 * used: { ok, text, missing:[token], repeated:[token], unknown:[n], added:[text] }.
 */
export function restore(reply, tokens) {
  const seen = new Map();
  const unknown = [];
  const body = String(reply || '').trim().replace(/^["“«]|["”»]$/g, '').trim();
  const ids = new Set(tokens.map((t) => t.id));
  for (const m of body.matchAll(BACK)) {
    const n = Number(m[1]);
    if (!ids.has(n)) unknown.push(n);
    seen.set(n, (seen.get(n) || 0) + 1);
  }
  const missing = tokens.filter((t) => !seen.get(t.id));
  const repeated = tokens.filter((t) => (seen.get(t.id) || 0) > 1);
  // Anything that looks like a number or a citation outside the stand-ins is new.
  const outside = body.replace(BACK, ' ');
  const added = [];
  for (const p of PATTERNS) {
    const re = new RegExp(p.re.source, 'gu');
    for (const m of outside.matchAll(re)) if (/[0-9٠-٩۰-۹⁰-⁹]/.test(m[0])) added.push(m[0].trim());
  }
  const byId = new Map(tokens.map((t) => [t.id, t.text]));
  const text = body.replace(BACK, (all, n) => (byId.has(Number(n)) ? byId.get(Number(n)) : all));
  const ok = !missing.length && !repeated.length && !unknown.length && !added.length && body.length > 0;
  return { ok, text, missing, repeated, unknown, added: [...new Set(added)] };
}

/** The instruction for the AI. The passage goes in with its stand-ins. */
export function paraphrasePrompt(masked, { arabic = false } = {}) {
  return [
    'Rewrite this passage from a research paper in new words and with a new sentence structure, so that it is written in the author\'s own words and no longer copies its source.',
    'Keep every fact and every claim, with the same strength: do not make a finding sound more certain or less certain.',
    'The marks like ⟦1⟧ stand for citations and numbers. Keep each mark exactly once, unchanged, beside the claim or quantity it belongs to.',
    'Do not add any number, citation, author, name or claim that is not in the passage.',
    arabic ? 'The passage is in Arabic. Write the new version in clear academic Arabic (فصحى).' : 'Write in the same language as the passage.',
    'Reply with the rewritten passage only.',
    '',
    masked,
  ].join('\n');
}

/** How the reply differs from the passage, word by word, and how much of it is new. */
export function compare(before, after) {
  const ops = wordDiff(before, after);
  const count = (op) => ops.filter(([o]) => o === op).reduce((s, [, t]) => s + (t.match(/\S+/g) || []).length, 0);
  const kept = count('=');
  const added = count('+');
  const total = kept + added;
  return { ops, kept, added, removed: count('-'), newShare: total ? Math.round((added / total) * 100) : 0 };
}

/** Why a reply was refused, in plain words. */
export function refusalReason(res, L = (en) => en) {
  const list = (arr) => arr.map((t) => t.text).slice(0, 4).join(', ');
  if (res.missing.length) return L(`It dropped ${list(res.missing)}.`, `أسقط ${list(res.missing)}.`);
  if (res.repeated.length) return L(`It repeated ${list(res.repeated)}.`, `كرّر ${list(res.repeated)}.`);
  if (res.added.length) return L(`It added ${res.added.slice(0, 4).join(', ')}, which is not in your text.`, `أضاف ${res.added.slice(0, 4).join('، ')} وهو ليس في نصك.`);
  if (res.unknown.length) return L('It added marks that were not in your text.', 'أضاف علامات ليست في نصك.');
  return L('The reply was empty.', 'جاء الرد فارغًا.');
}
