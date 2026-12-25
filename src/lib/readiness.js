// Submission-readiness scan (Paperpal/Penelope/Manusights style):
// rule-based checks editors desk-reject on, plus DOI extraction for
// reference verification. Pure functions — tested.
import { CITED, citationsInside } from './claimStrength.js';

const CHECKS = [
  { id: 'abstract', name: 'Abstract present', test: (t) => /\babstract\b/i.test(t), fix: 'Add an abstract — most journals desk-reject without one.' },
  { id: 'keywords', name: 'Keywords listed', test: (t) => /\bkeywords?\b/i.test(t), fix: 'Add 3–6 keywords (MeSH terms help indexing).' },
  { id: 'ethics', name: 'Ethics approval statement', test: (t) => /ethic|institutional review|irb|approval (was|number)/i.test(t), fix: 'State the ethics committee and approval number, or why approval was not required.' },
  { id: 'consent', name: 'Informed consent statement', test: (t) => /informed consent|written consent|consent was obtained/i.test(t), fix: 'State how consent was obtained (or waived, and by whom).' },
  { id: 'funding', name: 'Funding statement', test: (t) => /funding|funded by|financial support|no funding/i.test(t), fix: 'Declare funding sources, or state there was none.' },
  { id: 'conflicts', name: 'Conflicts of interest declaration', test: (t) => /conflict|competing interest|declare/i.test(t), fix: 'Add a conflicts/competing-interests declaration.' },
  { id: 'contributions', name: 'Author contributions', test: (t) => /author contributions|contributed|conceptualization/i.test(t), fix: 'Add CRediT-style author contributions.' },
  { id: 'data', name: 'Data availability statement', test: (t) => /data availability|data are available|datasets.*available/i.test(t), fix: 'Add a data availability statement.' },
  { id: 'registration', name: 'Trial/protocol registration (if applicable)', test: (t) => /registered|registration|prospero|clinicaltrials|pactr|isrctn/i.test(t), fix: 'If a trial or systematic review, give the registration ID; if not applicable, this check can be ignored.' },
  { id: 'methods', name: 'Methods section', test: (t) => /\bmethods?\b|methodology/i.test(t), fix: 'A recognisable Methods section is required.' },
  { id: 'results', name: 'Results section', test: (t) => /\bresults?\b/i.test(t), fix: 'A recognisable Results section is required.' },
  { id: 'discussion', name: 'Discussion section', test: (t) => /\bdiscussion\b/i.test(t), fix: 'Add a Discussion interpreting findings against prior literature.' },
  { id: 'limitations', name: 'Limitations acknowledged', test: (t) => /limitation/i.test(t), fix: 'Reviewers trust authors who name their limitations.' },
  { id: 'references', name: 'Reference list', test: (t) => /\breferences\b/i.test(t), fix: 'Add a reference list in the journal style.' },
  { id: 'acknowledgements', name: 'Acknowledgements', test: (t) => /acknowledg/i.test(t), fix: 'Acknowledge contributors who are not authors (optional but expected).' },
];

export function readinessScan(text) {
  const checks = CHECKS.map((check) => ({ ...check, pass: check.test(text) }));
  const passed = checks.filter((c) => c.pass).length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return {
    checks,
    score: Math.round((passed / checks.length) * 100),
    words,
    deskRejectRisks: checks.filter((c) => !c.pass
      && ['abstract', 'ethics', 'methods', 'results', 'references'].includes(c.id)),
  };
}

/** Extract DOIs from a manuscript for reference verification. */
export function extractDois(text) {
  const matches = text.match(/10\.\d{4,9}\/[^\s"'<>\]]+/g) || [];
  return [...new Set(matches.map((d) => {
    let doi = d.replace(/[.,;]+$/, '');
    while (doi.endsWith(')') && (doi.match(/\)/g) || []).length > (doi.match(/\(/g) || []).length) {
      doi = doi.slice(0, -1);
    }
    return doi.toLowerCase();
  }))];
}

/** Sentences making factual claims with no citation marker (Writefull Cite idea). */
export function uncitedClaims(text) {
  const body = citationsInside(text.split(/\breferences\b/i)[0]);
  const sentences = body.split(/(?<=[.!?])\s+/).filter((s) => s.split(/\s+/).length >= 8);
  const claimSignals = /\b(studies|research|evidence|reported|shown|found|associated|increases?|reduces?|prevalence|mortality|risk of)\b/i;
  const cited = /\(\w+[^)]*\d{4}\)|\[\d[\d,\s\-–]*\]|et al/i;
  return sentences.filter((s) => claimSignals.test(s) && !cited.test(s) && !CITED.test(s)).slice(0, 12);
}

/** Claims worth a source: drops the study's own aims, table captions and any heading line stuck in front. */
export function claimsToCite(text) {
  return uncitedClaims(text)
    .filter((x) => !/\b(objectives?|aims?|aimed|this study|the present study|we|our)\b/i.test(x) && !/^(table|figure)/i.test(x.trim()))
    .map((x) => x.replace(/^[\s\S]*\n/, '').trim())
    .filter((x) => x.split(/\s+/).length >= 8);
}
