import test from 'node:test';
import assert from 'node:assert/strict';
import { isNetworkError, searchError } from './netError.js';

test('the browser words for a failed request become a plain sentence', () => {
  assert.equal(searchError(new TypeError('Failed to fetch'), 'Semantic Scholar', 'PubMed'), 'Semantic Scholar did not answer this time. Try again in a minute, or search PubMed instead.');
  assert.ok(isNetworkError(new Error('Semantic Scholar returned 429')));
});

test('other messages are passed on as they are', () => {
  assert.equal(searchError(new Error('Type a topic first.'), 'PubMed'), 'Type a topic first.');
  assert.equal(isNetworkError(new Error('No papers found')), false);
});
