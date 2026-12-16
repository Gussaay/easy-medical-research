// Batch 2: journeys, thesis writing helpers and the Before you submit report.
// All text here is made-up stand-in text, not real studies or data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REVIEW_STEPS, REVIEW_TEMPLATES, THESIS_STEPS, applyThesisTemplate, journeyProgress, templateSteps } from './journeys.js';
import { authorYearKeys, catalogueCheck, chapterKind, parseReferenceList, refsPerPart, sectionPrompts, sourceLine, themeOutline } from './thesisWriting.js';
import { citationMatch, referenceFlaws, submitReport, submitReportText } from './submitCheck.js';

test('journeys: seven review steps with PROSPERO second, templates are subsets', () => {
  assert.equal(REVIEW_STEPS.length, 7);
  assert.equal(REVIEW_STEPS[1].id, 'prospero');
  assert.equal(THESIS_STEPS.length, 7);
  for (const t of REVIEW_TEMPLATES) assert.ok(t.steps.every((id) => REVIEW_STEPS.some((s) => s.id === id)));
  assert.deepEqual(templateSteps('literature').map((s) => s.id), ['question', 'search', 'screen', 'write']);
  const p = journeyProgress(REVIEW_STEPS, { question: true, search: true });
  assert.equal(p.done, 2); assert.equal(p.next, 'prospero'); assert.equal(p.finished, false);
});

test('thesis template keeps written text, never drops it', () => {
  const now = [{ id: 'a', title: 'Chapter 1: Introduction', body: 'Stand-in text.' }, { id: 'b', title: 'Chapter 4: Results', body: '' }];
  const out = applyThesisTemplate('five', now);
  assert.equal(out[0].title, 'Chapter 1: Introduction and Literature Review');
  assert.ok(out.some((c) => c.body === 'Stand-in text.'), 'written chapter kept at the end');
  assert.equal(out.filter((c) => c.title === 'Chapter 4: Results').length, 0, 'empty dropped chapter not kept');
});

test('section prompts and the sources line', () => {
  assert.equal(chapterKind('Chapter 2: Literature Review'), 'literature');
  assert.equal(chapterKind('Chapter 1: Introduction and Literature Review'), 'literature');
  assert.ok(sectionPrompts('Chapter 3: Materials and Methods').length >= 5);
  assert.deepEqual(sectionPrompts('Appendix'), []);
  assert.deepEqual(sourceLine('Chapter 2: Literature Review', 'Placeholder sentence [1]. Another [2,3].'), { count: 3, need: 5, enough: false });
  assert.equal(sourceLine('Chapter 4: Results', 'Text [1].'), null);
  assert.deepEqual(authorYearKeys('As Alpha (2019) found, and (Beta et al., 2020).').sort(), ['Alpha 2019', 'Beta 2020']);
});

test('catalogue check spots one-study-per-sentence paragraphs, English and Arabic', () => {
  const list = 'Alpha (2019) found a higher rate in one stand-in town. Beta et al. (2020) reported a lower rate elsewhere. Gamma (2021) showed no difference in a third place.';
  const theme = 'Rates differ between towns because the measures differ [1,2]. Where the same measure was used the rates were close [3].';
  const r = catalogueCheck(`${list}\n\n${theme}`);
  assert.equal(r.paragraphs[0].catalogue, true);
  assert.equal(r.paragraphs[1].catalogue, false);
  const ar = catalogueCheck('قال فلان إن النسبة عالية في المثال. وذكر علان أن النسبة منخفضة في مثال آخر. وأشار باحث ثالث إلى عدم وجود فرق.');
  assert.equal(ar.paragraphs[0].catalogue, true);
  const o = themeOutline(['p0', 'p1', 'p2'], { 0: 'Gap', 1: 'Rates', 2: 'Rates' });
  assert.deepEqual(o.themes.map((t) => t.theme), ['Rates', 'Gap']);
  assert.equal(o.themes[1].gap, true);
});

