// The third phone list (26 Dec 2026), second part. Made-up text throughout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeCopies } from './closecopy.js';
import { suggestSentence } from './suggestsentence.js';
import { inPlace } from './inplace.js';
import { JOBS } from './checkrun.js';
import { numberedNow } from './originalityrunner.js';
import { docText, newDoc } from './tracked.js';
import { claimStrength } from './claimStrength.js';
import { oneCheck } from './onecheck.js';

const SOURCE = { number: 2, title: 'Water and pupils', url: '', text: 'We asked teachers. Clean water near the classroom reduced the number of lessons that pupils missed each month. Nothing else changed.' };

test('a cited sentence is set beside the paper it cites, and only a long shared run counts', () => {
  const close = closeCopies('Discussion\nClean water near the classroom reduced the number of lessons that pupils missed [2]. Pupils came to school more often when water was at hand [2].', [SOURCE]);
  assert.equal(close.length, 1);
  assert.equal(close[0].number, 2);
  assert.match(close[0].theirs, /^Clean water near the classroom.*each month\.$/);
  const run = close[0].runs[0];
  assert.match(close[0].sentence.slice(run.from, run.to), /^Clean water.*missed$/);
  // Quoted words are the author's right, and a sentence citing another paper is not compared with this one.
  assert.equal(closeCopies('The authors wrote "Clean water near the classroom reduced the number of lessons that pupils missed" [2].', [SOURCE]).length, 0);
  assert.equal(closeCopies('Clean water near the classroom reduced the number of lessons that pupils missed [3].', [SOURCE]).length, 0);
});

test('a suggested sentence that changes a number is refused, then asked for once more', async () => {
  const now = 'It is important to note that 24 pupils were absent [3].';
  let n = 0;
  await assert.rejects(suggestSentence(now, 'Padding', undefined, async () => { n += 1; return '25 pupils were absent [4].'; }));
  assert.equal(n, 2);
  const good = await suggestSentence(now, 'Padding', undefined, async (p) => p.match(/The passage:\n(.*)/)[1].replace('It is important to note that ', ''));
  assert.equal(good, '24 pupils were absent [3].');
});

test('what was dealt with keeps its place in the list', () => {
  assert.deepEqual(inPlace(['a', 'b', 'c'], ['a', 'c'], ['b']), ['a', 'b', 'c']);
  assert.deepEqual(inPlace(['a', 'b', 'c'], ['b', 'c'], ['a']), ['a', 'b', 'c']);
  assert.deepEqual(inPlace([], ['x'], []), ['x']);
});

test('adding many at once goes on until nothing ready is left', () => {
  const doc = newDoc('Water at home\nIntroduction\nThis underscores the importance of clean water .\nThe  towns were small , and both had a river.', { lines: true });
  const input = { text: docText(doc), doc };
  const list = oneCheck(input).findings.filter((f) => f.check === 'writing');
  const out = JOBS.add({ input, doc, list, whole: true });
  assert.ok(out.done.length >= 2);
  assert.equal(JOBS.add({ input: { ...input }, doc: out.doc, list: JOBS.check({ ...input, doc: out.doc, text: docText(out.doc) }).findings.filter((f) => f.check === 'writing'), whole: true }).done.length, 0);
});

test('a source read before the numbers were put in order takes its number of now', () => {
  const [a] = numberedNow([{ from: 'ref', number: 5, title: 'Water and pupils' }], [{ number: 2, raw: 'Reed C. Water and pupils. J Example. 2016.' }]);
  assert.equal(a.number, 2);
});

test('an abbreviation written out in square brackets is not written out again', () => {
  const doc = newDoc('Water at home\nIntroduction\nPupils of low birth weight [LBW] were asked first. Those with low birth weight (LBW) came late. LBW was rare.', { lines: true });
  const f = oneCheck({ text: docText(doc), doc }).findings.find((x) => /LBW/.test(x.whyEn || x.en));
  assert.equal(f.fix.list[0].text, 'Pupils of low birth weight [LBW] were asked first. Those with LBW came late. LBW was rare.');
});

test('the list of abbreviations is left as it is, and is not a first use', () => {
  const doc = newDoc('Water at home\nAbbreviations\nLBW: Low Birth Weight\nSD: standard deviation;\nIntroduction\nPupils of low birth weight (LBW) were asked first. Those with low birth weight (LBW) came late.', { lines: true });
  const list = oneCheck({ text: docText(doc), doc }).findings.filter((x) => /LBW/.test(x.whyEn || x.en)).flatMap((f) => f.fix?.list || []);
  assert.equal(list.length, 1);
  assert.match(list[0].text, /^Pupils of low birth weight \(LBW\) were asked first. Those with LBW came late/);
});

test('words quoted from another author are never softened', () => {
  assert.equal(claimStrength(['Dirty water caused by broken pipes makes pupils ill in small towns”[7].']).length, 0);
  assert.equal(claimStrength(['Dirty water causes absence among pupils in small towns [7].']).length, 1);
});
