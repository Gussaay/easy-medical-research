// Acceptance test for writing help (owner's spec, 21 Dec 2026).
//   node scripts/writing/acceptance.mjs thesis.docx|thesis.pdf [review-suggestions.json]
// Runs the three layers on the thesis text and prints the count per layer.
// Layer b runs only when LOCAL_MODEL_URL is set (an OpenAI-compatible endpoint,
// such as the Cloud Run L4 service in local-model/). Layer c runs only when
// STRONG_MODEL_PAID=1 and GEMINI_PAID_KEY are set: a free-tier key is never used.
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

const local = process.env.LOCAL_MODEL_URL ? async (prompt) => {
  const r = await fetch(`${process.env.LOCAL_MODEL_URL}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.LOCAL_MODEL_TOKEN ? { authorization: `Bearer ${process.env.LOCAL_MODEL_TOKEN}` } : {}) },
    body: JSON.stringify({ model: process.env.LOCAL_MODEL || 'gemma3:12b', temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
  });
  return (await r.json()).choices?.[0]?.message?.content || '';
} : null;
const strong = process.env.STRONG_MODEL_PAID === '1' && process.env.GEMINI_PAID_KEY ? {
  paid: true,
  ask: async (prompt) => {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.STRONG_MODEL || 'gemini-2.5-pro'}:generateContent?key=${process.env.GEMINI_PAID_KEY}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
    });
    return (await r.json()).candidates?.[0]?.content?.parts?.[0]?.text || '';
  },
} : null;

const out = await runLayers(paragraphs, { local, strong, paper: { title: paragraphs[0]?.text || '' } });
const report = { sentences: out.counts.sentences, suggestions: out.counts.suggestions, waiting: out.counts.waiting, models: { b: Boolean(local), c: Boolean(strong) } };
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
