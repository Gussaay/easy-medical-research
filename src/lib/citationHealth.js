// Citation health: one list over the thesis references, from the checks the
// app already has. The reference list scan (duplicates, no year, numbering),
// the citations against the list (refsPerPart), the Library's own record of
// each paper (DOI, retraction, preprint, from the OpenAlex check the Library
// runs) and sentences that state a figure or a finding with no citation.
// Each line names what is wrong and one fix. It is something to look at,
// never a verdict on a paper. Pure: no network and no storage here.
import { CITED as IS_CITED, citationsInside } from './claimStrength.js';
import { referenceFlaws } from './submitCheck.js';
import { refsPerPart } from './thesisWriting.js';
import { sentencesOf } from './cite.js';

import { doiKey, referenceMatchesPaper } from './referenceIdentity.js';

/** The Library paper a reference line is about: same DOI, or its whole title in the line. */
export function libraryMatch(ref, library = []) {
  const doi = doiKey(ref?.doi);
  if (doi) {
    const byDoi = library.find((p) => doiKey(p?.doi) === doi);
    if (byDoi) return byDoi;
  }
  return library.find((p) => referenceMatchesPaper(ref, p)) || null;
}

// A sentence that reports a figure or a finding: a percentage, an odds or risk
// ratio, a p value, a confidence interval, or words that say studies found it.
const CLAIM = /\d+(?:\.\d+)?\s?%|\b(?:odds ratio|risk ratio|hazard ratio|prevalence|incidence|mortality rate)\b|\bp\s?[<=]\s?0?\.\d|\b95\s?%\s?ci\b|\b(?:studies|research|evidence|reports?)\s+(?:have\s+)?(?:shown|show|found|suggest(?:ed)?|reported|indicate[sd]?)\b/i;
const CITED = /\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]|\(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\)|\([A-Z][A-Za-z'-]+(?:\s+et al\.?)?,?\s+(?:19|20)\d{2}[a-z]?\)|[A-Z][A-Za-z'-]+ et al\.? \((?:19|20)\d{2}\)/;

// Chapters that report the study's own results: a figure there is the study's
// own finding, not a claim that needs a source.
const OWN_RESULTS = /\b(results?|findings|data analysis)\b|النتائج|تحليل البيانات/i;

/** Sentences in a chapter that state a figure or a finding and cite nothing. */
export function uncitedClaims(chapter) {
  if (OWN_RESULTS.test(String(chapter?.title || ''))) return [];
  return sentencesOf(citationsInside(chapter?.body)).filter((s) => CLAIM.test(s) && !CITED.test(s) && !IS_CITED.test(s)
    && (!/\b(?:our|this|the present|the current) (?:study|sample|findings?|results?|data)|\bwe (?:found|observed|measured)\b/i.test(s)
      || /\b(?:previous|other|earlier|recent) (?:studies|research|reports)\b/i.test(s)));
}

/**
 * The health list. Each item: { id, kind, tone ('fix'|'look'), en, ar, fix, fixAr,
 * action?, ref?, paper?, chapterId?, text? }. `action` names a one-tap fix the
 * page can apply: 'add-doi' (write the Library's DOI into the reference line)
 * or 'drop-duplicate' (remove the second copy of a reference).
 */
export function citationHealth(chapters = [], referencesText = '', library = []) {
  const items = [];
  const { refs, flaws } = referenceFlaws(referencesText);
  const per = refsPerPart(chapters, referencesText);

  for (const part of per.parts) {
    for (const m of part.missing) {
      items.push({
        id: `missing:${part.id}:${m}`, kind: 'missing', tone: 'fix', chapterId: part.id,
        en: `${part.title}: cites ${/^\d+$/.test(m) ? `[${m}]` : m} but the list has no such reference`,
        ar: `${part.title}: يستشهد بـ ${/^\d+$/.test(m) ? `[${m}]` : m} ولا يوجد مرجع بهذا في القائمة`,
        fix: 'Add the reference from your Library with @cite, or correct the citation.',
        fixAr: 'أضف المرجع من مكتبتك بـ @cite، أو صحح الاستشهاد.',
      });
    }
  }
  for (const f of flaws.filter((x) => x.kind === 'duplicate')) {
    const ref = refs.find((r) => r.index === f.index);
    const other = refs.find((r) => r.index === f.other);
    items.push({
      id: `duplicate:${f.index}`, kind: 'duplicate', tone: 'fix', ref, action: 'drop-duplicate',
      en: `Reference ${ref?.number ?? f.index} repeats reference ${other?.number ?? f.other}`,
      ar: `المرجع ${ref?.number ?? f.index} يكرر المرجع ${other?.number ?? f.other}`,
      fix: 'Remove the second copy, then point its citations to the first.',
      fixAr: 'احذف النسخة الثانية، ثم وجّه استشهاداتها إلى الأولى.',
    });
  }
  for (const ref of per.uncited) {
    items.push({
      id: `uncited:${ref.index}`, kind: 'uncited', tone: 'look', ref,
      en: `Reference ${ref.number ?? ''} is never cited in a chapter`.replace('  ', ' '),
      ar: `المرجع ${ref.number ?? ''} لا يُستشهد به في أي فصل`,
      fix: 'Cite it where it supports a sentence, or take it out of the list.',
      fixAr: 'استشهد به حيث يسند جملة، أو احذفه من القائمة.',
    });
  }
  for (const ref of refs) {
    const paper = libraryMatch(ref, library);
    if (!ref.doi) {
      const doi = paper?.doi ? String(paper.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, '') : '';
      items.push({
        id: `nodoi:${ref.index}`, kind: 'nodoi', tone: 'look', ref, paper,
        action: doi ? 'add-doi' : undefined, doi,
        en: `Reference ${ref.number ?? ref.index} has no DOI`,
        ar: `المرجع ${ref.number ?? ref.index} بلا DOI`,
        fix: doi ? 'Your Library has its DOI: add it to the line.' : 'Find its DOI in Verify references, or leave it if it has none (a book or a report).',
        fixAr: doi ? 'مكتبتك فيها رقم DOI الخاص به: أضفه إلى السطر.' : 'ابحث عن DOI في فحص المراجع، أو اتركه إن لم يكن له رقم (كتاب أو تقرير).',
      });
    }
    if (paper?.retracted) {
      items.push({
        id: `retracted:${ref.index}`, kind: 'retracted', tone: 'fix', ref, paper,
        en: `Reference ${ref.number ?? ref.index} is marked retracted in your Library`,
        ar: `المرجع ${ref.number ?? ref.index} عليه علامة سحب في مكتبتك`,
        fix: 'Read the retraction notice. Cite it only to discuss the retraction, or replace it.',
        fixAr: 'اقرأ إشعار السحب. لا تستشهد به إلا لمناقشة السحب، أو استبدله.',
      });
    } else if (String(paper?.workType || '').toLowerCase() === 'preprint') {
      items.push({
        id: `preprint:${ref.index}`, kind: 'preprint', tone: 'look', ref, paper,
        en: `Reference ${ref.number ?? ref.index} is a preprint: not peer reviewed yet`,
        ar: `المرجع ${ref.number ?? ref.index} نسخة أولية: لم تُحكَّم بعد`,
        fix: 'Check whether a published version exists, and cite that if it does.',
        fixAr: 'تحقق من وجود نسخة منشورة، واستشهد بها إن وُجدت.',
      });
    }
  }
  for (const c of chapters) {
    for (const s of uncitedClaims(c).slice(0, 6)) {
      items.push({
        id: `claim:${c.id}:${s.slice(0, 40)}`, kind: 'claim', tone: 'look', chapterId: c.id, text: s,
        en: `${c.title}: a figure or finding with no citation`,
        ar: `${c.title}: رقم أو نتيجة بلا استشهاد`,
        fix: 'Select the sentence and cite the source that reports it, or say that it is your own finding.',
        fixAr: 'حدد الجملة واستشهد بالمصدر الذي يذكرها، أو وضّح أنها نتيجتك أنت.',
      });
    }
  }
  const count = (tone) => items.filter((i) => i.tone === tone).length;
  return { items, refs: refs.length, fix: count('fix'), look: count('look'), linked: refs.filter((r) => libraryMatch(r, library)).length };
}

/** Apply a one-tap fix to the reference list text. Returns the new text, or the same text when the fix does not apply. */
export function applyHealthFix(referencesText, item) {
  const text = String(referencesText || '');
  const raw = item?.ref?.raw;
  if (!raw) return text;
  if (item.action === 'add-doi' && item.doi) {
    const at = text.indexOf(raw);
    if (at < 0 || /10\.\d{4,9}\//.test(raw)) return text;
    const end = at + raw.length;
    const tail = raw.trimEnd().endsWith('.') ? '' : '.';
    return `${text.slice(0, end)}${tail} doi:${item.doi}${text.slice(end)}`;
  }
  if (item.action === 'drop-duplicate') {
    const first = text.indexOf(raw);
    const second = first < 0 ? -1 : text.indexOf(raw, first + raw.length);
    const at = second >= 0 ? second : first;
    if (at < 0) return text;
    // the whole line the duplicate sits on, with its number
    const lineStart = text.lastIndexOf('\n', at) + 1;
    const lineEnd = text.indexOf('\n', at + raw.length);
    return (text.slice(0, lineStart) + (lineEnd < 0 ? '' : text.slice(lineEnd + 1))).replace(/\n+$/, text.endsWith('\n') ? '\n' : '');
  }
  return text;
}

