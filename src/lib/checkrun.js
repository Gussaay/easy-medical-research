// The two heavy jobs of "Check my document": reading the whole paper, and putting many suggestions in
// with the paper read again after each round. They run in a worker (checkworker.js), so the screen never
// waits for them (phone test, 26 Dec 2026: "click some button … make the app freeze"). Pure.
import { oneCheck } from './onecheck.js';
import { docText } from './tracked.js';
import { scopusHit } from './scopushit.js';
import { closeCopies } from './closecopy.js';
import { similarityReport } from './similarityReport.js';
import { correctionsOf } from './datatests.js';
import { addAllThrough, lookFirst, readyToAdd } from './addfinding.js';

const read = ({ scopus = null, ...input }, doc = input.doc, text = input.text) => oneCheck({ ...input, doc, text, scopusHit: scopus ? (r) => scopusHit(scopus, r) : null });

export const JOBS = {
  check: (input) => read(input),
  /** What the data no longer support of the paper's results (datatests.js). */
  corrections: correctionsOf,
  /** The paper beside the sources read for it: the report, and each cited sentence beside its reference. */
  compare: ({ draft, body, sources, filters }) => ({
    report: similarityReport(draft, sources, { minMatchWords: 8, excludeQuotes: filters.quotes, excludeMethods: filters.methods }),
    copies: closeCopies(body, sources.filter((s) => s.from === 'ref')),
  }),
  /** list: findings to put in; whole: read again after each round and go on with what is ready then. */
  add: ({ input, doc, list, whole = false, look = false }) => {
    const pick = look ? lookFirst : readyToAdd;
    const lines = new Set(list.map((f) => f.line));
    const again = whole ? (d) => read(input, d, docText(d)).findings.filter((f) => lines.has(f.line)) : null;
    const out = addAllThrough(doc, list, again, 3, pick);
    return { doc: out.doc, done: out.done, failed: out.failed.map((f) => f.id) };
  },
};
