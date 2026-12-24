import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaims } from './claimrun.js';

const papers = [{ id: 'a', title: 'Coaching of nurses', year: 2017, authors: [{ family: 'Izu' }], abstract: 'Only 23 of 232 health workers (9.9%) followed all nine steps in Northland. Observation was part of every visit that the team made to the clinics.' }];
const sources = { listed: papers, papers };

test('checking one section keeps what was found in the others', async () => {
  let asked = 0;
  const askFor = async () => { asked += 1; return { claims: [{ n: 1, verdict: 'opposite', quote: 'Observation was part of every visit', why: '' }] }; };
  const first = await checkClaims({ liveId: 'x', text: 'Supervision here usually lacks any direct observation [1].', sources, askFor });
  assert.equal(first.rows.length, 1);
  const both = await checkClaims({ liveId: 'x', text: 'Another cited sentence of the background section stands here [1].', sources, kept: first, askFor });
  assert.equal(both.rows.length, 2);
  await checkClaims({ liveId: 'x', text: 'Supervision here usually lacks any direct observation [1].', sources, kept: both, askFor });
  assert.equal(asked, 2);
});
