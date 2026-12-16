// A picture card for one paper, to post or send (waiting list, Dec 2026:
// "share card for each paper"). It shows only what the record holds: no
// number is made up, and a field that is missing is left off the card.

import { designGrade, kindInfo, studyKind } from './answers.js';
import { citedText } from './metricSource.js';

export const CARD_W = 1200;
export const CARD_H = 630;

const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isArabic = (s = '') => /[؀-ۿ]/.test(s);

/** Breaks text into lines of about `chars` characters, at most `max` lines, the last cut with an ellipsis. */
export function wrapLines(text = '', chars = 40, max = 4) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if ((line + ' ' + w).length <= chars) line += ` ${w}`;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > max) {
    const kept = lines.slice(0, max);
    kept[max - 1] = `${kept[max - 1].replace(/[\s,.;:]+$/, '')}…`;
    return kept;
  }
  return lines;
}

const authorLine = (authors = []) => {
  const names = authors.map((a) => (typeof a === 'string' ? a : [a.given, a.family].filter(Boolean).join(' '))).filter(Boolean);
  if (!names.length) return '';
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} et al.` : names.join(', ');
};

/** The facts the card shows, each only when the record has it. */
export function cardFacts(paper = {}, ar = false) {
  const kind = kindInfo(studyKind(paper));
  const grade = designGrade(paper);
  const chips = [];
  if (kind.id !== 'other') chips.push(ar ? kind.ar : kind.en);
  if (grade) chips.push(ar ? `الدرجة ${grade} (التصميم)` : `Grade ${grade} (design)`);
  const cited = citedText(paper);
  if (cited) chips.push(ar ? `استُشهد بها ${paper.citations} مرة` : cited);
  if (paper.oaPdf) chips.push(ar ? 'نسخة مجانية قانونية' : 'Free legal copy');
  return {
    title: paper.title || '',
    authors: authorLine(paper.authors),
    where: [paper.journal, paper.year].filter(Boolean).join(' · '),
    chips,
    retracted: Boolean(paper.retracted),
    doi: paper.doi || '',
  };
}

/** The card as an SVG string, 1200 × 630. */
export function shareCardSvg(paper = {}, { ar = false } = {}) {
  const f = cardFacts(paper, ar);
  const rtl = isArabic(f.title);
  const x = rtl ? CARD_W - 72 : 72;
  const anchor = rtl ? 'end' : 'start';
  const titleLines = wrapLines(f.title, rtl ? 46 : 42, 4);
  const font = "font-family=\"'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Arabic', Arial, sans-serif\"";
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">`);
  parts.push(`<rect width="${CARD_W}" height="${CARD_H}" fill="#ffffff"/>`);
  parts.push(`<rect width="${CARD_W}" height="14" fill="#233A8C"/>`);
  let y = 92;
  if (f.where) { parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" ${font} font-size="26" font-weight="700" fill="#233A8C">${esc(f.where)}</text>`); y += 64; }
  titleLines.forEach((line) => {
    parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" ${font} font-size="46" font-weight="800" fill="#0f172a">${esc(line)}</text>`);
    y += 58;
  });
  if (f.authors) { y += 6; parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" ${font} font-size="26" fill="#475569">${esc(wrapLines(f.authors, 70, 1)[0])}</text>`); y += 30; }
  y = Math.max(y + 34, 430);
  let cx = 72;
  for (const chip of f.chips) {
    const w = Math.round(chip.length * 13.5) + 40;
    if (cx + w > CARD_W - 72) break;
    parts.push(`<rect x="${cx}" y="${y - 32}" width="${w}" height="46" rx="23" fill="#eef1fb"/>`);
    parts.push(`<text x="${cx + w / 2}" y="${y - 2}" text-anchor="middle" ${font} font-size="24" font-weight="700" fill="#233A8C">${esc(chip)}</text>`);
    cx += w + 14;
  }
  if (f.retracted) {
    parts.push(`<rect x="72" y="${y + 30}" width="${CARD_W - 144}" height="52" rx="12" fill="#fde8e8"/>`);
    parts.push(`<text x="${CARD_W / 2}" y="${y + 64}" text-anchor="middle" ${font} font-size="26" font-weight="800" fill="#b42318">${ar ? 'هذه الورقة مسحوبة. لا تستشهد بها.' : 'This paper has been retracted. Do not cite it.'}</text>`);
  }
  const foot = [f.doi ? `doi.org/${f.doi}` : '', 'Easy Research Assistant'].filter(Boolean).join('   ·   ');
  parts.push(`<text x="72" y="${CARD_H - 40}" ${font} font-size="22" fill="#64748b">${esc(foot)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}

/** A short file name for the card. */
export const cardFileName = (paper = {}) => `paper-card-${String(paper.title || 'paper').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'paper'}.png`;
