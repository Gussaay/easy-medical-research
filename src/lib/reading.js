// Reading papers with AI, kept honest: an extraction table built from a
// research question, a summary with suggested questions for each paper, a
// side-by-side comparison, and answers about uploaded PDFs that name the
// paper and the page. Every value the AI gives must come with the exact
// words it took them from; the app looks for those words in the paper and
// marks each value as found on page N, or as not found. Pure: no AI calls
// and no storage here, so all of it can be tested on its own.

/** The columns a person can pick for an extraction table. */
export const COLUMNS = [
  { id: 'design', en: 'Study design', ar: 'تصميم الدراسة', hint: 'study type, setting' },
  { id: 'region', en: 'Country / setting', ar: 'البلد أو المكان', hint: 'country, region, hospital or community' },
  { id: 'participants', en: 'Participants (number, age)', ar: 'المشاركون (العدد والعمر)', hint: 'how many, and their age range or mean age' },
  { id: 'intervention', en: 'Intervention / exposure', ar: 'التدخل أو التعرض', hint: 'what was given or studied, dose if stated' },
  { id: 'comparator', en: 'Comparison', ar: 'المقارنة', hint: 'control group or comparison' },
  { id: 'outcomes', en: 'Outcomes and results', ar: 'النتائج المقاسة وما وُجد', hint: 'outcomes measured and the results, with numbers as given' },
  { id: 'duration', en: 'Duration / follow-up', ar: 'المدة أو المتابعة', hint: 'how long the intervention or follow-up lasted' },
  { id: 'limitations', en: 'Limitations', ar: 'حدود الدراسة', hint: 'limitations the authors state' },
  { id: 'effect', en: 'Effect size (95% CI)', ar: 'حجم الأثر (فاصل الثقة 95%)', hint: 'the main effect exactly as reported: odds ratio, risk ratio, hazard ratio, mean difference or SMD, with its 95% CI and p value' },
  { id: 'groups', en: 'Numbers in each group', ar: 'الأعداد في كل مجموعة', hint: 'n and events (or mean and SD) in each group, as reported, intervention group first' },
  { id: 'summary', en: 'Abstract in one line', ar: 'الملخص في سطر', hint: 'one plain sentence: what they did and found' },
];
export const DEFAULT_COLUMNS = ['participants', 'intervention', 'outcomes', 'duration', 'limitations', 'region', 'summary'];

/** A column picked from the list, or one the person typed. */
export function columnOf(idOrLabel) {
  const known = COLUMNS.find((c) => c.id === idOrLabel);
  if (known) return { id: known.id, en: known.en, ar: known.ar, hint: known.hint };
  const label = String(idOrLabel || '').trim().slice(0, 60);
  const id = `c_${label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'custom'}`;
  return { id, en: label, ar: label, hint: label, custom: true };
}

// ---------- the text of a paper, by page ----------

/**
 * A paper's text as a list of pages. A library record's "pages" is its journal
 * page range ("112-120"), not pages of text, so it is never treated as a list:
 * that mistake made the extraction table throw "r.pages.join is not a function"
 * as soon as a research question was typed (round 21, build 1.0.90).
 */
export function asPages(pages) {
  if (Array.isArray(pages)) return pages;
  if (pages === null || pages === undefined || pages === '') return [];
  return [String(pages)];
}

/** Splits text that carries "--- Page N ---" markers into pages (page 1 first). */
export function pagesOf(text = '') {
  const parts = String(text).split(/\n?--- Page (\d+) ---\n?/);
  if (parts.length < 3) return [String(text)];
  const pages = [];
  for (let i = 1; i < parts.length; i += 2) pages[Number(parts[i]) - 1] = parts[i + 1] || '';
  return Array.from(pages, (p) => p || '');
}

/** The text a model reads, with page markers when the paper has pages. */
export function withMarkers(pages = []) {
  const list = asPages(pages);
  if (list.length <= 1) return list[0] || '';
  return list.map((p, i) => `--- Page ${i + 1} ---\n${p}`).join('\n');
}

/**
 * One paper as the reader sees it, from the library or an uploaded PDF.
 * { key, label, cite, title, year, pages, kind: 'pdf' | 'full' | 'abstract' | 'none' }
 */
