// The paper's own reference list, kept with the project: every checked
// reference is saved to the library under the project, so it can be reused,
// checked again and cited. Each one also gets a plain suggestion for what to
// do when it does not match the published record.
import { getStore, setStore } from './store.js';
import { cleanTags, sameWorkKeys } from './recordQuality.js';
import { formatReference } from './citations.js';
import { keepCheck } from './enhance.js';
import { updateProject } from './projects.js';
import { verifyNewBatch } from './verifyrunner.js';
import { referenceTextKey, doiKey } from './referenceIdentity.js';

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

/** A reference copy whose own project is gone: made by the app, filed nowhere or in a deleted folder. */
function isLeftCopy(p, projectId, live) {
  const id = String(p?.id || '');
  if (!id.startsWith('ref:') || id.startsWith(`ref:${projectId}:`)) return false;
  if (p.projectId && live.has(p.projectId)) return false;
  return !live.has(id.split(':')[1]);
}

/** One record from the copies of a paper: the fullest details, every tag and every note. */
function joinCopies(mine, copies) {
  const all = [mine, ...copies].filter(Boolean);
  const notes = [...new Set(all.map((p) => p.note).filter(Boolean))].join('\n\n');
  return {
    ...Object.assign({}, ...[...all].reverse()),
    tags: cleanTags(all.flatMap((p) => p.tags || [])),
    ...(notes ? { note: notes } : {}),
    savedAt: Math.min(...all.map((p) => p.savedAt || Date.now())),
  };
}

/**
 * Save the paper's references to the library under this project. Items the
 * person changed keep their notes and tags; references no longer in the paper
 * are taken out.
 *
 * The same paper uploaded again uses the copies it left in the library: a copy whose
 * project is gone is filed under this one, and any further copies of it are joined
 * into it with their notes. A copy in another project that still exists is never taken
 * (test on a real thesis, 24 Dec 2026: every upload added about 68 more copies).
 */
export function captureReferences(projectId, refs) {
  const library = getStore('library', []) || [];
  const prefix = `ref:${projectId}:`;
  const old = new Map(library.filter((p) => p.id.startsWith(prefix)).map((p) => [p.id, p]));
  const live = new Set((getStore('projects', []) || []).map((p) => p?.id).filter(Boolean));
  const left = library.filter((p) => isLeftCopy(p, projectId, live));
  const byWork = new Map();
  for (const p of left) for (const k of sameWorkKeys(p)) byWork.set(k, [...(byWork.get(k) || []), p]);
  const joined = new Set();
  const leftFor = (details) => {
    const found = [...new Set(sameWorkKeys(details).flatMap((k) => byWork.get(k) || []))].filter((p) => !joined.has(p.id));
    found.forEach((p) => joined.add(p.id));
    return found;
  };
  const now = Date.now();
  let changes = old.size !== refs.length;
  // Two references can carry the same number (owner's test, 2026-12-16: two
  // numbered 7). Each still gets its own place, so the folder holds every one.
  const used = new Map();
  const consumedOld = new Set();
  const sameSource = (p, ref) => Boolean(p && ((referenceTextKey(ref.raw) && referenceTextKey(p.raw) === referenceTextKey(ref.raw))
    || (doiKey(ref.doi) && doiKey(p.doi) === doiKey(ref.doi))));
  const items = refs.map((ref) => {
    const n = (used.get(ref.number) || 0) + 1;
    used.set(ref.number, n);
    const id = n === 1 ? refId(projectId, ref.number) : `${refId(projectId, ref.number)}-${n}`;
    const atNumber = old.get(id);
    const mine = sameSource(atNumber, ref) && !consumedOld.has(id)
      ? atNumber : [...old.values()].find((p) => !consumedOld.has(p.id) && sameSource(p, ref));
    if (mine) consumedOld.add(mine.id);
    const details = refDetails(ref);
    const copies = leftFor(details);
    const before = copies.length ? joinCopies(mine, copies) : mine;
    const checkedAt = ref.checkedAt || (before && before.refState === ref.state && referenceTextKey(before.raw) === referenceTextKey(ref.raw) ? before?.refCheckedAt : '') || '';
    if (before && before.id === id && !copies.length && before.raw === ref.raw && before.refState === (ref.state || 'unchecked') && before.refCheckedAt === checkedAt
      && before.title === details.title && (before.doi || '') === (details.doi || '')) return before;
    changes = true;
    return {
      ...(before || {}),
      id,
      ...details,
      raw: ref.raw,
      refNumber: ref.number,
      refState: ref.state || 'unchecked',
      // The date of the check that gave this verdict: the Library shows it, and says the
      // verdict is kept from that check rather than made now (developer review, 17 Dec 2026).
      refCheckedAt: checkedAt,
      tags: Array.from(new Set([...(before?.tags || []), PAPER_TAG])),
      projectId,
      savedAt: before?.savedAt || now,
      updatedAt: now,
    };
  });
  if (!changes) return items.length;
  const rest = library.filter((p) => !p.id.startsWith(prefix) && !joined.has(p.id));
  setStore('library', [...items, ...rest]);
  return items.length;
}

