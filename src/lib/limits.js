// Free vs paid usage limits, shown as an amber meter ("2 of 3 free reference
// checks this month"). Nothing here takes money; it only counts and, when the
// owner switches limits on, stops a free account at its allowance.
//
// Every feature asks one gate, gate(), and nothing else decides whether a use
// is allowed (owner, 18 Dec 2026: one place, not a check in each feature). The
// gate reads the account's tier from licence.js: a paid account is unlimited
// and its meters are not even drawn.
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
import { tierOf } from './licence.js';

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

/** The account's tier right now: free (limited) or paid (unlimited). */
export const tierNow = (now = Date.now()) => tierOf({ account: getStore('account', null), licence: getStore('licence', {}) }, now);

const configNow = () => getStore('limitsConfig', null) || DEFAULT_LIMITS;

/** Where a meter stands right now, from the device's store. */
export const meterNow = (id) => meterState({ id, meters: getStore('meters', {}), config: configNow(), paid: tierNow().unlimited });

/**
 * The one gate: may this feature be used now? Returns { ok, reason, tier, meter }.
 * reason is '' when it may, 'paid' when a paying account needs no allowance,
 * 'limit' when the free allowance is used up, 'preview' during the beta.
 */
export function gate(id, { account, licence, meters, config, now = Date.now() } = {}) {
  const tier = tierOf({ account: account === undefined ? getStore('account', null) : account, licence: licence === undefined ? getStore('licence', {}) : licence }, now);
  const meter = meterState({
    id,
    meters: meters === undefined ? getStore('meters', {}) : meters,
    config: config === undefined ? configNow() : config,
    paid: tier.unlimited,
    now,
  });
  const reason = tier.unlimited ? 'paid' : meter.blocked ? 'limit' : 'ok';
  return { ok: !meter.blocked, reason, tier, meter };
}

export class LimitError extends Error {
  constructor(id, arabic = false) {
    const s = meterNow(id);
    const m = meterById(id);
    const per = s.per === 'day' ? (arabic ? 'اليوم' : 'today') : (arabic ? 'هذا الشهر' : 'this month');
    // A free user who meets the limit is told what it was and what a paid plan changes
    // (owner, 18 Dec 2026: a gate nobody can see is a bug report waiting to happen).
    super(arabic
      ? `استخدمت ${s.limit} من ${m.ar} المجانية ${per}. الباقة المدفوعة تلغي هذه الحدود: افتح الخطط لتستمر.`
      : `You have used your ${s.limit} free ${m.en[s.limit === 1 ? 0 : 1]} ${per}. A paid plan removes these limits: see Plans to carry on.`);
    this.name = 'LimitError';
    this.meter = id;
  }
}

/**
 * Count one use. Returns false (and counts nothing) when the limit stops it.
 * Call it when a new check starts, not when one carries on.
 */
export function spend(id) {
  if (!gate(id).ok) {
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
  const [account] = useStore('account', null);
  const paid = tierOf({ account, licence: licence || {} }).unlimited;
  return meterState({ id, meters, config: config || DEFAULT_LIMITS, paid });
}
