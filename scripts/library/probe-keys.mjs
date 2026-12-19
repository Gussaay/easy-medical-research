// Which of the free keys can still answer, and why the rest cannot.
//
// Google applies these limits per project, not per API key, and the daily ones
// reset at midnight Pacific (ai.google.dev/gemini-api/docs/rate-limits, read
// 19 Dec 2026). Five keys in five projects therefore give five days' worth at
// once, and five keys in one project give one key's day. This prints, for each
// key in turn, the HTTP status and the quota names Google sends back, so the
// difference shows up in the plan job's log instead of being guessed from the
// way the keys were made.
//
// It sends one request with the single word "probe" and never prints a key or
// any text from the library, and it never fails the run.
const KEYS = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '')
  .split(',').map((k) => k.trim()).filter(Boolean);
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
const DIMS = Number(process.env.EMBED_DIMS || 768);
const BASE = String(process.env.EMBED_URL || 'https://generativelanguage.googleapis.com/v1beta/models').replace(/\/$/, '');

if (!KEYS.length) { console.log('probe-keys: no key set'); process.exit(0); }

const body = JSON.stringify({ requests: [{ model: `models/${MODEL}`, content: { parts: [{ text: 'probe' }] }, outputDimensionality: DIMS }] });
const quota = (full, name) => (full.match(new RegExp(`"${name}":\\s*"([^"]+)"`)) || [])[1] || '';

let answered = 0;
let perDay = 0;
let other = 0;
for (const [i, key] of KEYS.entries()) {
  const n = i + 1;
  let r;
  let full = '';
  try {
    r = await fetch(`${BASE}/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body });
    full = await r.text();
  } catch (e) {
    console.log(`key ${n}: could not reach Google (${String(e.message).slice(0, 120)})`);
    other += 1;
    continue;
  }
  if (r.ok) { console.log(`key ${n}: HTTP ${r.status}, embeds fine`); answered += 1; continue; }
  const day = /per\s*day|PerDay|daily/i.test(full);
  if (day) perDay += 1; else other += 1;
  const qid = quota(full, 'quotaId');
  const qv = quota(full, 'quotaValue');
  console.log(`key ${n}: HTTP ${r.status}${day ? ' per-day quota' : ''}${qid ? ` ${qid}` : ''}${qv ? ` value=${qv}` : ''}`);
}

console.log(`probe-keys: ${answered} of ${KEYS.length} answered, ${perDay} refused by a per-day quota, ${other} refused another way`);
if (answered > 0 && perDay > 0) {
  console.log('probe-keys: some keys answer while others are spent for the day, so they are in different projects and their daily quotas add up');
} else if (answered === 0 && perDay === KEYS.length) {
  console.log("probe-keys: every key is refused by a per-day quota, so the keys share one project-level daily quota and five keys buy one key's day");
} else if (answered === KEYS.length) {
  console.log('probe-keys: every key answers, so nothing separates them yet; the difference only shows once a project is spent');
}
