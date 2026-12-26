import test from 'node:test';
import assert from 'node:assert/strict';
import { addPart, guideNote, guideSays, headingsOf, partFrame, partsAgainst, readGuide } from './guide.js';
import { newDoc } from './tracked.js';
import { abstractLimitFrom } from './abstractLimit.js';
import { markdownToDocx } from './docx.js';
import { unzipSync, strFromU8 } from 'fflate';

const GUIDE = `Guidelines for writing a thesis
The thesis must be typed in Times New Roman, font size 12 for the text and 14 for headings.
Line spacing should be 1.5 throughout the text. Tables may be single spaced.
Margins: left 3.5 cm, right 2.5 cm, top 2.5 cm and bottom 2.5 cm.
Page numbers should be placed at the bottom centre of each page.
The abstract should not exceed 250 words and must be written in English and Arabic.
References must follow the Vancouver style.
The thesis should not exceed 100 pages.
The thesis consists of the following parts:
1. Title page
2. Declaration
3. Abstract
4. Table of contents
5. Introduction
6. Justification
7. Methodology
8. Ethical considerations
9. Results
10. Discussion
11. References`;
const PAPER = `Abstract
Pupils who eat breakfast attend better in class than pupils who do not.
Chapter One: Introduction
Schools with a breakfast report better attention every year.
Chapter Two: Methods
All pupils of nine schools were asked in one week.
Chapter Three: Results
Of 80 pupils, 40 (50%) attended well.
Chapter Four: Discussion
A breakfast may help pupils attend.
References
1. Reed C. Food and pupils. J Example. 2016;1:1-3.`;

test('a guideline is read into its rules, each with the words it came from', () => {
  const g = readGuide(GUIDE);
  assert.deepEqual(g.look, { font: 'Times New Roman', size: 12, line: 1.5, heading: 14, numbers: 'bottom-center', margins: { top: 1417, bottom: 1417, left: 1984, right: 1417 } });
  assert.equal(g.abstractWords, 250); assert.equal(g.style, 'Vancouver'); assert.equal(g.pages, 100);
  assert.deepEqual(g.parts.map((p) => p.id), ['title', 'declaration', 'abstract', 'contents', 'introduction', 'justification', 'methods', 'ethics', 'results', 'discussion', 'references']);
  assert.ok(g.rules.every((r) => GUIDE.includes(r.quote)));
  assert.ok(guideSays(g)); assert.ok(!guideSays(readGuide('A story about a cat.')));
});
test('sizes in Arabic, points, inches and double spacing are understood; what is not said is left out', () => {
  const g = readGuide('حجم الخط 14 والعناوين 16. تباعد الأسطر 1.5 سطر ونصف.');
  assert.equal(g.look.size, 14); assert.equal(g.look.heading, 16); assert.equal(g.look.line, 1.5); assert.equal(g.look.font, undefined);
  const e = readGuide('Font: Arial 11 pt. Double-spaced. Margins of 1 inch on all sides. The proposal is at most 3,000 words.');
  assert.deepEqual([e.look.font, e.look.size, e.look.line, e.look.margins.left, e.words], ['Arial', 11, 2, 1440, 3000]);
});
test('a missing part goes in where it belongs, as a tracked change, and is then found', () => {
  const g = readGuide(GUIDE); let doc = newDoc(PAPER, { lines: true });
  const gone = () => partsAgainst(g, headingsOf(doc), { title: true }).filter((p) => !p.found).map((p) => p.id);
  assert.deepEqual(gone(), ['declaration', 'justification', 'ethics']);
  for (const id of ['justification', 'ethics', 'declaration']) { const p = g.parts.find((x) => x.id === id); doc = addPart(doc, p, partFrame(p)).doc; }
  assert.deepEqual(gone(), []);
  const lines = doc.paras.map((p) => p.t ?? p.o);
  const at = (t) => lines.findIndex((l) => l === t);
  assert.equal(at('Declaration'), 0);
  assert.ok(at('Justification') > at('Chapter One: Introduction') && at('Justification') < at('Chapter Two: Methods'));
  assert.ok(at('Ethical considerations') > at('Chapter Two: Methods') && at('Ethical considerations') < at('Chapter Three: Results'));
  assert.ok(doc.paras.filter((p) => p.t !== undefined && p.t !== p.o).length >= 6);
});
test('the abstract limit and the writing help follow it', () => {
  const g = readGuide(GUIDE);
  assert.equal(abstractLimitFrom({ guide: g }).limit, 250); assert.equal(abstractLimitFrom({}).limit, 300);
  assert.match(guideNote(g, 'Abstract'), /at most: 250 words/i); assert.match(guideNote(g), /\[brackets\]/); assert.equal(guideNote(null), '');
});
test('a proposal\'s Word file takes the guideline\'s font, sizes, margins, spacing and page numbers', async () => {
  const file = async (o) => unzipSync(new Uint8Array(await markdownToDocx('# A plan\n\n## 1. Aims\n\nTo see what breakfast does.', 'A plan', o).arrayBuffer()));
  const f = await file({ look: readGuide(GUIDE).look });
  const xml = strFromU8(f['word/document.xml']); const st = strFromU8(f['word/styles.xml']);
  assert.match(st, /Times New Roman/); assert.match(st, /<w:sz w:val="24"\/>/); assert.match(xml, /w:line="360"/); assert.match(xml, /w:left="1984"/); assert.ok(f['word/footer1.xml']);
  const plain = await file({}); assert.ok(!plain['word/footer1.xml']); assert.doesNotMatch(strFromU8(plain['word/document.xml']), /w:line=/);
});
