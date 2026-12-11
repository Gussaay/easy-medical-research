import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inferField, summarize, toCsv, toSpssSyntax, validateRecord } from './datacollection.js';
import { parseSav } from './spss.js';

test('validation catches required, range and choice errors', () => {
  const fields = [
    { name: 'age', label: 'Age', type: 'number', required: true, min: 0, max: 18 },
    { name: 'sex', label: 'Sex', type: 'choice', options: ['M', 'F'] },
  ];
  assert.equal(validateRecord(fields, { age: 5, sex: 'M' }).length, 0);
  assert.equal(validateRecord(fields, { age: '', sex: 'X' }).length, 2);
  assert.equal(validateRecord(fields, { age: 40, sex: 'F' }).length, 1);
});

test('type inference and summaries', () => {
  assert.equal(inferField('weight', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).type, 'number');
  assert.equal(inferField('sex', Array(20).fill('M')).type, 'choice');
  const fields = [{ name: 'w', label: 'Weight', type: 'number' }, { name: 's', label: 'Sex', type: 'choice' }];
  const records = [
    { values: { w: 10, s: 'M' } }, { values: { w: 12, s: 'F' } }, { values: { w: 14, s: 'M' } },
  ];
  const [w, s] = summarize(fields, records);
  assert.equal(w.mean, 12);
  assert.equal(w.median, 12);
  assert.equal(s.frequencies[0].value, 'M');
  assert.match(toCsv(fields, records), /w,s\n10,M/);
  assert.match(toSpssSyntax('study', fields), /GET DATA/);
});

/** Build a tiny compressed .sav in memory and parse it back. */
function buildSav() {
  const chunks = [];
  const push = (buf) => chunks.push(new Uint8Array(buf));
  const i32 = (v) => { const b = new ArrayBuffer(4); new DataView(b).setInt32(0, v, true); return b; };
  const f64 = (v) => { const b = new ArrayBuffer(8); new DataView(b).setFloat64(0, v, true); return b; };
  const text = (s, len) => { const b = new Uint8Array(len).fill(0x20); b.set(new TextEncoder().encode(s).slice(0, len)); return b.buffer; };

  // Header 176 bytes: $FL2, product, layout=2, case size=2, compression=1,
  // weight=-1, n_cases=2, bias=100
  const header = new Uint8Array(176).fill(0x20);
  const hv = new DataView(header.buffer);
  header.set(new TextEncoder().encode('$FL2'), 0);
  hv.setInt32(64, 2, true);
  hv.setInt32(68, 2, true);
  hv.setInt32(72, 1, true);
  hv.setInt32(76, -1, true);
  hv.setInt32(80, 2, true);
  hv.setFloat64(84, 100, true);
  push(header.buffer);

  const variable = (name, type, label) => {
    push(i32(2)); push(i32(type)); push(i32(label ? 1 : 0)); push(i32(0));
    push(i32(5 << 16)); push(i32(5 << 16)); push(text(name, 8));
    if (label) {
      push(i32(label.length));
      push(text(label, Math.ceil(label.length / 4) * 4));
    }
  };
  variable('age', 0, 'Age in months');
  variable('sex', 0, 'Sex');

  // Value labels for sex: 1=Male, 2=Female
  push(i32(3)); push(i32(2));
  for (const [value, label] of [[1, 'Male'], [2, 'Female']]) {
    push(f64(value));
    const block = new Uint8Array(8).fill(0x20);
    block[0] = label.length;
    block.set(new TextEncoder().encode(label), 1);
    push(block.buffer);
  }
  push(i32(4)); push(i32(1)); push(i32(2)); // applies to variable #2

  push(i32(999)); push(i32(0));

  // Compressed data: case1 age=24 (code 124), sex=1 (101);
  // case2 age=36.5 raw (253 + f64), sex=2 (102); then 252 end.
  const control = new Uint8Array([124, 101, 253, 102, 252, 0, 0, 0]);
  push(control.buffer);
  push(f64(36.5));

  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out.buffer;
}

