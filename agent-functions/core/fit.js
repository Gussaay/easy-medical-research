// Library search: does a passage fit the question? (Owner, 2026-12-15:
// "Translation is not a relevance filter. Even when an Arabic question is
// translated right, the result has to be about the same condition and the same
// age group.")
//
// Three checks, all in code, no model:
//  1. Closeness: the passage's own vector similarity is at least the floor.
//     A passage found only by keyword has no similarity; it can pass only when
//     the question names a condition and the passage names it too.
//  2. Condition: when the question names a condition (in English, or in Arabic
//     through the vocabulary in synonyms.js), the passage or its paper's title
//     names the same condition.
//  3. Age group: when both the question and the passage name an age group, the
//     two must be compatible (a newborn question does not get an adult study).
// The floor is a starting point, to be measured on Arabic and English questions
// in and out of scope before it is fixed (owner, 2026-12-15).
import { keywordTerms } from './query.js';

export const FLOOR_START = 0.74;

const CONDITIONS = {
  pneumonia: /pneumon|lower respiratory (tract )?infection|\balri\b|\blrti\b|chest indrawing|fast breathing/i,
  cold: /common cold|acute cough|upper respiratory/i,
  resuscitation: /resuscitat|asphyxia/i,
  bronchiolitis: /bronchiolitis|respiratory syncytial|\brsv\b/i,
  asthma: /asthma|wheez/i,
  croup: /\bcroup\b|laryngotracheobronchitis/i,
  pertussis: /pertussis|whooping/i,
  otitis: /otitis/i,
  pharyngitis: /pharyngitis|tonsillitis|streptococcal sore throat/i,
  tuberculosis: /tubercul|\btb\b/i,
  hiv: /\bhiv\b|human immunodeficiency/i,
  malaria: /malaria|plasmodium/i,
  diarrhoea: /diarrh|gastroenteritis|dehydrat|\bors\b|oral rehydration/i,
  cholera: /cholera/i,
  malnutrition: /malnutrition|undernutrition|wasting|stunting|kwashiorkor|marasmus|\bsam\b|\bmam\b|\brutf\b|\bmuac\b/i,
  anaemia: /an(a)?emi|iron deficiency/i,
  measles: /measles/i,
  meningitis: /meningit/i,
  sepsis: /sepsis|septic|serious bacterial infection|\bpsbi\b/i,
  jaundice: /jaundice|hyperbilirubin|bilirubin/i,
  hypoglycaemia: /hypoglyc/i,
  diabetes: /diabet|ketoacidosis|\bdka\b/i,
  epilepsy: /epilep|seizure|convulsion/i,
  rabies: /rabies/i,
  snakebite: /snake ?bite|envenom|antivenom/i,
  scorpion: /scorpion/i,
  burns: /\bburns?\b/i,
  poisoning: /poison|ingestion/i,
  hepatitis: /hepatitis/i,
  typhoid: /typhoid|enteric fever/i,
  dengue: /dengue/i,
  sickle: /sickle/i,
  rheumatic: /rheumatic/i,
  preterm: /preterm|prematur|low birth ?weight|kangaroo/i,
  covid: /covid|sars-cov-2|coronavirus/i,
  influenza: /influenza/i,
  uti: /urinary tract infection|\buti\b|pyelonephritis/i,
  worms: /helminth|deworm|soil-transmitted|schistosom|bilharzi/i,
  leishmaniasis: /leishman|kala-azar/i,
  autism: /autis/i,
  adhd: /\badhd\b|attention.deficit/i,
  cerebralPalsy: /cerebral palsy/i,
  heart: /congenital heart|cardiac defect/i,
  kawasaki: /kawasaki/i,
  empyema: /empyema|pleural effusion/i,
  // topics rather than illnesses, which questions name just as often
  growth: /failure to thrive|weight faltering|growth faltering|faltering growth|growth chart|growth monitoring|z-?scores?|percentile|growth deficit|catch-up growth|nutritional status|weight-for|height-for|length-for/i,
  nephrotic: /nephrotic/i,
  cleft: /cleft/i,
  hip: /dysplasia of the hip|hip dysplasia|\bddh\b/i,
  enuresis: /enuresis|bed-?wetting/i,
  cpap: /\bcpap\b|continuous positive airway|ventilat/i,
  imci: /\bimn?ci\b|integrated management of (newborn and )?childhood illness/i,
  vaccine: /vaccin|immuni[sz]|rotavirus|pneumococcal conjugate|\bpcv\b|\bbcg\b|\bepi\b/i,
  vitaminA: /vitamin a\b|retinol/i,
  iron: /\biron\b|fortif|ferritin/i,
  zinc: /\bzinc\b/i,
  breastfeeding: /breast ?feed|breast milk|lactation/i,
  oxygen: /oxygen|hypox|oximet|\bspo2\b|saturation/i,
};

