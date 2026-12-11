// The paper's own reference list, kept with the project: every checked
// reference is saved to the library under the project, so it can be reused,
// checked again and cited. Each one also gets a plain suggestion for what to
// do when it does not match the published record.
import { getStore, setStore } from './store.js';
import { formatReference } from './citations.js';

export const refId = (projectId, number) => `ref:${projectId}:${number}`;
export const PAPER_TAG = 'From my paper';

/** "Smith J, Ali AB, et al. Title here. Journal. 2020;..." → its parts, as well as plain text allows. */
export function guessParts(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const bits = text.split(/\.\s+(?=[A-Z0-9"“(])/);
  const authorPart = bits.length > 2 ? bits[0] : '';
  const authors = authorPart && !/\b(19|20)\d{2}\b/.test(authorPart)
    ? authorPart.replace(/,?\s*et al\.?$/i, '').split(/,\s*/).map((a) => {
      const m = a.trim().match(/^(.+?)\s+([A-Z]{1,3})$/);
      return m ? { family: m[1], given: m[2] } : { family: a.trim(), given: '' };
    }).filter((a) => a.family && a.family.length < 40).slice(0, 10)
    : [];
  const title = (authors.length ? bits[1] : bits[0]) || text.slice(0, 160);
  const journal = authors.length && bits[2] && !/\b(19|20)\d{2}\b/.test(bits[2].slice(0, 6)) ? bits[2].replace(/\s*\d{4}.*$/, '').slice(0, 120) : '';
  return { authors, title: title.slice(0, 300), journal };
}

/** The best details for one reference: the published record when it is the same paper, else what the list says. */
export function refDetails(ref) {
  const rec = ref.record;
  if (rec && (ref.state === 'verified' || ref.state === 'partially-verified' || (ref.state === 'mismatch' && rec.titleMatched))) {
    return {
      title: rec.title, authors: rec.authors || [], year: rec.year, journal: rec.journal,
      volume: rec.volume || '', issue: rec.issue || '', pages: rec.pages || '', doi: rec.doi || ref.doi || '',
    };
  }
  const guess = guessParts(ref.raw);
  return { ...guess, year: ref.year || null, volume: '', issue: '', pages: ref.pages || '', doi: ref.doi || '' };
}

/**
 * Save the paper's references to the library under this project. Items the
 * person changed keep their notes and tags; references no longer in the paper
 * are taken out.
 */
export function captureReferences(projectId, refs) {
  const library = getStore('library', []) || [];
  const prefix = `ref:${projectId}:`;
  const old = new Map(library.filter((p) => p.id.startsWith(prefix)).map((p) => [p.id, p]));
  const now = Date.now();
  let changes = old.size !== refs.length;
  const items = refs.map((ref) => {
    const id = refId(projectId, ref.number);
    const before = old.get(id);
    const details = refDetails(ref);
    if (before && before.raw === ref.raw && before.refState === (ref.state || 'unchecked') && before.title === details.title && (before.doi || '') === (details.doi || '')) return before;
    changes = true;
    return {
      ...(before || {}),
      id,
      ...details,
      raw: ref.raw,
      refNumber: ref.number,
      refState: ref.state || 'unchecked',
      tags: Array.from(new Set([...(before?.tags || []), PAPER_TAG])),
      projectId,
      savedAt: before?.savedAt || now,
      updatedAt: now,
    };
  });
  if (!changes) return items.length;
  const rest = library.filter((p) => !p.id.startsWith(prefix));
  setStore('library', [...items, ...rest]);
  return items.length;
}

const fieldLine = (f) => (f.result === 'not-in-draft' ? `${f.name} missing (published: ${f.index})` : `${f.name}: ${f.draft} → ${f.index}`);

/**
 * What to do about one checked reference.
 * action: 'use' (put the published version in the document), 'search', 'recheck' or null.
 */
export function refSuggestion(ref) {
  const rec = ref.record;
  const fields = (ref.fields || []).filter((f) => typeof f === 'string' || f.result !== 'match');
  const lines = fields.map((f) => (typeof f === 'string' ? f : fieldLine(f)));
  const corrected = rec?.title ? formatReference({ ...rec, doi: rec.doi || ref.doi }, 'vancouver') : '';
  switch (ref.state) {
    case 'verified':
      return { tone: 'good', en: 'Matches the published record.', ar: 'يطابق السجل المنشور.', lines: [], action: null };
    case 'partially-verified':
      return {
        tone: 'warn',
        en: rec?.titleMatched
          ? 'Found the paper, but some details are missing or differ. Using the published version fills them in.'
          : 'Some details could not be matched. Check them against the paper itself.',
        ar: rec?.titleMatched
          ? 'وُجدت الورقة، لكن بعض التفاصيل ناقصة أو مختلفة. استخدام النسخة المنشورة يكملها.'
          : 'تعذّرت مطابقة بعض التفاصيل. راجعها مع الورقة نفسها.',
        lines, corrected: rec?.titleMatched ? corrected : '', action: rec?.titleMatched ? 'use' : 'search',
      };
    case 'mismatch':
      if (rec?.titleMatched) {
        return {
          tone: 'bad', en: 'The details differ from the published paper. Use the published version.', ar: 'التفاصيل تختلف عن الورقة المنشورة. استخدم النسخة المنشورة.',
          lines, corrected, action: 'use',
        };
      }
      return {
        tone: 'bad',
        en: `The closest published paper is a different one${rec?.title ? `: "${rec.title}"` : ''}. The title may be misspelt, or this may be another paper. Add its DOI or search for it.`,
        ar: `أقرب ورقة منشورة ورقة أخرى${rec?.title ? `: "${rec.title}"` : ''}. قد يكون العنوان مكتوبًا بخطأ، أو هي ورقة مختلفة. أضف الـDOI أو ابحث عنها.`,
        lines, action: 'search',
      };
    case 'no-index-record':
      return {
        tone: 'bad',
        en: 'Not found in Crossref. It may be a book, report, thesis or website. Check the spelling, add the DOI if it has one, and for a website add the date you opened it.',
        ar: 'غير موجود في Crossref. قد يكون كتابًا أو تقريرًا أو رسالة أو موقعًا. راجع الإملاء، وأضف الـDOI إن وُجد، وللموقع أضف تاريخ الاطلاع.',
        lines: [], action: 'search',
      };
    case 'could-not-check':
      return { tone: 'muted', en: 'Crossref did not answer for this one. Check it again.', ar: 'لم يردّ Crossref على هذا المرجع. افحصه مجددًا.', lines: [], action: 'recheck' };
    default:
      return { tone: 'muted', en: 'Not checked yet.', ar: 'لم يُفحص بعد.', lines: [], action: 'recheck' };
  }
}
