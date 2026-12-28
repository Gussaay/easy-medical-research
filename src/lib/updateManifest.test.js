import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RELEASE_APK, UPDATE_SITE, releaseBuild, validNativeManifest, validOtaManifest, compatibleManifests, isNewerBundle } from './updateManifest.js';

const native = { signed: true, apkUrl: RELEASE_APK, versionString: '1.0.235', latestNativeBuild: 235, minNativeBuild: 227 };
const ota = { version: '1.0.235', url: UPDATE_SITE + '/latest/update-1.0.235.zip', checksum: 'a'.repeat(64), minNativeBuild: 227 };
test('production release manifests agree and use only approved URLs', () => {
  assert.ok(validNativeManifest(native));
  assert.ok(validOtaManifest(ota));
  assert.ok(compatibleManifests(native, ota));
  assert.equal(validNativeManifest({ ...native, apkUrl: 'https://example.org/fake.apk' }), false);
  assert.equal(validOtaManifest({ ...ota, url: UPDATE_SITE + '.evil.test/latest/update-1.0.235.zip' }), false);
  assert.equal(validOtaManifest({ ...ota, checksum: 'short' }), false);
  assert.equal(validNativeManifest({ ...native, signed: false }), false);
});
test('mixed release manifests and inconsistent minimum builds are rejected', () => {
  assert.equal(compatibleManifests(native, { ...ota, minNativeBuild: 225 }), false);
  assert.equal(compatibleManifests({ ...native, latestNativeBuild: 236, versionString: '1.0.236' }, ota), false);
  assert.equal(validNativeManifest({ ...native, minNativeBuild: 236 }), false);
  assert.equal(validOtaManifest({ ...ota, minNativeBuild: 236 }), false);
});
test('OTA build numbers are numeric and strictly increasing; a rollback is never queued', () => {
  assert.equal(releaseBuild('1.0.1000'), 1000);
  assert.equal(releaseBuild('1.0.9-other'), 0);
  assert.equal(releaseBuild('1.0.99999999999999999999'), 0);
  assert.ok(isNewerBundle('1.0.236', '1.0.235', 235));
  assert.equal(isNewerBundle('1.0.235', '1.0.235', 235), false);
  assert.equal(isNewerBundle('1.0.234', '1.0.235', 235), false);
  assert.equal(isNewerBundle('1.0.235', '1.0.230', 236), false);
});
