// Read an uploaded paper or proposal and work out what it already answers.
// Used by the Improve and Publish pathways: the guide's first step is
// "upload your research". Everything here runs on the device; only the
// optional citation check (Crossref) and the optional AI review go online.
// Pure parts are tested in manuscript.test.js.
import { repairArabicText } from './arabicrepair.js';
import { figureMarker, readDocxFigures } from './figures.js';
import { paperCounts } from './wordcount.js';
import { isDottedLine, stripPageMarks } from './papertext.js';
import { readinessScan } from './readiness.js';
import { paperNeeds } from './claimneeds.js';
import { bodyForChecklist } from './fixes.js';
import { lastFew } from './lastfew.js';
import { citationAudit, parseReferenceList } from './verifier.js';
import { makeRow } from './tables.js';
import { decodeEntities } from './writeback/xml.ts';
import { docText, newDoc } from './tracked.js';
import { methodChecks } from './methodcheck.js';


// ---------------------------------------------------------------- reading files

/** Text from a PDF, Word (.docx) or plain-text file. */
/** The paper's text, and its pictures and charts when it is a Word file: { text, figures }. */
export async function readManuscript(file) {
  const name = (file.name || '').toLowerCase();
  if (!name.endsWith('.docx')) return { text: await readManuscriptFile(file), figures: {} };
  const { unzipSync } = await import('fflate');
  let files;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer())); } catch { throw new Error('This file is not a Word document.'); }
  const xml = files['word/document.xml'] ? new TextDecoder().decode(files['word/document.xml']) : '';
  if (!xml) throw new Error('This Word file has no readable text.');
  const refs = [];
  const text = docxXmlToText(xml, refs);
  return { text, figures: refs.length ? readDocxFigures(files, refs) : {} };
}

export async function readManuscriptFile(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return repairArabicText(await readPdf(file));
  if (name.endsWith('.docx')) return docxText(new Uint8Array(await file.arrayBuffer()));
  if (name.endsWith('.doc')) throw new Error('Old .doc files cannot be read. Save it as .docx or PDF and try again.');
  return repairArabicText(await file.text());
}

async function readPdf(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const content = await (await pdf.getPage(n)).getTextContent();
    let line = '';
    const lines = [];
    let lastY = null;
    for (const item of content.items) {
      const y = item.transform?.[5];
      if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
      line += item.str;
      if (item.hasEOL) { lines.push(line); line = ''; }
      lastY = y ?? lastY;
    }
    if (line) lines.push(line);
    pages.push(lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'));
  }
  // Page footers and the dotted lines of the contents pages belong to the printed file,
  // not to the text the author edits.
  return stripPageMarks(pages.join('\n')).split('\n').filter((l) => !isDottedLine(l)).join('\n');
}

/** The text of a .docx file (a zip holding word/document.xml). No library needed. */
export async function docxText(bytes) {
  const xml = await unzipEntry(bytes, 'word/document.xml');
  if (!xml) throw new Error('This Word file has no readable text.');
  return docxXmlToText(xml);
}

/**
 * refs, when given, collects the pictures and charts in order (their rIds);
 * each one becomes a line [[figure:N]] where it stood.
 */
export function docxXmlToText(xml, refs = null) {
  // Walk the body in order. Paragraphs outside tables become lines; a table
  // row becomes one line, "| cell | cell |", so the table is not broken up.
  const out = [];
  let depth = 0;
  let para = '';
  let cell = [];
  let row = [];
  const TOKEN = /<(\/?)w:(tbl|tr|tc|p)\b[^>]*?(\/?)>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<(?:a:blip\b[^>]*?r:embed|c:chart\b[^>]*?r:id|v:imagedata\b[^>]*?r:id)="([^"]+)"/g;
  // Word keeps an older copy of each drawing for old readers; it is the same figure.
  const body = refs ? String(xml).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '') : String(xml);
  for (const m of body.matchAll(TOKEN)) {
    const [whole, close, tag, self, text, rid] = m;
    if (rid !== undefined) {
      if (!refs || depth) continue;
      if (para.trim()) out.push(para.trim());
      para = '';
      refs.push(rid);
      out.push(figureMarker(refs.length));
      continue;
    }
    if (text !== undefined) { para += decodeEntities(text); continue; }
    if (whole.startsWith('<w:tab')) { para += '\t'; continue; }
    if (whole.startsWith('<w:br')) { para += depth ? ' ' : '\n'; continue; }
    if (self) continue;
    if (tag === 'tbl') { depth += close ? -1 : 1; if (depth < 0) depth = 0; continue; }
    if (depth > 1) {
      // A table inside a cell: its text joins the outer cell.
      if (close && (tag === 'p' || tag === 'tc')) { if (para.trim()) cell.push(para.trim()); para = ''; }
      continue;
    }
    if (tag === 'p' && close) {
      if (depth) { if (para.trim()) cell.push(para.trim()); } else if (para.trim()) out.push(para.trim());
      para = '';
    } else if (tag === 'tc' && close) {
      row.push(cell.join(' / '));
      cell = [];
    } else if (tag === 'tr' && !close) {
      row = [];
    } else if (tag === 'tr' && close) {
      if (row.some((c) => c.trim())) out.push(makeRow(row));
      row = [];
    }
  }
  if (para.trim()) out.push(para.trim());
  return out.join('\n');
}

async function unzipEntry(bytes, wanted) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a Word document.');
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const text = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = text.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return text.decode(data);
      if (method !== 8) throw new Error('This Word file uses a compression the app cannot read.');
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

// ---------------------------------------------------------------- sections

