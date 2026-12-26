import test from 'node:test';
import assert from 'node:assert/strict';
import { LINES, chaptersOf, lineOfPage } from './chapterlines.js';
import { newDoc, docText } from './tracked.js';
import { oneCheck } from './onecheck.js';
import { shortTitle } from './shorttitle.js';

const TEXT = `Hand washing at school
Abstract
Lessons changed what pupils did.
Keywords: water; schools
Introduction
Previous studies found that dirty hands carry germs from one pupil to another in crowded classes.
Literature Review
Schools with taps report fewer days lost to diarrhoea every year.
Methods
All pupils of two schools were asked in one week by trained teachers.
Results
Of 80 pupils, 40 (50%) washed their hands before eating.
Discussion
Our findings prove that lessons cause clean hands in every school.
Recommendations
Every school must build a tap near each class.
Funding
No money was received.
References
1. Reed C. Water and pupils. J Example. 2016;1:1-3.`;

test('the lines follow the order of a paper, then the language, then the references', () => {
  const doc = newDoc(TEXT, { lines: true });
  const c = oneCheck({ text: docText(doc), doc });
  const ids = c.lines.map((l) => l.id);
  assert.deepEqual(ids, LINES.map((l) => l.id).filter((id) => ids.includes(id)));
  assert.deepEqual(ids.slice(0, 6), ['introduction', 'literature', 'methods', 'results', 'discussion', 'conclusion']);
  assert.deepEqual(ids.slice(-2), ['language', 'references']);
});

test('a sentence without a source is a part of the references check, and every finding is on a line that is shown', () => {
  const doc = newDoc(TEXT, { lines: true });
  const c = oneCheck({ text: docText(doc), doc });
  const claims = c.findings.filter((f) => f.check === 'sources');
  assert.ok(claims.length);
  assert.ok(claims.every((f) => f.line === 'references'));
  assert.equal(c.lines.reduce((n, l) => n + l.findings.length, 0), c.findings.length);
});

test('a paragraph belongs to the chapter it stands in, and a funding note to the statements', () => {
  const doc = newDoc(TEXT, { lines: true });
  const { of, found } = chaptersOf(doc);
  const at = (words) => of.get(doc.paras.find((p) => p.o.includes(words)).id);
  assert.equal(at('Lessons changed'), 'front');
  assert.equal(at('crowded classes'), 'introduction');
  assert.equal(at('fewer days lost'), 'literature');
  assert.equal(at('build a tap'), 'conclusion');
  assert.equal(at('No money'), 'front');
  assert.ok(found.has('conclusion'));
});

test('a paper with no literature review gets no line for it', () => {
  const doc = newDoc(TEXT.replace(/Literature Review\n.*\n/, ''), { lines: true });
  assert.ok(!oneCheck({ text: docText(doc), doc }).lines.some((l) => l.id === 'literature'));
});

test('older page names open the line that has their work now', () => {
  assert.equal(lineOfPage('writing'), 'language');
  assert.equal(lineOfPage('sources'), 'references');
  assert.equal(lineOfPage('methods'), 'methods');
  assert.equal(lineOfPage('finish'), '');
});

test('a long title is cut to what the paper is about', () => {
  assert.equal(shortTitle('Hand washing at school'), 'Hand washing at school');
  assert.equal(shortTitle('FACTORS ASSOCIATED WITH ANAEMIA AMONG PUPILS ATTENDING TWO PRIMARY SCHOOLS IN A SMALL TOWN: A CROSS-SECTIONAL STUDY'), 'Factors associated with anaemia among pupils');
  assert.equal(shortTitle('Water supply and diarrhoea in children under five years: a cohort study from three towns'), 'Water supply and diarrhoea in children under five years');
  assert.ok(shortTitle('Supercalifragilistic considerations regarding extraordinarily complicated measurement procedures and instruments').length <= 58);
});
