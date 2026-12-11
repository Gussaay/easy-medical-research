// Citation formatting for the styles a medical researcher actually
// meets: APA 7, Vancouver, AMA, Harvard and MLA 9, plus BibTeX and
// in-text forms. Pure functions over a normalised paper object:
// { title, authors: [{ family, given }], year, journal, volume,
//   issue, pages, doi, pmid, url, publisher }.

const initials = (given = '') =>
  given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase())
    .join('');

const dottedInitials = (given = '') =>
  given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(' ');

const cleanPages = (pages = '') => String(pages).replace(/--/g, '–').replace(/-/g, '–');
const sentenceCase = (t = '') => {
  const s = t.trim().replace(/\.$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const doiUrl = (doi) => (doi ? `https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//i, '')}` : '');

export const STYLES = [
  { id: 'apa', name: 'APA 7th', note: 'Psychology, nursing, social sciences' },
  { id: 'vancouver', name: 'Vancouver', note: 'Medicine — numbered, most journals' },
  { id: 'ama', name: 'AMA', note: 'JAMA family and US medical journals' },
  { id: 'harvard', name: 'Harvard', note: 'Author–date, UK universities' },
  { id: 'mla', name: 'MLA 9th', note: 'Humanities' },
];

function apaAuthors(authors) {
  const list = authors.map((a) => `${a.family}, ${dottedInitials(a.given)}`.replace(/, $/, ''));
  if (list.length === 1) return list[0];
  if (list.length <= 20) return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
  return `${list.slice(0, 19).join(', ')}, … ${list[list.length - 1]}`;
}

export function formatReference(paper, style = 'apa') {
  const a = paper.authors || [];
  const year = paper.year || 'n.d.';
  const title = sentenceCase(paper.title || 'Untitled');
  const journal = paper.journal || '';
  const vol = paper.volume ? String(paper.volume) : '';
  const issue = paper.issue ? String(paper.issue) : '';
  const pages = cleanPages(paper.pages || '');
  const doi = doiUrl(paper.doi);

  switch (style) {
    case 'vancouver': {
      const names = a.slice(0, 6).map((x) => `${x.family} ${initials(x.given)}`.trim());
      const authorStr = a.length > 6 ? `${names.join(', ')}, et al` : names.join(', ');
      const tail = [year, vol && `${vol}${issue ? `(${issue})` : ''}${pages ? `:${pages}` : ''}`].filter(Boolean).join(';');
      return `${authorStr}. ${title}. ${journal}. ${tail}.${paper.doi ? ` doi: ${paper.doi}` : ''}`.replace(/\s+/g, ' ').trim();
    }
    case 'ama': {
      const shown = a.length > 6 ? a.slice(0, 3) : a;
      const names = shown.map((x) => `${x.family} ${initials(x.given)}`.trim());
      const authorStr = a.length > 6 ? `${names.join(', ')}, et al` : names.join(', ');
      const tail = [year, vol && `${vol}${issue ? `(${issue})` : ''}${pages ? `:${pages}` : ''}`].filter(Boolean).join(';');
      return `${authorStr}. ${title}. ${journal}. ${tail}.${paper.doi ? ` doi:${paper.doi}` : ''}`.replace(/\s+/g, ' ').trim();
    }
    case 'harvard': {
      const names = a.map((x) => `${x.family}, ${dottedInitials(x.given)}`.replace(/, $/, ''));
      const authorStr = names.length > 3
        ? `${names[0]} et al.`
        : names.length > 1
          ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
          : names[0] || '';
      const volPart = vol ? `, ${vol}${issue ? `(${issue})` : ''}` : '';
      const pagePart = pages ? `, pp. ${pages}` : '';
      return `${authorStr} (${year}) '${title}', ${journal}${volPart}${pagePart}.${paper.doi ? ` doi: ${paper.doi}.` : ''}`.replace(/\s+/g, ' ').trim();
    }
    case 'mla': {
      const first = a[0] ? `${a[0].family}, ${a[0].given || ''}`.replace(/, $/, '') : '';
      const authorStr = a.length >= 3 ? `${first}, et al` : a.length === 2 ? `${first}, and ${a[1].given || ''} ${a[1].family}`.trim() : first;
      const volPart = vol ? `, vol. ${vol}` : '';
      const issuePart = issue ? `, no. ${issue}` : '';
      const pagePart = pages ? `, pp. ${pages}` : '';
      return `${authorStr}. "${title}." ${journal}${volPart}${issuePart}, ${year}${pagePart}.${doi ? ` ${doi}.` : ''}`.replace(/\s+/g, ' ').trim();
    }
    case 'apa':
    default: {
      const volPart = vol ? `, ${vol}${issue ? `(${issue})` : ''}` : '';
      const pagePart = pages ? `, ${pages}` : '';
      return `${apaAuthors(a)} (${year}). ${title}. ${journal}${volPart}${pagePart}.${doi ? ` ${doi}` : ''}`.replace(/\s+/g, ' ').trim();
    }
  }
}

/** In-text citation. `index` is the reference number for numbered styles. */
export function inText(paper, style = 'apa', index = 1) {
  const a = paper.authors || [];
  const year = paper.year || 'n.d.';
  const first = a[0]?.family || 'Anonymous';
  switch (style) {
    case 'vancouver':
    case 'ama':
      return `(${index})`;
    case 'harvard':
      return a.length > 2 ? `(${first} et al., ${year})` : a.length === 2 ? `(${first} and ${a[1].family}, ${year})` : `(${first}, ${year})`;
    case 'mla':
      return a.length >= 3 ? `(${first} et al.)` : a.length === 2 ? `(${first} and ${a[1].family})` : `(${first})`;
    case 'apa':
    default:
      return a.length >= 3 ? `(${first} et al., ${year})` : a.length === 2 ? `(${first} & ${a[1].family}, ${year})` : `(${first}, ${year})`;
  }
}

export function bibtex(paper) {
  const first = (paper.authors?.[0]?.family || 'ref').replace(/[^A-Za-z]/g, '');
  const key = `${first}${paper.year || ''}`;
  const authors = (paper.authors || []).map((a) => `${a.family}, ${a.given || ''}`.replace(/, $/, '')).join(' and ');
  const fields = [
    ['author', authors],
    ['title', paper.title],
    ['journal', paper.journal],
    ['year', paper.year],
    ['volume', paper.volume],
    ['number', paper.issue],
    ['pages', paper.pages ? String(paper.pages).replace(/\s*[–—-]\s*/g, '--') : ''],
    ['doi', paper.doi],
    ['pmid', paper.pmid],
  ].filter(([, v]) => v);
  return `@article{${key},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

/** A whole bibliography, numbered for Vancouver/AMA, plain otherwise. */
export function bibliography(papers, style = 'apa') {
  const numbered = style === 'vancouver' || style === 'ama';
  return papers
    .map((p, i) => (numbered ? `${i + 1}. ${formatReference(p, style)}` : formatReference(p, style)))
    .join('\n\n');
}