const HEADINGS = [
  ['abstract', /^(structured\s+)?abstract$|^summary$/],
  ['keywords', /^key\s*words?$|^الكلمات المفتاحية$|^كلمات مفتاحية$|^الكلمات الدالة$/],
  // A literature review is a chapter of its own in his field, and it was being
  // counted as unnamed body text (owner, 18 Dec 2026). It is a section like any
  // other, so it goes in the section model and not in the matcher.
  ['literature', /^(literature review|review of literature|literature)$|^مراجعه الادبيات$|^الدراسات السابقة$/],
  ['introduction', /^(introduction|background)$|^المقدمه$|^مقدمه$|^تمهيد$|^التمهيد$|^خلفيه$|^الخلفيه$/],
  ['problem', /^(problem statement|statement of the problem|(study |research )problem)$|^مشكله البحث$|^المشكله$/],
  ['rationale', /^((study |research )?(rationale|justification)|significance of (the|this) (study|research)$)/],
  ['objectives', /^((the |main |study |research )*(research questions?|study questions?|hypothes[ie]s)|aims?|objectives?|research objectives|study objectives|aims and objectives)$|^الاهداف$|^اهداف الدراسه$|^اهداف البحث$/],
  ['methods', /^(methods?|materials and methods|methodology|patients and methods|subjects and methods|study design)$|^المنهجيه$|^منهجيه البحث$|^منهج البحث$|^طرق البحث$|^المواد والطرق$|^المواد$|^المنهج$/],
  ['results', /^(results?|findings|results and analysis)$|^النتائج$|^نتائج الدراسه$/],
  ['discussion', /^discussion( and (recommendations?|conclusions?))?$|^المناقشه$/],
  // No `$` here on purpose: it was a prefix match before the Arabic words were added,
  // and a contents line ("5.4 Limitations ......") must keep matching as it did.
  ['limitations', /^(limitations|strengths and limitations)|^حدود الدراسه$|^المحددات$/],
  ['conclusion', /^(conclusions?|recommendations?|conclusion and recommendations?)$|^الخلاصه$|^الخالصه$|^الاستنتاج$|^الاستنتاجات$|^التوصيات$|^الخلاصه والتوصيات$/],
  ['workplan', /^(work ?plan|time ?line|timetable|gantt chart)$/],
  ['budget', /^budget$/],
  ['ethics', /^(ethical considerations?|ethics( approval| statement)?)$/],
  ['acknowledgements', /^acknowledge?ments?$/],
  ['references', /^(references?|bibliography|literature cited|works cited)$|^المراجع$|^المصادر$|^قائمه المراجع$|^المراجع والمصادر$/],
  // Arabic: the singular ملحق ("ملحق 1") is an appendix too, as is الملاحق (review 1.0.55).
  ['appendix', /^(appendix|appendices|annex(es)?|supplementary|questionnaire|data collection (sheet|form|tool)|(?:ال)?ملحق|(?:ال)?ملاحق|(?:ال)?استبيان|استمارة)/],
  // A thesis's contents pages and lists, and the Arabic abstract of an English
  // paper, are parts of their own, so tools that take the abstract do not get
  // contents lines or Arabic with it (owner's test, 2026-12-16).
  ['contents', /^(table of contents|contents|list of (tables|figures|abbreviations|acronyms|appendices|annex(es)?)|abbreviations|acronyms|المحتويات|فهرس المحتويات)$/],
  ['dedication', /^(dedication|declaration|الإهداء|إهداء)$/],
  ['abstractAr', /^(الملخص|المستخلص|ملخص البحث|مستخلص البحث|ملخص الدراسة)$/],
];

// "Chapter (5) Discussion", "5.1 DISCUSSION", "III. Methods" and "2) Results" are headings too.
// A chapter heading often names two things: "Objectives and Methodology",
// "Results and Discussion", "Materials and Methods". The app used to match only
// the exact single word, so a thesis headed "Objectives and Methodology" had no
// Methods section at all and the word count quietly fell back to a stricter
// rule (tester, 18 Dec 2026, his own paper). A combined heading is matched on
// its parts, and the part that names the section last is the section: the noun
// at the end is what the chapter is.
// Arabic headings arrive with and without the hamza, with س or ص, and with ة or
// ه, and the same word is spelled both ways in one document (his own الخلاصة came
// out of the PDF as الخالصة). The vocabulary is written in one form and the
// heading is reduced to it before it is compared, so a variant is the same
// section rather than a heading the app failed to place.
const arabicNorm = (s) => String(s)
  .replace(/[\u064B-\u0652\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه');

// The same words in Arabic as in English, matched the same way: a combined
// heading is matched on its parts, and the part that names the section last is
// the section, so "الأهداف والمنهجية" is Methods for the same reason
// "Objectives and Methodology" is.
function matchHeading(head) {
  const hit = (word) => HEADINGS.find(([, re]) => re.test(word) || re.test(arabicNorm(word)));
  const direct = hit(head);
  if (direct) return direct;
  const parts = String(head).split(/\s*(?:,|&|\band\b|و)\s*/).filter(Boolean);
  if (parts.length < 2) return null;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const found = hit(parts[i]);
    if (found) return found;
  }
  return null;
}

const cleanHeading = (line) => line.toLowerCase()
  .replace(/^chapter\s*\(?\s*[\divx]+\s*\)?\s*[:.\-–]?\s*/, '')
  .replace(/^(\d+(\.\d+)*[.)]?|[ivx]+[.)])\s+/, '')
  .replace(/[:.]$/, '').trim();

const ABSTRACT_PARTS = ['introduction', 'problem', 'objectives', 'methods', 'results', 'conclusion'];

/**
 * Is this heading one of the abstract's own parts? Only when it is not numbered,
 * not used yet in the abstract, comes before the abstract's conclusion, and the
 * first one sits right under the Abstract heading.
 */
export function abstractPart(id, line, seen, bodyLines) {
  if (!ABSTRACT_PARTS.includes(id)) return false;
  if (/^(chapter\b|\d|[ivx]+[.)]\s)/i.test(String(line).trim())) return false;
  if (seen.has(id) || seen.has('conclusion')) return false;
  const body = bodyLines.join(' ').trim();
  if (!seen.size && body) return false;
  return (body.match(/\S+/g) || []).length < 700;
}

