// Single source of truth for the three undecided brand choices
// (design system section 16). Change here, nowhere else.
export const BRAND = {
  arabicName: 'مساعد البحث', // placeholder, not confirmed
  latinName: 'EASY RESEARCH',
  numerals: 'western', // 'western' | 'arabic-indic'
  chromeLanguage: 'ar', // 'ar' | 'en' — Arabic chrome, English manuscript
};

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function formatNumber(value, numerals = BRAND.numerals) {
  const s = String(value);
  return numerals === 'arabic-indic' ? s.replace(/[0-9]/g, (d) => AR_DIGITS[d]) : s;
}
