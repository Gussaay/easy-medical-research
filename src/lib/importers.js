// Bring a Zotero/Mendeley library in: paste BibTeX or RIS export text
// and get normalised papers back. Deliberately forgiving — reference
// managers emit many dialects, and a half-parsed reference the user
// can fix beats a rejected file.

const splitAuthors = (raw = '') =>
  raw
    .split(/\s+and\s+|;/)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      if (name.includes(',')) {
        const [family, given] = name.split(',').map((s) => s.trim());
        return { family, given: given || '' };
      }
      const parts = name.split(/\s+/);
      return parts.length > 1
        ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') }
        : { family: parts[0], given: '' };
    });

const base = (fields) => ({
  id: `import-${Math.random().toString(36).slice(2, 10)}`,
  title: '', authors: [], year: null, journal: '', volume: '', issue: '',
  pages: '', doi: '', pmid: '', abstract: '', citations: null, types: [],
  url: '', source: 'Imported',
  ...fields,
});

export function parseBibtex(text) {
  const papers = [];
  const entries = text.split(/@\w+\s*\{/).slice(1);
  for (const entry of entries) {
    const field = (name) => {
      const m = entry.match(new RegExp(`${name}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*[,\\n}]`, 'i'))
        || entry.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i'));
      return m ? m[1].replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : '';
    };
    const title = field('title');
    if (!title) continue;
    papers.push(base({
      title,
      authors: splitAuthors(field('author')),
      year: Number(field('year')) || null,
      journal: field('journal') || field('booktitle'),
      volume: field('volume'),
      issue: field('number'),
      pages: field('pages').replace(/--/g, '-'),
      doi: field('doi'),
      pmid: field('pmid'),
      abstract: field('abstract'),
      url: field('url'),
    }));
  }
  return papers;
}

export function parseRis(text) {
  const papers = [];
  for (const block of text.split(/\nER\s*-/)) {
    const get = (tag) => [...block.matchAll(new RegExp(`^${tag}\\s*-\\s*(.+)$`, 'gm'))].map((m) => m[1].trim());
    const title = get('TI')[0] || get('T1')[0] || '';
    if (!title) continue;
    const pages = [get('SP')[0], get('EP')[0]].filter(Boolean).join('-');
    papers.push(base({
      title,
      authors: splitAuthors(get('AU').join(' and ') || get('A1').join(' and ')),
      year: Number((get('PY')[0] || get('Y1')[0] || '').slice(0, 4)) || null,
      journal: get('JO')[0] || get('JF')[0] || get('T2')[0] || '',
      volume: get('VL')[0] || '',
      issue: get('IS')[0] || '',
      pages,
      doi: get('DO')[0] || '',
      abstract: get('AB')[0] || '',
      url: get('UR')[0] || '',
    }));
  }
  return papers;
}

export function parseImport(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return trimmed.includes('@') && /@\w+\s*\{/.test(trimmed) ? parseBibtex(trimmed) : parseRis(trimmed);
}
