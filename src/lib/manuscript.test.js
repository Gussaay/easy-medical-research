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
  assert.equal(detectDesign(PAPER).guideline, 'CONSORT 2010');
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
  assert.equal(suggestedStart('enhance', p), 'proposal');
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
