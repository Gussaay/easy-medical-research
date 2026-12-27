// "Before you submit": one report from the checks the app can run on the
// device, plus the Trust report's own lines. A check that was not run says
// so; it never counts as a pass. No text is written for the user.
import { citedNumbers } from './chapters.js';
import { authorYearKeys, parseReferenceList } from './thesisWriting.js';
import { splitSections } from './manuscript.js';
import { projectDataset } from './projectdata.js';
import { journalTest } from './writingModel.js';

const norm = (s) => String(s || '').toLowerCase().replace(/^\s*(\[\d+\]|\d+[.)])\s*/, '').replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

/** Problems in the reference list itself. */
export function referenceFlaws(referencesText) {
  const refs = parseReferenceList(referencesText);
  const flaws = [];
  const seen = new Map();
  for (const r of refs) {
    const id = r.doi ? `doi:${r.doi.toLowerCase()}` : `t:${norm(r.raw).slice(0, 70)}`;
    if (seen.has(id)) flaws.push({ kind: 'duplicate', index: r.index, other: seen.get(id), raw: r.raw });
    else seen.set(id, r.index);
    if (!r.year) flaws.push({ kind: 'noYear', index: r.index, raw: r.raw });
    if (r.raw.length < 35) flaws.push({ kind: 'short', index: r.index, raw: r.raw });
    // the reference's own text carries a different number ("3." then "[5. Cogill B")
    if (r.markedAs != null) flaws.push({ kind: 'numbering', index: r.index, expected: r.number, got: r.markedAs, raw: r.raw });
  }
  const numbered = refs.filter((r) => r.numbered);
  if (numbered.length > 1) {
    numbered.forEach((r, i) => {
      if (r.number !== i + 1) flaws.push({ kind: 'numbering', index: r.index, expected: i + 1, got: r.number, raw: r.raw });
    });
  }
  return { refs, flaws, noDoi: refs.filter((r) => !r.doi).length };
}

/** Citations in the text against the list: missing, never cited, and first-citation order. */
export function citationMatch(bodyText, referencesText) {
  const refs = parseReferenceList(referencesText);
  const numbers = new Set(refs.map((r) => r.number));
  const cited = citedNumbers(bodyText);
  const ay = authorYearKeys(bodyText);
  if (cited.length) {
    // Order of first citation, read through the text from the start.
    const firsts = [];
    for (const m of String(bodyText).matchAll(/\[([\d,\s\-–]+)\]/g)) {
      for (const n of citedNumbers(m[0])) if (!firsts.includes(n)) firsts.push(n);
    }
    const outOfOrder = firsts.filter((n, i) => i > 0 && n < firsts[i - 1]).length;
    return {
      style: 'numbered', cited: cited.length, listed: refs.length,
      missing: cited.filter((n) => !numbers.has(n)).map(String),
      uncited: refs.filter((r) => !cited.includes(r.number)).map((r) => r.index),
      outOfOrder,
    };
  }
  if (ay.length) {
    const keys = new Set(refs.filter((r) => r.key).map((r) => r.key.toLowerCase()));
    const used = new Set(ay.map((k) => k.toLowerCase()));
    return {
      style: 'author-year', cited: ay.length, listed: refs.length,
      missing: ay.filter((k) => !keys.has(k.toLowerCase())),
      uncited: refs.filter((r) => !(r.key && used.has(r.key.toLowerCase()))).map((r) => r.index),
      outOfOrder: 0,
    };
  }
  return { style: 'none', cited: 0, listed: refs.length, missing: [], uncited: refs.map((r) => r.index), outOfOrder: 0 };
}

const state = (ok, warn) => (ok ? 'good' : warn ? 'warn' : 'bad');
// "1 reference", "2 references"
const refWord = (n) => `${n} reference${n === 1 ? '' : 's'}`;

/**
 * The combined report. trustItems are the Trust report's lines;
 * scopus is a list of reference numbers whose journal Scopus dropped,
 * or null when the list has not loaded.
 */
