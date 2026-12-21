// Guards for the Firestore read bill (21 Dec 2026: offset paging, 188M reads, $56).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readCount } from '../../scripts/library/walk.mjs';

test('readCount reads the alias-keyed map the REST API returns', () => {
  // The shape Firestore answers with: aggregateFields is a map keyed by alias.
  assert.equal(readCount([{ result: { aggregateFields: { n: { integerValue: '26781' } } }, readTime: 't' }]), 26781);
  // No alias asked for: Firestore names it field_1. The old parser read `.count` and got null.
  assert.equal(readCount([{ result: { aggregateFields: { field_1: { integerValue: '84827' } } }, readTime: 't' }]), 84827);
  // A readTime-only element before the result.
  assert.equal(readCount([{ readTime: 't' }, { result: { aggregateFields: { n: { integerValue: '3' } } } }]), 3);
  assert.equal(readCount([{ readTime: 't' }]), null);
  assert.equal(readCount({}), null);
});

test('no script pages Firestore with an offset', () => {
  // licence-mode.mjs pages with a startAt cursor plus offset: 1 (one extra read per page), allowed.
  const allowed = new Set(['scripts/library/licence-mode.mjs']);
  const files = [];
  const walkDir = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (n === 'node_modules') continue;
      if (statSync(p).isDirectory()) walkDir(p);
      else if (/\.(mjs|js)$/.test(n)) files.push(p);
    }
  };
  walkDir('scripts');
  walkDir('agent-functions');
  const bad = [];
  for (const f of files) {
    if (allowed.has(f)) continue;
    const src = readFileSync(f, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    if (/\boffset\s*[,}:]/.test(src) && /(runQuery|structuredQuery|\.offset\()/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, [], `offset paging found in: ${bad.join(', ')} - use walk() or countAggregate() from scripts/library/walk.mjs`);
});
