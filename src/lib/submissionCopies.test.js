import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEEDED_PROFILES } from './journalProfiles.data.js';
import { submissionCopy } from './journalProfiles.js';
import { COPIES_KEY, copiesFor, copyFor, copyLine, dropCopy, saveCopy } from './submissionCopies.js';

// A tiny in-memory localStorage so the store works outside a browser.
const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  key: (i) => [...memory.keys()][i] ?? null,
  get length() { return memory.size; },
};

const PAPER = [
  'Growth faltering among institutionalised infants in Khartoum',
  'Abstract',
  'Background: Malnutrition is common in orphanages. Methods: A cross-sectional study of 210 infants. Results: 18.5% had severe acute malnutrition. Conclusions: Screening is needed.',
  'Introduction',
  'Children in institutions are at risk.',
  'Methods',
  'A cross-sectional study in three orphanages.',
  'Results',
  'Of 210 infants, 39 were malnourished.',
  'Discussion',
  'The findings agree with earlier work.',
  'References',
  '1. Smith J. Growth in orphanages. Arch Dis Child. 2019;104(3):210-5.',
].join('\n');

const sjp = SEEDED_PROFILES.find((p) => p.id === 'sjp');

test('a copy is stored for its journal, with what it changed, and the research is untouched', () => {
  const before = PAPER;
  const result = submissionCopy(PAPER, sjp);
  const entry = saveCopy('project-1', result);
  assert.ok(entry.id);
  assert.equal(entry.journalId, 'sjp');
  assert.equal(entry.projectId, 'project-1');
  assert.ok(entry.words > 50);
  assert.ok(entry.changes.length > 0);
  assert.equal(PAPER, before, 'the research document is not changed');
  assert.equal(copiesFor('project-1').length, 1);
  assert.equal(copyFor('project-1', 'sjp').journalName, 'Sudanese Journal of Paediatrics');
  assert.match(copyLine(entry), /Sudanese Journal of Paediatrics · \d{4}-\d{2}-\d{2}/);
});

test('preparing the same journal again replaces its copy instead of piling up', () => {
  const first = saveCopy('project-2', submissionCopy(PAPER, sjp));
  const second = saveCopy('project-2', submissionCopy(PAPER, sjp));
  const list = copiesFor('project-2');
  assert.equal(list.length, 1);
  assert.notEqual(first.id, second.id);
  assert.equal(list[0].id, second.id);
});

test('copies belong to their project, and one can be dropped', () => {
  saveCopy('project-3', submissionCopy(PAPER, sjp));
  const other = SEEDED_PROFILES.find((p) => p.id === 'pamj');
  const e = saveCopy('project-3', submissionCopy(PAPER, other));
  assert.equal(copiesFor('project-3').length, 2);
  assert.equal(copiesFor('project-4').length, 0);
  dropCopy(e.id);
  assert.equal(copiesFor('project-3').length, 1);
  assert.equal(copiesFor('project-3')[0].journalId, 'sjp');
  assert.ok(COPIES_KEY);
});

test('nothing is stored without a project or a copy', () => {
  assert.equal(saveCopy('', submissionCopy(PAPER, sjp)), null);
  assert.equal(saveCopy('project-5', { changes: [] }), null);
});
