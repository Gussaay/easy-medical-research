// The response letter: one row per supervisor comment, the words it points at,
// and either the edit that was made or the reason it was not.
//
// It is a Word file because that is what goes back to the supervisor, and it
// carries the SHA-256 of the reviewed file and of the delivered one, so the
// letter and the tracked file cannot drift apart: the hash is the receipt.

import { zipSync } from 'fflate';
import { escapeText } from './xml.ts';
import type { RoundReceipt, RoundRow } from './round.ts';

export type LetterMeta = {
  fileName: string;
  date: Date;
  student?: string;
  language?: 'ar' | 'en';
};

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

const FONT = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>';

function run(text: string, opts: { bold?: boolean; size?: number; latin?: boolean } = {}): string {
  const size = opts.size ?? 22;
  const rtl = ARABIC.test(text) ? '<w:rtl/>' : '';
  const bold = opts.bold ? '<w:b/><w:bCs/>' : '';
  return `<w:r><w:rPr>${FONT}${bold}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${rtl}</w:rPr><w:t xml:space="preserve">${escapeText(text)}</w:t></w:r>`;
}

function para(text: string, opts: { bold?: boolean; size?: number; center?: boolean; bidi?: boolean; spaceAfter?: number } = {}): string {
  const props = `${opts.bidi === false ? '' : '<w:bidi/>'}<w:jc w:val="${opts.center ? 'center' : 'both'}"/>`
    + `<w:spacing w:after="${opts.spaceAfter ?? 80}" w:line="264" w:lineRule="auto"/>`;
  return `<w:p><w:pPr>${props}</w:pPr>${text ? run(text, opts) : ''}</w:p>`;
}

