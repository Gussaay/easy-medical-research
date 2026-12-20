// Is the app's free embedding key rate-limited, out of quota, or invalid?
import { token } from './gcp.mjs';

const key = process.env.FREE_GEMINI || '';
console.log(`key present: ${Boolean(key)}, length ${key.length}`);
const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
  body: JSON.stringify({ model: 'models/gemini-embedding-001', content: { parts: [{ text: 'test' }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
});
const body = await r.text();
console.log(`embed: ${r.status} ${body.slice(0, 400)}`);
if (r.ok) {
  const j = JSON.parse(body);
  console.log(`values: ${(j.embedding?.values || []).length}`);
}
