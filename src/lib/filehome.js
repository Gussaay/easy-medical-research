// Where a person's own files live.
//
// Three homes, and the person picks one in Settings:
//   firebase  the default. Their upload goes to Firebase Storage under their own
//             user id, which is what makes a draft reachable from every device.
//   drive     their own Google Drive, and nothing of theirs on our side.
//   device    nothing leaves the machine: no Storage write, no Drive write.
//
// One gate. Every feature that saves one of the person's files calls
// saveUserFile() and nothing else, so a later feature cannot quietly pick a home
// of its own.
//
// And no home falls back to another one. When the chosen home fails, the save
// fails and says why. A fallback is the same lie as a silent upload: a person who
// chose "this device only" would have their file leave the machine anyway, and a
// person who chose Drive would end up with a copy in our bucket they never asked
// for. So there is no retry copy kept anywhere, either.
import { getStore, setStore } from './store.js';

export const FILE_HOMES = ['firebase', 'drive', 'device'];
export const DEFAULT_FILE_HOME = 'firebase';
// The key a device-only file is kept under. It is deliberately not one of the
// keys cloud.js syncs (SYNCED, or the PER_PROJECT prefixes): a person who chose
// "this device only" must not have the file, or a copy kept for a retry, leave
// the machine. src/lib/filehome.test.js reads cloud.js and fails if this key is
// ever added to that list.
export const DEVICE_FILES_KEY = 'deviceFiles';
const SETTINGS_KEY = 'settings';

export class FileHomeError extends Error {
  constructor(message, { home, cause } = {}) {
    super(message);
    this.name = 'FileHomeError';
    this.home = home;
    if (cause) this.cause = cause;
  }
}

/** The home this person chose, or the default when they have never chosen. */
export function getFileHome() {
  const settings = getStore(SETTINGS_KEY, {}) || {};
  return FILE_HOMES.includes(settings.fileHome) ? settings.fileHome : DEFAULT_FILE_HOME;
}

/** Store the choice with their settings, where every other preference lives. */
export function setFileHome(home) {
  if (!FILE_HOMES.includes(home)) throw new FileHomeError(`Unknown place for your files: ${home}`);
  setStore(SETTINGS_KEY, { ...(getStore(SETTINGS_KEY, {}) || {}), fileHome: home });
  return home;
}

// The keys that hold the person's own file content. They follow the home: on
// "this device only" nothing of them goes to the account, and on Drive nothing of
// them is kept on our side either, so only the account home syncs them.
// cloud.js asks this module before it syncs anything, so the choice cannot be
// bypassed by a feature that saves into one of these keys.
export const FILE_KEYS = ['figures', 'manuscripts', 'readingDocs'];
export const FILE_KEY_PREFIXES = ['manuscriptText:', 'inserted:', 'readings:', 'figures:'];

export const isFileKey = (key) => FILE_KEYS.includes(key) || FILE_KEY_PREFIXES.some((p) => String(key).startsWith(p));

// A value saved in pieces is stored as <key>~<at>~<i>, so a document in the account
// is a file document when its own key is one.
export const isFileKeyDoc = (id) => isFileKey(String(id).split('~')[0]);

export const syncsFileKeys = () => getFileHome() === 'firebase';

/** The keys that may go to the account, given the home in force. */
export const syncableKeys = (keys) => keys.filter((key) => !isFileKey(key) || syncsFileKeys());

// What the three homes mean, said plainly in one place so the screen and any
// message agree. The screen shows all three; the chosen one is marked.
export const FILE_HOME_CHOICES = [
  {
    id: 'firebase',
    en: 'Your account',
    ar: 'حسابك',
    detailEn: 'Your files go to your account, so a draft you upload here opens on your phone and on your computer.',
    detailAr: 'ملفاتك تُحفظ في حسابك، فتفتح المسودة التي ترفعها هنا على هاتفك وحاسوبك.',
  },
  {
    id: 'drive',
    en: 'Your Google Drive',
    ar: 'Google Drive الخاص بك',
    detailEn: 'Your files go to your own Drive. Nothing of yours is kept on our side.',
    detailAr: 'ملفاتك تُحفظ في Drive الخاص بك. لا نحتفظ بشيء من ملفاتك عندنا.',
  },
  {
    id: 'device',
    en: 'This device only',
    ar: 'هذا الجهاز فقط',
    detailEn: 'Nothing leaves this device. No upload anywhere, and no copy kept for a retry.',
    detailAr: 'لا شيء يغادر هذا الجهاز. لا رفع إلى أي مكان، ولا نسخة تُحفظ لإعادة المحاولة.',
  },
];

export const fileHomeChoice = (id) => FILE_HOME_CHOICES.find((c) => c.id === id) || FILE_HOME_CHOICES[0];

