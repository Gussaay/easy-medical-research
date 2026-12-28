// Read an accepted thesis (.docx) and work out how it is built: the page it is
// set on, the styles its body and headings use, how the headings are numbered,
// where a table and a figure title sit, the order of the opening pages and how
// the reference list is set. What comes out is a template the app can apply to
// the person's own document, and a plain summary of what was detected, so a
// misreading is visible before the template is used.
//
// It reads structure, not prose: a file with no styles and no headings is
// reported as such instead of being turned into a template that means nothing.
import { unzipSync } from 'fflate';
import { parseReferenceList } from './verifier.js';

const decodeXml = (s) => String(s || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const attr = (xml, name) => {
  const m = String(xml || '').match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
};

/** Word stores a length in twips and a font size in half-points. */
const twipsToCm = (t) => (t == null ? null : Math.round((Number(t) / 566.929) * 10) / 10);
const halfToPt = (h) => (h == null ? null : Number(h) / 2);

const PAGE_NAMES = [
  { name: 'A4', w: 11906, h: 16838 },
  { name: 'B5 (JIS)', w: 10319, h: 14570 },
  { name: 'A5', w: 8391, h: 11906 },
  { name: 'Letter', w: 12240, h: 15840 },
  { name: 'A3', w: 16838, h: 23811 },
];

export function pageName(w, h) {
  const hit = PAGE_NAMES.find((p) => Math.abs(p.w - w) < 60 && Math.abs(p.h - h) < 60);
  if (hit) return hit.name;
  return `${twipsToCm(w)} × ${twipsToCm(h)} cm`;
}

/** The style table: id → what the style says about a paragraph. */
export function readStyles(xml) {
  const styles = new Map();
  for (const m of String(xml || '').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const [, id, body] = m;
    const name = attr(body.match(/<w:name[^>]*\/>/)?.[0] || '', 'w:val') || id;
    const rFonts = body.match(/<w:rFonts[^>]*\/>/)?.[0] || '';
    const sz = body.match(/<w:sz w:val="(\d+)"/);
    const line = body.match(/<w:spacing[^>]*w:line="(\d+)"/);
    const jc = body.match(/<w:jc w:val="([^"]+)"/);
    styles.set(id, {
      id,
      name,
      basedOn: attr(body.match(/<w:basedOn[^>]*\/>/)?.[0] || '', 'w:val'),
      font: attr(rFonts, 'w:ascii'),
      size: sz ? halfToPt(sz[1]) : null,
      bold: /<w:b\/>|<w:b w:val="(?:1|true)"/.test(body),
      line: line ? Number(line[1]) : null,
      align: jc ? jc[1] : null,
      isHeading: /^heading\s*(\d)$/i.test(name) || /^Heading(\d)$/.test(id),
      headingLevel: Number((name.match(/^heading\s*(\d)$/i) || id.match(/^Heading(\d)$/) || [])[1]) || null,
    });
  }
  const defaults = String(xml || '').match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] || '';
  const dFont = attr(defaults.match(/<w:rFonts[^>]*\/>/)?.[0] || '', 'w:ascii');
  const dSize = defaults.match(/<w:sz w:val="(\d+)"/);
  const dLine = defaults.match(/<w:spacing[^>]*w:line="(\d+)"/);
  const dJc = defaults.match(/<w:jc w:val="([^"]+)"/);
  return {
    styles,
    defaults: {
      font: dFont || null,
      size: dSize ? halfToPt(dSize[1]) : null,
      line: dLine ? Number(dLine[1]) : null,
      align: dJc ? dJc[1] : null,
    },
  };
}

/** Every paragraph in order, with a table or a picture marked where it stands. */
export function readParagraphs(xml) {
  const bodyXml = String(xml || '').match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] || String(xml || '');
  const out = [];
  const token = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>|<w:p\/>/g;
  for (const m of bodyXml.matchAll(token)) {
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl')) { out.push({ kind: 'table' }); continue; }
    const text = decodeXml([...chunk.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join('')).replace(/\s+/g, ' ').trim();
    const pStyle = attr(chunk.match(/<w:pStyle[^>]*\/>/)?.[0] || '', 'w:val');
    const outline = chunk.match(/<w:outlineLvl w:val="(\d)"/);
    const numId = (chunk.match(/<w:numId w:val="(\d+)"/) || [])[1];
    const ilvl = (chunk.match(/<w:ilvl w:val="(\d+)"/) || [])[1];
    const jc = attr(chunk.match(/<w:jc[^>]*\/>/)?.[0] || '', 'w:val');
    const ind = chunk.match(/<w:ind[^>]*\/>/)?.[0] || '';
    out.push({
      kind: 'p',
      text,
      pStyle,
      outlineLvl: outline ? Number(outline[1]) : null,
      numId: numId ? Number(numId) : null,
      ilvl: ilvl ? Number(ilvl) : null,
      align: jc,
      hanging: /w:hanging="(\d+)"/.test(ind) ? Number(ind.match(/w:hanging="(\d+)"/)[1]) : 0,
      left: Number((ind.match(/w:left="(\d+)"/) || [])[1] || 0),
      hasPicture: /<w:drawing\b|<w:pict\b/.test(chunk),
    });
  }
  return out;
}

