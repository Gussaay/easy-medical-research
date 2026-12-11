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
