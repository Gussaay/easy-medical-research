// Keeps an open web page on the newest release.
// Each build writes /version.json; this compares it with the build the page
// was loaded from. Checks run when the page comes back to the foreground, when
// the network returns, and every few minutes while it is open.
// Android (Capacitor) is left to the in-app updater, so this does nothing there.
import { Capacitor } from '@capacitor/core';

/* global __BUILD_ID__ */
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
const CHECK_EVERY_MS = 5 * 60 * 1000;
const RELOAD_GUARD = 'era-reloaded-for';

export function isNewer(running, live) {
  return Boolean(live && running && running !== 'dev' && live !== running);
}

export async function fetchLiveBuild(fetcher = fetch) {
  try {
    const res = await fetcher(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.build === 'string' ? data.build : null;
  } catch {
    return null;
  }
}

/** True when reloading now would not lose anything the person is typing. */
export function safeToReload(doc = document) {
  const el = doc.activeElement;
  if (!el) return true;
  const tag = (el.tagName || '').toLowerCase();
  return !(tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable);
}

/** Reload once per live build, so a bad deploy can never cause a reload loop. */
export function reloadFor(build) {
  try {
    if (sessionStorage.getItem(RELOAD_GUARD) === build) return false;
    sessionStorage.setItem(RELOAD_GUARD, build);
  } catch { /* private mode: reload anyway */ }
  window.location.reload();
  return true;
}

/**
 * Starts watching. onUpdate(build) is called once a newer build is live and the
 * page could not reload by itself. Returns a stop function.
 */
export function watchForUpdates(onUpdate) {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform() || BUILD_ID === 'dev') return () => {};
  let pending = null;
  let stopped = false;

  const check = async (fromBackground) => {
    if (stopped) return;
    const live = pending || (await fetchLiveBuild());
    if (!isNewer(BUILD_ID, live)) return;
    pending = live;
    // Coming back to the app with nothing typed: switch to the new release quietly.
    if (fromBackground && safeToReload() && reloadFor(live)) return;
    onUpdate(live);
  };

  const onVisible = () => { if (document.visibilityState === 'visible') check(true); };
  const onOnline = () => check(true);
  // An old page asking for a file that the new release removed: load the new release.
  const onPreloadError = (e) => {
    e.preventDefault?.();
    fetchLiveBuild().then((live) => { if (!reloadFor(live || 'chunk-error')) onUpdate(live || BUILD_ID); });
  };

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  window.addEventListener('pageshow', onVisible);
  window.addEventListener('vite:preloadError', onPreloadError);
  const timer = setInterval(() => check(document.visibilityState === 'hidden'), CHECK_EVERY_MS);
  check(false);

  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pageshow', onVisible);
    window.removeEventListener('vite:preloadError', onPreloadError);
  };
}
