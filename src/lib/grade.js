// GRADE certainty: where a body of evidence starts, and where it lands after the four
// downgrades.
//
// The starting point is High for a randomised trial and Low for everything else. The
// classifier must read the design it is given, not look for the letters "rct" or
// "random" anywhere in it: "Non-randomised cohort", "non-randomized" and
// "quasi-randomised" all contain that text and none of them is a randomised trial. A
// certainty two grades too high is the kind of error a reviewer catches and a reader
// does not, so an unrecognised design is treated as Low rather than High: the tool
// never claims high certainty for a design it cannot name.
const NOT_RCT = /non[-\s]?randomi[sz]ed|quasi[-\s]?randomi[sz]ed|observational|cohort|case[-\s]?control|cross[-\s]?sectional|before[-\s]?after|interrupted\s+time|registry|retrospective|prospective|survey/i;
const RCT = /randomi[sz]ed|randomi[sz]ation|\brct\b/i;

export const CERTAINTY = ['Very low', 'Low', 'Moderate', 'High'];
export const DOWNGRADES = ['rob', 'inconsistency', 'indirectness', 'imprecision'];

/** 4 for a randomised trial, 2 for any other design, null when no design is given. */
export function startGrade(design) {
  const d = String(design || '').trim();
  if (!d) return null;
  if (NOT_RCT.test(d)) return 2;
  if (RCT.test(d)) return 4;
  return 2;
}

/** How many of the four domains are judged serious. "Not serious" is not a downgrade. */
export function downgradeCount(row) {
  return DOWNGRADES.filter((k) => {
    const v = String(row?.[k] || '');
    return /serious/i.test(v) && !/not\s+serious/i.test(v);
  }).length;
}

/**
 * The certainty for one row, or null when the row has not been rated yet: a blank row
 * claims nothing, because "High" on an empty line reads as a judgement nobody made.
 */
export function certaintyOf(row) {
  const start = startGrade(row?.design);
  if (start == null) return null;
  if (!String(row?.outcome || '').trim()) return null;
  const at = Math.max(0, Math.min(3, start - downgradeCount(row) - 1));
  return CERTAINTY[at];
}
