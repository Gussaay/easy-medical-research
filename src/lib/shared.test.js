// The readings and verdicts a person's account holds, tested on their own
// (developer review, 17 Dec 2026): the same paper gives the same reading on
// every device, a reading shown from a kept record is a replay, and a verdict
// always carries the date it was checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECK_AGAIN, READ_AGAIN, dayLabel, fingerprint, keptVerdictWords, mergeRecords, pickReading, pruneRecords,
  readWords, readingStamp, readingStoreKey, recordOf, recordTime, replayWords, verdictKey, verdictStamp,
  verdictsToDrop, withRecord, withoutRecords,
} from './shared.js';

const KEY = 'review2.r0:8-abc';
const read = (text, at, model = 'gemini-3.5-flash', extra = {}) => ({
  text, at: Date.parse(at), provider: 'gemini', model, version: 2, round: 0, projectId: 'p1', ...extra,
});

test('a reading kept on the phone is the reading the computer shows', () => {
  const phone = withRecord({}, KEY, read('{"summary":"six sections"}', '2026-12-17T09:30:00Z'));
  // The phone saves to the account; the computer pulls that value and shows it.
  const account = mergeRecords({}, phone);
  const computer = mergeRecords({}, JSON.parse(JSON.stringify(account)));
  const hit = pickReading(computer, {}, KEY);
  assert.ok(hit);
  assert.equal(hit.record.text, '{"summary":"six sections"}');
  assert.equal(hit.from, 'account');
  assert.equal(hit.replay, true);
  assert.equal(hit.record.model, 'gemini-3.5-flash');
});

test('a replay is labelled with the model and the date it was read', () => {
  const record = read('{"summary":"x"}', '2026-12-17T09:30:00Z');
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(readingStamp(record, { now }), 'read by gemini-3.5-flash on 17 Dec');
  assert.equal(readingStamp({ at: record.at }, { now }), 'read on 17 Dec');
  assert.equal(readingStamp({}, { now }), '');
  assert.equal(readingStamp(read('x', '2025-12-17T09:30:00Z'), { now }), 'read by gemini-3.5-flash on 17 Dec 2025');
});

test('the account copy is the source of truth; the device copy is only used when the account has none', () => {
  const account = { [KEY]: read('from the account', '2026-12-17T09:30:00Z') };
  const device = { [KEY]: read('from the device', '2026-12-18T09:30:00Z', 'gemini-3.5-flash-lite') };
  const hit = pickReading(account, device, KEY);
  assert.equal(hit.record.text, 'from the account');
  assert.equal(hit.from, 'account');
  const offline = pickReading({}, device, KEY);
  assert.equal(offline.record.text, 'from the device');
  assert.equal(offline.from, 'device');
  assert.equal(offline.replay, true);
  assert.equal(pickReading({}, {}, KEY), null);
});

test('two devices that both read keep both readings, and a key both have keeps the newer', () => {
  const a = withRecord({}, 'k1', read('a', '2026-12-17T09:00:00Z'));
  const b = withRecord({}, 'k2', read('b', '2026-12-17T10:00:00Z'));
  const both = mergeRecords(a, b);
  assert.deepEqual(Object.keys(both).sort(), ['k1', 'k2']);
  const older = withRecord({}, 'k1', read('older', '2026-12-17T08:00:00Z'));
  const newer = withRecord({}, 'k1', read('newer', '2026-12-17T11:00:00Z'));
  assert.equal(mergeRecords(older, newer).k1.text, 'newer');
  assert.equal(mergeRecords(newer, older).k1.text, 'newer');
  assert.deepEqual(mergeRecords({}, {}), {});
});

test('a reading is kept per project, and the oldest go first', () => {
  assert.equal(readingStoreKey('p1'), 'readings:p1');
  let map = {};
  for (let i = 0; i < 6; i += 1) map = withRecord(map, `k${i}`, read(`t${i}`, `2026-12-1${i}T09:00:00Z`));
  const kept = pruneRecords(map, 3);
  assert.deepEqual(Object.keys(kept).sort(), ['k3', 'k4', 'k5']);
  assert.equal(pruneRecords({ a: 1 }, 3).a, 1);
});

test('records can be dropped one by one', () => {
  const map = { a: read('a', '2026-12-17T09:00:00Z'), b: read('b', '2026-12-17T09:00:00Z') };
  assert.deepEqual(Object.keys(withoutRecords(map, ['a'])), ['b']);
  assert.equal(recordOf(map, 'a').text, 'a');
  assert.equal(recordOf(map, 'zz'), null);
  assert.equal(recordTime({ at: 'not a date' }), 0);
});

test('a reference verdict carries the date it was checked', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(verdictStamp({ checkedAt: '2026-12-17T09:30:00Z' }, { now }), 'checked 17 Dec');
  assert.equal(verdictStamp({}, { now }), '');
  assert.equal(dayLabel('2026-12-17T09:30:00Z', now), '17 Dec');
});

test('deleting a project takes its reference verdicts, but not one another project still lists', () => {
  const dropped = verdictsToDrop(
    ['Smith J. Zinc. Lancet. 2020.', 'Jones A. ORS. BMJ. 2019.'],
    ['Jones A.  ORS. BMJ. 2019.'],
    2,
  );
  assert.deepEqual(dropped, [verdictKey(2, 'Smith J. Zinc. Lancet. 2020.')]);
  assert.deepEqual(verdictsToDrop(['x'], [], 2), [verdictKey(2, 'x')]);
});

test('the fingerprint of a text is the same everywhere and changes with the text', () => {
  assert.equal(fingerprint('same text'), fingerprint('same text'));
  assert.notEqual(fingerprint('same text'), fingerprint('same text '));
});

test('every surface says a replay in the same words, with the date and the model', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const record = read('{"summary":"x"}', '2026-12-17T09:30:00Z');
  // The one sentence the project panel, the reading tools and the library all show.
  assert.equal(replayWords(record, { now }).en, 'Shown again, not read now: read by gemini-3.5-flash on 17 Dec.');
  assert.match(replayWords(record, { now }).ar, /تُعرض من جديد، ولم تُقرأ الآن/);
  // A reading made now is not called a replay.
  assert.equal(readWords(record, { now }).en, 'Read by gemini-3.5-flash on 17 Dec.');
  // A record without a model or a date still says it is a replay, and never claims a model.
  assert.equal(replayWords({}, { now }).en, 'Shown again, not read now.');
  assert.equal(replayWords({ at: record.at }, { now }).en, 'Shown again, not read now: read on 17 Dec.');
  assert.equal(replayWords({ model: 'gemini-3.5-flash' }, { now }).en, 'Shown again, not read now: read by gemini-3.5-flash.');
  assert.equal(readWords({}, { now }).en, '');
  // A reading saved before the app recorded its own date keeps the day it was made (createdAt).
  assert.equal(replayWords({ createdAt: record.at }, { now }).en, 'Shown again, not read now: saved on 17 Dec.');
});

test('a kept verdict says the date it was checked and that it is kept from that check', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(keptVerdictWords({ checkedAt: '2026-12-17T09:30:00Z' }, { now }).en, 'checked 17 Dec · kept from that check');
  // A verdict with no date says so rather than passing for a fresh check.
  assert.equal(keptVerdictWords({}, { now }).en, 'checked date not recorded · kept from that check');
  assert.equal(CHECK_AGAIN.en, 'Check this one again');
  assert.equal(READ_AGAIN.en, 'Read it again');
});
