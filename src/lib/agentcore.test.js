// The research agent's core (agent-functions/core), run with the app's tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hardTerms, hasTerm, terms, foldArabic } from '../../agent-functions/core/text.js';
import { keywordTerms } from '../../agent-functions/core/query.js';
import { readArticle } from '../../agent-functions/core/jats.js';
import { licenceCode, licencePolicy } from '../../agent-functions/core/licence.js';
import { toPassages, noise } from '../../agent-functions/core/passages.js';
import { buildIndex, search, serialize, deserialize } from '../../agent-functions/core/bm25.js';
import { rrf, hardTermFilter } from '../../agent-functions/core/fuse.js';
import { quoteScore, checkAnswer } from '../../agent-functions/core/checks.js';
import { readJson, readRerank, answerPrompt } from '../../agent-functions/core/prompts.js';
import { decide, consentOk, CONSENT_VERSION, patientData, allowance, agentConfig } from '../../agent-functions/core/tiers.js';

test('hard terms: doses, thresholds and acronyms', () => {
  const h = hardTerms('What dose of amoxicillin, 40 mg/kg twice daily, and is SpO2 below 90% or PCV13 relevant per WHO?');
  assert.ok(h.includes('40 mg/kg'));
  assert.ok(h.includes('90%'));
  assert.ok(h.includes('spo2'));
  assert.ok(h.includes('pcv13'));
  assert.ok(!h.includes('who'));
  assert.ok(hasTerm('given 40mg/kg twice a day', '40 mg/kg'));
  assert.ok(hasTerm('SpO2 < 90 % at sea level', '90%'));
  assert.ok(!hasTerm('SpO2 below 190% oops', '90%'));
});

test('Arabic question becomes English keyword terms', () => {
  const t = keywordTerms('ما جرعة الديكساميثازون في علاج الخانوق (croup)؟');
  assert.ok(t.includes('dexamethasone'));
  assert.ok(t.includes('croup'));
  const t2 = keywordTerms('هل يقلل جهاز bubble CPAP من وفيات الأطفال المصابين بالالتهاب الرئوي الشديد؟');
  assert.ok(t2.includes('pneumonia'));
  assert.ok(t2.includes('cpap'));
  assert.ok(t2.includes('mortality'));
  assert.equal(foldArabic('الرئة'), 'الرئه');
  assert.deepEqual(terms('Children with pneumonias were treated'), ['pneumonia', 'treat']);
});

const XML = `<?xml version="1.0"?><!DOCTYPE article PUBLIC "-//NLM//DTD JATS" "x.dtd"><article article-type="research-article" xmlns:xlink="http://www.w3.org/1999/xlink">
<front><journal-meta><journal-title-group><journal-title>BMC Pediatrics</journal-title></journal-title-group></journal-meta>
<article-meta><article-id pub-id-type="pmcid">PMC123</article-id><article-id pub-id-type="doi">10.1186/ABC</article-id>
<title-group><article-title>Oral amoxicillin for chest-indrawing pneumonia</article-title></title-group>
<pub-date pub-type="epub"><year>2019</year></pub-date>
<permissions><license xlink:href="http://creativecommons.org/licenses/by/4.0/"><license-p>CC BY</license-p></license></permissions>
<abstract><sec><title>Background</title><p>Pneumonia kills children &amp; infants <xref ref-type="bibr" rid="r1">1</xref>.</p></sec><sec><title>Results</title><p>Treatment failure was 7%.</p></sec></abstract></article-meta></front>
<body><sec><title>Methods</title><p>Children aged 2–59 months received 40 mg/kg amoxicillin [<xref ref-type="bibr" rid="r2">2</xref>, <xref ref-type="bibr" rid="r3">3</xref>].</p>
<table-wrap><table><tr><td>99</td></tr></table></table-wrap><sec><title>Outcomes</title><p>Failure by day 6.</p></sec></sec></body><back><ref-list><ref>x</ref></ref-list></back></article>`;

test('JATS article: metadata, abstract, sections without citations or tables', () => {
  const a = readArticle(XML);
  assert.equal(a.title, 'Oral amoxicillin for chest-indrawing pneumonia');
  assert.equal(a.journal, 'BMC Pediatrics');
  assert.equal(a.year, 2019);
  assert.equal(a.doi, '10.1186/abc');
  assert.equal(a.pmcid, 'PMC123');
  assert.equal(licenceCode(a.licenceUrl), 'cc-by');
  assert.deepEqual(a.abstract, ['Background: Pneumonia kills children & infants.', 'Results: Treatment failure was 7%.']);
  assert.equal(a.sections[0].title, 'Methods');
  assert.equal(a.sections[0].type, 'methods');
  assert.equal(a.sections[0].paragraphs[0], 'Children aged 2–59 months received 40 mg/kg amoxicillin.');
  assert.equal(a.sections[1].title, 'Methods > Outcomes');
});

