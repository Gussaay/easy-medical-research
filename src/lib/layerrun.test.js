import test from 'node:test';
import assert from 'node:assert/strict';
import { readLayers } from './layerrun.js';

const paras = Array.from({ length: 14 }, (_, i) => ({ section: 'Discussion', text: `It is worth noting that group ${i} was large in this area.` }));

test('the layers are read group by group, and only what they suggest is kept', async () => {
  const seen = [];
  const call = async (task, prompt) => JSON.stringify({ items: [...prompt.matchAll(/^(\d+)\. It is worth noting that (.*)$/gm)].map((m) => ({ n: Number(m[1]), edit: m[2][0].toUpperCase() + m[2].slice(1), why: 'filler' })) });
  const r = await readLayers(paras, { call, onPart: (p) => seen.push(p.done) });
  assert.deepEqual(seen, [12, 14]);
  assert.equal(r.sentences.length, 14);
  assert.ok(r.sentences.every((s) => s.fixes.every((f) => f.layer === 'b')));
});

test('without an own key the study-design layer waits and says why', async () => {
  const call = async (task) => { if (task === 'designJudgement') { const e = new Error('x'); e.reason = 'own-key-needed'; throw e; } return '{"items":[]}'; };
  const r = await readLayers([{ section: 'Discussion', text: 'This proves that feeding caused the change.' }], { call });
  assert.equal(r.why, 'own-key-needed');
  assert.match(r.words[0], /your own AI key/);
  assert.equal(r.waiting.c, 1);
});

test('stopping keeps what was read', async () => {
  let n = 0;
  const r = await readLayers(paras, { call: async () => '{"items":[]}', stop: () => { n += 1; return n > 1; } });
  assert.equal(r.done, 12);
});
