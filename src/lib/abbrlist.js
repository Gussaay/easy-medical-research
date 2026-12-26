// The list of abbreviations, made from the paper itself after its language is polished: every
// abbreviation it uses, with what it stands for. The meaning is the paper's own where it writes it
// out, else the usual medical one (marked so the author looks at it), else left for the author.
// Pure functions, tested.
import { allIds, headingName, outline } from './outline.js';
import { editPara, insertAfter } from './tracked.js';
import { isTableRow, makeRow, rowCells } from './tables.js';
import { KNOWN, PLAIN_WORDS } from './paperBrief.js';
import { termOf } from './termof.js';

const cur = (p) => p.t ?? p.o;
const LIST = /^(?:list of\s+)?(?:abbreviations|acronyms)\b|^(?:قائمة\s+)?(?:ال)?(?:اختصارات|مختصرات)/i;
const UNITS = new Set(['KG', 'CM', 'MM', 'ML', 'MG', 'DL', 'GM', 'M2', 'KM', 'ID', 'NO', 'OK', 'DOI', 'PMID', 'PMCID', 'ISBN', 'ISSN', 'URL', 'PDF', 'MSC', 'MD', 'PHD', 'MBBS', 'USA', 'UK', 'AND', 'VS']);
const ROMAN = /^(?=[IVXLC]+$)(?:X{0,3})(?:IX|IV|V?I{0,3})$/;

/** The part of the document that already lists them: { key, ids, rows: Map(abbr -> meaning) } or null. */
export function listInDoc(doc) {
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  const walk = (nodes) => { for (const n of nodes) { if (LIST.test(headingName(n.title || ''))) return n; const x = walk(n.children); if (x) return x; } return null; };
  const node = walk(outline(doc));
  if (!node) return null;
  const ids = allIds(node).filter((id) => id !== node.key);
  const rows = new Map();
  for (const id of ids) {
    const t = cur(byId.get(id)).trim();
    if (isTableRow(t)) { const [a, b] = rowCells(t); if (/^[A-Z][A-Za-z0-9/-]{1,11}$/.test(a || '') && b && !/^meaning$/i.test(b)) rows.set(a, b); continue; }
    const m = t.match(/^([A-Z][A-Za-z0-9/-]{1,11})\s*(?:[:=–-]|\s)\s*(\p{L}.{2,})$/u);
    if (m && /[A-Z].*[A-Z0-9]/.test(m[1])) rows.set(m[1], m[2].trim());
  }
  return { key: node.key, ids, rows };
}

