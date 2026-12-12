import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { preloadStore } from './lib/store.js';
import { markAppReady } from './lib/appUpdate.js';

// Tells the over-the-air updater this version started, so it is kept and not
// rolled back (src/lib/appUpdate.js). Never waits: start-up is not held up.
markAppReady();

// Values too big for the small store are read back first, with a short limit so the app always opens.
Promise.race([preloadStore(), new Promise((r) => { setTimeout(r, 1500); })]).finally(() => {
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
