// Build the Arabic fixture the write-back tests run on.
//
// It is deliberately hard: right-to-left paragraphs with embedded English and
// Latin numbers, a numbered heading, a bidiVisual table with captions, two
// tracked changes that are already in the file, a hyperlink, a PAGE field, a
// Word comment with a real range anchor, and a reference list. Every feature
// here is one the write-back must carry through untouched.
//
// Run: node scripts/make-writeback-fixture.mjs
// Writes: tests/fixtures/arabic-thesis-supervisor.docx

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, '../tests/fixtures/arabic-thesis-supervisor.docx');

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const ARABIC_RPR = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:bidi="ar-EG"/></w:rPr>';
const BOLD_RPR = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:bCs/><w:rtl/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>';
const HEADING_RPR = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:bCs/><w:rtl/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>';
const LATIN_RPR = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>';

const run = (text, rpr = ARABIC_RPR) => `<w:r>${rpr}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (props, inner) => `<w:p><w:pPr>${props}</w:pPr>${inner}</w:p>`;

const body = [
  // 1. Title
  para(
    '<w:pStyle w:val="Title"/><w:bidi/><w:jc w:val="center"/>',
    run('تأثير التغذية التكميلية على نمو الأطفال دون سن الثانية', '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>'),
  ),
  // 2. Numbered heading
  para(
    '<w:pStyle w:val="Heading1"/><w:bidi/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
    run('مقدمة', HEADING_RPR),
  ),
  // 3. Body paragraph: bold lead-in, Arabic with an embedded English term and
  //    Latin numbers. The one-word correction target.
  para(
    '<w:bidi/><w:jc w:val="both"/><w:spacing w:after="120" w:line="276" w:lineRule="auto"/>',
    run('النتائج: ', BOLD_RPR)
      + run('أظهرت النتائج أن 68% من الأطفال (n = 212) استجابوا للعلاج خلال 48 ساعة، وسُجّل تحسّن ملحوظ في مؤشر الوزن/العمر (WAZ).'),
  ),
  // 4. Paragraph carrying a Word comment with a real range anchor.
  para(
    '<w:bidi/><w:jc w:val="both"/>',
    run('تم جمع البيانات باستخدام ')
      + '<w:commentRangeStart w:id="1"/>'
      + run('استبيان مُعتمد')
      + '<w:commentRangeEnd w:id="1"/>'
      + `<w:r>${ARABIC_RPR}<w:commentReference w:id="1"/></w:r>`
      + run(' وزّعه فريق البحث في مركز ودمدني.'),
  ),
  // 5. Hyperlink paragraph.
  para(
    '<w:bidi/><w:jc w:val="both"/>',
    run('راجع معايير النمو في ')
      + '<w:commentRangeStart w:id="4"/>'
      + '<w:hyperlink r:id="rId4" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:rtl/></w:rPr><w:t>دليل منظمة الصحة العالمية</w:t></w:r></w:hyperlink>'
      + '<w:commentRangeEnd w:id="4"/>'
      + `<w:r>${ARABIC_RPR}<w:commentReference w:id="4"/></w:r>`
      + run(' قبل تفسير المؤشرات.'),
  ),
  // 6. Complex PAGE field.
  para(
    '<w:bidi/><w:jc w:val="center"/>',
    run('الصفحة ')
      + '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
      + '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
      + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
      + run('3')
      + '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
      + run(' من 24'),
  ),
  // 7. Pre-existing tracked insertion by the supervisor.
  para(
    '<w:bidi/><w:jc w:val="both"/>',
    run('أُجريت الدراسة في مستشفى ودمدني التعليمي')
      + '<w:ins w:id="101" w:author="د. حسن" w:date="2026-12-10T09:15:00Z">'
      + `${run(' خلال الفترة من يناير إلى مارس 2025')}</w:ins>`
      + run('.'),
  ),
  // 8. Pre-existing tracked deletion by the supervisor.
  para(
    '<w:bidi/><w:jc w:val="both"/>',
    run('وقد تم استبعاد ')
      + '<w:del w:id="102" w:author="د. حسن" w:date="2026-12-10T09:18:00Z">'
      + `<w:r>${ARABIC_RPR}<w:delText xml:space="preserve">الأطفال الذين يعانون من</w:delText></w:r></w:del>`
      + run(' الحالات المصابة بأمراض مزمنة أو تشوهات خلقية.'),
  ),
  // 9. Caption, bidiVisual table, caption.
  para(
    '<w:pStyle w:val="Caption"/><w:bidi/><w:jc w:val="center"/>',
    run('جدول ١: توزيع العينة حسب العمر والجنس', '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'),
  ),
  [
    '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:bidiVisual/><w:tblW w:w="0" w:type="auto"/><w:jc w:val="center"/></w:tblPr>',
    '<w:tblGrid><w:gridCol w:w="2800"/><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/></w:tblGrid>',
    '<w:tr><w:trPr><w:tblHeader/></w:trPr>',
    '<w:tc><w:tcPr><w:tcW w:w="2800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('الفئة', BOLD_RPR)) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('العدد', BOLD_RPR)) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('النسبة', BOLD_RPR)) + '</w:tc>',
    '</w:tr>',
    '<w:tr>',
    '<w:tc><w:tcPr><w:tcW w:w="2800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/>', run('6–12 شهراً')) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('112')) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', '<w:commentRangeStart w:id="2"/>' + run('52.8%') + '<w:commentRangeEnd w:id="2"/>' + `<w:r>${ARABIC_RPR}<w:commentReference w:id="2"/></w:r>`) + '</w:tc>',
    '</w:tr>',
    '<w:tr>',
    '<w:tc><w:tcPr><w:tcW w:w="2800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/>', run('13–24 شهراً')) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('100')) + '</w:tc>',
    '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>' + para('<w:bidi/><w:jc w:val="center"/>', run('47.2%')) + '</w:tc>',
    '</w:tr>',
    '</w:tbl>',
  ].join(''),
  para(
    '<w:pStyle w:val="Caption"/><w:bidi/><w:jc w:val="center"/>',
    run('المصدر: بيانات الدراسة، 2025.', '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'),
  ),
  // 10. Reference list.
  para(
    '<w:pStyle w:val="Heading1"/><w:bidi/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
    run('المراجع', HEADING_RPR),
  ),
  para(
    '<w:jc w:val="left"/><w:ind w:left="360" w:hanging="360"/>',
    run('1. WHO. Child growth standards: length/height-for-age, weight-for-age. Geneva: World Health Organization; 2006.', LATIN_RPR),
  ),
  para(
    '<w:jc w:val="left"/><w:ind w:left="360" w:hanging="360"/>',
    run('2. de Onis M, Borghi E, Arimond M, et al. Prevalence of stunting and overweight. Matern Child Nutr. 2016;12(1):12-26. doi:10.1111/mcn.12222', LATIN_RPR)
      + `<w:r>${LATIN_RPR}<w:commentReference w:id="3"/></w:r>`,
  ),
  para(
    '<w:bidi/><w:jc w:val="both"/><w:ind w:right="360" w:hanging="360"/>',
    run('3. وزارة الصحة الاتحادية. التقرير السنوي لصحة الأم والطفل. الخرطوم: إدارة الرعاية الصحية الأولية؛ 2024.'),
  ),
].join('');

const documentXml = `${XML}<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="w14 w15 wp14"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/><w:bidi/><w:docGrid w:linePitch="360"/></w:sectPr></w:body></w:document>`;

const stylesXml = `${XML}<w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB" w:bidi="ar-EG"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:jc w:val="center"/></w:pPr><w:rPr><w:i/><w:iCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style></w:styles>`;

