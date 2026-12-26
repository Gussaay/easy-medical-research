// The bands of the sections: one blue in light steps (Dr Qusay, 26 Dec), as on Easy Science of MCH in shape. Text on them is always dark.
export const PASTELS = ['#cfe2f5', '#ddebf7', '#c3dbf2', '#d5e6f8', '#e3eefa', '#cbdff0', '#d9e8f3', '#bfd8ef'];

/** The band for the i-th block, or for a name when there is no order. */
export function pastel(i) {
  if (typeof i === 'number') return PASTELS[((i % PASTELS.length) + PASTELS.length) % PASTELS.length];
  let h = 0;
  for (const ch of String(i || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PASTELS[h % PASTELS.length];
}
