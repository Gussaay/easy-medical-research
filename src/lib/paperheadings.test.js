import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionHeadingId } from './paperheadings.js';
import { splitSections } from './manuscript.js';
import { newDoc, findSection, applyFix, docText } from './tracked.js';
import { paperCounts } from './wordcount.js';
import { sectionKind } from './outline.js';

test('combined, numbered and Arabic headings use one vocabulary and tracked placement', () => {
  const paper = 'Title\nChapter Three: Objectives and Methodology\nWe studied 42 infants.\nالنتائج\nThere were eight deaths.\nقائمة المراجع\n1. An example reference.';
  assert.equal(sectionHeadingId('Chapter Three: Objectives and Methodology'),'methods');
  assert.equal(sectionHeadingId('قائمة المراجع'),'references');
  assert.equal(sectionKind('قائمة المراجع'),'references');
  const split = splitSections(paper);
  assert.match(split.methods,/42 infants/);
  assert.match(split.references,/example reference/);
  const doc = newDoc(paper,{lines:true});
  assert.ok(findSection(doc,'methods') >= 0);
  assert.ok(findSection(doc,'references') >= 0);
  assert.ok(findSection(doc,'results') >= 0);
  const changed = docText(applyFix(doc,{kind:'append', section:'methods',text:'Data were synthetic.'}).doc);
  assert.ok(changed.indexOf('Data were synthetic.') < changed.indexOf('النتائج'));
  const counts = paperCounts(paper);
  assert.ok(counts.references > 0);
  assert.equal(counts.whole,counts.references+counts.withoutReferences);
});
test('the abstract is not an authorisation to edit nonexistent main methods', () => {
  const doc = newDoc('Title\nAbstract\nMethods\nWe used synthetic data for this test.\nConclusion\nThe estimate was uncertain.\nKeywords: cohort\nIntroduction\nA short introduction.',{lines:true});
  assert.equal(findSection(doc,'methods'),-1);
  assert.equal(sectionHeadingId('Table 2, 24 children'),'');
});

test('a colon after a named chapter ends the abstract rather than hiding the body', () => {
  const doc = newDoc('Abstract\nThe summary text.\nChapter One: Introduction\nThe topic.\nChapter Two: Methods\nThe design.',{lines:true});
  assert.equal(findSection(doc,'introduction'),2);
  assert.equal(findSection(doc,'methods'),4);
});
