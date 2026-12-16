import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceName, citedFrom, citedText } from './metricSource.js';
import { mergePapers } from './answers.js';

test('source names are plain', () => {
  assert.equal(sourceName('OpenAlex (local authors)'), 'OpenAlex');
  assert.equal(sourceName('Europe PMC'), 'Europe PMC');
  assert.equal(sourceName('Manual'), '');
});

test('a count carries its source, and none is shown without a count', () => {
  assert.equal(citedText({ citations: 12, source: 'OpenAlex' }), 'cited 12× (OpenAlex)');
  assert.equal(citedText({ citations: 3, source: 'Manual' }), 'cited 3×');
  assert.equal(citedText({ citations: null, source: 'OpenAlex' }), null);
});

test('after merging, the count keeps the source it came from', () => {
  const [p] = mergePapers([
    [{ title: 'Zinc for acute diarrhoea in children under five', doi: '10.1/x', citations: 5, source: 'Semantic Scholar' }],
    [{ title: 'Zinc for acute diarrhoea in children under five', doi: '10.1/x', citations: 9, source: 'OpenAlex' }],
  ]);
  assert.equal(p.citations, 9);
  assert.equal(citedFrom(p), 'OpenAlex');
  const [q] = mergePapers([
    [{ title: 'Zinc for acute diarrhoea in children under five', doi: '10.1/y', citations: 9, source: 'OpenAlex' }],
    [{ title: 'Zinc for acute diarrhoea in children under five', doi: '10.1/y', citations: null, source: 'PubMed' }],
  ]);
  assert.equal(citedFrom(q), 'OpenAlex');
});
