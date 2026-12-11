// Warns when a journal is on Elsevier's official list of titles
// discontinued from Scopus. The list ships with the app as
// /data/scopus-discontinued.json and is refreshed every month by
// .github/workflows/scopus-list.yml; the newest copy is kept on the device
// so the check also works offline.
import { normIssn } from './scopusParse.js';
import { getStore, setStore } from './store.js';

export { normIssn };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** Journal name for matching: lower case, no punctuation, "&" as "and", no leading "the". */
export function normTitle(v) {
  return String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '').trim();
}

/** "2023-10", "Oct 2023", "10/2023", "2015-2023", a date → {year, month (1-12 or 0)}. */
export function whenOf(raw) {
  const s = String(raw || '');
  const iso = s.match(/\b((?:19|20)\d{2})-(\d{1,2})(?:-\d{1,2})?\b/);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) return { year: Number(iso[1]), month: Number(iso[2]) };
  const named = s.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\s*,?\s*((?:19|20)\d{2})\b/);
  if (named) return { year: Number(named[2]), month: MONTHS.findIndex((m) => m.startsWith(named[1])) + 1 };
  const slash = s.match(/\b(\d{1,2})\/(?:\d{1,2}\/)?((?:19|20)\d{2})\b/);
  if (slash && Number(slash[1]) <= 12) return { year: Number(slash[2]), month: Number(slash[1]) };
  const years = [...s.matchAll(/\b((?:19|20)\d{2})\b/g)].map((m) => Number(m[1]));
  return years.length ? { year: Math.max(...years), month: 0 } : { year: 0, month: 0 };
}

export function whenText({ year, month }, ar = false) {
  if (!year) return '';
  if (!month) return String(year);
  const name = ar ? MONTHS_AR[month - 1] : MONTHS[month - 1][0].toUpperCase() + MONTHS[month - 1].slice(1);
  return `${name} ${year}`;
}

/** "2026-11" → "November 2026" / "نوفمبر 2026". */
export function monthText(ym, ar = false) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  return m ? whenText({ year: Number(m[1]), month: Number(m[2]) }, ar) : '';
}

/** list (the JSON) → index for fast lookups. */
export function buildIndex(list) {
  const byIssn = new Map();
  const byTitle = new Map();
  for (const [title, issn, eissn, publisher, lastYear, change, lastIssue, listed] of list?.items || []) {
    const entry = {
      title, issn, eissn, publisher, lastYear: Number(String(lastYear).match(/(?:19|20)\d{2}/)?.[0]) || 0,
      change: change || '', lastIssue: lastIssue || '', listed: listed || '',
    };
    for (const id of [issn, eissn]) if (id && !byIssn.has(id)) byIssn.set(id, entry);
    const key = normTitle(title);
    if (key && !byTitle.has(key)) byTitle.set(key, entry);
  }
  return { byIssn, byTitle, checked: list?.checked || '', month: list?.month || '', count: list?.count || 0 };
}

/**
 * Is this journal on the list? Matches on ISSN first; on the full name only
 * when the journal has no known ISSN, or the listed title has none.
 * Returns {entry, how: 'issn'|'title'} or null.
 */
export function findJournal(index, { issns = [], title = '' } = {}) {
  if (!index) return null;
  const ids = issns.map(normIssn).filter(Boolean);
  for (const id of ids) {
    const hit = index.byIssn.get(id);
    if (hit) return { entry: hit, how: 'issn' };
  }
  const key = normTitle(title);
  if (key.length >= 4) {
    const hit = index.byTitle.get(key);
    // A listed title whose ISSNs differ from the journal's own is another journal.
    if (hit && !(ids.length && (hit.issn || hit.eissn))) return { entry: hit, how: 'title' };
  }
  return null;
}

/**
 * The warning, in plain words.
 * choosing: the person is picking a journal to publish in.
 * paperYear: for a reference, the year the cited paper came out, if known.
 */
