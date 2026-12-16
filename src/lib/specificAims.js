// Specific aims page builder. The user writes every part; the app lays the
// parts out in the usual one-page order and says what is still missing.
// No AI and no invented content: an empty part stays a visible gap.

export const AIM_PARTS = [
  { id: 'problem', label: 'The problem', hint: 'Why this matters for children in Sudan, with the number and its source.', need: true },
  { id: 'known', label: 'What is known', hint: 'What the evidence already shows, with references.', need: true },
  { id: 'gap', label: 'The gap', hint: 'What is not yet known, and why that blocks progress.', need: true },
  { id: 'goal', label: 'Long-term goal', hint: 'The bigger aim your work serves.', need: false },
  { id: 'objective', label: 'Objective of this study', hint: 'What this study will do, in one sentence.', need: true },
  { id: 'hypothesis', label: 'Hypothesis', hint: 'What you expect to find, if your study tests one.', need: false },
  { id: 'impact', label: 'Expected outcome and impact', hint: 'What will change when the aims are met.', need: true },
];

export const emptyAim = () => ({ title: '', approach: '' });

/** What is still missing, as plain lines. */
export function aimsGaps(parts = {}, aims = []) {
  const out = AIM_PARTS.filter((p) => p.need && !String(parts[p.id] || '').trim()).map((p) => `${p.label} is empty.`);
  const filled = aims.filter((a) => String(a.title || '').trim());
  if (!filled.length) out.push('Add at least one aim.');
  if (filled.length > 3) out.push('Most specific aims pages have two or three aims; four or more is a lot for one study.');
  filled.forEach((a, i) => { if (!String(a.approach || '').trim()) out.push(`Aim ${i + 1} has no approach yet.`); });
  if (String(parts.problem || '').trim() && !/\d/.test(parts.problem)) out.push('The problem has no number yet. Add one with its source, or leave it out; never estimate.');
  return out;
}

/** The page as text, in the usual order. Empty parts are left out of the text. */
export function aimsText(parts = {}, aims = [], title = '') {
  const p = (id) => String(parts[id] || '').trim();
  const blocks = [];
  if (title.trim()) blocks.push(`Specific aims: ${title.trim()}`);
  const opening = [p('problem'), p('known'), p('gap')].filter(Boolean).join(' ');
  if (opening) blocks.push(opening);
  const plan = [p('goal') && `Our long-term goal is ${lower(p('goal'))}`, p('objective') && `The objective of this study is ${lower(p('objective'))}`, p('hypothesis') && `We hypothesise that ${lower(p('hypothesis'))}`].filter(Boolean).map(stop).join(' ');
  if (plan) blocks.push(plan);
  aims.filter((a) => String(a.title || '').trim()).forEach((a, i) => {
    blocks.push(`Aim ${i + 1}. ${stop(a.title.trim())}${a.approach.trim() ? ` ${stop(a.approach.trim())}` : ''}`);
  });
  if (p('impact')) blocks.push(p('impact'));
  return blocks.join('\n\n');
}

const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const stop = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
