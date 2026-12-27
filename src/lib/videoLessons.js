// In-app video lessons (Dr Qusay's order, 15 Dec). The section is ready; each
// lesson's video file goes in `src` when it is made. Until then the lesson
// shows its written steps and the page in the app where the step is done.
export const SR_SERIES = {
  id: 'sr7',
  en: 'Systematic review in 7 steps',
  ar: 'المراجعة المنهجية في 7 خطوات',
  lessons: [
    { id: 'pico', en: 'Frame the question (PICO or PECO)', ar: 'صياغة السؤال بطريقة PICO', to: '/read?open=appraise', src: '', minutes: 0,
      steps: [['Name the population, the intervention or exposure, the comparison and the outcome.', 'حدد المجتمع والتدخل أو التعرض والمقارنة والنتيجة.'], ['Write the question as one sentence that holds all four.', 'اكتب السؤال في جملة واحدة تجمع الأربعة.']] },
    { id: 'protocol', en: 'Register the protocol (PROSPERO)', ar: 'تسجيل البروتوكول (PROSPERO)', to: '/proposal', src: '', minutes: 0,
      steps: [['Write the methods before you search: sources, criteria, outcomes, analysis.', 'اكتب المنهجية قبل البحث: المصادر والمعايير والنتائج والتحليل.'], ['Register it and keep the registration number for the paper.', 'سجّله واحتفظ برقم التسجيل للورقة.']] },
    { id: 'search', en: 'Search the databases', ar: 'البحث في قواعد البيانات', to: '/studies?at=gather', src: '', minutes: 0,
      steps: [['Build the search from appropriate question concepts and synonyms; verify MeSH and database-specific syntax.', 'ابنِ البحث من كلمات PICO ومرادفاتها.'], ['Run it in each database and save the results with the date.', 'شغّله في كل قاعدة بيانات واحفظ النتائج مع التاريخ.']] },
    { id: 'screen', en: 'Screen titles, abstracts and full texts', ar: 'فرز العناوين والملخصات والنصوص الكاملة', to: '/studies?at=screen', src: '', minutes: 0,
      steps: [['Two people screen on their own, then settle disagreements.', 'يفرز شخصان كلٌّ وحده، ثم يحسمان الخلاف.'], ['Record the reason for each full text left out.', 'سجّل سبب استبعاد كل نص كامل.']] },
    { id: 'rob', en: 'Judge the risk of bias', ar: 'تقييم خطر التحيز', to: '/studies?at=extract&show=rob', src: '', minutes: 0,
      steps: [['Pick the tool that fits the design (RoB 2 for trials, for example).', 'اختر الأداة المناسبة للتصميم (مثل RoB 2 للتجارب).'], ['Judge each domain with the passage that supports it.', 'قيّم كل مجال مع الفقرة التي تدعمه.']] },
    { id: 'forest', en: 'Pool the results in a forest plot', ar: 'تجميع النتائج في مخطط الغابة', to: '/studies?at=combine&show=meta', src: '', minutes: 0,
      steps: [['Extract the same effect measure from each study.', 'استخرج مقياس الأثر نفسه من كل دراسة.'], ['Pool them, read the heterogeneity, and say what the pooled result means.', 'اجمعها، واقرأ عدم التجانس، وبيّن معنى النتيجة المجمعة.']] },
    { id: 'publish', en: 'Report and publish (PRISMA 2020)', ar: 'الكتابة والنشر (PRISMA 2020)', to: '/check', src: '', minutes: 0,
      steps: [['Report each PRISMA item and fill the flow diagram.', 'اذكر كل بند من PRISMA واملأ مخطط التدفق.'], ['Check the target journal\u2019s rules before you submit.', 'راجع قواعد المجلة المستهدفة قبل الإرسال.']] },
  ],
  sources: ['Cochrane Handbook for Systematic Reviews of Interventions', 'PRISMA 2020 statement', 'PROSPERO register'],
};
