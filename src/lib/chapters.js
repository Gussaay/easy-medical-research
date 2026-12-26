// Enhance, chapter by chapter: for each chapter of the paper, what it
// should contain, what its citations look like, and a first draft of
// whatever is missing. Pure functions, tested.
import { bodyForChecklist, checklistFor, runChecklist } from './fixes.js';
import { splitSections } from './manuscript.js';
import { paperCounts } from './wordcount.js';
import { sentencesNeedingSource } from './claimneeds.js';

export const CHAPTERS = [
  { id: 'abstract', en: 'Abstract', ar: 'الملخص' },
  { id: 'introduction', en: 'Introduction', ar: 'المقدمة' },
  { id: 'methods', en: 'Methods', ar: 'المنهجية' },
  { id: 'results', en: 'Results', ar: 'النتائج' },
  { id: 'discussion', en: 'Discussion', ar: 'المناقشة' },
  { id: 'conclusion', en: 'Conclusion', ar: 'الخلاصة' },
  { id: 'references', en: 'References', ar: 'المراجع' },
  { id: 'originality', en: 'Originality', ar: 'الأصالة' },
];

// The parts of the split text that belong to each chapter.
const PARTS = {
  abstract: ['abstract', 'keywords'],
  introduction: ['introduction', 'problem', 'rationale', 'objectives'],
  methods: ['methods', 'ethics'],
  results: ['results'],
  discussion: ['discussion', 'limitations'],
  conclusion: ['conclusion'],
  references: ['references'],
};

/** The text of one chapter. */
export function chapterText(sections, id) {
  return (PARTS[id] || []).map((k) => sections[k]).filter(Boolean).join('\n').trim();
}

const words = (s) => (String(s || '').trim().match(/\S+/g) || []).length;

/** Reference numbers cited in a passage: [1], [2, 3], [4-6], or (1) when the paper uses those. */
export function citedNumbers(text) {
  const out = new Set();
  const take = (inner) => {
    for (const part of inner.split(',')) {
      const range = part.trim().match(/^(\d{1,3})\s*[-–]\s*(\d{1,3})$/);
      if (range && Number(range[2]) - Number(range[1]) < 30) for (let n = Number(range[1]); n <= Number(range[2]); n += 1) out.add(n);
      else if (/^\d{1,3}$/.test(part.trim())) out.add(Number(part.trim()));
    }
  };
  const t = String(text || '');
  for (const m of t.matchAll(/\[([\d,\s\-–]+)\]/g)) take(m[1]);
  if (out.size < 2) {
    for (const m of t.matchAll(/\(([\d,\s\-–]{1,20})\)/g)) {
      const before = t.slice(Math.max(0, m.index - 6), m.index);
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 2);
      if (/[=<>]\s*$|\bn\s*$/i.test(before) || /^\s?%/.test(after)) continue;
      take(m[1]);
    }
  }
  return [...out].sort((a, b) => a - b);
}

const authorYearCount = (t) => (String(t).match(/\([A-Z][A-Za-z'-]+(?:\s+et al\.?)?,?\s+(?:19|20)\d{2}\)|[A-Z][A-Za-z'-]+ et al\.? \((?:19|20)\d{2}\)/g) || []).length;

/** How a chapter cites: how many sources, how many recent. */
export function chapterCitations(text, references = [], now = new Date()) {
  const numbers = citedNumbers(text);
  const byNumber = new Map(references.map((r) => [r.number, r]));
  const years = numbers.map((n) => byNumber.get(n)?.year).filter(Boolean);
  const year = now.getFullYear();
  const authorYear = [...String(text).matchAll(/\b((?:19|20)\d{2})\)/g)].map((m) => Number(m[1])).filter((y) => y > 1900 && y <= year + 1);
  const all = numbers.length ? years : authorYear;
  return {
    count: numbers.length || authorYearCount(text),
    numbers,
    dated: all.length,
    recent: all.filter((y) => y >= year - 5).length,
  };
}

