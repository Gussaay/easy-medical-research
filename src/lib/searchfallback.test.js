// The search fallback: a passage that lacks the filtered field must still be
// findable, and an empty answer must say which kind of empty it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWithFallback, emptyReason, SEARCHED } from '../../agent-functions/core/searchfallback.js';

// A corpus where one passage predates the backfill and carries no `servable`
// field: the filtered query cannot see it, the full search can.
const oldPassage = { id: 'P-OLD#1', paperId: 'P-OLD', text: 'Oral amoxicillin, 5 days.', section: 'results' };
const filteredOverCorpus = () => [];
const fullOverCorpus = () => [oldPassage];

test('a passage without servable is still findable when the filtered search comes back empty', async () => {
  const log = [];
  const r = await searchWithFallback({ filtered: filteredOverCorpus, unfiltered: fullOverCorpus, log: (why) => log.push(why), topic: 'pneumonia-ari' });
  assert.equal(r.docs.length, 1);
  assert.equal(r.docs[0].id, 'P-OLD#1');
  assert.equal(r.searched, SEARCHED.EMPTY);
  assert.deepEqual(log, ['empty']);
  assert.equal(r.topic, 'pneumonia-ari');
});

test('a refused query falls back the same way, and says it was refused', async () => {
  const log = [];
  const r = await searchWithFallback({
    filtered: async () => { throw new Error('Missing vector index configuration'); },
    unfiltered: fullOverCorpus,
    log: (why) => log.push(why),
  });
  assert.equal(r.docs.length, 1);
  assert.equal(r.searched, SEARCHED.REFUSED);
  assert.deepEqual(log, ['refused']);
});

test('both empty is distinguishable from the filter excluding everything', async () => {
  const r = await searchWithFallback({ filtered: async () => [], unfiltered: async () => [] });
  assert.equal(r.docs.length, 0);
  assert.equal(r.searched, SEARCHED.NOTHING);
  assert.match(emptyReason(r.searched), /no passage for this question/);
  assert.match(emptyReason(SEARCHED.EMPTY), /narrowed search found nothing and the full search found nothing either/);
  assert.notEqual(emptyReason(SEARCHED.NOTHING), emptyReason(SEARCHED.EMPTY));
});

test('the filtered search answering is left alone, with no extra query', async () => {
  let full = 0;
  const r = await searchWithFallback({ filtered: async () => [oldPassage], unfiltered: async () => { full += 1; return []; } });
  assert.equal(r.searched, SEARCHED.FILTERED);
  assert.equal(full, 0);
});
