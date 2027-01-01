// "Check my document": every check the app has, as one list with one count (23 Dec 2026,
// simpler flow step 3). Before this the same paper had a readiness scan, a "Before you
// submit" report, a Trust report, a health report, a writing check, a full review and a
// reference panel, each with its own list and its own total, so no two screens agreed.
//
// Nothing here is a new check. Each finding comes from the check that always made it; this
// module puts them on the lines of chapterlines.js, joins the ones that say the same thing, and counts them
// once. onecheck.test.js runs the older checks on the same sample papers and asserts that
// none of their findings is missing here.
//
// A check that has not run says so on its line and never counts as a pass.
// Pure: no network and no storage.
import { analyseManuscript, splitSections } from './manuscript.js';
import { referenceFlaws, citationMatch } from './submitCheck.js';
import { citationAudit, citeKey } from './verifier.js';
import { parseReferenceList } from './thesisWriting.js';
import { validDoi, validIsbn, writingQuality } from './writingQuality.js';
import { consistencyCheck } from './consistency.js';
import { abbreviationUses, rewriteParagraph, spellingConflicts, spells, usageConflicts } from './fixengine.js';
import { layerA, layerOfSuggestion } from './writingLayers.js';
import { chapterChecks } from './chapters.js';
import { agreeWith, statCheck } from './publishing2.js';
import { missingResults } from './missingresults.js';
import { alreadyWritten, itemDraft } from './itemdrafts.js';
import { runChecklist } from './fixes.js';
import { isTableRow, makeRow, rowCells } from './tables.js';
import { compareResults, correctionFor, crossPercents, dataFacts, pValueFlags, sentenceFor } from './resultscheck.js';
import { dataCompleteness } from './trustReport.js';
import { flagsFor } from './refFlags.js';
import { needsOwnCheck } from './fullreview.js';
import { guardContext, holdsTableCells, isTableText } from './suggestguard.js';
import { docText, isContentsLine, isHeading, newDoc } from './tracked.js';
import { allIds, mostlyArabic, outline } from './outline.js';
import { placeReview } from './reviewchapters.js';
import { reviewableParts, partIsRead, waitsForPerson } from './reviewcoverage.js';
import { countWords } from './checkcount.js';
import { needById, paperNeeds, sentencesNeedingSource } from './claimneeds.js';
import { settleClaims } from './settled.js';
import { closestPassage, alike } from './closest.js';
import { orderNeeded } from './renumber.js';
import { alsoSays, rightShares } from './rightshares.js';
import { definedAbbreviations, isAbbreviationList, KNOWN } from './paperBrief.js';
import { quickFix } from './quickfix.js';
import { abbreviationsOf, listNeeded } from './abbrlist.js';
import { abstracts, arabicState } from './arabicabstract.js';
import { asItStands, citeGroups, keepCitations, namedCites, withoutNumbers } from './citekeep.js';
import { onlyItsOwn, shareChanged, whatChanges } from './passagefit.js';
import { plainer } from './plainwords.js';
import { slipOf, termOf } from './termof.js';
import { sectionName } from './sectionname.js';
import { alreadyIn, onceEach, onePerSentence, saidTwice } from './saidonce.js';
import { flatText } from './handled.js';
import { LINES, chaptersOf, lineOf, shownChapters } from './chapterlines.js';
import { nodeKeys, writingModelFindings } from './writingModel.js';

export { LINES };

/** The three writing layers, named in plain words. They stay separate checks (owner, 21 Dec 2026). */
export const LAYERS = {
  a: { en: 'Rules', ar: 'قواعد' },
  b: { en: 'Language', ar: 'اللغة' },
  c: { en: 'Study design', ar: 'تصميم الدراسة' },
};

