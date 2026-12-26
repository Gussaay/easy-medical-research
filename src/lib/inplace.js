// Keeps what was just done where it was: a list whose items leave as they are dealt with still shows
// each of them, in its old place, until the page is left. Pure.
/** seq: the ids shown last time, in order; now: the ids that are there; done: the ids dealt with. Returns the ids to show. */
export function inPlace(seq, now, done) {
  const out = [...now];
  const has = new Set(now);
  for (const id of done) {
    if (has.has(id)) continue;
    const at = seq.indexOf(id);
    let k = at - 1;
    while (k >= 0 && !out.includes(seq[k])) k -= 1;
    let j = at < 0 ? out.length : k >= 0 ? out.indexOf(seq[k]) + 1 : 0;
    if (at >= 0 && k < 0) { const after = seq.slice(at + 1).find((x) => out.includes(x)); if (after) j = out.indexOf(after); }
    out.splice(j, 0, id);
    has.add(id);
  }
  return out;
}
