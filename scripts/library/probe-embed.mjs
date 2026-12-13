// One embedding request, to show whether the key is accepted and, if not, which quota Google names.
// Prints the HTTP status and Google's quota names only, never the key or any text from the library.
const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
if (!KEY) { console.log('probe: no key set'); process.exit(0); }
const body = { requests: [{ model: `models/${MODEL}`, content: { parts: [{ text: 'probe' }] }, outputDimensionality: 768 }] };
const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
const full = await r.text();
if (r.ok) { console.log(`probe: HTTP ${r.status}, the key embeds fine`); process.exit(0); }
const ids = [...full.matchAll(/"(quotaMetric|quotaId|quotaValue|quotaDimensions|reason)":\s*("[^"]*"|\{[^}]*\})/g)].map((m) => `${m[1]}=${m[2]}`);
let status = ''; try { status = JSON.parse(full).error?.status || ''; } catch {}
console.log(`probe: HTTP ${r.status} ${status}`);
for (const i of ids) console.log(`probe: ${i.replace(/key=[^&\s"]+/g, 'key=…')}`);
