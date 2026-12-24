// Acceptance test for writing help (owner's spec, 21 Dec 2026).
//   node scripts/writing/acceptance.mjs thesis.docx|thesis.pdf [review-suggestions.json]
// Runs the three layers on the thesis text and prints the count per layer.
// Layers b and c run through the aiWrite gateway's rules with the keys given:
// GEMINI_API_KEY (free), GEMINI_PAID_KEY and ANTHROPIC_API_KEY (paid).
// With a review-suggestions file (a JSON list of the full review's suggestions),
// it also splits those suggestions by layer.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { readParagraphs } from '../../src/lib/thesisRead.js';
import { runLayers, layerOfSuggestion } from '../../src/lib/writingLayers.js';

const [docxPath, reviewPath] = process.argv.slice(2);
if (!docxPath) { console.error('usage: acceptance.mjs thesis.docx [review-suggestions.json]'); process.exit(2); }
let section = '';
const paragraphs = [];
const HEAD = /^(chapter\s*\(?\d\)?\s*|\d(\.\d)*\.?\s+)?(introduction|problem statement|justifications?|background.*|previous related studies|objectives?|material(s)? and methods|methods?|methodology|results?|discussion.*|recommendations?|conclusions?|limitations?|abstract|acknowledge?ment|literature review.*|objectives and methodology)\s*:?$/i;
if (/\.pdf$/i.test(docxPath)) {
  // A PDF: text by pdftotext (poppler), paragraphs by blank lines, the contents pages skipped,
  // and everything from the reference list on left out.
  const pages = execFileSync('pdftotext', [docxPath, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\f');
  let stop = false;
  for (const pg of pages.slice(3)) {
    for (const block of pg.split(/\n\s*\n/)) {
      const b = block.split('\n').map((x) => x.trim()).filter(Boolean).join(' ');
      if (!b || stop) continue;
      if (/^\d+\s*\|\s*P\s*a\s*g\s*e$|^\d+\.?$/.test(b)) continue;
      if (/^(references|annex(es)?)\b/i.test(b)) { stop = true; continue; }
      const h = b.split(/\s+/).length < 12 && b.match(HEAD);
      if (h) { section = h[3]; continue; }
      if (/[\u0600-\u06FF]/.test(b) || b.split(/\s+/).length < 6) continue;
      if ((b.match(/\d/g) || []).length > b.length * 0.25) continue; // table rows
      paragraphs.push({ section, text: b });
    }
  }
} else {
  const xml = strFromU8(unzipSync(readFileSync(docxPath))['word/document.xml']);
  for (const p of readParagraphs(xml)) {
    if (p.kind !== 'p' || !p.text) continue;
    const heading = /^heading|^title/i.test(p.pStyle || '') || p.outlineLvl !== null;
    if (heading) { section = p.text.replace(/^[\d.\s]+/, '').replace(/^chapter\s+\w+\s*[:.-]?\s*/i, '').trim(); continue; }
    if (/[\u0600-\u06FF]/.test(p.text)) continue; // the Arabic abstract stays out of English tools
    paragraphs.push({ section, text: p.text });
  }
}

// Layers b and c through the same gateway as the app's aiWrite (functions/gateway.js),
// with the keys this run is given; with none, only layer (a) runs.
const { runThrough } = await import('../../functions/gateway.js');
const { writingRoute, TIER_MODELS } = await import('../../functions/writingRoutes.js');
const KEYS = [
  ...(process.env.GEMINI_API_KEY ? [{ id: 'gemini-free', provider: 'gemini', cls: 'free' }] : []),
  ...(process.env.GEMINI_PAID_KEY ? [{ id: 'gemini-paid', provider: 'gemini', cls: 'paid' }] : []),
  ...(process.env.ANTHROPIC_API_KEY ? [{ id: 'claude', provider: 'claude', cls: 'paid' }] : []),
];
const ask = async (key, model, prompt) => {
  if (key.provider === 'claude') {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: 4000, messages: [{ role: 'user', content: prompt }] }) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(`claude ${r.status}`), { status: r.status });
    return { text: (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('') };
  }
  const gm = model.startsWith('gemini') ? model : TIER_MODELS.small.model;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key.cls === 'free' ? process.env.GEMINI_API_KEY : process.env.GEMINI_PAID_KEY }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(`gemini ${r.status}`), { status: r.status });
  return { text: j.candidates?.[0]?.content?.parts?.[0]?.text || '' };
};
const box = { state: {} };
const call = KEYS.length ? async (taskId, prompt) => {
  const route = writingRoute(taskId);
  const out = await runThrough({ task: route, keys: KEYS, box, call: (key) => ask(key, route.model, prompt) });
  return out.text;
} : null;

const out = await runLayers(paragraphs, { call, paper: { title: paragraphs[0]?.text || '' } });
const report = { sentences: out.counts.sentences, suggestions: out.counts.suggestions, waiting: out.counts.waiting, keys: KEYS.map((k) => k.id) };
if (reviewPath) {
  const items = JSON.parse(readFileSync(reviewPath, 'utf8'));
  const list = Array.isArray(items) ? items : (items.units || []).flatMap((u) => u.items || []);
  const by = { a: 0, b: 0, c: 0 };
  for (const it of list) by[layerOfSuggestion(it)] += 1;
  report.reviewSuggestions = { total: list.length, ...by };
}
console.log(JSON.stringify(report, null, 2));
for (const s of out.sentences.filter((r) => r.fixes.length || r.open)) {
  console.log(`\n#${s.n} [${s.section}] ${s.text}`);
  for (const f of s.fixes) console.log(`  (${f.layer}) ${f.from} -> ${f.to || '—'}  · ${f.why}`);
  if (s.open) console.log(`  waiting for layer ${s.open}: ${[...s.style, ...s.design].join(', ')}`);
}
