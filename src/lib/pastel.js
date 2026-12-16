// The pastel bands of Easy Science of MCH, in their order. Text on them is always dark.
export const PASTELS = ['#ffd166', '#9ad7e8', '#c7e9b0', '#ffb4a8', '#e3d4ff', '#ffe0b8', '#b8e6d9', '#f9c6e0'];

/** The band for the i-th block, or for a name when there is no order. */
export function pastel(i) {
  if (typeof i === 'number') return PASTELS[((i % PASTELS.length) + PASTELS.length) % PASTELS.length];
  let h = 0;
  for (const ch of String(i || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PASTELS[h % PASTELS.length];
}
