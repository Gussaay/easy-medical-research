// The thesis as Word, with the page setup, styles, heading numbering, caption
// style and page numbering a university's guide asks for. Everything is one
// file: the cover, the declaration and approval pages, the abstract, the
// contents, the chapters and the references, each section carrying its own
// page setup and its own numbering, so the front matter can be i, ii, iii
// while the chapters start again at 1.
//
// Pure: it takes the thesis and a format and returns a Blob. The rules come
// from universityTheses.js (a guide that was read) or from a document the
// person uploaded (thesisRead.js).
import { zipSync, strToU8 } from 'fflate';
import { wordTable } from './docx.js';
import { isTableRow, isTableRule, rowCells } from './tables.js';

const escapeXml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const isRtl = (s) => ARABIC.test(String(s || ''));

/** Half-points, the unit Word sets a font size in. */
const half = (pt) => Math.round((Number(pt) || 12) * 2);

/** Line spacing in Word's 240ths: 240 is single, 360 is 1.5, 480 is double. */
export const lineOf = (spacing) => {
  const s = Number(spacing);
  if (!s || s <= 0) return null;
  if (s <= 1) return 240;
  if (s <= 1.5) return 360;
  return 480;
};

// The page as Word wants it. A format that did not settle the page falls back
// to A4 with 2.5 cm margins, and says so in the summary the person reads.
export const DEFAULT_PAGE = { w: 11906, h: 16838, name: 'A4' };
export const DEFAULT_MARGINS = { top: 1417, bottom: 1417, binding: 1417, outer: 1417 };

/** The page setup of one section, as the XML inside <w:sectPr>. */
export function pageSetupXml(format = {}) {
  const page = format.paper || DEFAULT_PAGE;
  const m = format.margins || DEFAULT_MARGINS;
  const top = m.top ?? DEFAULT_MARGINS.top;
  const bottom = m.bottom ?? DEFAULT_MARGINS.bottom;
  const left = m.binding ?? DEFAULT_MARGINS.binding;
  const right = m.outer ?? DEFAULT_MARGINS.outer;
  // A binding edge wider than the other side is printed on both sides, so the
  // wide edge has to swap sides on the back of the sheet.
  const mirror = left !== right;
  return `<w:pgSz w:w="${page.w}" w:h="${page.h}"/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="567" w:footer="567" w:gutter="0"/>${mirror ? '<w:mirrorMargins/>' : ''}`;
}

const NUM_FMT = { 'roman-lower': 'lowerRoman', 'roman-upper': 'upperRoman', letters: 'lowerLetter', arabic: 'decimal' };

/** The numbering a section restarts with, or nothing when it carries no numbers. */
export function pageNumberingXml(spec) {
  const fmt = NUM_FMT[spec];
  if (!fmt) return '';
  return `<w:pgNumType w:fmt="${fmt}"${spec === 'arabic' ? ' w:start="1"' : ''}/>`;
}

function runProps({ bold, size, font, rtl, italic }) {
  const bits = [
    font ? `<w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}" w:cs="${escapeXml(font)}"/>` : '',
    bold ? '<w:b/><w:bCs/>' : '',
    italic ? '<w:i/>' : '',
    rtl ? '<w:rtl/>' : '',
    size ? `<w:sz w:val="${half(size)}"/><w:szCs w:val="${half(size)}"/>` : '',
  ].join('');
  return bits ? `<w:rPr>${bits}</w:rPr>` : '';
}

/** Text with **bold** runs, the way the rest of the app writes emphasis. */
function runs(text, props = {}) {
  return String(text ?? '').split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) => {
    const strong = part.startsWith('**') && part.endsWith('**');
    const body = strong ? part.slice(2, -2) : part;
    const rtl = isRtl(body);
    return `<w:r>${runProps({ ...props, bold: props.bold || strong, rtl })}<w:t xml:space="preserve">${escapeXml(body)}</w:t></w:r>`;
  }).join('');
}

