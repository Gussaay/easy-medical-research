import test from 'node:test';
import assert from 'node:assert/strict';
import { record, read, clear, summary } from './decisionlog.js';

test('rules answers and model answers are both logged', () => {
  clear();
  record({ task: 'wordCount', answeredBy: 'rules', why: 'Arithmetic' });
  record({ task: 'summarizePaper', answeredBy: 'model', provider: 'groq', model: 'openai/gpt-oss-120b', why: 'Long text', ms: 900 });
  const rows = read();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].answeredBy, 'rules');
  assert.equal(rows[1].provider, 'groq');
});

test('the summary says what was spent and on what', () => {
  clear();
  record({ task: 'wordCount', answeredBy: 'rules' });
  record({ task: 'summarizePaper', answeredBy: 'model', provider: 'groq', model: 'openai/gpt-oss-120b' });
  record({ task: 'summarizePaper', answeredBy: 'model', provider: 'groq', model: 'openai/gpt-oss-120b' });
  const s = summary();
  assert.equal(s.total, 3);
  assert.equal(s.rules, 1);
  assert.equal(s.model, 2);
  assert.equal(s.rulesShare, 33);
  assert.equal(s.byTask[0].task, 'summarizePaper');
  assert.equal(s.byModel[0].calls, 2);
});

test('a bad entry never breaks the caller', () => {
  clear();
  assert.doesNotThrow(() => record(null));
  assert.equal(read().length, 1);
  assert.equal(read()[0].task, 'unknown');
});
