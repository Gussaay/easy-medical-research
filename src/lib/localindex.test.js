import test from 'node:test';
import assert from 'node:assert/strict';
import { topK, DIMS, servesMode } from '../../agent-functions/core/localindex.js';

const unit = (seed) => { const v = new Float32Array(DIMS); let n = 0; for (let j = 0; j < DIMS; j += 1) { v[j] = Math.sin(seed * 13.1 + j * 0.37); n += v[j] * v[j]; } n = Math.sqrt(n); return v.map((x) => x / n); };
const quant = (vs) => { const q = new Int8Array(vs.length * DIMS); const s = new Float32Array(vs.length); vs.forEach((v, i) => { const m = Math.max(...v.map(Math.abs)); s[i] = m / 127; v.forEach((x, j) => { q[i * DIMS + j] = Math.round(x / s[i]); }); }); return { q, s }; };

test('topK finds the exact nearest rows, best first, within int8 error', () => {
  const vs = Array.from({ length: 300 }, (_, i) => unit(i));
  const { q, s } = quant(vs);
  const query = unit(42);
  const exact = vs.map((v, i) => [i, v.reduce((a, x, j) => a + x * query[j], 0)]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const got = topK(query, q, s, 5);
  assert.equal(got[0].i, 42);
  assert.deepEqual(got.map((g) => g.i), exact.map((e) => e[0]));
  for (let t = 0; t < 5; t += 1) assert.ok(Math.abs(got[t].similarity - exact[t][1]) < 0.005);
  for (let t = 1; t < got.length; t += 1) assert.ok(got[t - 1].similarity >= got[t].similarity);
});

test('topK honours the keep filter (servable, topic)', () => {
  const vs = Array.from({ length: 50 }, (_, i) => unit(i));
  const { q, s } = quant(vs);
  const got = topK(unit(7), q, s, 3, (i) => i !== 7 && i % 2 === 1);
  assert.ok(got.every((g) => g.i !== 7 && g.i % 2 === 1));
  assert.equal(got.length, 3);
});

test('the index serves only the library it was built for', () => {
  const idx = { manifest: { collection: 'passages', field: 'embeddingGemma', model: 'embeddinggemma-300m' } };
  assert.equal(servesMode(idx, { collection: 'passages', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' }), true);
  assert.equal(servesMode(idx, { collection: 'passages-v2', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' }), false);
  assert.equal(servesMode(null, { collection: 'passages' }), false);
});
