// Renumber numbered citations in the order they first appear, and the
// reference list with them: the first source cited becomes 1, the next new
// one 2, and so on. References never cited go to the end, or out of the list.
import { BRACKET_CITE, PAREN_CITE, citedNumbers, groupNumbers, isCount, parseReferenceList } from './verifier.js';
import { editPara, findSection } from './tracked.js';

const ENTRY = /^\s*\[?(\d{1,3})[\].)]\s+/;
// A number alone on its line, with the reference on the next.
const BARE = /^\s*\[?(\d{1,3})[\].)]\s*$/;
// A second number inside the entry ("3. [5. Cogill B").
const INNER = /^\[?\d{1,3}[\].)]\s+(?=\p{Lu})/u;
const current = (p) => (p.t === undefined ? p.o : p.t);

/** "1, 2, 3, 5" back to "1-3, 5", in the style the text used. */
export function compress(nums, { sep = ', ', dash = '-' } = {}) {
  const list = [...new Set(nums)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j += 1;
    if (j - i >= 2) out.push(`${list[i]}${dash}${list[j]}`);
    else for (let k = i; k <= j; k += 1) out.push(String(list[k]));
    i = j;
  }
  return out.join(sep);
}

/**
 * The new number for each old one. entries: [{ number, text }] in list order.
 * Returns { map: Map(old -> new), order: [old numbers in new order], uncited, missing, duplicate }.
 */
export function renumberMap(body, entries, { dropUncited = false, max = 0 } = {}) {
  const numbers = entries.map((e) => e.number);
  const duplicate = numbers.find((n, i) => numbers.indexOf(n) !== i) ?? null;
  const listed = new Set(numbers);
  const { order: cited, paren } = citedNumbers(body, max || (numbers.length ? Math.max(...numbers) : 0));
  const first = [];
  for (const n of cited) if (!first.includes(n)) first.push(n);
  const inList = first.filter((n) => listed.has(n));
  const missing = first.filter((n) => !listed.has(n));
  const uncited = numbers.filter((n) => !first.includes(n));
  const order = dropUncited ? inList : [...inList, ...uncited];
  const map = new Map(order.map((n, i) => [n, i + 1]));
  return { map, order, uncited, missing, duplicate, paren, changes: order.filter((n, i) => n !== i + 1).length };
}

/** The text with every citation group renumbered. Numbers not in the map stay as they are. */
export function renumberText(text, map, { paren = false } = {}) {
  const swap = (all, inner, at, whole) => {
    if (isCount(whole, at, all.length)) return all;
    const nums = groupNumbers(inner);
    if (!nums.length) return all;
    const dash = /–/.test(inner) ? '–' : '-';
    const sep = /,\s/.test(inner) || !/,/.test(inner) ? ', ' : ',';
    const out = compress(nums.map((n) => map.get(n) ?? n), { sep, dash });
    return all.replace(inner, out);
  };
  let out = String(text).replace(BRACKET_CITE, (all, inner, at, whole) => swap(all, inner, at, whole));
  if (paren) out = out.replace(PAREN_CITE, (all, inner, at, whole) => swap(all, inner, at, whole));
  return out;
}

/** The reference list's entries in the document: the paragraphs after the heading, grouped per entry. */
export function referenceEntries(doc) {
  const head = findSection(doc, 'references');
  if (head < 0) return { head, entries: [] };
  const entries = [];
  for (let k = head + 1; k < doc.paras.length; k += 1) {
    const t = current(doc.paras[k]);
    if (!t.trim()) continue;
    if (/^(?:appendi(?:x|ces)|annex(?:es)?|الملاحق|ملحق)(?:\s|$)/i.test(t.trim())) break;
    const last0 = entries[entries.length - 1];
    if (last0 && !last0.text) { last0.text = t.trim(); last0.ids.push(doc.paras[k].id); continue; }
    const m = t.match(ENTRY) || t.match(BARE);
    if (m) entries.push({ number: Number(m[1]), text: t.slice(m[0].length).trim(), ids: [doc.paras[k].id] });
    else if (entries.length) {
      const last = entries[entries.length - 1];
      last.text = `${last.text} ${t.trim()}`;
      last.ids.push(doc.paras[k].id);
    } else break; // text after the heading that is not a numbered entry: not a numbered list
  }
  const parsed = parseReferenceList(entries.map((e) => `${e.number}. ${e.text}`).join('\n'));
  // A wrapped page number can look like an entry in the editor. If the two
  // readers disagree, don't apply a destructive list rewrite.
  const disagreement = parsed.length !== entries.length || parsed.some((e, i) => e.number !== entries[i].number);
  // Short but independent entries can lack a conventional author-initial
  // pattern. Keep repairing repeated/skipped numbers when each entry has a
  // plausible title and year; refuse ambiguous page/DOI fragments.
  if (disagreement && entries.some((e) => !/\p{L}/u.test(e.text) || !/\b(?:19|20)\d{2}\b/.test(e.text))) return { head: -1, entries: [] };
  return { head, entries };
}

