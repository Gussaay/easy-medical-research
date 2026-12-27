// Ready prompts for each thesis section, in English and Arabic, for the
// researcher to use in any AI tool (waiting list, 17 Dec). Every prompt
// carries the same rules: peer-reviewed sources only, a DOI for each, APA 7,
// and a plain statement when the sources are not enough, instead of
// inventing. A prompt lowers the risk of made-up references; it never
// replaces checking them, so the app's reference check follows.

export const PROMPT_SECTIONS = [
  { id: 'introduction', en: 'Introduction', ar: 'المقدمة',
    taskEn: 'Write the introduction: the problem and its size globally and in {setting}, what earlier studies show, the gap, why this study is needed now, and its objectives.',
    taskAr: 'اكتب المقدمة: المشكلة وحجمها عالميًا وفي {setting}، وما أظهرته الدراسات السابقة، والفجوة، ولماذا تلزم هذه الدراسة الآن، وأهدافها.' },
  { id: 'framework', en: 'Theoretical framework', ar: 'الإطار النظري',
    taskEn: 'Set out the theories or models used to study this topic, compare them, and say which one fits this study and why.',
    taskAr: 'اعرض النظريات أو النماذج المستخدمة لدراسة هذا الموضوع، وقارن بينها، ثم بيّن أيها يناسب هذه الدراسة ولماذا.' },
  { id: 'literature', en: 'Literature review', ar: 'الدراسات السابقة',
    taskEn: 'Write the literature review by theme, not study by study: where studies agree and differ and why, what studies from {setting} and the region add, how strong the evidence is, and the gap it leaves.',
    taskAr: 'اكتب مراجعة الأدبيات حسب المحاور لا دراسة بعد دراسة: أين تتفق الدراسات وأين تختلف ولماذا، وماذا تضيف دراسات {setting} والمنطقة، وما قوة الأدلة، والفجوة التي تتركها.' },
  { id: 'methods', en: 'Methodology', ar: 'المنهجية',
    taskEn: 'Suggest how studies of this kind usually describe their design, setting, sampling, sample size, variables, data collection, analysis and ethics, citing methodological sources. Do not write my study\'s details; leave [to fill] where my own information goes.',
    taskAr: 'اقترح كيف تصف الدراسات من هذا النوع عادةً التصميم والمكان والعينة وحجمها والمتغيرات وجمع البيانات والتحليل والأخلاقيات، مع الاستشهاد بمصادر منهجية. لا تكتب تفاصيل دراستي؛ اترك [للتعبئة] حيث تأتي معلوماتي.' },
  { id: 'results', en: 'Results', ar: 'النتائج',
    taskEn: 'Do not write results. Give me an outline of how results of this kind of study are usually reported (tables, order, what each table holds), citing reporting guidelines.',
    taskAr: 'لا تكتب نتائج. أعطني مخططًا لكيفية عرض نتائج هذا النوع من الدراسات عادةً (الجداول وترتيبها وما يحتويه كل جدول)، مع الاستشهاد بالإرشادات المعتمدة.' },
  { id: 'discussion', en: 'Discussion', ar: 'المناقشة',
    taskEn: 'Using my main findings pasted below, compare them with published studies, give possible reasons for any difference, and list strengths, limitations and implications for {setting}. Change none of my numbers.',
    taskAr: 'باستخدام نتائجي الرئيسية الملصقة أدناه، قارنها بالدراسات المنشورة، واذكر الأسباب المحتملة لأي اختلاف، ونقاط القوة والقيود والآثار على {setting}. لا تغيّر أيًا من أرقامي.' },
  { id: 'sr', en: 'Systematic review protocol', ar: 'بروتوكول مراجعة منهجية',
    taskEn: 'Help me draft a systematic review protocol: the design-appropriate review question (PICO for interventions, PECO for exposures), eligibility criteria, databases, a draft search string, screening, data extraction, risk of bias tool and synthesis plan, following PRISMA-P.',
    taskAr: 'ساعدني في صياغة بروتوكول مراجعة منهجية: سؤال PICO، ومعايير الأهلية، وقواعد البيانات، ومسودة عبارة البحث، والفرز، واستخراج البيانات، وأداة خطر التحيز، وخطة التجميع، وفق PRISMA-P.' },
];

const RULES_EN = `Rules you must follow:
1. Use only peer-reviewed journal articles, guidelines from recognised bodies, or official statistics.
2. Give a DOI for every source. If a source has no DOI, say so beside it.
3. Cite in APA 7 in the text and list the references at the end in APA 7.
4. Never invent a reference, author, number or finding. If you are not sure a source exists, leave it out.
5. If the sources you know are not enough for a point, write: "Not enough sources found for this point" instead of filling the gap.
6. Mark anything that is your own suggestion rather than a source's finding.`;

const RULES_AR = `قواعد يجب الالتزام بها:
1. استخدم فقط مقالات محكّمة، أو إرشادات من جهات معترف بها، أو إحصاءات رسمية.
2. اذكر رقم DOI لكل مصدر. وإن لم يكن له DOI فاذكر ذلك بجانبه.
3. وثّق بأسلوب APA 7 داخل النص، واذكر المراجع في النهاية بأسلوب APA 7.
4. لا تخترع أي مرجع أو مؤلف أو رقم أو نتيجة. إن لم تكن متأكدًا من وجود مصدر فاتركه.
5. إن لم تكفِ المصادر لنقطة ما فاكتب: «لم أجد مصادر كافية لهذه النقطة» بدل ملء الفجوة.
6. ميّز ما هو اقتراح منك عمّا هو نتيجة من مصدر.`;

/** The full prompt for one section, in English or Arabic. */
export function promptFor(sectionId, { topic = '', setting = 'Sudan', arabic = false } = {}) {
  const s = PROMPT_SECTIONS.find((x) => x.id === sectionId) || PROMPT_SECTIONS[0];
  const place = String(setting || '').trim() || (arabic ? 'السودان' : 'Sudan');
  const t = String(topic || '').trim() || (arabic ? '[موضوع البحث]' : '[research topic]');
  if (arabic) {
    return [`أنت مساعد في الكتابة الأكاديمية. موضوع بحثي: «${t}».`, s.taskAr.replaceAll('{setting}', place), RULES_AR, 'اكتب بالعربية الفصحى، واترك أسماء المؤلفين والسنوات وأرقام DOI بالحروف اللاتينية.'].join('\n\n');
  }
  return [`You are helping with academic writing. My research topic: "${t}".`, s.taskEn.replaceAll('{setting}', place), RULES_EN].join('\n\n');
}
