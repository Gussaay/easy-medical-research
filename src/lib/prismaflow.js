// PRISMA 2020 flow numbers: the example the tool opens with, a check
// that tells the example from the user's own numbers, and the text
// that goes into the Word download.
export const PRISMA_EXAMPLE = {
  databases: 1240, registers: 0, other: 12, duplicates: 210, screened: 1042,
  excludedScreen: 965, sought: 77, notRetrieved: 3, assessed: 74, excludedFull: 58, included: 16,
};

export const PRISMA_EMPTY = Object.fromEntries(Object.keys(PRISMA_EXAMPLE).map((k) => [k, 0]));

export const isPrismaExample = (p = {}) => Object.keys(PRISMA_EXAMPLE).every((k) => Number(p[k]) === PRISMA_EXAMPLE[k]);

// Places where the boxes don't follow from each other.
export function prismaGaps(p = {}) {
  const n = (k) => Number(p[k]) || 0;
  const gaps = [];
  const found = n('databases') + n('registers') + n('other') - n('duplicates');
  if (n('screened') && found !== n('screened')) gaps.push(`Records screened is ${n('screened')}, but records found minus duplicates is ${found}.`);
  if (n('sought') && n('screened') - n('excludedScreen') !== n('sought')) gaps.push(`Reports sought is ${n('sought')}, but screened minus excluded is ${n('screened') - n('excludedScreen')}.`);
  if (n('assessed') && n('sought') - n('notRetrieved') !== n('assessed')) gaps.push(`Reports assessed is ${n('assessed')}, but sought minus not retrieved is ${n('sought') - n('notRetrieved')}.`);
  if (n('included') && n('assessed') - n('excludedFull') !== n('included')) gaps.push(`Studies included is ${n('included')}, but assessed minus excluded is ${n('assessed') - n('excludedFull')}.`);
  return gaps;
}

export function prismaMarkdown(p = {}) {
  return [
    '# PRISMA 2020 flow diagram',
    '',
    '## Identification',
    `- Records from databases (n = ${p.databases})`,
    `- Records from registers (n = ${p.registers})`,
    `- Records from other sources (n = ${p.other})`,
    `- Duplicate records removed (n = ${p.duplicates})`,
    '',
    '## Screening',
    `- Records screened (n = ${p.screened})`,
    `- Records excluded (n = ${p.excludedScreen})`,
    `- Reports sought for retrieval (n = ${p.sought})`,
    `- Reports not retrieved (n = ${p.notRetrieved})`,
    `- Reports assessed for eligibility (n = ${p.assessed})`,
    `- Reports excluded with reasons (n = ${p.excludedFull})`,
    '',
    '## Included',
    `- Studies included in review (n = ${p.included})`,
  ].join('\n');
}
