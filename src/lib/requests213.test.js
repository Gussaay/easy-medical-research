// The requests of the v1.0.213 report (25 Dec 2026), each on made-up words.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  asAssociation, consentForm, coverLabels, draftOf, fieldWork, fullProposal, mismatches, namedDesign, nearestFirst, newProposal, notAdjusted, openPoints, openStep, readSuggestion, searchPlan, setFields, stepPrompt, suggestDesign, templateOf, withChain,
} from './proposalchain.js';
import { claimFlags, ruleFlags } from './proposalclaims.js';
import { numberCitations } from './proposalcites.js';
import { measuresExposure } from './proposalpeople.js';
import { sampleHeadline, sampleSentence } from './samplesentence.js';

import { nextPacificMidnight } from './whybusy.js';
import { askPinned } from './pinned.js';
import { askOwnKeyAgain } from './aiconsent.js';
import { canRetry, checkReply } from './fullreview.js';
import { stopWords } from './reviewrunner.js';
import { anova, tTestIndependent } from './stats.js';
import { significanceCorrections } from './resultscheck.js';
import { correctSentence, correctText, guardItem, holdsTableCells, isTableText, neverSuggest, offered, overclaims } from './suggestguard.js';
import { parseEdits } from './editAssist.js';
import { tidySpacing } from './papertext.js';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T12:00:00Z') });
const F = { idea: 'Cross sectional study: IMNCI clinical mentorship in Sudan', P: 'Health workers in primary health centres', I: 'IMNCI clinical mentorship (at least 3 visits in 12 months)', C: 'no mentorship', O: 'correct care of sick children', question: 'Does mentorship improve correct care of sick children?', setting: 'Three states, April to June 2027', design: 'cross' };
const start = (f = F, templateId = 'thesis') => setFields(withChain(newProposal({ id: 'p', templateId })), f);

test('N1: a design named in the idea, the question or the title is the one suggested', () => {
  const { design, ...rest } = F;
  assert.equal(suggestDesign(rest).id, 'cross'); assert.match(suggestDesign(rest).why, /your idea says “Cross sectional”/);
  assert.equal(openStep(start(rest), 'design').chain.f.design, 'cross');
  assert.match(stepPrompt('design', start(rest)), /named the design: Cross-sectional study\. Keep it/);
  assert.equal(namedDesign({ title: 'A cluster randomised trial of training' }), 'crct'); assert.equal(namedDesign({ idea: 'a randomised controlled trial' }), 'rct');
  assert.equal(namedDesign({ idea: 'A cohort of children with zinc' }), '');
});

