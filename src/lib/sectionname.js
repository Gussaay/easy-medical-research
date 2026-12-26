// The short name of the section a heading opens, to say beside a finding: "2. LITERATURE REVIEW AND
// THEORETICAL FRAMEWORK" is "Literature review". Pure.
import { headingName, sectionKind } from './outline.js';

const NAMES = {
  abstract: ['Abstract', 'الملخص'], introduction: ['Introduction', 'المقدمة'], literature: ['Literature review', 'الدراسات السابقة'], methods: ['Methods', 'المنهجية'],
  results: ['Results', 'النتائج'], discussion: ['Discussion', 'المناقشة'], conclusion: ['Conclusion', 'الخلاصة'], references: ['References', 'المراجع'], appendix: ['Appendix', 'الملاحق'],
};

/** [en, ar] or null. */
export function sectionName(title) {
  const t = headingName(title);
  if (!t) return null;
  const known = NAMES[sectionKind(title)];
  if (known) return known;
  // Any other heading is only said when it is short enough to be one: a line of the title page is no section.
  if (t.split(/\s+/).length > 4) return null;
  const short = t;
  const said = short === short.toUpperCase() && /[A-Z]/.test(short) ? short.charAt(0) + short.slice(1).toLowerCase() : short;
  return [said, said];
}
