// JSON lines without one giant string. V8 caps a string near 512 MB, and a 1.2M-passage
// library (phase 1, 24 Dec 2026) is about 1.8 GB of JSON lines, so `buf.toString().split`
// stops working well before that size. These read a Buffer line by line and write gzip in
// chunks; the files are the same as before.
import { gzipSync } from 'node:zlib';

/** Every non-empty line of a Buffer, parsed. */
export function parseJsonl(buf) {
  const out = [];
  let at = 0;
  while (at < buf.length) {
    let end = buf.indexOf(10, at);
    if (end < 0) end = buf.length;
    if (end > at) {
      const line = buf.toString('utf8', at, end);
      if (line.trim()) out.push(JSON.parse(line));
    }
    at = end + 1;
  }
  return out;
}

/** gzip of lines (strings or objects), newline-joined, built from buffers not one string. */
export function gzipJsonl(items, { trailingNewline = false } = {}) {
  const parts = [];
  const nl = Buffer.from('\n');
  items.forEach((x, i) => {
    if (i) parts.push(nl);
    parts.push(Buffer.from(typeof x === 'string' ? x : JSON.stringify(x), 'utf8'));
  });
  if (trailingNewline && items.length) parts.push(nl);
  return gzipSync(Buffer.concat(parts));
}