const cur = (p) => (p.t === undefined ? p.o : p.t);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/** A short stable name for the words a finding is about, so "Leave it" still holds after a reload. */
export function wordsKey(s) {
  // Citation numbers change whenever a paper is cited, so they are no part of the name.
  const t = withoutNumbers(s).toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// ------------------------------------------------------------------ references

const REF_WHY = {
  mismatch: ['fix', 'Its details differ from the published record', 'بياناته تختلف عن السجل المنشور'],
  'no-index-record': ['look', 'Not found in any index searched. A report or a book may not be in one: open it yourself to be sure', 'لم يُعثر عليه في أي فهرس. قد لا يكون التقرير أو الكتاب مفهرسًا: افتحه بنفسك للتأكد'],
  'partially-verified': ['look', 'Found, with some details to confirm', 'وُجد، مع بيانات تحتاج تأكيدًا'],
};

function referenceFindings({ analysis, checks, refText, body, gaps, scopusHit, papers, doc, left = {} }) {
  const refs = analysis.references || [];
  const byNumber = new Map();
  const say = (number, raw, level, en, ar, match = false) => {
    const k = number ?? wordsKey(raw);
    if (!byNumber.has(k)) byNumber.set(k, { number, raw, level, whys: [], sameAs: null });
    const row = byNumber.get(k);
    if (level === 'fix') row.level = 'fix';
    if (!row.whys.some((w) => w[0] === en)) row.whys.push([en, ar, match]);
  };
  refs.forEach((r, i) => {
    const c = checks?.[i];
    const why = REF_WHY[c?.state];
    if (why) {
      const fields = (c.fields || []).map((f) => f?.name || f?.field || f).filter((f) => typeof f === 'string').join(', ');
      say(r.number, r.raw, why[0], fields && c.state !== 'no-index-record' ? `${why[1]} (${fields})` : why[1], fields && c.state !== 'no-index-record' ? `${why[2]} (${fields})` : why[2], true);
    }
    const doi = r.doi || (String(r.raw).match(/\b10\.\S+/) || [])[0];
    if (doi && !validDoi(doi)) say(r.number, r.raw, 'fix', `The DOI "${doi}" is not in a valid form`, `معرّف DOI "${doi}" ليس بصيغة صحيحة`);
    for (const m of String(r.raw).matchAll(/ISBN(?:-1[03])?:?\s*([\dX][\d\sX-]{8,16}[\dX])/gi)) {
      if (!validIsbn(m[1])) say(r.number, r.raw, 'fix', `The ISBN ${m[1]} does not match any book`, `رقم ISBN ‏${m[1]} لا يطابق أي كتاب`);
    }
    if (scopusHit?.({ ...r, ...(c || {}), raw: r.raw })) say(r.number, r.raw, 'look', 'Its journal is one Scopus stopped indexing', 'مجلته أوقفت Scopus فهرستها');
  });
  const { refs: listed, flaws } = referenceFlaws(refText);
  const numberAt = (index) => listed.find((r) => r.index === index)?.number;
  for (const f of flaws) {
    const n = numberAt(f.index);
    if (f.kind === 'duplicate') { say(n, f.raw, 'fix', `The same as reference ${numberAt(f.other) ?? f.other}`, `مطابق للمرجع ${numberAt(f.other) ?? f.other}`); byNumber.get(n ?? wordsKey(f.raw)).sameAs = numberAt(f.other) ?? null; }
    if (f.kind === 'noYear') say(n, f.raw, 'look', 'It has no year', 'بلا سنة');
    if (f.kind === 'short') say(n, f.raw, 'look', 'It is too short for a reader to find', 'أقصر من أن يجده القارئ');
  }
  const out = [...byNumber.values()].map((r) => ({
    id: `ref:${r.number ?? ''}:${wordsKey(r.raw)}`, line: 'references', level: r.level, kind: 'reference', number: r.number ?? null, sameAs: r.sameAs,
    en: `Reference ${r.number ?? ''}`.trim(), ar: `المرجع ${r.number ?? ''}`.trim(), whyEn: r.whys.map((w) => w[0]).join('. '), whyAr: r.whys.map((w) => w[1]).join('. '),
    // Beside the match with the published record, which the reference's own card explains.
    moreEn: r.whys.filter((w) => !w[2]).map((w) => w[0]).join('. '), moreAr: r.whys.filter((w) => !w[2]).map((w) => w[1]).join('. '), quote: r.raw,
  }));
  // The numbers are one thing to put right, for the whole paper at once, never a fault of each reference (phone test, 25 Dec 2026).
  const order = orderNeeded(doc);
  if (order || (order === null && flaws.some((f) => f.kind === 'numbering'))) {
    out.unshift({ id: 'refs-order', line: 'references', level: 'fix', kind: 'order', byApp: order === true, en: 'The reference numbers are out of order', ar: 'أرقام المراجع غير مرتبة',
      whyEn: order ? 'One tap numbers the list and every citation in the order they are first cited.' : 'The list could not be read as a numbered list, so number it by hand.', whyAr: order ? 'ضغطة واحدة ترقّم القائمة وكل استشهاد بترتيب أول ذكر.' : 'تعذّرت قراءة القائمة كقائمة مرقمة، فرقّمها يدويًا.' });
  }
  // The papers saved to the project: retracted ones, and those OpenAlex marks as something to look at.
  for (const p of (papers || []).filter((x) => x.retracted === true)) {
    out.unshift({ id: `retracted:${wordsKey(p.doi || p.title)}`, line: 'references', level: 'fix', kind: 'retracted', en: 'A retracted paper is among your references', ar: 'ورقة مسحوبة بين مراجعك',
      whyEn: 'Do not cite it, or say in the text that it was retracted.', whyAr: 'لا تستشهد بها، أو اذكر في النص أنها سُحبت.', quote: p.title || p.doi, to: '/library' });
  }
  const flagged = (papers || []).filter((p) => p.retracted !== true && flagsFor(p).length);
  if (flagged.length) {
    out.push({ id: `library-flags:${flagged.length}`, line: 'references', level: 'look', kind: 'library', en: `${flagged.length} saved ${plural(flagged.length, 'paper is', 'papers are')} a preprint, not research, or never cited`, ar: `${flagged.length} أوراق محفوظة نسخ أولية أو ليست بحثًا أو لم يُستشهد بها`,
      whyEn: 'Each may be fine. Say so, or use a peer-reviewed paper instead.', whyAr: 'قد تكون مقبولة. وضّح ذلك أو استبدلها بورقة محكّمة.', rows: flagged.map((p) => p.title || p.doi), to: '/library' });
  }
  // Citations in the text against the list, as one finding that opens every case.
  if (refs.length && body) {
    const rawOf = (n) => listed.find((r) => r.number === n)?.raw || '';
    const leftAlone = [];
    const audit = citationAudit(body, refText).findings.filter((f) => !(order && ['order', 'gap', 'duplicate-number'].includes(f.kind)))
      .filter((f) => { if (!left?.[citeKey(f, rawOf(f.n))]) return true; leftAlone.push(String(f.n ?? '')); return false; });
    const m = citationMatch(body, refText);
    const rows = audit.map((f) => f.detail);
    const have = new Set(rows.join(' ').match(/\d+/g) || []);
    for (const n of m.missing) if (!leftAlone.includes(String(n)) && !rows.some((r) => r.includes(n))) rows.push(`Citation ${n} has no reference-list entry`);
    if (m.style === 'none' && !rows.length) rows.push('No citations were found in the text');
    for (const i of m.uncited) { const r = listed.find((x) => x.index === i); if (r && m.style === 'author-year' && !leftAlone.includes(String(r.number)) && !have.has(String(r.number))) rows.push(`Reference ${r.number} is never cited in the text`); }
    if (rows.length) {
      const hard = audit.some((f) => f.kind === 'cited-not-listed' || f.kind === 'duplicate-number') || m.missing.length > 0 || m.style === 'none';
      out.unshift({ id: 'gap:cite-audit', line: 'references', level: hard ? 'fix' : 'look', kind: 'gap', gap: gaps.find((g) => g.id === 'cite-audit') || { id: 'cite-audit', severity: 'medium', en: 'Citations and the reference list do not match.', ar: 'الاستشهادات وقائمة المراجع لا تتطابق.' },
        en: `${rows.length} ${plural(rows.length, 'problem')} between the citations and the list`, ar: `${rows.length} مشكلات بين الاستشهادات والقائمة`, whyEn: 'Cited with no entry, or listed but never cited.', whyAr: 'استشهاد بلا مرجع، أو مرجع لم يُستشهد به، أو ترقيم خارج الترتيب.', rows });
    }
  }
  return out;
}

// --------------------------------------------------------------------- writing

const REVIEW_TYPE = {
  accuracy: ['Accuracy', 'الدقة'], content: ['Missing content', 'محتوى ناقص'], claim: ['Claim', 'ادعاء'], clarity: ['Clarity', 'الوضوح'], language: ['Language', 'اللغة'],
};
const FLAG_NAME = {
  leftover: ['Left over from a chat tool', 'بقايا من أداة محادثة'], empty: ['Wording that says little', 'صياغة قليلة المعنى'],
  claims: ['Claim stronger than its source', 'ادعاء أقوى من مصدره'], style: ['Style', 'الأسلوب'], across: ['Not the same in every part', 'غير متسق بين الأجزاء'],
};

/** Paragraphs the English writing rules may read: not headings, lists of contents, tables, figures, references or Arabic. */
function readable(doc, tree) {
  const skip = new Set(tree.filter((n) => n.arabic || /reference|bibliograph|appendi|content|المراجع|الملاحق|المحتويات/i.test(n.title || '')).flatMap((n) => allIds(n)));
  return doc.paras.filter((p, k) => {
    const t = cur(p).trim();
    return t && !skip.has(p.id) && !isHeading(t) && !t.startsWith('|') && !t.startsWith('[[figure') && !mostlyArabic(t) && !isContentsLine(doc, k);
  });
}

/** The sentence of a paragraph that holds these words. */
function sentenceWith(text, words) {
  const at = String(text).indexOf(words);
  const parts = String(text).match(/[^.!?]*(?:[.!?](?!\s)[^.!?]*)*[.!?]*\s*/g) || [];
  let k = 0;
  for (const p of parts) { if (at >= k && at < k + p.length) return p.trim().includes(words) ? p.trim() : String(text); k += p.length; }
  return String(text);
}

/** A capital P before a sign written small, everywhere, as one fix. */
function smallP(paras) {
  const list = paras.map((p) => [p, cur(p).replace(/\bP(?=\s*[<=>≤]\s*0?\.\d)/g, 'p')]).filter(([p, t]) => t !== cur(p)).map(([p, t]) => ({ kind: 'replace', find: cur(p), text: t, whole: true, ids: [p.id] }));
  return list.length ? { fix: { kind: 'many', list, why: 'One form for p values' } } : {};
}

/** The fix for what the parts of the paper say differently, when it is only a matter of writing it once. */
function acrossFix(f, doc, tree, paras) {
  if (f.kind === 'abstract') {
    const n = String(f.detail).split(',')[0];
    const p = paras.find((x) => new RegExp(`(^|[^\\d.])${n.replace(/\./g, '\\.')}($|[^\\d])`).test(cur(x)));
    return p ? { quote: sentenceWith(cur(p), n) } : null;
  }
  if (f.kind !== 'abbreviation') return null;
  const abbr = f.detail || (f.why[0].match(/^([A-Z][A-Za-z0-9]+) is /) || [])[1];
  if (!abbr) return null;
  const abstract = new Set(tree.filter((n) => /^\W*abstract\b/i.test(n.title || '')).flatMap((n) => allIds(n)));
  const text = new Map(paras.map((p) => [p.id, cur(p)]));
  const re = new RegExp(`((?:[A-Za-z][\\w'-]*[\\s-]+){0,6}?[A-Za-z][\\w'-]*)\\s*[([]${abbr}s?[)\\]]`, 'g');
  const long = definedAbbreviations(paras.map(cur).join('\n')).filter((d) => d.abbr === abbr).map((d) => d.full).find((x) => spells(x, abbr)) || '';
  let list = [];
  // The list of abbreviations is not a first use: it stays as it is.
  const inText = paras.filter((p) => !isAbbreviationList(cur(p)));
  for (const zone of [inText.filter((p) => abstract.has(p.id)), inText.filter((p) => !abstract.has(p.id))]) {
    let defined = false;
    for (const p of zone) {
      let t = text.get(p.id);
      if (!defined && long) {
        // Used before it is written out: the full term goes to the first use.
        const first = t.search(new RegExp(`\\b${abbr}\\b`));
        const here = t.search(new RegExp(`[([]${abbr}s?[)\\]]`));
        if (first >= 0 && (here < 0 || first < here)) { t = t.replace(new RegExp(`\\b${abbr}\\b`), `${long} (${abbr})`); defined = true; }
      }
      let keep = !defined || t !== text.get(p.id) ? 1 : 0;
      t = t.replace(re, (all, words) => {
        if (keep) { keep -= 1; defined = true; return all; }
        // The full words are there again: the short form is enough. Other words before it stay.
        const w = words.split(/\s+/);
        for (let n = 1; n <= w.length; n += 1) if (spells(w.slice(-n).join(' '), abbr)) return [...w.slice(0, -n), abbr].join(' ');
        return words;
      });
      if (t !== text.get(p.id)) list.push({ kind: 'replace', find: cur(p), text: t, whole: true, ids: [p.id] });
    }
  }
  return list.length ? { fix: { kind: 'many', list, why: `${abbr} written out once` } } : null;
}

/** A suggestion with the words it changes as they read today; null when that sentence is already rewritten. */
function asItReads(r, byId, doc) {
  const { item } = r;
  const has = (t) => squash(t).toLowerCase().includes(squash(item.find).toLowerCase());
  const own = (r.unit.ids || []).map((id) => byId.get(id)).filter(Boolean);
  if ([byId.get(r.paraId), ...own, ...doc.paras].some((p) => p && has(cur(p)))) return item;
  const to = item.edited ?? item.replace;
  for (const p of own.length ? own : doc.paras) {
    const now = closestPassage(cur(p), item.find, 0.75);
    if (!now) continue;
    if (alike(now, to) >= alike(now, item.find) || squash(now) === squash(to)) return null;
    r.paraId = p.id;
    return { ...item, find: now };
  }
  return null;
}

const CITE_TALK = /,?\s*(?:and|also|while)?\s*\b(?:fix(?:es)?|correct(?:s|ing)?|updat(?:es|ing)|adjust(?:s|ing)?|renumber(?:s|ing)?)\s+(?:the\s+)?citations?(?:\s+numbers?)?/i;
/** A suggestion kept to the sentences it is about, with the citations the text has now; null when nothing is left of it. */
function onePoint(item, abbrs) {
  const to = item.edited ?? item.replace;
  const find = onlyItsOwn(item.find, to, item.why);
  const words = keepCitations(find, to);
  if (words === null) return null;
  const why = squash(String(item.why || '').replace(CITE_TALK, '')).replace(/^\W+/, '');
  const flag = item.fromData || needsOwnCheck(find, words, abbrs) ? (item.flag || 'numbers') : ['numbers', 'name'].includes(item.flag) ? '' : item.flag;
  return { ...item, find, replace: item.edited === undefined ? words : item.replace, ...(item.edited === undefined ? {} : { edited: words }), why: why || item.why, flag };
}

function writingFindings({ text, doc, tree, analysis, checks, refText, review, extra, corrections }) {
  const out = [];
  const paras = readable(doc, tree);
  // Layer a: the rules, one change per paragraph.
  const plain = paras.map(cur).join('\n');
  const spelling = spellingConflicts(plain);
  const usage = usageConflicts(plain);
  for (const p of paras) {
    const before = cur(p);
    if (holdsTableCells(before) || isTableText(before)) continue; // cells are not a sentence
    const one = rewriteParagraph(before, { spelling, usage });
    const two = layerA(one.text || before);
    if (!two.text || squash(two.text) === '' || two.text === before) continue;
    const notes = [...one.notes, ...two.fixes.filter((f) => !['double-space', 'space-punct'].includes(f.rule)).map((f) => f.why)];
    if (!notes.length) notes.push('Spacing');
    const whys = [...new Set(notes)];
    out.push({ id: `rule:${wordsKey(before)}`, line: 'writing', layer: 'a', level: 'look', kind: 'rule', en: 'Usage and spelling', ar: 'الاستخدام والإملاء', whyEn: whys.join('. '), whyAr: whys.join('. '),
      quote: before, paraId: p.id, fix: { kind: 'replace', find: before, text: two.text, whole: true, ids: [p.id], why: whys[0].slice(0, 140) } });
  }
  // Consistency the rules above cannot settle by themselves.
  for (const c of consistencyCheck(plain)) {
    if (['spelling', 'spacing', 'figure', 'number'].includes(c.type) || /0\.000/.test(c.detail) || c.type === 'abbreviation') continue;
    out.push({ id: `use:${wordsKey(c.detail)}`, line: 'writing', layer: 'a', level: 'look', kind: 'use', en: 'One form throughout', ar: 'صيغة واحدة في كل النص', whyEn: c.detail, whyAr: c.detail, ...(c.type === 'pvalue' ? smallP(paras) : {}) });
  }
  const whole = paras.map(cur).join('\n') === plain ? docText(doc) : plain;
  /** What to do about an abbreviation the text never writes out; null when the paper's own list gives it. */
  const undefinedAbbr = (abbr, count) => {
    // Written out once already, however it is spelt there.
    if (new RegExp(`[a-z][ ]*[([]${abbr}s?[)\\]]`).test(whole)) return null;
    const base = { id: `abbr:${abbr}`, line: 'writing', layer: 'a', level: 'look', kind: 'abbreviation', abbr };
    const has = new RegExp(`\\b${abbr}\\b`);
    const slip = slipOf(whole, abbr);
    if (slip) {
      const list = paras.filter((p) => has.test(cur(p))).map((p) => ({ kind: 'replace', find: cur(p), text: cur(p).replace(new RegExp(`\\b${abbr}\\b`, 'g'), slip), whole: true, ids: [p.id] }));
      const at = paras.find((p) => has.test(cur(p)) && /[a-z][.!?]$/.test(cur(p).trim()) && !/\.{4}/.test(cur(p))) || paras.find((p) => has.test(cur(p)));
      return at ? { ...base, en: `"${abbr}" looks like a slip for "${slip}"`, ar: `يبدو أن "${abbr}" خطأ كتابي لـ"${slip}"`, whyEn: `Your paper writes "${slip}" everywhere else.`, whyAr: `تكتب ورقتك "${slip}" في كل موضع آخر.`, quote: sentenceWith(cur(at), abbr), paraId: at.id, fix: { kind: 'many', list, why: `${abbr} corrected to ${slip}` } } : null;
    }
    const known = termOf(whole, abbr);
    if (known?.from === 'list') return null;
    const name = { ...base, en: `"${abbr}" is never written out`, ar: `لم يُكتب "${abbr}" كاملًا`, whyEn: `Used ${count} ${plural(count, 'time')}. Write the full term at its first use.`, whyAr: `استُخدم ${count} مرات. اكتب المصطلح كاملًا عند أول ذكر.` };
    const term = known?.from === 'paper' ? known.term : '';
    const home = term ? paras.find((p) => cur(p).includes(term) && !cur(p).includes(`${abbr}:`)) : null;
    if (home) { const q = sentenceWith(cur(home), term); return { ...name, quote: q, paraId: home.id, fix: { kind: 'replace', find: q, text: q.replace(term, `${term} (${abbr})`), ids: [home.id], why: `Define ${abbr}` } }; }
    const use = paras.find((p) => has.test(cur(p)) && !new RegExp(`\\b${abbr}\\s*[:=]`).test(cur(p)));
    if (!use) return name;
    const q = sentenceWith(cur(use), abbr);
    // The usual meaning is offered ready to add, for the author to look at first.
    if (known) return { ...name, quote: q, paraId: use.id, care: true, careEn: `This is the usual meaning of ${abbr}. Look that it is yours.`, careAr: `هذا هو المعنى المعتاد لـ${abbr}. تأكد أنه المقصود.`, fix: { kind: 'replace', find: q, text: q.replace(has, `${known.term} (${abbr})`), ids: [use.id], why: `${abbr} written out` } };
    return { ...name, quote: q, paraId: use.id, blank: { en: `What does ${abbr} stand for?`, ar: `ماذا يعني ${abbr}؟`, abbr, ids: [use.id] } };
  };
  for (const { abbr, count } of abbreviationUses(plain)) {
    if (KNOWN.has(abbr)) continue; // a reader knows SPSS and WHO without the words
    const f = undefinedAbbr(abbr, count);
    if (f) out.push(f);
  }
  // The same sentence twice in one chapter: the second one goes.
  const top = new Map(tree.flatMap((n) => allIds(n).map((id) => [id, n])));
  const groups = new Map();
  for (const p of paras) { const n = top.get(p.id); if (!isTableText(cur(p)) && !holdsTableCells(cur(p))) groups.set(n, [...(groups.get(n) || []), p]); }
  for (const r of saidTwice([...groups.values()], cur)) {
    out.push({ id: `twice:${wordsKey(r.sentence)}`, line: 'writing', layer: 'a', level: 'fix', kind: 'twice', en: 'The same sentence stands twice', ar: 'الجملة نفسها مكررة', whyEn: 'It is said once already in this chapter. This takes the second one out.', whyAr: 'وردت مرة من قبل في هذا الفصل. هذا يحذف الثانية.',
      quote: cur(r.p), paraId: r.p.id, fix: { kind: 'replace', find: cur(r.p), text: r.text, whole: true, ids: [r.p.id], why: 'Said twice' } });
  }
  // Wording, claims, chat leftovers, and parts that disagree.
  const byId = new Map(doc.paras.map((p) => [p.id, p]));
  const sections = tree.filter((n) => !n.arabic).map((n) => ({ title: n.title || '', text: allIds(n).map((id) => cur(byId.get(id) || { o: '' })).join('\n') }))
    .filter((s) => !/reference|bibliograph|appendi|acknowledg|content|المراجع|الملاحق|شكر|المحتويات/i.test(s.title));
  for (const f of writingQuality({ text, sections, references: analysis.references || [], checks: checks || [], refText }).flags) {
    if (f.group === 'refs') continue;
    // The parts compared with each other often say again what a rule above already says and can
    // fix. It is one thing to look at, so the reason joins that finding instead of a second row.
    if (f.group === 'across') {
      const said = (words) => words.some((w) => w && new RegExp(`(^|[^A-Za-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z]|$)`).test(f.why[0]));
      const twin = out.find((o) => o.kind === 'abbreviation' && said([o.abbr]))
        || out.find((o) => o.kind === 'rule' && said([...o.whyEn.matchAll(/"([^"]+)"/g)].map((m) => m[1])));
      if (twin) { twin.whyEn = `${twin.whyEn.replace(/\.$/, '')}. ${f.why[0]}`; twin.whyAr = `${twin.whyAr.replace(/\.$/, '')}. ${f.why[1]}`; continue; }
    }
    // Never written out, though a list of abbreviations may give it: the same answer as above.
    const never = f.group === 'across' && f.kind === 'abbreviation' && f.why[0].match(/^([A-Z][A-Za-z0-9]+) is used (\d+) times but never defined/);
    if (never) { const one = undefinedAbbr(never[1], Number(never[2])); if (one) out.push(one); continue; }
    // Who said so is found on the page of the sources; where nothing asks for one, the sentence says it by itself.
    if (f.kind === 'vague' && f.quote && !f.fix) {
      const at = paras.find((p) => cur(p).includes(f.quote));
      const s = at ? sentenceWith(cur(at), f.quote) : '';
      if (!s || sentencesNeedingSource(s).length || paperNeeds(cur(at)).some((x) => s.includes(x.text) || x.text.includes(s))) continue;
      const i = s.indexOf(f.quote);
      const rest = s.slice(i + f.quote.length).replace(/^\s*,?\s*(?:that\b)?\s*,?\s*/i, '');
      if (i > 3 || !/^[\p{L}\d]/u.test(rest) || rest.split(/\s+/).length < 4) continue;
      f.quote = s; f.fix = { find: s, text: rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) };
    }
    const plainly = f.group === 'empty' && f.quote && !f.fix ? plainer(f.quote) : '';
    const name = FLAG_NAME[f.group] || FLAG_NAME.style;
    const whole = f.group === 'across' ? acrossFix(f, doc, tree, paras) : null;
    out.push({ id: `word:${f.kind}:${wordsKey(f.quote || f.section || f.why[0])}`, line: 'writing', layer: 'a', level: f.group === 'leftover' || f.group === 'across' ? 'fix' : 'look', kind: f.group, en: name[0], ar: name[1],
      whyEn: f.why[0], whyAr: f.why[1], quote: f.quote || whole?.quote || '', ...(whole?.fix ? { fix: whole.fix } : plainly ? { fix: { kind: 'replace', find: f.quote, text: plainly, why: 'Plainer wording' } } : f.fix ? { fix: { kind: 'replace', find: f.fix.find, text: f.fix.text, why: f.why[0].slice(0, 140) } } : {}) });
  }
  const { abbrs } = guardContext(docText(doc), doc);
  // The language and content reading of every chapter: its own list, kept with the document.
  for (const [chapter, rows] of placeReview(doc, review?.units || [], tree, { corrections })) {
    for (const r of rows) {
      if (!waitsForPerson(r.item)) continue; // the same rule as the chapter badges (reviewchapters.js)
      const now = r.item.kind === 'replace' ? asItReads(r, byId, doc) : r.item;
      if (!now) continue; // the sentence was rewritten since, so there is nothing left to change
      const own = now.kind === 'replace' ? onePoint(now, abbrs) : now;
      if (!own) continue; // it changed nothing but the citations, which have their own page
      // A new sentence that would itself need a source only makes work on another page.
      if (own.kind === 'add' && !citeGroups(own.edited ?? own.text).length && !namedCites(own.edited ?? own.text).length && sentencesNeedingSource(own.edited ?? own.text).length) continue;
      r.item = own;
      const name = REVIEW_TYPE[r.item.type] || REVIEW_TYPE.language;
      out.push({ id: `review:${r.unit.key}:${r.item.id}`, line: 'writing', layer: layerOfSuggestion({ from: r.item.find, to: r.item.replace || r.item.text, why: r.item.why }), level: r.item.type === 'accuracy' ? 'fix' : 'look', kind: 'review', en: name[0], ar: name[1],
        whyEn: r.item.why || '', whyAr: r.item.why || '', quote: r.item.kind === 'add' ? '' : r.item.find, add: r.item.kind === 'add' ? (r.item.edited ?? r.item.text) : '', after: r.item.edited ?? r.item.replace, state: r.state,
        care: r.item.kind === 'replace' && needsOwnCheck(r.item.find, r.item.edited ?? r.item.replace, abbrs),
        ...(r.item.kind === 'replace' ? { changes: whatChanges(r.item.find, r.item.edited ?? r.item.replace), share: shareChanged(r.item.find, r.item.edited ?? r.item.replace) } : {}), paraId: r.paraId, chapter, unitKey: r.unit.key, itemId: r.item.id, item: r.item, unitIds: r.unit.ids || [] });
    }
  }
  // What the language and study-design layers said when they were asked (writingLayers.js).
  const flatText = squash(text);
  for (const s of extra?.sentences || []) {
    const said = (s.fixes || []).length ? asItStands(flatText, s.text) : '';
    if (!said) continue;
    for (const f of s.fixes || []) {
      if (f.layer === 'a') continue;
      const judge = f.layer === 'c';
      const to = judge || !f.to ? '' : keepCitations(said, f.to);
      if (to === null) continue;
      out.push({ id: `layer:${f.layer}:${wordsKey(s.text)}`, line: 'writing', layer: f.layer, level: 'look', kind: 'layer', en: judge ? 'Study design' : 'Language', ar: judge ? 'تصميم الدراسة' : 'اللغة',
        whyEn: [f.why, f.guideline ? `Guideline: ${f.guideline}` : ''].filter(Boolean).join(' '), whyAr: [f.why, f.guideline ? `الدليل: ${f.guideline}` : ''].filter(Boolean).join(' '), quote: said,
        ...(!to ? {} : { fix: { kind: 'replace', find: said, text: to, why: f.why || 'Language' }, changes: whatChanges(said, to), share: shareChanged(said, to), care: needsOwnCheck(said, to, abbrs) }) });
    }
  }
  return out;
}

// --------------------------------------------------------------------- results

const SAYS_P = '\\bp\\s*-?\\s*(?:values?)?\\s*(?:=|<|≤|was|of|is)?\\s*\\(?\\s*';
const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const showP = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3));

