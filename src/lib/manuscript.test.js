import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  analyseManuscript, detectDesign, docxText, documentKind, guessAuthors, guessTitle, keyFacts,
  referencesToBibtex, referencesToRis, splitSections, suggestedStart,
} from './manuscript.js';

const PAPER = `Zinc supplementation and diarrhoea duration in children under five in Khartoum: a randomised controlled trial
Abstract
Background: Diarrhoea remains a leading cause of death. Methods: We randomly assigned 240 children to zinc or placebo between January 2023 and June 2024 in Khartoum, Sudan. Results: Duration fell by 18 hours (95% CI 10 to 26). Conclusion: Zinc helps.
Keywords: zinc; diarrhoea; children; Sudan
Introduction
Diarrhoea causes many deaths in young children [1]. Studies have shown that zinc reduces the duration of diarrhoea in low income settings across Africa and Asia.
Methods
This was a randomised controlled trial. Ethics approval was obtained from the FMOH ethics committee. Informed consent was obtained from caregivers. Data were analysed using SPSS with a t-test.
Results
A total of 240 children were enrolled [2].
Discussion
Our findings agree with earlier trials [3]. Limitations include a single site.
References
1. Black RE, Morris SS, Bryce J. Where and why are 10 million children dying every year? Lancet. 2003;361:2226-34. doi:10.1016/S0140-6736(03)13779-8
2. Lazzerini M, Wanzira H. Oral zinc for treating diarrhoea in children. Cochrane Database Syst Rev. 2016;12:CD005436.
3. Bhutta ZA, Black RE, Brown KH. Prevention of diarrhea and pneumonia by zinc supplementation. J Pediatr. 1999;135:689-97.
`;

const PROPOSAL = `Research proposal: Anaemia among pregnant women in Kassala
Introduction
Anaemia is common.
Objectives
To determine the prevalence of anaemia.
Methodology
A cross-sectional study will be conducted. Data will be collected by interview. Women will be selected randomly. Blood will be tested.
Budget
500 USD
References
1. Smith J. Anaemia in pregnancy. BMJ. 2020;1:1-5.
`;

test('splits sections by their headings', () => {
  const s = splitSections(PAPER);
  for (const id of ['abstract', 'keywords', 'introduction', 'methods', 'results', 'discussion', 'references']) assert.ok(s[id], id);
  assert.match(s.keywords, /zinc/);
});

test('works out the kind, design and plain facts', () => {
  assert.equal(documentKind(PAPER), 'draft');
  assert.equal(documentKind(PROPOSAL), 'proposal');
  assert.equal(detectDesign(PAPER).guideline, 'CONSORT 2025');
  assert.equal(detectDesign(PROPOSAL).id, 'cross-sectional');
  const facts = keyFacts(PAPER);
  assert.equal(facts.sample.count, 240);
  assert.ok(facts.places.includes('Khartoum'));
  assert.match(facts.period, /2023 to June 2024/);
  assert.match(facts.title, /^Zinc supplementation/);
  assert.ok(facts.keywords.includes('Sudan'));
});

test('analysis finds the references and the gaps', () => {
  const a = analyseManuscript(PAPER, { now: new Date('2026-12-01') });
  assert.equal(a.kind, 'draft');
  assert.equal(a.references.length, 3);
  assert.equal(a.referenceStats.withDoi, 1);
  assert.ok(a.gaps.some((g) => g.id === 'few-refs'));
  assert.ok(a.gaps.some((g) => g.id === 'old-refs'));
  assert.ok(a.gaps.some((g) => g.id === 'guideline'));
  assert.ok(!a.gaps.some((g) => g.id === 'ci'));
  assert.ok(!a.gaps.some((g) => g.id === 'ready-ethics'));
  const rank = { high: 0, medium: 1, low: 2 };
  assert.ok(a.gaps.every((g, i) => i === 0 || rank[a.gaps[i - 1].severity] <= rank[g.severity]));
  assert.ok(a.gaps.some((g) => g.id === 'ready-registration'));
  assert.equal(suggestedStart('enhance', a), 'draft');
  const p = analyseManuscript(PROPOSAL);
  assert.equal(p.kind, 'proposal');
  assert.ok(p.gaps.some((g) => g.id === 'sample'));
  assert.ok(!p.gaps.some((g) => g.id === 'ready-results'));
  assert.equal(suggestedStart('enhance', p), 'draft');
  assert.equal(suggestedStart('publish', p), 'choose');
});

test('reference parts and exports', () => {
  const raw = 'Black RE, Morris SS, Bryce J. Where and why are 10 million children dying every year? Lancet. 2003;361:2226-34.';
  assert.deepEqual(guessAuthors(raw), ['Black, RE', 'Morris, SS', 'Bryce, J']);
  assert.match(guessTitle(raw), /^Where and why/);
  assert.match(guessTitle('Smith, J. A. (2019). Zinc and growth in toddlers. Pediatrics, 4, 1-9.'), /^Zinc and growth/);
  const refs = [{ number: 1, raw, year: 2003, doi: '10.1/x', pages: '2226-34' }];
  const r = referencesToRis(refs);
  assert.match(r, /TY {2}- JOUR/);
  assert.match(r, /AU {2}- Black, RE/);
  assert.match(r, /DO {2}- 10\.1\/x/);
  assert.match(referencesToBibtex(refs), /@article\{Black2003a,/);
});

test('reads text out of a .docx file', async () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">world &amp; more</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>';
  const bytes = zip('word/document.xml', Buffer.from(xml));
  assert.equal(await docxText(new Uint8Array(bytes)), 'Hello\tworld & more\nSecond');
});

