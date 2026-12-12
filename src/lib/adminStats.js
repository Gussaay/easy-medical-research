// Numbers for the admin Overview: accounts, sign-ups, activity, roles,
// where people open the app and which versions are in use.
// Takes the list from cloud.listUsers() (times in milliseconds).
import { ROLES } from './permissions.js';

const DAY = 864e5;
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

export function summarizeAccounts(users, now = Date.now()) {
  const list = Array.isArray(users) ? users : [];
  const since = (t, days) => (t || 0) > now - days * DAY;
  const signupDays = Array.from({ length: 30 }, (_, i) => ({ day: dayKey(now - (29 - i) * DAY), count: 0 }));
  const byDay = Object.fromEntries(signupDays.map((d) => [d.day, d]));
  const versions = {};
  const platforms = { android: 0, web: 0, unknown: 0 };
  let aiCalls = 0;
  let aiUsers = 0;
  for (const u of list) {
    if (u.createdAt && byDay[dayKey(u.createdAt)]) byDay[dayKey(u.createdAt)].count += 1;
    platforms[u.platform === 'android' || u.platform === 'web' ? u.platform : 'unknown'] += 1;
    if (u.platform === 'android' && u.appVersion) versions[u.appVersion] = (versions[u.appVersion] || 0) + 1;
    const calls = Number(u.usage?.aiCalls) || 0;
    aiCalls += calls;
    if (calls) aiUsers += 1;
  }
  const roleOf = (u) => (ROLES.some((r) => r.id === u.role) ? u.role : 'user');
  return {
    total: list.length,
    newWeek: list.filter((u) => since(u.createdAt, 7)).length,
    newMonth: list.filter((u) => since(u.createdAt, 30)).length,
    activeDay: list.filter((u) => since(u.lastSeen, 1)).length,
    activeWeek: list.filter((u) => since(u.lastSeen, 7)).length,
    activeMonth: list.filter((u) => since(u.lastSeen, 30)).length,
    paused: list.filter((u) => u.status === 'blocked').length,
    aiCalls,
    aiUsers,
    signupDays,
    roles: ROLES.map((r) => ({ id: r.id, count: list.filter((u) => roleOf(u) === r.id).length })).filter((r) => r.count),
    platforms,
    versions: Object.entries(versions).map(([version, count]) => ({ version, count })).sort((a, b) => b.count - a.count),
    newest: [...list].filter((u) => u.createdAt).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8),
  };
}
