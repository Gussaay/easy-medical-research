import test from 'node:test';
import assert from 'node:assert/strict';
import { LINES, chaptersOf, lineOf, lineOfPage } from './chapterlines.js';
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

test('the research question and the justification belong to the introduction, wherever they stand', () => {
  const lines = (text) => { const doc = newDoc(text, { lines: true }); const { of, found } = chaptersOf(doc); return { at: (words) => of.get(doc.paras.find((p) => (p.text ?? p.runs?.map((r) => r.text).join('') ?? JSON.stringify(p)).includes(words)).id), found }; };
  const a = lines(`Attention in class
Abstract
A short summary of the study of pupils in nine schools of one town.
Research question
Does a breakfast at school help pupils to attend in class every day?
Justification of the study
No one has measured attention in these schools before this study was made.
Literature Review
Two trials found a gain after a breakfast in larger towns with more schools.
Study hypothesis
Pupils who eat a breakfast attend better than pupils who do not eat one.
Methods
Pupils of nine schools were seen by two trained observers in one week.
Hypothesis testing
A chi-square test was used for every comparison between the two groups.`);
  assert.equal(a.at('Does a breakfast'), 'introduction'); assert.equal(a.at('No one has measured'), 'introduction'); assert.equal(a.at('Pupils who eat'), 'introduction');
  assert.equal(a.at('Two trials'), 'literature'); assert.equal(a.at('A chi-square'), 'methods'); assert.equal(a.at('A short summary'), 'front');
  assert.ok(a.found.has('introduction'));
  const b = lines(`Introduction
Pupils come to class without a breakfast in many small towns every day.
Methods
Pupils of nine schools were seen by two trained observers in one week.
Justification
No one has measured attention in these schools before this study was made.
Study design
A cross-sectional design was used because the time for the work was short.`);
  assert.equal(b.at('No one has measured'), 'introduction'); assert.equal(b.at('A cross-sectional design'), 'methods');
  const c = lines(`Abstract
Research question
Does a breakfast at school help pupils to attend in class every day?
Methods
Pupils of nine schools were seen by two trained observers in one week.
Keywords: breakfast; school
Introduction
Pupils come to class without a breakfast in many small towns every day.`);
  assert.equal(c.at('Does a breakfast'), 'front');
  assert.equal(lineOf({ id: 'x', line: '', fix: { section: 'rationale' } }, () => ''), 'introduction');
});