// A one-file zip, deflated, the way Word writes it.
function zip(name, data) {
  const packed = deflateRawSync(data);
  const nameBytes = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE(0, 42);
  const cdStart = local.length + nameBytes.length + packed.length;
  const cd = Buffer.concat([central, nameBytes]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([local, nameBytes, packed, cd, end]);
}

const THESIS = `Sudan Medical Specialization Board
Council of Pediatrics and Child Health
Prevalence of Failure to Thrive among Infants less than 6 Months
in Mygoma Orphanage Center, Khartoum, Sudan
A thesis submitted in partial fulfilment of the requirements for the degree of Clinical MD in Pediatrics and Child Health
By:
Dr. Ahmed Ali Mohamed
Supervisor:
Dr. Sara Osman
January 2023
Dedication
To my family.
Abstract
Background: Failure to thrive is common in institutional care.
Methods: A descriptive cross-sectional facility-based study of 70 infants in Mygoma orphanage, Khartoum, Sudan. Qualitative variables were presented as frequencies and percentages. Caregivers had in-depth interview about feeding.
Results: The prevalence of failure to thrive was 41%.
Introduction
Failure to thrive is a sign of undernutrition.
Methods
Study design: descriptive cross-sectional study. Qualitative variables were compared with chi-square.
Results
A total of 70 infants were included.
References
1. Smith J. Growth in orphanages. BMJ. 2020;1:1-5.
`;

test('a thesis cover: skips the council line and names the design', () => {
  const a = analyseManuscript(THESIS, { name: 'Prevelance of Failure to Thrive among infant less than 6 month in mygoma orphange center - sudan January 2023.pdf' });
  assert.match(a.facts.title, /^Prevalence of Failure to Thrive among Infants less than 6 Months in Mygoma Orphanage Center/);
  assert.equal(a.design.id, 'cross-sectional');
  assert.equal(a.design.guideline, 'STROBE');
  assert.equal(a.v, 9);
  assert.match(analyseManuscript(THESIS.replace('\nin Mygoma', '\nIn Mygoma')).facts.title, /Months In Mygoma Orphanage/);
  // one-line cover, no file name
  const one = THESIS.replace('Months\nin Mygoma', 'Months in Mygoma');
  assert.match(analyseManuscript(one).facts.title, /^Prevalence of Failure to Thrive/);
});

test('design: real qualitative studies still read as qualitative, a stray word does not', () => {
  assert.equal(detectDesign('x', ['Mothers views on breastfeeding', 'We used a qualitative design with focus group discussions and thematic analysis.']).id, 'qualitative');
  assert.equal(detectDesign('Qualitative variables were summarised. 300 children were surveyed.').id, 'cross-sectional');
});

import { reportSections } from './manuscript.js';
test('reviewer report splits into its parts', () => {
  const md = '## Summary\nThis study asks X.\n\n## Main problems and how to fix them\n1. **No sample size.** Add the calculation.\n2. **No ethics.** Add the approval.\n\n## What is strong\n- Clear aim\n- Good setting';
  const s = reportSections(md);
  assert.equal(s.length, 3);
  assert.equal(s[0].tone, 'summary');
  assert.equal(s[1].tone, 'problems');
  assert.equal(s[1].items.length, 2);
  assert.equal(s[2].tone, 'strengths');
  assert.deepEqual(s[2].items, ['Clear aim', 'Good setting']);
  const old = reportSections('1. **Summary**\nIt asks.\n2. **Problems**\n- one\n- two');
  assert.equal(old.length, 2);
});

test('Thesis chapter headings split into sections', async () => {
  const { splitSections: ss } = await import('./manuscript.js');
  const s = ss('Chapter (1) Introduction\nWhy it matters.\nChapter (3) MATERIALS AND METHODS\nHow it was done.\nChapter (4) Result\nWhat was found.\nChapter (5) Discussion and recommendation\nWhat it means.\nREFERENCES\n1. A.');
  assert.equal(s.introduction, 'Why it matters.');
  assert.equal(s.methods, 'How it was done.');
  assert.equal(s.results, 'What was found.');
  assert.equal(s.discussion, 'What it means.');
});

test('gaps read as plain sentences: no "Abstract present is missing", one problem in the singular', () => {
  const text = 'A study of children\n\nIntroduction\nChildren were studied [1] [2].\n\nMethods\nWe measured weight.\n\nResults\nMost were well.\n\nDiscussion\nThis matters.\n\nReferences\n1. Smith J. Growth. Lancet. 2020;1:1-2.';
  const a = analyseManuscript(text, { now: new Date('2026-12-01') });
  const abs = a.gaps.find((g) => g.id === 'ready-abstract');
  assert.ok(abs, 'missing abstract is reported');
  assert.match(abs.en, /^There is no abstract\./);
  assert.ok(!a.gaps.some((g) => /present is missing/.test(g.en)));
  const cite = a.gaps.find((g) => g.id === 'cite-audit');
  if (cite) assert.ok(!/^1 problems/.test(cite.en), cite.en);
});

test('explicit trial protocol maps to SPIRIT and selected abstract limit controls the warning', () => {
  assert.equal(detectDesign('Study protocol for a randomised trial of zinc supplementation').guideline, 'SPIRIT 2025');
  const a = analyseManuscript(PAPER, { abstractMax: 10, journal: 'Example journal' });
  assert.match(a.gaps.find(g=>g.id==='abstract-long').en,/10-word/);
  assert.ok(!analyseManuscript(PAPER,{abstractMax:500}).gaps.some(g=>g.id==='abstract-long'));
});
