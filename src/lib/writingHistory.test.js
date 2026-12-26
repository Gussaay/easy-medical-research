import test from 'node:test';
import assert from 'node:assert/strict';
import { draftFile, fingerprint, historyMarkdown, logEntry, logTotals, pruneLog, whoOf, wordsChanged, MAX_LOG } from './writingHistory.js';

test('steps count words and say who made them', () => {
  assert.equal(whoOf('Easy Medical Research'), 'app');
  assert.equal(whoOf('Easy Research'), 'app');
  assert.equal(whoOf('Qusay'), 'you');
  const w = wordsChanged([{ before: 'the rate was high', after: 'the rate was very high in boys' }]);
  assert.deepEqual(w, { added: 3, removed: 0 });
  const e = logEntry({ by: 'You', changes: [{ before: 'a b c', after: 'a c d' }], words: 3, label: 'Your edit' });
  assert.equal(e.who, 'you');
  assert.equal(e.added, 1);
  assert.equal(e.removed, 1);
});

test('fingerprints are SHA-256 and change with the text', async () => {
  const a = await fingerprint('abc');
  assert.equal(a, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.notEqual(await fingerprint('abd'), a);
});

test('the record has totals, drafts, steps and the panel', () => {
  const log = [
    logEntry({ at: Date.UTC(2026, 0, 1), stage: 'start', label: 'Uploaded', words: 100 }),
    logEntry({ at: Date.UTC(2026, 0, 2), by: 'You', changes: [{ before: 'x', after: 'x y z' }], words: 102 }),
    logEntry({ at: Date.UTC(2026, 0, 3), by: 'Easy Research', changes: [{ before: 'p q', after: 'p' }], words: 101 }),
  ];
  const t = logTotals(log);
  assert.equal(t.days, 2);
  assert.equal(t.you.added, 2);
  assert.equal(t.app.removed, 1);
  const md = historyMarkdown({ title: 'Thesis', log, drafts: [{ at: Date.UTC(2026, 0, 1), stage: 'Uploaded', words: 100, hash: 'ab' }], panel: '# Examiner panel record' });
  assert.match(md, /Writing history: Thesis/);
  assert.match(md, /on 2 different days/);
  assert.match(md, /Examiner panel record/);
  assert.match(historyMarkdown({ log, ar: true }), /سجل الكتابة/);
  assert.match(draftFile({ at: Date.UTC(2026, 0, 1), stage: 'Sent to supervisor' }, 0), /^01 2026-01-01-00-00 Sent to supervisor\.txt$/);
});

test('the log stays within its size and keeps its first entry', () => {
  const log = Array.from({ length: MAX_LOG + 50 }, (_, i) => ({ at: i }));
  const out = pruneLog(log);
  assert.equal(out.length, MAX_LOG);
  assert.equal(out[0].at, 0);
  assert.equal(out[out.length - 1].at, MAX_LOG + 49);
});