/** The heading numbering a document uses, from the numbering definitions it points at. */
export function readNumbering(xml) {
  const levels = new Map();
  for (const m of String(xml || '').matchAll(/<w:abstractNum\b[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const map = new Map();
    for (const l of m[1].matchAll(/<w:lvl w:ilvl="(\d)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const fmt = (l[2].match(/<w:numFmt w:val="([^"]+)"/) || [])[1] || null;
      const text = (l[2].match(/<w:lvlText w:val="([^"]*)"/) || [])[1] || '';
      map.set(Number(l[1]), { fmt, text });
    }
    levels.set(m[1], map);
  }
  const byNumId = new Map();
  for (const m of String(xml || '').matchAll(/<w:num w:numId="(\d+)"[^>]*>[\s\S]*?<w:abstractNumId w:val="(\d+)"/g)) {
    byNumId.set(Number(m[1]), Number(m[2]));
  }
  return { abstract: [...levels.values()], byNumId };
}

/**
 * The scheme a heading numbering follows: "1.1.1" is decimal, "1/1" is slashed,
 * nothing is none. A document that numbers nothing returns 'none'.
 */
export function schemeFrom(lvlText) {
  const t = String(lvlText || '');
  if (!t) return 'none';
  if (/%\d\s*\/\s*%\d/.test(t)) return 'slash';
  if (/%\d\.%\d/.test(t)) return 'decimal';
  if (/%\d/.test(t)) return 'decimal';
  return 'none';
}

const CAPTION_START = /^(table|figure|fig\.|chart|plate|جدول|شكل)\s*[(\[]?\s*([\d]+[.:\-]?[\d]*|[ivxIVX]+)/i;

/** Whether a table or figure title is read above or below its table or picture. */
export function captionPlacement(paras) {
  let table = null;
  let figure = null;
  let byChapter = false;
  for (let i = 0; i < paras.length; i += 1) {
    const p = paras[i];
    if (p.kind !== 'p' || !CAPTION_START.test(p.text || '')) continue;
    const isTable = /^(table|جدول)/i.test(p.text);
    // The nearest thing above and below decides where the title sits.
    let above = null;
    for (let j = i - 1; j >= 0 && j >= i - 3; j -= 1) {
      const q = paras[j];
      if (q.kind === 'table') { above = 'table'; break; }
      if (q.kind === 'p' && q.hasPicture) { above = 'figure'; break; }
      if (q.kind === 'p' && q.text) break;
    }
    let below = null;
    for (let j = i + 1; j < paras.length && j <= i + 3; j += 1) {
      const q = paras[j];
      if (q.kind === 'table') { below = 'table'; break; }
      if (q.kind === 'p' && q.hasPicture) { below = 'figure'; break; }
      if (q.kind === 'p' && q.text) break;
    }
    if (isTable && table == null) table = below === 'table' ? 'above' : above === 'table' ? 'below' : null;
    if (!isTable && figure == null) figure = below === 'figure' ? 'above' : above === 'figure' ? 'below' : null;
    if (/(\d+)[.\-](\d+)/.test(p.text)) byChapter = true;
  }
  return { table, figure, numbering: byChapter ? 'chapter' : null };
}

const FRONT_WORDS = [
  [/^(abstract|الملخص|مستخلص)/i, 'Abstract'],
  [/^(declaration|إقرار|اقرار)/i, 'Declaration'],
  [/^(approval|موافقة)/i, 'Approval sheet'],
  [/^(acknowledg|شكر|تقدير)/i, 'Acknowledgements'],
  [/^(dedication|إهداء|اهداء)/i, 'Dedication'],
  [/^(table of contents|contents|قائمة المحتويات|المحتويات)/i, 'Table of contents'],
  [/^(list of tables|قائمة الجداول)/i, 'List of tables'],
  [/^(list of figures|قائمة الأشكال)/i, 'List of figures'],
  [/^(list of abbreviations|قائمة المختصرات|المختصرات)/i, 'List of abbreviations'],
];

/**
 * Read a .docx and say what it found.
 *
 * Returns { ok: true, format, summary, warnings, stats } or { ok: false, error }.
 * `format` is shaped like the one thesisFormatFromUniversity returns, so the
 * Word writer takes either without a branch.
 */
export async function readThesisStructure(file) {
  const name = String(file?.name || 'thesis.docx');
  if (!/\.docx$/i.test(name)) {
    return {
      ok: false,
      error: name.toLowerCase().endsWith('.pdf')
        ? 'This is a PDF. A PDF keeps no heading styles or page setup the app can read, so it cannot be used as a format model. Export the same thesis to Word (.docx) and upload that.'
        : 'This is not a Word file. Upload the thesis as .docx; an older .doc or a PDF cannot be read for its structure.',
    };
  }
  let files;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    return { ok: false, error: 'This file could not be opened as a Word document. If it is a scan saved with a .docx name, export it from Word again.' };
  }
  const documentXml = files['word/document.xml'] ? new TextDecoder().decode(files['word/document.xml']) : '';
  if (!documentXml) {
    return { ok: false, error: 'This Word file holds no readable document part, so there is nothing to read.' };
  }
  const stylesXml = files['word/styles.xml'] ? new TextDecoder().decode(files['word/styles.xml']) : '';
  const numberingXml = files['word/numbering.xml'] ? new TextDecoder().decode(files['word/numbering.xml']) : '';
  const relsXml = files['word/_rels/document.xml.rels'] ? new TextDecoder().decode(files['word/_rels/document.xml.rels']) : '';

  const { styles, defaults } = readStyles(stylesXml);
  const paras = readParagraphs(documentXml);
  const numbering = readNumbering(numberingXml);
  const warnings = [];

  const characters = paras.reduce((n, p) => n + (p.kind === 'p' ? (p.text || '').length : 0), 0);
  if (characters < 400) {
    return {
      ok: false,
      error: 'This file has almost no text in it, so it reads like a scan or a form rather than a written thesis. A template built from it would be guesswork. Upload the thesis as a Word file with its text, or pick your university from the list.',
    };
  }

  const styleOf = (p) => {
    const s = p.pStyle ? styles.get(p.pStyle) : null;
    const chain = [];
    let cur = s;
    while (cur) { chain.push(cur); cur = cur.basedOn ? styles.get(cur.basedOn) : null; }
    return chain;
  };
  const resolved = (p, field) => {
    for (const s of styleOf(p)) if (s[field] != null) return s[field];
    return defaults[field] ?? null;
  };

  // ---- headings
  const headings = [];
  for (const p of paras) {
    if (p.kind !== 'p' || !p.text) continue;
    const s = p.pStyle ? styles.get(p.pStyle) : null;
    const level = s?.headingLevel || (p.outlineLvl != null ? p.outlineLvl + 1 : null);
    if (level && level <= 4) headings.push({ level, text: p.text, p, style: s });
  }
  if (!headings.length) {
    return {
      ok: false,
      error: 'No heading styles were found in this file. Without headings there is no chapter structure to copy, so no template was made. If the thesis is written with its headings typed by hand, upload a copy that uses Word heading styles.',
    };
  }

  // ---- heading numbering
  const numbered = headings.find((h) => h.p.numId != null);
  let scheme = 'none';
  if (numbered) {
    const abstractIdx = numbering.byNumId.get(numbered.p.numId);
    const map = abstractIdx != null ? numbering.abstract[abstractIdx] : null;
    const lvl = map?.get(numbered.p.ilvl || 0);
    scheme = schemeFrom(lvl?.text);
  }

  // ---- page setup, from the last section (the one the body is set in)
  const sections = [...documentXml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].map((m) => m[0]);
  const lastSection = sections[sections.length - 1] || '';
  const pgSz = lastSection.match(/<w:pgSz[^>]*\/>/)?.[0] || '';
  const pgMar = lastSection.match(/<w:pgMar[^>]*\/>/)?.[0] || '';
  const w = pgSz ? Number(attr(pgSz, 'w:w')) : null;
  const h = pgSz ? Number(attr(pgSz, 'w:h')) : null;
  const paper = w && h ? { w, h, name: pageName(w, h) } : null;
  const margin = (k) => (pgMar && attr(pgMar, `w:${k}`) ? Number(attr(pgMar, `w:${k}`)) : null);
  const margins = pgMar
    ? { top: margin('top'), bottom: margin('bottom'), binding: margin('left'), outer: margin('right') }
    : null;

  // ---- body text: the style most of the words are in
  const counts = new Map();
  for (const p of paras) {
    if (p.kind !== 'p' || !p.text || p.text.length < 40) continue;
    const key = p.pStyle || 'Normal';
    counts.set(key, (counts.get(key) || 0) + p.text.length);
  }
  const bodyStyleId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Normal';
  const bodyStyle = styles.get(bodyStyleId) || null;
  const lineRaw = bodyStyle?.line ?? defaults.line;
  const spacing = lineRaw ? Math.round((lineRaw / 240) * 100) / 100 : null;
  const body = {
    font: bodyStyle?.font || defaults.font || null,
    size: bodyStyle?.size || defaults.size || null,
    spacing: spacing && spacing > 0 ? (spacing <= 1 ? 1 : spacing <= 1.5 ? 1.5 : 2) : null,
    align: (bodyStyle?.align || defaults.align || null) === 'both' ? 'both' : (bodyStyle?.align || defaults.align || null),
  };

  // ---- heading sizes, level by level
  const sizeOfLevel = (n) => {
    const hit = headings.find((x) => x.level === n);
    if (!hit) return null;
    const s = hit.style;
    return s?.size || null;
  };
  const firstChapter = headings.find((x) => x.level === 1);
  const chapterAlign = firstChapter?.style?.align || firstChapter?.p.align || null;
  const headingsFormat = {
    font: styles.get(firstChapter?.p.pStyle)?.font || body.font,
    chapter: sizeOfLevel(1),
    h1: sizeOfLevel(2),
    h2: sizeOfLevel(3),
    h3: sizeOfLevel(4),
    bold: Boolean(firstChapter?.style?.bold ?? true),
    chapterUpper: Boolean(firstChapter?.text && firstChapter.text === firstChapter.text.toUpperCase() && /[A-Z]/.test(firstChapter.text)),
    chapterAlign: chapterAlign === 'center' ? 'center' : chapterAlign || null,
  };

  // ---- table and figure titles
  const caps = captionPlacement(paras);
  const captionStyle = [...styles.values()].find((s) => /caption/i.test(s.name));
  const captions = {
    table: caps.table,
    figure: caps.figure,
    numbering: caps.numbering,
    bold: captionStyle ? captionStyle.bold : null,
    size: captionStyle?.size || null,
  };

  // ---- the order of the opening pages
  // The opening pages end where the first chapter begins, not at the first
  // heading: an abstract is a heading too, and it is not the body.
  const BODY_START = /^(chapter\s*\d|فصل|introduction\b|المقدمة|مقدمة\b|literature review|methods?\b|materials and methods|المواد وطرق)/i;
  const firstBody = headings.find((x) => BODY_START.test(x.text))
    || headings.find((x) => x.level === 1 && x.p.numId != null)
    || headings.find((x) => x.level === 1);
  const beforeBody = [];
  for (const p of paras) {
    if (p === firstBody?.p) break;
    if (p.kind !== 'p' || !p.text) continue;
    const hit = FRONT_WORDS.find(([re]) => re.test(p.text));
    if (hit && !beforeBody.includes(hit[1])) beforeBody.push(hit[1]);
  }

  // ---- the reference list
  const refIndex = paras.findIndex((p) => p.kind === 'p' && /^(references|bibliography|reference list|المراجع|قائمة المراجع)/i.test(p.text || ''));
  let references = null;
  let referenceEntries = 0;
  if (refIndex >= 0) {
    const refHeading = headings.find((h) => h.p === paras[refIndex]);
    const end = paras.findIndex((p, i) => i > refIndex && (
      headings.some((h) => h.p === p && h.level <= (refHeading?.level || 1))
      || /^(?:appendi(?:x|ces)|annex(?:es)?|الملاحق)(?:\s|$)/i.test(p.text || '')
    ));
    const after = paras.slice(refIndex + 1, end < 0 ? undefined : end).filter((p) => p.kind === 'p' && p.text);
    let generated = 0;
    const entriesText = after.map((p) => p.numId > 0 && !/^\[?\d{1,3}[\].)](?:\s|$)/.test(p.text)
      ? `${++generated}. ${p.text}` : p.text).join('\n');
    referenceEntries = parseReferenceList(entriesText).length;
    const hanging = after.filter((p) => p.hanging > 0).length;
    references = hanging > Math.max(1, after.length / 2) ? 'hanging indent' : 'plain lines';
  } else {
    warnings.push('No reference list heading was found, so the reference format was not read.');
  }

  // ---- page numbers
  const footerTargets = [...relsXml.matchAll(/Target="([^"]*footer[^"]*)"/g)].map((m) => m[1]);
  const footerXml = footerTargets.length ? new TextDecoder().decode(files[`word/${footerTargets[0]}`] || new Uint8Array()) : '';
  const hasPageField = /PAGE/.test(footerXml);
  const footerAlign = (footerXml.match(/<w:jc w:val="([^"]+)"/) || [])[1] || null;
  const pgNum = lastSection.match(/<w:pgNumType[^>]*\/>/)?.[0] || '';
  const frontFmt = (pgNum.match(/w:fmt="([^"]+)"/) || [])[1] || null;
  const pageNumbers = {
    front: frontFmt === 'lowerRoman' ? 'roman-lower' : frontFmt === 'upperRoman' ? 'roman-upper' : frontFmt === 'lowerLetter' ? 'letters' : null,
    body: 'arabic',
    position: hasPageField ? (footerAlign === 'right' ? 'bottom-right' : footerAlign === 'left' ? 'bottom-left' : 'bottom-center') : null,
  };
  if (!hasPageField) warnings.push('No page number field was found in the footer, so page numbering was not read.');

  const tables = paras.filter((p) => p.kind === 'table').length;
  const pictures = paras.filter((p) => p.kind === 'p' && p.hasPicture).length;

  const format = {
    kind: 'uploaded',
    id: 'uploaded',
    en: name,
    ar: name,
    paper,
    margins,
    body,
    headings: headingsFormat,
    numbering: scheme,
    captions,
    pageNumbers,
    references,
    abstract: { maxWords: null, languages: [] },
    notes: [],
    conflicts: [],
  };

  const cm = (t) => (t == null ? null : twipsToCm(t));
  const summary = [];
  summary.push({
    label: 'Page',
    value: paper
      ? `${paper.name}${margins ? `, margins ${cm(margins.top)} / ${cm(margins.bottom)} / ${cm(margins.binding)} / ${cm(margins.outer)} cm (top, bottom, left, right)` : ''}`
      : 'No page setup found in the file',
  });
  summary.push({
    label: 'Body text',
    value: [body.font, body.size ? `${body.size} pt` : null, body.spacing ? `${body.spacing} line spacing` : null, body.align === 'both' ? 'justified' : body.align || null].filter(Boolean).join(', ') || 'Not found',
  });
  summary.push({
    label: 'Headings',
    value: `${headings.length} heading${headings.length === 1 ? '' : 's'} in ${new Set(headings.map((x) => x.level)).size} level(s)`
      + (scheme === 'none' ? ', not numbered' : `, numbered ${scheme === 'slash' ? '1/1' : '1.1'}`)
      + (headingsFormat.chapter ? `, chapter title ${headingsFormat.chapter} pt${headingsFormat.chapterAlign === 'center' ? ' centred' : ''}` : ''),
  });
  summary.push({
    label: 'Tables',
    value: [caps.table ? `title ${caps.table} the table` : 'no table title found', caps.numbering === 'chapter' ? 'numbered by chapter' : null].filter(Boolean).join(', '),
  });
  summary.push({
    label: 'Figures',
    value: [pictures ? `${pictures} picture${pictures === 1 ? '' : 's'}` : 'no pictures found', caps.figure ? `title ${caps.figure} the figure` : null].filter(Boolean).join(', '),
  });
  summary.push({ label: 'Opening pages', value: beforeBody.length ? beforeBody.join(' → ') : 'None found before the first chapter' });
  summary.push({
    label: 'References',
    value: refIndex >= 0 ? `${referenceEntries} entries, ${references}` : 'No reference list found',
  });
  summary.push({
    label: 'Page numbers',
    value: pageNumbers.position ? `${pageNumbers.position.replace('-', ' ')}, ${pageNumbers.front === 'roman-lower' ? 'roman before the chapters' : 'numbers only'}` : 'Not found',
  });

  if (!paper) warnings.push('The file has no page setup, so the page size and margins were not read.');
  if (!body.size) warnings.push('The body font size was not found, so 12 pt is used.');
  if (!caps.table && !caps.figure) warnings.push('No table or figure title was found, so where a caption sits was not read.');
  if (!beforeBody.length) warnings.push('No abstract, acknowledgement or contents page was found before the first chapter.');
  if (scheme === 'none' && headings.length > 3) warnings.push('The headings are not numbered in this file.');

  return {
    ok: true,
    format,
    summary,
    warnings,
    stats: { characters, paragraphs: paras.filter((p) => p.kind === 'p' && p.text).length, headings: headings.length, tables, pictures },
  };
}
