// Which papers the library may hold. Commercial-use licences only, whether or
// not the app ever charges: CC0, CC BY, CC BY-SA, CC BY-ND (and public
// domain). CC BY-ND papers give their abstract only, and their quotes are
// shown in English only, because a translation counts as a changed version.

/** A licence string or URL -> 'cc0' | 'cc-by' | 'cc-by-sa' | 'cc-by-nd' | 'cc-by-nc…' | 'pd' | 'other' | 'unknown'. */
export function licenceCode(...values) {
  for (const v of values) {
    const s = String(v || '').toLowerCase().replace(/[_\s]+/g, '-');
    if (!s) continue;
    if (/publicdomain\/zero|cc0|cc-zero/.test(s)) return 'cc0';
    if (/publicdomain\/mark|public-domain/.test(s)) return 'pd';
    const url = s.match(/creativecommons\.org\/licenses\/([a-z-]+)/);
    const code = url ? `cc-${url[1]}` : (s.match(/cc-?(by(?:-(?:nc|sa|nd))*)/) || [])[1] ? `cc-${s.match(/cc-?(by(?:-(?:nc|sa|nd))*)/)[1]}` : '';
    if (code) return code.replace(/-+$/, '');
    if (/creative-commons-attribution/.test(s)) {
      const nc = /non-?commercial/.test(s);
      const nd = /no-?deriv/.test(s);
      const sa = /share-?alike/.test(s);
      return `cc-by${nc ? '-nc' : ''}${sa ? '-sa' : ''}${nd ? '-nd' : ''}`;
    }
    if (s.length) return 'other';
  }
  return 'unknown';
}

export const COMMERCIAL = new Set(['cc0', 'pd', 'cc-by', 'cc-by-sa', 'cc-by-nd']);

/** What the library may do with a paper under this licence. */
export function licencePolicy(code) {
  if (!COMMERCIAL.has(code)) return { keep: false, abstractOnly: false, translate: false };
  const nd = code === 'cc-by-nd';
  return { keep: true, abstractOnly: nd, translate: !nd };
}
