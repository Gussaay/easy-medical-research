// In-app updates for the Android app, the same two layers as the course
// monitor app:
//
//   1. Over the air (Capgo, self-hosted). Every build of main publishes the
//      web layer as /latest/update-<version>.zip with /latest/update.json.
//      The app downloads it quietly and queues it with next(), so it is
//      running the next time the app is opened. "Restart now" applies it
//      straight away.
//   2. A new APK. Needed only when the native side changed (a Capacitor
//      plugin, its config): CI then raises minNativeBuild in
//      /native-version.json. The app offers to download the APK and opens the
//      Android installer, which installs it over the old one because every APK
//      is signed with the same release key and has a higher versionCode.
//
// The web version never checks: it is always the latest on refresh.
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capacitor-community/file-opener';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { APP_VERSION, WEB_BUILD, IS_NATIVE, getInstalledApk } from './appVersion.js';
import { PLAY_URL, isPlayVersion } from './appVersion.js';
import { UPDATE_SITE, RELEASE_APK, validNativeManifest, validOtaManifest, compatibleManifests, isNewerBundle } from './updateManifest.js';

export const SITE = UPDATE_SITE;
// The APK of the newest build, for the web app's "Get the Android app" link.
export const APK_DOWNLOAD_URL = RELEASE_APK;
const OTA_MANIFEST = `${SITE}/latest/update.json`;
const NATIVE_MANIFEST = `${SITE}/native-version.json`;
const TIMEOUT_MS = 15_000;
const RECHECK_MS = 6 * 60 * 60_000;
const SKIP_KEY = 'apk_update_skipped_build';

let state = {
  status: IS_NATIVE ? 'idle' : 'web', // idle | checking | downloading | ready | apk | up-to-date | error | web
  progress: 0,
  error: '',
  otaVersion: '',      // a downloaded bundle waiting to be applied
  apk: null,           // native-version.json when a new APK is needed or available
  apkRequired: false,  // the installed APK is too old for the current web layer
  play: false,         // installed from Google Play: new APKs come from Play, never downloaded here
  installed: null,     // { build, version }
  lastCheckedAt: 0,
  dismissed: false,    // "Later" on the popup
};
const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getState() { return state; }
function set(patch) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }

let pendingBundleId = null;
let checking = false;
let started = false;

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`The update server answered ${res.status}.`);
    return await res.json();
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('The connection is too slow. It will be tried again later.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Capacitor plugins are imported at the top, never returned from an async
// function: a plugin object answers every property, including .then, so
// awaiting it makes Android throw '"CapacitorUpdater.then()" is not
// implemented on android'.

/** Called once at start-up: tells Capgo this bundle started fine, so it is kept. */
export async function markAppReady() {
  if (!IS_NATIVE) return;
  try { await CapacitorUpdater.notifyAppReady(); } catch (e) { console.warn('[update] notifyAppReady failed', e); }
}

export async function checkForUpdates({ manual = false } = {}) {
  if (!IS_NATIVE) return state;
  if (checking) return state;
  if (state.status === 'ready') { if (manual) set({ dismissed: false }); return state; }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    set({ status: 'error', error: 'No internet connection.' });
    return state;
  }
  checking = true;
  set({ status: 'checking', error: '' });
  try {
    const installed = await getInstalledApk();
    if (!Number.isSafeInteger(installed?.build) || installed.build < 1) throw new Error('Could not verify the installed Android build. Try checking again.');
    set({ installed, play: isPlayVersion(installed.version) });

    // 1. Does this phone need a new APK?
    const native = await getJson(NATIVE_MANIFEST);
    const latest = await getJson(OTA_MANIFEST);
    // Hosting publishes both files together, but a check can straddle releases.
    // Retry rather than mixing update manifests or accepting an untrusted URL.
    if (!validNativeManifest(native) || !validOtaManifest(latest) || !compatibleManifests(native, latest)) {
      set({ apk: null, apkRequired: false });
      throw new Error('The update server is publishing or returned an invalid release. Check again later.');
    }
    if (native.signed) {
      const min = Number(native.minNativeBuild) || 0;
      const latest = Number(native.latestNativeBuild) || 0;
      if (installed.build < min) {
        // From Play the new version may not be published there yet, so it is
        // offered, with "Later", rather than required.
        set({ status: 'apk', apk: native, apkRequired: true, dismissed: false, lastCheckedAt: Date.now() });
        return state;
      }
      // A newer APK exists but the web layer can still update over the air:
      // offered in Settings, never as a popup.
      set({ apk: latest > installed.build ? native : null, apkRequired: false });
    }

    // 2. A new web layer over the air.
    if (!isNewerBundle(latest.version, APP_VERSION, Math.max(WEB_BUILD, installed.build))) {
      set({ status: 'up-to-date', lastCheckedAt: Date.now() });
      return state;
    }
    if (installed.build < (Number(latest.minNativeBuild) || 0)) {
      // Needs a newer APK first; native-version.json above says which.
      set({ status: state.apk ? 'apk' : 'up-to-date', apkRequired: !!state.apk, lastCheckedAt: Date.now() });
      return state;
    }

    const { bundles = [] } = await CapacitorUpdater.list();
    let bundle = bundles.find((b) => b.version === latest.version && (b.status === 'pending' || b.status === 'success'));
    if (!bundle) {
      set({ status: 'downloading', progress: 0 });
      const listener = await CapacitorUpdater.addListener('download', ({ percent }) => {
        if (typeof percent === 'number') set({ progress: Math.round(percent) });
      });
      try {
        bundle = await CapacitorUpdater.download({ url: latest.url, version: latest.version, checksum: latest.checksum });
      } finally {
        listener?.remove?.();
      }
    }
    // Queued now, so it installs on the next start even if nobody taps "Restart".
    await CapacitorUpdater.next({ id: bundle.id });
    pendingBundleId = bundle.id;
    set({ status: 'ready', otaVersion: latest.version, progress: 100, dismissed: !manual, lastCheckedAt: Date.now() });
    cleanup([bundle.id]);
    return state;
  } catch (e) {
    console.warn('[update] check failed', e);
    set({ status: 'error', error: e?.message || 'The update could not be checked.', progress: 0 });
    return state;
  } finally {
    checking = false;
  }
}

