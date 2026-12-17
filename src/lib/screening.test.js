import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankQueue, stoppingAdvice, stopPoint } from './screening.js';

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
  assert.ok(stoppingAdvice(labelled, [{ score: -0.5 }], 35));
  assert.equal(stoppingAdvice(labelled.slice(0, 8), [{ score: -0.5 }], 35), null);
});

test('a small search shows its stop point: 30 records, 21 kept, then 5 excluded in a row', () => {
  const labelled = Array.from({ length: 26 }, (_, i) => ({ paper: paper(`p${i}`, 'x'), label: i < 21 ? 'include' : 'exclude' }));
  const queue = [{ score: -0.2 }, { score: -0.3 }, { score: -0.4 }, { score: -0.5 }];
  const s = stopPoint(labelled, queue, 30);
  assert.equal(s.needed, 5);
  assert.equal(s.streak, 5);
  assert.equal(s.reached, true);
  assert.match(s.methods, /5 consecutive irrelevant records \(26 of 30 records screened, 21 included, 4 not screened;/);
  assert.equal(stopPoint(labelled.slice(0, 24), queue, 30).reached, false);
  assert.equal(stopPoint([], [], 1000).needed, 50);
  assert.equal(stopPoint(labelled.map((x) => ({ ...x, label: 'exclude' })), queue, 30).reached, false);
});

test('one more exclude does not upend the ranking (round 19: 11.29 fell to 0.05)', () => {
  const rel = (i) => paper(`r${i}`, `Growth faltering in orphanage infants ${i}`, 'weight gain and feeding of infants in an orphanage, growth faltering and undernutrition');
  const off = (i) => paper(`o${i}`, `Knee surgery outcomes ${i}`, 'factors associated with knee replacement outcomes were assessed and estimates reported');
  const pool = [...Array.from({ length: 12 }, (_, i) => rel(i)), ...Array.from({ length: 12 }, (_, i) => off(i))];
  const labelled = [{ paper: pool[0], label: 'include' }, { paper: pool[1], label: 'include' }];
  const before = rankQueue(pool, labelled)[0].score;
  const after = rankQueue(pool, [...labelled, { paper: pool[12], label: 'exclude' }])[0].score;
  assert.ok(before > 0 && after > 0);
  assert.ok(Math.abs(after - before) / before < 0.5, `${before} -> ${after}`);
  assert.ok(rankQueue(pool, labelled)[0].paper.id.startsWith('r'));
});

test('words common to every record are not given as the reason', async () => {
  const { whyRanked } = await import('./screening.js');
  const p = paper('c', 'Factors associated with growth faltering', 'factors associated were assessed; estimates of growth faltering in orphanage infants');
  const labelled = [{ paper: paper('a', 'Growth faltering in orphanage infants', 'factors associated with growth faltering were assessed'), label: 'include' }];
  const why = whyRanked(p, labelled);
  for (const w of ['factors', 'associated', 'assessed', 'estimates']) assert.ok(!why.includes(w), why.join(','));
});

test('the reason for a rank is shown, even on a small list', async () => {
  const { whyRanked } = await import('./screening.js');
  const p = paper('c', 'Zinc and diarrhoea duration in under-five children');
  assert.deepEqual(whyRanked(p, []), []);
  const labelled = [{ paper: paper('a', 'Zinc supplementation for childhood diarrhoea', 'zinc reduced diarrhoea'), label: 'include' }];
  assert.deepEqual(whyRanked(p, labelled).sort(), ['diarrhoea', 'zinc']);
});
