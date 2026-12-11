import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankQueue, stoppingAdvice } from './screening.js';

const paper = (id, title, abstract = '') => ({ id, title, abstract });

test('active learning surfaces papers like the included ones', () => {
  const labelled = [
    { paper: paper('a', 'Zinc supplementation for childhood diarrhoea', 'zinc reduced duration of diarrhoea episodes in children'), label: 'include' },
    { paper: paper('b', 'Hip fracture surgery in elderly adults', 'orthopaedic outcomes after hip replacement'), label: 'exclude' },
  ];
  const queue = rankQueue([
    paper('c', 'Zinc and diarrhoea duration in under-five children'),
    paper('d', 'Knee replacement rehabilitation protocol'),
  ], labelled);
  assert.equal(queue[0].paper.id, 'c');
});

test('stopping advice only after enough barren decisions', () => {
  const labelled = Array.from({ length: 35 }, (_, i) => ({
    paper: paper(`p${i}`, 'Unrelated topic'), label: i < 5 ? 'include' : 'exclude',
  }));
  assert.ok(stoppingAdvice(labelled, [{ score: -0.5 }]));
  assert.equal(stoppingAdvice(labelled.slice(0, 10), [{ score: -0.5 }]), null);
});