export function warning(hit, { ar = false, paperYear = null, choosing = false } = {}) {
  if (!hit) return null;
  const { entry } = hit;
  const listed = monthText(entry.listed, ar);
  const issue = ar ? entry.lastIssue.replace('vol.', 'المجلد').replace('issue', 'العدد').replace(', ', '، ') : entry.lastIssue;
  const last = entry.lastYear ? `${entry.lastYear}${issue ? ` (${issue})` : ''}` : '';
  const head = ar
    ? `أوقفت Scopus فهرسة مجلة ${entry.title}${listed ? ` (قائمة ${listed})` : ''}.`
    : `Scopus has stopped indexing ${entry.title}${listed ? ` (${listed} list)` : ''}.`;
  const lastLine = last ? (ar ? ` آخر عدد تغطيه Scopus من ${last}.` : ` The last issue Scopus covers is from ${last}.`) : '';
  let body;
  if (choosing) {
    body = (ar
      ? 'البحوث التي تُنشر فيها الآن لا تُضاف إلى Scopus، فقد لا تُحتسب في الترقية في أغلب الجامعات. بعض المجلات تظل تعلن أنها «Scopus Q1» بعد الإيقاف، فتحقق في Scopus قبل أن ترسل أو تدفع.'
      : 'Papers it publishes now are not added to Scopus, so they may not count for promotion at most universities. Some journals keep advertising "Scopus Q1" after they are dropped, so check Scopus before you submit or pay.') + lastLine;
  } else if (paperYear && entry.lastYear && paperYear <= entry.lastYear) {
    body = (ar
      ? `هذا البحث من ${paperYear}، ضمن السنوات التي تغطيها Scopus، فهو غالبًا ما زال فيها. أبقِه إن كانت حجتك تحتاجه.`
      : `This paper is from ${paperYear}, within the years Scopus covers, so it is most likely still in Scopus. Keep it if your argument needs it.`) + lastLine;
  } else if (paperYear && entry.lastYear) {
    body = (ar
      ? `هذا البحث من ${paperYear}، بعد آخر عدد تغطيه Scopus، فهو ليس فيها. قرر أن تبقيه أو تستبدله بمرجع من مجلة مفهرسة.`
      : `This paper is from ${paperYear}, after the last issue Scopus covers, so it is not in Scopus. You can keep it or replace it with a paper from an indexed journal.`) + lastLine;
  } else {
    body = (ar
      ? 'إن نُشر هذا البحث بعد آخر عدد تغطيه Scopus فهو ليس فيها. قرر أن تبقيه أو تستبدله بمرجع من مجلة مفهرسة.'
      : 'If this paper came out after the last issue Scopus covers, it is not in Scopus. You can keep it or replace it with a paper from an indexed journal.') + lastLine;
  }
  const why = entry.change ? (ar ? `سبب الإيقاف في قائمة Scopus: ${entry.change === 'Journal change policy' ? 'تغيّر سياسة المجلة' : entry.change}.` : `Reason in the Scopus list: ${entry.change}.`) : '';
  const note = hit.how === 'title'
    ? (ar ? 'طابقتُ الاسم فقط، فتأكد أنها المجلة نفسها.' : 'I matched the name only, so check it is the same journal.')
    : '';
  return { head, body, why, note, how: hit.how };
}

let cached = null;
let loading = null;

/** The list's index: the copy on this device at once, the copy shipped with the app when newer. */
export async function loadIndex() {
  if (cached) return cached;
  if (!loading) {
    loading = (async () => {
      const kept = getStore('scopusDiscontinued', null);
      let list = kept;
      try {
        const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
        const res = await fetch(`${base}data/scopus-discontinued.json`, { cache: 'no-cache' });
        if (res.ok) {
          const fresh = await res.json();
          if (!kept || String(fresh.checked) >= String(kept.checked || '')) {
            list = fresh;
            setStore('scopusDiscontinued', fresh);
          }
        }
      } catch { /* offline: the copy on the device stands */ }
      cached = list ? buildIndex(list) : null;
      return cached;
    })();
  }
  return loading;
}