async function cleanup(keep = []) {
  try {
    const { bundles = [] } = await CapacitorUpdater.list();
    const { bundle: current } = await CapacitorUpdater.current();
    const keepIds = new Set([current?.id, ...keep].filter(Boolean));
    for (const b of bundles) {
      if (!keepIds.has(b.id) && b.status !== 'pending') await CapacitorUpdater.delete({ id: b.id }).catch(() => {});
    }
  } catch { /* not worth reporting */ }
}

/** Applies the downloaded web layer now (the app reloads). */
export async function restartNow() {
  if (!pendingBundleId) return;
  try {
    await CapacitorUpdater.set({ id: pendingBundleId });
  } catch (e) {
    set({ status: 'error', error: e?.message || 'The update could not be installed.' });
  }
}

export function later() {
  if (state.status === 'apk' && state.apk) {
    try { localStorage.setItem(SKIP_KEY, String(state.apk.minNativeBuild)); } catch { /* storage blocked */ }
  }
  set({ dismissed: true });
}

/** Whether the APK popup was put off for this build already. */
export function apkSkipped() {
  try { return state.apk && localStorage.getItem(SKIP_KEY) === String(state.apk.minNativeBuild); } catch { return false; }
}

/** Downloads the APK into the app's cache and opens the Android installer. */
export async function downloadApk() {
  // Installed from Google Play: Play does the update (Play forbids an app
  // installing its own APK, and the build has no permission to).
  if (state.play) { window.open(PLAY_URL, '_blank'); return; }
  const url = state.apk?.apkUrl;
  if (!url) return;
  if (!IS_NATIVE) { window.open(url, '_blank'); return; }
  const path = `easy-research-${state.apk.latestNativeBuild || 'latest'}.apk`;
  set({ status: 'downloading', progress: 0, error: '' });
  let listener;
  try {
    listener = await Filesystem.addListener('progress', (p) => {
      if (p?.contentLength > 0) set({ progress: Math.round((p.bytes / p.contentLength) * 100) });
    });
    await Filesystem.downloadFile({ url, path, directory: Directory.Cache, progress: true });
    const st = await Filesystem.stat({ path, directory: Directory.Cache });
    // An error page answered with 200 is a few KB; the APK is several MB.
    if (!(Number(st.size) > 1024 * 1024)) throw new Error('The server sent an incomplete file. Try again.');
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    set({ status: 'apk', progress: 100 });
    await FileOpener.open({ filePath: uri, contentType: 'application/vnd.android.package-archive' });
  } catch (e) {
    console.warn('[update] APK download failed', e);
    set({ status: 'apk', progress: 0, error: e?.message || 'The download failed.' });
  } finally {
    listener?.remove?.();
  }
}

/** Starts the automatic checks: a few seconds after start-up and on return after some hours. */
export function startUpdateChecks() {
  if (!IS_NATIVE || started) return;
  started = true;
  getInstalledApk().then((installed) => set({ installed, play: isPlayVersion(installed?.version) }));
  setTimeout(() => checkForUpdates(), 3000);
  App.addListener('appStateChange', ({ isActive }) => {
    if (isActive && Date.now() - state.lastCheckedAt > RECHECK_MS) checkForUpdates();
  });
  window.addEventListener('online', () => { if (Date.now() - state.lastCheckedAt > 60_000) checkForUpdates(); });
}