export function submitReport({ body = '', referencesText = '', trustItems = [], scopus = null, originalityLine = null, refsBefore = null, inProject = false }) {
  const items = [];
  const hasRefs = parseReferenceList(referencesText).length > 0;
  if (!hasRefs) {
    items.push({ id: 'flaws', en: 'Reference list scan', ar: 'فحص قائمة المراجع', state: 'unchecked', value: 'No reference list pasted', valueAr: 'لم تُلصق قائمة مراجع' });
  } else {
    const { refs, flaws, noDoi } = referenceFlaws(referencesText);
    const count = (k) => flaws.filter((f) => f.kind === k).length;
    const bad = count('duplicate') + count('numbering');
    const warn = count('noYear') + count('short');
    // Suggested changes not yet accepted are part of the text as it reads now; say how many references they add.
    const added = refsBefore != null && refsBefore !== refs.length;
    items.push({
      id: 'flaws', en: 'Reference list scan', ar: 'فحص قائمة المراجع', state: state(!bad && !warn, !bad), flaws,
      before: added ? refsBefore : null,
      note: added ? `${refWord(refsBefore)} before the suggested changes not yet accepted` : '',
      value: `${refWord(refs.length)}: ${count('duplicate')} duplicate, ${count('numbering')} out of sequence, ${count('noYear')} without a year, ${count('short')} too short to find, ${noDoi} without a DOI`,
      valueAr: `${refs.length} مرجعًا: ${count('duplicate')} مكرر، ${count('numbering')} خارج التسلسل، ${count('noYear')} بلا سنة، ${count('short')} أقصر من أن يُعثر عليه، ${noDoi} بلا DOI`,
    });
  }
  if (!String(body).trim() || !hasRefs) {
    items.push({ id: 'match', en: 'Citations against the list', ar: 'الاستشهادات مقابل القائمة', state: 'unchecked', value: 'Paste the text and the reference list', valueAr: 'الصق النص وقائمة المراجع' });
  } else {
    const m = citationMatch(body, referencesText);
    const bad = m.missing.length;
    const warn = m.uncited.length + m.outOfOrder;
    items.push({
      id: 'match', en: 'Citations against the list', ar: 'الاستشهادات مقابل القائمة', state: m.style === 'none' ? 'bad' : state(!bad && !warn, !bad), match: m,
      value: m.style === 'none' ? 'No citations found in the text'
        // Says what each number counts, so it can be read against the list's own count (review of 1.0.56).
        : `${m.cited} ${m.style === 'numbered' ? (m.cited === 1 ? 'number' : 'numbers') : (m.cited === 1 ? 'source' : 'sources')} cited in the text, ${refWord(m.listed)} in the list: ${bad} cited with no reference, ${refWord(m.uncited.length)} never cited${m.style === 'numbered' ? `, ${m.outOfOrder} cited out of order` : ''}`,
      valueAr: m.style === 'none' ? 'لا توجد استشهادات في النص'
        : `${m.cited} استشهادًا في النص، و${m.listed} مرجعًا في القائمة: ${bad} بلا مرجع، و${m.uncited.length} مرجعًا لم يُستشهد به${m.style === 'numbered' ? `، و${m.outOfOrder} خارج الترتيب` : ''}`,
    });
  }
  if (!hasRefs || scopus == null) {
    items.push({ id: 'scopus', en: 'Journals Scopus dropped', ar: 'مجلات أسقطتها Scopus', state: 'unchecked', value: hasRefs ? 'The journal list has not loaded' : 'No reference list pasted', valueAr: hasRefs ? 'لم تُحمَّل قائمة المجلات' : 'لم تُلصق قائمة مراجع' });
  } else {
    items.push({
      id: 'scopus', en: 'Journals Scopus dropped', ar: 'مجلات أسقطتها Scopus', state: scopus.length ? 'warn' : 'good', hits: scopus,
      value: scopus.length ? `${scopus.length} reference${scopus.length === 1 ? '' : 's'} in a journal Scopus dropped: ${scopus.join(', ')}` : 'None of the journals named is on the dropped list',
      valueAr: scopus.length ? `${scopus.length} من المراجع في مجلة أسقطتها Scopus: ${scopus.join('، ')}` : 'لا توجد أي مجلة مذكورة في قائمة المجلات المُسقطة',
    });
  }
  // The last test before Submit (writing model, 27 Dec 2026): four questions a journal reader asks, read from the text.
  if (String(body).trim()) items.push(journalTest(body));
  for (const t of trustItems) {
    const item = { id: `trust-${t.id}`, en: t.en, ar: t.ar, state: t.state, value: t.value, to: t.to, fix: t.fix, fixAr: t.fixAr };
    // In a project: its own data file, and its own originality check, which is kept on the device that ran it.
    if (inProject && t.id === 'data' && t.state === 'unchecked') item.value = 'No data file added to this project';
    if (inProject && t.id === 'originality' && t.state === 'unchecked') item.value = 'Not run on this device yet';
    // The project's own originality check: its figure with what it covered, as on the Originality page.
    if (t.id === 'originality' && originalityLine) {
      Object.assign(item, { state: originalityLine.thin ? 'warn' : 'good', value: originalityLine.en, valueAr: originalityLine.ar,
        fix: 'Most references could not be read, so the figure covers only part of the sources.', fixAr: 'تعذّرت قراءة أغلب المراجع، فالرقم يغطي جزءًا فقط من المصادر.' });
    }
    items.push(item);
  }
  const run = items.filter((i) => i.state !== 'unchecked');
  return {
    items,
    run: run.length,
    total: items.length,
    fix: items.filter((i) => i.state === 'bad').length,
    look: items.filter((i) => i.state === 'warn').length,
  };
}