/**
 * Check one reference again now, from the Library: the kept verdict is replaced by the
 * one the indexes give now, in the library item and in the project's own reference
 * checks, so the paper and the library never disagree (developer review, 17 Dec 2026:
 * a kept verdict had no date and no way to check it again where it was shown).
 * Returns the new verdict, in the small shape the app keeps.
 */
export async function recheckReference(paper) {
  const [fresh] = await verifyNewBatch([{
    number: paper?.refNumber, raw: paper?.raw || paper?.title || '',
    doi: paper?.doi || null, year: paper?.year || null, pages: paper?.pages || null,
  }]);
  const kept = keepCheck(fresh);
  const library = getStore('library', []) || [];
  setStore('library', library.map((p) => (p && p.id === paper.id
    ? { ...p, ...refDetails(kept), refState: kept.state, refCheckedAt: kept.checkedAt || new Date().toISOString() }
    : p)));
  // The project keeps the same verdict for its own references panel, at the same number.
  const [, projectId] = String(paper?.id || '').split(':');
  const project = (getStore('projects', []) || []).find((p) => p && p.id === projectId);
  const refs = project?.manuscript?.analysis?.references || [];
  const at = refs.findIndex((r) => r && referenceTextKey(r.raw) && referenceTextKey(r.raw) === referenceTextKey(fresh.raw));
  if (project && at >= 0) {
    const checks = [...(project.manuscript.checks || refs.map(() => ({})))];
    checks[at] = kept;
    updateProject(project.id, { manuscript: { ...project.manuscript, checks } });
  }
  return kept;
}

const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0] || '');

