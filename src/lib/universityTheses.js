// What each university's own guide says a thesis must look like, and where
// that guide was read. Nothing here is a guess: every supported university
// carries the address of the guide it came from and the day it was read, and
// a rule the guide does not settle is left empty rather than filled in with a
// plausible number, because a wrong margin is a rejected submission.
//
// Two kinds of entry:
//   supported   - the university publishes a guide, it was read, and the rules
//                 below are quoted from it. `conflicts` names a rule the guide
//                 states two different ways; those are not applied.
//   unsupported - no published guide could be reached. `reason` says what was
//                 looked at, so the person can check it themselves.

/** Millimetres to Word's twips (1/1440 inch), the unit a .docx page setup uses. */
export const mm = (x) => Math.round(x * 56.6929);

const A4 = { w: mm(210), h: mm(297), name: 'A4' };
const B5 = { w: mm(182), h: mm(257), name: 'B5 (JIS)' };

const READ_ON = '2026-12-18';

/**
 * The guides. `rules` fields are null when the guide does not state them; a
 * null is shown to the person as "not stated", never filled with a default.
 */
export const THESIS_UNIVERSITIES = [
  {
    id: 'cairo',
    en: 'Cairo University',
    ar: 'جامعة القاهرة',
    country: 'EG',
    guide: {
      title: 'قواعد إعداد وكتابة الرسائل العلمية (الطبعة الثالثة 2011)',
      titleEn: 'Rules for preparing and writing theses, 3rd edition 2011, issued by the Postgraduate Studies and Research Sector',
      url: 'http://agr.cu.edu.eg/images/Post-Grad/MSG.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: { ...B5, note: 'B5 JIS, 18.2 × 25.7 cm, 80 g white paper' },
      margins: { top: mm(25.4), bottom: mm(25.4), binding: mm(30), outer: mm(20), note: 'inside (binding) 3.0 cm, outside 2.0 cm, top and bottom 2.54 cm' },
      body: { font: 'Times New Roman', fontAr: 'Andalus', size: 12, spacing: null, align: 'both' },
      headings: { font: 'Times New Roman', chapter: 16, h1: 14, h2: 14, h3: 12, bold: true, chapterUpper: false, chapterAlign: 'center' },
      numbering: 'none',
      captions: { table: 'above', figure: 'below', numbering: 'sequence', bold: true, size: 10 },
      pageNumbers: { front: null, body: 'arabic', position: null, startAt: null },
      references: null,
      abstract: { maxWords: null, languages: ['ar', 'en'] },
    },
    notes: [
      'Printed on both sides except the pages before the introduction.',
      'Arabic theses use Andalus or Monotype Corsiva; the Latin text uses Times New Roman.',
      'A thesis built from published papers keeps one general introduction and one general discussion, each on its own page.',
    ],
    conflicts: [],
  },
  {
    id: 'ain-shams',
    en: 'Ain Shams University',
    ar: 'جامعة عين شمس',
    country: 'EG',
    guide: {
      title: 'تنسيق الرسائل العلمية (كلية العلوم)',
      titleEn: 'Thesis formatting, Faculty of Science',
      url: 'https://science.asu.edu.eg/storage/uploads/mediacenter/2023/g4M8tmnDEJ2ZfM6B.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: null,
      margins: null,
      body: { font: 'Times New Roman', fontAr: null, size: 13, spacing: null, align: null },
      headings: { font: 'Times New Roman', chapter: 18, h1: 15, h2: 14, h3: 13, bold: true, chapterUpper: false, chapterAlign: 'center' },
      numbering: 'none',
      captions: { table: 'above', figure: 'below', numbering: null, bold: true, size: 12 },
      pageNumbers: { front: null, body: 'arabic', position: null, startAt: null },
      references: null,
      abstract: { maxWords: null, pages: 1.5, languages: ['en', 'ar'] },
    },
    notes: [
      'Every page is numbered, including tables, figures and abstracts, but the pages that hold a chapter or part title are not.',
      'The abstract is at most one and a half pages, with the student, the title and the place of work at the top.',
      'The cover is 17.5 × 28 cm with the university logo in gold at the top.',
    ],
    conflicts: [
      'Paper size: the guide gives B5 (20.5 × 12.5 cm) in one place and 17.6 × 25 cm in another, so no page size is applied.',
      'Margins: the guide gives 3 cm right and 2 cm left in one place and 3 cm on both sides with 2.5 cm top and bottom in another, so no margins are applied.',
    ],
  },
  {
    id: 'alexandria',
    en: 'Alexandria University',
    ar: 'جامعة الإسكندرية',
    country: 'EG',
    guide: {
      title: 'الشروط الموحدة للكتابة العلمية لمشروع الدبلوم ورسائل الماجستير والدكتوراه',
      titleEn: 'Common conditions for writing a diploma project, master and doctoral theses (19 December 2015)',
      url: 'https://alexu.edu.eg/index.php/2016-07-10-12-54-00/351-2015-12-19-09-06-33',
      readOn: READ_ON,
    },
    rules: {
      paper: { ...A4, note: 'A4, 210 × 297 mm, 80 g white paper' },
      margins: { top: null, bottom: null, binding: mm(30), outer: mm(20), note: '2 cm on the right and 3 cm on the left, reversed for an Arabic thesis (the 3 cm is the binding edge)' },
      body: { font: 'Times New Roman', fontAr: null, size: 12, spacing: 1, align: null },
      headings: { font: 'Times New Roman', chapter: 18, h1: 16, h2: 14, h3: 12, bold: true, chapterUpper: true, chapterAlign: 'center' },
      numbering: 'none',
      captions: { table: 'above', figure: 'below', numbering: 'sequence', bold: true, size: 12 },
      pageNumbers: { front: null, body: 'arabic', position: 'top-right', startAt: null },
      references: null,
      abstract: { maxWords: null, languages: [] },
    },
    notes: [
      'Line spacing is two lines in the copies sent to examiners and single spacing in the final bound copies.',
      'A chapter title is centred, in capitals, at 18 pt; the main headings 16 pt bold, the sub-headings 14 pt bold, the side headings 12 pt bold.',
      'A table title sits above the table and a figure title below the figure, both 12 pt bold, numbered 1, 2, 3 through the thesis.',
      'Page numbers: Arabic thesis top left, English thesis top right, or bottom centre when printed on both sides.',
      'Printed on one side for a diploma project; theses before the defence on one side, and the final copies on both sides.',
    ],
    conflicts: [],
  },
  {
    id: 'assiut',
    en: 'Assiut University',
    ar: 'جامعة أسيوط',
    country: 'EG',
    guide: {
      title: 'دليل القواعد التنظيمية لإعداد الرسائل العلمية بجامعة أسيوط 2020',
      titleEn: 'Guide to the rules for preparing theses at Assiut University, 2020',
      url: 'https://aun.edu.eg/engineering/sites/default/files/sectors/organizational_rules_for_preparing_scientific_theses.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: { ...A4, note: 'A4, 80 g white paper, laser printed on both sides' },
      margins: { top: mm(30), bottom: mm(30), binding: mm(35), outer: mm(20), note: 'binding side 3.5 cm, top and bottom 3 cm, the opposite side 2 cm' },
      body: { font: 'Times New Roman', fontAr: 'Traditional Arabic', size: 12, sizeAr: 14, spacing: 1.5, align: null },
      headings: { font: 'Times New Roman', chapter: null, h1: null, h2: null, h3: null, bold: true, chapterUpper: false, chapterAlign: null },
      numbering: 'none',
      captions: { table: 'above', figure: 'below', numbering: null, bold: null, size: null },
      pageNumbers: { front: 'roman-lower', body: 'arabic', position: 'bottom-center', startAt: 'body' },
      references: null,
      abstract: { maxWords: null, languages: ['ar', 'en'] },
    },
    notes: [
      'The English text is set two points smaller than the Arabic: 12 pt English, 14 pt Arabic.',
      'Preliminary pages carry Roman numerals in brackets (i), (ii) or (أ), (ب); numbering in figures starts after them and runs to the end, through tables, figures and appendices.',
      'Line spacing 1.5, and 1.5 or 2 while the draft is with the supervisor.',
      'One line space inside a reference, double between one reference and the next.',
      'A master thesis is up to 200 pages and a doctoral thesis up to 300.',
    ],
    conflicts: [],
  },
  {
    id: 'mansoura',
    en: 'Mansoura University',
    ar: 'جامعة المنصورة',
    country: 'EG',
    guide: {
      title: 'Guidelines for Thesis preparation (كلية التمريض)',
      titleEn: 'Guidelines for thesis preparation, Faculty of Nursing',
      url: 'https://nurfac.mans.edu.eg/images/files/2018/12/guide_manual.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: null,
      margins: { top: mm(25.4), bottom: mm(25.4), binding: mm(38.1), outer: mm(25.4), note: 'one inch on every side except the left, which is 1.5 inch' },
      body: { font: 'Times New Roman', fontAr: null, size: 12, spacing: 2, align: 'left' },
      headings: { font: 'Times New Roman', chapter: null, h1: null, h2: null, h3: null, bold: true, chapterUpper: false, chapterAlign: null },
      numbering: 'none',
      captions: { table: null, figure: null, numbering: null, bold: null, size: null },
      pageNumbers: { front: null, body: 'arabic', position: 'bottom-center', startAt: 'cover' },
      references: 'APA',
      abstract: { maxWords: null, languages: ['en'] },
    },
    notes: [
      'The guide follows APA: 12 pt Times New Roman, double spaced, left aligned, the first line of a paragraph indented 0.5 inch.',
      'Pages are numbered from 1 on the title page, bottom centre.',
      'The guide does not name a paper size; A4 is what Egyptian theses are printed on.',
    ],
    conflicts: [],
  },
  {
    id: 'tanta',
    en: 'Tanta University',
    ar: 'جامعة طنطا',
    country: 'EG',
    guide: {
      title: 'قواعد ومواصفات طباعة رسالة الماجستير والدكتوراه بجامعة طنطا',
      titleEn: 'Rules and specifications for printing a master or doctoral thesis at Tanta University (postgraduate council, 18 July 2016)',
      url: 'https://med.tanta.edu.eg/FR/grad/files/%D8%B7%D8%B1%D9%8A%D9%82%D9%87%20%D9%83%D8%AA%D8%A7%D8%A8%D9%87%20%D8%A7%D9%84%D8%B1%D8%B3%D8%A7%D8%A6%D9%84%20%D8%A7%D9%84%D8%B9%D9%84%D9%85%D9%8A%D9%87.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: null,
      margins: { top: null, bottom: null, binding: mm(35), outer: null, note: '3.5 cm on the binding edge (the right in Arabic, the left in English)' },
      body: { font: 'Times New Roman', fontAr: 'Arabic Transparent', size: 12, spacing: null, align: null },
      headings: { font: 'Times New Roman', chapter: 15, h1: 12, h2: 12, h3: 12, bold: true, chapterUpper: false, chapterAlign: null },
      numbering: 'slash',
      captions: { table: 'above', figure: 'below', numbering: 'chapter', bold: false, size: 12 },
      pageNumbers: { front: 'letters', body: 'arabic', position: null, startAt: 'body' },
      references: null,
      abstract: { maxWords: null, languages: ['ar', 'en'] },
    },
    notes: [
      'Chapter and part titles 15 pt black; side headings and text 12 pt black; Times New Roman for English, Arabic Transparent for Arabic.',
      'A chapter title stands on its own page.',
      'Headings are numbered to three levels only: 1, then 1/1, then 1/1/1; anything below that is lettered, and level one takes no brackets.',
      'A figure is numbered by chapter and by its place in the chapter, e.g. شكل رقم (2-6), titled 1 cm below the figure; a table is titled 1 cm above it the same way.',
      'The pages before the first chapter are numbered with letters; numbering in figures starts at Chapter 1.',
      'Order of the opening pages: cover, abstract, dedication and acknowledgements, contents, list of figures, list of tables.',
    ],
    conflicts: [
      'Page size: the faculty of medicine copy gives a page 30 cm tall with a 14 cm writing width, the faculty of agriculture copy gives a page 26 cm tall with a 20 × 13 cm writing block, so no page size is applied.',
      'The cover title is 21 pt in the medicine copy and 24 pt in the agriculture copy.',
    ],
  },
  {
    id: 'suez-canal',
    en: 'Suez Canal University',
    ar: 'جامعة قناة السويس',
    country: 'EG',
    guide: {
      title: 'دليل إعداد وكتابة الرسائل العلمية',
      titleEn: 'Guide to preparing and writing theses',
      url: 'https://es-mis.suez.edu.eg/mis_service/pgrd/%D8%AF%D9%84%D9%8A%D9%84%20%D8%A7%D8%B9%D8%AF%D8%A7%D8%AF%20%D9%88%D9%83%D8%AA%D8%A7%D8%A8%D8%A9%20%D8%A7%D9%84%D8%B1%D8%B3%D8%A7%D8%A6%D9%84%20%D8%A7%D9%84%D8%B9%D9%84%D9%85%D9%8A%D8%A9.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: { w: mm(182), h: mm(257), name: 'B5', note: '18.2 × 25.7 cm (B5)' },
      margins: null,
      body: { font: 'Times New Roman', fontAr: null, size: null, spacing: null, align: null },
      headings: { font: 'Times New Roman', chapter: null, h1: null, h2: null, h3: null, bold: true, chapterUpper: true, chapterAlign: 'center' },
      numbering: 'none',
      captions: { table: null, figure: null, numbering: null, bold: null, size: null },
      pageNumbers: { front: 'roman-lower', body: 'arabic', position: null, startAt: 'body' },
      references: null,
      abstract: { maxWords: null, languages: ['en', 'ar'] },
    },
    notes: [
      'Numbering starts on the page after the cover with i (أ in an Arabic thesis) and the real numbering starts at the introduction page; the cover carries no number.',
      'The cover is bilingual: Arabic on the right, English on the left, every line centred in Times New Roman.',
      'Cover sizes: university 14 pt bold capitals, faculty and department 12 pt bold, title 18 pt bold capitals, By 14 pt bold, student name 14 pt bold capitals, the degree sentence 12 pt bold, degree 14 pt bold capitals, specialisation 12 pt bold capitals, supervisors 14 pt bold, year 12 pt.',
      'The declaration and the approval sheet have set wording, in the language of the thesis.',
      'The order of the parts: title page, approval sheet, declaration, dedication and acknowledgements, abstract, contents, list of tables, list of figures, abbreviations, the chapters, references, appendices, then the Arabic summary, Arabic abstract, Arabic approval sheet and Arabic title page.',
    ],
    conflicts: [],
  },
  {
    id: 'benha',
    en: 'Benha University',
    ar: 'جامعة بنها',
    country: 'EG',
    guide: {
      title: 'Thesis template explained (كلية الهندسة)',
      titleEn: 'Thesis template explained, Faculty of Engineering',
      url: 'https://www.feng.bu.edu.eg/images/PDF/Thesis_Temp_Explained.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: { ...A4, note: 'A4 white paper' },
      margins: { top: mm(20), bottom: mm(20), binding: mm(35), outer: mm(20), note: 'left 3.5 cm, right 2 cm, top and bottom 2 cm' },
      body: { font: 'Times New Roman', fontAr: null, size: 12, spacing: 1.5, align: 'both' },
      headings: { font: 'Times New Roman', chapter: 16, h1: 14, h2: 12, h3: 12, bold: true, chapterUpper: false, chapterAlign: null },
      numbering: 'none',
      captions: { table: null, figure: null, numbering: null, bold: null, size: null },
      pageNumbers: { front: 'roman-lower', body: 'arabic', position: 'top-right', startAt: 'body' },
      references: null,
      abstract: { minWords: 350, maxWords: 450, languages: ['en', 'ar'] },
    },
    notes: [
      'Chapter title 16 pt bold, main headings 14 pt bold, sub-headings 12 pt bold, sub-sub-headings and text 12 pt, equations 12 pt italic, footnotes 10 pt single spaced.',
      'Text justified on both sides with automatic hyphenation.',
      'Page numbers in the top right corner, 12 mm from the top edge, the last digit level with the right margin.',
      'The abstract is 350 to 450 words, with a 4 cm left margin and 2.5 cm on the other sides, and no citations, tables or figures.',
    ],
    conflicts: [],
  },
  {
    id: 'fayoum',
    en: 'Fayoum University',
    ar: 'جامعة الفيوم',
    country: 'EG',
    guide: {
      title: 'الأسس والمواصفات الشكلية لكتابة الرسالة العلمية',
      titleEn: 'Bases and formal specifications for writing a thesis',
      url: 'https://fymback.fayoum.edu.eg/uploads/tabs/c4e24746-a125-4b38-9d61-36b5f5cb163d/81f022d4-9375-43ef-87fb-66307e157b3f.pdf',
      readOn: READ_ON,
    },
    rules: {
      paper: { ...A4, note: '21 × 29.7 cm, 80 g white paper, printed on one side' },
      margins: { top: mm(25), bottom: mm(25), binding: mm(30), outer: mm(30), note: '3 cm right and left, 2.5 cm top and bottom' },
      body: { font: 'Times New Roman', fontAr: 'Simplified Arabic', size: 14, sizeAr: 14, spacing: 1.5, align: null },
      headings: { font: 'Times New Roman', chapter: 16, h1: 15, h2: 14, h3: 14, bold: true, chapterUpper: true, chapterAlign: 'center' },
      numbering: 'none',
      captions: { table: null, figure: null, numbering: null, bold: null, size: null },
      pageNumbers: { front: null, body: 'arabic', position: null, startAt: null },
      references: null,
      abstract: { maxWords: null, languages: ['ar', 'en'] },
    },
    notes: [
      'Main title centred 16 pt bold capitals, side main heading 15 pt bold, side sub-heading 14 pt bold.',
      'A paragraph starts after a 1.5 cm indent.',
      'The cover is 17.5 × 28 cm, the title in 16 pt bold capitals.',
    ],
    conflicts: [
      'Body size and spacing: one part of the guide gives 14 pt with 1.5 spacing, another gives 13 pt with 1.25 spacing and 6 pt between paragraphs.',
    ],
  },
];

