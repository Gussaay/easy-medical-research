// The brand choices the owner settled on 18 Dec 2026 (design system section 16).
// Change them here, nowhere else.
export const BRAND = {
  // The product is named in Arabic in the interface; the Latin name stays in the logo.
  arabicName: 'إيزي ريسيرش',
  latinName: 'EASY RESEARCH',
  // Numerals: Arabic-Indic (٠١٢٣) in Arabic prose, Latin (0123) in tables,
  // reference lists and any technical value (owner, 18 Dec 2026).
  numerals: { prose: 'arabic-indic', technical: 'latin' },
  chromeLanguage: 'ar', // 'ar' | 'en' — Arabic chrome, English manuscript
};

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** The same text with every ASCII digit written as an Arabic-Indic one. */
export function toArabicIndic(value) {
  return String(value ?? '').replace(/[0-9]/g, (d) => AR_DIGITS[d]);
}

/** A number for display: Arabic-Indic in prose, Latin for a technical value. */
export function formatNumber(value, script = BRAND.numerals.prose) {
  return script === 'arabic-indic' ? toArabicIndic(value) : String(value ?? '');
}