// The transports. The app leaves them alone; a test replaces them so the rule
// can be proved without a network.
let saveToDrive = null;
let saveToFirebase = null;
let knownUserId = null;

export function configureFileHome({ drive, firebase, userId } = {}) {
  if (drive !== undefined) saveToDrive = drive;
  if (firebase !== undefined) saveToFirebase = firebase;
  if (userId !== undefined) knownUserId = userId;
}

const why = (e) => (e && e.message ? e.message : 'no reason was given');

const toBytes = (bytes) => {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (typeof bytes === 'string') return new TextEncoder().encode(bytes);
  throw new FileHomeError('That file could not be read, so nothing was saved.');
};

const safeName = (name) => String(name).trim().replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'file';

const toBase64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 1) s += String.fromCharCode(u8[i]);
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(u8).toString('base64');
};

async function currentUserId() {
  if (knownUserId) return knownUserId;
  const [{ getAuth }, { firebaseApp }] = await Promise.all([import('firebase/auth'), import('./firebase.js')]);
  const uid = getAuth(firebaseApp()).currentUser && getAuth(firebaseApp()).currentUser.uid;
  if (!uid) throw new Error('no signed-in account');
  return uid;
}

async function uploadToFirebase({ path, bytes, mime }) {
  const [{ getStorage, ref, uploadBytes }, { firebaseApp }] = await Promise.all([
    import('firebase/storage'), import('./firebase.js'),
  ]);
  const app = firebaseApp();
  await uploadBytes(ref(getStorage(app), path), bytes, { contentType: mime });
  return path;
}

/**
 * Save one of the person's files, in the home they chose. The only way a file is
 * saved, so the choice cannot be bypassed. Returns { home, name, size, ... } on
 * success; throws FileHomeError on failure, having saved nothing anywhere else.
 */
export async function saveUserFile({ name, mime = 'application/octet-stream', bytes } = {}) {
  const home = getFileHome();
  if (!name) throw new FileHomeError('A file needs a name before it can be saved.', { home });
  const data = toBytes(bytes);
  if (!data.length) throw new FileHomeError('That file is empty, so nothing was saved.', { home });
  if (home === 'device') return saveOnDevice({ home, name, mime, data });
  if (home === 'firebase') return saveInAccount({ home, name, mime, data });
  return saveInDrive({ home, name, mime, data });
}

function saveOnDevice({ home, name, mime, data }) {
  // Kept under DEVICE_FILES_KEY, which the account never syncs. Nothing here
  // touches the network, and nothing is queued to be sent later.
  const files = getStore(DEVICE_FILES_KEY, {}) || {};
  setStore(DEVICE_FILES_KEY, {
    ...files,
    [name]: { mime, size: data.length, at: new Date().toISOString(), base64: toBase64(data) },
  });
  return { home, name, size: data.length, path: null };
}

async function saveInAccount({ home, name, mime, data }) {
  let uid;
  try {
    uid = await currentUserId();
  } catch (e) {
    throw new FileHomeError('Your file did not upload: there is no signed-in account to upload it to. Nothing was saved anywhere else.', { home, cause: e });
  }
  const path = `users/${uid}/files/${safeName(name)}`;
  try {
    await (saveToFirebase || uploadToFirebase)({ path, bytes: data, mime });
  } catch (e) {
    throw new FileHomeError(`Your file did not upload to your account (${why(e)}). Nothing was saved anywhere else.`, { home, cause: e });
  }
  return { home, name, size: data.length, path };
}

/** One of the person's own files read back from their account, by the name it was saved under. */
export async function readAccountFile(name) {
  const uid = await currentUserId();
  const [{ getBytes, getStorage, ref }, { firebaseApp }] = await Promise.all([import('firebase/storage'), import('./firebase.js')]);
  return new Uint8Array(await getBytes(ref(getStorage(firebaseApp()), `users/${uid}/files/${safeName(name)}`), 60 * 1024 * 1024));
}

async function saveInDrive({ home, name, mime, data }) {
  if (!saveToDrive) {
    throw new FileHomeError('Your file did not go to your Drive: Drive is not connected. Nothing was saved, and it was not uploaded anywhere else.', { home });
  }
  try {
    const saved = await saveToDrive({ name, mime, bytes: data });
    return { home, name, size: data.length, path: (saved && (saved.id || saved.path)) || null };
  } catch (e) {
    throw new FileHomeError(`Your file did not go to your Drive (${why(e)}). It was not uploaded anywhere else.`, { home, cause: e });
  }
}

/** The files this device is holding, newest first. Never a copy of a Drive or account file. */
export function deviceFiles() {
  const files = getStore(DEVICE_FILES_KEY, {}) || {};
  return Object.entries(files)
    .map(([name, f]) => ({ name, mime: f.mime, size: f.size, at: f.at }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