/**
 * Split a document into its sections, keyed by a standard name.
 */
/**
 * Heading-shaped lines the app could not place. A document whose heading it has
 * never seen should say so and name it, rather than quietly counting another
 * way: the number is then visible as a guess instead of passing for a fact.
 */
export function unmatchedHeadings(text) {
  const src = String(text || '').replace(/\r/g, '');
  const out = [];
  const firstLine = cleanHeading(src.split('\n').map((l) => l.trim()).find(Boolean) || '');
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line || line.length < 4 || line.length > 70) continue;
    if (/\.{3,}|…/.test(line)) continue; // a contents line, not a heading
    if (/[.,;:]$/.test(line)) continue;
    if (/^[\d\s|/–-]+$/.test(line)) continue;
    // A page number, with or without the "P a g e" a PDF leaves beside it, in
    // Western or Arabic-Indic digits.
    if (/^[\d\u0660-\u0669\s|/–-]+(?:p\s*a\s*g\s*e)?\s*$/i.test(line)) continue;
    // A parenthesised line is a subtitle or a note, not a heading.
    if (/^\(.*\)$/.test(line)) continue;
    if (line.split(/\s+/).length > 6) continue;
    // "Keywords: a; b" is a keywords line with its list on the same line, not
    // a heading the app failed to place.
    if (/^key\s*words?\s*:/i.test(line) || /^الكلمات المفتاحية\s*:/i.test(line)) continue;
    const head = cleanHeading(line);
    if (!head || matchHeading(head)) continue;
    // A bare "Chapter (3)" label is not a heading the app failed on, and the
    // document's own first line is its title.
    if (/^chapter\s*\(?\s*[\divx]+\s*\)?$/.test(head)) continue;
    if (head === firstLine) continue;
    if (!out.includes(line)) out.push(line);
  }
  return out.slice(0, 8);
}

const splitOnce = lastFew((text) => {
  const out = {};
  for (const span of sectionSpans(text)) {
    const body = span.body.trim();
    if (!body && span.id === 'front') continue;
    out[span.id] = out[span.id] ? `${out[span.id]}\n${body}` : body;
  }
  return out;
}, 6, (x) => ({ ...x }));
export function splitSections(text) { return splitOnce(text); }

/**
 * The same sections, with the place each one sits in the document, so a copy
 * can keep the paper word for word and replace only the part it changes.
 * Each span is { id, heading, from, bodyFrom, to, full, body }: `full` is the
 * heading line and everything under it, `body` the same without the heading,
 * both cut from the document as the author wrote it.
 */
const spansOnce = lastFew((text) => {
  const src = String(text || '').replace(/\r/g, '');
  // In a paper written in Arabic, its Arabic abstract is the abstract.
  const ar = (src.match(/[\u0600-\u06FF]/g) || []).length;
  const arabicPaper = ar > (src.match(/[A-Za-z]/g) || []).length;
  const sections = [];
  let current = { id: 'front', heading: '', from: 0, bodyFrom: 0, lines: [] };
  // A structured abstract has its own Background, Methods, Results and
  // Conclusion lines: those stay inside the abstract.
  let inAbstract = null;
  let at = 0;
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    const words = line.split(/\s+/, 7).length; // more than six is all that is asked
    const head = line && words <= 6 ? cleanHeading(line) : '';
    const match = head && matchHeading(head);
    const lineFrom = at;
    at += raw.length + 1;
    if (match && current.id === 'abstract' && inAbstract && abstractPart(match[0], line, inAbstract, current.lines)) {
      inAbstract.add(match[0]);
      current.lines.push(raw);
      continue;
    }
    inAbstract = match && match[0] === 'abstract' ? new Set() : (match ? null : inAbstract);
    // "Abstract: text…" and "Keywords: a, b" sit on one line.
    const inline = !match && line.match(/^(abstract|key\s*words?)\s*[:—-]\s*(.+)$/i);
    if (match) {
      sections.push(current);
      current = { id: match[0] === 'abstractAr' && arabicPaper ? 'abstract' : match[0], heading: line, from: lineFrom, bodyFrom: at, lines: [] };
    } else if (inline) {
      sections.push(current);
      const id = HEADINGS.find(([, re]) => re.test(cleanHeading(inline[1])))[0];
      current = { id, heading: inline[1], from: lineFrom, bodyFrom: lineFrom + raw.lastIndexOf(inline[2]), lines: [inline[2]] };
    } else {
      current.lines.push(raw);
    }
  }
  sections.push(current);
  return sections.map((s, i) => {
    const to = i + 1 < sections.length ? sections[i + 1].from : src.length;
    return { id: s.id, heading: s.heading, from: s.from, bodyFrom: s.bodyFrom, to, full: src.slice(s.from, to), body: src.slice(s.bodyFrom, to) };
  });
}, 6, (list) => list.map((s) => ({ ...s })));
export function sectionSpans(text) { return spansOnce(text); }

import { countWords } from './wordcount.js';

// ---------------------------------------------------------------- what it is

