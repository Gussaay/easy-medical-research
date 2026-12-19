// The deployed measurement: ask Firestore findNearest, not the local files.
// Embeds each question locally with bge-base (the same model the index was built
// with), sends it as a vector value with the collection filter the app uses, and
// reads back the pages the index actually returns.
import fs from 'node:fs';
import crypto from 'node:crypto';

// The service-account file is never committed and its path is never written
// here: point FIREBASE_SA_PATH (or GOOGLE_APPLICATION_CREDENTIALS) at it.
const SA_PATH = process.env.FIREBASE_SA_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!SA_PATH) {
  console.error('Set FIREBASE_SA_PATH (or GOOGLE_APPLICATION_CREDENTIALS) to the service-account JSON file.');
  process.exit(1);
}
const sa = JSON.parse(fs.readFileSync(SA_PATH,'utf8'));
const BASE = `projects/${sa.project_id}/databases/(default)/documents`;
const b64 = (o) => Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now()/1000);
const claim = { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: sa.token_uri, iat: now, exp: now+3600 };
const u = `${b64({alg:'RS256',typ:'JWT'})}.${b64(claim)}`;
const sig = crypto.createSign('RSA-SHA256').update(u).sign(sa.private_key).toString('base64url');
const r = await fetch(sa.token_uri,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${u}.${sig}`})});
const { access_token } = await r.json();
const H = { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' };

const { pipeline } = await import('@huggingface/transformers');
const pipe = await pipeline('feature-extraction', 'Xenova/bge-base-en-v1.5', { dtype: 'q8' });

const questions = JSON.parse(fs.readFileSync(process.argv[2] || './questions100.json','utf8'));
const inRange = (page, exp) => { const p=parseInt(String(page).replace(/[^0-9].*$/,''),10); if(!Number.isFinite(p)) return false; const parts=String(exp).split('-').map(s=>parseInt(s,10)); if(parts.length===2&&Number.isFinite(parts[0])&&Number.isFinite(parts[1])) return p>=parts[0]&&p<=parts[1]; return String(page)===String(exp); };
// The chapter ranges come from the book's own metadata file, which is data and
// stays outside this repository. Point EVAL_BOOK_JSON at it; without it the
// chapter columns are null rather than guessed.
const BOOK_JSON = process.env.EVAL_BOOK_JSON || '';
const chapters = BOOK_JSON && fs.existsSync(BOOK_JSON)
  ? (JSON.parse(fs.readFileSync(BOOK_JSON,'utf8')).meta?.chapters || [])
  : [];
if (!chapters.length) console.warn('EVAL_BOOK_JSON not set: chapter columns will be null');
function chapterOf(label) {
  const n = parseInt(String(label).replace(/[^0-9].*$/, ''), 10);
  if (!Number.isFinite(n)) return null;
  for (const c of chapters) if (n >= c.from && n <= c.to) return c.title;
  return null;
}

const results = [];
for (const q of questions) {
  const out = await pipe([q.question], { pooling: 'mean', normalize: true });
  const values = Array.from(out.data).map((v) => ({ doubleValue: v }));
  const body = { structuredQuery: {
    from: [{ collectionId: 'chunks', allDescendants: true }],
    where: { fieldFilter: { field: { fieldPath: 'collection' }, op: 'EQUAL', value: { stringValue: 'books' } } },
    findNearest: { vectorField: { fieldPath: 'embedding' },
      queryVector: { mapValue: { fields: { __type__: { stringValue: '__vector__' }, value: { arrayValue: { values } } } } },
      distanceMeasure: 'COSINE', limit: 10 },
  } };
  const res = await fetch(`https://firestore.googleapis.com/v1/${BASE}:runQuery`, { method:'POST', headers: H, body: JSON.stringify(body) });
  const rows = await res.json();
  if (!res.ok) { console.log(`${q.id}: query failed ${res.status} ${JSON.stringify(rows).slice(0,200)}`); results.push({ ...q, hits: [] }); continue; }
  const hits = rows.filter((x) => x.document).map((x) => ({
    id: x.document.name.split('/').pop(),
    page: x.document.fields?.page?.stringValue ?? '',
    section: x.document.fields?.section?.stringValue ?? null,
    distance: x.document.fields?.distance?.doubleValue,
  }));
  const hit5 = hits.slice(0,5).some((h) => inRange(h.page, q.expectedPage));
  const hit10 = hits.some((h) => inRange(h.page, q.expectedPage));
  const near = (k) => hits.slice(0,k).some((h) => { const p=parseInt(String(h.page).replace(/[^0-9].*$/,''),10); const parts=String(q.expectedPage).split('-').map(s=>parseInt(s,10)); const lo=parts[0], hi=parts[parts.length-1]; return Number.isFinite(p)&&p>=lo-2&&p<=hi+2; });
  const same = (k) => hits.slice(0,k).some((h) => chapterOf(h.page) === q.chapter);
  results.push({ ...q, hits, hit5, hit10, near5: near(5), near10: near(10), chap5: same(5), chap10: same(10) });
  console.log(`${q.id} ${hit5 ? 'HIT@5' : hit10 ? 'HIT@10' : 'miss'} expected p.${q.expectedPage} got ${hits.slice(0,5).map((h)=>'p.'+h.page).join(', ')}`);
}

const n = results.length;
const pct = (k) => `${results.filter((x) => x[k]).length}/${n} (${Math.round(100*results.filter((x)=>x[k]).length/n)}%)`;
fs.writeFileSync(process.argv[3]||'./eval100-results.json', JSON.stringify(results,null,1));
console.log(`\nFirestore findNearest, collection=books, limit 10:`);
console.log(`recall@5  ${pct('hit5')}`);
console.log(`recall@10 ${pct('hit10')}`);
console.log(`within 2 pages @5 ${pct('near5')} @10 ${pct('near10')}`);
console.log(`same chapter  @5 ${pct('chap5')} @10 ${pct('chap10')}`);
