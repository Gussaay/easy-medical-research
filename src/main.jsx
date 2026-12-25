import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { watchWork } from './lib/working.js';
import { hasBig, preloadStore } from './lib/store.js';

watchWork();

// Values too big for the small store are read back first, with a short limit so the app always opens.
Promise.race([preloadStore(), new Promise((r) => { setTimeout(r, hasBig() ? 8000 : 1500); })]).finally(() => {
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