test('E12: the first search already asks for the other names, in titles and abstracts', () => {
  const s = searchPlan('IMNCI AND mentorship');
  assert.match(s.epmc, /TITLE_ABS:\(IMNCI OR IMCI OR "integrated management of childhood illness"\) AND TITLE_ABS:\(mentorship OR mentoring/);
  assert.match(s.pubmed, /^\(IMNCI OR IMCI/); assert.equal(searchPlan('IMCI mentorship').names.length, 2);
  assert.equal(searchPlan('zinc for children with diarrhoea').pubmed, 'zinc for children with diarrhoea'); assert.equal(searchPlan('zinc[tiab] OR iron').typed, true);
  const list = nearestFirst([{ title: 'Hospital costs', abstract: 'IMCI was mentioned' }, { title: 'Mentoring nurses in IMCI', abstract: '' }], s.names);
  assert.equal(list[0].title, 'Mentoring nurses in IMCI');
});

test('N3: a protocol of an observational study has no trial headings', () => {
  const p = start(F, 'clinical');
  assert.match(templateOf(p).name, /STROBE/); assert.match(coverLabels(p)[0], /STROBE/);
  const doc = fullProposal({ ...openStep(p, 'design'), cover: { label: 'Clinical study protocol (SPIRIT-lite)' } }, [], { papers: [] });
  assert.doesNotMatch(doc, /SPIRIT|Trial design|Intervention & comparator|\nIntervention:/); assert.match(doc, /Study design & setting/);
  assert.match(templateOf(start({ ...F, design: 'rct' }, 'clinical')).name, /SPIRIT/);
});

test('N4, N6: roles decide what is adjusted for, and the text is held to them', () => {
  assert.equal(measuresExposure('Time since IMNCI training', F), false); assert.equal(measuresExposure('Number of mentorship visits', F), true);
  const v = (name, role) => ({ name, role, type: 'number' });
  const vars = [v('Correct care', 'outcome'), v('Mentorship', 'exposure'), v('Years of experience', 'confounder'), v('Time since IMNCI training', 'confounder'), v('Sex of the child', 'confounder')];
  const p = start({ ...F, vars, analysis: 'A multilevel logistic model will adjust for years of experience and sex of the child.', weak: '' });
  const said = mismatches(p).map((x) => x.en).join('\n');
  assert.doesNotMatch(said, /measures the exposure itself/); assert.match(said, /“Time since IMNCI training” is marked/);
  assert.deepEqual(notAdjusted(p.chain.f), ['Time since IMNCI training']);
  assert.match(draftOf('measures', p).weak, /adjusts for years of experience, sex of the child, but/);
  assert.match(draftOf('measures', start({ ...F, vars })).analysis, /time since IMNCI training/i);
});

test('N5: teaching the observers is not field work', () => {
  const t = [['Protocol', '2027-01'], ['Observer training and pilot', '2027-03'], ['Data collection in the centres', '2027-04'], ['Writing', '2027-07']].map(([name, m], i) => ({ name, months: [2, 1, 3, 2][i], start: `${m}-01T12:00:00Z` }));
  assert.equal(fieldWork(t).from, 2027 * 12 + 3);
  assert.doesNotMatch(mismatches({ ...start(), timeline: t }).map((x) => x.en).join('\n'), /field work in the timeline/);
});

test('N7: the cluster can be a health worker, who holds consultations', () => {
  const calc = { kind: 'cluster2', p1: 40, p2: 60, clusterSize: 4, icc: 0.1, dropout: 0 };
  assert.match(sampleSentence(calc, 'health workers', { trial: false }).text, /health workers per group .* with 4 consultations in each, \d+ consultations in all/);
  assert.match(sampleSentence(calc, 'health centres', { trial: false }).text, /participants in each/);
});

test('E13: the sample size row holds counts, never a piece of a sentence', () => {
  const long = 'Assuming correct care in 45% vs. 65% of consultations, a design effect of 1.3 and 10% loss, the study will include in total 74 health workers (37 per group), 296 consultations, and 36 centres in the three states where the programme has run for at least a year.';
  assert.equal(sampleHeadline(long), '74 health workers (37 per group), 296 consultations, 36 centres');
});

test('N8: the consent form speaks plainly', () => {
  const p = openStep(openStep(start(), 'design'), 'measures');
  const form = consentForm(p, { who: 'worker' });
  assert.match(form, /whether you have had IMNCI clinical mentorship\./); assert.doesNotMatch(form, /at least 3 visits/);
});

test('N10: a study that randomises nothing speaks of an association, and the software named is not missing', () => {
  assert.equal(asAssociation('To evaluate the effect of clinical mentorship on correct care among nurses.'), 'To evaluate the association between clinical mentorship and correct care among nurses.');
  const got = readSuggestion('aims', { general: 'To evaluate the effect of mentorship on correct care', aims: ['To determine the impact of mentorship on referral'] }, [], F);
  assert.match(got.general, /association between mentorship and correct care/); assert.match(got.aims[0], /association between/);
  assert.match(draftOf('aims', start()).general, /is associated with/);
  const plan = readSuggestion('plan', { ethics: 'Approval will be sought.', missing: ['statistical software', 'ethics committee'] }, [], { ...F, analysis: 'Analysis will be done in Stata or R.' });
  assert.deepEqual(plan.missing, ['ethics committee']);
  assert.match(mismatches(start({ ...F, general: 'To evaluate the effect of mentorship on care' })).map((x) => x.en).join(), /speak of an effect/);
});

test('E4: evidence said to be missing, and a number with no source, are shown with no citation too', () => {
  const lack = 'There is a notable lack of localized evidence from Sudan on this approach.';
  assert.equal(ruleFlags(lack, { listed: [], papers: [] })[0].kind, 'nostudy');
  assert.equal(ruleFlags('Among the papers found for this proposal, there is a lack of evidence from Sudan.', { listed: [], papers: [] }).length, 0);
  const why = 'Pneumonia causes 15% of deaths in young children in the region. Nurses see most of these children first.';
  assert.deepEqual(claimFlags(why, { listed: [], papers: [] }, null, { bare: true }).map((x) => x.kind), ['bare']);
  assert.equal(claimFlags(why, { listed: [], papers: [] }).length, 0);
  assert.match(openPoints(start({ ...F, why })).map((x) => x.en).join('\n'), /number with no source/);
});

test('N2: a small first letter does not keep a name out of the numbers', () => {
  const papers = [{ id: 'a', title: 'Training of health workers in the centres', year: 2003, authors: [{ family: 'al Fadil' }] }, { id: 'b', title: 'B', year: 2010, authors: [{ family: 'El-Amin' }] }];
  const got = numberCitations(['Care was poor (al Fadil, 2003) and later better (El Amin, 2010).'], { listed: papers, papers });
  assert.match(got.texts[0], /poor \[1\] and later better \[2\]/);
});

// ---------------------------------------------------------------- the paper check

const GOOGLE_DAY = JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '20' }] }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '13s' }] } });
const res = (status, body = '', headers = {}) => ({ status, ok: false, headers: { get: (k) => headers[k] ?? null }, text: async () => body });
const askWith = (r, provider = 'gemini') => askPinned({ provider, model: provider === 'gemini' ? 'gemini-3.5-flash' : 'openai/gpt-oss-120b', prompt: 'p', geminiKey: 'k', groqKey: 'k', fetchImpl: async () => r }).then(() => null, (e) => e);