/** The author's own sentence that gives this p value, as it stands in one paragraph: { quote, id, at } or null. */
function whereItSays(doc, sentence, written) {
  const re = new RegExp(`${SAYS_P}${reEsc(written)}(?!\\d)`, 'i');
  const flat = squash(sentence);
  for (const [at, p] of doc.paras.entries()) {
    const t = squash(cur(p));
    if (isTableRow(t) || !re.test(t)) continue;
    const parts = t.split(/(?<=[.!?])\s+(?=[A-Z("“])/);
    const quote = parts.find((x) => re.test(x) && (flat.includes(x) || x.includes(flat))) || (parts.length === 1 && flat.includes(t.slice(0, 80)) ? t : '');
    // A page number and the caption above it, run into the sentence by a PDF, are not part of it.
    if (quote) return { quote: quote.replace(/^.*\|\s*P\s*a\s*g\s*e\s+/i, ''), id: p.id, at };
  }
  return null;
}

/** The same p value in the table under that sentence, as a change to its row. */
function inTheTable(doc, at, written, to) {
  for (const p of doc.paras.slice(at + 1, at + 40)) {
    const t = cur(p);
    if (/^\s*(\d+(\.\d+)+|chapter)\b/i.test(t)) return null;
    if (!isTableRow(t)) continue;
    const cells = rowCells(t);
    const k = cells.findIndex((c) => c === String(written) || c === String(written).replace(/^0/, ''));
    if (k >= 0) return { kind: 'replace', find: t, whole: true, ids: [p.id], text: makeRow(cells.map((c, i) => (i === k ? to : c))) };
  }
  return null;
}

/** A sentence with the wrong mean or median put right from the data, or null. */
function rightFigure(sentence, fact) {
  if (fact.kind !== 'number') return null;
  const m = sentence.match(/\b(mean|average|median)\b[^\d]{0,60}?(-?\d+(?:\.\d+)?)/i);
  if (!m) return null;
  const right = /median/i.test(m[1]) ? fact.median : fact.mean;
  if (!Number.isFinite(right)) return null;
  const d = (m[2].split('.')[1] || '').length || 1;
  const words = m[0].slice(0, -m[2].length) + right.toFixed(d);
  return sentence.replace(m[0], words);
}

function resultFindings({ text, doc, whole = text, sections, dataset, plan, corrections = [], tests = null }) {
  const out = [];
  const push = (kind, level, en, ar, whyEn, whyAr, quote = '', more = {}) => out.push({ id: `result:${kind}:${wordsKey(quote || whyEn)}`, line: 'results', level, kind, en, ar, whyEn, whyAr, quote, ...more });
  for (const f of statCheck(text)) {
    if (/0\.000/.test(f.problem)) continue; // the rules write it as p < 0.001
    const to = agreeWith(f.sentence, f.says);
    push('p-wording', 'fix', 'The words and the p value disagree', 'الصياغة وقيمة p لا تتفقان', f.problem, f.problem, f.sentence, to ? { fix: { kind: 'replace', find: f.sentence, text: to, why: 'Wording agrees with the p value' }, care: true, careEn: 'Check which one is right first: the words or the p value.', careAr: 'تحقق أولًا أيهما الصحيح: الكلمات أم قيمة p.' } : {});
  }
  if (!dataset) return out;
  const results = sections.results || '';
  const facts = dataFacts(dataset.fields, dataset.records);
  if (results && facts.length) {
    const cmp = compareResults(results, facts, crossPercents(dataset.fields, dataset.records), crossPercents(dataset.fields, dataset.records, true));
    /** The arguments of a finding for a sentence whose counts are not those of its variable, or null. */
    const sharesFix = (sentence) => {
      const right = rightShares(sentence, facts);
      if (!right) return null;
      const name = right.fact.label || right.fact.name;
      const table = alsoSays(results, right.fact, sentence);
      return [`${name}: the numbers are not those of your data`, `${name}: الأرقام ليست أرقام بياناتك`,
        `Your data file gives ${right.says}.${table ? ' Your own table says the same.' : ''}`, `يعطي ملف بياناتك: ${right.says}.${table ? ' ويقول جدولك الشيء نفسه.' : ''}`,
        sentence, { fix: { kind: 'replace', find: sentence, text: right.text, why: 'The counts of your data' }, care: true, careEn: 'It changes numbers. Read it before you add it.', careAr: 'يغيّر أرقامًا. اقرأه قبل إضافته.' }];
    };
    for (const r of cmp.rows.filter((x) => x.status === 'differs')) {
      const shares = r.fact.kind === 'categorical' ? sharesFix(r.sentence) : null;
      if (shares) { push('differs', 'fix', ...shares); continue; }
      // With no figure to put in its place, the whole sentence as the data give it.
      const to = rightFigure(r.sentence, r.fact) || (/^[A-Z]/.test(r.sentence) && /[.!?]$/.test(r.sentence) && !isTableRow(r.sentence) ? sentenceFor(r.fact) : '');
      push('differs', 'fix', `${r.fact.label || r.fact.name}: not the same as your data`, `${r.fact.label || r.fact.name}: لا يطابق بياناتك`, `A figure in this sentence matches nothing in your data file, which gives: ${r.fact.line}`, `رقم في هذه الجملة لا يطابق شيئًا في ملف بياناتك، الذي يعطي: ${r.fact.line}`, r.sentence, to && to !== r.sentence ? { fix: { kind: 'replace', find: r.sentence, text: to, why: 'The figure of your data' }, care: true } : {});
    }
    for (const m of missingResults({ dataset, rows: tests?.rows, skipped: tests?.skipped, outcome: tests?.outcome, text: whole, results, sections })) {
      out.push({ id: `result:add:${m.id}`, line: 'results', level: m.asked ? 'fix' : 'look', kind: 'add-result', optional: !m.asked, en: `Not in your results yet: ${m.label}`, ar: `غير موجود في نتائجك بعد: ${m.label}`, whyEn: m.why[0], whyAr: m.why[1], quote: '',
        advise: m.advise, already: m.already,
        fix: { kind: 'result', section: 'results', text: m.sentence, table: m.table, caption: m.caption, rows: m.rows, note: m.note, discuss: m.asked ? m.discuss : '', why: `Result added: ${m.label}` } });
    }
    const said = new Set(out.map((o) => o.quote));
    const loose = new Map();
    for (const u of cmp.unmatched) if (!said.has(u.sentence)) loose.set(u.sentence, [...(loose.get(u.sentence) || []), u.value]);
    for (const [sentence] of loose) {
      // Only what comes with its corrected sentence is asked of the author. The other percentages the file does
      // not give are listed under "See every analysis": many are right, and "not found" is no help by itself.
      const fix = sharesFix(sentence);
      if (fix) push('unmatched', 'fix', ...fix);
    }
    for (const s of cmp.placeholders) push('placeholder', 'fix', 'A number is still to be filled in', 'رقم لم يُملأ بعد', 'A bracket was left in your results.', 'بقي قوس فارغ في نتائجك.', s);
    for (const f of pValueFlags(results, dataset.fields, dataset.records, plan || [], { cluster: tests?.rows?.find(r => r.spec?.cluster)?.spec.cluster })) {
      const c = correctionFor(corrections, f.vars);
      const at = whereItSays(doc, f.sentence, f.written);
      const quote = at?.quote || f.sentence;
      if (c) {
        // The correction stands beside it already.
        if (flatText(text).includes(flatText(c.sentence))) continue;
        const more = `With ${f.test} (p ${f.p < 0.001 ? '< 0.001' : `= ${showP(f.p)}`}), t${c.sentence.slice(1)}`;
        push('not-significant', 'fix', 'Your data do not support calling this significant', 'بياناتك لا تدعم وصف هذه النتيجة بأنها ذات دلالة', `${f.test} gives p = ${showP(f.p)}. ${c.sentence}`, `يعطي ${f.test} قيمة p = ${showP(f.p)}. بعد التصحيح لم تعد النتيجة ذات دلالة إحصائية.`, quote,
          at ? { paraId: at.id, fix: { kind: 'replace', find: quote, ids: [at.id], text: `${/[.!?]$/.test(quote) ? quote : `${quote}.`} ${more}`, why: 'What the result is once corrected' }, care: true, careEn: 'Your sentence stays and the corrected result follows it. Change the word "significant" too if you agree.', careAr: 'تبقى جملتك وتليها النتيجة بعد التصحيح. غيّر كلمة "significant" أيضًا إن وافقت.' } : {});
        continue;
      }
      const swap = at && quote.replace(new RegExp(`(${SAYS_P})${reEsc(f.written)}(?!\\d)`, 'i'), (_, lead) => `${f.p < 0.001 ? lead.replace(/[=<≤]\s*$/, '') : lead}${showP(f.p)}, ${f.test}`);
      const row = at && inTheTable(doc, at.at, f.written, showP(f.p));
      push('better-test', f.changes ? 'fix' : 'look', `${f.test} fits this table better`, `${f.test} أنسب لهذا الجدول`, `Expected counts are below 5. ${f.test} gives p = ${showP(f.p)}.${f.changes ? ' The conclusion changes too.' : ' The conclusion stays the same.'}`, `الأعداد المتوقعة أقل من 5. يعطي ${f.test} قيمة p = ${showP(f.p)}.`, quote,
        swap ? { paraId: at.id, fix: { kind: 'replace', find: quote, ids: [at.id], text: swap, why: f.test, ...(row ? { also: [row] } : {}) }, care: true, careEn: row ? 'The p value in the table under it is changed with it.' : 'If the table under it gives the old p value, change it there too.', careAr: row ? 'تتغير معها قيمة p في الجدول أسفلها.' : 'إن كان الجدول أسفلها يذكر القيمة القديمة فغيّرها هناك أيضًا.' } : {});
    }
  }
  const c = dataCompleteness([dataset]);
  if (c.complete != null && c.complete < 0.9) {
    const share = Math.round((c.empty / c.cells) * 100);
    push('empty-cells', 'look', `${share}% of the cells in your data file are empty`, `${share}% من خلايا ملف بياناتك فارغة`, 'Say in the methods how missing values were handled.', 'اذكر في المنهجية كيف تعاملت مع القيم المفقودة.', '', { fix: { kind: 'append', section: 'methods', text: `Of all the values in the data file, ${share}% were missing. Each analysis used the participants with complete values for its variables.`, why: 'Missing values' }, care: true, careEn: 'Add it only if this is what was done.', careAr: 'أضفها فقط إن كان هذا ما جرى.' });
  }
  return out;
}

// --------------------------------------------------------------------- methods

const TO_REFERENCES = new Set(['no-refs', 'few-refs', 'old-refs', 'ready-references']);
const ITEM_COVERED = { 4: ['design'], 10: ['sample'], 12: ['analysis-plan'], 13: ['method-flow'], 16: ['method-prevalence-ci', 'ci'] };
const COVERED = { ethics: ['ready-ethics', 'ready-consent'], limitations: ['ready-limitations'], sample: ['sample'], analysis: ['analysis-plan'], design: ['design'] };

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const monthNo = (m, y) => Number(y) * 12 + 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m.toLowerCase()) / 3;
/** A date outside the study period with the one year that puts it inside: { find, text } or null. */
function rightYear(said, text) {
  const d = String(said || '').match(new RegExp(`^(.*?\\b${MONTH}\\b\\D{0,3})((?:19|20)\\d{2})$`, 'i'));
  const span = String(text).match(new RegExp(`\\b${MONTH}\\.?,? ((?:19|20)\\d{2})\\s*(?:to|until|and|through|[-\u2013])\\s*(?:the end of )?${MONTH}\\.?,? ((?:19|20)\\d{2})`, 'i'));
  if (!d || !span) return null;
  const from = monthNo(span[1], span[2]); const to = monthNo(span[3], span[4]);
  const years = [...new Set([Number(span[2]), Number(span[4])])].filter((y) => { const at = monthNo(d[2], y); return at >= from && at <= to; });
  return years.length === 1 && String(years[0]) !== d[3] ? { find: said, text: `${d[1]}${years[0]}` } : null;
}

function gapFindings({ gaps, text, analysis, body, sections, dataset = null, tests = null }) {
  const out = [];
  const ids = new Set(gaps.map((g) => g.id));
  const ch = chapterChecks('methods', text, analysis);
  const allReporting = ch.guideline && ch.guideline !== 'STROBE'
    ? runChecklist(ch.guideline, text, splitSections) : ch.checklist || [];
  const left = allReporting.filter(i => !i.found);
  const thesis = /thesis|dissertation|clinical md|in partial fulfil/i.test(String(text).slice(0, 6000));
  const n = dataset?.records?.length;
  const words = (g) => {
    if (g.id === 'method-date-outside') {
      const to = rightYear((g.en.match(/"([^"]+)"/) || [])[1], text);
      if (to) return { quote: to.find, fix: { kind: 'replace', ...to, why: 'The year inside the study period' }, care: true, careEn: 'This is the year that falls inside your study period. Check it against your records first.', careAr: 'هذه هي السنة الواقعة ضمن فترة دراستك. تحقق منها في سجلاتك أولًا.' };
    }
    const q = quickFix(g, { analysis, sections, body, thesis });
    if (g.id === 'method-flow' && n && q?.fix) q.fix = { ...q.fix, text: `Of [number approached] people approached, ${n} took part and [number left out] were left out because [reasons]. [Say how many had missing data.]` };
    return !q ? {} : q.fix ? { fix: q.fix, quote: q.fix.kind === 'replace' ? q.fix.find : '' } : q.quote ? { quote: q.quote } : q.options?.length ? { options: q.options, ask: q.ask } : q.tool ? { tool: true, as: q.as || '' } : {};
  };
  for (const g of gaps) {
    if (g.id === 'guideline' && left.length) continue; // said once, with the items themselves, below
    if (g.id === 'originality' || g.id === 'cite-audit' || g.id === 'uncited') continue; // checked before publishing, the citation finding, and one finding for each sentence
    if (g.id === 'ready-references' && ids.has('no-refs')) continue; // the same thing said twice
    const line = TO_REFERENCES.has(g.id) ? 'references' : /^results-/.test(g.id) ? 'results' : 'methods';
    out.push({ id: `gap:${g.id}`, line, level: g.severity === 'high' ? 'fix' : 'look', kind: 'gap', gap: g, en: g.en, ar: g.ar, whyEn: '', whyAr: '', ...words(g) });
  }
  if (ch.present) {
    for (const i of ch.items.filter((x) => !x.ok)) {
      if ((COVERED[i.id] || []).some((id) => ids.has(id))) continue;
      out.push({ id: `methods:${i.id}`, line: 'methods', level: 'look', kind: 'component', en: `Not found in your methods: ${i.en}`, ar: `غير موجود في منهجيتك: ${i.ar}`, whyEn: '', whyAr: '', ...(i.draft ? { fix: { kind: 'append', section: 'methods', text: i.draft, why: i.en } } : {}) });
    }
  }
  // STROBE: one finding for each item, with its words filled from the data file and the paper, so each has the same three buttons.
  if (ch.guideline === 'STROBE') {
    const inResults = sections.results ? runChecklist('STROBE', text, splitSections).filter((i) => !i.found && ['13', '14', '15', '16', '17'].includes(String(i.n))) : [];
    for (const i of [...left, ...inResults]) {
      // The main outcome with its interval answers both 15 and 16.
      if (String(i.n) === '16' && inResults.some((x) => String(x.n) === '15')) continue;
      if (alreadyWritten(i, sections) || (ITEM_COVERED[i.n] || []).some((id) => ids.has(id))) continue;
      const line = ['13', '14', '15', '16', '17'].includes(String(i.n)) ? 'results' : 'methods';
      const d = itemDraft(i, { dataset, outcome: tests?.outcome || '', analysis, about: [analysis.title, sections.abstract, sections.objectives, sections.methods].filter(Boolean).join('\n') });
      const as = (words) => ({ kind: 'append', section: d.section, text: words, why: `STROBE ${i.n}` });
      out.push({ id: `item:STROBE:${i.n}`, line, level: 'look', kind: 'item', en: `${i.en} (STROBE ${i.n})`, ar: `${i.en} (STROBE ${i.n})`, whyEn: `Not found in your ${d.section}. A reviewer looks for it.`, whyAr: 'غير موجود في هذا القسم. يبحث المراجع عنه.',
        ...(d.options ? { ask: d.ask, options: d.options.map((o) => ({ label: o.label, fix: as(o.text) })) } : { fix: as(d.text) }) });
    }
    // Nothing of it left to write: the paper is still asked to name its guideline.
    const g = gaps.find((x) => x.id === 'guideline');
    if (g && left.length && !out.some((f) => f.kind === 'item')) out.push({ id: 'gap:guideline', line: 'methods', level: 'look', kind: 'gap', gap: g, tool: true, en: g.en, ar: g.ar, whyEn: '', whyAr: '' });
    return out;
  }
  if (left.length) {
    out.push({ id: `checklist:${ch.guideline}`, line: 'methods', level: 'look', kind: 'gap', tool: true, gap: { id: 'guideline', severity: 'medium', en: `${ch.guideline} reporting items to look at.`, ar: `بنود ${ch.guideline} التي تحتاج مراجعة.` },
      en: `${left.length} of ${allReporting.length} ${ch.guideline} screening cues have no text match`, ar: `${left.length} من ${allReporting.length} من بنود ${ch.guideline} غير موجودة`, whyEn: 'Text matches are not proof of compliance; verify against the official checklist.', whyAr: 'يبحث المراجع عن كل منها.', rows: left.map((i) => `${i.n ? `${i.n}. ` : ''}${i.en || i.text || i.item || ''}`) });
  }
  return out;
}

// --------------------------------------------------------------------- sources

/** One finding for each sentence that needs a source, with the rule it falls under. */
function sourceFindings(text, doc = null, left = {}) {
  const list = paperNeeds(text).map(({ text: s, need }) => {
    const n = needById(need);
    return { id: `claim:${wordsKey(s)}`, line: 'sources', level: 'look', kind: 'claim', need, en: 'A sentence with no source', ar: 'جملة بلا مصدر', whyEn: n.en, whyAr: n.ar, quote: s };
  });
  if (!doc) return list;
  return settleClaims(list, { doc, left, keyOf: (s) => `claim:${wordsKey(s)}`, neededBefore: () => paperNeeds(doc.paras.map((p) => p.o).filter(Boolean).join('\n')).map((x) => x.text) });
}

/** A finding -> { placeEn, placeAr } of the chapter its words stand in, or {}. */
function placer(doc, tree) {
  const chapter = new Map(tree.flatMap((n) => allIds(n).map((id) => [id, n.title || ''])));
  const flat = doc.paras.map((p) => [p.id, withoutNumbers(cur(p)).toLowerCase()]);
  return (f) => {
    if (f.line === 'references') return {};
    let title = f.paraId ? chapter.get(f.paraId) : '';
    if (!title && f.quote) { const q = withoutNumbers(f.quote).toLowerCase().slice(0, 90); const hit = flat.find(([, t]) => t.includes(q)); title = hit ? chapter.get(hit[0]) : ''; }
    const name = sectionName(title);
    return name ? { placeEn: name[0], placeAr: name[1] } : {};
  };
}

/** A finding -> the line of the chapter its words stand in, or ''. */
function homeOf(doc, chapters) {
  const flat = doc.paras.map((p) => [p.id, withoutNumbers(cur(p)).toLowerCase()]);
  return (f) => {
    const first = f.paraId || f.unitIds?.[0];
    if (first && chapters.of.has(first)) return chapters.of.get(first);
    if (!f.quote) return '';
    const q = withoutNumbers(f.quote).toLowerCase().slice(0, 90);
    const hits = flat.filter(([, t]) => t.includes(q)).map(([id]) => chapters.of.get(id) || '');
    // Said in the abstract and in a chapter: it is put right in the chapter.
    return hits.find((x) => x && x !== 'front') || hits[0] || '';
  };
}

// ----------------------------------------------------------------- the one list

const ORDER = { fix: 0, look: 1 };

/** A finding whose words say nothing twice; null when nothing of it is left. */
function sayOnce(f, paras) {
  if (f.kind === 'rule' || f.kind === 'twice') return f;
  const words = f.kind === 'review' ? (f.add || f.after || '') : f.fix && f.fix.kind !== 'many' && f.fix.kind !== 'result' ? f.fix.text || '' : '';
  if (words.length < 80) return f;
  const para = f.quote ? paras.find((t) => t.includes(f.quote)) || '' : '';
  const once = onceEach(words, { before: f.quote || '', para });
  if (once === words) return f;
  if (!once || (f.quote && squash(once) === squash(f.quote))) return null;
  if (f.kind !== 'review') return { ...f, fix: { ...f.fix, text: once } };
  const key = f.item.edited !== undefined ? 'edited' : f.item.kind === 'add' ? 'text' : 'replace';
  return { ...f, ...(f.add ? { add: once } : {}), after: f.item.kind === 'add' ? f.after : once, item: { ...f.item, [key]: once } };
}

/**
 * Every finding of every check on one paper.
 *
 * analysis is the paper's saved reading (its references line up with checks);
 * the text is read again here, so a gap closed in the editor leaves the list at once.
 * left is { findingId: time } for what the author chose to leave.
 */
export function oneCheck({
  text = '', doc = null, analysis = null, checks = null, refsRunning = false, scopusHit = null, papers = [],
  dataset = null, plan = [], review = null, reading = false, hasKey = true,
  corrections = [], tests = null, aiUses = undefined, layers = null, left = {}, handled = [], name = '', now = new Date(), abstractMax = 300, journal = '',
} = {}) {
  const words = String(text || '').trim();
  const d = doc || newDoc(words);
  const fresh = analyseManuscript(words, { now, name, abstractMax, journal });
  const a = { ...fresh, references: analysis?.references?.length ? analysis.references : fresh.references };
  const sections = splitSections(words);
  const refText = sections.references || '';
  const at = refText ? words.lastIndexOf(refText) : -1;
  const body = at >= 0 ? words.slice(0, at) + words.slice(at + refText.length) : words;
  const tree = outline(d);

  const all = [
    ...referenceFindings({ analysis: a, checks, refText, body, gaps: fresh.gaps, scopusHit, papers, doc: d, left }),
    ...sourceFindings(words, d, left),
    ...writingFindings({ text: body, doc: d, tree, analysis: a, checks, refText, review, extra: layers, corrections }),
    ...resultFindings({ text: body, doc: d, whole: words, sections, dataset, plan, corrections, tests }),
    ...gapFindings({ gaps: fresh.gaps, text: words, analysis: a, body, sections, dataset, tests }),
  ];
  // The writing model (writingModel.js, 27 Dec 2026): the paper's paragraphs and its introduction and
  // discussion read against how the library's published papers are written. Advice with its numbers, never a fix.
  const paraLine = chaptersOf(d, tree).of;
  const paraNode = nodeKeys(tree);
  all.push(...writingModelFindings(readable(d, tree).map((p) => ({ id: p.id, text: cur(p), line: paraLine.get(p.id) || '', node: paraNode.get(p.id) || '' })), { kind: a.kind, title: a.facts?.title || '' }));
  if (aiUses === null) {
    all.push({ id: 'statement:ai', line: 'methods', level: 'look', kind: 'ai-statement', en: 'The AI-use statement is not written', ar: 'بيان استخدام الذكاء الاصطناعي غير مكتوب', whyEn: 'Most journals ask how AI was used. Tick what applied and it is written for you.', whyAr: 'تطلب معظم المجلات بيان استخدام الذكاء الاصطناعي. حدد ما ينطبق فيُكتب لك.' });
  }
  // A citation past the end of the list belongs with the other citation problems.
  const cites = all.find((f) => f.id === 'gap:cite-audit');
  if (cites) {
    for (const f of all.filter((x) => x.kind === 'across' && /^Citation \d/.test(x.whyEn))) { cites.rows.push(f.whyEn); all.splice(all.indexOf(f), 1); }
    cites.en = `${cites.rows.length} ${plural(cites.rows.length, 'problem')} between the citations and the list`;
    cites.ar = `${cites.rows.length} مشكلات بين الاستشهادات والقائمة`;
  }
  // The list of abbreviations and the Arabic abstract: each has its own place on its line, where it is made ready.
  const abbr = abbreviationsOf(d);
  const need = listNeeded(d, abbr);
  if (need) all.push({ id: 'abbr-list', line: 'writing', level: 'look', kind: 'panel', en: need.fresh ? `A list of ${need.all} abbreviations is ready` : `${need.missing} ${plural(need.missing, 'abbreviation')} not in your list yet`, ar: need.fresh ? `قائمة من ${need.all} اختصارات جاهزة` : `${need.missing} اختصارات ليست في قائمتك بعد`, whyEn: 'Made from your own text.', whyAr: 'من نص ورقتك.' });
  const both = arabicState(abstracts(d));
  if (both) all.push({ id: 'arabic-abstract', line: 'methods', level: 'look', kind: 'panel', en: both === 'missing' ? 'No Arabic abstract beside the English one' : 'The Arabic abstract does not give the same numbers as the English one', ar: both === 'missing' ? 'لا يوجد ملخص عربي بجانب الإنجليزي' : 'لا يذكر الملخص العربي الأرقام نفسها التي في الإنجليزي', whyEn: 'Both abstracts should say the same.', whyAr: 'ينبغي أن يقول الملخصان الشيء نفسه.' });
  // The section each one stands in, said beside its kind ("Language · Introduction").
  const placeName = placer(d, tree);
  const chapters = chaptersOf(d, tree);
  const home = homeOf(d, chapters);
  // One finding once: the same id twice is the same thing said twice.
  const seen = new Set();
  const nowText = handled.length ? flatText(docText(d)) : '';
  const byPara = d.paras.map(cur);
  const fresh1 = all.filter((f) => { if (seen.has(f.id)) return false; seen.add(f.id); return true; })
    // What its author added is never asked for again while its words stand.
    .filter((f) => !handled.length || !alreadyIn({ ...f, check: f.line }, handled, nowText))
    .map((f) => sayOnce(f, byPara)).filter(Boolean)
    .map((f) => ({ ...f, check: f.line, left: Boolean(left?.[f.id] || f.settled) }));
  const findings = onePerSentence(fresh1)
    // check is the check that made it (references, sources, writing, results or methods); line is where it is listed.
    .map((f) => ({ ...f, line: lineOf(f, home), ...placeName(f) }))
    .sort((x, y) => ORDER[x.level] - ORDER[y.level]);
  // What is only worth a look, not asked of this paper, is shown and never counted as left to do.
  const open = findings.filter((f) => !f.left && !f.optional);

  // What each line can say about itself when nothing is left on it.
  const refs = a.references.length;
  const checked = (checks || []).slice(0, refs).filter((c) => c?.state && c.state !== 'could-not-check').length;
  const parts = reviewableParts(review?.units || []);
  const readParts = parts.filter(partIsRead).length;
  const reads = parts.length && readParts === parts.length ? 'done' : reading ? 'running' : readParts && hasKey ? 'partly' : 'rules';
  /** How far the reading of one chapter is: its own parts, or the whole reading when none of them is its own. */
  const chapterReads = (id) => {
    const own = parts.filter((u) => chapters.of.get((u.ids || [])[0]) === id);
    const n = own.filter(partIsRead).length;
    return { read: n, of: own.length, state: !own.length || n === own.length ? (own.length || reads === 'done' ? 'done' : reads) : reading ? 'running' : n ? 'partly' : 'rules' };
  };
  const state = {
    references: !refs ? 'none' : checked >= refs ? 'done' : refsRunning ? 'running' : checked ? 'partly' : 'waiting',
    language: reads,
    abbreviations: abbr.length ? 'done' : 'none',
    results: dataset ? (sections.results ? 'done' : 'none') : 'no-data',
  };
  const used = new Set(findings.map((f) => f.line));
  const chaptersShown = shownChapters({ found: chapters.found, used, proposal: a.kind === 'proposal' });
  const lines = LINES.filter((l) => state[l.id] === 'done' || ['references', 'language'].includes(l.id) || chaptersShown.has(l.id)).map((l) => {
    const mine = findings.filter((f) => f.line === l.id);
    const wait = mine.filter((f) => !f.left && !f.optional);
    const its = state[l.id] ? null : chapterReads(l.id);
    const now = state[l.id] || (chapters.found.has(l.id) || l.id === 'front' ? its.state : 'none');
    const claims = wait.filter((f) => f.check === 'sources').length;
    return { ...l, state: now, findings: mine, open: wait.length, fix: wait.filter((f) => f.level === 'fix').length, ...lineNote(l.id, now, { refs, checked, parts: parts.length, readParts, sections, its, claims, abbr: abbr.length }) };
  });
  const running = lines.some((l) => l.state === 'running');
  // The chapters and the language are read together, so an unfinished reading is said once.
  const missing = lines.filter((l) => state[l.id] && ['waiting', 'partly', 'rules'].includes(l.state));
  return {
    lines, findings, open: open.length, fix: open.filter((f) => f.level === 'fix').length, left: findings.filter((f) => f.left).length,
    running, complete: !running && !missing.length, notRun: missing.map((l) => l.id), refs, checked, analysis: a, body, refText,
  };
}

/** What a line says beside its count: what was read, or what has not run. Never "passed" for a check that did not run. */
function lineNote(id, s, { refs, checked, parts, readParts, sections, its, claims, abbr }) {
  if (id === 'references') {
    const more = claims ? [` \u00b7 ${claims} ${plural(claims, 'sentence')} without a source`, ` \u00b7 ${claims} جمل بلا مصدر`] : ['', ''];
    const [en, ar] = s === 'none' ? ['No reference list found', 'لا توجد قائمة مراجع']
      : s === 'done' ? [`All ${refs} checked`, `فُحصت كلها (${refs})`] : [`${checked} of ${refs} checked`, `فُحص ${checked} من ${refs}`];
    return { noteEn: en + more[0], noteAr: ar + more[1] };
  }
  if (id === 'language') {
    return s === 'done' ? { noteEn: `Rules, and all ${parts} parts read`, noteAr: `القواعد، وقُرئت كل الأجزاء (${parts})` }
      : parts ? { noteEn: `Rules, and ${readParts} of ${parts} parts read`, noteAr: `القواعد، وقُرئ ${readParts} من ${parts} أجزاء` }
        : { noteEn: 'Rules only. The language reading has not run', noteAr: 'القواعد فقط. لم تُقرأ اللغة بعد' };
  }
  if (id === 'abbreviations') return { noteEn: `${abbr} used in your paper`, noteAr: `${abbr} مستخدمة في ورقتك` };
  if (id === 'results') {
    return !sections.results ? { noteEn: 'No results chapter found', noteAr: 'لا يوجد فصل للنتائج' }
      : s === 'no-data' ? { noteEn: 'No data file added, so only the wording was checked', noteAr: 'لا يوجد ملف بيانات، ففُحصت الصياغة فقط' } : { noteEn: 'Compared with your data file', noteAr: 'قورنت بملف بياناتك' };
  }
  if (s === 'none') return { noteEn: 'Not found in your paper', noteAr: 'غير موجود في ورقتك' };
  if (s === 'done') return id === 'front' ? { noteEn: 'What a journal asks for', noteAr: 'ما تطلبه المجلة' } : { noteEn: 'Read for its content and its claims', noteAr: 'قُرئ محتواه وادعاءاته' };
  return its?.read ? { noteEn: `${its.read} of ${its.of} parts read`, noteAr: `قُرئ ${its.read} من ${its.of} أجزاء` } : { noteEn: 'Rules only. Not read for its content yet', noteAr: 'القواعد فقط. لم يُقرأ محتواه بعد' };
}

/** The paragraphs the language and study-design layers read, each with the chapter it stands in. */
export function layerParagraphs(doc) {
  const tree = outline(doc);
  const chapter = new Map(tree.flatMap((n) => allIds(n).map((id) => [id, n.title || ''])));
  return readable(doc, tree).map((p) => ({ id: p.id, text: cur(p), section: chapter.get(p.id) || '' }));
}

/** Plain text of the check, to attach or send to a supervisor. */
export function checkText(c, title = '', now = new Date()) {
  const out = [`Check of my document${title ? `: ${title}` : ''}`, `Made with Easy Medical Research on ${now.toISOString().slice(0, 10)}`, '', `${countWords(c).en}.`];
  for (const l of c.lines) {
    out.push('', `${l.en}: ${l.open ? `${l.open} left${l.fix ? `, ${l.fix} important` : ''}` : 'nothing left'} (${l.noteEn})`);
    for (const f of l.findings.filter((x) => !x.left)) out.push(`${f.optional ? '[OPTIONAL]' : f.level === 'fix' ? '[FIX]' : '[LOOK]'} ${f.en}${f.whyEn ? `: ${f.whyEn}` : ''}${f.quote ? ` "${squash(f.quote).slice(0, 160)}"` : ''}`);
  }
  if (c.left) out.push('', `${c.left} left as they are by the author.`);
  out.push('', 'A check not run is said to be not run, never passed. Similarity is never a plagiarism verdict.');
  return out.join('\n');
}

export { countWords };

/** The reference entries of a pasted list, for the quick tool. */
export const listSize = (text) => parseReferenceList(text).length;
