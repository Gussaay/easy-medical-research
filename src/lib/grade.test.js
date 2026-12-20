import assert from 'node:assert/strict';
import { startGrade, certaintyOf, downgradeCount } from './grade.js';

const row = (design, extra = {}) => ({ outcome: 'Mortality', design, rob: 'Not serious', inconsistency: 'Not serious', indirectness: 'Not serious', imprecision: 'Not serious', ...extra });

// The four starting points.
assert.equal(startGrade('RCT'), 4);
assert.equal(startGrade('Randomised controlled trial'), 4);
assert.equal(startGrade('Non-randomised cohort'), 2, 'a non-randomised cohort is not a randomised trial');
assert.equal(startGrade('non-randomized'), 2);
assert.equal(startGrade('Quasi-randomised trial'), 2);
assert.equal(startGrade('Observational cohort'), 2);
assert.equal(startGrade('Case-control study'), 2);
assert.equal(startGrade('Survey of practice'), 2);
assert.equal(startGrade('Something nobody has named'), 2, 'an unrecognised design never starts at High');
assert.equal(startGrade(''), null);

// The parent case: non-randomised with two serious domains is Very low, not Low.
assert.equal(downgradeCount(row('Non-randomised cohort', { rob: 'Serious', imprecision: 'Serious' })), 2);
assert.equal(certaintyOf(row('Non-randomised cohort', { rob: 'Serious', imprecision: 'Serious' })), 'Very low');
assert.equal(certaintyOf(row('RCT', { rob: 'Serious', imprecision: 'Serious' })), 'Low');
assert.equal(certaintyOf(row('RCT')), 'High');
assert.equal(certaintyOf(row('Observational cohort')), 'Low');

// "Not serious" is not a downgrade, and a blank row claims nothing.
assert.equal(downgradeCount(row('RCT', { rob: 'Not serious', inconsistency: 'not serious' })), 0);
assert.equal(certaintyOf(row('')), null);
assert.equal(certaintyOf({ design: 'RCT', outcome: '  ' }), null);

console.log('grade: starting points and downgrades are right');
