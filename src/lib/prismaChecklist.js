import { splitSections } from './manuscript.js';
import { scanPrisma } from './prismaItems.js';
export { PRISMA_ITEMS } from './prismaItems.js';
export const checkPrisma = (text = '') => scanPrisma(text, splitSections);

/** Counts for the summary line. */
export function prismaSummary(rows = []) {
  const found = rows.filter((r) => r.found).length;
  return { total: rows.length, found, missing: rows.length - found };
}

/** The compliance table, as Markdown for the Word file. `confirmed` is a set of confirmed item numbers. */
export function prismaMarkdown(rows = [], confirmed = new Set(), title = '') {
  const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\n/g, ' ');
  const lines = [
    `# PRISMA 2020 checklist${title ? `: ${cell(title)}` : ''}`,
    '',
    'Each passage was found in the manuscript text and confirmed by the author. Items marked "not found" need text, or a reason why they do not apply.',
    '',
    '| # | Section | Item | Status | Where in the manuscript |',
    '|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const status = !r.found ? 'Not found' : confirmed.has(r.n) ? 'Reported' : 'Passage found, not yet confirmed';
    lines.push(`| ${r.n} | ${cell(r.section)} | ${cell(r.en)} | ${status} | ${r.found ? `${cell(r.where)}: "${cell(r.quote)}"` : '—'} |`);
  }
  lines.push('', 'Page or line numbers are added by the author once the manuscript is final.');
  return lines.join('\n');
}