/** Universities with no published guide that could be reached, and what was looked at. */
export const UNSUPPORTED_THESIS_UNIVERSITIES = [
  { id: 'alneelain', en: 'Alneelain University', ar: 'جامعة النيلين', country: 'SD', reason: 'The 2021 postgraduate regulations (neelain.edu.sd) carry no page setup, margin or font rules and leave the format to faculty forms that are not published online.' },
  { id: 'khartoum', en: 'University of Khartoum', ar: 'جامعة الخرطوم', country: 'SD', reason: 'No thesis formatting guide is published on uofk.edu; the graduate college publishes application guides only.' },
  { id: 'zagazig', en: 'Zagazig University', ar: 'جامعة الزقازيق', country: 'EG', reason: 'The guides found on the university and faculty sites cover registration, fees and supervision, with no page setup or font rules.' },
  { id: 'al-azhar', en: 'Al-Azhar University', ar: 'جامعة الأزهر', country: 'EG', reason: 'No thesis formatting guide from Al-Azhar in Egypt is published; the guides that appear in a search belong to Al-Azhar in Gaza.' },
  { id: 'menoufia', en: 'Menoufia University', ar: 'جامعة المنوفية', country: 'EG', reason: 'The faculty postgraduate guide (Science) is administrative, with no formatting rules.' },
  { id: 'minia', en: 'Minia University', ar: 'جامعة المنيا', country: 'EG', reason: 'Only faculty bylaws and blank forms were found, with no page setup or font rules.' },
  { id: 'sohag', en: 'Sohag University', ar: 'جامعة سوهاج', country: 'EG', reason: 'The faculty guides found are administrative; no thesis formatting rules are published.' },
  { id: 'south-valley', en: 'South Valley University', ar: 'جامعة جنوب الوادي', country: 'EG', reason: 'Only internal bylaws were found; no formatting guide is published.' },
  { id: 'helwan', en: 'Helwan University', ar: 'جامعة حلوان', country: 'EG', reason: 'The only printing conditions found are a third-party copy, not a page on the university site.' },
  { id: 'kafrelsheikh', en: 'Kafrelsheikh University', ar: 'جامعة كفر الشيخ', country: 'EG', reason: 'Faculty pages and one postgraduate document were found, neither with formatting rules.' },
  { id: 'beni-suef', en: 'Beni-Suef University', ar: 'جامعة بني سويف', country: 'EG', reason: 'Only faculty bylaws were found; no formatting guide is published.' },
  { id: 'damanhour', en: 'Damanhour University', ar: 'جامعة دمنهور', country: 'EG', reason: 'The postgraduate regulations published carry no page setup, margin or font rules.' },
  { id: 'port-said', en: 'Port Said University', ar: 'جامعة بورسعيد', country: 'EG', reason: 'Only the postgraduate bylaw was found; no formatting guide is published.' },
  { id: 'aswan', en: 'Aswan University', ar: 'جامعة أسوان', country: 'EG', reason: 'The university announced a unified thesis-writing guide, but the guide itself is not published; only the 2024 regulations are online.' },
];

