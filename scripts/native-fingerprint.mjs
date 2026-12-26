// Prints a short hash of everything that changes the native (Java) side of
// the Android app: the Capacitor plugins and their versions, the Capacitor
// config, the Android patch script and the app icon. When it changes, an over-the-air
// update is not enough and phones need the new APK (see deploy.yml).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const native = Object.entries(lock.packages || {})
  .filter(([path]) => /node_modules\/(@capacitor|@capgo|@capacitor-community)\//.test(path))
  .map(([path, info]) => `${path}@${info.version}`)
  .sort();
const hash = createHash('sha256');
hash.update(native.join('\n'));
hash.update(readFileSync('capacitor.config.json'));
hash.update(readFileSync('scripts/android-prepare.mjs'));
for (const file of readdirSync('android-res', { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`).sort()) hash.update(readFileSync(file));
console.log(hash.digest('hex').slice(0, 16));