// Conditions named in Arabic that the keyword vocabulary does not carry.
const CONDITIONS_AR = {
  pneumonia: /الالتهاب الرئوي|التهاب رئوي|ذات الرئة|تنفس(اً|ا)? سريع|التنفس السريع|انسحاب (أسفل )?الصدر/,
  cold: /نزلات? البرد|الزكام|السعال الحاد/,
  bronchiolitis: /القصيبات|المخلوي/,
  asthma: /الربو|أزيز|ازيز/,
  tuberculosis: /السل(?![\u0600-\u06FF])|الدرن/,
  malaria: /الملاريا|ملاريا/,
  diarrhoea: /إسهال|اسهال|الجفاف|محلول الإرواء/,
  cholera: /الكوليرا/,
  malnutrition: /سوء التغذية|الهزال|التقزم|الضمور|محيط منتصف الذراع/,
  anaemia: /فقر الدم|الأنيميا/,
  measles: /الحصبة/,
  meningitis: /السحايا/,
  sepsis: /تعفن الدم|الإنتان|إنتان/,
  jaundice: /اليرقان|الصفراء|البيليروبين/,
  hypoglycaemia: /نقص السكر|هبوط السكر/,
  diabetes: /السكري/,
  epilepsy: /الصرع|تشنج|نوب/,
  rabies: /داء الكلب|السعار/,
  snakebite: /الأفعى|الثعبان|لدغة? ثعبان|مضاد السم/,
  scorpion: /العقرب/,
  burns: /حروق|الحروق/,
  poisoning: /تسمم/,
  hepatitis: /التهاب الكبد/,
  typhoid: /التيفوئيد|التيفود/,
  dengue: /الضنك/,
  sickle: /المنجلي/,
  rheumatic: /الروماتيزمية/,
  preterm: /الخدج|خديج|نقص الوزن عند الولادة|الكنغر/,
  hiv: /نقص المناعة/,
  worms: /الديدان|البلهارسيا/,
  leishmaniasis: /الليشمانيا|الكلازار/,
  autism: /التوحد/,
  resuscitation: /الإنعاش|إنعاش|الاختناق/,
  kawasaki: /كاواساكي/,
  nephrotic: /الكلائي|المتلازمة الكلوية/,
  cleft: /الشفة الأرنبية|شق الشفة|الحنك المشقوق/,
  hip: /خلع الورك|خلل التنسج الوركي/,
  enuresis: /التبول اللاإرادي|سلس البول الليلي/,
  cpap: /CPAP|التنفس الصناعي|ضغط مجرى الهواء/,
  imci: /المعالجة المتكاملة|العلاج المتكامل لأمراض الطفولة/,
  uti: /المسالك البولية|التهاب البول/,
  typhoid: /التيفويد|التيفوئيد|التيفود/,
  empyema: /الدبيلة|الانصباب الجنبي/,
  growth: /فشل النمو|تأخر النمو|تعثر النمو|منحنيات النمو|مخططات النمو|ثبات الوزن/,
  vaccine: /لقاح|تطعيم|التحصين|الروتا/,
  vitaminA: /فيتامين (أ|ا)(?![\u0600-\u06FF])/,
  iron: /الحديد|التدعيم|تدعيم/,
  zinc: /الزنك/,
  breastfeeding: /الرضاعة/,
  oxygen: /الأكسجين|الاكسجين|التشبع/,
};

