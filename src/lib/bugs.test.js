import test from 'node:test';
import assert from 'node:assert/strict';
import { bugReport, cleanMessage, isNotice, plainError, resetSent, groupReports } from './bugs.js';

test('a report keeps no keys, emails, numbers or quoted text, and is short', () => {
  const m = cleanMessage('Request failed for ali@x.org with key AIzaSyA1234567890abcdefghijklmnop and token=abc123: "Failure to thrive in infants under six months of age in Khartoum"');
  assert.doesNotMatch(m, /ali@x\.org|AIzaSy|abc123|Khartoum/);
  assert.match(m, /\[email\]/);
  assert.match(m, /\[key\]/);
  assert.ok(cleanMessage('x'.repeat(900)).length <= 300);
  assert.doesNotMatch(cleanMessage('Groq said gsk_abcdefghijklmnopqrstuv is invalid'), /gsk_abc/);
});

test('a report holds only time, tool, version, message, kind and account id, once per visit', () => {
  resetSent();
  const r = bugReport(new Error('Failed to fetch'), { tool: '/verify?x=1', uid: 'u1' }, 5);
  assert.deepEqual(Object.keys(r).sort(), ['at', 'build', 'kind', 'message', 'tool', 'uid', 'version']);
  assert.equal(r.tool, '/verify');
  assert.equal(r.at, 5);
  assert.equal(bugReport(new Error('Failed to fetch'), { tool: '/verify', uid: 'u1' }), null, 'the same error is reported once');
  assert.equal(bugReport('ResizeObserver loop limit exceeded', { tool: '/x' }), null);
  assert.equal(bugReport('Paste your text first.', { tool: '/studio' }).kind, 'notice');
});

test('plain words say what went wrong and what to do', () => {
  assert.match(plainError('TypeError: Failed to fetch').cause, /internet/);
  assert.match(plainError('429 Too Many Requests').todo, /Wait/);
  assert.match(plainError('Missing or insufficient permissions.').todo, /Sign in/);
  const other = plainError('These two variables give no table to test.');
  assert.equal(other.cause, 'These two variables give no table to test.');
  assert.ok(isNotice('Pick a variable first'));
});

test('the admin list groups the same error in the same tool and leaves notices out', () => {
  const list = [
    { id: 'a', tool: '/verify', message: 'Failed to fetch', kind: 'error', uid: 'u1', version: '1.0.69', at: 5 },
    { id: 'b', tool: '/verify', message: 'Failed to fetch', kind: 'error', uid: 'u2', version: '1.0.69', at: 9 },
    { id: 'c', tool: '/studio', message: 'Add an AI key', kind: 'notice', uid: 'u1', version: '1.0.69', at: 7 },
    { id: 'd', tool: '/studio', message: 'x is undefined', kind: 'crash', uid: 'u1', version: '1.0.68', at: 3 },
  ];
  const g = groupReports(list);
  assert.equal(g.length, 2);
  assert.equal(g[0].tool, '/verify');
  assert.equal(g[0].reports.length, 2);
  assert.equal(g[0].accounts.size, 2);
  assert.equal(groupReports(list, { notices: true }).length, 3);
});
