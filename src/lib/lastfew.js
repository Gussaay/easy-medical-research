// Keeps the last few answers of a pure function that reads a whole paper. Opening one page asks for the
// sections of the same text dozens of times, and each reading held the screen (Dr Qusay, 26 Dec 2026:
// "smooth navigation without freeze or hanging"). Pure.
/** fn(...args), remembered for the last `n` sets of arguments; args are compared as they are. give: what a caller receives, when it may change it. */
export function lastFew(fn, n = 4, give = (x) => x) {
  let kept = [];
  return (...args) => {
    const at = kept.findIndex((k) => k.args.length === args.length && k.args.every((a, i) => a === args[i]));
    const hit = at >= 0 ? kept[at] : { args, out: fn(...args) };
    if (at !== 0) kept = [hit, ...kept.filter((k) => k !== hit)].slice(0, n);
    return give(hit.out);
  };
}

/** fn(doc), remembered for as long as that document's paragraphs are in use. A document is never changed in place: each edit makes a new one. */
export function perDoc(fn, give = (x) => x) {
  const kept = new WeakMap();
  return (doc) => {
    const paras = doc?.paras;
    if (!paras) return fn(doc);
    if (!kept.has(paras)) kept.set(paras, fn(doc));
    return give(kept.get(paras));
  };
}
