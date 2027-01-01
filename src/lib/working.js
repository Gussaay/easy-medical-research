// "Press a button and it hangs in the background without any sign" (phone test, 25 Dec 2026).
// Whatever a tap sends for over the internet is counted here, so the app can say "Working…" while it
// waits, on every page, whether or not that page has a sign of its own.
import { useEffect, useSyncExternalStore } from 'react';

const AFTER_TAP = 1500; // a request belongs to a tap made this long before it
const CHAIN = 8000; // and so does the next one it leads to, this long after the tap
const QUIET = /firestore\.googleapis|google-analytics|googletagmanager|firebaselogging|securetoken|firebaseinstallations|version\.json|\/assets\//;

let tapped = 0;
let from = ''; // the address the tap was made on
let running = 0;
let last = 0;
const seen = new Set();
const detailed = new Set();
/** A page with an informative task panel replaces, rather than duplicates, the global spinner. */
export function useDetailedWorking(active) {
  useEffect(()=>{if(!active)return;const token={};detailed.add(token);tell();return()=>{detailed.delete(token);tell();};},[active]);
}
const tell = () => seen.forEach((fn) => fn());

/** Whether a request made now to this address belongs to a tap. */
export const fromTap = (url, now, tap, busy, ended) => !QUIET.test(String(url)) && (now - tap < AFTER_TAP || (now - tap < CHAIN && (busy > 0 || now - ended < 400)));

/** Watch taps and requests. Called once, when the app starts. */
export function watchWork(win = window) {
  if (win.__eraWork) return;
  win.__eraWork = true;
  win.document.addEventListener('click', () => { tapped = Date.now(); from = win.location.href; }, true);
  const real = win.fetch.bind(win);
  win.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    const out = real(input, init);
    // A tap that opened another page asked for that page; what it then looks up by itself has its own sign there.
    if (win.location.href !== from || !fromTap(url, Date.now(), tapped, running, last)) return out;
    running += 1; tell();
    const end = () => { running -= 1; last = Date.now(); tell(); };
    out.then(end, end);
    return out;
  };
}

export const useWorking = () => useSyncExternalStore((fn) => { seen.add(fn); return () => seen.delete(fn); }, () => running > 0 && detailed.size === 0, () => false);