const REFS = [
  '1. Alpha A. A stand-in title about a made-up topic. Example J. 2019;1:1-5. doi:10.0000/example.1',
  '2. Beta B. Another stand-in title for testing only. Example J. 2020;2:6-9.',
  '4. Gamma C. Too short',
  '5. Alpha A. A stand-in title about a made-up topic. Example J. 2019;1:1-5. doi:10.0000/example.1',
].join('\n');

test('reference flaws: duplicate, numbering, missing year, too short', () => {
  const { flaws, noDoi } = referenceFlaws(REFS);
  const kinds = flaws.map((f) => f.kind);
  assert.ok(kinds.includes('duplicate'));
  assert.ok(kinds.includes('numbering'));
  assert.ok(kinds.includes('noYear'));
  assert.ok(kinds.includes('short'));
  assert.equal(noDoi, 2);
  assert.equal(parseReferenceList(REFS)[2].number, 4);
});

test('citations against the list and per chapter', () => {
  const m = citationMatch('First claim [2]. Then [1]. Then [7].', REFS);
  assert.equal(m.style, 'numbered');
  assert.deepEqual(m.missing, ['7']);
  assert.equal(m.outOfOrder, 1);
  assert.deepEqual(m.uncited, [3, 4]);
  const per = refsPerPart([{ id: 'c1', title: 'Introduction', body: 'Claim [1, 2].' }, { id: 'c2', title: 'Discussion', body: 'Claim [9].' }], REFS);
  assert.equal(per.parts[0].cited, 2);
  assert.deepEqual(per.parts[1].missing, ['9']);
  assert.deepEqual(per.uncited.map((r) => r.number), [4, 5]);
});

test('the report never counts an unrun check as passed', () => {
  const empty = submitReport({});
  assert.equal(empty.run, 0);
  assert.ok(empty.items.every((i) => i.state === 'unchecked'));
  const r = submitReport({ body: 'Claim [1] and [2].', referencesText: REFS, scopus: [], trustItems: [{ id: 'ai', en: 'AI-use statement', ar: '', state: 'unchecked', value: 'Not written yet' }] });
  assert.equal(r.items.find((i) => i.id === 'flaws').state, 'bad');
  assert.equal(r.items.find((i) => i.id === 'scopus').state, 'good');
  assert.match(submitReportText(r, 'Stand-in'), /\[NOT CHECKED\] AI-use statement/);
});

import { commentItems, responseListText, roundNumber, roundSummary } from './commentRound.js';

test('comment round: items, rounds and the response list in the student\'s words', () => {
  const a = { project: 'Stand-in project (not real)', packId: 'p1', at: '2026-01-01T00:00:00Z', comments: [{ section: 'methods', title: 'Methods', text: 'Say how the sample was chosen.' }, { section: 'intro', title: 'Intro', text: '' }], checks: [{ id: 'ethics', state: 'fix' }, { id: 'x', state: 'ok' }] };
  const b = { ...a, packId: 'p2', at: '2026-02-01T00:00:00Z' };
  const items = commentItems(a, [{ id: 'ethics', en: 'Ethics approval' }]);
  assert.deepEqual(items.map((i) => i.key), ['c:methods', 's:ethics']);
  assert.equal(roundNumber([b, a], a), 1);
  assert.equal(roundNumber([b, a], b), 2);
  const responses = { 'c:methods': { status: 'done', reply: 'Added the sampling frame.' }, 's:ethics': { status: 'notChanged', reply: 'Approval letter is pending.' } };
  assert.deepEqual(roundSummary(items, responses), { open: 0, done: 1, notChanged: 1, total: 2 });
  const text = responseListText(a, items, responses, 1);
  assert.match(text, /DONE: Added the sampling frame\./);
  assert.match(text, /NOT CHANGED: Approval letter is pending\./);
  assert.match(text, /1 done, 1 not changed with a reason, 0 still open\./);
});