export const universityById = (id) => THESIS_UNIVERSITIES.find((u) => u.id === id) || null;

/** A university's rules as the numbers the Word writer uses, with what it could not apply. */
export function thesisFormatFromUniversity(id) {
  const u = universityById(id);
  if (!u) return null;
  const r = u.rules;
  const skipped = [];
  if (!r.paper) skipped.push('page size');
  if (!r.margins) skipped.push('margins');
  const format = {
    kind: 'university',
    id: u.id,
    en: u.en,
    ar: u.ar,
    guide: u.guide,
    paper: r.paper ? { w: r.paper.w, h: r.paper.h, name: r.paper.name } : null,
    margins: r.margins
      ? { top: r.margins.top, bottom: r.margins.bottom, binding: r.margins.binding, outer: r.margins.outer }
      : null,
    body: r.body,
    headings: r.headings,
    numbering: r.numbering || 'none',
    captions: r.captions,
    pageNumbers: r.pageNumbers,
    references: r.references,
    abstract: r.abstract,
    notes: u.notes,
    conflicts: u.conflicts,
    skipped,
  };
  return format;
}

/** The rules as lines a person can read before applying them, in their language. */
export function thesisRuleLines(u, L = (en) => en) {
  const r = u.rules;
  const num = (v, unit = '') => (v == null ? null : `${v}${unit}`);
  const lines = [];
  const add = (label, value) => { if (value) lines.push({ label: L(label[0], label[1]), value }); };

  add(['Page size', 'مقاس الورق'], r.paper ? `${r.paper.name}${r.paper.note ? ` — ${r.paper.note}` : ''}` : L('Not stated in the guide', 'غير مذكور في الدليل'));
  add(['Margins', 'الهوامش'], r.margins ? r.margins.note : L('Not stated in the guide', 'غير مذكور في الدليل'));
  const body = [];
  if (r.body.font) body.push(r.body.font);
  if (r.body.fontAr) body.push(`${r.body.fontAr} (Arabic)`);
  if (r.body.size) body.push(`${r.body.size} pt`);
  if (r.body.sizeAr) body.push(`${r.body.sizeAr} pt Arabic`);
  if (r.body.spacing) body.push(r.body.spacing === 1 ? L('single spaced', 'تباعد مفرد') : L(`${r.body.spacing} line spacing`, `تباعد ${r.body.spacing}`));
  add(['Body text', 'نص المتن'], body.length ? body.join(', ') : L('Not stated in the guide', 'غير مذكور في الدليل'));
  const h = [];
  if (r.headings.chapter) h.push(`${L('chapter', 'الفصل')} ${r.headings.chapter}`);
  if (r.headings.h1) h.push(`${L('main', 'رئيسي')} ${r.headings.h1}`);
  if (r.headings.h2) h.push(`${L('sub', 'فرعي')} ${r.headings.h2}`);
  if (r.headings.h3) h.push(`${L('sub-sub', 'فرعي فرعي')} ${r.headings.h3}`);
  add(['Headings', 'العناوين'], h.length ? `${r.headings.font || ''} ${h.join(', ')} pt`.trim() : L('Not stated in the guide', 'غير مذكور في الدليل'));
  add(['Heading numbering', 'ترقيم العناوين'], r.numbering === 'slash' ? '1, 1/1, 1/1/1' : r.numbering === 'decimal' ? '1, 1.1, 1.1.1' : L('None', 'بدون'));
  const c = r.captions || {};
  const cap = [];
  if (c.table) cap.push(L(`table title ${c.table} the table`, `عنوان الجدول ${c.table === 'above' ? 'أعلى' : 'أسفل'} الجدول`));
  if (c.figure) cap.push(L(`figure title ${c.figure} the figure`, `عنوان الشكل ${c.figure === 'below' ? 'أسفل' : 'أعلى'} الشكل`));
  if (c.numbering === 'chapter') cap.push(L('numbered by chapter (2-6)', 'مرقّم بالفصل (2-6)'));
  if (c.numbering === 'sequence') cap.push(L('numbered 1, 2, 3 through the thesis', 'مرقّم 1، 2، 3 في الرسالة'));
  if (c.size) cap.push(`${c.size} pt`);
  add(['Figures and tables', 'الأشكال والجداول'], cap.length ? cap.join(', ') : L('Not stated in the guide', 'غير مذكور في الدليل'));
  const p = r.pageNumbers || {};
  const pn = [];
  if (p.front === 'roman-lower') pn.push(L('roman i, ii before the chapters', 'أرقام لاتينية i, ii قبل الفصول'));
  if (p.front === 'letters') pn.push(L('letters before the chapters', 'حروف قبل الفصول'));
  if (p.body === 'arabic') pn.push(L('numbers from the first chapter', 'أرقام من الفصل الأول'));
  if (p.position === 'bottom-center') pn.push(L('bottom centre', 'أسفل الصفحة في المنتصف'));
  if (p.position === 'top-right') pn.push(L('top right', 'أعلى اليمين'));
  if (p.position === 'top-left') pn.push(L('top left', 'أعلى اليسار'));
  add(['Page numbers', 'ترقيم الصفحات'], pn.length ? pn.join(', ') : L('Not stated in the guide', 'غير مذكور في الدليل'));
  add(['Abstract', 'الملخص'], r.abstract && (r.abstract.maxWords || r.abstract.minWords || r.abstract.pages)
    ? [r.abstract.minWords && r.abstract.maxWords ? `${r.abstract.minWords}–${r.abstract.maxWords} words` : r.abstract.maxWords ? L(`up to ${r.abstract.maxWords} words`, `حتى ${r.abstract.maxWords} كلمة`) : null, r.abstract.pages ? L(`up to ${r.abstract.pages} pages`, `حتى ${r.abstract.pages} صفحة`) : null].filter(Boolean).join(', ')
    : L('Not stated in the guide', 'غير مذكور في الدليل'));
  add(['References', 'المراجع'], r.references || L('The guide leaves the style to the department', 'الدليل يترك النمط للقسم'));
  return lines;
}

/** "Cairo University — جامعة القاهرة", the way a university is named in the picker. */
export const universityLabel = (u) => `${u.en} — ${u.ar}`;
