// The brand choices the owner settled on 18 Dec 2026 (design system section 16);
// the names and the logo are his of 26 Dec 2026.
// Change them here, nowhere else.
export const BRAND = {
  arabicName: 'مساعد البحث الطبي',
  latinName: 'Easy Medical Research',
  // Numerals: Arabic-Indic (٠١٢٣) in Arabic prose, Latin (0123) in tables,
  // reference lists and any technical value (owner, 18 Dec 2026).
  numerals: { prose: 'arabic-indic', technical: 'latin' },
  chromeLanguage: 'ar', // 'ar' | 'en' — Arabic chrome, English manuscript
};

/** Was this change made by the app? Older documents hold its earlier names. */
export const isAppName = (by) => /^(easy (medical )?research( assistant)?|claude)$/i.test(by || '');

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** The same text with every ASCII digit written as an Arabic-Indic one. */
export function toArabicIndic(value) {
  return String(value ?? '').replace(/[0-9]/g, (d) => AR_DIGITS[d]);
}

/** A number for display: Arabic-Indic in prose, Latin for a technical value. */
export function formatNumber(value, script = BRAND.numerals.prose) {
  return script === 'arabic-indic' ? toArabicIndic(value) : String(value ?? '');
}