const AGES = {
  newborn: /newborn|neonat|\bpreterm\b|first (week|month) of life|0 ?(to|-|–) ?28 days|\d+ (days?|weeks?)[ -]old/i,
  infant: /\binfant|\bbab(y|ies)\b|under (one|1) year|[0-9]+ ?(to|-|–) ?11 months|\b([1-9]|1[01])[ -]months?[ -]old|aged ([1-9]|1[01]) months/i,
  child: /\bchild|under[- ]?(five|5)|2 ?(to|-|–) ?59 months|toddler|preschool|school[- ]?age|\b([2-9]|1[0-2])[ -]years?[ -]old/i,
  adolescent: /adolescen|\bteen|\byouth\b|1[0-9][ -]years?[ -]old/i,
  adult: /\badults?\b|\bpregnan|\bmaternal\b|\bwomen\b|\bmothers?\b|\belderly\b/i,
};
// Arabic age words that the keyword vocabulary does not carry.
const AGES_AR = {
  newborn: /حديث[يى]? ?الولاد|الخدج|خديج|عمره? \S* ?(أيام|يوم|أسابيع|أسبوع)/,
  infant: /رضيع|الرضع|عمره? \S* ?(أشهر|شهر|شهور)/,
  child: /طفل|أطفال|اطفال|دون الخامسة|سنوات|سنة/,
  adolescent: /مراهق|المراهقين/,
  adult: /البالغين|بالغ|الحوامل|حامل|الأمهات/,
};
// Which passage age groups suit a question age group.
const SUITS = {
  newborn: ['newborn', 'infant'],
  infant: ['infant', 'newborn', 'child'],
  child: ['child', 'infant', 'adolescent'],
  adolescent: ['adolescent', 'child'],
  adult: ['adult'],
};

const found = (table, text) => Object.keys(table).filter((k) => table[k].test(text));

/** What the question is about: { conditions, ages }. Arabic goes through the keyword vocabulary. */
export function questionFacts(question) {
  const q = String(question || '');
  const english = `${q} ${keywordTerms(q).join(' ')}`;
  const ages = new Set([...found(AGES, english), ...found(AGES_AR, q)]);
  // "child" is how most questions say "a young person"; a more exact band wins.
  if (ages.size > 1) ages.delete('child');
  return { conditions: [...new Set([...found(CONDITIONS, english), ...found(CONDITIONS_AR, q)])], ages: [...ages] };
}

/** Does one passage fit? { ok, why } with why one of floor, condition, age. */
export function passageFits(facts, passage, paper = {}, floor = FLOOR_START) {
  const text = `${paper.title || ''} ${passage.section || ''} ${passage.text || ''}`;
  const named = facts.conditions.length > 0;
  const sameCondition = !named || facts.conditions.some((c) => CONDITIONS[c].test(text));
  const sim = typeof passage.similarity === 'number' ? passage.similarity : null;
  if (sim == null ? !(named && sameCondition) : sim < floor) return { ok: false, why: 'floor' };
  if (!sameCondition) return { ok: false, why: 'condition' };
  if (facts.ages.length) {
    const theirs = found(AGES, text);
    const suits = new Set(facts.ages.flatMap((a) => SUITS[a]));
    // A question that names pregnancy as well as the baby carries both groups, so a maternal study can still fit.
    if (theirs.length && !theirs.some((a) => suits.has(a))) return { ok: false, why: 'age' };
  }
  return { ok: true, why: '' };
}

