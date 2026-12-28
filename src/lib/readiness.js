// Submission-readiness scan (Paperpal/Penelope/Manusights style):
// rule-based checks editors desk-reject on, plus DOI extraction for
// reference verification. Pure functions — tested.
import { paperNeeds } from './claimneeds.js';
import { bodyLines, statementsIn, needsRegistration } from './papertext.js';
import { splitSections, detectDesign, documentKind } from './manuscript.js';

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

export function readinessScan(text, { sections = null, designId = undefined, kind = '' } = {}) {
  const t = String(text || '');
  const own = bodyLines(t);
  const parts = sections || splitSections(t);
  const design = designId === undefined ? detectDesign(own)?.id : designId;
  const stage = kind || documentKind(t, parts);
  const statements = statementsIn(t);
  const sectionIds = new Set(['abstract','keywords','methods','results','discussion','limitations','references']);
  const notExpectedInProposal = new Set(['results','discussion','limitations','contributions','data','acknowledgements','abstract','keywords']);
  const checks = CHECKS.filter(c => c.id !== 'registration' || needsRegistration(design))
    .filter(c => stage !== 'proposal' || !notExpectedInProposal.has(c.id))
    .filter(c => c.id !== 'acknowledgements') // optional, excluded from the denominator
    .filter(c => design !== 'sr' || !['ethics', 'consent'].includes(c.id)) // verify journal requirements separately
    .map(check => {
      const id = check.id;
      const pass = Object.hasOwn(statements, id) ? statements[id]
        : sectionIds.has(id) ? (Boolean(String(parts[id] || '').trim()) || (id === 'limitations' && /limitations? (?:include|were|was)|(?:study|research) (?:has|had) (?:some |several )?limitations?|limited by/i.test(parts.discussion || '')))
        : check.test(own);
      return { ...check, pass };
    });
  const passed = checks.filter(c => c.pass).length;
  const words = t.trim().split(/\s+/).filter(Boolean).length;
  return {
    checks, passed, total: checks.length,
    score: checks.length ? Math.round(passed / checks.length * 100) : 0,
    words,
    deskRejectRisks: checks.filter(c => !c.pass && ['abstract', 'ethics', 'methods', 'results', 'references'].includes(c.id)),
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
  return paperNeeds(text).slice(0, 12).map((c) => c.text);
}
