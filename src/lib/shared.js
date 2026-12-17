// The readings kept for a paper, and the verdicts kept for a reference, as the
// account holds them: one copy that every device sees, keyed by the paper's own
// text (and by the reference's own text) so the same paper gets the same
// reading everywhere (Dr Qusay's review, 17 Dec 2026).
//
// The defect this replaces: the readings lived in a device-only database
// (steady.js, IndexedDB), so a phone and a computer read the same paper twice
// and legitimately showed different numbers, and deleting a project did not
// produce a fresh reading.
//
// Rules kept here, so they can be tested on their own:
//   - the account's copy is the source of truth, the device's copy only a cache;
//   - a record says which model answered and when, and that date travels with it;
//   - a reading shown from a kept record is a replay, and is labelled as one.
// No storage and no network in this file.

/** A short, stable fingerprint of a text (FNV-1a, 52 bits), the same on every device. */
export function fingerprint(text = '') {
  const s = String(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${s.length.toString(36)}-${h1.toString(36)}${(h2 & 0xfffff).toString(36)}`;
}

/**
 * Where a paper's readings are kept: one account value per project
 * ('readings:<project id>', synced and deleted with the project), holding one
 * record per reading keyed by the paper's text, the pinned AI and the round.
 */
export const READING_PREFIX = 'readings:';
export const readingStoreKey = (projectId) => `${READING_PREFIX}${projectId}`;

/** The time a record was made (readings: `at`; verdicts: `checkedAt`). */
export function recordTime(record = {}) {
  const raw = record?.at ?? record?.checkedAt;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(String(raw || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Two devices' records as one: a key only one side has is kept, and a key both
 * sides have keeps the newer copy. Used when a save meets a copy the other
 * device made meanwhile, so neither side's readings are lost.
 */
export function mergeRecords(local = {}, cloud = {}) {
  const mine = local && typeof local === 'object' && !Array.isArray(local) ? local : {};
  const theirs = cloud && typeof cloud === 'object' && !Array.isArray(cloud) ? cloud : {};
  const out = { ...theirs };
  for (const [key, record] of Object.entries(mine)) {
    if (!record || typeof record !== 'object') continue;
    const had = out[key];
    if (!had || recordTime(record) >= recordTime(had)) out[key] = record;
  }
  return out;
}

/** One record from a map of them, or null. */
export function recordOf(map = {}, key = '') {
  const record = (map || {})[key];
  return record && typeof record === 'object' ? record : null;
}

/** The map with one record added or replaced. */
export function withRecord(map = {}, key = '', record = {}) {
  return { ...(map || {}), [key]: record };
}

/** The map without the named records. */
export function withoutRecords(map = {}, keys = []) {
  const out = { ...(map || {}) };
  for (const key of keys) delete out[key];
  return out;
}

/** The newest `keep` records of a map, so one account value cannot grow without end. */
export function pruneRecords(map = {}, keep = 300) {
  const entries = Object.entries(map || {}).filter(([, r]) => r && typeof r === 'object');
  if (entries.length <= keep) return { ...(map || {}) };
  const newest = entries.sort((a, b) => recordTime(b[1]) - recordTime(a[1])).slice(0, keep);
  return Object.fromEntries(newest);
}

/**
 * The reading to show for a key: the account's record first, else the copy this
 * device cached. `replay` is true for either, because both are a reading made
 * earlier rather than a fresh one; `from` says which copy was used.
 */
export function pickReading(shared = null, cached = null, key = '') {
  const fromAccount = recordOf(shared, key);
  if (fromAccount?.text) return { record: fromAccount, replay: true, from: 'account' };
  const fromDevice = recordOf(cached, key);
  if (fromDevice?.text) return { record: fromDevice, replay: true, from: 'device' };
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A short date: '17 Dec', with the year added when it is not this year. */
export function dayLabel(value, now = Date.now()) {
  const at = recordTime({ at: value });
  if (!at) return '';
  const d = new Date(at);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}`;
}

/** 'read by gemini-3.5-flash on 17 Dec' — which model answered, and when. Empty when unknown. */
export function readingStamp(record = {}, { now = Date.now() } = {}) {
  const model = String(record?.model || '').trim();
  const on = dayLabel(record?.at, now);
  if (!on) return '';
  return model ? `read by ${model} on ${on}` : `read on ${on}`;
}

/** 'checked 17 Dec' — when a reference verdict was made. */
export function verdictStamp(record = {}, { now = Date.now() } = {}) {
  const on = dayLabel(record?.checkedAt, now);
  return on ? `checked ${on}` : '';
}

/**
 * The one line every surface shows for a reading taken from a kept record: the
 * date it was made, the model that made it, and that it is a replay rather than
 * a fresh read (developer review, 17 Dec 2026). Kept here so the project's review
 * panel, the reading tools and the library use the same words, and a test can
 * hold them to it. English and Arabic, as every label in the app.
 */
export function replayWords(record = {}, { now = Date.now() } = {}) {
  const model = String(record?.model || '').trim();
  // A reading made before the app recorded its own date still has createdAt: the moment the
  // summary, table or answer was saved. That is when the record was kept, which is not always
  // the moment of the reading (a summary written again keeps its first createdAt), so it is
  // said as "saved on" and never as "read on" (17 Dec 2026).
  const saved = dayLabel(record?.createdAt, now);
  const on = dayLabel(record?.at, now);
  if (!on && saved) {
    return {
      en: `Shown again, not read now: saved on ${saved}.`,
      ar: `تُعرض من جديد، ولم تُقرأ الآن: حُفظت في ${saved}.`,
    };
  }
  const en = model && on ? `read by ${model} on ${on}` : on ? `read on ${on}` : model ? `read by ${model}` : '';
  const ar = model && on ? `قرأها ${model} في ${on}` : on ? `قُرئت في ${on}` : model ? `قرأها ${model}` : '';
  return {
    en: en ? `Shown again, not read now: ${en}.` : 'Shown again, not read now.',
    ar: ar ? `تُعرض من جديد، ولم تُقرأ الآن: ${ar}.` : 'تُعرض من جديد، ولم تُقرأ الآن.',
  };
}

/**
 * The one line every surface shows for a kept reference verdict: the date it was
 * checked, and that it is kept from that check rather than checked now. The same
 * words as the Verify page, so a verdict reads the same wherever it appears.
 */
export function keptVerdictWords(record = {}, { now = Date.now() } = {}) {
  const on = verdictStamp(record, { now });
  return {
    en: `${on || 'checked date not recorded'} · kept from that check`,
    ar: `${on || 'تاريخ الفحص غير مسجل'} · محفوظة من ذلك الفحص`,
  };
}

/** 'Read by gemini-3.5-flash on 17 Dec.' — a reading made just now, in the same words as the replay line. */
export function readWords(record = {}, { now = Date.now() } = {}) {
  const model = String(record?.model || '').trim();
  const on = dayLabel(record?.at ?? record?.createdAt, now);
  const en = model && on ? `Read by ${model} on ${on}.` : on ? `Read on ${on}.` : model ? `Read by ${model}.` : '';
  const ar = model && on ? `قرأها ${model} في ${on}.` : on ? `قُرئت في ${on}.` : model ? `قرأها ${model}.` : '';
  return { en, ar };
}

/** The control that makes a new reading, beside a replay. */
export const READ_AGAIN = { en: 'Read it again', ar: 'اقرأه مجددًا' };

/** The control that checks one reference again now, beside a kept verdict. */
export const CHECK_AGAIN = { en: 'Check this one again', ar: 'افحص هذا المرجع مرة أخرى' };

/** The key a reference's verdict is kept under: the verifier's version and the reference text. */
export const verdictKey = (version, text = '') => `${version}|${String(text || '').toLowerCase().replace(/\s+/g, ' ').trim()}`;

/**
 * The verdicts that go when a project is deleted: those for its own references,
 * except a reference another project still lists (that verdict is still in use).
 */
export function verdictsToDrop(texts = [], liveTexts = [], version = 2) {
  const live = new Set((liveTexts || []).map((t) => verdictKey(version, t)));
  return [...new Set((texts || []).filter(Boolean).map((t) => verdictKey(version, t)))].filter((key) => !live.has(key));
}
