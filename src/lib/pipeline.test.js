import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupe, toRis, toBib, toCsvRecords, screenPrompt, screenFromReply, prismaCounts, prismaSvg, prismaForMeta, citable, reviewPrompt, reviewFromReply, reviewText, normDoi } from './pipeline.js';

const A = { title: 'Zinc supplementation for acute diarrhoea in children under five', authors: [{ family: 'Ali', given: 'M' }], year: 2020, journal: 'Lancet', doi: 'https://doi.org/10.1/ABC', pmid: '111', abstract: 'Zinc reduced the duration of diarrhoea by 12 hours.' };
const A2 = { title: 'Zinc Supplementation for Acute Diarrhoea in Children Under Five.', authors: [{ family: 'Ali', given: 'M' }, { family: 'Omer', given: 'S' }], year: 2020, journal: '', doi: '', pmid: '', pmcid: 'PMC9', abstract: 'Zinc reduced the duration of diarrhoea by 12 hours in 400 children.' };
const B = { title: 'ORS uptake in Sudanese clinics', authors: [{ family: 'Hassan', given: 'K' }], year: 2019, journal: 'BMJ', doi: '10.2/xyz', pmid: '', abstract: 'ORS use was 40%.' };
const C = { title: 'Short', authors: [], year: 2018, doi: '', pmid: '' };

test('dedupe merges by DOI, PubMed ID and title, and keeps the fuller details', () => {
  const out = dedupe({ pubmed: [A, B], europepmc: [{ ...B, pmid: '222' }], openalex: [A2, C] });
  assert.equal(out.identified, 5);
  assert.equal(out.records.length, 3);
  assert.equal(out.duplicates, 2);
  const a = out.records.find((r) => r.doi === '10.1/abc');
  assert.deepEqual(a.sources, ['pubmed', 'openalex']);
  assert.equal(a.pmcid, 'PMC9');
  assert.equal(a.authors.length, 2);
  assert.match(out.abstracts[a.id], /400 children/);
  const b = out.records.find((r) => r.doi === '10.2/xyz');
  assert.equal(b.pmid, '222');
  assert.deepEqual(out.bySource, { pubmed: 2, europepmc: 1, openalex: 2 });
  assert.equal(normDoi('doi: 10.5/X'), '10.5/x');
});

test('exports CSV, RIS and BibTeX', () => {
  const { records, abstracts } = dedupe({ pubmed: [A, B] });
  const csv = toCsvRecords(records, { abstracts, screen: { [records[0].id]: { decision: 'include', reason: 'children, zinc' } } });
  assert.ok(csv.startsWith('﻿Title,'));
  assert.match(csv, /include,"children, zinc"/);
  const ris = toRis(records, abstracts);
  assert.match(ris, /TY {2}- JOUR\r\nAU {2}- Ali, M/);
  assert.match(ris, /DO {2}- 10\.1\/abc/);
  assert.match(toBib(records), /@article\{Ali2020/);
});

test('screening prompt and reply', () => {
  const { records, abstracts } = dedupe({ pubmed: [A, B, C] });
  const p = screenPrompt({ topic: 'zinc', include: 'children', exclude: 'adults', records, abstracts, language: 'Arabic' });
  assert.match(p, /R3/);
  assert.match(p, /Arabic/);
  const d = screenFromReply({ d: [{ n: 1, s: 'Include', r: 'children' }, { n: 2, s: 'nonsense' }] }, records);
  assert.equal(d[records[0].id].ai, 'include');
  assert.equal(d[records[1].id].ai, 'unsure');
  assert.equal(d[records[2].id].ai, 'unsure');
});

test('PRISMA counts follow the decisions and downloads', () => {
  const { records, bySource, identified, duplicates } = dedupe({ pubmed: [A, B], openalex: [A2, C] });
  const [r1, r2, r3] = records;
  const p = {
    records, bySource, identified, duplicates,
    screen: { [r1.id]: { decision: 'include' }, [r2.id]: { decision: 'include', fullText: 'exclude', fullReason: 'adults' }, [r3.id]: { decision: 'exclude', reason: 'not about zinc' } },
    oa: { [r1.id]: { status: 'pdf' }, [r2.id]: { status: 'text' } },
  };
  const c = prismaCounts(p);
  assert.equal(c.identified, 4);
  assert.equal(c.duplicates, 1);
  assert.equal(c.screened, 3);
  assert.equal(c.excludedScreen, 1);
  assert.equal(c.sought, 2);
  assert.equal(c.notRetrieved, 0);
  assert.equal(c.assessed, 2);
  assert.equal(c.excludedFull, 1);
  assert.equal(c.included, 1);
  assert.equal(c.reasons['not about zinc'], 1);
  const svg = prismaSvg(c);
  assert.match(svg, /^<svg/);
  assert.match(svg, /Records identified: 4/);
  assert.match(prismaSvg(c, { arabic: true }), /السجلات المحددة: 4/);
  assert.equal(prismaForMeta(c).included, 1);
});

test('review keeps only sentences whose words are in the paper, and lists only cited papers', () => {
  const sources = [
    { key: 'a', cite: 'Ali 2020', title: A.title, text: A.abstract, pages: [A.abstract], record: { ...A, doi: '10.1/abc' } },
    { key: 'b', cite: 'Hassan 2019', title: B.title, text: B.abstract, pages: [B.abstract], record: B },
    { key: 'c', cite: 'Nobody', title: 'unused', text: 'x', pages: ['x'], record: { title: 'unused', authors: [], doi: '1' } },
  ];
  assert.match(reviewPrompt({ topic: 'zinc', sources }), /P2 · Hassan 2019/);
  const review = reviewFromReply({ sections: [{ h: 'Zinc', s: [
    { t: 'ORS use was low in Sudan.', src: [{ n: 2, q: 'ORS use was 40%' }] },
    { t: 'Zinc shortens diarrhoea.', src: [{ n: 1, q: 'Zinc reduced the duration of diarrhoea' }] },
    { t: 'Zinc cut deaths by 50%.', src: [{ n: 1, q: 'zinc cut deaths in half' }] },
    { t: 'More work is needed.', src: [] },
  ] }] }, sources);
  const s = review.sections[0].sentences;
  assert.equal(s[0].supported, true);
  assert.equal(s[2].supported, false);
  assert.equal(s[3].needs, false);
  const out = reviewText(review, sources);
  assert.equal(out.dropped, 1);
  assert.match(out.text, /ORS use was low in Sudan \[1\]\. Zinc shortens diarrhoea \[2\]\. More work is needed\./);
  assert.doesNotMatch(out.text, /deaths/);
  assert.equal(out.references.length, 2);
  assert.match(out.refLines[0], /^1\. Hassan K/);
  assert.equal(citable({ doi: '' , pmid: '12' }), true);
  assert.equal(citable({ doi: '', pmid: '' }), false);
});

test('a sentence that names a paper the AI was not given is left out', () => {
  const sources = [{ key: 'a', cite: 'Ali 2020', title: 't', text: 'Zinc reduced the duration of diarrhoea.', pages: ['Zinc reduced the duration of diarrhoea.'], record: { title: 't', authors: [], doi: '10.1/a' } }];
  const review = reviewFromReply({ sections: [{ h: '', s: [{ t: 'ORS use rose in Sudan.', src: [{ n: 7, q: 'use rose' }] }] }] }, sources);
  assert.equal(reviewText(review, sources).dropped, 1);
});