/** What renumbering would do to the paper, without changing it. */
export function planRenumber(doc, opts = {}) {
  const { head, entries } = referenceEntries(doc);
  if (head < 0 || entries.length < 2) return { ok: false, reason: 'no-list' };
  const body = doc.paras.slice(0, head).map(current).join('\n');
  // Of two references with one number, the citations go with the first; the other gets a number of its own.
  const max = Math.max(...entries.map((e) => e.number));
  let free = Math.max(max, ...citedNumbers(body, max).order) + 1;
  const met = new Set();
  const twins = [];
  const own = entries.map((e) => {
    const text = e.text.replace(INNER, '');
    if (!met.has(e.number)) { met.add(e.number); return { ...e, text }; }
    twins.push(e.number);
    free += 1;
    return { ...e, text, number: free - 1 };
  });
  const plan = renumberMap(body, own, { ...opts, max });
  if (!plan.map.size) return { ok: false, reason: 'no-citations', ...plan };
  // A citation of a number the list does not hold must not land on another paper once the list is counted again.
  let next = plan.order.length;
  for (const n of plan.missing) if (n <= plan.order.length) { next += 1; while (plan.missing.includes(next)) next += 1; plan.map.set(n, next); }
  const listWrong = entries.some((e, i) => e.number !== i + 1 || e.text !== own[i].text);
  return { ok: true, head, entries: own, ...plan, twins, needed: listWrong || plan.changes > 0 };
}

/** Whether the numbers of the paper need putting in order, as one yes or no; null when it has no numbered list to order. */
export function orderNeeded(doc) {
  try { const p = planRenumber(doc); return p.ok ? p.needed : null; } catch { return null; }
}

/**
 * Renumbers the paper as tracked changes: every paragraph whose citations
 * change, and the reference list rewritten in the new order. Returns
 * { doc, paragraphs, references } with how many of each were changed.
 */
export function renumberDoc(doc, opts = {}) {
  const plan = planRenumber(doc, opts);
  if (!plan.ok) return { ...plan, doc };
  const why = 'Citations renumbered in order of first appearance';
  let out = doc;
  let paragraphs = 0;
  for (let k = 0; k < plan.head; k += 1) {
    const p = out.paras[k];
    const before = current(p);
    const after = renumberText(before, plan.map, plan);
    if (after !== before) { out = editPara(out, p.id, after, { by: 'Easy Medical Research', why }); paragraphs += 1; }
  }
  // The list: slot i of the old list now holds the entry numbered i + 1.
  const byOld = new Map(plan.entries.map((e) => [e.number, e]));
  const slots = plan.entries;
  let references = 0;
  slots.forEach((slot, i) => {
    const old = plan.order[i];
    const entry = old != null ? byOld.get(old) : null;
    const text = entry ? `${i + 1}. ${entry.text}` : '';
    // An entry that stays where it is, over the same lines, is left as it is written.
    const same = entry === slot && slot.ids.map((id) => current(out.paras.find((x) => x.id === id)).trim()).filter(Boolean).join(' ') === text;
    if (same) return;
    slot.ids.forEach((id, j) => {
      const p = out.paras.find((x) => x.id === id);
      const want = j === 0 ? text : '';
      if (p && current(p) !== want) { out = editPara(out, id, want, { by: 'Easy Medical Research', why }); references += 1; }
    });
  });
  return { ...plan, doc: out, paragraphs, references };
}

/**
 * Takes entry n out of the numbered list, as tracked changes: its citations go to entry `into`
 * (a duplicate), or are taken out of the text when `into` is null, and the entries after it move
 * up by one, in the text and in the list. Returns { ok, doc, cited } with how many paragraphs cited it.
 */