const DESIGNS = [
  { id: 'sr', re: /systematic review|meta-?analysis|prisma/i, en: 'Systematic review or meta-analysis', ar: 'مراجعة منهجية أو تحليل تلوي', guideline: 'PRISMA 2020' },
  { id: 'rct', re: /randomi[sz]ed (controlled )?trial|randomly (assigned|allocated)|\brct\b/i, en: 'Randomised controlled trial', ar: 'تجربة معشاة ذات شواهد', guideline: 'CONSORT 2010' },
  { id: 'case-report', re: /case report|we (report|present|describe) (a|an|the case)/i, en: 'Case report', ar: 'تقرير حالة', guideline: 'CARE' },
  { id: 'qualitative', re: /qualitative|focus group|in-depth interviews?|thematic analysis/i, en: 'Qualitative study', ar: 'دراسة نوعية', guideline: 'COREQ / SRQR' },
  { id: 'diagnostic', re: /sensitivity and specificity|diagnostic accuracy|receiver operating|\broc\b/i, en: 'Diagnostic accuracy study', ar: 'دراسة دقة تشخيصية', guideline: 'STARD 2015' },
  { id: 'cohort', re: /cohort|followed up|prospective(ly)? (study|observational)|retrospective(ly)? (study|review)/i, en: 'Cohort study', ar: 'دراسة أترابية', guideline: 'STROBE' },
  { id: 'case-control', re: /case-?control/i, en: 'Case-control study', ar: 'دراسة حالات وشواهد', guideline: 'STROBE' },
  { id: 'cross-sectional', re: /cross-?sectional|descriptive (study|survey)|survey|prevalence study/i, en: 'Cross-sectional study', ar: 'دراسة مقطعية', guideline: 'STROBE' },
  { id: 'quality', re: /quality improvement|audit cycle|pdsa/i, en: 'Quality improvement or audit', ar: 'تحسين الجودة أو تدقيق', guideline: 'SQUIRE 2.0' },
];

// Names a design outright. Checked zone by zone: title, abstract, methods, then the rest.
const STRONG = {
  sr: /systematic review|meta-?analys[ie]s/gi,
  rct: /randomi[sz]ed (controlled |clinical )?trial|randomly (assigned|allocated)/gi,
  'case-report': /\bcase report\b/gi,
  'case-control': /case-?control (study|design)|unmatched case-?control|matched case-?control/gi,
  cohort: /cohort (study|design)|prospective cohort|retrospective cohort/gi,
  'cross-sectional': /cross-?sectional|prevalence (study|survey)|\bprevalence of\b|descriptive,? (hospital|facility|community)-based|(hospital|facility|community|institution)-based,? descriptive|descriptive study/gi,
  qualitative: /qualitative (study|research|design|approach|methods?|exploratory)|thematic analysis|focus group discussions?|in-depth interviews? (were|was) (conducted|held|carried out)/gi,
  diagnostic: /diagnostic accuracy|sensitivity and specificity of/gi,
  quality: /quality improvement (project|initiative|study)|audit cycle|\bpdsa\b|clinical audit/gi,
};

const pick = (id) => {
  const d = DESIGNS.find((x) => x.id === id);
  return { id: d.id, en: d.en, ar: d.ar, guideline: d.guideline };
};

export function detectDesign(text, zones = null) {
  const parts = (zones || [text]).filter(Boolean);
  for (const zone of parts) {
    let best = null;
    for (const [id, re] of Object.entries(STRONG)) {
      const hits = [...String(zone).matchAll(re)];
      if (!hits.length) continue;
      const score = hits.length * 10 - hits[0].index / 100000;
      if (!best || score > best.score) best = { id, score };
    }
    if (best) return pick(best.id);
  }
  // Nothing named outright: fall back to softer wording, ignoring "qualitative variables/data".
  const all = parts.join('\n').replace(/qualitative (variables?|data)/gi, '');
  const hit = DESIGNS.find((d) => d.re.test(all));
  return hit ? pick(hit.id) : null;
}

const COUNTRIES = ['Sudan', 'South Sudan', 'Egypt', 'Saudi Arabia', 'Ethiopia', 'Kenya', 'Uganda', 'Nigeria', 'Yemen', 'Jordan', 'Iraq', 'Syria', 'Libya', 'Chad', 'Eritrea', 'Somalia', 'Oman', 'Qatar', 'Kuwait', 'United Arab Emirates', 'Morocco', 'Tunisia', 'Algeria', 'Pakistan', 'India', 'Bangladesh', 'Tanzania', 'Ghana', 'United Kingdom', 'United States'];
const CITIES = ['Khartoum', 'Omdurman', 'Port Sudan', 'Wad Madani', 'Kassala', 'Gezira', 'El Obeid', 'Atbara', 'Cairo', 'Alexandria', 'Riyadh', 'Jeddah'];
const PEOPLE = 'children|patients|participants|infants|neonates|newborns|mothers|women|men|adolescents|students|caregivers|cases|subjects|households|respondents|doctors|nurses|families';

// Cover-page lines that are never the title of a thesis or paper.
const NOT_TITLE = /^(the\s+)?(republic of|ministry of|federal ministry|university of|faculty of|college of|school of|department of|institute of|council of|board of|sudan medical specialization board|medical specialization board|academy of|graduate college|postgraduate)|specialization board|thesis|dissertation|submitted|in partial|fulfil|requirements?|degree of|clinical md|\bm\.?d\.?\b.*\b(pediatrics|paediatrics)|doctor of medicine|master of|by:?$|^by\s|supervis|prepared by|presented by|candidate|declaration|dedication|acknowledg|copyright|all rights|table of contents|^contents$|@|https?:|^(dr|prof)\.?\s|^\(?\d{4}\)?$|^(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{4}$|^(original|research) article|^page\s+\d/i;
const TITLE_WORDS = /\b(prevalence|incidence|among|factors?|associated|association|outcomes?|effects?|assessment|knowledge|attitudes?|practices?|determinants|predictors|patterns?|evaluation|characteristics|study|risk|impact|role|frequency|profile|versus|vs\.?|children|infants?|neonates?|patients|women|mothers)\b/gi;

/** The title of the document: the longest heading-like line before the abstract, skipping institution lines. */
export function guessDocTitle(front, name = '') {
  const lines = String(front || '').split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 60);
  const fileWords = new Set(String(name).replace(/\.[a-z0-9]+$/i, '').toLowerCase().match(/[a-z]{4,}/g) || []);
  const cands = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (NOT_TITLE.test(line)) continue;
    if (/\b(council|board|ministry|university|faculty|college|department|institute|academy|hospital)\b/i.test(line) && countWords(line) <= 8 && !(line.match(TITLE_WORDS) || []).length) continue;
    // A title broken over two lines.
    const next = lines[i + 1];
    if (next && !NOT_TITLE.test(next) && !/[.:;]$/.test(line) && countWords(line) + countWords(next) <= 40
      && (/^[a-z(]/.test(next) || /^(in|at|among|of|and|for|with|from|during|attending|admitted)\b/i.test(next) || /\b(of|in|among|and|the|to|for|with|at|on|a|an)$/i.test(line))) line = `${line} ${next}`;
    const w = countWords(line);
    if (w < 4 || w > 40) continue;
    const overlap = fileWords.size ? (line.toLowerCase().match(/[a-z]{4,}/g) || []).filter((x) => fileWords.has(x)).length : 0;
    const score = Math.min(w, 25) + (line.match(TITLE_WORDS) || []).length * 4 + overlap * 3 - i * 0.2 - (/[.]$/.test(line) && w > 25 ? 8 : 0);
    cands.push({ line, score });
  }
  cands.sort((a, b) => b.score - a.score);
  if (cands[0] && cands[0].score >= 10) return cands[0].line.replace(/[.:]$/, '');
  const fromName = String(name).replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').trim();
  if (countWords(fromName) >= 4) return fromName;
  return cands[0]?.line || '';
}

