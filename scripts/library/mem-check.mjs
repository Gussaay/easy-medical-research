// How much memory the function needs with the in-memory index: model + index + one search.
// Reads nothing from Firestore.
import { embedQueryGemma } from '../../agent-functions/core/queryembed.js';
import { localIndex, topK } from '../../agent-functions/core/localindex.js';
const mb = () => { const m = process.memoryUsage(); return { rssMB: Math.round(m.rss / 1e6), heapMB: Math.round(m.heapUsed / 1e6), extMB: Math.round(m.external / 1e6), abMB: Math.round(m.arrayBuffers / 1e6) }; };
console.log('MEM start', JSON.stringify(mb()));
let t = Date.now();
const v = await embedQueryGemma('zinc for acute diarrhoea in children under five');
console.log('MEM after model', JSON.stringify(mb()), `${Date.now() - t} ms`);
t = Date.now();
const idx = localIndex();
console.log('MEM after index', JSON.stringify(mb()), `${Date.now() - t} ms`, idx && idx.rows.length);
t = Date.now();
const top = topK(Float32Array.from(v), idx.vecs, idx.scale, 30, (i) => idx.rows[i].servable !== false);
console.log('MEM after search', JSON.stringify(mb()), `${Date.now() - t} ms`);
console.log('TOP', JSON.stringify(top.slice(0, 5).map((x) => ({ id: idx.rows[x.i].id, sim: +x.similarity.toFixed(3) }))));
// What the live function also holds: the paper list and the keyword index.
const { readFileSync, existsSync } = await import('node:fs');
const { gunzipSync } = await import('node:zlib');
const { deserialize } = await import('../../agent-functions/core/bm25.js');
const d = new URL('../../agent-functions/data/', import.meta.url);
if (existsSync(new URL('papers.json', d))) {
  const papers = JSON.parse(readFileSync(new URL('papers.json', d), 'utf8'));
  const bm = deserialize(JSON.parse(gunzipSync(readFileSync(new URL('bm25.json.gz', d))).toString('utf8')));
  console.log('MEM after papers + bm25', JSON.stringify(mb()), papers.papers.length, bm.ids.length);
}
await embedQueryGemma('ما جرعة الزنك للإسهال عند الأطفال؟');
console.log('MEM after second question', JSON.stringify(mb()));
