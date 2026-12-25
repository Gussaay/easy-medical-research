// Phase 1 (25 Dec 2026): at 1.13M passages, 9 of 46 off-corpus questions cleared the
// 0.60 / 0.55 floors (0 of 46 at 111k), and raising the floors costs most in-scope answers.
// This measures candidate gates on the trial index, no Firestore, no keys. It prints
// counts, section names and paper titles only: never passage text (the repo is public).
//   AFTER=out/idx-after PAPERS=out/library/papers.json node scripts/library/phase1-gate-probe.mjs
import { readFileSync } from 'node:fs';
import { loadIndex } from './index-guard.mjs';
import { topK } from '../../agent-functions/core/localindex.js';
import { fitFilter, questionFacts } from '../../agent-functions/core/fit.js';
import { keywordTerms } from '../../agent-functions/core/query.js';
import { embedQueryGemma } from '../../agent-functions/core/queryembed.js';

const isArabic = (s) => /[\u0600-\u06FF]/.test(s);
const papers = Object.fromEntries(JSON.parse(readFileSync(process.env.PAPERS || 'out/library/papers.json', 'utf8')).papers.map((p) => [p.id, p]));
const ix = loadIndex(process.env.AFTER);

const ENGLISH_OFF = ['OUT-EN-29','OUT-EN-32','OUT-EN-33','OUT-EN-35','OUT-EN-36','OUT-EN-37','OUT-EN-38','OUT-EN-39','OUT-EN-40','OUT-EN-41','OUT-EN-42','OUT-EN-43','OUT-EN-44','OUT-EN-45','OUT-EN-46','OUT-EN-47','OUT-EN-48','OUT-EN-55','OUT-EN-56','OUT-EN-57','OUT-EN-58','OUT-EN-59','OUT-EN-60'];
const sets = { off: [], in: [], thesis: [] };
for (const f of ['agent/ab/papers-floor-questions.json', 'agent/ab/papers-floor-questions-ar.json']) {
  const s = JSON.parse(readFileSync(f, 'utf8'));
  const ids = new Set(s.off_corpus || ENGLISH_OFF);
  sets.off.push(...s.out_of_scope.filter((q) => ids.has(q.id)));
  sets.in.push(...s.in_scope);
}
sets.thesis = [...JSON.parse(readFileSync('agent/testset/thesis-ftt.json', 'utf8')).questions, ...JSON.parse(readFileSync('agent/testset/thesis-ftt-extra.json', 'utf8')).questions];

// Sections that describe how a study was run or declared, not what it found.
const PROCESS = /method|ethic|declaration|statistic|search strateg|data (collection|extraction|analysis)|study design|design and setting|participants and setting|sample size|sampling|acknowledg|funding|conflict|competing|abbreviation|reference|author|contribut|limitation|consent|availability|supplementar|registration|protocol|eligibility|inclusion|exclusion|quality assessment|risk of bias|outcome measure|procedure|instrument|measure(s|ment)|setting/i;
const isProcess = (p) => PROCESS.test(`${p.sectionType || ''} ${p.section || ''}`);
const overlap = (qTerms, p) => {
  if (!qTerms.length) return 1;
  const have = new Set(keywordTerms(`${papers[p.paperId]?.title || ''} ${p.section || ''} ${p.text || ''}`));
  return qTerms.filter((t) => have.has(t)).length / qTerms.length;
};