export function removeReference(doc, n, { into = null } = {}) {
  const { head, entries } = referenceEntries(doc);
  if (head < 0) return { ok: false, reason: 'no-list', doc };
  // Of two entries with one number, the later one is the copy.
  const at = entries.map((e) => e.number).lastIndexOf(n);
  if (at < 0) return { ok: false, reason: 'not-found', doc };
  const twin = entries.findIndex((e) => e.number === n) !== at;
  const body = doc.paras.slice(0, head).map(current).join('\n');
  const { paren } = citedNumbers(body, Math.max(...entries.map((e) => e.number)));
  const rest = entries.filter((_, i) => i !== at);
  const map = new Map(rest.map((e) => [e.number, e.number > n && !twin ? e.number - 1 : e.number]));
  if (!twin) map.set(n, into == null ? null : map.get(into) ?? null);
  const why = into == null ? `Reference ${n} removed` : `Reference ${n} was the same as ${into}`;
  const meta = { by: 'Easy Medical Research', why };
  let out = doc;
  let cited = 0;
  for (let k = 0; k < head; k += 1) {
    const p = out.paras[k];
    const before = current(p);
    const after = mapCitations(before, map, { paren });
    if (after === before) continue;
    if (citesNumber(before, n, paren)) cited += 1;
    out = editPara(out, p.id, after, meta);
  }
  for (const id of entries[at].ids) out = editPara(out, id, '', meta);
  for (const e of rest) {
    const to = map.get(e.number);
    if (to === e.number) continue;
    const p = out.paras.find((x) => x.id === e.ids[0]);
    out = editPara(out, p.id, current(p).replace(/\d{1,3}/, String(to)), meta);
  }
  return { ok: true, doc: out, cited };
}

/** The numbers as a reader first meets them in the text. */
export const firstCited = (body, maxListed = 0) => [...new Set(citedNumbers(body, maxListed).order)];

/** The numbers first cited after a larger one: [{ n, after }], in the order they appear. [] when all are in turn. */
export function outOfTurn(body, maxListed = 0) {
  const seen = new Set();
  const out = [];
  let top = 0;
  for (const n of citedNumbers(body, maxListed).order) {
    if (seen.has(n)) continue;
    seen.add(n);
    if (n < top) out.push({ n, after: top }); else top = n;
  }
  return out;
}

/** How many paragraphs of a passage cite number n. */
export function citedIn(body, n, maxListed = 0) {
  const { paren } = citedNumbers(body, maxListed);
  return String(body).split('\n').filter((p) => citesNumber(p, n, paren)).length;
}

const citesNumber = (text, n, paren) => [...text.matchAll(BRACKET_CITE), ...(paren ? text.matchAll(PAREN_CITE) : [])]
  .some((m) => !isCount(text, m.index, m[0].length) && groupNumbers(m[1]).includes(n));

/** Like renumberText, for a map that can also take a number out (null): an emptied bracket goes with the space before it. */
function mapCitations(text, map, { paren = false } = {}) {
  const swap = (all, inner, at, whole) => {
    if (isCount(whole, at, all.length)) return all;
    const nums = groupNumbers(inner);
    if (!nums.length || nums.every((x) => !map.has(x) || map.get(x) === x)) return all;
    const kept = nums.map((x) => (map.has(x) ? map.get(x) : x)).filter((x) => x != null);
    if (!kept.length) return '\u0000';
    return all.replace(inner, compress(kept, { sep: /,\s/.test(inner) || !/,/.test(inner) ? ', ' : ',', dash: /–/.test(inner) ? '–' : '-' }));
  };
  let out = String(text).replace(BRACKET_CITE, swap);
  if (paren) out = out.replace(PAREN_CITE, swap);
  return out.replace(/[ \t]*\u0000/g, '');
}

/** For pasted text: the renumbered text and list, to copy. */
export function renumberPasted(body, listText, opts = {}) {
  const entries = [];
  for (const line of String(listText).split('\n')) {
    const m = line.match(ENTRY);
    if (m) entries.push({ number: Number(m[1]), text: line.slice(m[0].length).trim() });
    else if (line.trim() && entries.length) entries[entries.length - 1].text += ` ${line.trim()}`;
  }
  const plan = renumberMap(body, entries, opts);
  if (plan.duplicate != null || !plan.map.size) return { ok: false, ...plan };
  const byOld = new Map(entries.map((e) => [e.number, e]));
  return {
    ok: true,
    ...plan,
    text: renumberText(body, plan.map, plan),
    list: plan.order.map((n, i) => `${i + 1}. ${byOld.get(n).text}`).join('\n'),
  };
}
