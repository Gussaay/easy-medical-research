// Fixes for the gaps found in an uploaded manuscript: pure helpers, tested in fixes.test.js.

import { isWorker, ofThemselves } from './proposalpeople.js';
import { countWords as count } from './wordcount.js';
import { lastFew } from './lastfew.js';
import { PRISMA_ITEMS, scanPrisma } from './prismaItems.js';
import { CONSORT_2025, SPIRIT_2025 } from './trialReporting.js';
import { statementEvidence } from './papertext.js';
import { normalizeEvidence } from './reviewEvidence.js';
import { prevalencePlan } from './sampleplanning.js';

// ---------------------------------------------------------------- keywords

// Common MeSH headings in child and public health research, with the wording that points to them.
const MESH = [
  ['Failure to Thrive', /failure to thrive|faltering growth|growth faltering/i],
  ['Malnutrition', /malnutrition|undernutrition|undernourish/i],
  ['Severe Acute Malnutrition', /severe acute malnutrition|\bsam\b/i],
  ['Growth Disorders', /stunting|stunted|wasting|underweight/i],
  ['Child, Institutionalized', /orphanage|institutional care|institutionali[sz]ed|children'?s home/i],
  ['Orphanages', /orphanage/i],
  ['Infant Nutritional Physiological Phenomena', /infant feeding|feeding practices/i],
  ['Breast Feeding', /breast ?feeding|breastfed|breast milk/i],
  ['Infant Formula', /infant formula|formula feeding|formula[- ]fed/i],
  ['Anemia', /an(a)?emia/i],
  ['Anemia, Iron-Deficiency', /iron[- ]deficiency/i],
  ['Diarrhea', /diarrh(o)?ea/i],
  ['Pneumonia', /pneumonia/i],
  ['Malaria', /malaria/i],
  ['Sepsis', /sepsis|septic/i],
  ['Neonatal Sepsis', /neonatal sepsis/i],
  ['Infant, Premature', /preterm|premature/i],
  ['Infant, Low Birth Weight', /low birth ?weight|\blbw\b/i],
  ['Jaundice, Neonatal', /neonatal jaundice|hyperbilirubin/i],
  ['Asphyxia Neonatorum', /birth asphyxia|perinatal asphyxia/i],
  ['Infant Mortality', /infant mortality|infant deaths?/i],
  ['Child Mortality', /child mortality|under-?five mortality/i],
  ['Immunization', /immuni[sz]ation|vaccination|vaccine/i],
  ['Vaccination Coverage', /vaccination coverage|immuni[sz]ation coverage/i],
  ['Tuberculosis', /tuberculosis|\btb\b/i],
  ['HIV Infections', /\bhiv\b/i],
  ['Sickle Cell Disease', /sickle cell/i],
  ['Hemophilia A', /h(a)?emophilia/i],
  ['Epilepsy', /epilep/i],
  ['Asthma', /asthma/i],
  ['Diabetes Mellitus, Type 1', /type 1 diabetes|t1dm/i],
  ['Cerebral Palsy', /cerebral palsy/i],
  ['Autism Spectrum Disorder', /autis/i],
  ['Child Development', /child development|developmental milestones/i],
  ['Developmental Disabilities', /developmental delay|developmental disabilit/i],
  ['Kangaroo-Mother Care Method', /kangaroo/i],
  ['Intensive Care Units, Neonatal', /\bnicu\b|neonatal intensive care|newborn unit/i],
  ['Intensive Care Units, Pediatric', /\bpicu\b|paediatric intensive care|pediatric intensive care/i],
  ['Health Knowledge, Attitudes, Practice', /knowledge,? attitudes?|\bkap\b/i],
  ['Hand Hygiene', /hand ?(?:hygiene|washing)|handwashing/i],
  ['Guideline Adherence', /adherence to|compliance with/i],
  ['Infection Control', /infection (?:prevention|control)/i],
  ['Renal Dialysis', /dialysis/i],
  ['Health Personnel', /health ?(?:care )?(?:workers?|personnel|staff|providers?|professionals?)/i],
  ['Nurses', /\bnurses\b/i],
  ['Mothers', /\bmothers?\b|maternal/i],
  ['Caregivers', /caregivers?/i],
  ['Risk Factors', /risk factors?|associated factors|determinants/i],
  ['Prevalence', /prevalence/i],
  ['Incidence', /incidence/i],
  ['Anthropometry', /anthropometr|weight-for-age|z-?score/i],
  ['Body Weight', /body weight|weight gain/i],
  ['Socioeconomic Factors', /socio-?economic|income|poverty/i],
  ['Refugees', /refugee|displaced/i],
  ['Armed Conflicts', /armed conflict|\bwar\b/i],
  ['Hospitals, Pediatric', /children'?s hospital|paediatric hospital|pediatric hospital/i],
];

const DESIGN_MESH = { 'cross-sectional': 'Cross-Sectional Studies', cohort: 'Cohort Studies', 'case-control': 'Case-Control Studies', rct: 'Randomized Controlled Trial', sr: 'Systematic Review', qualitative: 'Qualitative Research', diagnostic: 'Sensitivity and Specificity', quality: 'Quality Improvement' };

/** MeSH-style keywords from the title and abstract, best first. */
export function suggestKeywords({ title = '', abstract = '', text = '', design = null, places = [] } = {}) {
  // In a study of staff a children's unit names the place: "Child" is not a word to index it under.
  const staff = isWorker(title);
  const own = (x) => (staff ? ofThemselves(x) : x);
  const focus = own(`${title}\n${abstract}`);
  const wide = `${focus}\n${String(text).slice(0, 20000)}`;
  const out = [];
  // Named in the title, or more than once in the abstract: diarrhoea said once in the background is not what the paper is about.
  const twice = (re) => (focus.match(new RegExp(re.source, 'gi')) || []).length >= 2;
  for (const [term, re] of MESH) if (re.test(title) || twice(re)) out.push(term);
  if (!out.length) for (const [term, re] of MESH) if (re.test(focus)) out.push(term);
  // From the body only what the paper keeps coming back to: a condition named once in the background is not its subject.
  const often = (re) => (wide.match(new RegExp(re.source, 'gi')) || []).length >= 4;
  const young = /\b(infants?|newborns?|neonat\w*|bab(y|ies))\b/i.test(focus);
  for (const [term, re] of MESH) if (out.length < 5 && !out.includes(term) && (young || !/\b(Infant|Neonat|Breast)/.test(term)) && often(re)) out.push(term);
  if (/\binfants?\b|newborns?|neonat/i.test(focus)) out.push(/newborn|neonat/i.test(focus) ? 'Infant, Newborn' : 'Infant');
  else if (/\bchild(ren)?\b|under-?five|paediatric|pediatric/i.test(focus)) out.push('Child');
  if (design && DESIGN_MESH[design.id]) out.push(DESIGN_MESH[design.id]);
  for (const p of places) if (['Sudan', 'Egypt', 'Saudi Arabia', 'Ethiopia', 'Yemen', 'South Sudan'].includes(p)) out.push(p);
  return [...new Set(out)].slice(0, 8);
}

// ---------------------------------------------------------------- statements

/** Ready-to-edit statements for the parts a journal or a board expects. [Brackets] are for the author to fill. */
export function statementDrafts(id, { thesis = false } = {}) {
  const work = thesis ? 'this thesis' : 'this study';
  const D = {
    funding: [
      ['No funding', `This research received no specific grant from any funding agency in the public, commercial, or not-for-profit sectors.`],
      ['Self-funded', `This study was funded by the author${thesis ? ' as part of the requirements of the clinical MD degree' : 's'}. No external funding was received.`],
      ['Funded', `This study was funded by [name of funder] (grant number [number]). The funder had no role in the study design, data collection, analysis, interpretation, or the decision to publish.`],
    ],
    // Each one waits for the author's facts: none can go in as it stands (25 Dec 2026).
    ethics: [
      ['Approved', `Ethical approval for ${work} was obtained from the [name of ethics committee] (approval number [number], dated [date]). Permission was also obtained from the administration of [study site].`],
      ['Not required', `Ethical approval was not required for ${work} because [reason, for example it used anonymised routine data], as confirmed by [name of committee].`],
    ],
    consent: [
      ['Consent given', '[Written or verbal] informed consent was obtained from [who gave it] before [enrolment or data collection].'],
      ['Guardian of institution', 'For children without parents, consent was obtained from the legal guardian appointed by [institution], in line with national regulations.'],
      ['Waived', 'The need for informed consent was waived by [name of committee] because [reason].'],
    ],
    conflicts: [['None', 'The authors declare that they have no competing interests.']],
    data: [
      ['On request', 'The data that support the findings of this study are available from the corresponding author on reasonable request.'],
      ['Shared', 'The anonymised dataset is available at [repository name and link].'],
    ],
    contributions: [['CRediT', '[Author 1]: conceptualisation, methodology, data collection, formal analysis, writing (original draft). [Author 2]: supervision, methodology, writing (review and editing). All authors read and approved the final manuscript.']],
    acknowledgements: [['Standard', `I thank [supervisor's name] for supervision and guidance, the staff of [study site] for their help with data collection, and the families who took part in ${work}.`]],
    registration: [['Not applicable', `${thesis ? 'This study' : 'This study'} is observational and was not registered in a trial registry.`]],
    limitations: [
      ['Cross-sectional', 'This study has limitations. Its cross-sectional design shows associations at one point in time and cannot show cause and effect. It was done in a single centre, so the findings may not apply to other settings. Some information relied on records or recall, which may be incomplete.'],
    ],
    design: [
      ['Cross-sectional', 'This was a descriptive, cross-sectional, facility-based study conducted at [site], [city], from [month year] to [month year].'],
      ['Cohort', 'This was a prospective cohort study conducted at [site], [city], from [month year] to [month year].'],
    ],
  };
  return D[id] || [];
}

// ---------------------------------------------------------------- numbers

/** 95% confidence interval for a proportion (Wilson score), as percentages with one decimal. */
export function wilsonCI(events, total, z = 1.96) {
  const x = Number(events); const n = Number(total);
  if (!(n > 0) || !(x >= 0) || x > n) return null;
  const p = x / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  const r = (v) => Math.round(v * 1000) / 10;
  return { p: r(p), low: r(Math.max(0, centre - half)), high: r(Math.min(1, centre + half)) };
}

/** Sample size to estimate a proportion: n = z²p(1−p)/d², with an optional finite population. */
export function sampleSizeProportion(pPercent, dPercent, population = 0, z = 1.96) {
  return prevalencePlan({ p: Number(pPercent) / 100, margin: Number(dPercent) / 100, population, z })?.n ?? null;
}

// ---------------------------------------------------------------- citations

const FIX = {
  'cited-not-listed': 'Add the missing reference to the list, or correct the number in the text.',
  'listed-not-cited': 'Cite it where it supports a sentence, or remove it from the list.',
  'duplicate-number': 'Two entries share this number. Renumber the list.',
  gap: 'This number is skipped in the list. Renumber the list without gaps.',
  order: 'Number references in the order they are first cited.',
  'none-found': 'Check how citations appear in the text.',
};
const TITLE = {
  'cited-not-listed': 'Cited in the text, missing from the list',
  'listed-not-cited': 'In the list, never cited in the text',
  'duplicate-number': 'Number used twice in the list',
  gap: 'Numbers skipped in the list',
  order: 'Out of order',
  'none-found': 'No citations recognised',
};

/** Groups citation problems so each kind is listed once, with its fix and the numbers it affects. */
export function groupAudit(findings = []) {
  const groups = [];
  for (const f of findings) {
    let g = groups.find((x) => x.kind === f.kind);
    if (!g) { g = { kind: f.kind, title: TITLE[f.kind] || f.kind, fix: FIX[f.kind] || '', items: [] }; groups.push(g); }
    g.items.push(f);
  }
  const order = Object.keys(TITLE);
  return groups.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** The sentence in which a citation number first appears, to show where it is. */
export function citationContext(text, n) {
  const re = new RegExp(`[^.\\n]{0,160}\\[(?:[\\d,\\s–-]*\\b)?${n}(?:\\b[\\d,\\s–-]*)?\\][^.\\n]{0,80}`);
  const m = String(text).match(re);
  return m ? m[0].trim() : '';
}

// ---------------------------------------------------------------- searches

const STOP = new Set('a an the of in on at to for and or with among from by during between less than more under over study studies prevalence assessment evaluation patterns factors associated its their this that these those month months year years old aged age below above upto up one two three four five six seven eight nine ten twelve eighteen twenty first second hospital hospitals centre center city state sudan khartoum omdurman bahri'.split(' '));

/** A PubMed query for newer evidence on the topic of the title. */
export function topicQuery(title, sinceYear, places = []) {
  const placeWords = new Set(places.join(' ').toLowerCase().split(/[^a-z]+/).filter(Boolean));
  const raw = String(title || '').replace(/[^\w\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const words = raw.filter((w, i) => w.length > 2 && !STOP.has(w.toLowerCase()) && !/\d/.test(w)
    && !placeWords.has(w.toLowerCase())
    // A capitalised word in the middle of a lower-case title is a place or a name, not a topic.
    && !(i > 0 && /^[A-Z][a-z]/.test(w) && raw.filter((x) => /^[a-z]{4,}$/.test(x) && !STOP.has(x)).length >= 2));
  const core = [...new Set(words.map((w) => w.toLowerCase()))].slice(0, 5).join(' ');
  return sinceYear ? `${core} AND ("${sinceYear}"[dp] : "3000"[dp])` : core;
}

/** A short query from one sentence, to find a source for a claim. */
export function claimQuery(sentence) {
  return String(sentence || '').replace(/[^\w\s-]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w))
    .slice(0, 7).join(' ');
}

// ---------------------------------------------------------------- reporting checklists

const ITEM = (n, en, re) => ({ n, en, re });
export const CHECKLISTS = {
  STROBE: [
    ITEM('1a', 'Title or abstract names the study design', /cross-?sectional|cohort|case-?control/i),
    ITEM('1b', 'Abstract gives a balanced summary of what was done and found', /\babstract\b[\s\S]{0,3000}(results?|findings)/i),
    ITEM('2', 'Background and rationale', /\b(introduction|background|rationale|justification)\b/i),
    ITEM('3', 'Objectives, with any hypotheses', /\bobjectives?\b|\baims?\b|we aimed|this study aimed/i),
    ITEM('4', 'Study design presented early in the methods', /study design|this was an? [\w\s,-]{0,40}(study|survey)/i),
    ITEM('5', 'Setting, locations and dates of recruitment and data collection', /(study (area|setting|site)s?)|(conducted|carried out|done|undertaken|took place) (at|in|between|across)|(from|between) (\d{1,2} )?(january|february|march|april|may|june|july|august|september|october|november|december)/i),
    ITEM('6', 'Eligibility criteria and how participants were selected', /inclusion criteria|exclusion criteria|eligib|\bwere (included|enrolled|recruited)\b[^]{0,240}\bexcluded\b/i),
    ITEM('7', 'All outcomes, exposures and variables defined', /variables?|defined as|definition/i),
    ITEM('8', 'Sources of data and how each was measured', /data (were|was) collected|questionnaire|data collection tool|measured (using|with|by)|checklist/i),
    ITEM('9', 'Efforts to address bias', /\bbias\b/i),
    ITEM('10', 'How the sample size was reached', /sample size|calculated using|total coverage|all (eligible )?(infants|children|patients) (were|who)/i),
    ITEM('11', 'How quantitative variables were handled', /categori[sz]ed|grouped|z-?score|cut-?off/i),
    ITEM('12', 'Statistical methods, including for confounding and missing data', /statistical (analysis|methods)|spss|stata|\br software\b|chi-?square|t-?test|regression|generali[sz]ed estimating|\bGEE\b|mixed[- ](?:effects|model)|multilevel|random (?:effect|intercept)|\bholm\b|exact test|mann-?\s?whitney/i),
    ITEM('13', 'Numbers of participants at each stage', /(were|was) (enrolled|included|recruited|excluded)|response rate|flow (chart|diagram)/i),
    ITEM('14', 'Characteristics of participants', /characteristics|socio-?demographic|demographic|baseline|\b(mean|median|average) age\b|\baged? (group|between|from)\b|\b(were|was) (fe)?males?\b|\b(fe)?males? (were|was|accounted|made up)\b|\b(were|was) (women|men|girls|boys)\b/i),
    ITEM('15', 'Numbers of outcome events or summary measures', /\d+(\.\d+)?\s?%/),
    ITEM('16', 'Unadjusted and adjusted estimates with their precision (95% CI)', /95\s?%\s?(ci|confidence)|confidence interval|odds ratio|\bor\b\s?=|adjusted/i),
    ITEM('17', 'Other analyses, such as subgroups or sensitivity analyses', /subgroup|sensitivity analys|stratif/i),
    ITEM('18', 'Key results summarised with reference to the objectives', /\bdiscussion\b/i),
    ITEM('19', 'Limitations, including sources of bias', /limitation/i),
    ITEM('20', 'Cautious overall interpretation', /\bconclusions?\b/i),
    ITEM('21', 'Generalisability of the results', /generali[sz]|external validity|other settings/i),
    ITEM('22', 'Funding and the role of funders', /funding|funded by|financial support/i),
  ],
  'CONSORT 2025': CONSORT_2025,
  'SPIRIT 2025': SPIRIT_2025,
  'PRISMA 2020': PRISMA_ITEMS.map(i => ({ n: String(i.n), en: `${i.en}: ${i.note}`, re: i.patterns[0] })),
  'CARE 2013': [
    { ...ITEM('1', 'The title identifies a case report and its key diagnosis or treatment', /case report/i), section:'abstract' },
    { ...ITEM('2', 'Indexing terms including case report', /keywords?|key words/i), section:'abstract' },
    { ...ITEM('3', 'Abstract describes the unusual case, main findings, treatment and lesson', /abstract|case presentation/i), section:'abstract' },
    { ...ITEM('4', 'Why this case adds to the existing literature', /unusual|unique|rare|case report/i), section:'introduction' },
    { ...ITEM('5', 'De-identified clinical history, concerns and past care', /year-old|month-old|presented with|history of/i), section:'methods' },
    { ...ITEM('6', 'Important examination findings', /examination|clinical findings/i), section:'methods' },
    { ...ITEM('7', 'Chronology of the clinical episode in a table or figure', /timeline|chronolog|day [0-9]/i), section:'methods' },
    { ...ITEM('8', 'Diagnostic investigation, reasoning, challenges and prognosis', /investigation|diagnos/i), section:'methods' },
    { ...ITEM('9', 'Treatment, administration details and any changes', /treated with|treatment|managed with/i), section:'methods' },
    { ...ITEM('10', 'Follow-up findings, adherence and adverse events', /follow-?up|outcome|adverse event/i), section:'results' },
    { ...ITEM('11', 'Interpretation, relevant literature, caveats and clinically useful lesson', /discussion|limitation|lesson/i), section:'discussion' },
    { ...ITEM('12', 'Patient experience or perspective on care', /perspective|parents? (said|reported)/i), section:'discussion' },
    { ...ITEM('13', 'Consent to publish the case', /consent (?:for|to) publish|consent for publication|permission to publish/i), section:'statement' },
  ],
  'COREQ / SRQR': [
    ITEM('1', 'Who did the interviews and their training', /interviewer|research team/i),
    ITEM('9', 'Methodological approach (for example grounded theory)', /grounded theory|phenomenolog|thematic analysis|content analysis/i),
    ITEM('10', 'How participants were sampled', /purposive|snowball|convenience sampling/i),
    ITEM('14', 'Setting of data collection', /focus group|in-depth interview/i),
    ITEM('17', 'Interview guide', /interview guide|topic guide/i),
    ITEM('22', 'Data saturation', /saturation/i),
    ITEM('24', 'Number of coders', /coded|coders?|independently/i),
    ITEM('29', 'Quotations shown', /quot/i),
  ],
};

// Current registry: all screens use these canonical identifiers, source links
// and descriptions. Previous CONSORT numbers are not reused under the old key.
export const REPORTING_GUIDELINES = Object.freeze({
  STROBE: { label: 'STROBE (observational screening)', source: 'https://www.strobe-statement.org/checklists/', scope: 'Grouped core screening cues; use the official design-specific checklist and applicable extensions.' },
  'CONSORT 2025': { label: 'CONSORT 2025 (trial report)', source: 'https://doi.org/10.1136/bmj-2024-081123', scope: 'Independent cues mapped to 30 numbered items (42 rows including subitems); check the official form, participant-flow diagram and applicable extensions.' },
  'SPIRIT 2025': { label: 'SPIRIT 2025 (trial protocol)', source: 'https://doi.org/10.1136/bmj-2024-081477', scope: 'Independent cues mapped to 34 numbered items (53 rows including subitems); check the official form, participant schedule and applicable extensions.' },
  'PRISMA 2020': { label: 'PRISMA 2020 (systematic review)', source: 'https://www.prisma-statement.org/prisma-2020-checklist', scope: '27 grouped main-item cues; consult the official subitems, abstract checklist, flow diagram and relevant extensions.' },
  'CARE 2013': { label: 'CARE 2013 (case report)', source: 'https://www.care-statement.org/checklist', scope: '13 grouped screening cues; check all elements of the official case-report checklist.' },
  'COREQ / SRQR': { label: 'Qualitative reporting (COREQ subset)', source: 'https://www.equator-network.org/reporting-guidelines/coreq/', scope: 'Selected COREQ topics only, not an implementation of SRQR. Choose the appropriate qualitative reporting standard.' },
});
export const reportingOptions = () => Object.entries(REPORTING_GUIDELINES).map(([id, meta]) => ({ id, ...meta }));
export const reportingInfo = name => REPORTING_GUIDELINES[checklistFor(name)] || null;
export function officialReportingSource(name) {
  const supported = reportingInfo(name);
  if (supported) return supported.source;
  const label = String(name || '').toUpperCase();
  if (/^STARD/.test(label)) return 'https://equator-network.org/reporting-guidelines/stard/';
  if (/^SQUIRE/.test(label)) return 'https://www.squire-statement.org/';
  if (/^SRQR/.test(label)) return 'https://equator-network.org/reporting-guidelines/srqr/';
  if (/^PRISMA-P/.test(label)) return 'https://www.prisma-statement.org/protocols';
  return 'https://www.equator-network.org/';
}


/**
 * The text a checklist may count as evidence: no contents page, no list of
 * abbreviations, no keywords line and no reference list, since a heading or
 * an abbreviation there says nothing about what the paper reports.
 */
const bodyOnce = lastFew((text) => {
  const keep = [];
  let skipping = false;
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const head = line.toLowerCase().replace(/^[\d.\s]+/, '').replace(/[:.]$/, '');
    if (/^(table of contents|contents|list of (abbreviations|acronyms|tables|figures)|abbreviations|acronyms)$/.test(head)) { skipping = true; continue; }
    if (/^(references?|bibliography|literature cited|appendix|appendices|annex(es)?)$/.test(head)) break;
    // Contents lines: several "Heading 26" page numbers, "Chapter (4)" runs or dotted leaders.
    const pages = (line.match(/[A-Za-z)][^\d\n]{1,80}?\s\d{1,3}(?=\s|$)/g) || []).length;
    const chapters = (line.match(/chapter\s*\(?\s*[\divx]+\s*\)?/gi) || []).length;
    const toc = /\.{4,}\s*\d+\s*$/.test(line) || chapters >= 2 || (pages >= 3 && (line.match(/\b\d\.\d\b/g) || []).length >= 2)
      || /^[\d.]*\s*[A-Za-z][\w\s,&()-]{2,80}\s\d{1,3}$/.test(line) && line.split(/\s+/).length <= 10;
    // Abbreviation lists: "CI: confidence interval; SD: standard deviation".
    const abbrevs = (line.match(/\b[A-Z][A-Za-z0-9-]{0,9}\s*[:=]\s*[a-z][a-z ]{2,40}[;,]/g) || []).length;
    if (toc || abbrevs >= 3) { skipping = skipping && !line; continue; }
    if (skipping && line && line.split(/\s+/).length > 20) skipping = false;
    if (skipping) continue;
    keep.push(raw.replace(/key\s*words?\s*[:：]\s*(?:[^;\n]{1,60};\s*)+[^;\n\s]+(?:\s[^;\n\s]+)?/gi, ' '));
  }
  return keep.join('\n');
});
export function bodyForChecklist(text) { return bodyOnce(text); }

// Where in the paper each STROBE item belongs, for evidence and for drafts.
const WHERE = {
  '1a': 'abstract', '1b': 'abstract', 2: 'introduction', 3: 'introduction',
  4: 'methods', 5: 'methods', 6: 'methods', 7: 'methods', 8: 'methods', 9: 'methods', 10: 'methods', 11: 'methods', 12: 'methods',
  13: 'results', 14: 'results', 15: 'results', 16: 'results', 17: 'results',
  18: 'discussion', 19: 'discussion', 20: 'discussion', 21: 'discussion', 22: 'statement',
};
// Stronger evidence than a single word where a heading would otherwise count.
const STRONG = {
  STROBE: {
    18: /(main|key|principal|major) (finding|result)s?|this study (found|showed|revealed|demonstrated)|our (study|results|findings) (found|showed|revealed|demonstrated|indicate)|the present study (found|showed)/i,
    19: /limitations? (of|in) (this|the|our|the present) (study|research)|(this|our|the) study (has|had) (some |several )?limitations?|a (major |main )?limitation|(was|is) limited by|limitations? (include|were|was)/i,
    20: /in conclusion|we conclude|(this|our|the) study (concludes|suggests|indicates)|these findings (suggest|indicate)|should be interpreted with caution/i,
    12: /confound|missing (data|values|information|records)|incomplete (data|records)|adjust(ed|ing|ment)? for|multivariab|multivariate|multiple (logistic )?regression|logistic regression|stratified analys|generali[sz]ed estimating|\bGEE\b|mixed[- ](?:effects|model)|multilevel|random (?:effect|intercept)|missing (?:answers?|entries)|with no (?:answer|value)/i,
    16: /95\s?%\s?(ci|confidence)|\bci\s?[:=]?\s?\d|odds ratio|\b(a?or)\s?[=:]\s?\d|adjusted (odds|for)|p\s?[<=>]\s?0?\.\d/i,
  },
};

const sectionOf = (sections, where) => {
  if (where === 'abstract') return [sections.abstract, sections.front].filter(Boolean).join('\n');
  if (where === 'introduction') return [sections.introduction, sections.problem, sections.rationale, sections.objectives].filter(Boolean).join('\n');
  if (where === 'discussion') return [sections.discussion, sections.limitations, sections.conclusion].filter(Boolean).join('\n');
  return sections[where] || '';
};

// The headings under which a paper answers an item in its own words, as STROBE itself names them.
const HEADS = {
  4: /study design/, 5: /(study )?(setting|area|sites?|location)( and (setting|period|dates?|duration))?|study (period|duration)/, 6: /(study )?(participants|population)|eligibility( criteria)?|(inclusion|exclusion)( and (inclusion|exclusion))? criteria/,
  7: /(study )?variables( and (definitions|outcomes))?|outcomes?( measures)?|(operational )?definitions/, 8: /data (sources?|collection)[\w ,/]*|measurements?|(data sources?[ /]*)?measurement/, 9: /bias|(efforts|steps) to (address|reduce) bias/,
  10: /(sample|study) size[\w ]*/, 11: /quantitative variables|data (handling|management)/, 12: /statistical (analysis|methods)|data analysis( plan)?|analysis plan/, 14: /descriptive data|(participant|patient|sample|respondent|background)s?'? (characteristics|profile)|characteristics of [\w ]+/,
  15: /outcome data|main results|primary outcome/, 17: /other analyses|(secondary|sensitivity|subgroup|exploratory) analys[ei]s/, 18: /key results|(summary of )?(main|key|principal) findings/, 19: /(strengths and )?limitations( and strengths)?( of the study)?/, 20: /interpretation|conclusions?/, 21: /generali[sz]ability/, 22: /funding( statement)?|financial support/,
};
/** The words under a heading of that name, as the evidence of the item: a match as String.match gives it, or null. */
function underHeading(body, head, name) {
  if (!head || (CHECKLISTS[name] && name !== 'STROBE')) return null;
  const re = new RegExp(`^[ \\t]*(?:#+[ ]*)?(?:\\d+(?:\\.\\d+)*[.)]?[ \\t]*)?(?:${head.source})[ \\t]*[:.]?[ \\t]*\\n+[ \\t]*([^\\n]{40,})`, 'im');
  const m = body.match(re);
  return m && !/\[[^\]]{3,}\]/.test(m[m.length - 1]) ? m : null;
}

/** Each checklist item, marked found or not, with the words that showed it. */
export function runChecklist(name, text, split) {
  name = checklistFor(name);
  const items = CHECKLISTS[name] || [];
  const statements = items.length ? statementEvidence(text) : {};
  const statementIds = ({
    STROBE: { '22':'funding' },
    'CONSORT 2025': { '2':'registration', '4':'data', '5a':'funding', '5b':'conflicts' },
    'SPIRIT 2025': { '4':'registration', '6':'data', '7a':'funding', '7b':'conflicts', '30':'ethics', '32a':'consent' },
    'PRISMA 2020': { '25':'funding', '26':'conflicts' },
  })[name] || {};
  const declaration = id => statements[statementIds[id]] || '';
  if (name === 'PRISMA 2020') {
    const rows = scanPrisma(bodyForChecklist(text), split);
    return items.map((it, index) => {
      const row = rows[index];
      const lead = statementIds[it.n] ? declaration(it.n) : row.quote;
      const quote = lead && normalizeEvidence(text).includes(normalizeEvidence(lead)) ? lead : '';
      return { ...it, guideline: name, section: ({Title:'front', Abstract:'abstract', Introduction:'introduction', Methods:'methods', Results:'results', Discussion:'discussion'})[row.section] || 'statement', group: row.section, sourceSection: row.where, label: row.en, ar: row.ar, note: row.note, found: Boolean(quote), where: quote };
    });
  }
  const body = bodyForChecklist(text);
  const sections = split ? split(body) : null;
  return items.map((it) => {
    const where = name === 'STROBE' ? WHERE[it.n] : it.section || null;
    const scoped = sections && where && where !== 'statement' ? sectionOf(sections, where) : '';
    const currentTrial = name === 'CONSORT 2025' || name === 'SPIRIT 2025';
    const t = currentTrial && sections && it.n === '1a'
      ? (sections.front || body.trim().split('\n')[0] || '')
      : currentTrial && sections && it.n === '1b' ? (sections.abstract || '')
        : currentTrial && sections && where && where !== 'statement' && Object.values(sections).some((v) => v && typeof v === 'string')
          ? (scoped || (sections.methods || sections.results || sections.introduction ? '' : body))
          : scoped && scoped.split(/\s+/).length > 30 ? scoped : body;
    const re = STRONG[name]?.[it.n] || it.re;
    const hit = t.match(re);
    const m = hit || underHeading(body, HEADS[it.n], name);
    const origin = hit ? t : body;
    const at = m ? origin.slice(Math.max(0, m.index - 50), m.index + m[0].length + 70).replace(/\s+/g, ' ').trim() : '';
    const lead = statementIds[it.n] ? declaration(it.n) : at;
    const quote = lead && normalizeEvidence(text).includes(normalizeEvidence(lead)) ? lead : '';
    return { ...it, guideline: name, section: where || 'methods', found: Boolean(quote), where: quote };
  });
}

// A starting draft for each missing STROBE item, with [brackets] for the facts only the author knows.
const DRAFT = {
  '1a': 'This was a [descriptive cross-sectional] study.',
  '1b': '[One sentence each on the objective, design, setting, participants, main results with numbers, and conclusion.]',
  2: '[Two or three sentences on what is already known about the problem and why this study was needed.]',
  3: 'The objective of this study was to [determine …] among [population] in [setting].',
  4: 'This was a [descriptive cross-sectional] study conducted at [setting].',
  5: 'The study was conducted at [setting] from [month year] to [month year]. Data were collected [how and by whom].',
  6: 'All [infants] aged [range] who [criteria] were included. [Infants] with [conditions] were excluded.',
  7: 'The main outcome was [outcome], defined as [definition, for example weight-for-age Z-score below −2]. Other variables were [list].',
  8: 'Data were collected using a [structured questionnaire / data collection sheet]. Weight was measured with [instrument] and length with [instrument].',
  9: 'To reduce [measurement / selection] bias, [what was done, for example the same calibrated scale was used and two people took each measurement].',
  10: 'The sample size was [calculated using … / all eligible infants during the study period], giving [n] participants.',
  11: '[Variable] was grouped as [categories / cut-offs], following [WHO 2006 growth standards].',
  12: 'Data were analysed with [SPSS version …]. Categorical variables are shown as numbers and percentages and compared with [the chi-square test]; a p-value below 0.05 was taken as significant. [How missing data were handled.]',
  13: 'Of [n] [infants] screened, [n] were eligible and [n] were included; [n] were excluded because [reasons].',
  14: 'Of the [n] participants, [n] ([%]) were [male]; the mean age was [x] ([SD]) [months].',
  15: '[The number and percentage with the main outcome.]',
  16: '[The main estimate] was [x]% (95% CI [low] to [high]).',
  17: '[Any subgroup or sensitivity analysis, or say that none was done.]',
  18: 'The main finding of this study was that [key result], which answers the objective of [objective].',
  19: 'This study has limitations. [It was conducted in one centre, so … ; the cross-sectional design cannot show cause and effect; …]',
  20: 'These results should be interpreted with caution, given [limitations] and the findings of similar studies [refs].',
  21: 'The findings may apply to [similar settings], but [why they may not apply elsewhere].',
  22: 'This study received no external funding. [Or name the funder and its role.]',
};

/** A first draft of a missing item and the section it goes in. */
export function checklistDraft(item, about = '') {
  const section = item.section === 'statement' ? 'statement' : item.section || 'methods';
  if (item.guideline && item.guideline !== 'STROBE') return { section, text: `[Report the following, using actual study facts: ${item.en}.]` };
  let text = DRAFT[item.n] || `[${item.en}.]`;
  // The examples follow the people the paper is about: a study of health workers weighs no infants.
  if (about && !INFANTS.test(about)) text = text.replace(/\[infants\]/g, '[participants]').replace(/\[Infants\]/g, '[Participants]').replace('all eligible infants', 'all who were eligible');
  // The paper names its own test already: the draft asks only for what it leaves out.
  if (String(item.n) === '12' && TESTS.test(about)) text = '[Say how missing data were handled, and what the analysis was adjusted for.]';
  if (about && !GROWTH.test(about)) {
    text = text.replace(', following [WHO 2006 growth standards]', ' because [the reason, or the guideline that sets them]').replace(', for example weight-for-age Z-score below −2', '')
      .replace(' Weight was measured with [instrument] and length with [instrument].', ' [How each main variable was measured.]');
  }
  return { section, text };
}
const TESTS = /generali[sz]ed estimating|\bGEE\b|regression|mixed[- ](?:effects|model)|multilevel|chi-?\s?square|fisher|t-?\s?test|mann-?\s?whitney|anova|kruskal/i;
const INFANTS = /\b(infants?|newborns?|neonat\w*|bab(y|ies))\b/i;
const GROWTH = /weight-for-(age|height|length)|height-for-age|z-?scores?|anthropometr|stunt(ed|ing)|wasting|underweight|failure to thrive|growth (standards|charts?|faltering)/i;

/** The prompt that drafts the missing items from the paper's own facts. */
export function checklistPrompt(name, missing, text) {
  return `You help a medical author complete the ${name} reporting checklist for the paper below.
For each missing item, write the sentence or short paragraph that should be added to the paper, using ONLY facts in the paper.
Where a fact is not in the paper, put a short placeholder in [square brackets] for the author. Do not invent numbers, dates, names or references.
Reply with JSON only, as {"items":[{"n":"item number","text":"the sentence(s) to add"}]}.

Missing items:
${missing.map((i) => `${i.n}. ${i.en} (goes in: ${i.section})`).join('\n')}

Paper:
${String(text || '').slice(0, 24000)}`;
}

/** The JSON object in a model's reply, or null. */
export function parseJsonReply(reply) {
  const t = String(reply || '').replace(/```(?:json)?/gi, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(t.slice(start, end + 1)); } catch { return null; }
}

/** Which checklist fits a design guideline name such as "STROBE" or "COREQ / SRQR". */
export function checklistFor(guideline = 'STROBE') {
  const label = String(guideline || '').trim().replace(/\s*\([^)]*\)\s*$/, '').toUpperCase();
  if (/^CONSORT(?: 2010| 2025)?$/.test(label)) return 'CONSORT 2025';
  if (/^SPIRIT(?: 2013| 2025)?$/.test(label)) return 'SPIRIT 2025';
  if (/^CARE(?: 2013)?$/.test(label)) return 'CARE 2013';
  if (/^(PRISMA|PRISMA 2020)$/.test(label)) return 'PRISMA 2020';
  if (/^(COREQ|COREQ \/ SRQR)$/.test(label)) return 'COREQ / SRQR';
  return Object.keys(CHECKLISTS).find(k => k.toUpperCase() === label) || null;
}

export { count as countWords };

/**
 * The counts a paper reports with their percentage ("45 of 70 (64.3%)", "28/70"), each with the
 * words around it, so a confidence interval says which figure it belongs to.
 */
export function countsIn(text, max = 6) {
  const out = [];
  const add = (x, n, sentence, at) => {
    if (!(n >= 10 && x > 0 && x <= n) || out.some((o) => o.x === x && o.n === n)) return;
    const from = Math.max(0, at - 90);
    const said = sentence.slice(from, at + 90).replace(/\s+/g, ' ').trim();
    out.push({ x, n, said: `${from ? '…' : ''}${said}${at + 90 < sentence.length ? '…' : ''}` });
  };
  const body = String(text || '').split(/^\s*(?:references|bibliography)\s*$/im)[0];
  for (const s of body.split(/(?<=[^\d\s][.!?])\s+/)) {
    for (const m of s.matchAll(/\b(\d{1,6})\s*(?:\/|(?:out )?of(?: the)?)\s*(\d{2,6})\b(?=[^.]{0,40}\d\s*%|\s*\()/gi)) add(Number(m[1]), Number(m[2]), s, m.index);
    // "45 (64.3%)": the percentage, given to a decimal, says what it is a share of.
    for (const m of s.matchAll(/(?<!\/\s?|of (?:the )?|\d)\b(\d{1,5})(?:\s+[a-z]+){0,3}\s*\(\s*(\d{1,2}\.\d{1,2})\s*%\s*\)/gi)) {
      const x = Number(m[1]); const n = Math.round((100 * x) / Number(m[2]));
      if (Math.abs((100 * x) / n - Number(m[2])) <= 0.06) add(x, n, s, m.index);
    }
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}
