import test from 'node:test';
import assert from 'node:assert/strict';
import { csvFileName, datasetCsv, jmvSupported, rCodeFor, rName } from './rcode.js';
import { mapZoteroItems, newPapersOnly, stripHtml } from './zotero.js';
import { OKABE_ITO, crc32, jpegPdf, mmToPx, paletteMap, parseColor, setPngDpi, toGrey } from './figureExport.js';
import { DIAGRAM_FIELDS, DIAGRAM_TEMPLATES, abstractTemplate, diagramTemplate, wrapText } from './diagrams.js';

test('R names are quoted only when needed', () => {
  assert.equal(rName('age'), 'age');
  assert.equal(rName('weight kg'), '`weight kg`');
  assert.equal(rName('2nd'), '`2nd`');
});

test('R code follows the test the app chose', () => {
  const welch = rCodeFor({ test: 'compare', ran: "Welch's independent t-test", varA: 'hb', varB: 'arm' });
  assert.match(welch, /t\.test\(hb ~ arm, data = d, var\.equal = FALSE\)/);
  const mw = rCodeFor({ test: 'compare', ran: 'Mann–Whitney U test', varA: 'days', varB: 'arm' });
  assert.match(mw, /wilcox\.test\(days ~ arm/);
  const kw = rCodeFor({ test: 'compare', ran: 'Kruskal–Wallis test', varA: 'days', varB: 'site' });
  assert.match(kw, /kruskal\.test/);
  const logit = rCodeFor({ test: 'logistic', ran: 'Logistic regression', varA: 'died', predictors: ['age', 'muac'], levels: ['no', 'yes'] });
  assert.match(logit, /glm\(outcome ~ age \+ muac, data = d, family = binomial\)/);
  assert.match(logit, /== "yes"/);
  const surv = rCodeFor({ test: 'survival', ran: 'Log-rank test', varA: 'time', varB: 'event', predictors: ['arm'] });
  assert.match(surv, /survdiff\(Surv\(time, event\) ~ arm/);
  const diag = rCodeFor({ test: 'diagnostic', diag: { tp: 40, fp: 5, fn: 10, tn: 45 } });
  assert.match(diag, /tp <- 40; fp <- 5; fn <- 10; tn <- 45/);
  assert.doesNotMatch(diag, /read\.csv/);
});

test('jmv code for the tests jamovi covers', () => {
  assert.ok(jmvSupported('compare'));
  assert.ok(!jmvSupported('survival'));
  const j = rCodeFor({ test: 'categorical', ran: 'Chi-square test of independence', varA: 'sex', varB: 'stunted' }, 'jmv');
  assert.match(j, /library\(jmv\)/);
  assert.match(j, /contTables\(data = d, rows = "sex", cols = "stunted"/);
});

test('the dataset CSV quotes what it must', () => {
  const csv = datasetCsv({ fields: [{ name: 'name' }, { name: 'note' }], records: [{ values: { name: 'A', note: 'x, "y"' } }] });
  assert.equal(csv, 'name,note\nA,"x, ""y"""');
  assert.equal(csvFileName({ name: 'Zinc study 2026!' }), 'Zinc-study-2026.csv');
});

test('Zotero items map to papers with tags, notes and collections', () => {
  const raw = [
    { data: { key: 'AAA', itemType: 'journalArticle', title: 'Zinc in <i>diarrhoea</i>', creators: [{ creatorType: 'author', firstName: 'Ana', lastName: 'Ali' }, { creatorType: 'author', name: 'WHO' }], date: 'March 2019', publicationTitle: 'Lancet', DOI: 'https://doi.org/10.1/x', extra: 'PMID: 12345', tags: [{ tag: 'zinc' }], collections: ['C1'] } },
    { data: { key: 'N1', itemType: 'note', parentItem: 'AAA', note: '<p>Good <b>trial</b></p>' } },
    { data: { key: 'AT', itemType: 'attachment', parentItem: 'AAA' } },
  ];
  const [paper, ...rest] = mapZoteroItems(raw, { C1: 'Diarrhoea review' });
  assert.equal(rest.length, 0);
  assert.equal(paper.title, 'Zinc in diarrhoea');
  assert.deepEqual(paper.authors, [{ family: 'Ali', given: 'Ana' }, { family: 'WHO', given: '' }]);
  assert.equal(paper.year, '2019');
  assert.equal(paper.doi, '10.1/x');
  assert.equal(paper.pmid, '12345');
  assert.equal(paper.notes, 'Good trial');
  assert.deepEqual(paper.tags, ['zinc', 'Diarrhoea review']);
  assert.equal(newPapersOnly([paper], [{ doi: '10.1/X' }]).length, 0);
  assert.equal(newPapersOnly([paper], []).length, 1);
  assert.equal(stripHtml('a&amp;b<br>c'), 'a&b\nc');
});

test('colours: parsing, greys and the colour-blind-safe palette', () => {
  assert.deepEqual(parseColor('rgb(15, 110, 106)'), [15, 110, 106, 1]);
  assert.deepEqual(parseColor('#fff'), [255, 255, 255, 1]);
  assert.equal(parseColor('none'), null);
  assert.equal(toGrey([255, 255, 255]), '#ffffff');
  const map = paletteMap(['rgb(15, 110, 106)', 'rgb(0, 0, 0)', 'rgb(200, 40, 40)', 'rgb(15, 110, 106)']);
  assert.equal(map.get('rgb(15, 110, 106)'), OKABE_ITO[0]);
  assert.equal(map.get('rgb(200, 40, 40)'), OKABE_ITO[1]);
  assert.equal(map.get('rgb(0, 0, 0)'), '#000000');
  assert.equal(mmToPx(85, 300), 1004);
});

test('PNG gets its dpi written in a valid pHYs chunk', () => {
  // A 1x1 PNG.
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const out = setPngDpi(png, 300);
  const text = Buffer.from(out).toString('latin1');
  assert.equal(text.indexOf('pHYs'), 37);
  const view = new DataView(out.buffer);
  assert.equal(view.getUint32(41), 11811); // 300 dpi in pixels per metre
  assert.equal(view.getUint32(50), crc32(out.subarray(37, 50)));
  assert.equal(out.length, png.length + 21);
  assert.equal(setPngDpi(out, 600).length, out.length); // replaces, never doubles
});

test('the PDF is well formed and sized in millimetres', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const pdf = Buffer.from(jpegPdf(jpeg, 100, 50, 85, 42.5)).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.match(pdf, /MediaBox \[0 0 240\.94 120\.47\]/);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.slice(xref).startsWith('xref'));
  const offsets = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  offsets.forEach((o, i) => assert.ok(pdf.slice(o).startsWith(`${i + 1} 0 obj`)));
});

test('templates draw every diagram with the numbers given', () => {
  for (const t of DIAGRAM_TEMPLATES) {
    const d = diagramTemplate(t.id, {});
    assert.ok(d.items.length > 3, t.id);
    assert.ok(DIAGRAM_FIELDS[t.id].every((f) => f.length === 4), t.id);
  }
  const c = diagramTemplate('consort', { assessed: 200, randomised: 150, allocA: 75 });
  const text = c.items.map((i) => i.text || '').join('\n');
  assert.match(text, /Assessed for eligibility\n\(n = 200\)/);
  assert.match(text, /Excluded \(n = 50\)/);
  assert.match(text, /Allocated to Intervention \(n = 75\)/);
  assert.match(text, /Allocated to Control \(n = …\)/);
  const ids = c.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  const a = abstractTemplate('three', { result: 'OR 2.1' });
  assert.ok(a.items.some((i) => i.text === 'OR 2.1'));
  assert.ok(a.items.some((i) => i.type === 'icon'));
});

test('text wraps to the box', () => {
  assert.deepEqual(wrapText('one two three four', 60, 20), ['one', 'two', 'three', 'four']);
  assert.deepEqual(wrapText('a b\nc', 400, 20), ['a b', 'c']);
});

test('a PDF of several pages points at every object correctly', async () => {
  const { jpegPagesPdf } = await import('./figureExport.js');
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const pdf = Buffer.from(jpegPagesPdf([{ jpeg, width: 10, height: 14 }, { jpeg, width: 10, height: 14 }, { jpeg, width: 10, height: 14 }], 210, 297)).toString('latin1');
  assert.match(pdf, /\/Count 3/);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  const offsets = pdf.slice(xref).match(/(\d{10}) 00000 n/g).map((x) => Number(x.slice(0, 10)));
  assert.equal(offsets.length, 11);
  offsets.forEach((o, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, o), `object ${i + 1}`));
});
