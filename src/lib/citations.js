// Citation formatting for the styles a medical researcher actually
// meets: APA 7, Vancouver, AMA, Harvard, MLA 9 and Chicago 17th
// (author–date), plus BibTeX and in-text forms. Pure functions over a normalised paper object:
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
// Names that keep their capital in sentence case: countries and regions (from
// the browser's own list), the continents, and words built on them (Sudanese, African).
let places = null;
function placeNames() {
  if (places) return places;
  const out = new Set(['africa', 'asia', 'europe', 'america', 'americas', 'oceania', 'arab', 'arabic', 'english', 'french', 'khartoum', 'darfur', 'kordofan', 'gezira', 'nile', 'sahara', 'sahel', 'cairo', 'london', 'geneva']);
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    const A = 65;
    for (let i = 0; i < 26; i += 1) {
      for (let j = 0; j < 26; j += 1) {
        const code = String.fromCharCode(A + i, A + j);
        const name = names.of(code);
        if (name && name !== code) name.toLowerCase().split(/[\s,()&.-]+/).filter((w) => w.length >= 4).forEach((w) => out.add(w));
      }
    }
  } catch { /* the short list above */ }
  ['united', 'states', 'kingdom', 'republic', 'islands', 'saint', 'south', 'north', 'west', 'east', 'central', 'democratic', 'guinea', 'new'].forEach((w) => out.delete(w));
  places = out;
  return out;
}
const isPlace = (word) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 4) return false;
  for (const p of placeNames()) if (w === p || (w.startsWith(p) && w.length - p.length <= 4)) return true;
  return false;
};

/**
 * A title in sentence case, as APA 7 asks (owner's retest, 2026-12-16): only
 * the first word, the first word after a colon, abbreviations (HIV, COVID-19,
 * mRNA) and place names keep their capitals. A title already in sentence case
 * is left as it is, so names in it are not lost.
 */
export function apaSentenceCase(t = '') {
  const s = String(t).trim().replace(/\.$/, '');
  const words = s.split(/\s+/).filter(Boolean);
  const letters = s.replace(/[^A-Za-z]/g, '');
  const allCaps = letters.length > 3 && letters === letters.toUpperCase();
  const long = words.filter((w) => /^[A-Za-z]/.test(w) && w.replace(/[^A-Za-z]/g, '').length > 3);
  const titled = long.length >= 2 && long.filter((w) => /^[A-Z]/.test(w)).length / long.length > 0.6;
  if (!allCaps && !titled) return s.charAt(0).toUpperCase() + s.slice(1);
  let first = true;
  return s.split(/(\s+)/).map((part) => {
    if (/^\s+$/.test(part) || !part) return part;
    const lead = first;
    first = /[:?!]$/.test(part);
    // Each piece of a hyphenated word on its own: COVID-19 stays, Cross-Sectional does not.
    return part.split('-').map((piece, k) => {
      const bare = piece.replace(/[^A-Za-z0-9]/g, '');
      const keep = (!allCaps && ((bare.length > 1 && bare === bare.toUpperCase() && /[A-Z]/.test(bare)) || /[a-z][A-Z]/.test(bare)))
        || /\d/.test(bare);
      if (keep) return piece;
      const low = piece.toLowerCase();
      if ((lead && k === 0) || isPlace(piece)) return low.replace(/[a-z]/, (c) => c.toUpperCase());
      return low;
    }).join('-');
  }).join('');
}

const doiUrl = (doi) => (doi ? `https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//i, '')}` : '');

export const STYLES = [
  { id: 'apa', name: 'APA 7th', note: 'Psychology, nursing, social sciences' },
  { id: 'vancouver', name: 'Vancouver', note: 'Medicine — numbered, most journals' },
  { id: 'ama', name: 'AMA', note: 'JAMA family and US medical journals' },
  { id: 'harvard', name: 'Harvard', note: 'Author–date, UK universities' },
  { id: 'mla', name: 'MLA 9th', note: 'Humanities' },
  { id: 'chicago', name: 'Chicago 17th (author–date)', note: 'History and social sciences — author–date, not notes' },
];

// Chicago 17th, author–date. The first author is inverted ("Ahmed, O."),
// the rest are natural order ("Q. Eltayeb"), up to ten names are listed.
// The article title sits in double quotes, the journal and volume are plain
// here because the app's exports carry no italics, and the year follows the
// names rather than the title.
function chicagoAuthors(authors = []) {
  const list = authors.map((a) => `${a.family || ''}${a.given ? `, ${a.given}` : ''}`.trim()).filter(Boolean);
  if (!list.length) return '';
  const shown = list.length > 10 ? list.slice(0, 7) : list;
  const [first, ...rest] = shown;
  const others = rest.map((name) => {
    const [family, given] = name.split(', ');
    return given ? `${given} ${family}` : family;
  });
  const all = [first, ...others];
  if (list.length > 10) return `${all.join(', ')}, et al.`;
  if (all.length === 1) return all[0];
  if (all.length === 2) return `${all[0]}, and ${all[1]}`;
  return `${all.slice(0, -1).join(', ')}, and ${all[all.length - 1]}`;
}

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
    case 'chicago': {
      const names = chicagoAuthors(a);
      const volPart = vol ? ` ${vol}` : '';
      const issuePart = issue ? ` (${issue})` : '';
      const pagePart = pages ? `: ${pages}` : '';
      const head = [names && `${names}.`, `${year}.`].filter(Boolean).join(' ');
      const titlePart = `"${String(paper.title || 'Untitled').trim().replace(/\.$/, '')}."`;
      const journalPart = journal ? ` ${journal}${volPart}${issuePart}${pagePart}.` : '';
      return `${head} ${titlePart}${journalPart}${doi ? ` ${doi}.` : ''}`.replace(/\s+/g, ' ').trim();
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
      return `${apaAuthors(a)} (${year}). ${apaSentenceCase(paper.title || 'Untitled')}. ${journal}${volPart}${pagePart}.${doi ? ` ${doi}` : ''}`.replace(/\s+/g, ' ').trim();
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
    case 'chicago':
      return a.length >= 3 ? `(${first} et al. ${year})` : a.length === 2 ? `(${first} and ${a[1].family} ${year})` : `(${first} ${year})`;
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
