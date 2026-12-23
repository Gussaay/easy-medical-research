// A small cache in the function's own memory: the course's Redis step, without a
// server to pay for. Each running instance keeps the last answers it gave; an
// instance that stops loses them, and the next search simply runs again.
//
// Nothing about the person is in a key or a value: a library search gives everyone
// the same passages. The question text lives only in memory and is never written.
export function lru({ max = 200, ttlMs = 6 * 60 * 60 * 1000, now = Date.now } = {}) {
  const m = new Map(); // oldest first
  return {
    get(key) {
      const e = m.get(key);
      if (!e) return undefined;
      m.delete(key);
      if (now() - e.at >= ttlMs) return undefined;
      m.set(key, e);
      return e.value;
    },
    set(key, value) {
      m.delete(key);
      m.set(key, { value, at: now() });
      while (m.size > max) m.delete(m.keys().next().value);
    },
    get size() { return m.size; },
  };
}