test('SPSS .sav parser reads variables, value labels and compressed data', () => {
  const { variables, rows } = parseSav(buildSav());
  assert.equal(variables.length, 2);
  assert.equal(variables[0].label, 'Age in months');
  assert.deepEqual(variables[1].valueLabels, [
    { value: 1, label: 'Male' },
    { value: 2, label: 'Female' },
  ]);
  assert.deepEqual(rows, [
    { age: 24, sex: 1 },
    { age: 36.5, sex: 2 },
  ]);
});

test('Messy or flat saved rows still summarise, export and de-identify', async () => {
  const { normalizeDataset, summarize: sum, toCsv: csv } = await import('./datacollection.js');
  const { deidentify, findIdentifiers, kAnonymity } = await import('./round2.js');
  const messy = {
    id: 'd1',
    name: 'Imported',
    fields: [{ name: 'study_id', type: 'text' }, null, { name: 'weight', type: 'number' }, { label: 'no name' }, { name: 'phone', type: 'text' }],
    records: [
      { study_id: 'S0001', weight: 4.2, phone: '+249 912 345 678' },
      undefined,
      null,
      'stray',
      { id: 'x', values: { study_id: 'S0002', weight: '3.9' } },
      { values: null, study_id: 'S0003' },
    ],
  };
  const clean = normalizeDataset(messy);
  assert.equal(clean.fields.length, 3);
  assert.equal(clean.records.length, 3);
  assert.ok(clean.records.every((r) => r.id && r.values && typeof r.values === 'object'));
  const summary = sum(clean.fields, clean.records);
  assert.equal(summary.find((s) => s.field.name === 'weight').n, 2);
  assert.ok(csv(clean.fields, clean.records).startsWith('study_id,weight,phone'));
  // Raw flat rows work too, without normalising first.
  assert.equal(sum(clean.fields, messy.records.filter((r) => r && typeof r === 'object')).length, 3);
  assert.ok(findIdentifiers(clean).some((f) => f.field === 'phone'));
  const deid = deidentify(clean, { dropFields: ['phone'] });
  assert.deepEqual(deid.fields.map((f) => f.name), ['study_id', 'weight']);
  assert.equal(deid.records[1].values.study_id, 'S0002');
  assert.equal(kAnonymity(deid, ['weight']).groups, 3);
  // De-identifying the de-identified copy again keeps one study_id column.
  const again = deidentify(normalizeDataset(deid));
  assert.equal(again.fields.filter((f) => f.name === 'study_id').length, 1);
  assert.equal(sum(again.fields, again.records).length, 2);
});

test('An empty or missing dataset is safe', async () => {
  const { normalizeDataset } = await import('./datacollection.js');
  assert.equal(normalizeDataset(null), null);
  assert.deepEqual(normalizeDataset({ id: 'e' }).records, []);
});

test('answers saved under the original headings or labels still reach their variables', async () => {
  const { normalizeDataset } = await import('./datacollection.js');
  const fields = [{ name: 'age_start', label: 'Age at start', type: 'number' }, { name: 'sex', label: 'Sex', type: 'choice' }, { name: 'wfaz_15jan', label: 'WFA z', type: 'number' }];
  const byHeading = normalizeDataset({ fields, records: [{ 'Age_Start': 3, Sex: 'Male', 'WFAz_15jan': -2.1 }, { 'Age_Start': 5, Sex: 'Female', 'WFAz_15jan': -1 }] });
  assert.deepEqual(byHeading.records.map((r) => [r.values.age_start, r.values.sex, r.values.wfaz_15jan]), [[3, 'Male', -2.1], [5, 'Female', -1]]);
  const byLabel = normalizeDataset({ fields, records: [{ values: { 'Age at start': 2, Sex: 'Male', 'WFA z': 0 } }] });
  assert.equal(byLabel.records[0].values.age_start, 2);
  const byOrder = normalizeDataset({ fields, records: [{ values: { A: 1, B: 'x', C: 2 } }] });
  assert.deepEqual([byOrder.records[0].values.age_start, byOrder.records[0].values.sex], [1, 'x']);
  const fine = normalizeDataset({ fields, records: [{ values: { age_start: 4, sex: 'M', wfaz_15jan: 1 } }] });
  assert.equal(fine.records[0].values.age_start, 4);
});
