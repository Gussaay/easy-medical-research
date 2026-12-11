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

/** list (the JSON) → index for fast lookups. */
export function buildIndex(list) {
  const byIssn = new Map();
  const byTitle = new Map();
  for (const [title, issn, eissn, publisher, when, reason] of list?.items || []) {
    const entry = { title, issn, eissn, publisher, when: whenOf(when), whenRaw: when, reason };
    for (const id of [issn, eissn]) if (id && !byIssn.has(id)) byIssn.set(id, entry);
    const key = normTitle(title);
    if (key && !byTitle.has(key)) byTitle.set(key, entry);
  }
  return { byIssn, byTitle, checked: list?.checked || '', file: list?.file || '', count: list?.count || 0 };
}

/**
 * Is this journal on the list? Matches on ISSN first; on the full name only
 * when no ISSN of the journal is known or none of its ISSNs is listed.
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
    // A listed name with ISSNs that differ from the journal's own is another journal.
    if (hit && !(ids.length && (hit.issn || hit.eissn))) return { entry: hit, how: 'title' };
  }
  return null;
}

/** The warning, in plain words. paperYear: when the cited paper came out, if known. */
export function warning(hit, { ar = false, paperYear = null, choosing = false } = {}) {
  if (!hit) return null;
  const { entry } = hit;
  const when = whenText(entry.when, ar);
  const head = ar
    ? `أوقفت Scopus فهرسة مجلة ${entry.title}${when ? ` في ${when}` : ''}.`
    : `Scopus stopped indexing ${entry.title}${when ? ` in ${when}` : ''}.`;
  let body;
  if (choosing) {
    body = ar
      ? 'البحوث المنشورة فيها بعد ذلك التاريخ قد لا تُحتسب في الترقية في أغلب الجامعات. بعض المجلات تظل تعلن أنها «Scopus Q1» بعد الإيقاف، فتحقق في Scopus قبل أن ترسل أو تدفع.'
      : 'Papers it publishes after that date may not count for promotion at most universities. Some journals keep advertising "Scopus Q1" after they are dropped, so check Scopus before you submit or pay.';
  } else if (paperYear && entry.when.year && paperYear < entry.when.year) {
    body = ar
      ? `هذا البحث من ${paperYear}، أي قبل الإيقاف، فهو غالبًا ما زال في Scopus. أبقِه إن كان مهمًا لحجتك.`
      : `This paper is from ${paperYear}, before that date, so it is most likely still in Scopus. Keep it if your argument needs it.`;
  } else {
    body = ar
      ? 'إن نُشر هذا البحث بعد الإيقاف فلن يكون في Scopus. قرر أن تبقيه أو تستبدله بمرجع من مجلة مفهرسة.'
      : 'If this paper came out after that date it is not in Scopus. You can keep it or replace it with a paper from an indexed journal.';
  }
  const why = entry.reason ? (ar ? `السبب في قائمة Scopus: ${entry.reason}` : `Reason in the Scopus list: ${entry.reason}`) : '';
  return { head, body, why, how: hit.how };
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
