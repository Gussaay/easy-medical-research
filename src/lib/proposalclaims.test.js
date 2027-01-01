import test from 'node:test';
import assert from 'node:assert/strict';
import { claimFlags, claimPrompt, claimVerdicts, citedClaims, ruleFlags, saysNothingKnown, takeCitationOff, takeSentenceOut, uncheckedClaims, unreadClaims, withoutAbsenceCitations } from './proposalclaims.js';

const papers = [
  { id: 'a', title: 'Coaching of nurses in Northland', year: 2017, authors: [{ family: 'Izu' }], abstract: 'Only 23 of 232 health workers (9.9%) followed all nine steps in Northland. Guideline difficulty and drug shortages were linked to poor adherence in the clinics we visited.' },
  { id: 'b', title: 'Supervision with observation', year: 2020, authors: [{ family: 'Abay' }], abstract: 'Training with weekly supportive supervision, direct observation and feedback raised complete protocol use from 37.8% to 79.8% over the study period in one hospital.' },
];
const src = { listed: papers, papers };

test('a statement that evidence is missing is recognised, and a finding is not', () => {
  for (const s of ['No study has tested mentorship in Southland [1].', 'A comparison at six months is missing [1].', 'Mentorship has not been compared with routine supervision here [2].', 'Evidence from Southland remains limited [1, 2].', 'Whether it lasts is unknown [1].', 'Few randomised trials exist [2].', 'Little is known about nurses in the south [1].']) assert.ok(saysNothingKnown(s), s);
  for (const s of ['Only 9.9% followed all nine steps [1].', 'Supervision raised protocol use [2].', 'No child died in either arm [2].', 'The drug was not available in 12 clinics [1].']) assert.ok(!saysNothingKnown(s), s);
});

test('the rules flag a citation on what is missing, and a number the paper does not hold', () => {
  const text = '### What is known\n\nOnly 23 of 232 health workers (9.9%) followed all nine steps [1]. No study has tested mentorship in Southland [1,2]. Supervision raised use from 37.8% to 91.5% [2].';
  assert.equal(citedClaims(text, src).length, 3);
  assert.deepEqual(ruleFlags(text, src).map((f) => [f.kind, f.detail]), [['absence', ''], ['numbers', '91.5']]);
  const off = withoutAbsenceCitations(text, src);
  assert.equal(off.taken, 1);
  assert.match(off.text, /in Southland\. Supervision/);
});

test('a verdict counts only with the abstract\'s own words, and shows while the sentence stands', () => {
  const text = 'Supervision in most programmes lacks direct observation of the health worker [2]. Guideline difficulty was linked to poor adherence in the clinics [1].';
  const claims = citedClaims(text, src);
  assert.match(claimPrompt(claims), /cites P1\]/);
  const rows = claimVerdicts({ claims: [{ n: 1, verdict: 'opposite', quote: 'weekly supportive supervision, direct observation and feedback', why: 'It shows supervision with observation.' }, { n: 2, verdict: 'supports', quote: 'words that are not there at all' }] }, claims);
  assert.deepEqual(rows.map((r) => r.verdict), ['opposite', 'unread']);
  const flags = claimFlags(text, src, { rows });
  assert.equal(flags.length, 1); assert.equal(flags[0].verdict, 'opposite');
  // The one that could not be compared was asked about: it is said so, and the button does not stay for it (25 Dec 2026).
  assert.equal(uncheckedClaims(text, src, { rows }), 0); assert.equal(unreadClaims(text, src, { rows }), 1);
  assert.equal(claimFlags(text, src, { rows, ok: [claims[0].text] }).length, 0);
  assert.equal(claimFlags(takeSentenceOut(text, claims[0].text), src, { rows }).length, 0);
  assert.match(takeCitationOff(text, claims[0].text), /health worker\. Guideline/);
});

test('positive finding and a scope inference are checked separately; the citation is not removed', async () => {
  const {splitGapClaim,gapClaimDetails}=await import('./proposalclaims.js');
  const s='The audit focused on selected cases and suggested improvements, but it does not provide systematic protocol adherence data [1].';
  const split=splitGapClaim(s);
  assert.ok(split);
  assert.match(split.finding,/selected cases/);
  assert.match(split.gap,/protocol adherence/);
  const claims=citedClaims(s,src);
  const prompt=claimPrompt(claims);
  // The research gap must not be sent as if a finding of the paper.
  assert.match(prompt,/audit focused on selected cases/);
  assert.doesNotMatch(prompt,/does not provide systematic protocol adherence data/);
  const rows=claimVerdicts({claims:[{n:1,verdict:'supports',quote:'Only 23 of 232 health workers (9.9%) followed all nine steps',why:'Selected cases.'}]},claims);
  assert.equal(rows[0].verdict,'supports');
  assert.equal(gapClaimDetails(s,src,{rows})[0].verdict,'supports');
  assert.equal(withoutAbsenceCitations(s,src).text,s);
  assert.equal(checkedGapIsNotClinicalNegation(splitGapClaim),true);
  assert.equal(splitGapClaim('The group improved symptoms, but it did not reduce mortality [1].'),null);
  assert.equal(uncheckedClaims(s,src,{rows:[{text:s,verdict:'partly',quote:'old cache'}]}),1);
});
function checkedGapIsNotClinicalNegation(split) {return split('The treatment improved symptoms, but there was no reduction in mortality [1].')===null;}

test('unverified results identify the exact sentence, source and reason',async()=>{
  const {unreadClaimDetails}=await import('./proposalclaims.js');
  const text='Guideline difficulty was linked to poor adherence in the clinics [1].';
  const c=citedClaims(text,src);
  const rows=claimVerdicts({claims:[{n:1,verdict:'supports',quote:'A made-up quotation that is not in the evidence'}]},c);
  const problems=unreadClaimDetails(text,src,{rows});
  assert.equal(problems[0].text,text);
  assert.equal(problems[0].papers[0].id,'a');
  assert.equal(problems[0].reason,'unverified-quote');
  assert.equal(claimVerdicts({},c)[0].reason,'missing-verdict');
  assert.equal(uncheckedClaims(text,{listed:[papers[1]],papers},{rows}),1);
});
