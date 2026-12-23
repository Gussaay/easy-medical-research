// Plans, institution licences and seat codes. Screens and logic only:
// no payment account is connected, and nothing here takes money.
// Until a licence server exists, a seat code is only checked for its
// format and checksum on this device, so it is not proof of a real seat.

export const FREE_LIMITS = { savedItems: 20, aiPerDay: 5 };

export const PLANS = [
  {
    id: 'free', name: 'Free', ar: 'مجاني', price: { egp: 0, usd: 0 },
    features: [
      ['Find papers and answers', 'البحث عن الأوراق والإجابات'],
      ['20 saved items', '20 عنصرًا محفوظًا'],
      ['Citation studio', 'استوديو الاستشهاد'],
      ['AI on your own key', 'الذكاء الاصطناعي بمفتاحك'],
    ],
    limits: FREE_LIMITS,
  },
  {
    id: 'personal', name: 'Personal', ar: 'شخصي', price: { egp: 149, usd: 7 }, per: 'month',
    features: [
      ['Everything in Free', 'كل ما في المجاني'],
      ['Unlimited saved items', 'عناصر محفوظة بلا حد'],
      ['Unlimited reference, originality and full-review checks (from the app)', 'فحوص مراجع وأصالة ومراجعات كاملة بلا حد (من التطبيق)'],
      ['Supervisor reviews and dual screening', 'مراجعة المشرف والفرز المزدوج'],
    ],
    limits: { savedItems: Infinity, aiPerDay: Infinity },
  },
  {
    id: 'institution', name: 'Institution', ar: 'مؤسسة', price: null, invoiced: true,
    features: [
      ['Personal plan for every seat', 'الخطة الشخصية لكل مقعد'],
      ['Seat codes for students and staff', 'رموز مقاعد للطلاب والعاملين'],
      ['A list of who joined', 'قائمة بمن انضم'],
      ['Invoiced directly to the institution', 'فاتورة مباشرة للمؤسسة'],
    ],
    limits: { savedItems: Infinity, aiPerDay: Infinity },
  },
];

export const planById = (id) => PLANS.find((p) => p.id === id) || PLANS[0];

// Crockford base 32: no I, L, O or U, so codes read aloud without mistakes.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function hash32(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

const encode = (number, length) => {
  let out = '';
  let n = number >>> 0;
  for (let i = 0; i < length; i += 1) { out = ALPHABET[n % 32] + out; n = Math.floor(n / 32); }
  return out;
};

/** The 4-character tag that every seat code of one institution shares. */
export const orgTag = (orgId) => encode(hash32(`org:${orgId}`), 4);

function checkChar(body) {
  let sum = 0;
  [...body].forEach((ch, i) => { sum += (ALPHABET.indexOf(ch) + 1) * (i + 3); });
  return ALPHABET[sum % 31];
}

/** One seat code: ERA-ORGT-SEAT-C. */
export function seatCode(orgId, serial, salt = '') {
  const tag = orgTag(orgId);
  const seat = encode(hash32(`${orgId}:${serial}:${salt}`), 4);
  return `ERA-${tag}-${seat}-${checkChar(tag + seat)}`;
}

/** As many seat codes as seats, all different. */
export function makeSeatCodes(orgId, count, salt = '') {
  const codes = [];
  const seen = new Set();
  for (let i = 0; codes.length < count && i < count * 4 + 20; i += 1) {
    const code = seatCode(orgId, i, salt);
    if (!seen.has(code)) { seen.add(code); codes.push(code); }
  }
  return codes;
}

/** Tidies what a person typed: capitals, no spaces, O read as 0 and I or L as 1. */
export function cleanCode(input = '') {
  const raw = String(input).toUpperCase().replace(/[\s_]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const bare = raw.replace(/-/g, '');
  if (/^ERA[0-9A-Z]{9}$/.test(bare)) return `ERA-${bare.slice(3, 7)}-${bare.slice(7, 11)}-${bare.slice(11)}`;
  return raw;
}

/** Checks a code's shape and checksum. It cannot check a seat is still free. */
export function checkSeatCode(input) {
  const code = cleanCode(input);
  const m = /^ERA-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z])$/.exec(code);
  if (!m) return { ok: false, code, reason: 'format' };
  if (checkChar(m[1] + m[2]) !== m[3]) return { ok: false, code, reason: 'checksum' };
  return { ok: true, code, tag: m[1] };
}

/**
 * The two states every limit in the app hangs on (owner, 18 Dec 2026):
 *   free  limited to what config/limits allows
 *   paid  unlimited: nothing is counted and nothing is stopped
 * A plan above free is paid; the price and the way to pay are not set yet, and
 * nothing here takes money.
 */
export const TIERS = {
  free: { id: 'free', unlimited: false, en: 'Free (limited)', ar: 'مجاني (محدود)' },
  paid: { id: 'paid', unlimited: true, en: 'Paid (unlimited)', ar: 'مدفوع (بلا حد)' },
};

/**
 * The account's tier, in one place, from the two records that can say it:
 * the account itself (users/{uid}.plan, set by the super user on the server)
 * and the licence kept on this device (a plan or a seat code). The account
 * wins, so a tier set on the server holds on every device.
 * Returns { id, unlimited, plan, source, expired }.
 */
export function tierOf({ account = null, licence = {} } = {}, now = Date.now()) {
  const accountPlan = account?.plan;
  if (accountPlan === 'paid' || accountPlan === 'personal' || accountPlan === 'institution') {
    return { ...TIERS.paid, plan: planById(accountPlan), source: 'account', expired: false };
  }
  let planId = licence?.plan || 'free';
  let expired = false;
  if (planId !== 'free' && licence?.expires && new Date(licence.expires).getTime() < now) { planId = 'free'; expired = true; }
  const plan = planById(planId);
  const paid = plan.id !== 'free';
  return { ...(paid ? TIERS.paid : TIERS.free), plan, source: planId === 'free' ? 'default' : 'device', expired };
}

/** What a licence allows today. */
export function entitlements(licence = {}, now = Date.now()) {
  let planId = licence.plan || 'free';
  let expired = false;
  if (planId !== 'free' && licence.expires && new Date(licence.expires).getTime() < now) { planId = 'free'; expired = true; }
  const plan = planById(planId);
  return { plan, expired, savedLimit: plan.limits.savedItems, aiLimit: plan.limits.aiPerDay };
}

const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

/** Adds one AI action to today's count. */
export function bumpUsage(usage = {}, now = Date.now()) {
  const day = dayOf(now);
  return usage.day === day ? { day, count: (usage.count || 0) + 1 } : { day, count: 1 };
}

export const usedToday = (usage = {}, now = Date.now()) => (usage.day === dayOf(now) ? usage.count || 0 : 0);

/** Days left on an institution licence; negative once it has ended. */
export function daysLeft(expires, now = Date.now()) {
  if (!expires) return null;
  return Math.ceil((new Date(`${String(expires).slice(0, 10)}T23:59:59Z`).getTime() - now) / 86400000);
}

/** Seat codes as a CSV the admin can hand out. */
export function seatsCsv(org, members = []) {
  const joined = new Map(members.map((m) => [m.code, m]));
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = org.codes.map((code, i) => [i + 1, code, joined.get(code)?.name || '', joined.get(code)?.joinedAt?.slice(0, 10) || '']);
  return [['Seat', 'Code', 'Member', 'Joined'], ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
