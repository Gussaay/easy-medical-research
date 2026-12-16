import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importFormat, parseImport, parseDelimited } from './importers.js';
import { findOpenCopies, copySummary, copyLinks, copyStatus } from './openAccess.js';
import { shareCardSvg, cardFacts, wrapLines, cardFileName } from './shareCard.js';
import { citedText } from './metricSource.js';

const scopus = '﻿"Authors","Author full names","Title","Year","Source title","Volume","Issue","Art. No.","Page start","Page end","Cited by","DOI","Link","Abstract","PubMed ID","EID"\n'
  + '"Ahmed M.A., Van der Berg J.","x","Zinc for diarrhoea in children, a ""trial""","2021","Lancet","12","3","","101","110","14","10.1000/abc","https://www.scopus.com/x","Line one,\nline two","123456","2-s2.0-1"\n'
  + '"[No author name available]","","Editorial note","2020","BMJ","","","","","","","","","","","2-s2.0-2"\n';

test('Scopus CSV: quotes, commas and line breaks in cells, authors, Scopus count labelled', () => {
  assert.equal(importFormat(scopus), 'scopus-csv');
  const [a, b] = parseImport(scopus);
  assert.equal(a.title, 'Zinc for diarrhoea in children, a "trial"');
  assert.deepEqual(a.authors, [{ family: 'Ahmed', given: 'M.A.' }, { family: 'Van der Berg', given: 'J.' }]);
  assert.equal(a.pages, '101-110');
  assert.equal(a.abstract, 'Line one,\nline two');
  assert.equal(a.pmid, '123456');
  assert.equal(citedText(a), 'cited 14× (Scopus)');
  assert.deepEqual(b.authors, []);
  assert.equal(b.citations, null);
  assert.equal(parseDelimited('a,"b,c"\n1,2')[0][1], 'b,c');
});

test('Newer Scopus author style with semicolons', () => {
  const t = 'Authors,Title,Year,Source title,Cited by,DOI\n"Osman, A.; Ali, B.",Malaria in Sudan,2019,Malaria J,3,https://doi.org/10.1/x\n';
  const [p] = parseImport(t);
  assert.deepEqual(p.authors, [{ family: 'Osman', given: 'A.' }, { family: 'Ali', given: 'B.' }]);
  assert.equal(p.doi, '10.1/x');
});

test('Web of Science tab-delimited and plain text exports', () => {
  const tab = 'PT\tAU\tTI\tSO\tPY\tVL\tIS\tBP\tEP\tDI\tPM\tTC\tUT\nJ\tSmith, J; Doe, AB\tNeonatal sepsis in Khartoum\tBMC Pediatr\t2022\t22\t1\t5\t9\t10.2/y\t999\t7\tWOS:1\n';
  assert.equal(importFormat(tab), 'wos-tab');
  const [p] = parseImport(tab);
  assert.equal(p.journal, 'BMC Pediatr');
  assert.equal(p.authors.length, 2);
  assert.equal(citedText(p), 'cited 7× (Web of Science)');
  const txt = 'FN Clarivate Analytics Web of Science\nVR 1.0\nPT J\nAU Smith, J\n   Doe, AB\nTI Neonatal sepsis in\n   Khartoum hospitals\nSO BMC PEDIATRICS\nPY 2022\nDI 10.2/y\nTC 7\nER\n\nEF\n';
  assert.equal(importFormat(txt), 'wos-text');
  const [w] = parseImport(txt);
  assert.equal(w.title, 'Neonatal sepsis in Khartoum hospitals');
  assert.equal(w.authors.length, 2);
  assert.equal(w.citations, 7);
});

test('PubMed CSV, and BibTeX and RIS still recognised', () => {
  const pm = 'PMID,Title,Authors,Citation,First Author,Journal/Book,Publication Year,Create Date,PMCID,NIHMS ID,DOI\n111,Severe acute malnutrition outcomes,"Musa A, Ali B",x,Musa A,Sudan J Paediatr,2018,x,,,10.3/z\n';
  assert.equal(importFormat(pm), 'pubmed-csv');
  const [p] = parseImport(pm);
  assert.equal(p.pmid, '111');
  assert.equal(p.citations, null);
  assert.equal(importFormat('@article{a, title={X}}'), 'bibtex');
  assert.equal(importFormat('TY  - JOUR\nTI  - X\nER  - '), 'ris');
  assert.equal(parseImport('TY  - JOUR\nTI  - Ris title\nER  - ')[0].title, 'Ris title');
});

test('Free copies: known PDFs reused, statuses and summary, lookup errors read as none', async () => {
  const papers = [
    { id: 'a', title: 'A', doi: '10/a', oaPdf: 'https://x/a.pdf' },
    { id: 'b', title: 'B', doi: '10/b' },
    { id: 'c', title: 'C', pmid: '3' },
    { id: 'd', title: 'D' },
    { id: 'e', title: 'E', doi: '10/e' },
  ];
  const lookup = async (p) => {
    if (p.id === 'b') return { pdf: '', page: '', pmcid: 'PMC77' };
    if (p.id === 'c') return null;
    throw new Error('down');
  };
  let calls = 0;
  const { results } = await findOpenCopies(papers, { lookup: async (p) => { calls += 1; return lookup(p); } });
  assert.equal(calls, 3);
  assert.deepEqual(results.map((r) => r.status), ['pdf', 'pmc', 'none', 'skip', 'none']);
  assert.equal(results[1].url, 'https://europepmc.org/article/PMC/77');
  assert.equal(copySummary(results), 'Free legal copy for 2 of 5: 1 PDF, 1 in Europe PMC, 0 open pages. 2 with no free copy, 1 without a DOI or PMID.');
  assert.equal(copyLinks(results).split('\n\n').length, 2);
  assert.equal(copyStatus({ doi: 'x' }, { pdf: '', page: 'https://p', pmcid: '' }).status, 'page');
  const capped = await findOpenCopies(papers, { lookup, limit: 2 });
  assert.equal(capped.skipped, 3);
});

test('Share card shows only what the record holds', () => {
  const paper = { title: 'Zinc for diarrhoea in children under five in Sudan: a randomised controlled trial', authors: [{ family: 'Ahmed', given: 'M' }, { family: 'Ali', given: 'B' }, { family: 'Osman', given: 'C' }, { family: 'Musa', given: 'D' }], journal: 'Lancet', year: 2021, citations: 14, source: 'Scopus', doi: '10.1/x', types: ['Randomized Controlled Trial'] };
  const f = cardFacts(paper);
  assert.equal(f.authors, 'M Ahmed, B Ali, C Osman et al.');
  assert.ok(f.chips.includes('cited 14× (Scopus)'));
  const bare = cardFacts({ title: 'Untitled note' });
  assert.deepEqual(bare.chips, ['Grade D (design)']);
  assert.equal(bare.where, '');
  const svg = shareCardSvg({ ...paper, retracted: true });
  assert.match(svg, /retracted\. Do not cite it/);
  assert.match(svg, /doi\.org\/10\.1\/x/);
  assert.doesNotMatch(shareCardSvg({ title: 'A & B <c>' }), /<c>/);
  assert.ok(wrapLines('one two three four five six seven', 10, 2).at(-1).endsWith('…'));
  assert.equal(cardFileName({ title: 'Zinc: a trial!' }), 'paper-card-zinc-a-trial.png');
});
