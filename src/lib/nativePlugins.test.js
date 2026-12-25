// Two Android errors came from the same mistake: a Capacitor plugin object
// returned from an async function or awaited. The plugin answers every
// property, .then included, so Android threw
// '"CapacitorUpdater.then()" is not implemented on android' and the same for
// LocalNotifications. These checks keep that pattern out, and keep the
// update files readable by the app (firebase.json once lost their headers
// in a merge).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PLUGINS = ['CapacitorUpdater', 'LocalNotifications', 'Filesystem', 'FileOpener', 'Share', 'App', 'StatusBar', 'SplashScreen', 'Browser', 'Network'];

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(jsx?|mjs)$/.test(f) && !f.endsWith('.test.js') ? [p] : [];
  });
}

test('no Capacitor plugin is returned from an async function or awaited', () => {
  const bad = [];
  const src = new URL('../', import.meta.url).pathname;
  for (const f of files(src)) {
    const text = readFileSync(f, 'utf8');
    for (const name of PLUGINS) {
      const patterns = [
        new RegExp(`\\(await import\\([^)]*\\)\\)\\.${name}\\b(?!\\.)`),  // (await import('x')).Plugin as a value
        new RegExp(`return\\s+${name}\\s*;`),                              // return Plugin;
        new RegExp(`await\\s+${name}\\s*[;),]`),                           // await Plugin
      ];
      for (const re of patterns) if (re.test(text)) bad.push(`${f}: ${re}`);
    }
    if (/await\s+plugin\(\)/.test(text) && /LocalNotifications/.test(text)) bad.push(`${f}: await plugin()`);
  }
  assert.deepEqual(bad, []);
});

test('firebase.json has no duplicated keys and serves the update files to the app', () => {
  const text = readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8');
  const dupes = [];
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
  const cfg = JSON.parse(text);
  const cors = (src) => cfg.hosting.headers.some((h) => h.source === src && h.headers.some((x) => x.key === 'Access-Control-Allow-Origin'));
  assert.ok(cors('/latest/update.json'), 'update.json needs CORS');
  assert.ok(cors('/native-version.json'), 'native-version.json needs CORS');
});
