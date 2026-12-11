import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatReference, inText, bibtex, bibliography } from './citations.js';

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