// Components each chapter should have, with a test and a first draft.
const C = (id, en, ar, re, draft) => ({ id, en, ar, re, draft });
const COMPONENTS = {
  abstract: [
    C('structured', 'Structured: background, methods, results and conclusion', 'منظّم: خلفية وطرق ونتائج وخلاصة', null, ''),
    C('numbers', 'Main results given with numbers', 'النتائج الرئيسية بالأرقام', /\d+(\.\d+)?\s?%|\b\d+ (of|out of) \d+/i,
      '[Main result with its number, for example: The prevalence of failure to thrive was 34.5% (95% CI 28.1 to 41.4).]'),
    C('length', 'At most 300 words', 'لا يزيد عن 300 كلمة', null, ''),
    C('keywords', 'Keywords listed', 'الكلمات المفتاحية مذكورة', null, ''),
  ],
  introduction: [
    C('problem', 'The problem and its burden', 'المشكلة وحجمها', /burden|prevalence|incidence|mortality|morbidity|(major|serious|important) (public )?health (problem|concern|issue)|leading cause|affects? (about|over|more than|nearly)/i,
      '[Name the problem and how big it is, globally and where you work, with a citation for each figure.]'),
    C('background', 'Background with what is already known', 'الخلفية وما هو معروف', null,
      '[Two or three sentences on what earlier studies found, each with its citation.]'),
    C('gap', 'The gap: what is not known yet', 'الفجوة: ما لم يُعرف بعد', /little is known|few (studies|data)|no (previous |published )?stud(y|ies)|limited (data|evidence|information|studies)|scarce|scarcity|lack of (local |published )?(data|evidence|studies|information)|not (been )?(well )?(studied|documented|known|described|investigated)|paucity/i,
      'Little is known about [the problem] among [population] in [setting], and no published study has [what is missing].'),
    C('rationale', 'Why this study is needed (rationale)', 'لماذا هذه الدراسة (المبرر)', /rationale|justification|justify|this study (will|is|was) (needed|important|done)|(therefore|hence|thus),? (this|the present) study|findings (will|would|could) (help|inform|guide)|important to (determine|assess|know)/i,
      'This study was therefore done to provide local data that can guide [care, policy or prevention] for [population] in [setting].'),
    C('objectives', 'Research question or objectives stated clearly', 'سؤال البحث أو الأهداف واضحة', /\bresearch questions?\b|\bobjectives?\b|\baims? (of|was|is)\b|we aimed|this study aimed|aimed to|purpose of (this|the) study/i,
      'The objective of this study was to determine [main outcome] among [population] in [setting], and to identify the factors associated with it.'),
  ],
  methods: [
    C('ethics', 'Ethical approval and consent', 'الموافقة الأخلاقية والموافقة المستنيرة', /ethic(al|s)? (approval|clearance|committee|review)|review board|\birb\b|approval (was|were) obtained/i,
      '[Name the committee that approved the study, with the number and the date, or say why no approval was needed. Say who gave consent and how, or why none was asked.]'),
  ],
  results: [
    C('tables', 'Tables or figures cited in the text', 'الجداول أو الأشكال مذكورة في النص', /\b(table|figure|fig\.?)\s*\(?\d/i,
      '[Point the reader to each table and figure, for example: The characteristics of the infants are shown in Table 1.]'),
  ],
  discussion: [
    C('compare', 'Results compared with other studies', 'مقارنة النتائج بدراسات أخرى', /similar to|consistent with|in (line|agreement|keeping|accordance|contrast) with|compared (with|to) (a |the |other |previous )?(stud|find|report)|(lower|higher) than (that|those|what) (reported|found|observed)|another study|previous stud(y|ies)|other studies/i,
      'This finding is [similar to / higher than] that reported by [author] in [country] [citation], which may be explained by [reason].'),
  ],
  conclusion: [
    C('conclusion', 'A conclusion that answers the objective', 'خلاصة تجيب عن الهدف', /in conclusion|we conclude|(this|the present|our) (study|research|survey)('s)? (findings )?(shows?|showed|finds|found|concludes|concluded|reveals?|revealed|demonstrates?|demonstrated|indicates?|indicated|confirms?|confirmed)|(these|the|our) (findings|results) (show|indicate|suggest|confirm)|\b(was|is|were|are) (\w+ )?(high|higher|common|prevalent|low|lower|associated)\b/i,
      'In conclusion, [main finding] among [population] in [setting], [answering the objective].'),
    C('recommend', 'Recommendations that follow from the results', 'توصيات تنبع من النتائج', /recommend|should be|we suggest|it is suggested|need(s|ed)? to be|further (research|studies)/i,
      'We recommend [one action for practice], [one for policy] and further research on [what remains unknown].'),
  ],
};

// STROBE items that each chapter is responsible for.
const STROBE_IN = {
  abstract: ['1a', '1b'], introduction: ['2', '3'],
  methods: ['4', '5', '6', '7', '8', '9', '10', '11', '12'],
  results: ['13', '14', '15', '16', '17'], discussion: ['18', '19', '20', '21'],
};

/**
 * Everything the walk shows for one chapter: its text, the components it
 * should have (found or with a draft), its reporting checklist items,
 * its citations and its sentences that make a claim with no source.
 */
export function chapterChecks(id, text, analysis = {}, { now = new Date(), abstractMax = 300, journal = '' } = {}) {
  const body = bodyForChecklist(text);
  const sections = splitSections(body);
  const own = chapterText(id === 'references' ? splitSections(text) : sections, id);
  const items = [];
  if (id === 'abstract') {
    const t = own;
    const abstractWords = paperCounts(text).abstract;
    const structured = /(background|introduction|objectives?|aims?)\s*[:\n]/i.test(t) && /method/i.test(t) && /results?\s*[:\n]/i.test(t) && /conclusions?\s*[:\n]/i.test(t);
    for (const c of COMPONENTS.abstract) {
      let ok;
      let label = {};
      if (c.id === 'structured') ok = structured;
      else if (c.id === 'length') {
        ok = abstractWords > 0 && abstractWords <= abstractMax;
        label = { en: `At most ${abstractMax} words${journal ? ` (the limit of ${journal})` : ''}`, ar: `لا يزيد عن ${abstractMax} كلمة${journal ? ` (حد ${journal})` : ''}` };
      }
      else if (c.id === 'keywords') ok = Boolean(sections.keywords || /key\s*words?\s*[:：]/i.test(String(text).slice(0, 20000)));
      else ok = c.re.test(t);
      items.push({ ...c, ...label, re: undefined, ok: Boolean(t) && ok, section: 'abstract', words: c.id === 'length' ? abstractWords : undefined, max: c.id === 'length' ? abstractMax : undefined });
    }
  } else {
    for (const c of COMPONENTS[id] || []) {
      // A part with a heading of its own, or an introduction of some length, is there: it is not asked for again.
      const has = (part, least) => words(sections[part]) >= least;
      const ok = c.id === 'background' ? words(own) >= 200 || chapterCitations(own, analysis.references).count >= 3
        : c.re.test(own) || (c.id === 'rationale' && has('rationale', 8)) || (c.id === 'problem' && has('problem', 20)) || (c.id === 'objectives' && has('objectives', 8));
      items.push({ ...c, re: undefined, ok: Boolean(own) && ok, section: c.id === 'ethics' ? 'methods' : id });
    }
  }
  const guideline = checklistFor(analysis.design?.guideline);
  let checklist = [];
  if (STROBE_IN[id] && guideline === 'STROBE') {
    checklist = runChecklist('STROBE', text, splitSections).filter((i) => STROBE_IN[id].includes(String(i.n)));
  } else if (id === 'methods' && guideline !== 'STROBE') {
    checklist = runChecklist(guideline, text, splitSections);
  }
  const cites = chapterCitations(own, analysis.references, now);
  const claims = ['introduction', 'discussion'].includes(id) ? sentencesNeedingSource(own).map((x) => x.text).slice(0, 8) : [];
  const missing = items.filter((i) => !i.ok).length + checklist.filter((i) => !i.found).length;
  return { id, text: own, words: words(own), present: Boolean(own), items, guideline, checklist, cites, claims, missing };
}
