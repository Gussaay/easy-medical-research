import test from 'node:test';
import assert from 'node:assert/strict';
import { getStore, setStore } from './store.js';
import { THESIS_PARTS, THESIS_SYNCED, copyEarlierInto, declineEarlier, earlierThesis, offerEarlier, thesisKey, thesisWords } from './thesisStore.js';

const reset = () => { for (const k of ['thesisEarlier', ...THESIS_PARTS.flatMap((p) => [p, `${p}:a`, `${p}:b`])]) setStore(k, null); };

test('two projects never share a thesis', () => {
  reset();
  setStore(thesisKey('thesisAbstract', 'a'), 'Zinc shortened diarrhoea.');
  assert.equal(thesisWords('a'), 3);
  assert.equal(thesisWords('b'), 0);
  assert.equal(thesisWords(''), 0);
  assert.equal(earlierThesis(), null);
});

test('text written before is offered to a project, copied when taken, and left where it was', () => {
  reset();
  setStore('thesisMeta', { title: 'Stunting in Kassala' });
  setStore('thesisChapters', [{ id: 'chapter-1', title: 'Introduction', body: 'Four words are here' }]);
  setStore('thesisCiteSupport', { x: 1 });
  assert.equal(offerEarlier('a').title, 'Stunting in Kassala');
  assert.equal(offerEarlier(''), null);
  copyEarlierInto('a');
  assert.equal(thesisWords('a'), 4);
  assert.deepEqual(getStore('thesisCiteSupport:a'), { x: 1 });
  assert.equal(getStore('thesisChapters')[0].body, 'Four words are here');
  // Taken by one project, it is not offered to the next.
  assert.equal(offerEarlier('b'), null);
  assert.equal(thesisWords('b'), 0);
});

test('it is not offered over a thesis already begun, nor again after a no', () => {
  reset();
  setStore('thesisChapters', [{ id: 'chapter-1', title: 'Introduction', body: 'Old text' }]);
  setStore('thesisChapters:a', [{ id: 'chapter-1', title: 'Introduction', body: 'New text' }]);
  assert.equal(offerEarlier('a'), null);
  assert.ok(offerEarlier('b'));
  declineEarlier('b');
  assert.equal(offerEarlier('b'), null);
});

test('a damaged saved value never stops the count', () => {
  reset();
  setStore('thesisChapters:a', { a: 1 });
  setStore('thesisAbstract:a', { a: 1 });
  assert.equal(thesisWords('a'), 0);
});

test('the parts that followed the account still do, per project', async () => {
  const { readFileSync } = await import('node:fs');
  const cloud = readFileSync(new URL('./cloud.js', import.meta.url), 'utf8');
  assert.match(cloud, /PER_PROJECT = \[[^\]]*THESIS_SYNCED\.map/);
  assert.equal(THESIS_SYNCED.length, 4);
});
