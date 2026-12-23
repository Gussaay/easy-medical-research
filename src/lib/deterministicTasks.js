// What the app now answers with code instead of asking a model.
//
// The AI router work began with an inventory of every AI call site. The finding
// was that this app already computes its numbers, its counts and its checks in
// plain code: the model is asked to read and write, not to count or to compare
// strings. This list is the honest record of that, one entry per task, with the
// module that owns it and the test that pins it, so the admin page can say how
// many calls are handled without a provider and nobody has to guess.
//
// Adding an entry here means: this task used to be (or would have been) a model
// call, and a module now does it deterministically with a test on its output.

export const DETERMINISTIC_TASKS = [
  { id: 'word-count', en: 'Word counts (whole, without references, main text)', ar: 'عدّ الكلمات (الكل، بدون المراجع، النص الأساسي)', module: 'src/lib/wordcount.js', test: 'src/lib/wordcount.test.js' },
  { id: 'statistics', en: 'The statistics and the plain-language reading of them', ar: 'الإحصاء وقراءته بالعربية الميسّرة', module: 'src/lib/analysisplus.js', test: 'src/lib/analysisplus.test.js' },
  { id: 'reference-matching', en: 'Matching a reference to its index record', ar: 'مطابقة المرجع بسجله في الفهرس', module: 'src/lib/citations.js', test: 'src/lib/citations.test.js' },
  { id: 'format-check', en: 'Format and completeness checks (checklist pass)', ar: 'فحص التنسيق والاكتمال', module: 'src/lib/checklistpass.js', test: 'src/lib/checklistpass.test.js' },
  { id: 'duplicate-detection', en: 'Duplicate detection across the library', ar: 'كشف التكرار في المكتبة', module: 'src/lib/librarysearch.js', test: 'src/lib/librarysearch.test.js' },
  { id: 'diffing', en: 'Diffing a revision against the text it replaced', ar: 'مقارنة النسخة بما قبلها', module: 'src/lib/tracked.js', test: 'src/lib/tracked.test.js' },
  // The writing pipeline's code tier (22 Dec 2026): tasks the split takes off the models.
  { id: 'results-sentences', en: 'Results sentences filled in from the analysis', ar: 'جمل النتائج من التحليل مباشرة', module: 'src/lib/paperWriter.js', test: 'src/lib/writingpipeline.test.js' },
  { id: 'source-ranking', en: 'Choosing the passages a section may cite', ar: 'اختيار المقاطع التي يستشهد بها القسم', module: 'src/lib/paperWriter.js', test: 'src/lib/writingpipeline.test.js' },
  { id: 'citation-support', en: 'Checking each citation against its source', ar: 'مطابقة كل استشهاد بمصدره', module: 'src/lib/writingScore.js', test: 'src/lib/writingpipeline.test.js' },
];

/** How many tasks never touch a provider. */
export const deterministicCount = () => DETERMINISTIC_TASKS.length;
