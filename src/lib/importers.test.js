import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseImport } from './importers.js';

test('parses a Zotero BibTeX export', () => {
  const bib = `@article{eltayeb2025zinc,
  author = {Eltayeb, Qusay A and Ahmed, Sara M},
  title = {Zinc supplementation in childhood diarrhoea},
  journal = {Sudan Journal of Paediatrics},
  year = {2025},
  volume = {15},
  number = {2},
  pages = {112--120},
  doi = {10.24911/SJP.2025.15.2.112}
}`;
  const [p] = parseImport(bib);
  assert.equal(p.title, 'Zinc supplementation in childhood diarrhoea');
  assert.deepEqual(p.authors[0], { family: 'Eltayeb', given: 'Qusay A' });
  assert.equal(p.year, 2025);
  assert.equal(p.pages, '112-120');
  assert.equal(p.doi, '10.24911/SJP.2025.15.2.112');
});

test('parses a RIS export', () => {
  const ris = `TY  - JOUR
AU  - Omar, Khalid
AU  - Ahmed, Sara M
TI  - Oral rehydration in practice
JO  - Archives of Disease in Childhood
PY  - 2024
VL  - 109
SP  - 300
EP  - 305
DO  - 10.1136/archdischild-2024-001
ER  -`;
  const [p] = parseImport(ris);
  assert.equal(p.title, 'Oral rehydration in practice');
  assert.equal(p.authors.length, 2);
  assert.equal(p.pages, '300-305');
  assert.equal(p.year, 2024);
});