/** Plain facts the paper states: who, where, how many, when. */
export function keyFacts(text, sections = splitSections(text), name = '') {
  const body = [sections.abstract, sections.methods, sections.front, text.slice(0, 20000)].filter(Boolean).join('\n');
  const title = guessDocTitle(sections.front || text.slice(0, 4000), name);
  const n = body.match(new RegExp(`(?:total of |\\bn\\s*=\\s*)?(\\d{1,3}(?:,\\d{3})*|\\d+)\\s+(?:eligible |consecutive |enrolled |hospitalised |hospitalized |under-five |)(${PEOPLE})`, 'i'))
    || body.match(/\bn\s*=\s*(\d{2,6})/i);
  const sample = n ? { count: Number(String(n[1]).replace(/,/g, '')), who: n[2] || '' } : null;
  const places = [...new Set([...CITIES, ...COUNTRIES].filter((p) => new RegExp(`\\b${p}\\b`).test(body)))].slice(0, 3);
  const period = body.match(/(?:from|between)\s+((?:january|february|march|april|may|june|july|august|september|october|november|december)?\s*(?:19|20)\d{2})\s+(?:to|and|until|through)\s+((?:january|february|march|april|may|june|july|august|september|october|november|december)?\s*(?:19|20)\d{2})/i);
  const keywordLine = sections.keywords || (text.match(/key\s*words?\s*[:—-]\s*(.+)/i) || [])[1] || '';
  return {
    title: title.slice(0, 250),
    sample,
    places,
    period: period ? `${period[1].trim()} to ${period[2].trim()}` : '',
    keywords: keywordLine.split(/[;,·]/).map((k) => k.trim()).filter((k) => k && countWords(k) <= 5).slice(0, 8),
  };
}

/** Is this a proposal (no results yet) or a written-up study? */
export function documentKind(text, sections = splitSections(text)) {
  const future = (text.match(/\bwill be\b/gi) || []).length;
  const past = (text.match(/\b(was|were) (found|observed|enrolled|included|recruited)\b/gi) || []).length;
  const proposalWords = /research proposal|study proposal|\bproposal\b|work ?plan|budget|gantt|expected outcomes?/i.test(text);
  if (!sections.results && (proposalWords || future > past + 3)) return 'proposal';
  return 'draft';
}

// ---------------------------------------------------------------- the review

const tool = (to, en, ar) => ({ to, en, ar });
const T = {
  verify: tool('/verify', 'Verify references', 'التحقق من المراجع'),
  literature: tool('/literature', 'Find papers', 'ابحث عن أوراق'),
  evidence: tool('/evidence', 'Claim → source', 'الادعاء ومصدره'),
  appraise: tool('/read?open=appraise', 'Critical appraisal', 'التقييم النقدي'),
  voice: tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية'),
  originality: tool('/studio?tab=originality', 'Originality check', 'فحص الأصالة'),
  checklists: tool('/learn?tab=checklists', 'Checklists', 'قوائم التحقق'),
  manuscript: tool('/publishing?tab=manuscript', 'Submission pack', 'حزمة الإرسال'),
  journals: tool('/publishing?tab=journals', 'Journal finder', 'اختيار المجلة'),
  proposal: tool('/proposal', 'Proposal builder', 'بناء المقترح'),
  analysis: tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي'),
  citation: tool('/citation', 'Citation studio', 'الاستشهاد والمراجع'),
  council: tool('/council', 'Research council', 'مجلس البحث'),
};

const gap = (id, severity, en, ar, to) => ({ id, severity, en, ar, to });

// 6: results text held against the paper's tables; one word count (review 1.0.55).
// 7: gaps read as plain sentences ('There is no abstract.', '1 problem') and the new chapter split, so saved papers are read again once.
// 8: the abstract counted once for every screen, page footers left out of every count (24 Dec 2026).
export const ANALYSIS_VERSION = 8;

const MISSING = { abstract: 'There is no abstract.', registration: 'There is no trial or protocol registration.', keywords: 'No keywords are listed.', funding: 'There is no funding statement.', ethics: 'There is no ethics approval statement.', consent: 'There is no informed consent statement.', conflicts: 'There is no conflicts of interest statement.', contributions: 'Author contributions are not listed.', data: 'There is no data availability statement.', limitations: 'Limitations are not discussed.', acknowledgements: 'There are no acknowledgements.' };

/**
 * The one word count of a paper, everywhere in the app: the words before the
 * reference list, so the references are not counted (review 1.0.55: the card
 * said 9,214 and the editor 11,566).
 */
export function paperWords(text) {
  // The counter itself lives in wordcount.js, so every screen that shows a
  // count shows the same one: the words before the reference list.
  return paperCounts(text).withoutReferences;
}