export function para(text, { style, align, size, bold, font, spacing, before, after, indent, keepNext, pageBreak, rtl } = {}) {
  const p = [
    style ? `<w:pStyle w:val="${style}"/>` : '',
    pageBreak ? '<w:pageBreakBefore/>' : '',
    keepNext ? '<w:keepNext/>' : '',
    spacing ? `<w:spacing w:line="${spacing}" w:lineRule="auto"/>` : '',
    before != null || after != null ? `<w:spacing${before != null ? ` w:before="${before}"` : ''}${after != null ? ` w:after="${after}"` : ''}/>` : '',
    align ? `<w:jc w:val="${align}"/>` : '',
    indent ? `<w:ind w:firstLine="${indent}"/>` : '',
    rtl || isRtl(text) ? '<w:bidi/>' : '',
  ].join('');
  return `<w:p><w:pPr>${p}</w:pPr>${runs(text, { size, bold, font })}</w:p>`;
}

const emptyPara = () => '<w:p/>';

/** A section break: the properties of the section that ends at this paragraph. */
const sectionBreak = (sectPr) => `<w:p><w:pPr><w:sectPr>${sectPr}</w:sectPr></w:pPr></w:p>`;

/**
 * The chapter title with the numbering the guide asks for: "Chapter 3: Methods"
 * becomes "3. Methods" under a numbering scheme, and is left as written when
 * the guide numbers nothing.
 */
/** The number a chapter already carries ("Chapter 3"), or its place in the thesis when it carries none. */
export function chapterNumber(title, index) {
  const m = String(title || '').match(/^\s*(?:chapter|فصل)\s*(\d+)/i);
  return m ? Number(m[1]) : index;
}

export function numberedChapterTitle(title, n, scheme) {
  const number = chapterNumber(title, n);
  const bare = String(title || '').replace(/^\s*(chapter|فصل)\s*\d+\s*[:.\-–]?\s*/i, '').trim() || `Chapter ${number}`;
  if (scheme === 'decimal' || scheme === 'slash') return `${number}. ${bare}`;
  return String(title || bare);
}

/** "1.1" or "1/1" for a sub-heading, or null when the guide does not number headings. */
export function subNumber(chapter, level, index, scheme) {
  if (scheme === 'decimal') return `${chapter}.${index}`;
  if (scheme === 'slash') return `${chapter}/${index}`;
  return null;
}

const CAPTION = /^\s*(table|figure|fig\.|جدول|شكل)\b/i;

