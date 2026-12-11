import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { findJournal, loadIndex, monthText, warning } from '../lib/scopus.js';
import { guessParts } from '../lib/refs.js';

/** The list of journals Scopus dropped, once it has loaded (null before). */
export function useScopusIndex() {
  const [index, setIndex] = useState(null);
  useEffect(() => {
    let live = true;
    loadIndex().then((i) => { if (live) setIndex(i); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return index;
}

/** The journal of one reference, from the published record when it is the same paper. */
export function refJournal(r) {
  const rec = r.record;
  const same = rec && (r.state === 'verified' || r.state === 'partially-verified' || rec.titleMatched);
  return {
    issns: same ? rec.issns || [] : [],
    title: (same && rec.journal) || guessParts(r.raw).journal,
  };
}

export const scopusHit = (index, r) => (index ? findJournal(index, refJournal(r)) : null);

/** The red warning box. */
export function ScopusNote({ hit, ar = false, paperYear = null, choosing = false, compact = false }) {
  const w = warning(hit, { ar, paperYear, choosing });
  if (!w) return null;
  return (
    <div role="note" className="flex items-start gap-2 rounded-[14px] border border-red-200 bg-red-50 p-3 text-[13px] leading-5 text-red-800" dir={ar ? 'rtl' : 'ltr'}>
      <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{w.head}</p>
        {!compact && <p>{w.body}</p>}
        {!compact && w.why && <p>{w.why}</p>}
        {w.note && <p className="font-semibold">{w.note}</p>}
      </div>
    </div>
  );
}

/** One line on where the list comes from and how new it is. */
export function ScopusSource({ index, ar = false }) {
  if (!index) return null;
  const month = monthText(index.month, ar);
  return (
    <p className="muted text-[12px] leading-5">
      {ar
        ? `قائمة Scopus الرسمية للمجلات الموقوفة${month ? ` (${month})` : ''}، ${index.count.toLocaleString('ar')} مجلة. تُحدَّث شهريًا.`
        : `Scopus's official list of discontinued titles${month ? ` (${month})` : ''}, ${index.count.toLocaleString('en')} journals. Updated every month.`}
    </p>
  );
}

/** Type a journal's name or ISSN and see whether Scopus dropped it. */
export function ScopusCheck({ index, ar = false }) {
  const [q, setQ] = useState('');
  const text = q.trim();
  const issn = text.replace(/[^0-9Xx]/g, '').length === 8 && /^[\d\s-]*[\dXx]$/.test(text) ? text : '';
  const hit = index && text.length >= 4 ? findJournal(index, issn ? { issns: [issn] } : { title: text }) : null;
  const month = index ? monthText(index.month, ar) : '';
  return (
    <section className="card space-y-2">
      <h3 className="font-extrabold">{ar ? 'هل أوقفت Scopus فهرسة هذه المجلة؟' : 'Has Scopus dropped this journal?'}</h3>
      <p className="muted text-sm leading-relaxed">
        {ar
          ? 'اكتب اسم المجلة كاملًا أو رقم ISSN، خصوصًا قبل أن ترد على دعوة نشر أو تدفع رسومًا.'
          : 'Type the journal’s full name or its ISSN, above all before you answer an invitation to publish or pay a fee.'}
      </p>
      <input className="input" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={ar ? 'اسم المجلة أو ISSN' : 'Journal name or ISSN, e.g. 1234-5678'} />
      {!index && text.length >= 4 && <p className="muted text-[13px]">{ar ? 'أحمّل القائمة…' : 'Loading the list…'}</p>}
      {hit && <ScopusNote hit={hit} ar={ar} choosing />}
      {index && !hit && text.length >= 4 && (
        <p className="text-[13px] leading-5">
          {ar
            ? `ليست في قائمة Scopus للمجلات الموقوفة${month ? ` (${month})` : ''}. هذا لا يعني أن Scopus تفهرسها؛ تحقق من ذلك في صفحة Sources في Scopus.`
            : `Not on Scopus's list of discontinued titles${month ? ` (${month})` : ''}. That does not show Scopus indexes it; check Scopus Sources for that.`}
        </p>
      )}
      <ScopusSource index={index} ar={ar} />
    </section>
  );
}
