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

/**
 * What the library may do with a paper under this licence, in a licence mode.
 * The default is the strict mode ("open"): a caller that does not say which mode
 * it is in gets the public-release rule, never the wider one.
 */
export function licencePolicy(code, mode = 'open') {
  if (mode === 'all') {
    const nd = code === 'cc-by-nd';
    return { keep: true, abstractOnly: nd, translate: !nd };
  }
  if (!COMMERCIAL.has(code)) return { keep: false, abstractOnly: false, translate: false };
  const nd = code === 'cc-by-nd';
  return { keep: true, abstractOnly: nd, translate: !nd };
}

// v2 (owner, 17 Dec 2026): every source and every passage carries `licence` and
// `servable`. The library holds more than it serves.
//
//   mode "all"   personal phase: no users, no payment, so everything in the
//                library is servable. The licence is still written on every
//                record, and the pending-licence list is printed in every run.
//   mode "open"  before any public or paid release: only commercial-use open
//                licences (CC0, public domain, CC BY, CC BY-SA, CC BY-ND) are
//                servable. One switch, no rebuild: the stored `servable` flag is
//                what retrieval filters on, and licence-mode.mjs flips it.
//
// The mode is never guessed: a build that does not name it stops.
export const LICENCE_MODES = ['all', 'open'];

/** The build's licence mode, from LIBRARY_LICENCE_MODE. Throws when it is not named. */
export function licenceMode(value = process.env.LIBRARY_LICENCE_MODE) {
  const v = String(value || '').trim().toLowerCase();
  if (!LICENCE_MODES.includes(v)) throw new Error(`LIBRARY_LICENCE_MODE must be one of ${LICENCE_MODES.join(', ')}; got "${value ?? ''}"`);
  return v;
}

/** May this licence code be served under this mode? */
export function servableFor(code, mode = 'all') {
  if (mode === 'open') return COMMERCIAL.has(code);
  return true;
}

/** What the library may do with a paper: keep it, serve it, quote it, translate it. */
export function licenceUse(code, mode = 'open') {
  const policy = licencePolicy(code, mode);
  return { ...policy, servable: policy.keep ? servableFor(code, mode) : false };
}

/** Codes that are not commercial-use open: the pending-licence list a run prints. */
export function pendingLicence(codes = []) {
  const list = Array.isArray(codes) ? codes : Object.keys(codes);
  const counts = {};
  for (const c of list) if (!COMMERCIAL.has(c)) counts[c] = (counts[c] || 0) + 1;
  return { codes: Object.keys(counts).sort(), counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}