export function sourceOf(item, { fullText = '' } = {}) {
  // Only a list of pages is a PDF read here; a library record's page range is not.
  const pages = Array.isArray(item?.pages) ? item.pages : [];
  if (pages.length) {
    const name = String(item.name || 'PDF').replace(/\.pdf$/i, '');
    return { key: `doc:${item.id}`, label: name, cite: name, title: item.title || name, year: item.year || '', pages, kind: 'pdf' };
  }
  const first = item?.authors?.[0]?.family || item?.authors?.[0]?.name || '';
  const cite = [first ? `${first}${(item.authors || []).length > 1 ? ' et al.' : ''}` : '', item?.year].filter(Boolean).join(', ') || String(item?.title || 'Paper').slice(0, 40);
  const abstract = String(item?.abstract || '').trim();
  const text = [abstract, fullText].filter(Boolean).join('\n\n');
  return {
    key: `lib:${item?.id}`, label: cite, cite, title: item?.title || '', year: item?.year || '', doi: item?.doi || '',
    pages: [text], kind: fullText ? 'full' : abstract ? 'abstract' : 'none',
  };
}

// ---------- finding the words the AI quoted ----------

const norm = (t) => String(t || '')
  .replace(/-\s*\n\s*/g, '')
  .replace(/[‐-―−]/g, '-')
  .replace(/[‘’“”"'`]/g, '')
  .toLowerCase();
const words = (t) => norm(t).split(/[^\p{L}\p{N}.%]+/u).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);

/** Longest run of the quote's words found in order in the text, as a share of the quote. */
function runShare(quoteWords, textWords) {
  if (!quoteWords.length) return 0;
  let best = 0;
  const firstAt = new Map();
  textWords.forEach((w, i) => { if (!firstAt.has(w)) firstAt.set(w, []); firstAt.get(w).push(i); });
  for (let q = 0; q < quoteWords.length && best < quoteWords.length - q; q += 1) {
    for (const start of firstAt.get(quoteWords[q]) || []) {
      let n = 0;
      while (q + n < quoteWords.length && textWords[start + n] === quoteWords[q + n]) n += 1;
      if (n > best) best = n;
    }
  }
  return best / quoteWords.length;
}

/**
 * Looks for a quote in a paper's pages. Returns { found, page, exact } where page
 * counts from 1 (null when the paper has no pages). A quote counts as found when
 * at least 80% of its words appear in one unbroken run on one page.
 */
export function findQuote(quote, pages = [], hintPage = null) {
  const list = asPages(pages);
  const qw = words(quote);
  if (qw.length < 2) return { found: false, page: null, exact: false };
  const order = list.map((_, i) => i);
  if (hintPage && list[hintPage - 1] != null) order.sort((a, b) => (a === hintPage - 1 ? -1 : b === hintPage - 1 ? 1 : a - b));
  const flat = norm(quote).replace(/\s+/g, ' ').trim();
  let best = { share: 0, i: -1 };
  for (const i of order) {
    const text = list[i] || '';
    if (norm(text).replace(/\s+/g, ' ').includes(flat)) return { found: true, page: list.length > 1 ? i + 1 : null, exact: true };
    const share = runShare(qw, words(text));
    if (share > best.share) best = { share, i };
  }
  if (best.share >= 0.8) return { found: true, page: list.length > 1 ? best.i + 1 : null, exact: false };
  return { found: false, page: null, exact: false };
}

const NOT_STATED = /^(not stated|not reported|n\/?a|none stated|unclear|غير مذكور|لم يُذكر|لم يذكر)\.?$/i;
export const isNotStated = (v) => !String(v || '').trim() || NOT_STATED.test(String(v).trim());

/** Checks one cell: { value, quote, page, check: 'found' | 'moved' | 'not-found' | 'not-stated' }. */
export function checkCell(cell, pages) {
  const value = String(cell?.v ?? cell?.value ?? '').trim();
  const quote = String(cell?.q ?? cell?.quote ?? '').trim();
  const said = Number(cell?.p ?? cell?.page) || null;
  if (isNotStated(value)) return { value: value || 'not stated', quote: '', page: null, check: 'not-stated' };
  if (!quote) return { value, quote: '', page: null, check: 'not-found' };
  const hit = findQuote(quote, pages, said);
  if (!hit.found) return { value, quote, page: said, check: 'not-found' };
  return { value, quote, page: hit.page, check: said && hit.page && said !== hit.page ? 'moved' : 'found' };
}

// ---------- prompts ----------

const sourceBlock = (s, i, limit) => `--- P${i + 1} · ${s.cite} · ${s.title}${s.kind === 'pdf' ? ` · ${s.pages.length} pages` : s.kind === 'full' ? ' · abstract and free full text' : ' · abstract only'} ---\n${withMarkers(s.pages).slice(0, limit)}`;

/** Ranks papers by how well their title and text match the research question. */
export function rankForQuestion(question, sources) {
  const q = [...new Set(words(question).filter((w) => w.length > 3))];
  if (!q.length) return sources.map((s) => ({ source: s, score: 0 }));
  return sources
    .map((s) => {
      const title = new Set(words(s.title));
      const text = new Set(words(asPages(s.pages).join(' ').slice(0, 20000)));
      const score = q.reduce((n, w) => n + (title.has(w) ? 3 : 0) + (text.has(w) ? 1 : 0), 0);
      return { source: s, score };
    })
    .sort((a, b) => b.score - a.score);
}

export function extractPrompt({ question, columns, sources, language = 'English', limit = 12000 }) {
  const cols = columns.map((c) => `"${c.id}": ${c.en}${c.hint && c.hint !== c.en ? ` (${c.hint})` : ''}`).join('\n');
  return `You are filling a data-extraction table for a systematic reading of papers.
Research question: ${question}

Read ONLY the papers below. Never use outside knowledge and never invent a number.
For every paper and every column give:
- "v": the value, short (under 25 words), numbers exactly as written, in ${language}. Write "not stated" when the paper does not say.
- "q": the exact words copied from the paper that support the value (under 30 words, copied character for character, in the paper's own language). Empty when not stated.
- "p": the page number from the "--- Page N ---" markers when the paper has them, else null.
Also give "rel": "yes", "partly" or "no" for whether the paper answers the research question, with "why" in under 15 words.

Columns:
${cols}

Reply with JSON only, exactly this shape:
{"papers":[{"n":1,"rel":"yes","why":"...","cells":{"${columns[0]?.id || 'col'}":{"v":"...","q":"...","p":null}}}]}

${sources.map((s, i) => sourceBlock(s, i, limit)).join('\n\n')}`;
}

/** Turns the model's reply for one batch into table rows, each cell checked against its paper. */
export function rowsFromReply(reply, sources, columns) {
  const list = Array.isArray(reply?.papers) ? reply.papers : [];
  return sources.map((s, i) => {
    const got = list.find((p) => Number(p?.n) === i + 1) || list[i] || {};
    const cells = {};
    for (const c of columns) cells[c.id] = checkCell(got?.cells?.[c.id] || {}, s.pages);
    const rel = ['yes', 'partly', 'no'].includes(String(got.rel).toLowerCase()) ? String(got.rel).toLowerCase() : 'partly';
    return { key: s.key, cite: s.cite, title: s.title, year: s.year, doi: s.doi || '', kind: s.kind, rel, why: String(got.why || '').slice(0, 160), cells, read: Boolean(got.cells) };
  });
}

export function summaryPrompt(source, language = 'English', limit = 30000) {
  return `Summarise this paper for a busy paediatric clinician-researcher, using ONLY its text. Never invent a number or finding. Write in ${language}.

Give each part as a short value, with the exact words copied from the paper that support it and the page from the "--- Page N ---" markers when there are any:
"aim" (the question they asked), "design" (study type and setting), "participants" (who, how many, age), "findings" (the results that matter, numbers as given), "limitations", "bottom" (what it means in practice, one sentence).
Then 4 to 6 "questions" a reader would want to ask this paper next, each under 15 words, in ${language}, answerable from the paper.

Reply with JSON only:
{"aim":{"v":"...","q":"...","p":null},"design":{...},"participants":{...},"findings":{...},"limitations":{...},"bottom":{"v":"..."},"questions":["..."]}

${sourceBlock(source, 0, limit)}`;
}

export const SUMMARY_PARTS = [
  { id: 'aim', en: 'Question', ar: 'السؤال' },
  { id: 'design', en: 'Design', ar: 'التصميم' },
  { id: 'participants', en: 'Participants', ar: 'المشاركون' },
  { id: 'findings', en: 'Key findings', ar: 'أهم النتائج' },
  { id: 'limitations', en: 'Limitations', ar: 'الحدود' },
  { id: 'bottom', en: 'Bottom line', ar: 'الخلاصة' },
];

export function summaryFromReply(reply, source) {
  if (!reply || typeof reply !== 'object') return null;
  const parts = {};
  for (const { id } of SUMMARY_PARTS) {
    parts[id] = id === 'bottom'
      ? { value: String(reply.bottom?.v ?? reply.bottom ?? '').trim(), quote: '', page: null, check: 'opinion' }
      : checkCell(reply[id] || {}, source.pages);
  }
  const questions = (Array.isArray(reply.questions) ? reply.questions : []).map((q) => String(q).trim()).filter(Boolean).slice(0, 6);
  return { parts, questions };
}

export function comparePrompt({ sources, aspects, language = 'English', limit = 9000 }) {
  return `Compare these papers side by side, using ONLY their text. Never invent a number or finding. Write in ${language}.

For each aspect and each paper give "v" (under 25 words, numbers as given, or "not stated"), "q" (the exact supporting words copied from that paper, under 30 words) and "p" (page from the "--- Page N ---" markers, else null).
Then "agree" (where they agree, under 40 words), "differ" (where they differ and the likely reason: population, design, dose, setting; under 50 words) and "stronger" (which paper's evidence is stronger for practice and why, under 30 words).

Aspects:
${aspects.map((a) => `"${a.id}": ${a.en}${a.hint && a.hint !== a.en ? ` (${a.hint})` : ''}`).join('\n')}

Reply with JSON only:
{"aspects":{"${aspects[0]?.id || 'aspect'}":[{"n":1,"v":"...","q":"...","p":null}]},"agree":"...","differ":"...","stronger":"..."}

${sources.map((s, i) => sourceBlock(s, i, limit)).join('\n\n')}`;
}

export function compareFromReply(reply, sources, aspects) {
  if (!reply || typeof reply !== 'object') return null;
  const rows = aspects.map((a) => {
    const list = Array.isArray(reply.aspects?.[a.id]) ? reply.aspects[a.id] : [];
    return {
      id: a.id, en: a.en, ar: a.ar,
      cells: sources.map((s, i) => ({ key: s.key, cite: s.cite, ...checkCell(list.find((x) => Number(x?.n) === i + 1) || list[i] || {}, s.pages) })),
    };
  });
  const t = (x) => String(x || '').trim().slice(0, 600);
  return { rows, agree: t(reply.agree), differ: t(reply.differ), stronger: t(reply.stronger) };
}

/** A question about uploaded papers (or library papers): every sentence cites the paper and the page. */
export function citedPrompt({ question, sources, language = 'English', limit = 40000 }) {
  const each = Math.max(4000, Math.floor(limit / Math.max(1, sources.length)));
  return `Answer the question using ONLY the papers below. Never use outside knowledge and never invent a number.
Question: ${question}

Write the answer in ${language}, as 2 to 6 short statements. Each statement must cite where it comes from:
"n" (the paper number P1, P2 … as a number), "p" (the page from the "--- Page N ---" markers, else null) and "q" (the exact words copied from that page that support it, under 30 words, in the paper's own language).
A statement may have up to 3 such sources. If the papers do not answer the question, set "notFound" to what is missing and give no statements.

Reply with JSON only:
{"parts":[{"t":"<your first answer sentence, written out in full>","src":[{"n":1,"p":4,"q":"<words copied from page 4 of P1>"}]}],"notFound":""}
The "t" field holds the full sentence of your answer itself, never the word "statement" or a placeholder.

${sources.map((s, i) => sourceBlock(s, i, each)).join('\n\n')}`;
}

/** True for a statement the model copied from the reply template instead of writing. */
export function isPlaceholderText(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[.:…]+$/g, '').trim();
  if (!t) return true;
  if (/^<.*>$/.test(t)) return true;
  return ['statement', 'a statement', 'the statement', 'answer', 'exact words', '...', 'text', 'sentence',
    'your first answer sentence, written out in full'].includes(t);
}

