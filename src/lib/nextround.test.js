import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHealthFix, citationHealth, libraryMatch, uncitedClaims } from './citationHealth.js';
import { atQuery, insertCitation, matchPapers, supportFromAbstract } from './citeInsert.js';
import { collectionCheckFromReply, collectionCheckPrompt, collectionContext, libraryTags, papersFor } from './chapterCollections.js';
import { CALIBRATION_ENABLED, calibration, frameGap, gateHints, gateState, modesFor, overclaimHits } from './integrityGates.js';

// Made-up papers, only for the tests.
const A = { id: 'a', title: 'Anaemia among children under five in rural Gezira state', authors: [{ family: 'Musa', given: 'A' }, { family: 'Ali', given: 'B' }], year: 2021, journal: 'Test J Paediatr', doi: '10.1234/test.0001', abstract: 'We surveyed 400 children under five in rural Gezira. Anaemia was found in 46% of children and was higher among infants under one year. Iron supplementation coverage was low.', tags: ['Anaemia', 'Gezira'] };
const B = { id: 'b', title: 'Malaria and haemoglobin in Sudanese schoolchildren', authors: ['Omer K'], year: 2019, journal: 'Test Trop Med', doi: '', retracted: true, abstract: 'Malaria parasitaemia lowered haemoglobin by 1.2 g/dL in schoolchildren.', tags: ['malaria', 'anaemia'] };
const C = { id: 'c', title: 'A preprint on iron syrup adherence in Khartoum clinics', authors: [{ family: 'Hassan', given: 'S' }], year: 2025, workType: 'preprint', abstract: 'Adherence to iron syrup was 58% at one month.', tags: ['Anaemia'] };

test('Citation health lists missing, duplicate, uncited, no-DOI, retracted, preprint and uncited claims', () => {
  const refs = [
    '1. Musa A, Ali B. Anaemia among children under five in rural Gezira state. Test J Paediatr. 2021. doi:10.1234/test.0001',
    '2. Omer K. Malaria and haemoglobin in Sudanese schoolchildren. Test Trop Med. 2019;4:1-5.',
    '3. Hassan S. A preprint on iron syrup adherence in Khartoum clinics. 2025.',
    '4. Musa A, Ali B. Anaemia among children under five in rural Gezira state. Test J Paediatr. 2021. doi:10.1234/test.0001',
  ].join('\n');
  const chapters = [
    { id: 'c1', title: 'Chapter 1: Introduction', body: 'Anaemia is common among young children in Sudan [1]. Malaria lowers haemoglobin in school-age children [2]. About 46% of children under five were anaemic in one rural survey. Adherence was examined elsewhere [7].' },
    { id: 'c4', title: 'Chapter 4: Results', body: 'Of the 210 children enrolled in this study, 38% were anaemic at baseline.' },
  ];
  const h = citationHealth(chapters, refs, [A, B, C]);
  const kinds = h.items.map((i) => i.kind);
  assert.ok(kinds.includes('missing'));
  assert.ok(h.items.some((i) => i.kind === 'missing' && /\[7\]/.test(i.en)));
  assert.ok(kinds.includes('duplicate'));
  assert.ok(h.items.some((i) => i.kind === 'uncited' && /3/.test(i.en)));
  assert.ok(h.items.some((i) => i.kind === 'retracted' && i.tone === 'fix'));
  assert.ok(h.items.some((i) => i.kind === 'preprint'));
  assert.ok(h.items.some((i) => i.kind === 'claim' && /46%/.test(i.text)));
  // a figure in the results chapter is the study's own finding
  assert.ok(!h.items.some((i) => i.kind === 'claim' && i.chapterId === 'c4'));
  assert.equal(libraryMatch({ doi: '10.1234/test.0001', raw: '' }, [A, B])?.id, 'a');
  assert.equal(uncitedClaims({ title: 'Discussion', body: 'Studies have shown that anaemia falls with deworming in many settings.' }).length, 1);
});

test('One-tap fixes: add the DOI the Library has, drop the second copy', () => {
  const lib = [{ ...B, doi: '10.9999/test.malaria', retracted: false }];
  const refs = '1. Omer K. Malaria and haemoglobin in Sudanese schoolchildren. Test Trop Med. 2019;4:1-5.';
  const h = citationHealth([{ id: 'x', title: 'Intro', body: 'Malaria lowers haemoglobin [1].' }], refs, lib);
  const fix = h.items.find((i) => i.action === 'add-doi');
  assert.ok(fix);
  assert.match(applyHealthFix(refs, fix), /doi:10\.9999\/test\.malaria$/);
  const dup = '1. Same reference text for the test only, Journal 2020.\n2. Other reference text for the test only, Journal 2021.\n3. Same reference text for the test only, Journal 2020.';
  const hd = citationHealth([], dup, []);
  const d = hd.items.find((i) => i.kind === 'duplicate');
  const out = applyHealthFix(dup, d);
  assert.equal(out.split('\n').length, 2);
  assert.match(out, /^1\. Same/);
});