/** Every abbreviation the paper uses: [{ abbr, term, from, n }], in alphabetical order. from: 'list' | 'paper' | 'usual' | ''. */
export function abbreviationsOf(doc) {
  if (!doc) return [];
  const have = listInDoc(doc);
  const skip = new Set(have ? [have.key, ...have.ids] : []);
  for (const n of outline(doc)) if (n.kind === 'references' || n.kind === 'cover' || n.kind === 'contents' || n.kind === 'appendix') allIds(n).forEach((id) => skip.add(id));
  const text = doc.paras.filter((p) => !skip.has(p.id)).map(cur).filter((t) => {
    const letters = t.replace(/[^A-Za-z]/g, '');
    return !(letters.length > 6 && letters === letters.toUpperCase()); // a heading in capitals holds no abbreviations
  }).join('\n');
  const n = new Map();
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Z][A-Z0-9]{1,6}(?:-\d)?)s?(?![A-Za-z0-9])/g)) n.set(m[1], (n.get(m[1]) || 0) + 1);
  const out = [];
  for (const [abbr, count] of n) {
    if (UNITS.has(abbr) || PLAIN_WORDS.has(abbr) || ROMAN.test(abbr) || /^[A-Z]\d+$/.test(abbr)) continue;
    if (abbr.length > 3 && new RegExp(`\\b${abbr.toLowerCase()}\\b`).test(text)) continue; // a word in capitals
    const listed = have?.rows.get(abbr);
    const found = listed ? { term: listed, from: 'list' } : termOf(text, abbr);
    const written = new RegExp(`\\(${abbr}s?\\)|\\b${abbr}\\s*\\([a-z]`).test(text);
    // One use with no meaning beside it is as likely a name or a code as an abbreviation.
    if (count < 2 && !written && !listed) continue;
    if (!found && KNOWN.has(abbr) && !USUAL_STATS[abbr]) continue;
    const t = found || (USUAL_STATS[abbr] ? { term: USUAL_STATS[abbr], from: 'usual' } : null);
    out.push({ abbr, term: t ? capital(t.term) : '', from: t?.from || '', n: count });
  }
  for (const [abbr, term] of have?.rows || []) if (!out.some((x) => x.abbr === abbr)) out.push({ abbr, term, from: 'list', n: 0 });
  return out.sort((a, b) => a.abbr.localeCompare(b.abbr, 'en'));
}
const USUAL_STATS = { SD: 'standard deviation', CI: 'confidence interval', OR: 'odds ratio', RR: 'relative risk', HR: 'hazard ratio', IQR: 'interquartile range', SPSS: 'Statistical Package for the Social Sciences', AOR: 'adjusted odds ratio', WHO: 'World Health Organization', UNICEF: "United Nations Children's Fund", HIV: 'human immunodeficiency virus', AIDS: 'acquired immunodeficiency syndrome', BMI: 'body mass index', DNA: 'deoxyribonucleic acid', RNA: 'ribonucleic acid', ICU: 'intensive care unit', NICU: 'neonatal intensive care unit', PICU: 'paediatric intensive care unit', ANOVA: 'analysis of variance' };
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

/** Whether the paper needs a list made or brought up to date: at least three abbreviations, and one of them not in its list. */
export function listNeeded(doc, rows = abbreviationsOf(doc)) {
  const have = listInDoc(doc)?.rows || new Map();
  const used = rows.filter((r) => r.n > 0);
  const missing = used.filter((r) => !have.has(r.abbr));
  return used.length >= 3 && missing.length > 0 ? { missing: missing.length, all: used.length, fresh: !have.size } : null;
}

/** The list put into the document before its first chapter, or in place of the one it has, as tracked changes. */
export function putList(doc, rows, meta = {}) {
  const lines = [makeRow(['Abbreviation', 'Meaning']), ...rows.filter((r) => r.abbr.trim() && r.term.trim()).map((r) => makeRow([r.abbr.trim(), r.term.trim()]))];
  if (lines.length < 2) return { doc, id: null, n: 0 };
  const why = meta.why || 'List of abbreviations';
  const by = meta.by || 'Easy Medical Research';
  const have = listInDoc(doc);
  let d = doc;
  let after;
  let id;
  if (have) {
    const at = new Map(d.paras.map((p) => [p.id, cur(p)]));
    have.ids.forEach((x) => { if (at.get(x)) d = editPara(d, x, '', { by, why }); });
    // Lines that were only a suggestion before go without a trace.
    d = { ...d, paras: d.paras.filter((p) => !(have.ids.includes(p.id) && p.o === '')) };
    after = have.key; id = have.key;
  } else {
    const tree = outline(d);
    const first = tree.findIndex((n) => !['cover', 'front', 'contents', 'abstract'].includes(n.kind) && !n.arabic && n.key !== 'start');
    const before = first > 0 ? allIds(tree[first - 1]) : [];
    const h = insertAfter(d, before[before.length - 1] || null, 'List of abbreviations', { by, why });
    d = h.doc; after = h.id; id = h.id;
    if (first === 0) { const p = d.paras[d.paras.length - 1]; d = { ...d, paras: [p, ...d.paras.slice(0, -1)] }; }
  }
  for (const l of lines) { const r = insertAfter(d, after, l, { by, why }); d = r.doc; after = r.id; }
  return { doc: d, id, n: lines.length - 1 };
}