/** Checks every source of every statement. A statement with no source found is marked as unsupported. */
export function citedFromReply(reply, sources) {
  if (!reply || typeof reply !== 'object') return null;
  const parts = (Array.isArray(reply.parts) ? reply.parts : []).map((part) => {
    const cites = (Array.isArray(part?.src) ? part.src : []).slice(0, 3).map((c) => {
      const s = sources[Number(c?.n) - 1];
      if (!s) return null;
      const checked = checkCell({ v: 'x', q: c.q, p: c.p }, s.pages);
      return { key: s.key, cite: s.cite, kind: s.kind, page: checked.page, quote: checked.quote, check: checked.check };
    }).filter(Boolean);
    return { text: String(part?.t || '').trim(), cites, supported: cites.some((c) => c.check === 'found' || c.check === 'moved') };
  });
  const placeholders = parts.filter((p) => p.text && isPlaceholderText(p.text)).length;
  return { parts: parts.filter((p) => p.text && !isPlaceholderText(p.text)), notFound: String(reply.notFound || '').trim(), placeholders };
}

// ---------- download ----------

const cellText = (c) => String(c?.value ?? '');
const whereText = (c, row) => (c?.check === 'not-stated' ? '' : c?.check === 'not-found' ? 'quote not found in the paper'
  : row.kind === 'pdf' ? (c?.page ? `page ${c.page}` : 'in the PDF') : row.kind === 'full' ? 'free full text' : 'abstract');