test('M2: a key that stops says why, and when it works again', async () => {
  const now = Date.now();
  const day = await askWith(res(429, GOOGLE_DAY));
  assert.equal(day.code, 'exhausted'); assert.match(day.message, /has used its requests for today on gemini-3\.5-flash\. It works again on Saturday at/);
  assert.equal(day.retryAt, Date.parse('2026-12-26T08:00:00Z')); assert.equal(day.busy, true);
  // Asked again it would say the same: the review does not spend its tries on it.
  assert.equal(askOwnKeyAgain({ provider: 'gemini' }, 1, day), false); assert.equal(canRetry(day), false);
  const minute = await askWith(res(429, GOOGLE_DAY.replace('PerDay', 'PerMinute').replace('13s', '41.5s')));
  assert.equal(minute.code, 'rate'); assert.equal(minute.retryAt, now + 41500); assert.match(minute.message, /one minute/); assert.equal(askOwnKeyAgain({ provider: 'gemini' }, 1, minute), true);
  const down = await askWith(res(503, '{"error":{"message":"The model is overloaded."}}'));
  assert.equal(down.code, 'overloaded'); assert.match(down.message, /Google's servers are overloaded.*Your key is fine/);
  assert.equal((await askWith(res(429))).code, 'unsaid');
  const groq = await askWith(res(429, 'Rate limit reached on requests per day (RPD): Limit 1000. Please try again in 1h26m24s.'), 'groq');
  assert.equal(groq.code, 'exhausted'); assert.equal(groq.retryAt, now + (86 * 60 + 24) * 1000);
  assert.match(stopWords({ name: 'Gemini', said: down.message }), /servers are overloaded/);
});

test('M2: midnight Pacific is found on both sides of a clock change', () => {
  assert.equal(new Date(nextPacificMidnight(Date.parse('2026-07-01T12:00:00Z'))).toISOString(), '2026-07-02T07:00:00.000Z');
  assert.equal(new Date(nextPacificMidnight(Date.parse('2026-03-08T09:00:00Z'))).toISOString(), '2026-03-09T07:00:00.000Z');
  assert.equal(new Date(nextPacificMidnight(Date.parse('2026-12-25T07:59:00Z'))).toISOString(), '2026-12-25T08:00:00.000Z');
});

// Two groups that differ in weight, and an intake measured per kg: made-up numbers.
const FIELDS = [{ name: 'grp', label: 'Poor growth', type: 'yesno' }, { name: 'intake', label: 'Milk intake', type: 'number' }];
const RECORDS = Array.from({ length: 30 }, (_, i) => ({ values: { grp: i % 2 ? 'yes' : 'no', intake: (i % 2 ? 188 : 178) + ((i * 7) % 23) } }));
const DATA = { fields: FIELDS, records: RECORDS };
const groups = ['no', 'yes'].map((g) => RECORDS.filter((r) => r.values.grp === g).map((r) => r.values.intake));
const F_TEST = anova(groups);
const ADJUSTED = 'Adjusted for weight, the difference between "yes" and "no" is 5.2 (95% CI -1.1 to 11.5, p = 0.104).';

test('M3: every test on one variable is held to its corrected result, also when the p value stands in the table above', () => {
  const welch = tTestIndependent(...groups, true).p;
  const [c] = significanceCorrections([{ field: FIELDS[1], p: welch, holmP: welch, adjusted: ADJUSTED }], [], DATA, 'grp');
  const p = F_TEST.p.toFixed(5).replace(/0+$/, '');
  assert.ok(c.written.includes(String(Number(p))), `${p} in ${c.written}`);
  const table = `F statistic ${F_TEST.statistic.toFixed(2)}\nP value ${p}`;
  const claim = 'There is a statistically significant difference in the milk intake between the two groups.';
  const [item] = checkReply('{"summary":"","fixes":[]}', `${table}\n${claim}`, 'k', '', { paper: claim, corrections: [c] }).items;
  assert.match(item.replace, /^There is a difference in the milk intake.*not statistically significant after adjustment for weight \(difference 5\.2/);
  // Another variable under the same table is left alone.
  assert.equal(overclaims('Age showed a significant difference.', [c], table).length, 0);
});

test('M4: the abstract gives the p value Compare recommends, in as many words as before', () => {
  const [c] = significanceCorrections([{ field: { name: 'feed', label: 'feeding' }, test: "Fisher's exact", p: 0.0196, holmP: 0.183, adjusted: '' }], [{ vars: ['out', 'feed'], written: '0.011', chiP: 0.0109, test: "Fisher's exact test" }]);
  const before = 'Sixty infants were weighed. However, a significant association was identified between growth and feeding (p = 0.011). Screening is advised.';
  const { text, fixed } = correctText(before, [c]);
  assert.equal(text, 'Sixty infants were weighed. No significant association remained after correction between growth and feeding (p=0.020, uncorrected). Screening is advised.');
  assert.ok(text.split(' ').length <= before.split(' ').length); assert.equal(fixed.length, 1); assert.equal(overclaims(text, [c]).length, 0);
  assert.match(correctSentence('There was a significant association (p = 0.011).', c), /\(p = 0\.020, Fisher's exact test\)\. This result was not/);
});

test('M5: every offer in brackets is the same kind of item, and records have no response rate', () => {
  const own = 'Data were collected with a questionnaire.';
  const a = guardItem({ kind: 'add', text: '[Add if true: All mothers who were invited took part, a response rate of 100%]' }, { own });
  const b = guardItem({ kind: 'add', text: 'The response rate was 100% among the mothers.' }, { own });
  for (const x of [a, b]) { assert.equal(x.flag, 'fill'); assert.ok(x.ifTrue.length); assert.ok(x.plainText); }
  assert.equal(a.plainText, 'All mothers who were invited took part, a response rate of 100%.');
  const part = guardItem({ kind: 'add', text: '[Add if true: reported following STROBE]' }, { own });
  assert.ok(part.ifTrue); assert.equal(part.plainText, undefined); assert.deepEqual(offered(part), { words: 'reported following STROBE', whole: false });
  const records = 'Secondary data were taken from the medical records of the ward.';
  assert.equal(guardItem({ kind: 'add', text: '[Add if true: The response rate was 100%]' }, { own: records }), null);
  assert.equal(guardItem({ kind: 'add', text: 'The response rate was 100% for the infants.' }, { own: `${records} Focus group discussions were held with the staff.` }), null);
});

test('E6: the cells of a table are never tidied, and a sentence after a citation gets its space', () => {
  assert.equal(holdsTableCells('Frequency Percent female 37 52.9 % male 33 47.1 % total 70 100 %'), true);
  assert.equal(isTableText('female 37 52.9 %'), true);
  assert.equal(holdsTableCells('In the first year 37 infants were female, and 52.9 % of them were under six months of age.'), false);
  assert.equal(tidySpacing('It is common [2].The rate was 10 % (12).In 2019 it fell.'), 'It is common [2]. The rate was 10% (12). In 2019 it fell.');
});

test('P10: no suggestion writes an approval, a consent or a date, removes a caution, or turns a plan into a deed', () => {
  const own = 'The observations are planned for April to June 2027. This paper uses simulated data. Nurses were counted.';
  const now = new Date('2026-12-25T12:00:00Z');
  assert.equal(neverSuggest('', 'Ethical approval was obtained from the national committee.', own, now), 'ethics');
  assert.equal(neverSuggest('', '[Add if true: Written informed consent was obtained from caregivers]', own, now), 'ethics');
  assert.equal(neverSuggest('', 'Approval was granted by the ethics committee.', 'The ethics committee approved the study.', now), '');
  assert.equal(neverSuggest('This paper uses simulated data from 36 centres.', 'This paper uses data from 36 centres.', own, now), 'caveat');
  assert.equal(neverSuggest('This design cannot show cause.', 'This design shows an association.', own, now), 'caveat');
  assert.equal(neverSuggest('The observations are planned for April to June 2027.', 'The observations were conducted in April to June 2027.', own, now), 'planned');
  assert.equal(neverSuggest('A survey of nurses, April to June 2027.', 'A survey of nurses was conducted from April to June 2027.', own, now), 'planned');
  assert.equal(neverSuggest('Nurses were counted.', 'Nurses were counted in March 2024.', own, now), 'date');
  assert.equal(neverSuggest('Nurses was counted', 'Nurses were counted', own, now), '');
  assert.equal(neverSuggest('The study have limitations.', 'The study has limitations.', own, now), '');
  // Held on every road into the paper: the review, and the edits of the writing assistant.
  assert.equal(guardItem({ kind: 'replace', find: 'This paper uses simulated data.', replace: 'This paper uses data.' }, { own, passage: own }), null);
  assert.equal(guardItem({ kind: 'add', text: '[Add if true: The study was approved by the ethics committee]' }, { own }), null);
  assert.equal(parseEdits('This paper uses simulated data. >>> This paper uses data. >>> shorter', own).ok.length, 0);
});
