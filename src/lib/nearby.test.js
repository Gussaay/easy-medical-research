import test from 'node:test';
import assert from 'node:assert/strict';
import { around, paragraphsRead } from './nearby.js';
import { rightShares } from './rightshares.js';
import { sentencesNeedingSource } from './claimneeds.js';
import { fitsSetting, settingOf } from './sourcefinder.js';

test('a sentence is shown inside its own paragraph', () => {
  const p = 'Schools are crowded in winter. Colds spread fast in them. Windows stay closed all day. Few have a nurse. Parents keep working.';
  const near = around(paragraphsRead(p), 'Windows stay closed all day.', 1);
  assert.match(near.before, /Colds spread fast/);
  assert.match(near.after, /Few have a nurse/);
});

test('counts that are not those of the data come back as the data give them', () => {
  const fact = { kind: 'categorical', name: 'formula', label: 'Formula type', n: 50, levels: [{ value: 'regular', count: 40, pct: 80 }, { value: 'high calorie', count: 10, pct: 20 }] };
  const out = rightShares('The regular formula was used by 19 (38.0%) and the high calorie formula by 31 (62.0%).', [fact]);
  if (out) { assert.match(out.text, /40 \(80\.0%\)/); assert.match(out.text, /10 \(20\.0%\)/); } else assert.fail('no corrected sentence');
  const other = rightShares('Regular formula: 19 (38.0%) of them had regular and 31 (62.0%) high calorie formula.', [fact]);
  assert.equal(other, null);
  const after = rightShares('Of all, 19 (38.0%) received regular formula while 31 (62.0%) received high calorie formula.', [fact]);
  assert.match(after.text, /40 \(80\.0%\) received regular formula while 10 \(20\.0%\)/);
});

test('the author\'s own careful reasoning and aims need no source', () => {
  assert.equal(sentencesNeedingSource('This study aims to describe colds among school children.').length, 0);
});

test('a paper about older people is off the topic of a study of children', () => {
  const setting = settingOf({ title: 'Feeding care of children in residential homes', text: 'Children in residential homes were fed by a team. '.repeat(6), near: 'A team of a nurse and a dietitian cares for the children.' });
  assert.equal(fitsSetting({ title: 'Team care for dysphagia in older adults in nursing homes', year: 2015 }, 'A multidisciplinary team improved dysphagia in older adults.', setting), false);
  const claim = 'Diarrhoea is the second leading cause of death in children worldwide.';
  assert.equal(fitsSetting({ title: 'Global estimates of mortality by region' }, 'Diarrhoea was the second leading cause of death in children worldwide.', setting, claim), true);
});