/** The table as rows of plain values: one header row, then one row per paper. */
export function tableRows(table, { arabic = false, withQuotes = true } = {}) {
  const cols = table.columns || [];
  const head = [arabic ? 'الورقة' : 'Paper', arabic ? 'العنوان' : 'Title', arabic ? 'السنة' : 'Year', 'DOI', arabic ? 'تجيب عن السؤال' : 'Answers the question'];
  for (const c of cols) {
    head.push(arabic ? c.ar : c.en);
    if (withQuotes) head.push(`${arabic ? c.ar : c.en} — ${arabic ? 'النص من الورقة' : 'words in the paper'}`);
  }
  const rows = [head];
  for (const r of table.rows || []) {
    const line = [r.cite, r.title, r.year || '', r.doi || '', r.rel];
    for (const c of cols) {
      const cell = r.cells?.[c.id];
      line.push(cellText(cell));
      if (withQuotes) line.push(cell?.quote ? `"${cell.quote}" (${whereText(cell, r)})` : whereText(cell, r));
    }
    rows.push(line);
  }
  return rows;
}

/** CSV with a byte-order mark so Excel opens Arabic text correctly. */
export function toCsv(rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${rows.map((r) => r.map(esc).join(',')).join('\r\n')}`;
}

/** A short, safe file name from a question. */
export function fileNameFor(question, ext) {
  const base = String(question || 'extraction').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'extraction';
  return `${base}.${ext}`;
}

// ---------- meta-analysis export ----------

const MEASURES = [
  ['OR', /\b(?:a?OR|odds ratio)\b/i],
  ['RR', /\b(?:a?RR|risk ratio|relative risk)\b/i],
  ['HR', /\b(?:a?HR|hazard ratio)\b/i],
  ['SMD', /\b(?:SMD|standardi[sz]ed mean difference|hedges'? ?g|cohen'?s d)\b/i],
  ['MD', /\b(?:MD|WMD|mean difference)\b/i],
  ['RD', /\b(?:RD|risk difference)\b/i],
];
const NUM = '(-?\\d+(?:\\.\\d+)?)';

/**
 * Reads an effect size from the words of a cell: the measure, the estimate,
 * its 95% CI and p. Only numbers written in the cell are taken; nothing is
 * worked out. Returns null when no estimate with a CI is written there.
 */
export function parseEffect(text) {
  const t = String(text || '').replace(/[–—−]/g, '-').replace(/٫/g, '.').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const ci = t.match(new RegExp(`(?:95\\s*%\\s*(?:CI|confidence interval)?|\\bCI\\b)[^\\d-]{0,8}${NUM}\\s*(?:to|,|-)\\s*${NUM}`, 'i'))
    || t.match(new RegExp(`[(\\[]\\s*${NUM}\\s*(?:to|,|-)\\s*${NUM}\\s*[)\\]]`));
  if (!ci) return null;
  const before = [...t.slice(Math.max(0, ci.index - 30), ci.index).matchAll(new RegExp(NUM, 'g'))].pop();
  if (!before) return null;
  const [est, lo, hi] = [before[1], ci[1], ci[2]].map(Number);
  if (!(lo <= est && est <= hi)) return null;
  const measure = (MEASURES.find(([, re]) => re.test(t)) || [''])[0];
  const p = t.match(/\bp\s*([<=>≤])\s*(0?\.\d+)/i);
  return { measure, est, lo, hi, p: p ? `${p[1] === '=' ? '' : p[1]}${p[2]}` : '' };
}

/** Events and totals per group when the cell writes them as events/total ("12/60 vs 20/58"), else n per group ("n = 60"). */
export function parseGroups(text) {
  const t = String(text || '');
  const fr = [...t.matchAll(/(\d+)\s*\/\s*(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]).filter(([e, n]) => e <= n);
  if (fr.length >= 2) return { e1: fr[0][0], n1: fr[0][1], e2: fr[1][0], n2: fr[1][1] };
  const ns = [...t.matchAll(/\bn\s*=\s*(\d+)/gi)].map((m) => Number(m[1]));
  if (ns.length >= 2) return { e1: '', n1: ns[0], e2: '', n2: ns[1] };
  return null;
}

const totalN = (text) => {
  const m = String(text || '').match(/\b[nN]\s*=\s*(\d[\d,]*)|(\d[\d,]*)\s+(?:participants|patients|children|infants|neonates|newborns|women|mothers|subjects|cases|people|adults|students)/);
  return m ? Number((m[1] || m[2]).replace(/,/g, '')) : '';
};
const round = (x) => Math.round(x * 10000) / 10000;

/**
 * Rows for a meta-analysis file (RevMan, metafor, Stata): one per paper, with
 * the numbers taken from its cells and the words and page they came from.
 * For ratio measures it adds the log estimate and its standard error from the
 * CI ((ln upper - ln lower) / 3.92), marked as worked out from the CI.
 */
export function metaRows(table) {
  const head = ['study', 'year', 'doi', 'measure', 'estimate', 'ci_lower', 'ci_upper', 'p', 'yi_log', 'sei_from_ci', 'n_total', 'events_1', 'n_1', 'events_2', 'n_2', 'effect_words', 'effect_where', 'groups_words', 'groups_where'];
  const rows = [head];
  for (const r of table.rows || []) {
    if (r.rel === 'no') continue;
    const eff = r.cells?.effect;
    const grp = r.cells?.groups;
    const e = parseEffect(eff?.value) || {};
    const g = parseGroups(grp?.value) || {};
    const ratio = ['OR', 'RR', 'HR'].includes(e.measure) && e.lo > 0;
    rows.push([
      r.cite, r.year || '', r.doi || '', e.measure || '', e.est ?? '', e.lo ?? '', e.hi ?? '', e.p || '',
      ratio ? round(Math.log(e.est)) : '', ratio ? round((Math.log(e.hi) - Math.log(e.lo)) / 3.92) : '',
      totalN(r.cells?.participants?.value), g.e1 ?? '', g.n1 ?? '', g.e2 ?? '', g.n2 ?? '',
      eff?.quote || '', eff ? whereText(eff, r) : '', grp?.quote || '', grp ? whereText(grp, r) : '',
    ]);
  }
  return rows;
}

/**
 * The extraction table as Markdown for Word: one compact table (paper, year,
 * answers, one column per field), then the words in each paper under it, so
 * every cell can still be checked against its source.
 */
export function tableMarkdown(table, { arabic = false } = {}) {
  const cell = (v) => String(v ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
  const cols = table.columns || [];
  const head = [arabic ? 'الورقة' : 'Paper', arabic ? 'السنة' : 'Year', arabic ? 'تجيب عن السؤال' : 'Answers', ...cols.map((c) => (arabic ? c.ar : c.en))];
  const out = [`# ${cell(table.question || (arabic ? 'جدول الاستخلاص' : 'Extraction table'))}`, '', `| ${head.map(cell).join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
  for (const r of table.rows || []) out.push(`| ${[r.cite, r.year || '', r.rel, ...cols.map((c) => cellText(r.cells?.[c.id]))].map(cell).join(' | ')} |`);
  out.push('', `## ${arabic ? 'النص من كل ورقة' : 'The words in each paper'}`);
  for (const r of table.rows || []) {
    const lines = cols.map((c) => {
      const x = r.cells?.[c.id];
      return x?.quote ? `- ${arabic ? c.ar : c.en}: "${cell(x.quote)}" (${cell(whereText(x, r))})` : null;
    }).filter(Boolean);
    if (lines.length) out.push('', `### ${cell(r.cite)}${r.title ? ` — ${cell(r.title)}` : ''}`, ...lines);
  }
  return out.join('\n');
}