function cell(inner: string, width: number): string {
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:start w:w="80" w:type="dxa"/><w:end w:w="80" w:type="dxa"/></w:tcMar></w:tcPr>${inner}</w:tc>`;
}

function cellText(parts: { text: string; bold?: boolean; size?: number }[]): string {
  if (!parts.length) return para('', { size: 20, spaceAfter: 0 });
  const inner = parts.map((p, i) => run(p.text, { bold: p.bold, size: p.size ?? 20 }) + (i < parts.length - 1 ? '<w:r><w:br/></w:r>' : '')).join('');
  return `<w:p><w:pPr><w:bidi/><w:jc w:val="both"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>${inner}</w:p>`;
}

const OUTCOME = {
  ar: {
    title: 'خطاب الرد على ملاحظات المشرف',
    file: 'الملف',
    date: 'التاريخ',
    supervisor: 'المشرف',
    student: 'الباحث',
    summary: (r: RoundReceipt) => `عدد الملاحظات: ${r.comments}. طُبِّق منها: ${r.applied}. لم تُطبَّق بسبب مكتوب: ${r.reasons}. رفض المحرك: ${r.refused}. لم يُحسم: ${r.open}.`,
    hashBefore: 'بصمة الملف الذي روجع (SHA-256)',
    hashAfter: 'بصمة الملف المُعاد (SHA-256)',
    hashNote: 'كل تعديل في الملف المُعاد هو أحد القرارات في هذا الخطاب، ويمكن التحقق من التطابق ببصمة الملف.',
    colNumber: 'م',
    colComment: 'الملاحظة',
    colAnchored: 'النص المُشار إليه',
    colDecision: 'القرار',
    applied: 'طُبِّق التعديل',
    reason: 'لم يُطبَّق، والسبب',
    refused: 'لم يُطبَّق، رفض المحرك',
    open: 'لم يُحسم بعد',
    none: '—',
    noComments: 'لا توجد ملاحظات في هذا الملف.',
    closing: 'أُعِدّ هذا الخطاب من الملف نفسه: الملاحظات ونصوصها كما وردت فيه، والقرارات كما اتُّخذت.',
  },
  en: {
    title: 'Response to supervisor comments',
    file: 'File',
    date: 'Date',
    supervisor: 'Supervisor',
    student: 'Author',
    summary: (r: RoundReceipt) => `${r.comments} comments: ${r.applied} applied, ${r.reasons} not applied with a written reason, ${r.refused} refused by the engine, ${r.open} still open.`,
    hashBefore: 'SHA-256 of the file reviewed',
    hashAfter: 'SHA-256 of the file returned',
    hashNote: 'Every change in the returned file is one of the decisions in this letter, and the hash shows the two match.',
    colNumber: 'No.',
    colComment: 'Comment',
    colAnchored: 'Text it points at',
    colDecision: 'Decision',
    applied: 'Edit applied',
    reason: 'Not applied, with the reason',
    refused: 'Not applied, refused by the engine',
    open: 'Not decided yet',
    none: '—',
    noComments: 'This file carries no comments.',
    closing: 'This letter was made from the file itself: the comments and the words they point at are as they appear in it, and the decisions are the ones taken.',
  },
};

function shortDate(value: string, arabic: boolean): string {
  const raw = String(value || '');
  const when = raw ? new Date(raw) : null;
  if (!when || Number.isNaN(when.getTime())) return raw;
  const iso = when.toISOString().slice(0, 10);
  return arabic ? iso : iso;
}

/** Build the .docx of the response letter. */
export function responseLetter(input: {
  rows: RoundRow[];
  receipt: RoundReceipt;
  meta: LetterMeta;
}): Uint8Array {
  const arabic = (input.meta.language ?? 'ar') === 'ar';
  const T = OUTCOME[arabic ? 'ar' : 'en'];
  const { rows, receipt, meta } = input;

  const authors = [...new Set(rows.map((r) => r.comment.author).filter(Boolean))];
  const widths = [640, 2800, 2400, 3760];

  const head = [
    `<w:p><w:pPr><w:pStyle w:val="Title"/><w:bidi/><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr>${run(T.title, { bold: true, size: 32 })}</w:p>`,
    para(`${T.file}: ${meta.fileName}`, { size: 20 }),
    para(`${T.date}: ${meta.date.toISOString().slice(0, 10)}`, { size: 20 }),
  ];
  if (authors.length) head.push(para(`${T.supervisor}: ${authors.join('، ')}`, { size: 20 }));
  if (meta.student) head.push(para(`${T.student}: ${meta.student}`, { size: 20 }));
  head.push(para(T.summary(receipt), { bold: true, size: 20 }));
  head.push(para(`${T.hashBefore}: ${receipt.before}`, { size: 18, bidi: false }));
  if (receipt.after) head.push(para(`${T.hashAfter}: ${receipt.after}`, { size: 18, bidi: false }));
  head.push(para(T.hashNote, { size: 18 }));

  const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>`
    + cell(cellText([{ text: T.colNumber, bold: true }]), widths[0])
    + cell(cellText([{ text: T.colComment, bold: true }]), widths[1])
    + cell(cellText([{ text: T.colAnchored, bold: true }]), widths[2])
    + cell(cellText([{ text: T.colDecision, bold: true }]), widths[3])
    + '</w:tr>';

  const body = rows.map((row) => {
    const comment = [
      { text: `${row.comment.author || '—'} · ${shortDate(row.comment.date, arabic)}`, bold: true },
      { text: row.comment.text || T.none },
    ];
    const anchored = row.comment.anchoredText ? [{ text: row.comment.anchoredText }] : [{ text: T.none }];
    let decision: { text: string; bold?: boolean }[];
    if (row.outcome === 'applied' && row.newText) {
      decision = [{ text: T.applied, bold: true }, { text: row.newText }];
    } else if (row.outcome === 'reason') {
      decision = [{ text: T.reason, bold: true }, { text: row.reason || T.none }];
    } else if (row.outcome === 'refused') {
      decision = [{ text: T.refused, bold: true }, { text: row.message || row.code || T.none }];
    } else {
      decision = [{ text: T.open, bold: true }];
    }
    return `<w:tr>`
      + cell(cellText([{ text: String(row.number) }]), widths[0])
      + cell(cellText(comment), widths[1])
      + cell(cellText(anchored), widths[2])
      + cell(cellText(decision), widths[3])
      + '</w:tr>';
  }).join('');

  const table = rows.length
    ? `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:bidiVisual/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/></w:tblPr>`
      + `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${headerRow}${body}</w:tbl>`
    : para(T.noComments);

  const documentXml = `${XML}<w:document xmlns:w="${W}"><w:body>${head.join('')}${table}`
    + `${para(T.closing, { size: 18 })}`
    + `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/><w:bidi/><w:docGrid w:linePitch="360"/></w:sectPr>`
    + `</w:body></w:document>`;

  const stylesXml = `${XML}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>${FONT}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB" w:bidi="ar-EG"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:left w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:right w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="808080"/></w:tblBorders></w:tblPr></w:style></w:styles>`;

  const contentTypes = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  const rels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

  const core = `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeText(T.title)}</dc:title><dc:creator>Easy Research Assistant</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${meta.date.toISOString()}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${meta.date.toISOString()}</dcterms:modified></cp:coreProperties>`;

  const enc = new TextEncoder();
  return zipSync({
    '[Content_Types].xml': enc.encode(contentTypes),
    '_rels/.rels': enc.encode(rels),
    'docProps/core.xml': enc.encode(core),
    'word/document.xml': enc.encode(documentXml),
    'word/styles.xml': enc.encode(stylesXml),
  }, { level: 6, mtime: meta.date });
}
