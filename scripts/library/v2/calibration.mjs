// v2: judge calibration.
//
// A gate number is a claim about the judge as much as about the library. So the
// judge is calibrated first, on a frozen set of 20-30 citation judgments with the
// hard cases in it on purpose (a side mention, a partial support, a number that
// disagrees, a contradiction, an invented citation). The set is hashed; a second
// model on a different provider judges it independently; the agreement is
// reported overall and per verdict class, with Cohen's kappa.
//
// Below the agreed mark (85% raw agreement by default) every gate number is
// "uncalibrated" and cannot pass. The frozen set and its hash travel in every
// run report, so two runs' judges are comparable. Changing the judge model or
// prompt means re-running calibration.
import { createHash } from 'node:crypto';

export const CALIBRATION_MIN = 0.85;
export const SUPPORTS = 'supports';
export const DOES_NOT = 'does_not_support';

/** The hash of a frozen calibration set: the questions and their reference verdicts. */
export function setHash(set) {
  const items = (set?.items || []).map((i) => ({ id: i.id, claim: i.claim, passage: i.passage, verdict: i.verdict, kind: i.kind || '' }));
  return createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16);
}

const pct = (k, n) => (n ? Math.round((k / n) * 10000) / 10000 : null);

/**
 * Agreement between two judges on the same frozen items.
 * items: [{ id, kind, verdict, primary, second }] with verdicts 'supports' | 'does_not_support'.
 * -> { n, agreement, kappa, perClass, disagreements, judges }
 */
export function judgeAgreement(items = []) {
  const n = items.length;
  if (!n) return { n: 0, agreement: null, kappa: null, perClass: {}, disagreements: [] };
  const agree = items.filter((i) => i.primary === i.second).length;
  // Cohen's kappa over the two classes; null when one class is absent from both judges
  const classes = [SUPPORTS, DOES_NOT];
  const p1 = Object.fromEntries(classes.map((c) => [c, items.filter((i) => i.primary === c).length / n]));
  const p2 = Object.fromEntries(classes.map((c) => [c, items.filter((i) => i.second === c).length / n]));
  const pe = classes.reduce((s, c) => s + p1[c] * p2[c], 0);
  const po = agree / n;
  const kappa = pe === 1 ? null : Math.round(((po - pe) / (1 - pe)) * 10000) / 10000;
  const perClass = {};
  for (const c of classes) {
    const rows = items.filter((i) => i.verdict === c);
    perClass[c] = { n: rows.length, agreement: pct(rows.filter((i) => i.primary === i.second).length, rows.length) };
  }
  // by the kind of hard case, which is what tells a person where the judges split
  const byKind = {};
  for (const i of items) {
    const k = i.kind || 'plain';
    byKind[k] = byKind[k] || { n: 0, agreement: 0 };
    byKind[k].n += 1;
    if (i.primary === i.second) byKind[k].agreement += 1;
  }
  for (const k of Object.keys(byKind)) byKind[k].agreement = pct(byKind[k].agreement, byKind[k].n);
  return {
    n,
    agreement: pct(agree, n),
    kappa,
    perClass,
    byKind,
    disagreements: items.filter((i) => i.primary !== i.second).map((i) => ({ id: i.id, kind: i.kind || '', verdict: i.verdict, primary: i.primary, second: i.second })),
  };
}

/**
 * What a run may claim. A gate number is reported only with its calibration
 * beside it; below the mark, or with no calibration at all, it cannot pass.
 * report: the judge-calibration report written by calibrate.mjs, or null.
 */
export function calibrationState(report, { min = CALIBRATION_MIN, expectedHash = null } = {}) {
  if (!report) return { calibrated: false, agreement: null, kappa: null, min, reason: 'no judge calibration in this run' };
  if (expectedHash && report.hash && report.hash !== expectedHash) {
    return { calibrated: false, agreement: report.agreement ?? null, kappa: report.kappa ?? null, min, reason: `calibration is for set ${report.hash}, not ${expectedHash}` };
  }
  const agreement = typeof report.agreement === 'number' ? report.agreement : null;
  if (agreement === null) return { calibrated: false, agreement: null, kappa: report.kappa ?? null, min, reason: 'calibration report carries no agreement' };
  if (agreement < min) return { calibrated: false, agreement, kappa: report.kappa ?? null, min, reason: `judges agree on ${(agreement * 100).toFixed(1)}%, below the ${(min * 100).toFixed(0)}% mark` };
  return { calibrated: true, agreement, kappa: report.kappa ?? null, min, reason: '' };
}

/** The line printed beside every gate number. */
export function calibrationNote(state) {
  if (!state) return 'uncalibrated: no judge calibration';
  if (!state.calibrated) return `uncalibrated: ${state.reason}`;
  const k = state.kappa === null || state.kappa === undefined ? 'kappa n/a' : `kappa ${state.kappa}`;
  return `calibrated: judges agree ${(state.agreement * 100).toFixed(1)}% (${k})`;
}
