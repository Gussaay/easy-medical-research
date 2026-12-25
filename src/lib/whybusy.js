// Why an own key did not answer, in the provider's own terms.
//
// "The AI is busy" was shown for three different things (v1.0.213 report, 25 Dec 2026): the day's
// free requests used up, the limit for a minute reached, and the provider's servers overloaded.
// Only the second is over in a moment, so the reason decides what the review does next.
// Read from the refusal itself (Google's QuotaFailure and RetryInfo, Groq's message and headers);
// when the refusal names no limit, that is what is said.

const NAMES = { gemini: 'Gemini', groq: 'Groq' };
const MAKER = { gemini: 'Google', groq: 'Groq' };

/** The offset of Pacific time from UTC at a moment, in ms. */
function pacificOffset(t) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(t / 1000) * 1000;
}

/** Google's requests for a day start again at midnight Pacific time: the next one. */
export function nextPacificMidnight(now = Date.now()) {
  const there = new Date(now + pacificOffset(now));
  const wall = Date.UTC(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate() + 1);
  // The clock may change in between: the offset that holds at midnight is the one that counts.
  const guess = wall - pacificOffset(now);
  return wall - pacificOffset(guess);
}

/** "1h2m3.5s", "45.07s" or "7m12s" in ms; 0 when it is none of them. */
export function spanMs(words) {
  const m = String(words || '').match(/^\s*(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?/);
  if (!m) return 0;
  return Math.round(((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) * 1000 + (Number(m[4]) || 0));
}

/** "on Saturday at 10:00": the day is named, so the words are still right when they are read the next day. */
export const dayAndTime = (t) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `on ${d.toLocaleDateString('en-GB', { weekday: 'long' })} at ${time}`;
};

/**
 * What a refusal (429, 408, 5xx) says: { code, retryAt, message }.
 * code: 'exhausted' (the day's requests), 'no-allowance' (none for this model), 'rate' (a minute's),
 * 'overloaded' (their servers) or 'unsaid' (a limit it does not name).
 */
export function whyRefused({ provider = 'gemini', model = '', status = 0, body = '', retryAfter = 0, now = Date.now() } = {}) {
  const name = NAMES[provider] || 'The AI';
  const maker = MAKER[provider] || 'The provider';
  const text = String(body || '');
  let after = Number(retryAfter) * 1000 || 0;
  const said = text.match(/"retryDelay"\s*:\s*"([^"]+)"/)?.[1] || text.match(/(?:retry|try again) in ((?:\d+h)?(?:\d+m)?(?:[\d.]+m?s)?)/i)?.[1];
  after = spanMs(said) || after;
  if (status !== 429) {
    return { code: 'overloaded', retryAt: after ? now + after : 0, message: `${maker}'s servers are overloaded or not answering right now (${status || 'no reply'}). Your key is fine and nothing was used up.` };
  }
  const day = /PerDay|per[ -]day|\b(RPD|TPD)\b|daily/i.test(text);
  const minute = /PerMinute|per[ -]minute|\b(RPM|TPM)\b/i.test(text);
  if (provider === 'gemini' && /limit: 0\b|"quotaValue"\s*:\s*"0"/.test(text)) {
    return { code: 'no-allowance', retryAt: 0, message: `${maker} gives this key no requests for this model. Look at the plan of the key in Google AI Studio.` };
  }
  if (day) {
    const at = provider === 'gemini' ? nextPacificMidnight(now) : after ? now + after : 0;
    return { code: 'exhausted', retryAt: at, message: `Your ${name} key has used its requests for today${model ? ` on ${model}` : ''}. ${at ? `It works again ${dayAndTime(at)}.` : `${maker} did not say when it works again.`}` };
  }
  if (minute || after) {
    const at = after ? now + after : 0;
    return { code: 'rate', retryAt: at, message: `Your ${name} key has reached its limit for one minute. The day's requests are not used up.` };
  }
  return { code: 'unsaid', retryAt: 0, message: `${name} is busy: it refused with a limit and did not say which one. Try again later.` };
}