/** Where a verified reference was confirmed, when it was not Crossref's own match. */
export function verifiedNote(ref) {
  if (ref.state !== 'verified') return null;
  if (ref.source === 'you') return { en: 'You checked this one yourself.', ar: 'فحصته بنفسك.' };
  if (ref.source === 'link') return { en: 'Its own link opens, so the document is real.', ar: 'رابطه يفتح، فالوثيقة حقيقية.' };
  if (ref.source === 'archive') return { en: `Its own link is kept in the web archive${ref.archivedYear ? ` (${ref.archivedYear})` : ''}, so the document is real.`, ar: `رابطه محفوظ في أرشيف الويب${ref.archivedYear ? ` (${ref.archivedYear})` : ''}، فالوثيقة حقيقية.` };
  const idx = ref.index || ref.record?.index;
  if (idx && idx !== 'Crossref') return { en: ref.note || `Found in ${idx}.`, ar: `وُجد في ${idx}.` };
  return null;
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
          tone: 'bad',
          en: `The details differ from the published paper${ref.confirmedBy ? `, and ${ref.confirmedBy} gives the same published details as ${rec.index || 'Crossref'}` : ''}. Use the published version.`,
          ar: `التفاصيل تختلف عن الورقة المنشورة${ref.confirmedBy ? `، و${ref.confirmedBy} يعطي التفاصيل نفسها` : ''}. استخدم النسخة المنشورة.`,
          lines, corrected, action: 'use',
        };
      }
      return {
        tone: 'bad',
        en: `The closest published paper is a different one${rec?.title ? `: "${rec.title}"` : ''}. The title may be misspelt, or this may be another paper. Add its DOI or search for it.`,
        ar: `أقرب ورقة منشورة ورقة أخرى${rec?.title ? `: "${rec.title}"` : ''}. قد يكون العنوان مكتوبًا بخطأ، أو هي ورقة مختلفة. أضف الـDOI أو ابحث عنها.`,
        lines, action: 'search',
      };
    case 'no-index-record': {
      const where = list(ref.searched?.filter((n) => n !== 'its link').length ? ref.searched.filter((n) => n !== 'its link') : ['Crossref']);
      const quiet = (ref.unanswered || []).filter((n) => n !== 'its link');
      const triedLink = (ref.searched || []).includes('its link');
      return {
        tone: 'bad',
        en: `Not found in ${where}.${quiet.length ? ` ${list(quiet)} did not answer, so I'll try again in the background.` : ''}${triedLink ? ' Its link could not be confirmed from here.' : ''} If you have opened it yourself, mark it as checked. Otherwise check the spelling, add the DOI if it has one, and for a website add the date you opened it.`,
        ar: `غير موجود في ${where}.${quiet.length ? ` لم يردّ ${list(quiet)}، فسأعيد المحاولة في الخلفية.` : ''}${triedLink ? ' تعذّر التأكد من رابطه من هنا.' : ''} إن فتحته بنفسك فعلّمه كمفحوص. وإلا فراجع الإملاء، وأضف الـDOI إن وُجد، وللموقع أضف تاريخ الاطلاع.`,
        lines: [], action: 'search', mark: true,
      };
    }
    case 'could-not-check':
      return { tone: 'muted', en: 'The search services did not answer for this one. I keep trying again in the background.', ar: 'لم تردّ خدمات البحث على هذا المرجع. أعيد المحاولة في الخلفية.', lines: [], action: 'recheck', mark: true };
    default:
      return { tone: 'muted', en: 'Not checked yet.', ar: 'لم يُفحص بعد.', lines: [], action: 'recheck' };
  }
}

// Imported references and citation suggestions (owner's review, 2026-12-15):
// records with titles such as "Am" or "2012. pp" came from reading a reference
// list. A short title is a flag for review, not a reason to drop the record by
// itself. What matters is that the reference's title and details match its
// source record before the app suggests it for citing.

/** A title that reads like a fragment: fewer than two words, or only a year, page or volume mark. */
export function titleLooksBroken(title) {
  const t = String(title || '').trim();
  const words = (t.match(/[A-Za-z؀-ۿ]{2,}/g) || []).filter((w) => !/^(pp|vol|no|ed|eds|in)$/i.test(w));
  if (words.length < 2) return true;
  return /^(\d{4}|pp?\.?|vol\.?)\b[\s\d.,;:()-]*$/i.test(t);
}

/**
 * May the app suggest this library item for citing? { ok, flags }. Only a
 * missing match to the source record makes ok false; 'short-title' is shown
 * as a flag for review and does not by itself keep the item out.
 * flags: 'short-title' (look at it), 'not-matched' (its title and details have
 * not been matched to the source record yet), 'partly-matched'.
 * A paper saved from a database search came with its record, so it is fine.
 */
export function citeCheck(paper = {}) {
  const flags = [];
  if (titleLooksBroken(paper.title)) flags.push('short-title');
  const imported = typeof paper.refState === 'string' || String(paper.id || '').startsWith('ref:');
  if (imported && paper.refState !== 'verified') flags.push(paper.refState === 'partially-verified' ? 'partly-matched' : 'not-matched');
  // the short-title flag asks for a look; only an unmatched record keeps it out of suggestions
  return { ok: !flags.some((f) => f !== 'short-title'), flags };
}

export const CITE_FLAG_TEXT = {
  'short-title': ['The title looks incomplete. Check it before citing.', 'العنوان يبدو ناقصًا. راجعه قبل الاستشهاد.'],
  'not-matched': ['Not yet matched to its source record.', 'لم يُطابَق بعد مع سجله في المصدر.'],
  'partly-matched': ['Only partly matches its source record.', 'يطابق سجله في المصدر جزئيًا فقط.'],
};
