// The count of Check my document (onecheck.js) in words, and the last one kept for each project,
// apart from the check itself so Home and the projects list stay light.

/** The one sentence about the count, the same words on every screen. */
export function countWords(c) {
  if (!c) return { en: '', ar: '' };
  if (!c.open) {
    return c.complete ? { en: 'Nothing left to look at', ar: 'لا شيء متبقٍّ للمراجعة' }
      : { en: 'Nothing left in the checks that ran', ar: 'لا شيء متبقٍّ في الفحوص التي أُجريت' };
  }
  return { en: `${c.open} left to look at${c.fix ? `, ${c.fix} important` : ''}`, ar: `${c.open} متبقية للمراجعة${c.fix ? `، منها ${c.fix} مهمة` : ''}` };
}

/** The count last worked out for a project, for a screen that only shows it (Home, the projects list). */
export function savedCount(counts, project) {
  const c = (counts || {})[project?.id];
  return c && project?.manuscript?.analysis && c.paperAt === (project.manuscript.at || 0) ? c : null;
}

/** The same check with a newer count of the references read, for the line that says it. */
export const withChecked = (c, checked) => ({ ...c, checked, lines: c.lines.map((l) => (l.id !== 'references' ? l : { ...l, noteEn: l.noteEn.replace(/^\d+ of/, `${checked} of`), noteAr: l.noteAr.replace(/\d+/, String(checked)) })) });
