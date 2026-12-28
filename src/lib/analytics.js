// Usage events for Google Analytics (Firebase Analytics, measurement id in
// firebase.js), so the owner can see where people stop along the steps.
// Events carry only ids such as the pathway and step, never titles or text.
// The analytics library loads in the background, the first time an event is
// sent, and only when the person has not turned "Share usage" off in Settings.
import { getStore } from './store.js';
import { firebaseApp } from './firebase.js';

let ready = null;

function analytics() {
  if (!ready) {
    ready = (async () => {
      const A = await import('firebase/analytics');
      if (!(await A.isSupported())) return null;
      // Pages are sent by trackPage, because the app's address changes after the # sign.
      let an;
      try { an = A.initializeAnalytics(firebaseApp(), { config: { send_page_view: false } }); } catch { an = A.getAnalytics(firebaseApp()); }
      return { A, an };
    })().catch(() => null);
  }
  return ready;
}

export const analyticsOn = () => !import.meta.env?.VITE_FIREBASE_EMULATOR && !getStore('analyticsOff', false) && typeof window !== 'undefined';

/** Send one event. Never throws, never waits. */
export function track(name, params = {}) {
  if (!analyticsOn()) return;
  const clean = Object.fromEntries(Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, typeof v === 'number' ? v : String(v).slice(0, 100)]));
  analytics().then((x) => { if (x) x.A.logEvent(x.an, name, clean); }).catch(() => {});
}

/** One step of a project's route: reached, done or skipped. */
export function trackStep(event, { pathway, start, step, index, total }) {
  track(event, { pathway, start, step, step_no: index + 1, steps: total, route: `${pathway}:${start}` });
}

/** A page was opened. Project ids and other ids in the address become :id, so pages add up. */
export function trackPage(pathname = '/') {
  const path = String(pathname).replace(/\/(project|module|path)\/[^/]+/, '/$1/:id');
  track('page_view', { page_path: path, page_title: path, page_location: `${location.origin}/#${path}` });
}

/** Turns collection on or off for this device. */
export async function setAnalyticsOn(on) {
  const x = await analytics();
  if (x) x.A.setAnalyticsCollectionEnabled(x.an, Boolean(on));
}
