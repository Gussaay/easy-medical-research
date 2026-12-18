// The shared-key AI cap: the daily allowance one researcher gets and the pool
// everyone together shares. The server reads config/ai over AI_DEFAULTS in
// functions/aiCore.js, so this module imports that same constant rather than
// keeping a copy: the admin screen then shows the number the server would
// actually use, and says whether it came from the document or the code default
// (owner, 19 Dec 2026).
import { AI_DEFAULTS } from '../../functions/aiCore.js';

export const AI_CAP_FIELDS = [
  { key: 'perUserDaily', en: 'Requests one researcher may make a day', ar: 'طلبات الباحث الواحد في اليوم' },
  { key: 'dailyPool', en: 'Requests everyone together may make a day', ar: 'طلبات الجميع معًا في اليوم' },
];

/** A saved value the server would accept, or null when it would ignore it. */
function accepted(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/** The value in force for each field, and whether the document or the code set it. */
export function effectiveAiCaps(saved = {}) {
  const out = {};
  for (const f of AI_CAP_FIELDS) {
    const fromDoc = accepted(saved?.[f.key]);
    out[f.key] = fromDoc === null
      ? { value: AI_DEFAULTS[f.key], from: 'default' }
      : { value: fromDoc, from: 'document' };
  }
  return out;
}

/** What the two boxes start at: the document's value, or the default it falls back to. */
export function aiCapsDraft(saved = {}) {
  const eff = effectiveAiCaps(saved);
  const draft = {};
  for (const f of AI_CAP_FIELDS) draft[f.key] = String(eff[f.key].value);
  return draft;
}

/** The two numbers to write, or the field that is wrong. */
export function cleanAiCaps(draft = {}) {
  const out = {};
  for (const f of AI_CAP_FIELDS) {
    const n = accepted(draft?.[f.key]);
    if (n === null) return { error: f.key };
    out[f.key] = n;
  }
  if (out.dailyPool < out.perUserDaily) return { error: 'poolBelowPerson' };
  return { caps: out };
}