// A question about how to do research (not about a condition or an age group) is not
// answered from papers that merely used the method.
const RESEARCH = /\b(prisma|strobe|consort|stard|reporting guideline|systematic review|meta-?analys|random[- ]effects?|fixed[- ]effects?|sample size|power calculation|ethic(s|al)|irb|informed consent|questionnaire|cronbach|regression|p-?value|confidence interval|study design|prospero|reference style|citation)\b|المراجعة المنهجية|التحليل التجميعي|التأثيرات العشوائية|التأثيرات الثابتة|حجم العينة|الموافقة الأخلاقية|الاستبيان|القيمة الاحتمالية|فترة الثقة/i;
const researchOnly = (q) => { const f = questionFacts(q); return RESEARCH.test(q) && !f.conditions.length && !f.ages.length; };
const GATES = {
  base: { en: 0.60, ar: 0.55 },
  noProcess: { en: 0.60, ar: 0.55, process: true },
  noProcess62: { en: 0.62, ar: 0.57, process: true },
  overlap34: { en: 0.60, ar: 0.55, minOverlap: 0.34 },
  overlap50: { en: 0.60, ar: 0.55, minOverlap: 0.5 },
  noProcessOverlap34: { en: 0.60, ar: 0.55, process: true, minOverlap: 0.34 },
  noProcessOverlap25: { en: 0.60, ar: 0.55, process: true, minOverlap: 0.25 },
  noProcessResearch: { en: 0.60, ar: 0.55, process: true, research: true },
  research: { en: 0.60, ar: 0.55, research: true },
};
const score = Object.fromEntries(Object.keys(GATES).map((g) => [g, { off: 0, in: 0, inEn: 0, inAr: 0, thesis: 0 }]));
const sectionHist = {};

for (const [set, qs] of Object.entries(sets)) {
  for (const q of qs) {
    const qv = Float32Array.from(await embedQueryGemma(q.question));
    const qTerms = keywordTerms(q.question);
    const top = topK(qv, ix.vecs, ix.scale, 30, (i) => ix.rows[i].servable !== false)
      .map(({ i, similarity }) => ({ ...ix.rows[i], paperId: ix.rows[i].paperId || String(ix.rows[i].id).split('#')[0], similarity }));
    const res = {};
    for (const [g, c] of Object.entries(GATES)) {
      if (c.research && researchOnly(q.question)) { res[g] = 0; continue; }
      let pool = c.process ? top.filter((p) => !isProcess(p)) : top;
      pool = pool.slice(0, 8);
      let shown = fitFilter(q.question, pool, papers, isArabic(q.question) ? c.ar : c.en).shown;
      if (c.minOverlap) shown = shown.filter((p) => overlap(qTerms, p) >= c.minOverlap);
      res[g] = shown.length;
      if (shown.length) {
        score[g][set] += 1;
        if (set === 'in') score[g][isArabic(q.question) ? 'inAr' : 'inEn'] += 1;
      }
      if (g === 'base') for (const p of shown) { const k = String(p.sectionType || p.section || '?').toLowerCase().slice(0, 30); sectionHist[k] = (sectionHist[k] || 0) + 1; }
    }
    const base = fitFilter(q.question, top.slice(0, 8), papers, isArabic(q.question) ? 0.55 : 0.60).shown;
    console.log(`Q ${JSON.stringify({ set, id: q.id, ...res, terms: qTerms.length, best: base.map((p) => ({ s: +p.similarity.toFixed(3), sec: String(p.sectionType || '') + '|' + String(p.section || '').slice(0, 30), ov: +overlap(qTerms, p).toFixed(2), proc: isProcess(p), t: String(papers[p.paperId]?.title || '').slice(0, 50) })).slice(0, 3) })}`);
  }
}
const PAED_TITLE = /child(?!birth|bearing)|infant|neonat|newborn|paediatric|pediatric|adolescen/i;
const allPapers = Object.values(papers);
const birthOnly = allPapers.filter((p) => /childbirth|childbearing/i.test(p.title || '') && !PAED_TITLE.test(p.title || ''));
console.log(`CHILDBIRTH_ONLY_TITLES ${JSON.stringify({ papers: allPapers.length, childbirthOnly: birthOnly.length, sample: birthOnly.slice(0, 8).map((p) => String(p.title).slice(0, 70)) })}`);
console.log(`RESEARCH_ONLY ${JSON.stringify(Object.values(sets).flat().filter((q) => researchOnly(q.question)).map((q) => q.id))}`);
console.log(`SECTIONS ${JSON.stringify(Object.entries(sectionHist).sort((a, b) => b[1] - a[1]).slice(0, 40))}`);
console.log(`COUNTS ${JSON.stringify({ off: sets.off.length, in: sets.in.length, thesis: sets.thesis.length })}`);
for (const [g, s] of Object.entries(score)) console.log(`GATE ${g} ${JSON.stringify(s)}`);