/**
 * The words of the paper as the app holds it, counted through the same paragraph
 * rebuild the editable copy uses. Two profiles showing the same uploaded text then
 * show the same number, whether or not their editable copy has been made yet
 * (tester, 18 Dec 2026: 9,206 and 9,214 for the same text key). It differs from
 * the raw upload's own count only where a PDF's hyphenated line breaks became one
 * word, which is how the editor reads them.
 */
export function textWords(text, name = '') {
  const t = String(text || '');
  if (!t.trim()) return 0;
  return paperWords(docText(newDoc(t, { lines: /\.docx$/i.test(name) || /\.txt$|\.md$/i.test(name) })));
}

/** Everything the app can tell from the text alone. */
export function analyseManuscript(text, { now = new Date(), name = '' } = {}) {
  const clean = stripPageMarks(String(text || '').replace(/\r/g, ''));
  const sections = splitSections(clean);
  const kind = documentKind(clean, sections);
  const facts = keyFacts(clean, sections, name);
  const design = detectDesign(clean, [facts.title, sections.abstract, sections.methods, sections.front, clean]);
  const words = paperWords(clean);
  // Counted once for the whole app, in wordcount.js.
  const abstractWords = paperCounts(clean).abstract;
  const referenceText = sections.references || '';
  const references = referenceText ? parseReferenceList(referenceText).filter((r) => r.raw.length > 20) : [];
  const body = Object.entries(sections).filter(([id]) => !['references', 'appendix'].includes(id)).map(([, v]) => v).join('\n');
  const audit = references.length ? citationAudit(body, referenceText) : { citationGroups: 0, entries: 0, findings: [] };
  const readiness = readinessScan(clean);
  const claims = paperNeeds(clean).map((x) => x.text);
  const year = now.getFullYear();
  const years = references.map((r) => r.year).filter(Boolean);
  const recent = years.filter((y) => y >= year - 5).length;
  const withDoi = references.filter((r) => r.doi).length;
  const has = (re) => re.test(clean);

  const gaps = [];
  const add = (...g) => gaps.push(gap(...g));
  if (kind === 'proposal') {
    if (!sections.objectives && !has(/\bobjectives?\b/i)) add('objectives', 'high', 'No clear objectives section. State a general objective and two or three specific, measurable ones.', 'لا يوجد قسم واضح للأهداف. اكتب هدفًا عامًا واثنين أو ثلاثة أهداف محددة قابلة للقياس.', T.proposal);
    if (!has(/sample size|power calculation|calculated using/i)) add('sample', 'high', 'The sample size is not justified. Show the formula, the numbers you assumed, and the result.', 'حجم العينة غير مبرر. اذكر المعادلة والأرقام المفترضة والنتيجة.', T.proposal);
    if (!has(/analy[sz]ed using|statistical analysis|spss|stata|\br software\b|chi-?square|t-?test|regression/i)) add('analysis-plan', 'medium', 'There is no data analysis plan. Name the tests you will run for each objective.', 'لا توجد خطة لتحليل البيانات. اذكر الاختبارات التي ستجريها لكل هدف.', T.analysis);
    if (!sections.workplan && !has(/work ?plan|time ?line|gantt/i)) add('workplan', 'low', 'Add a work plan or timeline.', 'أضف خطة عمل أو جدولًا زمنيًا.', T.proposal);
    if (!sections.budget && !has(/\bbudget\b/i)) add('budget', 'low', 'Add a budget, even a short one.', 'أضف ميزانية ولو مختصرة.', T.proposal);
  }
  for (const check of readiness.checks) {
    if (check.pass) continue;
    if (check.id === 'registration' && !['rct', 'sr'].includes(design?.id)) continue;
    if (kind === 'proposal' && ['results', 'discussion', 'limitations', 'contributions', 'data', 'acknowledgements', 'abstract', 'keywords'].includes(check.id)) continue;
    const high = ['abstract', 'ethics', 'methods', 'results', 'references'].includes(check.id);
    const to = { ethics: T.checklists, consent: T.checklists, methods: T.appraise, results: T.analysis, discussion: T.appraise, limitations: T.appraise, references: T.citation, registration: T.checklists }[check.id] || T.manuscript;
    add(`ready-${check.id}`, high ? 'high' : 'medium', `${MISSING[check.id] || `${check.name} is missing.`} ${check.fix}`, `${READINESS_AR[check.id] || check.name}: غير موجود.`, to);
  }
  if (kind === 'draft' && abstractWords > 300) add('abstract-long', 'medium', `The abstract is ${abstractWords} words. Most journals allow up to 300.`, `الملخص ${abstractWords} كلمة. تسمح معظم المجلات بما لا يزيد عن 300.`, T.manuscript);
  if (design && !new RegExp(design.guideline.split(/[ /]/)[0], 'i').test(clean)) add('guideline', 'medium', `This reads as a ${design.en.toLowerCase()}. Follow ${design.guideline} and say so in the methods.`, `تبدو هذه ${design.ar}. اتبع دليل ${design.guideline} واذكر ذلك في المنهجية.`, T.checklists);
  if (!design) add('design', 'medium', 'The study design is not named clearly. Say it in the title or the first line of the methods.', 'نوع الدراسة غير مذكور بوضوح. اذكره في العنوان أو أول سطر في المنهجية.', T.appraise);
  if (kind === 'draft' && !has(/confidence interval|95\s?%\s?ci|\bci\b/i)) add('ci', 'medium', 'No confidence intervals found. Report effect sizes with 95% CIs, not only p values.', 'لا توجد فترات ثقة. اذكر حجم الأثر مع فترة ثقة 95٪، لا قيم p فقط.', T.analysis);
  if (!references.length) add('no-refs', 'high', 'No reference list was found at the end of the document.', 'لم يُعثر على قائمة مراجع في نهاية المستند.', T.citation);
  else {
    if (references.length < (kind === 'proposal' ? 10 : 15)) add('few-refs', 'medium', `Only ${references.length} references. Most reviewers expect more for this kind of paper.`, `${references.length} مراجع فقط. يتوقع معظم المراجعين عددًا أكبر لهذا النوع من الأوراق.`, T.literature);
    if (years.length >= 3 && recent / years.length < 0.3) add('old-refs', 'medium', `Only ${recent} of ${years.length} references are from the last five years. Search for newer evidence.`, `${recent} فقط من ${years.length} مراجع من آخر خمس سنوات. ابحث عن أدلة أحدث.`, T.literature);
    if (audit.findings.length) add('cite-audit', 'medium', `${audit.findings.length} ${audit.findings.length === 1 ? 'problem' : 'problems'} between in-text citations and the reference list, such as numbers cited but not listed.`, `${audit.findings.length === 1 ? 'مشكلة واحدة' : `${audit.findings.length} مشكلات`} بين الاستشهادات في النص وقائمة المراجع، مثل أرقام مستشهد بها وغير موجودة في القائمة.`, T.verify);
  }
  if (claims.length >= 3) add('uncited', 'medium', `${claims.length} sentences make claims with no citation.`, `${claims.length} جمل فيها ادعاءات بلا استشهاد.`, T.evidence);
  for (const m of methodChecks(clean, { sections, design: design?.id || null, kind })) add(m.id, m.severity, m.en, m.ar, T[m.to] || T.appraise);
  add('originality', 'low', 'Check originality against your sources before you submit.', 'افحص الأصالة مقابل مصادرك قبل الإرسال.', T.originality);

  const order = { high: 0, medium: 1, low: 2 };
  gaps.sort((a, b) => order[a.severity] - order[b.severity] || Number(a.id.startsWith('ready-')) - Number(b.id.startsWith('ready-')));

  const passed = readiness.checks.filter((c) => c.pass).length;
  return {
    v: ANALYSIS_VERSION,
    kind,
    design,
    facts,
    words,
    abstractWords,
    sections: Object.keys(sections).filter((s) => s !== 'front'),
    readiness: { score: readiness.score, passed, total: readiness.checks.length },
    references: references.map(({ number, raw, doi, year: y, pages }) => ({ number, raw: raw.slice(0, 600), doi, year: y, pages })),
    referenceStats: { total: references.length, withDoi, recent, dated: years.length, oldest: years.length ? Math.min(...years) : null },
    auditFindings: audit.findings.slice(0, 20).map((f) => f.detail),
    uncited: claims.slice(0, 8),
    gaps,
  };
}

