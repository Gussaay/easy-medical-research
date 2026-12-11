import { splitSections } from './manuscript.js';

// Sections that usually hold the facts a missing sentence needs.
const ALWAYS = ['abstract', 'methods', 'objectives'];

/**
 * The part of the paper that drafting the missing items needs, in at most
 * `max` characters: the whole paper when it fits; otherwise the title area,
 * the sections the items go in, and the abstract, methods and objectives,
 * each given an even share.
 */
export function draftContext(text, items = [], max = 24000) {
  const all = String(text || '');
  if (all.length <= max) return all;
  const sections = splitSections(all);
  const wanted = [...new Set([
    ...items.map((i) => String(i.section || '').toLowerCase().trim()).filter(Boolean),
    ...ALWAYS,
  ])].filter((id) => sections[id]);
  const front = String(sections.front || all).slice(0, Math.min(800, Math.floor(max / 6)));
  if (!wanted.length) return all.slice(0, max);
  const share = Math.floor((max - front.length) / wanted.length) - 40;
  if (share < 200) return all.slice(0, max);
  const parts = wanted.map((id) => {
    const body = sections[id];
    return `[${id}]\n${body.length > share ? `${body.slice(0, share).replace(/\s+\S*$/, '')} …` : body}`;
  });
  return [front, ...parts].join('\n\n').slice(0, max);
}

/** Sizes to try in turn when a provider says the text is too long (Groq's free tier allows about 6,000 words a minute). */
export const DRAFT_SIZES = [24000, 9000, 4500];
