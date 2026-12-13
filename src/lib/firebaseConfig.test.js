// firebase.json once had two "headers" lists after a merge. JSON keeps only
// the last one, so the update files lost their CORS header and the Android
// app could not read them. This fails on any duplicated key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('firebase.json has no duplicated keys and serves the update files to the app', () => {
  const dupes = [];
  const cfg = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8'));
  // A second parse that records every key per object.
  const text = readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8');
  const stack = [];
  const re = /"((?:[^"\\]|\\.)*)"\s*:|[{}[\]]/g;
  let m;
  while ((m = re.exec(text))) {
    const t = m[0];
    if (t === '{') stack.push(new Set());
    else if (t === '[') stack.push(null);
    else if (t === '}' || t === ']') stack.pop();
    else {
      const keys = stack[stack.length - 1];
      if (keys) { if (keys.has(m[1])) dupes.push(m[1]); keys.add(m[1]); }
    }
  }
  assert.deepEqual(dupes, []);
  const cors = (src) => cfg.hosting.headers.some((h) => h.source === src && h.headers.some((x) => x.key === 'Access-Control-Allow-Origin'));
  assert.ok(cors('/latest/update.json'));
  assert.ok(cors('/native-version.json'));
});