const READINESS_AR = {
  abstract: 'الملخص', keywords: 'الكلمات المفتاحية', ethics: 'بيان الموافقة الأخلاقية', consent: 'بيان الموافقة المستنيرة',
  funding: 'بيان التمويل', conflicts: 'إقرار تضارب المصالح', contributions: 'مساهمات المؤلفين', data: 'بيان إتاحة البيانات',
  registration: 'تسجيل التجربة أو البروتوكول', methods: 'قسم المنهجية', results: 'قسم النتائج', discussion: 'قسم المناقشة',
  limitations: 'حدود الدراسة', references: 'قائمة المراجع', acknowledgements: 'الشكر والتقدير',
};

/** The guide's first answer, worked out from the document. */
export function suggestedStart(pathwayId, analysis, hasData = false) {
  // With the data attached, the route reruns the analysis before the draft is improved.
  if (hasData && pathwayId === 'enhance') return 'both';
  if (hasData && pathwayId === 'publish') return 'data';
  // Enhancing starts at the research stage, so a proposal is checked as a draft too.
  if (pathwayId === 'enhance') return 'draft';
  if (pathwayId === 'publish') {
    const ready = analysis.readiness.score >= 80 && !analysis.gaps.some((g) => g.severity === 'high');
    return ready ? 'ready' : 'choose';
  }
  return null;
}

// ---------------------------------------------------------------- citations out

const ris = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** RIS for Zotero, Mendeley and EndNote. Uses the checked record where there is one. */
export function referencesToRis(refs) {
  return refs.map((r) => {
    const rec = r.record || {};
    const lines = ['TY  - JOUR'];
    lines.push(`TI  - ${ris(rec.title || guessTitle(r.raw))}`);
    for (const a of guessAuthors(r.raw)) lines.push(`AU  - ${a}`);
    if (rec.journal) lines.push(`JO  - ${ris(rec.journal)}`);
    if (rec.year || r.year) lines.push(`PY  - ${rec.year || r.year}`);
    if (rec.volume) lines.push(`VL  - ${rec.volume}`);
    const pages = rec.pages || r.pages;
    if (pages) { const [sp, ep] = String(pages).split(/[-–]/); lines.push(`SP  - ${sp}`); if (ep) lines.push(`EP  - ${ep}`); }
    if (r.doi || rec.doi) lines.push(`DO  - ${r.doi || rec.doi}`);
    lines.push(`N1  - ${ris(r.raw)}`);
    lines.push('ER  - ');
    return lines.join('\n');
  }).join('\n\n');
}

