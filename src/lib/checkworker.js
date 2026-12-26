// Runs the jobs of checkrun.js away from the screen. The large things that seldom change (the data file,
// Scopus's list, the review) are sent once and named afterwards.
import { JOBS } from './checkrun.js';

const held = new Map();
const unpack = (x) => (x && typeof x === 'object' && x.held !== undefined ? held.get(x.held) : x);
const open = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, unpack(v)]));

self.onmessage = ({ data }) => {
  if ('hold' in data) { held.set(data.hold, data.value); return; }
  if ('drop' in data) { held.delete(data.drop); return; }
  try {
    const p = open(data.input);
    if (p.input) p.input = open(p.input);
    self.postMessage({ id: data.id, out: JOBS[data.job](p) });
  } catch (e) { self.postMessage({ id: data.id, error: e?.message || String(e) }); }
};
self.postMessage({ ready: true });
