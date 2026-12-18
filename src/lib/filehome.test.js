// Where a person's files live: the choice is stored, shown, and honoured in one
// gate, and no home falls back to another one when it fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.localStorage = {
  store: {},
  getItem(k) { return this.store[k] ?? null; },
  setItem(k, v) { this.store[k] = String(v); },
  removeItem(k) { delete this.store[k]; },
};

const home = await import('./filehome.js');
const { setStore, clearStore, getStore } = await import('./store.js');

const reset = () => {
  setStore('settings', {});
  clearStore(home.DEVICE_FILES_KEY);
  home.configureFileHome({ drive: null, firebase: null, userId: 'u1' });
};

test('the default home is the account, and a value that is not a home gives the default', () => {
  reset();
  assert.equal(home.getFileHome(), 'firebase');
  setStore('settings', { fileHome: 'somewhere-else' });
  assert.equal(home.getFileHome(), 'firebase');
});

test('the choice is stored with the settings, and an unknown home is refused', () => {
  reset();
  home.setFileHome('device');
  assert.equal(getStore('settings', {}).fileHome, 'device');
  assert.equal(home.getFileHome(), 'device');
  home.setFileHome('drive');
  assert.equal(getStore('settings', {}).fileHome, 'drive');
  // The rest of the settings are not lost when the choice changes.
  setStore('settings', { ...getStore('settings', {}), aiProvider: 'gemini' });
  home.setFileHome('firebase');
  assert.equal(getStore('settings', {}).aiProvider, 'gemini');
  assert.throws(() => home.setFileHome('bucket'), home.FileHomeError);
  assert.equal(home.getFileHome(), 'firebase');
});

test('three homes, each said plainly, with firebase first', () => {
  assert.deepEqual(home.FILE_HOMES, ['firebase', 'drive', 'device']);
  assert.equal(home.DEFAULT_FILE_HOME, 'firebase');
  assert.deepEqual(home.FILE_HOME_CHOICES.map((c) => c.id), ['firebase', 'drive', 'device']);
  for (const c of home.FILE_HOME_CHOICES) assert.ok(c.en && c.detailEn, `${c.id} needs a label and a line`);
  assert.match(home.fileHomeChoice('device').detailEn, /no copy kept for a retry/i);
});

test('device: nothing is uploaded anywhere, and the file is not on a synced key', async () => {
  reset();
  home.setFileHome('device');
  let fired = false; let drove = false;
  home.configureFileHome({ userId: 'u1', firebase: async () => { fired = true; }, drive: async () => { drove = true; } });
  const saved = await home.saveUserFile({ name: 'draft.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: 'hello' });
  assert.equal(saved.home, 'device');
  assert.equal(fired, false, 'a device-only file must not be uploaded');
  assert.equal(drove, false, 'a device-only file must not go to Drive');
  assert.equal(home.deviceFiles().length, 1);
  assert.equal(home.deviceFiles()[0].name, 'draft.docx');
  // The key it lives under is not one the account syncs, so no copy can leave.
  const cloud = fs.readFileSync(path.join(import.meta.dirname, 'cloud.js'), 'utf8');
  assert.ok(!new RegExp(`['"\`]${home.DEVICE_FILES_KEY}['"\`]`).test(cloud), `${home.DEVICE_FILES_KEY} must not be in the synced keys`);
});

test('the account: the file goes under the person own user id', async () => {
  reset();
  const calls = [];
  home.configureFileHome({ userId: 'u1', firebase: async (a) => { calls.push(a); return a.path; } });
  const saved = await home.saveUserFile({ name: 'draft.docx', mime: 'application/msword', bytes: new Uint8Array([1, 2, 3]) });
  assert.equal(saved.home, 'firebase');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, 'users/u1/files/draft.docx');
  assert.equal(saved.path, 'users/u1/files/draft.docx');
  assert.equal(home.deviceFiles().length, 0, 'no device copy is kept for the account home');
});

test('the account failing says so, and does not fall back to the device', async () => {
  reset();
  home.configureFileHome({ userId: 'u1', firebase: async () => { throw new Error('network down'); } });
  await assert.rejects(
    () => home.saveUserFile({ name: 'draft.docx', bytes: 'hello' }),
    (e) => e instanceof home.FileHomeError && /did not upload/.test(e.message) && /network down/.test(e.message) && /Nothing was saved anywhere else/.test(e.message),
  );
  assert.equal(home.deviceFiles().length, 0, 'a failed upload must not become a local copy');
});

test('drive with no Drive connected refuses, and uploads nothing', async () => {
  reset();
  home.setFileHome('drive');
  let fired = false;
  home.configureFileHome({ userId: 'u1', firebase: async () => { fired = true; } });
  await assert.rejects(
    () => home.saveUserFile({ name: 'draft.docx', bytes: 'hello' }),
    (e) => e instanceof home.FileHomeError && /Drive is not connected/.test(e.message),
  );
  assert.equal(fired, false, 'a Drive file must not be uploaded to the account instead');
  assert.equal(home.deviceFiles().length, 0);
});

test('drive failing says so, with no shadow copy anywhere', async () => {
  reset();
  home.setFileHome('drive');
  let fired = false;
  home.configureFileHome({
    userId: 'u1',
    firebase: async () => { fired = true; },
    drive: async () => { throw new Error('quota'); },
  });
  await assert.rejects(
    () => home.saveUserFile({ name: 'draft.docx', bytes: 'hello' }),
    (e) => e instanceof home.FileHomeError && /quota/.test(e.message) && /not uploaded anywhere else/.test(e.message),
  );
  assert.equal(fired, false, 'a Drive failure must not upload to the account');
  assert.equal(home.deviceFiles().length, 0, 'a Drive failure must not leave a local copy');
});

test('drive working keeps the file off our side', async () => {
  reset();
  home.setFileHome('drive');
  let fired = false;
  home.configureFileHome({ userId: 'u1', firebase: async () => { fired = true; }, drive: async ({ name }) => ({ id: `drive-${name}` }) });
  const saved = await home.saveUserFile({ name: 'draft.docx', bytes: 'hello' });
  assert.equal(saved.home, 'drive');
  assert.equal(saved.path, 'drive-draft.docx');
  assert.equal(fired, false);
  assert.equal(home.deviceFiles().length, 0);
});

test('a file with no name or no bytes is refused before anything is tried', async () => {
  reset();
  let fired = false;
  home.configureFileHome({ userId: 'u1', firebase: async () => { fired = true; } });
  await assert.rejects(() => home.saveUserFile({ bytes: 'x' }), /needs a name/);
  await assert.rejects(() => home.saveUserFile({ name: 'a.docx', bytes: new Uint8Array() }), /empty/);
  assert.equal(fired, false);
});

test('the account syncs file content only on the account home', () => {
  reset();
  const keys = ['projects', 'figures', 'manuscripts', 'readingDocs', 'manuscriptText:p1', 'inserted:p1', 'readings:p1', 'toolWork'];
  home.setFileHome('firebase');
  assert.deepEqual(home.syncableKeys(keys), keys, 'the account home syncs everything');
  for (const choice of ['device', 'drive']) {
    home.setFileHome(choice);
    assert.deepEqual(home.syncableKeys(keys), ['projects', 'toolWork'],
      `on ${choice}, none of the person's own file content may reach the account`);
  }
});

test('the synced-key list cloud.js uses goes through the home', async () => {
  const cloud = fs.readFileSync(path.join(import.meta.dirname, 'cloud.js'), 'utf8');
  assert.match(cloud, /syncableKeys\(\[\.\.\.SYNCED/, 'cloud.js must ask filehome which keys may sync');
});