const numberingXml = `${XML}<w:numbering xmlns:w="${W_NS}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:bidi/><w:ind w:right="360" w:hanging="360"/></w:pPr><w:rPr><w:rtl/></w:rPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2."/><w:lvlJc w:val="left"/><w:pPr><w:bidi/><w:ind w:right="720" w:hanging="360"/></w:pPr><w:rPr><w:rtl/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const commentsXml = `${XML}<w:comments xmlns:w="${W_NS}" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:comment w:id="1" w:author="د. حسن" w:date="2026-12-11T08:30:00Z" w:initials="ح"><w:p w14:paraId="0A1B2C01"><w:r><w:t xml:space="preserve">أي استبيان؟ اذكر المرجع وطريقة قياس الثبات.</w:t></w:r></w:p></w:comment><w:comment w:id="2" w:author="د. حسن" w:date="2026-12-11T08:34:00Z" w:initials="ح"><w:p w14:paraId="0A1B2C02"><w:r><w:t xml:space="preserve">النسبة لا تساوي مجموع الفئتين. راجع الحساب.</w:t></w:r></w:p></w:comment><w:comment w:id="3" w:author="د. عوض" w:date="2026-12-12T10:05:00Z" w:initials="ع"><w:p w14:paraId="0A1B2C03"><w:r><w:t xml:space="preserve">أضف مرجعًا أحدث من 2020 لهذا الرقم.</w:t></w:r></w:p></w:comment><w:comment w:id="4" w:author="د. حسن" w:date="2026-12-12T11:20:00Z" w:initials="ح"><w:p w14:paraId="0A1B2C04"><w:r><w:t xml:space="preserve">الإصدار المذكور قديم. استخدم معايير 2006 المنشورة.</w:t></w:r></w:p></w:comment></w:comments>`;

const commentsExtendedXml = `${XML}<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:commentEx w15:paraId="0A1B2C01" w15:done="0"/><w15:commentEx w15:paraId="0A1B2C02" w15:done="0"/><w15:commentEx w15:paraId="0A1B2C03" w15:done="1"/><w15:commentEx w15:paraId="0A1B2C04" w15:done="0"/></w15:commentsEx>`;

const documentRels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/><Relationship Id="rId5" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.who.int/tools/child-growth-standards" TargetMode="External"/></Relationships>`;

const rootRels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;

const contentTypes = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

const coreXml = `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>رسالة ماجستير — التغذية التكميلية ونمو الأطفال</dc:title><dc:creator>Qusay Eltayeb</dc:creator><cp:lastModifiedBy>د. حسن</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2026-12-01T08:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-11T08:30:00Z</dcterms:modified></cp:coreProperties>`;

const appXml = `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><AppVersion>16.0000</AppVersion></Properties>`;

const parts = {
  '[Content_Types].xml': strToU8(contentTypes),
  '_rels/.rels': strToU8(rootRels),
  'docProps/core.xml': strToU8(coreXml),
  'docProps/app.xml': strToU8(appXml),
  'word/document.xml': strToU8(documentXml),
  'word/_rels/document.xml.rels': strToU8(documentRels),
  'word/styles.xml': strToU8(stylesXml),
  'word/numbering.xml': strToU8(numberingXml),
  'word/comments.xml': strToU8(commentsXml),
  'word/commentsExtended.xml': strToU8(commentsExtendedXml),
};

const fixed = new Date('2026-12-11T08:30:00Z');
const bytes = zipSync(parts, { level: 6, mtime: fixed });
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, bytes);
console.log(`wrote ${outPath} (${bytes.byteLength} bytes)`);