test('@cite: the query, the Library match and the citation in the paper\'s own style', () => {
  assert.deepEqual(atQuery('Anaemia is common @mus', 22), { query: 'mus', start: 18, end: 22 });
  assert.equal(atQuery('email me at a@b.com', 19), null);
  assert.equal(matchPapers([A, B, C], 'musa')[0].id, 'a');
  assert.equal(matchPapers([A, B, C], '2019')[0].id, 'b');
  const body = 'Anaemia is common [1]. It peaks in infancy @musa';
  const refs = '1. Earlier reference for the test only. Journal. 2018.';
  const r = insertCitation({ body, at: atQuery(body, body.length), paper: A, references: refs });
  assert.equal(r.body, 'Anaemia is common [1]. It peaks in infancy [2]');
  assert.equal(r.number, 2);
  assert.ok(r.added);
  assert.match(r.references, /\n2\. /);
  // the same paper again reuses its number and adds nothing
  const again = insertCitation({ body: 'Anaemia was found in 46% of children.', start: 0, end: 38, paper: A, references: r.references });
  assert.equal(again.number, 2);
  assert.equal(again.added, false);
  assert.equal(again.body, 'Anaemia was found in 46% of children [2].');
  assert.ok(again.support.passages.some((p) => /46%/.test(p)));
  // author-year text gets an author-year marker
  const ay = insertCitation({ body: 'Seen before (Ali, 2018). And (Omer, 2017). Also (Khalid, 2016). Anaemia was common in Gezira.', start: 66, end: 95, paper: A, references: '' });
  assert.match(ay.body, /\(Musa, 2021\)\.$/);
  assert.equal(supportFromAbstract({ abstract: '' }, 'x').passages.length, 0);
});

test('Collections: tags, the papers in one, the prompt and the checked reply', () => {
  assert.deepEqual(libraryTags([A, B, C]).slice(0, 1), [{ tag: 'Anaemia', count: 3 }]);
  assert.deepEqual(papersFor([A, B, C], 'gezira').map((p) => p.id), ['a']);
  const papers = papersFor([A, B, C], 'anaemia');
  assert.equal(papers.length, 3);
  assert.match(collectionContext(papers), /\[P1\] Anaemia among children/);
  const chapter = { title: 'Chapter 2: Literature Review', body: 'Anaemia affected almost half of young children in rural Gezira. Malaria lowers haemoglobin. Stunting is rising in Darfur.' };
  assert.match(collectionCheckPrompt(chapter, papers), /Use only the papers listed/);
  const reply = {
    supported: [
      { sentence: 'Anaemia affected almost half of young children in rural Gezira.', paper: 'P1', quote: 'Anaemia was found in 46% of children' },
      { sentence: 'Malaria lowers haemoglobin.', paper: 'P2', quote: 'words that are not in the abstract at all' },
      { sentence: 'A sentence that is not in the chapter at all.', paper: 'P1', quote: 'Anaemia was found in 46% of children' },
    ],
    unsupported: ['Stunting is rising in Darfur.', 'Not in the chapter either, made up.'],
  };
  const out = collectionCheckFromReply(reply, chapter, papers);
  assert.equal(out.supported.length, 1);
  assert.equal(out.supported[0].paper.id, 'a');
  assert.equal(out.dropped, 2);
  assert.deepEqual(out.unsupported, ['Stunting is rising in Darfur.']);
});

test('Integrity gates: modes per stage, hints, state, and calibration switched off', () => {
  assert.equal(modesFor('export').length, 6);
  assert.equal(modesFor('submit').length, 7);
  assert.deepEqual(overclaimHits('A cross-sectional survey of 300 children. ... '.repeat(3) + 'Poverty causes anaemia and leads to stunting.'), ['causes', 'leads to']);
  assert.deepEqual(overclaimHits('A randomised trial. Iron causes higher haemoglobin.'), []);
  const gap = frameGap('To determine the prevalence of anaemia and its association with malaria among schoolchildren', 'Anaemia prevalence was high.');
  assert.ok(gap.missing.includes('malaria'));
  const h = gateHints({ health: { items: [{ kind: 'missing' }, { kind: 'claim' }, { kind: 'claim' }] }, fullText: 'text' });
  assert.equal(h.citations.tone, 'look');
  assert.match(h.claims.en, /^2 sentences/);
  assert.equal(h.results.tone, 'none');
  assert.deepEqual(gateState('export', { results: 'ok', citations: 'na' }), { total: 6, done: 2, open: true });
  assert.equal(gateState('export', Object.fromEntries(modesFor('export').map((m) => [m.id, 'ok']))).open, false);
  assert.equal(CALIBRATION_ENABLED, false);
  const c = calibration([{ flagged: true, real: true }, { flagged: false, real: true }, { flagged: true, real: false }, { flagged: false, real: false }, { flagged: false, real: false }]);
  assert.equal(c.fnr, 0.5);
  assert.ok(Math.abs(c.fpr - 1 / 3) < 1e-9);
  assert.equal(calibration([]).fnr, null);
});

test('Objectives and conclusion are found for the drift hint', async () => {
  const { framePieces } = await import('./integrityGates.js');
  const p = framePieces('# Introduction\nBackground.\nThe objective was to determine anaemia prevalence among schoolchildren.\n# Results\nNumbers.\n# Conclusion\nAnaemia prevalence was high among schoolchildren.');
  assert.match(p.objectives, /determine anaemia/);
  assert.match(p.conclusion, /^# Conclusion/);
});
