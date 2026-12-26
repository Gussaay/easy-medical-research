// Minimal .docx writer (OOXML zip via fflate): headings, bold,
// bullets, numbered lists, page breaks. Supervisors live in Word.
import { zipSync, strToU8 } from 'fflate';
import { lookWord } from './doclook.js';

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

/** look: the font, sizes, margins, page numbers and line spacing an institution asks for (lib/guide.js). */
export function markdownToDocx(markdown, title = 'Document', { look = null } = {}) {
  const items = withTables(markdown);
  const blank = (x) => x && !x.rows && !x.line.trim();
  const is = (x, re) => Boolean(x && !x.rows && re.test(x.line));
  let body = '';
  for (let i = 0; i < items.length; i += 1) {
    const x = items[i];
    // No empty line between a heading and what it heads, or the two can part at the foot of a page.
    if (blank(x) && is(items[i - 1], /^#{1,3}\s/)) continue;
    // A new page starts with its heading, so a full page before it never leaves an empty one.
    if (is(x, /^\s*\[pagebreak\]\s*$/)) {
      let j = i + 1;
      while (blank(items[j])) j += 1;
      if (is(items[j], /^#{1,3}\s/)) { body += paragraph(items[j].line).replace(/(<w:pStyle [^>]*\/>)/, '$1<w:pageBreakBefore/>'); i = j; continue; }
    }
    if (blank(x)) {
      let j = i;
      while (blank(items[j])) j += 1;
      if (is(items[j], /^\s*\[pagebreak\]\s*$/)) { i = j - 1; continue; }
    }
    body += x.rows ? wordTable(x.rows) : paragraph(x.line);
  }
  if (!look) return packageDocx(body, title);
  const lk = lookWord(look);
  body = body.replace(/<w:spacing w:after="120"\/><w:jc w:val="both"\/>/g, `<w:spacing w:after="${lk.afterTw}" w:line="${lk.lineTw}" w:lineRule="auto"/><w:jc w:val="${lk.jc}"/>`)
    .replace(/(<w:pStyle w:val="ListBullet"\/>(?:<w:bidi\/>)?)/g, `$1<w:spacing w:line="${lk.lineTw}" w:lineRule="auto"/>`);
  return packageDocx(body, title, [], { look });
}

// A table: a row of | cells |, then a row of dashes, then its rows. The first row is its heading.
const ROW = /^\s*\|(.+)\|\s*$/;
const RULE = /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/;
const cellsOf = (line) => line.match(ROW)[1].split('|').map((c) => c.trim());
/** The lines of a document, with each table gathered into one item: [{ line }] or [{ rows }]. */
export function withTables(markdown) {
  const lines = String(markdown || '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (ROW.test(lines[i]) && RULE.test(lines[i + 1] || '')) {
      const rows = [cellsOf(lines[i])];
      i += 2;
      while (i < lines.length && ROW.test(lines[i])) { rows.push(cellsOf(lines[i])); i += 1; }
      i -= 1;
      out.push({ rows: rows.map((r) => rows[0].map((_, k) => r[k] || '')) });
    } else out.push({ line: lines[i] });
  }
  return out;
}
/** Shares of the width for each column, by its longest text, so a narrow column of numbers does not take a wide one's room. */
export function columnShares(rows) {
  // Never narrower than the longest word in it, so a label is not cut in two.
  // The page is 9026 wide; a letter takes up to 125 of it, and a cell keeps 260 for its edges.
  const word = (k) => (Math.min(22, Math.max(...rows.map((r) => Math.max(1, ...String(r[k] || '').split(/\s+/).map((x) => x.length))))) * 125 + 260) / 9026;
  const w = rows[0].map((_, k) => Math.min(46, Math.max(9, ...rows.map((r) => r[k].length))));
  const all = w.reduce((a, b) => a + b, 0);
  const least = rows[0].map((_, k) => word(k));
  const need = least.reduce((a, b) => a + b, 0);
  if (need >= 1) return least.map((x) => x / need);
  // Every column gets its longest word; what is left of the page goes to the columns that want more.
  const more = w.map((x, k) => Math.max(0, x / all - least[k]));
  const wanted = more.reduce((a, b) => a + b, 0);
  return least.map((x, k) => x + (1 - need) * (wanted ? more[k] / wanted : 1 / w.length));
}
export function wordTable(rows) {
  const rtl = rows.some((r) => r.some((c) => ARABIC.test(c)));
  const widths = columnShares(rows).map((x) => Math.round(x * 9026));
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`).join('');
  const tr = (r, head) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${r.map((c, k) => `<w:tc><w:tcPr><w:tcW w:w="${widths[k]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E8ECF5"/>' : ''}</w:tcPr><w:p><w:pPr>${ARABIC.test(c) ? '<w:bidi/>' : ''}<w:spacing w:before="40" w:after="40"/></w:pPr>${runs(head ? `**${c.replace(/\*\*/g, '')}**` : c, ARABIC.test(c))}</w:p></w:tc>`).join('')}</w:tr>`;
  return `<w:tbl><w:tblPr>${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="9026" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r, i) => tr(r, i === 0)).join('')}</w:tbl><w:p/>`;
}

/**
 * A Word file with tracked changes. Each paragraph is a list of
 * [op, text] pieces: '=' kept, '+' inserted, '-' deleted. Word shows the
 * insertions and deletions in Review > Track Changes, ready to accept.
 */
export function trackedDocx(paragraphs, { title = 'Document', author = 'Easy Research Assistant', date = new Date(), figures = null, look = null, front = null } = {}) {
  let id = 1;
  const when = date.toISOString().replace(/\.\d+Z$/, 'Z');
  const who = escapeXml(author);
  const lk = look ? lookWord(look) : null;
  // The letters' own look: bold, italic, underlined, raised or lowered. Arabic letters are marked as such.
  const props = (f, text) => {
    const on = (k) => (k in f ? `<w:${k}${f[k] ? '' : ' w:val="0"'}/><w:${k}Cs${f[k] ? '' : ' w:val="0"'}/>` : '');
    const x = `${f ? `${on('b')}${on('i')}${'u' in f ? `<w:u w:val="${f.u ? 'single' : 'none'}"/>` : ''}${f.v ? `<w:vertAlign w:val="${f.v === 'sup' ? 'superscript' : 'subscript'}"/>` : ''}` : ''}${ARABIC.test(text) ? '<w:rtl/>' : ''}`;
    return x ? `<w:rPr>${x}</w:rPr>` : '';
  };
  const t = (text, del, f) => `<w:r>${props(f, text)}<w:${del ? 'delText' : 't'} xml:space="preserve">${escapeXml(text)}</w:${del ? 'delText' : 't'}></w:r>`;
  const runsOf = (ops, author2) => ops.map(([op, text, f]) => {
    if (op === '+') return `<w:ins w:id="${id++}" w:author="${author2}" w:date="${when}">${t(text, false, f)}</w:ins>`;
    if (op === '-') return `<w:del w:id="${id++}" w:author="${author2}" w:date="${when}">${t(text, true, f)}</w:del>`;
    return t(text, false, f);
  }).join('');
  const JC = { left: 'left', right: 'right', center: 'center', justify: 'both' };
  const rightToLeft = (ops) => mostly(ops.filter(([op]) => op !== '-').map((o) => o[1]).join('') || ops.map((o) => o[1]).join(''));
  const para = ({ ops, heading, level, align, by, inserted, deleted }) => {
    const author2 = by ? escapeXml(by) : who;
    // A paragraph added or removed whole carries the mark on its paragraph sign too.
    const mark = inserted ? `<w:rPr><w:ins w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:rPr>`
      : deleted ? `<w:rPr><w:del w:id="${id++}" w:author="${author2}" w:date="${when}"/></w:rPr>` : '';
    const rtl = rightToLeft(ops);
    const bidi = rtl ? '<w:bidi/>' : '';
    // In a right-to-left paragraph Word reads "left" as the side the line starts from.
    const side = (a) => JC[rtl && a === 'left' ? 'right' : rtl && a === 'right' ? 'left' : a];
    const h = level ?? (heading ? 2 : 0);
    const style = h ? `<w:pStyle w:val="Heading${h}"/>${bidi}${align ? `<w:jc w:val="${side(align)}"/>` : ''}`
      : `${bidi}<w:spacing w:after="${lk ? lk.afterTw : 120}"${lk ? ` w:line="${lk.lineTw}" w:lineRule="auto"` : ''}/><w:jc w:val="${align ? side(align) : lk && look.align ? side(look.align) : 'both'}"/>`;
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
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p><w:pPr>${rightToLeft(ops) ? '<w:bidi/>' : ''}<w:spacing w:after="0"/></w:pPr>${runsOf(ops, author2)}</w:p></w:tc>`;
      }).join('');
      return `<w:tr>${rowMark}${tcs}</w:tr>`;
    }).join('');
    const rtl = mostly(rows.map((r) => r.cells.flat().map((o) => o[1]).join(' ')).join(' '));
    return `<w:tbl><w:tblPr>${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${trs}</w:tbl><w:p/>`;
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
  // The first page and the acknowledgement, as the author checked them, each on a page of its own.
  const lines = front ? coverXml(front, media) + ackXml(front, para) : '';
  return packageDocx(lines + body, title, media, { look, cover: Boolean(front?.cover) });
}

const ARABIC_ALL = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;
/** Text written mostly in Arabic letters is laid out from the right. */
const mostly = (s) => { const ar = (String(s).match(ARABIC_ALL) || []).length; return ar > 0 && ar >= (String(s).match(/[A-Za-z]/g) || []).length; };

const NEW_PAGE = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
function coverXml(front, media) {
  if (!front.cover) return '';
  const line = (text, { size = 24, bold = false, before = 0, after = 120 } = {}) => {
    const s = String(text || '').trim();
    if (!s) return '';
    const rtl = mostly(s);
    return `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${before}" w:after="${after}"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${ARABIC.test(s) ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${escapeXml(s)}</w:t></w:r></w:p>`;
  };
  let logo = '';
  if (front.logoFile?.bytes) {
    media.push(front.logoFile);
    const f = front.logoFile;
    const h = 1260000; // 3.5 cm high
    const w = Math.min(4320000, Math.round(h * ((f.w || 1) / (f.h || 1))));
    logo = `<w:p><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="999" name="Logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="999" name="logo.${f.ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${media.length}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }
  const ar = mostly(front.title);
  return `${line(front.university, { size: 32, bold: true })}${line(front.faculty, { size: 26, bold: true })}${logo}${line(front.title, { size: 36, bold: true, before: 720, after: 480 })}${line(front.degree, { after: 480 })}${front.researcher ? line(ar ? 'إعداد' : 'By', { before: 240 }) + line(front.researcher, { size: 28, bold: true }) : ''}${front.supervisor ? line(ar ? 'إشراف' : 'Supervised by', { before: 360 }) + line(front.supervisor, { size: 28, bold: true }) : ''}${line(front.date, { before: 720 })}${NEW_PAGE}`;
}
function ackXml(front, para) {
  const lines = String(front.ack || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const head = mostly(lines.join(' ')) ? 'الشكر والتقدير' : 'Acknowledgement';
  return `${para({ ops: [['=', head]], heading: true })}${lines.map((l) => para({ ops: [['=', l]] })).join('')}${NEW_PAGE}`;
}

function packageDocx(body, title, media = [], { look = null, cover = false } = {}) {
  const lk = look ? lookWord(look) : null;
  const font = lk?.font || 'Calibri';
  const sz = lk?.sz || 22;
  const h2 = lk?.hsz || 26;
  // The line at the top of each page, and the page number where it was asked for.
  const place = lk && lk.numbers !== 'none' ? lk.numbers.split('-') : null;
  const no = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const strip = (tag, text, num) => (text || num ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:${tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${text ? `<w:p><w:pPr>${mostly(text) ? '<w:bidi/>' : ''}<w:jc w:val="center"/></w:pPr>${runs(text, ARABIC.test(text))}</w:p>` : ''}${num ? `<w:p><w:pPr><w:jc w:val="${num}"/></w:pPr>${no}</w:p>` : ''}</w:${tag}>` : '');
  const top = strip('hdr', lk?.header || '', place?.[0] === 'top' ? place[1] : '');
  const foot = strip('ftr', '', place?.[0] === 'bottom' ? place[1] : '');
  const m = lk?.margins || { top: 1440, bottom: 1440, left: 1440, right: 1440 };
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>${body}
<w:sectPr>${top ? '<w:headerReference w:type="default" r:id="rIdTop"/>' : ''}${foot ? '<w:footerReference w:type="default" r:id="rIdFoot"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="708" w:footer="708" w:gutter="0"/>${cover ? '<w:titlePg/>' : ''}</w:sectPr>
</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>
<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${lk ? font : 'Arial'}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/></w:pPr>
<w:rPr><w:b/><w:bCs/><w:sz w:val="${lk ? h2 + 4 : 32}"/><w:szCs w:val="${lk ? h2 + 4 : 32}"/><w:color w:val="1B2A4A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/></w:pPr>
<w:rPr><w:b/><w:bCs/><w:sz w:val="${h2}"/><w:szCs w:val="${h2}"/><w:color w:val="1B2A4A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="220" w:after="100"/></w:pPr>
<w:rPr><w:b/><w:bCs/><w:sz w:val="${lk ? Math.max(sz, h2 - 3) : 23}"/><w:szCs w:val="${lk ? Math.max(sz, h2 - 3) : 23}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/>
<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:ind w:left="420" w:hanging="240"/></w:pPr></w:style>
</w:styles>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:pStyle w:val="ListBullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Default Extension="gif" ContentType="image/gif"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
${top ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${foot ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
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
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
${top ? '<Relationship Id="rIdTop" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${foot ? '<Relationship Id="rIdFoot" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}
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
    'word/numbering.xml': strToU8(numbering),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'docProps/core.xml': strToU8(core),
    ...(top ? { 'word/header1.xml': strToU8(top) } : {}),
    ...(foot ? { 'word/footer1.xml': strToU8(foot) } : {}),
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