export function referencesToBibtex(refs) {
  return refs.map((r, i) => {
    const rec = r.record || {};
    const authors = guessAuthors(r.raw);
    const key = `${(authors[0] || 'ref').split(',')[0].replace(/[^A-Za-z]/g, '') || 'ref'}${rec.year || r.year || ''}${String.fromCharCode(97 + (i % 26))}`;
    const fields = [
      ['author', authors.join(' and ')],
      ['title', rec.title || guessTitle(r.raw)],
      ['journal', rec.journal],
      ['year', rec.year || r.year],
      ['volume', rec.volume],
      ['pages', String(rec.pages || r.pages || '').replace(/[-–]/, '--')],
      ['doi', r.doi || rec.doi],
      ['note', ris(r.raw).replace(/[{}]/g, '')],
    ].filter(([, v]) => v);
    return `@article{${key},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
  }).join('\n\n');
}

export function referencesToText(refs) {
  return refs.map((r, i) => `${r.number || i + 1}. ${ris(r.raw)}`).join('\n');
}

/** Vancouver-style "Surname AB, Surname CD." → ["Surname, AB", …]; author-year "Surname, A. B.," too. */
export function guessAuthors(raw) {
  const head = String(raw).split(/\.\s|\(\d{4}\)|\b(19|20)\d{2}\b/)[0] || '';
  const vancouver = [...head.matchAll(/([A-Z][A-Za-z'’-]+(?:\s[A-Z][a-z'’-]+)?)\s([A-Z]{1,3})(?=,|\.|$|\set al)/g)].map((m) => `${m[1]}, ${m[2]}`);
  if (vancouver.length) return vancouver.slice(0, 10);
  const apa = [...head.matchAll(/([A-Z][A-Za-z'’-]+),\s((?:[A-Z]\.\s?){1,3})/g)].map((m) => `${m[1]}, ${m[2].replace(/\s/g, '')}`);
  return apa.slice(0, 10);
}

/** The title is usually the sentence after the authors. */
export function guessTitle(raw) {
  const text = String(raw).replace(/\s+/g, ' ');
  const afterYear = text.match(/\((?:19|20)\d{2}[a-z]?\)\.?\s*([^.?!]+[.?!])/);
  if (afterYear) return afterYear[1].trim();
  const parts = text.split(/\.\s+/);
  return (parts.find((p, i) => i > 0 && countWords(p) >= 4) || parts[0] || '').trim();
}

/** A short prompt for the optional AI review, built from the analysis. */
export function aiReviewPrompt(text, analysis, language = 'English') {
  return `You are a senior peer reviewer for a medical journal, helping a doctor improve their ${analysis.kind === 'proposal' ? 'research proposal' : 'manuscript'} before it goes further.
Rule-based checks already found these gaps: ${analysis.gaps.map((g) => g.en).join(' | ')}
Read the document below and reply in ${language}, in plain words, in
three parts under these exact headings (translate the heading words if you reply in Arabic, keep the ##):
## Summary
One paragraph: what the study asks and how (PICO if it fits).
## Main problems and how to fix them
The five most important problems a reviewer would raise, most serious first, as a numbered list. Each item: the problem in bold, then the fix in one or two sentences.
## What is strong
Two to four short bullet points on what should stay.
Do not invent references, numbers or facts that are not in the document.

DOCUMENT:
${String(text).slice(0, 60000)}`;
}

/** Notes on one part of a long document, for AI services that take small requests. */
export function aiReviewPartPrompt(chunk, i, n) {
  return `You are a senior peer reviewer reading part ${i} of ${n} of a medical manuscript or thesis.
Write short notes, at most 180 words, in English:
- What this part says: aims, design, setting, sample, key numbers (copy numbers exactly).
- Problems a reviewer would raise about this part, each in one line.
Do not invent anything that is not in the text.

PART ${i}:
${chunk}`;
}

/** The reviewer's report built from part notes. */
export function aiReviewFromNotes(notes, analysis, language = 'English') {
  return `You are a senior peer reviewer for a medical journal, helping a doctor improve their ${analysis.kind === 'proposal' ? 'research proposal' : 'manuscript'} before it goes further.
Rule-based checks already found these gaps: ${analysis.gaps.map((g) => g.en).join(' | ')}
Below are your own notes from reading the whole document part by part. Reply in ${language}, in plain words, in
three parts under these exact headings (translate the heading words if you reply in Arabic, keep the ##):
## Summary
One paragraph: what the study asks and how (PICO if it fits).
## Main problems and how to fix them
The five most important problems a reviewer would raise, most serious first, as a numbered list. Each item: the problem in bold, then the fix in one or two sentences.
## What is strong
Two to four short bullet points on what should stay.
Do not invent references, numbers or facts that are not in the notes.

NOTES:
${notes}`;
}

/**
 * A reviewer's report split into its parts for display: [{ title, tone, items, text }].
 * tone: 'summary' | 'problems' | 'strengths' | 'plain'. items are list lines, if any.
 */
export function reportSections(markdown) {
  const lines = String(markdown || '').replace(/\r/g, '').split('\n');
  const heading = (l) => {
    const m = l.match(/^\s*#{1,4}\s+(.+?)\s*#*\s*$/) || l.match(/^\s*\*\*([^*]{3,80})\*\*:?\s*$/) || l.match(/^\s*\d\.\s+\*\*([^*]{3,60})\*\*:?\s*$/);
    return m ? m[1].replace(/:$/, '').trim() : '';
  };
  const out = [];
  let cur = null;
  for (const line of lines) {
    const h = heading(line);
    if (h && (!cur || cur.body.some((b) => b.trim()) || out.length === 0)) {
      cur = { title: h, body: [] };
      out.push(cur);
      continue;
    }
    if (!cur) { cur = { title: '', body: [] }; out.push(cur); }
    cur.body.push(line);
  }
  const toneOf = (t, i) => {
    if (/problem|concern|weak|issue|fix|مشكل|ضعف|إصلاح/i.test(t)) return 'problems';
    if (/strong|strength|keep|قوة|قوي/i.test(t)) return 'strengths';
    if (/summary|overview|ملخص/i.test(t) || i === 0) return 'summary';
    return 'plain';
  };
  return out.map((sec, i) => {
    const items = [];
    const text = [];
    for (const raw of sec.body) {
      const l = raw.trim();
      if (!l) continue;
      const item = l.match(/^(?:[-*•]|\d{1,2}[.)])\s+(.*)$/);
      if (item) items.push(item[1]);
      else if (items.length && raw.startsWith(' ')) items[items.length - 1] += ` ${l}`;
      else text.push(l);
    }
    return { title: sec.title, tone: toneOf(sec.title, i), items, text: text.join('\n') };
  }).filter((s) => s.items.length || s.text);
}
