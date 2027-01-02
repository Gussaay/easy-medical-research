import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { isGuestReviewPath } from './lib/reviewLinkClient.js';

const open = (Component) => {
  createRoot(document.getElementById('root')).render(
    <React.StrictMode><Component /></React.StrictMode>,
  );
};

// Guest links have their own exact browser path. Do not mount App, the normal
// auth/subscription gates, the device store, analytics, or background workers.
if (isGuestReviewPath(window.location.pathname)) {
  import('./pages/GuestReview.jsx').then(m => open(m.default));
} else {
  Promise.all([import('./App.jsx'), import('./lib/working.js'), import('./lib/store.js')]).then(([{default: App}, {watchWork}, {hasBig,preloadStore}]) => {
    watchWork();
    // Values too big for the small store are read back first, with a short limit so the app always opens.
    Promise.race([preloadStore(), new Promise((r) => { setTimeout(r, hasBig() ? 8000 : 1500); })]).finally(() => open(App));
  });
}
