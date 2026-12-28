import test from 'node:test';
import assert from 'node:assert/strict';
import { searchLibrary, askLibrary } from './agent.js';
import { onFreeAiAsk, answerFreeAiAsk } from './aiconsent.js';
import { setStore } from './store.js';
import { textConsentIssue as agentIssue } from '../../agent-functions/core/privacy.js';
import { textConsentIssue as sharedIssue } from '../../functions/aiPrivacy.js';
import { generateVoxcpmPodcast } from './voxcpmTts.js';
import { safeRewrite } from './textEngine.js';

test('actual library search/answer entrypoints deny egress until a scoped yes', async () => {
  setStore('account', { uid: 'synthetic-a', role: 'researcher', status: 'active' });
  const sent = [];
  const transport = async (name, data) => { sent.push({ name, data }); return { passages: [], papers: {}, library: 'synthetic' }; };
  const question = 'How does neonatal pneumonia affect mortality?';
  await assert.rejects(searchLibrary(question, { transport }), (e) => e.reason === 'data-consent-required');
  await assert.rejects(askLibrary(question, { tier: 2, transport }), (e) => e.reason === 'data-consent-required');
  await assert.rejects(searchLibrary('Pneumonia, patient_name: synthetic-Fake-Name', { transport }), (e) => e.reason === 'patient-data');
  assert.equal(sent.length, 0);
  const off = onFreeAiAsk((q) => { if (q) { assert.equal(q.channel, 'library'); answerFreeAiAsk('yes'); } });
  try {
    await searchLibrary(question, { transport });
    await askLibrary(question, { tier: 2, transport });
  } finally { off(); }
  assert.deepEqual(sent.map(x => [x.name, x.data.dataConsent]), [['agentSearch', true], ['agentAsk', true]]);
  await assert.rejects(searchLibrary(question, { transport }), /not approved/);
});

test('cancellation and account switch while deciding prevent library transfer', async () => {
  let asked = null;
  const off = onFreeAiAsk(q => { asked = q; });
  let calls = 0;
  const transport = async () => { calls++; return {}; };
  const q = 'neonatal pneumonia outcomes';
  setStore('account', { uid: 'a', role: 'researcher', status: 'active' });
  const controller = new AbortController();
  try {
    const p = searchLibrary(q, { transport, signal: controller.signal });
    assert.ok(asked); controller.abort(); answerFreeAiAsk('yes');
    await assert.rejects(p, /not approved/);
    const p2 = searchLibrary(q, { transport });
    assert.ok(asked); setStore('account', { uid: 'b', role: 'researcher', status: 'active' }); answerFreeAiAsk('yes');
    await assert.rejects(p2, /not approved/);
    assert.equal(calls, 0);
  } finally { off(); }
});

test('identifier and consent contract matches both deployed codebases', () => {
  for (const [text, yes] of [
    ['synthetic neonatal cohort, 60 infants', true],
    ['synthetic neonatal cohort', false],
    ['MRN: synthetic-fake-123', true],
    ['patient_name,age\nexample,3', true],
    ['DOB: 2000-01-01', true],
    ['اسم المريض: مثال', true],
    ['رقم الملف: ١٢٣', true],
    ['', true],
  ]) assert.deepEqual(agentIssue(text, yes), sharedIssue(text, yes));
});

test('VoxCPM refusal happens before file upload', async () => {
  setStore('account', { uid: 'tts-test', role: 'researcher', status: 'active' });
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('Never send'); };
  try {
    await assert.rejects(generateVoxcpmPodcast('Synthetic dialogue.', { refFile: new Blob(['fake']), promptText: 'Synthetic.' }), /not approved/);
    await assert.rejects(generateVoxcpmPodcast('MRN: fake-alpha-123', { refFile: new Blob(['fake']), promptText: 'Synthetic.' }), /identifiable patient/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = old; }
});

test('clinical direction and status cannot be silently reversed during paraphrase', () => {
  assert.equal(safeRewrite('The exposure was associated with higher mortality in newborns.', 'The exposure was associated with lower mortality in newborns.'), false);
  assert.equal(safeRewrite('The intervention appeared ineffective in this population.', 'The intervention appeared effective in this population.'), false);
});