/** The paragraphs of a chapter body, with the ones that are a table or figure title marked. */
export function bodyParagraphs(body) {
  return String(body || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !isTableRule(line))
    // The rows of one table make one item, so it goes into Word as a table.
    .reduce((out, line) => {
      const last = out[out.length - 1];
      if (isTableRow(line)) { if (Array.isArray(last)) last.push(rowCells(line)); else out.push([rowCells(line)]); } else out.push(line);
      return out;
    }, [])
    .map((line) => {
      if (Array.isArray(line)) { const wide = Math.max(...line.map((r) => r.length)); return { kind: 'table', rows: line.map((r) => Array.from({ length: wide }, (_, i) => r[i] || '')), text: '' }; }
      const heading = line.match(/^(#{2,3})\s+(.*)$/);
      if (heading) return { kind: 'sub', level: heading[1].length, text: heading[2] };
      if (CAPTION.test(line)) return { kind: 'caption', text: line };
      return { kind: 'text', text: line };
    });
}

/**
 * The whole thesis as a .docx Blob.
 *
 * meta:     { university, universityAr, faculty, degree, title, titleAr, author, supervisor, year }
 * abstract, abstractAr, references: plain text
 * chapters: [{ title, body }]
 * format:   a format from thesisFormatFromUniversity, from a read document, or null
 */
export function buildThesisDocx({ meta = {}, abstract = '', abstractAr = '', chapters = [], references = '', format = null, title = 'Thesis', declaration = null } = {}) {
  const f = format || {};
  const body = f.body || {};
  const heads = f.headings || {};
  const bodySize = body.size || 12;
  const bodyFont = body.font || 'Times New Roman';
  const spacing = lineOf(body.spacing);
  const align = body.align || 'both';
  const scheme = f.numbering || 'none';
  const capSize = f.captions?.size || bodySize;

  // ---- cover: no page number, and the only page a guide sets line by line
  const cover = [];
  cover.push(para(meta.university || '', { align: 'center', size: 14, bold: true, font: bodyFont }));
  if (meta.universityAr) cover.push(para(meta.universityAr, { align: 'center', size: 14, bold: true, font: bodyFont }));
  if (meta.faculty) cover.push(para(meta.faculty, { align: 'center', size: 12, bold: true, font: bodyFont }));
  cover.push(emptyPara(), emptyPara(), emptyPara());
  cover.push(para(meta.title || '[Thesis title]', { align: 'center', size: heads.chapter || 16, bold: true, font: bodyFont }));
  if (meta.titleAr) cover.push(para(meta.titleAr, { align: 'center', size: heads.chapter || 16, bold: true, font: bodyFont }));
  cover.push(emptyPara(), emptyPara());
  cover.push(para(`A thesis submitted in partial fulfilment of the requirements for the degree of ${meta.degree || 'MSc'}`, { align: 'center', size: 12, font: bodyFont }));
  cover.push(emptyPara());
  cover.push(para('By', { align: 'center', size: 12, font: bodyFont }));
  cover.push(para(meta.author || '[Author name]', { align: 'center', size: 14, bold: true, font: bodyFont }));
  cover.push(emptyPara());
  cover.push(para('Supervised by', { align: 'center', size: 12, font: bodyFont }));
  cover.push(para(meta.supervisor || '[Supervisor name]', { align: 'center', size: 14, bold: true, font: bodyFont }));
  cover.push(emptyPara(), emptyPara());
  cover.push(para(meta.year || '', { align: 'center', size: 12, font: bodyFont }));

  // ---- front matter: declaration, approval, abstract, contents
  const front = [];
  const declarationText = declaration || f.declaration || null;
  if (declarationText) {
    front.push(para('Declaration', { style: 'Heading1', align: 'center' }));
    for (const line of String(declarationText).split('\n').filter(Boolean)) {
      front.push(para(line, { size: bodySize, font: bodyFont, spacing, align }));
    }
    front.push(emptyPara(), para('Name: ………………………………………', { size: bodySize, font: bodyFont }));
    front.push(para('Signature: ………………………………………', { size: bodySize, font: bodyFont }));
    front.push(para('Date: ………………………………………', { size: bodySize, font: bodyFont }));
    front.push(emptyPara());
  }
  if (f.approval) {
    front.push(para('Approval sheet', { style: 'Heading1', align: 'center' }));
    front.push(para('This thesis has been approved by the examining committee:', { size: bodySize, font: bodyFont, align }));
    for (const line of String(f.approval).split('\n').filter(Boolean)) {
      front.push(para(line, { size: bodySize, font: bodyFont }));
    }
    front.push(emptyPara());
  }
  if (abstract) {
    front.push(para('Abstract', { style: 'Heading1', align: 'center' }));
    for (const line of String(abstract).split(/\n\s*\n/).filter(Boolean)) {
      front.push(para(line.trim(), { size: bodySize, font: bodyFont, spacing, align }));
    }
    front.push(emptyPara());
  }
  if (abstractAr) {
    front.push(para('الملخص', { style: 'Heading1', align: 'center' }));
    for (const line of String(abstractAr).split(/\n\s*\n/).filter(Boolean)) {
      front.push(para(line.trim(), { size: bodySize, font: body.fontAr || bodyFont, spacing, align, rtl: true }));
    }
    front.push(emptyPara());
  }
  front.push(para('Table of contents', { style: 'Heading1', align: 'center' }));
  chapters.forEach((c, i) => {
    front.push(para(numberedChapterTitle(c.title, i + 1, scheme), { size: bodySize, font: bodyFont }));
    for (const p of bodyParagraphs(c.body).filter((x) => x.kind === 'sub' && x.level === 2)) {
      front.push(para(`      ${p.text}`, { size: bodySize, font: bodyFont }));
    }
  });
  front.push(para('References', { size: bodySize, font: bodyFont }));
  front.push(emptyPara());

  // ---- the chapters, each starting a page, then the references
  const main = [];
  chapters.forEach((chapter, i) => {
    const chapterNo = chapterNumber(chapter.title, i + 1);
    const chapterTitle = numberedChapterTitle(chapter.title, i + 1, scheme);
    // Alexandria, Suez Canal and Fayoum set a chapter title in capitals.
    main.push(para(heads.chapterUpper ? chapterTitle.toUpperCase() : chapterTitle, {
      style: 'Heading1', pageBreak: i > 0, align: heads.chapterAlign || null, keepNext: true,
    }));
    let subCount = 0;
    let lastLevel = 1;
    for (const p of bodyParagraphs(chapter.body)) {
      if (p.kind === 'sub') {
        if (p.level <= lastLevel) subCount = 1; else subCount += 1;
        lastLevel = p.level;
        const number = subNumber(chapterNo, p.level, subCount, scheme);
        main.push(para(number ? `${number} ${p.text}` : p.text, { style: p.level === 2 ? 'Heading2' : 'Heading3', keepNext: true }));
      } else if (p.kind === 'table') {
        main.push(wordTable(p.rows));
      } else if (p.kind === 'caption') {
        main.push(para(p.text, { size: capSize, bold: f.captions?.bold ?? true, font: bodyFont, align: 'center', before: 120, after: 120 }));
      } else {
        main.push(para(p.text, { size: bodySize, font: bodyFont, spacing, align }));
      }
    }
  });
  main.push(para('References', { style: 'Heading1', pageBreak: true, align: heads.chapterAlign || null }));
  for (const line of String(references || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    main.push(para(line, { size: bodySize, font: bodyFont, align: 'left' }));
  }

  // ---- the sections: the cover carries no number, the front matter carries
  // whatever scheme the guide gives it, the chapters number from 1.
  const position = f.pageNumbers?.position || 'bottom-center';
  const topSide = position.startsWith('top');
  const sideAlign = position.endsWith('right') ? 'right' : position.endsWith('left') ? 'left' : 'center';
  const pageRef = (id) => `<w:${topSide ? 'header' : 'footer'}Reference w:type="default" r:id="${id}"/>`;
  const frontSpec = f.pageNumbers?.front;
  const frontNumbered = Boolean(frontSpec && NUM_FMT[frontSpec]);

  const coverSect = `${pageSetupXml(f)}${pageNumberingXml('none')}`;
  const frontSect = `${pageSetupXml(f)}${pageNumberingXml(frontNumbered ? frontSpec : 'none')}`;
  const bodySect = `${pageSetupXml(f)}${pageNumberingXml(f.pageNumbers?.body || 'arabic')}`;

  const documentBody = [
    cover.join(''),
    sectionBreak(coverSect),
    front.join(''),
    sectionBreak(frontNumbered ? pageRef('rIdPage1') + frontSect : frontSect),
    main.join(''),
  ].join('');

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${documentBody}<w:sectPr>${pageRef('rIdPage2')}${bodySect}</w:sectPr></w:body></w:document>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${escapeXml(bodyFont)}" w:hAnsi="${escapeXml(bodyFont)}" w:cs="${escapeXml(body.fontAr || bodyFont)}"/><w:sz w:val="${half(bodySize)}"/><w:szCs w:val="${half(bodySize)}"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr>${spacing ? `<w:spacing w:line="${spacing}" w:lineRule="auto"/>` : ''}<w:jc w:val="${align}"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>
<w:rPr><w:rFonts w:ascii="${escapeXml(bodyFont)}" w:hAnsi="${escapeXml(bodyFont)}"/><w:sz w:val="${half(bodySize)}"/></w:rPr></w:style>
${[1, 2, 3].map((n) => {
    const size = n === 1 ? (heads.chapter || 16) : n === 2 ? (heads.h1 || 14) : (heads.h2 || 12);
    const alignAttr = n === 1 && heads.chapterAlign ? `<w:jc w:val="${heads.chapterAlign}"/>` : '';
    return `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:qFormat/>
<w:pPr><w:keepNext/><w:spacing w:before="${n === 1 ? 240 : 180}" w:after="${n === 1 ? 180 : 120}"/>${alignAttr}</w:pPr>
<w:rPr><w:b/><w:sz w:val="${half(size)}"/><w:szCs w:val="${half(size)}"/></w:rPr></w:style>`;
  }).join('\n')}
</w:styles>`;

  // A page number is a field, so Word, LibreOffice and Google Docs all keep it right.
  const pagePart = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:${topSide ? 'hdr' : 'ftr'} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="${sideAlign}"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:${topSide ? 'hdr' : 'ftr'}>`;

  const refs = [];
  if (frontNumbered) refs.push({ id: 'rIdPage1', target: topSide ? 'header1.xml' : 'footer1.xml', type: topSide ? 'header' : 'footer' });
  refs.push({ id: 'rIdPage2', target: topSide ? 'header2.xml' : 'footer2.xml', type: topSide ? 'header' : 'footer' });

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${refs.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${r.type}" Target="${r.target}"/>`).join('\n')}
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
${refs.map((r) => `<Override PartName="/word/${r.target}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${r.type}+xml"/>`).join('\n')}
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${escapeXml(title)}</dc:title><dc:creator>Easy Research Assistant</dc:creator>
</cp:coreProperties>`;

  const files = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(styles),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'docProps/core.xml': strToU8(core),
  };
  refs.forEach((r) => { files[`word/${r.target}`] = strToU8(pagePart); });

  const zipped = zipSync(files);
  return new Blob([zipped], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/** Save the formatted thesis with the person's own file name. */
export function downloadThesisDocx(options, filename) {
  const blob = buildThesisDocx(options);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/** What the format applied, in the person's words, so a wrong margin is visible before the file opens. */
export function appliedSummary(format, L = (en) => en) {
  if (!format) return [L('The app default: A4, 2.5 cm margins, Times New Roman 12 pt, no university rules applied.', 'الإعداد الافتراضي: A4، هوامش 2.5 سم، Times New Roman 12، بدون قواعد جامعة.')];
  const out = [];
  out.push(format.paper
    ? L(`Page size ${format.paper.name}`, `مقاس الورق ${format.paper.name}`)
    : L('Page size not stated by the guide, so A4 is used', 'مقاس الورق غير مذكور في الدليل، فاستُخدم A4'));
  out.push(format.margins
    ? L('Margins as the guide states them', 'الهوامش كما يذكرها الدليل')
    : L('Margins not stated by the guide, so 2.5 cm is used', 'الهوامش غير مذكورة في الدليل، فاستُخدم 2.5 سم'));
  if (format.body?.size) out.push(L(`Body ${format.body.size} pt`, `المتن ${format.body.size} نقطة`));
  if (format.body?.spacing) out.push(L(`Line spacing ${format.body.spacing}`, `تباعد الأسطر ${format.body.spacing}`));
  if (format.numbering && format.numbering !== 'none') {
    out.push(L(`Headings numbered ${format.numbering === 'slash' ? '1/1' : '1.1'}`, `ترقيم العناوين ${format.numbering === 'slash' ? '1/1' : '1.1'}`));
  }
  return out;
}
