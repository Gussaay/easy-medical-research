import test from 'node:test';
import assert from 'node:assert/strict';
import { contextRows, stanceFromReply, stanceOf, stanceCounts, contrastingLines, stancePrompt } from './stance.js';

test('a stance never stands without its citing sentence', () => {
  const rows = contextRows([
    { text: 'Unlike Smith et al., we found no benefit of zinc in this population.', citingTitle: 'Zinc trial', citingYear: 2021 },
    { text: 'Zinc reduced diarrhoea duration, consistent with Smith et al.', citingTitle: 'Meta', citingYear: 2022 },
    { text: '  ', citingTitle: 'Empty' },
    { text: 'Unlike Smith et al., we found no benefit of zinc in this population.', citingTitle: 'Zinc trial' },
  ]);
  assert.equal(rows.length, 2, 'empty and repeated sentences are dropped');
  assert.match(stancePrompt({ cited: { title: 'Zinc', year: 2010 }, rows }), /ONLY from the sentence/);
  const ai = stanceFromReply({ c: [{ n: 1, s: 'contrasting', r: 'no benefit found' }, { n: 2, s: 'Supporting' }, { n: 9, s: 'supporting' }, { n: 1, s: 'odd' }] }, rows);
  assert.equal(Object.keys(ai).length, 2);
  const labelled = rows.map((r) => ({ ...r, ...ai[r.id] }));
  assert.equal(stanceOf(labelled[0]), 'contrasting');
  labelled[1].user = 'mentioning';
  assert.equal(stanceOf(labelled[1]), 'mentioning', 'the researcher’s choice wins');
  assert.equal(stanceOf({ ai: 'supporting', text: '' }), '', 'no label without the quote');
  assert.deepEqual(stanceCounts(labelled), { supporting: 0, contrasting: 1, mentioning: 1, unlabelled: 0 });
  assert.match(contrastingLines(labelled)[0], /^"Unlike Smith.*\(Zinc trial, 2021\)$/);
});
