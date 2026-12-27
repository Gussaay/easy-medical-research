import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SERVICES, STATUSES, buildRequest, canCancel, missingIn, questionsFor, readRequest, serviceById, sortRequests, whatsappNumber } from './services.js';

const me = { uid: 'u1', email: 'u1@x.org', name: 'U One' };

test('the four services asked for are there, in that order', () => {
  assert.deepEqual(SERVICES.map((s) => s.en), ['Write a proposal', 'Collect and analyse data', 'Revise a thesis', 'Publish a thesis']);
  for (const s of SERVICES) for (const q of s.ask) assert.ok(q.en && q.ar, `${s.id}.${q.id}`);
});

test('a WhatsApp number needs its country code', () => {
  assert.equal(whatsappNumber('+249 912 345 678'), '249912345678');
  assert.equal(whatsappNumber('00249912345678'), '249912345678');
  assert.equal(whatsappNumber('+٢٤٩٩١٢٣٤٥٦٧٨'), '249912345678');
  assert.equal(whatsappNumber('0912345678'), '');
  assert.equal(whatsappNumber(''), '');
});

test('a request says what is missing, and a phone is only needed for WhatsApp', () => {
  const s = serviceById('revise');
  assert.deepEqual(Object.keys(missingIn(s, {})), ['topic', 'parts', 'phone']);
  assert.deepEqual(missingIn(s, { answers: { topic: 'T', parts: ['language'] }, by: 'email' }), {});
  assert.ok(missingIn(s, { answers: { topic: '  ', parts: [] }, by: 'email' }).parts);
});

test('a question that no longer applies is not asked and its answer is not sent', () => {
  const s = serviceById('data');
  const answers = { topic: 'T', work: 'analyse', place: 'Khartoum' };
  assert.ok(!questionsFor(s, answers).some((q) => q.id === 'place'));
  assert.deepEqual(buildRequest(s, { answers }, me).answers, { topic: 'T', work: 'analyse' });
});

test('a sent request reads back in words, in both languages', () => {
  const r = buildRequest(serviceById('revise'), { answers: { topic: 'Growth', parts: ['language', 'layout'] }, deadline: '2027-02-01' }, me);
  assert.deepEqual(readRequest(r), [['What is the title of your thesis?', 'Growth'], ['What should we revise?', 'Language, Layout'], ['Needed by', '2027-02-01']]);
  assert.equal(readRequest(r, true)[1][1], 'اللغة، التنسيق');
  assert.deepEqual(readRequest({ service: 'gone' }), []);
});

test('only a request whose work has not begun can be cancelled', () => {
  assert.deepEqual(STATUSES.filter((s) => canCancel({ status: s.id })).map((s) => s.id), ['new', 'talking']);
});

test('the team sees what waits for an answer first', () => {
  const list = [{ id: 'a', status: 'done', at: 9 }, { id: 'b', status: 'new', at: 1 }, { id: 'c', status: 'working', at: 5 }];
  assert.deepEqual(sortRequests(list, true).map((r) => r.id), ['b', 'c', 'a']);
  assert.deepEqual(sortRequests(list).map((r) => r.id), ['a', 'c', 'b']);
});

test('the security rules know the same fields and states as the app', () => {
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8').split('match /serviceRequests/')[1].split('match /')[0];
  for (const k of Object.keys(buildRequest(SERVICES[0], {}, me))) assert.ok(rules.includes(`'${k}'`), k);
  for (const s of STATUSES) assert.ok(rules.includes(`'${s.id}'`), s.id);
  for (const s of SERVICES) assert.ok(rules.includes(`'${s.id}'`), s.id);
});
