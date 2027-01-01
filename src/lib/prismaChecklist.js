// Compatibility exports for the former PRISMA-only submission screen.
// All reporting checklists now share the evidence engine in fixes.js.
import { splitSections } from './manuscript.js';
import { reportingInfo, runChecklist } from './fixes.js';
export { PRISMA_ITEMS } from './prismaItems.js';
export function reportingRows(name, text = '') {
  return runChecklist(name, text, splitSections).map(r => ({
    ...r, n: r.guideline === 'PRISMA 2020' ? Number(r.n) : r.n,
    section: r.group || r.section,
    en: r.label || r.en,
    note: r.note || '',
    ar: r.ar || r.en,
    quote: r.where,
    where: r.sourceSection || r.section,
  }));
}
export const checkPrisma = (text = '') => reportingRows('PRISMA 2020', text);

/** Counts for the summary line, never a compliance score. */
export function prismaSummary(rows = []) {
  const found = rows.filter((r) => r.found).length;
  return { total: rows.length, found, missing: rows.length - found };
}

export function reportingMarkdown(name, rows = [], confirmed = new Set(), title = '') {
  const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\n/g, ' ');
  const meta = reportingInfo(name);
  const lines = [
    `# ${name} reporting screening${title ? `: ${cell(title)}` : ''}`,
    '',
    meta?.scope || 'Use the official checklist.',
    meta?.source ? `Official source: ${meta.source}` : '',
    'Matches are text leads, not compliance or research-quality judgments. Only author-confirmed passages are marked Reported. Verify all components, tables, figures, supplements and applicable extensions against the official checklist before submission.',
    '',
    '| # | Section | Item | Status | Where in the manuscript |',
    '|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const status = !r.found ? 'Not found by text screening' : confirmed.has(r.n) ? 'Reported' : 'Passage found, not yet confirmed';
    lines.push(`| ${r.n} | ${cell(r.section)} | ${cell(r.en)}${r.note ? ': ' + cell(r.note) : ''} | ${status} | ${r.found ? `${cell(r.where)}: "${cell(r.quote)}"` : '—'} |`);
  }
  lines.push('', 'Add page or line numbers after finalising the manuscript. If an item does not apply, explain why in the official checklist.');
  return lines.join('\n');
}
// Legacy spelling retained for existing importers and tests.
export const prismaMarkdown = (rows = [], confirmed = new Set(), title = '') => reportingMarkdown('PRISMA 2020', rows, confirmed, title);

// Never trust prior confirmations from a different manuscript or checklist
// version. Match the specific print, current item ID, and actual passage.
export function confirmedFor(rows, saved, print) {
  if (!saved || saved.print !== print || !saved.passages || Array.isArray(saved.passages)) return new Set();
  return new Set(rows.filter(r => r.found && saved.passages[String(r.n)] === r.quote).map(r => r.n));
}
