import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseManuscript } from './manuscript.js';
import { originalityScore, paperHealth, paperHealthText, stateOf, textFingerprint } from './paperHealth.js';

const PAPER = `Zinc supplementation and diarrhoea duration in children under five in Khartoum: a randomised controlled trial
Abstract
Background: Diarrhoea remains a leading cause of death. Methods: We randomly assigned 240 children to zinc or placebo between January 2023 and June 2024 in Khartoum, Sudan. Results: Duration fell by 18 hours (95% CI 10 to 26). Conclusion: Zinc helps.
Keywords: zinc; diarrhoea; children; Sudan
Introduction
Diarrhoea causes many deaths in young children [1]. Zinc shortens diarrhoea [2].
Methods
This randomised controlled trial followed CONSORT. Ethical approval was obtained from the Federal Ministry of Health ethics committee and written informed consent was obtained from parents. The sample size of 240 was calculated using 80% power. Data were analysed using SPSS with t-tests.
Results
Duration fell by 18 hours (95% CI 10 to 26).
Discussion
Our results agree with earlier trials [2]. Limitations include a single site.
References
1. Black RE, Victora CG. Maternal and child undernutrition. Lancet. 2013;382:427-51. doi:10.1016/S0140-6736(13)60937-X
2. Lazzerini M, Wanzira H. Oral zinc for treating diarrhoea in children. Cochrane Database Syst Rev. 2016;12:CD005436. doi:10.1002/14651858.CD005436.pub5
`;

const now = new Date('2026-12-01');
const project = (extra = {}) => ({ id: 'p1', name: 'Zinc', manuscript: { at: 5, name: 'zinc.docx', analysis: analyseManuscript(PAPER, { now }), checks: null, ...extra } });

test('a check not run is not scored and stays out of the overall', () => {
  const r = paperHealth({ project: project(), text: PAPER, now });
  const by = Object.fromEntries(r.parts.map((p) => [p.id, p]));
  assert.equal(by.references.state, 'unchecked');
  assert.equal(by.originality.state, 'unchecked');
  assert.ok(by.methods.score != null);
  assert.ok(by.writing.score != null);
  assert.equal(r.checked, 2);
  assert.equal(r.overall, Math.round(((by.methods.score + by.writing.score) / 2) * 100));
});

test('reference checks and originality feed their parts', () => {
  const checks = [{ state: 'verified' }, { state: 'no-index-record' }];
  const r = paperHealth({ project: project({ checks }), text: PAPER, now, originality: { at: 5, index: 12, textKey: textFingerprint(PAPER), coverage: { refs: 2, full: 1, abstracts: 1, similar: 4 }, matches: [{ percent: 6 }] } });
  const refs = r.parts.find((p) => p.id === 'references');
  assert.equal(refs.percent, 50);
  assert.ok(refs.lines.some((l) => /not found/.test(l.en)));
  const orig = r.parts.find((p) => p.id === 'originality');
  assert.equal(orig.state, 'good');
  assert.equal(r.checked, 4);
  assert.ok(!r.next.some((n) => /originality/i.test(n.en)));
});

test('an originality result from an earlier upload is ignored', () => {
  const r = paperHealth({ project: project(), text: PAPER, now, originality: { at: 1, index: 3 } });
  assert.equal(r.parts.find((p) => p.id === 'originality').state, 'unchecked');
});

test('scores, states and text in both languages', () => {
  assert.equal(originalityScore(10), 1);
  assert.equal(originalityScore(50), 0.1);
  assert.equal(stateOf(null), 'unchecked');
  assert.equal(stateOf(0.6), 'warn');
  const r = paperHealth({ project: project(), text: PAPER, now });
  assert.match(paperHealthText(r, 'en'), /Paper health report: Zinc supplementation/);
  assert.match(paperHealthText(r, 'ar'), /تقرير صحة الورقة/);
  assert.equal(paperHealth({ project: { manuscript: {} } }), null);
});

test('an originality result from before an edit is not shown as current', () => {
  const r = paperHealth({ project: project(), text: `${PAPER}\nOne more sentence.`, now, originality: { at: 5, index: 12, textKey: textFingerprint(PAPER) } });
  const orig = r.parts.find((p) => p.id === 'originality');
  assert.equal(orig.state, 'unchecked');
  assert.match(orig.lines[0].en, /changed after the last check/);
  const same = paperHealth({ project: project(), text: PAPER, now, originality: { at: 5, index: 12, textKey: textFingerprint(PAPER) } });
  assert.equal(same.parts.find((p) => p.id === 'originality').state, 'good');
});

test('citation mismatches lower the reference score even when all are verified', () => {
  const p = project({ checks: [{ state: 'verified' }, { state: 'verified' }] });
  const edited = PAPER.replace('young children [1]', 'young children [1, 3, 4]');
  const refs = paperHealth({ project: p, text: edited, now }).parts.find((x) => x.id === 'references');
  assert.ok(refs.percent < 100);
});

test('paper health recalculates on edited text and does not reuse changed or incomplete reference checks', () => {
  const p = project({ checks: [{ state: 'verified' }, { state: 'verified' }] });
  const edited = PAPER.replace('Black RE','Other RE').replace('Ethical approval was obtained from the Federal Ministry of Health ethics committee and written informed consent was obtained from parents.','No declaration supplied.');
  const r = paperHealth({project:p,text:edited,now});
  assert.equal(r.parts.find(x=>x.id==='references').state,'unchecked');
  assert.ok(r.next.some(n=>/ethics/i.test(n.en)));
  assert.equal(r.checked,r.parts.filter(x=>x.score!=null).length);
  assert.equal(r.total,r.parts.length);
});
