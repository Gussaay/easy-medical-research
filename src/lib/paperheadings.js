// One vocabulary for manuscript sections, tracked editing, outlines and word counts.
export const HEADINGS = [
  ['abstract', /^(structured\s+)?abstract$|^(executive )?summary$/],
  ['keywords', /^key\s*words?$|^الكلمات المفتاحية$|^كلمات مفتاحية$|^الكلمات الدالة$/],
  // A literature review is a chapter of its own in his field, and it was being
  // counted as unnamed body text (owner, 18 Dec 2026). It is a section like any
  // other, so it goes in the section model and not in the matcher.
  ['literature', /^(literature review|review of (the )?literature|literature)$|^مراجعه الادبيات$|^الدراسات السابقة$/],
  ['introduction', /^(introduction|background)$|^المقدمه$|^مقدمه$|^تمهيد$|^التمهيد$|^خلفيه$|^الخلفيه$/],
  ['problem', /^(problem statement|statement of the problem|(study |research )problem)$|^مشكله البحث$|^المشكله$/],
  ['rationale', /^((study |research )?(rationale|justification)|significance of (the|this) (study|research)$)/],
  ['objectives', /^((the |main |study |research )*(research questions?|study questions?|hypothes[ie]s)|aims?|objectives?|research objectives|study objectives|aims and objectives)$|^الاهداف$|^اهداف الدراسه$|^اهداف البحث$/],
  ['methods', /^(methods?|materials and methods|methodology|patients and methods|subjects and methods|research methodology|study design)$|^المنهجيه$|^منهجيه البحث$|^منهج البحث$|^طرق البحث$|^المواد والطرق$|^المواد$|^المنهج$/],
  ['results', /^(results?|findings|results and analysis|analysis and results)$|^النتائج$|^نتائج الدراسه$/],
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
export function matchHeading(head) {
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

export const cleanHeading = (line) => String(line || '').toLowerCase()
  .replace(/^chapter\s*\(?\s*(?:[\divx]+|one|two|three|four|five|six|seven|eight|nine|ten)\s*\)?\s*[:.\-–]?\s*/, '')
  .replace(/^(\d+(\.\d+)*[.)]?|[ivx]+[.)])\s+/, '')
  .replace(/[:.]$/, '').trim();

// Exact section labels only, not a mention in ordinary prose. Keywords
// and abstract may be typed on the same line as their value.
export function sectionHeadingId(line) {
  const label = String(line || '').trim();
  if (!label) return '';
  if (/^(key\s*words?|الكلمات المفتاحية|الكلمات الدالة)\s*[:：—-]/i.test(label)) return 'keywords';
  if (/^abstract\s*[:：—-]\s*\S/i.test(label)) return 'abstract';
  if (label.split(/\s+/).length > 10 || /\.{3,}|…/.test(label)) return '';
  return matchHeading(cleanHeading(label))?.[0] || '';
}