/** Plain text of the report, to attach or send to a supervisor. */
export function submitReportText(report, title = '', now = new Date()) {
  const mark = { good: '[OK]', warn: '[CHECK]', bad: '[FIX]', unchecked: '[NOT CHECKED]' };
  const lines = [`Before you submit${title ? `: ${title}` : ''}`, `Made with Easy Medical Research on ${now.toISOString().slice(0, 10)}`, ''];
  for (const i of report.items) lines.push(`${mark[i.state]} ${i.en}: ${i.value}${i.note ? ` (${i.note})` : ''}`);
  lines.push('', `${report.run} of ${report.total} checks run.`, 'A check not run is shown as not checked, never as passed. Similarity is never a plagiarism verdict.');
  return lines.join('\n');
}

/**
 * What the report reads for a project, from what the project already has:
 * the paper as it reads now, its own reference list, the papers saved to it,
 * its reference checks, its originality check and its data file. Nothing is pasted again.
 */
export function projectSubmitInput(project, { text = '', original = null, library = [], originality = null, trust = {}, datasets = [] } = {}) {
  const clean = String(text || '').replace(/\r/g, '');
  const referencesText = splitSections(clean).references || '';
  const at = referencesText ? clean.lastIndexOf(referencesText) : -1;
  const body = at >= 0 ? clean.slice(0, at) + clean.slice(at + referencesText.length) : clean;
  const papers = (library || []).filter((p) => p.projectId === project?.id);
  const counts = {};
  // One check per reference of the paper, as the project page counts them; checks left over from an older reading are not counted.
  const paperRefs = project?.manuscript?.analysis?.references;
  const checks = project?.manuscript?.checks || [];
  const ownChecks = Array.isArray(paperRefs) ? checks.slice(0, paperRefs.length) : checks;
  for (const c of ownChecks) if (c?.state) counts[c.state] = (counts[c.state] || 0) + 1;
  const mine = (trust || {})[project?.id] || {};
  // The data file attached to the project, as the project page shows it; not every dataset on the account.
  const data = projectDataset(project, datasets);
  // The same paper with no suggested change accepted, to count what those changes add.
  const before = original != null && String(original).replace(/\r/g, '') !== clean
    ? parseReferenceList(splitSections(String(original).replace(/\r/g, '')).references || '').length : null;
  return {
    body,
    referencesText,
    refsBefore: before,
    papers,
    datasets: data ? [data] : [],
    verifyRun: Object.keys(counts).length ? { counts } : null,
    aiUses: mine.aiUses ?? null,
    originality: originality?.when ? new Date(originality.when).toISOString() : mine.originality || null,
  };
}
