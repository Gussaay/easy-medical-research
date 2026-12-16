// Every block band is the one light blue of the theme: three colours only (blue, red for
// numbers, yellow for notes), Dr Qusay 16 Dec. The index stays so callers need not change.
export const BAND = 'var(--band)';

/** The band for the i-th block, or for a named block: the same blue for all. */
export function pastel() {
  return BAND;
}