// A question about how to do research, naming no condition and no age group, is not
// answered from papers that merely used the method (phase 1, 25 Dec 2026: at 1.13M
// passages, PRISMA, sample-size and ethics questions matched papers' methods sections).
const RESEARCH_METHOD = /\b(prisma|strobe|consort|stard|reporting guideline|systematic review|meta-?analys[ie]s|random[- ]effects?|fixed[- ]effects?|sample size|power calculation|ethic(s|al)|irb|informed consent|questionnaire|cronbach|regression|p-?value|confidence interval|study design|prospero|reference style|citation)\b|المراجعة المنهجية|التحليل التجميعي|التأثيرات العشوائية|التأثيرات الثابتة|حجم العينة|الموافقة الأخلاقية|الاستبيان|القيمة الاحتمالية|فترة الثقة/i;
export function researchMethodOnly(question, facts = questionFacts(question)) {
  return RESEARCH_METHOD.test(String(question || '')) && !facts.conditions.length && !facts.ages.length;
}

/** The passages to show, and how many each check hid. */
export function fitFilter(question, passages, papers = {}, floor = FLOOR_START) {
  const facts = questionFacts(question);
  const hidden = { floor: 0, condition: 0, age: 0 };
  if (researchMethodOnly(question, facts)) return { shown: [], hidden: { ...hidden, research: passages.length }, facts };
  const shown = [];
  for (const p of passages) {
    const r = passageFits(facts, p, papers[p.paperId] || {}, floor);
    if (r.ok) shown.push(p); else hidden[r.why] += 1;
  }
  return { shown, hidden, facts };
}

/**
 * A web paper (title and abstract) against the question: the same condition and
 * age-group checks, with no similarity floor. { ok, why } as passageFits.
 * Used by "Ask the evidence", where a translated Arabic question can still
 * bring back papers about something else.
 */
// Illnesses a live search brings back that the library's own list does not need (2026-12-16).
const MORE_TITLE_CONDITIONS = {
  trachoma: /trachoma/i, sinusitis: /sinusitis/i, conjunctivitis: /conjunctivitis/i, encephalitis: /encephalitis/i,
  cancer: /cancer|leuk(a)?emia|lymphoma|tumou?r/i, obesity: /obesity|overweight/i, eczema: /eczema|dermatitis/i,
};

export function paperFits(facts, paper = {}) {
  // The title says what a paper is about. A paper whose title names another illness and none
  // of the question's is about something else, even when its abstract mentions the question's
  // illness in passing (Dr Qusay's retest, 2026-12-16: meningitis, trachoma, asthma and
  // sinusitis papers inside a pneumonia list).
  const title = String(paper.title || '');
  if (facts.conditions.length && title) {
    // only illnesses count here: a title about a vaccine, oxygen or zinc can still be on the question
    const TOPICS = new Set(['growth', 'cpap', 'imci', 'vaccine', 'vitaminA', 'iron', 'zinc', 'breastfeeding', 'oxygen', 'resuscitation', 'poisoning']);
    const theirs = [...found(CONDITIONS, title).filter((k) => !TOPICS.has(k)), ...Object.keys(MORE_TITLE_CONDITIONS).filter((k) => MORE_TITLE_CONDITIONS[k].test(title))];
    if (theirs.length && !facts.conditions.some((c) => theirs.includes(c))) return { ok: false, why: 'condition' };
  }
  // with no abstract there is too little more to judge, so the title decides
  if (!String(paper.abstract || '').trim()) return { ok: true, why: '' };
  return passageFits(facts, { similarity: 1, text: `${paper.abstract || ''}` }, { title }, 0);
}

/**
 * Closeness of a passage to the question, from the passage's stored vector
 * (owner, 2026-12-15, after run 40): passages found by keyword or by the
 * guideline lane come with no closeness, so the floor could not apply to them.
 * Both vectors are normalised, so the dot product is the cosine, the same
 * measure the vector search returns.
 */
export function closeness(query, stored) {
  const b = stored && typeof stored.toArray === 'function' ? stored.toArray() : stored;
  if (!Array.isArray(query) || !b || b.length !== query.length) return null;
  let s = 0;
  for (let i = 0; i < query.length; i += 1) s += query[i] * b[i];
  return s;
}
