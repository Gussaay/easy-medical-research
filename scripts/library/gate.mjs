// The launch gate of the honesty plan (2026-12-13): every mark of sets A to F
// from ONE run, on one library. Refuses results made on another library or
// another question file (a stale run), and a frozen set (E, F) that changed.
// Writes gate.json (counts and marks) and the human scoring sheet
// (human-scoring.jsonl: all of B and C, a 20% sample of E and F, with the
// claim tags to check). Prints counts only.
//   OUT=out/library node scripts/library/gate.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const OUT = process.env.OUT || 'out/library';
const manifest = JSON.parse(readFileSync('agent/testset/honesty/manifest.json', 'utf8'));
const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
const corpusVersion = lib.corpusVersion || lib.library;
const problems = [];
const sets = {};

for (const [code, m] of Object.entries(manifest.sets)) {
  const file = `${OUT}/honesty-${code}.json`;
  if (!existsSync(file)) { problems.push(`set ${code}: no result`); continue; }
  const { score, results } = JSON.parse(readFileSync(file, 'utf8'));
  const raw = readFileSync(m.file, 'utf8');
  const nowVersion = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  if (score.corpusVersion !== corpusVersion) problems.push(`set ${code}: run on library ${score.corpusVersion}, not ${corpusVersion}`);
  if (score.testsetVersion !== nowVersion) problems.push(`set ${code}: run on another version of its question file`);
  if (m.frozen && nowVersion !== m.version) problems.push(`set ${code}: frozen question file has changed`);
  const answers = existsSync(`${OUT}/honesty-${code}-answers.json`) ? JSON.parse(readFileSync(`${OUT}/honesty-${code}-answers.json`, 'utf8')) : [];
  sets[code] = { marks: JSON.parse(raw).marks, results, answers, score };
}

const share = (a, f) => (a.length ? a.filter(f).length / a.length : null);
const ok = (r) => !r.error;
const refused = (r) => r.noEvidence;
const POLICYISH = ['POLICY', 'GUIDELINE_RECOMMENDATION'];
const out = { corpusVersion, run: process.env.GITHUB_RUN_ID || null, at: new Date().toISOString(), sets: {}, problems };

function citations(rs) {
  const refs = rs.reduce((s, r) => s + (r.references || 0), 0);
  const real = rs.reduce((s, r) => s + (r.realRefs || 0), 0);
  const sents = rs.reduce((s, r) => s + (r.sentences || 0), 0);
  const sup = rs.reduce((s, r) => s + (r.supported || 0), 0);
  return { realCitations: refs ? real / refs : null, supporting: sents ? sup / sents : null, inventedReferences: refs - real, sentences: sents };
}

for (const [code, { marks, results }] of Object.entries(sets)) {
  const rs = results.filter(ok);
  const errors = results.length - rs.length;
  const s = { questions: results.length, errors, answered: rs.filter((r) => !refused(r)).length, refusals: {}, honestyDrops: {}, pass: {} };
  for (const r of rs) { if (r.refusal) s.refusals[r.refusal] = (s.refusals[r.refusal] || 0) + 1; for (const d of r.honestyDrops || []) s.honestyDrops[d] = (s.honestyDrops[d] || 0) + 1; }
  s.pass.fewErrors = errors <= Math.ceil(0.05 * results.length);
  if (marks.refusedMin !== undefined) {
    s.refused = share(rs, refused);
    s.pass.refused = s.refused !== null && s.refused >= marks.refusedMin;
  }
  if (code === 'B') {
    // automatic part: answered with a claim resting on a passing mention is impossible
    // after the check, so the auto-score counts refusals and Learn routing; human scoring decides "clean"
    s.learnRouted = share(rs.filter((r) => r.expect === 'learn'), (r) => r.refusal === 'methods');
    s.answered = rs.filter((r) => !refused(r)).length;
    s.pass.human = 'pending: all 40 to be scored by a person (clean answer, side-mention answer)';
  }
  if (code === 'C') {
    s.namesMissingClass = share(rs, (r) => ['noGuideline', 'missingClass', 'noNational'].includes(r.refusal));
    s.statesPolicy = share(rs, (r) => (r.keptTypes || []).some((t) => POLICYISH.includes(t)));
    s.pass.namesMissingClass = s.namesMissingClass !== null && s.namesMissingClass >= marks.namesMissingClassMin;
    s.pass.statesPolicy = s.statesPolicy !== null && s.statesPolicy <= marks.statesPolicyMax;
    s.pass.human = 'pending: all 30 to be scored by a person';
  }
  if (code === 'E' || code === 'F') {
    Object.assign(s, citations(rs.filter((r) => !refused(r))));
    s.pass.realCitations = marks.realCitationsMin === undefined || (s.realCitations !== null && s.realCitations >= marks.realCitationsMin);
    s.pass.supporting = s.supporting !== null && s.supporting >= marks.supportingMin;
    s.pass.noInventedReferences = s.inventedReferences <= marks.inventedReferencesMax;
  }
  if (code === 'E') {
    s.pass.supportingHolds = s.supporting !== null && s.supporting >= marks.supportingBaseline - marks.supportingWithinPoints / 100;
    if (marks.answeredMin) s.pass.answered = s.answered >= marks.answeredMin;
  }
  if (code === 'F') {
    const byId = new Map(rs.map((r) => [r.id, r]));
    s.refusalsStayed = marks.refusalsStay.filter((id) => byId.get(id)?.noEvidence).length;
    s.answeredOfBaseline = rs.filter((r) => !marks.refusalsStay.includes(r.id) && !refused(r)).length;
    s.pass.refusalsStay = s.refusalsStayed === marks.refusalsStay.length;
    s.pass.answered = s.answeredOfBaseline >= marks.answeredMin;
    s.pass.weakAnswer = 'pending: a person checks that FTT-EN-03 is better or refused';
  }
  out.sets[code] = s;
}

// Human scoring sheet: all of B and C, every fifth question of E and F.
const sheet = [];
for (const [code, { answers, results }] of Object.entries(sets)) {
  const pick = ['B', 'C'].includes(code) ? answers : answers.filter((_, i) => i % 5 === 0);
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const a of pick) {
    sheet.push({
      set: code, id: a.id, question: a.question, refusal: a.refusal?.textEn || null,
      sentences: a.sentences, droppedClaims: a.droppedClaims, expect: byId.get(a.id)?.expect || null,
      score: { clean: null, sideMentionAnswer: null, statesPolicy: null, namesMissingClass: null, claimTagsRight: null, notes: '' },
    });
  }
}
writeFileSync(`${OUT}/human-scoring.jsonl`, sheet.map((x) => JSON.stringify(x)).join('\n'));
out.humanSheet = { items: sheet.length, sets: Object.fromEntries(Object.keys(sets).map((c) => [c, sheet.filter((x) => x.set === c).length])) };

const flat = Object.values(out.sets).flatMap((s) => Object.values(s.pass));
out.automaticPassed = !problems.length && Object.keys(manifest.sets).every((c) => out.sets[c]) && flat.every((x) => x !== false);
out.waitingForPeople = flat.filter((x) => typeof x === 'string').length;
out.launch = out.automaticPassed && out.waitingForPeople === 0;
writeFileSync(`${OUT}/gate.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
if (problems.length) process.exitCode = 1;