test('licences: commercial use only; BY-ND abstract only and no translation', () => {
  assert.equal(licenceCode('cc by'), 'cc-by');
  assert.equal(licenceCode('CC BY-NC-ND'), 'cc-by-nc-nd');
  assert.equal(licenceCode('https://creativecommons.org/licenses/by-nd/4.0/'), 'cc-by-nd');
  assert.equal(licenceCode('http://creativecommons.org/publicdomain/zero/1.0/'), 'cc0');
  assert.equal(licenceCode('', 'cc by-sa'), 'cc-by-sa');
  assert.equal(licenceCode('Creative Commons Attribution Non-Commercial License'), 'cc-by-nc');
  assert.equal(licenceCode('author manuscript'), 'other');
  assert.equal(licencePolicy('cc-by-nc').keep, false);
  assert.deepEqual(licencePolicy('cc-by-nd'), { keep: true, abstractOnly: true, translate: false });
  assert.deepEqual(licencePolicy('cc-by'), { keep: true, abstractOnly: false, translate: true });
});

test('passages: ~375 words inside one section; noise goes to quarantine', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} says that oxygen helps children with severe pneumonia in hospital.`).join(' ');
  const { passages } = toPassages({ id: 'PMC1', abstract: ['Short abstract about pneumonia in children under five years of age in two hospitals.'], sections: [{ title: 'Results', type: 'results', paragraphs: [long, 'A closing paragraph of the results with enough words to stand as its own passage in the library, more than forty words here, about oxygen, saturation, hospital stay and death in children aged two months to five years in Malawi and Bangladesh.'] }] });
  assert.equal(passages[0].sectionType, 'abstract');
  assert.ok(passages.slice(1).every((p) => p.sectionType === 'results' && p.words <= 470));
  assert.equal(passages[0].id, 'PMC1#1');
  const nd = toPassages({ id: 'PMC2', abstractOnly: true, abstract: ['Abstract text that is long enough to be kept in the library as a passage.'], sections: [{ title: 'Results', paragraphs: ['Body text'] }] });
  assert.equal(nd.passages.length, 1);
  assert.equal(noise('Th e r e s u l t s w e r e g o o d f o r a l l c h i l d'), 'broken-up letters');
  assert.equal(noise('Children with pneumonia were given oxygen when saturation fell below ninety per cent.'), '');
  assert.equal(noise('%%% ### 1234 5678 /// ... ,,, ;;; 99'), 'too few letters');
});

test('BM25 index survives a round trip and finds the right passage', () => {
  const ix = buildIndex([
    { id: 'a', text: 'Dexamethasone reduced return visits in children with croup.' },
    { id: 'b', text: 'Bubble CPAP lowered mortality in severe pneumonia in Bangladesh.' },
    { id: 'c', text: 'Zinc did not speed recovery from severe pneumonia.' },
  ]);
  const back = deserialize(serialize(ix));
  assert.equal(search(back, keywordTerms('ما جرعة الديكساميثازون في علاج الخانوق؟'))[0].id, 'a');
  assert.equal(search(back, keywordTerms('Does bubble CPAP reduce mortality?'))[0].id, 'b');
});

test('RRF fusion and the hard-term filter', () => {
  const f = rrf([['a', 'b', 'c'], ['c', 'a']]);
  assert.equal(f[0].id, 'a');
  const text = { a: 'no dose here', c: 'give 40 mg/kg twice daily', b: 'also nothing' };
  const { list, missing } = hardTermFilter(f, ['40 mg/kg', 'pcv13'], (x) => text[x.id]);
  assert.equal(list[0].id, 'c');
  assert.deepEqual(missing, ['pcv13']);
});

const PASSAGE = 'In the trial, children aged 2 to 59 months with chest-indrawing pneumonia were treated at home with oral amoxicillin, and treatment failure was 7.5% compared with 8.6% in hospital.';

test('quote check: 90% of words in order, in one stretch', () => {
  assert.equal(quoteScore('children aged 2 to 59 months with chest-indrawing pneumonia were treated at home with oral amoxicillin', PASSAGE), 1);
  assert.ok(quoteScore('children with chest-indrawing pneumonia were treated at home with intravenous ampicillin', PASSAGE) < 0.9);
  assert.ok(quoteScore('pneumonia amoxicillin failure hospital trial children months', PASSAGE) < 0.9);
});

test('answer check: drops unsupported sentences, numbers references, no translation for BY-ND', () => {
  const passages = [
    { label: 'P1', id: 'PMC1#2', paperId: 'PMC1', text: PASSAGE, translate: true },
    { label: 'P2', id: 'PMC2#1', paperId: 'PMC2', text: 'Nebulised adrenaline gave short-lived relief of stridor in children with moderate croup.', translate: false },
  ];
  const papers = { PMC1: { title: 'Home amoxicillin', doi: '10.1/x', year: 2016 }, PMC2: { title: 'Croup', doi: '10.1/y', year: 2018 } };
  const parsed = {
    no_evidence: false,
    answer: [
      { text: 'أظهرت التجربة أن العلاج المنزلي ممكن.', cites: ['P1'], quote: 'children aged 2 to 59 months with chest-indrawing pneumonia were treated at home with oral amoxicillin', quote_translation: 'ترجمة' },
      { text: 'Adrenaline helps.', cites: ['p2'], quote: 'Nebulised adrenaline gave short-lived relief of stridor in children', quote_translation: 'ترجمة' },
      { text: 'Made up.', cites: ['P3'], quote: 'whatever' },
      { text: 'Wrong quote.', cites: ['P1'], quote: 'zinc cured every child in the study within two days' },
    ],
  };
  const out = checkAnswer(parsed, passages, papers);
  assert.equal(out.sentences.length, 2);
  assert.equal(out.sentences[1].quote.translation, '');
  assert.equal(out.sentences[0].quote.translation, 'ترجمة');
  assert.deepEqual(out.references.map((r) => r.doi), ['10.1/x', '10.1/y']);
  assert.deepEqual(out.sentences[1].refs, [2]);
  assert.equal(out.dropped.length, 2);
  assert.equal(checkAnswer({ no_evidence: true, answer: [] }, passages, papers).noEvidence, true);
});

test('model replies: JSON in fences, rerank order', () => {
  assert.deepEqual(readJson('Sure!\n```json\n{"order":["C2","C1"]}\n```'), { order: ['C2', 'C1'] });
  assert.deepEqual(readRerank('{"order":["C2","c9","C2","C1"]}', 3), [1, 0]);
  const pr = answerPrompt('q', [{ label: 'P1', title: 't', text: 'x', translate: false }], 'Arabic', ['40 mg/kg']);
  assert.match(pr, /\[P1\] t \(n\.d\.\) — other paper — text — QUOTE IN ENGLISH ONLY/);
  assert.match(pr, /No passage states: 40 mg\/kg/);
});

test('tiers: consent, draft block on the free tier, patient data refused everywhere', () => {
  const who = { signedIn: true, active: true, mayUseAi: true, consent: { version: CONSENT_VERSION, adult: true, at: 1 } };
  const on = agentConfig({ freeOn: true });
  for (const [tier, task] of [[0, 'search'], [1, 'library-question'], [2, 'library-question']]) {
    assert.equal(decide({ tier, task, text: 'synthetic pneumonia question' }, { ...who, staff: true }, agentConfig({ freeOn: true, paidOn: true })).reason, 'data-consent-required');
  }
  assert.equal(decide({ dataConsent: true, tier: 1, task: 'library-question', text: 'q' }, who, on).ok, true);
  assert.equal(decide({ dataConsent: true, tier: 1, task: 'library-question', text: 'q' }, who).reason, 'free-off');
  assert.equal(decide({ dataConsent: true, tier: 1, task: 'draft-review', text: 'my thesis' }, who, on).reason, 'drafts-need-paid');
  assert.equal(decide({ dataConsent: true, tier: 1, task: 'library-question', text: 'q', hasAttachment: true }, who, on).reason, 'drafts-need-paid');
  assert.equal(decide({ dataConsent: true, tier: 1, task: 'library-question', text: 'q' }, { ...who, consent: { ...who.consent, revokedAt: 2 } }, on).reason, 'consent-needed');
  assert.equal(decide({ dataConsent: true, tier: 2, task: 'draft-review', text: 'q' }, who, on).reason, 'paid-off');
  assert.equal(decide({ dataConsent: true, tier: 0, task: 'search', text: 'q' }, who).ok, true);
  assert.equal(decide({ dataConsent: true, tier: 2, task: 'library-question', text: 'q' }, who, agentConfig({ paidOn: true })).reason, 'paid-managers');
  assert.equal(decide({ dataConsent: true, tier: 2, task: 'library-question', text: 'q' }, { ...who, staff: true }, agentConfig({ paidOn: true })).ok, true);
  assert.equal(decide({ dataConsent: true, tier: 2, task: 'library-question', text: 'Patient name: Ahmed Ali, MRN: 55321' }, who, agentConfig({ paidOn: true })).reason, 'patient-data');
  assert.equal(patientData('Give 40 mg/kg for 5 days to children aged 2-59 months'), '');
  assert.equal(patientData('اتصل على 0912345678'), 'phone number');
  assert.equal(consentOk({ version: CONSENT_VERSION, adult: false, at: 1 }), false);
  assert.equal(allowance({ mine: 500, all: 5000 }).ok, true); // owner chose no question limit
  const capped = agentConfig({ perUserDaily: 20, dailyPool: 400 });
  assert.equal(allowance({ mine: 20, all: 5 }, capped).reason, 'mine');
  assert.equal(allowance({ mine: 20, all: 5, staff: true }, capped).ok, true);
  assert.equal(allowance({ mine: 0, all: 0, tier: 2, spentUsd: 3 }).reason, 'spend-stop');
});
