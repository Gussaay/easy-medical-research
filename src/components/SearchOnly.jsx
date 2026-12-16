import { ExternalLink, Quote, SearchX } from 'lucide-react';

// The search-only release (owner condition, 2026-12-15: "the wording is the
// product"). Every page that shows search results uses these pieces, so the
// wording is the same everywhere and cannot be closed or hidden.
// The Arabic lines are the owner's own words, kept exactly.

export const SEARCH_ONLY_TEXT = {
  banner: {
    ar: 'لا توجد إجابة جاهزة. هذه أوراق ومقاطع من المكتبة لتختار منها بنفسك.',
    en: 'No ready answer. These are papers and passages from the library for you to choose from.',
  },
  badge: { ar: 'وضع البحث فقط — بدون إجابات مولّدة', en: 'Search only — no generated answers' },
  footer: { ar: 'الإجابات مقفولة حتى يكتمل المحتوى', en: 'Answers are locked until the content is complete' },
  none: { ar: 'مفيش نتائج مناسبة', en: 'No suitable results' },
};

/** Above the results. Not dismissible: there is deliberately no close button. */
export function SearchOnlyBanner({ arabic }) {
  const t = (k) => SEARCH_ONLY_TEXT[k][arabic ? 'ar' : 'en'];
  return (
    <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-900" role="note" dir={arabic ? 'rtl' : 'ltr'}>
      <span className="inline-flex rounded-full bg-amber-200/70 px-2.5 py-0.5 text-[12px] font-bold">{t('badge')}</span>
      <p className="text-[14px] font-semibold leading-snug">{t('banner')}</p>
    </div>
  );
}

/** Under the results. */
export function SearchOnlyFooter({ arabic }) {
  return (
    <p className="px-1 text-center text-[13px] font-semibold text-slate-500" dir={arabic ? 'rtl' : 'ltr'}>
      {SEARCH_ONLY_TEXT.footer[arabic ? 'ar' : 'en']}
    </p>
  );
}

/**
 * Shown instead of results when nothing fits. reason: 'outOfScope' (no health
 * subject) or 'noSuitable' (nothing on the question). The second line says
 * both things the gate line must say: the refusal is right, and the library
 * is not yet enough on this topic.
 */
export function NoSuitableResults({ arabic, reason, children }) {
  const L = (en, ar) => (arabic ? ar : en);
  return (
    <section className="card space-y-2" dir={arabic ? 'rtl' : 'ltr'}>
      <p className="flex items-center gap-2 text-[16px] font-bold"><SearchX size={18} aria-hidden="true" /> {SEARCH_ONLY_TEXT.none[arabic ? 'ar' : 'en']}</p>
      <p className="muted text-[14px]">
        {reason === 'outOfScope'
          ? L('This question is outside child health, which is what the app searches.', 'هذا السؤال خارج صحة الطفل، وهي ما يبحث فيه التطبيق.')
          : L('Nothing found fits your question, so nothing is shown. The library does not yet hold enough on this topic.', 'لم نجد ما يناسب سؤالك، فلم نعرض شيئًا. والمكتبة لا تحتوي بعدُ ما يكفي عن هذا الموضوع.')}
      </p>
      {reason !== 'outOfScope' && <p className="muted text-[13px]">{L('Try other words, for example the condition’s medical name.', 'جرّب كلمات أخرى، مثل الاسم الطبي للحالة.')}</p>}
      {children}
    </section>
  );
}

/**
 * One result: title, year, source-type chip, the quoted passage word for word,
 * and the DOI. No sentence is written by the app.
 */
export function SearchOnlyCard({ arabic, index, title, year, kind, mark = '', passages = [], doi, url, journal, footer }) {
  const L = (en, ar) => (arabic ? ar : en);
  const link = doi ? `https://doi.org/${doi}` : url || '';
  return (
    <li className="space-y-1.5 rounded-[18px] border border-line bg-card p-3.5">
      <p className="flex flex-wrap items-center gap-1.5 text-[12px]">
        {kind && <span className="rounded-full bg-brand-100 px-2 py-0.5 font-semibold text-brand-800">{kind}</span>}
        {mark && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">{mark}</span>}
        {year && <span className="muted tabular" dir="ltr">{year}</span>}
        {journal && <span className="muted truncate">· {journal}</span>}
      </p>
      <p className="text-[15px] font-semibold leading-snug" dir="auto">{index != null && <span className="me-1">{index}.</span>}{title}</p>
      {passages.map((p, i) => (
        <blockquote key={p.id || i} className="rounded-2xl bg-surface-wash p-2.5 text-[14px] leading-snug" dir="ltr">
          {p.section && <span className="eyebrow block text-[11px]">{p.section}</span>}
          <Quote size={13} className="mb-1 inline" aria-hidden="true" /> {p.text}
        </blockquote>
      ))}
      {link && (
        <a className="inline-flex items-center gap-1 text-[13px] text-brand-700 underline" target="_blank" rel="noreferrer" href={link} dir="ltr">
          {doi ? `doi:${doi}` : L('Open the paper', 'افتح الورقة')} <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
      {footer}
    </li>
  );
}
