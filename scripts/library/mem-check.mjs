// Does memory stay flat over many searches? Model + index + papers + keyword index, then
// 200 searches (10 questions, each 20 times, English and Arabic). Reads nothing from Firestore.
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { embedQueryGemma } from '../../agent-functions/core/queryembed.js';
import { localIndex, topK } from '../../agent-functions/core/localindex.js';
import { deserialize, search } from '../../agent-functions/core/bm25.js';
const mb = () => Math.round(process.memoryUsage().rss / 1e6);
const peak = { rss: 0 };
const tick = () => { peak.rss = Math.max(peak.rss, mb()); };
console.log(`MEM start ${mb()} MB`);
const d = new URL('../../agent-functions/data/', import.meta.url);
const papers = JSON.parse(readFileSync(new URL('papers.json', d), 'utf8'));
const bm = deserialize(JSON.parse(gunzipSync(readFileSync(new URL('bm25.json.gz', d))).toString('utf8')));
console.log(`MEM papers + keyword index ${mb()} MB (${papers.papers.length} papers)`);
let t = Date.now();
const idx = localIndex();
console.log(`MEM + vector index ${mb()} MB, loaded in ${Date.now() - t} ms, text in memory: ${idx.manifest.text !== false}`);
const Q = ['zinc for acute diarrhoea in children under five', 'fast breathing cut-off for pneumonia in a 2 month old', 'amoxicillin dose for pneumonia in children', 'severe acute malnutrition weight for height z-score', 'ready-to-use therapeutic food outcomes',
  'ما جرعة الزنك للإسهال عند الأطفال؟', 'علامات الالتهاب الرئوي الشديد عند الرضع', 'علاج سوء التغذية الحاد الوخيم', 'متى نحيل الطفل المصاب بالإسهال إلى المستشفى', 'فيتامين أ للأطفال المصابين بالحصبة'];
const N = Number(process.env.N || 200);
const series = [];
const parts = () => { const m = process.memoryUsage(); return { rss: mb(), heap: Math.round(m.heapUsed / 1e6), ext: Math.round((m.external + m.arrayBuffers) / 1e6) }; };
t = Date.now();
for (let n = 1; n <= N; n += 1) {
  const q = Q[n % Q.length];
  const v = await embedQueryGemma(q);
  const top = topK(Float32Array.from(v), idx.vecs, idx.scale, 30, (i) => idx.rows[i].servable !== false);
  search(bm, q.toLowerCase().split(/\s+/), 30);
  const texts = top.map(({ i }) => idx.rows[i].text || '').join('').length;
  tick();
  if (n === 1 || n % (N / 10) === 0) {
    if (global.gc) global.gc();
    const p = parts();
    series.push([n, p.rss, p.heap, p.ext]);
  }
  if (n === 1) console.log(`TOP ${idx.rows[top[0].i].id} ${top[0].similarity.toFixed(3)} (text chars ${texts})`);
}
console.log(`SERIES [n, rss, jsHeapAfterGC, buffers] ${JSON.stringify(series)}`);
console.log(`PEAK ${peak.rss} MB over ${N} searches, ${Math.round((Date.now() - t) / N)} ms a search`);
