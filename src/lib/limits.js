// Free vs paid usage limits, shown as an amber meter ("2 of 3 free reference
// checks this month"). Nothing here takes money; it only counts and, when the
// owner switches limits on, stops a free account at its allowance.
//
// The owner sets the mode and the numbers in Admin > Limits (Firestore
// config/limits). Modes:
//   off      no meters, no limits
//   preview  meters show the free allowance, but nothing is ever stopped (the beta)
//   on       a free account stops at its allowance; paid plans never do
// Counts are kept on the device under 'meters', one count per period.
// AI actions are not metered: each person runs them on their own key, and a
// full review makes dozens of calls, so a daily AI cap would stop it halfway.
import { getStore, setStore, useStore } from './store.js';
import { entitlements } from './licence.js';

export const METERS = [
  { id: 'refChecks', per: 'month', en: ['reference check', 'reference checks'], ar: 'فحوص المراجع' },
  { id: 'originality', per: 'month', en: ['originality check', 'originality checks'], ar: 'فحوص الأصالة' },
  { id: 'fullReview', per: 'month', en: ['full review', 'full reviews'], ar: 'المراجعات الكاملة' },
];
export const meterById = (id) => METERS.find((m) => m.id === id);

export const MODES = ['off', 'preview', 'on'];

// The beta default: show the meters, never stop anyone.
export const DEFAULT_LIMITS = {
  mode: 'preview',
  free: { refChecks: 3, originality: 3, fullReview: 1 },
};

/** A tidy config from whatever was saved: unknown modes fall back to preview, numbers to the defaults. */
export function cleanLimits(raw = {}) {
  const mode = MODES.includes(raw?.mode) ? raw.mode : DEFAULT_LIMITS.mode;
  const free = {};
  for (const m of METERS) {
    const n = Number(raw?.free?.[m.id]);
    free[m.id] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_LIMITS.free[m.id];
  }
  return { mode, free };
}

/** The period a count belongs to: 2026-12 for a month, 2026-12-12 for a day. */
export const periodOf = (per, now = Date.now()) => new Date(now).toISOString().slice(0, per === 'day' ? 10 : 7);

/** How many were used in the current period. */
export function usedIn(meters = {}, id, now = Date.now()) {
  const m = meterById(id);
  const entry = meters?.[id];
  return m && entry && entry.period === periodOf(m.per, now) ? entry.count || 0 : 0;
}

/** Adds one use, starting a new count when the period changed. */
export function addUse(meters = {}, id, now = Date.now()) {
  const m = meterById(id);
  if (!m) return meters;
  const period = periodOf(m.per, now);
  const old = meters?.[id];
  return { ...meters, [id]: { period, count: old?.period === period ? (old.count || 0) + 1 : 1 } };
}

/**
 * Where one meter stands. paid: the account's plan has no limits.
 * shown: whether to draw the meter. blocked: whether the next use is refused.
 */
export function meterState({ id, meters = {}, config = DEFAULT_LIMITS, paid = false, now = Date.now() }) {
  const c = cleanLimits(config);
  const limit = c.free[id];
  const used = usedIn(meters, id, now);
  const left = Math.max(0, limit - used);
  const shown = c.mode !== 'off' && !paid;
  const blocked = c.mode === 'on' && !paid && used >= limit;
  return { id, used, limit, left, mode: c.mode, shown, blocked, over: used >= limit, per: meterById(id)?.per || 'month' };
}

const isPaid = () => entitlements(getStore('licence', {})).plan.id !== 'free';
const configNow = () => getStore('limitsConfig', null) || DEFAULT_LIMITS;

/** Where a meter stands right now, from the device's store. */
export const meterNow = (id) => meterState({ id, meters: getStore('meters', {}), config: configNow(), paid: isPaid() });

export class LimitError extends Error {
  constructor(id, arabic = false) {
    const s = meterNow(id);
    const m = meterById(id);
    const per = s.per === 'day' ? (arabic ? 'اليوم' : 'today') : (arabic ? 'هذا الشهر' : 'this month');
    super(arabic
      ? `استخدمت ${s.limit} من ${m.ar} المجانية ${per}. افتح الخطط لتستمر.`
      : `You have used your ${s.limit} free ${m.en[s.limit === 1 ? 0 : 1]} ${per}. See Plans to carry on.`);
    this.name = 'LimitError';
    this.meter = id;
  }
}

/**
 * Count one use. Returns false (and counts nothing) when the limit stops it.
 * Call it when a new check starts, not when one carries on.
 */
export function spend(id) {
  if (meterNow(id).blocked) {
    import('./analytics.js').then((a) => a.track('limit_reached', { meter: id })).catch(() => {});
    return false;
  }
  setStore('meters', addUse(getStore('meters', {}), id));
  return true;
}

/** The meter for a component: re-renders when the count, plan or config changes. */
export function useMeter(id) {
  const [meters] = useStore('meters', {});
  const [config] = useStore('limitsConfig', null);
  const [licence] = useStore('licence', {});
  const paid = entitlements(licence || {}).plan.id !== 'free';
  return meterState({ id, meters, config: config || DEFAULT_LIMITS, paid });
}
