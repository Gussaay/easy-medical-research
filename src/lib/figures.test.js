import test from 'node:test';
import assert from 'node:assert/strict';
import { chartAdvice, chartFromRows, chartFromXml, chartRows, chartSvg, figureForReview, figureNumber, isFigure, parseRels, readDocxFigures } from './figures.js';
import { docxXmlToText } from './manuscript.js';
import { newDoc } from './tracked.js';

const CHART = `<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Infants by sex</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="col"/>
<c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>Number</c:v></c:pt></c:strCache></c:strRef></c:tx>
<c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>Male</c:v></c:pt><c:pt idx="1"><c:v>Female</c:v></c:pt></c:strCache></c:strRef></c:cat>
<c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>64</c:v></c:pt><c:pt idx="1"><c:v>56</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
</c:barChart></c:plotArea></c:chart></c:chartSpace>`;

test('chartFromXml reads the type, title, categories and series of a Word chart', () => {
  const c = chartFromXml(CHART);
  assert.equal(c.type, 'bar');
  assert.equal(c.title, 'Infants by sex');
  assert.deepEqual(c.categories, ['Male', 'Female']);
  assert.deepEqual(c.series, [{ name: 'Number', values: [64, 56] }]);
  assert.equal(chartFromXml('<c:chartSpace/>'), null);
});

test('a chart edited as rows keeps its shape, and empty cells stay empty', () => {
  const c = chartFromXml(CHART);
  const rows = chartRows(c);
  assert.deepEqual(rows, [['', 'Number'], ['Male', '64'], ['Female', '56']]);
  rows[2][1] = '';
  rows.push(['Unknown', '3']);
  const d = chartFromRows(c, rows);
  assert.deepEqual(d.categories, ['Male', 'Female', 'Unknown']);
  assert.deepEqual(d.series[0].values, [64, null, 3]);
  assert.match(chartSvg(d), /<svg[\s\S]*Infants by sex[\s\S]*<\/svg>/);
  assert.match(chartSvg({ ...d, type: 'pie' }), /<path|<circle/);
  assert.match(chartSvg({ ...d, type: 'line' }), /<polyline/);
});

test('Word text keeps each picture and chart as its own line, in order, once', () => {
  const xml = `<w:body><w:p><w:r><w:t>Figure 1 shows the infants.</w:t></w:r></w:p>
<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><a:blip r:embed="rId5"/></w:drawing></mc:Choice><mc:Fallback><w:pict><v:imagedata r:id="rId5"/></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>
<w:p><w:r><w:drawing><c:chart r:id="rId7"/></w:drawing></w:r></w:p>
<w:p><w:r><w:t>Figure 2. Infants by sex.</w:t></w:r></w:p></w:body>`;
  const refs = [];
  const text = docxXmlToText(xml, refs);
  assert.deepEqual(refs, ['rId5', 'rId7']);
  assert.deepEqual(text.split('\n'), ['Figure 1 shows the infants.', '[[figure:1]]', '[[figure:2]]', 'Figure 2. Infants by sex.']);
  assert.equal(docxXmlToText(xml), 'Figure 1 shows the infants.\nFigure 2. Infants by sex.');
  const doc = newDoc(text);
  assert.ok(doc.paras.some((p) => isFigure(p.o)));
  assert.equal(figureNumber('[[figure:2]]'), 2);
});

test('readDocxFigures finds pictures and charts through the relationships', () => {
  const enc = new TextEncoder();
  const files = {
    'word/_rels/document.xml.rels': enc.encode('<Relationships><Relationship Id="rId5" Type="http://x/image" Target="media/image1.png"/><Relationship Id="rId7" Type="http://x/chart" Target="charts/chart1.xml"/></Relationships>'),
    'word/media/image1.png': new Uint8Array([137, 80, 78, 71]),
    'word/charts/chart1.xml': enc.encode(CHART),
  };
  assert.equal(parseRels(new TextDecoder().decode(files['word/_rels/document.xml.rels'])).rId7.type, 'chart');
  const figs = readDocxFigures(files, ['rId5', 'rId7', 'rId9']);
  assert.equal(figs[1].kind, 'image');
  assert.match(figs[1].src, /^data:image\/png;base64,/);
  assert.equal(figs[2].kind, 'chart');
  assert.equal(figs[3].kind, 'missing');
  assert.match(figureForReview(figs[2], 2), /Male 64; Female 56/);
});

test('chartAdvice keeps the numbers and refuses an invented one', () => {
  const c = chartFromXml(CHART);
  const ok = chartAdvice({ type: 'bar', title: 'Sex of the infants', caption: 'Figure 2. Sex of the 64 male and 56 female infants.' }, c);
  assert.equal(ok.title, 'Sex of the infants');
  assert.ok(ok.caption.startsWith('Figure 2.'));
  assert.equal(chartAdvice({ caption: 'Figure 2. Of 130 infants.' }, c).caption, '');
  assert.ok(chartAdvice({ caption: 'Figure 2. Infants in 2023.' }, c, 'from January to June 2023').caption);
  assert.equal(chartAdvice({ type: 'pie' }, { ...c, series: [...c.series, c.series[0]] }).type, 'bar');
});
