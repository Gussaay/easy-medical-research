// Minimal .docx writer (OOXML zip via fflate): headings, bold,
// bullets, numbered lists, page breaks. Supervisors live in Word.
import { zipSync, strToU8 } from 'fflate';

const escapeXml = (s) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A line with Arabic letters is laid out right to left in Word.
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

function runs(text, rtl = false) {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) => {
    const bold = part.startsWith('**') && part.endsWith('**');
    const content = bold ? part.slice(2, -2) : part;
    const props = `${bold ? '<w:b/><w:bCs/>' : ''}${rtl ? '<w:rtl/>' : ''}`;
    return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(content)}</w:t></w:r>`;
  }).join('');
}

function paragraph(line) {
  if (line.trim() === '[pagebreak]') {
    return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  }
  const rtl = ARABIC.test(line);
  const bidi = rtl ? '<w:bidi/>' : '';
  const heading = line.match(/^(#{1,3})\s+(.*)$/);
  if (heading) {
    const level = heading[1].length;
    return `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/>${bidi}</w:pPr>${runs(heading[2], rtl)}</w:p>`;
  }
  const bullet = line.match(/^\s*[-•]\s+(.*)$/);
  if (bullet) {
    return `<w:p><w:pPr><w:pStyle w:val="ListBullet"/>${bidi}</w:pPr>${runs(bullet[1], rtl)}</w:p>`;
  }
  if (!line.trim()) return '<w:p/>';
  return `<w:p><w:pPr>${bidi}<w:spacing w:after="120"/><w:jc w:val="both"/></w:pPr>${runs(line, rtl)}</w:p>`;
}

export function markdownToDocx(markdown, title = 'Document') {
  return packageDocx(markdown.split('\n').map(paragraph).join(''), title);
}

/**
 * A Word file with tracked changes. Each paragraph is a list of
 * [op, text] pieces: '=' kept, '+' inserted, '-' deleted. Word shows the
 * insertions and deletions in Review > Track Changes, ready to accept.
 */
export function trackedDocx(paragraphs, { title = 'Document', author = 'Easy Research Assistant', date = new Date(), figures = null } = {}) {
  let id = 1;
  const when = date.toISOString().replace(/\.\d+Z$/, 'Z');
  const who = escapeXml(author);
  const t = (text, del) => `<w:r><w:${del ? 'delText' : 't'} xml:space="preserve">${escapeXml(text)}</w:${del ? 'delText' : 't'}></w:r>`;
  const runsOf = (ops, author2) => ops.map(([op, text]) => {
    if (op === '+') return `<w:ins w:id="${id++}" w:author="${author2}" w:date="${when}">${t(text)}</w:ins>`;
    if (op === '-') return `<w:del w:id="${id++}" w:author="${author2}" w:date="${when}">${t(text, true)}</w:del>`;
    return t(text);
  }).join('');
  const para = ({ ops, heading, by, inserted, deleted }) => {
    const author2 = by ? escapeXml(by) : who;
    // A paragraph added or removed whole carries the mark on its paragraph sign too.
    const mark = inserted ? `<w:rPr><w:ins w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:rPr>`
      : deleted ? `<w:rPr><w:del w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:rPr>` : '';
    const style = heading ? '<w:pStyle w:val="Heading2"/>' : '<w:spacing w:after="120"/><w:jc w:val="both"/>';
    return `<w:p><w:pPr>${style}${mark}</w:pPr>${runsOf(ops, author2)}</w:p>`;
  };
  // Rows next to each other make one table, with as many columns as its widest row.
  const table = (rows) => {
    const cols = Math.max(...rows.map((r) => r.cells.length));
    const width = Math.floor(9000 / cols);
    const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join('');
    const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${width}"/>`).join('');
    const trs = rows.map((r) => {
      const author2 = r.by ? escapeXml(r.by) : who;
      const rowMark = r.inserted ? `<w:trPr><w:ins w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:trPr>`
        : r.deleted ? `<w:trPr><w:del w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:trPr>` : '';
      const tcs = Array.from({ length: cols }, (_, i) => {
        const ops = r.cells[i] || [];
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${runsOf(ops, author2)}</w:p></w:tc>`;
      }).join('');
      return `<w:tr>${rowMark}${tcs}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${trs}</w:tbl><w:p/>`;
  };
  // A figure: its picture, drawn in its own paragraph at up to the page's width.
  const media = [];
  const picture = ({ figure, inserted, deleted }) => {
    const f = figures?.[figure];
    if (!f?.bytes) return `<w:p><w:r><w:t xml:space="preserve">[Figure ${figure}]</w:t></w:r></w:p>`;
    media.push(f);
    const rid = `rIdImg${media.length}`;
    const maxW = 5760000; // 16 cm
    const w = Math.round(Math.min(maxW, (f.w || 640) * 9525));
    const h = Math.round(w * ((f.h || 400) / (f.w || 640)));
    const n = media.length;
    const mark = inserted ? `<w:rPr><w:ins w:id="${id++}" w:author="${who}" w:date="${when}"/></w:rPr>`
      : deleted ? `<w:rPr><w:del w:id="${id++}" w:author="${who}" w:date="${when}"/></w:rPr>` : '';
    const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${1000 + n}" name="Figure ${figure}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="figure${n}.${f.ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    const wrapped = inserted ? `<w:ins w:id="${id++}" w:author="${who}" w:date="${when}">${drawing}</w:ins>` : deleted ? `<w:del w:id="${id++}" w:author="${who}" w:date="${when}">${drawing}</w:del>` : drawing;
    return `<w:p><w:pPr><w:jc w:val="center"/>${mark}</w:pPr>${wrapped}</w:p>`;
  };
  let body = '';
  for (let i = 0; i < paragraphs.length; i += 1) {
    if (paragraphs[i].figure != null) { body += picture(paragraphs[i]); continue; }
    if (!paragraphs[i].cells) { body += para(paragraphs[i]); continue; }
    let j = i;
    while (j < paragraphs.length && paragraphs[j].cells) j += 1;
    body += table(paragraphs.slice(i, j));
    i = j - 1;
  }
  return packageDocx(body, title, media);
}

function packageDocx(body, title, media = []) {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>${body}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr>
</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>
<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
<w:pPr><w:spacing w:before="360" w:after="160"/><w:keepNext/></w:pPr>
<w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1B2A4A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>
<w:pPr><w:spacing w:before="280" w:after="120"/><w:keepNext/></w:pPr>
<w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="1B2A4A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>
<w:pPr><w:spacing w:before="220" w:after="100"/></w:pPr>
<w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/>
<w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr></w:style>
</w:styles>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Default Extension="gif" ContentType="image/gif"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${media.map((f, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/figure${i + 1}.${f.ext}"/>`).join('\n')}
</Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${escapeXml(title)}</dc:title><dc:creator>Easy Research Assistant</dc:creator>
</cp:coreProperties>`;
  const zipped = zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(styles),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'docProps/core.xml': strToU8(core),
    ...Object.fromEntries(media.map((f, i) => [`word/media/figure${i + 1}.${f.ext}`, f.bytes])),
  });
  return new Blob([zipped], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export function downloadDocx(markdown, filename, title) {
  const blob = markdownToDocx(markdown, title || filename);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}
