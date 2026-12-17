import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, formatReference, inText, bibtex, bibliography } from './citations.js';

const paper = {
  title: 'Oral rehydration therapy in children with acute diarrhoea',
  authors: [
    { family: 'Eltayeb', given: 'Qusay A' },
    { family: 'Ahmed', given: 'Sara M' },
    { family: 'Omar', given: 'Khalid' },
  ],
  year: 2025,
  journal: 'Sudan Journal of Paediatrics',
  volume: '15',
  issue: '2',
  pages: '112-120',
  doi: '10.24911/SJP.2025.15.2.112',
};

test('APA 7 reference and in-text', () => {
  assert.equal(
    formatReference(paper, 'apa'),
    'Eltayeb, Q. A., Ahmed, S. M., & Omar, K. (2025). Oral rehydration therapy in children with acute diarrhoea. Sudan Journal of Paediatrics, 15(2), 112–120. https://doi.org/10.24911/SJP.2025.15.2.112',
  );
  assert.equal(inText(paper, 'apa'), '(Eltayeb et al., 2025)');
});

test('Vancouver and AMA are numbered and compact', () => {
  assert.equal(
    formatReference(paper, 'vancouver'),
    'Eltayeb QA, Ahmed SM, Omar K. Oral rehydration therapy in children with acute diarrhoea. Sudan Journal of Paediatrics. 2025;15(2):112–120. doi: 10.24911/SJP.2025.15.2.112',
  );
  assert.equal(inText(paper, 'vancouver', 4), '(4)');
  assert.ok(formatReference(paper, 'ama').includes('doi:10.24911'));
});

test('Harvard and MLA shapes', () => {
  assert.ok(formatReference(paper, 'harvard').startsWith("Eltayeb, Q. A., Ahmed, S. M. and Omar, K. (2025) 'Oral rehydration"));
  assert.equal(inText(paper, 'harvard'), '(Eltayeb et al., 2025)');
  assert.ok(formatReference(paper, 'mla').includes('vol. 15, no. 2, 2025, pp. 112–120'));
});

test('et al rules and BibTeX', () => {
  const many = { ...paper, authors: Array.from({ length: 8 }, (_, i) => ({ family: `Author${i}`, given: 'A' })) };
  assert.ok(formatReference(many, 'vancouver').includes('et al'));
  assert.ok(formatReference(many, 'ama').startsWith('Author0 A, Author1 A, Author2 A, et al'));
  const bib = bibtex(paper);
  assert.ok(bib.startsWith('@article{Eltayeb2025,'));
  assert.ok(bib.includes('pages = {112--120}'));
  assert.ok(bibliography([paper, paper], 'vancouver').startsWith('1. '));
});

test('APA titles are in sentence case (owner retest, 2026-12-16)', async () => {
  const { apaSentenceCase, formatReference } = await import('./citations.js');
  assert.equal(apaSentenceCase('Prevalence Of Mycetoma Among Children In Sudan: A Cross-Sectional Study'),
    'Prevalence of mycetoma among children in Sudan: A cross-sectional study');
  assert.equal(apaSentenceCase('Outcomes Of COVID-19 And HIV Care In Sudanese Hospitals'),
    'Outcomes of COVID-19 and HIV care in Sudanese hospitals');
  assert.equal(apaSentenceCase('Use of mRNA Vaccines in Egyptian Infants'), 'Use of mRNA vaccines in Egyptian infants');
  // already sentence case: names stay as written
  assert.equal(apaSentenceCase('Kangaroo mother care in Khartoum and Wad Medani.'), 'Kangaroo mother care in Khartoum and Wad Medani');
  assert.equal(apaSentenceCase('NEONATAL SEPSIS IN AFRICA'), 'Neonatal sepsis in Africa');
  const ref = formatReference({ title: 'Severe Acute Malnutrition In Children', authors: [{ family: 'Ali', given: 'Omer' }], year: 2020, journal: 'BMC Pediatrics' }, 'apa');
  assert.match(ref, /\(2020\)\. Severe acute malnutrition in children\. BMC Pediatrics/);
  // other styles keep the title as given
  assert.match(formatReference({ title: 'Severe Acute Malnutrition', authors: [], year: 2020, journal: 'J' }, 'mla'), /Severe Acute Malnutrition/);
});

test('Chicago 17th author–date: names inverted, year after the names, title in quotes', () => {
  assert.equal(
    formatReference(paper, 'chicago'),
    'Eltayeb, Qusay A, Sara M Ahmed, and Khalid Omar. 2025. "Oral rehydration therapy in children with acute diarrhoea." Sudan Journal of Paediatrics 15 (2): 112–120. https://doi.org/10.24911/SJP.2025.15.2.112.',
  );
  // Two authors read "and", never an ampersand, and in-text has no comma before the year.
  const two = { ...paper, authors: [{ family: 'Eltayeb', given: 'Qusay' }, { family: 'Ahmed', given: 'Sara' }] };
  assert.equal(
    formatReference(two, 'chicago'),
    'Eltayeb, Qusay, and Sara Ahmed. 2025. "Oral rehydration therapy in children with acute diarrhoea." Sudan Journal of Paediatrics 15 (2): 112–120. https://doi.org/10.24911/SJP.2025.15.2.112.',
  );
  assert.equal(inText(two, 'chicago', 1), '(Eltayeb and Ahmed 2025)');
  assert.equal(inText(paper, 'chicago', 1), '(Eltayeb et al. 2025)');
  // Chicago is offered next to the other styles, and a bibliography uses the same form.
  assert.ok(STYLES.some((s) => s.id === 'chicago' && /Chicago/.test(s.name)));
  assert.match(bibliography([two], 'chicago'), /^Eltayeb, Qusay, and Sara Ahmed\. 2025\./);
  // An entry with no journal (a book chapter) still reads as one sentence.
  assert.equal(
    formatReference({ title: 'A chapter', authors: [{ family: 'Omar', given: 'Khalid' }], year: 2019 }, 'chicago'),
    'Omar, Khalid. 2019. "A chapter."',
  );
});
